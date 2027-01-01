import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import { existsSync } from 'node:fs';
import path from 'node:path';

const DEFAULT_TIMEOUT_MS = 12_000;

const ALLOWED_PROVIDERS = {
  ofm: {
    baseUrl: 'https://tiles.openfreemap.org',
    rewriteOrigin: 'https://tiles.openfreemap.org',
    rewritePrefix: '/api/tile-cache/ofm',
  },
  'esri-terrain': {
    baseUrl: 'https://server.arcgisonline.com/ArcGIS/rest/services/World_Shaded_Relief/MapServer/tile',
  },
  'esri-satellite': {
    baseUrl: 'https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile',
  },
  'esri-topo': {
    baseUrl: 'https://server.arcgisonline.com/ArcGIS/rest/services/World_Topo_Map/MapServer/tile',
  },
};

function sanitizeSubPath(rawSubPath) {
  const decoded = decodeURIComponent(rawSubPath || '').replace(/^\/+/, '');
  if (!decoded || decoded.includes('..') || decoded.includes('\0') || decoded.includes('\\')) {
    return null;
  }
  return decoded;
}

function buildCacheFilePaths(cacheRoot, provider, subPath) {
  // Deterministic flat-sharded cache path safe on Windows (handles {fontstack}, commas, spaces, long URLs)
  const hash = crypto.createHash('sha1').update(`${provider}/${subPath}`).digest('hex');
  const shard = hash.slice(0, 2);
  const dir = path.join(cacheRoot, provider, shard);
  return {
    dir,
    dataPath: path.join(dir, `${hash}.bin`),
    metaPath: path.join(dir, `${hash}.meta.json`),
  };
}

async function atomicWriteFile(filePath, content) {
  const tmp = `${filePath}.tmp.${process.pid}.${Date.now()}.${Math.random().toString(36).slice(2, 6)}`;
  try {
    await fs.writeFile(tmp, content);
    await fs.rename(tmp, filePath);
  } catch {
    try {
      await fs.unlink(tmp);
    } catch {
      // ignore
    }
    await fs.writeFile(filePath, content);
  }
}

export function createTileCacheProxy(options = {}) {
  const rootDir = options.rootDir || process.cwd();
  const cacheRoot = options.cacheDir || path.join(rootDir, '.cache', 'tiles');
  const timeoutMs = options.timeoutMs ?? DEFAULT_TIMEOUT_MS;
  const fetchImpl = options.fetchImpl || fetch;
  const inflight = new Map();

  async function resolveTile(provider, subPath, hostPrefix = '') {
    const cfg = ALLOWED_PROVIDERS[provider];
    if (!cfg) {
      return { status: 404, contentType: 'application/json; charset=utf-8', body: Buffer.from('{"error":"Unknown tile provider"}'), cacheState: 'BYPASS' };
    }

    const { dir, dataPath, metaPath } = buildCacheFilePaths(cacheRoot, provider, subPath);

    // 1. Check disk cache
    if (existsSync(dataPath) && existsSync(metaPath)) {
      try {
        const [metaRaw, body] = await Promise.all([
          fs.readFile(metaPath, 'utf8'),
          fs.readFile(dataPath),
        ]);
        const meta = JSON.parse(metaRaw);
        let finalBody = body;
        if (cfg.rewriteOrigin && meta.isJson && hostPrefix) {
          const text = body.toString('utf8').replaceAll(cfg.rewriteOrigin, `${hostPrefix}${cfg.rewritePrefix}`);
          finalBody = Buffer.from(text, 'utf8');
        }
        return {
          status: 200,
          contentType: meta.contentType || 'application/octet-stream',
          contentEncoding: meta.contentEncoding || undefined,
          body: finalBody,
          cacheState: 'HIT',
        };
      } catch {
        // Fall through to upstream fetch on corrupted cache entry
      }
    }

    // 2. Coalesce concurrent upstream fetches for identical tile
    const key = `${provider}/${subPath}`;
    let pending = inflight.get(key);
    if (!pending) {
      const upstreamUrl = `${cfg.baseUrl}/${subPath}`;
      pending = (async () => {
        const res = await fetchImpl(upstreamUrl, {
          signal: AbortSignal.timeout(timeoutMs),
          headers: {
            'User-Agent': 'ru-ua-map-sandbox/2.0 (local tile cache proxy)',
            Accept: '*/*',
          },
        });
        if (!res.ok) {
          const err = new Error(`Upstream HTTP ${res.status}`);
          err.status = res.status;
          throw err;
        }
        const contentType = res.headers.get('content-type') || 'application/octet-stream';
        const rawBuf = Buffer.from(await res.arrayBuffer());
        const isJson =
          contentType.toLowerCase().includes('json') ||
          subPath.endsWith('.json') ||
          subPath === 'planet' ||
          subPath.startsWith('styles/');

        await fs.mkdir(dir, { recursive: true });
        await Promise.all([
          atomicWriteFile(dataPath, rawBuf),
          atomicWriteFile(
            metaPath,
            JSON.stringify({
              provider,
              subPath,
              contentType,
              isJson,
              cachedAt: new Date().toISOString(),
            })
          ),
        ]);
        return { contentType, rawBuf, isJson };
      })().finally(() => {
        inflight.delete(key);
      });
      inflight.set(key, pending);
    }

    try {
      const fetched = await pending;
      let finalBody = fetched.rawBuf;
      if (cfg.rewriteOrigin && fetched.isJson && hostPrefix) {
        const text = fetched.rawBuf
          .toString('utf8')
          .replaceAll(cfg.rewriteOrigin, `${hostPrefix}${cfg.rewritePrefix}`);
        finalBody = Buffer.from(text, 'utf8');
      }
      return {
        status: 200,
        contentType: fetched.contentType,
        body: finalBody,
        cacheState: 'MISS',
      };
    } catch (err) {
      const status = typeof err?.status === 'number' && err.status >= 400 && err.status < 500 ? err.status : 502;
      return {
        status,
        contentType: 'application/json; charset=utf-8',
        body: Buffer.from(
          JSON.stringify({
            ok: false,
            error: err?.message || 'Upstream tile fetch failed',
          })
        ),
        cacheState: 'ERROR',
      };
    }
  }

  return {
    cacheRoot,
    resolveTile,
  };
}

/**
 * Shared HTTP request handler for /api/tile-cache/<provider>/<subpath>.
 * Returns true if the request matched the tile-cache route.
 */
export async function handleTileCacheRequest(req, res, tileProxy) {
  const rawUrl = req.url || '/';
  const pathname = rawUrl.split('?')[0];
  if (!pathname.startsWith('/api/tile-cache/')) {
    return false;
  }

  if (req.method !== 'GET' && req.method !== 'HEAD') {
    res.writeHead(405, { 'Content-Type': 'application/json; charset=utf-8' });
    res.end('{"error":"Method Not Allowed"}');
    return true;
  }

  const rest = pathname.slice('/api/tile-cache/'.length);
  const slashIdx = rest.indexOf('/');
  if (slashIdx <= 0) {
    res.writeHead(400, { 'Content-Type': 'application/json; charset=utf-8' });
    res.end('{"error":"Invalid tile cache path"}');
    return true;
  }

  const provider = rest.slice(0, slashIdx);
  const subPath = sanitizeSubPath(rest.slice(slashIdx + 1));
  if (!subPath) {
    res.writeHead(400, { 'Content-Type': 'application/json; charset=utf-8' });
    res.end('{"error":"Invalid tile subpath"}');
    return true;
  }

  const host = req.headers.host || '127.0.0.1';
  const hostPrefix = `http://${host}`;
  const result = await tileProxy.resolveTile(provider, subPath, hostPrefix);

  const headers = {
    'Content-Type': result.contentType,
    'Content-Length': result.body.length,
    'X-Tile-Cache': result.cacheState,
    'Cache-Control': result.status === 200 ? 'public, max-age=86400' : 'no-store',
  };
  res.writeHead(result.status, headers);
  if (req.method === 'HEAD') {
    res.end();
  } else {
    res.end(result.body);
  }
  return true;
}

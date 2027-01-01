#!/usr/bin/env node
/**
 * serve-dist.mjs
 * Lightweight, zero-dependency local HTTP server for serving the built dist/
 * directory offline, with built-in /api/sync-status and /api/sync-data endpoints
 * for in-page one-click frontline synchronization without server restart.
 */

import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createSyncService, handleSyncApiRequest } from './lib/syncService.mjs';
import { createTileCacheProxy, handleTileCacheRequest } from './lib/tileCacheProxy.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT_DIR = path.resolve(__dirname, '..');
const DIST_DIR = path.join(ROOT_DIR, 'dist');

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.mjs': 'application/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.geojson': 'application/geo+json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.webp': 'image/webp',
  '.woff2': 'font/woff2',
  '.ico': 'image/x-icon',
};

export function createDistServer(options = {}) {
  const rootDir = options.rootDir || ROOT_DIR;
  const distDir = options.distDir || path.join(rootDir, 'dist');
  const syncService = options.syncService || createSyncService({ rootDir });
  const tileProxy = options.tileProxy || createTileCacheProxy({ rootDir });

  return http.createServer(async (req, res) => {
    try {
      const handledTile = await handleTileCacheRequest(req, res, tileProxy);
      if (handledTile) return;

      const handled = await handleSyncApiRequest(req, res, syncService);
      if (handled) return;

      const urlPath = decodeURIComponent((req.url || '/').split('?')[0]);
      const safePath = path.normalize(urlPath).replace(/^(\.\.[/\\])+/, '');
      let filePath = path.join(distDir, safePath === '/' || safePath === '\\' ? 'index.html' : safePath);

      if (!filePath.startsWith(distDir)) {
        res.writeHead(403);
        res.end('Forbidden');
        return;
      }

      if (!fs.existsSync(filePath) || fs.statSync(filePath).isDirectory()) {
        filePath = path.join(distDir, 'index.html');
      }

      const ext = path.extname(filePath).toLowerCase();
      const contentType = MIME[ext] || 'application/octet-stream';
      const isLiveData = ext === '.html' || urlPath.startsWith('/data/');
      res.writeHead(200, {
        'Content-Type': contentType,
        'Cache-Control': isLiveData ? 'no-cache' : 'public, max-age=3600',
      });
      fs.createReadStream(filePath).pipe(res);
    } catch (err) {
      if (!res.headersSent) {
        res.writeHead(500, { 'Content-Type': 'application/json; charset=utf-8' });
        res.end(JSON.stringify({ ok: false, message: '本地服务处理请求时出错' }));
      } else {
        res.end();
      }
      console.error('[serve-dist] Request error:', err?.message || err);
    }
  });
}

const isMain = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);

if (isMain) {
  const args = process.argv.slice(2);
  const portFlagIdx = args.indexOf('--port');
  const PORT =
    portFlagIdx >= 0 ? Number(args[portFlagIdx + 1]) || 4173 : Number(process.env.PORT) || 4173;
  const HOST = '127.0.0.1';

  if (!fs.existsSync(path.join(DIST_DIR, 'index.html'))) {
    console.error('[serve-dist] dist/index.html not found. Please run `npm run build` first.');
    process.exit(1);
  }

  const server = createDistServer({ rootDir: ROOT_DIR, distDir: DIST_DIR });

  function shutdown() {
    server.close(() => process.exit(0));
    setTimeout(() => process.exit(0), 1500).unref();
  }

  process.on('SIGINT', shutdown);
  process.on('SIGTERM', shutdown);

  server.listen(PORT, HOST, () => {
    console.log(`[serve-dist] READY http://${HOST}:${PORT}`);
  });
}

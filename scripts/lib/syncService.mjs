import fs from 'node:fs/promises';
import { existsSync } from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';

const DEFAULT_SYNC_TIMEOUT_MS = 90_000;
const DEFAULT_CHECK_TIMEOUT_MS = 30_000;

/**
 * Read latestDate & snapshotCount from public/data/manifest.json (fallback dist/data/manifest.json).
 */
export async function readLocalManifestMeta(rootDir) {
  const candidates = [
    path.join(rootDir, 'public', 'data', 'manifest.json'),
    path.join(rootDir, 'dist', 'data', 'manifest.json'),
  ];

  for (const manifestPath of candidates) {
    try {
      const raw = await fs.readFile(manifestPath, 'utf8');
      const parsed = JSON.parse(raw);
      const snapshots = Array.isArray(parsed.snapshots) ? parsed.snapshots : [];
      const latestDate =
        typeof parsed?.dateRange?.end === 'string' && parsed.dateRange.end
          ? parsed.dateRange.end
          : snapshots.length > 0
          ? String(snapshots[snapshots.length - 1].date || '')
          : '';
      const snapshotCount =
        typeof parsed?.snapshotCount === 'number' && Number.isFinite(parsed.snapshotCount)
          ? parsed.snapshotCount
          : snapshots.length;
      return { latestDate, snapshotCount, manifestPath };
    } catch {
      // Try next candidate
    }
  }

  return { latestDate: '', snapshotCount: 0, manifestPath: null };
}

/**
 * Atomically copy a file using a temporary sibling file + rename.
 */
async function atomicCopyFile(srcPath, destPath) {
  const tmpPath = `${destPath}.tmp.${process.pid}.${Date.now()}.${Math.random()
    .toString(36)
    .slice(2, 7)}`;
  try {
    await fs.copyFile(srcPath, tmpPath);
    await fs.rename(tmpPath, destPath);
  } catch (err) {
    try {
      await fs.unlink(tmpPath);
    } catch {
      // Ignore cleanup error
    }
    // Fallback for rare Windows rename lock collisions
    try {
      await fs.copyFile(srcPath, destPath);
    } catch {
      throw err;
    }
  }
}

/**
 * Hot-sync public/data/manifest.json and snapshots-*.json into dist/data/ when dist/ exists.
 * Copies snapshot chunks first and manifest.json last so readers never see dangling snapshot refs.
 */
export async function syncPublicDataToDist(rootDir) {
  const distDir = path.join(rootDir, 'dist');
  if (!existsSync(distDir)) {
    return { synced: false, files: [] };
  }

  const publicDataDir = path.join(rootDir, 'public', 'data');
  const distDataDir = path.join(distDir, 'data');
  await fs.mkdir(distDataDir, { recursive: true });

  const entries = await fs.readdir(publicDataDir, { withFileTypes: true });
  const dataChunkFiles = entries
    .filter((e) => e.isFile() && /^(snapshots|tactical)-\d{4}\.json$/i.test(e.name))
    .map((e) => e.name)
    .sort();

  const syncedFiles = [];
  for (const name of dataChunkFiles) {
    await atomicCopyFile(path.join(publicDataDir, name), path.join(distDataDir, name));
    syncedFiles.push(name);
  }

  const publicGeoDir = path.join(publicDataDir, 'geo');
  if (existsSync(publicGeoDir)) {
    const distGeoDir = path.join(distDataDir, 'geo');
    await fs.mkdir(distGeoDir, { recursive: true });
    const geoEntries = await fs.readdir(publicGeoDir, { withFileTypes: true });
    for (const ge of geoEntries) {
      if (ge.isFile() && ge.name.endsWith('.geojson')) {
        await atomicCopyFile(path.join(publicGeoDir, ge.name), path.join(distGeoDir, ge.name));
        syncedFiles.push(`geo/${ge.name}`);
      }
    }
  }

  const manifestSrc = path.join(publicDataDir, 'manifest.json');
  if (existsSync(manifestSrc)) {
    await atomicCopyFile(manifestSrc, path.join(distDataDir, 'manifest.json'));
    syncedFiles.push('manifest.json');
  }

  return { synced: true, files: syncedFiles };
}

/**
 * Spawn a Node script with an explicit hard timeout and captured output.
 */
export function runNodeScriptWithTimeout(scriptPath, args = [], options = {}) {
  const { cwd, timeoutMs = DEFAULT_SYNC_TIMEOUT_MS, env = process.env } = options;
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, [scriptPath, ...args], {
      cwd,
      env,
      windowsHide: true,
      stdio: ['ignore', 'pipe', 'pipe'],
    });

    let stdout = '';
    let stderr = '';
    let settled = false;

    const timer = setTimeout(() => {
      if (settled) return;
      settled = true;
      try {
        child.kill('SIGTERM');
      } catch {
        // Ignore
      }
      setTimeout(() => {
        try {
          child.kill('SIGKILL');
        } catch {
          // Ignore
        }
      }, 1500).unref();
      const err = new Error(`Script timed out after ${timeoutMs}ms: ${path.basename(scriptPath)}`);
      err.code = 'ETIMEDOUT';
      err.stdout = stdout;
      err.stderr = stderr;
      reject(err);
    }, timeoutMs);
    timer.unref?.();

    child.stdout?.on('data', (chunk) => {
      stdout += String(chunk);
    });
    child.stderr?.on('data', (chunk) => {
      stderr += String(chunk);
    });

    child.on('error', (err) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      reject(err);
    });

    child.on('close', (code) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      if (code === 0) {
        resolve({ code, stdout, stderr });
      } else {
        const err = new Error(
          `Script exited with code ${code}: ${(stderr || stdout).trim().slice(0, 320)}`
        );
        err.code = 'EXIT_NONZERO';
        err.exitCode = code;
        err.stdout = stdout;
        err.stderr = stderr;
        reject(err);
      }
    });
  });
}

/**
 * Convert raw sync/network/validation errors into clear user-facing Chinese guidance.
 */
export function formatSyncErrorMessage(err) {
  const detail = `${err?.code || ''} ${err?.message || ''} ${err?.stderr || ''}`.toLowerCase();
  if (
    detail.includes('validation failed') ||
    detail.includes('implausible') ||
    detail.includes('non-monotonic')
  ) {
    return '数据校验未通过，继续使用当前本地离线缓存';
  }
  if (
    detail.includes('etimedout') ||
    detail.includes('timed out') ||
    detail.includes('abort') ||
    detail.includes('fetch failed') ||
    detail.includes('enotfound') ||
    detail.includes('econnrefused') ||
    detail.includes('econnreset') ||
    detail.includes('eai_again') ||
    detail.includes('network') ||
    detail.includes('http 5') ||
    detail.includes('http 4')
  ) {
    return '网络不可达或上游超时，继续使用当前本地离线缓存';
  }
  return '战线同步暂时失败，继续使用当前本地离线缓存';
}

/**
 * Create a stateful sync service instance shared by serve-dist.mjs and Vite middleware.
 */
export function createSyncService(options = {}) {
  const rootDir = options.rootDir || process.cwd();
  const syncTimeoutMs = options.syncTimeoutMs ?? DEFAULT_SYNC_TIMEOUT_MS;
  const checkTimeoutMs = options.checkTimeoutMs ?? DEFAULT_CHECK_TIMEOUT_MS;
  const nowFn = options.now ?? (() => new Date().toISOString());
  const runScript =
    options.runScript ??
    ((args, timeoutMs) =>
      runNodeScriptWithTimeout(path.join(rootDir, 'scripts', 'sync-frontline.mjs'), args, {
        cwd: rootDir,
        timeoutMs,
      }));
  const syncDistFn = options.syncDist ?? (() => syncPublicDataToDist(rootDir));

  let syncing = false;
  let lastResult = null;

  async function getStatus() {
    const meta = await readLocalManifestMeta(rootDir);
    return {
      available: true,
      syncing,
      latestDate: meta.latestDate,
      snapshotCount: meta.snapshotCount,
      lastResult,
    };
  }

  async function triggerSync() {
    const syncedAt = nowFn();
    const beforeMeta = await readLocalManifestMeta(rootDir);

    if (syncing) {
      return {
        ok: false,
        syncing: true,
        updated: false,
        previousLatestDate: beforeMeta.latestDate,
        latestDate: beforeMeta.latestDate,
        snapshotCount: beforeMeta.snapshotCount,
        addedSnapshots: 0,
        message: '正在同步最新战线，请稍候…',
        syncedAt,
      };
    }

    syncing = true;
    try {
      await runScript([], syncTimeoutMs);
      await runScript(['--check'], checkTimeoutMs);
      await syncDistFn();

      const afterMeta = await readLocalManifestMeta(rootDir);
      const addedSnapshots = Math.max(0, afterMeta.snapshotCount - beforeMeta.snapshotCount);
      const updated =
        (Boolean(afterMeta.latestDate) && afterMeta.latestDate > beforeMeta.latestDate) ||
        addedSnapshots > 0;

      const message = updated
        ? addedSnapshots > 0
          ? `已更新至 ${afterMeta.latestDate}（+${addedSnapshots} 帧）`
          : `已更新至 ${afterMeta.latestDate}`
        : `已是最新战线（${afterMeta.latestDate || beforeMeta.latestDate}）`;

      const result = {
        ok: true,
        syncing: false,
        updated,
        previousLatestDate: beforeMeta.latestDate,
        latestDate: afterMeta.latestDate,
        snapshotCount: afterMeta.snapshotCount,
        addedSnapshots,
        message,
        syncedAt: nowFn(),
      };
      lastResult = result;
      return result;
    } catch (err) {
      const fallbackMeta = await readLocalManifestMeta(rootDir);
      const result = {
        ok: false,
        syncing: false,
        updated: false,
        previousLatestDate: beforeMeta.latestDate,
        latestDate: fallbackMeta.latestDate || beforeMeta.latestDate,
        snapshotCount: fallbackMeta.snapshotCount || beforeMeta.snapshotCount,
        addedSnapshots: 0,
        message: formatSyncErrorMessage(err),
        syncedAt: nowFn(),
      };
      lastResult = result;
      return result;
    } finally {
      syncing = false;
    }
  }

  return {
    getStatus,
    triggerSync,
    isSyncing: () => syncing,
  };
}

function sendJson(res, statusCode, payload) {
  const body = JSON.stringify(payload);
  res.writeHead(statusCode, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
    'Content-Length': Buffer.byteLength(body),
  });
  res.end(body);
}

/**
 * Shared HTTP handler for /api/sync-status and /api/sync-data.
 * Returns true if the request path matched a sync API endpoint.
 */
export async function handleSyncApiRequest(req, res, syncService) {
  const rawUrl = req.url || '/';
  const pathname = rawUrl.split('?')[0];

  if (pathname === '/api/sync-status') {
    if (req.method !== 'GET') {
      sendJson(res, 405, { ok: false, message: 'Method Not Allowed' });
      return true;
    }
    try {
      const status = await syncService.getStatus();
      sendJson(res, 200, status);
    } catch {
      sendJson(res, 200, {
        available: true,
        syncing: syncService.isSyncing(),
        latestDate: '',
        snapshotCount: 0,
        lastResult: null,
      });
    }
    return true;
  }

  if (pathname === '/api/sync-data') {
    if (req.method !== 'POST') {
      sendJson(res, 405, { ok: false, message: 'Method Not Allowed' });
      return true;
    }
    try {
      const result = await syncService.triggerSync();
      sendJson(res, 200, result);
    } catch (err) {
      sendJson(res, 200, {
        ok: false,
        syncing: false,
        updated: false,
        previousLatestDate: '',
        latestDate: '',
        snapshotCount: 0,
        addedSnapshots: 0,
        message: formatSyncErrorMessage(err),
        syncedAt: new Date().toISOString(),
      });
    }
    return true;
  }

  return false;
}

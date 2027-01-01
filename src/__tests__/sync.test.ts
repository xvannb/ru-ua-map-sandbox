import fs from 'node:fs/promises';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  evaluatePrecheckDecision,
  formatDailySyncSummary,
  parseRemoteLatestDate,
  runDailySync,
} from '../../scripts/daily-auto-sync.mjs';
import {
  createSyncService,
  formatSyncErrorMessage,
  handleSyncApiRequest,
  syncPublicDataToDist,
} from '../../scripts/lib/syncService.mjs';
import {
  createTileCacheProxy,
  handleTileCacheRequest,
} from '../../scripts/lib/tileCacheProxy.mjs';
import { createDistServer } from '../../scripts/serve-dist.mjs';
import {
  OFFLINE_SYNC_ERROR_MESSAGE,
  STATIC_SYNC_UNAVAILABLE_MESSAGE,
  clearFrontlineCache,
  fetchSyncStatus,
  getCachedSnapshot,
  loadManifest,
  loadSnapshot,
  reloadFrontlineData,
  requestFrontlineSync,
} from '../lib/dataLoader';
import type { DataManifest, SnapshotFeatureCollection } from '../types';

async function makeTempWorkspace() {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'ru-ua-sync-test-'));
  await fs.mkdir(path.join(dir, 'public', 'data'), { recursive: true });
  await fs.mkdir(path.join(dir, 'dist', 'data'), { recursive: true });
  await fs.writeFile(path.join(dir, 'dist', 'index.html'), '<!doctype html><html><body>ok</body></html>');
  return dir;
}

async function writeManifest(dir: string, end: string, snapshotCount: number, target: 'public' | 'dist' = 'public') {
  const manifestPath = path.join(dir, target, 'data', 'manifest.json');
  await fs.writeFile(
    manifestPath,
    JSON.stringify({
      schemaVersion: '1.0.0',
      dateRange: { start: '2022-02-24', end },
      snapshotCount,
      years: [end.slice(0, 4)],
      snapshots: [{ date: end, year: end.slice(0, 4) }],
    })
  );
}

describe('daily-auto-sync precheck and decision logic (v1.2 AC-6)', () => {
  it('parses latest ISO date from DeepStateMap history catalog', () => {
    const d1 = Math.floor(Date.parse('2026-12-20T12:00:00Z') / 1000);
    const d2 = Math.floor(Date.parse('2026-12-29T08:00:00Z') / 1000);
    const d3 = Math.floor(Date.parse('2026-12-27T18:00:00Z') / 1000);
    expect(parseRemoteLatestDate([{ id: d1 }, { id: d2 }, { id: d3 }])).toBe('2026-12-29');
    expect(parseRemoteLatestDate([{ createdAt: '2026-12-28T03:00:00Z' }])).toBe('2026-12-28');
    expect(parseRemoteLatestDate([])).toBeNull();
    expect(parseRemoteLatestDate(null)).toBeNull();
  });

  it('evaluates precheck decisions for remote newer, local dirty, up-to-date, and network error', () => {
    const newer = evaluatePrecheckDecision({
      localLatestDate: '2026-12-27',
      remoteLatestDate: '2026-12-29',
      hasLocalDataChanges: false,
    });
    expect(newer.shouldRun).toBe(true);
    expect(newer.exitCode).toBe(0);
    expect(newer.reason).toBe('remote_newer');
    expect(newer.line).toContain('PRECHECK=RUN');

    const localDirty = evaluatePrecheckDecision({
      localLatestDate: '2026-12-27',
      remoteLatestDate: '2026-12-27',
      hasLocalDataChanges: true,
    });
    expect(localDirty.shouldRun).toBe(true);
    expect(localDirty.exitCode).toBe(0);
    expect(localDirty.reason).toBe('local_uncommitted_data');

    const both = evaluatePrecheckDecision({
      localLatestDate: '2026-12-27',
      remoteLatestDate: '2026-12-29',
      hasLocalDataChanges: true,
    });
    expect(both.shouldRun).toBe(true);
    expect(both.exitCode).toBe(0);
    expect(both.reason).toBe('remote_newer_and_local_uncommitted_data');

    const upToDate = evaluatePrecheckDecision({
      localLatestDate: '2026-12-29',
      remoteLatestDate: '2026-12-29',
      hasLocalDataChanges: false,
    });
    expect(upToDate.shouldRun).toBe(false);
    expect(upToDate.exitCode).toBe(1);
    expect(upToDate.reason).toBe('up_to_date');
    expect(upToDate.line).toContain('PRECHECK=SKIP');

    const netErr = evaluatePrecheckDecision({
      localLatestDate: '2026-12-27',
      remoteLatestDate: null,
      hasLocalDataChanges: false,
      networkError: new Error('The operation was aborted due to timeout'),
    });
    expect(netErr.shouldRun).toBe(false);
    expect(netErr.exitCode).toBe(1);
    expect(netErr.reason).toBe('network_error');
    expect(netErr.line).toContain('PRECHECK=SKIP | reason=network_error');
  });

  it('formats standardized daily sync summary lines', () => {
    expect(
      formatDailySyncSummary({
        status: 'UP_TO_DATE',
        latestDate: '2026-12-27',
        snapshotCount: 274,
      })
    ).toBe('STATUS=UP_TO_DATE | latestDate=2026-12-27 | snapshots=274');

    expect(
      formatDailySyncSummary({
        status: 'UPDATED',
        latestDate: '2026-12-29',
        snapshotCount: 275,
        pushed: true,
      })
    ).toBe('STATUS=UPDATED | latestDate=2026-12-29 | snapshots=275 | pushed=true');

    expect(
      formatDailySyncSummary({
        status: 'UPDATED',
        latestDate: '2026-12-29',
        snapshotCount: 275,
        pushed: false,
      })
    ).toBe('STATUS=UPDATED | latestDate=2026-12-29 | snapshots=275 | pushed=false');
  });

  it('executes idempotent runDailySync for UP_TO_DATE and UPDATED (--no-push) without touching non-data files', async () => {
    const tmpDir = await makeTempWorkspace();
    try {
      await writeManifest(tmpDir, '2026-12-27', 274);

      const callsUpToDate: string[] = [];
      const res1 = await runDailySync({
        rootDir: tmpDir,
        noPush: true,
        now: () => '2026-12-29T01:00:00.000Z',
        runProc: async (cmd, args) => {
          callsUpToDate.push(`${path.basename(cmd)} ${args.join(' ')}`);
          if (cmd === 'git' && args[0] === 'status') {
            return { code: 0, stdout: '', stderr: '' };
          }
          return { code: 0, stdout: 'ok', stderr: '' };
        },
      });
      expect(res1.exitCode).toBe(0);
      expect(res1.status).toBe('UP_TO_DATE');
      expect(res1.line).toBe('STATUS=UP_TO_DATE | latestDate=2026-12-27 | snapshots=274');
      expect(callsUpToDate.some((c) => c.includes('build'))).toBe(false);
      expect(callsUpToDate.some((c) => c.includes('commit'))).toBe(false);

      const record1 = JSON.parse(
        await fs.readFile(path.join(tmpDir, '.cache', 'last-daily-sync.json'), 'utf8')
      );
      expect(record1.status).toBe('UP_TO_DATE');
      expect(record1.latestDate).toBe('2026-12-27');

      // Now simulate updated public/data/ with --no-push
      await writeManifest(tmpDir, '2026-12-29', 275);
      const callsUpdated: Array<{ cmd: string; args: string[] }> = [];
      const res2 = await runDailySync({
        rootDir: tmpDir,
        noPush: true,
        now: () => '2026-12-29T02:00:00.000Z',
        runProc: async (cmd, args) => {
          callsUpdated.push({ cmd, args });
          if (cmd === 'git' && args[0] === 'status') {
            return { code: 0, stdout: ' M public/data/manifest.json\n', stderr: '' };
          }
          if (cmd === 'git' && args[0] === 'diff') {
            return { code: 1, stdout: '', stderr: '' };
          }
          return { code: 0, stdout: 'ok', stderr: '' };
        },
      });
      expect(res2.exitCode).toBe(0);
      expect(res2.status).toBe('UPDATED');
      expect(res2.pushed).toBe(false);
      expect(res2.line).toBe('STATUS=UPDATED | latestDate=2026-12-29 | snapshots=275 | pushed=false');
      expect(callsUpdated.some((c) => c.args.includes('build'))).toBe(true);
      const addCall = callsUpdated.find((c) => c.cmd === 'git' && c.args[0] === 'add');
      expect(addCall?.args).toEqual(['add', '--', 'public/data/']);
      const commitCall = callsUpdated.find((c) => c.cmd === 'git' && c.args[0] === 'commit');
      expect(commitCall?.args).toContain('chore(data): daily frontline sync (2026-12-29)');
      expect(commitCall?.args).toContain('--only');
      expect(callsUpdated.some((c) => c.cmd === 'git' && c.args[0] === 'push')).toBe(false);
    } finally {
      await fs.rm(tmpDir, { recursive: true, force: true });
    }
  });
});

describe('Local sync service & HTTP API contract (v1.2 AC-5)', () => {
  it('serves /api/sync-status, enforces concurrency mutex, hot-syncs dist/data/, and handles errors safely', async () => {
    const tmpDir = await makeTempWorkspace();
    let server: http.Server | null = null;
    try {
      await writeManifest(tmpDir, '2026-12-27', 274, 'public');
      await writeManifest(tmpDir, '2026-12-27', 274, 'dist');
      await fs.writeFile(path.join(tmpDir, 'public', 'data', 'snapshots-2026.json'), '{"2026-12-27":{}}');

      let releaseSync: (() => void) | null = null;
      let scriptInvocations = 0;

      const syncService = createSyncService({
        rootDir: tmpDir,
        now: () => '2026-12-29T10:00:00.000Z',
        runScript: async (args) => {
          scriptInvocations += 1;
          if (args.length === 0) {
            await new Promise<void>((resolve) => {
              releaseSync = resolve;
            });
            await writeManifest(tmpDir, '2026-12-29', 275, 'public');
            await fs.writeFile(
              path.join(tmpDir, 'public', 'data', 'snapshots-2026.json'),
              '{"2026-12-27":{},"2026-12-29":{}}'
            );
          }
          return { code: 0, stdout: 'ok', stderr: '' };
        },
      });

      const distServer = createDistServer({
        rootDir: tmpDir,
        distDir: path.join(tmpDir, 'dist'),
        syncService,
      });
      server = distServer;

      await new Promise<void>((resolve) => distServer.listen(0, '127.0.0.1', () => resolve()));
      const addr = distServer.address();
      if (!addr || typeof addr === 'string') throw new Error('Invalid test server address');
      const baseUrl = `http://127.0.0.1:${addr.port}`;

      // 1. GET /api/sync-status
      const statusRes = await fetch(`${baseUrl}/api/sync-status`);
      expect(statusRes.status).toBe(200);
      expect(statusRes.headers.get('cache-control')).toContain('no-store');
      const statusJson = await statusRes.json();
      expect(statusJson).toEqual({
        available: true,
        syncing: false,
        latestDate: '2026-12-27',
        snapshotCount: 274,
        lastResult: null,
      });

      // 2. Concurrent POST /api/sync-data mutex check
      const firstReqPromise = fetch(`${baseUrl}/api/sync-data`, { method: 'POST' });
      // Wait until the first sync enters runScript
      for (let i = 0; i < 40 && !releaseSync; i++) {
        await new Promise((r) => setTimeout(r, 10));
      }
      expect(releaseSync).not.toBeNull();

      const concurrentRes = await fetch(`${baseUrl}/api/sync-data`, { method: 'POST' });
      const concurrentJson = await concurrentRes.json();
      expect(concurrentRes.status).toBe(200);
      expect(concurrentJson.ok).toBe(false);
      expect(concurrentJson.syncing).toBe(true);
      expect(concurrentJson.message).toContain('正在同步');

      // Release the first sync
      releaseSync!();
      const firstRes = await firstReqPromise;
      const firstJson = await firstRes.json();
      expect(firstRes.status).toBe(200);
      expect(firstJson.ok).toBe(true);
      expect(firstJson.syncing).toBe(false);
      expect(firstJson.updated).toBe(true);
      expect(firstJson.previousLatestDate).toBe('2026-12-27');
      expect(firstJson.latestDate).toBe('2026-12-29');
      expect(firstJson.snapshotCount).toBe(275);
      expect(firstJson.addedSnapshots).toBe(1);
      expect(firstJson.message).toBe('已更新至 2026-12-29（+1 帧）');
      // Only 1 sync + 1 --check run despite 2 concurrent HTTP calls
      expect(scriptInvocations).toBe(2);

      // 3. Verify dist/data/ was hot-synced and served with Cache-Control: no-cache
      const distManifestRes = await fetch(`${baseUrl}/data/manifest.json`);
      expect(distManifestRes.status).toBe(200);
      expect(distManifestRes.headers.get('cache-control')).toContain('no-cache');
      const distManifest = await distManifestRes.json();
      expect(distManifest.dateRange.end).toBe('2026-12-29');
      expect(distManifest.snapshotCount).toBe(275);

      const distSnapRaw = await fs.readFile(
        path.join(tmpDir, 'dist', 'data', 'snapshots-2026.json'),
        'utf8'
      );
      expect(distSnapRaw).toContain('2026-12-29');

      // 4. Verify failing sync returns friendly error without crashing server
      const failingService = createSyncService({
        rootDir: tmpDir,
        runScript: async () => {
          const err = new Error('Fetch failed: ETIMEDOUT') as Error & { code?: string };
          err.code = 'ETIMEDOUT';
          throw err;
        },
      });
      const failResult = await failingService.triggerSync();
      expect(failResult.ok).toBe(false);
      expect(failResult.syncing).toBe(false);
      expect(failResult.message).toContain('网络不可达或上游超时');
      expect(formatSyncErrorMessage(new Error('Validation failed: non-monotonic'))).toContain('数据校验未通过');

      // Ensure syncPublicDataToDist returns synced=false cleanly when dist/ does not exist
      await fs.rm(path.join(tmpDir, 'dist'), { recursive: true, force: true });
      const noDist = await syncPublicDataToDist(tmpDir);
      expect(noDist.synced).toBe(false);
    } finally {
      if (server) {
        await new Promise<void>((resolve) => server!.close(() => resolve()));
      }
      await fs.rm(tmpDir, { recursive: true, force: true });
    }
  });

  it('rejects non-GET /api/sync-status and non-POST /api/sync-data with 405', async () => {
    const tmpDir = await makeTempWorkspace();
    let server: http.Server | null = null;
    try {
      const syncService = createSyncService({ rootDir: tmpDir });
      server = http.createServer(async (req, res) => {
        const handled = await handleSyncApiRequest(req, res, syncService);
        if (!handled) {
          res.writeHead(404);
          res.end();
        }
      });
      await new Promise<void>((resolve) => server!.listen(0, '127.0.0.1', () => resolve()));
      const addr = server.address();
      if (!addr || typeof addr === 'string') throw new Error('Invalid address');
      const baseUrl = `http://127.0.0.1:${addr.port}`;

      const badStatus = await fetch(`${baseUrl}/api/sync-status`, { method: 'POST' });
      expect(badStatus.status).toBe(405);
      const badSync = await fetch(`${baseUrl}/api/sync-data`, { method: 'GET' });
      expect(badSync.status).toBe(405);
    } finally {
      if (server) {
        await new Promise<void>((resolve) => server!.close(() => resolve()));
      }
      await fs.rm(tmpDir, { recursive: true, force: true });
    }
  });
});

describe('Frontend dataLoader hot-reload & static degradation (v1.2 AC-5)', () => {
  const originalFetch = globalThis.fetch;

  afterEach(() => {
    globalThis.fetch = originalFetch;
    clearFrontlineCache();
    vi.restoreAllMocks();
  });

  it('clears cache and reloads manifest + snapshots with cache-busting query and no-store', async () => {
    const manifestV1 = {
      schemaVersion: '1.0.0',
      generatedAt: '2026-12-27T00:00:00Z',
      ukraine1991AreaKm2: 603550,
      dateRange: { start: '2022-02-24', end: '2026-12-27' },
      snapshotCount: 1,
      years: ['2026'],
      sources: [],
      methodology: '',
      disclaimer: '',
      snapshots: [
        {
          date: '2026-12-27',
          year: '2026',
          dsmId: 1,
          source: 'test',
          note: null,
          stats: {
            pre2022Km2: 42000,
            occupiedKm2: 68000,
            liberatedKm2: 0,
            contestedKm2: 1000,
            crossBorderKm2: 0,
            totalRuKm2: 110000,
            pctOfUkraine: 18.2,
            deltaFromStartKm2: 68000,
            deltaFromPrevMonthKm2: 100,
            prevMonthDate: '2026-11-27',
          },
        },
      ],
    } satisfies DataManifest;

    const manifestV2: DataManifest = {
      ...manifestV1,
      dateRange: { start: '2022-02-24', end: '2026-12-29' },
      snapshotCount: 2,
      snapshots: [
        ...manifestV1.snapshots,
        {
          ...manifestV1.snapshots[0],
          date: '2026-12-29',
          dsmId: 2,
        },
      ],
    };

    const snapV1: SnapshotFeatureCollection = { type: 'FeatureCollection', features: [] };
    const snapV2: SnapshotFeatureCollection = {
      type: 'FeatureCollection',
      features: [
        {
          type: 'Feature',
          properties: { zone: 'occupied' },
          geometry: {
            type: 'Polygon',
            coordinates: [
              [
                [36, 48],
                [36.5, 48],
                [36.5, 48.5],
                [36, 48.5],
                [36, 48],
              ],
            ],
          },
        },
      ],
    };

    let version = 1;
    const requestedUrls: Array<{ url: string; cache?: RequestCache }> = [];
    globalThis.fetch = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      requestedUrls.push({ url, cache: init?.cache });
      if (url.startsWith('/data/manifest.json')) {
        return new Response(JSON.stringify(version === 1 ? manifestV1 : manifestV2), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      }
      if (url.startsWith('/data/snapshots-2026.json')) {
        const body =
          version === 1
            ? { '2026-12-27': snapV1 }
            : { '2026-12-27': snapV1, '2026-12-29': snapV2 };
        return new Response(JSON.stringify(body), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      }
      return new Response('Not found', { status: 404 });
    }) as unknown as typeof fetch;

    // Initial load caches v1
    const m1 = await loadManifest({ forceRefresh: true });
    expect(m1.dateRange.end).toBe('2026-12-27');
    const s1 = await loadSnapshot('2026-12-27');
    expect(s1.features).toHaveLength(0);
    expect(getCachedSnapshot('2026-12-27')).not.toBeNull();

    // Switch backend data to v2 and run hot reload
    version = 2;
    requestedUrls.length = 0;
    const reloaded = await reloadFrontlineData();
    expect(reloaded.manifest.dateRange.end).toBe('2026-12-29');
    expect(reloaded.targetDate).toBe('2026-12-29');
    expect(reloaded.targetIndex).toBe(1);
    expect(reloaded.snapshot.features).toHaveLength(1);
    expect(requestedUrls.some((r) => r.url.includes('/data/manifest.json?t=') && r.cache === 'no-store')).toBe(
      true
    );
    expect(
      requestedUrls.some((r) => r.url.includes('/data/snapshots-2026.json?t=') && r.cache === 'no-store')
    ).toBe(true);
  });

  it('degrades gracefully on static hosting (404 / HTML SPA fallback) and network failures', async () => {
    // 404 static host
    globalThis.fetch = vi.fn(async () => new Response('Not Found', { status: 404 })) as unknown as typeof fetch;
    const res404 = await requestFrontlineSync();
    expect(res404).toEqual({
      kind: 'static-unavailable',
      message: STATIC_SYNC_UNAVAILABLE_MESSAGE,
    });
    expect(await fetchSyncStatus()).toBeNull();

    // SPA fallback returning 200 HTML
    globalThis.fetch = vi.fn(
      async () =>
        new Response('<!doctype html><html><body>SPA</body></html>', {
          status: 200,
          headers: { 'Content-Type': 'text/html; charset=utf-8' },
        })
    ) as unknown as typeof fetch;
    const resHtml = await requestFrontlineSync();
    expect(resHtml.kind).toBe('static-unavailable');
    expect(resHtml.message).toBe(STATIC_SYNC_UNAVAILABLE_MESSAGE);
    expect(await fetchSyncStatus()).toBeNull();

    // Browser offline / fetch throws
    globalThis.fetch = vi.fn(async () => {
      throw new TypeError('Failed to fetch');
    }) as unknown as typeof fetch;
    const resOffline = await requestFrontlineSync();
    expect(resOffline).toEqual({
      kind: 'error',
      message: OFFLINE_SYNC_ERROR_MESSAGE,
    });
  });
});

describe('Local Disk Tile Cache Proxy (/api/tile-cache/*) (v2.0 Module 3)', () => {
  it('fetches upstream once (MISS), rewrites OpenFreeMap origin, and serves repeat requests from disk (HIT)', async () => {
    const tmpDir = await makeTempWorkspace();
    let server: http.Server | null = null;
    try {
      let upstreamCalls = 0;
      const fakeFetch = vi.fn(async (url: RequestInfo | URL) => {
        upstreamCalls += 1;
        const u = String(url);
        if (u.endsWith('/styles/liberty')) {
          return new Response(
            JSON.stringify({
              version: 8,
              glyphs: 'https://tiles.openfreemap.org/fonts/{fontstack}/{range}.pbf',
              sources: { openmaptiles: { url: 'https://tiles.openfreemap.org/planet' } },
              layers: [],
            }),
            { status: 200, headers: { 'Content-Type': 'application/json' } }
          );
        }
        return new Response('Upstream error', { status: 503 });
      }) as unknown as typeof fetch;

      const tileProxy = createTileCacheProxy({
        rootDir: tmpDir,
        cacheDir: path.join(tmpDir, '.cache', 'tiles'),
        fetchImpl: fakeFetch,
      });

      server = http.createServer(async (req, res) => {
        const handled = await handleTileCacheRequest(req, res, tileProxy);
        if (!handled) {
          res.writeHead(404);
          res.end();
        }
      });
      await new Promise<void>((resolve) => server!.listen(0, '127.0.0.1', () => resolve()));
      const addr = server.address();
      if (!addr || typeof addr === 'string') throw new Error('Invalid address');
      const baseUrl = `http://127.0.0.1:${addr.port}`;

      // 1. First request -> MISS + rewrites origin to local proxy
      const r1 = await fetch(`${baseUrl}/api/tile-cache/ofm/styles/liberty`);
      expect(r1.status).toBe(200);
      expect(r1.headers.get('x-tile-cache')).toBe('MISS');
      const j1 = await r1.json();
      expect(j1.glyphs).toBe(`${baseUrl}/api/tile-cache/ofm/fonts/{fontstack}/{range}.pbf`);
      expect(upstreamCalls).toBe(1);

      // 2. Second request -> HIT directly from disk (upstreamCalls unchanged!)
      const r2 = await fetch(`${baseUrl}/api/tile-cache/ofm/styles/liberty`);
      expect(r2.status).toBe(200);
      expect(r2.headers.get('x-tile-cache')).toBe('HIT');
      expect(upstreamCalls).toBe(1);

      // 3. Path traversal rejected cleanly with 400
      const rBad = await fetch(`${baseUrl}/api/tile-cache/ofm/..%2Fsecret`);
      expect(rBad.status).toBe(400);

      // 4. Unknown provider rejected with 404
      const rUnk = await fetch(`${baseUrl}/api/tile-cache/evil/foo`);
      expect(rUnk.status).toBe(404);

      // 5. Upstream failure returns 502 gracefully without crashing
      const rErr = await fetch(`${baseUrl}/api/tile-cache/ofm/missing.pbf`);
      expect(rErr.status).toBe(502);
    } finally {
      if (server) {
        await new Promise<void>((resolve) => server!.close(() => resolve()));
      }
      await fs.rm(tmpDir, { recursive: true, force: true });
    }
  });
});

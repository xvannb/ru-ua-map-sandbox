#!/usr/bin/env node
/**
 * daily-auto-sync.mjs
 * Idempotent, timeout-bounded, offline-tolerant daily frontline sync & GitHub publisher.
 *
 * Modes:
 *   node scripts/daily-auto-sync.mjs --check-remote  # Lightweight precheck (exit 0 = run, 1 = skip)
 *   node scripts/daily-auto-sync.mjs                 # Full sync -> build -> commit public/data/ -> push
 *   node scripts/daily-auto-sync.mjs --no-push       # Full sync -> build -> commit public/data/ (no push)
 */

import fs from 'node:fs/promises';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { readLocalManifestMeta } from './lib/syncService.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const DEFAULT_ROOT = path.resolve(__dirname, '..');

export const DSM_HISTORY_URL = 'https://deepstatemap.live/api/history/public';
export const REMOTE_TIMEOUT_MS = 20_000;
const SYNC_TIMEOUT_MS = 120_000;
const CHECK_TIMEOUT_MS = 30_000;
const BUILD_TIMEOUT_MS = 120_000;
const GIT_TIMEOUT_MS = 30_000;
const GIT_PUSH_TIMEOUT_MS = 60_000;

/**
 * Parse the latest ISO date (YYYY-MM-DD) from a DeepStateMap Public History catalog array.
 */
export function parseRemoteLatestDate(catalog) {
  if (!Array.isArray(catalog) || catalog.length === 0) {
    return null;
  }
  let latest = '';
  for (const item of catalog) {
    let dateStr = '';
    if (item && typeof item.id === 'number' && Number.isFinite(item.id) && item.id > 0) {
      dateStr = new Date(item.id * 1000).toISOString().slice(0, 10);
    } else if (item && typeof item.createdAt === 'string' && /^\d{4}-\d{2}-\d{2}/.test(item.createdAt)) {
      dateStr = item.createdAt.slice(0, 10);
    }
    if (dateStr && dateStr > latest) {
      latest = dateStr;
    }
  }
  return latest || null;
}

/**
 * Pure decision function for --check-remote precheck mode.
 * Returns { shouldRun, exitCode: 0 | 1, reason, line }.
 */
export function evaluatePrecheckDecision({
  localLatestDate = '',
  remoteLatestDate = null,
  hasLocalDataChanges = false,
  networkError = null,
}) {
  if (networkError) {
    const detail =
      networkError instanceof Error ? networkError.message : String(networkError);
    return {
      shouldRun: false,
      exitCode: 1,
      reason: 'network_error',
      line: `PRECHECK=SKIP | reason=network_error | local=${localLatestDate || 'none'} | detail=${detail}`,
    };
  }

  const remoteIsNewer = Boolean(
    remoteLatestDate && (!localLatestDate || remoteLatestDate > localLatestDate)
  );

  if (remoteIsNewer && hasLocalDataChanges) {
    return {
      shouldRun: true,
      exitCode: 0,
      reason: 'remote_newer_and_local_uncommitted_data',
      line: `PRECHECK=RUN | reason=remote_newer_and_local_uncommitted_data | local=${localLatestDate || 'none'} | remote=${remoteLatestDate}`,
    };
  }

  if (remoteIsNewer) {
    return {
      shouldRun: true,
      exitCode: 0,
      reason: 'remote_newer',
      line: `PRECHECK=RUN | reason=remote_newer | local=${localLatestDate || 'none'} | remote=${remoteLatestDate}`,
    };
  }

  if (hasLocalDataChanges) {
    return {
      shouldRun: true,
      exitCode: 0,
      reason: 'local_uncommitted_data',
      line: `PRECHECK=RUN | reason=local_uncommitted_data | local=${localLatestDate || 'none'} | remote=${remoteLatestDate || 'unknown'}`,
    };
  }

  return {
    shouldRun: false,
    exitCode: 1,
    reason: 'up_to_date',
    line: `PRECHECK=SKIP | reason=up_to_date | local=${localLatestDate || 'none'} | remote=${remoteLatestDate || 'unknown'}`,
  };
}

/**
 * Format standardized single-line summary output for daily sync execution.
 */
export function formatDailySyncSummary({
  status,
  latestDate = '',
  snapshotCount = 0,
  pushed = false,
  error = '',
}) {
  if (status === 'UPDATED') {
    return `STATUS=UPDATED | latestDate=${latestDate} | snapshots=${snapshotCount} | pushed=${Boolean(pushed)}`;
  }
  if (status === 'UP_TO_DATE') {
    return `STATUS=UP_TO_DATE | latestDate=${latestDate} | snapshots=${snapshotCount}`;
  }
  return `STATUS=ERROR | latestDate=${latestDate} | snapshots=${snapshotCount} | error=${error}`;
}

/**
 * Fetch DeepStateMap public history catalog with strict timeout (default 20s).
 */
export async function fetchRemoteCatalog(url = DSM_HISTORY_URL, timeoutMs = REMOTE_TIMEOUT_MS, fetchImpl = fetch) {
  const res = await fetchImpl(url, {
    signal: AbortSignal.timeout(timeoutMs),
    headers: {
      'User-Agent': 'ru-ua-map-sandbox/1.2 (daily precheck)',
      Accept: 'application/json',
    },
  });
  if (!res.ok) {
    throw new Error(`HTTP ${res.status}`);
  }
  return await res.json();
}

/**
 * Run a child command with explicit timeout and no hanging orphan processes.
 */
export function runProcessWithTimeout(command, args, options = {}) {
  const { cwd = DEFAULT_ROOT, timeoutMs = 60_000, env = process.env } = options;
  return new Promise((resolve, reject) => {
    const child = spawn(command, args, {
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
      const err = new Error(`Command timed out after ${timeoutMs}ms: ${command} ${args.join(' ')}`);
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
      resolve({ code: code ?? 1, stdout, stderr });
    });
  });
}

async function runNpmBuild(rootDir, runProc) {
  if (process.platform === 'win32') {
    return runProc('cmd.exe', ['/d', '/s', '/c', 'npm', 'run', 'build'], {
      cwd: rootDir,
      timeoutMs: BUILD_TIMEOUT_MS,
    });
  }
  return runProc('npm', ['run', 'build'], {
    cwd: rootDir,
    timeoutMs: BUILD_TIMEOUT_MS,
  });
}

export async function checkLocalPublicDataChanges(rootDir = DEFAULT_ROOT, runProc = runProcessWithTimeout) {
  const res = await runProc('git', ['status', '--porcelain', '--', 'public/data/'], {
    cwd: rootDir,
    timeoutMs: GIT_TIMEOUT_MS,
  });
  if (res.code !== 0) {
    throw new Error(`git status failed (code ${res.code}): ${res.stderr.trim()}`);
  }
  return res.stdout.trim().length > 0;
}

export async function writeLastDailySyncRecord(rootDir, record) {
  const cacheDir = path.join(rootDir, '.cache');
  await fs.mkdir(cacheDir, { recursive: true });
  const recordPath = path.join(cacheDir, 'last-daily-sync.json');
  await fs.writeFile(recordPath, JSON.stringify(record, null, 2));
  return recordPath;
}

/**
 * Execute --check-remote precheck mode.
 */
export async function runPrecheck(options = {}) {
  const rootDir = options.rootDir || DEFAULT_ROOT;
  const fetchCatalog = options.fetchCatalog || fetchRemoteCatalog;
  const checkLocalChanges = options.checkLocalChanges || checkLocalPublicDataChanges;
  const runProc = options.runProc || runProcessWithTimeout;

  const localMeta = await readLocalManifestMeta(rootDir);
  let hasLocalDataChanges = false;
  try {
    hasLocalDataChanges = await checkLocalChanges(rootDir, runProc);
  } catch {
    hasLocalDataChanges = false;
  }

  let remoteLatestDate = null;
  let networkError = null;
  try {
    const catalog = await fetchCatalog(DSM_HISTORY_URL, REMOTE_TIMEOUT_MS);
    remoteLatestDate = parseRemoteLatestDate(catalog);
    if (!remoteLatestDate) {
      networkError = new Error('Remote catalog returned no valid dates');
    }
  } catch (err) {
    networkError = err;
  }

  return evaluatePrecheckDecision({
    localLatestDate: localMeta.latestDate,
    remoteLatestDate,
    hasLocalDataChanges,
    networkError,
  });
}

/**
 * Execute full daily auto-sync pipeline.
 */
export async function runDailySync(options = {}) {
  const rootDir = options.rootDir || DEFAULT_ROOT;
  const noPush = Boolean(options.noPush);
  const runProc = options.runProc || runProcessWithTimeout;
  const nowFn = options.now || (() => new Date().toISOString());
  const syncScript = path.join(rootDir, 'scripts', 'sync-frontline.mjs');

  const writeAndReturn = async (payload, exitCode) => {
    await writeLastDailySyncRecord(rootDir, payload);
    const line = formatDailySyncSummary(payload);
    return { ...payload, exitCode, line };
  };

  try {
    const syncRes = await runProc(process.execPath, [syncScript], {
      cwd: rootDir,
      timeoutMs: SYNC_TIMEOUT_MS,
    });
    if (syncRes.code !== 0) {
      throw new Error(`sync-frontline.mjs exited with code ${syncRes.code}: ${(syncRes.stderr || syncRes.stdout).trim().slice(0, 240)}`);
    }

    const checkRes = await runProc(process.execPath, [syncScript, '--check'], {
      cwd: rootDir,
      timeoutMs: CHECK_TIMEOUT_MS,
    });
    if (checkRes.code !== 0) {
      throw new Error(`sync-frontline.mjs --check exited with code ${checkRes.code}: ${(checkRes.stderr || checkRes.stdout).trim().slice(0, 240)}`);
    }

    const meta = await readLocalManifestMeta(rootDir);
    const hasChanges = await checkLocalPublicDataChanges(rootDir, runProc);

    if (!hasChanges) {
      return await writeAndReturn(
        {
          status: 'UP_TO_DATE',
          ranAt: nowFn(),
          latestDate: meta.latestDate,
          snapshotCount: meta.snapshotCount,
          pushed: false,
        },
        0
      );
    }

    // Build dist/ so local launcher / desktop shortcut immediately serves updated bundle
    const buildRes = await runNpmBuild(rootDir, runProc);
    if (buildRes.code !== 0) {
      throw new Error(`npm run build failed (code ${buildRes.code}): ${(buildRes.stderr || buildRes.stdout).trim().slice(0, 240)}`);
    }

    // Stage ONLY public/data/
    const addRes = await runProc('git', ['add', '--', 'public/data/'], {
      cwd: rootDir,
      timeoutMs: GIT_TIMEOUT_MS,
    });
    if (addRes.code !== 0) {
      throw new Error(`git add public/data/ failed (code ${addRes.code}): ${addRes.stderr.trim()}`);
    }

    // Confirm there are actually staged changes under public/data/
    const diffRes = await runProc('git', ['diff', '--cached', '--quiet', '--', 'public/data/'], {
      cwd: rootDir,
      timeoutMs: GIT_TIMEOUT_MS,
    });
    if (diffRes.code === 0) {
      return await writeAndReturn(
        {
          status: 'UP_TO_DATE',
          ranAt: nowFn(),
          latestDate: meta.latestDate,
          snapshotCount: meta.snapshotCount,
          pushed: false,
        },
        0
      );
    }

    const commitMessage = `chore(data): daily frontline sync (${meta.latestDate})`;
    const commitRes = await runProc(
      'git',
      ['commit', '--only', '-m', commitMessage, '--', 'public/data/'],
      {
        cwd: rootDir,
        timeoutMs: GIT_TIMEOUT_MS,
      }
    );
    if (commitRes.code !== 0) {
      throw new Error(`git commit failed (code ${commitRes.code}): ${(commitRes.stderr || commitRes.stdout).trim()}`);
    }

    let pushed = false;
    if (!noPush) {
      const pushRes = await runProc('git', ['push', 'origin', 'main'], {
        cwd: rootDir,
        timeoutMs: GIT_PUSH_TIMEOUT_MS,
      });
      if (pushRes.code !== 0) {
        throw new Error(`git push origin main failed (code ${pushRes.code}): ${(pushRes.stderr || pushRes.stdout).trim()}`);
      }
      pushed = true;
    }

    return await writeAndReturn(
      {
        status: 'UPDATED',
        ranAt: nowFn(),
        latestDate: meta.latestDate,
        snapshotCount: meta.snapshotCount,
        commitMessage,
        pushed,
      },
      0
    );
  } catch (err) {
    const meta = await readLocalManifestMeta(rootDir);
    const errorMsg = err instanceof Error ? err.message : String(err);
    return await writeAndReturn(
      {
        status: 'ERROR',
        ranAt: nowFn(),
        latestDate: meta.latestDate,
        snapshotCount: meta.snapshotCount,
        pushed: false,
        error: errorMsg,
      },
      1
    );
  }
}

const isMain = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);

if (isMain) {
  const args = new Set(process.argv.slice(2));
  if (args.has('--check-remote')) {
    runPrecheck()
      .then((decision) => {
        console.log(decision.line);
        process.exit(decision.exitCode);
      })
      .catch((err) => {
        console.log(`PRECHECK=SKIP | reason=network_error | detail=${err?.message || err}`);
        process.exit(1);
      });
  } else {
    runDailySync({ noPush: args.has('--no-push') })
      .then((result) => {
        console.log(result.line);
        process.exit(result.exitCode);
      })
      .catch((err) => {
        console.error(`STATUS=ERROR | error=${err?.message || err}`);
        process.exit(1);
      });
  }
}

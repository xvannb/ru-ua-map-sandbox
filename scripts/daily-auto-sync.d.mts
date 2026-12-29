export const DSM_HISTORY_URL: string;
export const REMOTE_TIMEOUT_MS: number;

export interface PrecheckDecision {
  shouldRun: boolean;
  exitCode: 0 | 1;
  reason: string;
  line: string;
}

export function parseRemoteLatestDate(
  catalog: Array<{ id?: number; createdAt?: string }> | unknown
): string | null;

export function evaluatePrecheckDecision(input: {
  localLatestDate?: string;
  remoteLatestDate?: string | null;
  hasLocalDataChanges?: boolean;
  networkError?: unknown;
}): PrecheckDecision;

export function formatDailySyncSummary(input: {
  status: 'UPDATED' | 'UP_TO_DATE' | 'ERROR';
  latestDate?: string;
  snapshotCount?: number;
  pushed?: boolean;
  error?: string;
}): string;

export function runPrecheck(options?: {
  rootDir?: string;
  fetchCatalog?: (url: string, timeoutMs: number) => Promise<unknown>;
  checkLocalChanges?: (rootDir: string) => Promise<boolean>;
}): Promise<PrecheckDecision>;

export function runDailySync(options?: {
  rootDir?: string;
  noPush?: boolean;
  runProc?: (
    command: string,
    args: string[],
    opts?: { cwd?: string; timeoutMs?: number }
  ) => Promise<{ code: number; stdout: string; stderr: string }>;
  now?: () => string;
}): Promise<{
  status: 'UPDATED' | 'UP_TO_DATE' | 'ERROR';
  ranAt: string;
  latestDate: string;
  snapshotCount: number;
  pushed: boolean;
  commitMessage?: string;
  error?: string;
  exitCode: 0 | 1;
  line: string;
}>;

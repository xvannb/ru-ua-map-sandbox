import type { IncomingMessage, ServerResponse } from 'node:http';

export interface SyncApiResult {
  ok: boolean;
  syncing: boolean;
  updated: boolean;
  previousLatestDate: string;
  latestDate: string;
  snapshotCount: number;
  addedSnapshots: number;
  message: string;
  syncedAt: string;
}

export interface SyncStatusResult {
  available: boolean;
  syncing: boolean;
  latestDate: string;
  snapshotCount: number;
  lastResult: SyncApiResult | null;
}

export interface SyncServiceOptions {
  rootDir?: string;
  syncTimeoutMs?: number;
  checkTimeoutMs?: number;
  now?: () => string;
  runScript?: (
    args: string[],
    timeoutMs: number
  ) => Promise<{ code: number; stdout: string; stderr: string }>;
  syncDist?: () => Promise<{ synced: boolean; files: string[] }>;
}

export interface SyncService {
  getStatus: () => Promise<SyncStatusResult>;
  triggerSync: () => Promise<SyncApiResult>;
  isSyncing: () => boolean;
}

export function readLocalManifestMeta(
  rootDir: string
): Promise<{ latestDate: string; snapshotCount: number; manifestPath: string | null }>;

export function syncPublicDataToDist(
  rootDir: string
): Promise<{ synced: boolean; files: string[] }>;

export function formatSyncErrorMessage(err: unknown): string;

export function createSyncService(options?: SyncServiceOptions): SyncService;

export function handleSyncApiRequest(
  req: IncomingMessage,
  res: ServerResponse,
  syncService: SyncService
): Promise<boolean>;

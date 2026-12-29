import type http from 'node:http';
import type { SyncService } from './lib/syncService.mjs';

export function createDistServer(options?: {
  rootDir?: string;
  distDir?: string;
  syncService?: SyncService;
}): http.Server;

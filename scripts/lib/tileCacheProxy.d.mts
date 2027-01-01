import type { IncomingMessage, ServerResponse } from 'node:http';

export interface TileCacheProxyOptions {
  rootDir?: string;
  cacheDir?: string;
  timeoutMs?: number;
  fetchImpl?: typeof fetch;
}

export interface TileResolutionResult {
  status: number;
  contentType: string;
  contentEncoding?: string;
  body: Buffer;
  cacheState: 'HIT' | 'MISS' | 'ERROR' | 'BYPASS';
}

export interface TileCacheProxy {
  cacheRoot: string;
  resolveTile: (provider: string, subPath: string, hostPrefix?: string) => Promise<TileResolutionResult>;
}

export function createTileCacheProxy(options?: TileCacheProxyOptions): TileCacheProxy;
export function handleTileCacheRequest(
  req: IncomingMessage,
  res: ServerResponse,
  tileProxy: TileCacheProxy
): Promise<boolean>;

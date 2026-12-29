import type { FeatureCollection } from 'geojson';
import type {
  DataManifest,
  SnapshotFeatureCollection,
  SyncApiResult,
  SyncStatusResponse,
} from '../types';

export interface StaticGeoBundle {
  countries: FeatureCollection;
  oblasts: FeatureCollection;
  rivers: FeatureCollection;
  railways: FeatureCollection;
  fortifications: FeatureCollection;
}

export interface DataFetchOptions {
  cacheBust?: string | number;
  noStore?: boolean;
  forceRefresh?: boolean;
}

export type FrontlineSyncOutcome =
  | { kind: 'success'; result: SyncApiResult; message: string }
  | { kind: 'busy'; result: SyncApiResult; message: string }
  | { kind: 'error'; result?: SyncApiResult; message: string }
  | { kind: 'static-unavailable'; message: string };

export const STATIC_SYNC_UNAVAILABLE_MESSAGE =
  '请通过桌面快捷方式或 start.bat 启动以使用一键追更，或运行 npm run sync:data';

export const OFFLINE_SYNC_ERROR_MESSAGE = '网络不可达，继续使用离线缓存';

const yearCache = new Map<string, Record<string, SnapshotFeatureCollection>>();
const inflightYears = new Map<string, Promise<Record<string, SnapshotFeatureCollection>>>();
let manifestCache: DataManifest | null = null;
let activeCacheBust: string | null = null;

function withCacheBust(url: string, cacheBust?: string | number | null): string {
  const token = cacheBust !== undefined && cacheBust !== null ? String(cacheBust) : activeCacheBust;
  if (!token) return url;
  const sep = url.includes('?') ? '&' : '?';
  return `${url}${sep}t=${encodeURIComponent(token)}`;
}

async function fetchLocalJson<T>(url: string, options?: DataFetchOptions): Promise<T> {
  const finalUrl = withCacheBust(url, options?.cacheBust);
  const useNoStore = Boolean(options?.noStore || options?.cacheBust || activeCacheBust);
  const res = await fetch(finalUrl, useNoStore ? { cache: 'no-store' } : undefined);
  if (!res.ok) {
    throw new Error(`无法加载本地数据文件 ${url} (HTTP ${res.status})`);
  }
  return (await res.json()) as T;
}

export function clearFrontlineCache(nextCacheBust?: string | number): void {
  manifestCache = null;
  yearCache.clear();
  inflightYears.clear();
  activeCacheBust =
    nextCacheBust !== undefined && nextCacheBust !== null ? String(nextCacheBust) : String(Date.now());
}

export function getActiveCacheBust(): string | null {
  return activeCacheBust;
}

export async function loadManifest(options?: DataFetchOptions): Promise<DataManifest> {
  if (!options?.forceRefresh && !options?.noStore && !options?.cacheBust && manifestCache) {
    return manifestCache;
  }
  const data = await fetchLocalJson<DataManifest>('/data/manifest.json', options);
  manifestCache = data;
  return data;
}

export async function loadStaticGeoBundle(): Promise<StaticGeoBundle> {
  const [countries, oblasts, rivers, railways, fortifications] = await Promise.all([
    fetchLocalJson<FeatureCollection>('/data/geo/countries.geojson'),
    fetchLocalJson<FeatureCollection>('/data/geo/oblasts.geojson'),
    fetchLocalJson<FeatureCollection>('/data/geo/rivers.geojson'),
    fetchLocalJson<FeatureCollection>('/data/geo/railways.geojson'),
    fetchLocalJson<FeatureCollection>('/data/geo/fortifications.geojson'),
  ]);
  return { countries, oblasts, rivers, railways, fortifications };
}

export async function loadYearChunk(
  year: string,
  options?: DataFetchOptions
): Promise<Record<string, SnapshotFeatureCollection>> {
  if (!options?.forceRefresh) {
    const existing = yearCache.get(year);
    if (existing) return existing;

    const pending = inflightYears.get(year);
    if (pending) return pending;
  }

  const req = fetchLocalJson<Record<string, SnapshotFeatureCollection>>(
    `/data/snapshots-${year}.json`,
    options
  )
    .then((data) => {
      yearCache.set(year, data);
      inflightYears.delete(year);
      return data;
    })
    .catch((err) => {
      inflightYears.delete(year);
      throw err;
    });

  inflightYears.set(year, req);
  return req;
}

export function getCachedSnapshot(date: string): SnapshotFeatureCollection | null {
  const yr = date.slice(0, 4);
  return yearCache.get(yr)?.[date] ?? null;
}

export async function loadSnapshot(
  date: string,
  options?: DataFetchOptions
): Promise<SnapshotFeatureCollection> {
  if (!options?.forceRefresh) {
    const cached = getCachedSnapshot(date);
    if (cached) return cached;
  }
  const yr = date.slice(0, 4);
  const chunk = await loadYearChunk(yr, options);
  const fc = chunk[date];
  if (!fc) {
    return { type: 'FeatureCollection', features: [] };
  }
  return fc;
}

export function preloadAllYears(years: string[]): void {
  for (const yr of years) {
    void loadYearChunk(yr).catch(() => {
      // Background preload failure is handled gracefully on demand
    });
  }
}

export async function fetchSyncStatus(): Promise<SyncStatusResponse | null> {
  try {
    const res = await fetch('/api/sync-status', {
      method: 'GET',
      cache: 'no-store',
      headers: { Accept: 'application/json' },
    });
    if (!res.ok) return null;
    const contentType = res.headers.get('content-type') || '';
    if (!contentType.toLowerCase().includes('application/json')) {
      return null;
    }
    const payload = (await res.json()) as Partial<SyncStatusResponse>;
    if (typeof payload?.available !== 'boolean') {
      return null;
    }
    return payload as SyncStatusResponse;
  } catch {
    return null;
  }
}

export async function requestFrontlineSync(): Promise<FrontlineSyncOutcome> {
  try {
    const res = await fetch('/api/sync-data', {
      method: 'POST',
      cache: 'no-store',
      headers: { Accept: 'application/json' },
    });

    if (res.status === 404 || res.status === 405 || res.status === 501) {
      return { kind: 'static-unavailable', message: STATIC_SYNC_UNAVAILABLE_MESSAGE };
    }

    const contentType = res.headers.get('content-type') || '';
    if (!contentType.toLowerCase().includes('application/json')) {
      return { kind: 'static-unavailable', message: STATIC_SYNC_UNAVAILABLE_MESSAGE };
    }

    let payload: Partial<SyncApiResult>;
    try {
      payload = (await res.json()) as Partial<SyncApiResult>;
    } catch {
      return { kind: 'static-unavailable', message: STATIC_SYNC_UNAVAILABLE_MESSAGE };
    }

    if (typeof payload?.ok !== 'boolean' || typeof payload?.message !== 'string') {
      return { kind: 'static-unavailable', message: STATIC_SYNC_UNAVAILABLE_MESSAGE };
    }

    const result = payload as SyncApiResult;
    if (result.syncing) {
      return {
        kind: 'busy',
        result,
        message: result.message || '正在同步最新战线，请稍候…',
      };
    }

    if (result.ok) {
      return {
        kind: 'success',
        result,
        message: result.message,
      };
    }

    return {
      kind: 'error',
      result,
      message: result.message || OFFLINE_SYNC_ERROR_MESSAGE,
    };
  } catch {
    return { kind: 'error', message: OFFLINE_SYNC_ERROR_MESSAGE };
  }
}

export async function reloadFrontlineData(preferredDate?: string): Promise<{
  manifest: DataManifest;
  snapshot: SnapshotFeatureCollection;
  targetDate: string;
  targetIndex: number;
}> {
  const token = String(Date.now());
  clearFrontlineCache(token);

  const manifest = await loadManifest({ cacheBust: token, noStore: true, forceRefresh: true });
  let targetIndex = Math.max(0, manifest.snapshots.length - 1);
  if (preferredDate) {
    const foundIdx = manifest.snapshots.findIndex((s) => s.date === preferredDate);
    if (foundIdx >= 0) {
      targetIndex = foundIdx;
    }
  }
  const targetDate = manifest.snapshots[targetIndex]?.date ?? manifest.dateRange.end;
  const snapshot = await loadSnapshot(targetDate, {
    cacheBust: token,
    noStore: true,
    forceRefresh: true,
  });
  preloadAllYears(manifest.years);

  return { manifest, snapshot, targetDate, targetIndex };
}

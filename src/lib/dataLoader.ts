import type { FeatureCollection } from 'geojson';
import type { DataManifest, SnapshotFeatureCollection } from '../types';

export interface StaticGeoBundle {
  countries: FeatureCollection;
  oblasts: FeatureCollection;
  rivers: FeatureCollection;
  railways: FeatureCollection;
  fortifications: FeatureCollection;
}

const yearCache = new Map<string, Record<string, SnapshotFeatureCollection>>();
const inflightYears = new Map<string, Promise<Record<string, SnapshotFeatureCollection>>>();

async function fetchLocalJson<T>(url: string): Promise<T> {
  const res = await fetch(url);
  if (!res.ok) {
    throw new Error(`无法加载本地数据文件 ${url} (HTTP ${res.status})`);
  }
  return (await res.json()) as T;
}

export async function loadManifest(): Promise<DataManifest> {
  return fetchLocalJson<DataManifest>('/data/manifest.json');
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
  year: string
): Promise<Record<string, SnapshotFeatureCollection>> {
  const existing = yearCache.get(year);
  if (existing) return existing;

  const pending = inflightYears.get(year);
  if (pending) return pending;

  const req = fetchLocalJson<Record<string, SnapshotFeatureCollection>>(
    `/data/snapshots-${year}.json`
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

export async function loadSnapshot(date: string): Promise<SnapshotFeatureCollection> {
  const cached = getCachedSnapshot(date);
  if (cached) return cached;
  const yr = date.slice(0, 4);
  const chunk = await loadYearChunk(yr);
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

import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { BATTLE_EVENTS } from '../data/battles';
import { WAR_PHASES, getPhaseForDate } from '../data/phases';
import { PLACES } from '../data/places';
import {
  UKRAINE_1991_AREA_KM2,
  calculateGeodesicDistanceKm,
  calculateZoneAreasKm2,
  computeNetTerritorialDiff,
  searchPlaces,
} from '../lib/geoUtils';
import type { DataManifest, SnapshotFeatureCollection } from '../types';

const ROOT = path.resolve(__dirname, '..', '..');
const DATA_DIR = path.join(ROOT, 'public', 'data');

describe('Offline OSINT data bundle integrity (AC-1)', () => {
  const manifest: DataManifest = JSON.parse(
    fs.readFileSync(path.join(DATA_DIR, 'manifest.json'), 'utf8')
  );

  it('covers 2022-02-24 to latest available date with continuous weekly + pivot snapshots', () => {
    expect(manifest.dateRange.start).toBe('2022-02-24');
    expect(manifest.dateRange.end >= '2026-01-01').toBe(true);
    expect(manifest.snapshotCount).toBe(manifest.snapshots.length);
    expect(manifest.snapshotCount).toBeGreaterThanOrEqual(200);
    expect(manifest.ukraine1991AreaKm2).toBe(UKRAINE_1991_AREA_KM2);
  });

  it('has strictly monotonic snapshot dates and plausible area statistics', () => {
    let prev = '';
    for (const s of manifest.snapshots) {
      expect(s.date > prev).toBe(true);
      prev = s.date;
      expect(s.stats.totalRuKm2).toBeGreaterThan(40000);
      expect(s.stats.totalRuKm2).toBeLessThan(200000);
      expect(s.stats.pctOfUkraine).toBeGreaterThan(6);
      expect(s.stats.pctOfUkraine).toBeLessThan(35);
    }
  });

  it('ships valid yearly snapshot GeoJSON files matching manifest entries', () => {
    const firstYearChunk: Record<string, SnapshotFeatureCollection> = JSON.parse(
      fs.readFileSync(path.join(DATA_DIR, `snapshots-${manifest.years[0]}.json`), 'utf8')
    );
    const latestYear = manifest.years[manifest.years.length - 1];
    const latestYearChunk: Record<string, SnapshotFeatureCollection> = JSON.parse(
      fs.readFileSync(path.join(DATA_DIR, `snapshots-${latestYear}.json`), 'utf8')
    );

    const startFc = firstYearChunk['2022-02-24'];
    const endFc = latestYearChunk[manifest.dateRange.end];
    expect(startFc?.type).toBe('FeatureCollection');
    expect(endFc?.type).toBe('FeatureCollection');
    expect(startFc.features.length).toBeGreaterThan(0);
    expect(endFc.features.length).toBeGreaterThan(0);

    // Cross-check Turf.js runtime area calculation against manifest stats
    const computedEnd = calculateZoneAreasKm2(endFc);
    const manifestEnd = manifest.snapshots[manifest.snapshots.length - 1].stats;
    expect(Math.abs(computedEnd.pre2022 - manifestEnd.pre2022Km2)).toBeLessThanOrEqual(5);
    expect(Math.abs(computedEnd.occupied - manifestEnd.occupiedKm2)).toBeLessThanOrEqual(5);
  });

  it('bundles all offline vector basemap and tactical reference GeoJSON layers', () => {
    const requiredFiles = [
      'countries.geojson',
      'oblasts.geojson',
      'rivers.geojson',
      'railways.geojson',
      'fortifications.geojson',
    ];
    for (const file of requiredFiles) {
      const fc = JSON.parse(fs.readFileSync(path.join(DATA_DIR, 'geo', file), 'utf8'));
      expect(fc.type).toBe('FeatureCollection');
      expect(fc.features.length).toBeGreaterThan(0);
    }
  });
});

describe('Turf.js geospatial calculations (AC-3, AC-4)', () => {
  const polyA: SnapshotFeatureCollection = {
    type: 'FeatureCollection',
    features: [
      {
        type: 'Feature',
        properties: { zone: 'occupied' },
        geometry: {
          type: 'Polygon',
          coordinates: [
            [
              [35.0, 48.0],
              [36.0, 48.0],
              [36.0, 49.0],
              [35.0, 49.0],
              [35.0, 48.0],
            ],
          ],
        },
      },
    ],
  };

  const polyB: SnapshotFeatureCollection = {
    type: 'FeatureCollection',
    features: [
      {
        type: 'Feature',
        properties: { zone: 'occupied' },
        geometry: {
          type: 'Polygon',
          coordinates: [
            [
              [35.5, 48.0],
              [37.0, 48.0],
              [37.0, 49.0],
              [35.5, 49.0],
              [35.5, 48.0],
            ],
          ],
        },
      },
    ],
  };

  it('computes net territorial difference (Russian gain vs Ukrainian recapture)', () => {
    const diff = computeNetTerritorialDiff('2022-05-01', polyA, '2022-11-11', polyB);
    expect(diff.ruGainKm2).toBeGreaterThan(7000);
    expect(diff.uaGainKm2).toBeGreaterThan(3500);
    expect(diff.netRuChangeKm2).toBe(diff.ruGainKm2 - diff.uaGainKm2);
    expect(diff.ruGainFc.features.length).toBe(1);
    expect(diff.uaGainFc.features.length).toBe(1);
  });

  it('computes accurate geodesic distance between Kyiv and Kharkiv (~410 km)', () => {
    const kyiv: [number, number] = [30.5234, 50.4501];
    const kharkiv: [number, number] = [36.2304, 49.9935];
    const dist = calculateGeodesicDistanceKm([kyiv, kharkiv]);
    expect(dist.segmentsKm).toHaveLength(1);
    expect(dist.totalKm).toBeGreaterThan(395);
    expect(dist.totalKm).toBeLessThan(430);
  });
});

describe('Battles, phases, and bilingual place search (AC-3, AC-4)', () => {
  it('provides at least 25 curated battles with valid coordinates and authoritative sources', () => {
    expect(BATTLE_EVENTS.length).toBeGreaterThanOrEqual(25);
    const ids = new Set<string>();
    for (const ev of BATTLE_EVENTS) {
      expect(ids.has(ev.id)).toBe(false);
      ids.add(ev.id);
      expect(ev.nameZh.length).toBeGreaterThan(2);
      expect(ev.nameEn.length).toBeGreaterThan(2);
      expect(ev.coords[0]).toBeGreaterThan(22);
      expect(ev.coords[0]).toBeLessThan(42);
      expect(ev.coords[1]).toBeGreaterThan(44);
      expect(ev.coords[1]).toBeLessThan(53);
      expect(ev.sources.length).toBeGreaterThanOrEqual(1);
    }
  });

  it('maps dates accurately to war phases', () => {
    expect(WAR_PHASES.length).toBe(6);
    expect(getPhaseForDate('2022-03-10').id).toBe('kyiv-blitz');
    expect(getPhaseForDate('2022-11-11').id).toBe('kharkiv-kherson');
    expect(getPhaseForDate('2024-08-20').id).toBe('kursk-attrition');
  });

  it('matches bilingual Chinese, English, and alias queries in place search', () => {
    expect(searchPlaces(PLACES, '巴赫穆特')[0]?.id).toBe('bakhmut');
    expect(searchPlaces(PLACES, 'Pokrovsk')[0]?.id).toBe('pokrovsk');
    expect(searchPlaces(PLACES, '红军城')[0]?.id).toBe('pokrovsk');
    expect(searchPlaces(PLACES, 'Kursk')[0]?.id).toBe('kursk');
    expect(searchPlaces(PLACES, '赫尔松')[0]?.id).toBe('kherson');
  });
});

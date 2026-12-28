import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { BATTLE_EVENTS } from '../data/battles';
import { PHASE_OPERATIONS, getOperationsForDate, getOperationsForPhase } from '../data/operations';
import { WAR_PHASES, getPhaseForDate } from '../data/phases';
import { PLACES } from '../data/places';
import { buildThrustArrowsGeoJSON } from '../lib/arrowGeometry';
import {
  UKRAINE_1991_AREA_KM2,
  calculateGeodesicDistanceKm,
  calculateZoneAreasKm2,
  computeNetTerritorialDiff,
  getPlaceMinZoom,
  isPlaceVisibleAtZoom,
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

describe('Turf.js geospatial calculations', () => {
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

describe('Battles, zoom-tiered places, and Chinese alias search (v1.1 AC-1)', () => {
  it('provides at least 25 curated battles with valid coordinates and authoritative sources', () => {
    expect(BATTLE_EVENTS.length).toBeGreaterThanOrEqual(25);
    const ids = new Set<string>();
    const validPhaseIds = new Set(WAR_PHASES.map((p) => p.id));
    for (const ev of BATTLE_EVENTS) {
      expect(ids.has(ev.id)).toBe(false);
      ids.add(ev.id);
      expect(validPhaseIds.has(ev.phaseId)).toBe(true);
      expect(ev.nameZh.length).toBeGreaterThan(2);
      expect(ev.nameEn.length).toBeGreaterThan(2);
      expect(ev.coords[0]).toBeGreaterThan(22);
      expect(ev.coords[0]).toBeLessThan(42);
      expect(ev.coords[1]).toBeGreaterThan(44);
      expect(ev.coords[1]).toBeLessThan(53);
      expect(ev.sources.length).toBeGreaterThanOrEqual(1);
    }
  });

  it('covers expanded frontline towns & villages and releases labels by zoom tier (<7.5 / 7.5~9.5 / >=9.5)', () => {
    const requiredFrontlineIds = [
      'pokrovsk',
      'myrnohrad',
      'avdiivka',
      'chasiv-yar',
      'toretsk',
      'kurakhove',
      'vuhledar',
      'velyka-novosilka',
      'siversk',
      'lyman',
      'kupiansk',
      'vovchansk',
      'sudzha',
      'robotyne',
      'orikhiv',
      'ocheretyne',
      'novohrodivka',
      'selydove',
      'kreminna',
      'rubizhne',
      'soledar',
      'marinka',
      'kherson',
      'melitopol',
      'tokmak',
    ];
    const byId = new Map(PLACES.map((p) => [p.id, p]));
    for (const id of requiredFrontlineIds) {
      expect(byId.has(id)).toBe(true);
    }

    expect(getPlaceMinZoom(1)).toBeLessThan(7.5);
    expect(getPlaceMinZoom(2)).toBe(7.5);
    expect(getPlaceMinZoom(3)).toBe(9.5);

    const kyiv = byId.get('kyiv')!;
    const kherson = byId.get('kherson')!;
    const pokrovsk = byId.get('pokrovsk')!;

    // Low zoom z6: only Tier 1 visible
    expect(isPlaceVisibleAtZoom(kyiv, 6.0)).toBe(true);
    expect(isPlaceVisibleAtZoom(kherson, 6.0)).toBe(false);
    expect(isPlaceVisibleAtZoom(pokrovsk, 6.0)).toBe(false);

    // Mid zoom z8.5: Tier 1 + Tier 2 visible, Tier 3 still hidden
    expect(isPlaceVisibleAtZoom(kyiv, 8.5)).toBe(true);
    expect(isPlaceVisibleAtZoom(kherson, 8.5)).toBe(true);
    expect(isPlaceVisibleAtZoom(pokrovsk, 8.5)).toBe(false);

    // High zoom z11: Tier 3 frontline small towns released
    expect(isPlaceVisibleAtZoom(pokrovsk, 11.0)).toBe(true);
  });

  it('matches bilingual Chinese, English, and historical Chinese alias queries in place search', () => {
    expect(searchPlaces(PLACES, '红军城')[0]?.id).toBe('pokrovsk');
    expect(searchPlaces(PLACES, '阿特木斯克')[0]?.id).toBe('bakhmut');
    expect(searchPlaces(PLACES, '红利曼')[0]?.id).toBe('lyman');
    expect(searchPlaces(PLACES, '俄勒霍夫')[0]?.id).toBe('orikhiv');
    expect(searchPlaces(PLACES, '奥列霍夫')[0]?.id).toBe('orikhiv');
    expect(searchPlaces(PLACES, '季米特洛夫')[0]?.id).toBe('myrnohrad');
    expect(searchPlaces(PLACES, '捷尔任斯克')[0]?.id).toBe('toretsk');
    expect(searchPlaces(PLACES, '巴赫穆特')[0]?.id).toBe('bakhmut');
    expect(searchPlaces(PLACES, 'Pokrovsk')[0]?.id).toBe('pokrovsk');
    expect(searchPlaces(PLACES, 'Kursk')[0]?.id).toBe('kursk');
    expect(searchPlaces(PLACES, '赫尔松')[0]?.id).toBe('kherson');
  });
});

describe('7-Phase Force Disposition & Operational Thrust Arrows (v1.1 AC-3)', () => {
  it('covers all 7 war phases with synchronized date lookup and both RU/UA forces', () => {
    expect(WAR_PHASES).toHaveLength(7);
    expect(PHASE_OPERATIONS).toHaveLength(7);

    expect(getPhaseForDate('2022-03-10').id).toBe('kyiv-blitz');
    expect(getPhaseForDate('2022-05-20').id).toBe('mariupol-donbas');
    expect(getPhaseForDate('2022-11-11').id).toBe('kharkiv-kherson');
    expect(getPhaseForDate('2023-08-28').id).toBe('bakhmut-summer23');
    expect(getPhaseForDate('2024-02-17').id).toBe('avdiivka-donbas24');
    expect(getPhaseForDate('2024-08-25').id).toBe('kursk-offensive');
    expect(getPhaseForDate('2025-11-15').id).toBe('donbas-attrition25');

    for (const phase of WAR_PHASES) {
      const ops = getOperationsForPhase(phase.id);
      expect(ops.phaseId).toBe(phase.id);
      expect(ops.forces.length).toBeGreaterThanOrEqual(6);
      expect(ops.forces.some((f) => f.side === 'RU')).toBe(true);
      expect(ops.forces.some((f) => f.side === 'UA')).toBe(true);
      expect(ops.arrows.length).toBeGreaterThanOrEqual(4);
    }

    // Dynamic date linkage checks
    const kurskOps = getOperationsForDate('2024-08-20');
    expect(kurskOps.phaseId).toBe('kursk-offensive');
    expect(kurskOps.forces.some((f) => f.nameZh.includes('库尔斯克'))).toBe(true);
    expect(kurskOps.arrows.some((a) => a.side === 'UA' && a.labelZh.includes('苏贾'))).toBe(true);

    const kyivOps = getOperationsForDate('2022-03-17');
    expect(kyivOps.arrows.some((a) => a.style === 'withdrawal')).toBe(true);
  });

  it('generates valid MapLibre Bézier shafts, chevron arrowhead polygons, and label anchors', () => {
    for (const ops of PHASE_OPERATIONS) {
      const { fc, anchors } = buildThrustArrowsGeoJSON(ops.arrows);
      expect(fc.type).toBe('FeatureCollection');
      expect(fc.features).toHaveLength(ops.arrows.length * 3);
      expect(anchors).toHaveLength(ops.arrows.length);

      const shafts = fc.features.filter((f) => f.properties?.kind === 'shaft');
      const heads = fc.features.filter((f) => f.properties?.kind === 'head');
      const tips = fc.features.filter((f) => f.properties?.kind === 'tip');
      expect(shafts).toHaveLength(ops.arrows.length);
      expect(heads).toHaveLength(ops.arrows.length);
      expect(tips).toHaveLength(ops.arrows.length);
      for (const t of tips) {
        expect(t.geometry.type).toBe('Point');
        expect(typeof t.properties?.bearing).toBe('number');
        expect(typeof t.properties?.iconId).toBe('string');
      }

      for (const s of shafts) {
        expect(s.geometry.type).toBe('LineString');
        if (s.geometry.type === 'LineString') {
          expect(s.geometry.coordinates.length).toBeGreaterThanOrEqual(6);
        }
      }
      for (const h of heads) {
        expect(h.geometry.type).toBe('Polygon');
        if (h.geometry.type === 'Polygon') {
          expect(h.geometry.coordinates[0]).toHaveLength(5);
        }
      }
    }
  });
});

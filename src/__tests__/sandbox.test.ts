import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import type { Feature, FeatureCollection, Polygon } from 'geojson';
import { CAMPAIGNS, isCampaignActiveAtDate } from '../data/campaigns';
import { WAR_PHASES, getPhaseForDate } from '../data/phases';
import { PLACES } from '../data/places';
import {
  UKRAINE_1991_AREA_KM2,
  calculateGeodesicDistanceKm,
  calculateZoneAreasKm2,
  computeNetTerritorialDiff,
  getPlaceMinZoom,
  isPlaceVisibleAtZoom,
  searchPlaces,
} from '../lib/geoUtils';
import {
  compassBearingToZh,
  computeDistanceToFrontlineKm,
  computeOblastStats,
  computePointControlHistory,
} from '../lib/spatialInspector';
import { getUnitMilIconId, getUnitTierRank } from '../lib/milSymbolAtlas';
import {
  extractDsmTacticalPoints,
  parseDsmArrowBearing,
  translateRuUnitNameZh,
} from '../../scripts/sync-frontline.mjs';
import {
  findNearestOwlDate,
  isLandTheaterCoord,
  parseOwlKmlUaUnits,
  translateUaUnitNameZh,
} from '../../scripts/sync-owl-units.mjs';
import type { DataManifest, SnapshotFeatureCollection, TacticalYearBundle } from '../types';

const ROOT = path.resolve(__dirname, '..', '..');
const DATA_DIR = path.join(ROOT, 'public', 'data');

describe('v2.0 Offline OSINT data bundle, tactical assets & basemap hygiene', () => {
  const manifest: DataManifest = JSON.parse(
    fs.readFileSync(path.join(DATA_DIR, 'manifest.json'), 'utf8')
  );

  it('covers 2022-02-24 to latest available date with v2.0 schema & tactical summary', () => {
    expect(manifest.schemaVersion).toBe('2.0.0');
    expect(manifest.dateRange.start).toBe('2022-02-24');
    expect(manifest.dateRange.end >= '2026-12-27').toBe(true);
    expect(manifest.snapshotCount).toBe(manifest.snapshots.length);
    expect(manifest.snapshotCount).toBeGreaterThanOrEqual(270);
    expect(manifest.ukraine1991AreaKm2).toBe(UKRAINE_1991_AREA_KM2);
    expect(manifest.tacticalSummary?.totalRuEnemyUnits).toBeGreaterThan(20000);
    expect(manifest.tacticalSummary?.totalAttackArrows).toBeGreaterThan(5000);
    expect(manifest.tacticalSummary?.owlSnapshotCount).toBeGreaterThanOrEqual(10);
  });

  it('preserves individual control-zone polygons with attributes and valid tactical-YYYY.json chunks', () => {
    const latestYear = manifest.years[manifest.years.length - 1];
    const latestSnapChunk: Record<string, SnapshotFeatureCollection> = JSON.parse(
      fs.readFileSync(path.join(DATA_DIR, `snapshots-${latestYear}.json`), 'utf8')
    );
    const latestTacChunk: TacticalYearBundle = JSON.parse(
      fs.readFileSync(path.join(DATA_DIR, `tactical-${latestYear}.json`), 'utf8')
    );

    const endFc = latestSnapChunk[manifest.dateRange.end];
    expect(endFc?.type).toBe('FeatureCollection');
    // Individual polygons preserved (no longer squashed into <= 5 anonymous MultiPolygons)
    expect(endFc.features.length).toBeGreaterThan(15);
    expect(endFc.features.every((f) => Boolean(f.properties?.id && f.properties?.zone))).toBe(true);

    const computedEnd = calculateZoneAreasKm2(endFc);
    const manifestEnd = manifest.snapshots[manifest.snapshots.length - 1].stats;
    expect(Math.abs(computedEnd.pre2022 - manifestEnd.pre2022Km2)).toBeLessThanOrEqual(10);
    expect(Math.abs(computedEnd.occupied - manifestEnd.occupiedKm2)).toBeLessThanOrEqual(10);

    const tacFrame = latestTacChunk.frames[manifest.dateRange.end];
    expect(tacFrame).toBeDefined();
    expect(tacFrame.ruUnits.length).toBeGreaterThan(100);
    expect(tacFrame.arrows.length).toBeGreaterThan(20);
    expect(tacFrame.owlDate).toBeTruthy();
    expect((latestTacChunk.owlSnapshots[tacFrame.owlDate!] || []).length).toBeGreaterThan(50);
  });

  it('excludes USA dirty data from countries.geojson and ships waterbodies.geojson reservoirs', () => {
    const countries: FeatureCollection = JSON.parse(
      fs.readFileSync(path.join(DATA_DIR, 'geo', 'countries.geojson'), 'utf8')
    );
    const hasUsa = countries.features.some(
      (f) => f.properties?.iso === 'USA' || /United States/i.test(String(f.properties?.nameEn || ''))
    );
    expect(hasUsa).toBe(false);

    const waterbodies: FeatureCollection = JSON.parse(
      fs.readFileSync(path.join(DATA_DIR, 'geo', 'waterbodies.geojson'), 'utf8')
    );
    expect(waterbodies.type).toBe('FeatureCollection');
    expect(waterbodies.features.length).toBeGreaterThanOrEqual(6);
  });
});

describe('Zero-overlap net territorial diff with Kursk crossBorder accounting', () => {
  const mkPoly = (minX: number, minY: number, maxX: number, maxY: number, zone: 'occupied' | 'crossBorder'): Feature<Polygon, { id: string; zone: 'occupied' | 'crossBorder' }> => ({
    type: 'Feature',
    properties: { id: `${zone}-${minX}`, zone },
    geometry: {
      type: 'Polygon',
      coordinates: [
        [
          [minX, minY],
          [maxX, minY],
          [maxX, maxY],
          [minX, maxY],
          [minX, minY],
        ],
      ],
    },
  });

  it('computes net changes for Ukraine occupied AND Kursk crossBorder separately without mixing', () => {
    const snapA: SnapshotFeatureCollection = {
      type: 'FeatureCollection',
      features: [
        mkPoly(35.0, 48.0, 36.0, 49.0, 'occupied'),
        mkPoly(35.0, 51.1, 35.4, 51.3, 'crossBorder'), // Initial smaller Kursk salient
      ],
    };
    const snapB: SnapshotFeatureCollection = {
      type: 'FeatureCollection',
      features: [
        mkPoly(35.5, 48.0, 37.0, 49.0, 'occupied'), // RU gained east, UA recaptured west
        mkPoly(35.0, 51.1, 35.8, 51.4, 'crossBorder'), // UA expanded Kursk salient
      ],
    };

    const diff = computeNetTerritorialDiff('2024-08-06', snapA, '2024-08-20', snapB);
    expect(diff.ukraineRuGainKm2).toBeGreaterThan(7000);
    expect(diff.ukraineUaGainKm2).toBeGreaterThan(3500);
    expect(diff.crossBorderBKm2).toBeGreaterThan(diff.crossBorderAKm2);
    expect(diff.crossBorderDeltaKm2).toBeGreaterThan(0);
    expect(diff.uaKurskGainKm2).toBeGreaterThan(0);
    expect(diff.ruKurskRecaptureKm2).toBe(0);
    expect(diff.uaGainKm2).toBe(diff.ukraineUaGainKm2 + diff.uaKurskGainKm2);
    expect(diff.unchangedFc.features.length).toBeGreaterThanOrEqual(2);
    expect(diff.maxChangeBbox).not.toBeNull();
    expect(diff.maxChangeBbox!).toHaveLength(4);
  });

  it('computes accurate geodesic distance between Kyiv and Kharkiv (~410 km)', () => {
    const dist = calculateGeodesicDistanceKm([
      [30.5234, 50.4501],
      [36.2304, 49.9935],
    ]);
    expect(dist.segmentsKm).toHaveLength(1);
    expect(dist.totalKm).toBeGreaterThan(395);
    expect(dist.totalKm).toBeLessThan(430);
  });
});

describe('Location History Time Machine & Oblast Inspector', () => {
  const makeSnap = (zone: 'occupied' | 'liberated' | 'contested' | null): SnapshotFeatureCollection => ({
    type: 'FeatureCollection',
    features: zone
      ? [
          {
            type: 'Feature',
            properties: { id: `z-${zone}`, zone },
            geometry: {
              type: 'Polygon',
              coordinates: [
                [
                  [32.0, 46.5],
                  [33.0, 46.5],
                  [33.0, 47.0],
                  [32.0, 47.0],
                  [32.0, 46.5],
                ],
              ],
            },
          },
        ]
      : [],
  });

  it('tracks full chronological control transitions for a coordinate (UA -> RU -> Liberated)', () => {
    const snaps: Record<string, SnapshotFeatureCollection> = {
      '2022-02-24': makeSnap(null),
      '2022-03-03': makeSnap('occupied'),
      '2022-06-01': makeSnap('occupied'),
      '2022-11-11': makeSnap('liberated'),
      '2023-01-01': makeSnap('liberated'),
    };
    const metaList = Object.keys(snaps).map((date) => ({
      date,
      year: date.slice(0, 4),
      dsmId: null,
      source: 'test',
      note: null,
      stats: {
        pre2022Km2: 0,
        occupiedKm2: 0,
        liberatedKm2: 0,
        contestedKm2: 0,
        crossBorderKm2: 0,
        totalRuKm2: 0,
        pctOfUkraine: 0,
        deltaFromStartKm2: 0,
        deltaFromPrevMonthKm2: 0,
        prevMonthDate: date,
      },
    }));

    const { transitions, scannedCount } = computePointControlHistory(
      [32.5, 46.75],
      metaList,
      (d) => snaps[d] ?? null,
      true
    );
    expect(scannedCount).toBe(5);
    expect(transitions.map((t) => `${t.date}:${t.state}`)).toEqual([
      '2022-02-24:ukraine',
      '2022-03-03:occupied',
      '2022-11-11:liberated',
    ]);
  });

  it('computes distance to active frontline and per-oblast Russian-controlled stats', () => {
    const snap = makeSnap('occupied');
    const dist = computeDistanceToFrontlineKm([31.5, 46.75], snap);
    expect(dist).not.toBeNull();
    expect(dist!).toBeGreaterThan(30);
    expect(dist!).toBeLessThan(45);

    const oblast: Feature<Polygon> = {
      type: 'Feature',
      properties: { id: 'UKR-KHE', nameZh: '赫尔松州', nameEn: 'Kherson' },
      geometry: {
        type: 'Polygon',
        coordinates: [
          [
            [32.0, 46.5],
            [34.0, 46.5],
            [34.0, 47.0],
            [32.0, 47.0],
            [32.0, 46.5],
          ],
        ],
      },
    };
    const stats = computeOblastStats(oblast, '2022-06-01', snap, '2022-02-24', makeSnap(null));
    expect(stats.ruControlledPct).toBeGreaterThan(45);
    expect(stats.ruControlledPct).toBeLessThan(55);
    expect(stats.delta30dKm2).toBe(stats.ruControlledKm2);
    expect(compassBearingToZh(315)).toContain('西北');
  });
});

describe('DeepStateMap & Project Owl tactical parsers + milsymbol mapping', () => {
  it('parses DeepStateMap 16-compass arrows and RU units/HQs/airfields accurately', () => {
    expect(parseDsmArrowBearing('arrow_1')).toBe(0);
    expect(parseDsmArrowBearing('arrow_5')).toBe(90);
    expect(parseDsmArrowBearing('arrow_9')).toBe(180);
    expect(parseDsmArrowBearing('arrow_13')).toBe(270);
    expect(parseDsmArrowBearing('arrow_15')).toBe(315);
    expect(parseDsmArrowBearing('arrow_16')).toBe(337.5);
    expect(parseDsmArrowBearing('arrow_99')).toBeNull();

    expect(translateRuUnitNameZh('41st Combined Arms Army', 'hq')).toContain('41');
    expect(translateRuUnitNameZh('Saki airfield. 43rd Fighter Aviation Regiment', 'airport')).toContain('萨基机场');

    const mockDsm = {
      type: 'FeatureCollection',
      features: [
        {
          type: 'Feature',
          properties: {
            name: '41-ша ЗА /// 41st Combined Arms Army /// geoJSON.units.army.41',
            description: '{icon=headquarter}',
          },
          geometry: { type: 'Point', coordinates: [37.5, 48.2] },
        },
        {
          type: 'Feature',
          properties: {
            name: '127-ма ОМСБр /// 127th Separate Motorized Rifle Brigade',
            description: '{icon=enemy}',
          },
          geometry: { type: 'Point', coordinates: [37.1, 48.1] },
        },
        {
          type: 'Feature',
          properties: {
            name: 'Напрямок удару /// Direction of attack',
            description: '{icon=arrow_15}',
          },
          geometry: { type: 'Point', coordinates: [36.9, 48.2] },
        },
      ],
    };

    const parsed = extractDsmTacticalPoints(mockDsm, '2026-12-27');
    expect(parsed.ruUnits).toHaveLength(2);
    expect(parsed.arrows).toHaveLength(1);
    expect(parsed.arrows[0].bearing).toBe(315);
    expect(getUnitMilIconId(parsed.ruUnits[0])).toBe('ms-ru-hq-army');
    expect(getUnitTierRank(parsed.ruUnits[0])).toBe(1);
    expect(getUnitMilIconId(parsed.ruUnits[1])).toBe('ms-ru-bde');
    expect(getUnitTierRank(parsed.ruUnits[1])).toBe(2);
  });

  it('parses Project Owl KML Ukrainian brigades and filters Black Sea parking coords', () => {
    expect(isLandTheaterCoord(37.26, 48.58)).toBe(true);
    expect(isLandTheaterCoord(29.85, 43.17)).toBe(false); // Black Sea parking

    expect(translateUaUnitNameZh('47th Mechanized Brigade "Magura"')).toContain('47');
    expect(translateUaUnitNameZh('1st Assault Regiment "Da Vinci"')).toContain('达芬奇');

    const sampleKml = `<?xml version="1.0"?>
      <kml><Document>
        <Folder>
          <name>Ukrainian Unit Positions</name>
          <Placemark>
            <name>47th Separate Mechanized Brigade</name>
            <Point><coordinates>35.27,51.19,0</coordinates></Point>
          </Placemark>
          <Placemark>
            <name>Parked Reserve Brigade</name>
            <Point><coordinates>29.85,43.17,0</coordinates></Point>
          </Placemark>
        </Folder>
      </Document></kml>`;

    const uaUnits = parseOwlKmlUaUnits(sampleKml, '2024-08-20');
    expect(uaUnits).toHaveLength(1);
    expect(uaUnits[0].side).toBe('UA');
    expect(uaUnits[0].source).toBe('Project Owl');
    expect(uaUnits[0].echelon).toBe('brigade');
    expect(getUnitMilIconId(uaUnits[0])).toBe('ms-ua-bde');

    expect(findNearestOwlDate('2024-08-18', ['2024-07-20', '2024-08-20', '2024-09-20'])).toBe('2024-08-20');
    expect(findNearestOwlDate('2022-05-01', ['2022-12-08', '2023-01-16'])).toBeNull();
  });
});

describe('14 Decisive Campaigns & bilingual alias place search', () => {
  it('provides 12~15 deep structured campaigns with valid replay intervals and bboxes', () => {
    expect(CAMPAIGNS.length).toBeGreaterThanOrEqual(12);
    expect(CAMPAIGNS.length).toBeLessThanOrEqual(15);

    const validPhaseIds = new Set(WAR_PHASES.map((p) => p.id));
    for (const c of CAMPAIGNS) {
      expect(validPhaseIds.has(c.phaseId)).toBe(true);
      expect(c.startDate <= c.endDate).toBe(true);
      expect(c.ruForcesZh.length).toBeGreaterThanOrEqual(2);
      expect(c.uaForcesZh.length).toBeGreaterThanOrEqual(2);
      expect(c.timeline.length).toBeGreaterThanOrEqual(3);
      expect(c.sources.length).toBeGreaterThanOrEqual(1);
      expect(c.bbox[0]).toBeLessThan(c.bbox[2]);
      expect(c.bbox[1]).toBeLessThan(c.bbox[3]);
    }

    const kursk = CAMPAIGNS.find((c) => c.id === 'kursk-cross-border-2024')!;
    expect(isCampaignActiveAtDate(kursk, '2024-08-20')).toBe(true);
    expect(isCampaignActiveAtDate(kursk, '2023-06-01')).toBe(false);
  });

  it('matches bilingual & historical Chinese aliases and zoom-tiered place visibility', () => {
    expect(searchPlaces(PLACES, '红军城')[0]?.id).toBe('pokrovsk');
    expect(searchPlaces(PLACES, '阿特木斯克')[0]?.id).toBe('bakhmut');
    expect(searchPlaces(PLACES, '红利曼')[0]?.id).toBe('lyman');
    expect(searchPlaces(PLACES, '俄勒霍夫')[0]?.id).toBe('orikhiv');
    expect(searchPlaces(PLACES, '苏贾')[0]?.id).toBe('sudzha');

    expect(getPlaceMinZoom(1)).toBeLessThan(7.5);
    expect(getPlaceMinZoom(2)).toBe(7.5);
    expect(getPlaceMinZoom(3)).toBe(9.5);

    const pokrovsk = PLACES.find((p) => p.id === 'pokrovsk')!;
    expect(isPlaceVisibleAtZoom(pokrovsk, 6.0)).toBe(false);
    expect(isPlaceVisibleAtZoom(pokrovsk, 11.0)).toBe(true);
    expect(getPhaseForDate('2024-08-20').id).toBe('kursk-offensive');
  });
});

import area from '@turf/area';
import difference from '@turf/difference';
import union from '@turf/union';
import length from '@turf/length';
import { featureCollection, lineString } from '@turf/helpers';
import type { Feature, FeatureCollection, MultiPolygon, Polygon } from 'geojson';
import type { CompareDiffResult, PlaceItem, SnapshotFeatureCollection, ZoneType } from '../types';

export const UKRAINE_1991_AREA_KM2 = 603550;

export function calculateZoneAreasKm2(fc: SnapshotFeatureCollection): Record<ZoneType, number> {
  const totals: Record<ZoneType, number> = {
    pre2022: 0,
    occupied: 0,
    liberated: 0,
    contested: 0,
    crossBorder: 0,
  };

  for (const feat of fc.features) {
    const zone = feat.properties?.zone;
    if (!zone || !(zone in totals)) continue;
    const km2 = area(feat) / 1e6;
    if (Number.isFinite(km2) && km2 > 0) {
      totals[zone] += km2;
    }
  }

  return {
    pre2022: Math.round(totals.pre2022),
    occupied: Math.round(totals.occupied),
    liberated: Math.round(totals.liberated),
    contested: Math.round(totals.contested),
    crossBorder: Math.round(totals.crossBorder),
  };
}

export function calculateGeodesicDistanceKm(points: [number, number][]): {
  totalKm: number;
  segmentsKm: number[];
} {
  if (points.length < 2) {
    return { totalKm: 0, segmentsKm: [] };
  }
  const segmentsKm: number[] = [];
  let totalKm = 0;
  for (let i = 1; i < points.length; i++) {
    const seg = length(lineString([points[i - 1], points[i]]), { units: 'kilometers' });
    const rounded = Math.round(seg * 10) / 10;
    segmentsKm.push(rounded);
    totalKm += seg;
  }
  return {
    totalKm: Math.round(totalKm * 10) / 10,
    segmentsKm,
  };
}

function mergeRussianControlPolygon(
  fc: SnapshotFeatureCollection
): Feature<Polygon | MultiPolygon> | null {
  const ruFeatures: Feature<Polygon | MultiPolygon>[] = [];
  for (const feat of fc.features) {
    const zone = feat.properties?.zone;
    if (zone !== 'pre2022' && zone !== 'occupied') continue;
    if (feat.geometry.type === 'Polygon' || feat.geometry.type === 'MultiPolygon') {
      ruFeatures.push({
        type: 'Feature',
        properties: {},
        geometry: feat.geometry,
      });
    }
  }
  if (ruFeatures.length === 0) return null;
  if (ruFeatures.length === 1) return ruFeatures[0];

  try {
    const merged = union(featureCollection(ruFeatures));
    if (merged) return merged;
  } catch {
    // Fallback: assemble MultiPolygon coordinates directly
  }

  const coords: Polygon['coordinates'][] = [];
  for (const f of ruFeatures) {
    if (f.geometry.type === 'Polygon') coords.push(f.geometry.coordinates);
    else coords.push(...f.geometry.coordinates);
  }
  return {
    type: 'Feature',
    properties: {},
    geometry: { type: 'MultiPolygon', coordinates: coords },
  };
}

/**
 * Computes exact net territorial changes between Date A and Date B using Turf.js
 * polygon difference:
 * - ruGain = RuControl(B) \ RuControl(A) (Russian newly occupied area between A and B)
 * - uaGain = RuControl(A) \ RuControl(B) (Ukrainian recaptured area between A and B)
 */
export function computeNetTerritorialDiff(
  dateA: string,
  fcA: SnapshotFeatureCollection,
  dateB: string,
  fcB: SnapshotFeatureCollection
): CompareDiffResult {
  const polyA = mergeRussianControlPolygon(fcA);
  const polyB = mergeRussianControlPolygon(fcB);

  const emptyFc: FeatureCollection = featureCollection([]);

  if (!polyA && !polyB) {
    return {
      dateA,
      dateB,
      ruGainKm2: 0,
      uaGainKm2: 0,
      netRuChangeKm2: 0,
      ruGainFc: emptyFc,
      uaGainFc: emptyFc,
    };
  }

  let ruGainFeature: Feature<Polygon | MultiPolygon> | null = null;
  let uaGainFeature: Feature<Polygon | MultiPolygon> | null = null;

  if (polyB && !polyA) {
    ruGainFeature = polyB;
  } else if (polyA && !polyB) {
    uaGainFeature = polyA;
  } else if (polyA && polyB) {
    try {
      ruGainFeature = difference(featureCollection([polyB, polyA]));
    } catch {
      ruGainFeature = null;
    }
    try {
      uaGainFeature = difference(featureCollection([polyA, polyB]));
    } catch {
      uaGainFeature = null;
    }
  }

  const ruGainKm2 = ruGainFeature ? Math.round(area(ruGainFeature) / 1e6) : 0;
  const uaGainKm2 = uaGainFeature ? Math.round(area(uaGainFeature) / 1e6) : 0;

  return {
    dateA,
    dateB,
    ruGainKm2,
    uaGainKm2,
    netRuChangeKm2: ruGainKm2 - uaGainKm2,
    ruGainFc: ruGainFeature
      ? featureCollection([
          { ...ruGainFeature, properties: { diffType: 'ruGain', km2: ruGainKm2 } },
        ])
      : emptyFc,
    uaGainFc: uaGainFeature
      ? featureCollection([
          { ...uaGainFeature, properties: { diffType: 'uaGain', km2: uaGainKm2 } },
        ])
      : emptyFc,
  };
}

export function searchPlaces(places: PlaceItem[], query: string, limit = 8): PlaceItem[] {
  const q = query.trim().toLowerCase();
  if (!q) return places.slice(0, limit);

  const scored: { item: PlaceItem; score: number }[] = [];
  for (const p of places) {
    const zh = p.nameZh.toLowerCase();
    const en = p.nameEn.toLowerCase();
    const reg = p.regionZh.toLowerCase();
    const aliases = p.aliases.map((a) => a.toLowerCase());

    let score = 0;
    if (zh === q || en === q || aliases.includes(q)) score = 100;
    else if (zh.startsWith(q) || en.startsWith(q)) score = 80;
    else if (aliases.some((a) => a.startsWith(q))) score = 70;
    else if (zh.includes(q) || en.includes(q)) score = 55;
    else if (aliases.some((a) => a.includes(q))) score = 45;
    else if (reg.includes(q)) score = 25;

    if (score > 0) {
      // Slight preference for higher-tier landmarks on ties
      scored.push({ item: p, score: score + (4 - p.tier) });
    }
  }

  return scored
    .sort((a, b) => b.score - a.score)
    .slice(0, limit)
    .map((s) => s.item);
}

export function getPlaceMinZoom(tier: PlaceItem['tier']): number {
  if (tier === 1) return 4.2;
  if (tier === 2) return 7.5;
  return 9.5;
}

export function isPlaceVisibleAtZoom(place: PlaceItem, zoom: number): boolean {
  if (place.kind === 'water') return zoom >= 9.5;
  return zoom >= getPlaceMinZoom(place.tier);
}

export function formatNumber(val: number): string {
  return Math.round(val).toLocaleString('en-US');
}

export function formatSignedKm2(val: number): string {
  const rounded = Math.round(val);
  const sign = rounded > 0 ? '+' : '';
  return `${sign}${rounded.toLocaleString('en-US')} km²`;
}

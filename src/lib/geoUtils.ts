import area from '@turf/area';
import bbox from '@turf/bbox';
import difference from '@turf/difference';
import union from '@turf/union';
import length from '@turf/length';
import { featureCollection, lineString } from '@turf/helpers';
import type { Feature, MultiPolygon, Polygon } from 'geojson';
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

export function mergeZonesPolygon(
  fc: SnapshotFeatureCollection,
  zones: ZoneType[]
): Feature<Polygon | MultiPolygon> | null {
  const zoneSet = new Set(zones);
  const matching: Feature<Polygon | MultiPolygon>[] = [];
  for (const feat of fc.features) {
    const zone = feat.properties?.zone;
    if (!zone || !zoneSet.has(zone)) continue;
    if (feat.geometry.type === 'Polygon' || feat.geometry.type === 'MultiPolygon') {
      matching.push({
        type: 'Feature',
        properties: {},
        geometry: feat.geometry,
      });
    }
  }
  if (matching.length === 0) return null;
  if (matching.length === 1) return matching[0];

  try {
    const merged = union(featureCollection(matching));
    if (merged) return merged;
  } catch {
    // Fallback: assemble MultiPolygon coordinates directly
  }

  const coords: Polygon['coordinates'][] = [];
  for (const f of matching) {
    if (f.geometry.type === 'Polygon') coords.push(f.geometry.coordinates);
    else coords.push(...f.geometry.coordinates);
  }
  return {
    type: 'Feature',
    properties: {},
    geometry: { type: 'MultiPolygon', coordinates: coords },
  };
}

function safeDiff(
  a: Feature<Polygon | MultiPolygon> | null,
  b: Feature<Polygon | MultiPolygon> | null
): Feature<Polygon | MultiPolygon> | null {
  if (!a) return null;
  if (!b) return a;
  try {
    return difference(featureCollection([a, b]));
  } catch {
    return null;
  }
}

function findLargestChangeBbox(
  features: Feature<Polygon | MultiPolygon>[]
): [number, number, number, number] | null {
  let bestPoly: Feature<Polygon> | null = null;
  let bestKm2 = 0;

  for (const f of features) {
    if (!f?.geometry) continue;
    if (f.geometry.type === 'Polygon') {
      const km2 = area(f) / 1e6;
      if (km2 > bestKm2) {
        bestKm2 = km2;
        bestPoly = f as Feature<Polygon>;
      }
    } else if (f.geometry.type === 'MultiPolygon') {
      for (const coords of f.geometry.coordinates) {
        const sub: Feature<Polygon> = {
          type: 'Feature',
          properties: {},
          geometry: { type: 'Polygon', coordinates: coords },
        };
        const km2 = area(sub) / 1e6;
        if (km2 > bestKm2) {
          bestKm2 = km2;
          bestPoly = sub;
        }
      }
    }
  }

  if (!bestPoly) return null;
  const b = bbox(bestPoly);
  // Ensure minimum span (~0.35 deg) so fitBounds doesn't zoom absurdly close on small changes
  const padX = Math.max(0.18, (b[2] - b[0]) * 0.25);
  const padY = Math.max(0.14, (b[3] - b[1]) * 0.25);
  return [b[0] - padX, b[1] - padY, b[2] + padX, b[3] + padY];
}

/**
 * Computes zero-overlap net territorial changes between Date A and Date B using Turf.js:
 * - Inside Ukraine:
 *     ukraineRuGain = RuControl(B) \ RuControl(A)
 *     ukraineUaGain = RuControl(A) \ RuControl(B)
 * - Cross-border Kursk salient (independently accounted, never mixed with RU-occupied Ukraine):
 *     uaKurskGain      = CrossBorder(B) \ CrossBorder(A)  (UA cross-border advance)
 *     ruKurskRecapture = CrossBorder(A) \ CrossBorder(B)  (RU recapture of Kursk salient)
 * - Also computes faded gray unchanged baseline (`unchangedFc`) and `maxChangeBbox`
 *   for one-click camera focus to the largest changed theater sector.
 */
export function computeNetTerritorialDiff(
  dateA: string,
  fcA: SnapshotFeatureCollection,
  dateB: string,
  fcB: SnapshotFeatureCollection
): CompareDiffResult {
  const ruPolyA = mergeZonesPolygon(fcA, ['pre2022', 'occupied']);
  const ruPolyB = mergeZonesPolygon(fcB, ['pre2022', 'occupied']);
  const cbPolyA = mergeZonesPolygon(fcA, ['crossBorder']);
  const cbPolyB = mergeZonesPolygon(fcB, ['crossBorder']);

  const ukrRuGainFeat = safeDiff(ruPolyB, ruPolyA);
  const ukrUaGainFeat = safeDiff(ruPolyA, ruPolyB);

  const uaKurskGainFeat = safeDiff(cbPolyB, cbPolyA);
  const ruKurskRecapFeat = safeDiff(cbPolyA, cbPolyB);

  const ukraineRuGainKm2 = ukrRuGainFeat ? Math.round(area(ukrRuGainFeat) / 1e6) : 0;
  const ukraineUaGainKm2 = ukrUaGainFeat ? Math.round(area(ukrUaGainFeat) / 1e6) : 0;

  const crossBorderAKm2 = cbPolyA ? Math.round(area(cbPolyA) / 1e6) : 0;
  const crossBorderBKm2 = cbPolyB ? Math.round(area(cbPolyB) / 1e6) : 0;
  const crossBorderDeltaKm2 = crossBorderBKm2 - crossBorderAKm2;

  const uaKurskGainKm2 = uaKurskGainFeat ? Math.round(area(uaKurskGainFeat) / 1e6) : 0;
  const ruKurskRecaptureKm2 = ruKurskRecapFeat ? Math.round(area(ruKurskRecapFeat) / 1e6) : 0;

  const ruGainFeatures: Feature<Polygon | MultiPolygon>[] = [];
  if (ukrRuGainFeat && ukraineRuGainKm2 > 0) {
    ruGainFeatures.push({
      ...ukrRuGainFeat,
      properties: { diffType: 'ruGain', sector: 'ukraine', km2: ukraineRuGainKm2 },
    });
  }
  if (ruKurskRecapFeat && ruKurskRecaptureKm2 > 0) {
    ruGainFeatures.push({
      ...ruKurskRecapFeat,
      properties: { diffType: 'ruGain', sector: 'kursk', km2: ruKurskRecaptureKm2 },
    });
  }

  const uaGainFeatures: Feature<Polygon | MultiPolygon>[] = [];
  if (ukrUaGainFeat && ukraineUaGainKm2 > 0) {
    uaGainFeatures.push({
      ...ukrUaGainFeat,
      properties: { diffType: 'uaGain', sector: 'ukraine', km2: ukraineUaGainKm2 },
    });
  }
  if (uaKurskGainFeat && uaKurskGainKm2 > 0) {
    uaGainFeatures.push({
      ...uaKurskGainFeat,
      properties: { diffType: 'uaGain', sector: 'kursk', km2: uaKurskGainKm2 },
    });
  }

  // Unchanged baseline: RuControl(A) minus what UA recaptured, plus unchanged Kursk crossBorder
  const unchangedFeatures: Feature<Polygon | MultiPolygon>[] = [];
  const unchangedRu = ruPolyA ? (ukrUaGainFeat ? safeDiff(ruPolyA, ukrUaGainFeat) : ruPolyA) : null;
  if (unchangedRu) {
    unchangedFeatures.push({ ...unchangedRu, properties: { baseType: 'unchangedRu' } });
  }
  const unchangedCb = cbPolyA ? (ruKurskRecapFeat ? safeDiff(cbPolyA, ruKurskRecapFeat) : cbPolyA) : null;
  if (unchangedCb) {
    unchangedFeatures.push({ ...unchangedCb, properties: { baseType: 'unchangedCrossBorder' } });
  }

  const ruGainKm2 = ukraineRuGainKm2 + ruKurskRecaptureKm2;
  const uaGainKm2 = ukraineUaGainKm2 + uaKurskGainKm2;
  const netRuChangeKm2 = ukraineRuGainKm2 - ukraineUaGainKm2;

  const maxChangeBbox = findLargestChangeBbox([...ruGainFeatures, ...uaGainFeatures]);

  return {
    dateA,
    dateB,
    ruGainKm2,
    uaGainKm2,
    netRuChangeKm2,
    ukraineRuGainKm2,
    ukraineUaGainKm2,
    crossBorderAKm2,
    crossBorderBKm2,
    crossBorderDeltaKm2,
    uaKurskGainKm2,
    ruKurskRecaptureKm2,
    ruGainFc: featureCollection(ruGainFeatures),
    uaGainFc: featureCollection(uaGainFeatures),
    unchangedFc: featureCollection(unchangedFeatures),
    maxChangeBbox,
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

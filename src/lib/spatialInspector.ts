import area from '@turf/area';
import bbox from '@turf/bbox';
import booleanPointInPolygon from '@turf/boolean-point-in-polygon';
import difference from '@turf/difference';
import { featureCollection, point } from '@turf/helpers';
import type { Feature, FeatureCollection, MultiPolygon, Polygon, Position } from 'geojson';
import { mergeZonesPolygon } from './geoUtils';
import type {
  ControlPolygonProps,
  ControlStateLabel,
  OblastInspection,
  PointHistoryTransition,
  SnapshotFeatureCollection,
  SnapshotMeta,
} from '../types';

const ZONE_PRIORITY: Record<ControlStateLabel, number> = {
  pre2022: 5,
  occupied: 4,
  crossBorder: 3,
  contested: 2,
  liberated: 1,
  ukraine: 0,
  outside: -1,
};

export const CONTROL_STATE_LABEL_ZH: Record<ControlStateLabel, string> = {
  pre2022: '2014 战前既控区',
  occupied: '俄军控制区（2022+）',
  contested: '交火争议灰区',
  liberated: '乌军收复控制区',
  crossBorder: '乌军跨境控制区（库尔斯克）',
  ukraine: '乌克兰政府控制区',
  outside: '乌克兰境外区域',
};

const COMPASS_16_ZH = [
  '正北',
  '北偏东',
  '东北',
  '东偏北',
  '正东',
  '东偏南',
  '东南',
  '南偏东',
  '正南',
  '南偏西',
  '西南',
  '西偏南',
  '正西',
  '西偏北',
  '西北',
  '北偏西',
];

export function compassBearingToZh(bearing: number): string {
  const norm = ((bearing % 360) + 360) % 360;
  const idx = Math.round(norm / 22.5) % 16;
  return `${COMPASS_16_ZH[idx]} (${Math.round(norm)}°)`;
}

// Fast bbox cache keyed by Feature object reference for < 8ms 274-frame scans
const bboxCache = new WeakMap<object, [number, number, number, number]>();

function getFeatureBbox(feat: Feature): [number, number, number, number] {
  let b = bboxCache.get(feat);
  if (!b) {
    const raw = bbox(feat);
    b = [raw[0], raw[1], raw[2], raw[3]];
    bboxCache.set(feat, b);
  }
  return b;
}

function pointInFeatureFast(coords: [number, number], feat: Feature): boolean {
  if (!feat.geometry) return false;
  if (feat.geometry.type !== 'Polygon' && feat.geometry.type !== 'MultiPolygon') return false;
  const [minX, minY, maxX, maxY] = getFeatureBbox(feat);
  if (coords[0] < minX || coords[0] > maxX || coords[1] < minY || coords[1] > maxY) {
    return false;
  }
  try {
    return booleanPointInPolygon(point(coords), feat as Feature<Polygon | MultiPolygon>);
  } catch {
    return false;
  }
}

export function findContainingOblast(
  coords: [number, number],
  oblastsFc: FeatureCollection
): Feature<Polygon | MultiPolygon> | null {
  for (const f of oblastsFc.features || []) {
    if (pointInFeatureFast(coords, f)) {
      return f as Feature<Polygon | MultiPolygon>;
    }
  }
  return null;
}

export function classifyPointInSnapshot(
  coords: [number, number],
  snapshotFc: SnapshotFeatureCollection,
  isInsideUkraine: boolean
): {
  state: ControlStateLabel;
  matchedProps: ControlPolygonProps | null;
} {
  let bestState: ControlStateLabel = isInsideUkraine ? 'ukraine' : 'outside';
  let bestProps: ControlPolygonProps | null = null;

  for (const feat of snapshotFc.features || []) {
    const zone = feat.properties?.zone;
    if (!zone) continue;
    if (!pointInFeatureFast(coords, feat)) continue;
    if (ZONE_PRIORITY[zone] > ZONE_PRIORITY[bestState]) {
      bestState = zone;
      bestProps = feat.properties;
    }
  }

  return { state: bestState, matchedProps: bestProps };
}

/**
 * Scan all loaded snapshots chronologically and build the complete control-change
 * timeline ("此地战史时间机器") for any map coordinate.
 */
export function computePointControlHistory(
  coords: [number, number],
  snapshots: SnapshotMeta[],
  getSnapshotByDate: (date: string) => SnapshotFeatureCollection | null,
  isInsideUkraine: boolean
): { transitions: PointHistoryTransition[]; scannedCount: number } {
  const transitions: PointHistoryTransition[] = [];
  let prevState: ControlStateLabel | null = null;
  let scannedCount = 0;

  for (const meta of snapshots) {
    const fc = getSnapshotByDate(meta.date);
    if (!fc) continue;
    scannedCount += 1;

    const { state } = classifyPointInSnapshot(coords, fc, isInsideUkraine);
    // Normalize 'liberated' after initial Ukrainian control when never previously occupied
    // so history reads clearly (e.g., 乌控 -> 俄占 -> 乌收复)
    let normalizedState: ControlStateLabel = state;
    if (state === 'liberated' && prevState === null) {
      normalizedState = 'ukraine';
    } else if (state === 'liberated' && prevState === 'ukraine') {
      normalizedState = 'ukraine';
    }

    if (normalizedState !== prevState) {
      transitions.push({
        date: meta.date,
        state: normalizedState,
        labelZh: CONTROL_STATE_LABEL_ZH[normalizedState],
      });
      prevState = normalizedState;
    }
  }

  return { transitions, scannedCount };
}

function haversineKm(lon1: number, lat1: number, lon2: number, lat2: number): number {
  const R = 6371.0088;
  const toRad = Math.PI / 180;
  const dLat = (lat2 - lat1) * toRad;
  const dLon = (lon2 - lon1) * toRad;
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos(lat1 * toRad) * Math.cos(lat2 * toRad) * Math.sin(dLon / 2) * Math.sin(dLon / 2);
  return 2 * R * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

function pointToSegmentApproxKm(p: [number, number], a: Position, b: Position): number {
  const cosLat = Math.cos(((p[1] + a[1]) * 0.5 * Math.PI) / 180);
  const px = p[0] * cosLat;
  const py = p[1];
  const ax = a[0] * cosLat;
  const ay = a[1];
  const bx = b[0] * cosLat;
  const by = b[1];
  const dx = bx - ax;
  const dy = by - ay;
  const lenSq = dx * dx + dy * dy;
  let t = 0;
  if (lenSq > 0) {
    t = Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / lenSq));
  }
  const projLon = a[0] + t * (b[0] - a[0]);
  const projLat = a[1] + t * (b[1] - a[1]);
  return haversineKm(p[0], p[1], projLon, projLat);
}

/**
 * Compute shortest geodesic distance (km) from any coordinate to the nearest active
 * frontline perimeter (occupied / contested / crossBorder boundary rings).
 */
export function computeDistanceToFrontlineKm(
  coords: [number, number],
  snapshotFc: SnapshotFeatureCollection
): number | null {
  let minKm = Infinity;

  const scanRings = (rings: Position[][]) => {
    for (const ring of rings) {
      for (let i = 0; i < ring.length - 1; i++) {
        const d = pointToSegmentApproxKm(coords, ring[i], ring[i + 1]);
        if (d < minKm) minKm = d;
      }
    }
  };

  for (const feat of snapshotFc.features || []) {
    const zone = feat.properties?.zone;
    if (zone !== 'occupied' && zone !== 'contested' && zone !== 'crossBorder' && zone !== 'pre2022') {
      continue;
    }
    if (feat.geometry.type === 'Polygon') {
      scanRings(feat.geometry.coordinates);
    } else if (feat.geometry.type === 'MultiPolygon') {
      for (const poly of feat.geometry.coordinates) {
        scanRings(poly);
      }
    }
  }

  if (!Number.isFinite(minKm)) return null;
  return Math.round(minKm * 10) / 10;
}

/**
 * Compute exact Russian-controlled area (km²), percentage, and 30-day net change
 * inside any single Ukrainian oblast using Turf.js polygon difference:
 *   ruControlledKm2 = oblastKm2 - area(oblast \ ruControlPolygon)
 */
export function computeOblastStats(
  oblastFeature: Feature<Polygon | MultiPolygon>,
  date: string,
  currentSnapshot: SnapshotFeatureCollection,
  prevMonthDate: string,
  prevMonthSnapshot: SnapshotFeatureCollection | null
): OblastInspection {
  const totalKm2 = Math.round(area(oblastFeature) / 1e6);
  const calcRuInside = (snap: SnapshotFeatureCollection | null): number => {
    if (!snap) return 0;
    const ruPoly = mergeZonesPolygon(snap, ['pre2022', 'occupied']);
    if (!ruPoly) return 0;
    try {
      const remainingUa = difference(featureCollection([oblastFeature, ruPoly]));
      if (!remainingUa) return totalKm2;
      const uaKm2 = area(remainingUa) / 1e6;
      return Math.max(0, Math.min(totalKm2, Math.round(totalKm2 - uaKm2)));
    } catch {
      return 0;
    }
  };

  const ruControlledKm2 = calcRuInside(currentSnapshot);
  const prevRuKm2 = prevMonthSnapshot ? calcRuInside(prevMonthSnapshot) : ruControlledKm2;
  const ruControlledPct =
    totalKm2 > 0 ? Math.round((ruControlledKm2 / totalKm2) * 1000) / 10 : 0;

  return {
    kind: 'oblast',
    id: String(oblastFeature.properties?.id || oblastFeature.properties?.nameEn || 'oblast'),
    nameZh: String(oblastFeature.properties?.nameZh || oblastFeature.properties?.nameEn || '乌克兰州'),
    nameEn: String(oblastFeature.properties?.nameEn || ''),
    date,
    totalKm2,
    ruControlledKm2,
    ruControlledPct,
    delta30dKm2: ruControlledKm2 - prevRuKm2,
    prevMonthDate,
  };
}

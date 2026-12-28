import type { Feature, FeatureCollection, LineString, Point, Polygon } from 'geojson';
import type { ForceSide, ThrustArrow, ThrustArrowStyle } from '../types';

export interface ArrowAnchorPoint {
  id: string;
  side: ForceSide;
  style: ThrustArrowStyle;
  labelZh: string;
  coords: [number, number];
}

function evalQuadBezier(
  p0: [number, number],
  p1: [number, number],
  p2: [number, number],
  t: number
): [number, number] {
  const u = 1 - t;
  return [
    u * u * p0[0] + 2 * u * t * p1[0] + t * t * p2[0],
    u * u * p0[1] + 2 * u * t * p1[1] + t * t * p2[1],
  ];
}

function evalCubicBezier(
  p0: [number, number],
  p1: [number, number],
  p2: [number, number],
  p3: [number, number],
  t: number
): [number, number] {
  const u = 1 - t;
  const u2 = u * u;
  const t2 = t * t;
  return [
    u2 * u * p0[0] + 3 * u2 * t * p1[0] + 3 * u * t2 * p2[0] + t2 * t * p3[0],
    u2 * u * p0[1] + 3 * u2 * t * p1[1] + 3 * u * t2 * p2[1] + t2 * t * p3[1],
  ];
}

export function sampleSmoothCurve(waypoints: [number, number][], steps = 28): [number, number][] {
  if (waypoints.length < 2) return waypoints;
  if (waypoints.length === 2) {
    const [a, b] = waypoints;
    const mid: [number, number] = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
    const pts: [number, number][] = [];
    for (let i = 0; i <= steps; i++) {
      pts.push(evalQuadBezier(a, mid, b, i / steps));
    }
    return pts;
  }
  if (waypoints.length === 3) {
    const [p0, p1, p2] = waypoints;
    const pts: [number, number][] = [];
    for (let i = 0; i <= steps; i++) {
      pts.push(evalQuadBezier(p0, p1, p2, i / steps));
    }
    return pts;
  }
  const [p0, p1, p2, p3] = waypoints;
  const pts: [number, number][] = [];
  for (let i = 0; i <= steps; i++) {
    pts.push(evalCubicBezier(p0, p1, p2, p3, i / steps));
  }
  return pts;
}

/**
 * Builds MapLibre-native GeoJSON features for curved operational thrust arrows:
 * - Smooth Bézier shaft LineString
 * - Tip Point with Mercator-compensated clockwise bearing (0..360 deg) for crisp zoom-invariant symbol arrowheads
 * - Geometric chevron Polygon (for geo validation & fallback)
 * - Label anchor coordinates at labelAnchorT along the curve
 */
export function buildThrustArrowsGeoJSON(arrows: ThrustArrow[]): {
  fc: FeatureCollection;
  anchors: ArrowAnchorPoint[];
} {
  const features: Feature<LineString | Polygon | Point>[] = [];
  const anchors: ArrowAnchorPoint[] = [];

  for (const arrow of arrows) {
    const sampled = sampleSmoothCurve(arrow.waypoints, 28);
    if (sampled.length < 4) continue;

    let totalLen = 0;
    for (let i = 1; i < sampled.length; i++) {
      const midLat = ((sampled[i - 1][1] + sampled[i][1]) / 2) * (Math.PI / 180);
      const cosLat = Math.max(0.25, Math.cos(midLat));
      const dx = (sampled[i][0] - sampled[i - 1][0]) * cosLat;
      const dy = sampled[i][1] - sampled[i - 1][1];
      totalLen += Math.hypot(dx, dy);
    }

    const tip = sampled[sampled.length - 1];
    const cosTip = Math.max(0.25, Math.cos((tip[1] * Math.PI) / 180));
    const headLen = Math.max(0.08, Math.min(0.16, totalLen * 0.14));
    const headHalfW = headLen * 0.56;
    const notchDepth = headLen * 0.24;

    const refPt = sampled[Math.max(0, sampled.length - 4)];
    const vx = (tip[0] - refPt[0]) * cosTip;
    const vy = tip[1] - refPt[1];
    const vLen = Math.hypot(vx, vy) || 1;
    const ux = vx / vLen;
    const uy = vy / vLen;
    const px = -uy;
    const py = ux;

    // Clockwise bearing in degrees from North (0 = North, 90 = East, 180 = South, 270 = West)
    const bearingDeg = ((Math.atan2(ux, uy) * 180) / Math.PI + 360) % 360;

    const toGeo = (mx: number, my: number): [number, number] => [
      Number((tip[0] + mx / cosTip).toFixed(4)),
      Number((tip[1] + my).toFixed(4)),
    ];

    const leftWing = toGeo(-ux * headLen + px * headHalfW, -uy * headLen + py * headHalfW);
    const rightWing = toGeo(-ux * headLen - px * headHalfW, -uy * headLen - py * headHalfW);
    const notch = toGeo(-ux * (headLen - notchDepth), -uy * (headLen - notchDepth));
    const tipRounded: [number, number] = [Number(tip[0].toFixed(4)), Number(tip[1].toFixed(4))];

    const shaftCoords: [number, number][] = sampled.map((pt) => [
      Number(pt[0].toFixed(4)),
      Number(pt[1].toFixed(4)),
    ]);

    const iconId = `arrow-head-${arrow.side.toLowerCase()}-${arrow.style}`;

    const commonProps = {
      id: arrow.id,
      phaseId: arrow.phaseId,
      side: arrow.side,
      arrowStyle: arrow.style,
      labelZh: arrow.labelZh,
      bearing: Number(bearingDeg.toFixed(1)),
      iconId,
    };

    features.push({
      type: 'Feature',
      properties: { ...commonProps, kind: 'shaft' },
      geometry: {
        type: 'LineString',
        coordinates: shaftCoords,
      },
    });

    features.push({
      type: 'Feature',
      properties: { ...commonProps, kind: 'head' },
      geometry: {
        type: 'Polygon',
        coordinates: [[tipRounded, leftWing, notch, rightWing, tipRounded]],
      },
    });

    features.push({
      type: 'Feature',
      properties: { ...commonProps, kind: 'tip' },
      geometry: {
        type: 'Point',
        coordinates: tipRounded,
      },
    });

    const anchorT = arrow.labelAnchorT ?? 0.46;
    const anchorIdx = Math.max(
      1,
      Math.min(sampled.length - 2, Math.round(anchorT * (sampled.length - 1)))
    );
    anchors.push({
      id: arrow.id,
      side: arrow.side,
      style: arrow.style,
      labelZh: arrow.labelZh,
      coords: [Number(sampled[anchorIdx][0].toFixed(4)), Number(sampled[anchorIdx][1].toFixed(4))],
    });
  }

  return {
    fc: { type: 'FeatureCollection', features },
    anchors,
  };
}

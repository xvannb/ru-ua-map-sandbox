import type { TacticalArrow, TacticalUnit } from '../src/types';

export function parseDsmArrowBearing(iconTag: string): number | null;
export function translateRuUnitNameZh(nameEn: string, kind?: string): string;
export function extractDsmTacticalPoints(
  rawFc: unknown,
  frameDate: string
): { ruUnits: TacticalUnit[]; arrows: TacticalArrow[] };

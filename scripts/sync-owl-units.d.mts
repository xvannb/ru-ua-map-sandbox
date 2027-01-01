import type { TacticalUnit, UnitEchelon } from '../src/types';

export function extractKmlFromKmz(buf: Buffer): string;
export function isLandTheaterCoord(lng: number, lat: number): boolean;
export function classifyUnitEchelon(name: string): UnitEchelon;
export function translateUaUnitNameZh(nameEn: string): string;
export function parseOwlKmlUaUnits(kmlText: string, snapshotDate: string): TacticalUnit[];
export function findNearestOwlDate(frontlineDate: string, owlDates: string[]): string | null;

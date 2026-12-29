import type { FeatureCollection, Geometry } from 'geojson';

export type ZoneType = 'pre2022' | 'occupied' | 'liberated' | 'contested' | 'crossBorder';

export type BasemapMode = 'light' | 'terrain' | 'satellite' | 'offline';

export type BattleCategory = 'ground' | 'raid' | 'milestone';

export interface SnapshotStats {
  pre2022Km2: number;
  occupiedKm2: number;
  liberatedKm2: number;
  contestedKm2: number;
  crossBorderKm2: number;
  totalRuKm2: number;
  pctOfUkraine: number;
  deltaFromStartKm2: number;
  deltaFromPrevMonthKm2: number;
  prevMonthDate: string;
}

export interface SnapshotMeta {
  date: string;
  year: string;
  dsmId: number | null;
  source: string;
  note: string | null;
  stats: SnapshotStats;
}

export interface DataSourceInfo {
  name: string;
  url: string;
  coverage: string;
  role: string;
}

export interface DataManifest {
  schemaVersion: string;
  generatedAt: string;
  ukraine1991AreaKm2: number;
  dateRange: {
    start: string;
    end: string;
  };
  snapshotCount: number;
  years: string[];
  sources: DataSourceInfo[];
  methodology: string;
  disclaimer: string;
  snapshots: SnapshotMeta[];
}

export type SnapshotFeatureCollection = FeatureCollection<Geometry, { zone: ZoneType }>;

export interface WarPhase {
  id: string;
  labelZh: string;
  shortZh: string;
  labelEn: string;
  startDate: string;
  endDate: string;
  jumpDate: string;
  center: [number, number];
  zoom: number;
  summaryZh: string;
}

export interface BattleSourceLink {
  label: string;
  url: string;
}

export interface BattleEvent {
  id: string;
  date: string;
  endDate?: string;
  nameZh: string;
  nameEn: string;
  category: BattleCategory;
  phaseId: string;
  coords: [number, number];
  zoom: number;
  summaryZh: string;
  significanceZh: string;
  sources: BattleSourceLink[];
}

export interface PlaceItem {
  id: string;
  nameZh: string;
  nameEn: string;
  aliases: string[];
  regionZh: string;
  coords: [number, number];
  zoom: number;
  tier: 1 | 2 | 3; // 1 = capital/major, 2 = oblast/major theater city, 3 = frontline town/landmark
  kind: 'city' | 'frontline' | 'water' | 'border';
}

export interface ReferenceLayerState {
  oblasts: boolean;
  rivers: boolean;
  railways: boolean;
  fortifications: boolean;
  cityLabels: boolean;
  battles: boolean;
  forces: boolean;
  arrows: boolean;
}

export type ForceSide = 'RU' | 'UA';

export type ForceSymbolType = 'infantry' | 'armor' | 'mech' | 'airborne' | 'joint';

export interface ForceUnit {
  id: string;
  phaseId: string;
  side: ForceSide;
  nameZh: string;
  nameEn: string;
  symbolType: ForceSymbolType;
  echelon: 'XXXX' | 'XXX';
  coords: [number, number];
  sectorZh: string;
  missionZh: string;
  periodZh: string;
  priority: 1 | 2;
}

export type ThrustArrowStyle = 'main' | 'withdrawal';

export interface ThrustArrow {
  id: string;
  phaseId: string;
  side: ForceSide;
  style: ThrustArrowStyle;
  labelZh: string;
  waypoints: [number, number][];
  labelAnchorT?: number;
}

export interface PhaseOperations {
  phaseId: string;
  forces: ForceUnit[];
  arrows: ThrustArrow[];
}

export interface CompareDiffResult {
  dateA: string;
  dateB: string;
  ruGainKm2: number;
  uaGainKm2: number;
  netRuChangeKm2: number;
  ruGainFc: FeatureCollection;
  uaGainFc: FeatureCollection;
}

export interface SyncApiResult {
  ok: boolean;
  syncing: boolean;
  updated: boolean;
  previousLatestDate: string;
  latestDate: string;
  snapshotCount: number;
  addedSnapshots: number;
  message: string;
  syncedAt: string;
}

export interface SyncStatusResponse {
  available: boolean;
  syncing: boolean;
  latestDate: string;
  snapshotCount: number;
  lastResult: SyncApiResult | null;
}

export type SyncToastTone = 'success' | 'info' | 'warning' | 'error';

export interface SyncToastState {
  id: number;
  tone: SyncToastTone;
  message: string;
}

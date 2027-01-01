import type { FeatureCollection, Geometry } from 'geojson';

export type ZoneType = 'pre2022' | 'occupied' | 'liberated' | 'contested' | 'crossBorder';

export type BasemapMode = 'light' | 'terrain' | 'satellite' | 'offline';

export type CompareDisplayMode = 'diff' | 'dateA' | 'dateB';

export type DrawerTab = 'overview' | 'campaigns' | 'inspector' | 'layers';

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

export interface TacticalSummaryStats {
  totalRuEnemyUnits: number;
  totalRuHeadquarters: number;
  totalRuAirfields: number;
  totalAttackArrows: number;
  owlSnapshotCount: number;
  owlDateRange: { start: string; end: string } | null;
  latestOwlUaUnits: number;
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
  tacticalSummary?: TacticalSummaryStats;
  sources: DataSourceInfo[];
  methodology: string;
  disclaimer: string;
  snapshots: SnapshotMeta[];
}

export interface ControlPolygonProps {
  id?: string;
  zone: ZoneType;
  name?: string;
  nameZh?: string;
  libDate?: string;
  description?: string;
  km2?: number;
}

export type SnapshotFeatureCollection = FeatureCollection<Geometry, ControlPolygonProps>;

export type UnitEchelon =
  | 'army'
  | 'corps'
  | 'division'
  | 'brigade'
  | 'regiment'
  | 'battalion'
  | 'airfield'
  | 'unit';

export type TacticalUnitKind = 'enemy' | 'hq' | 'airport' | 'ua_unit';

export interface TacticalUnit {
  id: string;
  side: 'RU' | 'UA';
  kind: TacticalUnitKind;
  echelon: UnitEchelon;
  lng: number;
  lat: number;
  nameEn: string;
  nameZh: string;
  source: 'DeepStateMap' | 'Project Owl';
  snapshotDate: string;
}

export interface TacticalArrow {
  id: string;
  lng: number;
  lat: number;
  bearing: number;
  rawIcon: string;
  side: 'RU' | 'UA';
  source: 'DeepStateMap';
}

export interface TacticalFrameRaw {
  owlDate: string | null;
  ruUnits: TacticalUnit[];
  arrows: TacticalArrow[];
}

export interface TacticalYearBundle {
  year: string;
  owlSnapshots: Record<string, TacticalUnit[]>;
  frames: Record<string, TacticalFrameRaw>;
}

export interface ResolvedTacticalFrame {
  date: string;
  owlDate: string | null;
  ruUnits: TacticalUnit[];
  uaUnits: TacticalUnit[];
  arrows: TacticalArrow[];
}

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

export interface CampaignSourceLink {
  label: string;
  url: string;
}

export interface CampaignTimelineStep {
  date: string;
  titleZh: string;
  detailZh: string;
}

export interface CampaignRecord {
  id: string;
  nameZh: string;
  nameEn: string;
  phaseId: string;
  theaterZh: string;
  startDate: string;
  endDate: string;
  peakDate: string;
  coords: [number, number];
  zoom: number;
  bbox: [number, number, number, number];
  resultZh: string;
  areaDeltaZh: string;
  backgroundZh: string;
  ruForcesZh: string[];
  uaForcesZh: string[];
  timeline: CampaignTimelineStep[];
  significanceZh: string;
  sources: CampaignSourceLink[];
}

export interface PlaybackRange {
  campaignId: string;
  campaignNameZh: string;
  startDate: string;
  endDate: string;
  startIndex: number;
  endIndex: number;
}

export interface PlaceItem {
  id: string;
  nameZh: string;
  nameEn: string;
  aliases: string[];
  regionZh: string;
  coords: [number, number];
  zoom: number;
  tier: 1 | 2 | 3;
  kind: 'city' | 'frontline' | 'water' | 'border';
}

export interface ReferenceLayerState {
  oblasts: boolean;
  rivers: boolean;
  railways: boolean;
  fortifications: boolean;
  cityLabels: boolean;
  forces: boolean;
  uaForces: boolean;
  arrows: boolean;
}

export interface CompareDiffResult {
  dateA: string;
  dateB: string;
  ruGainKm2: number;
  uaGainKm2: number;
  netRuChangeKm2: number;
  ukraineRuGainKm2: number;
  ukraineUaGainKm2: number;
  crossBorderAKm2: number;
  crossBorderBKm2: number;
  crossBorderDeltaKm2: number;
  uaKurskGainKm2: number;
  ruKurskRecaptureKm2: number;
  ruGainFc: FeatureCollection;
  uaGainFc: FeatureCollection;
  unchangedFc: FeatureCollection;
  maxChangeBbox: [number, number, number, number] | null;
}

export type ControlStateLabel =
  | 'pre2022'
  | 'occupied'
  | 'contested'
  | 'liberated'
  | 'crossBorder'
  | 'ukraine'
  | 'outside';

export interface PointHistoryTransition {
  date: string;
  state: ControlStateLabel;
  labelZh: string;
}

export interface LocationInspection {
  kind: 'location';
  coords: [number, number];
  date: string;
  oblastId: string | null;
  oblastNameZh: string | null;
  currentState: ControlStateLabel;
  currentLabelZh: string;
  polygonName: string | null;
  polygonNameZh: string | null;
  libDate: string | null;
  description: string | null;
  polygonKm2: number | null;
  distanceToFrontlineKm: number | null;
  history: PointHistoryTransition[];
  historyScannedCount: number;
}

export interface OblastInspection {
  kind: 'oblast';
  id: string;
  nameZh: string;
  nameEn: string;
  date: string;
  totalKm2: number;
  ruControlledKm2: number;
  ruControlledPct: number;
  delta30dKm2: number;
  prevMonthDate: string;
}

export interface UnitInspection {
  kind: 'unit';
  unit: TacticalUnit;
  date: string;
  firstSeenDate?: string;
  lastSeenDate?: string;
  activeFrames?: number;
}

export interface ArrowInspection {
  kind: 'arrow';
  arrow: TacticalArrow;
  date: string;
  compassZh: string;
  oblastNameZh: string | null;
}

export interface PlaceInspection {
  kind: 'place';
  place: PlaceItem;
  date: string;
  currentState: ControlStateLabel;
  currentLabelZh: string;
  distanceToFrontlineKm: number | null;
  history: PointHistoryTransition[];
  historyScannedCount: number;
}

export interface FortificationInspection {
  kind: 'fortification';
  id: string;
  nameZh: string;
  nameEn: string;
  side: string;
  tier: string;
  built: string;
  note: string;
}

export interface InfrastructureInspection {
  kind: 'water' | 'railway';
  nameZh: string;
  nameEn: string;
  detailZh: string;
  coords: [number, number];
}

export type InspectionTarget =
  | LocationInspection
  | OblastInspection
  | UnitInspection
  | ArrowInspection
  | PlaceInspection
  | FortificationInspection
  | InfrastructureInspection;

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

// Legacy compatibility types kept for tests/tools if referenced
export type BattleCategory = 'ground' | 'raid' | 'milestone';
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

import { useCallback, useEffect, useImperativeHandle, useRef, useState, forwardRef } from 'react';
import maplibregl from 'maplibre-gl';
import type { GeoJSONSource } from 'maplibre-gl';
import 'maplibre-gl/dist/maplibre-gl.css';
import { GripVertical, Shield, Target, Zap } from 'lucide-react';
import { renderToStaticMarkup } from 'react-dom/server';
import { buildBaseMapStyle } from '../lib/mapStyle';
import { buildThrustArrowsGeoJSON, type ArrowAnchorPoint } from '../lib/arrowGeometry';
import { getPlaceMinZoom } from '../lib/geoUtils';
import { renderNatoSymbolSvg } from './ForceInfoCard';
import type { StaticGeoBundle } from '../lib/dataLoader';
import type {
  BasemapMode,
  BattleCategory,
  BattleEvent,
  CompareDiffResult,
  ForceUnit,
  PhaseOperations,
  PlaceItem,
  ReferenceLayerState,
  SnapshotFeatureCollection,
} from '../types';
import type { CompareViewMode } from './CompareBar';

export interface MapStageHandle {
  flyTo: (coords: [number, number], zoom?: number) => void;
  resetView: () => void;
}

interface MapStageProps {
  geo: StaticGeoBundle;
  places: PlaceItem[];
  battles: BattleEvent[];
  battleCategoryFilter: BattleCategory | 'all';
  selectedBattleId: string | null;
  phaseOperations: PhaseOperations;
  selectedForceId: string | null;
  currentDate: string;
  activeSnapshot: SnapshotFeatureCollection | null;
  compareActive: boolean;
  compareMode: CompareViewMode;
  compareDateA: string;
  compareDateB: string;
  compareSnapshotA: SnapshotFeatureCollection | null;
  compareSnapshotB: SnapshotFeatureCollection | null;
  compareDiff: CompareDiffResult | null;
  basemapMode: BasemapMode;
  referenceLayers: ReferenceLayerState;
  measureActive: boolean;
  measurePoints: [number, number][];
  searchPin: PlaceItem | null;
  hudLayoutKey: string;
  onAddMeasurePoint: (pt: [number, number]) => void;
  onSelectBattle: (ev: BattleEvent) => void;
  onSelectForce: (unit: ForceUnit) => void;
  onOfflineDetected: (offline: boolean) => void;
}

const DEFAULT_CENTER: [number, number] = [33.4, 48.35];
const DEFAULT_ZOOM = 5.45;

const RIVER_LABELS: { nameZh: string; nameEn: string; coords: [number, number] }[] = [
  { nameZh: '第聂伯河', nameEn: 'Dnieper', coords: [32.35, 49.42] },
  { nameZh: '北顿涅茨河', nameEn: 'S. Donets', coords: [37.92, 48.92] },
  { nameZh: '德涅斯特河', nameEn: 'Dniester', coords: [27.9, 48.45] },
];

const WATER_SEA_LABELS: { nameZh: string; nameEn: string; coords: [number, number] }[] = [
  { nameZh: '黑海', nameEn: 'Black Sea', coords: [31.9, 44.75] },
  { nameZh: '亚速海', nameEn: 'Sea of Azov', coords: [36.4, 46.02] },
];

const ARROW_LAYER_IDS = [
  'arrows-casing',
  'arrows-ru-main-shaft',
  'arrows-ua-main-shaft',
  'arrows-ru-withdrawal-shaft',
  'arrows-ua-withdrawal-shaft',
  'arrows-head-symbol',
];

function createArrowheadImageData(fillHex: string, strokeHex = '#f8f9fa'): ImageData {
  const size = 48;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  ctx.clearRect(0, 0, size, size);
  // Crisp upward-pointing (North = 0 deg) editorial chevron arrowhead
  ctx.beginPath();
  ctx.moveTo(24, 4);
  ctx.lineTo(41, 40);
  ctx.lineTo(24, 32);
  ctx.lineTo(7, 40);
  ctx.closePath();
  ctx.lineJoin = 'round';
  ctx.lineWidth = 4.5;
  ctx.strokeStyle = strokeHex;
  ctx.stroke();
  ctx.fillStyle = fillHex;
  ctx.fill();
  return ctx.getImageData(0, 0, size, size);
}

function registerArrowheadImages(map: maplibregl.Map) {
  const defs: [string, string][] = [
    ['arrow-head-ru-main', '#a81c1c'],
    ['arrow-head-ua-main', '#145199'],
    ['arrow-head-ru-withdrawal', '#8c3333'],
    ['arrow-head-ua-withdrawal', '#235a99'],
  ];
  for (const [id, color] of defs) {
    if (!map.hasImage(id)) {
      map.addImage(id, createArrowheadImageData(color), { pixelRatio: 2 });
    }
  }
}

interface Box {
  x1: number;
  y1: number;
  x2: number;
  y2: number;
}

function boxesIntersect(a: Box, b: Box): boolean {
  return !(a.x2 < b.x1 || a.x1 > b.x2 || a.y2 < b.y1 || a.y1 > b.y2);
}

function measureElementSize(el: HTMLElement, displayMode: string): { w: number; h: number } {
  const cachedW = Number(el.dataset.mw || 0);
  const cachedH = Number(el.dataset.mh || 0);
  if (cachedW > 0 && cachedH > 0) {
    return { w: cachedW, h: cachedH };
  }
  const prevDisplay = el.style.display;
  const prevVis = el.style.visibility;
  el.style.visibility = 'hidden';
  el.style.display = displayMode;
  const w = Math.ceil(el.offsetWidth || el.getBoundingClientRect().width || 84);
  const h = Math.ceil(el.offsetHeight || el.getBoundingClientRect().height || 30);
  el.style.display = prevDisplay;
  el.style.visibility = prevVis;
  if (w > 0 && h > 0) {
    el.dataset.mw = String(w);
    el.dataset.mh = String(h);
  }
  return { w, h };
}

function applyLayerVisibility(
  map: maplibregl.Map,
  basemapMode: BasemapMode,
  layers: ReferenceLayerState,
  compareActive: boolean
) {
  if (!map.isStyleLoaded()) return;
  const setVis = (id: string, visible: boolean) => {
    if (map.getLayer(id)) {
      map.setLayoutProperty(id, 'visibility', visible ? 'visible' : 'none');
    }
  };
  setVis('basemap-light-raster', basemapMode === 'light');
  setVis('basemap-terrain-raster', basemapMode === 'terrain');
  setVis('basemap-satellite-raster', basemapMode === 'satellite');

  setVis('ref-oblasts-line', layers.oblasts);
  setVis('ref-rivers-line', layers.rivers);
  setVis('ref-railways-line', layers.railways);
  setVis('ref-fortifications-line', layers.fortifications);
  setVis('ref-city-dots-t1', layers.cityLabels);
  setVis('ref-city-dots-t2', layers.cityLabels);
  setVis('ref-frontline-dots', layers.cityLabels);

  const arrowsVisible = layers.arrows && !compareActive;
  for (const id of ARROW_LAYER_IDS) {
    setVis(id, arrowsVisible);
  }
}

function updateSourceData(map: maplibregl.Map, sourceId: string, data: GeoJSON.FeatureCollection) {
  const src = map.getSource(sourceId) as GeoJSONSource | undefined;
  if (src) {
    src.setData(data);
  }
}

function buildMeasureFc(points: [number, number][]): GeoJSON.FeatureCollection {
  const features: GeoJSON.Feature[] = points.map((pt, idx) => ({
    type: 'Feature',
    properties: { idx },
    geometry: { type: 'Point', coordinates: pt },
  }));
  if (points.length >= 2) {
    features.push({
      type: 'Feature',
      properties: {},
      geometry: { type: 'LineString', coordinates: points },
    });
  }
  return { type: 'FeatureCollection', features };
}

export const MapStage = forwardRef<MapStageHandle, MapStageProps>(function MapStage(
  {
    geo,
    places,
    battles,
    battleCategoryFilter,
    selectedBattleId,
    phaseOperations,
    selectedForceId,
    currentDate,
    activeSnapshot,
    compareActive,
    compareMode,
    compareDateA,
    compareDateB,
    compareSnapshotA,
    compareSnapshotB,
    compareDiff,
    basemapMode,
    referenceLayers,
    measureActive,
    measurePoints,
    searchPin,
    hudLayoutKey,
    onAddMeasurePoint,
    onSelectBattle,
    onSelectForce,
    onOfflineDetected,
  },
  ref
) {
  const primaryContainerRef = useRef<HTMLDivElement | null>(null);
  const compareContainerRef = useRef<HTMLDivElement | null>(null);
  const primaryMapRef = useRef<maplibregl.Map | null>(null);
  const compareMapRef = useRef<maplibregl.Map | null>(null);

  const battleMarkersRef = useRef<
    {
      marker: maplibregl.Marker;
      el: HTMLButtonElement;
      ev: BattleEvent;
    }[]
  >([]);
  const forceMarkersRef = useRef<
    {
      marker: maplibregl.Marker;
      el: HTMLButtonElement;
      unit: ForceUnit;
    }[]
  >([]);
  const arrowLabelMarkersRef = useRef<
    {
      marker: maplibregl.Marker;
      el: HTMLDivElement;
      anchor: ArrowAnchorPoint;
    }[]
  >([]);
  const labelMarkersRef = useRef<
    {
      marker: maplibregl.Marker;
      el: HTMLDivElement;
      tier: 1 | 2 | 3;
      coords: [number, number];
      kind: string;
    }[]
  >([]);

  const tileErrorCountRef = useRef(0);

  const [primaryReady, setPrimaryReady] = useState(false);
  const [compareReady, setCompareReady] = useState(false);
  const [swipePct, setSwipePct] = useState(50);
  const [draggingSwipe, setDraggingSwipe] = useState(false);
  const [hoverHint, setHoverHint] = useState<string | null>(null);

  const measureActiveRef = useRef(measureActive);
  measureActiveRef.current = measureActive;
  const onAddMeasurePointRef = useRef(onAddMeasurePoint);
  onAddMeasurePointRef.current = onAddMeasurePoint;

  useImperativeHandle(ref, () => ({
    flyTo: (coords: [number, number], zoom = 8.5) => {
      primaryMapRef.current?.flyTo({
        center: coords,
        zoom,
        duration: 850,
        essential: true,
      });
    },
    resetView: () => {
      primaryMapRef.current?.flyTo({
        center: DEFAULT_CENTER,
        zoom: DEFAULT_ZOOM,
        duration: 700,
      });
    },
  }));

  /**
   * Unified screen-space collision avoidance scheduler covering ALL map overlays:
   * HUD panels (measured live from DOM) -> Battle Markers -> Force Badges -> Arrow Labels -> Zoom-Tiered Place/Water Labels.
   * Guarantees zero DOM bounding-box overlap and zero HUD occlusion across 1440x900 & 1280x720.
   */
  const refreshScreenSpaceLayout = useCallback(() => {
    const map = primaryMapRef.current;
    if (!map) return;
    const zoom = map.getZoom();
    const container = map.getContainer();
    const containerRect = container.getBoundingClientRect();
    if (containerRect.width <= 0 || containerRect.height <= 0) return;

    // 1. Live-measure every mounted HUD obstacle box relative to map container (+10px safety margin)
    const hudBoxes: Box[] = [];
    const shell = container.closest('.app-shell') ?? document;
    const hudSelectors = [
      '.top-hud',
      '.stats-dock',
      '.stats-panel',
      '.legend-card',
      '.battle-drawer',
      '.compare-panel',
      '.compare-bar',
      '.timeline-dock',
      '.force-info-card',
      '.measure-hud',
      '.swipe-badge',
      '.sync-toast',
      '.maplibregl-ctrl-bottom-right',
      '.maplibregl-ctrl-bottom-left',
    ];
    for (const sel of hudSelectors) {
      const nodes = shell.querySelectorAll(sel);
      nodes.forEach((node) => {
        const r = node.getBoundingClientRect();
        if (r.width <= 0 || r.height <= 0) return;
        hudBoxes.push({
          x1: r.left - containerRect.left - 10,
          y1: r.top - containerRect.top - 10,
          x2: r.right - containerRect.left + 10,
          y2: r.bottom - containerRect.top + 10,
        });
      });
    }

    const edgePad = 10;
    const isOutOfBoundsOrHud = (b: Box) => {
      if (
        b.x1 < edgePad ||
        b.y1 < edgePad ||
        b.x2 > containerRect.width - edgePad ||
        b.y2 > containerRect.height - edgePad
      ) {
        return true;
      }
      return hudBoxes.some((h) => boxesIntersect(b, h));
    };

    const occupiedBoxes: Box[] = [];
    const overlapsAny = (b: Box) => occupiedBoxes.some((o) => boxesIntersect(b, o));

    // 2. Priority 0 — Battle Markers (20x20 clickable markers, zero overlap with HUD or each other)
    const sortedBattles = [...battleMarkersRef.current].sort((a, b) => {
      const aSel = a.ev.id === selectedBattleId ? 0 : 1;
      const bSel = b.ev.id === selectedBattleId ? 0 : 1;
      if (aSel !== bSel) return aSel - bSel;
      const aPast = a.ev.date <= currentDate ? 0 : 1;
      const bPast = b.ev.date <= currentDate ? 0 : 1;
      return aPast - bPast;
    });

    for (const item of sortedBattles) {
      if (!referenceLayers.battles) {
        item.el.style.display = 'none';
        continue;
      }
      const pt = map.project(item.ev.coords);
      const half = 13; // 20px button + 3px clearance each side
      const box: Box = {
        x1: pt.x - half,
        y1: pt.y - half,
        x2: pt.x + half,
        y2: pt.y + half,
      };
      if (isOutOfBoundsOrHud(box) || overlapsAny(box)) {
        item.el.style.display = 'none';
      } else {
        occupiedBoxes.push(box);
        item.el.style.display = 'flex';
      }
    }

    // 3. Priority 1 — Military Force Disposition Badges (NATO APP-6 cards)
    const sortedForces = [...forceMarkersRef.current].sort((a, b) => {
      const aSel = a.unit.id === selectedForceId ? 0 : 1;
      const bSel = b.unit.id === selectedForceId ? 0 : 1;
      if (aSel !== bSel) return aSel - bSel;
      return a.unit.priority - b.unit.priority;
    });

    const forceOffsets: [number, number][] = [
      [0, 0],
      [0, -26],
      [0, 26],
      [38, 0],
      [-38, 0],
      [34, -24],
      [-34, -24],
      [34, 24],
      [-34, 24],
      [0, -48],
      [0, 48],
      [56, -14],
      [-56, -14],
    ];

    for (const item of sortedForces) {
      if (!referenceLayers.forces || compareActive) {
        item.el.style.display = 'none';
        continue;
      }
      const pt = map.project(item.unit.coords);
      const { w, h } = measureElementSize(item.el, 'inline-flex');
      const halfW = w / 2 + 5;
      const halfH = h / 2 + 5;

      let placed: { offset: [number, number]; box: Box } | null = null;
      for (const [dx, dy] of forceOffsets) {
        const box: Box = {
          x1: pt.x + dx - halfW,
          y1: pt.y + dy - halfH,
          x2: pt.x + dx + halfW,
          y2: pt.y + dy + halfH,
        };
        if (!isOutOfBoundsOrHud(box) && !overlapsAny(box)) {
          placed = { offset: [dx, dy], box };
          break;
        }
      }
      if (!placed) {
        item.el.style.display = 'none';
      } else {
        item.marker.setOffset(placed.offset);
        occupiedBoxes.push(placed.box);
        item.el.style.display = 'inline-flex';
      }
    }

    // 4. Priority 2 — Operational Thrust Arrow Direction Labels
    const arrowOffsets: [number, number][] = [
      [0, -24],
      [0, 24],
      [42, 0],
      [-42, 0],
      [34, -26],
      [-34, -26],
      [34, 26],
      [-34, 26],
      [0, -44],
      [0, 44],
      [64, -18],
      [-64, -18],
      [64, 18],
      [-64, 18],
      [0, 0],
    ];

    for (const item of arrowLabelMarkersRef.current) {
      if (!referenceLayers.arrows || compareActive) {
        item.el.style.display = 'none';
        continue;
      }
      const pt = map.project(item.anchor.coords);
      const { w, h } = measureElementSize(item.el, 'inline-flex');
      const halfW = w / 2 + 4;
      const halfH = h / 2 + 4;

      let placed: { offset: [number, number]; box: Box } | null = null;
      for (const [dx, dy] of arrowOffsets) {
        const box: Box = {
          x1: pt.x + dx - halfW,
          y1: pt.y + dy - halfH,
          x2: pt.x + dx + halfW,
          y2: pt.y + dy + halfH,
        };
        if (!isOutOfBoundsOrHud(box) && !overlapsAny(box)) {
          placed = { offset: [dx, dy], box };
          break;
        }
      }
      if (!placed) {
        item.el.style.display = 'none';
      } else {
        item.marker.setOffset(placed.offset);
        occupiedBoxes.push(placed.box);
        item.el.style.display = 'inline-flex';
      }
    }

    // 5. Priority 3 — Zoom-Tiered Bilingual City, Frontline Town, River & Sea Labels
    const showCities = referenceLayers.cityLabels;
    const showRivers = referenceLayers.rivers;

    for (const item of labelMarkersRef.current) {
      const { marker, el, tier, coords, kind } = item;
      const layerAllowed =
        kind === 'sea' ? true : kind === 'river' ? showRivers && zoom >= 5.2 : showCities;

      const zoomAllowed =
        kind === 'sea'
          ? zoom >= 4.5 && zoom <= 8.5
          : kind === 'river'
          ? zoom >= 5.2
          : zoom >= getPlaceMinZoom(tier);

      if (!layerAllowed || !zoomAllowed) {
        el.style.display = 'none';
        continue;
      }

      const pt = map.project(coords);
      const { w, h } = measureElementSize(el, 'flex');
      const halfW = w / 2 + 5;
      const halfH = h / 2 + 5;

      const candidates: [number, number][] =
        kind === 'sea' || kind === 'river'
          ? [
              [0, 0],
              [0, -28],
              [0, 28],
              [Math.round(halfW + 14), 0],
              [-Math.round(halfW + 14), 0],
            ]
          : [
              [0, -24],
              [0, 24],
              [Math.round(halfW + 14), 0],
              [-Math.round(halfW + 14), 0],
              [0, -40],
              [0, 40],
            ];

      let placed: { offset: [number, number]; box: Box } | null = null;
      for (const [dx, dy] of candidates) {
        const box: Box = {
          x1: pt.x + dx - halfW,
          y1: pt.y + dy - halfH,
          x2: pt.x + dx + halfW,
          y2: pt.y + dy + halfH,
        };
        if (!isOutOfBoundsOrHud(box) && !overlapsAny(box)) {
          placed = { offset: [dx, dy], box };
          break;
        }
      }

      if (!placed) {
        el.style.display = 'none';
      } else {
        marker.setOffset(placed.offset);
        occupiedBoxes.push(placed.box);
        el.style.display = 'flex';
      }
    }
  }, [
    referenceLayers.cityLabels,
    referenceLayers.rivers,
    referenceLayers.battles,
    referenceLayers.forces,
    referenceLayers.arrows,
    selectedBattleId,
    selectedForceId,
    currentDate,
    compareActive,
  ]);

  // Initialize Primary MapLibre GL JS map
  useEffect(() => {
    if (!primaryContainerRef.current) return;
    const style = buildBaseMapStyle(geo, places, basemapMode, referenceLayers);
    const map = new maplibregl.Map({
      container: primaryContainerRef.current,
      style,
      center: DEFAULT_CENTER,
      zoom: DEFAULT_ZOOM,
      minZoom: 4.2,
      maxZoom: 13.5,
      maxBounds: [
        [16.0, 41.0],
        [46.5, 56.5],
      ],
      attributionControl: { compact: true },
    });

    map.addControl(new maplibregl.NavigationControl({ showCompass: false }), 'bottom-right');
    map.addControl(new maplibregl.ScaleControl({ maxWidth: 110, unit: 'metric' }), 'bottom-left');

    map.once('style.load', () => {
      registerArrowheadImages(map);
      setPrimaryReady(true);
    });

    map.on('error', (evt) => {
      const msg = String(evt?.error?.message || '');
      const sourceId = (evt as unknown as { sourceId?: string }).sourceId || '';
      if (
        sourceId.startsWith('raster-') ||
        /tile|fetch|network|failed|aborted|403|404|5\d\d/i.test(msg)
      ) {
        tileErrorCountRef.current += 1;
        if (tileErrorCountRef.current >= 2) {
          onOfflineDetected(true);
        }
      }
    });

    map.on('click', (e) => {
      if (measureActiveRef.current) {
        onAddMeasurePointRef.current([
          Math.round(e.lngLat.lng * 10000) / 10000,
          Math.round(e.lngLat.lat * 10000) / 10000,
        ]);
      }
    });

    map.on('mousemove', (e) => {
      if (!map.isStyleLoaded()) return;
      const queryLayers = [
        'ref-fortifications-line',
        'zone-occupied-fill',
        'zone-pre2022-fill',
        'zone-crossborder-fill',
        'zone-contested-fill',
      ].filter((id) => Boolean(map.getLayer(id)));
      if (queryLayers.length === 0) return;
      const feats = map.queryRenderedFeatures(e.point, { layers: queryLayers });
      if (feats.length > 0) {
        const f = feats[0];
        if (f.layer.id === 'ref-fortifications-line') {
          setHoverHint(`防线参考：${f.properties?.nameZh || ''}`);
        } else if (f.properties?.zone === 'pre2022') {
          setHoverHint('2014 战前既控区（克里米亚 / 顿巴斯）');
        } else if (f.properties?.zone === 'occupied') {
          setHoverHint('俄方 2022-02-24 后新增控制区');
        } else if (f.properties?.zone === 'crossBorder') {
          setHoverHint('乌军库尔斯克跨境反攻区');
        } else if (f.properties?.zone === 'contested') {
          setHoverHint('争议 / 交火灰区');
        } else {
          setHoverHint(null);
        }
      } else {
        setHoverHint(null);
      }
    });

    // Build offline-safe bilingual HTML markers for cities, frontline towns, rivers, and seas
    const labelItems: typeof labelMarkersRef.current = [];
    const makeLabelEl = (zh: string, en: string, kind: string, tier: number) => {
      const el = document.createElement('div');
      el.className = [
        'atlas-label',
        kind === 'sea' ? 'is-sea' : kind === 'river' ? 'is-river' : `is-tier-${tier}`,
      ].join(' ');

      const zhSpan = document.createElement('span');
      zhSpan.className = 'atlas-label-zh';
      zhSpan.textContent = zh;
      const enSpan = document.createElement('span');
      enSpan.className = 'atlas-label-en';
      enSpan.textContent = en;

      el.appendChild(zhSpan);
      el.appendChild(enSpan);
      return el;
    };

    // Sort places by tier ascending so higher-tier hubs always get placement priority
    const sortedPlaces = [...places]
      .filter((p) => p.kind !== 'water')
      .sort((a, b) => a.tier - b.tier);

    for (const p of sortedPlaces) {
      const el = makeLabelEl(p.nameZh, p.nameEn, p.kind, p.tier);
      const marker = new maplibregl.Marker({ element: el, anchor: 'center', offset: [0, -24] })
        .setLngLat(p.coords)
        .addTo(map);
      labelItems.push({ marker, el, tier: p.tier, coords: p.coords, kind: p.kind });
    }
    for (const r of RIVER_LABELS) {
      const el = makeLabelEl(r.nameZh, r.nameEn, 'river', 2);
      const marker = new maplibregl.Marker({ element: el, anchor: 'center' })
        .setLngLat(r.coords)
        .addTo(map);
      labelItems.push({ marker, el, tier: 2, coords: r.coords, kind: 'river' });
    }
    for (const s of WATER_SEA_LABELS) {
      const el = makeLabelEl(s.nameZh, s.nameEn, 'sea', 1);
      const marker = new maplibregl.Marker({ element: el, anchor: 'center' })
        .setLngLat(s.coords)
        .addTo(map);
      labelItems.push({ marker, el, tier: 1, coords: s.coords, kind: 'sea' });
    }
    labelMarkersRef.current = labelItems;

    primaryMapRef.current = map;

    return () => {
      for (const item of labelMarkersRef.current) item.marker.remove();
      labelMarkersRef.current = [];
      for (const item of battleMarkersRef.current) item.marker.remove();
      battleMarkersRef.current = [];
      for (const item of forceMarkersRef.current) item.marker.remove();
      forceMarkersRef.current = [];
      for (const item of arrowLabelMarkersRef.current) item.marker.remove();
      arrowLabelMarkersRef.current = [];
      map.remove();
      primaryMapRef.current = null;
      setPrimaryReady(false);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [geo]);

  // Attach map move/zoom/resize listeners + ResizeObserver/MutationObserver on live HUD panels
  useEffect(() => {
    const map = primaryMapRef.current;
    if (!map || !primaryReady) return;
    let rafId = 0;
    const scheduleRefresh = () => {
      if (rafId) window.cancelAnimationFrame(rafId);
      rafId = window.requestAnimationFrame(() => {
        rafId = 0;
        refreshScreenSpaceLayout();
      });
    };

    scheduleRefresh();
    map.on('move', refreshScreenSpaceLayout);
    map.on('zoom', refreshScreenSpaceLayout);
    map.on('resize', scheduleRefresh);

    const shell = map.getContainer().closest('.app-shell');
    const observedSelector =
      '.top-hud, .stats-dock, .stats-panel, .legend-card, .battle-drawer, .compare-panel, .compare-bar, .timeline-dock, .force-info-card, .measure-hud, .swipe-badge, .sync-toast';

    let ro: ResizeObserver | null = null;
    const attachResizeTargets = () => {
      if (!ro || !shell) return;
      ro.disconnect();
      shell.querySelectorAll(observedSelector).forEach((el) => ro?.observe(el));
    };

    if (typeof ResizeObserver !== 'undefined' && shell) {
      ro = new ResizeObserver(() => scheduleRefresh());
      attachResizeTargets();
    }

    let mo: MutationObserver | null = null;
    if (typeof MutationObserver !== 'undefined' && shell) {
      mo = new MutationObserver(() => {
        attachResizeTargets();
        scheduleRefresh();
      });
      mo.observe(shell, { childList: true });
    }

    return () => {
      if (rafId) window.cancelAnimationFrame(rafId);
      map.off('move', refreshScreenSpaceLayout);
      map.off('zoom', refreshScreenSpaceLayout);
      map.off('resize', scheduleRefresh);
      ro?.disconnect();
      mo?.disconnect();
    };
  }, [primaryReady, refreshScreenSpaceLayout, hudLayoutKey]);

  // Sync cursor style for measure mode
  useEffect(() => {
    const map = primaryMapRef.current;
    if (!map) return;
    map.getCanvas().style.cursor = measureActive ? 'crosshair' : '';
  }, [measureActive]);

  // Sync basemap & reference layers visibility
  useEffect(() => {
    if (primaryMapRef.current && primaryReady) {
      applyLayerVisibility(primaryMapRef.current, basemapMode, referenceLayers, compareActive);
    }
    if (compareMapRef.current && compareReady) {
      applyLayerVisibility(compareMapRef.current, basemapMode, referenceLayers, true);
    }
  }, [basemapMode, referenceLayers, compareActive, primaryReady, compareReady]);

  // Mount/unmount synchronized secondary map for Swipe Curtain compare mode
  const swipeEnabled = compareActive && compareMode === 'swipe';

  useEffect(() => {
    if (!swipeEnabled || !compareContainerRef.current || !primaryMapRef.current) {
      if (compareMapRef.current) {
        compareMapRef.current.remove();
        compareMapRef.current = null;
        setCompareReady(false);
      }
      return;
    }

    const primary = primaryMapRef.current;
    const style = buildBaseMapStyle(geo, places, basemapMode, {
      ...referenceLayers,
      arrows: false,
      forces: false,
    });
    const secondary = new maplibregl.Map({
      container: compareContainerRef.current,
      style,
      center: primary.getCenter(),
      zoom: primary.getZoom(),
      bearing: primary.getBearing(),
      pitch: primary.getPitch(),
      interactive: false,
      attributionControl: false,
    });

    secondary.once('style.load', () => {
      setCompareReady(true);
    });

    secondary.on('error', () => {
      // Quietly fall back to offline vector layers in compare canvas
    });

    const syncCamera = () => {
      secondary.jumpTo({
        center: primary.getCenter(),
        zoom: primary.getZoom(),
        bearing: primary.getBearing(),
        pitch: primary.getPitch(),
      });
    };

    primary.on('move', syncCamera);
    compareMapRef.current = secondary;

    return () => {
      primary.off('move', syncCamera);
      secondary.remove();
      compareMapRef.current = null;
      setCompareReady(false);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [swipeEnabled, geo]);

  // Update frontline & diff sources on primary & compare maps
  useEffect(() => {
    const primary = primaryMapRef.current;
    if (!primary || !primaryReady) return;
    const emptyFc: GeoJSON.FeatureCollection = { type: 'FeatureCollection', features: [] };

    if (compareActive && compareMode === 'swipe') {
      updateSourceData(primary, 'frontline', compareSnapshotA ?? emptyFc);
      updateSourceData(primary, 'diff-ru-gain', emptyFc);
      updateSourceData(primary, 'diff-ua-gain', emptyFc);

      if (compareMapRef.current && compareReady) {
        updateSourceData(compareMapRef.current, 'frontline', compareSnapshotB ?? emptyFc);
        updateSourceData(compareMapRef.current, 'diff-ru-gain', emptyFc);
        updateSourceData(compareMapRef.current, 'diff-ua-gain', emptyFc);
      }
    } else if (compareActive && compareMode === 'diff') {
      updateSourceData(primary, 'frontline', compareSnapshotB ?? emptyFc);
      updateSourceData(primary, 'diff-ru-gain', compareDiff?.ruGainFc ?? emptyFc);
      updateSourceData(primary, 'diff-ua-gain', compareDiff?.uaGainFc ?? emptyFc);
    } else {
      updateSourceData(primary, 'frontline', activeSnapshot ?? emptyFc);
      updateSourceData(primary, 'diff-ru-gain', emptyFc);
      updateSourceData(primary, 'diff-ua-gain', emptyFc);
    }
  }, [
    primaryReady,
    compareReady,
    activeSnapshot,
    compareActive,
    compareMode,
    compareSnapshotA,
    compareSnapshotB,
    compareDiff,
  ]);

  // Update Operational Thrust Arrows (GeoJSON + direction label markers) for active war phase
  useEffect(() => {
    const map = primaryMapRef.current;
    if (!map || !primaryReady) return;

    for (const item of arrowLabelMarkersRef.current) item.marker.remove();
    arrowLabelMarkersRef.current = [];

    const emptyFc: GeoJSON.FeatureCollection = { type: 'FeatureCollection', features: [] };
    if (compareActive || !referenceLayers.arrows) {
      updateSourceData(map, 'thrust-arrows', emptyFc);
      refreshScreenSpaceLayout();
      return;
    }

    const { fc, anchors } = buildThrustArrowsGeoJSON(phaseOperations.arrows);
    updateSourceData(map, 'thrust-arrows', fc);

    const items: typeof arrowLabelMarkersRef.current = [];
    for (const anchor of anchors) {
      const el = document.createElement('div');
      el.className = [
        'arrow-label',
        anchor.side === 'RU' ? 'is-ru' : 'is-ua',
        anchor.style === 'withdrawal' ? 'is-withdrawal' : '',
      ]
        .filter(Boolean)
        .join(' ');
      el.textContent = anchor.labelZh;
      el.setAttribute('data-testid', `arrow-label-${anchor.id}`);

      const marker = new maplibregl.Marker({ element: el, anchor: 'center' })
        .setLngLat(anchor.coords)
        .addTo(map);
      items.push({ marker, el, anchor });
    }
    arrowLabelMarkersRef.current = items;

    const raf = window.requestAnimationFrame(() => refreshScreenSpaceLayout());
    return () => window.cancelAnimationFrame(raf);
  }, [phaseOperations, referenceLayers.arrows, compareActive, primaryReady, refreshScreenSpaceLayout]);

  // Render clickable NATO APP-6 Force Disposition Badges for active war phase
  useEffect(() => {
    const map = primaryMapRef.current;
    if (!map || !primaryReady) return;

    for (const item of forceMarkersRef.current) item.marker.remove();
    forceMarkersRef.current = [];

    if (compareActive || !referenceLayers.forces) {
      refreshScreenSpaceLayout();
      return;
    }

    const items: typeof forceMarkersRef.current = [];
    for (const unit of phaseOperations.forces) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = [
        'force-badge',
        unit.side === 'RU' ? 'is-ru' : 'is-ua',
        selectedForceId === unit.id ? 'is-selected' : '',
      ]
        .filter(Boolean)
        .join(' ');
      btn.title = `${unit.side === 'RU' ? '俄军' : '乌军'} · ${unit.nameZh} (${unit.sectorZh})`;
      btn.setAttribute('aria-label', `${unit.side === 'RU' ? '俄军' : '乌军'}${unit.nameZh}`);
      btn.setAttribute('data-testid', `force-badge-${unit.id}`);
      btn.innerHTML = `<span class="force-badge-sym">${renderNatoSymbolSvg(
        unit.side,
        unit.symbolType
      )}</span><span class="force-badge-name">${unit.nameZh}</span>`;
      btn.addEventListener('click', (e) => {
        e.stopPropagation();
        onSelectForce(unit);
      });

      const marker = new maplibregl.Marker({ element: btn, anchor: 'center' })
        .setLngLat(unit.coords)
        .addTo(map);
      items.push({ marker, el: btn, unit });
    }
    forceMarkersRef.current = items;

    const raf = window.requestAnimationFrame(() => refreshScreenSpaceLayout());
    return () => window.cancelAnimationFrame(raf);
  }, [
    phaseOperations,
    selectedForceId,
    referenceLayers.forces,
    compareActive,
    primaryReady,
    onSelectForce,
    refreshScreenSpaceLayout,
  ]);

  // Update measure geometry & search pin
  useEffect(() => {
    const map = primaryMapRef.current;
    if (!map || !primaryReady) return;
    updateSourceData(map, 'measure', buildMeasureFc(measurePoints));
  }, [measurePoints, primaryReady]);

  useEffect(() => {
    const map = primaryMapRef.current;
    if (!map || !primaryReady) return;
    const fc: GeoJSON.FeatureCollection = searchPin
      ? {
          type: 'FeatureCollection',
          features: [
            {
              type: 'Feature',
              properties: { nameZh: searchPin.nameZh },
              geometry: { type: 'Point', coordinates: searchPin.coords },
            },
          ],
        }
      : { type: 'FeatureCollection', features: [] };
    updateSourceData(map, 'search-pin', fc);
  }, [searchPin, primaryReady]);

  // Render clickable Battle Markers
  useEffect(() => {
    const map = primaryMapRef.current;
    if (!map || !primaryReady) return;

    for (const item of battleMarkersRef.current) item.marker.remove();
    battleMarkersRef.current = [];

    if (!referenceLayers.battles) {
      refreshScreenSpaceLayout();
      return;
    }

    const visibleBattles =
      battleCategoryFilter === 'all'
        ? battles
        : battles.filter((b) => b.category === battleCategoryFilter);

    const iconHtml: Record<BattleCategory, string> = {
      ground: renderToStaticMarkup(<Shield size={10} />),
      raid: renderToStaticMarkup(<Zap size={10} />),
      milestone: renderToStaticMarkup(<Target size={10} />),
    };

    const items: typeof battleMarkersRef.current = [];
    for (const ev of visibleBattles) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = [
        'battle-marker',
        ev.category === 'raid' ? 'is-raid' : ev.category === 'milestone' ? 'is-milestone' : '',
        selectedBattleId === ev.id ? 'is-selected' : '',
        ev.date > currentDate ? 'is-future' : '',
      ]
        .filter(Boolean)
        .join(' ');
      btn.title = `${ev.date} · ${ev.nameZh} (${ev.nameEn})`;
      btn.setAttribute('aria-label', `${ev.nameZh} (${ev.date})`);
      btn.setAttribute('data-testid', `map-battle-${ev.id}`);
      btn.innerHTML = iconHtml[ev.category];
      btn.addEventListener('click', (e) => {
        e.stopPropagation();
        onSelectBattle(ev);
      });

      const marker = new maplibregl.Marker({ element: btn, anchor: 'center' })
        .setLngLat(ev.coords)
        .addTo(map);
      items.push({ marker, el: btn, ev });
    }
    battleMarkersRef.current = items;

    const raf = window.requestAnimationFrame(() => refreshScreenSpaceLayout());
    return () => window.cancelAnimationFrame(raf);
  }, [
    battles,
    battleCategoryFilter,
    selectedBattleId,
    currentDate,
    referenceLayers.battles,
    primaryReady,
    onSelectBattle,
    refreshScreenSpaceLayout,
  ]);

  // Pointer drag handler for Swipe Curtain
  useEffect(() => {
    if (!draggingSwipe) return;
    const handleMove = (e: PointerEvent) => {
      const pct = Math.max(8, Math.min(92, (e.clientX / Math.max(1, window.innerWidth)) * 100));
      setSwipePct(pct);
    };
    const handleUp = () => setDraggingSwipe(false);
    window.addEventListener('pointermove', handleMove);
    window.addEventListener('pointerup', handleUp);
    return () => {
      window.removeEventListener('pointermove', handleMove);
      window.removeEventListener('pointerup', handleUp);
    };
  }, [draggingSwipe]);

  return (
    <div className="map-stage" data-testid="map-stage">
      <div ref={primaryContainerRef} className="map-canvas" />

      {swipeEnabled && (
        <>
          <div
            ref={compareContainerRef}
            className="map-canvas-compare"
            style={{ clipPath: `inset(0 0 0 ${swipePct}%)` }}
            data-testid="swipe-compare-canvas"
          />

          <div
            className={`swipe-divider ${draggingSwipe ? 'is-dragging' : ''}`}
            style={{ left: `${swipePct}%` }}
            role="slider"
            aria-label="左右拖动卷帘对比两个日期战线"
            aria-valuemin={8}
            aria-valuemax={92}
            aria-valuenow={Math.round(swipePct)}
            tabIndex={0}
            data-testid="swipe-divider"
            onPointerDown={(e) => {
              e.preventDefault();
              setDraggingSwipe(true);
            }}
            onKeyDown={(e) => {
              if (e.key === 'ArrowLeft') setSwipePct((v) => Math.max(8, v - 3));
              if (e.key === 'ArrowRight') setSwipePct((v) => Math.min(92, v + 3));
            }}
          >
            <div className="swipe-handle">
              <GripVertical size={18} />
            </div>
          </div>

          <div className="swipe-badge swipe-badge-left mono">
            <span>日期 A</span>
            <strong>{compareDateA}</strong>
          </div>
          <div className="swipe-badge swipe-badge-right mono">
            <span>日期 B</span>
            <strong>{compareDateB}</strong>
          </div>
        </>
      )}

      {hoverHint && !compareActive && (
        <div
          className="hud-panel"
          style={{
            position: 'absolute',
            bottom: 132,
            left: 12,
            zIndex: 22,
            padding: '5px 10px',
            fontSize: 'var(--text-xs)',
            color: 'var(--ink-primary)',
            pointerEvents: 'none',
          }}
        >
          {hoverHint}
        </div>
      )}
    </div>
  );
});

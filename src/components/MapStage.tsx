import { useCallback, useEffect, useImperativeHandle, useRef, useState, forwardRef } from 'react';
import maplibregl from 'maplibre-gl';
import type { GeoJSONSource } from 'maplibre-gl';
import 'maplibre-gl/dist/maplibre-gl.css';
import { GripVertical, Shield, Target, Zap } from 'lucide-react';
import { renderToStaticMarkup } from 'react-dom/server';
import { buildBaseMapStyle } from '../lib/mapStyle';
import type { StaticGeoBundle } from '../lib/dataLoader';
import type {
  BasemapMode,
  BattleCategory,
  BattleEvent,
  CompareDiffResult,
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
  onAddMeasurePoint: (pt: [number, number]) => void;
  onSelectBattle: (ev: BattleEvent) => void;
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

function applyLayerVisibility(
  map: maplibregl.Map,
  basemapMode: BasemapMode,
  layers: ReferenceLayerState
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
  setVis('ref-city-dots', layers.cityLabels);
  setVis('ref-frontline-dots', layers.cityLabels);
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
    onAddMeasurePoint,
    onSelectBattle,
    onOfflineDetected,
  },
  ref
) {
  const primaryContainerRef = useRef<HTMLDivElement | null>(null);
  const compareContainerRef = useRef<HTMLDivElement | null>(null);
  const primaryMapRef = useRef<maplibregl.Map | null>(null);
  const compareMapRef = useRef<maplibregl.Map | null>(null);
  const battleMarkersRef = useRef<maplibregl.Marker[]>([]);
  const labelMarkersRef = useRef<
    {
      marker: maplibregl.Marker;
      el: HTMLDivElement;
      tier: number;
      coords: [number, number];
      kind: string;
      zh: string;
      en: string;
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

  // Update HTML bilingual city/river labels with screen-space battle-marker + HUD + label collision avoidance
  const refreshLabelVisibility = useCallback(() => {
    const map = primaryMapRef.current;
    if (!map) return;
    const zoom = map.getZoom();
    const containerRect = map.getContainer().getBoundingClientRect();
    const occupiedBoxes: { x1: number; y1: number; x2: number; y2: number }[] = [];
    const showCities = referenceLayers.cityLabels;
    const showRivers = referenceLayers.rivers;

    // 1. Reserve screen-space exclusion boxes for all visible battle markers (20x20 marker + 10px safety margin each side)
    if (referenceLayers.battles) {
      const visibleBattles =
        battleCategoryFilter === 'all'
          ? battles
          : battles.filter((b) => b.category === battleCategoryFilter);
      for (const ev of visibleBattles) {
        const bp = map.project(ev.coords);
        occupiedBoxes.push({
          x1: bp.x - 18,
          y1: bp.y - 18,
          x2: bp.x + 18,
          y2: bp.y + 18,
        });
      }
    }

    const safeTop = 64;
    const safeBottom = containerRect.height - 148;
    const safeLeft = 16;
    const safeRight = containerRect.width - 16;

    const boxInHud = (b: { x1: number; y1: number; x2: number; y2: number }) => {
      if (b.y1 < safeTop || b.y2 > safeBottom || b.x1 < safeLeft || b.x2 > safeRight) {
        return true;
      }
      // Left stats panel footprint
      if (b.x1 < 312 && b.y1 < Math.min(containerRect.height - 150, 500)) {
        return true;
      }
      // Top-right legend bar footprint
      if (b.x2 > containerRect.width - 456 && b.y1 < 114) {
        return true;
      }
      return false;
    };

    const overlapsAny = (b: { x1: number; y1: number; x2: number; y2: number }) =>
      occupiedBoxes.some(
        (o) => !(b.x2 < o.x1 || b.x1 > o.x2 || b.y2 < o.y1 || b.y1 > o.y2)
      );

    for (const item of labelMarkersRef.current) {
      const { marker, el, tier, coords, kind, zh, en } = item;
      const layerAllowed =
        kind === 'sea' ? true : kind === 'river' ? showRivers && zoom >= 5.2 : showCities;

      const zoomAllowed =
        kind === 'sea'
          ? zoom >= 4.5 && zoom <= 8.5
          : kind === 'river'
          ? zoom >= 5.2
          : tier === 1
          ? zoom >= 4.5
          : tier === 2
          ? zoom >= 5.6
          : zoom >= 7.0;

      if (!layerAllowed || !zoomAllowed) {
        el.style.display = 'none';
        continue;
      }

      const pt = map.project(coords);
      const estW = Math.max(88, Math.ceil(Math.max(zh.length * 14, en.length * 7.8) + 20));
      const estH = 38;
      const halfW = estW / 2;
      const halfH = estH / 2;

      const candidates: [number, number][] =
        kind === 'sea' || kind === 'river'
          ? [
              [0, 0],
              [0, -28],
              [0, 28],
              [Math.round(halfW + 16), 0],
              [-Math.round(halfW + 16), 0],
            ]
          : [
              [0, -24],
              [0, 24],
              [Math.round(halfW + 16), 0],
              [-Math.round(halfW + 16), 0],
              [0, -40],
            ];

      let placed: { offset: [number, number]; box: { x1: number; y1: number; x2: number; y2: number } } | null = null;
      for (const [dx, dy] of candidates) {
        const box = {
          x1: pt.x + dx - halfW - 3,
          y1: pt.y + dy - halfH - 3,
          x2: pt.x + dx + halfW + 3,
          y2: pt.y + dy + halfH + 3,
        };
        if (!boxInHud(box) && !overlapsAny(box)) {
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
    battles,
    battleCategoryFilter,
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
      setPrimaryReady(true);
    });

    map.on('error', (evt) => {
      // Gracefully catch external raster tile fetch errors without polluting console or crashing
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
      const queryLayers = ['ref-fortifications-line', 'zone-occupied-fill', 'zone-pre2022-fill', 'zone-crossborder-fill'].filter(
        (id) => Boolean(map.getLayer(id))
      );
      if (queryLayers.length === 0) return;
      const feats = map.queryRenderedFeatures(e.point, { layers: queryLayers });
      if (feats.length > 0) {
        const f = feats[0];
        if (f.layer.id === 'ref-fortifications-line') {
          setHoverHint(`防线参考：${f.properties?.nameZh || ''}`);
        } else if (f.properties?.zone === 'pre2022') {
          setHoverHint('2014 战前既控区（克里米亚 / 顿巴斯）');
        } else if (f.properties?.zone === 'occupied') {
          setHoverHint('俄方 2022-02-24 后控制区');
        } else if (f.properties?.zone === 'crossBorder') {
          setHoverHint('乌军库尔斯克跨境态势区');
        } else {
          setHoverHint(null);
        }
      } else {
        setHoverHint(null);
      }
    });

    // Build offline-safe bilingual HTML markers for cities, rivers, and seas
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

    for (const p of places) {
      if (p.kind === 'water') continue;
      const el = makeLabelEl(p.nameZh, p.nameEn, p.kind, p.tier);
      const marker = new maplibregl.Marker({ element: el, anchor: 'center', offset: [0, -24] })
        .setLngLat(p.coords)
        .addTo(map);
      labelItems.push({ marker, el, tier: p.tier, coords: p.coords, kind: p.kind, zh: p.nameZh, en: p.nameEn });
    }
    for (const r of RIVER_LABELS) {
      const el = makeLabelEl(r.nameZh, r.nameEn, 'river', 2);
      const marker = new maplibregl.Marker({ element: el, anchor: 'center' })
        .setLngLat(r.coords)
        .addTo(map);
      labelItems.push({ marker, el, tier: 2, coords: r.coords, kind: 'river', zh: r.nameZh, en: r.nameEn });
    }
    for (const s of WATER_SEA_LABELS) {
      const el = makeLabelEl(s.nameZh, s.nameEn, 'sea', 1);
      const marker = new maplibregl.Marker({ element: el, anchor: 'center' })
        .setLngLat(s.coords)
        .addTo(map);
      labelItems.push({ marker, el, tier: 1, coords: s.coords, kind: 'sea', zh: s.nameZh, en: s.nameEn });
    }
    labelMarkersRef.current = labelItems;

    primaryMapRef.current = map;

    return () => {
      for (const item of labelMarkersRef.current) item.marker.remove();
      labelMarkersRef.current = [];
      for (const m of battleMarkersRef.current) m.remove();
      battleMarkersRef.current = [];
      map.remove();
      primaryMapRef.current = null;
      setPrimaryReady(false);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [geo]);

  // Attach map move/zoom listener for label collision culling
  useEffect(() => {
    const map = primaryMapRef.current;
    if (!map || !primaryReady) return;
    refreshLabelVisibility();
    map.on('move', refreshLabelVisibility);
    map.on('zoom', refreshLabelVisibility);
    map.on('resize', refreshLabelVisibility);
    return () => {
      map.off('move', refreshLabelVisibility);
      map.off('zoom', refreshLabelVisibility);
      map.off('resize', refreshLabelVisibility);
    };
  }, [primaryReady, refreshLabelVisibility]);

  // Sync cursor style for measure mode
  useEffect(() => {
    const map = primaryMapRef.current;
    if (!map) return;
    map.getCanvas().style.cursor = measureActive ? 'crosshair' : '';
  }, [measureActive]);

  // Sync basemap & reference layers visibility
  useEffect(() => {
    if (primaryMapRef.current && primaryReady) {
      applyLayerVisibility(primaryMapRef.current, basemapMode, referenceLayers);
    }
    if (compareMapRef.current && compareReady) {
      applyLayerVisibility(compareMapRef.current, basemapMode, referenceLayers);
    }
  }, [basemapMode, referenceLayers, primaryReady, compareReady]);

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
    const style = buildBaseMapStyle(geo, places, basemapMode, referenceLayers);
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
      // Primary shows Date A (left side), Secondary overlay shows Date B (clipped to right side)
      updateSourceData(primary, 'frontline', compareSnapshotA ?? emptyFc);
      updateSourceData(primary, 'diff-ru-gain', emptyFc);
      updateSourceData(primary, 'diff-ua-gain', emptyFc);

      if (compareMapRef.current && compareReady) {
        updateSourceData(compareMapRef.current, 'frontline', compareSnapshotB ?? emptyFc);
        updateSourceData(compareMapRef.current, 'diff-ru-gain', emptyFc);
        updateSourceData(compareMapRef.current, 'diff-ua-gain', emptyFc);
      }
    } else if (compareActive && compareMode === 'diff') {
      // Show Date B baseline lightly + vivid Turf.js difference polygons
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

    for (const m of battleMarkersRef.current) m.remove();
    battleMarkersRef.current = [];

    if (!referenceLayers.battles) return;

    const visibleBattles =
      battleCategoryFilter === 'all'
        ? battles
        : battles.filter((b) => b.category === battleCategoryFilter);

    const iconHtml: Record<BattleCategory, string> = {
      ground: renderToStaticMarkup(<Shield size={10} />),
      raid: renderToStaticMarkup(<Zap size={10} />),
      milestone: renderToStaticMarkup(<Target size={10} />),
    };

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
      battleMarkersRef.current.push(marker);
    }
  }, [
    battles,
    battleCategoryFilter,
    selectedBattleId,
    currentDate,
    referenceLayers.battles,
    primaryReady,
    onSelectBattle,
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

import { useEffect, useImperativeHandle, useRef, forwardRef } from 'react';
import maplibregl from 'maplibre-gl';
import type { GeoJSONSource, StyleSpecification } from 'maplibre-gl';
import 'maplibre-gl/dist/maplibre-gl.css';
import { buildBaseMapStyle, fetchCachedOpenFreeMapStyle } from '../lib/mapStyle';
import { getUnitMilIconId, getUnitTierRank, registerTacticalSprites } from '../lib/milSymbolAtlas';
import { registerPlaceAndClusterSprites } from '../lib/placeLabelSprites';
import { isCampaignActiveAtDate } from '../data/campaigns';
import type { StaticGeoBundle } from '../lib/dataLoader';
import type {
  BasemapMode,
  CampaignRecord,
  CompareDiffResult,
  CompareDisplayMode,
  ControlPolygonProps,
  PlaceItem,
  ReferenceLayerState,
  ResolvedTacticalFrame,
  SnapshotFeatureCollection,
  TacticalArrow,
  TacticalUnit,
} from '../types';

export interface MapStageHandle {
  flyTo: (coords: [number, number], zoom?: number) => void;
  fitBounds: (bounds: [number, number, number, number], maxZoom?: number) => void;
  resetView: () => void;
  getZoom: () => number;
}

interface MapStageProps {
  geo: StaticGeoBundle;
  places: PlaceItem[];
  campaigns: CampaignRecord[];
  selectedCampaignId: string | null;
  currentDate: string;
  activeSnapshot: SnapshotFeatureCollection | null;
  tacticalFrame: ResolvedTacticalFrame | null;
  compareActive: boolean;
  compareDisplayMode: CompareDisplayMode;
  compareSnapshotA: SnapshotFeatureCollection | null;
  compareSnapshotB: SnapshotFeatureCollection | null;
  compareDiff: CompareDiffResult | null;
  basemapMode: BasemapMode;
  referenceLayers: ReferenceLayerState;
  measureActive: boolean;
  measurePoints: [number, number][];
  searchPin: PlaceItem | null;
  selectedCoords: [number, number] | null;
  selectedOblastId: string | null;
  onAddMeasurePoint: (pt: [number, number]) => void;
  onInspectLocation: (coords: [number, number], polygonProps: ControlPolygonProps | null) => void;
  onInspectUnit: (unit: TacticalUnit) => void;
  onInspectArrow: (arrow: TacticalArrow) => void;
  onInspectPlace: (placeId: string) => void;
  onInspectFortification: (props: Record<string, string>) => void;
  onInspectWater: (props: Record<string, string>, coords: [number, number]) => void;
  onInspectRailway: (props: Record<string, unknown>, coords: [number, number]) => void;
  onSelectCampaign: (campaignId: string) => void;
  onOfflineDetected: (offline: boolean) => void;
}

const DEFAULT_CENTER: [number, number] = [33.4, 48.35];
const DEFAULT_ZOOM = 5.45;

const EMPTY_FC: GeoJSON.FeatureCollection = { type: 'FeatureCollection', features: [] };

const NORMAL_FRONTLINE_LAYERS = [
  'zone-liberated-fill',
  'zone-liberated-line',
  'zone-contested-fill',
  'zone-contested-line',
  'zone-pre2022-fill',
  'zone-pre2022-line',
  'zone-occupied-fill',
  'zone-occupied-line',
  'zone-crossborder-fill',
  'zone-crossborder-line',
];

const DIFF_LAYERS = [
  'diff-unchanged-fill',
  'diff-unchanged-line',
  'diff-ru-gain-fill',
  'diff-ru-gain-line',
  'diff-ua-gain-fill',
  'diff-ua-gain-line',
];

const RU_UNIT_LAYERS = ['ru-units-cluster-badge', 'ru-units-t1', 'ru-units-t2', 'ru-units-t3'];
const UA_UNIT_LAYERS = ['ua-units-cluster-badge', 'ua-units-t1', 'ua-units-t2', 'ua-units-t3'];
const PLACE_LAYERS = [
  'ref-water-labels',
  'ref-city-dots-t1',
  'ref-city-dots-t2',
  'ref-frontline-dots',
  'ref-place-labels-t1',
  'ref-place-labels-t2',
  'ref-place-labels-t3',
];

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

function buildUnitsFc(units: TacticalUnit[]): GeoJSON.FeatureCollection {
  return {
    type: 'FeatureCollection',
    features: units.map((u, idx) => ({
      type: 'Feature',
      id: idx + 1,
      properties: {
        id: u.id,
        side: u.side,
        kind: u.kind,
        echelon: u.echelon,
        tier: getUnitTierRank(u),
        iconId: getUnitMilIconId(u),
        nameZh: u.nameZh,
        nameEn: u.nameEn,
        source: u.source,
        snapshotDate: u.snapshotDate,
      },
      geometry: {
        type: 'Point',
        coordinates: [u.lng, u.lat],
      },
    })),
  };
}

function buildArrowsFc(arrows: TacticalArrow[]): GeoJSON.FeatureCollection {
  return {
    type: 'FeatureCollection',
    features: arrows.map((a, idx) => ({
      type: 'Feature',
      id: idx + 1,
      properties: {
        id: a.id,
        bearing: a.bearing,
        rawIcon: a.rawIcon,
        side: a.side,
        source: a.source,
      },
      geometry: {
        type: 'Point',
        coordinates: [a.lng, a.lat],
      },
    })),
  };
}

function buildActiveCampaignAnchorsFc(
  campaigns: CampaignRecord[],
  currentDate: string,
  selectedCampaignId: string | null,
  compareActive: boolean
): GeoJSON.FeatureCollection {
  if (compareActive) return EMPTY_FC;
  const visible = campaigns.filter(
    (c) => c.id === selectedCampaignId || isCampaignActiveAtDate(c, currentDate)
  );
  return {
    type: 'FeatureCollection',
    features: visible.map((c, idx) => ({
      type: 'Feature',
      id: idx + 1,
      properties: {
        id: c.id,
        nameZh: c.nameZh,
        selected: c.id === selectedCampaignId,
      },
      geometry: {
        type: 'Point',
        coordinates: c.coords,
      },
    })),
  };
}

export const MapStage = forwardRef<MapStageHandle, MapStageProps>(function MapStage(
  {
    geo,
    places,
    campaigns,
    selectedCampaignId,
    currentDate,
    activeSnapshot,
    tacticalFrame,
    compareActive,
    compareDisplayMode,
    compareSnapshotA,
    compareSnapshotB,
    compareDiff,
    basemapMode,
    referenceLayers,
    measureActive,
    measurePoints,
    searchPin,
    selectedCoords,
    selectedOblastId,
    onAddMeasurePoint,
    onInspectLocation,
    onInspectUnit,
    onInspectArrow,
    onInspectPlace,
    onInspectFortification,
    onInspectWater,
    onInspectRailway,
    onSelectCampaign,
    onOfflineDetected,
  },
  ref
) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<maplibregl.Map | null>(null);
  const styleReadyRef = useRef(false);
  const ofmLayerIdsRef = useRef<string[]>([]);
  const unitLookupRef = useRef<Map<string, TacticalUnit>>(new Map());
  const arrowLookupRef = useRef<Map<string, TacticalArrow>>(new Map());
  const hoveredRef = useRef<{ source: string; id: string | number } | null>(null);
  const selectedOblastNumericIdRef = useRef<number | null>(null);

  // Keep latest callbacks in refs so MapLibre event listeners never go stale
  const callbacksRef = useRef({
    measureActive,
    compareActive,
    onAddMeasurePoint,
    onInspectLocation,
    onInspectUnit,
    onInspectArrow,
    onInspectPlace,
    onInspectFortification,
    onInspectWater,
    onInspectRailway,
    onSelectCampaign,
    onOfflineDetected,
  });
  callbacksRef.current = {
    measureActive,
    compareActive,
    onAddMeasurePoint,
    onInspectLocation,
    onInspectUnit,
    onInspectArrow,
    onInspectPlace,
    onInspectFortification,
    onInspectWater,
    onInspectRailway,
    onSelectCampaign,
    onOfflineDetected,
  };

  // Latest state refs for initial sync upon style load
  const latestDataRef = useRef({
    activeSnapshot,
    tacticalFrame,
    compareActive,
    compareDisplayMode,
    compareSnapshotA,
    compareSnapshotB,
    compareDiff,
    basemapMode,
    referenceLayers,
    campaigns,
    currentDate,
    selectedCampaignId,
    measurePoints,
    searchPin,
    selectedCoords,
  });
  latestDataRef.current = {
    activeSnapshot,
    tacticalFrame,
    compareActive,
    compareDisplayMode,
    compareSnapshotA,
    compareSnapshotB,
    compareDiff,
    basemapMode,
    referenceLayers,
    campaigns,
    currentDate,
    selectedCampaignId,
    measurePoints,
    searchPin,
    selectedCoords,
  };

  const applyAllVisibility = (map: maplibregl.Map) => {
    if (!styleReadyRef.current) return;
    const st = latestDataRef.current;
    const setVis = (id: string, visible: boolean) => {
      if (map.getLayer(id)) {
        map.setLayoutProperty(id, 'visibility', visible ? 'visible' : 'none');
      }
    };

    // Basemap switching: OpenFreeMap Liberty vector (light) / Terrain / Satellite / Pure Offline
    const showOfm = st.basemapMode === 'light';
    for (const id of ofmLayerIdsRef.current) {
      setVis(id, showOfm);
    }
    setVis('basemap-terrain-raster', st.basemapMode === 'terrain');
    setVis('basemap-satellite-raster', st.basemapMode === 'satellite');

    // Reference layers
    setVis('ref-oblasts-fill', st.referenceLayers.oblasts);
    setVis('ref-oblasts-line', st.referenceLayers.oblasts);
    setVis('ref-waterbodies-fill', st.referenceLayers.rivers);
    setVis('ref-waterbodies-line', st.referenceLayers.rivers);
    setVis('ref-rivers-line', st.referenceLayers.rivers);
    setVis('ref-railways-line', st.referenceLayers.railways);
    setVis('ref-fortifications-line', st.referenceLayers.fortifications);
    for (const id of PLACE_LAYERS) {
      setVis(id, st.referenceLayers.cityLabels);
    }

    // Zero-Overlap Compare Mode vs Normal Frontline Mode
    const isDiffView = st.compareActive && st.compareDisplayMode === 'diff';
    for (const id of NORMAL_FRONTLINE_LAYERS) {
      setVis(id, !isDiffView);
    }
    for (const id of DIFF_LAYERS) {
      setVis(id, isDiffView);
    }

    // Tactical units & arrows (hidden during compare mode so diff stays razor sharp)
    const showRuUnits = st.referenceLayers.forces && !st.compareActive;
    const showUaUnits = st.referenceLayers.uaForces && !st.compareActive;
    const showArrows = st.referenceLayers.arrows && !st.compareActive;

    for (const id of RU_UNIT_LAYERS) setVis(id, showRuUnits);
    for (const id of UA_UNIT_LAYERS) setVis(id, showUaUnits);
    setVis('tactical-arrows-symbol', showArrows);
    setVis('campaign-anchors-symbol', !st.compareActive);
  };

  const syncMapSources = (map: maplibregl.Map) => {
    if (!styleReadyRef.current) return;
    const st = latestDataRef.current;

    // Frontline & Diff sources
    if (st.compareActive && st.compareDisplayMode === 'diff') {
      updateSourceData(map, 'frontline', EMPTY_FC);
      updateSourceData(map, 'diff-unchanged', st.compareDiff?.unchangedFc ?? EMPTY_FC);
      updateSourceData(map, 'diff-ru-gain', st.compareDiff?.ruGainFc ?? EMPTY_FC);
      updateSourceData(map, 'diff-ua-gain', st.compareDiff?.uaGainFc ?? EMPTY_FC);
    } else if (st.compareActive && st.compareDisplayMode === 'dateA') {
      updateSourceData(map, 'frontline', st.compareSnapshotA ?? EMPTY_FC);
      updateSourceData(map, 'diff-unchanged', EMPTY_FC);
      updateSourceData(map, 'diff-ru-gain', EMPTY_FC);
      updateSourceData(map, 'diff-ua-gain', EMPTY_FC);
    } else if (st.compareActive && st.compareDisplayMode === 'dateB') {
      updateSourceData(map, 'frontline', st.compareSnapshotB ?? EMPTY_FC);
      updateSourceData(map, 'diff-unchanged', EMPTY_FC);
      updateSourceData(map, 'diff-ru-gain', EMPTY_FC);
      updateSourceData(map, 'diff-ua-gain', EMPTY_FC);
    } else {
      updateSourceData(map, 'frontline', st.activeSnapshot ?? EMPTY_FC);
      updateSourceData(map, 'diff-unchanged', EMPTY_FC);
      updateSourceData(map, 'diff-ru-gain', EMPTY_FC);
      updateSourceData(map, 'diff-ua-gain', EMPTY_FC);
    }

    // Per-frame tactical assets (DeepStateMap RU units/HQs/airfields + 16-bearing arrows + Project Owl UA units)
    const ruUnits = st.tacticalFrame?.ruUnits ?? [];
    const uaUnits = st.tacticalFrame?.uaUnits ?? [];
    const arrows = st.tacticalFrame?.arrows ?? [];

    const uMap = new Map<string, TacticalUnit>();
    for (const u of ruUnits) uMap.set(u.id, u);
    for (const u of uaUnits) uMap.set(u.id, u);
    unitLookupRef.current = uMap;

    const aMap = new Map<string, TacticalArrow>();
    for (const a of arrows) aMap.set(a.id, a);
    arrowLookupRef.current = aMap;

    const ruFc = buildUnitsFc(ruUnits);
    const uaFc = buildUnitsFc(uaUnits);
    updateSourceData(map, 'ru-units', ruFc);
    updateSourceData(map, 'ru-units-clusters', ruFc);
    updateSourceData(map, 'ua-units', uaFc);
    updateSourceData(map, 'ua-units-clusters', uaFc);
    updateSourceData(map, 'tactical-arrows', buildArrowsFc(arrows));

    // Contextual campaign anchors (only active or selected campaign)
    updateSourceData(
      map,
      'campaign-anchors',
      buildActiveCampaignAnchorsFc(st.campaigns, st.currentDate, st.selectedCampaignId, st.compareActive)
    );

    // Measure, Search Pin, Selected Entity ring
    updateSourceData(map, 'measure', buildMeasureFc(st.measurePoints));
    updateSourceData(
      map,
      'search-pin',
      st.searchPin
        ? {
            type: 'FeatureCollection',
            features: [
              {
                type: 'Feature',
                properties: { id: st.searchPin.id },
                geometry: { type: 'Point', coordinates: st.searchPin.coords },
              },
            ],
          }
        : EMPTY_FC
    );
    updateSourceData(
      map,
      'selected-entity',
      st.selectedCoords
        ? {
            type: 'FeatureCollection',
            features: [
              {
                type: 'Feature',
                properties: {},
                geometry: { type: 'Point', coordinates: st.selectedCoords },
              },
            ],
          }
        : EMPTY_FC
    );
  };

  useImperativeHandle(ref, () => ({
    flyTo: (coords, zoom = 8.4) => {
      mapRef.current?.flyTo({
        center: coords,
        zoom,
        duration: 680,
        essential: true,
      });
    },
    fitBounds: (bounds, maxZoom = 9.5) => {
      mapRef.current?.fitBounds(
        [
          [bounds[0], bounds[1]],
          [bounds[2], bounds[3]],
        ],
        { padding: { top: 96, bottom: 96, left: 84, right: 84 }, maxZoom, duration: 760 }
      );
    },
    resetView: () => {
      mapRef.current?.flyTo({
        center: DEFAULT_CENTER,
        zoom: DEFAULT_ZOOM,
        duration: 600,
      });
    },
    getZoom: () => mapRef.current?.getZoom() ?? DEFAULT_ZOOM,
  }));

  // Initialize single MapLibre GL JS instance with OpenFreeMap Liberty (cached via local disk proxy) + offline fallback
  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;

    let disposed = false;
    let map: maplibregl.Map | null = null;
    let tileErrors = 0;

    (async () => {
      const ofmStyle: StyleSpecification | null =
        latestDataRef.current.basemapMode === 'offline'
          ? null
          : await fetchCachedOpenFreeMapStyle(4500);

      if (disposed) return;

      const built = buildBaseMapStyle(
        geo,
        places,
        latestDataRef.current.basemapMode,
        latestDataRef.current.referenceLayers,
        ofmStyle
      );
      ofmLayerIdsRef.current = built.ofmLayerIds;
      if (!built.hasOpenFreeMap && latestDataRef.current.basemapMode !== 'offline') {
        callbacksRef.current.onOfflineDetected(true);
      }

      map = new maplibregl.Map({
        container,
        style: built.style,
        center: DEFAULT_CENTER,
        zoom: DEFAULT_ZOOM,
        minZoom: 4.2,
        maxZoom: 15.5,
        maxBounds: [
          [17.5, 41.5],
          [46.5, 56.2],
        ],
        fadeDuration: 0,
        maxTileCacheZoomLevels: 8,
        cancelPendingTileRequestsWhileZooming: false,
        localIdeographFontFamily: "'Microsoft YaHei UI', 'PingFang SC', 'Noto Sans SC', sans-serif",
        attributionControl: false,
      });

      map.addControl(new maplibregl.NavigationControl({ showCompass: false }), 'bottom-right');
      map.addControl(new maplibregl.ScaleControl({ maxWidth: 110, unit: 'metric' }), 'bottom-left');
      map.addControl(new maplibregl.AttributionControl({ compact: true }), 'bottom-right');

      mapRef.current = map;
      styleReadyRef.current = false;

      const onStyleReady = () => {
        if (!map || disposed || styleReadyRef.current) return;
        styleReadyRef.current = true;
        registerTacticalSprites(map);
        registerPlaceAndClusterSprites(map, places, latestDataRef.current.basemapMode === 'satellite');
        syncMapSources(map);
        applyAllVisibility(map);
      };

      map.on('style.load', onStyleReady);
      map.on('load', onStyleReady);

      map.on('error', (ev) => {
        const status = (ev?.error as { status?: number } | undefined)?.status;
        const msg = String(ev?.error?.message || '');
        if (
          status === 0 ||
          status === 502 ||
          status === 504 ||
          msg.includes('Failed to fetch') ||
          msg.includes('NetworkError')
        ) {
          tileErrors += 1;
          if (tileErrors >= 4) {
            callbacksRef.current.onOfflineDetected(true);
          }
        }
      });

      // Unified GPU feature-state Hover Highlight + Cursor Bus
      const clearHover = () => {
        if (hoveredRef.current && map && styleReadyRef.current) {
          try {
            map.setFeatureState(hoveredRef.current, { hover: false });
          } catch {
            // ignore
          }
        }
        hoveredRef.current = null;
      };

      const interactivePointLayers = [
        'ru-units-t1',
        'ru-units-t2',
        'ru-units-t3',
        'ua-units-t1',
        'ua-units-t2',
        'ua-units-t3',
        'ru-units-cluster-badge',
        'ua-units-cluster-badge',
        'tactical-arrows-symbol',
        'campaign-anchors-symbol',
        'ref-place-labels-t1',
        'ref-place-labels-t2',
        'ref-place-labels-t3',
        'ref-city-dots-t1',
        'ref-city-dots-t2',
        'ref-frontline-dots',
      ];

      const interactiveLinePolyLayers = [
        'ref-fortifications-line',
        'zone-occupied-fill',
        'zone-pre2022-fill',
        'zone-crossborder-fill',
        'zone-contested-fill',
        'zone-liberated-fill',
        'ref-waterbodies-fill',
        'ref-rivers-line',
        'ref-railways-line',
        'ref-oblasts-fill',
      ];

      map.on('mousemove', (e) => {
        if (!map || !styleReadyRef.current) return;
        if (callbacksRef.current.measureActive) {
          map.getCanvas().style.cursor = 'crosshair';
          return;
        }

        const existingPoints = interactivePointLayers.filter((id) => map!.getLayer(id));
        const ptHits = existingPoints.length > 0 ? map.queryRenderedFeatures(e.point, { layers: existingPoints }) : [];
        if (ptHits.length > 0) {
          clearHover();
          map.getCanvas().style.cursor = 'pointer';
          return;
        }

        const existingPoly = interactiveLinePolyLayers.filter((id) => map!.getLayer(id));
        const polyHits = existingPoly.length > 0 ? map.queryRenderedFeatures(e.point, { layers: existingPoly }) : [];
        if (polyHits.length > 0) {
          const hit = polyHits[0];
          map.getCanvas().style.cursor = 'pointer';
          if (hit.id !== undefined && hit.source && (hit.source === 'frontline' || hit.source === 'oblasts' || hit.source === 'fortifications')) {
            if (!hoveredRef.current || hoveredRef.current.source !== hit.source || hoveredRef.current.id !== hit.id) {
              clearHover();
              hoveredRef.current = { source: hit.source, id: hit.id };
              try {
                map.setFeatureState(hoveredRef.current, { hover: true });
              } catch {
                // ignore
              }
            }
          } else {
            clearHover();
          }
          return;
        }

        clearHover();
        map.getCanvas().style.cursor = '';
      });

      map.on('mouseleave', () => {
        clearHover();
      });

      // Unified Global Click Interaction Bus
      map.on('click', (e) => {
        if (!map || !styleReadyRef.current) return;
        const coords: [number, number] = [
          Math.round(e.lngLat.lng * 10000) / 10000,
          Math.round(e.lngLat.lat * 10000) / 10000,
        ];

        if (callbacksRef.current.measureActive) {
          callbacksRef.current.onAddMeasurePoint(coords);
          return;
        }

        // 1. Cluster expand click
        const clusterLayers = ['ru-units-cluster-badge', 'ua-units-cluster-badge'].filter((id) =>
          map!.getLayer(id)
        );
        if (clusterLayers.length > 0) {
          const clusterHits = map.queryRenderedFeatures(e.point, { layers: clusterLayers });
          if (clusterHits.length > 0 && clusterHits[0].geometry.type === 'Point') {
            const c = clusterHits[0].geometry.coordinates as [number, number];
            map.flyTo({ center: c, zoom: Math.max(map.getZoom() + 2.2, 8.2), duration: 500 });
            return;
          }
        }

        // 2. Unit milsymbol click (RU DeepStateMap / UA Project Owl)
        const unitLayers = ['ru-units-t1', 'ru-units-t2', 'ru-units-t3', 'ua-units-t1', 'ua-units-t2', 'ua-units-t3'].filter(
          (id) => map!.getLayer(id)
        );
        if (unitLayers.length > 0) {
          const hits = map.queryRenderedFeatures(e.point, { layers: unitLayers });
          if (hits.length > 0) {
            const uid = String(hits[0].properties?.id || '');
            const unit = unitLookupRef.current.get(uid);
            if (unit) {
              callbacksRef.current.onInspectUnit(unit);
              return;
            }
          }
        }

        // 3. Per-frame 16-bearing attack arrow click
        if (map.getLayer('tactical-arrows-symbol')) {
          const arrHits = map.queryRenderedFeatures(e.point, { layers: ['tactical-arrows-symbol'] });
          if (arrHits.length > 0) {
            const aid = String(arrHits[0].properties?.id || '');
            const arrow = arrowLookupRef.current.get(aid);
            if (arrow) {
              callbacksRef.current.onInspectArrow(arrow);
              return;
            }
          }
        }

        // 4. Contextual campaign anchor click
        if (map.getLayer('campaign-anchors-symbol')) {
          const campHits = map.queryRenderedFeatures(e.point, { layers: ['campaign-anchors-symbol'] });
          if (campHits.length > 0) {
            const cid = String(campHits[0].properties?.id || '');
            if (cid) {
              callbacksRef.current.onSelectCampaign(cid);
              return;
            }
          }
        }

        // 5. City / Frontline town dot or label click
        const placeHitLayers = [
          'ref-place-labels-t1',
          'ref-place-labels-t2',
          'ref-place-labels-t3',
          'ref-city-dots-t1',
          'ref-city-dots-t2',
          'ref-frontline-dots',
        ].filter((id) => map!.getLayer(id));
        if (placeHitLayers.length > 0) {
          const pHits = map.queryRenderedFeatures(e.point, { layers: placeHitLayers });
          if (pHits.length > 0) {
            const pid = String(pHits[0].properties?.id || '');
            if (pid) {
              callbacksRef.current.onInspectPlace(pid);
              return;
            }
          }
        }

        // 6. Fortification click
        if (map.getLayer('ref-fortifications-line')) {
          const fHits = map.queryRenderedFeatures(e.point, { layers: ['ref-fortifications-line'] });
          if (fHits.length > 0 && fHits[0].properties) {
            callbacksRef.current.onInspectFortification(fHits[0].properties as Record<string, string>);
            return;
          }
        }

        // 7. Control polygon or arbitrary map coordinate -> Location Time Machine Inspection!
        const zoneLayers = [
          'zone-occupied-fill',
          'zone-pre2022-fill',
          'zone-crossborder-fill',
          'zone-contested-fill',
          'zone-liberated-fill',
        ].filter((id) => map!.getLayer(id));
        const zHits = zoneLayers.length > 0 ? map.queryRenderedFeatures(e.point, { layers: zoneLayers }) : [];
        if (zHits.length > 0 && zHits[0].properties) {
          callbacksRef.current.onInspectLocation(coords, zHits[0].properties as ControlPolygonProps);
          return;
        }

        // 8. Waterbody / River / Railway click if not inside a frontline polygon
        const waterLayers = ['ref-waterbodies-fill', 'ref-rivers-line'].filter((id) => map!.getLayer(id));
        const wHits = waterLayers.length > 0 ? map.queryRenderedFeatures(e.point, { layers: waterLayers }) : [];
        if (wHits.length > 0 && wHits[0].properties) {
          callbacksRef.current.onInspectWater(wHits[0].properties as Record<string, string>, coords);
          return;
        }

        if (map.getLayer('ref-railways-line')) {
          const rHits = map.queryRenderedFeatures(e.point, { layers: ['ref-railways-line'] });
          if (rHits.length > 0 && rHits[0].properties) {
            callbacksRef.current.onInspectRailway(rHits[0].properties as Record<string, unknown>, coords);
            return;
          }
        }

        // 9. Fallback: Any arbitrary map coordinate (opens Location Time Machine + Oblast switcher!)
        callbacksRef.current.onInspectLocation(coords, null);
      });
    })();

    return () => {
      disposed = true;
      styleReadyRef.current = false;
      if (map) {
        map.remove();
      }
      mapRef.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [geo, places]);

  // Sync dynamic sources & visibility whenever data or toggles change
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !styleReadyRef.current) return;
    syncMapSources(map);
    applyAllVisibility(map);
  }, [
    activeSnapshot,
    tacticalFrame,
    compareActive,
    compareDisplayMode,
    compareSnapshotA,
    compareSnapshotB,
    compareDiff,
    basemapMode,
    referenceLayers,
    campaigns,
    currentDate,
    selectedCampaignId,
    measurePoints,
    searchPin,
    selectedCoords,
  ]);

  // Re-tint GPU place label sprites when toggling satellite (dark) vs light basemaps
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !styleReadyRef.current) return;
    registerPlaceAndClusterSprites(map, places, basemapMode === 'satellite');
  }, [basemapMode, places]);

  // Update selected Oblast feature-state highlight
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !styleReadyRef.current) return;
    if (selectedOblastNumericIdRef.current !== null) {
      try {
        map.setFeatureState({ source: 'oblasts', id: selectedOblastNumericIdRef.current }, { selected: false });
      } catch {
        // ignore
      }
      selectedOblastNumericIdRef.current = null;
    }
    if (selectedOblastId) {
      const idx = (geo.oblasts.features || []).findIndex(
        (f) => String(f.properties?.id || f.properties?.nameEn) === selectedOblastId
      );
      if (idx >= 0) {
        const numId = idx + 1;
        selectedOblastNumericIdRef.current = numId;
        try {
          map.setFeatureState({ source: 'oblasts', id: numId }, { selected: true });
        } catch {
          // ignore
        }
      }
    }
  }, [selectedOblastId, geo.oblasts]);

  return (
    <div className="map-stage" data-testid="map-stage">
      <div ref={containerRef} className="map-canvas" data-testid="map-canvas-primary" />
    </div>
  );
});

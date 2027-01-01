import type { LayerSpecification, StyleSpecification } from 'maplibre-gl';
import type { FeatureCollection } from 'geojson';
import type { BasemapMode, PlaceItem, ReferenceLayerState } from '../types';
import type { StaticGeoBundle } from './dataLoader';
import { WATER_LABELS } from './placeLabelSprites';

const EMPTY_FC: FeatureCollection = { type: 'FeatureCollection', features: [] };

// OpenFreeMap Liberty symbol layers that conflict with our bilingual Chinese labels at low/mid zoom
const OFM_HIDDEN_LABEL_LAYERS = new Set([
  'label_country_1',
  'label_country_2',
  'label_country_3',
  'label_state',
  'label_city_capital',
  'label_city',
  'label_other',
  'water_name_point_label',
  'water_name_line_label',
  'waterway_line_label',
  'airport',
]);

// OpenFreeMap detail labels retained ONLY at high zoom (z >= 11) so villages, roads & POIs shine up close
const OFM_HIGH_ZOOM_LABEL_LAYERS = new Set([
  'label_town',
  'label_village',
  'highway-name-major',
  'highway-name-minor',
  'highway-name-path',
  'highway-shield-non-us',
  'highway-shield-us-interstate',
  'road_shield_us',
  'poi_r20',
  'poi_r7',
  'poi_r1',
  'poi_transit',
]);

export function buildPlacesFeatureCollection(places: PlaceItem[]): FeatureCollection {
  return {
    type: 'FeatureCollection',
    features: places.map((p, idx) => ({
      type: 'Feature',
      id: idx + 1,
      properties: {
        id: p.id,
        iconId: `place-lbl-${p.id}`,
        nameZh: p.nameZh,
        nameEn: p.nameEn,
        regionZh: p.regionZh,
        tier: p.tier,
        kind: p.kind,
      },
      geometry: {
        type: 'Point',
        coordinates: p.coords,
      },
    })),
  };
}

export function buildWaterLabelsFeatureCollection(): FeatureCollection {
  return {
    type: 'FeatureCollection',
    features: WATER_LABELS.map((w, idx) => ({
      type: 'Feature',
      id: idx + 1,
      properties: {
        id: w.id,
        iconId: `water-lbl-${w.id}`,
        nameZh: w.nameZh,
        nameEn: w.nameEn,
        kind: w.kind,
      },
      geometry: {
        type: 'Point',
        coordinates: w.coords,
      },
    })),
  };
}

/**
 * Fetch OpenFreeMap Liberty style JSON via our local disk cache proxy (/api/tile-cache/ofm/styles/liberty)
 * with a tight timeout so offline startup never stalls.
 */
export async function fetchCachedOpenFreeMapStyle(timeoutMs = 5500): Promise<StyleSpecification | null> {
  if (typeof navigator !== 'undefined' && !navigator.onLine) {
    return null;
  }
  const candidates = ['/api/tile-cache/ofm/styles/liberty', 'https://tiles.openfreemap.org/styles/liberty'];
  for (const url of candidates) {
    try {
      const res = await fetch(url, { signal: AbortSignal.timeout(timeoutMs) });
      if (!res.ok) continue;
      const contentType = res.headers.get('content-type') || '';
      if (!contentType.toLowerCase().includes('json')) continue;
      const json = (await res.json()) as StyleSpecification;
      if (json && json.version === 8 && Array.isArray(json.layers) && json.sources) {
        return json;
      }
    } catch {
      // Try next candidate or fall back cleanly to offline vector basemap
    }
  }
  return null;
}

/**
 * Harmonize OpenFreeMap Liberty layers for Light Editorial Cartography:
 * - Soften land/water/forest tones so strategic 4-color frontline zones pop cleanly.
 * - Hide conflicting foreign-language country/state/city labels; preserve village/town/road labels at z11+.
 * - Prefix every layer ID with `ofm-` so visibility can be toggled instantaneously between basemap modes.
 */
function adaptOpenFreeMapLayers(
  ofmStyle: StyleSpecification,
  visibleInitially: boolean
): { layers: LayerSpecification[]; layerIds: string[] } {
  const adapted: LayerSpecification[] = [];
  const layerIds: string[] = [];

  for (const rawLayer of ofmStyle.layers) {
    // Skip OpenFreeMap's opaque background layer and slow external ne2_shaded raster hillshade
    // so our light mode is 100% crisp WebGL vector tiles with zero raster tile seams!
    if (rawLayer.type === 'background') continue;
    if ('source' in rawLayer && rawLayer.source === 'ne2_shaded') continue;

    const origId = rawLayer.id;
    if (OFM_HIDDEN_LABEL_LAYERS.has(origId)) continue;

    const cloned = JSON.parse(JSON.stringify(rawLayer)) as LayerSpecification & {
      layout?: Record<string, unknown>;
      paint?: Record<string, unknown>;
      minzoom?: number;
    };
    const newId = `ofm-${origId}`;
    cloned.id = newId;
    cloned.layout = {
      ...(cloned.layout || {}),
      visibility: visibleInitially ? 'visible' : 'none',
    };

    // High-zoom village/town/road labels only appear at z11+ to guarantee zero bilingual text clash at z5-z10
    if (OFM_HIGH_ZOOM_LABEL_LAYERS.has(origId)) {
      cloned.minzoom = Math.max(cloned.minzoom ?? 0, origId === 'label_town' ? 10.5 : 11.2);
      if (cloned.paint) {
        cloned.paint['text-opacity'] = 0.78;
      }
    }

    // Soften Liberty palette slightly into warm editorial stone & calm water
    if (origId === 'water' && cloned.paint) {
      cloned.paint['fill-color'] = '#c4daeb';
    } else if ((origId === 'park' || origId === 'landcover_wood' || origId === 'landuse_forest') && cloned.paint) {
      cloned.paint['fill-color'] = '#dde7d8';
      cloned.paint['fill-opacity'] = 0.65;
    } else if (origId === 'building' && cloned.paint) {
      cloned.paint['fill-opacity'] = 0.55;
    } else if (cloned.type === 'raster' && cloned.paint) {
      cloned.paint['raster-fade-duration'] = 0;
      cloned.paint['raster-opacity'] = 0.28;
    }

    adapted.push(cloned);
    layerIds.push(newId);
  }

  return { layers: adapted, layerIds };
}

export interface BuiltMapStyleResult {
  style: StyleSpecification;
  ofmLayerIds: string[];
  hasOpenFreeMap: boolean;
}

export function buildBaseMapStyle(
  geo: StaticGeoBundle,
  places: PlaceItem[],
  initialMode: BasemapMode,
  initialLayers: ReferenceLayerState,
  ofmStyle: StyleSpecification | null = null
): BuiltMapStyleResult {
  const vis = (flag: boolean) => (flag ? 'visible' : 'none');

  // Ensure oblasts carry numeric IDs for MapLibre feature-state hover/select highlighting
  const indexedOblasts: FeatureCollection = {
    type: 'FeatureCollection',
    features: (geo.oblasts.features || []).map((f, idx) => ({
      ...f,
      id: idx + 1,
    })),
  };

  const indexedFortifications: FeatureCollection = {
    type: 'FeatureCollection',
    features: (geo.fortifications.features || []).map((f, idx) => ({
      ...f,
      id: idx + 1,
    })),
  };

  const ofmSources: StyleSpecification['sources'] = {};
  if (ofmStyle?.sources) {
    for (const [key, val] of Object.entries(ofmStyle.sources)) {
      if (key === 'ne2_shaded') continue;
      ofmSources[key] = val;
    }
  }

  const sources: StyleSpecification['sources'] = {
    ...ofmSources,
    // Proxied & locally disk-cached raster alternatives (terrain / satellite) with zero fade blink
    'raster-terrain': {
      type: 'raster',
      tiles: ['/api/tile-cache/esri-terrain/{z}/{y}/{x}'],
      tileSize: 256,
      maxzoom: 13,
      attribution: '© Esri · US National Park Service',
    },
    'raster-satellite': {
      type: 'raster',
      tiles: ['/api/tile-cache/esri-satellite/{z}/{y}/{x}'],
      tileSize: 256,
      maxzoom: 16,
      attribution: '© Esri · Maxar · Earthstar Geographics',
    },
    // Clean offline vector atlas & tactical reference sources
    countries: { type: 'geojson', data: geo.countries },
    oblasts: { type: 'geojson', data: indexedOblasts },
    rivers: { type: 'geojson', data: geo.rivers },
    waterbodies: { type: 'geojson', data: geo.waterbodies },
    railways: { type: 'geojson', data: geo.railways },
    fortifications: { type: 'geojson', data: indexedFortifications },
    places: { type: 'geojson', data: buildPlacesFeatureCollection(places) },
    'water-labels': { type: 'geojson', data: buildWaterLabelsFeatureCollection() },
    // Dynamic frontline, zero-overlap diff, GPU milsymbol units, 16-bearing arrows & inspection sources
    frontline: { type: 'geojson', data: EMPTY_FC },
    'diff-unchanged': { type: 'geojson', data: EMPTY_FC },
    'diff-ru-gain': { type: 'geojson', data: EMPTY_FC },
    'diff-ua-gain': { type: 'geojson', data: EMPTY_FC },
    'tactical-arrows': { type: 'geojson', data: EMPTY_FC },
    'ru-units': { type: 'geojson', data: EMPTY_FC },
    'ru-units-clusters': {
      type: 'geojson',
      data: EMPTY_FC,
      cluster: true,
      clusterMaxZoom: 7,
      clusterRadius: 44,
    },
    'ua-units': { type: 'geojson', data: EMPTY_FC },
    'ua-units-clusters': {
      type: 'geojson',
      data: EMPTY_FC,
      cluster: true,
      clusterMaxZoom: 7,
      clusterRadius: 44,
    },
    'campaign-anchors': { type: 'geojson', data: EMPTY_FC },
    'selected-entity': { type: 'geojson', data: EMPTY_FC },
    measure: { type: 'geojson', data: EMPTY_FC },
    'search-pin': { type: 'geojson', data: EMPTY_FC },
  };

  const adaptedOfm = ofmStyle
    ? adaptOpenFreeMapLayers(ofmStyle, initialMode === 'light')
    : { layers: [], layerIds: [] };

  const layers: LayerSpecification[] = [
    // 1. Offline sea & rich layered archival stone-paper vector base (always present beneath online tiles -> zero white blocks!)
    {
      id: 'offline-sea-bg',
      type: 'background',
      paint: { 'background-color': '#cfe0ee' },
    },
    {
      id: 'offline-land-other',
      type: 'fill',
      source: 'countries',
      filter: ['!=', ['get', 'isUkraine'], true],
      paint: { 'fill-color': '#e7e8e3', 'fill-opacity': 1 },
    },
    {
      id: 'offline-land-ukraine',
      type: 'fill',
      source: 'countries',
      filter: ['==', ['get', 'isUkraine'], true],
      paint: { 'fill-color': '#f4f3ed', 'fill-opacity': 1 },
    },
    {
      id: 'offline-waterbodies-base',
      type: 'fill',
      source: 'waterbodies',
      paint: { 'fill-color': '#b7d4ea', 'fill-opacity': 0.95 },
    },
    {
      id: 'offline-oblasts-base-line',
      type: 'line',
      source: 'oblasts',
      paint: { 'line-color': '#c7cfd8', 'line-width': 0.85, 'line-opacity': 0.82 },
    },
    {
      id: 'offline-rivers-base-line',
      type: 'line',
      source: 'rivers',
      paint: {
        'line-color': ['case', ['==', ['get', 'major'], true], '#6aa2ca', '#92bddb'],
        'line-width': ['case', ['==', ['get', 'major'], true], 2.0, 1.0],
        'line-opacity': 0.86,
      },
    },
    {
      id: 'offline-railways-base-line',
      type: 'line',
      source: 'railways',
      minzoom: 6.2,
      paint: {
        'line-color': '#b9afa2',
        'line-width': 0.8,
        'line-dasharray': [4, 3],
        'line-opacity': 0.5,
      },
    },

    // 2. OpenFreeMap Liberty Vector Basemap layers (default 'light' mode -> crisp infinite vector zoom, zero tile flash!)
    ...adaptedOfm.layers,

    // 3. Proxied & cached raster alternatives with raster-fade-duration: 0 (zero white flash)
    {
      id: 'basemap-terrain-raster',
      type: 'raster',
      source: 'raster-terrain',
      layout: { visibility: vis(initialMode === 'terrain') },
      paint: {
        'raster-fade-duration': 0,
        'raster-opacity': 0.78,
        'raster-brightness-min': 0.1,
        'raster-saturation': -0.16,
        'raster-contrast': 0.14,
      },
    },
    {
      id: 'basemap-satellite-raster',
      type: 'raster',
      source: 'raster-satellite',
      layout: { visibility: vis(initialMode === 'satellite') },
      paint: {
        'raster-fade-duration': 0,
        'raster-opacity': 0.92,
        'raster-brightness-max': 0.88,
        'raster-saturation': -0.06,
      },
    },

    // 4. International borders & Ukraine 1991 sovereign border with crisp editorial casing
    {
      id: 'offline-country-borders',
      type: 'line',
      source: 'countries',
      paint: { 'line-color': '#8592a1', 'line-width': 1.0, 'line-opacity': 0.8 },
    },
    {
      id: 'offline-ukraine-border-casing',
      type: 'line',
      source: 'countries',
      filter: ['==', ['get', 'isUkraine'], true],
      paint: { 'line-color': '#f8f9fa', 'line-width': 3.2, 'line-opacity': 0.7 },
    },
    {
      id: 'offline-ukraine-border',
      type: 'line',
      source: 'countries',
      filter: ['==', ['get', 'isUkraine'], true],
      paint: { 'line-color': '#374759', 'line-width': 1.65, 'line-opacity': 0.92 },
    },

    // 5. Interactive Ukraine 27 Oblasts (with GPU feature-state hover & selection highlight)
    {
      id: 'ref-oblasts-fill',
      type: 'fill',
      source: 'oblasts',
      layout: { visibility: vis(initialLayers.oblasts) },
      paint: {
        'fill-color': '#1e5fa8',
        'fill-opacity': [
          'case',
          ['boolean', ['feature-state', 'selected'], false],
          0.1,
          ['boolean', ['feature-state', 'hover'], false],
          0.05,
          0,
        ],
      },
    },
    {
      id: 'ref-oblasts-line',
      type: 'line',
      source: 'oblasts',
      layout: { visibility: vis(initialLayers.oblasts) },
      paint: {
        'line-color': [
          'case',
          ['boolean', ['feature-state', 'selected'], false],
          '#1e5fa8',
          ['boolean', ['feature-state', 'hover'], false],
          '#3b5878',
          '#6d7d8e',
        ],
        'line-width': [
          'case',
          ['boolean', ['feature-state', 'selected'], false],
          2.2,
          ['boolean', ['feature-state', 'hover'], false],
          1.35,
          0.85,
        ],
        'line-dasharray': [3, 2],
        'line-opacity': 0.75,
      },
    },

    // 6. Strategic Waterbodies (Dnieper Cascade Reservoirs) & Rivers
    {
      id: 'ref-waterbodies-fill',
      type: 'fill',
      source: 'waterbodies',
      layout: { visibility: vis(initialLayers.rivers) },
      paint: { 'fill-color': '#9dc5e4', 'fill-opacity': 0.62 },
    },
    {
      id: 'ref-waterbodies-line',
      type: 'line',
      source: 'waterbodies',
      layout: { visibility: vis(initialLayers.rivers) },
      paint: { 'line-color': '#5c93bf', 'line-width': 0.9, 'line-opacity': 0.75 },
    },
    {
      id: 'ref-rivers-line',
      type: 'line',
      source: 'rivers',
      layout: { visibility: vis(initialLayers.rivers) },
      paint: {
        'line-color': ['case', ['==', ['get', 'major'], true], '#4986b8', '#78add4'],
        'line-width': ['case', ['==', ['get', 'major'], true], 1.9, 1.0],
        'line-opacity': 0.78,
      },
    },

    // 7. Major Railways (default OFF)
    {
      id: 'ref-railways-line',
      type: 'line',
      source: 'railways',
      layout: { visibility: vis(initialLayers.railways) },
      paint: {
        'line-color': '#785e3c',
        'line-width': 1.2,
        'line-dasharray': [4, 2.5],
        'line-opacity': 0.76,
      },
    },

    // 8. Normal-Mode Control Polygons (Strict 4-Color Cartographic Palette + GPU feature-state hover highlight)
    // Automatically hidden in Compare Net-Change mode so 41,445 km² historical blue NEVER pollutes net diff!
    {
      id: 'zone-liberated-fill',
      type: 'fill',
      source: 'frontline',
      filter: ['==', ['get', 'zone'], 'liberated'],
      paint: {
        'fill-color': '#1e5fa8',
        'fill-opacity': ['case', ['boolean', ['feature-state', 'hover'], false], 0.34, 0.24],
      },
    },
    {
      id: 'zone-liberated-line',
      type: 'line',
      source: 'frontline',
      filter: ['==', ['get', 'zone'], 'liberated'],
      paint: {
        'line-color': '#144780',
        'line-width': ['case', ['boolean', ['feature-state', 'hover'], false], 2.0, 1.05],
        'line-opacity': 0.78,
      },
    },
    {
      id: 'zone-contested-fill',
      type: 'fill',
      source: 'frontline',
      filter: ['==', ['get', 'zone'], 'contested'],
      paint: {
        'fill-color': '#7d848c',
        'fill-opacity': ['case', ['boolean', ['feature-state', 'hover'], false], 0.38, 0.28],
      },
    },
    {
      id: 'zone-contested-line',
      type: 'line',
      source: 'frontline',
      filter: ['==', ['get', 'zone'], 'contested'],
      paint: {
        'line-color': '#525962',
        'line-width': ['case', ['boolean', ['feature-state', 'hover'], false], 1.8, 1.0],
        'line-dasharray': [2, 2],
        'line-opacity': 0.85,
      },
    },
    {
      id: 'zone-pre2022-fill',
      type: 'fill',
      source: 'frontline',
      filter: ['==', ['get', 'zone'], 'pre2022'],
      paint: {
        'fill-color': '#752a3f',
        'fill-opacity': ['case', ['boolean', ['feature-state', 'hover'], false], 0.42, 0.33],
      },
    },
    {
      id: 'zone-pre2022-line',
      type: 'line',
      source: 'frontline',
      filter: ['==', ['get', 'zone'], 'pre2022'],
      paint: {
        'line-color': '#561b2c',
        'line-width': ['case', ['boolean', ['feature-state', 'hover'], false], 2.1, 1.3],
        'line-opacity': 0.9,
      },
    },
    {
      id: 'zone-occupied-fill',
      type: 'fill',
      source: 'frontline',
      filter: ['==', ['get', 'zone'], 'occupied'],
      paint: {
        'fill-color': '#c22f2f',
        'fill-opacity': ['case', ['boolean', ['feature-state', 'hover'], false], 0.4, 0.3],
      },
    },
    {
      id: 'zone-occupied-line',
      type: 'line',
      source: 'frontline',
      filter: ['==', ['get', 'zone'], 'occupied'],
      paint: {
        'line-color': '#9b1c1c',
        'line-width': ['case', ['boolean', ['feature-state', 'hover'], false], 2.2, 1.5],
        'line-opacity': 0.94,
      },
    },
    {
      id: 'zone-crossborder-fill',
      type: 'fill',
      source: 'frontline',
      filter: ['==', ['get', 'zone'], 'crossBorder'],
      paint: {
        'fill-color': '#1e5fa8',
        'fill-opacity': ['case', ['boolean', ['feature-state', 'hover'], false], 0.4, 0.3],
      },
    },
    {
      id: 'zone-crossborder-line',
      type: 'line',
      source: 'frontline',
      filter: ['==', ['get', 'zone'], 'crossBorder'],
      paint: {
        'line-color': '#144780',
        'line-width': ['case', ['boolean', ['feature-state', 'hover'], false], 2.2, 1.55],
        'line-opacity': 0.95,
      },
    },

    // 9. Zero-Overlap Net-Change Comparison Layers (faded 0.14 gray unchanged + 2 exclusive high-contrast gain colors)
    {
      id: 'diff-unchanged-fill',
      type: 'fill',
      source: 'diff-unchanged',
      layout: { visibility: 'none' },
      paint: { 'fill-color': '#64748b', 'fill-opacity': 0.14 },
    },
    {
      id: 'diff-unchanged-line',
      type: 'line',
      source: 'diff-unchanged',
      layout: { visibility: 'none' },
      paint: { 'line-color': '#64748b', 'line-width': 0.9, 'line-opacity': 0.38 },
    },
    {
      id: 'diff-ru-gain-fill',
      type: 'fill',
      source: 'diff-ru-gain',
      layout: { visibility: 'none' },
      paint: { 'fill-color': '#c82424', 'fill-opacity': 0.5 },
    },
    {
      id: 'diff-ru-gain-line',
      type: 'line',
      source: 'diff-ru-gain',
      layout: { visibility: 'none' },
      paint: { 'line-color': '#7f1111', 'line-width': 2.0 },
    },
    {
      id: 'diff-ua-gain-fill',
      type: 'fill',
      source: 'diff-ua-gain',
      layout: { visibility: 'none' },
      paint: { 'fill-color': '#1758a8', 'fill-opacity': 0.5 },
    },
    {
      id: 'diff-ua-gain-line',
      type: 'line',
      source: 'diff-ua-gain',
      layout: { visibility: 'none' },
      paint: { 'line-color': '#0d366b', 'line-width': 2.0 },
    },

    // 10. Fortification Reference Belts (default OFF, hover/click enabled)
    {
      id: 'ref-fortifications-line',
      type: 'line',
      source: 'fortifications',
      layout: { visibility: vis(initialLayers.fortifications) },
      paint: {
        'line-color': ['case', ['==', ['get', 'side'], 'UA'], '#1e5fa8', '#b85a18'],
        'line-width': [
          'case',
          ['boolean', ['feature-state', 'hover'], false],
          3.4,
          ['==', ['get', 'tier'], 'primary'],
          2.3,
          1.6,
        ],
        'line-dasharray': [2.5, 1.5],
        'line-opacity': 0.92,
      },
    },

    // 11. GPU Per-Frame 16-Bearing DeepStateMap Attack Arrows
    {
      id: 'tactical-arrows-symbol',
      type: 'symbol',
      source: 'tactical-arrows',
      layout: {
        visibility: vis(initialLayers.arrows),
        'icon-image': 'dsm-attack-arrow',
        'icon-rotate': ['get', 'bearing'],
        'icon-rotation-alignment': 'map',
        'icon-pitch-alignment': 'map',
        'icon-allow-overlap': false,
        'icon-padding': ['interpolate', ['linear'], ['zoom'], 5, 14, 7.5, 6, 10, 2],
        'icon-size': ['interpolate', ['linear'], ['zoom'], 4.8, 0.52, 7.5, 0.68, 10.5, 0.82],
      },
      paint: {
        'icon-opacity': 0.94,
      },
    },

    // 12. GPU Tiered NATO APP-6 milsymbol Force Layers
    // Low-zoom (< 7.5) aggregate clusters (pure Canvas sprites -> 100% offline-proof)
    {
      id: 'ru-units-cluster-badge',
      type: 'symbol',
      source: 'ru-units-clusters',
      maxzoom: 7.5,
      filter: ['has', 'point_count'],
      layout: {
        visibility: vis(initialLayers.forces),
        'icon-image': [
          'step',
          ['get', 'point_count'],
          'cluster-ru-b1',
          5,
          'cluster-ru-b2',
          10,
          'cluster-ru-b3',
          25,
          'cluster-ru-b4',
          50,
          'cluster-ru-b5',
        ],
        'icon-size': ['interpolate', ['linear'], ['zoom'], 4.8, 0.72, 7.2, 0.86],
        'icon-allow-overlap': false,
        'icon-padding': 4,
      },
    },
    {
      id: 'ua-units-cluster-badge',
      type: 'symbol',
      source: 'ua-units-clusters',
      maxzoom: 7.5,
      filter: ['has', 'point_count'],
      layout: {
        visibility: vis(initialLayers.uaForces),
        'icon-image': [
          'step',
          ['get', 'point_count'],
          'cluster-ua-b1',
          5,
          'cluster-ua-b2',
          10,
          'cluster-ua-b3',
          25,
          'cluster-ua-b4',
          50,
          'cluster-ua-b5',
        ],
        'icon-size': ['interpolate', ['linear'], ['zoom'], 4.8, 0.72, 7.2, 0.86],
        'icon-allow-overlap': false,
        'icon-padding': 4,
      },
    },
    // Tier 1 (all zooms): Russian & Ukrainian Army/Corps Headquarters
    {
      id: 'ru-units-t1',
      type: 'symbol',
      source: 'ru-units',
      filter: ['==', ['get', 'tier'], 1],
      layout: {
        visibility: vis(initialLayers.forces),
        'icon-image': ['get', 'iconId'],
        'icon-size': ['interpolate', ['linear'], ['zoom'], 4.8, 0.62, 8.0, 0.82, 11.0, 0.96],
        'icon-allow-overlap': false,
        'icon-padding': 4,
      },
    },
    {
      id: 'ua-units-t1',
      type: 'symbol',
      source: 'ua-units',
      filter: ['==', ['get', 'tier'], 1],
      layout: {
        visibility: vis(initialLayers.uaForces),
        'icon-image': ['get', 'iconId'],
        'icon-size': ['interpolate', ['linear'], ['zoom'], 4.8, 0.62, 8.0, 0.82, 11.0, 0.96],
        'icon-allow-overlap': false,
        'icon-padding': 4,
      },
    },
    // Tier 2 (z >= 7.5): Divisions & Brigades
    {
      id: 'ru-units-t2',
      type: 'symbol',
      source: 'ru-units',
      minzoom: 7.5,
      filter: ['==', ['get', 'tier'], 2],
      layout: {
        visibility: vis(initialLayers.forces),
        'icon-image': ['get', 'iconId'],
        'icon-size': ['interpolate', ['linear'], ['zoom'], 7.5, 0.68, 10.5, 0.92],
        'icon-allow-overlap': false,
        'icon-padding': 3,
      },
    },
    {
      id: 'ua-units-t2',
      type: 'symbol',
      source: 'ua-units',
      minzoom: 7.5,
      filter: ['==', ['get', 'tier'], 2],
      layout: {
        visibility: vis(initialLayers.uaForces),
        'icon-image': ['get', 'iconId'],
        'icon-size': ['interpolate', ['linear'], ['zoom'], 7.5, 0.68, 10.5, 0.92],
        'icon-allow-overlap': false,
        'icon-padding': 3,
      },
    },
    // Tier 3 (z >= 9.5): Regiments, Battalions & Military Airfields
    {
      id: 'ru-units-t3',
      type: 'symbol',
      source: 'ru-units',
      minzoom: 9.5,
      filter: ['==', ['get', 'tier'], 3],
      layout: {
        visibility: vis(initialLayers.forces),
        'icon-image': ['get', 'iconId'],
        'icon-size': ['interpolate', ['linear'], ['zoom'], 9.5, 0.72, 12.0, 0.94],
        'icon-allow-overlap': false,
        'icon-padding': 2,
      },
    },
    {
      id: 'ua-units-t3',
      type: 'symbol',
      source: 'ua-units',
      minzoom: 9.5,
      filter: ['==', ['get', 'tier'], 3],
      layout: {
        visibility: vis(initialLayers.uaForces),
        'icon-image': ['get', 'iconId'],
        'icon-size': ['interpolate', ['linear'], ['zoom'], 9.5, 0.72, 12.0, 0.94],
        'icon-allow-overlap': false,
        'icon-padding': 2,
      },
    },

    // 13. Contextual Campaign Anchors (ONLY active or selected campaigns — never 28 permanently piled pins!)
    {
      id: 'campaign-anchors-symbol',
      type: 'symbol',
      source: 'campaign-anchors',
      layout: {
        'icon-image': 'campaign-anchor',
        'icon-size': ['interpolate', ['linear'], ['zoom'], 4.8, 0.64, 8.5, 0.86],
        'icon-allow-overlap': true,
      },
    },

    // 14. Zoom-Tiered City Dots & Pure-GPU Bilingual Chinese Place Labels (zero DOM clutter, zero collision!)
    {
      id: 'ref-water-labels',
      type: 'symbol',
      source: 'water-labels',
      layout: {
        visibility: vis(initialLayers.cityLabels),
        'icon-image': ['get', 'iconId'],
        'icon-size': 0.88,
        'icon-allow-overlap': false,
        'icon-padding': 8,
      },
    },
    {
      id: 'ref-city-dots-t1',
      type: 'circle',
      source: 'places',
      layout: { visibility: vis(initialLayers.cityLabels) },
      filter: ['==', ['get', 'tier'], 1],
      paint: {
        'circle-radius': 4.0,
        'circle-color': '#1f2937',
        'circle-stroke-color': '#f8f9fa',
        'circle-stroke-width': 1.6,
      },
    },
    {
      id: 'ref-city-dots-t2',
      type: 'circle',
      source: 'places',
      minzoom: 7.5,
      layout: { visibility: vis(initialLayers.cityLabels) },
      filter: ['==', ['get', 'tier'], 2],
      paint: {
        'circle-radius': 3.1,
        'circle-color': '#2b3746',
        'circle-stroke-color': '#f8f9fa',
        'circle-stroke-width': 1.4,
      },
    },
    {
      id: 'ref-frontline-dots',
      type: 'circle',
      source: 'places',
      minzoom: 9.5,
      layout: { visibility: vis(initialLayers.cityLabels) },
      filter: ['==', ['get', 'tier'], 3],
      paint: {
        'circle-radius': 2.8,
        'circle-color': '#9b1c1c',
        'circle-stroke-color': '#f8f9fa',
        'circle-stroke-width': 1.3,
      },
    },
    {
      id: 'ref-place-labels-t1',
      type: 'symbol',
      source: 'places',
      layout: {
        visibility: vis(initialLayers.cityLabels),
        'icon-image': ['get', 'iconId'],
        'icon-anchor': 'bottom',
        'icon-offset': [0, -6],
        'icon-size': 0.94,
        'icon-allow-overlap': false,
        'icon-padding': 4,
      },
      filter: ['==', ['get', 'tier'], 1],
    },
    {
      id: 'ref-place-labels-t2',
      type: 'symbol',
      source: 'places',
      minzoom: 7.5,
      layout: {
        visibility: vis(initialLayers.cityLabels),
        'icon-image': ['get', 'iconId'],
        'icon-anchor': 'bottom',
        'icon-offset': [0, -5],
        'icon-size': 0.9,
        'icon-allow-overlap': false,
        'icon-padding': 3,
      },
      filter: ['==', ['get', 'tier'], 2],
    },
    {
      id: 'ref-place-labels-t3',
      type: 'symbol',
      source: 'places',
      minzoom: 9.5,
      layout: {
        visibility: vis(initialLayers.cityLabels),
        'icon-image': ['get', 'iconId'],
        'icon-anchor': 'bottom',
        'icon-offset': [0, -5],
        'icon-size': 0.88,
        'icon-allow-overlap': false,
        'icon-padding': 2,
      },
      filter: ['==', ['get', 'tier'], 3],
    },

    // 15. Selected Entity / Inspection Point Highlight Ring
    {
      id: 'selected-entity-ring',
      type: 'circle',
      source: 'selected-entity',
      paint: {
        'circle-radius': 15,
        'circle-color': 'rgba(30, 95, 168, 0.16)',
        'circle-stroke-color': '#1e5fa8',
        'circle-stroke-width': 2.2,
      },
    },
    {
      id: 'selected-entity-dot',
      type: 'circle',
      source: 'selected-entity',
      paint: {
        'circle-radius': 4,
        'circle-color': '#1e5fa8',
        'circle-stroke-color': '#f8f9fa',
        'circle-stroke-width': 1.6,
      },
    },

    // 16. Distance measurement line & vertices
    {
      id: 'measure-line',
      type: 'line',
      source: 'measure',
      filter: ['==', ['geometry-type'], 'LineString'],
      paint: {
        'line-color': '#1e5fa8',
        'line-width': 2.5,
        'line-dasharray': [3, 2],
      },
    },
    {
      id: 'measure-points',
      type: 'circle',
      source: 'measure',
      filter: ['==', ['geometry-type'], 'Point'],
      paint: {
        'circle-radius': 5,
        'circle-color': '#1e5fa8',
        'circle-stroke-color': '#f8f9fa',
        'circle-stroke-width': 2,
      },
    },

    // 17. Quick-search target highlight ring
    {
      id: 'search-pin-ring',
      type: 'circle',
      source: 'search-pin',
      paint: {
        'circle-radius': 14,
        'circle-color': 'rgba(30, 95, 168, 0.16)',
        'circle-stroke-color': '#1e5fa8',
        'circle-stroke-width': 2,
      },
    },
    {
      id: 'search-pin-center',
      type: 'circle',
      source: 'search-pin',
      paint: {
        'circle-radius': 4,
        'circle-color': '#1e5fa8',
        'circle-stroke-color': '#f8f9fa',
        'circle-stroke-width': 1.5,
      },
    },
  ];

  const style: StyleSpecification = {
    version: 8,
    name: 'Light Editorial Cartography v2.0 — OpenFreeMap Liberty + GPU NATO Tactical Atlas',
    ...(ofmStyle?.glyphs ? { glyphs: ofmStyle.glyphs } : {}),
    ...(ofmStyle?.sprite ? { sprite: ofmStyle.sprite } : {}),
    sources,
    layers,
  };

  return {
    style,
    ofmLayerIds: adaptedOfm.layerIds,
    hasOpenFreeMap: adaptedOfm.layerIds.length > 0,
  };
}

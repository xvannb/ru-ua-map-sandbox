import type { StyleSpecification } from 'maplibre-gl';
import type { FeatureCollection } from 'geojson';
import type { BasemapMode, PlaceItem, ReferenceLayerState } from '../types';
import type { StaticGeoBundle } from './dataLoader';

const EMPTY_FC: FeatureCollection = { type: 'FeatureCollection', features: [] };

export function buildPlacesFeatureCollection(places: PlaceItem[]): FeatureCollection {
  return {
    type: 'FeatureCollection',
    features: places.map((p) => ({
      type: 'Feature',
      properties: {
        id: p.id,
        label: `${p.nameZh}\n${p.nameEn}`,
        nameZh: p.nameZh,
        nameEn: p.nameEn,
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

export function buildBaseMapStyle(
  geo: StaticGeoBundle,
  places: PlaceItem[],
  initialMode: BasemapMode,
  initialLayers: ReferenceLayerState
): StyleSpecification {
  const vis = (flag: boolean) => (flag ? 'visible' : 'none');

  return {
    version: 8,
    name: 'Light Editorial Cartography v1.2 — High-Detail Topo + 4-Color OSINT Atlas',
    sources: {
      // High-detail watermark-free light topographic basemap (forests, villages, roads, contours)
      'raster-light': {
        type: 'raster',
        tiles: [
          'https://server.arcgisonline.com/ArcGIS/rest/services/World_Topo_Map/MapServer/tile/{z}/{y}/{x}',
        ],
        tileSize: 256,
        maxzoom: 16,
        attribution: '© Esri · HERE · Garmin · OpenStreetMap · GIS User Community',
      },
      'raster-terrain': {
        type: 'raster',
        tiles: [
          'https://server.arcgisonline.com/ArcGIS/rest/services/World_Shaded_Relief/MapServer/tile/{z}/{y}/{x}',
        ],
        tileSize: 256,
        maxzoom: 13,
        attribution: '© Esri · US National Park Service',
      },
      'raster-satellite': {
        type: 'raster',
        tiles: [
          'https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}',
        ],
        tileSize: 256,
        maxzoom: 16,
        attribution: '© Esri · Maxar · Earthstar Geographics',
      },
      // Local offline light vector atlas & tactical reference sources
      countries: { type: 'geojson', data: geo.countries },
      oblasts: { type: 'geojson', data: geo.oblasts },
      rivers: { type: 'geojson', data: geo.rivers },
      railways: { type: 'geojson', data: geo.railways },
      fortifications: { type: 'geojson', data: geo.fortifications },
      places: { type: 'geojson', data: buildPlacesFeatureCollection(places) },
      // Dynamic frontline, thrust arrows & analysis sources
      frontline: { type: 'geojson', data: EMPTY_FC },
      'thrust-arrows': { type: 'geojson', data: EMPTY_FC },
      'diff-ru-gain': { type: 'geojson', data: EMPTY_FC },
      'diff-ua-gain': { type: 'geojson', data: EMPTY_FC },
      measure: { type: 'geojson', data: EMPTY_FC },
      'search-pin': { type: 'geojson', data: EMPTY_FC },
    },
    layers: [
      // 1. Offline pale cartographic sea background (Black Sea & Sea of Azov, never blank white)
      {
        id: 'offline-sea-bg',
        type: 'background',
        paint: {
          'background-color': '#d4e2ee',
        },
      },
      // 2. Offline land polygons — layered archival stone neighbors vs ivory Ukraine + subtle oblast fill
      {
        id: 'offline-land-other',
        type: 'fill',
        source: 'countries',
        filter: ['!=', ['get', 'isUkraine'], true],
        paint: {
          'fill-color': '#e6e8e4',
          'fill-opacity': 1,
        },
      },
      {
        id: 'offline-land-ukraine',
        type: 'fill',
        source: 'countries',
        filter: ['==', ['get', 'isUkraine'], true],
        paint: {
          'fill-color': '#f5f4ee',
          'fill-opacity': 1,
        },
      },
      // Subtle offline administrative texture & rivers underneath external tiles (enriches pure-offline mode)
      {
        id: 'offline-oblasts-base-line',
        type: 'line',
        source: 'oblasts',
        paint: {
          'line-color': '#c4cdd6',
          'line-width': 0.9,
          'line-opacity': 0.85,
        },
      },
      {
        id: 'offline-rivers-base-line',
        type: 'line',
        source: 'rivers',
        paint: {
          'line-color': ['case', ['==', ['get', 'major'], true], '#6ca4cc', '#94bedb'],
          'line-width': ['case', ['==', ['get', 'major'], true], 2.0, 1.0],
          'line-opacity': 0.88,
        },
      },
      {
        id: 'offline-railways-base-line',
        type: 'line',
        source: 'railways',
        minzoom: 6.2,
        paint: {
          'line-color': '#b8aea0',
          'line-width': 0.8,
          'line-dasharray': [4, 3],
          'line-opacity': 0.55,
        },
      },
      // 3. Optional external raster tiles (high-detail Esri World Topo Map default; gracefully falls back to offline layers above)
      {
        id: 'basemap-light-raster',
        type: 'raster',
        source: 'raster-light',
        layout: { visibility: vis(initialMode === 'light') },
        paint: {
          'raster-opacity': 0.95,
          'raster-contrast': 0.04,
          'raster-saturation': -0.06,
        },
      },
      {
        id: 'basemap-terrain-raster',
        type: 'raster',
        source: 'raster-terrain',
        layout: { visibility: vis(initialMode === 'terrain') },
        paint: {
          'raster-opacity': 0.72,
          'raster-brightness-min': 0.10,
          'raster-saturation': -0.18,
          'raster-contrast': 0.14,
        },
      },
      {
        id: 'basemap-satellite-raster',
        type: 'raster',
        source: 'raster-satellite',
        layout: { visibility: vis(initialMode === 'satellite') },
        paint: {
          'raster-opacity': 0.90,
          'raster-brightness-max': 0.88,
          'raster-saturation': -0.08,
        },
      },
      // 4. International borders & Ukraine 1991 sovereign border with crisp casing
      {
        id: 'offline-country-borders',
        type: 'line',
        source: 'countries',
        paint: {
          'line-color': '#8694a3',
          'line-width': 1.0,
          'line-opacity': 0.82,
        },
      },
      {
        id: 'offline-ukraine-border-casing',
        type: 'line',
        source: 'countries',
        filter: ['==', ['get', 'isUkraine'], true],
        paint: {
          'line-color': '#f8f9fa',
          'line-width': 3.2,
          'line-opacity': 0.68,
        },
      },
      {
        id: 'offline-ukraine-border',
        type: 'line',
        source: 'countries',
        filter: ['==', ['get', 'isUkraine'], true],
        paint: {
          'line-color': '#3f4f61',
          'line-width': 1.65,
          'line-opacity': 0.90,
        },
      },
      // 5. Reference layer: Ukraine Oblasts (ADM1)
      {
        id: 'ref-oblasts-line',
        type: 'line',
        source: 'oblasts',
        layout: { visibility: vis(initialLayers.oblasts) },
        paint: {
          'line-color': '#6e7e8f',
          'line-width': 0.85,
          'line-dasharray': [3, 2],
          'line-opacity': 0.65,
        },
      },
      // 6. Reference layer: Strategic Rivers (Dnieper, Dniester, Siverskyi Donets, etc.)
      {
        id: 'ref-rivers-line',
        type: 'line',
        source: 'rivers',
        layout: { visibility: vis(initialLayers.rivers) },
        paint: {
          'line-color': ['case', ['==', ['get', 'major'], true], '#4b89ba', '#78add4'],
          'line-width': ['case', ['==', ['get', 'major'], true], 2.0, 1.05],
          'line-opacity': 0.78,
        },
      },
      // 7. Reference layer: Major Railways (default OFF to keep primary view clean)
      {
        id: 'ref-railways-line',
        type: 'line',
        source: 'railways',
        layout: { visibility: vis(initialLayers.railways) },
        paint: {
          'line-color': '#785e3c',
          'line-width': 1.2,
          'line-dasharray': [4, 2.5],
          'line-opacity': 0.78,
        },
      },
      // 8. Frontline Control Polygons — Strict 4-Color Cartographic Palette
      // Fill opacity calibrated in 0.28 ~ 0.34 so Esri World Topo forests, villages & roads show cleanly underneath
      // Color 4: UA Recaptured / Cross-border (crisp deep cobalt blue, distinct from pale sky water)
      {
        id: 'zone-liberated-fill',
        type: 'fill',
        source: 'frontline',
        filter: ['==', ['get', 'zone'], 'liberated'],
        paint: {
          'fill-color': '#1e5fa8',
          'fill-opacity': 0.26,
        },
      },
      {
        id: 'zone-liberated-line',
        type: 'line',
        source: 'frontline',
        filter: ['==', ['get', 'zone'], 'liberated'],
        paint: {
          'line-color': '#144780',
          'line-width': 1.15,
          'line-opacity': 0.80,
        },
      },
      // Color 3: Contested / Gray Zone (cool restrained neutral gray)
      {
        id: 'zone-contested-fill',
        type: 'fill',
        source: 'frontline',
        filter: ['==', ['get', 'zone'], 'contested'],
        paint: {
          'fill-color': '#7d848c',
          'fill-opacity': 0.28,
        },
      },
      {
        id: 'zone-contested-line',
        type: 'line',
        source: 'frontline',
        filter: ['==', ['get', 'zone'], 'contested'],
        paint: {
          'line-color': '#565d66',
          'line-width': 1.05,
          'line-dasharray': [2, 2],
          'line-opacity': 0.84,
        },
      },
      // Color 2: Pre-2022 (2014 Crimea/Donbas) — deeper desaturated dark burgundy-plum
      {
        id: 'zone-pre2022-fill',
        type: 'fill',
        source: 'frontline',
        filter: ['==', ['get', 'zone'], 'pre2022'],
        paint: {
          'fill-color': '#752a3f',
          'fill-opacity': 0.34,
        },
      },
      {
        id: 'zone-pre2022-line',
        type: 'line',
        source: 'frontline',
        filter: ['==', ['get', 'zone'], 'pre2022'],
        paint: {
          'line-color': '#561b2c',
          'line-width': 1.35,
          'line-opacity': 0.90,
        },
      },
      // Color 1: RU 2022+ Newly Occupied — restrained deep brick crimson
      {
        id: 'zone-occupied-fill',
        type: 'fill',
        source: 'frontline',
        filter: ['==', ['get', 'zone'], 'occupied'],
        paint: {
          'fill-color': '#c22f2f',
          'fill-opacity': 0.30,
        },
      },
      {
        id: 'zone-occupied-line',
        type: 'line',
        source: 'frontline',
        filter: ['==', ['get', 'zone'], 'occupied'],
        paint: {
          'line-color': '#9b1c1c',
          'line-width': 1.55,
          'line-opacity': 0.94,
        },
      },
      // Color 4: UA Cross-border Kursk Salient (same cobalt blue as UA recaptured)
      {
        id: 'zone-crossborder-fill',
        type: 'fill',
        source: 'frontline',
        filter: ['==', ['get', 'zone'], 'crossBorder'],
        paint: {
          'fill-color': '#1e5fa8',
          'fill-opacity': 0.30,
        },
      },
      {
        id: 'zone-crossborder-line',
        type: 'line',
        source: 'frontline',
        filter: ['==', ['get', 'zone'], 'crossBorder'],
        paint: {
          'line-color': '#144780',
          'line-width': 1.6,
          'line-opacity': 0.95,
        },
      },
      // 9. Net Change Comparison Highlight Layers (brick red RU gain vs cobalt blue UA recapture)
      {
        id: 'diff-ru-gain-fill',
        type: 'fill',
        source: 'diff-ru-gain',
        paint: {
          'fill-color': '#c22f2f',
          'fill-opacity': 0.46,
        },
      },
      {
        id: 'diff-ru-gain-line',
        type: 'line',
        source: 'diff-ru-gain',
        paint: {
          'line-color': '#8a1616',
          'line-width': 1.85,
        },
      },
      {
        id: 'diff-ua-gain-fill',
        type: 'fill',
        source: 'diff-ua-gain',
        paint: {
          'fill-color': '#1e5fa8',
          'fill-opacity': 0.46,
        },
      },
      {
        id: 'diff-ua-gain-line',
        type: 'line',
        source: 'diff-ua-gain',
        paint: {
          'line-color': '#103b6e',
          'line-width': 1.85,
        },
      },
      // 10. Reference layer: Fortifications (default OFF)
      {
        id: 'ref-fortifications-line',
        type: 'line',
        source: 'fortifications',
        layout: { visibility: vis(initialLayers.fortifications) },
        paint: {
          'line-color': ['case', ['==', ['get', 'side'], 'UA'], '#1e5fa8', '#b85a18'],
          'line-width': ['case', ['==', ['get', 'tier'], 'primary'], 2.4, 1.65],
          'line-dasharray': [2.5, 1.5],
          'line-opacity': 0.92,
        },
      },
      // 11. Operational Thrust Arrows (Native MapLibre vector Bézier shafts + zoom-invariant canvas chevron tips)
      {
        id: 'arrows-casing',
        type: 'line',
        source: 'thrust-arrows',
        filter: ['==', ['get', 'kind'], 'shaft'],
        layout: {
          visibility: vis(initialLayers.arrows),
          'line-cap': 'round',
          'line-join': 'round',
        },
        paint: {
          'line-color': '#f8f9fa',
          'line-width': [
            'interpolate',
            ['linear'],
            ['zoom'],
            4.5,
            ['case', ['==', ['get', 'arrowStyle'], 'main'], 5.8, 4.6],
            9.0,
            ['case', ['==', ['get', 'arrowStyle'], 'main'], 7.2, 5.8],
          ],
          'line-opacity': 0.86,
        },
      },
      {
        id: 'arrows-ru-main-shaft',
        type: 'line',
        source: 'thrust-arrows',
        filter: [
          'all',
          ['==', ['get', 'kind'], 'shaft'],
          ['==', ['get', 'side'], 'RU'],
          ['==', ['get', 'arrowStyle'], 'main'],
        ],
        layout: {
          visibility: vis(initialLayers.arrows),
          'line-cap': 'round',
          'line-join': 'round',
        },
        paint: {
          'line-color': '#a81c1c',
          'line-width': ['interpolate', ['linear'], ['zoom'], 4.5, 3.2, 9.0, 4.2],
          'line-opacity': 0.95,
        },
      },
      {
        id: 'arrows-ua-main-shaft',
        type: 'line',
        source: 'thrust-arrows',
        filter: [
          'all',
          ['==', ['get', 'kind'], 'shaft'],
          ['==', ['get', 'side'], 'UA'],
          ['==', ['get', 'arrowStyle'], 'main'],
        ],
        layout: {
          visibility: vis(initialLayers.arrows),
          'line-cap': 'round',
          'line-join': 'round',
        },
        paint: {
          'line-color': '#145199',
          'line-width': ['interpolate', ['linear'], ['zoom'], 4.5, 3.2, 9.0, 4.2],
          'line-opacity': 0.95,
        },
      },
      {
        id: 'arrows-ru-withdrawal-shaft',
        type: 'line',
        source: 'thrust-arrows',
        filter: [
          'all',
          ['==', ['get', 'kind'], 'shaft'],
          ['==', ['get', 'side'], 'RU'],
          ['==', ['get', 'arrowStyle'], 'withdrawal'],
        ],
        layout: {
          visibility: vis(initialLayers.arrows),
          'line-cap': 'butt',
          'line-join': 'round',
        },
        paint: {
          'line-color': '#8c3333',
          'line-width': ['interpolate', ['linear'], ['zoom'], 4.5, 2.5, 9.0, 3.3],
          'line-dasharray': [2.8, 2.0],
          'line-opacity': 0.92,
        },
      },
      {
        id: 'arrows-ua-withdrawal-shaft',
        type: 'line',
        source: 'thrust-arrows',
        filter: [
          'all',
          ['==', ['get', 'kind'], 'shaft'],
          ['==', ['get', 'side'], 'UA'],
          ['==', ['get', 'arrowStyle'], 'withdrawal'],
        ],
        layout: {
          visibility: vis(initialLayers.arrows),
          'line-cap': 'butt',
          'line-join': 'round',
        },
        paint: {
          'line-color': '#235a99',
          'line-width': ['interpolate', ['linear'], ['zoom'], 4.5, 2.5, 9.0, 3.3],
          'line-dasharray': [2.8, 2.0],
          'line-opacity': 0.92,
        },
      },
      {
        id: 'arrows-head-symbol',
        type: 'symbol',
        source: 'thrust-arrows',
        filter: ['==', ['get', 'kind'], 'tip'],
        layout: {
          visibility: vis(initialLayers.arrows),
          'icon-image': ['get', 'iconId'],
          'icon-rotate': ['get', 'bearing'],
          'icon-rotation-alignment': 'map',
          'icon-pitch-alignment': 'map',
          'icon-allow-overlap': true,
          'icon-ignore-placement': true,
          'icon-size': ['interpolate', ['linear'], ['zoom'], 4.5, 0.42, 7.0, 0.54, 11.0, 0.64],
        },
      },
      // 12. Zoom-Tiered City & Frontline Town Dots (<z7.5 tier 1, z7.5~z9.5 tier 2, >=z9.5 tier 3)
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
      // 13. Distance measurement line & vertices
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
      // 14. Quick-search target highlight ring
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
    ],
  };
}

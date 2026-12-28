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
    name: 'Light Editorial Cartography — OSINT Strategic Atlas',
    sources: {
      // Watermark-free external raster basemaps paired with light offline vector atlas underneath
      'raster-light': {
        type: 'raster',
        tiles: [
          'https://server.arcgisonline.com/ArcGIS/rest/services/Canvas/World_Light_Gray_Base/MapServer/tile/{z}/{y}/{x}',
        ],
        tileSize: 256,
        maxzoom: 16,
        attribution: '© Esri · HERE · Garmin · OpenStreetMap',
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
      // Dynamic frontline & analysis sources
      frontline: { type: 'geojson', data: EMPTY_FC },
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
          'background-color': '#d7e3ee',
        },
      },
      // 2. Offline land polygons — cool archival stone neighbors vs crisp ivory Ukraine
      {
        id: 'offline-land-other',
        type: 'fill',
        source: 'countries',
        filter: ['!=', ['get', 'isUkraine'], true],
        paint: {
          'fill-color': '#e7e9e6',
          'fill-opacity': 1,
        },
      },
      {
        id: 'offline-land-ukraine',
        type: 'fill',
        source: 'countries',
        filter: ['==', ['get', 'isUkraine'], true],
        paint: {
          'fill-color': '#f5f4ef',
          'fill-opacity': 1,
        },
      },
      // 3. Optional external raster tiles (gracefully fall back to light offline vector layers above)
      {
        id: 'basemap-light-raster',
        type: 'raster',
        source: 'raster-light',
        layout: { visibility: vis(initialMode === 'light') },
        paint: {
          'raster-opacity': 0.72,
          'raster-contrast': 0.06,
          'raster-saturation': -0.15,
        },
      },
      {
        id: 'basemap-terrain-raster',
        type: 'raster',
        source: 'raster-terrain',
        layout: { visibility: vis(initialMode === 'terrain') },
        paint: {
          'raster-opacity': 0.62,
          'raster-brightness-min': 0.12,
          'raster-saturation': -0.22,
          'raster-contrast': 0.14,
        },
      },
      {
        id: 'basemap-satellite-raster',
        type: 'raster',
        source: 'raster-satellite',
        layout: { visibility: vis(initialMode === 'satellite') },
        paint: {
          'raster-opacity': 0.88,
          'raster-brightness-max': 0.86,
          'raster-saturation': -0.1,
        },
      },
      // 4. Offline international borders & Ukraine 1991 sovereign border
      {
        id: 'offline-country-borders',
        type: 'line',
        source: 'countries',
        paint: {
          'line-color': '#9aa6b4',
          'line-width': 1.0,
          'line-opacity': 0.88,
        },
      },
      {
        id: 'offline-ukraine-border',
        type: 'line',
        source: 'countries',
        filter: ['==', ['get', 'isUkraine'], true],
        paint: {
          'line-color': '#495a6d',
          'line-width': 1.75,
          'line-opacity': 0.92,
        },
      },
      // 5. Reference layer: Ukraine Oblasts (ADM1)
      {
        id: 'ref-oblasts-line',
        type: 'line',
        source: 'oblasts',
        layout: { visibility: vis(initialLayers.oblasts) },
        paint: {
          'line-color': '#909eab',
          'line-width': 0.85,
          'line-dasharray': [3, 2],
          'line-opacity': 0.82,
        },
      },
      // 6. Reference layer: Strategic Rivers (Dnieper, Dniester, Siverskyi Donets, etc.)
      {
        id: 'ref-rivers-line',
        type: 'line',
        source: 'rivers',
        layout: { visibility: vis(initialLayers.rivers) },
        paint: {
          'line-color': ['case', ['==', ['get', 'major'], true], '#5290bf', '#7db0d6'],
          'line-width': ['case', ['==', ['get', 'major'], true], 2.2, 1.15],
          'line-opacity': 0.92,
        },
      },
      // 7. Reference layer: Major Railways
      {
        id: 'ref-railways-line',
        type: 'line',
        source: 'railways',
        layout: { visibility: vis(initialLayers.railways) },
        paint: {
          'line-color': '#7d6340',
          'line-width': 1.1,
          'line-dasharray': [4, 2.5],
          'line-opacity': 0.72,
        },
      },
      // 8. Frontline Control Polygons (editorial cartography palette — crisp on light paper)
      {
        id: 'zone-liberated-fill',
        type: 'fill',
        source: 'frontline',
        filter: ['==', ['get', 'zone'], 'liberated'],
        paint: {
          'fill-color': '#218b72',
          'fill-opacity': 0.22,
        },
      },
      {
        id: 'zone-liberated-line',
        type: 'line',
        source: 'frontline',
        filter: ['==', ['get', 'zone'], 'liberated'],
        paint: {
          'line-color': '#18725d',
          'line-width': 1.05,
          'line-opacity': 0.72,
        },
      },
      {
        id: 'zone-contested-fill',
        type: 'fill',
        source: 'frontline',
        filter: ['==', ['get', 'zone'], 'contested'],
        paint: {
          'fill-color': '#968772',
          'fill-opacity': 0.30,
        },
      },
      {
        id: 'zone-contested-line',
        type: 'line',
        source: 'frontline',
        filter: ['==', ['get', 'zone'], 'contested'],
        paint: {
          'line-color': '#6f614e',
          'line-width': 1.0,
          'line-dasharray': [2, 2],
          'line-opacity': 0.80,
        },
      },
      {
        id: 'zone-pre2022-fill',
        type: 'fill',
        source: 'frontline',
        filter: ['==', ['get', 'zone'], 'pre2022'],
        paint: {
          'fill-color': '#852847',
          'fill-opacity': 0.34,
        },
      },
      {
        id: 'zone-pre2022-line',
        type: 'line',
        source: 'frontline',
        filter: ['==', ['get', 'zone'], 'pre2022'],
        paint: {
          'line-color': '#6e1d38',
          'line-width': 1.35,
          'line-opacity': 0.88,
        },
      },
      {
        id: 'zone-occupied-fill',
        type: 'fill',
        source: 'frontline',
        filter: ['==', ['get', 'zone'], 'occupied'],
        paint: {
          'fill-color': '#c73636',
          'fill-opacity': 0.30,
        },
      },
      {
        id: 'zone-occupied-line',
        type: 'line',
        source: 'frontline',
        filter: ['==', ['get', 'zone'], 'occupied'],
        paint: {
          'line-color': '#a62020',
          'line-width': 1.55,
          'line-opacity': 0.94,
        },
      },
      {
        id: 'zone-crossborder-fill',
        type: 'fill',
        source: 'frontline',
        filter: ['==', ['get', 'zone'], 'crossBorder'],
        paint: {
          'fill-color': '#2665a8',
          'fill-opacity': 0.28,
        },
      },
      {
        id: 'zone-crossborder-line',
        type: 'line',
        source: 'frontline',
        filter: ['==', ['get', 'zone'], 'crossBorder'],
        paint: {
          'line-color': '#1a4f8a',
          'line-width': 1.6,
          'line-opacity': 0.95,
        },
      },
      // 9. Net Change Comparison Highlight Layers
      {
        id: 'diff-ru-gain-fill',
        type: 'fill',
        source: 'diff-ru-gain',
        paint: {
          'fill-color': '#d93232',
          'fill-opacity': 0.56,
        },
      },
      {
        id: 'diff-ru-gain-line',
        type: 'line',
        source: 'diff-ru-gain',
        paint: {
          'line-color': '#8f1717',
          'line-width': 1.85,
        },
      },
      {
        id: 'diff-ua-gain-fill',
        type: 'fill',
        source: 'diff-ua-gain',
        paint: {
          'fill-color': '#188f6e',
          'fill-opacity': 0.56,
        },
      },
      {
        id: 'diff-ua-gain-line',
        type: 'line',
        source: 'diff-ua-gain',
        paint: {
          'line-color': '#0d5e48',
          'line-width': 1.85,
        },
      },
      // 10. Reference layer: Fortifications (Surovikin Line & UA Donbas belt)
      {
        id: 'ref-fortifications-line',
        type: 'line',
        source: 'fortifications',
        layout: { visibility: vis(initialLayers.fortifications) },
        paint: {
          'line-color': ['case', ['==', ['get', 'side'], 'UA'], '#1f5da3', '#b85a18'],
          'line-width': ['case', ['==', ['get', 'tier'], 'primary'], 2.4, 1.65],
          'line-dasharray': [2.5, 1.5],
          'line-opacity': 0.92,
        },
      },
      // 11. City & Frontline Hub Dots (crisp editorial ink on white halo)
      {
        id: 'ref-city-dots',
        type: 'circle',
        source: 'places',
        layout: { visibility: vis(initialLayers.cityLabels) },
        filter: ['<=', ['get', 'tier'], 2],
        paint: {
          'circle-radius': ['case', ['==', ['get', 'tier'], 1], 4, 2.8],
          'circle-color': '#1f2937',
          'circle-stroke-color': '#f8f9fa',
          'circle-stroke-width': 1.5,
        },
      },
      {
        id: 'ref-frontline-dots',
        type: 'circle',
        source: 'places',
        minzoom: 6.4,
        layout: { visibility: vis(initialLayers.cityLabels) },
        filter: ['==', ['get', 'tier'], 3],
        paint: {
          'circle-radius': 2.6,
          'circle-color': '#8f3024',
          'circle-stroke-color': '#f8f9fa',
          'circle-stroke-width': 1.25,
        },
      },
      // 12. Distance measurement line & vertices
      {
        id: 'measure-line',
        type: 'line',
        source: 'measure',
        filter: ['==', ['geometry-type'], 'LineString'],
        paint: {
          'line-color': '#1f4e8c',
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
          'circle-color': '#1f4e8c',
          'circle-stroke-color': '#f8f9fa',
          'circle-stroke-width': 2,
        },
      },
      // 13. Quick-search target highlight ring
      {
        id: 'search-pin-ring',
        type: 'circle',
        source: 'search-pin',
        paint: {
          'circle-radius': 14,
          'circle-color': 'rgba(31, 78, 140, 0.16)',
          'circle-stroke-color': '#1f4e8c',
          'circle-stroke-width': 2,
        },
      },
      {
        id: 'search-pin-center',
        type: 'circle',
        source: 'search-pin',
        paint: {
          'circle-radius': 4,
          'circle-color': '#1f4e8c',
          'circle-stroke-color': '#f8f9fa',
          'circle-stroke-width': 1.5,
        },
      },
    ],
  };
}

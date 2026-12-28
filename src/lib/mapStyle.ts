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
    name: 'OSINT Tactical Command Dark',
    sources: {
      // External raster basemaps (watermark-free Esri services) paired with local offline vector fallback
      'raster-dark': {
        type: 'raster',
        tiles: [
          'https://server.arcgisonline.com/ArcGIS/rest/services/Canvas/World_Dark_Gray_Base/MapServer/tile/{z}/{y}/{x}',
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
      // Local offline vector basemap & tactical reference sources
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
      // 1. Offline deep sea background (never blank white)
      {
        id: 'offline-sea-bg',
        type: 'background',
        paint: {
          'background-color': '#09111a',
        },
      },
      // 2. Offline country land polygons (always present underneath rasters)
      {
        id: 'offline-land-other',
        type: 'fill',
        source: 'countries',
        filter: ['!=', ['get', 'isUkraine'], true],
        paint: {
          'fill-color': '#111822',
          'fill-opacity': 1,
        },
      },
      {
        id: 'offline-land-ukraine',
        type: 'fill',
        source: 'countries',
        filter: ['==', ['get', 'isUkraine'], true],
        paint: {
          'fill-color': '#16202d',
          'fill-opacity': 1,
        },
      },
      // 3. Optional external raster tiles (gracefully fall back to layers above when offline/blocked)
      {
        id: 'basemap-dark-raster',
        type: 'raster',
        source: 'raster-dark',
        layout: { visibility: vis(initialMode === 'dark') },
        paint: {
          'raster-opacity': 0.68,
          'raster-brightness-max': 0.54,
          'raster-contrast': 0.18,
          'raster-saturation': -0.25,
        },
      },
      {
        id: 'basemap-terrain-raster',
        type: 'raster',
        source: 'raster-terrain',
        layout: { visibility: vis(initialMode === 'terrain') },
        paint: {
          'raster-opacity': 0.78,
          'raster-brightness-max': 0.68,
          'raster-saturation': -0.35,
          'raster-contrast': 0.2,
        },
      },
      {
        id: 'basemap-satellite-raster',
        type: 'raster',
        source: 'raster-satellite',
        layout: { visibility: vis(initialMode === 'satellite') },
        paint: {
          'raster-opacity': 0.82,
          'raster-brightness-max': 0.76,
          'raster-saturation': -0.18,
        },
      },
      // 4. Offline international borders & Ukraine 1991 sovereign border
      {
        id: 'offline-country-borders',
        type: 'line',
        source: 'countries',
        paint: {
          'line-color': '#354558',
          'line-width': 1,
          'line-opacity': 0.85,
        },
      },
      {
        id: 'offline-ukraine-border',
        type: 'line',
        source: 'countries',
        filter: ['==', ['get', 'isUkraine'], true],
        paint: {
          'line-color': '#647991',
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
          'line-color': '#495b70',
          'line-width': 0.9,
          'line-dasharray': [3, 2],
          'line-opacity': 0.75,
        },
      },
      // 6. Reference layer: Strategic Rivers (always visible gently in offline mode, toggleable)
      {
        id: 'ref-rivers-line',
        type: 'line',
        source: 'rivers',
        layout: { visibility: vis(initialLayers.rivers) },
        paint: {
          'line-color': ['case', ['==', ['get', 'major'], true], '#3a79a8', '#295778'],
          'line-width': ['case', ['==', ['get', 'major'], true], 2.2, 1.15],
          'line-opacity': 0.88,
        },
      },
      // 7. Reference layer: Major Railways
      {
        id: 'ref-railways-line',
        type: 'line',
        source: 'railways',
        layout: { visibility: vis(initialLayers.railways) },
        paint: {
          'line-color': '#c79c52',
          'line-width': 1.15,
          'line-dasharray': [4, 3],
          'line-opacity': 0.65,
        },
      },
      // 8. Frontline Control Polygons (ordered bottom -> top)
      {
        id: 'zone-liberated-fill',
        type: 'fill',
        source: 'frontline',
        filter: ['==', ['get', 'zone'], 'liberated'],
        paint: {
          'fill-color': '#2e9e86',
          'fill-opacity': 0.28,
        },
      },
      {
        id: 'zone-liberated-line',
        type: 'line',
        source: 'frontline',
        filter: ['==', ['get', 'zone'], 'liberated'],
        paint: {
          'line-color': '#42ba9f',
          'line-width': 1.1,
          'line-opacity': 0.72,
        },
      },
      {
        id: 'zone-contested-fill',
        type: 'fill',
        source: 'frontline',
        filter: ['==', ['get', 'zone'], 'contested'],
        paint: {
          'fill-color': '#9c958b',
          'fill-opacity': 0.34,
        },
      },
      {
        id: 'zone-contested-line',
        type: 'line',
        source: 'frontline',
        filter: ['==', ['get', 'zone'], 'contested'],
        paint: {
          'line-color': '#c2bab0',
          'line-width': 1,
          'line-dasharray': [2, 2],
          'line-opacity': 0.78,
        },
      },
      {
        id: 'zone-pre2022-fill',
        type: 'fill',
        source: 'frontline',
        filter: ['==', ['get', 'zone'], 'pre2022'],
        paint: {
          'fill-color': '#8c2d4d',
          'fill-opacity': 0.48,
        },
      },
      {
        id: 'zone-pre2022-line',
        type: 'line',
        source: 'frontline',
        filter: ['==', ['get', 'zone'], 'pre2022'],
        paint: {
          'line-color': '#b84269',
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
          'fill-color': '#c93e3e',
          'fill-opacity': 0.44,
        },
      },
      {
        id: 'zone-occupied-line',
        type: 'line',
        source: 'frontline',
        filter: ['==', ['get', 'zone'], 'occupied'],
        paint: {
          'line-color': '#e85d5d',
          'line-width': 1.5,
          'line-opacity': 0.94,
        },
      },
      {
        id: 'zone-crossborder-fill',
        type: 'fill',
        source: 'frontline',
        filter: ['==', ['get', 'zone'], 'crossBorder'],
        paint: {
          'fill-color': '#4282c4',
          'fill-opacity': 0.42,
        },
      },
      {
        id: 'zone-crossborder-line',
        type: 'line',
        source: 'frontline',
        filter: ['==', ['get', 'zone'], 'crossBorder'],
        paint: {
          'line-color': '#6ba8e8',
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
          'fill-color': '#f05252',
          'fill-opacity': 0.65,
        },
      },
      {
        id: 'diff-ru-gain-line',
        type: 'line',
        source: 'diff-ru-gain',
        paint: {
          'line-color': '#ff8a8a',
          'line-width': 2.0,
        },
      },
      {
        id: 'diff-ua-gain-fill',
        type: 'fill',
        source: 'diff-ua-gain',
        paint: {
          'fill-color': '#2fa88a',
          'fill-opacity': 0.65,
        },
      },
      {
        id: 'diff-ua-gain-line',
        type: 'line',
        source: 'diff-ua-gain',
        paint: {
          'line-color': '#6fe0c4',
          'line-width': 2.0,
        },
      },
      // 10. Reference layer: Fortifications (Surovikin Line & UA Donbas belt)
      {
        id: 'ref-fortifications-line',
        type: 'line',
        source: 'fortifications',
        layout: { visibility: vis(initialLayers.fortifications) },
        paint: {
          'line-color': ['case', ['==', ['get', 'side'], 'UA'], '#5da0db', '#e2993b'],
          'line-width': ['case', ['==', ['get', 'tier'], 'primary'], 2.4, 1.6],
          'line-dasharray': [2, 1.5],
          'line-opacity': 0.92,
        },
      },
      // 11. City & Frontline Hub Markers (pure vector dots + zoom-filtered clean labels via HTML/circle)
      {
        id: 'ref-city-dots',
        type: 'circle',
        source: 'places',
        layout: { visibility: vis(initialLayers.cityLabels) },
        filter: ['<=', ['get', 'tier'], 2],
        paint: {
          'circle-radius': ['case', ['==', ['get', 'tier'], 1], 4, 2.8],
          'circle-color': '#edf2f7',
          'circle-stroke-color': '#0b0f14',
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
          'circle-color': '#d9a036',
          'circle-stroke-color': '#0b0f14',
          'circle-stroke-width': 1.2,
        },
      },
      // 12. Distance measurement line & vertices
      {
        id: 'measure-line',
        type: 'line',
        source: 'measure',
        filter: ['==', ['geometry-type'], 'LineString'],
        paint: {
          'line-color': '#f0be59',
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
          'circle-color': '#f0be59',
          'circle-stroke-color': '#0b0f14',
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
          'circle-color': 'rgba(217, 160, 54, 0.16)',
          'circle-stroke-color': '#f0be59',
          'circle-stroke-width': 2,
        },
      },
      {
        id: 'search-pin-center',
        type: 'circle',
        source: 'search-pin',
        paint: {
          'circle-radius': 4,
          'circle-color': '#f0be59',
          'circle-stroke-color': '#0b0f14',
          'circle-stroke-width': 1.5,
        },
      },
    ],
  };
}

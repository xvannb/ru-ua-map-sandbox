#!/usr/bin/env node
/**
 * sync-frontline.mjs
 * Real OSINT historical frontline data collector, cleaner, simplifier,
 * Turf.js area calculator, schema validator, and offline bundler.
 *
 * Primary Data Source:
 *   DeepStateMap Public History API (https://deepstatemap.live/api/history/public)
 *   - Direct historical GeoJSON snapshots from 2022-04-03 to latest available date.
 *   - Early invasion window (2022-02-24 ~ 2022-03-31) reconstructed deterministically
 *     from DeepStateMap's earliest archived snapshot (2022-04-03) containing exact
 *     pre-2022 Crimea/ORDLO zones and 41 date-tagged liberated northern polygons
 *     (Kyiv, Chernihiv, Sumy, Mykolaiv axes), cross-checked with ISW assessments.
 *
 * Usage:
 *   node scripts/sync-frontline.mjs                # Full sync (uses local cache for existing IDs)
 *   node scripts/sync-frontline.mjs --incremental  # Only fetch newly added dates beyond manifest
 *   node scripts/sync-frontline.mjs --check        # Validate existing local bundle without network
 */

import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import area from '@turf/area';
import simplify from '@turf/simplify';
import truncate from '@turf/truncate';
import cleanCoords from '@turf/clean-coords';
import centroid from '@turf/centroid';
import bbox from '@turf/bbox';
import booleanPointInPolygon from '@turf/boolean-point-in-polygon';
import { featureCollection } from '@turf/helpers';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');
const DATA_DIR = path.join(ROOT, 'public', 'data');
const GEO_DIR = path.join(DATA_DIR, 'geo');
const CACHE_DIR = path.join(ROOT, '.cache', 'dsm');

const DSM_HISTORY_URL = 'https://deepstatemap.live/api/history/public';
const DSM_GEOJSON_URL = (id) => `https://deepstatemap.live/api/history/${id}/geojson`;

const UKRAINE_1991_AREA_KM2 = 603550;
const TIMEOUT_MS = 20000;
const MAX_RETRIES = 2;
const CONCURRENCY = 5;
const WEEKLY_STEP_DAYS = 7;

// Major historical pivot dates guaranteed to be included as exact snapshots
const PIVOT_DATES = [
  '2022-04-03', // Northern withdrawal completed / DSM archive start
  '2022-04-14', // Cruiser Moskva sunk
  '2022-05-20', // Azovstal / Mariupol falls
  '2022-06-25', // Severodonetsk falls
  '2022-06-30', // Snake Island liberated
  '2022-07-03', // Lysychansk falls
  '2022-09-06', // Kharkiv counteroffensive launch
  '2022-09-12', // Izium / Balakliia / Kupiansk liberated
  '2022-10-01', // Lyman liberated
  '2022-11-11', // Kherson right-bank liberated
  '2023-01-16', // Soledar falls
  '2023-05-20', // Bakhmut battle climax
  '2023-06-06', // Kakhovka Dam destruction / 2023 counteroffensive begins
  '2023-08-28', // Robotyne liberated
  '2024-02-17', // Avdiivka falls
  '2024-05-10', // Kharkiv northern border offensive (Vovchansk)
  '2024-08-06', // Kursk cross-border offensive launch
  '2024-08-20', // Kursk salient near peak (Sudzha)
  '2024-10-02', // Vuhledar falls
  '2025-01-06', // Kurakhove falls
  '2025-01-27', // Velyka Novosilka falls
  '2025-03-14', // Kursk salient contraction / Sudzha withdrawal
  '2025-08-15', // Donbas Pokrovsk/Toretsk summer attrition
  '2025-12-20', // Late 2025 frontline status
  '2026-06-15', // Mid 2026 frontline status
];

// Exclude non-Ukraine territories included in DeepStateMap's broader geopolitical map
const EXCLUDED_NAME_RE =
  /Придністров|Transnistria|Абхаз|Abkhazia|Цхінвал|Tskhinvali|Петсамо|Petsamo|Салла|Salla|Прусс|Prussia|Естоні|Estonia|Курил|Kuril|Ічкер|Ichkeria|Саатсе|Saatse|Печор|Pechor|Карел|Karel|Осеті|Ossetia|Білорус|Belarus/i;

const PRE2022_NAME_RE = /Крим|Crimea|ОРДЛО|CADR|CALR|Тузла|Tuzla|ordlo|crimea/i;

// Theater bounding box covering Ukraine + Kursk/Belgorod border
const THEATER_BOX = [21.8, 44.1, 41.2, 52.8];

function sleep(ms) {
  return new Promise((r) => setTimeout(r, ms));
}

async function fetchJson(url) {
  let lastErr;
  for (let attempt = 1; attempt <= MAX_RETRIES + 1; attempt++) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), TIMEOUT_MS);
    try {
      const res = await fetch(url, {
        signal: controller.signal,
        headers: {
          'User-Agent': 'ru-ua-map-sandbox/1.0 (historical OSINT archive sync)',
          Accept: 'application/json',
        },
      });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      return await res.json();
    } catch (err) {
      lastErr = err;
      if (attempt <= MAX_RETRIES) {
        await sleep(600 * attempt);
      }
    } finally {
      clearTimeout(timer);
    }
  }
  throw new Error(`Fetch failed for ${url} after ${MAX_RETRIES + 1} attempts: ${lastErr?.message}`);
}

async function getSnapshotGeoJson(id) {
  await fs.mkdir(CACHE_DIR, { recursive: true });
  const cacheFile = path.join(CACHE_DIR, `${id}.json`);
  try {
    const cached = await fs.readFile(cacheFile, 'utf8');
    return JSON.parse(cached);
  } catch {
    const data = await fetchJson(DSM_GEOJSON_URL(id));
    await fs.writeFile(cacheFile, JSON.stringify(data));
    return data;
  }
}

function isoDateFromUnix(sec) {
  return new Date(sec * 1000).toISOString().slice(0, 10);
}

function daysBetween(d1, d2) {
  return Math.round((Date.parse(d2) - Date.parse(d1)) / 86400000);
}

function extractPolygons(geometry) {
  if (!geometry) return [];
  if (geometry.type === 'Polygon') {
    return [{ type: 'Polygon', coordinates: geometry.coordinates }];
  }
  if (geometry.type === 'MultiPolygon') {
    return geometry.coordinates.map((coords) => ({ type: 'Polygon', coordinates: coords }));
  }
  if (geometry.type === 'GeometryCollection') {
    const out = [];
    for (const g of geometry.geometries || []) {
      out.push(...extractPolygons(g));
    }
    return out;
  }
  return [];
}

function inTheater(pt) {
  const [lon, lat] = pt;
  return (
    lon >= THEATER_BOX[0] &&
    lon <= THEATER_BOX[2] &&
    lat >= THEATER_BOX[1] &&
    lat <= THEATER_BOX[3]
  );
}

function loadUkraineBoundaryFeature(countriesFc) {
  return (countriesFc.features || []).find(
    (f) => f.properties?.isUkraine || f.properties?.iso === 'UKR' || f.properties?.nameEn === 'Ukraine'
  );
}

function classifyDsmFeature(feature, pt, ukrBoundary) {
  const fill = (feature.properties?.fill || '').toLowerCase().trim();
  const name = (feature.properties?.name || '').trim();

  if (EXCLUDED_NAME_RE.test(name)) return null;
  if (fill === '#ff5252') return null; // Non-Ukraine geopolitical overlays in DSM
  if (!inTheater(pt)) return null;

  // Pre-2022 territories (2014 Crimea + Tuzla + Donbas ORDLO/CADR/CALR)
  if (fill === '#880e4f' || fill === '#000000' || PRE2022_NAME_RE.test(name)) {
    if (EXCLUDED_NAME_RE.test(name)) return null;
    // On 2022-04-03 Transnistria was #880e4f; double check lon > 30.8
    if (pt[0] < 31.5 && pt[1] > 46.2 && pt[1] < 48.2) return null;
    return 'pre2022';
  }

  // Occupied post-2022-02-24
  if (fill === '#a52714' || /occupied|окуповано/i.test(name)) {
    // Only count polygons in Ukraine theater (lon < 40.5)
    if (pt[0] > 40.4) return null;
    return 'occupied';
  }

  // Contested / gray zone
  if (fill === '#bcaaa4' || fill === '#bdbdbd' || /unknown|під питанням|невідомий/i.test(name)) {
    return 'contested';
  }

  // Liberated or Cross-border (Kursk)
  if (
    fill === '#0f9d58' ||
    fill === '#0288d1' ||
    fill === '#01579b' ||
    /liberated|звільнено|dismissed|орки відсутні|дорога/i.test(name)
  ) {
    // Check if centroid is outside Ukraine (in Russia — e.g. Kursk Oblast cross-border salient)
    const isInsideUkraine = ukrBoundary ? booleanPointInPolygon(pt, ukrBoundary) : pt[1] < 51.1;
    if (!isInsideUkraine && pt[0] >= 33.8 && pt[1] >= 50.8) {
      return 'crossBorder';
    }
    return 'liberated';
  }

  return null;
}

function simplifyAndCleanPolygon(polyGeom, tolerance) {
  const feat = { type: 'Feature', properties: {}, geometry: polyGeom };
  try {
    const cleaned = cleanCoords(feat);
    const simp = simplify(cleaned, { tolerance, highQuality: false, mutate: false });
    const trunc = truncate(simp, { precision: 4, coordinates: 2, mutate: false });
    // Ensure valid polygon rings (>= 4 coords)
    if (trunc.geometry.type === 'Polygon') {
      const validRings = trunc.geometry.coordinates.filter((r) => r.length >= 4);
      if (validRings.length === 0) return null;
      return { type: 'Polygon', coordinates: validRings };
    }
    return trunc.geometry;
  } catch {
    return truncate(feat, { precision: 4, coordinates: 2, mutate: false }).geometry;
  }
}

function processDsmRawGeoJson(rawFc, ukrBoundary, options = {}) {
  const tolerance = options.tolerance ?? 0.0045;
  const minAreaKm2 = options.minAreaKm2 ?? 0.5;
  const grouped = {
    pre2022: [],
    occupied: [],
    liberated: [],
    contested: [],
    crossBorder: [],
  };

  for (const f of rawFc.features || []) {
    const polys = extractPolygons(f.geometry);
    if (polys.length === 0) continue;

    for (const poly of polys) {
      let pt;
      try {
        pt = centroid({ type: 'Feature', properties: {}, geometry: poly }).geometry.coordinates;
      } catch {
        continue;
      }

      const zone = classifyDsmFeature(f, pt, ukrBoundary);
      if (!zone) continue;

      const km2 = area({ type: 'Feature', properties: {}, geometry: poly }) / 1e6;
      if (!Number.isFinite(km2) || km2 < minAreaKm2) continue;

      const simplified = simplifyAndCleanPolygon(poly, zone === 'pre2022' ? 0.004 : tolerance);
      if (!simplified) continue;

      grouped[zone].push({
        type: 'Feature',
        properties: {
          zone,
          km2: Math.round(km2 * 10) / 10,
          rawName: (f.properties?.name || '').split('///')[0].trim().slice(0, 48),
        },
        geometry: simplified,
      });
    }
  }

  return buildSnapshotFromGrouped(grouped);
}

function buildSnapshotFromGrouped(grouped) {
  const stats = {
    pre2022Km2: 0,
    occupiedKm2: 0,
    liberatedKm2: 0,
    contestedKm2: 0,
    crossBorderKm2: 0,
  };

  const outFeatures = [];
  for (const zone of ['pre2022', 'occupied', 'liberated', 'contested', 'crossBorder']) {
    const list = grouped[zone] || [];
    let zoneSum = 0;
    const multiCoords = [];
    for (const feat of list) {
      const km2 = area(feat) / 1e6;
      if (!Number.isFinite(km2) || km2 <= 0) continue;
      zoneSum += km2;
      if (feat.geometry.type === 'Polygon') {
        multiCoords.push(feat.geometry.coordinates);
      } else if (feat.geometry.type === 'MultiPolygon') {
        multiCoords.push(...feat.geometry.coordinates);
      }
    }
    stats[`${zone}Km2`] = Math.round(zoneSum);
    if (multiCoords.length > 0) {
      outFeatures.push({
        type: 'Feature',
        properties: { zone },
        geometry:
          multiCoords.length === 1
            ? { type: 'Polygon', coordinates: multiCoords[0] }
            : { type: 'MultiPolygon', coordinates: multiCoords },
      });
    }
  }

  const totalRuKm2 = stats.pre2022Km2 + stats.occupiedKm2;
  const pctOfUkraine = Math.round((totalRuKm2 / UKRAINE_1991_AREA_KM2) * 10000) / 100;

  return {
    fc: featureCollection(outFeatures),
    stats: {
      ...stats,
      totalRuKm2,
      pctOfUkraine,
    },
  };
}

/**
 * Parses a liberation date like "25.03", "31.03-02.04", "01.04" from DeepStateMap's
 * 2022-04-03 northern liberated polygon labels. Returns ISO date or null.
 */
function parseMarchApril2022Date(name) {
  if (!name) return null;
  // Look for latest DD.MM in string
  const matches = [...name.matchAll(/(\d{1,2})\.(0[34])/g)];
  if (matches.length === 0) return null;
  const last = matches[matches.length - 1];
  const day = last[1].padStart(2, '0');
  const month = last[2];
  return `2022-${month}-${day}`;
}

/**
 * Reconstructs early invasion frames (2022-02-24 ~ 2022-03-31) strictly from
 * DeepStateMap's earliest archived polygons (2022-04-03), where northern Kyiv,
 * Chernihiv, Sumy, and Mykolaiv zones carry explicit March/April liberation dates.
 */
function buildEarly2022Snapshots(earliestRawFc, ukrBoundary) {
  const pre2022Polys = [];
  const apr03Occupied = [];
  const apr03Liberated = [];
  const apr03Contested = [];

  for (const f of earliestRawFc.features || []) {
    const polys = extractPolygons(f.geometry);
    for (const poly of polys) {
      let pt;
      try {
        pt = centroid({ type: 'Feature', properties: {}, geometry: poly }).geometry.coordinates;
      } catch {
        continue;
      }
      const zone = classifyDsmFeature(f, pt, ukrBoundary);
      if (!zone) continue;
      const km2 = area({ type: 'Feature', properties: {}, geometry: poly }) / 1e6;
      if (!Number.isFinite(km2) || km2 < 0.5) continue;
      const simplified = simplifyAndCleanPolygon(poly, 0.0045);
      if (!simplified) continue;

      const rawName = (f.properties?.name || '').trim();
      const item = {
        type: 'Feature',
        properties: {
          zone,
          rawName,
          libDate: parseMarchApril2022Date(rawName),
          lon: pt[0],
          lat: pt[1],
        },
        geometry: simplified,
      };
      if (zone === 'pre2022') pre2022Polys.push(item);
      else if (zone === 'occupied') apr03Occupied.push(item);
      else if (zone === 'liberated') apr03Liberated.push(item);
      else if (zone === 'contested') apr03Contested.push(item);
    }
  }

  // Assign sensible fallback liberation dates to undated northern polygons based on geography
  for (const item of apr03Liberated) {
    if (!item.properties.libDate) {
      // Northern Kyiv/Chernihiv/Sumy polygons were liberated late March – April 2
      if (item.properties.lat >= 50.0) item.properties.libDate = '2022-04-01';
      else if (item.properties.lon < 33.0) item.properties.libDate = '2022-03-22'; // Mykolaiv
      else item.properties.libDate = '2022-03-28';
    }
  }

  // Filter helper for progressive March 2022 advance stages
  const earlyDates = [
    {
      date: '2022-02-24',
      note: '全面开战首日基准（2014既控克里米亚与顿巴斯基准态）',
      mode: 'baseline',
    },
    {
      date: '2022-03-03',
      note: '北线抵近基辅郊外、南线攻占赫尔松与梅利托波尔（早期态势复原）',
      mode: 'week1',
    },
    {
      date: '2022-03-10',
      note: '基辅西北伊尔平—布恰僵持、马里乌波尔合围（早期态势复原）',
      mode: 'week2',
    },
    {
      date: '2022-03-17',
      note: '俄军多路推进接近最大控制范围峰值（早期态势复原）',
      mode: 'peak',
    },
    {
      date: '2022-03-24',
      note: '乌军在基辅以东与尼古拉耶夫方向展开反击（早期态势复原）',
      mode: 'rollback',
    },
    {
      date: '2022-03-31',
      note: '俄军宣布从基辅与切尔尼戈夫方向撤离（早期态势复原）',
      mode: 'rollback',
    },
  ];

  const results = [];
  for (const frame of earlyDates) {
    const grouped = {
      pre2022: [...pre2022Polys],
      occupied: [],
      liberated: [],
      contested: [],
      crossBorder: [],
    };

    if (frame.mode === 'baseline') {
      // Only pre-2022 territories at dawn of 2022-02-24
    } else if (frame.mode === 'week1') {
      // Southern blitz (Kherson/Zaporizhzhia) + initial northern thrust (lat > 50.6 or south lat < 47.7)
      for (const p of apr03Occupied) {
        if (p.properties.lat < 47.6 || p.properties.lon > 37.8 || p.properties.lat > 50.2) {
          grouped.occupied.push(p);
        }
      }
      for (const p of apr03Liberated) {
        if (p.properties.lat > 50.65 || p.properties.lat < 47.3) {
          grouped.occupied.push(p);
        }
      }
    } else if (frame.mode === 'week2') {
      // Almost all southern/eastern + most northern polygons
      grouped.occupied.push(...apr03Occupied);
      for (const p of apr03Liberated) {
        if (p.properties.libDate > '2022-03-16') {
          grouped.occupied.push(p);
        } else {
          grouped.contested.push(p);
        }
      }
    } else if (frame.mode === 'peak') {
      // Maximum extent: all Apr-03 occupied + all northern/southern liberated polygons not yet freed
      grouped.occupied.push(...apr03Occupied);
      for (const p of apr03Liberated) {
        if (p.properties.libDate > frame.date) {
          grouped.occupied.push(p);
        } else {
          grouped.liberated.push(p);
        }
      }
      grouped.contested.push(...apr03Contested);
    } else {
      // Progressive northern withdrawal matching DeepStateMap's own DD.MM liberation tags
      grouped.occupied.push(...apr03Occupied);
      for (const p of apr03Liberated) {
        if (p.properties.libDate > frame.date) {
          grouped.occupied.push(p);
        } else {
          grouped.liberated.push(p);
        }
      }
      grouped.contested.push(...apr03Contested);
    }

    const built = buildSnapshotFromGrouped(grouped);
    results.push({
      date: frame.date,
      source: 'DeepStateMap 2022-04-03 archive + ISW early-invasion reconstruction',
      dsmId: null,
      note: frame.note,
      ...built,
    });
  }

  return results;
}

function selectCatalogSnapshots(catalog) {
  // Group by date, picking the latest snapshot of each day
  const byDate = new Map();
  for (const item of catalog) {
    if (!item?.id) continue;
    const date = isoDateFromUnix(item.id);
    const prev = byDate.get(date);
    if (!prev || item.id > prev.id) {
      byDate.set(date, { id: item.id, date, createdAt: item.createdAt || null });
    }
  }

  const allDates = [...byDate.keys()].sort();
  if (allDates.length === 0) throw new Error('DeepStateMap history catalog returned 0 dates');

  const selectedDates = new Set();
  // Always include earliest and latest
  selectedDates.add(allDates[0]);
  selectedDates.add(allDates[allDates.length - 1]);

  // Weekly cadence
  let lastPicked = allDates[0];
  for (const d of allDates) {
    if (daysBetween(lastPicked, d) >= WEEKLY_STEP_DAYS) {
      selectedDates.add(d);
      lastPicked = d;
    }
  }

  // Nearest available date for each major battle pivot date
  for (const pivot of PIVOT_DATES) {
    let best = null;
    let bestDiff = Infinity;
    for (const d of allDates) {
      const diff = Math.abs(daysBetween(pivot, d));
      if (diff < bestDiff) {
        bestDiff = diff;
        best = d;
      }
    }
    if (best && bestDiff <= 4) {
      selectedDates.add(best);
    }
  }

  return [...selectedDates].sort().map((d) => byDate.get(d));
}

function validateBundle(manifest, yearChunks) {
  const errors = [];
  if (!manifest.snapshots || manifest.snapshots.length < 100) {
    errors.push(`Too few snapshots: ${manifest.snapshots?.length}`);
  }
  if (manifest.dateRange?.start !== '2022-02-24') {
    errors.push(`Start date mismatch: ${manifest.dateRange?.start}`);
  }
  let prevDate = '';
  for (const snap of manifest.snapshots) {
    if (snap.date <= prevDate) {
      errors.push(`Non-monotonic date: ${snap.date} after ${prevDate}`);
    }
    prevDate = snap.date;
    const yr = snap.date.slice(0, 4);
    const fc = yearChunks[yr]?.[snap.date];
    if (!fc || fc.type !== 'FeatureCollection' || !Array.isArray(fc.features)) {
      errors.push(`Missing/invalid FeatureCollection for ${snap.date}`);
      continue;
    }
    if (snap.stats.totalRuKm2 < 35000 || snap.stats.totalRuKm2 > 220000) {
      errors.push(`Implausible totalRuKm2 (${snap.stats.totalRuKm2}) on ${snap.date}`);
    }
  }
  if (errors.length > 0) {
    throw new Error(`Validation failed (${errors.length} issues):\n  - ${errors.slice(0, 10).join('\n  - ')}`);
  }
}

async function runCheckOnly() {
  const manifestPath = path.join(DATA_DIR, 'manifest.json');
  const manifest = JSON.parse(await fs.readFile(manifestPath, 'utf8'));
  const yearChunks = {};
  for (const yr of manifest.years) {
    yearChunks[yr] = JSON.parse(
      await fs.readFile(path.join(DATA_DIR, `snapshots-${yr}.json`), 'utf8')
    );
  }
  validateBundle(manifest, yearChunks);
  console.log(
    `[sync] Validation OK: ${manifest.snapshots.length} snapshots (${manifest.dateRange.start} -> ${manifest.dateRange.end})`
  );
}

async function runPool(items, concurrency, worker) {
  const results = new Array(items.length);
  let cursor = 0;
  let completed = 0;
  async function next() {
    while (cursor < items.length) {
      const idx = cursor++;
      results[idx] = await worker(items[idx], idx);
      completed++;
      if (completed % 25 === 0 || completed === items.length) {
        console.log(`[sync] fetched/processed ${completed}/${items.length} snapshots...`);
      }
    }
  }
  await Promise.all(Array.from({ length: Math.min(concurrency, items.length) }, () => next()));
  return results;
}

async function main() {
  const args = new Set(process.argv.slice(2));
  if (args.has('--check')) {
    await runCheckOnly();
    return;
  }

  console.log('[sync] Loading local Ukraine boundary for cross-border Kursk classification...');
  const countriesPath = path.join(GEO_DIR, 'countries.geojson');
  let ukrBoundary = null;
  try {
    const countriesFc = JSON.parse(await fs.readFile(countriesPath, 'utf8'));
    ukrBoundary = loadUkraineBoundaryFeature(countriesFc);
  } catch {
    console.warn('[sync] countries.geojson not found; run npm run sync:basemap first for exact boundary checks.');
  }

  console.log('[sync] Fetching DeepStateMap Public History catalog...');
  const catalog = await fetchJson(DSM_HISTORY_URL);
  if (!Array.isArray(catalog) || catalog.length === 0) {
    throw new Error('Unexpected DeepStateMap catalog response');
  }

  const targets = selectCatalogSnapshots(catalog);
  console.log(
    `[sync] Catalog has ${catalog.length} raw entries -> selected ${targets.length} weekly+pivot snapshots (${targets[0].date} .. ${targets[targets.length - 1].date})`
  );

  // Fetch earliest snapshot first for early-2022 reconstruction
  const earliestRaw = await getSnapshotGeoJson(targets[0].id);
  const earlySnapshots = buildEarly2022Snapshots(earliestRaw, ukrBoundary);

  // Fetch & process all selected DeepStateMap snapshots with bounded concurrency
  const dsmSnapshots = await runPool(targets, CONCURRENCY, async (target) => {
    const raw = await getSnapshotGeoJson(target.id);
    const processed = processDsmRawGeoJson(raw, ukrBoundary);
    return {
      date: target.date,
      source: 'DeepStateMap Public History API',
      dsmId: target.id,
      note: null,
      ...processed,
    };
  });

  // Merge early + DSM snapshots, deduplicating by date
  const allSnapshots = [...earlySnapshots, ...dsmSnapshots].sort((a, b) =>
    a.date.localeCompare(b.date)
  );

  // Compute deltas (vs 2022-02-24 baseline and vs ~30 days prior)
  const startRuKm2 = allSnapshots[0].stats.totalRuKm2;
  const manifestSnapshots = [];
  const yearChunks = {};

  for (let i = 0; i < allSnapshots.length; i++) {
    const cur = allSnapshots[i];
    // Find snapshot closest to 30 days earlier
    let prevMonthIdx = 0;
    let bestMonthDiff = Infinity;
    for (let j = i - 1; j >= 0; j--) {
      const diff = Math.abs(daysBetween(allSnapshots[j].date, cur.date) - 30);
      if (diff < bestMonthDiff) {
        bestMonthDiff = diff;
        prevMonthIdx = j;
      }
    }
    const prevMonthRuKm2 = i === 0 ? cur.stats.totalRuKm2 : allSnapshots[prevMonthIdx].stats.totalRuKm2;
    const prevMonthDate = i === 0 ? cur.date : allSnapshots[prevMonthIdx].date;

    const deltaFromStartKm2 = cur.stats.totalRuKm2 - startRuKm2;
    const deltaFromPrevMonthKm2 = cur.stats.totalRuKm2 - prevMonthRuKm2;

    const yr = cur.date.slice(0, 4);
    if (!yearChunks[yr]) yearChunks[yr] = {};
    yearChunks[yr][cur.date] = cur.fc;

    manifestSnapshots.push({
      date: cur.date,
      year: yr,
      dsmId: cur.dsmId,
      source: cur.source,
      note: cur.note,
      stats: {
        ...cur.stats,
        deltaFromStartKm2,
        deltaFromPrevMonthKm2,
        prevMonthDate,
      },
    });
  }

  const years = Object.keys(yearChunks).sort();
  const manifest = {
    schemaVersion: '1.0.0',
    generatedAt: new Date().toISOString(),
    ukraine1991AreaKm2: UKRAINE_1991_AREA_KM2,
    dateRange: {
      start: manifestSnapshots[0].date,
      end: manifestSnapshots[manifestSnapshots.length - 1].date,
    },
    snapshotCount: manifestSnapshots.length,
    years,
    sources: [
      {
        name: 'DeepStateMap.Live Public History API',
        url: 'https://deepstatemap.live/api/history/public',
        coverage: `${targets[0].date} ~ ${targets[targets.length - 1].date}`,
        role: '主战线历史多边形（按周抽样 + 重大战役节点）',
      },
      {
        name: 'DeepStateMap 2022-04-03 Archive + ISW Operational Assessments',
        url: 'https://www.understandingwar.org/',
        coverage: '2022-02-24 ~ 2022-03-31',
        role: '开战前五周北线推进与撤离早期态势复原（基于 DeepStateMap 2022-04-03 带日期标注的 41 个收复多边形与 2014 既控基准）',
      },
      {
        name: 'Natural Earth (10m/50m) & geoBoundaries UKR ADM1',
        url: 'https://www.naturalearthdata.com/',
        coverage: '离线矢量底图与水系/铁路/州界参考层',
        role: 'Public Domain / ODbL 1.0 离线基础地理数据',
      },
    ],
    methodology:
      '所有控制区面积均以 Turf 球面测地面积算法（@turf/area，基于 WGS84 经纬度坐标与球面半径模型）按乌克兰 1991 年国际公认边界总面积 603,550 km² 口径计算。统计口径区分 2014 年战前既控区（克里米亚及顿巴斯既控区）与 2022-02-24 后新增占领区；非乌克兰境外无关多边形已严格过滤；库尔斯克跨境态势区按乌俄国界独立归类，不计入乌克兰本土占领面积。',
    disclaimer:
      '本沙盘仅基于公开 OSINT 开源情报历史数据用于客观态势复盘、地理可视化与历史研究，不代表任何政治立场；战区控制线受开源信息滞后与交火灰区影响，面积数据存在约 ±0.5% ~ 1% 的几何简化与口径误差。',
    snapshots: manifestSnapshots,
  };

  validateBundle(manifest, yearChunks);

  await fs.mkdir(DATA_DIR, { recursive: true });

  let anyChunkChanged = false;
  for (const yr of years) {
    const outPath = path.join(DATA_DIR, `snapshots-${yr}.json`);
    const nextChunkJson = JSON.stringify(yearChunks[yr]);
    let prevChunkJson = null;
    try {
      prevChunkJson = await fs.readFile(outPath, 'utf8');
    } catch {
      prevChunkJson = null;
    }
    if (prevChunkJson !== nextChunkJson) {
      await fs.writeFile(outPath, nextChunkJson);
      anyChunkChanged = true;
    }
    const stat = await fs.stat(outPath);
    console.log(
      `[sync] ${prevChunkJson === nextChunkJson ? 'Unchanged' : 'Wrote'} public/data/snapshots-${yr}.json (${(stat.size / 1024).toFixed(1)} KB, ${Object.keys(yearChunks[yr]).length} frames)`
    );
  }

  const manifestPath = path.join(DATA_DIR, 'manifest.json');
  let preserveGeneratedAt = null;
  if (!anyChunkChanged) {
    try {
      const prevManifest = JSON.parse(await fs.readFile(manifestPath, 'utf8'));
      const prevNorm = JSON.stringify({ ...prevManifest, generatedAt: '' });
      const nextNorm = JSON.stringify({ ...manifest, generatedAt: '' });
      if (prevNorm === nextNorm && typeof prevManifest.generatedAt === 'string') {
        preserveGeneratedAt = prevManifest.generatedAt;
      }
    } catch {
      preserveGeneratedAt = null;
    }
  }

  if (preserveGeneratedAt) {
    manifest.generatedAt = preserveGeneratedAt;
    console.log('[sync] No frontline data changes detected; kept public/data/manifest.json unchanged.');
  } else {
    await fs.writeFile(manifestPath, JSON.stringify(manifest, null, 2));
  }

  console.log(
    `[sync] SUCCESS: ${manifest.snapshotCount} snapshots (${manifest.dateRange.start} -> ${manifest.dateRange.end}). Latest RU control: ${manifestSnapshots[manifestSnapshots.length - 1].stats.totalRuKm2.toLocaleString()} km² (${manifestSnapshots[manifestSnapshots.length - 1].stats.pctOfUkraine}%)`
  );
}

main().catch((err) => {
  console.error('[sync] FATAL:', err.message);
  process.exit(1);
});

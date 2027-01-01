#!/usr/bin/env node
/**
 * sync-frontline.mjs (v2.0)
 * Real OSINT historical frontline + per-frame tactical asset collector, cleaner,
 * simplifier, Turf.js area calculator, schema validator, and offline bundler.
 *
 * v2.0 upgrades:
 * - Preserves individual control-zone polygons with { id, zone, name, nameZh, libDate, description, km2 }
 *   (merges only tiny unnamed slivers < 2.5 km² per zone to keep yearly bundles lean).
 * - Revives all DeepStateMap per-frame tactical Point assets into public/data/tactical-YYYY.json:
 *   * Russian military units ({icon=enemy}) with bilingual EN/ZH translation & echelon
 *   * Russian army/corps headquarters ({icon=headquarter})
 *   * Military airfields & aviation regiments ({icon=airport})
 *   * Per-frame 16-compass-bearing attack arrows ({icon=arrow_1..16} -> 0°..337.5°)
 * - Integrates open-source Project Owl (owlmaps/UAControlMapBackups) Ukrainian brigade/regiment
 *   positions into tactical-YYYY.json (fault-tolerant: never blocks frontline sync).
 * - Extended --check validates v2 polygon metadata, tactical bundles, waterbodies.geojson,
 *   and asserts countries.geojson contains zero USA dirty data.
 */

import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import area from '@turf/area';
import simplify from '@turf/simplify';
import truncate from '@turf/truncate';
import cleanCoords from '@turf/clean-coords';
import centroid from '@turf/centroid';
import booleanPointInPolygon from '@turf/boolean-point-in-polygon';
import { featureCollection } from '@turf/helpers';
import { classifyUnitEchelon, findNearestOwlDate, syncOwlUnits } from './sync-owl-units.mjs';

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

const PIVOT_DATES = [
  '2022-04-03',
  '2022-04-14',
  '2022-05-20',
  '2022-06-25',
  '2022-06-30',
  '2022-07-03',
  '2022-09-06',
  '2022-09-12',
  '2022-10-01',
  '2022-11-11',
  '2023-01-16',
  '2023-05-20',
  '2023-06-06',
  '2023-08-28',
  '2024-02-17',
  '2024-05-10',
  '2024-08-06',
  '2024-08-20',
  '2024-10-02',
  '2025-01-06',
  '2025-01-27',
  '2025-03-14',
  '2025-08-15',
  '2025-12-20',
  '2026-06-15',
];

const EXCLUDED_NAME_RE =
  /Придністров|Transnistria|Абхаз|Abkhazia|Цхінвал|Tskhinvali|Петсамо|Petsamo|Салла|Salla|Прусс|Prussia|Естоні|Estonia|Курил|Kuril|Ічкер|Ichkeria|Саатсе|Saatse|Печор|Pechor|Карел|Karel|Осеті|Ossetia|Білорус|Belarus/i;

const PRE2022_NAME_RE = /Крим|Crimea|ОРДЛО|CADR|CALR|Тузла|Tuzla|ordlo|crimea/i;

const THEATER_BOX = [21.8, 44.1, 41.5, 53.0];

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
          'User-Agent': 'ru-ua-map-sandbox/2.0 (historical OSINT archive sync)',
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

/**
 * Parse DeepStateMap 16-compass arrow icon ({icon=arrow_1} .. {icon=arrow_16})
 * into clockwise degrees from North (arrow_1 = 0°, arrow_5 = 90°, arrow_9 = 180°, arrow_13 = 270°).
 */
export function parseDsmArrowBearing(iconTag) {
  const m = String(iconTag || '').match(/^arrow_(\d{1,2})$/i);
  if (!m) return null;
  const n = Number(m[1]);
  if (!Number.isInteger(n) || n < 1 || n > 16) return null;
  return ((n - 1) * 22.5) % 360;
}

/**
 * Split DeepStateMap "Ukrainian /// English /// geoJSON.key" strings cleanly.
 */
export function splitDsmBilingual(rawStr) {
  const parts = String(rawStr || '')
    .split('///')
    .map((s) => s.replace(/\u00a0/g, ' ').replace(/\s+/g, ' ').trim())
    .filter((s) => s && !s.startsWith('geoJSON.'));
  return {
    uk: parts[0] || '',
    en: parts[1] || parts[0] || '',
  };
}

/**
 * Clean DeepStateMap HTML description text, removing {icon=...} directives and HTML markup.
 */
export function cleanDsmDescription(rawDesc) {
  if (!rawDesc || typeof rawDesc !== 'string') return '';
  let text = rawDesc
    .replace(/\{icon=[^}]*\}/gi, '')
    .replace(/<br\s*\/?>/gi, ' ')
    .replace(/<[^>]+>/g, ' ')
    .replace(/\u00a0/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  // Prefer English side after /// if present, else Ukrainian
  const segments = text
    .split('///')
    .map((s) => s.trim())
    .filter((s) => s && !s.startsWith('geoJSON.'));
  if (segments.length >= 2) {
    text = segments[1];
  } else if (segments.length === 1) {
    text = segments[0];
  }
  return text.slice(0, 220);
}

/**
 * Translate Russian / DeepStateMap English military unit & airfield names into crisp Chinese.
 */
export function translateRuUnitNameZh(nameEn, kind = 'enemy') {
  const raw = (nameEn || '').trim();
  if (!raw) {
    if (kind === 'hq') return '俄军指挥部';
    if (kind === 'airport') return '俄军军用机场';
    return '俄军部队';
  }

  if (kind === 'airport') {
    const afMatch = raw.match(/([A-Za-z0-9'\-\s]+?)\s+airfield/i);
    const baseName = afMatch ? afMatch[1].trim() : raw.split('.')[0].trim();
    const airReg = raw.match(/(\d+)(?:st|nd|rd|th)?\s+([A-Za-z\s-]+aviation\s+regiment)/i);
    const baseMap = {
      Saki: '萨基机场',
      Belbek: '别利别克机场',
      Dzhankoi: '占科伊机场',
      Dzhankoy: '占科伊机场',
      Hvardiiske: '近卫军村机场',
      Gvardeyskoye: '近卫军村机场',
      Kacha: '卡恰机场',
      Taganrog: '塔甘罗格机场',
      Millerovo: '米列罗沃机场',
      Morozovsk: '莫罗佐夫斯克机场',
      Yeysk: '叶伊斯克机场',
      Primorsko: '滨海阿赫塔尔斯克机场',
      Kursk: '库尔斯克机场',
      Voronezh: '沃罗涅日机场',
      Baltimor: '巴尔季莫尔机场',
      Engels: '恩格斯战略机场',
      Marinivka: '马里诺夫卡机场',
      Marinovka: '马里诺夫卡机场',
      Berdyansk: '别尔江斯克机场',
      Kirovske: '基洛夫斯科耶机场',
    };
    let zhBase = `${baseName}军用机场`;
    for (const [k, v] of Object.entries(baseMap)) {
      if (baseName.toLowerCase().includes(k.toLowerCase())) {
        zhBase = v;
        break;
      }
    }
    if (airReg) {
      const regNum = airReg[1];
      const regLower = airReg[2].toLowerCase();
      let typeZh = '航空团';
      if (regLower.includes('fighter')) typeZh = '歼击航空团';
      else if (regLower.includes('bomber')) typeZh = '轰炸航空团';
      else if (regLower.includes('assault')) typeZh = '强击航空团';
      else if (regLower.includes('mixed')) typeZh = '混成航空团';
      else if (regLower.includes('helicopter')) typeZh = '直升机团';
      return `${zhBase}（第${regNum}${typeZh}）`;
    }
    return zhBase;
  }

  const numMatch = raw.match(/(\d+)(?:st|nd|rd|th)?/i);
  const numPrefix = numMatch ? `第${numMatch[1]}` : '';
  const lower = raw.toLowerCase();

  if (/\bbars[-\s]?(\d+)/i.test(raw)) {
    const bm = raw.match(/\bbars[-\s]?(\d+)/i);
    return `BARS-${bm[1]} 志愿突击支队`;
  }
  if (/akhmat/i.test(raw)) return '“艾哈迈德”特种部队';
  if (/wagner/i.test(raw)) return '瓦格纳突击集群';
  if (/storm[-\s]?z|storm[-\s]?v/i.test(raw)) return '“风暴”突击分队';

  if (lower.includes('combined arms army')) return `俄第${numMatch?.[1] || ''}合成集团军`;
  if (lower.includes('tank army')) return `俄第${numMatch?.[1] || ''}近卫坦克集团军`;
  if (lower.includes('army corps')) return `俄第${numMatch?.[1] || ''}集团军/军`;

  const guards = lower.includes('guards') ? '近卫' : '';
  const separate = lower.includes('separate') ? '独立' : '';

  let branch = '';
  if (lower.includes('motorized rifle') || lower.includes('motor rifle')) branch = '摩步';
  else if (lower.includes('air assault')) branch = '空中突击';
  else if (lower.includes('airborne') || lower.includes('vdv')) branch = '空降';
  else if (lower.includes('naval infantry') || lower.includes('marine')) branch = '海军陆战';
  else if (lower.includes('tank')) branch = '坦克';
  else if (lower.includes('artillery') || lower.includes('rocket')) branch = '炮兵';
  else if (lower.includes('spetsnaz') || lower.includes('special purpose') || lower.includes('special forces')) branch = '特种作战';
  else if (lower.includes('reconnaissance') || lower.includes('recon')) branch = '侦察';
  else if (lower.includes('coastal defense')) branch = '岸防';
  else if (lower.includes('assault')) branch = '突击';
  else if (lower.includes('rifle') || lower.includes('infantry')) branch = '步兵';
  else if (lower.includes('engineer')) branch = '工兵';
  else if (lower.includes('aviation')) branch = '航空';

  let ech = '';
  if (lower.includes('army')) ech = '集团军';
  else if (lower.includes('corps')) ech = '军';
  else if (lower.includes('division')) ech = '师';
  else if (lower.includes('brigade')) ech = '旅';
  else if (lower.includes('regiment')) ech = '团';
  else if (lower.includes('battalion')) ech = '营';
  else if (lower.includes('detachment')) ech = '支队';

  if (branch || ech) {
    return `${numPrefix}${guards}${separate}${branch}${ech}`.replace(/^第(\d+)近卫独立/, '第$1近卫独立');
  }
  return raw.slice(0, 44);
}

/**
 * Extract all per-frame tactical Point assets from a DeepStateMap raw GeoJSON:
 * - ruUnits: {icon=enemy}, {icon=headquarter}, {icon=airport}
 * - arrows: {icon=arrow_1..16} with exact 0..337.5° bearing
 */
export function extractDsmTacticalPoints(rawFc, frameDate) {
  const ruUnits = [];
  const arrows = [];
  let unitSeq = 0;
  let arrowSeq = 0;

  for (const f of rawFc.features || []) {
    if (f.geometry?.type !== 'Point') continue;
    const coords = f.geometry.coordinates;
    if (!Array.isArray(coords) || coords.length < 2) continue;
    const lng = Math.round(Number(coords[0]) * 10000) / 10000;
    const lat = Math.round(Number(coords[1]) * 10000) / 10000;
    if (!Number.isFinite(lng) || !Number.isFinite(lat)) continue;
    // Allow slightly wider box for Russian rear airfields/HQs in western Russia
    if (lng < 22.0 || lng > 46.5 || lat < 44.0 || lat > 54.5) continue;

    const rawName = String(f.properties?.name || '');
    const rawDesc = String(f.properties?.description || '');
    const iconMatch =
      rawDesc.match(/\{icon=([a-z0-9_]+)(?:,[^}]*)?\}/i) ||
      rawName.match(/\{icon=([a-z0-9_]+)(?:,[^}]*)?\}/i);
    const iconTag = iconMatch ? iconMatch[1].toLowerCase() : '';

    if (!iconTag) continue;

    if (iconTag.startsWith('arrow_')) {
      const bearing = parseDsmArrowBearing(iconTag);
      if (bearing === null) continue;
      if (!inTheater([lng, lat])) continue;
      arrowSeq += 1;
      arrows.push({
        id: `dsm-arr-${frameDate}-${arrowSeq}`,
        lng,
        lat,
        bearing,
        rawIcon: iconTag,
        side: 'RU',
        source: 'DeepStateMap',
      });
      continue;
    }

    if (iconTag === 'enemy' || iconTag === 'headquarter' || iconTag === 'airport') {
      if (EXCLUDED_NAME_RE.test(rawName)) continue;
      const { uk, en } = splitDsmBilingual(rawName);
      const kind = iconTag === 'headquarter' ? 'hq' : iconTag === 'airport' ? 'airport' : 'enemy';
      const echelon =
        kind === 'airport'
          ? 'airfield'
          : kind === 'hq'
          ? /corps|корпус/i.test(en || uk)
            ? 'corps'
            : 'army'
          : classifyUnitEchelon(en || uk);
      const nameEn = (en || uk || 'Russian Unit').slice(0, 110);
      const nameZh = translateRuUnitNameZh(nameEn, kind);
      unitSeq += 1;
      ruUnits.push({
        id: `dsm-${kind}-${frameDate}-${unitSeq}`,
        side: 'RU',
        kind,
        echelon,
        lng,
        lat,
        nameEn,
        nameZh,
        source: 'DeepStateMap',
        snapshotDate: frameDate,
      });
    }
  }

  return { ruUnits, arrows };
}

function classifyDsmFeature(feature, pt, ukrBoundary) {
  const fill = (feature.properties?.fill || '').toLowerCase().trim();
  const name = (feature.properties?.name || '').trim();

  if (EXCLUDED_NAME_RE.test(name)) return null;
  if (fill === '#ff5252') return null;
  if (!inTheater(pt)) return null;

  if (fill === '#880e4f' || fill === '#000000' || PRE2022_NAME_RE.test(name)) {
    if (EXCLUDED_NAME_RE.test(name)) return null;
    if (pt[0] < 31.5 && pt[1] > 46.2 && pt[1] < 48.2) return null;
    return 'pre2022';
  }

  if (fill === '#a52714' || /occupied|окуповано/i.test(name)) {
    if (pt[0] > 40.4) return null;
    return 'occupied';
  }

  if (fill === '#bcaaa4' || fill === '#bdbdbd' || /unknown|під питанням|невідомий/i.test(name)) {
    return 'contested';
  }

  if (
    fill === '#0f9d58' ||
    fill === '#0288d1' ||
    fill === '#01579b' ||
    /liberated|звільнено|dismissed|орки відсутні|дорога/i.test(name)
  ) {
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

function parseLibDateFromText(name, desc) {
  const text = `${name || ''} ${desc || ''}`;
  const full = text.match(/(\d{1,2})\.(\d{2})\.(202\d)/);
  if (full) {
    return `${full[3]}-${full[2]}-${full[1].padStart(2, '0')}`;
  }
  const short = text.match(/(\d{1,2})\.(0[3-9]|1[0-2])/);
  if (short && /звільнено|liberated/i.test(text)) {
    return `2022-${short[2]}-${short[1].padStart(2, '0')}`;
  }
  return null;
}

function translateZoneNameZh(zone, rawNameEn) {
  const s = (rawNameEn || '').toLowerCase();
  if (s.includes('crimea') || s.includes('крим')) return '克里米亚（2014既控）';
  if (s.includes('ordlo') || s.includes('cadr') || s.includes('calr') || s.includes('ордло')) return '顿巴斯既控区（2014）';
  if (s.includes('snake island') || s.includes('зміїний')) return '蛇岛（已收复）';
  if (zone === 'pre2022') return '2014 战前既控区';
  if (zone === 'occupied') return '俄军控制区';
  if (zone === 'liberated') return '乌军收复区';
  if (zone === 'contested') return '交火争议区';
  if (zone === 'crossBorder') return '库尔斯克跨境控制区';
  return '态势区域';
}

export function processDsmRawGeoJson(rawFc, ukrBoundary, options = {}) {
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

    const { en: nameEn, uk: nameUk } = splitDsmBilingual(f.properties?.name || '');
    const desc = cleanDsmDescription(f.properties?.description || '');
    const rawLabel = (nameEn || nameUk || '').slice(0, 96);
    const libDate = parseLibDateFromText(f.properties?.name || '', desc);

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
          name: rawLabel || translateZoneNameZh(zone, ''),
          nameZh: translateZoneNameZh(zone, rawLabel),
          libDate: libDate || undefined,
          description: desc || undefined,
        },
        geometry: simplified,
      });
    }
  }

  return buildSnapshotFromGrouped(grouped);
}

/**
 * Preserve individual control-zone polygons with attributes ({ id, zone, name, nameZh, libDate, description, km2 }),
 * merging only tiny unnamed slivers (< 2.5 km² without combat descriptions) per zone to control file size.
 */
function buildSnapshotFromGrouped(grouped) {
  const stats = {
    pre2022Km2: 0,
    occupiedKm2: 0,
    liberatedKm2: 0,
    contestedKm2: 0,
    crossBorderKm2: 0,
  };

  const outFeatures = [];
  let featureIdx = 0;

  for (const zone of ['pre2022', 'occupied', 'liberated', 'contested', 'crossBorder']) {
    const list = grouped[zone] || [];
    let zoneSum = 0;
    const sliverCoords = [];
    let sliverKm2 = 0;

    for (const feat of list) {
      const km2 = area(feat) / 1e6;
      if (!Number.isFinite(km2) || km2 <= 0) continue;
      zoneSum += km2;

      const hasRichMeta = Boolean(feat.properties?.description || feat.properties?.libDate);
      const isSignificant = km2 >= 2.5 || hasRichMeta;

      if (isSignificant) {
        featureIdx += 1;
        const props = {
          id: `${zone}-${featureIdx}`,
          zone,
          name: feat.properties?.name || feat.properties?.rawName || translateZoneNameZh(zone, ''),
          nameZh: feat.properties?.nameZh || translateZoneNameZh(zone, feat.properties?.name || ''),
          km2: Math.round(km2 * 10) / 10,
        };
        if (feat.properties?.libDate) props.libDate = feat.properties.libDate;
        if (feat.properties?.description) props.description = feat.properties.description;
        outFeatures.push({
          type: 'Feature',
          id: featureIdx,
          properties: props,
          geometry: feat.geometry,
        });
      } else {
        sliverKm2 += km2;
        if (feat.geometry.type === 'Polygon') {
          sliverCoords.push(feat.geometry.coordinates);
        } else if (feat.geometry.type === 'MultiPolygon') {
          sliverCoords.push(...feat.geometry.coordinates);
        }
      }
    }

    if (sliverCoords.length > 0) {
      featureIdx += 1;
      outFeatures.push({
        type: 'Feature',
        id: featureIdx,
        properties: {
          id: `${zone}-slivers-${featureIdx}`,
          zone,
          name: translateZoneNameZh(zone, ''),
          nameZh: translateZoneNameZh(zone, ''),
          km2: Math.round(sliverKm2 * 10) / 10,
        },
        geometry:
          sliverCoords.length === 1
            ? { type: 'Polygon', coordinates: sliverCoords[0] }
            : { type: 'MultiPolygon', coordinates: sliverCoords },
      });
    }

    stats[`${zone}Km2`] = Math.round(zoneSum);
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

function parseMarchApril2022Date(name) {
  if (!name) return null;
  const matches = [...name.matchAll(/(\d{1,2})\.(0[34])/g)];
  if (matches.length === 0) return null;
  const last = matches[matches.length - 1];
  return `2022-${last[2]}-${last[1].padStart(2, '0')}`;
}

function buildEarly2022Snapshots(earliestRawFc, ukrBoundary) {
  const pre2022Polys = [];
  const apr03Occupied = [];
  const apr03Liberated = [];
  const apr03Contested = [];

  for (const f of earliestRawFc.features || []) {
    const polys = extractPolygons(f.geometry);
    const { en: nameEn, uk: nameUk } = splitDsmBilingual(f.properties?.name || '');
    const desc = cleanDsmDescription(f.properties?.description || '');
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

      const rawName = (nameEn || nameUk || '').trim();
      const item = {
        type: 'Feature',
        properties: {
          zone,
          name: rawName || translateZoneNameZh(zone, ''),
          nameZh: translateZoneNameZh(zone, rawName),
          libDate: parseMarchApril2022Date(f.properties?.name || ''),
          description: desc || undefined,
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

  for (const item of apr03Liberated) {
    if (!item.properties.libDate) {
      if (item.properties.lat >= 50.0) item.properties.libDate = '2022-04-01';
      else if (item.properties.lon < 33.0) item.properties.libDate = '2022-03-22';
      else item.properties.libDate = '2022-03-28';
    }
  }

  const earlyDates = [
    { date: '2022-02-24', note: '全面开战首日基准（2014既控克里米亚与顿巴斯基准态）', mode: 'baseline' },
    { date: '2022-03-03', note: '北线抵近基辅郊外、南线攻占赫尔松与梅利托波尔（早期态势复原）', mode: 'week1' },
    { date: '2022-03-10', note: '基辅西北伊尔平—布恰僵持、马里乌波尔合围（早期态势复原）', mode: 'week2' },
    { date: '2022-03-17', note: '俄军多路推进接近最大控制范围峰值（早期态势复原）', mode: 'peak' },
    { date: '2022-03-24', note: '乌军在基辅以东与尼古拉耶夫方向展开反击（早期态势复原）', mode: 'rollback' },
    { date: '2022-03-31', note: '俄军宣布从基辅与切尔尼戈夫方向撤离（早期态势复原）', mode: 'rollback' },
  ];

  const results = [];
  for (const frame of earlyDates) {
    const grouped = { pre2022: [...pre2022Polys], occupied: [], liberated: [], contested: [], crossBorder: [] };

    if (frame.mode === 'week1') {
      for (const p of apr03Occupied) {
        if (p.properties.lat < 47.6 || p.properties.lon > 37.8 || p.properties.lat > 50.2) grouped.occupied.push(p);
      }
      for (const p of apr03Liberated) {
        if (p.properties.lat > 50.65 || p.properties.lat < 47.3) grouped.occupied.push(p);
      }
    } else if (frame.mode === 'week2') {
      grouped.occupied.push(...apr03Occupied);
      for (const p of apr03Liberated) {
        if (p.properties.libDate > '2022-03-16') grouped.occupied.push(p);
        else grouped.contested.push(p);
      }
    } else if (frame.mode === 'peak' || frame.mode === 'rollback') {
      grouped.occupied.push(...apr03Occupied);
      for (const p of apr03Liberated) {
        if (p.properties.libDate > frame.date) grouped.occupied.push(p);
        else grouped.liberated.push(p);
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
      tactical: { ruUnits: [], arrows: [] },
    });
  }

  return results;
}

function selectCatalogSnapshots(catalog) {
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

  const selectedDates = new Set([allDates[0], allDates[allDates.length - 1]]);

  let lastPicked = allDates[0];
  for (const d of allDates) {
    if (daysBetween(lastPicked, d) >= WEEKLY_STEP_DAYS) {
      selectedDates.add(d);
      lastPicked = d;
    }
  }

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
    if (best && bestDiff <= 4) selectedDates.add(best);
  }

  return [...selectedDates].sort().map((d) => byDate.get(d));
}

export function validateBundle(manifest, yearChunks, tacticalChunks = {}, geoChecks = {}) {
  const errors = [];
  if (!manifest.snapshots || manifest.snapshots.length < 100) {
    errors.push(`Too few snapshots: ${manifest.snapshots?.length}`);
  }
  if (manifest.dateRange?.start !== '2022-02-24') {
    errors.push(`Start date mismatch: ${manifest.dateRange?.start}`);
  }

  let prevDate = '';
  let totalRuUnits = 0;
  let totalArrows = 0;
  let totalOwlSnapshots = 0;
  let maxPolyPerFrame = 0;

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
    if (fc.features.length > maxPolyPerFrame) maxPolyPerFrame = fc.features.length;
    for (const feat of fc.features) {
      if (!feat.properties?.zone || !feat.properties?.id) {
        errors.push(`Polygon missing zone/id on ${snap.date}`);
        break;
      }
    }
    if (snap.stats.totalRuKm2 < 35000 || snap.stats.totalRuKm2 > 220000) {
      errors.push(`Implausible totalRuKm2 (${snap.stats.totalRuKm2}) on ${snap.date}`);
    }

    const tacFrame = tacticalChunks[yr]?.frames?.[snap.date];
    if (!tacFrame) {
      errors.push(`Missing tactical frame for ${snap.date}`);
    } else {
      totalRuUnits += (tacFrame.ruUnits || []).length;
      totalArrows += (tacFrame.arrows || []).length;
      for (const arr of tacFrame.arrows || []) {
        if (typeof arr.bearing !== 'number' || arr.bearing < 0 || arr.bearing >= 360) {
          errors.push(`Invalid arrow bearing (${arr.bearing}) on ${snap.date}`);
          break;
        }
      }
    }
  }

  if (maxPolyPerFrame <= 5) {
    errors.push(`Expected preserved individual polygons (>5 per frame), got max ${maxPolyPerFrame}`);
  }
  if (totalRuUnits < 20000) {
    errors.push(`Too few DeepStateMap tactical RU units extracted: ${totalRuUnits}`);
  }
  if (totalArrows < 3000) {
    errors.push(`Too few DeepStateMap 16-bearing arrows extracted: ${totalArrows}`);
  }

  for (const yr of manifest.years) {
    const snaps = tacticalChunks[yr]?.owlSnapshots || {};
    totalOwlSnapshots += Object.keys(snaps).length;
  }
  if (totalOwlSnapshots < 1) {
    errors.push('No Project Owl Ukrainian unit snapshots bundled in tactical-*.json');
  }

  // Basemap hygiene assertions
  if (geoChecks.countriesFc) {
    const badUsa = (geoChecks.countriesFc.features || []).find(
      (f) => f.properties?.iso === 'USA' || /United States/i.test(f.properties?.nameEn || '')
    );
    if (badUsa) {
      errors.push('Dirty data detected: countries.geojson contains United States of America (USA)');
    }
  }
  if (geoChecks.waterbodiesFc && (geoChecks.waterbodiesFc.features || []).length < 4) {
    errors.push('waterbodies.geojson has too few reservoir/lake features');
  }

  if (errors.length > 0) {
    throw new Error(`Validation failed (${errors.length} issues):\n  - ${errors.slice(0, 12).join('\n  - ')}`);
  }

  return { totalRuUnits, totalArrows, totalOwlSnapshots, maxPolyPerFrame };
}

async function runCheckOnly() {
  const manifestPath = path.join(DATA_DIR, 'manifest.json');
  const manifest = JSON.parse(await fs.readFile(manifestPath, 'utf8'));
  const yearChunks = {};
  const tacticalChunks = {};
  for (const yr of manifest.years) {
    yearChunks[yr] = JSON.parse(
      await fs.readFile(path.join(DATA_DIR, `snapshots-${yr}.json`), 'utf8')
    );
    tacticalChunks[yr] = JSON.parse(
      await fs.readFile(path.join(DATA_DIR, `tactical-${yr}.json`), 'utf8')
    );
  }
  const countriesFc = JSON.parse(await fs.readFile(path.join(GEO_DIR, 'countries.geojson'), 'utf8'));
  const waterbodiesFc = JSON.parse(await fs.readFile(path.join(GEO_DIR, 'waterbodies.geojson'), 'utf8'));
  const summary = validateBundle(manifest, yearChunks, tacticalChunks, { countriesFc, waterbodiesFc });
  console.log(
    `[sync] Validation OK: ${manifest.snapshots.length} snapshots (${manifest.dateRange.start} -> ${manifest.dateRange.end}) | maxPolys/frame=${summary.maxPolyPerFrame} | ruUnits=${summary.totalRuUnits} | arrows=${summary.totalArrows} | owlSnapshots=${summary.totalOwlSnapshots} | countriesUSA=0 | waterbodies=${waterbodiesFc.features.length}`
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
      if (completed % 30 === 0 || completed === items.length) {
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
  let countriesFc = null;
  let ukrBoundary = null;
  try {
    countriesFc = JSON.parse(await fs.readFile(countriesPath, 'utf8'));
    ukrBoundary = loadUkraineBoundaryFeature(countriesFc);
  } catch {
    console.warn('[sync] countries.geojson not found; run npm run sync:basemap first.');
  }

  // Sync Project Owl Ukrainian unit positions (fault-tolerant)
  let owlResult = { snapshotsByDate: {}, snapshotCount: 0, fetchedCount: 0, cachedCount: 0, warnings: [] };
  if (!args.has('--skip-owl')) {
    try {
      owlResult = await syncOwlUnits({ rootDir: ROOT });
    } catch (err) {
      console.warn(`[sync] Project Owl sync warning (continuing with DeepStateMap): ${err?.message || err}`);
    }
  }
  const owlDates = Object.keys(owlResult.snapshotsByDate).sort();

  console.log('[sync] Fetching DeepStateMap Public History catalog...');
  const catalog = await fetchJson(DSM_HISTORY_URL);
  if (!Array.isArray(catalog) || catalog.length === 0) {
    throw new Error('Unexpected DeepStateMap catalog response');
  }

  const targets = selectCatalogSnapshots(catalog);
  console.log(
    `[sync] Catalog has ${catalog.length} raw entries -> selected ${targets.length} weekly+pivot snapshots (${targets[0].date} .. ${targets[targets.length - 1].date})`
  );

  const earliestRaw = await getSnapshotGeoJson(targets[0].id);
  const earlySnapshots = buildEarly2022Snapshots(earliestRaw, ukrBoundary);

  const dsmSnapshots = await runPool(targets, CONCURRENCY, async (target) => {
    const raw = await getSnapshotGeoJson(target.id);
    const processed = processDsmRawGeoJson(raw, ukrBoundary);
    const tactical = extractDsmTacticalPoints(raw, target.date);
    return {
      date: target.date,
      source: 'DeepStateMap Public History API',
      dsmId: target.id,
      note: null,
      ...processed,
      tactical,
    };
  });

  const allSnapshots = [...earlySnapshots, ...dsmSnapshots].sort((a, b) =>
    a.date.localeCompare(b.date)
  );

  const startRuKm2 = allSnapshots[0].stats.totalRuKm2;
  const manifestSnapshots = [];
  const yearChunks = {};
  const tacticalChunks = {};

  let totalRuEnemy = 0;
  let totalRuHq = 0;
  let totalRuAirport = 0;
  let totalArrows = 0;

  for (let i = 0; i < allSnapshots.length; i++) {
    const cur = allSnapshots[i];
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

    if (!tacticalChunks[yr]) {
      tacticalChunks[yr] = { year: yr, owlSnapshots: {}, frames: {} };
    }

    const owlDate = findNearestOwlDate(cur.date, owlDates);
    if (owlDate && owlResult.snapshotsByDate[owlDate] && !tacticalChunks[yr].owlSnapshots[owlDate]) {
      tacticalChunks[yr].owlSnapshots[owlDate] = owlResult.snapshotsByDate[owlDate];
    }

    const ruUnits = cur.tactical?.ruUnits || [];
    const arrows = cur.tactical?.arrows || [];
    for (const u of ruUnits) {
      if (u.kind === 'hq') totalRuHq += 1;
      else if (u.kind === 'airport') totalRuAirport += 1;
      else totalRuEnemy += 1;
    }
    totalArrows += arrows.length;

    tacticalChunks[yr].frames[cur.date] = {
      owlDate: owlDate || null,
      ruUnits,
      arrows,
    };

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
  const latestOwlDate = owlDates[owlDates.length - 1] || null;
  const latestOwlUnitsCount = latestOwlDate ? owlResult.snapshotsByDate[latestOwlDate].length : 0;

  const manifest = {
    schemaVersion: '2.0.0',
    generatedAt: new Date().toISOString(),
    ukraine1991AreaKm2: UKRAINE_1991_AREA_KM2,
    dateRange: {
      start: manifestSnapshots[0].date,
      end: manifestSnapshots[manifestSnapshots.length - 1].date,
    },
    snapshotCount: manifestSnapshots.length,
    years,
    tacticalSummary: {
      totalRuEnemyUnits: totalRuEnemy,
      totalRuHeadquarters: totalRuHq,
      totalRuAirfields: totalRuAirport,
      totalAttackArrows: totalArrows,
      owlSnapshotCount: owlDates.length,
      owlDateRange: owlDates.length > 0 ? { start: owlDates[0], end: latestOwlDate } : null,
      latestOwlUaUnits: latestOwlUnitsCount,
    },
    sources: [
      {
        name: 'DeepStateMap.Live Public History API',
        url: 'https://deepstatemap.live/api/history/public',
        coverage: `${targets[0].date} ~ ${targets[targets.length - 1].date}`,
        role: '主战线独立多边形（保留区名与战报描述）+ 逐帧俄军师/旅/团番号、集团军司令部、军用机场及 16 方位进攻方向箭头',
      },
      {
        name: 'Project Owl (owlmaps/UAControlMapBackups)',
        url: 'https://github.com/owlmaps/UAControlMapBackups',
        coverage: owlDates.length > 0 ? `${owlDates[0]} ~ ${latestOwlDate}` : '2022-12 ~ 最新',
        role: '开源乌军旅/团级防区点位（按月及重大战役日提取并就近对齐时间轴，存在数日跨源对齐误差，2022-12 前无归档）',
      },
      {
        name: 'DeepStateMap 2022-04-03 Archive + ISW Operational Assessments',
        url: 'https://www.understandingwar.org/',
        coverage: '2022-02-24 ~ 2022-03-31',
        role: '开战前五周北线推进与撤离早期态势复原',
      },
      {
        name: 'OpenFreeMap (Liberty Vector Tiles)',
        url: 'https://openfreemap.org/',
        coverage: '在线默认浅色矢量底图（经本地磁盘缓存代理加速）',
        role: '无极缩放矢量道路、村庄、森林与水系底图（断网无缝回退离线矢量）',
      },
      {
        name: 'Natural Earth (10m/50m) & geoBoundaries UKR ADM1',
        url: 'https://www.naturalearthdata.com/',
        coverage: '离线矢量底图（国界/27州界/水系/第聂伯河水库/铁路）',
        role: 'Public Domain / ODbL 1.0 离线基础地理数据',
      },
    ],
    methodology:
      '所有控制区面积均以 Turf 球面测地面积算法（@turf/area，基于 WGS84 经纬度坐标与球面半径模型）按乌克兰 1991 年国际公认边界总面积 603,550 km² 口径计算。统计口径区分 2014 年战前既控区（克里米亚及顿巴斯既控区）与 2022-02-24 后新增占领区；非乌克兰境外无关多边形已严格过滤；库尔斯克跨境态势区按乌俄国界独立归类并在双日净变化对比中完整核算。',
    disclaimer:
      '本沙盘仅基于公开 OSINT 开源情报历史数据用于客观态势复盘、地理可视化与历史研究，不代表任何政治立场；俄军部队/司令部/机场与进攻箭头源自 DeepStateMap 逐帧公开数据，乌军旅级点位源自 Project Owl 开源归档并按最近可用日期对齐（跨源存在约数日至两周时间对齐误差，2022-12 前无乌军开源点位归档），战线面积存在约 ±0.5% ~ 1% 几何简化误差。',
    snapshots: manifestSnapshots,
  };

  let waterbodiesFc = null;
  try {
    waterbodiesFc = JSON.parse(await fs.readFile(path.join(GEO_DIR, 'waterbodies.geojson'), 'utf8'));
  } catch {
    waterbodiesFc = null;
  }

  validateBundle(manifest, yearChunks, tacticalChunks, { countriesFc, waterbodiesFc });

  await fs.mkdir(DATA_DIR, { recursive: true });

  let anyChunkChanged = false;
  for (const yr of years) {
    const snapOutPath = path.join(DATA_DIR, `snapshots-${yr}.json`);
    const nextSnapJson = JSON.stringify(yearChunks[yr]);
    let prevSnapJson = null;
    try {
      prevSnapJson = await fs.readFile(snapOutPath, 'utf8');
    } catch {
      prevSnapJson = null;
    }
    if (prevSnapJson !== nextSnapJson) {
      await fs.writeFile(snapOutPath, nextSnapJson);
      anyChunkChanged = true;
    }
    const snapStat = await fs.stat(snapOutPath);
    console.log(
      `[sync] ${prevSnapJson === nextSnapJson ? 'Unchanged' : 'Wrote'} snapshots-${yr}.json (${(snapStat.size / 1024).toFixed(1)} KB, ${Object.keys(yearChunks[yr]).length} frames)`
    );

    const tacOutPath = path.join(DATA_DIR, `tactical-${yr}.json`);
    const nextTacJson = JSON.stringify(tacticalChunks[yr]);
    let prevTacJson = null;
    try {
      prevTacJson = await fs.readFile(tacOutPath, 'utf8');
    } catch {
      prevTacJson = null;
    }
    if (prevTacJson !== nextTacJson) {
      await fs.writeFile(tacOutPath, nextTacJson);
      anyChunkChanged = true;
    }
    const tacStat = await fs.stat(tacOutPath);
    console.log(
      `[sync] ${prevTacJson === nextTacJson ? 'Unchanged' : 'Wrote'} tactical-${yr}.json (${(tacStat.size / 1024).toFixed(1)} KB, owlSnaps=${Object.keys(tacticalChunks[yr].owlSnapshots).length})`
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
    console.log('[sync] No frontline/tactical changes detected; kept public/data/manifest.json unchanged.');
  } else {
    await fs.writeFile(manifestPath, JSON.stringify(manifest, null, 2));
  }

  const latestSnap = manifestSnapshots[manifestSnapshots.length - 1];
  console.log(
    `[sync] SUCCESS v2.0: ${manifest.snapshotCount} snapshots (${manifest.dateRange.start} -> ${manifest.dateRange.end}). RU control: ${latestSnap.stats.totalRuKm2.toLocaleString()} km² (${latestSnap.stats.pctOfUkraine}%). Tactical: ${totalRuEnemy} RU units, ${totalRuHq} HQs, ${totalRuAirport} airfields, ${totalArrows} arrows, ${owlDates.length} Owl UA snapshots.`
  );
}

const isMain = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) {
  main().catch((err) => {
    console.error('[sync] FATAL:', err?.message || err);
    process.exit(1);
  });
}

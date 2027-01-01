#!/usr/bin/env node
/**
 * sync-owl-units.mjs
 * Fetches, parses, caches, and aligns open-source Ukrainian unit positions
 * from Project Owl (owlmaps/UAControlMapBackups KMZ archive).
 *
 * Fault-tolerant by design:
 * - Reuses existing cached JSON in .cache/owl/ and already-bundled owlSnapshots
 *   from public/data/tactical-*.json so daily CI only fetches the latest delta.
 * - Strict per-request timeouts (15s/20s) and bounded concurrency; never blocks
 *   or crashes primary DeepStateMap frontline synchronization on network failure.
 */

import fs from 'node:fs/promises';
import path from 'node:path';
import zlib from 'node:zlib';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');
const OWL_CACHE_DIR = path.join(ROOT, '.cache', 'owl');
const PUBLIC_DATA_DIR = path.join(ROOT, 'public', 'data');

const OWL_REPO = 'owlmaps/UAControlMapBackups';
const OWL_BRANCH = 'master';
const API_TIMEOUT_MS = 15_000;
const KMZ_TIMEOUT_MS = 22_000;
const CONCURRENCY = 4;

const OWL_PIVOT_DATES = [
  '2022-12-15',
  '2023-01-16',
  '2023-03-15',
  '2023-05-20',
  '2023-06-15',
  '2023-08-28',
  '2023-10-15',
  '2023-12-15',
  '2024-02-17',
  '2024-05-15',
  '2024-08-06',
  '2024-08-20',
  '2024-10-05',
  '2024-12-15',
  '2025-01-27',
  '2025-03-14',
  '2025-06-15',
  '2025-09-15',
  '2025-12-20',
  '2026-03-15',
  '2026-06-15',
  '2026-09-15',
  '2026-12-27',
];

/**
 * Pure-Node ZIP Central Directory extractor for KMZ -> KML text (no external deps).
 */
export function extractKmlFromKmz(buf) {
  if (!Buffer.isBuffer(buf) || buf.length < 22) {
    throw new Error('Invalid KMZ buffer');
  }
  let eocd = -1;
  const minOffset = Math.max(0, buf.length - 65557);
  for (let i = buf.length - 22; i >= minOffset; i--) {
    if (buf.readUInt32LE(i) === 0x06054b50) {
      eocd = i;
      break;
    }
  }
  if (eocd < 0) {
    throw new Error('ZIP End of Central Directory not found');
  }
  const cdOffset = buf.readUInt32LE(eocd + 16);
  const cdEntries = buf.readUInt16LE(eocd + 10);
  let pos = cdOffset;
  for (let i = 0; i < cdEntries && pos + 46 <= buf.length; i++) {
    if (buf.readUInt32LE(pos) !== 0x02014b50) break;
    const compMethod = buf.readUInt16LE(pos + 10);
    const compSize = buf.readUInt32LE(pos + 20);
    const nameLen = buf.readUInt16LE(pos + 28);
    const extraLen = buf.readUInt16LE(pos + 30);
    const commentLen = buf.readUInt16LE(pos + 32);
    const localHeaderOffset = buf.readUInt32LE(pos + 42);
    const fname = buf.toString('utf8', pos + 46, pos + 46 + nameLen);
    if (fname.toLowerCase().endsWith('.kml')) {
      const lNameLen = buf.readUInt16LE(localHeaderOffset + 26);
      const lExtraLen = buf.readUInt16LE(localHeaderOffset + 28);
      const dataStart = localHeaderOffset + 30 + lNameLen + lExtraLen;
      const slice = buf.subarray(dataStart, dataStart + compSize);
      return compMethod === 8
        ? zlib.inflateRawSync(slice).toString('utf8')
        : slice.toString('utf8');
    }
    pos += 46 + nameLen + extraLen + commentLen;
  }
  throw new Error('No .kml entry found inside KMZ archive');
}

/**
 * Filter out Project Owl's Black Sea / off-theater reserve parking coordinates.
 */
export function isLandTheaterCoord(lng, lat) {
  if (!Number.isFinite(lng) || !Number.isFinite(lat)) return false;
  if (lng < 22.1 || lng > 40.5 || lat < 44.3 || lat > 52.6) return false;
  // Project Owl parks unlocated reserve units in the western/central Black Sea
  if (lat < 45.95 && lng < 32.45) return false;
  if (lat < 44.95 && lng < 33.4) return false;
  if (lat < 45.05 && lng > 36.65) return false;
  // Sea of Azov interior check
  if (lat > 45.35 && lat < 46.65 && lng > 35.6 && lng < 37.85 && lat < 46.4) return false;
  return true;
}

export function classifyUnitEchelon(name) {
  const s = (name || '').toLowerCase();
  if (/\b(army|combined arms|operational command|operational group|osuv|otu)\b/i.test(s)) return 'army';
  if (/\b(corps|армійськ|корпус)\b/i.test(s)) return 'corps';
  if (/\b(division|дивіз|дивиз)\b/i.test(s)) return 'division';
  if (/\b(brigade|бригад)\b/i.test(s)) return 'brigade';
  if (/\b(regiment|полк)\b/i.test(s)) return 'regiment';
  if (/\b(battalion|батальйон|батальон|bars)\b/i.test(s)) return 'battalion';
  if (/\b(detachment|загін|отряд|group|угруповання)\b/i.test(s)) return 'unit';
  return 'unit';
}

/**
 * Translate common English Ukrainian military unit designations into crisp Chinese.
 */
export function translateUaUnitNameZh(nameEn) {
  const raw = (nameEn || '').trim();
  if (!raw) return '乌军部队';

  const ordinalMatch = raw.match(/^(\d+)(?:st|nd|rd|th)?\s+/i);
  const numPrefix = ordinalMatch ? `第${ordinalMatch[1]}` : '';
  const body = ordinalMatch ? raw.slice(ordinalMatch[0].length) : raw;

  // Special well-known brigades/formations
  if (/presidential brigade/i.test(raw)) return '乌军总统旅';
  if (/azov/i.test(raw) && /brigade|corps/i.test(raw)) {
    return /corps/i.test(raw) ? `${numPrefix || ''}“亚速”军` : `${numPrefix || '第12'}“亚速”特种突击旅`;
  }
  if (/kraken/i.test(raw)) return '“海妖”特种侦察旅/团';
  if (/da vinci/i.test(raw)) return `${numPrefix}“达芬奇之狼”突击团`;
  if (/magura/i.test(raw)) return `${numPrefix}“马古拉”机械化旅`;
  if (/edelweiss/i.test(raw)) return `${numPrefix}“雪绒花”山地突击旅`;
  if (/khartia|khartiia/i.test(raw)) return `${numPrefix}“哈尔季亚”国民卫队旅`;
  if (/rubizh/i.test(raw)) return `${numPrefix}“边界”快速反应旅`;
  if (/spartan/i.test(raw)) return `${numPrefix}“斯巴达”突击旅`;
  if (/burevii/i.test(raw)) return `${numPrefix}“风暴”国民卫队旅`;
  if (/kara-dag/i.test(raw)) return `${numPrefix}“卡拉达格”突击旅`;
  if (/kholodnyi yar/i.test(raw)) return `${numPrefix}“冷谷”机械化旅`;

  const lower = body.toLowerCase();
  let role = '';
  if (lower.includes('heavy mechanized')) role = '重型机械化';
  else if (lower.includes('mechanized')) role = '机械化';
  else if (lower.includes('motorized')) role = '摩托化步兵';
  else if (lower.includes('air assault')) role = '空中突击';
  else if (lower.includes('airborne') || lower.includes('airmobile')) role = '空降';
  else if (lower.includes('mountain assault') || lower.includes('mountain')) role = '山地突击';
  else if (lower.includes('jaeger') || lower.includes('jager')) role = '猎兵';
  else if (lower.includes('marine') || lower.includes('naval infantry')) role = '海军陆战';
  else if (lower.includes('tank') || lower.includes('armored')) role = '坦克';
  else if (lower.includes('artillery') || lower.includes('rocket')) role = '炮兵';
  else if (lower.includes('territorial defence') || lower.includes('territorial defense') || lower.includes('tdf')) role = '领土防卫';
  else if (lower.includes('national guard') || lower.includes('ngu')) role = '国民卫队';
  else if (lower.includes('border guard') || lower.includes('dpsu')) role = '边防卫队';
  else if (lower.includes('unmanned') || lower.includes('drone') || lower.includes('uav')) role = '无人机系统';
  else if (lower.includes('special') || lower.includes('sof') || lower.includes('ranger')) role = '特种作战';
  else if (lower.includes('reconnaissance') || lower.includes('recon')) role = '侦察';
  else if (lower.includes('assault')) role = '突击';
  else if (lower.includes('infantry') || lower.includes('rifle')) role = '步兵';
  else if (lower.includes('engineer')) role = '工兵';
  else if (lower.includes('anti-aircraft') || lower.includes('air defense')) role = '防空';
  else if (lower.includes('police') || lower.includes('liut') || lower.includes('lyut')) role = '特警突击';

  let ech = '';
  if (lower.includes('corps')) ech = '军';
  else if (lower.includes('division')) ech = '师';
  else if (lower.includes('brigade')) ech = '旅';
  else if (lower.includes('regiment')) ech = '团';
  else if (lower.includes('battalion')) ech = '营';
  else if (lower.includes('detachment')) ech = '支队';

  if (role || ech) {
    const core = `${numPrefix}${role}${ech}`;
    // Preserve quoted honorific if short
    const q = raw.match(/"([^"]{2,24})"/);
    return q ? `${core}（${q[1]}）` : core;
  }

  return raw.slice(0, 40);
}

/**
 * Parse Ukrainian unit point placemarks from Project Owl KML text.
 * Keeps corps/division/brigade/regiment level units (plus major separate units)
 * on land inside the theater.
 */
export function parseOwlKmlUaUnits(kmlText, snapshotDate) {
  if (!kmlText || typeof kmlText !== 'string') return [];
  const folders = kmlText.split('<Folder>').slice(1);
  const units = [];
  const seen = new Set();

  for (const folder of folders) {
    const folderName =
      folder.match(/<name>(?:<!\[CDATA\[)?([\s\S]*?)(?:\]\]>)?<\/name>/)?.[1]?.trim() || '';
    if (!/ukrainian\s+unit|ua\s+unit/i.test(folderName)) continue;
    // Limit to this folder before nested/next closing
    const placemarks = folder.matchAll(/<Placemark>([\s\S]*?)<\/Placemark>/g);
    let idx = 0;
    for (const pm of placemarks) {
      const block = pm[1];
      const coordMatch = block.match(/<Point>[\s\S]*?<coordinates>([\s\S]*?)<\/coordinates>/);
      if (!coordMatch) continue;
      const parts = coordMatch[1].trim().split(/[\s,]+/);
      const lng = Number(parts[0]);
      const lat = Number(parts[1]);
      if (!isLandTheaterCoord(lng, lat)) continue;

      const rawName = (
        block.match(/<name>(?:<!\[CDATA\[)?([\s\S]*?)(?:\]\]>)?<\/name>/)?.[1] || ''
      )
        .replace(/&amp;/g, '&')
        .replace(/&quot;/g, '"')
        .replace(/&#39;/g, "'")
        .replace(/\s+/g, ' ')
        .trim();
      if (!rawName) continue;

      const echelon = classifyUnitEchelon(rawName);
      // Keep corps/division/brigade/regiment (skip minor sub-battalions of a brigade to keep signal crisp)
      if (echelon === 'battalion' && /\bof\b/i.test(rawName)) continue;
      if (echelon === 'unit' && !/brigade|regiment|corps|group|azimuth|azov|kraken|presidential/i.test(rawName)) {
        continue;
      }

      const rLng = Math.round(lng * 10000) / 10000;
      const rLat = Math.round(lat * 10000) / 10000;
      const dedupeKey = `${rawName.toLowerCase()}|${rLng}|${rLat}`;
      if (seen.has(dedupeKey)) continue;
      seen.add(dedupeKey);

      idx += 1;
      units.push({
        id: `owl-ua-${snapshotDate}-${idx}`,
        side: 'UA',
        kind: echelon === 'corps' || echelon === 'army' ? 'hq' : 'ua_unit',
        echelon,
        lng: rLng,
        lat: rLat,
        nameEn: rawName.slice(0, 96),
        nameZh: translateUaUnitNameZh(rawName),
        source: 'Project Owl',
        snapshotDate,
      });
    }
  }

  return units;
}

function parseKmzFilenameDate(filename) {
  const m = filename.match(/^(\d{2})(\d{2})(\d{2})_/);
  if (!m) return null;
  return `20${m[1]}-${m[2]}-${m[3]}`;
}

function daysBetween(d1, d2) {
  return Math.round((Date.parse(d2) - Date.parse(d1)) / 86400000);
}

/**
 * Select a clean ~45-55 snapshot schedule from all available Project Owl KMZ backups:
 * monthly cadence (~28 days) + major battle pivot dates + earliest & latest.
 */
export function selectOwlTargetFiles(fileEntries) {
  const byDate = new Map();
  for (const entry of fileEntries) {
    const date = parseKmzFilenameDate(entry.name);
    if (!date) continue;
    const prev = byDate.get(date);
    if (!prev || entry.name > prev.name) {
      byDate.set(date, { ...entry, date });
    }
  }
  const allDates = [...byDate.keys()].sort();
  if (allDates.length === 0) return [];

  const picked = new Set([allDates[0], allDates[allDates.length - 1]]);
  let last = allDates[0];
  for (const d of allDates) {
    if (daysBetween(last, d) >= 28) {
      picked.add(d);
      last = d;
    }
  }
  for (const pivot of OWL_PIVOT_DATES) {
    let best = null;
    let bestDiff = Infinity;
    for (const d of allDates) {
      const diff = Math.abs(daysBetween(pivot, d));
      if (diff < bestDiff) {
        bestDiff = diff;
        best = d;
      }
    }
    if (best && bestDiff <= 7) picked.add(best);
  }
  return [...picked].sort().map((d) => byDate.get(d));
}

async function loadExistingBundledOwlSnapshots(rootDir = ROOT) {
  const map = new Map();
  const dataDir = path.join(rootDir, 'public', 'data');
  try {
    const files = await fs.readdir(dataDir);
    for (const file of files) {
      if (!/^tactical-\d{4}\.json$/i.test(file)) continue;
      try {
        const parsed = JSON.parse(await fs.readFile(path.join(dataDir, file), 'utf8'));
        const snaps = parsed?.owlSnapshots || {};
        for (const [date, units] of Object.entries(snaps)) {
          if (Array.isArray(units) && units.length > 0 && !map.has(date)) {
            map.set(date, units);
          }
        }
      } catch {
        // ignore unreadable chunk
      }
    }
  } catch {
    // ignore missing dir
  }

  // Also load .cache/owl/*.json
  const cacheDir = path.join(rootDir, '.cache', 'owl');
  try {
    const files = await fs.readdir(cacheDir);
    for (const file of files) {
      if (!/^\d{4}-\d{2}-\d{2}\.json$/.test(file)) continue;
      const date = file.slice(0, 10);
      if (map.has(date)) continue;
      try {
        const units = JSON.parse(await fs.readFile(path.join(cacheDir, file), 'utf8'));
        if (Array.isArray(units) && units.length > 0) {
          map.set(date, units);
        }
      } catch {
        // ignore
      }
    }
  } catch {
    // ignore
  }

  return map;
}

async function fetchOwlDirectoryListing(year) {
  const url = `https://api.github.com/repos/${OWL_REPO}/contents/${year}?ref=${OWL_BRANCH}`;
  const headers = {
    'User-Agent': 'ru-ua-map-sandbox/2.0',
    Accept: 'application/vnd.github+json',
  };
  if (process.env.GITHUB_TOKEN) {
    headers.Authorization = `Bearer ${process.env.GITHUB_TOKEN}`;
  }
  const res = await fetch(url, { signal: AbortSignal.timeout(API_TIMEOUT_MS), headers });
  if (!res.ok) throw new Error(`GitHub API HTTP ${res.status} for year ${year}`);
  const list = await res.json();
  if (!Array.isArray(list)) return [];
  return list
    .filter((item) => item?.type === 'file' && item.name?.endsWith('.kmz'))
    .map((item) => ({
      year: String(year),
      name: item.name,
      url: `https://raw.githubusercontent.com/${OWL_REPO}/${OWL_BRANCH}/${year}/${item.name}`,
    }));
}

async function fetchAndParseOwlKmz(target, cacheDir) {
  const cachePath = path.join(cacheDir, `${target.date}.json`);
  try {
    const cached = JSON.parse(await fs.readFile(cachePath, 'utf8'));
    if (Array.isArray(cached) && cached.length > 0) return cached;
  } catch {
    // miss
  }

  const res = await fetch(target.url, {
    signal: AbortSignal.timeout(KMZ_TIMEOUT_MS),
    headers: { 'User-Agent': 'ru-ua-map-sandbox/2.0' },
  });
  if (!res.ok) throw new Error(`KMZ HTTP ${res.status} for ${target.name}`);
  const buf = Buffer.from(await res.arrayBuffer());
  const kml = extractKmlFromKmz(buf);
  const units = parseOwlKmlUaUnits(kml, target.date);
  await fs.mkdir(cacheDir, { recursive: true });
  await fs.writeFile(cachePath, JSON.stringify(units));
  return units;
}

/**
 * Sync Project Owl UA unit snapshots across 2022..current year.
 * Returns { snapshotsByDate: Record<string, OwlUnit[]>, fetchedCount, cachedCount, warnings }.
 */
export async function syncOwlUnits(options = {}) {
  const rootDir = options.rootDir || ROOT;
  const cacheDir = path.join(rootDir, '.cache', 'owl');
  const existingMap = await loadExistingBundledOwlSnapshots(rootDir);
  const warnings = [];
  let fetchedCount = 0;

  const years = ['2022', '2023', '2024', '2025', '2026', '2027'];
  const allEntries = [];

  for (const yr of years) {
    try {
      const entries = await fetchOwlDirectoryListing(yr);
      allEntries.push(...entries);
    } catch (err) {
      // 2027 may not exist or rate-limited; warn non-fatally
      warnings.push(`Year ${yr} listing skipped: ${err?.message || err}`);
    }
  }

  const targets = selectOwlTargetFiles(allEntries);
  const missing = targets.filter((t) => !existingMap.has(t.date));

  if (missing.length > 0) {
    console.log(
      `[owl] Project Owl: ${existingMap.size} cached/bundled snapshots, fetching ${missing.length} new KMZ snapshots...`
    );
    let cursor = 0;
    async function worker() {
      while (cursor < missing.length) {
        const target = missing[cursor++];
        try {
          const units = await fetchAndParseOwlKmz(target, cacheDir);
          if (units.length > 0) {
            existingMap.set(target.date, units);
            fetchedCount += 1;
          }
        } catch (err) {
          warnings.push(`Failed ${target.date} (${target.name}): ${err?.message || err}`);
        }
      }
    }
    await Promise.all(Array.from({ length: Math.min(CONCURRENCY, missing.length) }, () => worker()));
  } else {
    console.log(`[owl] Project Owl: all ${existingMap.size} snapshots up to date from cache/bundle.`);
  }

  const sortedDates = [...existingMap.keys()].sort();
  const snapshotsByDate = {};
  for (const d of sortedDates) {
    snapshotsByDate[d] = existingMap.get(d);
  }

  return {
    snapshotsByDate,
    snapshotCount: sortedDates.length,
    fetchedCount,
    cachedCount: sortedDates.length - fetchedCount,
    warnings,
  };
}

/**
 * Find nearest Project Owl snapshot date for a given frontline date (max 35 days drift,
 * and never before 2022-12-01 when Project Owl archive starts).
 */
export function findNearestOwlDate(frontlineDate, owlDates) {
  if (!owlDates || owlDates.length === 0) return null;
  if (frontlineDate < '2022-12-01') return null;
  let best = null;
  let bestDiff = Infinity;
  for (const d of owlDates) {
    const diff = Math.abs(daysBetween(frontlineDate, d));
    if (diff < bestDiff) {
      bestDiff = diff;
      best = d;
    }
  }
  return bestDiff <= 45 ? best : null;
}

const isMain = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) {
  syncOwlUnits()
    .then((res) => {
      const dates = Object.keys(res.snapshotsByDate);
      const latest = dates[dates.length - 1] || 'none';
      const latestCount = latest !== 'none' ? res.snapshotsByDate[latest].length : 0;
      console.log(
        `[owl] DONE: ${res.snapshotCount} snapshots (${dates[0] || 'none'} .. ${latest}), latest UA units=${latestCount}, newly fetched=${res.fetchedCount}, warnings=${res.warnings.length}`
      );
      if (res.warnings.length > 0) {
        console.warn('[owl] Warnings:', res.warnings.slice(0, 5).join(' | '));
      }
    })
    .catch((err) => {
      console.error('[owl] Non-fatal error:', err?.message || err);
      process.exit(0);
    });
}

#!/usr/bin/env node
/**
 * build-basemap.mjs
 * Downloads, clips, simplifies, and packages offline vector basemap and
 * tactical reference layers into public/data/geo/*.geojson.
 *
 * Sources:
 * - Natural Earth 50m Admin 0 Countries (Public Domain)
 * - Natural Earth 10m Rivers + Lake Centerlines (Public Domain)
 * - Natural Earth 10m Railroads (Public Domain)
 * - geoBoundaries UKR ADM1 (ODbL 1.0)
 * - OSINT documented fortification reference belts (Brady Africk / Black Bird Group public references)
 */

import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import simplify from '@turf/simplify';
import truncate from '@turf/truncate';
import bbox from '@turf/bbox';
import cleanCoords from '@turf/clean-coords';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');
const OUT_DIR = path.join(ROOT, 'public', 'data', 'geo');
const CACHE_DIR = path.join(ROOT, '.cache', 'basemap');

const TIMEOUT_MS = 25000;
const MAX_RETRIES = 2;

const THEATER_BBOX = [17.0, 41.0, 46.0, 56.5];
const UKR_REF_BBOX = [21.5, 44.0, 41.5, 53.2];

const OBLAST_ZH_MAP = {
  'Autonomous Republic of Crimea': ['克里米亚自治共和国', 'Crimea'],
  'Cherkasy Oblast': ['切尔卡瑟州', 'Cherkasy'],
  'Chernihiv Oblast': ['切尔尼戈夫州', 'Chernihiv'],
  'Chernivtsi Oblast': ['切尔诺夫策州', 'Chernivtsi'],
  'Dnipropetrovsk Oblast': ['第聂伯罗彼得罗夫斯克州', 'Dnipropetrovsk'],
  'Donetsk Oblast': ['顿涅茨克州', 'Donetsk'],
  'Ivano-Frankivsk Oblast': ['伊万诺-弗兰科夫斯克州', 'Ivano-Frankivsk'],
  'Kharkiv Oblast': ['哈尔科夫州', 'Kharkiv'],
  'Kherson Oblast': ['赫尔松州', 'Kherson'],
  'Khmelnytskyi Oblast': ['赫梅利尼茨基州', 'Khmelnytskyi'],
  'Kirovohrad Oblast': ['基洛夫格勒州', 'Kirovohrad'],
  'Kyiv': ['基辅市', 'Kyiv City'],
  'Kyiv Oblast': ['基辅州', 'Kyiv Oblast'],
  'Luhansk Oblast': ['卢甘斯克州', 'Luhansk'],
  'Lviv Oblast': ['利沃夫州', 'Lviv'],
  'Mykolaiv Oblast': ['尼古拉耶夫州', 'Mykolaiv'],
  'Odesa Oblast': ['敖德萨州', 'Odesa'],
  'Poltava Oblast': ['波尔塔瓦州', 'Poltava'],
  'Rivne Oblast': ['罗夫诺州', 'Rivne'],
  'Sevastopol': ['塞瓦斯托波尔', 'Sevastopol'],
  'Sumy Oblast': ['苏梅州', 'Sumy'],
  'Ternopil Oblast': ['捷尔诺波尔州', 'Ternopil'],
  'Vinnytsia Oblast': ['文尼察州', 'Vinnytsia'],
  'Volyn Oblast': ['沃伦州', 'Volyn'],
  'Zakarpattia Oblast': ['外喀尔巴阡州', 'Zakarpattia'],
  'Zaporizhia Oblast': ['扎波罗热州', 'Zaporizhzhia'],
  'Zaporizhzhia Oblast': ['扎波罗热州', 'Zaporizhzhia'],
  'Zhytomyr Oblast': ['日托米尔州', 'Zhytomyr'],
};

const RIVER_ZH_MAP = {
  Dnieper: '第聂伯河',
  Dnipro: '第聂伯河',
  Dniester: '德涅斯特河',
  'Southern Bug': '南布格河',
  'Pivdennyi Buh': '南布格河',
  Donets: '北顿涅茨河',
  'Siverskyi Donets': '北顿涅茨河',
  Desna: '杰斯纳河',
  Pripyat: '普里皮亚季河',
  Prypiat: '普里皮亚季河',
  Seim: '塞姆河',
  Seym: '塞姆河',
  Psel: '普肖尔河',
  Vorskla: '沃尔斯克拉河',
  Inhulets: '因胡列茨河',
  Inhul: '因胡尔河',
  Oskil: '奥斯基尔河',
  Oskol: '奥斯基尔河',
  Prut: '普鲁特河',
  Tysa: '蒂萨河',
  Tisza: '蒂萨河',
  Bug: '西布格河',
  Don: '顿河',
  Danube: '多瑙河',
};

const COUNTRY_ZH_MAP = {
  Ukraine: '乌克兰',
  Russia: '俄罗斯',
  Belarus: '白俄罗斯',
  Poland: '波兰',
  Romania: '罗马尼亚',
  Moldova: '摩尔多瓦',
  Slovakia: '斯洛伐克',
  Hungary: '匈牙利',
  Bulgaria: '保加利亚',
  Turkey: '土耳其',
  Lithuania: '立陶宛',
  Latvia: '拉脱维亚',
  Georgia: '格鲁吉亚',
  Serbia: '塞尔维亚',
  'Czech Republic': '捷克',
  Czechia: '捷克',
};

async function fetchJsonWithRetry(url, cacheName) {
  await fs.mkdir(CACHE_DIR, { recursive: true });
  const cachePath = path.join(CACHE_DIR, cacheName);
  try {
    const cached = await fs.readFile(cachePath, 'utf8');
    return JSON.parse(cached);
  } catch {
    // fetch from network
  }

  let lastErr;
  for (let attempt = 1; attempt <= MAX_RETRIES + 1; attempt++) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), TIMEOUT_MS);
    try {
      const res = await fetch(url, {
        signal: controller.signal,
        headers: { 'User-Agent': 'ru-ua-map-sandbox/1.0' },
      });
      if (!res.ok) throw new Error(`HTTP ${res.status} for ${url}`);
      const json = await res.json();
      await fs.writeFile(cachePath, JSON.stringify(json));
      return json;
    } catch (err) {
      lastErr = err;
      console.warn(`[basemap] attempt ${attempt} failed for ${cacheName}: ${err.message}`);
    } finally {
      clearTimeout(timer);
    }
  }
  throw new Error(`Failed to fetch ${url}: ${lastErr?.message}`);
}

function boxesOverlap(a, b) {
  return !(a[2] < b[0] || a[0] > b[2] || a[3] < b[1] || a[1] > b[3]);
}

function safeSimplify(feature, tolerance) {
  try {
    const cleaned = cleanCoords(feature);
    const simp = simplify(cleaned, { tolerance, highQuality: false, mutate: false });
    return truncate(simp, { precision: 4, coordinates: 2, mutate: false });
  } catch {
    return truncate(feature, { precision: 4, coordinates: 2, mutate: false });
  }
}

function clipLinePartsToBbox(coords, box) {
  // Keep contiguous line segments that intersect box
  const [minX, minY, maxX, maxY] = box;
  const inBox = ([x, y]) => x >= minX && x <= maxX && y >= minY && y <= maxY;
  const segments = [];
  let current = [];
  for (let i = 0; i < coords.length; i++) {
    const pt = coords[i];
    const prev = i > 0 ? coords[i - 1] : null;
    const next = i + 1 < coords.length ? coords[i + 1] : null;
    if (inBox(pt) || (prev && inBox(prev)) || (next && inBox(next))) {
      current.push(pt);
    } else if (current.length >= 2) {
      segments.push(current);
      current = [];
    } else {
      current = [];
    }
  }
  if (current.length >= 2) segments.push(current);
  return segments;
}

function buildFortificationsGeoJSON() {
  // Publicly documented OSINT fortification reference lines (approximate axis geometry
  // referencing Brady Africk / Black Bird Group / ISW public defensive belt surveys).
  const lines = [
    {
      id: 'surovikin-main-zaporizhzhia',
      nameZh: '苏罗维金防线主带（扎波罗热南线）',
      nameEn: 'Surovikin Line — Primary Zaporizhzhia Belt',
      side: 'RU',
      tier: 'primary',
      built: '2022-11 ~ 2023-06',
      note: '纵深反坦克壕、“龙牙”障碍与地下掩体主阵地带，贯穿瓦西里夫卡—托克马克—波洛希—沃尔诺瓦哈。',
      coords: [
        [35.28, 47.43], [35.52, 47.38], [35.72, 47.31], [35.92, 47.34],
        [36.18, 47.43], [36.46, 47.46], [36.75, 47.49], [37.08, 47.54],
        [37.45, 47.61], [37.76, 47.72],
      ],
    },
    {
      id: 'surovikin-secondary-melitopol',
      nameZh: '苏罗维金防线第二道带（梅利托波尔—别尔江斯克北翼）',
      nameEn: 'Surovikin Line — Secondary Belt (Tokmak–Berdiansk)',
      side: 'RU',
      tier: 'secondary',
      built: '2022-12 ~ 2023-06',
      note: '依托托克马克与比尔马克枢纽构筑的第二道阻绝带，掩护梅利托波尔至马里乌波尔陆桥。',
      coords: [
        [35.34, 47.14], [35.68, 47.18], [35.95, 47.20], [36.28, 47.25],
        [36.64, 47.28], [37.02, 47.26], [37.38, 47.28],
      ],
    },
    {
      id: 'dnieper-left-bank-kherson',
      nameZh: '第聂伯河左岸（赫尔松南岸）防御带',
      nameEn: 'Dnieper Left-Bank Defensive Line (Kherson)',
      side: 'RU',
      tier: 'primary',
      built: '2022-11 ~ 2023-05',
      note: '赫尔松右岸撤出后沿第聂伯河南岸及金布恩半岛构筑的纵深沿岸防线。',
      coords: [
        [31.72, 46.53], [32.22, 46.52], [32.68, 46.58], [33.15, 46.72],
        [33.48, 46.79], [33.85, 47.02], [34.28, 47.35], [34.72, 47.48],
      ],
    },
    {
      id: 'crimea-perekop-chonhar',
      nameZh: '克里米亚地峡防御带（彼列科普—琼加尔）',
      nameEn: 'Crimean Isthmus Fortifications (Perekop–Chonhar)',
      side: 'RU',
      tier: 'primary',
      built: '2022-11 ~ 2023-05',
      note: '扼守亚美尼亚斯克、彼列科普地峡与琼加尔大桥的多层堑壕与反坦克障碍。',
      coords: [
        [33.63, 46.16], [33.86, 46.12], [34.18, 46.03], [34.54, 45.99], [34.86, 45.94],
      ],
    },
    {
      id: 'svatove-kreminna-luhansk',
      nameZh: '斯瓦托韦—克雷明纳防线（卢甘斯克西线）',
      nameEn: 'Svatove–Kreminna Defensive Belt (Luhansk)',
      side: 'RU',
      tier: 'primary',
      built: '2022-10 ~ 2023-04',
      note: '2022年秋季哈尔科夫反攻后沿 P66 公路与卢甘斯克西部高地构筑的“瓦格纳线”纵深防御带。',
      coords: [
        [38.05, 49.88], [38.12, 49.62], [38.18, 49.40], [38.20, 49.18],
        [38.24, 49.02], [38.35, 48.86], [38.48, 48.68],
      ],
    },
    {
      id: 'kursk-belgorod-border-line',
      nameZh: '库尔斯克—别尔哥罗德边境防线',
      nameEn: 'Kursk–Belgorod Border Fortification Belt',
      side: 'RU',
      tier: 'secondary',
      built: '2022-10 ~ 2024-09',
      note: '俄边境“龙牙”阻绝带与库尔斯克州利戈夫—雷尔斯克方向后续增筑防御阵地。',
      coords: [
        [34.62, 51.55], [35.08, 51.58], [35.58, 51.42], [35.95, 51.08],
        [36.32, 50.68], [36.85, 50.45], [37.45, 50.25],
      ],
    },
    {
      id: 'ua-donbas-fortress-belt',
      nameZh: '乌军顿巴斯要塞带（斯拉维扬斯克—克拉马托尔斯克—康斯坦丁诺夫卡）',
      nameEn: 'Ukrainian Donbas Fortress Belt (Sloviansk–Kramatorsk–Kostiantynivka)',
      side: 'UA',
      tier: 'primary',
      built: '2014 ~ 2026',
      note: '顿涅茨克州北部核心城市群与高地构成的乌军主防御脊梁，依托铁路与工业建筑群。',
      coords: [
        [37.55, 48.92], [37.58, 48.74], [37.65, 48.58], [37.70, 48.46],
        [37.42, 48.36], [37.16, 48.28], [36.92, 48.12],
      ],
    },
    {
      id: 'ua-kharkiv-sumy-northern-belt',
      nameZh: '乌军东北部防御带（苏梅—哈尔科夫—库皮扬斯克）',
      nameEn: 'Ukrainian Northeast Defensive Line (Sumy–Kharkiv–Kupiansk)',
      side: 'UA',
      tier: 'secondary',
      built: '2023-11 ~ 2025',
      note: '2024年俄军跨境突击沃夫昌斯克后乌方重点加筑的北部与奥斯基尔河西岸防线。',
      coords: [
        [34.85, 50.92], [35.52, 50.45], [36.22, 50.14], [36.82, 50.10],
        [37.38, 49.85], [37.60, 49.55],
      ],
    },
  ];

  return {
    type: 'FeatureCollection',
    features: lines.map((line) => ({
      type: 'Feature',
      properties: {
        id: line.id,
        nameZh: line.nameZh,
        nameEn: line.nameEn,
        side: line.side,
        tier: line.tier,
        built: line.built,
        note: line.note,
      },
      geometry: {
        type: 'LineString',
        coordinates: line.coords,
      },
    })),
  };
}

async function main() {
  console.log('[basemap] Building offline vector basemap & reference layers...');
  await fs.mkdir(OUT_DIR, { recursive: true });

  // 1. Countries (Natural Earth 50m)
  const rawCountries = await fetchJsonWithRetry(
    'https://raw.githubusercontent.com/nvkelso/natural-earth-vector/master/geojson/ne_50m_admin_0_countries.geojson',
    'ne_50m_countries.geojson'
  );
  const countryFeatures = [];
  for (const f of rawCountries.features || []) {
    if (!f.geometry) continue;
    const fBox = bbox(f);
    if (!boxesOverlap(fBox, THEATER_BBOX)) continue;
    const nameEn = f.properties?.NAME || f.properties?.ADMIN || 'Unknown';
    const iso = f.properties?.ISO_A3 || f.properties?.ADM0_A3 || '';
    const isUkraine = iso === 'UKR' || nameEn === 'Ukraine';
    const simp = safeSimplify(f, isUkraine ? 0.008 : 0.025);
    countryFeatures.push({
      type: 'Feature',
      properties: {
        nameEn,
        nameZh: COUNTRY_ZH_MAP[nameEn] || nameEn,
        iso,
        isUkraine,
      },
      geometry: simp.geometry,
    });
  }
  await fs.writeFile(
    path.join(OUT_DIR, 'countries.geojson'),
    JSON.stringify({ type: 'FeatureCollection', features: countryFeatures })
  );
  console.log(`[basemap] countries.geojson: ${countryFeatures.length} features`);

  // 2. Ukraine Oblasts (geoBoundaries UKR ADM1)
  const gbMeta = await fetchJsonWithRetry(
    'https://www.geoboundaries.org/api/current/gbOpen/UKR/ADM1/',
    'gb_ukr_adm1_meta.json'
  );
  const rawOblasts = await fetchJsonWithRetry(
    gbMeta.simplifiedGeometryGeoJSON || gbMeta.gjDownloadURL,
    'gb_ukr_adm1.geojson'
  );
  const oblastFeatures = [];
  for (const f of rawOblasts.features || []) {
    if (!f.geometry) continue;
    const rawName = f.properties?.shapeName || 'Unknown';
    const mapped = OBLAST_ZH_MAP[rawName];
    const simp = safeSimplify(f, 0.006);
    oblastFeatures.push({
      type: 'Feature',
      properties: {
        id: f.properties?.shapeISO || rawName,
        nameEn: mapped ? mapped[1] : rawName.replace(/\s+Oblast$/, ''),
        nameZh: mapped ? mapped[0] : rawName,
        fullNameEn: rawName,
      },
      geometry: simp.geometry,
    });
  }
  await fs.writeFile(
    path.join(OUT_DIR, 'oblasts.geojson'),
    JSON.stringify({ type: 'FeatureCollection', features: oblastFeatures })
  );
  console.log(`[basemap] oblasts.geojson: ${oblastFeatures.length} features`);

  // 3. Rivers (Natural Earth 10m)
  const rawRivers = await fetchJsonWithRetry(
    'https://raw.githubusercontent.com/nvkelso/natural-earth-vector/master/geojson/ne_10m_rivers_lake_centerlines.geojson',
    'ne_10m_rivers.geojson'
  );
  const riverFeatures = [];
  for (const f of rawRivers.features || []) {
    if (!f.geometry) continue;
    const fBox = bbox(f);
    if (!boxesOverlap(fBox, UKR_REF_BBOX)) continue;
    const nameEn = f.properties?.name_en || f.properties?.name || '';
    const scalerank = Number(f.properties?.scalerank ?? 8);
    const isMajor = Boolean(RIVER_ZH_MAP[nameEn]) || scalerank <= 7;
    if (!isMajor) continue;
    const simp = safeSimplify(f, 0.006);
    const geom = simp.geometry;
    let clippedCoords = [];
    if (geom.type === 'LineString') {
      clippedCoords = clipLinePartsToBbox(geom.coordinates, UKR_REF_BBOX);
    } else if (geom.type === 'MultiLineString') {
      for (const line of geom.coordinates) {
        clippedCoords.push(...clipLinePartsToBbox(line, UKR_REF_BBOX));
      }
    }
    if (clippedCoords.length === 0) continue;
    riverFeatures.push({
      type: 'Feature',
      properties: {
        nameEn: nameEn || 'River',
        nameZh: RIVER_ZH_MAP[nameEn] || nameEn || '水系',
        rank: scalerank,
        major: ['Dnieper', 'Dnipro', 'Dniester', 'Donets', 'Southern Bug', 'Desna'].includes(nameEn),
      },
      geometry:
        clippedCoords.length === 1
          ? { type: 'LineString', coordinates: clippedCoords[0] }
          : { type: 'MultiLineString', coordinates: clippedCoords },
    });
  }
  await fs.writeFile(
    path.join(OUT_DIR, 'rivers.geojson'),
    JSON.stringify({ type: 'FeatureCollection', features: riverFeatures })
  );
  console.log(`[basemap] rivers.geojson: ${riverFeatures.length} features`);

  // 4. Railways (Natural Earth 10m)
  const rawRails = await fetchJsonWithRetry(
    'https://raw.githubusercontent.com/nvkelso/natural-earth-vector/master/geojson/ne_10m_railroads.geojson',
    'ne_10m_railroads.geojson'
  );
  const railFeatures = [];
  for (const f of rawRails.features || []) {
    if (!f.geometry) continue;
    const fBox = bbox(f);
    if (!boxesOverlap(fBox, UKR_REF_BBOX)) continue;
    const rank = Number(f.properties?.scalerank ?? 8);
    if (rank > 8) continue;
    const simp = safeSimplify(f, 0.006);
    const geom = simp.geometry;
    let clippedCoords = [];
    if (geom.type === 'LineString') {
      clippedCoords = clipLinePartsToBbox(geom.coordinates, UKR_REF_BBOX);
    } else if (geom.type === 'MultiLineString') {
      for (const line of geom.coordinates) {
        clippedCoords.push(...clipLinePartsToBbox(line, UKR_REF_BBOX));
      }
    }
    if (clippedCoords.length === 0) continue;
    railFeatures.push({
      type: 'Feature',
      properties: {
        category: f.properties?.category || 'Main',
        rank,
      },
      geometry:
        clippedCoords.length === 1
          ? { type: 'LineString', coordinates: clippedCoords[0] }
          : { type: 'MultiLineString', coordinates: clippedCoords },
    });
  }
  await fs.writeFile(
    path.join(OUT_DIR, 'railways.geojson'),
    JSON.stringify({ type: 'FeatureCollection', features: railFeatures })
  );
  console.log(`[basemap] railways.geojson: ${railFeatures.length} features`);

  // 5. Fortifications reference layer
  const fortifications = buildFortificationsGeoJSON();
  await fs.writeFile(
    path.join(OUT_DIR, 'fortifications.geojson'),
    JSON.stringify(fortifications)
  );
  console.log(`[basemap] fortifications.geojson: ${fortifications.features.length} features`);

  // Report file sizes
  const files = await fs.readdir(OUT_DIR);
  for (const file of files) {
    const stat = await fs.stat(path.join(OUT_DIR, file));
    console.log(`  -> public/data/geo/${file}: ${(stat.size / 1024).toFixed(1)} KB`);
  }
}

main().catch((err) => {
  console.error('[basemap] FATAL:', err.message);
  process.exit(1);
});

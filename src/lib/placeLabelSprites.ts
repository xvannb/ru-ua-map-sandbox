import type maplibregl from 'maplibre-gl';
import type { PlaceItem } from '../types';

export interface WaterLabelDef {
  id: string;
  nameZh: string;
  nameEn: string;
  coords: [number, number];
  kind: 'sea' | 'river';
}

export const WATER_LABELS: WaterLabelDef[] = [
  { id: 'sea-black', nameZh: '黑海', nameEn: 'Black Sea', coords: [31.9, 44.75], kind: 'sea' },
  { id: 'sea-azov', nameZh: '亚速海', nameEn: 'Sea of Azov', coords: [36.4, 46.02], kind: 'sea' },
  { id: 'riv-dnieper', nameZh: '第聂伯河', nameEn: 'Dnieper', coords: [32.35, 49.42], kind: 'river' },
  { id: 'riv-donets', nameZh: '北顿涅茨河', nameEn: 'S. Donets', coords: [37.92, 48.92], kind: 'river' },
  { id: 'riv-dniester', nameZh: '德涅斯特河', nameEn: 'Dniester', coords: [27.9, 48.45], kind: 'river' },
];

function renderTextBadgeImageData(
  textZh: string,
  textEn: string | null,
  options: {
    fontSize: number;
    fontWeight: string;
    fillStyle: string;
    subFillStyle?: string;
    haloStyle: string;
    italic?: boolean;
  }
): ImageData {
  const scale = 2; // HiDPI pixelRatio = 2
  const canvas = document.createElement('canvas');
  const ctx = canvas.getContext('2d')!;

  const mainFont = `${options.italic ? 'italic ' : ''}${options.fontWeight} ${options.fontSize * scale}px "Microsoft YaHei UI", "PingFang SC", "Noto Sans SC", "Inter", sans-serif`;
  const subFont = `${options.italic ? 'italic ' : ''}500 ${Math.round(options.fontSize * 0.78 * scale)}px "Inter", "Segoe UI", sans-serif`;

  ctx.font = mainFont;
  const mainW = Math.ceil(ctx.measureText(textZh).width);
  let subW = 0;
  if (textEn) {
    ctx.font = subFont;
    subW = Math.ceil(ctx.measureText(textEn).width);
  }

  const padX = 10 * scale;
  const padY = 4 * scale;
  const lineGap = textEn ? 2 * scale : 0;
  const mainH = Math.ceil(options.fontSize * 1.25 * scale);
  const subH = textEn ? Math.ceil(options.fontSize * 0.92 * scale) : 0;

  canvas.width = Math.max(16, Math.max(mainW, subW) + padX * 2);
  canvas.height = Math.max(16, mainH + subH + lineGap + padY * 2);

  ctx.textAlign = 'center';
  ctx.textBaseline = 'top';
  ctx.lineJoin = 'round';

  const cx = canvas.width / 2;

  ctx.font = mainFont;
  ctx.lineWidth = 4.2 * scale;
  ctx.strokeStyle = options.haloStyle;
  ctx.strokeText(textZh, cx, padY);
  ctx.fillStyle = options.fillStyle;
  ctx.fillText(textZh, cx, padY);

  if (textEn) {
    const sy = padY + mainH + lineGap;
    ctx.font = subFont;
    ctx.lineWidth = 3.4 * scale;
    ctx.strokeStyle = options.haloStyle;
    ctx.strokeText(textEn, cx, sy);
    ctx.fillStyle = options.subFillStyle || options.fillStyle;
    ctx.fillText(textEn, cx, sy);
  }

  return ctx.getImageData(0, 0, canvas.width, canvas.height);
}

function renderClusterBadgeImageData(label: string, fillHex: string, strokeHex: string): ImageData {
  const size = 64;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  ctx.clearRect(0, 0, size, size);

  // Soft outer halo ring
  ctx.beginPath();
  ctx.arc(32, 32, 27, 0, Math.PI * 2);
  ctx.fillStyle = 'rgba(248, 249, 250, 0.92)';
  ctx.fill();

  // Core badge circle
  ctx.beginPath();
  ctx.arc(32, 32, 22, 0, Math.PI * 2);
  ctx.fillStyle = fillHex;
  ctx.fill();
  ctx.lineWidth = 2.5;
  ctx.strokeStyle = strokeHex;
  ctx.stroke();

  // Crisp tabular count text
  ctx.font = '700 20px "JetBrains Mono", "Inter", "Segoe UI", sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = '#f8f9fa';
  ctx.fillText(label, 32, 33);

  return ctx.getImageData(0, 0, size, size);
}

/**
 * Registers HiDPI Canvas ImageData sprites for all 66 bilingual place labels,
 * 5 strategic water labels, and RU/UA low-zoom aggregate force cluster badges.
 * Zero remote glyph PBF dependency -> works 100% identically offline and online
 * with full WebGL GPU collision avoidance.
 */
export function registerPlaceAndClusterSprites(
  map: maplibregl.Map,
  places: PlaceItem[],
  isDarkSurface = false
): void {
  const halo = isDarkSurface ? 'rgba(18, 24, 34, 0.92)' : 'rgba(248, 249, 250, 0.95)';
  const mainColor = isDarkSurface ? '#f4f6f8' : '#1b2430';
  const subColor = isDarkSurface ? '#cbd5e1' : '#4a5668';
  const frontColor = isDarkSurface ? '#fca5a5' : '#8f1d1d';
  const seaColor = isDarkSurface ? '#bfdbfe' : '#355c7d';
  const riverColor = isDarkSurface ? '#93c5fd' : '#26619c';

  for (const p of places) {
    const imgId = `place-lbl-${p.id}`;
    const isFront = p.tier === 3 && p.kind === 'frontline';
    const fontSize = p.tier === 1 ? 12.5 : p.tier === 2 ? 11.5 : 10.5;
    const fontWeight = p.tier === 1 ? '700' : '600';
    const img = renderTextBadgeImageData(p.nameZh, p.tier <= 2 ? p.nameEn : null, {
      fontSize,
      fontWeight,
      fillStyle: isFront ? frontColor : mainColor,
      subFillStyle: subColor,
      haloStyle: halo,
    });
    if (map.hasImage(imgId)) {
      map.updateImage(imgId, img);
    } else {
      map.addImage(imgId, img, { pixelRatio: 2 });
    }
  }

  for (const w of WATER_LABELS) {
    const imgId = `water-lbl-${w.id}`;
    const img = renderTextBadgeImageData(w.nameZh, w.nameEn, {
      fontSize: w.kind === 'sea' ? 12.5 : 11,
      fontWeight: '600',
      fillStyle: w.kind === 'sea' ? seaColor : riverColor,
      subFillStyle: w.kind === 'sea' ? seaColor : riverColor,
      haloStyle: halo,
      italic: true,
    });
    if (map.hasImage(imgId)) {
      map.updateImage(imgId, img);
    } else {
      map.addImage(imgId, img, { pixelRatio: 2 });
    }
  }

  // Register tiered cluster count badges (RU crimson & UA cobalt)
  const clusterBuckets: Array<[string, string]> = [
    ['b1', '2+'],
    ['b2', '5+'],
    ['b3', '10+'],
    ['b4', '25+'],
    ['b5', '50+'],
  ];
  for (const [suffix, label] of clusterBuckets) {
    const ruId = `cluster-ru-${suffix}`;
    if (!map.hasImage(ruId)) {
      map.addImage(ruId, renderClusterBadgeImageData(label, '#b91c1c', '#7f1d1d'), { pixelRatio: 2 });
    }
    const uaId = `cluster-ua-${suffix}`;
    if (!map.hasImage(uaId)) {
      map.addImage(uaId, renderClusterBadgeImageData(label, '#1e5fa8', '#123e72'), { pixelRatio: 2 });
    }
  }
}

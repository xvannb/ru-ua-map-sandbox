import ms from 'milsymbol';
import type maplibregl from 'maplibre-gl';
import type { TacticalUnit } from '../types';

export type MilIconId =
  | 'ms-ru-hq-army'
  | 'ms-ru-hq-corps'
  | 'ms-ru-div'
  | 'ms-ru-bde'
  | 'ms-ru-reg'
  | 'ms-ru-bn'
  | 'ms-ru-airfield'
  | 'ms-ua-hq'
  | 'ms-ua-div'
  | 'ms-ua-bde'
  | 'ms-ua-reg'
  | 'ms-ua-bn'
  | 'dsm-attack-arrow'
  | 'campaign-anchor';

/**
 * Resolve the NATO APP-6 GPU sprite image ID for a given tactical unit.
 */
export function getUnitMilIconId(unit: Pick<TacticalUnit, 'side' | 'kind' | 'echelon'>): MilIconId {
  if (unit.side === 'UA') {
    if (unit.kind === 'hq' || unit.echelon === 'army' || unit.echelon === 'corps') return 'ms-ua-hq';
    if (unit.echelon === 'division') return 'ms-ua-div';
    if (unit.echelon === 'brigade') return 'ms-ua-bde';
    if (unit.echelon === 'regiment') return 'ms-ua-reg';
    return 'ms-ua-bn';
  }
  if (unit.kind === 'airport' || unit.echelon === 'airfield') return 'ms-ru-airfield';
  if (unit.kind === 'hq' || unit.echelon === 'army') return 'ms-ru-hq-army';
  if (unit.echelon === 'corps') return 'ms-ru-hq-corps';
  if (unit.echelon === 'division') return 'ms-ru-div';
  if (unit.echelon === 'brigade') return 'ms-ru-bde';
  if (unit.echelon === 'regiment') return 'ms-ru-reg';
  return 'ms-ru-bn';
}

/**
 * Determine minimum zoom level for tiered GPU visibility so z5-7 stays uncluttered
 * while zooming into z7.5-9.5 reveals divisions/brigades and z9.5+ reveals regiments/airfields.
 */
export function getUnitTierRank(unit: Pick<TacticalUnit, 'kind' | 'echelon'>): 1 | 2 | 3 {
  if (unit.kind === 'hq' || unit.echelon === 'army' || unit.echelon === 'corps') return 1;
  if (unit.echelon === 'division' || unit.echelon === 'brigade') return 2;
  return 3;
}

function renderMilSymbolToImageData(sidc: string, size = 34, extraOpts: Record<string, unknown> = {}): ImageData | null {
  try {
    const symbol = new ms.Symbol(sidc, {
      size,
      outlineWidth: 3,
      outlineColor: 'rgba(248, 249, 250, 0.94)',
      strokeWidth: 4.5,
      ...extraOpts,
    });
    const canvas = symbol.asCanvas(2); // pixelRatio = 2 for crisp HiDPI rendering
    const ctx = canvas.getContext('2d');
    if (!ctx || canvas.width === 0 || canvas.height === 0) return null;
    return ctx.getImageData(0, 0, canvas.width, canvas.height);
  } catch {
    return null;
  }
}

function createAirfieldImageData(): ImageData {
  const size = 56;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  ctx.clearRect(0, 0, size, size);

  // Outer crisp halo circle
  ctx.beginPath();
  ctx.arc(28, 28, 22, 0, Math.PI * 2);
  ctx.fillStyle = '#f8f9fa';
  ctx.fill();
  ctx.lineWidth = 3;
  ctx.strokeStyle = '#7c1d24';
  ctx.stroke();

  // Inner subtle crimson ring
  ctx.beginPath();
  ctx.arc(28, 28, 17, 0, Math.PI * 2);
  ctx.fillStyle = '#fbe9e9';
  ctx.fill();

  // Clean fighter silhouette pointing north
  ctx.fillStyle = '#8f1d24';
  ctx.beginPath();
  ctx.moveTo(28, 11);
  ctx.lineTo(31, 21);
  ctx.lineTo(42, 29);
  ctx.lineTo(42, 33);
  ctx.lineTo(31, 29);
  ctx.lineTo(31, 38);
  ctx.lineTo(35, 42);
  ctx.lineTo(35, 44);
  ctx.lineTo(28, 41);
  ctx.lineTo(21, 44);
  ctx.lineTo(21, 42);
  ctx.lineTo(25, 38);
  ctx.lineTo(25, 29);
  ctx.lineTo(14, 33);
  ctx.lineTo(14, 29);
  ctx.lineTo(25, 21);
  ctx.closePath();
  ctx.fill();

  return ctx.getImageData(0, 0, size, size);
}

function createAttackArrowImageData(): ImageData {
  // Crisp directional crimson offensive arrow pointing North (0°), rotated by GPU icon-rotate
  const w = 52;
  const h = 68;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d')!;
  ctx.clearRect(0, 0, w, h);

  ctx.beginPath();
  ctx.moveTo(26, 6);    // tip
  ctx.lineTo(45, 31);   // right wing
  ctx.lineTo(33, 29);   // right notch
  ctx.lineTo(33, 60);   // right shaft base
  ctx.lineTo(19, 60);   // left shaft base
  ctx.lineTo(19, 29);   // left notch
  ctx.lineTo(7, 31);    // left wing
  ctx.closePath();

  ctx.lineJoin = 'round';
  ctx.lineWidth = 6;
  ctx.strokeStyle = 'rgba(250, 250, 248, 0.94)';
  ctx.stroke();

  ctx.fillStyle = '#b91c1c';
  ctx.fill();

  ctx.lineWidth = 1.6;
  ctx.strokeStyle = '#6b0f0f';
  ctx.stroke();

  return ctx.getImageData(0, 0, w, h);
}

function createCampaignAnchorImageData(): ImageData {
  const size = 56;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  ctx.clearRect(0, 0, size, size);

  // Outer ring
  ctx.beginPath();
  ctx.arc(28, 28, 20, 0, Math.PI * 2);
  ctx.fillStyle = 'rgba(30, 95, 168, 0.16)';
  ctx.fill();

  // Solid diamond editorial anchor
  ctx.beginPath();
  ctx.moveTo(28, 9);
  ctx.lineTo(47, 28);
  ctx.lineTo(28, 47);
  ctx.lineTo(9, 28);
  ctx.closePath();
  ctx.fillStyle = '#1e5fa8';
  ctx.fill();
  ctx.lineWidth = 3.5;
  ctx.strokeStyle = '#f8f9fa';
  ctx.stroke();

  ctx.beginPath();
  ctx.arc(28, 28, 5, 0, Math.PI * 2);
  ctx.fillStyle = '#f8f9fa';
  ctx.fill();

  return ctx.getImageData(0, 0, size, size);
}

/**
 * Register all NATO APP-6 milsymbol sprites, GPU directional attack arrows,
 * and campaign anchor icons into a MapLibre instance.
 */
export function registerTacticalSprites(map: maplibregl.Map): void {
  // APP-6B/2525C 15-char SIDC codes for clean standard NATO symbols
  const milDefs: Array<{ id: MilIconId; sidc: string; size: number; opts?: Record<string, unknown> }> = [
    // Hostile (Russian) symbols
    { id: 'ms-ru-hq-army', sidc: 'SHGPUCA----K---', size: 30, opts: { colorMode: 'Light' } },
    { id: 'ms-ru-hq-corps', sidc: 'SHGPUCA----J---', size: 28, opts: { colorMode: 'Light' } },
    { id: 'ms-ru-div', sidc: 'SHGPUCI----I---', size: 24, opts: { colorMode: 'Light' } },
    { id: 'ms-ru-bde', sidc: 'SHGPUCIZ---H---', size: 22, opts: { colorMode: 'Light' } },
    { id: 'ms-ru-reg', sidc: 'SHGPUCI----G---', size: 20, opts: { colorMode: 'Light' } },
    { id: 'ms-ru-bn', sidc: 'SHGPUCI----F---', size: 18, opts: { colorMode: 'Light' } },
    // Friendly (Ukrainian) symbols
    { id: 'ms-ua-hq', sidc: 'SFGPUCA----J---', size: 28, opts: { colorMode: 'Light' } },
    { id: 'ms-ua-div', sidc: 'SFGPUCI----I---', size: 24, opts: { colorMode: 'Light' } },
    { id: 'ms-ua-bde', sidc: 'SFGPUCIZ---H---', size: 22, opts: { colorMode: 'Light' } },
    { id: 'ms-ua-reg', sidc: 'SFGPUCI----G---', size: 20, opts: { colorMode: 'Light' } },
    { id: 'ms-ua-bn', sidc: 'SFGPUCI----F---', size: 18, opts: { colorMode: 'Light' } },
  ];

  for (const def of milDefs) {
    if (map.hasImage(def.id)) continue;
    const img = renderMilSymbolToImageData(def.sidc, def.size, def.opts);
    if (img) {
      map.addImage(def.id, img, { pixelRatio: 2 });
    }
  }

  if (!map.hasImage('ms-ru-airfield')) {
    map.addImage('ms-ru-airfield', createAirfieldImageData(), { pixelRatio: 2 });
  }
  if (!map.hasImage('dsm-attack-arrow')) {
    map.addImage('dsm-attack-arrow', createAttackArrowImageData(), { pixelRatio: 2 });
  }
  if (!map.hasImage('campaign-anchor')) {
    map.addImage('campaign-anchor', createCampaignAnchorImageData(), { pixelRatio: 2 });
  }
}

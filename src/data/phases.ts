import type { WarPhase } from '../types';

export const WAR_PHASES: WarPhase[] = [
  {
    id: 'kyiv-blitz',
    labelZh: '基辅北线闪击与撤离',
    shortZh: '基辅北线',
    labelEn: 'Northern Offensive & Withdrawal',
    startDate: '2022-02-24',
    endDate: '2022-04-06',
    jumpDate: '2022-03-17',
    center: [31.5, 49.4],
    zoom: 5.5,
    summaryZh: '俄军多路突袭基辅、切尔尼戈夫、苏梅、哈尔科夫与南部走廊，3月底从北线全面撤军转入乌东。',
  },
  {
    id: 'mariupol-donbas',
    labelZh: '马里乌波尔与顿巴斯攻势',
    shortZh: '顿巴斯',
    labelEn: 'Mariupol & Donbas Offensive',
    startDate: '2022-04-07',
    endDate: '2022-08-31',
    jumpDate: '2022-05-20',
    center: [37.0, 48.1],
    zoom: 6.0,
    summaryZh: '俄军攻克马里乌波尔亚速钢铁厂打通克里米亚陆桥，并夺取北顿涅茨克与利西昌斯克。',
  },
  {
    id: 'kharkiv-kherson',
    labelZh: '哈尔科夫与赫尔松反攻',
    shortZh: '秋反攻',
    labelEn: 'Kharkiv & Kherson Counteroffensives',
    startDate: '2022-09-01',
    endDate: '2022-11-30',
    jumpDate: '2022-11-11',
    center: [34.8, 48.1],
    zoom: 5.8,
    summaryZh: '乌军发动闪电反攻收复伊久姆、库皮扬斯克与利曼，随后迫使俄军撤出第聂伯河右岸赫尔松市。',
  },
  {
    id: 'bakhmut-summer23',
    labelZh: '巴赫穆特与2023夏季反攻',
    shortZh: '23夏反攻',
    labelEn: 'Bakhmut & 2023 Summer Counteroffensive',
    startDate: '2022-12-01',
    endDate: '2023-11-30',
    jumpDate: '2023-08-28',
    center: [36.2, 47.95],
    zoom: 6.1,
    summaryZh: '巴赫穆特历经九个月血战易手；卡霍夫卡水坝溃决后，乌军在扎波罗热苏罗维金防线前遭遇纵深阻滞。',
  },
  {
    id: 'avdiivka-donbas24',
    labelZh: '阿夫迪夫卡与波克罗夫斯克推进',
    shortZh: '阿夫迪夫卡',
    labelEn: 'Avdiivka & Pokrovsk Sector Advance',
    startDate: '2023-12-01',
    endDate: '2024-08-05',
    jumpDate: '2024-02-17',
    center: [37.35, 48.35],
    zoom: 6.4,
    summaryZh: '俄军攻占长期要塞阿夫迪夫卡并沿奥切列季涅走廊西进波克罗夫斯克方向，同时在哈尔科夫北部沃夫昌斯克开辟牵制轴线。',
  },
  {
    id: 'kursk-offensive',
    labelZh: '2024.8 库尔斯克跨境攻势',
    shortZh: '库尔斯克',
    labelEn: 'August 2024 Kursk Cross-Border Offensive',
    startDate: '2024-08-06',
    endDate: '2025-03-20',
    jumpDate: '2024-08-25',
    center: [35.8, 49.7],
    zoom: 5.8,
    summaryZh: '乌军跨境突击俄库尔斯克州苏贾建立突出部，俄军同时在顿涅茨克南部攻占武赫莱达尔、库拉霍沃并于2025年3月反推苏贾。',
  },
  {
    id: 'donbas-attrition25',
    labelZh: '2025–2026 全线消耗与顿巴斯推进',
    shortZh: '25-26消耗',
    labelEn: '2025–2026 Full-Front Attrition & Donbas Advance',
    startDate: '2025-03-21',
    endDate: '2026-12-31',
    jumpDate: '2025-11-15',
    center: [35.6, 48.45],
    zoom: 5.7,
    summaryZh: '全线转入无人机与滑翔炸弹主导的高强度消耗拉锯，俄军重点向波克罗夫斯克—米尔诺赫拉德、恰索夫亚尔及顿涅茨克西翼施压。',
  },
];

export function getPhaseForDate(date: string): WarPhase {
  for (const phase of WAR_PHASES) {
    if (date >= phase.startDate && date <= phase.endDate) {
      return phase;
    }
  }
  return WAR_PHASES[WAR_PHASES.length - 1];
}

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
    center: [31.3, 49.4],
    zoom: 5.5,
    summaryZh: '俄军多路突袭基辅、切尔尼戈夫、苏梅、哈尔科夫与南部走廊，3月底从北线全面撤军转入乌东。',
  },
  {
    id: 'mariupol-donbas',
    labelZh: '马里乌波尔与顿巴斯攻势',
    shortZh: '顿巴斯攻势',
    labelEn: 'Mariupol & Donbas Offensive',
    startDate: '2022-04-07',
    endDate: '2022-08-31',
    jumpDate: '2022-05-20',
    center: [37.4, 48.1],
    zoom: 6.2,
    summaryZh: '俄军攻克马里乌波尔亚速钢铁厂打通克里米亚陆桥，并夺取北顿涅茨克与利西昌斯克。',
  },
  {
    id: 'kharkiv-kherson',
    labelZh: '哈尔科夫与赫尔松反攻',
    shortZh: '秋冬季反攻',
    labelEn: 'Kharkiv & Kherson Counteroffensives',
    startDate: '2022-09-01',
    endDate: '2022-11-30',
    jumpDate: '2022-11-11',
    center: [34.9, 48.1],
    zoom: 5.8,
    summaryZh: '乌军发动闪电反攻收复伊久姆、库皮扬斯克与利曼，随后迫使俄军撤出第聂伯河右岸赫尔松市。',
  },
  {
    id: 'bakhmut-summer23',
    labelZh: '巴赫穆特与2023夏季反攻',
    shortZh: '巴赫穆特/23夏',
    labelEn: 'Bakhmut & 2023 Summer Counteroffensive',
    startDate: '2022-12-01',
    endDate: '2023-11-30',
    jumpDate: '2023-08-28',
    center: [36.4, 47.9],
    zoom: 6.3,
    summaryZh: '巴赫穆特历经九个月血战易手；卡霍夫卡水坝溃决后，乌军在扎波罗热苏罗维金防线前遭遇纵深阻滞。',
  },
  {
    id: 'avdiivka-donbas24',
    labelZh: '阿夫迪夫卡与顿巴斯推进',
    shortZh: '阿夫迪夫卡',
    labelEn: 'Avdiivka & Donbas Attrition',
    startDate: '2023-12-01',
    endDate: '2024-08-05',
    jumpDate: '2024-02-17',
    center: [37.45, 48.25],
    zoom: 6.7,
    summaryZh: '俄军攻占长期要塞阿夫迪夫卡并沿奥切列季涅走廊西进，同时在哈尔科夫北部沃夫昌斯克开辟牵制轴线。',
  },
  {
    id: 'kursk-attrition',
    labelZh: '库尔斯克跨境行动与持久拉锯',
    shortZh: '库尔斯克与拉锯',
    labelEn: 'Kursk Incursion & Ongoing Attrition',
    startDate: '2024-08-06',
    endDate: '2026-12-31',
    jumpDate: '2024-08-25',
    center: [36.1, 49.5],
    zoom: 5.8,
    summaryZh: '乌军跨境攻入俄库尔斯克州苏贾地区建立突出部，此后俄军在顿涅茨克南部、波克罗夫斯克与库尔斯克双向施压。',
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

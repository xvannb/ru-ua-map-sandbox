import type { PlaceItem } from '../types';

/**
 * 44 bilingual (ZH/EN) Ukrainian cities, frontline hotspots, rivers, and border landmarks
 * powering both the Quick Search bar and zoom-tiered map labels.
 */
export const PLACES: PlaceItem[] = [
  // Tier 1: National capital & primary regional hubs
  { id: 'kyiv', nameZh: '基辅', nameEn: 'Kyiv', aliases: ['kiev', 'jifu'], regionZh: '基辅市', coords: [30.5234, 50.4501], zoom: 9.0, tier: 1, kind: 'city' },
  { id: 'kharkiv', nameZh: '哈尔科夫', nameEn: 'Kharkiv', aliases: ['kharkov', 'haerkefu'], regionZh: '哈尔科夫州', coords: [36.2304, 49.9935], zoom: 9.2, tier: 1, kind: 'city' },
  { id: 'odesa', nameZh: '敖德萨', nameEn: 'Odesa', aliases: ['odessa', 'aodesa'], regionZh: '敖德萨州', coords: [30.7233, 46.4825], zoom: 9.0, tier: 1, kind: 'city' },
  { id: 'dnipro', nameZh: '第聂伯罗', nameEn: 'Dnipro', aliases: ['dnipropetrovsk', 'dinieboluo'], regionZh: '第聂伯罗彼得罗夫斯克州', coords: [35.0462, 48.4647], zoom: 9.0, tier: 1, kind: 'city' },
  { id: 'lviv', nameZh: '利沃夫', nameEn: 'Lviv', aliases: ['lvov', 'liwofu'], regionZh: '利沃夫州', coords: [24.0297, 49.8397], zoom: 9.0, tier: 1, kind: 'city' },
  { id: 'donetsk', nameZh: '顿涅茨克', nameEn: 'Donetsk', aliases: ['dunniecike'], regionZh: '顿涅茨克州', coords: [37.8029, 48.0159], zoom: 9.4, tier: 1, kind: 'city' },
  { id: 'zaporizhzhia', nameZh: '扎波罗热', nameEn: 'Zaporizhzhia', aliases: ['zaporizhia', 'zhaboluore'], regionZh: '扎波罗热州', coords: [35.1396, 47.8388], zoom: 9.2, tier: 1, kind: 'city' },
  { id: 'sevastopol', nameZh: '塞瓦斯托波尔', nameEn: 'Sevastopol', aliases: ['saiwasituoboer'], regionZh: '克里米亚', coords: [33.5254, 44.6166], zoom: 9.4, tier: 1, kind: 'city' },

  // Tier 2: Key oblast centers & strategic theater hubs
  { id: 'kherson', nameZh: '赫尔松', nameEn: 'Kherson', aliases: ['heersong'], regionZh: '赫尔松州', coords: [32.6169, 46.6354], zoom: 9.4, tier: 2, kind: 'city' },
  { id: 'mykolaiv', nameZh: '尼古拉耶夫', nameEn: 'Mykolaiv', aliases: ['nikolaev', 'nigulayefu'], regionZh: '尼古拉耶夫州', coords: [31.9946, 46.9750], zoom: 9.2, tier: 2, kind: 'city' },
  { id: 'mariupol', nameZh: '马里乌波尔', nameEn: 'Mariupol', aliases: ['maliwuboer', 'azovstal', '亚速钢铁厂'], regionZh: '顿涅茨克州', coords: [37.5434, 47.0971], zoom: 9.6, tier: 2, kind: 'frontline' },
  { id: 'luhansk', nameZh: '卢甘斯克', nameEn: 'Luhansk', aliases: ['lugansk', 'lugansike'], regionZh: '卢甘斯克州', coords: [39.3078, 48.5740], zoom: 9.2, tier: 2, kind: 'city' },
  { id: 'sumy', nameZh: '苏梅', nameEn: 'Sumy', aliases: ['sumei'], regionZh: '苏梅州', coords: [34.8003, 50.9077], zoom: 9.2, tier: 2, kind: 'city' },
  { id: 'chernihiv', nameZh: '切尔尼戈夫', nameEn: 'Chernihiv', aliases: ['qieernigefu'], regionZh: '切尔尼戈夫州', coords: [31.2893, 51.4982], zoom: 9.2, tier: 2, kind: 'city' },
  { id: 'simferopol', nameZh: '辛菲罗波尔', nameEn: 'Simferopol', aliases: ['crimea', '克里米亚'], regionZh: '克里米亚', coords: [34.1024, 44.9521], zoom: 8.8, tier: 2, kind: 'city' },
  { id: 'poltava', nameZh: '波尔塔瓦', nameEn: 'Poltava', aliases: ['boertawa'], regionZh: '波尔塔瓦州', coords: [34.5514, 49.5883], zoom: 9.2, tier: 2, kind: 'city' },
  { id: 'kryvyi-rih', nameZh: '克里沃罗格', nameEn: 'Kryvyi Rih', aliases: ['keliwoluoge'], regionZh: '第聂伯罗彼得罗夫斯克州', coords: [33.3918, 47.9105], zoom: 9.2, tier: 2, kind: 'city' },
  { id: 'melitopol', nameZh: '梅利托波尔', nameEn: 'Melitopol', aliases: ['meilituoboer'], regionZh: '扎波罗热州', coords: [35.3653, 46.8489], zoom: 9.4, tier: 2, kind: 'city' },
  { id: 'berdiansk', nameZh: '别尔江斯克', nameEn: 'Berdiansk', aliases: ['berdyansk'], regionZh: '扎波罗热州', coords: [36.7845, 46.7556], zoom: 9.4, tier: 2, kind: 'city' },
  { id: 'kramatorsk', nameZh: '克拉马托尔斯克', nameEn: 'Kramatorsk', aliases: ['kelamatuoersike'], regionZh: '顿涅茨克州', coords: [37.5843, 48.7390], zoom: 9.6, tier: 2, kind: 'frontline' },
  { id: 'sloviansk', nameZh: '斯拉维扬斯克', nameEn: 'Sloviansk', aliases: ['slovyansk'], regionZh: '顿涅茨克州', coords: [37.6167, 48.8667], zoom: 9.6, tier: 2, kind: 'frontline' },
  { id: 'kursk', nameZh: '库尔斯克', nameEn: 'Kursk', aliases: ['kuersike'], regionZh: '俄罗斯库尔斯克州', coords: [36.1874, 51.7373], zoom: 8.8, tier: 2, kind: 'border' },
  { id: 'belgorod', nameZh: '别尔哥罗德', nameEn: 'Belgorod', aliases: ['bieergeluode'], regionZh: '俄罗斯别尔哥罗德州', coords: [36.5873, 50.5997], zoom: 9.0, tier: 2, kind: 'border' },
  { id: 'vinnytsia', nameZh: '文尼察', nameEn: 'Vinnytsia', aliases: ['wennicha'], regionZh: '文尼察州', coords: [28.4682, 49.2331], zoom: 9.2, tier: 2, kind: 'city' },
  { id: 'zhytomyr', nameZh: '日托米尔', nameEn: 'Zhytomyr', aliases: ['rituomier'], regionZh: '日托米尔州', coords: [28.6587, 50.2547], zoom: 9.2, tier: 2, kind: 'city' },

  // Tier 3: Critical frontline towns, battlefields & landmarks
  { id: 'bakhmut', nameZh: '巴赫穆特', nameEn: 'Bakhmut', aliases: ['artemivsk', 'bahemute'], regionZh: '顿涅茨克州', coords: [38.0006, 48.5956], zoom: 10.2, tier: 3, kind: 'frontline' },
  { id: 'pokrovsk', nameZh: '波克罗夫斯克', nameEn: 'Pokrovsk', aliases: ['红军城', 'krasnoarmiisk', 'bokeluofusike'], regionZh: '顿涅茨克州', coords: [37.1758, 48.2820], zoom: 10.2, tier: 3, kind: 'frontline' },
  { id: 'avdiivka', nameZh: '阿夫迪夫卡', nameEn: 'Avdiivka', aliases: ['avdeevka', 'afudifuka'], regionZh: '顿涅茨克州', coords: [37.7425, 48.1394], zoom: 10.4, tier: 3, kind: 'frontline' },
  { id: 'chasiv-yar', nameZh: '恰索夫亚尔', nameEn: 'Chasiv Yar', aliases: ['qiasuofuyaer'], regionZh: '顿涅茨克州', coords: [37.8358, 48.5875], zoom: 10.4, tier: 3, kind: 'frontline' },
  { id: 'toretsk', nameZh: '托列茨克', nameEn: 'Toretsk', aliases: ['tuoliecike'], regionZh: '顿涅茨克州', coords: [37.8492, 48.3917], zoom: 10.4, tier: 3, kind: 'frontline' },
  { id: 'vuhledar', nameZh: '武赫莱达尔', nameEn: 'Vuhledar', aliases: ['ugledar', 'wuhelaidaer'], regionZh: '顿涅茨克州', coords: [37.2489, 47.7800], zoom: 10.4, tier: 3, kind: 'frontline' },
  { id: 'kurakhove', nameZh: '库拉霍韦', nameEn: 'Kurakhove', aliases: ['kulahuowei'], regionZh: '顿涅茨克州', coords: [37.2775, 47.9869], zoom: 10.2, tier: 3, kind: 'frontline' },
  { id: 'kupiansk', nameZh: '库皮扬斯克', nameEn: 'Kupiansk', aliases: ['kupyansk', 'kupiyangsike'], regionZh: '哈尔科夫州', coords: [37.6164, 49.7064], zoom: 10.0, tier: 3, kind: 'frontline' },
  { id: 'izium', nameZh: '伊久姆', nameEn: 'Izium', aliases: ['izyum', 'yijiumu'], regionZh: '哈尔科夫州', coords: [37.2797, 49.2128], zoom: 10.0, tier: 3, kind: 'frontline' },
  { id: 'vovchansk', nameZh: '沃夫昌斯克', nameEn: 'Vovchansk', aliases: ['wofuchangsike'], regionZh: '哈尔科夫州', coords: [36.9411, 50.2881], zoom: 10.2, tier: 3, kind: 'frontline' },
  { id: 'sudzha', nameZh: '苏贾', nameEn: 'Sudzha', aliases: ['sujia'], regionZh: '俄罗斯库尔斯克州', coords: [35.2708, 51.1903], zoom: 10.0, tier: 3, kind: 'border' },
  { id: 'tokmak', nameZh: '托克马克', nameEn: 'Tokmak', aliases: ['tuokemake'], regionZh: '扎波罗热州', coords: [35.7061, 47.2511], zoom: 10.0, tier: 3, kind: 'frontline' },
  { id: 'robotyne', nameZh: '罗博季涅', nameEn: 'Robotyne', aliases: ['luobojinie'], regionZh: '扎波罗热州', coords: [35.8358, 47.4458], zoom: 10.4, tier: 3, kind: 'frontline' },
  { id: 'severodonetsk', nameZh: '北顿涅茨克', nameEn: 'Sievierodonetsk', aliases: ['severodonetsk', 'beidunniecike'], regionZh: '卢甘斯克州', coords: [38.4917, 48.9483], zoom: 10.0, tier: 3, kind: 'frontline' },
  { id: 'lyman', nameZh: '利曼', nameEn: 'Lyman', aliases: ['红利曼', 'liman'], regionZh: '顿涅茨克州', coords: [37.8017, 48.9853], zoom: 10.0, tier: 3, kind: 'frontline' },
  { id: 'bucha', nameZh: '布恰', nameEn: 'Bucha', aliases: ['buqia', 'irpin', '伊尔平'], regionZh: '基辅州', coords: [30.2120, 50.5434], zoom: 10.4, tier: 3, kind: 'frontline' },
  { id: 'nova-kakhovka', nameZh: '新卡霍夫卡', nameEn: 'Nova Kakhovka', aliases: ['卡霍夫卡大坝', 'kakhovka'], regionZh: '赫尔松州', coords: [33.3600, 46.7544], zoom: 10.0, tier: 3, kind: 'water' },
  { id: 'kerch-bridge', nameZh: '克里米亚大桥（刻赤海峡）', nameEn: 'Crimean Bridge (Kerch Strait)', aliases: ['kerch', '刻赤大桥'], regionZh: '刻赤海峡', coords: [36.5131, 45.3006], zoom: 9.6, tier: 3, kind: 'water' },
  { id: 'dnieper-river', nameZh: '第聂伯河中游', nameEn: 'Dnieper River (Dnipro)', aliases: ['diniebohe', 'river'], regionZh: '战略水系', coords: [33.42, 49.06], zoom: 6.8, tier: 3, kind: 'water' },
];

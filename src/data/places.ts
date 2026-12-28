import type { PlaceItem } from '../types';

/**
 * 66 bilingual (ZH/EN) Ukrainian cities, frontline towns, villages, rivers, and border landmarks
 * powering Quick Search (with Chinese/Russian/Ukrainian historical aliases) and zoom-tiered labels:
 * - Tier 1 (< z7.5): National capital & core regional hubs
 * - Tier 2 (z7.5 ~ z9.5): Oblast centers & theater operational hubs
 * - Tier 3 (>= z9.5): Frontline small towns, railway junctions & key villages
 */
export const PLACES: PlaceItem[] = [
  // Tier 1: National capital & primary regional hubs (visible at all zooms)
  { id: 'kyiv', nameZh: '基辅', nameEn: 'Kyiv', aliases: ['kiev', 'jifu'], regionZh: '基辅市', coords: [30.5234, 50.4501], zoom: 9.0, tier: 1, kind: 'city' },
  { id: 'kharkiv', nameZh: '哈尔科夫', nameEn: 'Kharkiv', aliases: ['kharkov', 'haerkefu'], regionZh: '哈尔科夫州', coords: [36.2304, 49.9935], zoom: 9.2, tier: 1, kind: 'city' },
  { id: 'odesa', nameZh: '敖德萨', nameEn: 'Odesa', aliases: ['odessa', 'aodesa'], regionZh: '敖德萨州', coords: [30.7233, 46.4825], zoom: 9.0, tier: 1, kind: 'city' },
  { id: 'dnipro', nameZh: '第聂伯罗', nameEn: 'Dnipro', aliases: ['dnipropetrovsk', '第聂伯罗彼得罗夫斯克', 'dinieboluo'], regionZh: '第聂伯罗彼得罗夫斯克州', coords: [35.0462, 48.4647], zoom: 9.0, tier: 1, kind: 'city' },
  { id: 'lviv', nameZh: '利沃夫', nameEn: 'Lviv', aliases: ['lvov', 'liwofu'], regionZh: '利沃夫州', coords: [24.0297, 49.8397], zoom: 9.0, tier: 1, kind: 'city' },
  { id: 'donetsk', nameZh: '顿涅茨克', nameEn: 'Donetsk', aliases: ['斯大林诺', 'dunniecike'], regionZh: '顿涅茨克州', coords: [37.8029, 48.0159], zoom: 9.6, tier: 1, kind: 'city' },
  { id: 'zaporizhzhia', nameZh: '扎波罗热', nameEn: 'Zaporizhzhia', aliases: ['zaporizhia', 'zhaboluore'], regionZh: '扎波罗热州', coords: [35.1396, 47.8388], zoom: 9.2, tier: 1, kind: 'city' },
  { id: 'sevastopol', nameZh: '塞瓦斯托波尔', nameEn: 'Sevastopol', aliases: ['saiwasituoboer'], regionZh: '克里米亚', coords: [33.5254, 44.6166], zoom: 9.4, tier: 1, kind: 'city' },

  // Tier 2: Key oblast centers & strategic theater hubs (released at z >= 7.5)
  { id: 'kherson', nameZh: '赫尔松', nameEn: 'Kherson', aliases: ['heersong'], regionZh: '赫尔松州', coords: [32.6169, 46.6354], zoom: 9.6, tier: 2, kind: 'city' },
  { id: 'mykolaiv', nameZh: '尼古拉耶夫', nameEn: 'Mykolaiv', aliases: ['nikolaev', 'nigulayefu'], regionZh: '尼古拉耶夫州', coords: [31.9946, 46.9750], zoom: 9.4, tier: 2, kind: 'city' },
  { id: 'mariupol', nameZh: '马里乌波尔', nameEn: 'Mariupol', aliases: ['maliwuboer', 'azovstal', '亚速钢铁厂', '日丹诺夫'], regionZh: '顿涅茨克州', coords: [37.5434, 47.0971], zoom: 10.0, tier: 2, kind: 'frontline' },
  { id: 'luhansk', nameZh: '卢甘斯克', nameEn: 'Luhansk', aliases: ['lugansk', '伏罗希洛夫格勒', 'lugansike'], regionZh: '卢甘斯克州', coords: [39.3078, 48.5740], zoom: 9.4, tier: 2, kind: 'city' },
  { id: 'sumy', nameZh: '苏梅', nameEn: 'Sumy', aliases: ['sumei'], regionZh: '苏梅州', coords: [34.8003, 50.9077], zoom: 9.4, tier: 2, kind: 'city' },
  { id: 'chernihiv', nameZh: '切尔尼戈夫', nameEn: 'Chernihiv', aliases: ['qieernigefu'], regionZh: '切尔尼戈夫州', coords: [31.2893, 51.4982], zoom: 9.4, tier: 2, kind: 'city' },
  { id: 'simferopol', nameZh: '辛菲罗波尔', nameEn: 'Simferopol', aliases: ['crimea', '克里米亚'], regionZh: '克里米亚', coords: [34.1024, 44.9521], zoom: 9.0, tier: 2, kind: 'city' },
  { id: 'poltava', nameZh: '波尔塔瓦', nameEn: 'Poltava', aliases: ['boertawa'], regionZh: '波尔塔瓦州', coords: [34.5514, 49.5883], zoom: 9.2, tier: 2, kind: 'city' },
  { id: 'kryvyi-rih', nameZh: '克里沃罗格', nameEn: 'Kryvyi Rih', aliases: ['keliwoluoge'], regionZh: '第聂伯罗彼得罗夫斯克州', coords: [33.3918, 47.9105], zoom: 9.2, tier: 2, kind: 'city' },
  { id: 'melitopol', nameZh: '梅利托波尔', nameEn: 'Melitopol', aliases: ['meilituoboer'], regionZh: '扎波罗热州', coords: [35.3653, 46.8489], zoom: 9.6, tier: 2, kind: 'city' },
  { id: 'berdiansk', nameZh: '别尔江斯克', nameEn: 'Berdiansk', aliases: ['berdyansk'], regionZh: '扎波罗热州', coords: [36.7845, 46.7556], zoom: 9.6, tier: 2, kind: 'city' },
  { id: 'kramatorsk', nameZh: '克拉马托尔斯克', nameEn: 'Kramatorsk', aliases: ['kelamatuoersike'], regionZh: '顿涅茨克州', coords: [37.5843, 48.7390], zoom: 10.0, tier: 2, kind: 'frontline' },
  { id: 'sloviansk', nameZh: '斯拉维扬斯克', nameEn: 'Sloviansk', aliases: ['slovyansk'], regionZh: '顿涅茨克州', coords: [37.6167, 48.8667], zoom: 10.0, tier: 2, kind: 'frontline' },
  { id: 'kursk', nameZh: '库尔斯克', nameEn: 'Kursk', aliases: ['kuersike'], regionZh: '俄罗斯库尔斯克州', coords: [36.1874, 51.7373], zoom: 9.0, tier: 2, kind: 'border' },
  { id: 'belgorod', nameZh: '别尔哥罗德', nameEn: 'Belgorod', aliases: ['bieergeluode'], regionZh: '俄罗斯别尔哥罗德州', coords: [36.5873, 50.5997], zoom: 9.2, tier: 2, kind: 'border' },
  { id: 'vinnytsia', nameZh: '文尼察', nameEn: 'Vinnytsia', aliases: ['wennicha'], regionZh: '文尼察州', coords: [28.4682, 49.2331], zoom: 9.2, tier: 2, kind: 'city' },
  { id: 'zhytomyr', nameZh: '日托米尔', nameEn: 'Zhytomyr', aliases: ['rituomier'], regionZh: '日托米尔州', coords: [28.6587, 50.2547], zoom: 9.2, tier: 2, kind: 'city' },
  { id: 'kostiantynivka', nameZh: '康斯坦丁诺夫卡', nameEn: 'Kostiantynivka', aliases: ['康斯坦丁诺夫', 'konstantinovka', 'kangsitandingnuofuka'], regionZh: '顿涅茨克州', coords: [37.7072, 48.5269], zoom: 10.4, tier: 2, kind: 'frontline' },
  { id: 'horlivka', nameZh: '霍尔利夫卡', nameEn: 'Horlivka', aliases: ['戈尔洛夫卡', 'gorlovka'], regionZh: '顿涅茨克州', coords: [38.0539, 48.3069], zoom: 10.2, tier: 2, kind: 'frontline' },

  // Tier 3: Critical frontline small towns, railway hubs & key villages (released at z >= 9.5)
  { id: 'pokrovsk', nameZh: '波克罗夫斯克', nameEn: 'Pokrovsk', aliases: ['红军城', '克拉斯诺阿尔梅斯克', 'krasnoarmiisk', 'krasnoarmeysk', 'bokeluofusike'], regionZh: '顿涅茨克州', coords: [37.1758, 48.2820], zoom: 11.4, tier: 3, kind: 'frontline' },
  { id: 'myrnohrad', nameZh: '米尔诺赫拉德', nameEn: 'Myrnohrad', aliases: ['季米特洛夫', '米尔诺格勒', 'dymytrov', 'dimitrov', 'miernuohelade'], regionZh: '顿涅茨克州', coords: [37.2683, 48.2994], zoom: 11.6, tier: 3, kind: 'frontline' },
  { id: 'bakhmut', nameZh: '巴赫穆特', nameEn: 'Bakhmut', aliases: ['阿特木斯克', '阿尔乔莫夫斯克', 'artemivsk', 'artyomovsk', 'bahemute'], regionZh: '顿涅茨克州', coords: [38.0006, 48.5956], zoom: 11.2, tier: 3, kind: 'frontline' },
  { id: 'avdiivka', nameZh: '阿夫迪夫卡', nameEn: 'Avdiivka', aliases: ['阿夫杰耶夫卡', 'avdeevka', 'afudifuka'], regionZh: '顿涅茨克州', coords: [37.7425, 48.1394], zoom: 11.4, tier: 3, kind: 'frontline' },
  { id: 'chasiv-yar', nameZh: '恰索夫亚尔', nameEn: 'Chasiv Yar', aliases: ['恰西夫亚尔', 'chasov yar', 'qiasuofuyaer'], regionZh: '顿涅茨克州', coords: [37.8358, 48.5875], zoom: 11.4, tier: 3, kind: 'frontline' },
  { id: 'toretsk', nameZh: '托列茨克', nameEn: 'Toretsk', aliases: ['捷尔任斯克', 'dzerzhynsk', 'tuoliecike'], regionZh: '顿涅茨克州', coords: [37.8492, 48.3917], zoom: 11.4, tier: 3, kind: 'frontline' },
  { id: 'kurakhove', nameZh: '库拉霍沃', nameEn: 'Kurakhove', aliases: ['库拉霍韦', 'kurakhovo', 'kulahuowo', 'kulahuowei'], regionZh: '顿涅茨克州', coords: [37.2775, 47.9869], zoom: 11.2, tier: 3, kind: 'frontline' },
  { id: 'vuhledar', nameZh: '武赫莱达尔', nameEn: 'Vuhledar', aliases: ['乌格列达尔', 'ugledar', 'wuhelaidaer'], regionZh: '顿涅茨克州', coords: [37.2489, 47.7800], zoom: 11.2, tier: 3, kind: 'frontline' },
  { id: 'velyka-novosilka', nameZh: '大诺沃西尔卡', nameEn: 'Velyka Novosilka', aliases: ['大新西尔卡', 'velikaya novoselka', 'danuowoxierka'], regionZh: '顿涅茨克州', coords: [36.8358, 47.8403], zoom: 11.2, tier: 3, kind: 'frontline' },
  { id: 'siversk', nameZh: '塞弗尔斯克', nameEn: 'Siversk', aliases: ['西维尔斯克', 'seversk', 'saifuersike'], regionZh: '顿涅茨克州', coords: [38.1008, 48.8672], zoom: 11.2, tier: 3, kind: 'frontline' },
  { id: 'lyman', nameZh: '利曼', nameEn: 'Lyman', aliases: ['红利曼', 'krasnyi lyman', 'liman', 'hongliman'], regionZh: '顿涅茨克州', coords: [37.8017, 48.9853], zoom: 11.0, tier: 3, kind: 'frontline' },
  { id: 'kupiansk', nameZh: '库皮扬斯克', nameEn: 'Kupiansk', aliases: ['kupyansk', 'kupiyangsike'], regionZh: '哈尔科夫州', coords: [37.6164, 49.7064], zoom: 10.8, tier: 3, kind: 'frontline' },
  { id: 'vovchansk', nameZh: '沃夫昌斯克', nameEn: 'Vovchansk', aliases: ['沃尔昌斯克', 'volchansk', 'wofuchangsike'], regionZh: '哈尔科夫州', coords: [36.9411, 50.2881], zoom: 11.2, tier: 3, kind: 'frontline' },
  { id: 'sudzha', nameZh: '苏贾', nameEn: 'Sudzha', aliases: ['sujia'], regionZh: '俄罗斯库尔斯克州', coords: [35.2708, 51.1903], zoom: 11.0, tier: 3, kind: 'border' },
  { id: 'robotyne', nameZh: '拉博季诺', nameEn: 'Robotyne', aliases: ['罗博季涅', 'rabotino', 'labojinuo', 'luobojinie'], regionZh: '扎波罗热州', coords: [35.8358, 47.4458], zoom: 11.6, tier: 3, kind: 'frontline' },
  { id: 'orikhiv', nameZh: '奥列霍夫', nameEn: 'Orikhiv', aliases: ['俄勒霍夫', '奥里希夫', 'orekhov', 'aoliehuofu', 'elehuofu'], regionZh: '扎波罗热州', coords: [35.7867, 47.5681], zoom: 11.2, tier: 3, kind: 'frontline' },
  { id: 'ocheretyne', nameZh: '奥切列季涅', nameEn: 'Ocheretyne', aliases: ['奥切列季诺', 'ocheretino', 'aoqieliejinie'], regionZh: '顿涅茨克州', coords: [37.6094, 48.2439], zoom: 11.6, tier: 3, kind: 'frontline' },
  { id: 'novohrodivka', nameZh: '新格罗季夫卡', nameEn: 'Novohrodivka', aliases: ['新格罗多夫卡', 'novogrodovka', 'xingeluodifuka'], regionZh: '顿涅茨克州', coords: [37.3389, 48.2008], zoom: 11.6, tier: 3, kind: 'frontline' },
  { id: 'selydove', nameZh: '谢利多沃', nameEn: 'Selydove', aliases: ['谢利多韦', 'selidovo', 'xieliduowo'], regionZh: '顿涅茨克州', coords: [37.3039, 48.1503], zoom: 11.4, tier: 3, kind: 'frontline' },
  { id: 'kreminna', nameZh: '克里米纳', nameEn: 'Kreminna', aliases: ['克雷明纳', 'kremennaya', 'kelimina'], regionZh: '卢甘斯克州', coords: [38.2211, 49.0511], zoom: 11.2, tier: 3, kind: 'frontline' },
  { id: 'rubizhne', nameZh: '鲁比日内', nameEn: 'Rubizhne', aliases: ['鲁别日诺耶', 'rubezhnoye', 'lubirinei'], regionZh: '卢甘斯克州', coords: [38.3789, 49.0122], zoom: 11.2, tier: 3, kind: 'frontline' },
  { id: 'soledar', nameZh: '索列达尔', nameEn: 'Soledar', aliases: ['索莱达尔', 'suoliedaer', 'suolaidaer'], regionZh: '顿涅茨克州', coords: [38.0675, 48.6953], zoom: 11.6, tier: 3, kind: 'frontline' },
  { id: 'marinka', nameZh: '马林卡', nameEn: 'Marinka', aliases: ['马琳卡', 'maryinka', 'malinka'], regionZh: '顿涅茨克州', coords: [37.5078, 47.9422], zoom: 11.6, tier: 3, kind: 'frontline' },
  { id: 'tokmak', nameZh: '托克马克', nameEn: 'Tokmak', aliases: ['tuokemake'], regionZh: '扎波罗热州', coords: [35.7061, 47.2511], zoom: 10.8, tier: 3, kind: 'frontline' },
  { id: 'izium', nameZh: '伊久姆', nameEn: 'Izium', aliases: ['izyum', 'yijiumu'], regionZh: '哈尔科夫州', coords: [37.2797, 49.2128], zoom: 10.8, tier: 3, kind: 'frontline' },
  { id: 'balakliia', nameZh: '巴拉克利亚', nameEn: 'Balakliia', aliases: ['巴拉克列亚', 'balakleya', 'balakeliya'], regionZh: '哈尔科夫州', coords: [36.8669, 49.4614], zoom: 11.0, tier: 3, kind: 'frontline' },
  { id: 'severodonetsk', nameZh: '北顿涅茨克', nameEn: 'Sievierodonetsk', aliases: ['severodonetsk', 'beidunniecike'], regionZh: '卢甘斯克州', coords: [38.4917, 48.9483], zoom: 11.0, tier: 3, kind: 'frontline' },
  { id: 'lysychansk', nameZh: '利西昌斯克', nameEn: 'Lysychansk', aliases: ['lisichansk', 'lixichangsike'], regionZh: '卢甘斯克州', coords: [38.4317, 48.9114], zoom: 11.0, tier: 3, kind: 'frontline' },
  { id: 'svatove', nameZh: '斯瓦托韦', nameEn: 'Svatove', aliases: ['斯瓦托沃', 'svatovo', 'siwatuowei'], regionZh: '卢甘斯克州', coords: [38.1614, 49.4094], zoom: 11.0, tier: 3, kind: 'frontline' },
  { id: 'niu-york', nameZh: '纽约镇', nameEn: 'Niu-York', aliases: ['诺夫戈罗茨科耶', 'new york', 'novhorodske'], regionZh: '顿涅茨克州', coords: [37.8350, 48.3319], zoom: 11.8, tier: 3, kind: 'frontline' },
  { id: 'volnovakha', nameZh: '沃尔诺瓦哈', nameEn: 'Volnovakha', aliases: ['woernuowaha'], regionZh: '顿涅茨克州', coords: [37.4986, 47.5958], zoom: 11.0, tier: 3, kind: 'frontline' },
  { id: 'polohy', nameZh: '波洛希', nameEn: 'Polohy', aliases: ['波洛吉', 'pologi'], regionZh: '扎波罗热州', coords: [36.2569, 47.4792], zoom: 11.0, tier: 3, kind: 'frontline' },
  { id: 'vasylivka', nameZh: '瓦西里夫卡', nameEn: 'Vasylivka', aliases: ['瓦西里耶夫卡', 'vasilyevka'], regionZh: '扎波罗热州', coords: [35.2767, 47.4367], zoom: 11.0, tier: 3, kind: 'frontline' },
  { id: 'korenevo', nameZh: '科列涅沃', nameEn: 'Korenevo', aliases: ['kelieniewo'], regionZh: '俄罗斯库尔斯克州', coords: [34.8994, 51.4097], zoom: 11.2, tier: 3, kind: 'border' },
  { id: 'hlushkovo', nameZh: '格鲁什科沃', nameEn: 'Hlushkovo', aliases: ['glushkovo', 'gelushikewo'], regionZh: '俄罗斯库尔斯克州', coords: [34.6331, 51.3414], zoom: 11.2, tier: 3, kind: 'border' },
  { id: 'bucha', nameZh: '布恰', nameEn: 'Bucha', aliases: ['buqia', 'irpin', '伊尔平'], regionZh: '基辅州', coords: [30.2120, 50.5434], zoom: 11.2, tier: 3, kind: 'frontline' },
  { id: 'hostomel', nameZh: '戈斯托梅利', nameEn: 'Hostomel', aliases: ['安东诺夫机场', 'gostomel', 'antonov'], regionZh: '基辅州', coords: [30.2583, 50.5689], zoom: 11.4, tier: 3, kind: 'frontline' },
  { id: 'nova-kakhovka', nameZh: '新卡霍夫卡', nameEn: 'Nova Kakhovka', aliases: ['卡霍夫卡大坝', 'kakhovka'], regionZh: '赫尔松州', coords: [33.3600, 46.7544], zoom: 10.6, tier: 3, kind: 'water' },
  { id: 'kerch-bridge', nameZh: '克里米亚大桥（刻赤海峡）', nameEn: 'Crimean Bridge (Kerch Strait)', aliases: ['kerch', '刻赤大桥'], regionZh: '刻赤海峡', coords: [36.5131, 45.3006], zoom: 9.6, tier: 3, kind: 'water' },
  { id: 'dnieper-river', nameZh: '第聂伯河中游', nameEn: 'Dnieper River (Dnipro)', aliases: ['diniebohe', 'river'], regionZh: '战略水系', coords: [33.42, 49.06], zoom: 6.8, tier: 3, kind: 'water' },
];

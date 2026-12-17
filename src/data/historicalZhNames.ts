import { HISTORICAL_PLAYERS } from './historicalPlayers';
import { REAL_BENCH_CATALOG } from './realBenchCatalog';

/**
 * 已知同一真实 NBA 球员的英文姓名变体（小写、去标点后）映射到规范去重键。
 * 严格排除父子同名（如 Gary Payton / Gary Payton II、Tim Hardaway / Tim Hardaway Jr.、
 * Jaren Jackson / Jaren Jackson Jr.、Larry Nance / Larry Nance Jr.、Kenyon Martin / Kenyon Martin Jr.），
 * 仅收敛确实指向同一自然人的拼写/简称/改名变体。
 */
const PLAYER_NAME_ALIASES: Record<string, string> = {
  'nicolas claxton': 'nic claxton',
  'mohamed bamba': 'mo bamba',
  'kenyon martin jr': 'kj martin',
  'enes freedom': 'enes kanter',
  'anfernee hardaway': 'penny hardaway',
  'ron artest': 'metta world peace',
  'predrag stojakovic': 'peja stojakovic',
  'nene hilario': 'nene',
  'otto porter jr': 'otto porter',
  'kelly oubre jr': 'kelly oubre',
  'marvin bagley iii': 'marvin bagley',
  'robert williams iii': 'robert williams',
  'cameron thomas': 'cam thomas',
  'cameron johnson': 'cam johnson',
  'cameron payne': 'cam payne',
  'cameron reddish': 'cam reddish',
  'herbert jones': 'herb jones',
  'sviatoslav mykhailiuk': 'svi mykhailiuk',
  'guillermo hernangomez': 'willy hernangomez',
  'juan hernangomez': 'juancho hernangomez',
  'nahshon hyland': 'bones hyland',
  'ishmael smith': 'ish smith',
  'maurice williams': 'mo williams',
  'louis williams': 'lou williams',
  'marcus morris sr': 'marcus morris',
  'xavier tillman sr': 'xavier tillman',
  'kevin knox ii': 'kevin knox',
  'lonnie walker iv': 'lonnie walker',
  'trey murphy iii': 'trey murphy',
  'dereck lively ii': 'dereck lively',
  'jaime jaquez jr': 'jaime jaquez',
  'gg jackson ii': 'gg jackson',
  'jabari smith jr': 'jabari smith',
  'danuel house jr': 'danuel house',
  'troy brown jr': 'troy brown',
  'kira lewis jr': 'kira lewis',
  'brandon boston jr': 'brandon boston',
  'harry giles iii': 'harry giles',
  'vernon carey jr': 'vernon carey',
  'alexandre sarr': 'alex sarr',
  'carlton carrington': 'bub carrington',
};

/**
 * 将英文姓名归一化为大小写不敏感、去重音/标点并消解已知别名的规范去重键。
 * 例如：`DeAndre Ayton` & `Deandre Ayton` -> `deandre ayton`；
 * `Nicolas Claxton` & `Nic Claxton` -> `nic claxton`；
 * `R.J. Barrett` & `RJ Barrett` -> `rj barrett`。
 */
export function normalizePlayerDedupKey(englishName: string): string {
  const ascii = englishName
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[đĐ]/g, 'd')
    .replace(/[łŁ]/g, 'l')
    .toLowerCase()
    .replace(/['’`.]/g, '')
    .replace(/[-_]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

  return PLAYER_NAME_ALIASES[ascii] ?? ascii;
}

/**
 * 精选历史全明星、主力首发与跨多时代名将中文名补充表（覆盖 1984–2024 高分及高频未汉化球员），
 * 与运行期零开销复用 `HISTORICAL_PLAYERS` + `REAL_BENCH_CATALOG` 结合，零 JSON 膨胀即可大幅提升汉化率。
 */
const CURATED_HISTORICAL_ZH_FALLBACK: Record<string, string> = {
  // 关键别名与现代核心补齐
  'rj barrett': 'RJ·巴雷特',
  'nic claxton': '尼克·克拉克斯顿',
  'deandre ayton': '德安德烈·艾顿',
  'mo bamba': '穆罕默德·班巴',
  'kj martin': '小肯扬·马丁',
  'enes kanter': '埃内斯·坎特',
  'otto porter': '奥托·波特',
  'kelly oubre': '凯利·乌布雷',
  'robert williams': '罗伯特·威廉姆斯',
  'cam payne': '卡梅隆·佩恩',
  'gary payton ii': '小加里·佩顿',
  'glenn robinson iii': '格伦·罗宾逊三世',

  // 1980s – 1990s 全明星、主力与关键名将
  'micheal williams': '迈克尔·威廉姆斯',
  'pervis ellison': '佩维斯·埃里森',
  'tyrone hill': '泰隆·希尔',
  'michael adams': '迈克尔·亚当斯',
  'sedale threatt': '塞代尔·斯瑞特',
  'reggie williams': '雷吉·威廉姆斯',
  'chris gatling': '克里斯·加特林',
  'pooh richardson': '普·理查德森',
  'chuck person': '查克·珀森',
  'jay humphries': '杰伊·汉弗莱斯',
  'armen gilliam': '阿门·吉利安',
  'jay vincent': '杰伊·文森特',
  'brad davis': '布拉德·戴维斯',
  'jeff malone': '杰夫·马龙',
  'hot rod williams': '热棒·威廉姆斯',
  'lionel simmons': '莱昂内尔·西蒙斯',
  'chris mills': '克里斯·米尔斯',
  'voshon lenard': '沃尚·莱纳德',
  'spud webb': '斯伯德·韦伯',
  'jerome kersey': '杰罗姆·科西',
  'kevin gamble': '凯文·甘布尔',
  'greg anthony': '格雷格·安东尼',
  'harvey grant': '哈维·格兰特',
  'lindsey hunter': '林赛·亨特',
  'phil hubbard': '菲尔·哈伯德',
  'bobby phills': '鲍比·菲尔斯',
  'gerald henderson': '杰拉德·亨德森',
  'michael cage': '迈克尔·凯奇',
  'robert pack': '罗伯特·帕克',
  'terry mills': '特里·米尔斯',
  'doug west': '道格·韦斯特',
  'darnell valentine': '达内尔·瓦伦丁',
  'larry drew': '拉里·德鲁',
  'anthony bowie': '安东尼·鲍威',
  'bryant stith': '布莱恩特·斯蒂斯',
  'tony campbell': '托尼·坎贝尔',
  'lasalle thompson': '拉萨尔·汤普森',
  'ed pinckney': '埃德·平克尼',
  'willie anderson': '威利·安德森',
  'blue edwards': '布鲁·爱德华兹',
  'bob sura': '鲍勃·苏拉',
  'rodney rogers': '罗德尼·罗杰斯',
  'bo outlaw': '博·奥特洛',
  'al wood': '艾尔·伍德',
  'kyle macy': '凯尔·梅西',
  'gene banks': '吉恩·班克斯',
  'greg ballard': '格雷格·巴拉德',
  'terry catledge': '特里·卡特莱奇',
  'stacey augmon': '斯泰西·奥格蒙',
  'mike gminski': '迈克·格明斯基',
  'craig hodges': '克雷格·霍奇斯',
  'alton lister': '阿尔顿·利斯特',
  'darrell walker': '达雷尔·沃克',
  'rory sparrow': '罗里·斯帕罗',
  'frank brickowski': '弗兰克·布里科夫斯基',
  'james edwards': '詹姆斯·爱德华兹',
  'thurl bailey': '瑟尔·贝利',
  'rumeal robinson': '鲁米尔·罗宾逊',
  'duane ferrell': '杜安·费雷尔',
  'johnny newman': '约翰尼·纽曼',
  'xavier mcdaniel': '泽维尔·麦克丹尼尔',
  'jayson williams': '杰森·威廉姆斯',
  'travis best': '特拉维斯·贝斯特',
  'gary trent': '加里·特伦特',
  'steve stipanovich': '史蒂夫·斯蒂帕诺维奇',
  'pat cummings': '帕特·卡明斯',
  'johnny dawkins': '约翰尼·道金斯',
  'tim perry': '蒂姆·佩里',
  'todd day': '托德·戴',
  'matt maloney': '马特·马洛尼',
  'malik sealy': '马利克·西利',
  'darrick martin': '达里克·马丁',
  'danny ferry': '丹尼·费里',
  'bimbo coles': '宾博·科尔斯',
  'mark west': '马克·韦斯特',
  'danny schayes': '丹尼·谢伊斯',
  'tony massenburg': '托尼·马森伯格',
  'jaren jackson': '贾伦·杰克逊',

  // 2000s – 2010s 全明星、主力与高频名将
  'kevin martin': '凯文·马丁',
  'josh smith': '约什·史密斯',
  'danny granger': '丹尼·格兰杰',
  'luis scola': '路易斯·斯科拉',
  'dj augustin': 'DJ·奥古斯丁',
  'jeremy lamb': '杰里米·兰姆',
  'ty lawson': '泰·劳森',
  'brandon jennings': '布兰登·詹宁斯',
  'jameer nelson': '贾米尔·尼尔森',
  'beno udrih': '本诺·尤德里',
  'al jefferson': '艾尔·杰弗森',
  'nikola mirotic': '尼古拉·米罗蒂奇',
  'jakarr sampson': '贾卡尔·桑普森',
  'michael beasley': '迈克尔·比斯利',
  'wilson chandler': '威尔森·钱德勒',
  'michael kidd gilchrist': '迈克尔·基德-吉尔克里斯特',
  'jon barry': '琼·巴里',
  'charlie ward': '查理·沃德',
  'luke ridnour': '卢克·里德诺',
  'emeka okafor': '埃梅卡·奥卡福',
  'andrea bargnani': '安德烈·巴尼亚尼',
  'andray blatche': '安德雷·布拉切',
  'eric piatkowski': '埃里克·皮亚考斯基',
  'john salmons': '约翰·萨尔蒙斯',
  'kris humphries': '克里斯·亨弗里斯',
  'ramon sessions': '拉蒙·塞申斯',
  'marcus thornton': '马库斯·索顿',
  'jared dudley': '贾里德·杜德利',
  'josh mcroberts': '约什·麦克罗伯茨',
  'jarrett jack': '贾里特·杰克',
  'toney douglas': '托尼·道格拉斯',
  'jodie meeks': '约迪·米克斯',
  'erick dampier': '埃里克·丹皮尔',
  'marco belinelli': '马科·贝里内利',
  'ersan ilyasova': '艾森·伊利亚索瓦',
  'wayne elliott': '韦恩·埃利奥特',
  'wayne ellington': '韦恩·艾灵顿',
  'anthony tolliver': '安东尼·托利弗',
  'corey brewer': '科里·布鲁尔',
  'austin rivers': '奥斯汀·里弗斯',
  'james johnson': '詹姆斯·约翰逊',
  'mike scott': '迈克·斯科特',
  'tony snell': '托尼·斯内尔',
  'garrett temple': '加勒特·坦普尔',
  'justin holiday': '贾斯汀·霍勒迪',
  'rondae hollis jefferson': '朗戴·霍利斯-杰弗森',
  'jamychal green': '杰迈克尔·格林',
  'trey burke': '特雷·伯克',
  'mike muscala': '迈克·穆斯卡拉',
  'frank kaminsky': '弗兰克·卡明斯基',
  'reggie bullock': '雷吉·布洛克',
  'tyler johnson': '泰勒·约翰逊',
  'raul neto': '劳尔·内托',
  'dario saric': '达里奥·沙里奇',

  // 2018 – 2024 现代高频主力与核心轮换
  'christian wood': '克里斯蒂安·伍德',
  'richaun holmes': '里乔恩·霍姆斯',
  'chris boucher': '克里斯·布歇',
  'moritz wagner': '莫里茨·瓦格纳',
  'tyus jones': '泰厄斯·琼斯',
  'devonte graham': '德文特·格雷厄姆',
  'doug mcdermott': '道格·麦克德莫特',
  'alec burks': '亚历克·伯克斯',
  'delon wright': '德朗·赖特',
  'kendrick nunn': '肯德里克·纳恩',
  'nemanja bjelica': '内马尼亚·别利察',
  'dewayne dedmon': '德维恩·戴德蒙',
  'kevon looney': '凯文·卢尼',
  'seth curry': '赛斯·库里',
  'pat connaughton': '帕特·康诺顿',
  'taurean prince': '托里恩·普林斯',
  'torrey craig': '托里·克雷格',
  'aaron holiday': '阿隆·霍勒迪',
  'boban marjanovic': '博班·马扬诺维奇',
  'daniel theis': '丹尼尔·泰斯',
  'brandon clarke': '布兰登·克拉克',
  'cole anthony': '科尔·安东尼',
  'dante exum': '丹特·埃克萨姆',
  'jordan mclaughlin': '乔丹·麦克劳克林',
  'markelle fultz': '马克尔·富尔茨',
  'killian hayes': '基利安·海斯',
  'talen horton tucker': '塔伦·霍顿-塔克',
  'georges niang': '乔治·尼昂',
  'garrison mathews': '加里森·马修斯',
  'cody martin': '科迪·马丁',
};

let cachedZhLookupMap: Map<string, string> | null = null;

function buildZhLookupMap(): Map<string, string> {
  if (cachedZhLookupMap) return cachedZhLookupMap;
  const map = new Map<string, string>();

  // 1. 优先载入精选历史全明星与高频老将映射（最低优先级，后续被正式名录覆盖或补齐）
  for (const [normKey, zh] of Object.entries(CURATED_HISTORICAL_ZH_FALLBACK)) {
    map.set(normKey, zh);
  }

  // 2. 零膨胀复用现役真实轮换花名册（202 位真实 NBA 球员，已在主包内）
  for (const seeds of Object.values(REAL_BENCH_CATALOG)) {
    for (const seed of seeds) {
      if (seed.name && seed.englishName) {
        map.set(normalizePlayerDedupKey(seed.englishName), seed.name);
      }
    }
  }

  // 3. 106 位历史名宿库具有最高规范译名权威
  for (const lg of HISTORICAL_PLAYERS) {
    if (lg.name && lg.englishName) {
      map.set(normalizePlayerDedupKey(lg.englishName), lg.name);
    }
  }

  cachedZhLookupMap = map;
  return map;
}

/**
 * 为历史纪元快照球员解析规范中文名：
 * 1) 优先保留快照中已有的非空中文名；
 * 2) 若缺失，则按归一化去重键交叉检索名宿库、现役真实轮换名录与精选历史全明星中文名表；
 * 3) 若仍无命中则返回 undefined，由调用方安全回退至英文原名。
 */
export function resolveHistoricalZhName(
  englishName: string,
  snapshotZh?: string
): string | undefined {
  const trimmed = snapshotZh?.trim();
  if (trimmed) return trimmed;
  return buildZhLookupMap().get(normalizePlayerDedupKey(englishName));
}

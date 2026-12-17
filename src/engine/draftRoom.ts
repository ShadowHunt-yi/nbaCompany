import {
  evaluatePickValue,
  getCapTier,
  getTeamPayroll,
  type DraftPick,
  type DraftProspect,
  type DraftRoomState,
  type LeagueCapRules,
  type LeagueState,
  type PickProtection,
  type Player,
  type Position,
} from '@/domain';
import { buildBadgesForProfile } from '@/data/cbaConstants';
import { getEraRulesProfile } from './eraRules';
import { repairTeamRosterReferences, runDraftLottery } from './freeAgency';
import { estimateDraftPickSlotValue } from './livingLeague';

const SURNAMES: [string, string][] = [
  ['Carter', '卡特'], ['Brooks', '布鲁克斯'], ['Walker', '沃克'], ['Davis', '戴维斯'], ['Johnson', '约翰逊'],
  ['Wilson', '威尔逊'], ['Morris', '莫里斯'], ['Green', '格林'], ['Taylor', '泰勒'], ['Harris', '哈里斯'],
  ['Jackson', '杰克逊'], ['Martin', '马丁'], ['Collins', '科林斯'], ['Reynolds', '雷诺兹'], ['Bryant', '布莱恩特'],
  ['Gordon', '戈登'], ['Porter', '波特'], ['Miller', '米勒'], ['Wright', '赖特'], ['Thompson', '汤普森'],
  ['Clark', '克拉克'], ['Anderson', '安德森'], ['Fox', '福克斯'], ['Barnes', '巴恩斯'], ['Howard', '霍华德'],
  ['Warren', '沃伦'], ['Graham', '格雷厄姆'], ['Simmons', '西蒙斯'], ['Washington', '华盛顿'], ['McCollum', '麦科勒姆'],
];
const FIRST_NAMES: [string, string][] = [
  ['Jalen', '杰伦'], ['Marcus', '马库斯'], ['Trey', '特雷'], ['Cam', '卡姆'], ['Devin', '德文'],
  ['Isaac', '艾萨克'], ['Noah', '诺亚'], ['Coby', '科比'], ['Elijah', '以利亚'], ['Keller', '凯勒'],
  ['Xavier', '泽维尔'], ['Donovan', '多诺万'], ['Tyler', '泰勒'], ['Quentin', '昆汀'], ['Logan', '洛根'],
  ['Mason', '梅森'], ['Dante', '丹特'], ['Aaron', '阿隆'], ['Sam', '萨姆'], ['Jordan', '乔丹'],
  ['Leon', '里昂'], ['Kai', '凯'], ['Darius', '达里乌斯'], ['Brandon', '布兰登'], ['Jabari', '贾巴里'],
  ['Austin', '奥斯汀'], ['Cole', '科尔'], ['Tyrese', '泰瑞斯'], ['Anthony', '安东尼'], ['Jeremy', '杰里米'],
];
const US_SCHOOLS = [
  'Duke 杜克大学', 'Kansas 堪萨斯大学', 'Kentucky 肯塔基大学', 'North Carolina 北卡大学',
  'UConn 康大', 'Gonzaga 冈萨加大学', 'Arizona 亚利桑那大学', 'UCLA', 'Auburn 奥本大学', 'Houston 休斯顿大学',
];

interface IntlPool {
  nation: string;
  club: string;
  eastOrder?: boolean;
  first: [string, string][];
  last: [string, string][];
}

const INTERNATIONAL_PROSPECT_POOLS: IntlPool[] = [
  {
    nation: '法国', club: 'Paris Basketball · 法国',
    first: [['Victor', '维克托'], ['Theo', '泰奥'], ['Ousmane', '乌斯曼'], ['Noa', '诺亚'], ['Nolan', '诺兰'], ['Zaccharie', '扎卡里'], ['Killian', '基利安'], ['Moussa', '穆萨'], ['Ismael', '伊斯梅尔'], ['Rudy', '鲁迪']],
    last: [['Traore', '特拉奥雷'], ['Coulibaly', '库利巴利'], ['Essengue', '埃森格'], ['Risacher', '里萨谢'], ['Dieng', '迪昂'], ['Cissoko', '西索科'], ['Yabusele', '亚布塞莱'], ['Batum', '巴图姆'], ['Fournier', '富尼耶'], ['Gobert', '戈贝尔']],
  },
  {
    nation: '塞尔维亚', club: 'Mega Basket · 塞尔维亚',
    first: [['Nikola', '尼古拉'], ['Bogdan', '博格丹'], ['Stefan', '斯特凡'], ['Marko', '马尔科'], ['Filip', '菲利普'], ['Aleksa', '阿莱克萨'], ['Ognjen', '奥格年'], ['Vasilije', '瓦西里耶'], ['Nemanja', '内马尼亚'], ['Luka', '卢卡']],
    last: [['Topic', '托皮奇'], ['Jovic', '约维奇'], ['Djurisic', '久里希奇'], ['Petrovic', '彼得罗维奇'], ['Ilic', '伊利奇'], ['Micic', '米契奇'], ['Marjanovic', '马里亚诺维奇'], ['Pokusevski', '波库舍夫斯基'], ['Bjelica', '别利察'], ['Milutinov', '米卢蒂诺夫']],
  },
  {
    nation: '西班牙', club: 'Real Madrid · 西班牙',
    first: [['Sergio', '塞尔吉奥'], ['Izan', '伊桑'], ['Hugo', '乌戈'], ['Santi', '桑蒂'], ['Alejandro', '亚历杭德罗'], ['Juan', '胡安'], ['Alberto', '阿尔贝托'], ['Pablo', '巴勃罗'], ['Ricky', '里基'], ['Willy', '威利']],
    last: [['Gonzalez', '冈萨雷斯'], ['Almansa', '阿尔曼萨'], ['Nunez', '努涅斯'], ['Aldama', '阿尔达马'], ['Garuba', '加鲁巴'], ['Fernandez', '费尔南德斯'], ['Abrines', '阿布里内斯'], ['Diaz', '迪亚斯'], ['Garcia', '加西亚'], ['Rubio', '卢比奥']],
  },
  {
    nation: '德国', club: 'Ratiopharm Ulm · 德国',
    first: [['Franz', '弗朗茨'], ['Jonas', '约纳斯'], ['Tristan', '特里斯坦'], ['Leon', '莱昂'], ['Moritz', '莫里茨'], ['Dennis', '丹尼斯'], ['Maxi', '马克西'], ['Daniel', '丹尼尔'], ['Nick', '尼克'], ['Johann', '约翰']],
    last: [['Wagner', '瓦格纳'], ['Da Silva', '达席尔瓦'], ['Kratzer', '克拉策'], ['Schroder', '施罗德'], ['Bonga', '邦加'], ['Kleber', '克莱贝尔'], ['Theis', '泰斯'], ['Obst', '奥布斯特'], ['Voigtmann', '沃格特曼'], ['Grunloh', '格伦洛']],
  },
  {
    nation: '澳大利亚', club: 'NBL Next Stars · 澳大利亚',
    first: [['Josh', '乔什'], ['Dyson', '戴森'], ['Johnny', '约翰尼'], ['Tyrese', '泰瑞斯'], ['Rocco', '罗科'], ['Patty', '帕蒂'], ['Matisse', '马蒂斯'], ['Jock', '乔克'], ['Dante', '丹特'], ['Alex', '亚历克斯']],
    last: [['Furphy', '弗菲'], ['Zikarsky', '齐卡尔斯基'], ['Daniels', '丹尼尔斯'], ['Proctor', '普罗克特'], ['Giddey', '吉迪'], ['Mills', '米尔斯'], ['Landale', '兰代尔'], ['Exum', '埃克萨姆'], ['Toohey', '图希'], ['Ingles', '英格尔斯']],
  },
  {
    nation: '立陶宛', club: 'Zalgiris Kaunas · 立陶宛',
    first: [['Matas', '马塔斯'], ['Kasparas', '卡斯帕拉斯'], ['Domantas', '多曼塔斯'], ['Rokas', '罗卡斯'], ['Marius', '马里乌斯'], ['Tomas', '托马斯'], ['Arnas', '阿尔纳斯'], ['Deividas', '戴维达斯']],
    last: [['Buzelis', '布泽利斯'], ['Jakucionis', '雅库乔尼斯'], ['Jokubaitis', '约库拜蒂斯'], ['Sabonis', '萨博尼斯'], ['Sirvydis', '西尔维迪斯'], ['Giedraitis', '吉德拉伊蒂斯'], ['Kuzminskas', '库兹明斯卡斯'], ['Valanciunas', '瓦兰丘纳斯']],
  },
  {
    nation: '南苏丹', club: 'NBA Academy Africa · 南苏丹',
    first: [['Khaman', '卡曼'], ['Bol', '波尔'], ['Duop', '杜奥普'], ['Kuol', '库奥尔'], ['Wenyen', '温延'], ['Thon', '索恩'], ['Mangok', '曼戈克'], ['Peter', '彼得']],
    last: [['Maluach', '马卢阿奇'], ['Reath', '里斯'], ['Deng', '邓'], ['Maker', '梅克'], ['Gabriel', '加布里埃尔'], ['Mathiang', '马蒂昂'], ['Lual', '卢阿尔'], ['Bior', '比奥尔']],
  },
  {
    nation: '中国', club: 'CBA 青年梯队 · 中国', eastOrder: true,
    first: [['瀚森', 'Hansen'], ['俊杰', 'Junjie'], ['皓轩', 'Haoxuan'], ['星辰', 'Xingchen'], ['宇航', 'Yuhang'], ['泽宇', 'Zeyu'], ['景行', 'Jingxing'], ['明轩', 'Mingxuan'], ['文博', 'Wenbo'], ['承志', 'Chengzhi']],
    last: [['杨', 'Yang'], ['林', 'Lin'], ['周', 'Zhou'], ['张', 'Zhang'], ['陈', 'Chen'], ['王', 'Wang'], ['赵', 'Zhao'], ['刘', 'Liu'], ['徐', 'Xu'], ['胡', 'Hu']],
  },
  {
    nation: '加拿大', club: 'Montverde / 加拿大',
    first: [['Shai', '谢伊'], ['Shaedon', '谢登'], ['Bennedict', '贝内迪克特'], ['Olivier', '奥利维耶'], ['Jamal', '贾马尔'], ['Andrew', '安德鲁'], ['Dillon', '狄龙'], ['Zach', '扎克']],
    last: [['Sharpe', '夏普'], ['Mathurin', '马图林'], ['Nembhard', '内姆哈德'], ['Prosper', '普罗斯珀'], ['Barrett', '巴雷特'], ['Wiggins', '维金斯'], ['Brooks', '布鲁克斯'], ['Edey', '伊迪']],
  },
  {
    nation: '日本', club: 'B.League · 日本', eastOrder: true,
    first: [['勇树', 'Yuki'], ['庆成', 'Keisei'], ['雄太', 'Yuta'], ['海斗', 'Kaito'], ['飒太', 'Sota'], ['广贵', 'Hirotaka'], ['莲', 'Ren'], ['诚', 'Makoto']],
    last: [['河村', 'Kawamura'], ['富永', 'Tominaga'], ['渡边', 'Watanabe'], ['八村', 'Hachimura'], ['马场', 'Baba'], ['吉井', 'Yoshii'], ['田中', 'Tanaka'], ['佐藤', 'Sato']],
  },
  {
    nation: '希腊', club: 'Olympiacos · 希腊',
    first: [['Alexandros', '亚历山德罗斯'], ['Nikos', '尼科斯'], ['Vasilis', '瓦西利斯'], ['Dimitris', '季米特里斯'], ['Ioannis', '约安尼斯'], ['Kostas', '科斯塔斯']],
    last: [['Papagiannis', '帕帕扬尼斯'], ['Mitoglou', '米托格卢'], ['Rogkavopoulos', '罗卡沃普洛斯'], ['Sloukas', '斯卢卡斯'], ['Calathes', '卡拉西斯'], ['Dorsey', '多尔西']],
  },
  {
    nation: '意大利', club: 'Virtus Bologna · 意大利',
    first: [['Matteo', '马泰奥'], ['Gabriele', '加布里埃莱'], ['Simone', '西蒙内'], ['Nicolo', '尼古洛'], ['Alessandro', '亚历山德罗'], ['Marco', '马尔科']],
    last: [['Spagnolo', '斯帕尼奥洛'], ['Procida', '普罗奇达'], ['Fontecchio', '丰泰基奥'], ['Melli', '梅利'], ['Gallinari', '加里纳利'], ['Belinelli', '贝里内利']],
  },
];
const ARCHETYPES: Record<Position, string[]> = {
  PG: ['高大持球指挥官', '爆发型双能卫', '投射组织核心'],
  SG: ['3D 顶级侧翼射手', '冷血单打分卫', '无球跑位神射'],
  SF: ['全能锋线大闸', '锋卫摇摆攻防核心', '空间 3D 侧翼'],
  PF: ['现代空间四号位', '暴力空接大前锋', '全能扫荡锋线'],
  C: ['护框吃饼中锋', '现代空间策应中锋', '蓝领篮板怪兽'],
};

function seededRand(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * 为 2028+ 未来赛季生成真实多样的顶级乐透新秀榜单（彻底告别 xxx·新秀1！）
 */
export function generateModernProspectClass(
  seasonYear: number,
  count = 12,
  existingActiveNames?: Set<string>
): DraftProspect[] {
  const rand = seededRand(seasonYear * 7919 + 101);
  const positions: Position[] = ['PG', 'SG', 'SF', 'PF', 'C'];
  const usedNames = new Set<string>();
  if (existingActiveNames) {
    for (const raw of existingActiveNames) {
      usedNames.add(raw);
      usedNames.add(raw.toLowerCase());
    }
  }
  const result: DraftProspect[] = [];

  for (let i = 0; i < count; i++) {
    const pick = i + 1;
    const pos = positions[Math.floor(rand() * positions.length)];
    let fullName = '';
    let englishName = '';
    let schoolOrTeam = US_SCHOOLS[Math.floor(rand() * US_SCHOOLS.length)];

    // ~32% 概率诞生国际/海外顶级潜力新星（涵盖欧洲、大洋洲、非洲、亚洲 12 国），严格避开联盟已有/名宿重名
    const isIntl = rand() < 0.32;
    if (isIntl) {
      const pool = INTERNATIONAL_PROSPECT_POOLS[Math.floor(rand() * INTERNATIONAL_PROSPECT_POOLS.length)];
      schoolOrTeam = pool.club;
      for (let k = 0; k < 30; k++) {
        const f = pool.first[Math.floor(rand() * pool.first.length)];
        const l = pool.last[Math.floor(rand() * pool.last.length)];
        const candZh = pool.eastOrder ? `${l[0]}${f[0]}` : `${f[1]}·${l[1]}`;
        const candEn = pool.eastOrder ? `${f[1]} ${l[1]}` : `${f[0]} ${l[0]}`;
        if (!usedNames.has(candZh) && !usedNames.has(candEn.toLowerCase())) {
          fullName = candZh;
          englishName = candEn;
          break;
        }
      }
    }

    if (!fullName) {
      schoolOrTeam = US_SCHOOLS[Math.floor(rand() * US_SCHOOLS.length)];
      for (let k = 0; k < 40; k++) {
        const fn = FIRST_NAMES[Math.floor(rand() * FIRST_NAMES.length)];
        const sn = SURNAMES[Math.floor(rand() * SURNAMES.length)];
        const candZh = `${fn[1]}·${sn[1]}`;
        const candEn = `${fn[0]} ${sn[0]}`;
        if (!usedNames.has(candZh) && !usedNames.has(candEn.toLowerCase())) {
          fullName = candZh;
          englishName = candEn;
          break;
        }
      }
    }
    if (!fullName) {
      for (let offset = 0; offset < FIRST_NAMES.length * SURNAMES.length; offset++) {
        const fn = FIRST_NAMES[(i + offset) % FIRST_NAMES.length];
        const sn = SURNAMES[(i * 7 + seasonYear + Math.floor(offset / FIRST_NAMES.length)) % SURNAMES.length];
        const candZh = `${fn[1]}·${sn[1]}`;
        const candEn = `${fn[0]} ${sn[0]}`;
        if (!usedNames.has(candZh) && !usedNames.has(candEn.toLowerCase())) {
          fullName = candZh;
          englishName = candEn;
          break;
        }
      }
      if (!fullName) {
        const fn = FIRST_NAMES[i % FIRST_NAMES.length];
        const sn = SURNAMES[(i * 7 + seasonYear) % SURNAMES.length];
        fullName = `${fn[1]}·${sn[1]}`;
        englishName = `${fn[0]} ${sn[0]}`;
      }
    }
    usedNames.add(fullName);
    usedNames.add(englishName.toLowerCase());

    const baseOvr = Math.max(73, Math.round(82 - i * 0.65));
    const basePot = Math.max(82, Math.round(93 - i * 0.72));
    // 真实水货/捡漏真值偏移：让球探考察产生真实信息差
    const ovrNoise = Math.round((rand() - 0.5) * 8);
    const potNoise = Math.round((rand() - 0.46) * 10);
    const trueOvr = Math.max(66, Math.min(88, baseOvr + ovrNoise));
    const truePot = Math.max(trueOvr + 2, Math.min(98, basePot + potNoise));

    result.push({
      id: `prospect-${seasonYear}-${pick}`,
      name: fullName,
      englishName,
      age: 19 + (i % 3),
      position: pos,
      height: pos === 'C' ? '2.12m' : pos === 'PF' ? '2.05m' : pos === 'SF' ? '2.01m' : '1.94m',
      schoolOrTeam,
      projectedPick: pick,
      scoutedPct: 25,
      ovrRange: [Math.max(64, baseOvr - 4), Math.min(90, baseOvr + 4)],
      potRange: [Math.max(75, basePot - 5), Math.min(99, basePot + 5)],
      trueOvr,
      truePot,
      archetype: ARCHETYPES[pos][i % ARCHETYPES[pos].length],
      strengths: pos === 'C' ? ['护框封盖', '挡拆终结'] : ['持球投射', '换防弹性'],
      weaknesses: ['对抗经验尚需打磨'],
      comparison: pick <= 3 ? '建队基石全明星模板' : '优质乐透首发模板',
    });
  }
  return result;
}

function generateFull64ProspectClass(
  baseProspects: DraftProspect[],
  seasonYear: number,
  existingActiveNames?: Set<string>
): DraftProspect[] {
  const rand = seededRand(seasonYear * 4999 + 331);
  // 确保基础新秀也都拥有隐藏真值 trueOvr / truePot
  const result: DraftProspect[] = baseProspects.map((p) => {
    if (p.trueOvr !== undefined && p.truePot !== undefined) return p;
    const midOvr = Math.round((p.ovrRange[0] + p.ovrRange[1]) / 2);
    const midPot = Math.round((p.potRange[0] + p.potRange[1]) / 2);
    const trueOvr = Math.max(65, Math.min(90, midOvr + Math.round((rand() - 0.5) * 6)));
    const truePot = Math.max(trueOvr + 2, Math.min(99, midPot + Math.round((rand() - 0.48) * 8)));
    return { ...p, trueOvr, truePot };
  });
  const usedNames = new Set<string>(existingActiveNames ? Array.from(existingActiveNames) : []);
  for (const p of result) {
    usedNames.add(p.name);
    usedNames.add(p.englishName.toLowerCase());
  }
  const positions: Position[] = ['PG', 'SG', 'SF', 'PF', 'C'];

  for (let i = result.length; i < 64; i++) {
    const pick = i + 1;
    const isSecondRound = pick > 30;
    const pos = positions[(i * 3 + seasonYear) % positions.length];
    let fullName = '';
    let englishName = '';
    let schoolOrTeam = US_SCHOOLS[(i + seasonYear) % US_SCHOOLS.length];

    if (rand() < 0.28) {
      const pool = INTERNATIONAL_PROSPECT_POOLS[Math.floor(rand() * INTERNATIONAL_PROSPECT_POOLS.length)];
      schoolOrTeam = pool.club;
      for (let k = 0; k < 25; k++) {
        const f = pool.first[Math.floor(rand() * pool.first.length)];
        const l = pool.last[Math.floor(rand() * pool.last.length)];
        const candZh = pool.eastOrder ? `${l[0]}${f[0]}` : `${f[1]}·${l[1]}`;
        const candEn = pool.eastOrder ? `${f[1]} ${l[1]}` : `${f[0]} ${l[0]}`;
        if (!usedNames.has(candZh) && !usedNames.has(candEn.toLowerCase())) {
          fullName = candZh;
          englishName = candEn;
          break;
        }
      }
    }

    if (!fullName) {
      schoolOrTeam = US_SCHOOLS[(i + seasonYear) % US_SCHOOLS.length];
      for (let k = 0; k < 40; k++) {
        const fn = FIRST_NAMES[Math.floor(rand() * FIRST_NAMES.length)];
        const sn = SURNAMES[Math.floor(rand() * SURNAMES.length)];
        const candZh = `${fn[1]}·${sn[1]}`;
        const candEn = `${fn[0]} ${sn[0]}`;
        if (!usedNames.has(candZh) && !usedNames.has(candEn.toLowerCase())) {
          fullName = candZh;
          englishName = candEn;
          break;
        }
      }
    }
    if (!fullName) {
      const fn = FIRST_NAMES[i % FIRST_NAMES.length];
      const sn = SURNAMES[(i * 7 + seasonYear) % SURNAMES.length];
      fullName = `${fn[1]}·${sn[1]}二世`;
      englishName = `${fn[0]} ${sn[0]} Jr.`;
    }
    usedNames.add(fullName);
    usedNames.add(englishName.toLowerCase());

    const baseOvr = isSecondRound
      ? Math.max(65, Math.round(73 - (pick - 31) * 0.22))
      : Math.max(70, Math.round(80 - (pick - 8) * 0.36));
    const basePot = isSecondRound
      ? Math.max(72, Math.round(81 - (pick - 31) * 0.2))
      : Math.max(77, Math.round(87 - (pick - 8) * 0.32));

    // 次轮也存在约 10% 概率藏有「次轮逆袭宝藏（约基奇/布伦森式高潜偷鸡）」！
    const isSteal = isSecondRound && rand() < 0.1;
    const isBust = !isSecondRound && rand() < 0.14;
    const trueOvr = Math.max(
      63,
      Math.min(87, baseOvr + (isSteal ? 5 : isBust ? -4 : Math.round((rand() - 0.5) * 6)))
    );
    const truePot = Math.max(
      trueOvr + 2,
      Math.min(96, basePot + (isSteal ? 10 : isBust ? -5 : Math.round((rand() - 0.5) * 8)))
    );

    result.push({
      id: `gen-prospect-${seasonYear}-${pick}`,
      name: fullName,
      englishName,
      age: 19 + (i % 4),
      position: pos,
      height: pos === 'C' ? '2.11m' : pos === 'PF' ? '2.04m' : pos === 'SF' ? '2.00m' : '1.93m',
      schoolOrTeam,
      projectedPick: pick,
      scoutedPct: isSecondRound ? 15 : 30,
      ovrRange: [Math.max(62, baseOvr - 3), Math.min(88, baseOvr + 3)],
      potRange: [Math.max(70, basePot - 4), Math.min(96, basePot + 4)],
      trueOvr,
      truePot,
      archetype: ARCHETYPES[pos][i % ARCHETYPES[pos].length],
      strengths: pos === 'C' ? ['护框封盖', '挡拆顺下'] : ['无球空间', '积极防守'],
      weaknesses: ['对抗经验尚浅'],
      comparison: isSecondRound ? 'NBA 次轮淘金拼图模板' : 'NBA 优质首轮轮换模板',
    });
  }
  return result;
}

function buildRookiePlayer(
  prospect: DraftProspect,
  teamId: string,
  seasonYear: number,
  pickNumber: number,
  capRules: LeagueCapRules,
  usedJerseys?: Set<number>
): Player {
  // 关键修复：结算时读取隐藏真实值 trueOvr / truePot（而非区间中点），球探系统真正产生水货/捡漏价值！
  const ovr =
    prospect.trueOvr ?? Math.round((prospect.ovrRange[0] + prospect.ovrRange[1]) / 2);
  const pot = Math.max(
    ovr,
    prospect.truePot ?? Math.round((prospect.potRange[0] + prospect.potRange[1]) / 2)
  );
  const isSecondRound = pickNumber > 30;
  // 严格按当年工资帽比例生成新秀标准薪资（首轮 7.8%->1.5%；次轮 1.15% 起，2年合约）
  const capShare = isSecondRound
    ? Math.max(0.009, 0.013 - (pickNumber - 31) * 0.00012)
    : Math.max(0.015, 0.078 - (pickNumber - 1) * 0.0021);
  const scaleSalary = Math.max(
    120_000,
    Math.round((capRules.salaryCap * capShare) / 10_000) * 10_000
  );
  const years = isSecondRound ? 2 : 4;
  const rookieRatings = {
    finishing: Math.min(92, ovr + 1),
    shooting: Math.min(92, ovr),
    playmaking: Math.min(90, ovr - 2),
    defense: Math.min(92, ovr),
    rebounding: Math.min(90, prospect.position === 'C' ? ovr + 3 : ovr - 4),
    athleticism: Math.min(96, ovr + 4),
  };
  const rookieSeedBadges =
    prospect.position === 'C'
      ? ['rim_protector', 'rise_up', 'rebound_chaser']
      : prospect.position === 'PG'
        ? ['lightning_launch', 'pnr_maestro', 'float_game']
        : ['slasher', 'three_and_d', 'corner_specialist'];
  const rookieTraits = buildBadgesForProfile(
    rookieSeedBadges,
    Math.max(ovr, pickNumber <= 5 ? 84 : ovr),
    rookieRatings,
    prospect.position,
    prospect.height
  );

  let rookieJersey = ((pickNumber * 3 + 7) % 95) + 1;
  if (usedJerseys) {
    let guard = 0;
    while (usedJerseys.has(rookieJersey) && guard < 99) {
      rookieJersey = (rookieJersey + 1) % 99;
      guard++;
    }
  }

  return {
    id: `rookie-${seasonYear}-p${pickNumber}-${prospect.id}`,
    name: prospect.name,
    englishName: prospect.englishName,
    teamId,
    age: prospect.age,
    position: prospect.position,
    archetype: prospect.archetype,
    height: prospect.height,
    weightKg: prospect.position === 'C' ? 110 : 95,
    jersey: rookieJersey,
    ovr,
    pot,
    durability: 90,
    ratings: rookieRatings,
    traits: rookieTraits,
    hotZones: {
      rim: 'hot',
      midRange: 'neutral',
      leftCorner: 'neutral',
      rightCorner: 'neutral',
      topArc: 'neutral',
    },
    tendencies: { drivePct: 68, threePtPct: 58, passPct: 54, drawFoulPct: 60 },
    systemProficiency: {
      'pace-and-space': 82,
      motion: 80,
      'pick-and-roll': 82,
      'post-centric': 76,
      'seven-seconds': 85,
      balanced: 83,
    },
    morale: 88,
    fatigue: 5,
    injury: null,
    role: pickNumber <= 5 ? 'starter' : isSecondRound ? 'bench' : 'prospect',
    contract: {
      currentSalary: scaleSalary,
      yearsRemaining: years,
      annualSalaries: isSecondRound
        ? [scaleSalary, Math.round(scaleSalary * 1.08)]
        : [
            scaleSalary,
            Math.round(scaleSalary * 1.05),
            Math.round(scaleSalary * 1.11),
            Math.round(scaleSalary * 1.38),
          ],
      birdRights: 'non',
      teamOption: true,
      isRFA: true,
    },
    stats: { gp: 0, mpg: 0, ppg: 0, rpg: 0, apg: 0, spg: 0, bpg: 0, fgPct: 0, tpPct: 0, ftPct: 0 },
    bio: `${seasonYear} 届 NBA 选秀大会${isSecondRound ? `次轮总第 ${pickNumber}` : `首轮第 ${pickNumber}`}顺位新秀（模板：${prospect.comparison}）。`,
    draftYear: seasonYear,
    draftPick: pickNumber,
  };
}

const PROTECTION_CUTOFF: Record<PickProtection, number> = {
  unprotected: 0,
  'top-3': 3,
  'top-5': 5,
  'top-10': 10,
  lottery: 14,
};

/**
 * 创建完整的两轮 60 顺位（1–30 首轮 + 31–60 次轮）NBA 选秀大会现场：
 * 1. 真实兑现保护条款（触发保护时自动执行次年无保护首轮顺延或转为 2 枚未来次轮签补偿！）
 * 2. 真实执行首轮互换权（Pick Swap：比较原持有方与互换权方顺位，高位归互换权方！）
 * 3. 次轮签（31–60）全部落地兑现为真实可挑选次轮新秀！
 */
export function createDraftRoomWithPicks(league: LeagueState): {
  draftRoom: DraftRoomState;
  nextPicks: DraftPick[];
} {
  const lottery = league.lotteryResults.length === 14 ? league.lotteryResults : runDraftLottery(league);
  const lotteryTeamIds = lottery.map((l) => l.teamId);
  const lotterySet = new Set(lotteryTeamIds);

  // 15–30 顺位由季后赛 16 队按常规赛战绩由低到高排布
  const playoffOrder = Object.values(league.teams)
    .filter((t) => !lotterySet.has(t.id))
    .sort((a, b) => a.wins - b.wins || b.losses - a.losses)
    .map((t) => t.id);

  // 1. 首轮 1–30 顺位：处理归属与保护条款 + 保护触发后的真实顺延/转次轮补偿
  const rawRound1Order = [...lotteryTeamIds, ...playoffOrder].slice(0, 30);
  const protectionAlerts: string[] = [];
  let nextPicks = league.picks.map((pk) => ({ ...pk }));

  const round1PickIds: string[] = [];
  const round1Order = rawRound1Order.map((origTeamId, idx) => {
    const pickNum = idx + 1;
    const ownedPickIdx = nextPicks.findIndex(
      (pk) => pk.year === league.seasonYear && pk.round === 1 && pk.originalTeamId === origTeamId
    );
    const ownedPick = ownedPickIdx >= 0 ? nextPicks[ownedPickIdx] : undefined;
    round1PickIds.push(ownedPick?.id ?? '');
    if (!ownedPick || ownedPick.ownerTeamId === origTeamId) {
      return origTeamId;
    }

    const cutoff = PROTECTION_CUTOFF[ownedPick.protection];
    if (cutoff > 0 && pickNum <= cutoff) {
      const origName = league.teams[origTeamId]?.name ?? origTeamId;
      const receiverId = ownedPick.ownerTeamId;
      const ownerName = league.teams[receiverId]?.name ?? receiverId;

      // 保护触发：当前年这枚首轮签归还原主自用，同时清除既有互换权标记，防止第三方互换抢走原主受保护高位签！
      nextPicks[ownedPickIdx] = {
        ...nextPicks[ownedPickIdx],
        ownerTeamId: origTeamId,
        protection: 'unprotected',
        isSwap: false,
        swapWithTeamId: undefined,
      };

      // 真实兑现保护顺延：优先将原队下一年无保护自留首轮顺延给接收方；否则补偿 2 枚未来次轮签！
      const rolloverFirstIdx = nextPicks.findIndex(
        (pk) =>
          pk.year === league.seasonYear + 1 &&
          pk.round === 1 &&
          pk.originalTeamId === origTeamId &&
          pk.ownerTeamId === origTeamId
      );
      if (rolloverFirstIdx >= 0) {
        nextPicks[rolloverFirstIdx] = {
          ...nextPicks[rolloverFirstIdx],
          ownerTeamId: receiverId,
          protection: 'unprotected',
        };
        protectionAlerts.push(
          `🛡️ 保护触发顺延！${origName} 第 #${pickNum} 顺位命中「${ownedPick.protection}」保护归还自用，自动顺延 ${league.seasonYear + 1} 无保护首轮签给 ${ownerName}！`
        );
      } else {
        // 转为最多两枚原队真实持有的未来次轮签补偿（严格复用现存真实选秀权，杜绝无法入场的幽灵假签！）
        let converted = 0;
        for (let yr = league.seasonYear + 1; yr <= league.seasonYear + 6 && converted < 2; yr++) {
          const r2Idx = nextPicks.findIndex(
            (pk) => pk.year === yr && pk.round === 2 && pk.ownerTeamId === origTeamId
          );
          if (r2Idx >= 0) {
            nextPicks[r2Idx] = { ...nextPicks[r2Idx], ownerTeamId: receiverId };
            converted++;
          }
        }
        if (converted > 0) {
          protectionAlerts.push(
            `🛡️ 保护触发转次轮！${origName} 第 #${pickNum} 顺位命中「${ownedPick.protection}」保护归还自用，自动转让 ${converted} 枚真实未来次轮签补偿 ${ownerName}！`
          );
        } else {
          // 若 6 年内无多余次轮，则顺延寻找原队更远期首轮补偿，避免空转“0枚”
          const laterFirstIdx = nextPicks.findIndex(
            (pk) =>
              pk.year >= league.seasonYear + 2 &&
              pk.year <= league.seasonYear + 7 &&
              pk.round === 1 &&
              pk.originalTeamId === origTeamId &&
              pk.ownerTeamId === origTeamId
          );
          if (laterFirstIdx >= 0) {
            nextPicks[laterFirstIdx] = {
              ...nextPicks[laterFirstIdx],
              ownerTeamId: receiverId,
              protection: 'unprotected',
            };
            protectionAlerts.push(
              `🛡️ 保护触发延后兑现！${origName} 第 #${pickNum} 顺位命中保护归还自用，顺延 ${nextPicks[laterFirstIdx].year} 年无保护首轮签给 ${ownerName}！`
            );
          } else {
            protectionAlerts.push(
              `🛡️ 保护触发：${origName} 第 #${pickNum} 顺位命中「${ownedPick.protection}」保护归还自用（原队已无剩余可转选秀权，保护条款结清）。`
            );
          }
        }
      }
      return origTeamId;
    }

    if (cutoff > 0 && pickNum > cutoff) {
      const origName = league.teams[origTeamId]?.name ?? origTeamId;
      const ownerName = league.teams[ownedPick.ownerTeamId]?.name ?? ownedPick.ownerTeamId;
      protectionAlerts.push(
        `✓ 保护未触发：${origName} 第 #${pickNum} 顺位落出「${ownedPick.protection}」保护区，正式兑现归属 ${ownerName}！`
      );
    }
    return ownedPick.ownerTeamId;
  });

  // 2. 真实执行首轮选秀权互换（Pick Swap）：严格按 originalTeamId 定位对应槽位，防止多首轮签时误换错签！
  const swapPicks = nextPicks.filter(
    (pk) =>
      pk.year === league.seasonYear &&
      pk.round === 1 &&
      pk.isSwap &&
      pk.swapWithTeamId &&
      pk.swapWithTeamId !== pk.ownerTeamId
  );
  for (const sp of swapPicks) {
    // 精准定位该互换权指向的原始签槽位
    const holderSlot = rawRound1Order.indexOf(sp.originalTeamId);
    const ownSwapperSlot = rawRound1Order.indexOf(sp.swapWithTeamId!);
    const swapperSlot =
      ownSwapperSlot >= 0 && round1Order[ownSwapperSlot] === sp.swapWithTeamId
        ? ownSwapperSlot
        : round1Order.lastIndexOf(sp.swapWithTeamId!);
    if (holderSlot >= 0 && swapperSlot >= 0 && round1Order[holderSlot] === sp.ownerTeamId) {
      const holderName = league.teams[sp.ownerTeamId]?.name ?? sp.ownerTeamId;
      const swapperName = league.teams[sp.swapWithTeamId!]?.name ?? sp.swapWithTeamId!;
      if (holderSlot < swapperSlot) {
        round1Order[holderSlot] = sp.swapWithTeamId!;
        round1Order[swapperSlot] = sp.ownerTeamId;
        // 同步更新 nextPicks 中这两枚首轮签的 ownerTeamId
        const holderPid = round1PickIds[holderSlot];
        const swapperPid = round1PickIds[swapperSlot];
        nextPicks = nextPicks.map((pk) => {
          if (pk.id === holderPid) return { ...pk, ownerTeamId: sp.swapWithTeamId!, isSwap: false, swapWithTeamId: undefined };
          if (pk.id === swapperPid) return { ...pk, ownerTeamId: sp.ownerTeamId, isSwap: false, swapWithTeamId: undefined };
          return pk;
        });
        protectionAlerts.push(
          `⇄ 互换权生效！${swapperName} 行使首轮互换权，用 #${swapperSlot + 1} 顺位换走 ${holderName} 的高位 #${holderSlot + 1} 顺位！`
        );
      } else {
        protectionAlerts.push(
          `⇄ 互换权放弃：${swapperName} 顺位（#${swapperSlot + 1}）已优于 ${holderName}（#${holderSlot + 1}），无需执行互换。`
        );
      }
    }
  }

  // 3. 次轮 31–60 顺位：按常规赛战绩由低到高排列，真实映射到 league.picks 次轮归属！
  const round2RawOrder = Object.values(league.teams)
    .sort((a, b) => a.wins - b.wins || b.losses - a.losses)
    .map((t) => t.id)
    .slice(0, 30);
  const round2PickIds: string[] = [];
  const round2Order = round2RawOrder.map((origTeamId) => {
    const ownedR2 = nextPicks.find(
      (pk) => pk.year === league.seasonYear && pk.round === 2 && pk.originalTeamId === origTeamId
    );
    round2PickIds.push(ownedR2?.id ?? '');
    return ownedR2 ? ownedR2.ownerTeamId : origTeamId;
  });

  const orderTeamIds = [...round1Order, ...round2Order];
  const orderOriginalTeamIds = [...rawRound1Order, ...round2RawOrder];
  const orderPickIds = [...round1PickIds, ...round2PickIds];
  const existingActiveNames = new Set<string>();
  for (const p of Object.values(league.players)) {
    existingActiveNames.add(p.name);
    existingActiveNames.add(p.englishName.toLowerCase());
  }
  for (const h of league.hallOfFame ?? []) {
    existingActiveNames.add(h.name);
    existingActiveNames.add(h.englishName.toLowerCase());
  }
  for (const fa of league.freeAgents ?? []) {
    existingActiveNames.add(fa.name);
    existingActiveNames.add(fa.englishName.toLowerCase());
  }
  for (const bp of league.buyoutPool ?? []) {
    existingActiveNames.add(bp.name);
    existingActiveNames.add(bp.englishName.toLowerCase());
  }
  const availableProspects = generateFull64ProspectClass(
    league.prospects,
    league.seasonYear,
    existingActiveNames
  );

  return {
    draftRoom: {
      seasonYear: league.seasonYear,
      orderTeamIds,
      orderOriginalTeamIds,
      orderPickIds,
      currentPickIndex: 0,
      availableProspects,
      draftedLog: [],
      completed: false,
      protectionAlerts,
    },
    nextPicks,
  };
}

export function createDraftRoom(league: LeagueState): DraftRoomState {
  return createDraftRoomWithPicks(league).draftRoom;
}

/**
 * 在选秀大会现场由当前顺位球队选中指定新秀（用户或 AI）
 */
export function executeDraftRoomPick(
  league: LeagueState,
  prospectId?: string
): { league: LeagueState; logEntry?: DraftRoomState['draftedLog'][number] } {
  const room = league.draftRoom;
  if (!room || room.completed || room.currentPickIndex >= room.orderTeamIds.length) {
    return { league };
  }

  const pickIndex = room.currentPickIndex;
  const pickNumber = pickIndex + 1;
  const teamId = room.orderTeamIds[pickIndex];
  const isUser = teamId === league.userTeamId;

  // AI 球队依据隐藏真实球探板（trueOvr/truePot）+ 球队建队方向权重 + 阵容位置需求（缺口加分 / 位置冗余惩罚）选人，
  // 绝不因玩家考察收窄 ovrRange[1] 而被操控降位！
  const pickingTeam = league.teams[teamId];
  const pickingDirection = pickingTeam?.direction ?? 'retool';
  const pickingRoster = Object.values(league.players).filter((pl) => pl.teamId === teamId);
  const posStats: Record<Position, { strongCount: number; bestOvr: number }> = {
    PG: { strongCount: 0, bestOvr: 0 },
    SG: { strongCount: 0, bestOvr: 0 },
    SF: { strongCount: 0, bestOvr: 0 },
    PF: { strongCount: 0, bestOvr: 0 },
    C: { strongCount: 0, bestOvr: 0 },
  };
  for (const pl of pickingRoster) {
    const stat = posStats[pl.position];
    if (!stat) continue;
    if (pl.ovr >= 78) stat.strongCount += 1;
    if (pl.ovr > stat.bestOvr) stat.bestOvr = pl.ovr;
  }

  const aiProspectScore = (p: DraftProspect): number => {
    const baseOvr = p.trueOvr ?? (p.ovrRange[0] + p.ovrRange[1]) / 2;
    const basePot = p.truePot ?? (p.potRange[0] + p.potRange[1]) / 2;

    // 建队方向权重：争冠队更看重即战力 OVR，重建队更看重上限 POT 与年轻年龄
    let ovrWeight = 0.55;
    let potWeight = 0.45;
    let youthBonus = 0;
    if (pickingDirection === 'contender') {
      ovrWeight = 0.68;
      potWeight = 0.32;
      youthBonus = baseOvr >= 76 ? 1.0 : 0;
    } else if (pickingDirection === 'playoff') {
      ovrWeight = 0.58;
      potWeight = 0.42;
    } else if (pickingDirection === 'retool') {
      ovrWeight = 0.48;
      potWeight = 0.52;
      youthBonus = p.age <= 19 ? 0.8 : 0;
    } else if (pickingDirection === 'rebuild') {
      ovrWeight = 0.36;
      potWeight = 0.64;
      youthBonus = p.age <= 19 ? 1.8 : p.age <= 20 ? 0.9 : 0;
    }

    // 位置需求修正：同位置已有 2+ 名强力首发（OVR >= 78）明显扣分；存在明显首发缺口（最高 OVR < 75）显著加分
    const pStat = posStats[p.position];
    let needMod = 0;
    if (pStat) {
      if (pStat.strongCount >= 3) {
        needMod = -4.5;
      } else if (pStat.strongCount >= 2) {
        needMod = -3.8;
      } else if (pStat.bestOvr < 75) {
        needMod = 3.2;
      } else if (pStat.bestOvr < 78) {
        needMod = 1.6;
      }
    }
    // 乐透前三更倾向 BPA（适度收敛位置修正权重），但仍有效规避同位置堆砌
    const bpaScale = pickNumber <= 3 ? 0.7 : 1.0;

    const h =
      ((p.id.charCodeAt(p.id.length - 1) * 31 + teamId.charCodeAt(0) * 17 + pickNumber * 13) % 11) -
      5;
    return baseOvr * ovrWeight + basePot * potWeight + youthBonus + needMod * bpaScale + h * 0.25;
  };
  const chosen = prospectId
    ? room.availableProspects.find((p) => p.id === prospectId) ?? room.availableProspects[0]
    : [...room.availableProspects].sort((a, b) => aiProspectScore(b) - aiProspectScore(a))[0];

  if (!chosen) {
    return {
      league: {
        ...league,
        draftRoom: { ...room, completed: true },
      },
    };
  }

  const existingJerseys = new Set([
    ...Object.values(league.players)
      .filter((p) => p.teamId === teamId)
      .map((p) => p.jersey),
    ...(league.teams[teamId]?.retiredJerseys ?? []).map((r) => r.jersey),
  ]);
  const rookie = buildRookiePlayer(
    chosen,
    teamId,
    room.seasonYear,
    pickNumber,
    league.capRules,
    existingJerseys
  );
  const round: 1 | 2 = pickNumber <= 30 ? 1 : 2;
  const logEntry = {
    pickNumber,
    round,
    teamId,
    prospectName: chosen.name,
    position: chosen.position,
    ovr: rookie.ovr,
    pot: rookie.pot,
    isUserPick: isUser,
  };

  // 严格遵守联盟 18 人大名单上限：若选中新秀前球队已满 18 人，自动裁除最低 OVR 非本届新秀，并按 CBA 延伸条款计入真实死钱（绝不 $0 蒸发垃圾合同！）
  const nextPlayers: Record<string, Player> = { ...league.players };
  const nextTeams = { ...league.teams };
  let droppedPlayerId: string | null = null;
  const teamRoster = Object.values(nextPlayers).filter((p) => p.teamId === teamId);
  if (teamRoster.length >= 18) {
    const dropCandidate = [...teamRoster]
      .filter((p) => !p.id.startsWith(`rookie-${room.seasonYear}-`))
      .sort((a, b) => a.ovr - b.ovr || b.age - a.age)[0] ??
      [...teamRoster].sort((a, b) => a.ovr - b.ovr)[0];
    if (dropCandidate) {
      droppedPlayerId = dropCandidate.id;
      if (dropCandidate.dynamicDuoWith && nextPlayers[dropCandidate.dynamicDuoWith]) {
        const partner = nextPlayers[dropCandidate.dynamicDuoWith];
        nextPlayers[partner.id] = {
          ...partner,
          dynamicDuoWith: undefined,
          dynamicDuoName: undefined,
        };
      }
      const totalGuarantee = dropCandidate.contract.annualSalaries.reduce((s, v) => s + v, 0);
      if (totalGuarantee > 0 && nextTeams[teamId]) {
        const stretchYears =
          dropCandidate.contract.yearsRemaining <= 1
            ? 1
            : Math.min(5, Math.max(3, dropCandidate.contract.yearsRemaining * 2 - 1));
        const annualDead = Math.round(totalGuarantee / stretchYears);
        const prevSched = [...(nextTeams[teamId].deadCapSchedule ?? [])];
        for (let k = 0; k < stretchYears; k++) {
          prevSched[k] = (prevSched[k] ?? 0) + annualDead;
        }
        nextTeams[teamId] = {
          ...nextTeams[teamId],
          deadCapTotal: (nextTeams[teamId].deadCapTotal ?? 0) + annualDead,
          deadCapSchedule: prevSched,
        };
      }
      delete nextPlayers[dropCandidate.id];
    }
  }
  nextPlayers[rookie.id] = rookie;
  if (nextTeams[teamId]) {
    nextTeams[teamId] = repairTeamRosterReferences(nextTeams[teamId], nextPlayers);
  }

  // 消费该顺位对应的当年 league.picks 选秀权，杜绝已选秀完毕的签位还留在交易机中「一签两卖」！
  const consumedPickId = room.orderPickIds?.[pickIndex];
  const consumedOrigId = room.orderOriginalTeamIds?.[pickIndex];
  const nextPicks = league.picks.filter((pk) => {
    if (consumedPickId && pk.id === consumedPickId) return false;
    if (
      !consumedPickId &&
      consumedOrigId &&
      pk.year === room.seasonYear &&
      pk.round === round &&
      pk.originalTeamId === consumedOrigId
    ) {
      return false;
    }
    return true;
  });

  const nextIndex = pickIndex + 1;
  const nextRoom: DraftRoomState = {
    ...room,
    currentPickIndex: nextIndex,
    availableProspects: room.availableProspects.filter((p) => p.id !== chosen.id),
    draftedLog: [logEntry, ...room.draftedLog],
    completed: nextIndex >= room.orderTeamIds.length,
  };

  const newsItem =
    pickNumber <= 5 || isUser
      ? [
          {
            id: `news-draft-${room.seasonYear}-p${pickNumber}`,
            date: league.currentDate,
            category: 'draft' as const,
            headline: `选秀大会第 ${pickNumber} 顺位：${league.teams[teamId]?.name} 摘下 ${chosen.name}（${chosen.position}）`,
            detail: `即战力 ${rookie.ovr} / 潜力 ${rookie.pot}，模板：${chosen.comparison}！`,
          },
        ]
      : [];

  return {
    league: {
      ...league,
      teams: nextTeams,
      players: nextPlayers,
      picks: nextPicks,
      freeAgents: droppedPlayerId
        ? league.freeAgents.filter((f) => f.sourcePlayerId !== droppedPlayerId)
        : league.freeAgents,
      pendingOptions: droppedPlayerId
        ? league.pendingOptions.filter((o) => o.playerId !== droppedPlayerId)
        : league.pendingOptions,
      draftRoom: nextRoom,
      leagueNews: [...newsItem, ...league.leagueNews].slice(0, 40),
    },
    logEntry,
  };
}

/**
 * 自动模拟选秀大会直到轮到玩家顺位（或选秀首轮结束）
 */
export function simDraftRoomUntilUserPick(league: LeagueState): LeagueState {
  let state = league;
  let guard = 0;
  while (
    state.draftRoom &&
    !state.draftRoom.completed &&
    state.draftRoom.orderTeamIds[state.draftRoom.currentPickIndex] !== state.userTeamId &&
    guard < 65
  ) {
    state = executeDraftRoomPick(state).league;
    guard++;
  }
  return state;
}

function violatesStepienAfterSending(
  teamId: string,
  sendingIds: Set<string>,
  picks: DraftPick[],
  seasonYear: number
): boolean {
  const ownedYears = new Set<number>(
    picks
      .filter((pk) => pk.ownerTeamId === teamId && pk.round === 1 && !sendingIds.has(pk.id))
      .map((pk) => pk.year)
  );
  // 覆盖现有未来选秀权完整窗口 [seasonYear+1 .. seasonYear+6] 内所有相邻两年组合（不越界检查尚不存在的 seasonYear+7！）
  for (let y = seasonYear + 1; y < seasonYear + 6; y++) {
    if (!ownedYears.has(y) && !ownedYears.has(y + 1)) return true;
  }
  return false;
}

/**
 * 将选秀夜顺位槽位的新持有方同步回 league.picks，彻底杜绝「选秀夜换走签位后又去交易机一签两卖」！
 */
function syncDraftSlotOwnerToPicks(
  picks: DraftPick[],
  room: DraftRoomState,
  slotIndex: number,
  oldOwnerId: string,
  newOwnerId: string
): DraftPick[] {
  const slotPickId = room.orderPickIds?.[slotIndex];
  const slotOrigId = room.orderOriginalTeamIds?.[slotIndex];
  const round: 1 | 2 = slotIndex < 30 ? 1 : 2;
  let updated = false;
  return picks.map((pk) => {
    if (updated) return pk;
    if (slotPickId && pk.id === slotPickId) {
      updated = true;
      return { ...pk, ownerTeamId: newOwnerId };
    }
    if (
      !slotPickId &&
      pk.year === room.seasonYear &&
      pk.round === round &&
      ((slotOrigId && pk.originalTeamId === slotOrigId) ||
        (!slotOrigId && pk.ownerTeamId === oldOwnerId))
    ) {
      updated = true;
      return { ...pk, ownerTeamId: newOwnerId };
    }
    return pk;
  });
}

/**
 * 选秀夜向上/向下交易签位（引入真实 AI 估值门槛 + Stepien 规则校验 + 单届最多 2 次跳签上限，彻底封堵刷次轮签与分段强抢状元签！）
 */
export function tradeDraftNightPick(
  league: LeagueState,
  targetPickIndex: number
): { ok: boolean; league: LeagueState; message: string } {
  const room = league.draftRoom;
  if (!room || room.completed) {
    return { ok: false, league, message: '选秀大会未开启或已结束。' };
  }
  if ((room.tradeCount ?? 0) >= 2) {
    return {
      ok: false,
      league,
      message: '本届选秀夜交易次数已达上限（最多 2 次跳签交易），联盟禁止无限连续滚签！',
    };
  }
  if (targetPickIndex < room.currentPickIndex || targetPickIndex >= room.orderTeamIds.length) {
    return { ok: false, league, message: '该顺位已被选中，无法交易。' };
  }

  const targetTeamId = room.orderTeamIds[targetPickIndex];
  if (targetTeamId === league.userTeamId) {
    return { ok: false, league, message: '该顺位已属于你的球队。' };
  }

  const userPayroll = getTeamPayroll(league.userTeamId, league);
  const userSecondApronFrozen =
    getEraRulesProfile(league.seasonYear).doubleApronCba &&
    getCapTier(userPayroll, league.capRules) === 'second-apron';

  const pickLegalFutureFirsts = (count: number): DraftPick[] | null => {
    // 选秀夜向上跳签/直购仅接受无保护、非互换的合法未来首轮签（且同步遵守第二土豪线 7 年自有首轮冻结铁律！）
    const owned = league.picks
      .filter(
        (pk) =>
          pk.ownerTeamId === league.userTeamId &&
          pk.year > league.seasonYear &&
          pk.round === 1 &&
          !pk.isSwap &&
          pk.protection === 'unprotected' &&
          !(
            userSecondApronFrozen &&
            pk.originalTeamId === league.userTeamId &&
            pk.year >= league.seasonYear + 6
          )
      )
      .sort(
        (a, b) =>
          evaluatePickValue(b, league.seasonYear) - evaluatePickValue(a, league.seasonYear) ||
          a.year - b.year
      );
    const chosen: DraftPick[] = [];
    const chosenIds = new Set<string>();
    for (const pk of owned) {
      if (chosen.length >= count) break;
      const trial = new Set([...chosenIds, pk.id]);
      if (!violatesStepienAfterSending(league.userTeamId, trial, league.picks, league.seasonYear)) {
        chosen.push(pk);
        chosenIds.add(pk.id);
      }
    }
    return chosen.length >= count ? chosen : null;
  };

  // 找到用户尚未使用的最高顺位
  const userPickIndex = room.orderTeamIds.findIndex(
    (tid, idx) => idx >= room.currentPickIndex && tid === league.userTeamId
  );

  if (userPickIndex < 0) {
    // 无当年选秀权直购：前 10 顺位需付 2 枚合法未来首轮，11–30 需 1 枚合法未来首轮，次轮需 1 枚未来次轮
    const isRound2 = targetPickIndex >= 30;
    if (isRound2) {
      const r2 = league.picks.find(
        (pk) => pk.ownerTeamId === league.userTeamId && pk.year > league.seasonYear && pk.round === 2
      );
      if (!r2) {
        return { ok: false, league, message: '购买次轮签需要 1 枚未来次轮签，本队库存不足。' };
      }
      const nextOrder = [...room.orderTeamIds];
      nextOrder[targetPickIndex] = league.userTeamId;
      let syncedPicks = league.picks.map((pk) => (pk.id === r2.id ? { ...pk, ownerTeamId: targetTeamId } : pk));
      syncedPicks = syncDraftSlotOwnerToPicks(syncedPicks, room, targetPickIndex, targetTeamId, league.userTeamId);
      return {
        ok: true,
        league: {
          ...league,
          picks: syncedPicks,
          draftRoom: { ...room, orderTeamIds: nextOrder, tradeCount: (room.tradeCount ?? 0) + 1 },
        },
        message: `选秀夜交易达成！送出 ${r2.year} 未来次轮签换回本届 #${targetPickIndex + 1} 顺位。`,
      };
    }

    const needFirsts = targetPickIndex < 5 ? 3 : targetPickIndex < 10 ? 2 : 1;
    const payment = pickLegalFutureFirsts(needFirsts);
    const targetSlotVal = estimateDraftPickSlotValue(targetPickIndex + 1);
    const offeredVal = payment
      ? payment.reduce((s, pk) => s + evaluatePickValue(pk, league.seasonYear), 0)
      : 0;
    if (!payment || offeredVal < targetSlotVal * 0.85) {
      return {
        ok: false,
        league,
        message: `${league.teams[targetTeamId]?.name} 拒绝报价：无当年首轮直购 #${targetPickIndex + 1} 顺位（估值 ${targetSlotVal}）至少需支付 ${needFirsts} 枚无保护合法未来首轮签且资产价值达标（当前报价仅 ${offeredVal}）！`,
      };
    }
    const payIds = new Set(payment.map((p) => p.id));
    const nextOrder = [...room.orderTeamIds];
    nextOrder[targetPickIndex] = league.userTeamId;
    let syncedPicks = league.picks.map((pk) => (payIds.has(pk.id) ? { ...pk, ownerTeamId: targetTeamId } : pk));
    syncedPicks = syncDraftSlotOwnerToPicks(syncedPicks, room, targetPickIndex, targetTeamId, league.userTeamId);
    return {
      ok: true,
      league: {
        ...league,
        picks: syncedPicks,
        draftRoom: { ...room, orderTeamIds: nextOrder, tradeCount: (room.tradeCount ?? 0) + 1 },
      },
      message: `选秀夜压哨交易达成！送出 ${payment.map((p) => `${p.year}首轮`).join(' + ')}，换回本届 #${targetPickIndex + 1} 顺位！`,
    };
  }

  const movingUp = targetPickIndex < userPickIndex;
  const valDiff = Math.abs(
    estimateDraftPickSlotValue(targetPickIndex + 1) - estimateDraftPickSlotValue(userPickIndex + 1)
  );
  let nextPicks = [...league.picks];
  let costNote = '';

  if (movingUp) {
    // 严格防止 3 枚次轮分段强抢状元：冲入前 5 且跨度大需 2 枚合法首轮；冲入前 10 或分差 > 75 需 1 枚合法首轮！
    if ((targetPickIndex < 5 && userPickIndex >= 8) || valDiff > 200) {
      const pay = pickLegalFutureFirsts(2);
      const offeredVal = pay ? pay.reduce((s, pk) => s + evaluatePickValue(pk, league.seasonYear), 0) : 0;
      if (!pay || offeredVal < valDiff * 0.85) {
        return {
          ok: false,
          league,
          message: `${league.teams[targetTeamId]?.name} 拒绝低价跳签！大幅跃升至 #${targetPickIndex + 1} 顺位必须搭售 2 枚无保护高价值未来首轮签（需补足分差 ${valDiff}，当前仅 ${offeredVal}）。`,
        };
      }
      const ids = new Set(pay.map((p) => p.id));
      nextPicks = nextPicks.map((pk) => (ids.has(pk.id) ? { ...pk, ownerTeamId: targetTeamId } : pk));
      costNote = `搭售 ${pay.map((p) => `${p.year}首轮`).join(' + ')}`;
    } else if (
      valDiff > 75 ||
      targetPickIndex < 10 ||
      (userPickIndex >= 30 && targetPickIndex < 30)
    ) {
      const pay = pickLegalFutureFirsts(1);
      const offeredVal = pay ? evaluatePickValue(pay[0], league.seasonYear) : 0;
      if (!pay || offeredVal < valDiff * 0.85) {
        return {
          ok: false,
          league,
          message: `${league.teams[targetTeamId]?.name} 拒绝报价！跳升至 #${targetPickIndex + 1} 顺位至少需搭售 1 枚符合 Stepien 规则的无保护未来首轮签且价值覆盖分差（需补足 ${Math.round(valDiff * 0.85)}，当前仅 ${offeredVal}）。`,
        };
      }
      nextPicks = nextPicks.map((pk) =>
        pk.id === pay[0].id ? { ...pk, ownerTeamId: targetTeamId } : pk
      );
      costNote = `搭售 ${pay[0].year} 未来首轮签`;
    } else {
      const sweetener = nextPicks.find(
        (pk) => pk.ownerTeamId === league.userTeamId && pk.year > league.seasonYear && pk.round === 2
      );
      if (!sweetener) {
        return {
          ok: false,
          league,
          message: `小幅向上跳至 #${targetPickIndex + 1} 顺位需搭售 1 枚未来次轮签，但本队库存不足。`,
        };
      }
      nextPicks = nextPicks.map((pk) =>
        pk.id === sweetener.id ? { ...pk, ownerTeamId: targetTeamId } : pk
      );
      costNote = `搭售 ${sweetener.year} 未来次轮签`;
    }
  } else {
    // 向下交易：仅当顺位实质性下降（valDiff >= 40）时对方才愿意回补 1 枚未来次轮签，杜绝 #1->#2->#3 白嫖刷签！
    if (valDiff < 40) {
      return {
        ok: false,
        league,
        message: `${league.teams[targetTeamId]?.name} 对微幅互换（#${userPickIndex + 1} ⇄ #${targetPickIndex + 1}）无兴趣，不愿额外支付选秀权资产。`,
      };
    }
    const reward = nextPicks.find(
      (pk) => pk.ownerTeamId === targetTeamId && pk.year > league.seasonYear && pk.round === 2
    );
    if (!reward) {
      return {
        ok: false,
        league,
        message: `${league.teams[targetTeamId]?.name} 缺少可回补的未来次轮签，谈判中止。`,
      };
    }
    nextPicks = nextPicks.map((pk) =>
      pk.id === reward.id ? { ...pk, ownerTeamId: league.userTeamId } : pk
    );
    costNote = `额外赚取 ${reward.year} 未来次轮签`;
  }

  const nextOrder = [...room.orderTeamIds];
  nextOrder[targetPickIndex] = league.userTeamId;
  nextOrder[userPickIndex] = targetTeamId;
  // 同步更新 league.picks 当年两枚互换签位的 ownerTeamId，杜绝选秀夜与交易机之间「一签两卖」！
  nextPicks = syncDraftSlotOwnerToPicks(nextPicks, room, targetPickIndex, targetTeamId, league.userTeamId);
  nextPicks = syncDraftSlotOwnerToPicks(nextPicks, room, userPickIndex, league.userTeamId, targetTeamId);

  return {
    ok: true,
    league: {
      ...league,
      picks: nextPicks,
      draftRoom: { ...room, orderTeamIds: nextOrder, tradeCount: (room.tradeCount ?? 0) + 1 },
      leagueNews: [
        {
          id: `news-draft-trade-${Date.now()}`,
          date: league.currentDate,
          category: 'draft' as const,
          headline: `选秀夜大交易！${league.teams[league.userTeamId]?.name} 与 ${league.teams[targetTeamId]?.name} 互换 #${targetPickIndex + 1} 与 #${userPickIndex + 1} 顺位`,
          detail: `${movingUp ? '向上猛冲' : '向下淘金'}（${costNote}）！`,
        },
        ...league.leagueNews,
      ].slice(0, 40),
    },
    message: `选秀夜交易达成！获得 #${targetPickIndex + 1} 顺位（${costNote}，本届剩余交易次数 ${Math.max(0, 1 - (room.tradeCount ?? 0))} 次）！`,
  };
}

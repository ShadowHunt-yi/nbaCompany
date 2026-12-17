import { normalizeRotationMinutes } from '@/domain';
import type {
  DraftPick,
  DraftProspect,
  HistoricalPlayer,
  LeagueCapRules,
  LeagueState,
  Player,
  PlayerRatings,
  Position,
  Team,
  TeamCoach,
  TeamDirection,
} from '@/domain';
import { buildBadgesForProfile } from '@/data/cbaConstants';
import { getCachedStarEraTimeline } from '@/data/eraComparison';
import {
  getCachedEraSnapshot,
  getCachedHistoricalDraftClass,
  type EraSnapshotTuple,
} from '@/data/eraSnapshotLoader';
import { HISTORICAL_PLAYERS } from '@/data/historicalPlayers';
import { normalizePlayerDedupKey, resolveHistoricalZhName } from '@/data/historicalZhNames';
import { buildInboxForTeam, buildScheduleForTeam, createInitialLeagueState } from '@/data/initialLeague';
import { getSeasonStaffBudget } from '@/data/staffMarket';
import { INITIAL_TEAMS } from '@/data/teams';
import { getHistoricalFranchiseIdentity } from './eraFranchises';
import { getEraRulesProfile } from './eraRules';
import { generateFreeAgentPool } from './freeAgency';
import { generateOwnerGoals } from './livingLeague';
import { canPlayerPlaySlot } from './tacticsFit';

const LEGEND_BY_DEDUP_KEY = new Map<string, HistoricalPlayer>(
  HISTORICAL_PLAYERS.map((lg) => [normalizePlayerDedupKey(lg.englishName), lg])
);

/**
 * 构造 30 支球队的干净空壳（克隆自 INITIAL_TEAMS 并清空战绩、轮换与薪资占位），
 * 专供历史纪元（1980–2024）高速初始化，彻底免除构造并丢弃 360 名 2026–27 现代球员的冷启动开销。
 */
export function createEmptyTeamsShell(): Record<string, Team> {
  const teams = structuredClone(INITIAL_TEAMS);
  for (const tid of Object.keys(teams)) {
    const t = teams[tid];
    t.wins = 0;
    t.losses = 0;
    t.hardCappedAtFirstApron = false;
    t.capHoldsTotal = 0;
    t.deadCapTotal = 0;
    t.deadCapSchedule = [];
    t.mentorships = [];
    t.tactics.startingLineup = { PG: '', SG: '', SF: '', PF: '', C: '' };
    t.tactics.defensiveMatchup = { stopperId: null, doubleTeamStar: false };
    t.tactics.rotationMinutes = {};
  }
  return teams;
}

/**
 * 对原始历史快照球员元组执行大小写不敏感 + 已知别名（如 DeAndre/Deandre Ayton、Nicolas/Nic Claxton、
 * Mohamed/Mo Bamba、Kenyon Martin Jr./KJ Martin）去重：
 * 若同一球员出现多条变体，优先保留带中文译名、OVR 更高、出场数更多的完整条目，杜绝同队/跨队重复生成。
 */
export function deduplicateEraSnapshotTuples(tuples: EraSnapshotTuple[]): EraSnapshotTuple[] {
  const indexByKey = new Map<string, number>();
  const deduped: EraSnapshotTuple[] = [];

  for (const tuple of tuples) {
    const key = normalizePlayerDedupKey(tuple[0]);
    const existingIdx = indexByKey.get(key);
    if (existingIdx === undefined) {
      indexByKey.set(key, deduped.length);
      deduped.push(tuple);
      continue;
    }
    const prev = deduped[existingIdx];
    const prevHasZh = Boolean(prev[1]?.trim());
    const currHasZh = Boolean(tuple[1]?.trim());
    const shouldReplace =
      (currHasZh && !prevHasZh) ||
      (currHasZh === prevHasZh &&
        (tuple[5] > prev[5] || (tuple[5] === prev[5] && (tuple[8]?.[0] ?? 0) > (prev[8]?.[0] ?? 0))));
    if (shouldReplace) {
      deduped[existingIdx] = tuple;
    }
  }

  return deduped;
}

export interface EraPreset {
  startYear: number;
  seasonLabel: string;
  title: string;
  tagline: string;
  highlights: string;
  capMillions: number;
}

export const ERA_PRESETS: EraPreset[] = [
  {
    startYear: 1984,
    seasonLabel: '1984–85',
    title: '魔鸟争霸 · 飞人初临',
    tagline: '乔丹新秀年空降公牛，魔术师湖人与伯德绿军巅峰对峙（收录 297 位真实 84–85 现役球员与超音速/子弹等历史队名）',
    highlights: '1985 选秀池预告：尤因、卡尔·马龙、克里斯·穆林、乔·杜马斯等 16 位真实新秀',
    capMillions: 3.6,
  },
  {
    startYear: 1991,
    seasonLabel: '1991–92',
    title: '乔丹王朝 · 黄金九零',
    tagline: '公牛卫冕征程开启，大梦、巴克利、滑翔机群雄并起（收录 356 位真实 91–92 现役球员）',
    highlights: '1992 选秀池预告：沙奎尔·奥尼尔、阿朗佐·莫宁、斯普雷维尔等 16 位真实新秀',
    capMillions: 12.5,
  },
  {
    startYear: 1996,
    seasonLabel: '1996–97',
    title: '96 黄金一代 · 紫金初聚',
    tagline: '18 岁新秀科比联手奥尼尔，公牛王朝冲冠、22 英尺短三分线末季（357 位真实球员）',
    highlights: '1997 选秀池预告：蒂姆·邓肯、麦迪、比卢普斯等 16 位真实新秀',
    capMillions: 24.4,
  },
  {
    startYear: 2002,
    seasonLabel: '2002–03',
    title: 'OK 三连冠 · 四大分卫',
    tagline: '科比奥尼尔与 26 岁巅峰邓肯、39 岁奇才乔丹、姚明火箭同台死球铁血对抗（360 位真实球员）',
    highlights: '2003 白金选秀池：勒布朗·詹姆斯、韦德、安东尼、波什等 16 位真实新秀',
    capMillions: 40.3,
  },
  {
    startYear: 2010,
    seasonLabel: '2010–11',
    title: '热火三巨头 · 詹姆斯时代',
    tagline: '26 岁 6 号巅峰詹姆斯空降迈阿密，诺维茨基小牛、卫冕湖人、青涩雷霆三少与年轻库里交锋',
    highlights: '2011 选秀池预告：凯里·欧文、科怀·伦纳德、克莱·汤普森、吉米·巴特勒等 16 位真实新秀',
    capMillions: 58.0,
  },
  {
    startYear: 2015,
    seasonLabel: '2015–16',
    title: '73 胜勇士 · 骑勇史诗',
    tagline: '全票 MVP 库里引爆三分革命，31 岁 23 号骑士詹姆斯、雷霆双少，以及 21 岁字母哥与新秀约基奇！',
    highlights: '2016 选秀池预告：杰伦·布朗、英格拉姆、贾马尔·穆雷、西亚卡姆等 16 位真实新秀',
    capMillions: 70.0,
  },
  {
    startYear: 2018,
    seasonLabel: '2018–19',
    title: '国际新纪元 · 东契奇初临',
    tagline: '19 岁东契奇登陆联盟、24 岁 MVP 字母哥、34 岁湖人詹姆斯、猛龙伦纳德与宇宙勇终章（360 位真实球员）',
    highlights: '2019 选秀池预告：锡安、莫兰特、加兰、希罗等 16 位真实新秀',
    capMillions: 101.9,
  },
  {
    startYear: 2020,
    seasonLabel: '2020–21',
    title: '字母哥首冠 · 篮网三巨头',
    tagline: '约基奇首夺 MVP、杜兰特哈登欧文聚首布鲁克林、字母哥率雄鹿冲击五十年首冠（359 位真实球员）',
    highlights: '2021 选秀池预告：坎宁安、莫布利、巴恩斯、小瓦格纳、申京等 16 位真实新秀',
    capMillions: 109.1,
  },
  {
    startYear: 2023,
    seasonLabel: '2023–24',
    title: '绿军 18 冠 · 文班登陆',
    tagline: '20 岁文班亚马空降马刺、凯尔特人双探花冲冠、东契奇欧文率独行侠杀入总决赛（359 位真实球员）',
    highlights: '2024 选秀池预告：萨尔、里萨谢、卡斯尔、麦凯恩等 16 位真实新秀',
    capMillions: 136.0,
  },
  {
    startYear: 2024,
    seasonLabel: '2024–25',
    title: '实况纯净 0–0 · 雷霆崛起',
    tagline: '100% 真实 2024–25 赛季 0 胜 0 负纯净开局！MVP 亚历山大雷霆、约基奇三双季、东契奇联手 40 岁詹姆斯湖人（360 位真实球员）',
    highlights: '2025 选秀池预告：弗拉格、哈珀、贝利等真实新秀',
    capMillions: 140.6,
  },
  {
    startYear: 2026,
    seasonLabel: '2026–27',
    title: '现代演进新格局',
    tagline: '东契奇湖人、文班马刺、弗拉格独行侠、字母哥热火与 41 岁老将詹姆斯费城冲冠演进格局',
    highlights: '2027 选秀池：最新届全美与欧洲顶级乐透新秀',
    capMillions: 165.0,
  },
];

// 真实 NBA 历史工资帽关键锚点（百万美元）
const HISTORICAL_CAP_ANCHORS: Array<[number, number]> = [
  [1980, 3.0],
  [1984, 3.6],
  [1988, 7.23],
  [1991, 12.5],
  [1996, 24.36],
  [2000, 35.5],
  [2002, 40.27],
  [2008, 58.68],
  [2010, 58.04],
  [2012, 58.04],
  [2015, 70.0],
  [2016, 94.14],
  [2018, 101.87],
  [2019, 109.14],
  [2022, 123.65],
  [2024, 140.59],
  [2026, 164.961],
];

function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * 依据真实 NBA 历史工资帽曲线插值生成任意年份的完整 CBA 红线体系
 */
export function buildHistoricalCapRules(startYear: number): LeagueCapRules {
  let capM = 164.961;
  if (startYear <= HISTORICAL_CAP_ANCHORS[0][0]) {
    capM = HISTORICAL_CAP_ANCHORS[0][1];
  } else if (startYear >= HISTORICAL_CAP_ANCHORS[HISTORICAL_CAP_ANCHORS.length - 1][0]) {
    capM = HISTORICAL_CAP_ANCHORS[HISTORICAL_CAP_ANCHORS.length - 1][1];
  } else {
    for (let i = 0; i < HISTORICAL_CAP_ANCHORS.length - 1; i++) {
      const [y0, c0] = HISTORICAL_CAP_ANCHORS[i];
      const [y1, c1] = HISTORICAL_CAP_ANCHORS[i + 1];
      if (startYear >= y0 && startYear <= y1) {
        const ratio = (startYear - y0) / Math.max(1, y1 - y0);
        capM = c0 + (c1 - c0) * ratio;
        break;
      }
    }
  }

  const salaryCap = Math.round(capM * 1_000_000);
  const seasonLabel = `${startYear}–${String(startYear + 1).slice(-2)}`;
  return {
    seasonLabel,
    salaryCap,
    capFloor: Math.round(salaryCap * 0.9),
    luxuryTax: Math.round(salaryCap * 1.215),
    firstApron: Math.round(salaryCap * 1.267),
    secondApron: Math.round(salaryCap * 1.344),
    fullMle: Math.round(salaryCap * 0.092),
    taxpayerMle: Math.round(salaryCap * 0.037),
    roomMle: Math.round(salaryCap * 0.057),
    bae: Math.round(salaryCap * 0.034),
    maxCashPerSeason: Math.max(150_000, Math.round(salaryCap * 0.045)),
  };
}

/** 关键历史传奇真实效力时段表（杜绝 1996 乔丹去奇才、2002 奥尼尔去太阳、2015 詹姆斯去热火等等分切段错位！） */
const LEGEND_TEAM_STINTS: Record<string, Array<[number, number, string]>> = {
  'Michael Jordan': [[1984, 1998, 'CHI'], [2001, 2003, 'WAS']],
  'Scottie Pippen': [[1987, 1997, 'CHI'], [1998, 1998, 'HOU'], [1999, 2002, 'POR'], [2003, 2004, 'CHI']],
  'Hakeem Olajuwon': [[1984, 2000, 'HOU'], [2001, 2002, 'TOR']],
  'Karl Malone': [[1985, 2002, 'UTA'], [2003, 2004, 'LAL']],
  'Dennis Rodman': [[1986, 1992, 'DET'], [1993, 1994, 'SAS'], [1995, 1997, 'CHI'], [1998, 1998, 'LAL'], [1999, 2000, 'DAL']],
  "Shaquille O'Neal": [[1992, 1995, 'ORL'], [1996, 2003, 'LAL'], [2004, 2007, 'MIA'], [2008, 2008, 'PHX'], [2009, 2009, 'CLE'], [2010, 2011, 'BOS']],
  'LeBron James': [[2003, 2009, 'CLE'], [2010, 2013, 'MIA'], [2014, 2017, 'CLE'], [2018, 2027, 'LAL']],
  'Kevin Durant': [[2007, 2015, 'OKC'], [2016, 2018, 'GSW'], [2019, 2022, 'BKN'], [2023, 2025, 'PHX'], [2026, 2027, 'HOU']],
  'Russell Westbrook': [[2008, 2018, 'OKC'], [2019, 2019, 'HOU'], [2020, 2020, 'WAS'], [2021, 2022, 'LAL'], [2023, 2024, 'LAC'], [2025, 2027, 'DEN']],
  'James Harden': [[2009, 2011, 'OKC'], [2012, 2020, 'HOU'], [2021, 2021, 'BKN'], [2022, 2022, 'PHI'], [2023, 2027, 'LAC']],
  'Kawhi Leonard': [[2011, 2017, 'SAS'], [2018, 2018, 'TOR'], [2019, 2027, 'LAC']],
  'Chris Paul': [[2005, 2010, 'NOP'], [2011, 2016, 'LAC'], [2017, 2018, 'HOU'], [2019, 2019, 'OKC'], [2020, 2022, 'PHX'], [2023, 2023, 'GSW'], [2024, 2026, 'SAS']],
  'Kevin Garnett': [[1995, 2006, 'MIN'], [2007, 2012, 'BOS'], [2013, 2014, 'BKN'], [2015, 2016, 'MIN']],
  'Paul Pierce': [[1998, 2012, 'BOS'], [2013, 2013, 'BKN'], [2014, 2014, 'WAS'], [2015, 2017, 'LAC']],
  'Ray Allen': [[1996, 2002, 'MIL'], [2003, 2006, 'OKC'], [2007, 2011, 'BOS'], [2012, 2014, 'MIA']],
  'Charles Barkley': [[1984, 1991, 'PHI'], [1992, 1995, 'PHX'], [1996, 2000, 'HOU']],
  'Clyde Drexler': [[1983, 1994, 'POR'], [1995, 1998, 'HOU']],
  'Patrick Ewing': [[1985, 1999, 'NYK'], [2000, 2000, 'OKC'], [2001, 2002, 'ORL']],
  'Gary Payton': [[1990, 2002, 'OKC'], [2003, 2003, 'LAL'], [2004, 2004, 'BOS'], [2005, 2007, 'MIA']],
  'Steve Nash': [[1996, 1997, 'PHX'], [1998, 2003, 'DAL'], [2004, 2011, 'PHX'], [2012, 2014, 'LAL']],
  'Jason Kidd': [[1994, 1996, 'DAL'], [1997, 2000, 'PHX'], [2001, 2007, 'BKN'], [2008, 2011, 'DAL'], [2012, 2013, 'NYK']],
  'Allen Iverson': [[1996, 2005, 'PHI'], [2006, 2008, 'DEN'], [2009, 2010, 'PHI']],
  'Tracy McGrady': [[1997, 1999, 'TOR'], [2000, 2003, 'ORL'], [2004, 2009, 'HOU'], [2010, 2013, 'SAS']],
  'Vince Carter': [[1998, 2004, 'TOR'], [2005, 2008, 'BKN'], [2009, 2010, 'ORL'], [2011, 2013, 'DAL'], [2014, 2016, 'MEM'], [2017, 2020, 'ATL']],
  'Carmelo Anthony': [[2003, 2010, 'DEN'], [2011, 2016, 'NYK'], [2017, 2017, 'OKC'], [2018, 2020, 'POR'], [2021, 2022, 'LAL']],
  'Dwight Howard': [[2004, 2011, 'ORL'], [2012, 2012, 'LAL'], [2013, 2015, 'HOU'], [2016, 2018, 'ATL'], [2019, 2022, 'LAL']],
  'Dwyane Wade': [[2003, 2015, 'MIA'], [2016, 2016, 'CHI'], [2017, 2017, 'CLE'], [2018, 2019, 'MIA']],
  'Kyrie Irving': [[2011, 2016, 'CLE'], [2017, 2018, 'BOS'], [2019, 2022, 'BKN'], [2023, 2027, 'DAL']],
  'Anthony Davis': [[2012, 2018, 'NOP'], [2019, 2024, 'LAL'], [2025, 2027, 'DAL']],
  'Pau Gasol': [[2001, 2007, 'MEM'], [2008, 2013, 'LAL'], [2014, 2015, 'CHI'], [2016, 2019, 'SAS']],
  'Kareem Abdul-Jabbar': [[1969, 1974, 'MIL'], [1975, 1989, 'LAL']],
  'Moses Malone': [[1976, 1981, 'HOU'], [1982, 1985, 'PHI'], [1986, 1987, 'WAS'], [1988, 1990, 'ATL'], [1991, 1995, 'MIL']],
  'Dominique Wilkins': [[1982, 1993, 'ATL'], [1994, 1994, 'BOS'], [1995, 1999, 'SAS']],
  'Dikembe Mutombo': [[1991, 1995, 'DEN'], [1996, 2000, 'ATL'], [2001, 2002, 'PHI'], [2004, 2009, 'HOU']],
  'Alonzo Mourning': [[1992, 1994, 'CHA'], [1995, 2008, 'MIA']],
  'Chris Webber': [[1993, 1993, 'GSW'], [1994, 1997, 'WAS'], [1998, 2004, 'SAC'], [2005, 2008, 'PHI']],
  'Grant Hill': [[1994, 1999, 'DET'], [2000, 2006, 'ORL'], [2007, 2011, 'PHX'], [2012, 2013, 'LAC']],
  'Magic Johnson': [[1979, 1991, 'LAL'], [1995, 1995, 'LAL']],
};

const ZERO_ERA_STATS = {
  gp: 0,
  mpg: 0,
  ppg: 0,
  rpg: 0,
  apg: 0,
  spg: 0,
  bpg: 0,
  fgPct: 0,
  tpPct: 0,
  ftPct: 0,
  totalPts: 0,
  totalFgm: 0,
  totalFga: 0,
  totalTpm: 0,
  totalTpa: 0,
  totalFtm: 0,
  totalFta: 0,
};

function parseActiveRange(activeYears: string): [number, number] {
  const m = activeYears.match(/(\d{4})[^\d]+(\d{4}|现役|至今|present)/i);
  if (!m) {
    const firstYear = activeYears.match(/(\d{4})/);
    return firstYear ? [Number(firstYear[1]), 2027] : [1980, 2026];
  }
  const s = Number(m[1]);
  const e = /\d{4}/.test(m[2]) ? Number(m[2]) : 2027;
  return [s, e];
}

const ROLE_FIRST_NAMES = ['雷吉', '马库斯', '德里克', '凯文', '安东尼', '克里斯', '拉里', '特里', '杰罗姆', '肖恩', '蒂姆', '达里尔', '布莱恩', '罗恩', '肯尼', '丹尼', '格雷格', '迈克', '托尼', '佩顿', '阿隆', '杰森', '达蒙', '里克', '弗农', '奥蒂斯', '塞德里克', '拜伦', '米奇', '德尔'];
const ROLE_LAST_NAMES = ['哈珀', '约翰逊', '威廉姆斯', '戴维斯', '史密斯', '格兰特', '埃利斯', '科尔', '霍里', '鲍文', '巴蒂尔', '阿姆斯特朗', '米勒', '琼斯', '布朗', '格林', '怀特', '杰克逊', '赖斯', '西格玛', '梅森', '霍金斯', '钱伯斯', '坎贝尔', '吉尔', '马歇尔', '波西', '库里', '纽曼', '帕克斯'];

/** 标志巨星真实年代背号映射（如 2010 热火 #6 詹姆斯 vs 2015 骑士 #23 詹姆斯；1996/2002 #8 科比 vs 2010/2015 #24 科比） */
function resolveIconicEraJersey(englishName: string, teamId: string, startYear: number, fallbackSeed: number): number {
  if (englishName === 'LeBron James') return teamId === 'MIA' ? 6 : 23;
  if (englishName === 'Kobe Bryant') return startYear <= 2005 ? 8 : 24;
  if (englishName === "Shaquille O'Neal") return teamId === 'LAL' ? 34 : teamId === 'BOS' ? 36 : 32;
  if (englishName === 'Kevin Garnett') return teamId === 'BOS' ? 5 : 21;
  if (englishName === 'Dennis Rodman') return teamId === 'CHI' ? 91 : 10;
  if (englishName === 'Kyrie Irving') return teamId === 'CLE' ? 2 : 11;
  if (englishName === 'Carmelo Anthony') return teamId === 'NYK' ? 7 : 15;
  if (englishName === 'Ray Allen') return teamId === 'BOS' ? 20 : 34;
  const fixed: Record<string, number> = {
    'Michael Jordan': 23,
    'Scottie Pippen': 33,
    'Magic Johnson': 32,
    'Larry Bird': 33,
    'Kareem Abdul-Jabbar': 33,
    'Stephen Curry': 30,
    'Klay Thompson': 11,
    'Draymond Green': 23,
    'Kevin Durant': 35,
    'Russell Westbrook': 0,
    'James Harden': 13,
    'Kawhi Leonard': 2,
    'Tim Duncan': 21,
    'Dirk Nowitzki': 41,
    'Giannis Antetokounmpo': 34,
    'Nikola Jokic': 15,
    'Luka Doncic': 77,
    'Hakeem Olajuwon': 34,
    'Charles Barkley': 34,
    'Karl Malone': 32,
    'John Stockton': 12,
    'Patrick Ewing': 33,
    'David Robinson': 50,
    'Isiah Thomas': 11,
    'Allen Iverson': 3,
    'Dwyane Wade': 3,
    'Chris Paul': 3,
    'Steve Nash': 13,
    'Jason Kidd': 5,
    'Yao Ming': 11,
    'Tracy McGrady': 1,
    'Vince Carter': 15,
    'Reggie Miller': 31,
    'Paul Pierce': 34,
    'Anthony Davis': 23,
    'Dwight Howard': 12,
    'Derrick Rose': 1,
    'Damian Lillard': 0,
    'Chris Bosh': 1,
    'Pau Gasol': 16,
    'Manu Ginobili': 20,
    'Tony Parker': 9,
    'Kevin Love': 0,
    'Andre Iguodala': 9,
    'Jimmy Butler': 21,
    'Paul George': 13,
    'Joel Embiid': 21,
    'Jayson Tatum': 0,
    'Devin Booker': 1,
    'Donovan Mitchell': 45,
    'Trae Young': 11,
    'Shai Gilgeous-Alexander': 2,
  };
  return fixed[englishName] ?? ((Math.abs(fallbackSeed) % 88) + 1);
}

/** 关键历史豪门真实年代传奇主帅 */
function resolveHistoricalEraCoach(
  teamId: string,
  startYear: number,
  fallback: TeamCoach
): TeamCoach {
  const mk = (
    name: string,
    englishName: string,
    specialtyLabel: string,
    preferredOffense: TeamCoach['preferredOffense'],
    preferredDefense: TeamCoach['preferredDefense'],
    philosophy: string,
    grade: TeamCoach['offenseGrade'] = 'A+'
  ): TeamCoach => ({
    ...fallback,
    name,
    englishName,
    specialtyLabel,
    offenseGrade: grade,
    defenseGrade: grade,
    preferredOffense,
    preferredDefense,
    synergyBonus: 0.025,
    philosophy,
  });

  if (teamId === 'CHI' && startYear >= 1989 && startYear <= 1997) {
    return mk('菲尔·杰克逊', 'Phil Jackson', '三角进攻禅师教头', 'motion', 'switch-everything', '以三角进攻释放外线超巨与锋线无球切入，兼具总决赛级高压防守纪律。');
  }
  if (teamId === 'LAL' && startYear >= 1999 && startYear <= 2010) {
    return mk('菲尔·杰克逊', 'Phil Jackson', '三角进攻十冠教头', 'post-centric', 'pack-paint', '最大化 OK 组合与科比·加索尔双塔的低位威慑，掌控季后赛慢节奏阵地战。');
  }
  if (teamId === 'LAL' && startYear >= 1981 && startYear <= 1989) {
    return mk('帕特·莱利', 'Pat Riley', 'Showtime 快攻宗师', 'seven-seconds', 'switch-everything', '魔术师领衔全速反击与高压防守，打造八十年代最具观赏性的 Showtime 湖人。');
  }
  if (teamId === 'MIA' && startYear >= 1995 && startYear <= 2007) {
    return mk('帕特·莱利', 'Pat Riley', '热火铁血文化教父', 'post-centric', 'pack-paint', '寸土必争的身体对抗与铁桶禁区护框，奠定迈阿密热火铁血硬汉基因。');
  }
  if (teamId === 'MIA' && startYear >= 2008) {
    return mk('埃里克·斯波尔斯特拉', 'Erik Spoelstra', '冠军级战术变阵大师', 'pace-and-space', 'switch-everything', '以三巨头位置模糊化与无限换防引领联盟小球与空间潮流。');
  }
  if (teamId === 'BOS' && startYear >= 1983 && startYear <= 1987) {
    return mk('K.C.·琼斯', 'K.C. Jones', '绿军传切王朝主帅', 'motion', 'pack-paint', '围绕伯德、麦克海尔与帕里什打造历史顶级的无私传切与前场统治力。');
  }
  if (teamId === 'BOS' && startYear >= 2007 && startYear <= 2012) {
    return mk('道格·里弗斯', 'Doc Rivers', '绿军三巨头冠军主帅', 'balanced', 'pack-paint', '依托加内特防线中枢与精准战术边线球，打造东部顶级铁血豪强。');
  }
  if (teamId === 'BOS' && startYear >= 2013 && startYear <= 2020) {
    return mk('布拉德·史蒂文斯', 'Brad Stevens', '学院派空间战术鬼才', 'pace-and-space', 'switch-everything', '高效外线手递手与全员换防体系，激发年轻双探花与小个后卫潜能。');
  }
  if (teamId === 'DET' && startYear >= 1983 && startYear <= 1991) {
    return mk('查克·戴利', 'Chuck Daly', '坏孩子军团铁血教头', 'balanced', 'pack-paint', '以强硬身体对抗与“乔丹法则”锁死超级巨星，两连冠威震联盟。');
  }
  if (teamId === 'SAS' && startYear >= 1996) {
    return mk('格雷格·波波维奇', 'Gregg Popovich', '五冠动态传切宗师', startYear >= 2012 ? 'motion' : 'post-centric', 'drop-coverage', '从双塔低位到极致团队转移球，二十年如一日的攻防纪律与总冠军基因。');
  }
  if (teamId === 'GSW' && startYear >= 2014) {
    return mk('史蒂夫·科尔', 'Steve Kerr', '传切空间五小教父', 'motion', 'switch-everything', '解放水花兄弟无球掩护与格林高位发牌，以死亡五小掀起现代三分革命。');
  }
  if (teamId === 'CLE' && startYear >= 2015 && startYear <= 2017) {
    return mk('泰伦·卢', 'Tyronn Lue', '巨星点名季后赛名帅', 'pace-and-space', 'switch-everything', '围绕詹姆斯与欧文拉开一星四射空间，擅长系列赛针对性错位点名。');
  }
  if (teamId === 'DAL' && startYear >= 2008 && startYear <= 2020) {
    return mk('里克·卡莱尔', 'Rick Carlisle', '挡拆空间进攻大师', 'pick-and-roll', 'zone-2-3', '以精妙挡拆外弹与 2-3 联防变阵率领小牛 2011 封王，并亲手培养东契奇。');
  }
  if (teamId === 'UTA' && startYear >= 1988 && startYear <= 2010) {
    return mk('杰里·斯隆', 'Jerry Sloan', '铁血挡拆终身教头', 'pick-and-roll', 'pack-paint', '将斯托克顿与马龙的挡拆打磨到炉火纯青，二十三年铁血稳健如磐石。');
  }
  if (teamId === 'HOU' && startYear >= 1992 && startYear <= 2002) {
    return mk('鲁迪·汤姆贾诺维奇', 'Rudy Tomjanovich', '一星四射低位冠军帅', 'post-centric', 'drop-coverage', '“永远不要低估一颗总冠军的心”——围绕奥拉朱旺低位辐射外线射手群。');
  }
  if (teamId === 'HOU' && startYear >= 2016 && startYear <= 2019) {
    return mk('迈克·德安东尼', "Mike D'Antoni", '极致魔球跑轰大师', 'pace-and-space', 'switch-everything', '释放哈登历史级单打与魔球三分火力，全员无限换防正面硬刚宇宙勇。');
  }
  if (teamId === 'SAC' && startYear >= 1998 && startYear <= 2005) {
    return mk('里克·阿德尔曼', 'Rick Adelman', '普林斯顿华丽进攻帅', 'motion', 'drop-coverage', '以普林斯顿高位策应让韦伯、迪瓦茨与佩贾打出联盟最具美感的团队篮球。');
  }
  if (teamId === 'TOR' && startYear === 2018) {
    return mk('尼克·纳斯', 'Nick Nurse', '冠军级防守变阵狂人', 'pace-and-space', 'switch-everything', '大胆启用 Box-and-1 与长臂锋线轮转，率领伦纳德与猛龙夺下队史首冠。');
  }
  if (teamId === 'MIL' && startYear >= 2018 && startYear <= 2022) {
    return mk('迈克·布登霍尔泽', 'Mike Budenholzer', '一星四射沉退体系名帅', 'pace-and-space', 'drop-coverage', '以空间五号位清空禁区，将字母哥的篮下摧毁力与联盟第一护框发挥到极致。');
  }
  if (teamId === 'LAC' && startYear >= 2013 && startYear <= 2019) {
    return mk('道格·里弗斯', 'Doc Rivers', '空接之城挡拆名帅', 'pick-and-roll', 'drop-coverage', '主打保罗与双塔的高位挡拆空接与外线无球掩护战术。', 'A');
  }
  if (teamId === 'OKC' && startYear >= 2010 && startYear <= 2015) {
    return mk(startYear >= 2015 ? '比利·多诺万' : '斯科特·布鲁克斯', startYear >= 2015 ? 'Billy Donovan' : 'Scott Brooks', '雷霆双少快攻教头', 'pick-and-roll', 'switch-everything', '依托杜兰特与威少的历史级天赋与锋线运动能力掀起转换风暴。', 'A');
  }
  if (startYear >= 2023) {
    return fallback;
  }

  return {
    ...fallback,
    name: `${teamId} 时代主帅`,
    englishName: `${teamId} Era Head Coach`,
    philosophy:
      startYear <= 1998
        ? '强调低位强攻、半场对抗与铁血禁区护框。'
        : startYear <= 2012
          ? '主打双核高位挡拆与中距离单打终结。'
          : '提速转换与外线空间拉开并重的攻防体系。',
  };
}

/** 依据单赛季真实六维属性与三项技术统计，为真实历史球员派生贴合该年代打法的 2K27 徽章种子 */
function pickBadgeIdsForRealEraPlayer(
  pos: Position,
  ratings: PlayerRatings,
  ovr: number,
  threePct: number,
  threePar: number,
  ftar: number
): string[] {
  const ids: string[] = [];
  if (ovr >= 91) ids.push('clutch');
  if (ratings.finishing >= 88 && ratings.athleticism >= 86) ids.push('posterizer', 'slasher');
  else if (ratings.finishing >= 86 && (pos === 'C' || pos === 'PF')) ids.push('post_powerhouse', 'hook_specialist');
  else if (ratings.finishing >= 84) ids.push('layup_mixmaster');

  if (ratings.shooting >= 91 && threePar >= 28 && threePct >= 37) {
    ids.push('limitless_range', 'deadeye', 'set_shot');
  } else if (ratings.shooting >= 85 && threePct >= 34) {
    ids.push('deadeye', 'set_shot');
  } else if (ratings.shooting >= 84 && threePar < 20) {
    ids.push('post_fade_phenom', 'shifty_shooter');
  }

  if (ratings.playmaking >= 90) ids.push('floor_general', 'versatile_visionary', 'unpluckable');
  else if (ratings.playmaking >= 82) ids.push('pnr_maestro', 'unpluckable');

  if (ratings.defense >= 88 && (pos === 'C' || pos === 'PF')) ids.push('rim_protector', 'immovable_enforcer');
  else if (ratings.defense >= 86) ids.push('lockdown', 'glove');
  else if (ratings.defense >= 81 && ratings.shooting >= 82 && threePar >= 25) ids.push('three_and_d');

  if (ratings.rebounding >= 88) ids.push('glass_cleaner', 'boxout_beast');
  if (ftar >= 38 && ratings.finishing >= 82 && !ids.includes('slasher')) ids.push('slasher');

  if (ids.length === 0) {
    ids.push(
      pos === 'C' || pos === 'PF'
        ? 'glass_cleaner'
        : pos === 'PG'
          ? 'pnr_maestro'
          : 'set_shot'
    );
  }
  return Array.from(new Set(ids)).slice(0, 6);
}

function buildRealEraPlayerFromSnapshot(
  tuple: EraSnapshotTuple,
  startYear: number,
  capRules: LeagueCapRules,
  rand: () => number,
  dataSource = 'FiveThirtyEight CC-BY 4.0'
): Player {
  const [englishName, zhRaw, teamId, pos, age, ovr, pot, r6, st] = tuple;
  const [fin, sht, ply, def, reb, ath] = r6;
  const [gp, mpg, ppg, rpg, apg, tsPct, threePct, usgPct, threePar, ftar, raptorWar] = st;

  const seasonLabel = `${startYear}–${String(startYear + 1).slice(-2)}`;
  const legendMeta = LEGEND_BY_DEDUP_KEY.get(normalizePlayerDedupKey(englishName));
  const displayName = resolveHistoricalZhName(englishName, zhRaw) || legendMeta?.name || englishName;
  const ratings: PlayerRatings = {
    finishing: fin,
    shooting: sht,
    playmaking: ply,
    defense: def,
    rebounding: reb,
    athleticism: ath,
  };

  // 按当年工资帽比例计算真实年薪（顶薪占工资帽 26–32%，角色底薪占 2.5–6%）
  const capShare =
    ovr >= 88
      ? Math.min(0.32, 0.20 + ((ovr - 88) / 11) * 0.12)
      : Math.max(0.024, 0.03 + ((ovr - 69) / 19) * 0.16);
  const salary = Math.max(120_000, Math.round((capRules.salaryCap * capShare) / 10_000) * 10_000);
  const yearsRem = age <= 22 ? 3 + Math.floor(rand() * 2) : 1 + Math.floor(rand() * 4);

  const heightStr =
    pos === 'C' ? '2.12m' : pos === 'PF' ? '2.05m' : pos === 'SF' ? '2.01m' : pos === 'SG' ? '1.96m' : '1.90m';
  const weightKg = pos === 'C' ? 114 : pos === 'PF' ? 106 : pos === 'SF' ? 100 : pos === 'SG' ? 94 : 87;

  const badgeIds = pickBadgeIdsForRealEraPlayer(pos, ratings, ovr, threePct, threePar, ftar);
  const traits = buildBadgesForProfile(badgeIds, ovr, ratings, pos, heightStr);

  // 依据该球员该赛季真实 3PAr / FTAr / 投篮命中率 构建高度还原的球风倾向与热区
  const threePtPctTend = Math.max(
    6,
    Math.min(96, Math.round(threePar * 1.48 + (threePct >= 38 && threePar >= 18 ? 10 : 0)))
  );
  const drivePctTend = Math.max(
    22,
    Math.min(95, Math.round(fin * 0.56 + ath * 0.24 + Math.min(45, ftar) * 0.32 - threePar * 0.2))
  );
  const passPctTend = Math.max(18, Math.min(96, Math.round(ply * 0.92 - 4)));
  const drawFoulTend = Math.max(22, Math.min(95, Math.round(28 + ftar * 1.1)));

  const hasThreeThreat = threePar >= 18 && threePct >= 34;
  const hotZones: Player['hotZones'] = {
    rim: fin >= 86 ? 'hot' : fin <= 68 ? 'cold' : 'neutral',
    midRange: sht >= 85 ? 'hot' : sht <= 65 ? 'cold' : 'neutral',
    leftCorner: hasThreeThreat && threePct >= 36 ? 'hot' : threePar < 8 ? 'cold' : 'neutral',
    rightCorner: hasThreeThreat && threePct >= 36.5 ? 'hot' : threePar < 8 ? 'cold' : 'neutral',
    topArc: threePar >= 28 && threePct >= 37.5 ? 'hot' : threePar < 10 ? 'cold' : 'neutral',
  };

  const clampSys = (v: number) => Math.max(58, Math.min(99, Math.round(v)));
  const systemProficiency: Player['systemProficiency'] = {
    'pace-and-space': clampSys(sht * 0.58 + ath * 0.2 + ply * 0.14 + (threePar >= 25 ? 8 : -4)),
    motion: clampSys(ply * 0.42 + sht * 0.36 + ath * 0.22),
    'pick-and-roll': clampSys(ply * 0.4 + fin * 0.38 + sht * 0.22),
    'post-centric': clampSys(fin * 0.52 + reb * 0.26 + (pos === 'C' || pos === 'PF' ? 14 : -3) + (startYear <= 2004 ? 4 : 0)),
    'seven-seconds': clampSys(ath * 0.55 + fin * 0.25 + sht * 0.2),
    balanced: clampSys((fin + sht + ply + def) / 4 + 4),
  };

  let archetype = '攻守均衡时代轮换';
  if (ovr >= 94 && sht >= 95 && threePar >= 40) archetype = `${seasonLabel} 划时代三分核武器`;
  else if (ovr >= 93 && fin >= 93 && ply >= 90) archetype = `${seasonLabel} 历史级全能巨星`;
  else if (ovr >= 92 && def >= 90 && (pos === 'C' || pos === 'PF')) archetype = `${seasonLabel} 禁区统治级神兽`;
  else if (ovr >= 91 && fin >= 90 && sht >= 84) archetype = `${seasonLabel} 无解单打得分机器`;
  else if (pot >= 95 && age <= 22 && ovr < 88) archetype = `${seasonLabel} 未来名人堂超新星`;
  else if (age >= 36 && ovr >= 76 && legendMeta) archetype = `${seasonLabel} 传奇老将黄昏巡演`;
  else if (sht >= 87 && threePar >= 32) archetype = '外线冷血空间射手';
  else if (def >= 87 && (pos === 'C' || pos === 'PF')) archetype = '禁飞区铁血护框大闸';
  else if (ply >= 86) archetype = '传统球场指挥官';
  else if (def >= 85) archetype = '外线铁血防守专家';

  // 若属 106 名宿库，按 startYear 真实切算截至当年的生涯荣誉（杜绝 1984 新秀乔丹显示 6 冠或 2010 热火詹姆斯提前拿冠！）
  let rings = 0;
  let allStars = 0;
  let allNba = 0;
  if (legendMeta) {
    const [careerStart, careerEnd] = parseActiveRange(legendMeta.activeYears);
    const yearsDone = Math.max(0, startYear - careerStart);
    const careerSpan = Math.max(4, careerEnd - careerStart);
    const prog = Math.min(1, yearsDone / careerSpan);
    allStars = Math.min(legendMeta.allStars, Math.floor(yearsDone * 0.72));
    allNba = Math.min(legendMeta.allStars, Math.floor(yearsDone * 0.58));
    // 精确关键巨星截至 startYear 的真实夺冠数
    if (englishName === 'LeBron James') {
      rings = startYear >= 2020 ? 4 : startYear >= 2016 ? 3 : startYear >= 2013 ? 2 : startYear >= 2012 ? 1 : 0;
    } else if (englishName === 'Michael Jordan') {
      rings = startYear >= 1998 ? 6 : startYear >= 1997 ? 5 : startYear >= 1996 ? 4 : startYear >= 1993 ? 3 : startYear >= 1992 ? 2 : startYear >= 1991 ? 1 : 0;
    } else if (englishName === 'Kobe Bryant') {
      rings = startYear >= 2010 ? 5 : startYear >= 2009 ? 4 : startYear >= 2002 ? 3 : startYear >= 2001 ? 2 : startYear >= 2000 ? 1 : 0;
    } else if (englishName === 'Stephen Curry') {
      rings = startYear >= 2022 ? 4 : startYear >= 2018 ? 3 : startYear >= 2017 ? 2 : startYear >= 2015 ? 1 : 0;
    } else if (englishName === 'Tim Duncan') {
      rings = startYear >= 2014 ? 5 : startYear >= 2007 ? 4 : startYear >= 2005 ? 3 : startYear >= 2003 ? 2 : startYear >= 1999 ? 1 : 0;
    } else if (englishName === "Shaquille O'Neal") {
      rings = startYear >= 2006 ? 4 : startYear >= 2002 ? 3 : startYear >= 2001 ? 2 : startYear >= 2000 ? 1 : 0;
    } else {
      rings = Math.min(legendMeta.championships, Math.floor(legendMeta.championships * Math.max(0, prog - 0.15)));
    }
  }

  let nameHash = 2166136261;
  for (let i = 0; i < englishName.length; i++) {
    nameHash ^= englishName.charCodeAt(i);
    nameHash = Math.imul(nameHash, 16777619);
  }
  const slug = englishName.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
  const jersey = resolveIconicEraJersey(englishName, teamId, startYear, nameHash);

  return {
    id: `era-${startYear}-${slug}`,
    name: displayName,
    englishName,
    teamId,
    age,
    position: pos,
    archetype,
    height: heightStr,
    weightKg,
    jersey,
    ovr,
    pot,
    durability: Math.max(72, Math.min(96, Math.round(78 + (gp / 82) * 16 - Math.max(0, age - 33) * 1.2))),
    ratings,
    traits,
    hotZones,
    tendencies: {
      drivePct: drivePctTend,
      threePtPct: threePtPctTend,
      passPct: passPctTend,
      drawFoulPct: drawFoulTend,
    },
    systemProficiency,
    morale: 84,
    fatigue: 6,
    injury: null,
    role: ovr >= 90 ? 'franchise' : ovr >= 80 ? 'starter' : ovr >= 74 ? 'rotation' : 'bench',
    contract: {
      currentSalary: salary,
      yearsRemaining: yearsRem,
      annualSalaries: Array.from({ length: yearsRem }, (_, k) =>
        Math.round(salary * Math.pow(1.055, k))
      ),
      birdRights: age >= 23 ? 'full' : 'early',
      noTradeClause: ovr >= 93 && age >= 28,
    },
    stats: { ...ZERO_ERA_STATS },
    eraVersionTag: seasonLabel,
    historicalBaseline: {
      seasonLabel,
      teamAbbr: teamId,
      age,
      gp,
      mpg,
      ppg,
      rpg,
      apg,
      tsPct,
      threePct,
      usgPct,
      raptorWar,
      dataSource,
    },
    bio: legendMeta
      ? `${seasonLabel} 时代真实快照（${age} 岁 · 真实季均 ${ppg} 分 ${rpg} 板 ${apg} 助 · TS ${tsPct}% · WAR ${raptorWar}）：${legendMeta.scoutingBio}`
      : `${seasonLabel} 赛季真实 NBA 球员（${teamId} · ${age} 岁 · 真实季均 ${ppg} 分 ${rpg} 板 ${apg} 助 · 真实命中率 ${tsPct}% · 数据来源 ${dataSource}）。`,
    allStarAppearances: allStars,
    allNbaSelections: allNba,
    rings,
  };
}

function buildEraLegendPlayer(
  legend: HistoricalPlayer,
  startYear: number,
  capRules: LeagueCapRules,
  teamId: string,
  rand: () => number
): Player {
  const [careerStart, careerEnd] = parseActiveRange(legend.activeYears);
  const yearsInLeague = Math.max(0, startYear - careerStart);
  const age = Math.min(41, Math.max(19, 20 + yearsInLeague));
  const span = Math.max(4, careerEnd - careerStart);
  const progress = yearsInLeague / span;

  // 真实成长/巅峰/衰退曲线：新秀期略低但保持顶级潜力，黄金期 25–31 岁满状态
  let ovrPenalty = 0;
  if (yearsInLeague === 0) ovrPenalty = 6;
  else if (yearsInLeague === 1) ovrPenalty = 3;
  else if (progress > 0.82) ovrPenalty = Math.round((progress - 0.82) * 32);

  const ovr = Math.max(76, Math.min(99, legend.peakOvr - ovrPenalty));
  const pot = Math.max(ovr, Math.min(99, legend.peakOvr));

  // 按当年工资帽比例计算真实年薪（顶薪占工资帽 26–32%）
  const capShare = Math.min(0.32, Math.max(0.06, 0.08 + ((ovr - 76) / 23) * 0.24));
  const salary = Math.max(180_000, Math.round((capRules.salaryCap * capShare) / 10_000) * 10_000);
  const yearsRem = yearsInLeague <= 2 ? 4 : 2 + Math.floor(rand() * 3);

  const badgeIds =
    legend.position === 'PG'
      ? ['floor_general', 'clutch', 'ankle_assassin', 'unpluckable']
      : legend.position === 'SG'
        ? ['clutch', 'post_fade_phenom', 'deadeye', 'posterizer']
        : legend.position === 'SF'
          ? ['clutch', 'lockdown', 'three_and_d', 'slasher']
          : legend.position === 'PF'
            ? ['rim_protector', 'glass_cleaner', 'post_powerhouse', 'immovable_enforcer']
            : ['rim_protector', 'glass_cleaner', 'post_powerhouse', 'hook_specialist'];

  const heightStr =
    legend.position === 'C' ? '2.13m' : legend.position === 'PF' ? '2.06m' : legend.position === 'SF' ? '2.01m' : '1.94m';
  const traits = buildBadgesForProfile(badgeIds, ovr, legend.ratings, legend.position, heightStr);

  const scaleFactor = ovr / Math.max(75, legend.peakOvr);

  return {
    id: `era-${startYear}-${legend.id}`,
    name: legend.name,
    englishName: legend.englishName,
    teamId,
    age,
    position: legend.position,
    archetype: `${startYear} 时代核心 · ${legend.accoladesSummary.split('·')[0]?.trim() ?? '传奇球星'}`,
    height: legend.position === 'C' ? '2.13m' : legend.position === 'PF' ? '2.06m' : legend.position === 'SF' ? '2.01m' : '1.94m',
    weightKg: legend.position === 'C' ? 115 : 97,
    jersey: ((legend.id.charCodeAt(0) * 7 + yearsInLeague) % 88) + 1,
    ovr,
    pot,
    durability: 90,
    ratings: {
      finishing: Math.max(55, Math.min(99, Math.round(legend.ratings.finishing * scaleFactor))),
      shooting: Math.max(52, Math.min(99, Math.round(legend.ratings.shooting * scaleFactor))),
      playmaking: Math.max(50, Math.min(99, Math.round(legend.ratings.playmaking * scaleFactor))),
      defense: Math.max(55, Math.min(99, Math.round(legend.ratings.defense * scaleFactor))),
      rebounding: Math.max(48, Math.min(99, Math.round(legend.ratings.rebounding * scaleFactor))),
      athleticism: Math.max(55, Math.min(99, Math.round(legend.ratings.athleticism * scaleFactor))),
    },
    traits,
    hotZones: {
      rim: 'hot',
      midRange: 'hot',
      leftCorner: startYear >= 2012 && legend.position !== 'C' ? 'hot' : 'neutral',
      rightCorner: startYear >= 2012 && legend.position !== 'C' ? 'hot' : 'neutral',
      topArc: legend.ratings.shooting >= 84 ? 'hot' : 'neutral',
    },
    tendencies: {
      drivePct: startYear < 2005 ? 74 : 66,
      threePtPct: startYear < 1995 ? 28 : startYear < 2012 ? 48 : 68,
      passPct: 60,
      drawFoulPct: 70,
    },
    systemProficiency: {
      'pace-and-space': startYear >= 2012 ? 89 : 78,
      motion: 88,
      'pick-and-roll': 87,
      'post-centric': startYear <= 2005 ? 92 : 80,
      'seven-seconds': 84,
      balanced: 90,
    },
    morale: 86,
    fatigue: 8,
    injury: null,
    role: ovr >= 90 ? 'franchise' : ovr >= 82 ? 'starter' : 'rotation',
    contract: {
      currentSalary: salary,
      yearsRemaining: yearsRem,
      annualSalaries: Array.from({ length: yearsRem }, (_, k) =>
        Math.round(salary * Math.pow(1.06, k))
      ),
      birdRights: yearsInLeague >= 3 ? 'full' : 'early',
      noTradeClause: ovr >= 94 && yearsInLeague >= 6,
    },
    stats: { ...ZERO_ERA_STATS },
    bio: `${startYear}–${String(startYear + 1).slice(-2)} 时代真实在役传奇（生涯 ${legend.activeYears}）：${legend.scoutingBio}`,
    allStarAppearances: Math.min(legend.allStars, Math.floor(yearsInLeague * 0.7)),
    allNbaSelections: Math.min(legend.allStars, Math.floor(yearsInLeague * 0.55)),
    rings: Math.min(legend.championships, Math.floor(yearsInLeague * 0.25)),
  };
}

function buildGeneratedRolePlayer(
  id: string,
  teamId: string,
  pos: Position,
  tierOvr: number,
  startYear: number,
  capRules: LeagueCapRules,
  rand: () => number,
  usedNames?: Set<string>
): Player {
  let fullName = '';
  for (let attempt = 0; attempt < 30; attempt++) {
    const fn = ROLE_FIRST_NAMES[Math.floor(rand() * ROLE_FIRST_NAMES.length)];
    const ln = ROLE_LAST_NAMES[Math.floor(rand() * ROLE_LAST_NAMES.length)];
    const cand = `${fn}·${ln}`;
    if (!usedNames || !usedNames.has(cand)) {
      fullName = cand;
      usedNames?.add(cand);
      break;
    }
  }
  if (!fullName) {
    const fn = ROLE_FIRST_NAMES[Math.floor(rand() * ROLE_FIRST_NAMES.length)];
    const ln = ROLE_LAST_NAMES[Math.floor(rand() * ROLE_LAST_NAMES.length)];
    fullName = `${fn}·${ln}二世`;
    usedNames?.add(fullName);
  }
  const age = 21 + Math.floor(rand() * 12);
  const ovr = Math.max(70, Math.min(89, tierOvr + Math.floor((rand() - 0.45) * 6)));
  const pot = Math.min(94, Math.max(ovr, ovr + (age <= 24 ? Math.floor(rand() * 9) : 0)));
  const capShare = Math.max(0.025, Math.min(0.2, 0.03 + ((ovr - 70) / 20) * 0.14));
  const salary = Math.max(120_000, Math.round((capRules.salaryCap * capShare) / 10_000) * 10_000);
  const years = 1 + Math.floor(rand() * 4);
  const roleRatings = {
    finishing: Math.min(92, ovr + (pos === 'C' || pos === 'PF' ? 4 : -1)),
    shooting: Math.min(92, ovr + (pos === 'SG' || pos === 'SF' ? 3 : pos === 'C' ? -8 : 1)),
    playmaking: Math.min(92, ovr + (pos === 'PG' ? 6 : -6)),
    defense: Math.min(92, ovr + (pos === 'C' || pos === 'SF' ? 2 : 0)),
    rebounding: Math.min(92, ovr + (pos === 'C' ? 8 : pos === 'PF' ? 5 : -8)),
    athleticism: Math.min(92, ovr + 1),
  };
  const roleTraits = buildBadgesForProfile(
    pos === 'C' ? ['rim_protector', 'glass_cleaner'] : pos === 'PG' ? ['pnr_maestro', 'unpluckable'] : ['three_and_d', 'corner_specialist'],
    ovr,
    roleRatings,
    pos
  );

  return {
    id,
    name: fullName,
    englishName: `${fullName} (${startYear})`,
    teamId,
    age,
    position: pos,
    archetype:
      pos === 'C'
        ? '强硬护框蓝领中锋'
        : pos === 'PG'
          ? '稳健控场指挥官'
          : '攻守均衡锋卫轮换',
    height: pos === 'C' ? '2.11m' : pos === 'PF' ? '2.04m' : '1.96m',
    weightKg: pos === 'C' ? 112 : 95,
    jersey: 1 + Math.floor(rand() * 94),
    ovr,
    pot,
    durability: 84 + Math.floor(rand() * 12),
    ratings: roleRatings,
    traits: roleTraits,
    hotZones: {
      rim: 'neutral',
      midRange: 'neutral',
      leftCorner: pos === 'SG' || pos === 'SF' ? 'hot' : 'neutral',
      rightCorner: 'neutral',
      topArc: 'neutral',
    },
    tendencies: {
      drivePct: 58,
      threePtPct: startYear < 2005 ? 36 : 58,
      passPct: 54,
      drawFoulPct: 52,
    },
    systemProficiency: {
      'pace-and-space': startYear >= 2012 ? 84 : 76,
      motion: 82,
      'pick-and-roll': 82,
      'post-centric': startYear <= 2005 ? 85 : 78,
      'seven-seconds': 80,
      balanced: 84,
    },
    morale: 82,
    fatigue: 6,
    injury: null,
    role: ovr >= 81 ? 'starter' : 'rotation',
    contract: {
      currentSalary: salary,
      yearsRemaining: years,
      annualSalaries: Array.from({ length: years }, (_, k) =>
        Math.round(salary * Math.pow(1.05, k))
      ),
      birdRights: years >= 3 ? 'full' : 'none',
    },
    stats: { ...ZERO_ERA_STATS },
    bio: `${startYear}–${String(startYear + 1).slice(-2)} 赛季实力派轮换球员。`,
  };
}

/**
 * 构建指定历史年份的真实下届新秀球探池（优先读取自动提取的 1980–2024 每届 16 位真实 NBA 新秀档案，
 * 并与 106 名宿库合并去重，彻底告别“前 3 人真球星、后面全假人”！）
 */
// 2025 / 2026 真实顶流新秀补充库（当 historicalDraftClasses.json 仅收录至 2024 时无缝衔接 2025 弗拉格届与 2026 迪班萨届！）
const MODERN_REAL_DRAFT_COHORTS: Record<
  number,
  Array<[string, string, Position, number, number, number]>
> = {
  2025: [
    ['Cooper Flagg', '库珀·弗拉格', 'PF', 18, 84, 97],
    ['Dylan Harper', '迪伦·哈珀', 'PG', 19, 82, 95],
    ['Ace Bailey', '艾斯·贝利', 'SF', 18, 81, 95],
    ['VJ Edgecombe', 'V.J. 埃奇科姆', 'SG', 19, 80, 93],
    ['Tre Johnson', '特雷·约翰逊', 'SG', 19, 79, 91],
    ['Kasparas Jakucionis', '卡斯帕拉斯·雅库乔尼斯', 'PG', 19, 78, 90],
    ['Kon Knueppel', '康·克努佩尔', 'SF', 19, 78, 89],
    ['Khaman Maluach', '卡曼·马鲁阿奇', 'C', 18, 77, 91],
    ['Jeremiah Fears', '杰里迈亚·菲尔斯', 'PG', 18, 77, 90],
    ['Derik Queen', '德里克·奎因', 'C', 20, 78, 89],
  ],
  2026: [
    ['AJ Dybantsa', 'A.J. 迪班萨', 'SF', 19, 84, 97],
    ['Cameron Boozer', '卡梅隆·布泽尔', 'PF', 19, 83, 96],
    ['Darryn Peterson', '达林·彼得森', 'SG', 19, 82, 95],
    ['Nate Ament', '内特·阿门特', 'PF', 19, 80, 93],
    ['Jayden Quaintance', '杰登·昆坦斯', 'C', 19, 79, 92],
    ['Koa Peat', '科阿·皮特', 'PF', 19, 79, 90],
    ['Mikel Brown Jr.', '迈克尔·布朗二世', 'PG', 19, 78, 90],
    ['Darius Acuff Jr.', '达柳斯·阿库夫二世', 'PG', 19, 78, 89],
  ],
};

export function buildHistoricalDraftClass(
  nextDraftYear: number,
  rand: () => number = mulberry32(nextDraftYear * 7919),
  existingEnglishNames?: Set<string>
): DraftProspect[] {
  const existingKeys = new Set<string>(
    Array.from(existingEnglishNames ?? []).map((n) => normalizePlayerDedupKey(n))
  );
  const seenKeys = new Set<string>();
  const list: DraftProspect[] = [];

  // 1. 优先载入由真实历史数据自动抽取的当年完整新秀批次（1980–2024），2025/2026 无缝衔接真实顶流新秀届！
  const cachedCohort =
    getCachedHistoricalDraftClass(nextDraftYear) ??
    MODERN_REAL_DRAFT_COHORTS[nextDraftYear] ??
    [];
  for (const [eng, zhRaw, pos, age, rookieOvr, peakPot] of cachedCohort) {
    const key = normalizePlayerDedupKey(eng);
    if (existingKeys.has(key) || seenKeys.has(key)) continue;
    seenKeys.add(key);
    const lgMeta = LEGEND_BY_DEDUP_KEY.get(key);
    const resolvedName = resolveHistoricalZhName(eng, zhRaw) || lgMeta?.name || eng;
    const loOvr = Math.max(70, rookieOvr - 3);
    const hiOvr = Math.min(92, rookieOvr + 3);
    const loPot = Math.max(loOvr + 2, peakPot - 3);
    const hiPot = Math.min(99, peakPot);
    const idx = list.length;
    const slug = eng.toLowerCase().replace(/[^a-z0-9]+/g, '-');
    list.push({
      id: `hist-prospect-${nextDraftYear}-${slug}`,
      name: resolvedName,
      englishName: eng,
      age,
      position: pos,
      height: pos === 'C' ? '2.13m' : pos === 'PF' ? '2.06m' : pos === 'SF' ? '2.01m' : '1.94m',
      schoolOrTeam: `${nextDraftYear} 届真实 NBA 新秀`,
      projectedPick: idx + 1,
      scoutedPct: 45,
      ovrRange: [loOvr, hiOvr],
      potRange: [loPot, hiPot],
      trueOvr: rookieOvr,
      truePot: Math.max(rookieOvr + 2, peakPot),
      archetype:
        lgMeta?.accoladesSummary.split('·')[0]?.trim() ||
        (peakPot >= 93 ? '历史级建队核心' : peakPot >= 86 ? '全明星级主力拼图' : 'NBA 实力派轮换新秀'),
      strengths: peakPot >= 93 ? ['历史级天赋天花板', '即战力出众'] : ['真实 NBA 赛场历练', '即插即用轮换'],
      weaknesses: ['新秀赛季尚需适应联盟节奏'],
      comparison: `${resolvedName}（真实历史原型）`,
    });
  }

  // 2. 补充 106 名宿库中尚未列入的同年新秀（如 1980 前或首年伤缺延后首秀的巨星）
  const realRookies = HISTORICAL_PLAYERS.filter((lg) => {
    const [s] = parseActiveRange(lg.activeYears);
    if (s !== nextDraftYear) return false;
    const key = normalizePlayerDedupKey(lg.englishName);
    if (existingKeys.has(key) || seenKeys.has(key)) return false;
    return true;
  })
    .sort((a, b) => b.peakOvr - a.peakOvr)
    .slice(0, 8);

  for (const lg of realRookies) {
    seenKeys.add(normalizePlayerDedupKey(lg.englishName));
    const idx = list.length;
    const loOvr = Math.max(75, lg.peakOvr - 14);
    const hiOvr = Math.max(82, lg.peakOvr - 7);
    const loPot = Math.max(88, lg.peakOvr - 3);
    const hiPot = Math.min(99, lg.peakOvr);
    const trueOvr = Math.round(loOvr + rand() * (hiOvr - loOvr));
    const truePot = Math.max(trueOvr + 3, Math.round(loPot + rand() * (hiPot - loPot)));
    list.push({
      id: `hist-prospect-${nextDraftYear}-${lg.id}`,
      name: lg.name,
      englishName: lg.englishName,
      age: 19 + (idx % 3),
      position: lg.position,
      height: lg.position === 'C' ? '2.13m' : lg.position === 'PF' ? '2.06m' : '1.98m',
      schoolOrTeam: `${nextDraftYear} 届真实历史新秀`,
      projectedPick: idx + 1,
      scoutedPct: 45,
      ovrRange: [loOvr, hiOvr],
      potRange: [loPot, hiPot],
      trueOvr,
      truePot,
      archetype: lg.accoladesSummary.split('·')[0]?.trim() || '历史级建队核心',
      strengths: ['历史级天赋上限', '即战力出众'],
      weaknesses: ['新秀赛季尚需适应对抗'],
      comparison: `${lg.name}（真实历史模板）`,
    });
  }

  const positions: Position[] = ['PG', 'SG', 'SF', 'PF', 'C'];
  const usedNames = new Set(list.map((p) => p.name));
  while (list.length < 10) {
    const idx = list.length;
    const pos = positions[idx % positions.length];
    let fullName = '';
    for (let attempt = 0; attempt < 12; attempt++) {
      const fn = ROLE_FIRST_NAMES[Math.floor(rand() * ROLE_FIRST_NAMES.length)];
      const ln = ROLE_LAST_NAMES[Math.floor(rand() * ROLE_LAST_NAMES.length)];
      const cand = `${fn}·${ln}`;
      if (!usedNames.has(cand)) {
        fullName = cand;
        break;
      }
    }
    if (!fullName) fullName = `${ROLE_FIRST_NAMES[idx % ROLE_FIRST_NAMES.length]}·${ROLE_LAST_NAMES[(idx * 3) % ROLE_LAST_NAMES.length]}`;
    usedNames.add(fullName);
    const baseOvr = Math.max(72, 81 - Math.floor(idx * 0.7));
    const basePot = Math.max(82, 91 - Math.floor(idx * 0.6));
    // 隐藏真实值带水货/捡漏随机偏差
    const variance = Math.round((rand() - 0.5) * 8);
    const trueOvr = Math.max(67, Math.min(86, baseOvr + variance));
    const truePot = Math.max(trueOvr + 2, Math.min(97, basePot + Math.round((rand() - 0.48) * 10)));
    list.push({
      id: `era-prospect-${nextDraftYear}-${idx + 1}`,
      name: fullName,
      englishName: `${nextDraftYear} Lottery Prospect #${idx + 1}`,
      age: 19 + (idx % 3),
      position: pos,
      height: pos === 'C' ? '2.11m' : '1.98m',
      schoolOrTeam: 'NCAA 顶级名校',
      projectedPick: idx + 1,
      scoutedPct: 35,
      ovrRange: [baseOvr - 3, baseOvr + 3],
      potRange: [basePot - 4, Math.min(98, basePot + 4)],
      trueOvr,
      truePot,
      archetype: '乐透全能新星',
      strengths: ['运动天赋炸裂', '攻守潜力俱佳'],
      weaknesses: ['外线稳定性待打磨'],
      comparison: '全明星级主力模板',
    });
  }
  return list;
}

function finalizeTeamsLineupsAndPicks(
  baseTeams: Record<string, Team>,
  players: Record<string, Player>,
  startYear: number,
  capRules: LeagueCapRules,
  rand: () => number,
  randomizeTeamDirections: boolean
): { teams: Record<string, Team>; picks: DraftPick[] } {
  const teams: Record<string, Team> = {};
  const positions: Position[] = ['PG', 'SG', 'SF', 'PF', 'C'];
  const directions: TeamDirection[] = ['contender', 'playoff', 'retool', 'rebuild'];
  const isHistoricalEra = startYear < 2026;
  const activeNamesInEra = isHistoricalEra
    ? new Set(Object.values(players).map((p) => p.name))
    : null;
  const eraRules = getEraRulesProfile(startYear + 1);

  const topAvgByTeam: Record<string, number> = {};
  for (const [tid, t] of Object.entries(baseTeams)) {
    const roster = Object.values(players)
      .filter((p) => p.teamId === tid)
      .sort((a, b) => b.ovr - a.ovr);

    const picked = new Set<string>();
    const startingLineup: Record<Position, string> = { PG: '', SG: '', SF: '', PF: '', C: '' };
    for (const pos of positions) {
      const cand =
        roster.find((p) => !picked.has(p.id) && p.position === pos) ??
        roster.find((p) => !picked.has(p.id) && p.secondaryPosition === pos) ??
        roster.find((p) => !picked.has(p.id) && canPlayerPlaySlot(p, pos)) ??
        roster.find((p) => !picked.has(p.id));
      if (cand) {
        startingLineup[pos] = cand.id;
        picked.add(cand.id);
      }
    }

    const mins = [36, 34, 32, 30, 28, 24, 20, 18, 12, 6, 0, 0];
    const rawRotationMinutes: Record<string, number> = {};
    roster.forEach((p, i) => {
      rawRotationMinutes[p.id] = mins[i] ?? 0;
    });
    const rotationMinutes = normalizeRotationMinutes(roster, rawRotationMinutes, startingLineup);

    const payroll = roster.reduce((s, p) => s + p.contract.currentSalary, 0);
    const isUnderCap = payroll < capRules.salaryCap;
    const isOverFirst = eraRules.doubleApronCba && payroll >= capRules.firstApron;
    const isOverSecond = eraRules.doubleApronCba && payroll >= capRules.secondApron;
    const topAvg = roster.slice(0, 3).reduce((s, p) => s + p.ovr, 0) / Math.max(1, Math.min(3, roster.length));
    topAvgByTeam[tid] = topAvg;

    const inferredDir: TeamDirection = randomizeTeamDirections
      ? directions[Math.floor(rand() * directions.length)]
      : topAvg >= 89
        ? 'contender'
        : topAvg >= 84
          ? 'playoff'
          : topAvg >= 79
            ? 'retool'
            : 'rebuild';

    // 历史时代（< 2026）过滤掉未来年份总冠军、避免把 1984 现役球星写成已退役名宿，并挂载真实历史名帅与时代战术
    const eraChampYears = isHistoricalEra
      ? t.championshipYears.filter((y) => y <= startYear)
      : t.championshipYears;
    const eraCoach = isHistoricalEra
      ? resolveHistoricalEraCoach(tid, startYear, t.coach)
      : t.coach;
    const histIdentity = isHistoricalEra ? getHistoricalFranchiseIdentity(tid, startYear) : null;
    const top3Names = roster
      .slice(0, 3)
      .map((p) => p.name)
      .join('、');
    const eraFranchiseSummary = isHistoricalEra
      ? `${capRules.seasonLabel} 赛季真实历史格局（队史已夺 ${eraChampYears.length} 冠）：由主帅 ${eraCoach.name} 挂帅，核心坐拥 ${top3Names}，在「${eraRules.eraNameZh}」规则体系下向奥布莱恩金杯发起冲击。`
      : t.franchiseSummary;

    teams[tid] = {
      ...t,
      abbr: histIdentity?.abbr ?? t.abbr,
      city: histIdentity?.city ?? t.city,
      name: histIdentity?.name ?? t.name,
      arena: histIdentity?.arena ?? t.arena,
      colors: histIdentity?.colors ?? t.colors,
      franchiseSummary: eraFranchiseSummary,
      wins: 0,
      losses: 0,
      direction: inferredDir,
      championships: eraChampYears.length,
      championshipYears: eraChampYears,
      retiredLegendNames: activeNamesInEra
        ? t.retiredLegendNames.filter((n) => !activeNamesInEra.has(n))
        : t.retiredLegendNames,
      coach: eraCoach,
      hardCappedAtFirstApron: false,
      cashAvailable: capRules.maxCashPerSeason,
      capHoldsTotal: 0,
      deadCapTotal: 0,
      deadCapSchedule: [],
      lastRestDate: undefined,
      staffBudget: getSeasonStaffBudget(capRules),
      mentorships: [],
      exceptions: {
        fullMleRemaining: !isUnderCap && !isOverFirst ? capRules.fullMle : 0,
        taxpayerMleRemaining: isOverFirst && !isOverSecond ? capRules.taxpayerMle : 0,
        roomMleRemaining: isUnderCap ? capRules.roomMle : 0,
        baeAvailable: !isUnderCap && !isOverFirst,
        tpes: [],
      },
      tactics: {
        ...t.tactics,
        offenseScheme: isHistoricalEra ? eraCoach.preferredOffense : t.tactics.offenseScheme,
        defenseScheme: isHistoricalEra
          ? eraRules.illegalDefenseRule && eraCoach.preferredDefense === 'zone-2-3'
            ? 'pack-paint'
            : eraCoach.preferredDefense
          : t.tactics.defenseScheme,
        startingLineup,
        rotationMinutes,
        defensiveMatchup: { stopperId: null, doubleTeamStar: false },
      },
    };
  }

  // 按各队核心阵容实力由弱到强排序，精确映射未来 7 年选秀权 projectedSlot（1=最弱状元热门，30=争冠强队）
  const worstToBestIds = Object.keys(teams).sort(
    (a, b) => (topAvgByTeam[a] ?? 78) - (topAvgByTeam[b] ?? 78)
  );
  const rankByTeam: Record<string, number> = {};
  worstToBestIds.forEach((tid, idx) => {
    rankByTeam[tid] = idx + 1;
  });

  // 生成从 startYear + 1 开始的完整 7 年选秀权滑窗
  const teamIds = Object.keys(teams);
  const picks: DraftPick[] = [];
  for (let y = startYear + 1; y <= startYear + 7; y++) {
    teamIds.forEach((tid) => {
      const rank = rankByTeam[tid] ?? 15;
      picks.push({
        id: `pk-${y}-r1-${tid}`,
        year: y,
        round: 1,
        originalTeamId: tid,
        ownerTeamId: tid,
        protection: 'unprotected',
        isSwap: false,
        projectedSlot: rank,
      });
      picks.push({
        id: `pk-${y}-r2-${tid}`,
        year: y,
        round: 2,
        originalTeamId: tid,
        ownerTeamId: tid,
        protection: 'unprotected',
        isSwap: false,
        projectedSlot: 30 + rank,
      });
    });
  }

  return { teams, picks };
}

/**
 * 玩法一：任意历史年份 / 经典时代开局（1980–2026 任意年份！）
 * 若选择 2026（2026–27 赛季），直接返回现代最新完整真实格局。
 */
export function createEraLeagueState(startYear: number, userTeamId = 'LAL'): LeagueState {
  const clampedYear = Math.max(1980, Math.min(2026, Math.round(startYear)));
  if (clampedYear === 2026) {
    const modern = createInitialLeagueState(userTeamId);
    return {
      ...modern,
      scenarioMeta: {
        kind: 'modern',
        label: '2026–27 现代最新格局',
        startYear: 2026,
        description: '最新 2026–27 真实 30 队阵容、官方 $164.96M 工资帽与实时球星格局。',
      },
    };
  }

  const baseTeams = createEmptyTeamsShell();
  const rand = mulberry32(clampedYear * 2654435761);
  const capRules = buildHistoricalCapRules(clampedYear);
  const seasonYear = clampedYear + 1;
  const preset = ERA_PRESETS.find((e) => e.startYear === clampedYear);

  const players: Record<string, Player> = {};
  const countByTeam: Record<string, number> = {};
  const validTeamIds = new Set(Object.keys(baseTeams));
  for (const tid of validTeamIds) countByTeam[tid] = 0;

  const usedDedupKeys = new Set<string>();
  const usedNames = new Set<string>();
  let realHistoricalCount = 0;

  // 1A. 若命中 10 大经典时代按需真数据快照（1984–2018 FiveThirtyEight + 2020/2023/2024 BBGM 开源实况），直接全量装配当年 297–360 名真实 NBA 球员！
  const presetPayload = getCachedEraSnapshot(clampedYear);
  if (presetPayload && presetPayload.players.length > 0) {
    const srcLabel =
      clampedYear <= 2018 ? 'FiveThirtyEight CC-BY 4.0' : 'BBGM Open-Source NBA Stats (2019–2025)';
    const dedupedTuples = deduplicateEraSnapshotTuples(presetPayload.players);
    for (const tuple of dedupedTuples) {
      const dedupKey = normalizePlayerDedupKey(tuple[0]);
      const tid = validTeamIds.has(tuple[2]) ? tuple[2] : 'LAL';
      if (usedDedupKeys.has(dedupKey) || countByTeam[tid] >= 12) continue;
      const pl = buildRealEraPlayerFromSnapshot(tuple, clampedYear, capRules, rand, srcLabel);
      if (usedNames.has(pl.name)) continue;
      players[pl.id] = pl;
      usedDedupKeys.add(dedupKey);
      usedNames.add(pl.name);
      countByTeam[tid] += 1;
      realHistoricalCount += 1;
    }
  } else {
    // 1B. 任意自定义历史年份（如 1988 / 2003 / 2007 / 2012）：优先从已缓存的 146 球星逐年真数据时间轴装配精确当年版本！
    const cachedTimeline = getCachedStarEraTimeline();
    if (cachedTimeline) {
      for (const [eng, seasons] of Object.entries(cachedTimeline)) {
        const match = seasons.find((s) => s[0] === clampedYear);
        if (!match) continue;
        const [sy, tidRaw, pos, age, ovr, r6, st9] = match;
        const tid = validTeamIds.has(tidRaw) ? tidRaw : 'LAL';
        const dedupKey = normalizePlayerDedupKey(eng);
        if (usedDedupKeys.has(dedupKey) || countByTeam[tid] >= 12) continue;
        const lgMeta = LEGEND_BY_DEDUP_KEY.get(dedupKey);
        const pot = age <= 24 ? Math.max(ovr + (25 - age) * 2, lgMeta?.peakOvr ?? ovr + 4) : ovr;
        const synthTuple: EraSnapshotTuple = [
          eng,
          resolveHistoricalZhName(eng, lgMeta?.name) ?? '',
          tid,
          pos,
          age,
          ovr,
          Math.min(99, pot),
          r6,
          [st9[0], st9[1], st9[2], st9[3], st9[4], st9[5], st9[6], st9[7], sy >= 2014 ? 32 : sy >= 1995 ? 18 : 8, 32, st9[8]],
        ];
        const pl = buildRealEraPlayerFromSnapshot(synthTuple, clampedYear, capRules, rand);
        if (usedNames.has(pl.name)) continue;
        players[pl.id] = pl;
        usedDedupKeys.add(dedupKey);
        usedNames.add(pl.name);
        countByTeam[tid] += 1;
        realHistoricalCount += 1;
      }
    }

    // 1C. 从 106 名宿库补充其余在 clampedYear 真实在役的传奇巨星
    const activeLegends = HISTORICAL_PLAYERS.filter((lg) => {
      const [s, e] = parseActiveRange(lg.activeYears);
      return clampedYear >= s && clampedYear <= e;
    });

    for (const lg of activeLegends) {
      const dedupKey = normalizePlayerDedupKey(lg.englishName);
      if (usedDedupKeys.has(dedupKey) || usedNames.has(lg.name)) continue;
      const validPlayed = lg.teamsPlayed.filter((tid) => validTeamIds.has(tid));
      const [s, e] = parseActiveRange(lg.activeYears);
      const ratio = (clampedYear - s) / Math.max(1, e - s);
      let teamId = lg.primaryTeamId;
      const stints = LEGEND_TEAM_STINTS[lg.englishName];
      if (stints) {
        const matched = stints.find(([fromY, toY]) => clampedYear >= fromY && clampedYear <= toY);
        if (matched) {
          teamId = matched[2];
        } else {
          // 如魔术师 1992-1994 / 1996+ 或乔丹 1999-2000 处于真实退役空窗期，跳过不强塞入队！
          continue;
        }
      } else if (validPlayed.length > 1 && ratio > 0.78) {
        teamId = validPlayed[validPlayed.length - 1];
      }
      if (!validTeamIds.has(teamId)) teamId = 'LAL';
      if (countByTeam[teamId] >= 12) continue;

      const pl = buildEraLegendPlayer(lg, clampedYear, capRules, teamId, rand);
      players[pl.id] = {
        ...pl,
        eraVersionTag: `${clampedYear}–${String(clampedYear + 1).slice(-2)}`,
      };
      usedDedupKeys.add(dedupKey);
      usedNames.add(pl.name);
      countByTeam[teamId] += 1;
      realHistoricalCount += 1;
    }
  }

  // 2. 为余下少数未满 12 人的球队（例如 1984 尚未扩军的新球队席位）补足至 12 人均衡大名单
  const positions: Position[] = ['PG', 'SG', 'SF', 'PF', 'C'];
  for (const tid of validTeamIds) {
    let idx = 0;
    while (countByTeam[tid] < 12) {
      const teamExisting = Object.values(players).filter((p) => p.teamId === tid);
      const posCounts = Object.fromEntries(positions.map((pos) => [pos, 0])) as Record<Position, number>;
      teamExisting.forEach((p) => {
        posCounts[p.position] += 1;
      });
      const neededPos = [...positions].sort((a, b) => posCounts[a] - posCounts[b])[0];
      const tierOvr = countByTeam[tid] < 2 ? 82 : countByTeam[tid] < 5 ? 77 : 73;
      const gen = buildGeneratedRolePlayer(
        `era-${clampedYear}-${tid}-r${idx++}`,
        tid,
        neededPos,
        tierOvr,
        clampedYear,
        capRules,
        rand,
        usedNames
      );
      players[gen.id] = {
        ...gen,
        eraVersionTag: `${clampedYear}–${String(clampedYear + 1).slice(-2)}`,
      };
      countByTeam[tid] += 1;
    }
  }

  // 2b. 按球队对全员球衣背号去重，杜绝历史纪元同队两名球员同号上场！
  const usedJerseyByTeam: Record<string, Set<number>> = {};
  for (const pl of Object.values(players)) {
    const set = (usedJerseyByTeam[pl.teamId] ??= new Set<number>());
    let num = pl.jersey;
    while (set.has(num)) {
      num = (num % 98) + 1;
    }
    set.add(num);
    if (num !== pl.jersey) {
      players[pl.id] = { ...pl, jersey: num };
    }
  }

  const { teams, picks } = finalizeTeamsLineupsAndPicks(
    baseTeams,
    players,
    clampedYear,
    capRules,
    rand,
    false
  );
  const existingEngNames = new Set(Object.values(players).map((p) => p.englishName));
  const prospects = buildHistoricalDraftClass(seasonYear, rand, existingEngNames);

  const eraRules = getEraRulesProfile(seasonYear);
  const label = preset ? `${preset.seasonLabel} · ${preset.title}` : `${capRules.seasonLabel} 历史穿越`;
  const league: LeagueState = {
    seasonYear,
    currentDate: `${clampedYear}-10-24`,
    phase: 'REGULAR_SEASON',
    tradeDeadlineDate: `${seasonYear}-02-18`,
    userTeamId,
    capRules,
    teams,
    players,
    picks,
    prospects,
    scoutingPoints: 12,
    lotteryCompleted: false,
    gmFired: false,
    schedule: buildScheduleForTeam(userTeamId, clampedYear, 0),
    playInResults: [],
    playoffs: null,
    lotteryResults: [],
    freeAgents: [],
    latestAwards: null,
    allStarRosters: null,
    allNbaTeams: null,
    draftRoom: null,
    pendingOptions: [],
    buyoutPool: [],
    buyoutMarketOpened: false,
    hallOfFame: [],
    records: {
      singleGamePts: { playerName: '威尔特·张伯伦', teamId: 'PHI', value: 62, date: `${Math.min(clampedYear, 1962)}-03-02` },
      singleGameReb: { playerName: '比尔·拉塞尔', teamId: 'BOS', value: 24, date: `${Math.min(clampedYear, 1965)}-02-14` },
      singleGameAst: { playerName: '魔术师·约翰逊', teamId: 'LAL', value: 20, date: `${Math.min(clampedYear, 1984)}-01-15` },
      seasonPpg: { playerName: '历史单季得分王', teamId: 'CHI', value: 34.0, seasonLabel: `${clampedYear - 1}–${String(clampedYear).slice(-2)}` },
    },
    inbox: buildInboxForTeam(teams, players, userTeamId, capRules.seasonLabel, `${clampedYear}-10-24`),
    ownerGoals: [],
    lastWeekRecap: null,
    dynastyHistory: [],
    isFantasyLegendsMode: false,
    scenarioMeta: {
      kind: preset ? 'era' : 'custom-year',
      label,
      startYear: clampedYear,
      description:
        preset?.tagline ??
        `穿越回 ${capRules.seasonLabel} 赛季，收录当年 ${realHistoricalCount} 位真实在役 NBA 球员与 ${eraRules.eraNameZh} 规则体系。`,
    },
    leagueNews: [
      {
        id: `news-era-${clampedYear}`,
        date: `${clampedYear}-10-24`,
        category: 'draft',
        headline: `欢迎穿越至 ${capRules.seasonLabel} NBA 赛季！收录 ${realHistoricalCount} 位真实历史现役球员`,
        detail: `时代规则：${eraRules.eraNameZh}（${eraRules.summary}）工资帽 $${(
          capRules.salaryCap / 1_000_000
        ).toFixed(2)}M，数据基线源自 FiveThirtyEight CC-BY 4.0 开源历史库。`,
      },
    ],
  };

  league.freeAgents = generateFreeAgentPool(league);
  league.ownerGoals = generateOwnerGoals(league);
  return league;
}

/**
 * 玩法二：随机 NBA 宇宙生成器（支持两种随机模式 + 种子复现）
 * - 'random-year'：随机抽取 1980–2026 历史年份开局
 * - 'parallel-chaos'：平行宇宙大洗牌（30 队球星完全打乱重排 + 随机年龄/潜力/薪资帽 + 随机混入 35 位历史传奇穿越者！）
 */
/** 确定性计算 random-year 种子对应的历史开局年份（供引导页精准按需预加载对应单年快照！） */
export function resolveRandomEraStartYear(seedInput: number): number {
  const rand = mulberry32(seedInput);
  return 1980 + Math.floor(rand() * 47); // 1980..2026
}

export function createRandomNbaUniverse(
  userTeamId = 'LAL',
  variant: 'random-year' | 'parallel-chaos' = 'parallel-chaos',
  seedInput?: number
): LeagueState {
  const seed = seedInput ?? Math.floor(1000 + Math.random() * 89999);
  const rand = mulberry32(seed);

  if (variant === 'random-year') {
    const randomYear = resolveRandomEraStartYear(seed);
    const eraLeague = createEraLeagueState(randomYear, userTeamId);
    return {
      ...eraLeague,
      scenarioMeta: {
        kind: 'random-universe',
        label: `随机穿越 · ${eraLeague.capRules.seasonLabel} (#${seed})`,
        startYear: randomYear,
        seed,
        description: `随机历史年份盲盒命中 ${eraLeague.capRules.seasonLabel} 赛季（种子 #${seed}）。`,
      },
    };
  }

  // 全随机平行 NBA 宇宙（Chaos Universe）
  const base = createInitialLeagueState(userTeamId);
  const capScale = 0.85 + rand() * 0.35; // 85% ~ 120% 随机工资帽环境
  const capRules: LeagueCapRules = {
    ...base.capRules,
    seasonLabel: `平行宇宙 #${seed}`,
    salaryCap: Math.round(base.capRules.salaryCap * capScale),
    capFloor: Math.round(base.capRules.capFloor * capScale),
    luxuryTax: Math.round(base.capRules.luxuryTax * capScale),
    firstApron: Math.round(base.capRules.firstApron * capScale),
    secondApron: Math.round(base.capRules.secondApron * capScale),
    fullMle: Math.round(base.capRules.fullMle * capScale),
    taxpayerMle: Math.round(base.capRules.taxpayerMle * capScale),
    roomMle: Math.round(base.capRules.roomMle * capScale),
    bae: Math.round(base.capRules.bae * capScale),
    maxCashPerSeason: base.capRules.maxCashPerSeason,
  };

  // 1. 抽取 36 位随机历史传奇穿越者 + 324 位随机现役球员，并轻微扰动年龄/OVR/POT 制造未知宇宙！
  const activeList = Object.values(base.players);
  const activeEng = new Set(activeList.map((p) => p.englishName.toLowerCase()));
  const legendCandidates = HISTORICAL_PLAYERS.filter(
    (lg) => !activeEng.has(lg.englishName.toLowerCase())
  );
  // Fisher-Yates 洗牌
  const shuffle = <T,>(arr: T[]): T[] => {
    const a = [...arr];
    for (let i = a.length - 1; i > 0; i--) {
      const j = Math.floor(rand() * (i + 1));
      [a[i], a[j]] = [a[j], a[i]];
    }
    return a;
  };

  const chosenLegends = shuffle(legendCandidates)
    .slice(0, 36)
    .map((lg) => {
      // 按每位传奇巨星的真实巅峰年份建模，杜绝把乔丹/魔术师/贾巴尔放进 2018 变成 41 岁 OVR 76 即刻退役！
      const [s, e] = parseActiveRange(lg.activeYears);
      const primeYear = Math.round(s + (e - s) * 0.42);
      return buildEraLegendPlayer(lg, primeYear, capRules, 'LAL', rand);
    });

  const chosenActives = shuffle(activeList)
    .slice(0, 324)
    .map((p) => {
      const delta = Math.round((rand() - 0.5) * 6);
      const nextOvr = Math.max(68, Math.min(99, p.ovr + delta));
      const nextPot = Math.max(nextOvr, Math.min(99, p.pot + Math.round((rand() - 0.45) * 6)));
      const nextSal = Math.max(2_200_000, Math.round((p.contract.currentSalary * capScale) / 100_000) * 100_000);
      return {
        ...p,
        ovr: nextOvr,
        pot: nextPot,
        fatigue: 6,
        injury: null,
        stats: { ...ZERO_ERA_STATS },
        dynamicDuoWith: undefined,
        dynamicDuoName: undefined,
        contract: {
          ...p.contract,
          currentSalary: nextSal,
          annualSalaries: p.contract.annualSalaries.map((s) =>
            Math.max(2_200_000, Math.round((s * capScale) / 100_000) * 100_000)
          ),
        },
      };
    });

  // 按实力排序后蛇形分配到随机顺序的 30 支球队，既充满惊喜又保持联盟竞争平衡！
  const all360 = [...chosenLegends, ...chosenActives]
    .sort((a, b) => b.ovr - a.ovr)
    .slice(0, 360);
  const shuffledTeamIds = shuffle(Object.keys(base.teams));

  const players: Record<string, Player> = {};
  all360.forEach((p, idx) => {
    const round = Math.floor(idx / 30);
    const posInRound = idx % 30;
    const tIdx = round % 2 === 0 ? posInRound : 29 - posInRound;
    const tid = shuffledTeamIds[tIdx];
    players[p.id] = { ...p, teamId: tid };
  });

  // 2b. 按球队对全员球衣背号去重，杜绝历史纪元同队两名球员同号上场！
  const usedJerseyByTeam: Record<string, Set<number>> = {};
  for (const pl of Object.values(players)) {
    const set = (usedJerseyByTeam[pl.teamId] ??= new Set<number>());
    let num = pl.jersey;
    while (set.has(num)) {
      num = (num % 98) + 1;
    }
    set.add(num);
    if (num !== pl.jersey) {
      players[pl.id] = { ...pl, jersey: num };
    }
  }

  const { teams, picks } = finalizeTeamsLineupsAndPicks(
    base.teams,
    players,
    2026,
    capRules,
    rand,
    true
  );

  // 随机打乱部分首轮签归属（制造平行宇宙选秀权博弈）
  const shuffledPicks = picks.map((pk) => {
    if (pk.round === 1 && pk.year === 2027 && rand() < 0.25) {
      const randOwner = shuffledTeamIds[Math.floor(rand() * shuffledTeamIds.length)];
      return { ...pk, ownerTeamId: randOwner };
    }
    return pk;
  });

  const userStar = Object.values(players)
    .filter((p) => p.teamId === userTeamId)
    .sort((a, b) => b.ovr - a.ovr)[0];

  const league: LeagueState = {
    ...base,
    seasonYear: 2027,
    currentDate: '2026-10-24',
    phase: 'REGULAR_SEASON',
    tradeDeadlineDate: '2027-02-05',
    userTeamId,
    capRules,
    teams,
    players,
    picks: shuffledPicks,
    schedule: buildScheduleForTeam(userTeamId, 2026, 0),
    playInResults: [],
    playoffs: null,
    lotteryResults: [],
    latestAwards: null,
    allStarRosters: null,
    allNbaTeams: null,
    draftRoom: null,
    pendingOptions: [],
    buyoutPool: [],
    buyoutMarketOpened: false,
    hallOfFame: [],
    records: {
      singleGamePts: { playerName: '威尔特·张伯伦', teamId: 'PHI', value: 100, date: '1962-03-02' },
      singleGameReb: { playerName: '威尔特·张伯伦', teamId: 'PHI', value: 55, date: '1960-11-24' },
      singleGameAst: { playerName: '斯科特·斯凯尔斯', teamId: 'ORL', value: 30, date: '1990-12-30' },
      seasonPpg: { playerName: '威尔特·张伯伦', teamId: 'PHI', value: 50.4, seasonLabel: '历史纪录' },
    },
    inbox: buildInboxForTeam(teams, players, userTeamId, capRules.seasonLabel, '2026-10-24'),
    dynastyHistory: [],
    isFantasyLegendsMode: true,
    scenarioMeta: {
      kind: 'random-universe',
      label: `随机平行 NBA #${seed}`,
      startYear: 2026,
      seed,
      description: `30 队球星全洗牌 + 36 位随机历史传奇穿越者 + 随机能力潜能扰动（宇宙种子 #${seed}）。`,
    },
    leagueNews: [
      {
        id: `news-rand-${seed}`,
        date: '2026-10-24',
        category: 'draft',
        headline: `平行宇宙 #${seed} 生成完毕！${userStar?.name ?? '核心球星'}（OVR ${userStar?.ovr ?? 90}）领军 ${teams[userTeamId]?.name}！`,
        detail: `全联盟 30 队已彻底洗牌，36 位随机历史名宿空降联盟，工资帽调整为 $${(
          capRules.salaryCap / 1_000_000
        ).toFixed(2)}M！`,
      },
    ],
  };

  league.freeAgents = generateFreeAgentPool(league);
  league.ownerGoals = generateOwnerGoals(league);
  return league;
}

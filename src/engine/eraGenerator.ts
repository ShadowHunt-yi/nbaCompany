import { normalizeRotationMinutes } from '@/domain';
import type {
  DraftPick,
  DraftProspect,
  HistoricalPlayer,
  LeagueCapRules,
  LeagueState,
  Player,
  Position,
  Team,
  TeamDirection,
} from '@/domain';
import { buildBadgesForProfile } from '@/data/cbaConstants';
import { HISTORICAL_PLAYERS } from '@/data/historicalPlayers';
import { buildInboxForTeam, buildScheduleForTeam, createInitialLeagueState } from '@/data/initialLeague';
import { getSeasonStaffBudget } from '@/data/staffMarket';
import { generateFreeAgentPool } from './freeAgency';
import { generateOwnerGoals } from './livingLeague';
import { canPlayerPlaySlot } from './tacticsFit';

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
    tagline: '乔丹新秀年空降公牛，魔术师湖人与伯德绿军巅峰对峙',
    highlights: '1985 选秀池预告：尤因、卡尔·马龙、克里斯·穆林',
    capMillions: 3.6,
  },
  {
    startYear: 1991,
    seasonLabel: '1991–92',
    title: '乔丹王朝 · 黄金九零',
    tagline: '公牛卫冕征程开启，大梦、巴克利、滑翔机群雄并起',
    highlights: '1992 选秀池预告：沙奎尔·奥尼尔、阿朗佐·莫宁',
    capMillions: 12.5,
  },
  {
    startYear: 1996,
    seasonLabel: '1996–97',
    title: '96 黄金一代 · 紫金初聚',
    tagline: '科比与奥尼尔齐聚洛城，艾弗森、加内特掀起青春风暴',
    highlights: '1997 选秀池预告：蒂姆·邓肯、麦迪、比卢普斯',
    capMillions: 24.4,
  },
  {
    startYear: 2002,
    seasonLabel: '2002–03',
    title: 'OK 三连冠 · 四大分卫',
    tagline: '科比奥尼尔统治联盟，邓肯马刺、姚明火箭、麦迪艾弗森激战',
    highlights: '2003 白金选秀池：勒布朗·詹姆斯、韦德、安东尼、波什',
    capMillions: 40.3,
  },
  {
    startYear: 2015,
    seasonLabel: '2015–16',
    title: '73 胜勇士 · 骑勇大战',
    tagline: '库里引领三分魔球革命，詹姆斯骑士与雷霆双少正面碰撞',
    highlights: '2016 选秀池预告：杰伦·布朗、英格拉姆、贾马尔·穆雷',
    capMillions: 70.0,
  },
  {
    startYear: 2026,
    seasonLabel: '2026–27',
    title: '2026–27 现代新格局',
    tagline: '东契奇湖人、文班马刺、弗拉格独行侠、字母哥热火最新阵容',
    highlights: '2027 选秀池：最新届全美顶级乐透新秀',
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
  [2012, 58.04],
  [2015, 70.0],
  [2016, 94.14],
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
 * 构建指定历史年份的真实下届新秀球探池（精确匹配 nextDraftYear + 过滤在籍/名人堂球员，彻底杜绝双胞胎巨星！）
 */
export function buildHistoricalDraftClass(
  nextDraftYear: number,
  rand: () => number = mulberry32(nextDraftYear * 7919),
  existingEnglishNames?: Set<string>
): DraftProspect[] {
  const realRookies = HISTORICAL_PLAYERS.filter((lg) => {
    const [s] = parseActiveRange(lg.activeYears);
    if (s !== nextDraftYear) return false;
    if (existingEnglishNames && existingEnglishNames.has(lg.englishName)) return false;
    return true;
  })
    .sort((a, b) => b.peakOvr - a.peakOvr)
    .slice(0, 8);

  const list: DraftProspect[] = realRookies.map((lg, idx) => {
    const loOvr = Math.max(75, lg.peakOvr - 14);
    const hiOvr = Math.max(82, lg.peakOvr - 7);
    const loPot = Math.max(88, lg.peakOvr - 3);
    const hiPot = Math.min(99, lg.peakOvr);
    const trueOvr = Math.round(loOvr + rand() * (hiOvr - loOvr));
    const truePot = Math.max(trueOvr + 3, Math.round(loPot + rand() * (hiPot - loPot)));
    return {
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
    };
  });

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
  base: LeagueState,
  players: Record<string, Player>,
  startYear: number,
  capRules: LeagueCapRules,
  rand: () => number,
  randomizeTeamDirections: boolean
): { teams: Record<string, Team>; picks: DraftPick[] } {
  const teams: Record<string, Team> = {};
  const positions: Position[] = ['PG', 'SG', 'SF', 'PF', 'C'];
  const directions: TeamDirection[] = ['contender', 'playoff', 'retool', 'rebuild'];

  const topAvgByTeam: Record<string, number> = {};
  for (const [tid, t] of Object.entries(base.teams)) {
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
    const isOverFirst = payroll >= capRules.firstApron;
    const isOverSecond = payroll >= capRules.secondApron;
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

    // 历史时代（< 2026）过滤掉未来年份总冠军、避免把 1984 现役球星写成已退役名宿，并净化现代执教文案
    const isHistoricalEra = startYear < 2026;
    const activeNamesInEra = isHistoricalEra
      ? new Set(Object.values(players).map((p) => p.name))
      : null;
    const eraChampYears = isHistoricalEra
      ? t.championshipYears.filter((y) => y <= startYear)
      : t.championshipYears;
    const eraCoach = isHistoricalEra
      ? {
          ...t.coach,
          name: `${t.name}时代主帅`,
          englishName: `${t.abbr} Era Head Coach`,
          philosophy:
            startYear <= 1998
              ? '强调低位强攻、半场对抗与铁血禁区护框。'
              : startYear <= 2012
                ? '主打双核高位挡拆与中距离单打终结。'
                : '提速转换与外线空间拉开并重的攻防体系。',
        }
      : t.coach;

    teams[tid] = {
      ...t,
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
        offenseScheme: startYear <= 1998 ? 'post-centric' : startYear <= 2012 ? 'pick-and-roll' : t.tactics.offenseScheme,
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

  const base = createInitialLeagueState(userTeamId);
  const rand = mulberry32(clampedYear * 2654435761);
  const capRules = buildHistoricalCapRules(clampedYear);
  const seasonYear = clampedYear + 1;
  const preset = ERA_PRESETS.find((e) => e.startYear === clampedYear);

  const players: Record<string, Player> = {};
  const countByTeam: Record<string, number> = {};
  const validTeamIds = new Set(Object.keys(base.teams));
  for (const tid of validTeamIds) countByTeam[tid] = 0;

  // 1. 从 106 名宿库中筛选在 clampedYear 真实在役的传奇巨星并分配至当年效力球队
  const activeLegends = HISTORICAL_PLAYERS.filter((lg) => {
    const [s, e] = parseActiveRange(lg.activeYears);
    return clampedYear >= s && clampedYear <= e;
  });

  for (const lg of activeLegends) {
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
    players[pl.id] = pl;
    countByTeam[teamId] += 1;
  }

  // 2. 为全部 30 队补足至 12 人均衡大名单（确保每个位置至少有 2 人，且全联盟无重名！）
  const positions: Position[] = ['PG', 'SG', 'SF', 'PF', 'C'];
  const usedNames = new Set(Object.values(players).map((p) => p.name));
  for (const tid of validTeamIds) {
    let idx = 0;
    while (countByTeam[tid] < 12) {
      const teamExisting = Object.values(players).filter((p) => p.teamId === tid);
      const posCounts = Object.fromEntries(positions.map((pos) => [pos, 0])) as Record<Position, number>;
      teamExisting.forEach((p) => {
        posCounts[p.position] += 1;
      });
      const neededPos = [...positions].sort((a, b) => posCounts[a] - posCounts[b])[0];
      const tierOvr = countByTeam[tid] < 2 ? 85 : countByTeam[tid] < 5 ? 80 : 75;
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
      players[gen.id] = gen;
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
    base,
    players,
    clampedYear,
    capRules,
    rand,
    false
  );
  const existingEngNames = new Set(Object.values(players).map((p) => p.englishName));
  const prospects = buildHistoricalDraftClass(seasonYear, rand, existingEngNames);

  const label = preset ? `${preset.seasonLabel} · ${preset.title}` : `${capRules.seasonLabel} 历史穿越`;
  const league: LeagueState = {
    ...base,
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
    schedule: buildScheduleForTeam(userTeamId, clampedYear, 0),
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
      singleGamePts: { playerName: '威尔特·张伯伦', teamId: 'PHI', value: 62, date: `${Math.min(clampedYear, 1962)}-03-02` },
      singleGameReb: { playerName: '比尔·拉塞尔', teamId: 'BOS', value: 24, date: `${Math.min(clampedYear, 1965)}-02-14` },
      singleGameAst: { playerName: '魔术师·约翰逊', teamId: 'LAL', value: 20, date: `${Math.min(clampedYear, 1984)}-01-15` },
      seasonPpg: { playerName: '历史单季得分王', teamId: 'CHI', value: 34.0, seasonLabel: `${clampedYear - 1}–${String(clampedYear).slice(-2)}` },
    },
    inbox: buildInboxForTeam(teams, players, userTeamId, capRules.seasonLabel, `${clampedYear}-10-24`),
    dynastyHistory: [],
    isFantasyLegendsMode: false,
    scenarioMeta: {
      kind: preset ? 'era' : 'custom-year',
      label,
      startYear: clampedYear,
      description:
        preset?.tagline ??
        `穿越回 ${capRules.seasonLabel} 赛季，收录当年 ${activeLegends.length} 位真实在役传奇与当年历史工资帽环境。`,
    },
    leagueNews: [
      {
        id: `news-era-${clampedYear}`,
        date: `${clampedYear}-10-24`,
        category: 'draft',
        headline: `欢迎穿越至 ${capRules.seasonLabel} NBA 赛季！当年在役 ${activeLegends.length} 位历史名宿已就位`,
        detail: `本时代工资帽为 $${(capRules.salaryCap / 1_000_000).toFixed(2)}M，赛季结束后将迎来 ${seasonYear} 届真实历史新秀选秀大会！`,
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
export function createRandomNbaUniverse(
  userTeamId = 'LAL',
  variant: 'random-year' | 'parallel-chaos' = 'parallel-chaos',
  seedInput?: number
): LeagueState {
  const seed = seedInput ?? Math.floor(1000 + Math.random() * 89999);
  const rand = mulberry32(seed);

  if (variant === 'random-year') {
    const randomYear = 1980 + Math.floor(rand() * 47); // 1980..2026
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
    base,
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

import {
  normalizeRotationMinutes,
  type HistoricalPlayer,
  type LeagueCapRules,
  type LeagueState,
  type Player,
  type Position,
} from '@/domain';
import { buildBadgesForProfile } from '@/data/cbaConstants';
import { HISTORICAL_PLAYERS } from '@/data/historicalPlayers';
import { buildInboxForTeam, buildScheduleForTeam, createInitialLeagueState } from '@/data/initialLeague';
import { getSeasonStaffBudget } from '@/data/staffMarket';
import { generateFreeAgentPool } from './freeAgency';
import { generateOwnerGoals } from './livingLeague';

function convertLegendToPlayablePlayer(legend: HistoricalPlayer, idx: number): Player {
  const ovr = Math.min(99, Math.max(85, legend.peakOvr));
  const pos = legend.position;
  const badgePool =
    pos === 'PG'
      ? ['floor_general', 'clutch', 'ankle_assassin', 'deadeye', 'unpluckable']
      : pos === 'SG'
        ? ['clutch', 'post_fade_phenom', 'deadeye', 'posterizer', 'lockdown']
        : pos === 'SF'
          ? ['clutch', 'three_and_d', 'lockdown', 'slasher', 'high_flying_denier']
          : pos === 'PF'
            ? ['rim_protector', 'glass_cleaner', 'post_powerhouse', 'immovable_enforcer', 'clutch']
            : ['rim_protector', 'glass_cleaner', 'post_powerhouse', 'rise_up', 'hook_specialist'];

  const heightStr = pos === 'C' ? '2.13m' : pos === 'PF' ? '2.06m' : pos === 'SF' ? '2.01m' : '1.95m';
  const traits = buildBadgesForProfile(badgePool, ovr, legend.ratings, pos, heightStr);

  const salary = Math.round((24 + (ovr - 85) * 2.4) * 1_000_000);

  return {
    id: `legend-play-${legend.id}`,
    name: legend.name,
    englishName: legend.englishName,
    teamId: legend.primaryTeamId,
    age: 26 + (idx % 4), // 全部以巅峰黄金年龄空降联盟！
    position: pos,
    archetype: `巅峰传奇 · ${legend.accoladesSummary.split('·')[0]?.trim() ?? '名人堂超巨'}`,
    height: pos === 'C' ? '2.13m' : pos === 'PF' ? '2.06m' : pos === 'SF' ? '2.01m' : '1.95m',
    weightKg: pos === 'C' ? 116 : pos === 'PF' ? 108 : 96,
    jersey: (idx * 7 + 23) % 98 + 1,
    ovr,
    pot: ovr,
    durability: 92,
    ratings: { ...legend.ratings },
    traits,
    hotZones: {
      rim: 'hot',
      midRange: 'hot',
      leftCorner: pos === 'C' ? 'neutral' : 'hot',
      rightCorner: pos === 'C' ? 'neutral' : 'hot',
      topArc: pos === 'C' ? 'neutral' : 'hot',
    },
    tendencies: { drivePct: 74, threePtPct: pos === 'C' ? 35 : 64, passPct: 62, drawFoulPct: 76 },
    systemProficiency: {
      'pace-and-space': 89,
      motion: 90,
      'pick-and-roll': 91,
      'post-centric': 92,
      'seven-seconds': 88,
      balanced: 93,
    },
    morale: 92,
    fatigue: 5,
    injury: null,
    role: ovr >= 92 ? 'franchise' : 'starter',
    contract: {
      currentSalary: salary,
      yearsRemaining: 4,
      annualSalaries: [salary, Math.round(salary * 1.05), Math.round(salary * 1.1), Math.round(salary * 1.16)],
      birdRights: 'full',
    },
    stats: {
      gp: 0,
      mpg: 36.2,
      ppg: legend.careerPpg,
      rpg: legend.careerRpg,
      apg: legend.careerApg,
      spg: 1.6,
      bpg: pos === 'C' ? 2.4 : 0.7,
      fgPct: 50.8,
      tpPct: pos === 'C' ? 31.2 : 38.6,
      ftPct: 83.5,
    },
    bio: `【传奇混战模式】以巅峰状态空降 2026–27 赛季：${legend.scoutingBio}`,
    allStarAppearances: legend.allStars,
    allNbaSelections: Math.max(1, Math.round(legend.allStars * 0.8)),
    rings: legend.championships,
  };
}

/**
 * 传奇混战梦幻选秀模式（Legends Fantasy Draft）：
 * 将 106 位 NBA 历史巅峰名宿（乔丹/科比/奥尼尔/魔术师/伯德/邓肯/贾巴尔等）与现役顶级球星混合，
 * 按 30 支球队蛇形顺位重新均衡分队，开启古今巨星大乱斗王朝！
 */
export function createLegendsFantasyLeague(userTeamId: string): LeagueState {
  const base = createInitialLeagueState(userTeamId);
  const activePool = Object.values(base.players);

  // 避开现役已有的活跃名宿重名（如詹姆斯/库里/杜兰特/约基奇/字母哥等，保留现役版或巅峰版）
  const activeEnglishSet = new Set(activePool.map((p) => p.englishName.toLowerCase()));
  const legendPlayable = HISTORICAL_PLAYERS.filter(
    (lg) => !activeEnglishSet.has(lg.englishName.toLowerCase())
  ).map((lg, i) => convertLegendToPlayablePlayer(lg, i));

  // 合并所有巅峰名宿 + 现役精英，取前 360 名（每队 12 人）按蛇形梦幻选秀分配！
  const combinedPool = [...legendPlayable, ...activePool]
    .sort((a, b) => b.ovr - a.ovr || b.pot - a.pot)
    .slice(0, 360);

  const teamIds = Object.keys(base.teams);
  // 让用户球队获得高顺位（#1–#3 随机感但固定靠前，便于第一时间领衔超级传奇）
  const orderedTeams = [userTeamId, ...teamIds.filter((id) => id !== userTeamId)];

  // 为传奇混战模式按豪阵均薪适配专属工资帽（1.85x 现代工资帽），确保 30 支豪华全明星战队不会全员锁死在第二土豪线之上！
  const fantasyCapScale = 1.85;
  const fantasyCapRules: LeagueCapRules = {
    ...base.capRules,
    seasonLabel: '传奇混战 2026–27',
    salaryCap: Math.round(base.capRules.salaryCap * fantasyCapScale),
    capFloor: Math.round(base.capRules.capFloor * fantasyCapScale),
    luxuryTax: Math.round(base.capRules.luxuryTax * fantasyCapScale),
    firstApron: Math.round(base.capRules.firstApron * fantasyCapScale),
    secondApron: Math.round(base.capRules.secondApron * fantasyCapScale),
    fullMle: Math.round(base.capRules.fullMle * fantasyCapScale),
    taxpayerMle: Math.round(base.capRules.taxpayerMle * fantasyCapScale),
    roomMle: Math.round(base.capRules.roomMle * fantasyCapScale),
    bae: Math.round(base.capRules.bae * fantasyCapScale),
    maxCashPerSeason: base.capRules.maxCashPerSeason,
  };

  const zeroStats = {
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

  const assignedPlayers: Record<string, Player> = {};
  combinedPool.forEach((player, idx) => {
    const round = Math.floor(idx / 30);
    const posInRound = idx % 30;
    const teamIdx = round % 2 === 0 ? posInRound : 29 - posInRound;
    const assignedTeamId = orderedTeams[teamIdx];
    assignedPlayers[player.id] = {
      ...player,
      teamId: assignedTeamId,
      fatigue: 6,
      injury: null,
      stats: { ...zeroStats },
      dynamicDuoWith: undefined,
      dynamicDuoName: undefined,
    };
  });

  // 为每支球队重建首发五虎、240分钟轮换（含首发保底时间）、薪资特例与导师制
  const nextTeams = { ...base.teams };
  const positions: Position[] = ['PG', 'SG', 'SF', 'PF', 'C'];
  for (const tid of teamIds) {
    const roster = Object.values(assignedPlayers)
      .filter((p) => p.teamId === tid)
      .sort((a, b) => b.ovr - a.ovr);

    const picked = new Set<string>();
    const startingLineup: Record<Position, string> = { PG: '', SG: '', SF: '', PF: '', C: '' };
    for (const slot of positions) {
      const c =
        roster.find((p) => !picked.has(p.id) && p.position === slot) ??
        roster.find((p) => !picked.has(p.id));
      if (c) {
        startingLineup[slot] = c.id;
        picked.add(c.id);
      }
    }

    const mins = [36, 34, 32, 30, 28, 24, 20, 18, 12, 6, 0, 0];
    const rawRotation: Record<string, number> = {};
    roster.forEach((p, i) => {
      rawRotation[p.id] = mins[i] ?? 0;
    });
    const rotationMinutes = normalizeRotationMinutes(roster, rawRotation, startingLineup);

    const payroll = roster.reduce((s, p) => s + p.contract.currentSalary, 0);
    const isUnderCap = payroll < fantasyCapRules.salaryCap;
    const isOverFirst = payroll >= fantasyCapRules.firstApron;
    const isOverSecond = payroll >= fantasyCapRules.secondApron;

    nextTeams[tid] = {
      ...nextTeams[tid],
      wins: 0,
      losses: 0,
      capHoldsTotal: 0,
      deadCapTotal: 0,
      deadCapSchedule: [],
      hardCappedAtFirstApron: false,
      staffBudget: getSeasonStaffBudget(fantasyCapRules),
      mentorships: [],
      exceptions: {
        fullMleRemaining: !isUnderCap && !isOverFirst ? fantasyCapRules.fullMle : 0,
        taxpayerMleRemaining: isOverFirst && !isOverSecond ? fantasyCapRules.taxpayerMle : 0,
        roomMleRemaining: isUnderCap ? fantasyCapRules.roomMle : 0,
        baeAvailable: !isUnderCap && !isOverFirst,
        tpes: [],
      },
      tactics: {
        ...nextTeams[tid].tactics,
        startingLineup,
        rotationMinutes,
        defensiveMatchup: { stopperId: null, doubleTeamStar: false },
      },
    };
  }

  // 按梦幻选秀后的真实阵容战力重排 7 年选秀权 projectedSlot（1=最弱，30=最强）
  const top3Score = (tid: string) => {
    const r = Object.values(assignedPlayers)
      .filter((p) => p.teamId === tid)
      .sort((a, b) => b.ovr - a.ovr);
    return r.slice(0, 3).reduce((s, p) => s + p.ovr, 0) / Math.max(1, Math.min(3, r.length));
  };
  const worstToBest = Object.keys(nextTeams).sort((a, b) => top3Score(a) - top3Score(b));
  const rankMap: Record<string, number> = {};
  worstToBest.forEach((tid, idx) => {
    rankMap[tid] = idx + 1;
  });
  const fantasyPicks = base.picks.map((pk) => {
    const rank = rankMap[pk.originalTeamId] ?? 15;
    return {
      ...pk,
      ownerTeamId: pk.originalTeamId,
      protection: 'unprotected' as const,
      isSwap: false,
      swapWithTeamId: undefined,
      projectedSlot: pk.round === 1 ? rank : 30 + rank,
    };
  });

  const userStar = Object.values(assignedPlayers)
    .filter((p) => p.teamId === userTeamId)
    .sort((a, b) => b.ovr - a.ovr)[0];

  const fantasyLeague: LeagueState = {
    ...base,
    currentDate: '2026-10-22',
    capRules: fantasyCapRules,
    players: assignedPlayers,
    teams: nextTeams,
    picks: fantasyPicks,
    schedule: buildScheduleForTeam(userTeamId, 2026, 0),
    inbox: buildInboxForTeam(nextTeams, assignedPlayers, userTeamId, fantasyCapRules.seasonLabel, '2026-10-22'),
    buyoutPool: [],
    buyoutMarketOpened: false,
    isFantasyLegendsMode: true,
    records: {
      singleGamePts: { playerName: '威尔特·张伯伦', teamId: 'PHI', value: 100, date: '1962-03-02' },
      singleGameReb: { playerName: '威尔特·张伯伦', teamId: 'PHI', value: 55, date: '1960-11-24' },
      singleGameAst: { playerName: '斯科特·斯凯尔斯', teamId: 'ORL', value: 30, date: '1990-12-30' },
      seasonPpg: { playerName: '威尔特·张伯伦', teamId: 'PHI', value: 50.4, seasonLabel: '历史纪录' },
    },
    scenarioMeta: {
      kind: 'fantasy-legends',
      label: '传奇混战梦幻联盟',
      startYear: 2026,
      description: '36 位历史巅峰名宿与现役球星 30 队蛇形选秀重组，82 场完整常规赛。',
    },
    leagueNews: [
      {
        id: `news-fantasy-start-${Date.now()}`,
        date: '2026-10-22',
        category: 'draft',
        headline: `传奇混战梦幻选秀落幕！${userStar?.name ?? '巅峰传奇'} 空降领衔 ${nextTeams[userTeamId]?.name}！`,
        detail: `乔丹、科比、奥尼尔、魔术师、伯德等巅峰历史名宿已与 2026–27 现役球星通过 30 队蛇形选秀重排格局，82 场完整常规赛正式开启！`,
      },
    ],
  };

  fantasyLeague.freeAgents = generateFreeAgentPool(fantasyLeague);
  fantasyLeague.ownerGoals = generateOwnerGoals(fantasyLeague);
  return fantasyLeague;
}

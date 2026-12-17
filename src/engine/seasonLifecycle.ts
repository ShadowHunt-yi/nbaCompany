import type {
  DraftProspect,
  LeagueNewsItem,
  LeagueState,
  PlayoffBracket,
  PlayoffSeries,
  Player,
  Position,
  RetiredLegendRecord,
  SeasonAwards,
  Team,
} from '@/domain';
import { buildScheduleForTeam } from '@/data/initialLeague';
import { getSeasonStaffBudget } from '@/data/staffMarket';
import {
  accumulateBoxScoreToSeasonStats,
  simulateFastLeagueGame,
  simulateFullGame,
  type FullGameSimulation,
} from './simEngine';
import { generateFreeAgentPool, getVetMinSalary, repairTeamRosterReferences, runDraftLottery } from './freeAgency';
import {
  advanceMentorships,
  buildOffseasonOptions,
  evaluateOwnerGoals,
  generateOwnerGoals,
  resolvePendingOption,
  selectAllNbaTeams,
  selectAllStarRosters,
  simulateConservingAiMatchups,
} from './livingLeague';
import { createDraftRoomWithPicks, executeDraftRoomPick, generateModernProspectClass } from './draftRoom';
import { buildHistoricalDraftClass } from './eraGenerator';
import { getEraRulesProfile, getRuleEvolutionMilestone } from './eraRules';
import { computeDirectedOffseasonDevelopment } from './playerDevelopment';
import {
  accumulateBoxScoreToAllTimeLedgerMutable,
  buildInitialAllTimeCareerStats,
  syncRetiredStatusToAllTimeLedger,
} from './allTimeRecords';
import { canPlayerPlaySlot, evaluateTeamPower } from './tacticsFit';

export { advanceMentorships };

function mergeSeriesStats(
  prev: PlayoffSeries['seriesPlayerStats'],
  sim: FullGameSimulation
): NonNullable<PlayoffSeries['seriesPlayerStats']> {
  const next: NonNullable<PlayoffSeries['seriesPlayerStats']> = { ...(prev ?? {}) };
  for (const [pid, line] of Object.entries(sim.finalBoxScore)) {
    if (line.minutesPlayed <= 0) continue;
    const cur = next[pid];
    next[pid] = cur
      ? {
          ...cur,
          games: cur.games + 1,
          pts: cur.pts + line.pts,
          reb: cur.reb + line.reb,
          ast: cur.ast + line.ast,
          stl: cur.stl + line.stl,
          blk: cur.blk + line.blk,
        }
      : {
          name: line.name,
          teamId: line.teamId,
          games: 1,
          pts: line.pts,
          reb: line.reb,
          ast: line.ast,
          stl: line.stl,
          blk: line.blk,
        };
  }
  return next;
}

function pickSeriesMvpName(
  seriesStats: PlayoffSeries['seriesPlayerStats'],
  winnerId: string,
  fallbackName: string
): string {
  if (!seriesStats) return fallbackName;
  const champPlayers = Object.values(seriesStats).filter((p) => p.teamId === winnerId);
  if (champPlayers.length === 0) return fallbackName;
  const best = champPlayers.reduce((a, b) => {
    const scoreA = a.pts * 1.25 + a.reb * 0.9 + a.ast * 1.2 + a.stl * 1.5 + a.blk * 1.5;
    const scoreB = b.pts * 1.25 + b.reb * 0.9 + b.ast * 1.2 + b.stl * 1.5 + b.blk * 1.5;
    return scoreB > scoreA ? b : a;
  });
  return best.name;
}

function hashPlayerSeasonRand(playerId: string, year: number): number {
  let h = year * 2654435761;
  for (let i = 0; i < playerId.length; i++) {
    h = Math.imul(h ^ playerId.charCodeAt(i), 2246822519);
  }
  h = (h ^ (h >>> 13)) >>> 0;
  return (h % 10000) / 10000;
}

function computeSeasonAwards(league: LeagueState): SeasonAwards {
  const allPlayers = Object.values(league.players);
  // 严格校验最低出场数（NBA 65场门槛按赛季折算为 ≥45场，彻底杜绝 gp=0 球员靠旧数据蝉联 MVP！）
  const qualified = allPlayers.filter((p) => p.stats.gp >= 45);
  const eligible = qualified.length >= 15 ? qualified : allPlayers.filter((p) => p.stats.gp >= 1);
  const pool = eligible.length > 0 ? eligible : allPlayers;

  const teamWinPct = (tid: string) => {
    const t = league.teams[tid];
    return t ? t.wins / Math.max(1, t.wins + t.losses) : 0.5;
  };

  const mvpPlayer = [...pool].sort((a, b) => {
    const sA = a.ovr * 1.2 + a.stats.ppg * 1.2 + a.stats.apg * 1.35 + a.stats.rpg * 0.75 + teamWinPct(a.teamId) * 26;
    const sB = b.ovr * 1.2 + b.stats.ppg * 1.2 + b.stats.apg * 1.35 + b.stats.rpg * 0.75 + teamWinPct(b.teamId) * 26;
    return sB - sA;
  })[0];

  const dpoyPlayer = [...pool].sort((a, b) => {
    const sA =
      a.ratings.defense * 1.6 +
      a.stats.bpg * 6 +
      a.stats.spg * 5 +
      (a.traits.some((t) => t.id === 'rim_protector' || t.id === 'lockdown') ? 8 : 0) +
      teamWinPct(a.teamId) * 14;
    const sB =
      b.ratings.defense * 1.6 +
      b.stats.bpg * 6 +
      b.stats.spg * 5 +
      (b.traits.some((t) => t.id === 'rim_protector' || t.id === 'lockdown') ? 8 : 0) +
      teamWinPct(b.teamId) * 14;
    return sB - sA;
  })[0];

  // 严格排除所有现役首发五虎成员，杜绝把 sixth-man 提拔进首发后依然白拿最佳第六人！
  const starterIdSet = new Set<string>();
  for (const t of Object.values(league.teams)) {
    for (const sid of Object.values(t.tactics.startingLineup)) {
      if (sid) starterIdSet.add(sid);
    }
  }
  const sixthPool = pool.filter(
    (p) => !starterIdSet.has(p.id) && (p.role === 'sixth-man' || p.role === 'rotation' || p.role === 'bench')
  );
  const fallbackNonStarters = pool.filter((p) => !starterIdSet.has(p.id));
  const sixthCandidates =
    sixthPool.length > 0 ? sixthPool : fallbackNonStarters.length > 0 ? fallbackNonStarters : pool;
  const sixthPlayer = [...sixthCandidates].sort(
    (a, b) => b.ovr + b.stats.ppg * 0.9 - (a.ovr + a.stats.ppg * 0.9)
  )[0];

  return {
    seasonYear: league.seasonYear,
    mvp: {
      playerId: mvpPlayer.id,
      name: mvpPlayer.name,
      teamId: mvpPlayer.teamId,
      summary: `OVR ${mvpPlayer.ovr} · ${mvpPlayer.stats.ppg}分 ${mvpPlayer.stats.rpg}板 ${mvpPlayer.stats.apg}助`,
    },
    dpoy: {
      playerId: dpoyPlayer.id,
      name: dpoyPlayer.name,
      teamId: dpoyPlayer.teamId,
      summary: `防守 ${dpoyPlayer.ratings.defense} · ${dpoyPlayer.stats.bpg}帽 ${dpoyPlayer.stats.spg}断`,
    },
    sixthMan: {
      playerId: sixthPlayer.id,
      name: sixthPlayer.name,
      teamId: sixthPlayer.teamId,
      summary: `替补火力 ${sixthPlayer.stats.ppg}分 · OVR ${sixthPlayer.ovr}`,
    },
  };
}

function applyPostFastGameRecovery(
  players: Record<string, Player>,
  homeRoster: Player[],
  awayRoster: Player[],
  boxScore: Record<string, { minutesPlayed: number }>,
  isBackToBack = false
): void {
  const baseRestRecovery = isBackToBack ? 4 : 12;
  for (const p of [...homeRoster, ...awayRoster]) {
    const latest = players[p.id];
    if (!latest) continue;

    let nextInjury = latest.injury;
    if (nextInjury) {
      const left = nextInjury.gamesRemaining - 1;
      nextInjury = left <= 0 ? null : { ...nextInjury, gamesRemaining: left };
    }

    const playedMin = boxScore[p.id]?.minutesPlayed ?? 0;
    let nextFatigue: number;
    if (playedMin >= 28) {
      const rested = Math.max(4, latest.fatigue - baseRestRecovery);
      const gameGain = Math.round((playedMin - 24) * 0.65 + (latest.age >= 33 ? 3 : 0));
      nextFatigue = Math.max(8, Math.min(82, rested + gameGain));
    } else if (playedMin >= 12) {
      const rested = Math.max(4, latest.fatigue - baseRestRecovery);
      nextFatigue = Math.max(5, Math.min(72, rested + 2));
    } else {
      // 未出场、轮休或养伤球员深度恢复体能
      nextFatigue = Math.max(4, latest.fatigue - 14);
    }

    if (nextInjury !== latest.injury || nextFatigue !== latest.fatigue) {
      players[p.id] = {
        ...latest,
        injury: nextInjury,
        fatigue: nextFatigue,
      };
    }
  }
}

/**
 * 分区排位排序（含同战绩决胜规则）：
 * 胜场 > 少负场 > 赛季净胜分（pointDiff） > 球队综合实力（evaluateTeamPower.powerRating） > 队名确定性兜底
 */
export function sortConferenceStandings(
  teams: Team[],
  players: Record<string, Player>,
  pointDiffByTeam?: Record<string, number>
): Team[] {
  const rosterByTeam = new Map<string, Player[]>();
  for (const p of Object.values(players)) {
    const arr = rosterByTeam.get(p.teamId) ?? [];
    arr.push(p);
    rosterByTeam.set(p.teamId, arr);
  }
  const powerCache = new Map<string, number>();
  const getPower = (t: Team) => {
    let cached = powerCache.get(t.id);
    if (cached === undefined) {
      cached = evaluateTeamPower(t, rosterByTeam.get(t.id) ?? []).powerRating;
      powerCache.set(t.id, cached);
    }
    return cached;
  };
  return [...teams].sort((a, b) => {
    const winDiff = b.wins - a.wins;
    if (winDiff !== 0) return winDiff;
    const lossDiff = a.losses - b.losses;
    if (lossDiff !== 0) return lossDiff;
    const ptDiff = (pointDiffByTeam?.[b.id] ?? 0) - (pointDiffByTeam?.[a.id] ?? 0);
    if (ptDiff !== 0) return ptDiff;
    const powerDiff = getPower(b) - getPower(a);
    if (Math.abs(powerDiff) > 0.0001) return powerDiff;
    return a.id.localeCompare(b.id);
  });
}

/**
 * 一键模拟常规赛剩余赛程至 82 场结束，自动评定赛季三大奖项并生成东西部前八季后赛对阵树！
 */
export function simRegularSeasonToPlayoffs(league: LeagueState): LeagueState {
  if (league.phase !== 'REGULAR_SEASON') return league;
  let nextTeams = { ...league.teams };
  let nextPlayers = { ...league.players };

  const baseLedger =
    league.allTimeCareerStats && Object.keys(league.allTimeCareerStats).length > 0
      ? league.allTimeCareerStats
      : buildInitialAllTimeCareerStats(league.players, league.seasonYear);
  let nextAllTimeLedger: Record<string, import('@/domain').AllTimePlayerLedgerEntry> = {};
  for (const [k, v] of Object.entries(baseLedger)) {
    nextAllTimeLedger[k] = { ...v };
  }

  // 1. 先真实模拟用户赛程中全部剩余比赛（含完整 Box Score 与比分写回）
  let simSeed = league.seasonYear * 7919 + 13;
  const nextSchedule = league.schedule.map((g) => {
    if (g.status !== 'upcoming') return g;
    const home = nextTeams[g.homeTeamId];
    const away = nextTeams[g.awayTeamId];
    if (!home || !away) return g;
    if (home.wins + home.losses >= 82 || away.wins + away.losses >= 82) {
      // 严禁把任何已满 82 场的比赛残留在 schedule 里保持 upcoming 状态，彻底杜绝季后赛继续模拟常规赛！
      return {
        ...g,
        status: 'final' as const,
        note: '本队或对手常规赛已打满 82 场（自动收官）',
      };
    }
    const hr = Object.values(nextPlayers).filter((p) => p.teamId === home.id);
    const ar = Object.values(nextPlayers).filter((p) => p.teamId === away.id);
    const sim = simulateFastLeagueGame(home, away, hr, ar, simSeed++, league.seasonYear);
    const homeWon = sim.homeScore > sim.awayScore;
    nextTeams[home.id] = {
      ...home,
      wins: home.wins + (homeWon ? 1 : 0),
      losses: home.losses + (homeWon ? 0 : 1),
    };
    nextTeams[away.id] = {
      ...away,
      wins: away.wins + (homeWon ? 0 : 1),
      losses: away.losses + (homeWon ? 1 : 0),
    };
    nextPlayers = accumulateBoxScoreToSeasonStats(nextPlayers, sim, league.seasonYear);
    accumulateBoxScoreToAllTimeLedgerMutable(nextAllTimeLedger, nextPlayers, sim.finalBoxScore);
    // 同步递减主客两队现有伤病剩余场次并刷新常规赛跨场体能，防止中期轻伤冻结 40+ 场带入季后赛 G1！
    applyPostFastGameRecovery(nextPlayers, hr, ar, sim.finalBoxScore, Boolean(g.isBackToBack));
    return {
      ...g,
      status: 'final' as const,
      homeScore: sim.homeScore,
      awayScore: sim.awayScore,
      note: '常规赛收官已真实模拟',
    };
  });

  // 2. 全联盟 30 队剩余场次两两真实对打补齐至 82 场（严格保证全联盟总胜场 === 总负场，且所有 30 队球员产真实数据！）
  const conserved = simulateConservingAiMatchups(
    nextTeams,
    nextPlayers,
    null,
    82,
    league.seasonYear * 4093 + 97,
    league.seasonYear,
    nextAllTimeLedger
  );
  nextTeams = conserved.teams;
  nextPlayers = conserved.players;
  if (conserved.allTimeCareerStats) {
    nextAllTimeLedger = conserved.allTimeCareerStats;
  }

  // 推进用户球队导师进度
  const userMent = advanceMentorships(nextTeams[league.userTeamId], nextPlayers, 45);
  nextTeams[league.userTeamId] = userMent.team;
  nextPlayers = userMent.players;

  // 汇总赛季净胜分（含已打完赛程 + 补齐的 AI 对打），用于同战绩分区排位决胜（Point Diff -> evaluateTeamPower）
  const pointDiffByTeam: Record<string, number> = { ...(conserved.pointDiffByTeam ?? {}) };
  for (const g of nextSchedule) {
    if (g.status === 'final' && typeof g.homeScore === 'number' && typeof g.awayScore === 'number') {
      const diff = g.homeScore - g.awayScore;
      pointDiffByTeam[g.homeTeamId] = (pointDiffByTeam[g.homeTeamId] ?? 0) + diff;
      pointDiffByTeam[g.awayTeamId] = (pointDiffByTeam[g.awayTeamId] ?? 0) - diff;
    }
  }

  // 东西部前十排位（带净胜分 + 战力评估同战绩决胜）+ 自动结算 NBA 附加赛（Play-In：7v8 / 9v10 / 败者组生死战）
  const eastSorted = sortConferenceStandings(
    Object.values(nextTeams).filter((t) => t.conference === 'East'),
    nextPlayers,
    pointDiffByTeam
  );
  const westSorted = sortConferenceStandings(
    Object.values(nextTeams).filter((t) => t.conference === 'West'),
    nextPlayers,
    pointDiffByTeam
  );

  const resolveConfPlayIn = (conf: 'East' | 'West', sorted: Team[]) => {
    const t7 = sorted[6];
    const t8 = sorted[7];
    const t9 = sorted[8];
    const t10 = sorted[9];
    const simOne = (home: Team, away: Team, tag: string) => {
      const hr = Object.values(nextPlayers).filter((p) => p.teamId === home.id);
      const ar = Object.values(nextPlayers).filter((p) => p.teamId === away.id);
      let tagHash = conf === 'East' ? 1009 : 2029;
      for (let i = 0; i < tag.length; i++) {
        tagHash = (tagHash * 31 + tag.charCodeAt(i)) | 0;
      }
      const r = simulateFullGame(
        tag,
        home,
        away,
        hr,
        ar,
        Math.abs(league.seasonYear * 97 + tagHash) % 100000,
        undefined,
        league.seasonYear
      );
      // 将附加赛产生的伤病与疲劳同步落地至季后赛名单，确保附加赛激战真实消耗球员状态
      const injMap = new Map(r.newInjuries.map((item) => [item.playerId, item.injury]));
      for (const [pid, pl] of Object.entries(nextPlayers)) {
        if (pl.teamId !== home.id && pl.teamId !== away.id) continue;
        const nextInj = injMap.has(pid) ? (injMap.get(pid) ?? null) : pl.injury;
        const nextFat = r.fatigueUpdates[pid] !== undefined ? r.fatigueUpdates[pid] : pl.fatigue;
        if (nextInj !== pl.injury || nextFat !== pl.fatigue) {
          nextPlayers[pid] = { ...pl, injury: nextInj, fatigue: nextFat };
        }
      }
      return r.homeScore > r.awayScore ? home : away;
    };
    const seed7 = simOne(t7, t8, `pi-${conf}-78`);
    const loser78 = seed7.id === t7.id ? t8 : t7;
    const winner910 = simOne(t9, t10, `pi-${conf}-910`);
    const seed8 = simOne(loser78, winner910, `pi-${conf}-final`);
    return {
      top8: [...sorted.slice(0, 6), seed7, seed8],
      result: {
        conference: conf,
        seed7TeamId: seed7.id,
        seed8TeamId: seed8.id,
        summary: `7/8名战 ${seed7.name} 胜出锁定 #7；生死战 ${seed8.name} 淘汰 ${
          seed8.id === loser78.id ? winner910.name : loser78.name
        } 拿到 #8！`,
      },
    };
  };

  const eraRules = getEraRulesProfile(league.seasonYear);
  let eastTop8: Team[];
  let westTop8: Team[];
  let playInResults: LeagueState['playInResults'];
  if (eraRules.playInEnabled) {
    const eastPI = resolveConfPlayIn('East', eastSorted);
    const westPI = resolveConfPlayIn('West', westSorted);
    eastTop8 = eastPI.top8;
    westTop8 = westPI.top8;
    playInResults = [westPI.result, eastPI.result];
  } else {
    // 2020–21 之前经典年代无季后赛附加赛：东西部常规赛前 8 名直接晋级季后赛首轮！
    eastTop8 = eastSorted.slice(0, 8);
    westTop8 = westSorted.slice(0, 8);
    playInResults = [];
  }

  const pairings: Array<[number, number]> = [
    [0, 7],
    [3, 4],
    [2, 5],
    [1, 6],
  ];

  const series: PlayoffSeries[] = [];
  pairings.forEach(([hi, lo], idx) => {
    series.push({
      id: `po-${league.seasonYear}-w1-${idx}`,
      round: 1,
      conference: 'West',
      higherSeedId: westTop8[hi].id,
      lowerSeedId: westTop8[lo].id,
      higherSeedRank: hi + 1,
      lowerSeedRank: lo + 1,
      higherWins: 0,
      lowerWins: 0,
    });
    series.push({
      id: `po-${league.seasonYear}-e1-${idx}`,
      round: 1,
      conference: 'East',
      higherSeedId: eastTop8[hi].id,
      lowerSeedId: eastTop8[lo].id,
      higherSeedRank: hi + 1,
      lowerSeedRank: lo + 1,
      higherWins: 0,
      lowerWins: 0,
    });
  });

  const updatedLeague: LeagueState = {
    ...league,
    currentDate: `${league.seasonYear}-04-19`,
    phase: 'PLAYOFFS',
    teams: nextTeams,
    players: nextPlayers,
    schedule: nextSchedule,
    playInResults,
    playoffs: {
      seasonYear: league.seasonYear,
      currentRound: 1,
      series,
    },
    lotteryResults: [],
  };

  const awards = computeSeasonAwards(updatedLeague);
  const allNbaRes = selectAllNbaTeams(updatedLeague);
  let finalPlayers = allNbaRes.players;
  let allStarRosters = updatedLeague.allStarRosters;
  const extraNews: LeagueNewsItem[] = [];
  if (!allStarRosters) {
    const asg = selectAllStarRosters({ ...updatedLeague, players: finalPlayers });
    allStarRosters = asg.rosters;
    finalPlayers = asg.players;
    extraNews.push(asg.news);
  }

  // 检查单季场均得分王纪录（最低出勤 45 场）
  let nextRecords = updatedLeague.records;
  const scoringLeader = Object.values(finalPlayers)
    .filter((p) => p.stats.gp >= 45)
    .sort((a, b) => b.stats.ppg - a.stats.ppg)[0];
  if (scoringLeader && scoringLeader.stats.ppg > updatedLeague.records.seasonPpg.value) {
    nextRecords = {
      ...updatedLeague.records,
      seasonPpg: {
        playerName: scoringLeader.name,
        teamId: scoringLeader.teamId,
        value: Number(scoringLeader.stats.ppg.toFixed(1)),
        seasonLabel: league.capRules.seasonLabel,
      },
    };
    extraNews.unshift({
      id: `news-rec-ppg-${league.seasonYear}-${scoringLeader.id}`,
      date: updatedLeague.currentDate,
      category: 'record',
      headline: `历史得分王新纪录！${scoringLeader.name} 单季轰下场均 ${scoringLeader.stats.ppg.toFixed(1)} 分`,
      detail: `${scoringLeader.name} 打破原纪录（${updatedLeague.records.seasonPpg.value.toFixed(1)} 分），载入本档联盟史册。`,
    });
  }

  const userInPlayoffs = [...eastTop8, ...westTop8].some((t) => t.id === league.userTeamId);
  const newMessages = [...updatedLeague.inbox];
  if (userMent.breakthroughs.length > 0) {
    newMessages.unshift({
      id: `inbox-ment-${Date.now()}`,
      date: updatedLeague.currentDate,
      category: 'mentorship',
      title: '老将导师制重大突破！',
      body: userMent.breakthroughs.join(' '),
      read: false,
      resolved: true,
    });
  }
  newMessages.unshift({
    id: `inbox-awards-${league.seasonYear}`,
    date: updatedLeague.currentDate,
    category: 'owner',
    title: `${league.capRules.seasonLabel} 常规赛收官 · MVP：${awards.mvp.name}`,
    body: `常规赛 82 场全部落幕！MVP：${awards.mvp.name}，DPOY：${awards.dpoy.name}，最佳第六人：${awards.sixthMan.name}，All-NBA 最佳阵容已出炉。${
      userInPlayoffs
        ? '恭喜！你的球队已锁定季后赛席位，请前往「赛程」页开启季后赛征程！'
        : '本季遗憾无缘季后赛，可一键模拟完季后赛后在 60 顺位选秀大会摘下建队新星！'
    }`,
    read: false,
    resolved: true,
  });

  return evaluateOwnerGoals(
    {
      ...updatedLeague,
      players: finalPlayers,
      records: nextRecords,
      allTimeCareerStats: nextAllTimeLedger,
      allStarRosters,
      allNbaTeams: allNbaRes.allNba,
      latestAwards: awards,
      leagueNews: [...extraNews, ...updatedLeague.leagueNews].slice(0, 40),
      inbox: newMessages,
    },
    'regular-end'
  );
}

function advanceBracketIfRoundComplete(
  bracket: PlayoffBracket,
  teams: Record<string, Team>
): PlayoffBracket {
  const curRound = bracket.currentRound;
  const roundSeries = bracket.series.filter((s) => s.round === curRound);
  if (!roundSeries.every((s) => Boolean(s.winnerId))) return bracket;

  if (curRound === 4) {
    const finals = roundSeries[0];
    return {
      ...bracket,
      championId: finals.winnerId,
    };
  }

  const nextRound = (curRound + 1) as 2 | 3 | 4;
  const nextSeries: PlayoffSeries[] = [...bracket.series];

  if (nextRound === 2 || nextRound === 3) {
    for (const conf of ['West', 'East'] as const) {
      const winners = roundSeries
        .filter((s) => s.conference === conf)
        .map((s) => {
          const isHigher = s.winnerId === s.higherSeedId;
          return {
            teamId: s.winnerId!,
            rank: isHigher ? s.higherSeedRank : s.lowerSeedRank,
          };
        });
      for (let i = 0; i < winners.length; i += 2) {
        const a = winners[i];
        const b = winners[i + 1];
        if (!a || !b) continue;
        const higher = a.rank <= b.rank ? a : b;
        const lower = a.rank <= b.rank ? b : a;
        nextSeries.push({
          id: `po-${bracket.seasonYear}-${conf.toLowerCase()}${nextRound}-${i / 2}`,
          round: nextRound,
          conference: conf,
          higherSeedId: higher.teamId,
          lowerSeedId: lower.teamId,
          higherSeedRank: higher.rank,
          lowerSeedRank: lower.rank,
          higherWins: 0,
          lowerWins: 0,
        });
      }
    }
  } else {
    // NBA 总决赛：严格按照常规赛战绩决定主场优势（不再硬编码西部主场！）
    const westChamp = roundSeries.find((s) => s.conference === 'West');
    const eastChamp = roundSeries.find((s) => s.conference === 'East');
    if (westChamp?.winnerId && eastChamp?.winnerId) {
      const wTeam = teams[westChamp.winnerId];
      const eTeam = teams[eastChamp.winnerId];
      const eastBetter =
        (eTeam?.wins ?? 0) > (wTeam?.wins ?? 0) ||
        ((eTeam?.wins ?? 0) === (wTeam?.wins ?? 0) && (eTeam?.losses ?? 0) < (wTeam?.losses ?? 0));
      nextSeries.push({
        id: `po-${bracket.seasonYear}-finals`,
        round: 4,
        conference: 'Finals',
        higherSeedId: eastBetter ? eastChamp.winnerId : westChamp.winnerId,
        lowerSeedId: eastBetter ? westChamp.winnerId : eastChamp.winnerId,
        higherSeedRank: 1,
        lowerSeedRank: 1,
        higherWins: 0,
        lowerWins: 0,
      });
    }
  }

  return {
    ...bracket,
    currentRound: nextRound,
    series: nextSeries,
  };
}

/**
 * 将季后赛 7 场系列赛的针对性棋局布置（缩减轮换 / Box-and-1 / 护框收缩 / 节奏调控）实时映射为本场生效的临时战术快照
 */
export function applyPlayoffSeriesGamePlan(
  team: Team,
  roster: Player[],
  plan?: PlayoffSeries['userGamePlan']
): Team {
  if (!plan) return team;
  let nextTactics = { ...team.tactics };

  // 1. 季后赛缩减轮换（8人铁血 / 7人死操主力：把板凳时间压缩给前 7–8 名核心）
  if (plan.rotationTightness !== 'normal-9') {
    const sorted = [...roster]
      .filter((p) => !p.injury || p.injury.playable)
      .sort((a, b) => b.ovr - a.ovr);
    const keepCount = plan.rotationTightness === 'star-7' ? 7 : 8;
    const minsPreset =
      keepCount === 7 ? [41, 39, 38, 36, 34, 28, 24] : [39, 37, 36, 34, 32, 24, 20, 18];
    const tightRot: Record<string, number> = {};
    sorted.forEach((p, idx) => {
      tightRot[p.id] = idx < keepCount ? minsPreset[idx] ?? 18 : 0;
    });
    nextTactics = { ...nextTactics, rotationMinutes: tightRot };
  }

  // 2. 防守针对变阵
  if (plan.defensiveAdjustment === 'box-and-one') {
    nextTactics = {
      ...nextTactics,
      defensiveMatchup: { ...nextTactics.defensiveMatchup, doubleTeamStar: true },
    };
  } else if (plan.defensiveAdjustment === 'pack-paint') {
    nextTactics = {
      ...nextTactics,
      defenseScheme: 'pack-paint',
      defenseFocus: 'protect-paint',
    };
  } else if (plan.defensiveAdjustment === 'switch-hunt') {
    nextTactics = {
      ...nextTactics,
      offenseFocus: 'feed-star',
    };
  }

  // 3. 节奏调控
  if (plan.paceAdjustment === 'grind-slow') {
    nextTactics = { ...nextTactics, pace: Math.max(38, nextTactics.pace - 12) };
  } else if (plan.paceAdjustment === 'push-tempo') {
    nextTactics = { ...nextTactics, pace: Math.min(92, nextTactics.pace + 12) };
  }

  return { ...team, tactics: nextTactics };
}

/**
 * AI 对手主帅基于刚结束的一场季后赛 Box Score 与分差生成下一战（G2–G7）真实反制情报！
 */
function buildAiSeriesCounterNote(
  series: PlayoffSeries,
  sim: FullGameSimulation,
  userTeamId: string,
  teams: Record<string, Team>
): string | undefined {
  if (series.higherSeedId !== userTeamId && series.lowerSeedId !== userTeamId) return undefined;
  if (series.higherWins >= 4 || series.lowerWins >= 4) return undefined;
  const oppId = series.higherSeedId === userTeamId ? series.lowerSeedId : series.higherSeedId;
  const oppTeam = teams[oppId];
  const userIsHome = sim.homeTeamId === userTeamId;
  const userScore = userIsHome ? sim.homeScore : sim.awayScore;
  const oppScore = userIsHome ? sim.awayScore : sim.homeScore;

  const userLines = Object.values(sim.finalBoxScore).filter((b) => b.teamId === userTeamId);
  const topUser = [...userLines].sort((a, b) => b.pts - a.pts)[0];
  const userTpa = userLines.reduce((s, b) => s + b.tpa, 0);
  const userTpm = userLines.reduce((s, b) => s + b.tpm, 0);
  const nextGameNo = series.higherWins + series.lowerWins + 1;

  if (userScore > oppScore) {
    if (userTpm >= 13 && userTpa >= 32) {
      return `【G${nextGameNo} 对手球探反制】${oppTeam?.name ?? '对手'}主帅复盘 G${nextGameNo - 1} 后认为你队三分雨（${userTpm}/${userTpa}）失控，下场将扩大外线扑防！建议改打「内线攻坚」或启用「点名错位」。`;
    }
    if (topUser && topUser.pts >= 30) {
      return `【G${nextGameNo} 对手球探反制】${oppTeam?.name ?? '对手'}将在 G${nextGameNo} 对狂砍 ${topUser.pts} 分的 ${topUser.name} 祭出高强度夹击！建议激活射手群转移球或调整进攻专注。`;
    }
    return `【G${nextGameNo} 对手球探反制】${oppTeam?.name ?? '对手'}落败后决定压缩至 8 人铁血轮换并加强禁区对抗，请提前关注本队核心体能！`;
  }
  return `【G${nextGameNo} 系列赛复盘】G${nextGameNo - 1} 告负（${userScore}-${oppScore}），对手 MVP ${sim.mvp.name} 砍下 ${sim.mvp.pts} 分。建议在下方系列赛棋局切换「Box-and-1 锁死核心」或「7/8 人缩减轮换」反击！`;
}

/**
 * 模拟季后赛某一轮的所有未完结系列赛（或推进单场）
 */
export function simulatePlayoffRound(league: LeagueState, seedBase: number): {
  league: LeagueState;
  lastUserSim: FullGameSimulation | null;
} {
  if (league.phase !== 'PLAYOFFS' || !league.playoffs || league.playoffs.championId) {
    return { league, lastUserSim: null };
  }
  let bracket = structuredClone(league.playoffs);
  const curRound = bracket.currentRound;
  let lastUserSim: FullGameSimulation | null = null;
  let finalsMvpName = bracket.finalsMvpName;
  const nextPlayers = { ...league.players };

  for (let i = 0; i < bracket.series.length; i++) {
    const s = bracket.series[i];
    if (s.round !== curRound || s.winnerId) continue;

    let guard = 0;
    while (s.higherWins < 4 && s.lowerWins < 4 && guard < 10) {
      guard++;
      const gameNo = s.higherWins + s.lowerWins + 1;
      const higherIsHome = [1, 2, 5, 7].includes(gameNo);
      const homeId = higherIsHome ? s.higherSeedId : s.lowerSeedId;
      const awayId = higherIsHome ? s.lowerSeedId : s.higherSeedId;

      const rawHome = league.teams[homeId];
      const rawAway = league.teams[awayId];
      const homeRoster = Object.values(nextPlayers).filter((p) => p.teamId === homeId);
      const awayRoster = Object.values(nextPlayers).filter((p) => p.teamId === awayId);
      const home =
        homeId === league.userTeamId
          ? applyPlayoffSeriesGamePlan(rawHome, homeRoster, s.userGamePlan)
          : rawHome;
      const away =
        awayId === league.userTeamId
          ? applyPlayoffSeriesGamePlan(rawAway, awayRoster, s.userGamePlan)
          : rawAway;
      const sim = simulateFullGame(
        `${s.id}-g${gameNo}`,
        home,
        away,
        homeRoster,
        awayRoster,
        seedBase + i * 37 + gameNo * 13,
        undefined,
        league.seasonYear
      );

      // 季后赛逐场同步结算新伤病、旧伤康复倒计时与疲劳度（不再跨场满血重置！）
      const newInjuryMap = new Map(sim.newInjuries.map((item) => [item.playerId, item.injury]));
      for (const p of [...homeRoster, ...awayRoster]) {
        const latest = nextPlayers[p.id];
        if (!latest) continue;
        let nextInjury = latest.injury;
        if (newInjuryMap.has(p.id)) {
          nextInjury = newInjuryMap.get(p.id) ?? null;
        } else if (nextInjury) {
          const left = nextInjury.gamesRemaining - 1;
          nextInjury = left <= 0 ? null : { ...nextInjury, gamesRemaining: left };
        }
        const nextFatigue =
          sim.fatigueUpdates[p.id] !== undefined
            ? sim.fatigueUpdates[p.id]
            : Math.max(4, latest.fatigue - 6);
        if (nextInjury !== latest.injury || nextFatigue !== latest.fatigue) {
          nextPlayers[p.id] = { ...latest, fatigue: nextFatigue, injury: nextInjury };
        }
      }

      const winnerId = sim.homeScore > sim.awayScore ? homeId : awayId;
      if (winnerId === s.higherSeedId) s.higherWins += 1;
      else s.lowerWins += 1;
      s.gameLogs = [
        ...(s.gameLogs ?? []),
        {
          gameNo,
          homeTeamId: homeId,
          awayTeamId: awayId,
          homeScore: sim.homeScore,
          awayScore: sim.awayScore,
          mvpName: sim.mvp.name,
          mvpLine: `${sim.mvp.pts}分${sim.mvp.reb}板${sim.mvp.ast}助`,
        },
      ];

      s.seriesPlayerStats = mergeSeriesStats(s.seriesPlayerStats, sim);

      if (homeId === league.userTeamId || awayId === league.userTeamId) {
        lastUserSim = sim;
      }
      if (s.round === 4 && (s.higherWins === 4 || s.lowerWins === 4)) {
        const finalsWinnerId = s.higherWins >= 4 ? s.higherSeedId : s.lowerSeedId;
        finalsMvpName = pickSeriesMvpName(s.seriesPlayerStats, finalsWinnerId, sim.mvp.name);
      }
    }
    s.winnerId = s.higherWins >= 4 ? s.higherSeedId : s.lowerSeedId;
  }

  bracket = advanceBracketIfRoundComplete(bracket, league.teams);
  if (finalsMvpName) bracket.finalsMvpName = finalsMvpName;

  const nextTeams = { ...league.teams };
  let nextPhase: LeagueState['phase'] = league.phase;
  const nextHistory = [...league.dynastyHistory];
  let latestAwards = league.latestAwards;

  if (bracket.championId) {
    const champ = nextTeams[bracket.championId];
    if (champ) {
      nextTeams[champ.id] = {
        ...champ,
        championships: champ.championships + 1,
        championshipYears: [...champ.championshipYears, league.seasonYear],
        gmTrust: champ.id === league.userTeamId ? Math.min(100, champ.gmTrust + 18) : champ.gmTrust,
      };
      const userT = nextTeams[league.userTeamId];
      nextHistory.unshift({
        seasonYear: league.seasonYear,
        championTeamId: champ.id,
        championName: `${champ.city}${champ.name}`,
        finalsMvp: bracket.finalsMvpName ?? '总决赛 MVP',
        mvpName: latestAwards?.mvp.name ?? 'MVP',
        userRecord: `${userT.wins}-${userT.losses}`,
      });
      if (latestAwards) {
        latestAwards = {
          ...latestAwards,
          championTeamId: champ.id,
          finalsMvpName: bracket.finalsMvpName,
        };
      }
    }
    nextPhase = 'NBA_DRAFT';
  }

  const nextLeague: LeagueState = {
    ...league,
    phase: nextPhase,
    currentDate: bracket.championId
      ? `${league.seasonYear}-06-25`
      : `${league.seasonYear}-05-${10 + curRound * 5}`,
    teams: nextTeams,
    players: nextPlayers,
    playoffs: bracket,
    latestAwards,
    dynastyHistory: nextHistory,
  };

  if (bracket.championId) {
    // 给冠军队全员颁发总冠军戒指 + 自动开启乐透抽签、自由市场、30 顺位选秀大会与休赛期 PO/TO 选项
    const ringPlayers = { ...nextLeague.players };
    for (const [pid, pl] of Object.entries(ringPlayers)) {
      if (pl.teamId === bracket.championId) {
        ringPlayers[pid] = { ...pl, rings: (pl.rings ?? 0) + 1 };
      }
    }
    nextLeague.players = ringPlayers;
    nextLeague.lotteryResults = runDraftLottery(nextLeague);
    nextLeague.lotteryCompleted = true;
    nextLeague.freeAgents = generateFreeAgentPool(nextLeague);
    const roomBundle = createDraftRoomWithPicks(nextLeague);
    nextLeague.draftRoom = roomBundle.draftRoom;
    nextLeague.picks = roomBundle.nextPicks;
    nextLeague.pendingOptions = buildOffseasonOptions(nextLeague);
    const evaluated = evaluateOwnerGoals(nextLeague, 'playoffs-end');
    nextLeague.teams = evaluated.teams;
    nextLeague.ownerGoals = evaluated.ownerGoals;
    nextLeague.inbox = evaluated.inbox;
    nextLeague.gmFired = evaluated.gmFired;
    nextLeague.jobOffers = evaluated.jobOffers;
  }

  return {
    league: nextLeague,
    lastUserSim,
  };
}

/**
 * 季后赛逐场结算：将单场（2K 虚拟播报或直接模拟）结果写回指定季后赛系列赛，并自动处理晋级/夺冠与乐透抽签
 */
export function recordSinglePlayoffGame(
  league: LeagueState,
  seriesId: string,
  sim: FullGameSimulation
): LeagueState {
  if (!league.playoffs) return league;
  let bracket = structuredClone(league.playoffs);
  const series = bracket.series.find((s) => s.id === seriesId);
  if (!series || series.winnerId) return league;

  const gameNo = series.higherWins + series.lowerWins + 1;
  // 防双击并发重复记账：按 sim.gameId（或同场序号）幂等去重
  if (series.gameLogs?.some((g) => g.gameId && g.gameId === sim.gameId)) {
    return league;
  }
  const winnerId = sim.homeScore > sim.awayScore ? sim.homeTeamId : sim.awayTeamId;
  if (winnerId === series.higherSeedId) series.higherWins += 1;
  else series.lowerWins += 1;
  series.gameLogs = [
    ...(series.gameLogs ?? []),
    {
      gameId: sim.gameId,
      gameNo,
      homeTeamId: sim.homeTeamId,
      awayTeamId: sim.awayTeamId,
      homeScore: sim.homeScore,
      awayScore: sim.awayScore,
      mvpName: sim.mvp.name,
      mvpLine: `${sim.mvp.pts}分${sim.mvp.reb}板${sim.mvp.ast}助`,
    },
  ];

  series.seriesPlayerStats = mergeSeriesStats(series.seriesPlayerStats, sim);
  const counterNote = buildAiSeriesCounterNote(series, sim, league.userTeamId, league.teams);
  if (counterNote) series.aiCounterNote = counterNote;

  if (series.higherWins >= 4 || series.lowerWins >= 4) {
    series.winnerId = series.higherWins >= 4 ? series.higherSeedId : series.lowerSeedId;
    if (series.round === 4) {
      bracket.finalsMvpName = pickSeriesMvpName(series.seriesPlayerStats, series.winnerId, sim.mvp.name);
    }
  }

  bracket = advanceBracketIfRoundComplete(bracket, league.teams);
  // 季后赛单场数据归入 series.seriesPlayerStats，不再污染常规赛 stats 与生涯常规赛归档！
  const nextPlayers = { ...league.players };
  const newInjuryMap = new Map(sim.newInjuries.map((item) => [item.playerId, item.injury]));
  for (const [pid, player] of Object.entries(nextPlayers)) {
    if (player.teamId !== sim.homeTeamId && player.teamId !== sim.awayTeamId) continue;
    let nextInjury = player.injury;
    if (newInjuryMap.has(pid)) {
      nextInjury = newInjuryMap.get(pid) ?? null;
    } else if (nextInjury) {
      const left = nextInjury.gamesRemaining - 1;
      nextInjury = left <= 0 ? null : { ...nextInjury, gamesRemaining: left };
    }
    const nextFatigue =
      sim.fatigueUpdates[pid] !== undefined
        ? sim.fatigueUpdates[pid]
        : Math.max(4, player.fatigue - 6);
    if (nextInjury !== player.injury || nextFatigue !== player.fatigue) {
      nextPlayers[pid] = { ...player, fatigue: nextFatigue, injury: nextInjury };
    }
  }

  const nextTeams = { ...league.teams };
  let nextPhase: LeagueState['phase'] = league.phase;
  const nextHistory = [...league.dynastyHistory];
  let latestAwards = league.latestAwards;

  if (bracket.championId) {
    const champ = nextTeams[bracket.championId];
    if (champ) {
      nextTeams[champ.id] = {
        ...champ,
        championships: champ.championships + 1,
        championshipYears: [...champ.championshipYears, league.seasonYear],
        gmTrust: champ.id === league.userTeamId ? Math.min(100, champ.gmTrust + 18) : champ.gmTrust,
      };
      const userT = nextTeams[league.userTeamId];
      nextHistory.unshift({
        seasonYear: league.seasonYear,
        championTeamId: champ.id,
        championName: `${champ.city}${champ.name}`,
        finalsMvp: bracket.finalsMvpName ?? sim.mvp.name,
        mvpName: latestAwards?.mvp.name ?? 'MVP',
        userRecord: `${userT.wins}-${userT.losses}`,
      });
      if (latestAwards) {
        latestAwards = {
          ...latestAwards,
          championTeamId: champ.id,
          finalsMvpName: bracket.finalsMvpName ?? sim.mvp.name,
        };
      }
    }
    nextPhase = 'NBA_DRAFT';
  }

  const nextLeague: LeagueState = {
    ...league,
    phase: nextPhase,
    currentDate: bracket.championId ? `${league.seasonYear}-06-25` : league.currentDate,
    teams: nextTeams,
    players: nextPlayers,
    playoffs: bracket,
    latestAwards,
    dynastyHistory: nextHistory,
  };

  if (bracket.championId) {
    // 给冠军队全员颁发总冠军戒指 + 自动开启乐透抽签、自由市场、30 顺位选秀大会与休赛期 PO/TO 选项
    const ringPlayers = { ...nextLeague.players };
    for (const [pid, pl] of Object.entries(ringPlayers)) {
      if (pl.teamId === bracket.championId) {
        ringPlayers[pid] = { ...pl, rings: (pl.rings ?? 0) + 1 };
      }
    }
    nextLeague.players = ringPlayers;
    nextLeague.lotteryResults = runDraftLottery(nextLeague);
    nextLeague.lotteryCompleted = true;
    nextLeague.freeAgents = generateFreeAgentPool(nextLeague);
    const roomBundle = createDraftRoomWithPicks(nextLeague);
    nextLeague.draftRoom = roomBundle.draftRoom;
    nextLeague.picks = roomBundle.nextPicks;
    nextLeague.pendingOptions = buildOffseasonOptions(nextLeague);
    const evaluated = evaluateOwnerGoals(nextLeague, 'playoffs-end');
    nextLeague.teams = evaluated.teams;
    nextLeague.ownerGoals = evaluated.ownerGoals;
    nextLeague.inbox = evaluated.inbox;
    nextLeague.gmFired = evaluated.gmFired;
    nextLeague.jobOffers = evaluated.jobOffers;
  }
  return nextLeague;
}

/**
 * 完成休赛期并执行球员生涯归档、老将退役入选本档名人堂、成长/老化曲线、合同推进、工资帽上涨 +7%，无缝迈入下赛季！
 */
export function draftAndStartNextSeason(rawLeague: LeagueState, prospectId?: string): LeagueState {
  // 0a. 自动结算尚未处理的休赛期球员/球队选项，杜绝 pendingOptions 被直接丢弃
  let league = rawLeague;
  for (const opt of league.pendingOptions ?? []) {
    if (opt.resolved) continue;
    const pl = league.players[opt.playerId];
    if (!pl) continue;
    const marketFair = Math.round(
      league.capRules.salaryCap * Math.min(0.32, Math.max(0.02, 0.02 + Math.max(0, pl.ovr - 72) * 0.012))
    );
    const decision =
      opt.optionType === 'player'
        ? pl.ovr >= 82 && opt.salary < marketFair * 0.92
          ? 'declined'
          : 'exercised'
        : pl.ovr >= 78 || opt.salary <= marketFair * 1.05
          ? 'exercised'
          : 'declined';
    const res = resolvePendingOption(league, opt.playerId, decision);
    league = res.league;
  }

  // 0b. 若尚未开启选秀大会或尚未选完，先自动建房并补完剩余全部 60 顺位，绝不让 30 支球队整届 60 名新秀凭空蒸发！
  if (!league.draftRoom) {
    const bundle = createDraftRoomWithPicks(league);
    league = {
      ...league,
      draftRoom: bundle.draftRoom,
      picks: bundle.nextPicks,
    };
  }
  if (league.draftRoom && !league.draftRoom.completed) {
    let guard = 0;
    let userPickedPreferred = false;
    while (league.draftRoom && !league.draftRoom.completed && guard < 65) {
      guard++;
      const curTeam = league.draftRoom.orderTeamIds[league.draftRoom.currentPickIndex];
      const pickPid =
        curTeam === league.userTeamId && prospectId && !userPickedPreferred
          ? prospectId
          : undefined;
      if (pickPid) userPickedPreferred = true;
      league = executeDraftRoomPick(league, pickPid).league;
    }
  }

  const draftedUserEntry = [...(league.draftRoom?.draftedLog ?? [])]
    .filter((entry) => entry.teamId === league.userTeamId)
    .sort((a, b) => a.pickNumber - b.pickNumber)[0];
  const chosen =
    prospectId
      ? rawLeague.prospects.find((p) => p.id === prospectId) ?? rawLeague.prospects[0]
      : undefined;
  const userDraftedRookieName = draftedUserEntry?.prospectName ?? chosen?.name;
  const nextYear = league.seasonYear + 1;

  // 0c. 计算新赛季工资帽（+7% 联盟增长，连同年度现金限额同步增长）
  const capGrowth = 1.07;
  const nextCapRules = {
    seasonLabel: `${nextYear - 1}–${String(nextYear).slice(-2)}`,
    salaryCap: Math.round(league.capRules.salaryCap * capGrowth),
    capFloor: Math.round(league.capRules.capFloor * capGrowth),
    luxuryTax: Math.round(league.capRules.luxuryTax * capGrowth),
    firstApron: Math.round(league.capRules.firstApron * capGrowth),
    secondApron: Math.round(league.capRules.secondApron * capGrowth),
    fullMle: Math.round(league.capRules.fullMle * capGrowth),
    taxpayerMle: Math.round(league.capRules.taxpayerMle * capGrowth),
    roomMle: Math.round(league.capRules.roomMle * capGrowth),
    bae: Math.round(league.capRules.bae * capGrowth),
    maxCashPerSeason: Math.round(league.capRules.maxCashPerSeason * capGrowth),
  };

  // 0d. 抢救休赛期跳出/拒绝选项但未被人工签走的真实球员（archivedProfile），为其匹配合理下家，杜绝跨季凭空蒸发！
  const activePoolPlayers: Record<string, Player> = { ...league.players };
  const preCounts: Record<string, number> = {};
  for (const p of Object.values(activePoolPlayers)) {
    preCounts[p.teamId] = (preCounts[p.teamId] ?? 0) + 1;
  }
  const rescuedNews: LeagueNewsItem[] = [];
  const rescuedDeadByTeam: Record<string, number[]> = {};
  for (const fa of league.freeAgents ?? []) {
    const prof = fa.archivedProfile;
    if (!prof || activePoolPlayers[prof.id]) continue;
    // 优先找阵容 < 18 的 AI 球队；若全联盟 30 队均满编 18/18（如第 6 季以后），则由最弱替补所在的 AI 球队腾位裁员并计入死钱，确保球星永不消失！
    const openTeams = Object.values(league.teams)
      .filter((t) => (preCounts[t.id] ?? 0) < 18)
      .sort((a, b) => {
        const aIsUser = a.id === league.userTeamId ? 1 : 0;
        const bIsUser = b.id === league.userTeamId ? 1 : 0;
        if (aIsUser !== bIsUser) return aIsUser - bIsUser;
        return (preCounts[a.id] ?? 0) - (preCounts[b.id] ?? 0);
      });
    let destTeam = openTeams[0];
    if (!destTeam) {
      // 从非玩家球队中寻找最弱的非应届新秀队尾球员腾位
      const weakestBench = Object.values(activePoolPlayers)
        .filter(
          (p) =>
            p.teamId !== league.userTeamId &&
            !p.id.startsWith(`rookie-${league.seasonYear}-`) &&
            p.id !== prof.id
        )
        .sort((a, b) => a.ovr - b.ovr)[0];
      if (weakestBench && league.teams[weakestBench.teamId]) {
        destTeam = league.teams[weakestBench.teamId];
        delete activePoolPlayers[weakestBench.id];
        preCounts[destTeam.id] = Math.max(0, (preCounts[destTeam.id] ?? 1) - 1);
        // 仅将尚未履行的未来赛季保障薪资（slice(1)）计入下季死钱，已打完的 1 年到期合同绝不重复扣下季帽！
        const futureSalaries =
          weakestBench.contract.yearsRemaining > 1
            ? weakestBench.contract.annualSalaries.slice(1)
            : [];
        const totalGuarantee = futureSalaries.reduce((s, v) => s + v, 0);
        if (totalGuarantee > 0 && futureSalaries.length > 0) {
          const yrs = futureSalaries.length;
          const annualDead = Math.round(totalGuarantee / yrs);
          const sched = rescuedDeadByTeam[destTeam.id] ?? [];
          for (let k = 0; k < yrs; k++) {
            sched[k] = (sched[k] ?? 0) + annualDead;
          }
          rescuedDeadByTeam[destTeam.id] = sched;
        }
      }
    }
    if (!destTeam) continue;
    const vetMinNext = getVetMinSalary(nextCapRules);
    const dealSal = Math.max(vetMinNext, Math.round(fa.askingSalary * 0.95));
    const dealYears = Math.max(1, Math.min(4, fa.yearsDesired || 2));
    activePoolPlayers[prof.id] = {
      ...prof,
      teamId: destTeam.id,
      contract: {
        currentSalary: dealSal,
        yearsRemaining: dealYears,
        annualSalaries: Array.from({ length: dealYears }, (_, i) =>
          Math.round(dealSal * Math.pow(1.05, i))
        ),
        birdRights: destTeam.id === fa.formerTeamId ? 'full' : 'none',
        signedRecently: true,
        signedDate: `${league.seasonYear}-07-15`,
        playerOption: false,
        teamOption: false,
        isRFA: false,
        noTradeClause: false,
        isOneYearBirdConsent: false,
        tradeKickerPct: 0,
      },
    };
    preCounts[destTeam.id] = (preCounts[destTeam.id] ?? 0) + 1;
    rescuedNews.push({
      id: `news-fa-rescued-${nextYear}-${prof.id}`,
      date: `${league.seasonYear}-07-15`,
      category: 'free-agency',
      headline: `休赛期压哨签约：${destTeam.city}${destTeam.name} 签下自由球员 ${prof.name}`,
      detail: `${prof.name}（OVR ${prof.ovr}）以 ${dealYears} 年均薪 $${(dealSal / 1_000_000).toFixed(1)}M 加盟 ${destTeam.name}。`,
    });
  }

  const nextPlayers: Record<string, Player> = {};
  const newlyRetired: RetiredLegendRecord[] = [];
  const retireNews: LeagueNewsItem[] = [...rescuedNews];

  // 预计算动态各队人数表，防止同队多名老将同季退役时把大名单扣穿至 8 人以下！
  const teamCounts: Record<string, number> = { ...preCounts };
  const existingHofNames = new Set(league.hallOfFame.map((h) => h.englishName.toLowerCase()));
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

  // 1. 全联盟球员生涯归档 + 老化/退役名人堂判定 + 成长曲线 + 合同推进 + 伤病清零 + 疲劳重置
  for (const [pid, p] of Object.entries(activePoolPlayers)) {
    // 刚在本届选秀大会摘下的应届新秀：绝不立即老 1 岁、绝不写入 0 场虚假上季归档、绝不白吞第 1 年合同与提前涨鸟权！
    const isIncomingRookie =
      p.draftYear === league.seasonYear && p.id.startsWith(`rookie-${league.seasonYear}-`);
    if (isIncomingRookie) {
      nextPlayers[pid] = {
        ...p,
        fatigue: 8,
        injury: null,
        stats: { ...zeroStats },
      };
      continue;
    }

    // 休赛期新签自由球员（signedDate >= 本年 6 月且非提前续约）：其新合同应从下赛季第 1 年开始计；提前续约则正常推进已打完的本季合同！
    const isOffseasonSigning = Boolean(
      p.contract.signedRecently &&
        !p.contract.isExtension &&
        p.contract.signedDate &&
        p.contract.signedDate >= `${league.seasonYear}-06-01`
    );

    const archivedSeason = {
      seasonLabel: league.capRules.seasonLabel,
      teamId: p.teamId,
      age: p.age,
      ovr: p.ovr,
      gp: p.stats.gp,
      ppg: p.stats.ppg,
      rpg: p.stats.rpg,
      apg: p.stats.apg,
      fgPct: p.stats.fgPct,
    };
    const nextHistory =
      p.stats.gp > 0 || !isOffseasonSigning
        ? [...(p.careerHistory ?? []), archivedSeason]
        : [...(p.careerHistory ?? [])];

    const shouldRetire =
      !isOffseasonSigning &&
      (p.age >= 40 || (p.age >= 38 && p.ovr <= 82) || (p.age >= 37 && p.ovr <= 75));
    if (shouldRetire) {
      if ((teamCounts[p.teamId] ?? 0) > 8) {
        teamCounts[p.teamId] -= 1;
        if (
          !existingHofNames.has(p.englishName.toLowerCase()) &&
          (p.ovr >= 78 || (p.allStarAppearances ?? 0) >= 1 || (p.rings ?? 0) >= 1)
        ) {
          existingHofNames.add(p.englishName.toLowerCase());
          const histLen = Math.max(1, nextHistory.length);
          const avgPpg = Number(
            (nextHistory.reduce((s, h) => s + h.ppg, 0) / histLen).toFixed(1)
          );
          const avgRpg = Number(
            (nextHistory.reduce((s, h) => s + h.rpg, 0) / histLen).toFixed(1)
          );
          const avgApg = Number(
            (nextHistory.reduce((s, h) => s + h.apg, 0) / histLen).toFixed(1)
          );
          newlyRetired.push({
            id: `hof-${league.seasonYear}-${p.id}`,
            name: p.name,
            englishName: p.englishName,
            retiredYear: league.seasonYear,
            primaryTeamId: p.teamId,
            jerseyRetired: p.jersey,
            position: p.position,
            peakOvr: Math.max(...nextHistory.map((h) => h.ovr), p.ovr),
            rings: p.rings ?? 0,
            allStars: p.allStarAppearances ?? 0,
            allNba: p.allNbaSelections ?? 0,
            careerPpg: avgPpg,
            careerRpg: avgRpg,
            careerApg: avgApg,
            seasonsPlayed: histLen,
          });
          retireNews.push({
            id: `news-retire-${league.seasonYear}-${p.id}`,
            date: `${league.seasonYear}-07-01`,
            category: 'retirement',
            headline: `一代传奇谢幕！${p.name} 正式退役，入选本档名人堂并退役 #${p.jersey} 球衣`,
            detail: `${league.teams[p.teamId]?.name ?? ''} 宣布高挂 #${p.jersey} 球衣，致敬 ${p.name} 辉煌生涯！`,
          });
        }
        continue;
      }
    }

    const newAge = p.age + 1;
    // 成长/老化曲线（严格受 POT 约束且随龄衰减，杜绝 10 赛季后全联盟 85+ 球星数量翻倍通胀！）
    const r = hashPlayerSeasonRand(p.id, nextYear);
    let ovrDelta = 0;
    if (newAge <= 24) {
      const gap = Math.max(0, p.pot - p.ovr);
      const baseGrow = Math.round(gap * 0.24);
      if (r > 0.88 && gap > 0) {
        ovrDelta = Math.min(gap + 1, baseGrow + 2);
      } else if (r < 0.18) {
        ovrDelta = Math.max(-2, baseGrow - 2);
      } else {
        ovrDelta = Math.min(gap, baseGrow + Math.round((r - 0.5) * 2));
      }
    } else if (newAge <= 30) {
      // 黄金巅峰期：仅在仍有潜力空间时微涨，无潜力空间则平稳或轻微回落，避免普遍向上漂移
      if (r > 0.86 && p.pot > p.ovr) ovrDelta = 1;
      else if (r < 0.24) ovrDelta = -1;
    } else {
      const baseDrop = newAge >= 36 ? -3 : newAge >= 34 ? -2 : newAge >= 32 ? -1 : r < 0.35 ? -1 : 0;
      if (r > 0.88 && newAge <= 34 && p.durability >= 85) {
        ovrDelta = 0;
      } else if (r < 0.18 || (newAge >= 33 && p.durability < 72)) {
        ovrDelta = baseDrop - 1;
      } else {
        ovrDelta = baseDrop;
      }
    }

    const teamCoachDevGrade = league.teams[p.teamId]?.coach.developmentGrade ?? 'B+';
    const devResult = computeDirectedOffseasonDevelopment(
      p,
      newAge,
      teamCoachDevGrade,
      ovrDelta,
      () => hashPlayerSeasonRand(`${p.id}-dev`, nextYear)
    );
    const nextOvr = devResult.nextOvr;
    // POT 随年龄向真实 OVR 收敛（26 岁后兑现期结束，不再永久虚高）
    const nextPot =
      newAge <= 25
        ? Math.max(nextOvr, p.pot - (r < 0.22 && p.pot > nextOvr + 2 ? 1 : 0))
        : Math.max(nextOvr, Math.min(p.pot, nextOvr + Math.floor(Math.max(0, p.pot - nextOvr) * 0.6)));
    if (devResult.summaryNote && p.teamId === league.userTeamId) {
      retireNews.push({
        id: `news-dev-${nextYear}-${p.id}`,
        date: `${nextYear - 1}-10-20`,
        category: 'draft',
        headline: `休赛期特训成果：${p.name} 能力突破！`,
        detail: devResult.summaryNote,
      });
    }

    // 精确推进合同年限与逐年薪资（按 nextCapRules 工资帽同步定价，杜绝 10 赛季全联盟跌破工资帽导致 CBA 瘫痪！）
    let nextYears: number;
    let nextAnnual: number[];
    let nextSalary: number;
    let contractRolledOver = false;
    if (isOffseasonSigning) {
      nextYears = p.contract.yearsRemaining;
      nextSalary = p.contract.currentSalary;
      nextAnnual = [...p.contract.annualSalaries];
    } else if (p.contract.yearsRemaining > 1) {
      nextYears = p.contract.yearsRemaining - 1;
      const shifted = p.contract.annualSalaries.slice(1);
      nextSalary = shifted[0] ?? Math.round(p.contract.currentSalary * 1.05);
      nextAnnual =
        shifted.length >= nextYears
          ? shifted.slice(0, nextYears)
          : Array.from({ length: nextYears }, (_, i) =>
              shifted[i] ?? Math.round(nextSalary * Math.pow(1.05, i))
            );
    } else {
      // 到期合同按新赛季工资帽水平重新市场定价（核心球星获顶薪/大合同，角色球员按身价签 1-3 年约），同时彻底清空旧约附加条款！
      contractRolledOver = true;
      const vetMinNext = getVetMinSalary(nextCapRules);
      let capRatio: number;
      if (nextOvr >= 91) capRatio = 0.30 + (nextOvr - 91) * 0.008;
      else if (nextOvr >= 86) capRatio = 0.22 + (nextOvr - 86) * 0.016;
      else if (nextOvr >= 80) capRatio = 0.11 + (nextOvr - 80) * 0.018;
      else if (nextOvr >= 75) capRatio = 0.045 + (nextOvr - 75) * 0.012;
      else capRatio = 0.022;
      if (newAge >= 35) capRatio *= 0.72;
      else if (newAge >= 32) capRatio *= 0.88;

      const marketFair = Math.round((nextCapRules.salaryCap * Math.min(0.35, capRatio)) / 10_000) * 10_000;
      nextSalary = Math.max(vetMinNext, marketFair);
      nextYears =
        nextOvr >= 86
          ? newAge >= 34
            ? 2
            : 4
          : nextOvr >= 79
            ? newAge >= 33
              ? 2
              : 3
            : 1;
      nextAnnual = Array.from({ length: nextYears }, (_, i) =>
        Math.round(nextSalary * Math.pow(1.05, i))
      );
    }

    nextPlayers[pid] = {
      ...p,
      age: newAge,
      ovr: nextOvr,
      pot: nextPot,
      // 年满 25 岁自动召回一队，杜绝超龄球员滞留 G-League 无法召回；同时清除上季静态历史快照基线
      inGLeague: newAge > 24 ? false : p.inGLeague,
      historicalBaseline: undefined,
      careerHistory: nextHistory,
      ratings: devResult.nextRatings,
      traits: devResult.nextTraits,
      fatigue: 8,
      injury: null,
      // 跨季彻底清零上季场均与累计数据，防止 gp=0 球员沿用去年数据拿 MVP！
      stats: { ...zeroStats },
      contract: {
        ...p.contract,
        yearsRemaining: nextYears,
        currentSalary: nextSalary,
        annualSalaries: nextAnnual,
        isExtension: false,
        // 到期重签/过渡约必须清空旧约的 RFA、PO/TO、NTC、一年伯德限制与交易保证金！
        ...(contractRolledOver
          ? {
              playerOption: false,
              teamOption: false,
              isRFA: false,
              noTradeClause: false,
              isOneYearBirdConsent: false,
              tradeKickerPct: 0,
            }
          : {}),
        // 留队满 1/2/3 年逐步晋升鸟权（休赛期新签球员暂不提前跳级）
        birdRights: isOffseasonSigning
          ? p.contract.birdRights
          : p.contract.birdRights === 'none'
            ? 'non'
            : p.contract.birdRights === 'non'
              ? 'early'
              : 'full',
        signedRecently: false,
        signedDate: undefined,
      },
    };
  }

  // 1.5 清理因搭档退役而悬空的 dynamicDuoWith / dynamicDuoName 引用
  for (const pid of Object.keys(nextPlayers)) {
    const duoId = nextPlayers[pid].dynamicDuoWith;
    if (duoId && (!nextPlayers[duoId] || nextPlayers[duoId].teamId !== nextPlayers[pid].teamId)) {
      nextPlayers[pid] = {
        ...nextPlayers[pid],
        dynamicDuoWith: undefined,
        dynamicDuoName: undefined,
      };
    }
  }

  // 3. 重置 30 队新赛季战绩、建队方向、特例与首发修复（选秀室已于步骤 0b 完整收官 60 顺位）

  const nextTeams: Record<string, Team> = {};
  const positions: Position[] = ['PG', 'SG', 'SF', 'PF', 'C'];
  for (const [tid, t] of Object.entries(league.teams)) {
    const teamRoster = Object.values(nextPlayers)
      .filter((p) => p.teamId === tid)
      .sort((a, b) => b.ovr - a.ovr);
    const rosterSet = new Set(teamRoster.map((p) => p.id));

    const repairedLineup = { ...t.tactics.startingLineup };
    const used = new Set<string>();
    for (const pos of positions) {
      if (repairedLineup[pos] && rosterSet.has(repairedLineup[pos]) && !used.has(repairedLineup[pos])) {
        used.add(repairedLineup[pos]);
      } else {
        repairedLineup[pos] = '';
      }
    }
    for (const pos of positions) {
      if (repairedLineup[pos]) continue;
      const rep =
        teamRoster.find((p) => !used.has(p.id) && p.position === pos) ??
        teamRoster.find((p) => !used.has(p.id) && p.secondaryPosition === pos) ??
        teamRoster.find((p) => !used.has(p.id) && canPlayerPlaySlot(p, pos)) ??
        teamRoster.find((p) => !used.has(p.id));
      if (rep) {
        repairedLineup[pos] = rep.id;
        used.add(rep.id);
      }
    }

    // 根据上季胜率与新季前三核心战力动态更新建队方向（告别 3 连冠还永远锁死 'rebuild'！）
    const top3Avg =
      teamRoster.slice(0, 3).reduce((s, p) => s + p.ovr, 0) / Math.max(1, Math.min(3, teamRoster.length));
    const prevGp = t.wins + t.losses;
    const prevWinPct = prevGp > 0 ? t.wins / prevGp : 0.5;
    const nextDirection: Team['direction'] =
      top3Avg >= 87 || (prevGp >= 40 && prevWinPct >= 0.57)
        ? 'contender'
        : top3Avg >= 81 || (prevGp >= 40 && prevWinPct >= 0.43)
          ? 'retool'
          : 'rebuild';

    const nextDeadSchedule = (t.deadCapSchedule ?? []).slice(1);
    const extraDead = rescuedDeadByTeam[tid] ?? [];
    for (let k = 0; k < extraDead.length; k++) {
      nextDeadSchedule[k] = (nextDeadSchedule[k] ?? 0) + extraDead[k];
    }
    const nextDeadCap = nextDeadSchedule[0] ?? 0;
    const teamRosterPayroll =
      teamRoster.reduce((sum, p) => sum + p.contract.currentSalary, 0) + nextDeadCap;
    const nextEraDoubleApron = getEraRulesProfile(nextYear).doubleApronCba;
    const isUnderCap = teamRosterPayroll < nextCapRules.salaryCap;
    const isOverFirst = nextEraDoubleApron && teamRosterPayroll >= nextCapRules.firstApron;
    const isOverSecond = nextEraDoubleApron && teamRosterPayroll >= nextCapRules.secondApron;

    const teamRetiredNow = [
      ...(t.retiredJerseys ?? []),
      ...newlyRetired
        .filter((h) => h.primaryTeamId === tid)
        .filter((h) => !(t.retiredJerseys ?? []).some((r) => r.jersey === h.jerseyRetired))
        .map((h) => ({
          jersey: h.jerseyRetired,
          playerName: h.name,
          englishName: h.englishName,
          year: h.retiredYear,
        })),
    ];

    nextTeams[tid] = repairTeamRosterReferences(
      {
        ...t,
        retiredJerseys: teamRetiredNow,
        direction: nextDirection,
        wins: 0,
        losses: 0,
        hardCappedAtFirstApron: false,
        hardCappedAtSecondApron: false,
        cashAvailable: nextCapRules.maxCashPerSeason,
        capHoldsTotal: 0,
        deadCapTotal: nextDeadCap,
        deadCapSchedule: nextDeadSchedule,
        staffBudget: getSeasonStaffBudget(nextCapRules),
        lastRestDate: undefined,
        tradePatience: 100,
        chemistry: Math.min(95, t.chemistry + 4),
        exceptions: {
          // 严格互斥：帽下仅给空间中产，第一土豪线以下给全额中产+双年，一二土豪线之间给迷你中产，超二线全零！
          fullMleRemaining: !isUnderCap && !isOverFirst ? nextCapRules.fullMle : 0,
          taxpayerMleRemaining: isOverFirst && !isOverSecond ? nextCapRules.taxpayerMle : 0,
          roomMleRemaining: isUnderCap ? nextCapRules.roomMle : 0,
          baeAvailable: !isUnderCap && !isOverFirst,
          // 修复 TPE 跨季 Off-by-One：expiresYear >= nextYear 在新赛季整季有效，次年才过期！
          tpes: t.exceptions.tpes.filter((tpe) => tpe.expiresYear >= nextYear),
        },
        mentorships: t.mentorships.filter(
          (m) => rosterSet.has(m.mentorId) && rosterSet.has(m.menteeId)
        ),
        tactics: {
          ...t.tactics,
          startingLineup: repairedLineup,
          defensiveMatchup: {
            ...t.tactics.defensiveMatchup,
            stopperId:
              t.tactics.defensiveMatchup.stopperId &&
              rosterSet.has(t.tactics.defensiveMatchup.stopperId)
                ? t.tactics.defensiveMatchup.stopperId
                : null,
          },
        },
      },
      nextPlayers
    );
  }

  // 3.5 动态按战绩与阵容实力重算全联盟 30 队未来选秀权 projectedSlot（弱队靠前、强队靠后，彻底消灭静态 BOS=#1 漏洞！）
  const teamStrengthScore = (tid: string): number => {
    const prevT = league.teams[tid];
    const gp = prevT ? prevT.wins + prevT.losses : 0;
    const winScore = gp > 0 ? (prevT!.wins / gp) * 100 : 50;
    const roster = Object.values(nextPlayers)
      .filter((p) => p.teamId === tid)
      .sort((a, b) => b.ovr - a.ovr);
    const top3 =
      roster.slice(0, 3).reduce((s, p) => s + p.ovr, 0) / Math.max(1, Math.min(3, roster.length));
    return gp > 0 ? winScore * 0.65 + top3 * 0.35 : top3;
  };
  const worstToBestTeamIds = Object.keys(nextTeams).sort(
    (a, b) => teamStrengthScore(a) - teamStrengthScore(b)
  );
  const rankByTeamId: Record<string, number> = {};
  worstToBestTeamIds.forEach((tid, idx) => {
    rankByTeamId[tid] = idx + 1; // 1 = 最弱队（状元签预期），30 = 最强队（30 号签预期）
  });

  // 为未来第 7 年 (nextYear + 6) 补充全联盟 30 队首轮与次轮选秀权，保持 Stepien 规则 7 年滑窗完整，并刷新所有留存未来签位估值
  const horizonYear = nextYear + 6;
  const existingFuturePicks = league.picks
    .filter((pk) => pk.year >= nextYear)
    .map((pk) => {
      const rank = rankByTeamId[pk.originalTeamId] ?? 15;
      return {
        ...pk,
        projectedSlot: pk.round === 1 ? rank : 30 + rank,
      };
    });
  const nextPicks = [
    ...existingFuturePicks,
    ...Object.keys(nextTeams).flatMap((tid) => {
      const rank = rankByTeamId[tid] ?? 15;
      return [
        {
          id: `pk-${horizonYear}-r1-${tid}`,
          year: horizonYear,
          round: 1 as const,
          originalTeamId: tid,
          ownerTeamId: tid,
          protection: 'unprotected' as const,
          isSwap: false,
          projectedSlot: rank,
        },
        {
          id: `pk-${horizonYear}-r2-${tid}`,
          year: horizonYear,
          round: 2 as const,
          originalTeamId: tid,
          ownerTeamId: tid,
          protection: 'unprotected' as const,
          isSwap: false,
          projectedSlot: 30 + rank,
        },
      ];
    }),
  ];

  // 4. 生成下一届新秀池（历史时代精确年份去重防双胞胎巨星；2028+ 生成全新逼真姓名池！）
  const existingEnglishNames = new Set<string>([
    ...Object.values(nextPlayers).map((p) => p.englishName),
    ...league.hallOfFame.map((h) => h.englishName),
    ...newlyRetired.map((h) => h.englishName),
  ]);
  const nextProspects: DraftProspect[] =
    nextYear <= 2026
      ? buildHistoricalDraftClass(nextYear, undefined, existingEnglishNames)
      : generateModernProspectClass(nextYear, 12, existingEnglishNames);

  const ruleMilestone = getRuleEvolutionMilestone(nextYear);
  const ruleNews = ruleMilestone
    ? [
        {
          id: `news-rule-era-${nextYear}`,
          date: `${nextYear - 1}-10-22`,
          category: 'record' as const,
          headline: ruleMilestone.headline,
          detail: ruleMilestone.detail,
        },
      ]
    : [];

  const nextLeague: LeagueState = {
    ...league,
    seasonYear: nextYear,
    currentDate: `${nextYear - 1}-10-22`,
    phase: 'REGULAR_SEASON',
    tradeDeadlineDate: `${nextYear}-02-05`,
    scoutingPoints: 12,
    lotteryCompleted: false,
    capRules: nextCapRules,
    teams: nextTeams,
    players: nextPlayers,
    picks: nextPicks,
    prospects: nextProspects,
    schedule: buildScheduleForTeam(league.userTeamId, nextYear - 1, 0),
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
    ownerGoals: [],
    lastWeekRecap: null,
    hallOfFame: [...newlyRetired, ...league.hallOfFame],
    allTimeCareerStats: syncRetiredStatusToAllTimeLedger(
      league.allTimeCareerStats,
      nextPlayers,
      nextYear
    ),
    leagueNews: [...ruleNews, ...retireNews, ...league.leagueNews].slice(0, 40),
    freeAgents: [],
    inbox: [
      ...(ruleMilestone
        ? [
            {
              id: `inbox-rule-era-${nextYear}`,
              date: `${nextYear - 1}-10-22`,
              category: 'owner' as const,
              title: ruleMilestone.headline,
              body: ruleMilestone.detail,
              read: false,
              resolved: true,
            },
          ]
        : []),
      {
        id: `inbox-new-season-${nextYear}`,
        date: `${nextYear - 1}-10-22`,
        category: 'owner',
        title: `欢迎来到 ${nextCapRules.seasonLabel} 新赛季！`,
        body: `${
          userDraftedRookieName
            ? `新秀 ${userDraftedRookieName} 已正式报到，`
            : '休赛期选秀与阵容调整已就绪，'
        }全联盟年轻球员完成休赛期天赋成长，新季薪资帽上浮至 $${(
          nextCapRules.salaryCap / 1_000_000
        ).toFixed(2)}M。冲击新一座奥布莱恩奖杯！`,
        read: false,
        resolved: true,
      },
      ...league.inbox.slice(0, 6),
    ],
  };

  nextLeague.freeAgents = generateFreeAgentPool(nextLeague);
  nextLeague.ownerGoals = generateOwnerGoals(nextLeague);
  return nextLeague;
}

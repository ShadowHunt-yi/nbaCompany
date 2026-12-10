import { describe, expect, it } from 'vitest';
import { createInitialLeagueState } from '@/data/initialLeague';
import { createEraLeagueState } from '@/engine/eraGenerator';
import { computeDirectedOffseasonDevelopment } from '@/engine/playerDevelopment';
import {
  applyPlayoffSeriesGamePlan,
  recordSinglePlayoffGame,
  simRegularSeasonToPlayoffs,
} from '@/engine/seasonLifecycle';
import { simulateFullGame, type SimCheckpoint } from '@/engine/simEngine';
import {
  accumulateAllTimeCareerStats,
  buildInitialAllTimeCareerStats,
  getAllTimeLeaderboard,
} from '@/engine/allTimeRecords';
import { createDraftRoomWithPicks, executeDraftRoomPick } from '@/engine/draftRoom';

describe('Phase 2 & Phase 3 Core Systems Audit (Development, Playoff Chess, ATO, All-Time Records, Retired Jerseys)', () => {
  it('applies directed offseason training focus + G-League growth & unlocks targeted 2K27 badges', () => {
    const league = createInitialLeagueState('SAS');
    const young = Object.values(league.players).find((p) => p.teamId === 'SAS' && p.age <= 23)!;
    expect(young).toBeDefined();

    const shootingTrainee = {
      ...young,
      age: 21,
      ovr: 78,
      pot: 92,
      inGLeague: true,
      trainingFocus: 'shooting' as const,
      ratings: {
        ...young.ratings,
        shooting: 82,
        finishing: 78,
        playmaking: 75,
        defense: 78,
        rebounding: 75,
        athleticism: 82,
      },
      traits: young.traits.filter((t) => t.id !== 'set_shot'),
      stats: { ...young.stats, mpg: 6 },
    };

    const res = computeDirectedOffseasonDevelopment(
      shootingTrainee,
      22,
      'A+',
      3,
      () => 0.25 // 命中定向特训徽章觉醒门槛 (rand < 0.45 * devMult)
    );
    expect(res.nextRatings.shooting).toBeGreaterThan(shootingTrainee.ratings.shooting + 2);
    expect(res.nextOvr).toBeGreaterThan(shootingTrainee.ovr);
    expect(res.nextTraits.some((t) => t.id === 'set_shot')).toBe(true);
    expect(res.unlockedBadgeName).toBeDefined();
  });

  it('applies Playoff Series Chess game plans and generates authentic AI G2 counter-adjustment notes', () => {
    const base = createInitialLeagueState('BOS');
    const poLeague = simRegularSeasonToPlayoffs(base);
    expect(poLeague.playoffs).not.toBeNull();
    const userSeries = poLeague.playoffs!.series.find(
      (s) => s.higherSeedId === 'BOS' || s.lowerSeedId === 'BOS'
    )!;
    expect(userSeries).toBeDefined();

    const bos = poLeague.teams.BOS;
    const bosRoster = Object.values(poLeague.players).filter((p) => p.teamId === 'BOS');
    const adjusted = applyPlayoffSeriesGamePlan(bos, bosRoster, {
      rotationTightness: 'star-7',
      defensiveAdjustment: 'box-and-one',
      paceAdjustment: 'grind-slow',
    });
    expect(adjusted.tactics.defensiveMatchup.doubleTeamStar).toBe(true);
    expect(adjusted.tactics.pace).toBeLessThan(bos.tactics.pace);
    const activeRotCount = Object.values(adjusted.tactics.rotationMinutes).filter((m) => m > 0).length;
    expect(activeRotCount).toBeLessThanOrEqual(7);

    // 模拟 G1 后自动生成基于真实 Box Score 的 AI 主帅 G2 反制播报！
    const homeId = userSeries.higherSeedId;
    const awayId = userSeries.lowerSeedId;
    const simG1 = simulateFullGame(
      `${userSeries.id}-g1`,
      poLeague.teams[homeId],
      poLeague.teams[awayId],
      Object.values(poLeague.players).filter((p) => p.teamId === homeId),
      Object.values(poLeague.players).filter((p) => p.teamId === awayId),
      19841,
      undefined,
      poLeague.seasonYear
    );
    const afterG1 = recordSinglePlayoffGame(poLeague, userSeries.id, simG1);
    const updatedSeries = afterG1.playoffs!.series.find((s) => s.id === userSeries.id)!;
    expect(updatedSeries.aiCounterNote).toBeTruthy();
    expect(updatedSeries.aiCounterNote).toContain('G2');
  });

  it('executes SimCast ATO playcall & late-game intentional fouling cleanly with exact score conservation', () => {
    const league = createInitialLeagueState('LAL');
    const home = league.teams.LAL;
    const away = league.teams.BOS;
    const homeRoster = Object.values(league.players).filter((p) => p.teamId === 'LAL');
    const awayRoster = Object.values(league.players).filter((p) => p.teamId === 'BOS');

    const checkpoint: SimCheckpoint = {
      quarter: 4,
      secondsRemaining: 65,
      homeScore: 98,
      awayScore: 102,
      quarterScores: { home: [24, 25, 24, 25], away: [26, 25, 25, 26] },
      pastEvents: [],
      boxSoFar: {},
      staminaSoFar: Object.fromEntries([...homeRoster, ...awayRoster].map((p) => [p.id, 78])),
      secondsPlayedSoFar: {},
      homeNightVariance: 0,
      awayNightVariance: 0,
      atoPlayCall: 'elevator-three',
      atoTeamId: 'LAL',
      intentionalFoulTeamId: 'LAL',
    };

    const sim = simulateFullGame(
      'ato-test-1',
      home,
      away,
      homeRoster,
      awayRoster,
      7777,
      checkpoint,
      league.seasonYear
    );
    expect(sim.events.length).toBeGreaterThan(2);
    expect(sim.homeScore).toBeGreaterThanOrEqual(98);
    expect(sim.awayScore).toBeGreaterThanOrEqual(102);
    // 验证终场比分 === 分节得分总和，杜绝 ATO/故意犯规破坏得分守恒
    const qHomeSum = sim.quarterScores.home.reduce((a, b) => a + b, 0);
    const qAwaySum = sim.quarterScores.away.reduce((a, b) => a + b, 0);
    expect(qHomeSum).toBe(sim.homeScore);
    expect(qAwaySum).toBe(sim.awayScore);
  });

  it('tracks All-Time Career Leaderboards live, hides future legends in 1984, and fires All-Time #1 milestone news', () => {
    // 1. 1984 复古年代历史得分榜绝不出现尚未登陆 NBA 的 2020s 穿越球星！
    const era1984 = createEraLeagueState(1984, 'LAL');
    const ptsBoard84 = getAllTimeLeaderboard(era1984, 'pts', 10);
    expect(ptsBoard84.some((r) => r.englishName === 'LeBron James')).toBe(false);
    expect(ptsBoard84.some((r) => r.englishName === 'Kobe Bryant')).toBe(false);

    // 2. 现代年代实时累加 + 跨越历史第一触发里程碑新闻
    const modern = createInitialLeagueState('GSW');
    const curry = Object.values(modern.players).find((p) => p.englishName === 'Stephen Curry')!;
    const ledger = buildInitialAllTimeCareerStats(modern.players, modern.seasonYear);
    // 构造一次距离历史得分王仅差 10 分的逼近态，测试单场 30 分登顶历史第一播报！
    const topPts = Math.max(...Object.values(ledger).map((e) => e.pts));
    ledger[curry.id] = { ...ledger[curry.id], pts: topPts - 10 };

    const mockSim = {
      finalBoxScore: {
        [curry.id]: {
          playerId: curry.id,
          name: curry.name,
          teamId: curry.teamId,
          position: curry.position,
          jersey: curry.jersey,
          endStamina: 74,
          minutesPlayed: 36,
          pts: 32,
          reb: 5,
          ast: 8,
          stl: 2,
          blk: 0,
          tov: 2,
          pf: 2,
          fgm: 11,
          fga: 20,
          tpm: 7,
          tpa: 13,
          ftm: 3,
          fta: 3,
        },
      },
    };
    const { nextLedger, milestoneNews } = accumulateAllTimeCareerStats(
      { players: modern.players, seasonYear: modern.seasonYear, allTimeCareerStats: ledger },
      mockSim,
      '2026-11-15'
    );
    expect(nextLedger[curry.id].pts).toBe(topPts + 22);
    expect(milestoneNews.some((n) => n.headline.includes('登顶') && n.headline.includes('历史总得分'))).toBe(
      true
    );
  });

  it('prevents drafted rookies from reusing franchise retired jersey numbers', () => {
    const league = createInitialLeagueState('CHI');
    const blockedJerseys = Array.from({ length: 30 }, (_, i) => i + 1).map((num) => ({
      jersey: num,
      playerName: `传奇 #${num}`,
      year: 2020,
    }));
    const leagueWithRetired = {
      ...league,
      teams: {
        ...league.teams,
        CHI: { ...league.teams.CHI, retiredJerseys: blockedJerseys },
      },
    };
    const { draftRoom, nextPicks } = createDraftRoomWithPicks(leagueWithRetired);
    // 把第 1 顺位临时给 CHI，立即选秀检查新秀球衣号必不在 1..30 退役封存集合内！
    const room = {
      ...draftRoom,
      orderTeamIds: ['CHI', ...draftRoom.orderTeamIds.slice(1)],
    };
    const afterPick = executeDraftRoomPick(
      { ...leagueWithRetired, picks: nextPicks, draftRoom: room },
      room.availableProspects[0].id
    );
    const draftedRookie = Object.values(afterPick.league.players).find((p) =>
      p.id.startsWith(`rookie-${room.seasonYear}-p1-`)
    )!;
    expect(draftedRookie).toBeDefined();
    expect(draftedRookie.jersey).toBeGreaterThan(30);
  });
});

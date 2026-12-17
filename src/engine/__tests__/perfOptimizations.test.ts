import { afterEach, describe, expect, it, vi } from 'vitest';
import { createInitialLeagueState } from '@/data/initialLeague';
import {
  accumulateBoxScoreToSeasonStats,
  accumulateBoxScoreToSeasonStatsMutable,
  simulateFastLeagueGame,
  simulateFullGame,
} from '@/engine/simEngine';
import { advanceLeagueByTargetDate } from '@/engine/livingLeague';
import { compileSpatialMatch } from '@/engine/spatialMatchEngine';
import { resetSimWorker, runAdvanceToDateInWorker } from '@/worker/workerClient';

describe('Phase 2 Performance Optimizations Parity & Worker Coverage', () => {
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
    resetSimWorker();
  });

  it('accumulateBoxScoreToSeasonStatsMutable matches immutable accumulateBoxScoreToSeasonStats with 100% parity', () => {
    const league = createInitialLeagueState('LAL');
    const home = league.teams.LAL;
    const away = league.teams.BOS;
    const homeRoster = Object.values(league.players).filter((p) => p.teamId === home.id);
    const awayRoster = Object.values(league.players).filter((p) => p.teamId === away.id);

    // Give one participating player an integrationGamesLeft counter to verify decrement parity
    const targetPlayer = homeRoster[0];
    const basePlayers = {
      ...league.players,
      [targetPlayer.id]: {
        ...targetPlayer,
        integrationGamesLeft: 3,
      },
    };

    const immutableSnapshot = structuredClone(basePlayers);
    let immutableAcc = immutableSnapshot;
    const mutableAcc = { ...structuredClone(basePlayers) };
    const originalUninvolved = Object.values(mutableAcc).find(
      (p) => p.teamId !== home.id && p.teamId !== away.id
    )!;
    const uninvolvedRefBefore = mutableAcc[originalUninvolved.id];

    // Accumulate 5 simulated games (mix of simulateFullGame and simulateFastLeagueGame, and both sim & finalBoxScore signatures)
    for (let i = 0; i < 5; i++) {
      const sim =
        i % 2 === 0
          ? simulateFullGame(`parity-full-${i}`, home, away, homeRoster, awayRoster, 2001 + i * 97)
          : simulateFastLeagueGame(home, away, homeRoster, awayRoster, 3001 + i * 131);

      immutableAcc = accumulateBoxScoreToSeasonStats(immutableAcc, sim);
      const returned =
        i % 2 === 0
          ? accumulateBoxScoreToSeasonStatsMutable(mutableAcc, sim.finalBoxScore)
          : accumulateBoxScoreToSeasonStatsMutable(mutableAcc, sim);

      expect(returned).toBe(mutableAcc);
    }

    // Exact deep parity across every player in the league
    expect(mutableAcc).toEqual(immutableAcc);
    // Uninvolved player reference must remain untouched (no O(P) full-map copy)
    expect(mutableAcc[originalUninvolved.id]).toBe(uninvolvedRefBefore);
    // Base players snapshot untouched
    expect(basePlayers[targetPlayer.id].integrationGamesLeft).toBe(3);
  });

  it('simulateFullGame({ skipEvents: true }) preserves 100% identical scores, box scores, fatigue, injuries, and MVP', () => {
    const league = createInitialLeagueState('LAL');
    const matchups = [
      { home: league.teams.LAL, away: league.teams.OKC, seed: 4242 },
      { home: league.teams.BOS, away: league.teams.DEN, seed: 9187 },
      { home: league.teams.GSW, away: league.teams.MIL, seed: 13579 },
      { home: league.teams.NYK, away: league.teams.MIN, seed: 55123 },
      { home: league.teams.SAS, away: league.teams.DAL, seed: 77889 },
    ];

    for (const { home, away, seed } of matchups) {
      const homeRoster = Object.values(league.players).filter((p) => p.teamId === home.id);
      const awayRoster = Object.values(league.players).filter((p) => p.teamId === away.id);

      const fullSim = simulateFullGame(
        `cmp-${seed}`,
        home,
        away,
        homeRoster,
        awayRoster,
        seed,
        undefined,
        league.seasonYear
      );
      const fastSim = simulateFullGame(
        `cmp-${seed}`,
        home,
        away,
        homeRoster,
        awayRoster,
        seed,
        undefined,
        league.seasonYear,
        { skipEvents: true }
      );

      expect(fullSim.events.length).toBeGreaterThan(150);
      expect(fastSim.events).toEqual([]);

      expect(fastSim.homeScore).toBe(fullSim.homeScore);
      expect(fastSim.awayScore).toBe(fullSim.awayScore);
      expect(fastSim.quarterScores).toEqual(fullSim.quarterScores);
      expect(fastSim.finalBoxScore).toEqual(fullSim.finalBoxScore);
      expect(fastSim.mvp).toEqual(fullSim.mvp);
      expect(fastSim.fatigueUpdates).toEqual(fullSim.fatigueUpdates);
      expect(fastSim.newInjuries).toEqual(fullSim.newInjuries);
      expect(fastSim.homeNightVariance).toBe(fullSim.homeNightVariance);
      expect(fastSim.awayNightVariance).toBe(fullSim.awayNightVariance);
    }
  });

  it('compileSpatialMatch({ skipGrammarAudit: true }) omits grammarAudit while retaining identical timeline physics & frames', () => {
    const league = createInitialLeagueState('LAL');
    const home = league.teams.LAL;
    const away = league.teams.BOS;
    const homeRoster = Object.values(league.players).filter((p) => p.teamId === home.id);
    const awayRoster = Object.values(league.players).filter((p) => p.teamId === away.id);

    const sim = simulateFullGame('spatial-opt-test', home, away, homeRoster, awayRoster, 202704);
    const withAudit = compileSpatialMatch(sim, home.id);
    const withoutAudit = compileSpatialMatch(sim, home.id, undefined, { skipGrammarAudit: true });

    expect(withAudit.possessions.length).toBe(sim.events.length);
    expect(withoutAudit.possessions.length).toBe(withAudit.possessions.length);
    expect(withoutAudit.totalFrames).toBe(withAudit.totalFrames);

    // Default preserves grammarAudit on every possession
    expect(withAudit.possessions.every((pos) => pos.grammarAudit !== undefined)).toBe(true);
    // skipGrammarAudit: true omits grammarAudit on every possession
    expect(withoutAudit.possessions.every((pos) => pos.grammarAudit === undefined)).toBe(true);

    // Check first, middle, and last possession frames match identically
    const sampleIndices = [0, Math.floor(withAudit.possessions.length / 2), withAudit.possessions.length - 1];
    for (const idx of sampleIndices) {
      expect(withoutAudit.possessions[idx].frames).toEqual(withAudit.possessions[idx].frames);
    }
  });

  it('advanceLeagueByTargetDate streams real progress updates and runAdvanceToDateInWorker works in Node fallback', async () => {
    const league = createInitialLeagueState('LAL');
    const progressEvents: Array<{ pct: number; label: string }> = [];

    const res = await runAdvanceToDateInWorker(
      league,
      league.tradeDeadlineDate,
      'pro',
      (pct, label) => progressEvents.push({ pct, label })
    );

    expect(res.gamesSimulated).toBeGreaterThan(0);
    expect(res.league.currentDate).toBe(league.tradeDeadlineDate);
    expect(progressEvents.length).toBeGreaterThan(3);
    // Progress percentages should be non-decreasing and within (0, 100]
    for (let i = 0; i < progressEvents.length; i++) {
      expect(progressEvents[i].pct).toBeGreaterThan(0);
      expect(progressEvents[i].pct).toBeLessThanOrEqual(100);
      expect(progressEvents[i].label.length).toBeGreaterThan(0);
      if (i > 0) {
        expect(progressEvents[i].pct).toBeGreaterThanOrEqual(progressEvents[i - 1].pct);
      }
    }

    // Direct call parity
    const syncRes = advanceLeagueByTargetDate(league, league.tradeDeadlineDate, 'pro');
    expect(res.gamesSimulated).toBe(syncRes.gamesSimulated);
    expect(res.league.teams[league.userTeamId].wins).toBe(syncRes.league.teams[league.userTeamId].wins);
    expect(res.league.teams[league.userTeamId].losses).toBe(syncRes.league.teams[league.userTeamId].losses);
  });

  it('workerClient rejects cleanly on Worker timeout without running synchronous main-thread fallback', async () => {
    vi.useFakeTimers();
    const terminateSpy = vi.fn();

    class HangingMockWorker {
      addEventListener() {}
      removeEventListener() {}
      postMessage() {}
      terminate = terminateSpy;
    }

    vi.stubGlobal('Worker', HangingMockWorker as unknown as typeof Worker);

    const league = createInitialLeagueState('LAL');
    const promise = runAdvanceToDateInWorker(league, league.tradeDeadlineDate, 'pro');
    const rejectionExpectation = expect(promise).rejects.toThrow(/超时/);

    await vi.advanceTimersByTimeAsync(30_500);
    await rejectionExpectation;
    expect(terminateSpy).toHaveBeenCalledTimes(1);
  });
});

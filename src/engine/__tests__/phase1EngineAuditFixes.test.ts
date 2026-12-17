import { afterEach, describe, expect, it, vi } from 'vitest';
import { createInitialLeagueState } from '@/data/initialLeague';
import { createEraLeagueState } from '@/engine/eraGenerator';
import { simRegularSeasonToPlayoffs } from '@/engine/seasonLifecycle';
import { simulateFullGame } from '@/engine/simEngine';
import { evaluateMatchupCounter, evaluateTeamPower } from '@/engine/tacticsFit';
import { validateTrade } from '@/domain/trade';
import {
  cancelScheduledAutoSave,
  flushScheduledAutoSave,
  parseSavePayload,
  scheduleDebouncedAutoSave,
  serializeSavePayload,
  validateSavePayload,
  type SavePayload,
} from '@/storage/saveRepository';
import { useGameStore } from '@/store/useGameStore';

describe('Phase 1 Engine, Domain, Store & Storage Audit Fixes', () => {
  afterEach(() => {
    vi.restoreAllMocks();
    vi.useRealTimers();
    cancelScheduledAutoSave('test-slot-single-flight');
    cancelScheduledAutoSave('test-slot-cancel');
  });

  it('1. simRegularSeasonToPlayoffs decrements injuries and recovers fatigue across remaining user games', () => {
    const base = createInitialLeagueState('LAL');
    const lalPlayers = Object.values(base.players).filter((p) => p.teamId === 'LAL');
    const star = lalPlayers.sort((a, b) => b.ovr - a.ovr)[0];
    const bench = lalPlayers[lalPlayers.length - 1];

    // Assign a 4-game minor injury and extreme fatigue with >40 remaining regular-season games
    const remainingUpcoming = base.schedule.filter((g) => g.status === 'upcoming').length;
    expect(remainingUpcoming).toBeGreaterThan(20);

    const leagueWithInjury = {
      ...base,
      players: {
        ...base.players,
        [star.id]: {
          ...star,
          fatigue: 88,
          injury: {
            type: '右踝轻度扭伤',
            severity: 'minor' as const,
            gamesRemaining: 4,
            playable: false,
            ovrPenalty: 0,
          },
        },
        [bench.id]: {
          ...bench,
          fatigue: 75,
        },
      },
    };

    const postSim = simRegularSeasonToPlayoffs(leagueWithInjury);
    expect(postSim.phase).toBe('PLAYOFFS');
    // 4-game injury MUST be fully healed after 40+ simulated regular-season games
    expect(postSim.players[star.id].injury).toBeNull();
    // Extreme pre-sim fatigue (88) must recover meaningfully instead of staying frozen at 88
    expect(postSim.players[star.id].fatigue).toBeLessThan(65);
    expect(postSim.players[bench.id].fatigue).toBeLessThan(50);
  });

  it('2a. evaluateMatchupCounter splits offStaminaDrainMod & defStaminaDrainMod with zero opponent friendly-fire', () => {
    const league = createInitialLeagueState('LAL');
    const makeTeam = (
      id: string,
      offenseScheme: typeof league.teams.LAL.tactics.offenseScheme,
      defenseScheme: typeof league.teams.LAL.tactics.defenseScheme,
      defenseFocus: typeof league.teams.LAL.tactics.defenseFocus = 'balanced'
    ) => ({
      ...league.teams[id],
      tactics: {
        ...league.teams[id].tactics,
        offenseScheme,
        defenseScheme,
        offenseFocus: 'balanced' as const,
        defenseFocus,
      },
    });

    // Full-court press taxes ONLY defense, never opposing offense
    const pressCounter = evaluateMatchupCounter(
      makeTeam('LAL', 'balanced', 'drop-coverage', 'balanced'),
      makeTeam('BOS', 'balanced', 'drop-coverage', 'full-court-press')
    );
    expect(pressCounter.defStaminaDrainMod).toBeGreaterThan(1.15);
    expect(pressCounter.offStaminaDrainMod).toBe(1);

    // Blitz PnR taxes ONLY defense, never opposing offense
    const blitzCounter = evaluateMatchupCounter(
      makeTeam('LAL', 'pick-and-roll', 'drop-coverage', 'balanced'),
      makeTeam('BOS', 'balanced', 'blitz-pnr', 'balanced')
    );
    expect(blitzCounter.defStaminaDrainMod).toBeGreaterThan(1.1);
    expect(blitzCounter.offStaminaDrainMod).toBe(1);

    // Seven-seconds vs zone-2-3 taxes offense pushing tempo, not zone defense
    const sevenSecZone = evaluateMatchupCounter(
      makeTeam('LAL', 'seven-seconds', 'drop-coverage', 'balanced'),
      makeTeam('BOS', 'balanced', 'zone-2-3', 'balanced')
    );
    expect(sevenSecZone.offStaminaDrainMod).toBeGreaterThan(1.15);
    expect(sevenSecZone.defStaminaDrainMod).toBe(1);

    // End-to-end sim check: defense running full-court press drains more defense stamina than offense
    const lalRoster = Object.values(league.players).filter((p) => p.teamId === 'LAL');
    const bosRoster = Object.values(league.players).filter((p) => p.teamId === 'BOS');
    const homeBase = makeTeam('LAL', 'balanced', 'drop-coverage', 'balanced');
    const awayNormal = makeTeam('BOS', 'balanced', 'drop-coverage', 'balanced');
    const awayPress = makeTeam('BOS', 'balanced', 'drop-coverage', 'full-court-press');

    const simNormal = simulateFullGame('stamina-normal', homeBase, awayNormal, lalRoster, bosRoster, 4242);
    const simPress = simulateFullGame('stamina-press', homeBase, awayPress, lalRoster, bosRoster, 4242);

    const avgEndStamina = (sim: typeof simNormal, teamId: string) => {
      const lines = Object.values(sim.finalBoxScore).filter(
        (l) => l.teamId === teamId && l.minutesPlayed >= 20
      );
      return lines.reduce((s, l) => s + l.endStamina, 0) / Math.max(1, lines.length);
    };

    // Pressing defense loses stamina compared to normal defense
    expect(avgEndStamina(simPress, 'BOS')).toBeLessThan(avgEndStamina(simNormal, 'BOS'));
    // Opposing offense is NOT heavily drained by defense pressing (stays within small game-flow variance)
    expect(Math.abs(avgEndStamina(simPress, 'LAL') - avgEndStamina(simNormal, 'LAL'))).toBeLessThan(5);
  });

  it('2b. evaluateTeamPower excludes G-League players when team has >= 5 healthy NBA players', () => {
    const league = createInitialLeagueState('LAL');
    const team = league.teams.LAL;
    const roster = Object.values(league.players).filter((p) => p.teamId === 'LAL');
    const star = [...roster].sort((a, b) => b.ovr - a.ovr)[0];

    const normalPower = evaluateTeamPower(team, roster);
    const rosterStarInGLeague = roster.map((p) =>
      p.id === star.id ? { ...p, inGLeague: true } : p
    );
    const gLeaguePower = evaluateTeamPower(team, rosterStarInGLeague);

    expect(gLeaguePower.weightedOvr).toBeLessThan(normalPower.weightedOvr);
    expect(gLeaguePower.powerRating).toBeLessThan(normalPower.powerRating);
  });

  it('3. Historical era CBA leaks & trade draft hygiene (hasDoubleApronCba, 1984 FA asking floor, sanitizeTradeDraft)', () => {
    // 3a. 1984 era trade should NEVER report a modern second-apron penalty reason
    const era84 = createEraLeagueState(1984, 'CHI');
    const chiPlayers = Object.values(era84.players)
      .filter((p) => p.teamId === 'CHI')
      .sort((a, b) => b.ovr - a.ovr);
    const bosPlayers = Object.values(era84.players)
      .filter((p) => p.teamId === 'BOS')
      .sort((a, b) => b.ovr - a.ovr);

    // Push BOS payroll just below fake secondApron and send a larger contract to cross it in 1984
    const bosRosterTotal = bosPlayers.reduce((s, p) => s + p.contract.currentSalary, 0);
    const boostedEra84 = {
      ...era84,
      capRules: {
        ...era84.capRules,
        secondApron: bosRosterTotal + 100,
      },
      players: {
        ...era84.players,
        [chiPlayers[0].id]: {
          ...chiPlayers[0],
          contract: {
            ...chiPlayers[0].contract,
            currentSalary: bosPlayers[bosPlayers.length - 1].contract.currentSalary + 50_000,
          },
        },
      },
    };
    const tradeRes = validateTrade(
      {
        teams: [
          {
            teamId: 'CHI',
            playersOut: [chiPlayers[0].id],
            picksOut: [],
            cashOut: 0,
            tpeUsed: 0,
          },
          {
            teamId: 'BOS',
            playersOut: [bosPlayers[bosPlayers.length - 1].id],
            picksOut: [],
            cashOut: 0,
            tpeUsed: 0,
          },
        ],
      },
      boostedEra84,
      'pro'
    );
    const bosSummary = tradeRes.teamSummaries.find((s) => s.teamId === 'BOS');
    expect(bosSummary?.aiFeedback ?? '').not.toContain('第二土豪线');

    // 3b & 3c. In 1984 offseason, renounceTeamCapHolds uses cap-proportional FA floor AND sanitizes tradeDraft
    const expiringPlayer = chiPlayers[chiPlayers.length - 1];
    const offseason84 = {
      ...era84,
      phase: 'FREE_AGENCY' as const,
      teams: {
        ...era84.teams,
        CHI: {
          ...era84.teams.CHI,
          capHoldsTotal: 250_000,
        },
      },
      players: {
        ...era84.players,
        [expiringPlayer.id]: {
          ...expiringPlayer,
          contract: {
            ...expiringPlayer.contract,
            currentSalary: 120_000,
            yearsRemaining: 0,
            isRFA: false,
            capHold: 180_000,
          },
        },
      },
    };
    useGameStore.setState((s) => ({
      ...s,
      league: offseason84,
      tradeDraft: {
        teams: [
          { teamId: 'CHI', playersOut: [expiringPlayer.id], picksOut: [], cashOut: 0, tpeUsed: 0 },
          { teamId: 'BOS', playersOut: [], picksOut: [], cashOut: 0, tpeUsed: 0 },
        ],
      },
    }));

    useGameStore.getState().renounceTeamCapHolds();
    const afterRenounce = useGameStore.getState();

    // Ghost player must be removed from tradeDraft!
    const chiSlot = afterRenounce.tradeDraft.teams.find((t) => t.teamId === 'CHI');
    expect(chiSlot?.playersOut).not.toContain(expiringPlayer.id);

    // Asking salary in 1984 (salaryCap ~$3.6M) must be proportional (~$110K), NOT modern $2.2M!
    const renouncedFa = afterRenounce.league.freeAgents.find(
      (fa) => fa.sourcePlayerId === expiringPlayer.id
    );
    expect(renouncedFa).toBeDefined();
    expect(renouncedFa!.askingSalary).toBeLessThan(offseason84.capRules.salaryCap * 0.25);
    expect(renouncedFa!.askingSalary).toBeGreaterThanOrEqual(50_000);
  });

  it('4. Lazy loaders clear inFlight/cache on transient failure and succeed on subsequent retry', async () => {
    // 4a. eraSnapshotLoader: ensureEraSnapshotLoaded retries after rejection
    vi.resetModules();
    let era1984Attempts = 0;
    vi.doMock('@/data/generated/eras/era-1984.json', () => {
      era1984Attempts += 1;
      if (era1984Attempts === 1) {
        throw new Error('transient chunk load failure');
      }
      return {
        default: {
          startYear: 1984,
          source: 'mock',
          players: [],
        },
      };
    });
    const eraSnapMod = await import('@/data/eraSnapshotLoader');
    const firstSnapRes = await eraSnapMod.ensureEraSnapshotLoaded(1984);
    expect(firstSnapRes).toBeNull();
    expect(eraSnapMod.getCachedEraSnapshot(1984)).toBeNull();
    const secondSnapRes = await eraSnapMod.ensureEraSnapshotLoaded(1984);
    expect(secondSnapRes?.startYear).toBe(1984);
    expect(eraSnapMod.getCachedEraSnapshot(1984)?.startYear).toBe(1984);
    vi.doUnmock('@/data/generated/eras/era-1984.json');

    // 4b. eraSnapshotLoader: ensureHistoricalDraftClassesLoaded retries after rejection
    vi.resetModules();
    let draftAttempts = 0;
    vi.doMock('@/data/generated/historicalDraftClasses.json', () => {
      draftAttempts += 1;
      if (draftAttempts === 1) {
        throw new Error('transient network failure');
      }
      return {
        default: {
          classes: {
            '1984': [['Michael Jordan', '迈克尔·乔丹', 'SG', 21, 88, 99]],
          },
        },
      };
    });
    const eraLoaderMod = await import('@/data/eraSnapshotLoader');
    const firstDraftRes = await eraLoaderMod.ensureHistoricalDraftClassesLoaded();
    expect(firstDraftRes).toEqual({});
    expect(eraLoaderMod.getCachedHistoricalDraftClass(1984)).toBeNull();
    const secondDraftRes = await eraLoaderMod.ensureHistoricalDraftClassesLoaded();
    expect(secondDraftRes['1984']?.length).toBe(1);
    expect(eraLoaderMod.getCachedHistoricalDraftClass(1984)?.length).toBe(1);
    vi.doUnmock('@/data/generated/historicalDraftClasses.json');

    // 4b. eraComparison: ensureStarEraTimelineLoaded retries after rejection
    vi.resetModules();
    let timelineAttempts = 0;
    vi.doMock('@/data/generated/starEraTimeline.json', () => {
      timelineAttempts += 1;
      if (timelineAttempts === 1) {
        throw new Error('transient network failure');
      }
      return {
        default: {
          meta: { source: 'test', license: 'CC', coverage: 'test' },
          stars: {
            'Michael Jordan': [
              [1984, 'CHI', 'SG', 21, 89, [92, 82, 80, 84, 72, 97], [82, 38, 28.2, 6.5, 5.9, 59.2, 17.3, 29.8, 12.1]],
            ],
          },
        },
      };
    });
    const eraCompMod = await import('@/data/eraComparison');
    const firstTimeline = await eraCompMod.ensureStarEraTimelineLoaded();
    expect(firstTimeline).toEqual({});
    expect(eraCompMod.getCachedStarEraTimeline()).toBeNull();
    const secondTimeline = await eraCompMod.ensureStarEraTimelineLoaded();
    expect(secondTimeline['Michael Jordan']?.length).toBe(1);
    vi.doUnmock('@/data/generated/starEraTimeline.json');

    // 4c. playerMedia: ensureAllHistoryPortraitIndex retries after rejection
    vi.resetModules();
    let mediaAttempts = 0;
    vi.doMock('@/data/generated/nba_all_players_index.json', () => {
      mediaAttempts += 1;
      if (mediaAttempts === 1) {
        throw new Error('transient network failure');
      }
      return {
        default: [{ id: 893, fullName: 'Michael Jordan', isActive: false }],
      };
    });
    const mediaMod = await import('@/data/playerMedia');
    const firstMedia = await mediaMod.ensureAllHistoryPortraitIndex();
    expect(firstMedia.size).toBe(0);
    const secondMedia = await mediaMod.ensureAllHistoryPortraitIndex();
    expect(secondMedia.get('michaeljordan')).toBe(893);
    vi.doUnmock('@/data/generated/nba_all_players_index.json');

    // 4d. rapierPhysicsWorld: ensureRapierReady retries after rejection
    vi.resetModules();
    let rapierAttempts = 0;
    vi.doMock('@dimforge/rapier3d-compat', () => {
      rapierAttempts += 1;
      if (rapierAttempts === 1) {
        throw new Error('wasm load hiccup');
      }
      return {
        default: {
          init: async () => undefined,
          version: () => '0.21.0-mock',
        },
      };
    });
    const rapierMod = await import('@/engine/rapierPhysicsWorld');
    const firstRapier = await rapierMod.ensureRapierReady();
    expect(firstRapier).toBeNull();
    const secondRapier = await rapierMod.ensureRapierReady();
    expect(secondRapier).not.toBeNull();
    expect(rapierMod.getRapierVersionSync()).toBe('0.21.0-mock');
    vi.doUnmock('@dimforge/rapier3d-compat');
  });

  it('5a. serializeSavePayload produces compact JSON and validateSavePayload validates version cleanly', () => {
    const league = createInitialLeagueState('LAL');
    const payload: SavePayload = {
      version: 1,
      mode: 'pro',
      league,
      tradeHistory: [],
    };
    const serialized = serializeSavePayload(payload);
    // Compact JSON: no pretty-print newlines/indentation bloat
    expect(serialized.includes('\n')).toBe(false);
    expect(parseSavePayload(serialized).version).toBe(1);

    // Reject unsupported future version gracefully
    const futureObj = { ...payload, version: 2 };
    expect(() => validateSavePayload(futureObj)).toThrow(/版本不受支持/);

    // Reject missing or invalid version
    const invalidObj = { ...payload, version: 0 };
    expect(() => validateSavePayload(invalidObj)).toThrow(/版本号无效/);
  });

  it('5b. scheduleDebouncedAutoSave coalesces bursts, serializes single-flight, and persists latest snapshot without out-of-order overwrites', async () => {
    const league = createInitialLeagueState('LAL');
    const makePayload = (date: string): SavePayload => ({
      version: 1,
      mode: 'pro',
      league: { ...league, currentDate: date },
      tradeHistory: [],
    });

    const writes: string[] = [];
    let activeWrites = 0;
    let maxConcurrentWrites = 0;
    let releaseFirstWrite: (() => void) | null = null;

    const writer = vi.fn(async (_slotId: string, _name: string, payload: SavePayload) => {
      activeWrites += 1;
      maxConcurrentWrites = Math.max(maxConcurrentWrites, activeWrites);
      writes.push(payload.league.currentDate);
      if (writes.length === 1) {
        await new Promise<void>((resolve) => {
          releaseFirstWrite = resolve;
        });
      }
      activeWrites -= 1;
      return null;
    });

    // Rapid burst of 3 calls within debounce window -> should coalesce into 1 write ('2026-11-03')
    scheduleDebouncedAutoSave('test-slot-single-flight', () => makePayload('2026-11-01'), 25, { writer });
    scheduleDebouncedAutoSave('test-slot-single-flight', () => makePayload('2026-11-02'), 25, { writer });
    scheduleDebouncedAutoSave('test-slot-single-flight', () => makePayload('2026-11-03'), 25, { writer });

    // Wait for first write to start (blocked on releaseFirstWrite)
    await vi.waitFor(() => {
      expect(writes).toEqual(['2026-11-03']);
    });

    // While write #1 is STILL in flight, trigger 2 more updates -> intermediate '2026-11-04' must be dropped,
    // and '2026-11-05' must NOT run concurrently with write #1!
    scheduleDebouncedAutoSave('test-slot-single-flight', () => makePayload('2026-11-04'), 15, { writer });
    scheduleDebouncedAutoSave('test-slot-single-flight', () => makePayload('2026-11-05'), 15, { writer });

    await new Promise((r) => setTimeout(r, 35));
    // Still single-flight: write #2 has NOT started while write #1 is in flight
    expect(writes).toEqual(['2026-11-03']);
    expect(maxConcurrentWrites).toBe(1);

    // Complete write #1 -> queued latest snapshot ('2026-11-05') runs next automatically
    releaseFirstWrite!();
    await flushScheduledAutoSave('test-slot-single-flight');

    expect(maxConcurrentWrites).toBe(1);
    expect(writes).toEqual(['2026-11-03', '2026-11-05']);
  });

  it('5c. setRotationMinutesBatch updates multiple players in one atomic set() and triggers a single auto-save', () => {
    const base = createInitialLeagueState('LAL');
    useGameStore.setState((s) => ({
      ...s,
      league: base,
      simProgress: null,
    }));

    const lalPlayers = Object.values(base.players).filter((p) => p.teamId === 'LAL');
    const bosPlayer = Object.values(base.players).find((p) => p.teamId === 'BOS')!;
    const p1 = lalPlayers[0];
    const p2 = lalPlayers[1];
    const p3 = lalPlayers[2];

    let storeNotifyCount = 0;
    const unsub = useGameStore.subscribe(() => {
      storeNotifyCount += 1;
    });
    const autoSaveSpy = vi.spyOn(useGameStore.getState(), 'triggerAutoSave');

    useGameStore.getState().setRotationMinutesBatch({
      [p1.id]: 38,
      [p2.id]: 33,
      [p3.id]: 99, // clamped to 48
      [bosPlayer.id]: 30, // ignored (wrong team)
    });

    unsub();

    const updatedRot = useGameStore.getState().league.teams.LAL.tactics.rotationMinutes;
    expect(updatedRot[p1.id]).toBe(38);
    expect(updatedRot[p2.id]).toBe(33);
    expect(updatedRot[p3.id]).toBe(48);
    expect(updatedRot[bosPlayer.id]).toBeUndefined();
    expect(storeNotifyCount).toBe(1);
    expect(autoSaveSpy).toHaveBeenCalledTimes(1);
  });
});

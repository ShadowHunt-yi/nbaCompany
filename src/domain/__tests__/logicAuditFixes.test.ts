import { describe, expect, it } from 'vitest';
import { createInitialLeagueState } from '@/data/initialLeague';
import { createBadge, resolveCanonicalBadgeId } from '@/data/cbaConstants';
import { executeTrade, validateTrade } from '@/domain';
import { sampleGaitMocapCurve, type GaitCycleSample } from '@/features/simcast/basketballMocapCurves';
import {
  createRigSpringState,
  createZeroPose,
  stepRigSprings,
} from '@/features/simcast/proceduralAnimEngine';
import {
  buildPlayer14ZoneProfile,
  classifyShotZone14,
  HOOP_X,
} from '@/engine/courtGeometry';
import {
  extendPlayerContract,
  getSuggestedExtensionSalary,
  resolvePendingOption,
} from '@/engine/livingLeague';
import { computeDirectedOffseasonDevelopment } from '@/engine/playerDevelopment';
import { evaluateLineupTactics } from '@/engine/tacticsFit';
import { simulateFullGame } from '@/engine/simEngine';
import {
  createDraftRoomWithPicks,
  generateModernProspectClass,
  simDraftRoomUntilUserPick,
} from '@/engine/draftRoom';
import { serializeSavePayload, validateSavePayload } from '@/storage/saveRepository';
import { useGameStore } from '@/store/useGameStore';

describe('62-Bug Logic Audit Regression Suite (Batches 1-4)', () => {
  it('B1-P0 / B3-P1: sampleGaitMocapCurve avoids buffer aliasing and stepRigSprings wraps pelvisYaw shortest arc', () => {
    const fwdBuf: GaitCycleSample = {
      lHipX: 0, rHipX: 0, lKneeX: 0, rKneeX: 0, lAnkleX: 0, rAnkleX: 0,
      pelvisBobY: 0, pelvisShiftX: 0, pelvisRoll: 0, pelvisYaw: 0,
    };
    const bwdBuf: GaitCycleSample = { ...fwdBuf };
    const fwd = sampleGaitMocapCurve(0.85, fwdBuf);
    const bwd = sampleGaitMocapCurve(4.15, bwdBuf);
    expect(fwd).not.toBe(bwd);
    expect(fwd.lHipX).not.toBeCloseTo(bwd.lHipX, 2);

    // 360° spin wrap (2π -> 0) must stay near 0 rad and never unwind backwards across π
    const springs = createRigSpringState();
    springs.pelvisYaw.x = Math.PI * 2 - 0.08;
    springs.pelvisYaw.v = 0;
    const target = createZeroPose();
    target.pelvisYaw = 0.05;
    const out = createZeroPose();
    stepRigSprings(springs, target, out, 0.08, 1 / 60);
    expect(Math.abs(out.pelvisYaw)).toBeLessThan(0.25);
  });

  it('B1-P0 / B4-P2: classifyShotZone14 mirrors left/right by attackRight and 14-zone profile preserves legacy hotZones', () => {
    // Facing right hoop (+HOOP_X): shooter's left corner is -Z; facing left hoop (-HOOP_X): shooter's left corner is +Z
    expect(classifyShotZone14(HOOP_X - 1.5, -7.1, true)).toBe('three_left_corner');
    expect(classifyShotZone14(HOOP_X - 1.5, 7.1, true)).toBe('three_right_corner');
    expect(classifyShotZone14(-HOOP_X + 1.5, 7.1, false)).toBe('three_left_corner');
    expect(classifyShotZone14(-HOOP_X + 1.5, -7.1, false)).toBe('three_right_corner');

    const league = createInitialLeagueState('BOS');
    const p = Object.values(league.players)[0];
    const customPlayer = {
      ...p,
      hotZones: {
        rim: 'hot' as const,
        midRange: 'cold' as const,
        leftCorner: 'hot' as const,
        rightCorner: 'cold' as const,
        topArc: 'neutral' as const,
      },
    };
    const prof = buildPlayer14ZoneProfile(customPlayer);
    expect(prof.three_left_corner.temp).toBe('hot');
    expect(prof.three_right_corner.temp).toBe('cold');
    expect(prof.rim.temp).toBe('hot');
    expect(prof.mid_center.temp).toBe('cold');
    expect(prof.three_top.temp).toBe('neutral');
  });

  it('B1-P0: getSuggestedExtensionSalary rounds safely below 35% max ceiling so extendPlayerContract always accepts it', () => {
    const league = createInitialLeagueState('LAL');
    const star = Object.values(league.players)
      .filter((p) => p.teamId === 'LAL')
      .sort((a, b) => b.ovr - a.ovr)[0];
    const eligibleStar = {
      ...star,
      ovr: 97,
      contract: {
        ...star.contract,
        yearsRemaining: 2,
        signedRecently: false,
      },
    };
    const testLeague = {
      ...league,
      players: { ...league.players, [eligibleStar.id]: eligibleStar },
    };
    const suggested = getSuggestedExtensionSalary(eligibleStar, testLeague.capRules);
    const maxCap = Math.floor(testLeague.capRules.salaryCap * 0.35);
    expect(suggested).toBeLessThanOrEqual(maxCap);

    const res = extendPlayerContract(testLeague, eligibleStar.id, 3, suggested);
    expect(res.ok).toBe(true);
    expect(res.league.players[eligibleStar.id].contract.isRFA).toBe(false);
    expect(res.league.players[eligibleStar.id].contract.teamOption).toBe(false);
    expect(res.league.players[eligibleStar.id].contract.playerOption).toBe(false);
  });

  it('B1-P0: store renounceTeamCapHolds releases expiring non-RFA cap hold salary into real cap space', () => {
    const prevLeague = useGameStore.getState().league;
    const base = createInitialLeagueState('LAL');
    const expiring = Object.values(base.players).find((p) => p.teamId === 'LAL')!;
    const offseasonLeague = {
      ...base,
      phase: 'FREE_AGENCY' as const,
      players: {
        ...base.players,
        [expiring.id]: {
          ...expiring,
          contract: {
            ...expiring.contract,
            yearsRemaining: 1,
            currentSalary: 28_000_000,
            annualSalaries: [28_000_000],
            isRFA: false,
          },
        },
      },
      teams: {
        ...base.teams,
        LAL: {
          ...base.teams.LAL,
          capHoldsTotal: 8_000_000,
        },
      },
    };
    try {
      useGameStore.setState({ league: offseasonLeague });
      useGameStore.getState().renounceTeamCapHolds();
      const after = useGameStore.getState().league;
      expect(after.players[expiring.id]).toBeUndefined();
      expect(after.teams.LAL.capHoldsTotal).toBe(0);
      expect(after.freeAgents.some((fa) => fa.sourcePlayerId === expiring.id)).toBe(true);
    } finally {
      useGameStore.setState({ league: prevLeague });
    }
  });

  it('B1-P0: exercising pending contract option removes player from freeAgents so AI cannot poach them', () => {
    const base = createInitialLeagueState('BOS');
    const p = Object.values(base.players).find((pl) => pl.teamId === 'BOS')!;
    const withOpt = {
      ...base,
      phase: 'OPTIONS_AND_QO' as const,
      pendingOptions: [
        {
          id: `opt-${p.id}`,
          playerId: p.id,
          playerName: p.name,
          teamId: 'BOS',
          optionType: 'team' as const,
          salary: p.contract.currentSalary,
          ovr: p.ovr,
          age: p.age,
          resolved: false,
        },
      ],
      freeAgents: [
        {
          id: `fa-shadow-${p.id}`,
          sourcePlayerId: p.id,
          name: p.name,
          englishName: p.englishName,
          position: p.position,
          age: p.age,
          ovr: p.ovr,
          pot: p.pot,
          archetype: p.archetype,
          askingSalary: p.contract.currentSalary,
          yearsDesired: 2,
          isRFA: false,
          formerTeamId: 'BOS',
          ratings: p.ratings,
          traitIds: p.traits.map((t) => t.id),
        },
        ...base.freeAgents,
      ],
    };
    const res = resolvePendingOption(withOpt, p.id, 'exercised');
    expect(res.league.players[p.id]).toBeDefined();
    expect(res.league.freeAgents.some((fa) => fa.sourcePlayerId === p.id)).toBe(false);
  });

  it('B1-P0 / B4-P1: uncompensated albatross dump is rejected and third-party pick protections cannot be stripped', () => {
    const base = createInitialLeagueState('LAL');
    const lalP = Object.values(base.players).find((p) => p.teamId === 'LAL')!;
    const albatross = {
      ...lalP,
      age: 35,
      ovr: 71,
      pot: 71,
      contract: {
        ...lalP.contract,
        currentSalary: 46_000_000,
        yearsRemaining: 4,
        annualSalaries: [46_000_000, 48_000_000, 50_000_000, 52_000_000],
        noTradeClause: false,
      },
    };
    // Give DET cap space to absorb salary, test whether AI rejects negative contract dump for nothing
    const detRoster = Object.values(base.players).filter((p) => p.teamId === 'DET');
    const nextPlayers = { ...base.players, [albatross.id]: albatross };
    for (const dp of detRoster) {
      nextPlayers[dp.id] = {
        ...dp,
        contract: { ...dp.contract, currentSalary: 3_000_000, annualSalaries: [3_000_000] },
      };
    }
    const testLeague = { ...base, players: nextPlayers };
    const dumpCheck = validateTrade(
      {
        teams: [
          { teamId: 'LAL', playersOut: [albatross.id], picksOut: [], cashOut: 0 },
          { teamId: 'DET', playersOut: [], picksOut: [], cashOut: 0 },
        ],
      },
      testLeague,
      'pro'
    );
    expect(dumpCheck.allAiAccepted).toBe(false);

    // Third-party pick protection tampering must be blocked
    const thirdPartyPick = base.picks.find(
      (pk) => pk.ownerTeamId === 'LAL' && pk.originalTeamId !== 'LAL'
    ) ?? {
      id: 'pk-third-party-test',
      year: base.seasonYear + 2,
      round: 1 as const,
      originalTeamId: 'BOS',
      ownerTeamId: 'LAL',
      protection: 'top-10' as const,
      projectedSlot: 14,
    };
    const leagueWithThirdParty = {
      ...base,
      picks: base.picks.some((pk) => pk.id === thirdPartyPick.id)
        ? base.picks.map((pk) =>
            pk.id === thirdPartyPick.id ? { ...pk, protection: 'top-10' as const } : pk
          )
        : [...base.picks, thirdPartyPick],
    };
    const tamperCheck = validateTrade(
      {
        teams: [
          {
            teamId: 'LAL',
            playersOut: [],
            picksOut: [{ ...thirdPartyPick, protection: 'unprotected' }],
            cashOut: 0,
          },
          { teamId: 'DET', playersOut: [], picksOut: [], cashOut: 0 },
        ],
      },
      leagueWithThirdParty,
      'pro'
    );
    expect(tamperCheck.valid).toBe(false);
    expect(
      tamperCheck.violations.some((v) => v.ruleId === 'stepien-rule' && v.severity === 'blocking')
    ).toBe(true);

    // Even if executeTrade is invoked directly, third-party protection remains immutable
    const afterExec = executeTrade(
      {
        teams: [
          {
            teamId: 'LAL',
            playersOut: [],
            picksOut: [{ ...thirdPartyPick, protection: 'unprotected' }],
            cashOut: 0,
          },
          { teamId: 'DET', playersOut: [], picksOut: [], cashOut: 0 },
        ],
      },
      leagueWithThirdParty,
      'simple'
    );
    const storedPick = afterExec.picks.find((pk) => pk.id === thirdPartyPick.id);
    expect(storedPick?.protection).toBe('top-10');
  });

  it('B4-P1: playmaking development canonicalizes pnr_maestro -> versatile_visionary without duplicating badges', () => {
    const base = createInitialLeagueState('BOS');
    const p = Object.values(base.players).find((pl) => pl.teamId === 'BOS')!;
    const existingVis = createBadge('versatile_visionary', 'gold')!;
    const trainee = {
      ...p,
      age: 21,
      ovr: 80,
      pot: 92,
      trainingFocus: 'playmaking' as const,
      ratings: { ...p.ratings, playmaking: 86 },
      traits: [existingVis],
    };
    const res = computeDirectedOffseasonDevelopment(trainee, 22, 'A+', 3, () => 0.1);
    const visCount = res.nextTraits.filter(
      (t) => resolveCanonicalBadgeId(t.id) === 'versatile_visionary'
    ).length;
    expect(visCount).toBe(1);
    expect(res.unlockedBadgeName).toBeUndefined();
  });

  it('B4-P1: G-League players are excluded from NBA starting lineup evaluation and game rotations', () => {
    const base = createInitialLeagueState('BOS');
    const bosRoster = Object.values(base.players).filter((p) => p.teamId === 'BOS');
    const lalRoster = Object.values(base.players).filter((p) => p.teamId === 'LAL');
    const sentDown = bosRoster[0];
    const modifiedBosRoster = bosRoster.map((p) =>
      p.id === sentDown.id ? { ...p, inGLeague: true } : p
    );
    const tacticsEval = evaluateLineupTactics(base.teams.BOS, modifiedBosRoster);
    expect(tacticsEval.starters.some((s) => s.player?.id === sentDown.id)).toBe(false);

    const sim = simulateFullGame(
      'gleague-exclusion-test',
      base.teams.BOS,
      base.teams.LAL,
      modifiedBosRoster,
      lalRoster,
      7777
    );
    expect(sim.finalBoxScore[sentDown.id]?.minutesPlayed ?? 0).toBe(0);
    expect(sim.events.every((ev) => !(ev.onCourtIds ?? []).includes(sentDown.id))).toBe(true);
  });

  it('B4-P1: AI draft picks use hidden true talent and are unaffected by user scouting range edits', () => {
    const base = createInitialLeagueState('BOS');
    const prospectsA = generateModernProspectClass(base.seasonYear + 1, 9001);
    const prospectsB = structuredClone(prospectsA);
    // Artificially inflate user-visible ovrRange[1]/potRange[1] on the worst prospect
    const worst = prospectsB[prospectsB.length - 1];
    worst.ovrRange = [95, 99];
    worst.potRange = [98, 99];

    const leagueA = { ...base, prospects: prospectsA };
    const leagueB = { ...base, prospects: prospectsB };
    const roomA = createDraftRoomWithPicks(leagueA);
    const roomB = createDraftRoomWithPicks(leagueB);
    const simA = simDraftRoomUntilUserPick({
      ...leagueA,
      draftRoom: roomA.draftRoom,
      picks: roomA.nextPicks,
    });
    const simB = simDraftRoomUntilUserPick({
      ...leagueB,
      draftRoom: roomB.draftRoom,
      picks: roomB.nextPicks,
    });
    expect(simA.draftRoom?.draftedLog.map((d) => d.prospectName)).toEqual(
      simB.draftRoom?.draftedLog.map((d) => d.prospectName)
    );
  });

  it('B4-P1: validateSavePayload rejects corrupted phase, invalid salaries, and malformed rosters', () => {
    const base = createInitialLeagueState('LAL');
    const goodRaw = serializeSavePayload({
      version: 1,
      mode: 'pro',
      league: base,
      tradeHistory: [],
    });
    expect(() => validateSavePayload(JSON.parse(goodRaw))).not.toThrow();

    const badPhase = JSON.parse(goodRaw);
    badPhase.league.phase = 'INVALID_PHASE_XYZ';
    expect(() => validateSavePayload(badPhase)).toThrow(/阶段/);

    const badCap = JSON.parse(goodRaw);
    badCap.league.capRules.salaryCap = -500;
    expect(() => validateSavePayload(badCap)).toThrow(/工资帽/);

    const badPlayer = JSON.parse(goodRaw);
    const firstPid = Object.keys(badPlayer.league.players)[0];
    badPlayer.league.players[firstPid].contract.currentSalary = null;
    expect(() => validateSavePayload(badPlayer)).toThrow(/球员/);
  });

  it('B4-P1: switching Trade Machine to simple mode resets isSwap, protection, cashOut, and tpeUsed on 2-team drafts', () => {
    useGameStore.getState().setMode('pro');
    useGameStore.getState().resetTradeDraft();
    const st0 = useGameStore.getState();
    const t0 = st0.tradeDraft.teams[0].teamId;
    const realPick = st0.league.picks.find((pk) => pk.ownerTeamId === t0);
    expect(realPick).toBeDefined();

    useGameStore.getState().togglePickInTrade(t0, realPick!);
    useGameStore.getState().setPickProtectionInTrade(t0, realPick!.id, 'top-5');
    useGameStore.getState().togglePickSwapInTrade(t0, realPick!.id);
    useGameStore.getState().setTeamCashOut(t0, 3_500_000);
    useGameStore.getState().setMode('simple');

    const st1 = useGameStore.getState();
    expect(st1.tradeDraft.teams[0].cashOut).toBe(0);
    expect(st1.tradeDraft.teams[0].tpeUsed ?? 0).toBe(0);
    const draftPick = st1.tradeDraft.teams[0].picksOut.find((pk) => pk.id === realPick!.id);
    expect(draftPick?.isSwap).toBe(false);
    expect(draftPick?.protection).toBe(realPick!.protection ?? 'unprotected');
    // Restore default pro mode for store cleanliness
    useGameStore.getState().resetTradeDraft();
    useGameStore.getState().setMode('pro');
  });
});

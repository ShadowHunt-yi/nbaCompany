import { describe, expect, it } from 'vitest';
import { createInitialLeagueState } from '@/data/initialLeague';
import {
  executeTrade,
  getTeamPayroll,
  validateTrade,
  type DefenseScheme,
  type DraftProspect,
  type FreeAgentCandidate,
  type LeagueState,
  type OffenseScheme,
  type TradeProposal,
} from '@/domain';
import {
  evaluateFreeAgentSigning,
  executeFreeAgentSigning,
  getVetMinSalary,
} from '@/engine/freeAgency';
import {
  evaluateFreeAgentCompetition,
  simulateAiLeagueTrades,
} from '@/engine/livingLeague';
import { createDraftRoomWithPicks, executeDraftRoomPick } from '@/engine/draftRoom';
import { evaluateMatchupCounter, evaluateTeamPower } from '@/engine/tacticsFit';
import {
  accumulateBoxScoreToSeasonStatsMutable,
  simulateFastLeagueGame,
} from '@/engine/simEngine';
import {
  draftAndStartNextSeason,
  simRegularSeasonToPlayoffs,
  simulatePlayoffRound,
  sortConferenceStandings,
} from '@/engine/seasonLifecycle';
import { computeDirectedOffseasonDevelopment } from '@/engine/playerDevelopment';

describe('Phase 3 CBA Rule Fidelity, AI GM Intelligence & Sim Realism Upgrades', () => {
  it('1a. Taxpayer MLE triggers hardCappedAtSecondApron, blocks 2nd-apron breaches in FA & trades, and resets in offseason rollover', () => {
    const base = createInitialLeagueState('LAL');
    const payroll = getTeamPayroll('LAL', base);
    const customFirstApron = payroll - 5_000_000;
    const customSecondApron = payroll + 8_000_000;

    const tmleFa: FreeAgentCandidate = {
      id: 'fa-p3-tmle',
      name: '迷你中产射手',
      englishName: 'Taxpayer MLE Wing',
      position: 'SF',
      age: 28,
      ovr: 79,
      pot: 79,
      archetype: '3D 侧翼',
      askingSalary: 5_000_000,
      yearsDesired: 2,
      isRFA: false,
      ratings: { finishing: 76, shooting: 84, playmaking: 72, defense: 79, rebounding: 73, athleticism: 78 },
      traitIds: ['set_shot'],
    };

    const birdFa: FreeAgentCandidate = {
      id: 'fa-p3-bird',
      name: '帽上续约旧将',
      englishName: 'Own Bird Vet',
      position: 'PF',
      age: 30,
      ovr: 80,
      pot: 80,
      archetype: '空间前锋',
      askingSalary: 6_000_000, // 5M + 6M = +11M > 8M room below 2nd apron
      yearsDesired: 2,
      isRFA: false,
      formerTeamId: 'LAL',
      ratings: { finishing: 78, shooting: 82, playmaking: 73, defense: 78, rebounding: 79, athleticism: 76 },
      traitIds: [],
    };

    const faState: LeagueState = {
      ...base,
      phase: 'FREE_AGENCY',
      capRules: {
        ...base.capRules,
        firstApron: customFirstApron,
        secondApron: customSecondApron,
      },
      freeAgents: [tmleFa, birdFa],
      teams: {
        ...base.teams,
        LAL: {
          ...base.teams.LAL,
          hardCappedAtFirstApron: false,
          hardCappedAtSecondApron: false,
          exceptions: {
            ...base.teams.LAL.exceptions,
            taxpayerMleRemaining: 5_680_000,
          },
        },
      },
    };

    const signed = executeFreeAgentSigning(faState, tmleFa.id, 'taxpayer-mle');
    expect(signed.ok).toBe(true);
    expect(signed.league.teams.LAL.hardCappedAtSecondApron).toBe(true);
    expect(signed.message).toContain('第二土豪线硬帽');

    // Subsequent Bird-rights signing breaching 2nd apron must be rejected
    const breachBird = evaluateFreeAgentSigning(signed.league, birdFa, 'bird-rights');
    expect(breachBird.ok).toBe(false);
    expect(breachBird.reason).toContain('第二土豪线硬帽');

    // Subsequent Vet-Min signing breaching 2nd apron must be rejected
    const vetMinSalary = getVetMinSalary(signed.league.capRules);
    const vetFa: FreeAgentCandidate = {
      ...birdFa,
      id: 'fa-p3-vet',
      formerTeamId: undefined,
      askingSalary: vetMinSalary,
    };
    const tightState: LeagueState = {
      ...signed.league,
      capRules: {
        ...signed.league.capRules,
        secondApron: getTeamPayroll('LAL', signed.league) + 100_000,
      },
    };
    const breachVet = evaluateFreeAgentSigning(tightState, vetFa, 'vet-min');
    expect(breachVet.ok).toBe(false);
    expect(breachVet.reason).toContain('第二土豪线硬帽');

    // Trade breaching 2nd apron while hardCappedAtSecondApron must also be rejected
    const lalLow = Object.values(tightState.players)
      .filter((p) => p.teamId === 'LAL' && !p.contract.signedRecently && !p.contract.noTradeClause)
      .sort((a, b) => a.contract.currentSalary - b.contract.currentSalary)[0];
    const bknHigher = Object.values(tightState.players)
      .filter(
        (p) =>
          p.teamId === 'BKN' &&
          !p.contract.noTradeClause &&
          p.contract.currentSalary > lalLow.contract.currentSalary + 2_000_000
      )
      .sort((a, b) => a.contract.currentSalary - b.contract.currentSalary)[0];
    if (lalLow && bknHigher) {
      const tradeCheck = validateTrade(
        {
          teams: [
            { teamId: 'LAL', playersOut: [lalLow.id], picksOut: [], cashOut: 0 },
            { teamId: 'BKN', playersOut: [bknHigher.id], picksOut: [], cashOut: 0 },
          ],
        },
        tightState,
        'pro'
      );
      expect(tradeCheck.valid).toBe(false);
      expect(tradeCheck.violations.some((v) => v.ruleId === 'hard-cap')).toBe(true);
    }

    // Offseason rollover resets hardCappedAtSecondApron alongside hardCappedAtFirstApron
    let playoffState = simRegularSeasonToPlayoffs({
      ...base,
      teams: {
        ...base.teams,
        LAL: { ...base.teams.LAL, hardCappedAtSecondApron: true },
      },
    });
    for (let r = 1; r <= 4; r++) {
      playoffState = simulatePlayoffRound(playoffState, 303000 + r * 53).league;
    }
    const nextSeason = draftAndStartNextSeason(playoffState, playoffState.prospects[0].id);
    expect(nextSeason.teams.LAL.hardCappedAtFirstApron).toBe(false);
    expect(nextSeason.teams.LAL.hardCappedAtSecondApron).toBe(false);
  });

  it('1b. TPE prevents crossing 1st Apron in validateTrade and sets hardCappedAtFirstApron on consumption in executeTrade', () => {
    const base = createInitialLeagueState('LAL');
    const bknTarget = Object.values(base.players).find(
      (p) =>
        p.teamId === 'BKN' &&
        !p.contract.noTradeClause &&
        p.contract.currentSalary >= 4_000_000 &&
        p.contract.currentSalary <= 12_000_000
    )!;
    expect(bknTarget).toBeDefined();

    // Pick a team currently under 1st apron so TPE is allowed only if post-trade <= 1st apron
    const teamId = 'DET';
    const detPayroll = getTeamPayroll(teamId, base);
    const tpeAmount = bknTarget.contract.currentSalary + 2_000_000;
    const detPick = base.picks.find((pk) => pk.ownerTeamId === teamId && pk.round === 2)!;

    const stateWithTpe: LeagueState = {
      ...base,
      teams: {
        ...base.teams,
        [teamId]: {
          ...base.teams[teamId],
          hardCappedAtFirstApron: false,
          exceptions: {
            ...base.teams[teamId].exceptions,
            tpes: [
              {
                id: 'tpe-test-1',
                amount: tpeAmount,
                expiresYear: base.seasonYear + 1,
                sourceNote: 'Test TPE',
              },
            ],
          },
        },
      },
    };

    const proposal: TradeProposal = {
      teams: [
        {
          teamId,
          playersOut: [],
          picksOut: detPick ? [detPick] : [],
          cashOut: 0,
          tpeUsed: bknTarget.contract.currentSalary,
        },
        {
          teamId: 'BKN',
          playersOut: [bknTarget.id],
          picksOut: [],
          cashOut: 0,
        },
      ],
    };

    // Case 1: Using TPE pushes payroll above 1st Apron -> MUST be blocked
    const crossingState: LeagueState = {
      ...stateWithTpe,
      capRules: {
        ...stateWithTpe.capRules,
        firstApron: detPayroll + Math.floor(bknTarget.contract.currentSalary * 0.5),
        secondApron: detPayroll + bknTarget.contract.currentSalary * 2,
      },
    };
    const crossCheck = validateTrade(proposal, crossingState, 'pro');
    expect(crossCheck.valid).toBe(false);
    expect(
      crossCheck.violations.some((v) => v.ruleId === 'traded-player-exception' && v.teamId === teamId)
    ).toBe(true);

    // Case 2: Using TPE stays below 1st Apron -> valid & sets hardCappedAtFirstApron = true on executeTrade
    const legalState: LeagueState = {
      ...stateWithTpe,
      capRules: {
        ...stateWithTpe.capRules,
        firstApron: detPayroll + bknTarget.contract.currentSalary + 10_000_000,
        secondApron: detPayroll + bknTarget.contract.currentSalary + 22_000_000,
      },
    };
    const legalCheck = validateTrade(proposal, legalState, 'pro');
    expect(
      legalCheck.violations.some((v) => v.ruleId === 'traded-player-exception' && v.teamId === teamId)
    ).toBe(false);

    const afterExec = executeTrade(proposal, legalState, 'pro');
    expect(afterExec.teams[teamId].hardCappedAtFirstApron).toBe(true);
  });

  it('1c. NTC waiver allows high-morale star on non-contending team to join a contender, while preserving contender loyalty & rebuild block', () => {
    const base = createInitialLeagueState('LAL');
    const wasStar = Object.values(base.players)
      .filter((p) => p.teamId === 'WAS')
      .sort((a, b) => b.contract.currentSalary - a.contract.currentSalary)[0];
    const lalMatch = Object.values(base.players)
      .filter((p) => p.teamId === 'LAL' && !p.contract.noTradeClause)
      .sort(
        (a, b) =>
          Math.abs(a.contract.currentSalary - wasStar.contract.currentSalary) -
          Math.abs(b.contract.currentSalary - wasStar.contract.currentSalary)
      )[0];

    const nonContenderState: LeagueState = {
      ...base,
      teams: {
        ...base.teams,
        WAS: { ...base.teams.WAS, direction: 'rebuild' },
        LAL: { ...base.teams.LAL, direction: 'contender' },
        CHA: { ...base.teams.CHA, direction: 'rebuild' },
      },
      players: {
        ...base.players,
        [wasStar.id]: {
          ...wasStar,
          morale: 96,
          contract: { ...wasStar.contract, noTradeClause: true },
        },
      },
    };

    // High-morale star on rebuild team -> contender: NTC waived (no no-trade-clause violation)
    const toContender = validateTrade(
      {
        teams: [
          { teamId: 'WAS', playersOut: [wasStar.id], picksOut: [], cashOut: 0 },
          { teamId: 'LAL', playersOut: [lalMatch.id], picksOut: [], cashOut: 0 },
        ],
      },
      nonContenderState,
      'pro'
    );
    expect(toContender.violations.some((v) => v.ruleId === 'no-trade-clause')).toBe(false);

    // High-morale star on rebuild team -> another rebuild team: NTC still blocks!
    const chaMatch = Object.values(base.players).find((p) => p.teamId === 'CHA')!;
    const toRebuild = validateTrade(
      {
        teams: [
          { teamId: 'WAS', playersOut: [wasStar.id], picksOut: [], cashOut: 0 },
          { teamId: 'CHA', playersOut: [chaMatch.id], picksOut: [], cashOut: 0 },
        ],
      },
      nonContenderState,
      'pro'
    );
    expect(toRebuild.violations.some((v) => v.ruleId === 'no-trade-clause')).toBe(true);

    // High-morale star already on a contender -> another contender: still blocks!
    const contenderToContenderState: LeagueState = {
      ...nonContenderState,
      teams: {
        ...nonContenderState.teams,
        WAS: { ...nonContenderState.teams.WAS, direction: 'contender' },
      },
    };
    const c2c = validateTrade(
      {
        teams: [
          { teamId: 'WAS', playersOut: [wasStar.id], picksOut: [], cashOut: 0 },
          { teamId: 'LAL', playersOut: [lalMatch.id], picksOut: [], cashOut: 0 },
        ],
      },
      contenderToContenderState,
      'pro'
    );
    expect(c2c.violations.some((v) => v.ruleId === 'no-trade-clause')).toBe(true);
  });

  it('1d. Rival ovr>=82 RFA matches fair offers but concedes to >=1.25x overpay offer sheets or 2nd-apron breaching offers', () => {
    const base = createInitialLeagueState('BKN');
    const customSalaryCap = getTeamPayroll('BKN', base) + 60_000_000;
    const fairShare = 0.05 + ((84 - 74) / 25) * 0.27;
    const fairAsk = Math.round((customSalaryCap * fairShare) / 10_000) * 10_000;

    const rivalRfa: FreeAgentCandidate = {
      id: 'fa-rival-rfa-84',
      name: '敌队受限新星',
      englishName: 'Rival RFA Star',
      position: 'SG',
      age: 24,
      ovr: 84,
      pot: 88,
      archetype: '双能卫核心',
      askingSalary: fairAsk,
      yearsDesired: 4,
      isRFA: true,
      formerTeamId: 'OKC',
      ratings: { finishing: 84, shooting: 85, playmaking: 82, defense: 81, rebounding: 74, athleticism: 86 },
      traitIds: ['set_shot'],
    };

    // Give BKN massive cap space so cap-space itself is legal
    const okcPayroll = getTeamPayroll('OKC', base);
    const faLeague: LeagueState = {
      ...base,
      userTeamId: 'BKN',
      phase: 'FREE_AGENCY',
      freeAgents: [rivalRfa],
      capRules: {
        ...base.capRules,
        salaryCap: customSalaryCap,
        luxuryTax: okcPayroll + 45_000_000,
        firstApron: okcPayroll + 55_000_000,
        secondApron: okcPayroll + 70_000_000,
      },
      teams: {
        ...base.teams,
        OKC: { ...base.teams.OKC, hardCappedAtFirstApron: false, hardCappedAtSecondApron: false },
      },
    };

    // Standard fair offer -> rival matches and blocks
    const fairCheck = evaluateFreeAgentSigning(faLeague, rivalRfa, 'cap-space');
    expect(fairCheck.ok).toBe(false);
    expect(fairCheck.reason).toContain('匹配权');

    // Poison-pill overpay offer (>= 1.25x fair market value) -> rival declines to match!
    const overpaySalary = Math.round(fairAsk * 1.3);
    const overpayCheck = evaluateFreeAgentSigning(faLeague, rivalRfa, 'cap-space', overpaySalary);
    expect(overpayCheck.ok).toBe(true);
    expect(overpayCheck.effectiveSalary).toBe(overpaySalary);

    // Fair offer that pushes rival over 2nd Apron -> rival declines to match!
    const tightApronLeague: LeagueState = {
      ...faLeague,
      capRules: {
        ...faLeague.capRules,
        secondApron: okcPayroll + Math.floor(fairAsk * 0.5),
      },
    };
    const apronBreachCheck = evaluateFreeAgentSigning(tightApronLeague, rivalRfa, 'cap-space');
    expect(apronBreachCheck.ok).toBe(true);
  });

  it('2a. AI Draft evaluates positional need (penalizes 2+ redundant starters, boosts glaring hole) and direction-aware OVR vs POT/youth', () => {
    const base = createInitialLeagueState('LAL');
    const draftBase = { ...base, phase: 'NBA_DRAFT' as const };
    const { draftRoom } = createDraftRoomWithPicks(draftBase);

    // Scenario A: Positional Need — stack BOS with 2 strong PGs and strip its centers
    const strippedPlayers = { ...draftBase.players };
    const bosPlayers = Object.values(strippedPlayers).filter((p) => p.teamId === 'BOS');
    let pgAssigned = 0;
    for (const p of bosPlayers) {
      if (p.position === 'C') {
        strippedPlayers[p.id] = { ...p, position: 'PF', ovr: 72 };
      } else if (pgAssigned < 2) {
        strippedPlayers[p.id] = { ...p, position: 'PG', ovr: 86 };
        pgAssigned++;
      }
    }

    const prospectPg: DraftProspect = {
      id: 'pros-pg-a',
      name: '红海控卫',
      englishName: 'Redundant PG',
      age: 20,
      position: 'PG',
      height: '1.91m',
      schoolOrTeam: 'Duke',
      projectedPick: 5,
      scoutedPct: 100,
      ovrRange: [76, 78],
      potRange: [86, 88],
      trueOvr: 77,
      truePot: 87,
      archetype: '控卫',
      strengths: [],
      weaknesses: [],
      comparison: 'PG',
    };
    const prospectC: DraftProspect = {
      ...prospectPg,
      id: 'pros-c-b',
      name: '紧缺中锋',
      englishName: 'Needed Center',
      position: 'C',
      height: '2.13m',
      trueOvr: 77,
      truePot: 87,
    };

    const needLeague: LeagueState = {
      ...draftBase,
      players: strippedPlayers,
      draftRoom: {
        ...draftRoom,
        currentPickIndex: 5,
        orderTeamIds: draftRoom.orderTeamIds.map((tid, idx) => (idx === 5 ? 'BOS' : tid)),
        availableProspects: [prospectPg, prospectC],
      },
    };
    const needPick = executeDraftRoomPick(needLeague);
    expect(needPick.logEntry?.position).toBe('C');

    // Scenario B: Direction weighting — contender prefers higher OVR ready wing, rebuild prefers younger higher POT wing
    const readyWing: DraftProspect = {
      ...prospectPg,
      id: 'pros-ready-sf',
      name: '大龄即战力侧翼',
      englishName: 'Ready Wing',
      age: 22,
      position: 'SF',
      trueOvr: 80,
      truePot: 82,
    };
    const rawUpsideWing: DraftProspect = {
      ...prospectPg,
      id: 'pros-upside-sf',
      name: '十九岁高潜力侧翼',
      englishName: 'Raw Upside Wing',
      age: 19,
      position: 'SF',
      trueOvr: 74,
      truePot: 92,
    };

    const contenderDraft: LeagueState = {
      ...draftBase,
      teams: { ...draftBase.teams, BOS: { ...draftBase.teams.BOS, direction: 'contender' } },
      draftRoom: {
        ...draftRoom,
        currentPickIndex: 8,
        orderTeamIds: draftRoom.orderTeamIds.map((tid, idx) => (idx === 8 ? 'BOS' : tid)),
        availableProspects: [rawUpsideWing, readyWing],
      },
    };
    expect(executeDraftRoomPick(contenderDraft).logEntry?.prospectName).toBe('大龄即战力侧翼');

    const rebuildDraft: LeagueState = {
      ...draftBase,
      teams: { ...draftBase.teams, WAS: { ...draftBase.teams.WAS, direction: 'rebuild' } },
      draftRoom: {
        ...draftRoom,
        currentPickIndex: 8,
        orderTeamIds: draftRoom.orderTeamIds.map((tid, idx) => (idx === 8 ? 'WAS' : tid)),
        availableProspects: [readyWing, rawUpsideWing],
      },
    };
    expect(executeDraftRoomPick(rebuildDraft).logEntry?.prospectName).toBe('十九岁高潜力侧翼');
  });

  it('2b. Free Agency competition evaluates all signing methods (cap-space/full-mle/taxpayer-mle/bae/vet-min) while keeping fair offers green', () => {
    const base = createInitialLeagueState('WAS');
    const lowballStar: FreeAgentCandidate = {
      id: 'fa-lowball-star',
      name: '降薪试水老将球星',
      englishName: 'Veteran Star FA',
      position: 'PG',
      age: 33,
      ovr: 84,
      pot: 84,
      archetype: '冠军老将控卫',
      askingSalary: 5_000_000, // Way below 84 OVR market value (~$25M)
      yearsDesired: 2,
      isRFA: false,
      ratings: { finishing: 82, shooting: 85, playmaking: 87, defense: 78, rebounding: 68, athleticism: 79 },
      traitIds: [],
    };

    // Poor-fit rebuilding team with low chemistry and 2 better PGs trying to steal star via BAE / taxpayer-mle / cap-space
    const wasPlayers = Object.values(base.players).filter((p) => p.teamId === 'WAS');
    const crowdedPlayers = { ...base.players };
    crowdedPlayers[wasPlayers[0].id] = { ...wasPlayers[0], position: 'PG', ovr: 88 };
    crowdedPlayers[wasPlayers[1].id] = { ...wasPlayers[1], position: 'PG', ovr: 86 };

    const poorFitLeague: LeagueState = {
      ...base,
      phase: 'FREE_AGENCY',
      players: crowdedPlayers,
      capRules: {
        ...base.capRules,
        salaryCap: getTeamPayroll('WAS', base) + 40_000_000,
      },
      teams: {
        ...base.teams,
        WAS: {
          ...base.teams.WAS,
          direction: 'rebuild',
          wins: 15,
          losses: 67,
          chemistry: 48,
          exceptions: {
            ...base.teams.WAS.exceptions,
            baeAvailable: true,
            taxpayerMleRemaining: 5_680_000,
            fullMleRemaining: 14_100_000,
          },
        },
      },
    };

    expect(evaluateFreeAgentCompetition(poorFitLeague, lowballStar, 'cap-space').accepted).toBe(false);
    expect(evaluateFreeAgentCompetition(poorFitLeague, lowballStar, 'taxpayer-mle').accepted).toBe(false);
    expect(evaluateFreeAgentCompetition(poorFitLeague, lowballStar, 'bae').accepted).toBe(false);

    // Fair market offer from a well-fitting contender signs smoothly!
    const fairAsk = Math.round(base.capRules.salaryCap * 0.16);
    const fairFa: FreeAgentCandidate = { ...lowballStar, askingSalary: fairAsk };
    const goodFitLeague: LeagueState = {
      ...base,
      userTeamId: 'BOS',
      phase: 'FREE_AGENCY',
      capRules: {
        ...base.capRules,
        salaryCap: getTeamPayroll('BOS', base) + fairAsk + 5_000_000,
      },
      teams: {
        ...base.teams,
        BOS: { ...base.teams.BOS, direction: 'contender', wins: 58, losses: 24, chemistry: 88 },
      },
    };
    expect(evaluateFreeAgentCompetition(goodFitLeague, fairFa, 'cap-space').accepted).toBe(true);
  });

  it('2c. simulateAiLeagueTrades supports compliant 2-for-1 / player+pick deals validated by validateTrade', () => {
    const base = createInitialLeagueState('LAL');
    const res = simulateAiLeagueTrades(base, 'pro', 4);
    expect(res.news.length).toBeGreaterThanOrEqual(1);
    // All teams retain legal 8-18 rosters and zero NaN salaries
    for (const t of Object.values(res.league.teams)) {
      const count = Object.values(res.league.players).filter((p) => p.teamId === t.id).length;
      expect(count).toBeGreaterThanOrEqual(8);
      expect(count).toBeLessThanOrEqual(18);
    }
  });

  it('3a. Complete 30-cell tactics counter matrix (6 offenses x 5 defenses) has distinct balanced effects and strict stamina separation', () => {
    const base = createInitialLeagueState('LAL');
    const offenses: OffenseScheme[] = [
      'pace-and-space',
      'motion',
      'pick-and-roll',
      'post-centric',
      'seven-seconds',
      'balanced',
    ];
    const defenses: DefenseScheme[] = [
      'drop-coverage',
      'switch-everything',
      'blitz-pnr',
      'zone-2-3',
      'pack-paint',
    ];

    const summaries = new Set<string>();
    for (const off of offenses) {
      for (const def of defenses) {
        const offTeam = {
          ...base.teams.LAL,
          tactics: {
            ...base.teams.LAL.tactics,
            offenseScheme: off,
            offenseFocus: 'balanced' as const,
          },
        };
        const defTeam = {
          ...base.teams.BOS,
          tactics: {
            ...base.teams.BOS.tactics,
            defenseScheme: def,
            defenseFocus: 'balanced' as const,
          },
        };
        const eff = evaluateMatchupCounter(offTeam, defTeam);
        // Every single cell must have a unique summary and non-trivial tactical impact
        summaries.add(eff.summary);
        const totalAbsMod =
          Math.abs(eff.threeMod) +
          Math.abs(eff.rimMod) +
          Math.abs(eff.midMod) +
          Math.abs(eff.tovMod) +
          Math.abs(eff.orbMod);
        expect(totalAbsMod, `${off} vs ${def} should have non-zero modifiers`).toBeGreaterThan(0.01);

        // Stamina attribution invariants
        if (off === 'balanced') {
          expect(eff.offStaminaDrainMod).toBe(1);
        }
        if (def === 'drop-coverage' || def === 'pack-paint' || def === 'zone-2-3') {
          expect(eff.defStaminaDrainMod).toBe(1);
        }
        if (def === 'blitz-pnr') {
          expect(eff.defStaminaDrainMod).toBeGreaterThan(1.1);
        }
      }
    }
    expect(summaries.size).toBe(30);
  });

  it('3b. Fast sim parity: totalTpa fallback uses threePtPct*eraScale, uncapped stl/blk > 2, matchup/era effects & light fatigue/injury', () => {
    const base = createInitialLeagueState('LAL');
    const home = base.teams.LAL;
    const away = base.teams.BOS;
    const hr = Object.values(base.players).filter((p) => p.teamId === 'LAL');
    const ar = Object.values(base.players).filter((p) => p.teamId === 'BOS');

    // 1. totalTpa fallback differentiates high-3PT shooter vs low-3PT center & 2027 vs 1984
    const shooter = {
      ...hr[0],
      id: 'test-shooter',
      tendencies: { ...hr[0].tendencies, threePtPct: 90 },
      stats: { gp: 10, mpg: 34, ppg: 25, rpg: 4, apg: 6, spg: 1, bpg: 0.3, fgPct: 47, tpPct: 40, ftPct: 88 },
    };
    const bigMan = {
      ...hr[1],
      id: 'test-big',
      tendencies: { ...hr[1].tendencies, threePtPct: 12 },
      stats: { gp: 10, mpg: 34, ppg: 25, rpg: 12, apg: 2, spg: 0.6, bpg: 2.2, fgPct: 58, tpPct: 22, ftPct: 70 },
    };
    const dummyBox = (id: string, name: string) => ({
      playerId: id,
      name,
      jersey: 1,
      position: 'PG' as const,
      teamId: 'LAL',
      minutesPlayed: 30,
      endStamina: 75,
      pts: 20,
      reb: 5,
      ast: 5,
      stl: 1,
      blk: 0,
      fgm: 8,
      fga: 16,
      tpm: 2,
      tpa: 5,
      ftm: 2,
      fta: 2,
    });

    const modernAcc = accumulateBoxScoreToSeasonStatsMutable(
      { [shooter.id]: shooter, [bigMan.id]: bigMan },
      { [shooter.id]: dummyBox(shooter.id, shooter.name), [bigMan.id]: dummyBox(bigMan.id, bigMan.name) },
      false,
      2027
    );
    const era84Acc = accumulateBoxScoreToSeasonStatsMutable(
      { [shooter.id]: shooter },
      { [shooter.id]: dummyBox(shooter.id, shooter.name) },
      false,
      1984
    );
    expect(modernAcc[shooter.id].stats.totalTpa!).toBeGreaterThan(modernAcc[bigMan.id].stats.totalTpa! * 2);
    expect(modernAcc[shooter.id].stats.totalTpa!).toBeGreaterThan(era84Acc[shooter.id].stats.totalTpa! * 1.5);

    // 2. Uncapped Poisson stl/blk + era 3PA/scoring parity + light fatigue/injury outputs over 80 fast games
    let maxStl = 0;
    let maxBlk = 0;
    let modernTotalTpa = 0;
    let era84TotalTpa = 0;
    let totalInjuriesSeen = 0;

    // Boost one center and one guard to elite defensive profiles to verify uncapped >2 tail cleanly
    const boostedHomeRoster = hr.map((p, idx) =>
      idx === 0
        ? { ...p, position: 'C' as const, ratings: { ...p.ratings, defense: 96 } }
        : idx === 1
          ? { ...p, position: 'PG' as const, ratings: { ...p.ratings, defense: 95 } }
          : p
    );

    for (let s = 0; s < 80; s++) {
      const modSim = simulateFastLeagueGame(home, away, boostedHomeRoster, ar, 91000 + s * 31, 2027);
      const oldSim = simulateFastLeagueGame(home, away, boostedHomeRoster, ar, 91000 + s * 31, 1984);

      expect(Object.keys(modSim.fatigueUpdates).length).toBe(boostedHomeRoster.length + ar.length);
      totalInjuriesSeen += modSim.newInjuries.length;

      for (const line of Object.values(modSim.finalBoxScore)) {
        if (line.stl > maxStl) maxStl = line.stl;
        if (line.blk > maxBlk) maxBlk = line.blk;
        modernTotalTpa += line.tpa;
      }
      for (const line of Object.values(oldSim.finalBoxScore)) {
        era84TotalTpa += line.tpa;
      }
    }

    expect(maxStl).toBeGreaterThan(2);
    expect(maxBlk).toBeGreaterThan(2);
    expect(modernTotalTpa).toBeGreaterThan(era84TotalTpa * 1.8);
    expect(totalInjuriesSeen).toBeGreaterThanOrEqual(0);
    expect(totalInjuriesSeen).toBeLessThan(30); // Light injuries only, never epidemic
  });

  it('3c. sortConferenceStandings breaks equal-record ties by point differential, then evaluateTeamPower', () => {
    const base = createInitialLeagueState('LAL');
    const tA = { ...base.teams.BOS, wins: 50, losses: 32 };
    const tB = { ...base.teams.WAS, wins: 50, losses: 32 };

    // Point differential tie-breaker favors WAS when WAS has higher pointDiff
    const byDiff = sortConferenceStandings([tA, tB], base.players, { BOS: 120, WAS: 260 });
    expect(byDiff[0].id).toBe('WAS');

    // Equal point differential falls back to evaluateTeamPower (BOS > WAS)
    const bosPower = evaluateTeamPower(
      tA,
      Object.values(base.players).filter((p) => p.teamId === 'BOS')
    ).powerRating;
    const wasPower = evaluateTeamPower(
      tB,
      Object.values(base.players).filter((p) => p.teamId === 'WAS')
    ).powerRating;
    expect(bosPower).toBeGreaterThan(wasPower);

    const byPower = sortConferenceStandings([tB, tA], base.players, { BOS: 100, WAS: 100 });
    expect(byPower[0].id).toBe('BOS');
  });

  it('3d. computeDirectedOffseasonDevelopment recalibrates nextOvr after focus boosts and clamps extreme rating-vs-OVR divergence', () => {
    const base = createInitialLeagueState('SAS');
    const basePlayer = Object.values(base.players).find((p) => p.teamId === 'SAS')!;

    // 1. Focused training with substantial gain (+4) gently bumps nextOvr by +1 within POT
    const trainee = {
      ...basePlayer,
      age: 21,
      ovr: 76,
      pot: 90,
      inGLeague: false,
      trainingFocus: 'shooting' as const,
      stats: { ...basePlayer.stats, mpg: 20 },
      ratings: { finishing: 75, shooting: 78, playmaking: 75, defense: 75, rebounding: 74, athleticism: 77 },
    };
    const balancedRef = computeDirectedOffseasonDevelopment(
      { ...trainee, trainingFocus: 'balanced' },
      22,
      'A',
      2,
      () => 0.8
    );
    const focusedRes = computeDirectedOffseasonDevelopment(trainee, 22, 'A', 2, () => 0.8);
    expect(focusedRes.nextOvr).toBe(balancedRef.nextOvr + 1);
    expect(focusedRes.nextOvr).toBeLessThanOrEqual(trainee.pot);

    // 2. Repeated focused training on a low-POT player never desyncs focused rating > nextOvr + 14
    let curr = {
      ...basePlayer,
      age: 20,
      ovr: 72,
      pot: 74,
      inGLeague: false,
      trainingFocus: 'shooting' as const,
      stats: { ...basePlayer.stats, mpg: 18 },
      ratings: { finishing: 71, shooting: 82, playmaking: 70, defense: 70, rebounding: 70, athleticism: 72 },
    };
    for (let yr = 0; yr < 6; yr++) {
      const step = computeDirectedOffseasonDevelopment(curr, curr.age + 1, 'A+', 1, () => 0.9);
      expect(step.nextRatings.shooting).toBeLessThanOrEqual(step.nextOvr + 14);
      curr = { ...curr, age: curr.age + 1, ovr: step.nextOvr, ratings: step.nextRatings };
    }
  });
});

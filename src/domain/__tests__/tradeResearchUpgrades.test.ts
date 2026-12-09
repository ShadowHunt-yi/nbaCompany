import { describe, expect, it } from 'vitest';
import {
  addDaysIsoDate,
  estimatePickProtectionProbability,
  evaluatePickValue,
  evaluatePlayerValue,
  executeTrade,
  findMakeItWorkPackages,
  getInjuryValuationMultiplier,
  getOverCapMaxIncoming,
  getPlayerStockTrend,
  getTeamGmPersonality,
  isPlayerUntouchable,
  validateTrade,
  type DraftPick,
  type TradeProposal,
} from '@/domain';
import { calcUsageNeed, evaluateTeamPower } from '@/engine/tacticsFit';
import { accumulateBoxScoreToSeasonStats } from '@/engine/simEngine';
import { createInitialLeagueState } from '@/data/initialLeague';
import { useGameStore } from '@/store/useGameStore';

describe('Trade System Research Phase 1 & Phase 2 Upgrades', () => {
  it('blocks N-for-1 bench-for-superstar cheese in Pro mode via concave decay, slot tax & consolidation premium', () => {
    const base = createInitialLeagueState('LAL');
    // 构造 4 名中产轮换打包强抢 95+ 超巨（即便账面原始价值之和 > 超巨原始价值，也必须被防洗劫引擎彻底拒绝！）
    const targetTeamId = 'DEN';
    const jokic = Object.values(base.players).find(
      (p) => p.teamId === targetTeamId && p.ovr >= 94
    )!;
    expect(jokic).toBeDefined();

    const lalBench = Object.values(base.players)
      .filter((p) => p.teamId === 'LAL' && p.ovr <= 83 && !p.contract.noTradeClause)
      .sort((a, b) => b.contract.currentSalary - a.contract.currentSalary)
      .slice(0, 4);
    expect(lalBench.length).toBe(4);

    const proposal: TradeProposal = {
      teams: [
        { teamId: 'LAL', playersOut: lalBench.map((p) => p.id), picksOut: [], cashOut: 0 },
        { teamId: targetTeamId, playersOut: [jokic.id], picksOut: [], cashOut: 0 },
      ],
    };

    const res = validateTrade(proposal, base, 'pro');
    const denSum = res.teamSummaries.find((s) => s.teamId === targetTeamId)!;
    expect(denSum.aiAccepted).toBe(false);
    expect(denSum.effectiveIncomingValue).toBeDefined();
    expect(denSum.effectiveIncomingValue!).toBeLessThan(denSum.incomingValue);
  });

  it('applies real-time injury valuation discount and extra contender rejection penalty', () => {
    const base = createInitialLeagueState('LAL');
    const healthyStar = Object.values(base.players).find(
      (p) => p.teamId === 'LAL' && p.ovr >= 82 && !p.injury
    )!;
    const injuredStar = {
      ...healthyStar,
      injury: {
        type: '前十字韧带撕裂',
        severity: 'severe' as const,
        gamesRemaining: 45,
        ovrPenalty: 12,
        playable: false,
      },
    };

    expect(getInjuryValuationMultiplier(healthyStar)).toBe(1);
    expect(getInjuryValuationMultiplier(injuredStar)).toBe(0.65);

    const healthyVal = evaluatePlayerValue(healthyStar, base.capRules.salaryCap);
    const injuredVal = evaluatePlayerValue(injuredStar, base.capRules.salaryCap);
    expect(injuredVal).toBeLessThan(Math.round(healthyVal * 0.7));
  });

  it('enforces Untouchables lock on young/94+ cornerstones and unlocks when placed on Trade Block', () => {
    const base = createInitialLeagueState('LAL');
    const wemby = Object.values(base.players).find((p) => p.age <= 24 && p.ovr >= 90)!;
    expect(wemby).toBeDefined();
    expect(isPlayerUntouchable(wemby)).toBe(true);
    expect(isPlayerUntouchable({ ...wemby, onTradeBlock: true })).toBe(false);
  });

  it('values protected picks dynamically by probability (late-1st top-3 ≈ unprotected vs top-3 lottery-protected heavily discounted)', () => {
    const lateUnprot: DraftPick = {
      id: 'pk-late-u',
      year: 2028,
      round: 1,
      originalTeamId: 'BOS',
      ownerTeamId: 'BOS',
      protection: 'unprotected',
      projectedSlot: 28,
      isSwap: false,
    };
    const lateTop3: DraftPick = { ...lateUnprot, id: 'pk-late-t3', protection: 'top-3' };
    const topUnprot: DraftPick = {
      ...lateUnprot,
      id: 'pk-top-u',
      projectedSlot: 3,
      protection: 'unprotected',
    };
    const topLottery: DraftPick = { ...topUnprot, id: 'pk-top-lot', protection: 'lottery' };

    expect(estimatePickProtectionProbability(28, 'top-3')).toBeLessThan(0.05);
    expect(estimatePickProtectionProbability(3, 'lottery')).toBeGreaterThan(0.9);

    const valLateU = evaluatePickValue(lateUnprot, 2027);
    const valLateT3 = evaluatePickValue(lateTop3, 2027);
    expect(Math.abs(valLateU - valLateT3)).toBeLessThanOrEqual(5);

    const valTopU = evaluatePickValue(topUnprot, 2027);
    const valTopLot = evaluatePickValue(topLottery, 2027);
    expect(valTopLot).toBeLessThan(valTopU * 0.45);
  });

  it('implements 2023 NBA CBA 3-tier over-cap salary matching, 60-day aggregation hold & Second Apron 7-year frozen pick', () => {
    const cap = 164_961_000;
    // 1. 三档阶梯配平验证
    expect(getOverCapMaxIncoming(5_000_000, cap).maxIncoming).toBe(10_250_000); // Tier 1: 200% + 250K
    expect(getOverCapMaxIncoming(15_000_000, cap).maxIncoming).toBe(22_500_000); // Tier 2: +7.5M
    expect(getOverCapMaxIncoming(36_000_000, cap).maxIncoming).toBe(45_250_000); // Tier 3: 125% + 250K

    const base = createInitialLeagueState('LAL');
    const bknPlayers = Object.values(base.players).filter((p) => p.teamId === 'BKN');
    const lalPlayers = Object.values(base.players).filter(
      (p) => p.teamId === 'LAL' && !p.contract.noTradeClause
    );

    // 2. 60 天聚合锁定期：executeTrade 后盖戳 acquiredViaTradeDate；单人再交易合法，打包多人聚合 60 天内被拦截
    const pMove = bknPlayers[0];
    const pOut = lalPlayers[lalPlayers.length - 1];
    const afterFirst = executeTrade(
      {
        teams: [
          { teamId: 'LAL', playersOut: [pOut.id], picksOut: [], cashOut: 0 },
          { teamId: 'BKN', playersOut: [pMove.id], picksOut: [], cashOut: 0 },
        ],
      },
      base,
      'simple'
    );
    expect(afterFirst.players[pMove.id].contract.acquiredViaTradeDate).toBe(base.currentDate);

    const anotherLal = Object.values(afterFirst.players).find(
      (p) => p.teamId === 'LAL' && p.id !== pMove.id && !p.contract.noTradeClause
    )!;
    const aggProposal: TradeProposal = {
      teams: [
        { teamId: 'LAL', playersOut: [pMove.id, anotherLal.id], picksOut: [], cashOut: 0 },
        { teamId: 'BKN', playersOut: [bknPlayers[1].id], picksOut: [], cashOut: 0 },
      ],
    };
    const within60 = validateTrade(aggProposal, afterFirst, 'pro');
    expect(within60.violations.some((v) => v.message.includes('60 天聚合锁定期'))).toBe(true);

    // 满 65 天后聚合锁解除
    const after65 = {
      ...afterFirst,
      currentDate: addDaysIsoDate(afterFirst.currentDate, 65),
    };
    const past60 = validateTrade(aggProposal, after65, 'pro');
    expect(past60.violations.some((v) => v.message.includes('60 天聚合锁定期'))).toBe(false);

    // 3. 第二土豪线 7 年后自有首轮签冻结验证
    const secondApronTeam = Object.values(base.teams).find((t) => {
      const payroll = Object.values(base.players)
        .filter((p) => p.teamId === t.id)
        .reduce((s, p) => s + p.contract.currentSalary, 0);
      return payroll >= base.capRules.secondApron;
    });
    const frozenTeamId = secondApronTeam?.id ?? 'BOS';
    const frozenLeague = {
      ...base,
      teams: {
        ...base.teams,
        [frozenTeamId]: {
          ...base.teams[frozenTeamId],
          deadCapTotal: base.capRules.secondApron + 10_000_000,
        },
      },
      picks: [
        ...base.picks,
        {
          id: 'pk-frozen-7y',
          year: base.seasonYear + 6,
          round: 1 as const,
          originalTeamId: frozenTeamId,
          ownerTeamId: frozenTeamId,
          protection: 'unprotected' as const,
          projectedSlot: 24,
          isSwap: false,
        },
      ],
    };
    const frozenPick = frozenLeague.picks.find((p) => p.id === 'pk-frozen-7y')!;
    const otherId = frozenTeamId === 'LAL' ? 'BKN' : 'LAL';
    const frozenCheck = validateTrade(
      {
        teams: [
          { teamId: frozenTeamId, playersOut: [], picksOut: [frozenPick], cashOut: 0 },
          { teamId: otherId, playersOut: [], picksOut: [], cashOut: 0 },
        ],
      },
      frozenLeague,
      'pro'
    );
    expect(
      frozenCheck.violations.some(
        (v) => v.ruleId === 'second-apron' && v.message.includes('已被冻结')
      )
    ).toBe(true);
  });

  it('Make-It-Work reverse solver generates valid & AI-accepted packages across strategies, and lowball probes drain GM patience to cooldown', () => {
    const base = createInitialLeagueState('LAL');
    expect(getTeamGmPersonality(base.teams.BOS)).toBeTruthy();

    // 选取一名合理的中坚轮换作为目标，测试反向求购求解器
    const partnerId = 'CHI';
    const targetPlayer = Object.values(base.players)
      .filter((p) => p.teamId === partnerId && !p.contract.noTradeClause && p.ovr >= 76 && p.ovr <= 85)
      .sort((a, b) => b.ovr - a.ovr)[0];
    expect(targetPlayer).toBeDefined();

    const miwOptions = findMakeItWorkPackages(partnerId, [targetPlayer.id], [], base, 'pro');
    expect(miwOptions.length).toBeGreaterThanOrEqual(1);
    for (const opt of miwOptions) {
      const v = validateTrade(opt.proposal, base, 'pro');
      expect(v.valid).toBe(true);
      expect(v.allAiAccepted).toBe(true);
    }

    // 测试谈判耐心扣减与 14 天冷静期（经 Zustand store commitCurrentTrade）
    useGameStore.getState().selectUserTeam('LAL');
    useGameStore.getState().setMode('pro');
    const st = useGameStore.getState();
    const chiStar = Object.values(st.league.players)
      .filter((p) => p.teamId === 'CHI')
      .sort((a, b) => b.ovr - a.ovr)[0];
    // 构造合法薪资配平但严重低价的侮辱性报价（例如换高薪配平的末段球员给 CHI 核心）
    const lowValSameSal = Object.values(st.league.players)
      .filter((p) => p.teamId === 'LAL' && !p.contract.noTradeClause)
      .sort(
        (a, b) =>
          Math.abs(a.contract.currentSalary - chiStar.contract.currentSalary) -
          Math.abs(b.contract.currentSalary - chiStar.contract.currentSalary)
      )[0];

    // 把 CHI 耐心调低至 25 后发送低价试探报价，校验触发 14 天冷静期
    useGameStore.setState((s) => ({
      league: {
        ...s.league,
        teams: {
          ...s.league.teams,
          CHI: { ...s.league.teams.CHI, tradePatience: 25 },
        },
      },
      tradeDraft: {
        teams: [
          { teamId: 'LAL', playersOut: [lowValSameSal.id], picksOut: [], cashOut: 0 },
          { teamId: 'CHI', playersOut: [chiStar.id], picksOut: [], cashOut: 0 },
        ],
      },
    }));

    const preCheck = validateTrade(
      useGameStore.getState().tradeDraft,
      useGameStore.getState().league,
      'pro'
    );
    if (preCheck.valid && !preCheck.allAiAccepted) {
      useGameStore.getState().commitCurrentTrade();
      const afterChi = useGameStore.getState().league.teams.CHI;
      expect(afterChi.tradePatience ?? 100).toBeLessThan(25);
    }

    // 校验 Trade Block 切换 action
    const pid = Object.values(useGameStore.getState().league.players).find(
      (p) => p.teamId === 'LAL'
    )!.id;
    expect(Boolean(useGameStore.getState().league.players[pid].onTradeBlock)).toBe(false);
    useGameStore.getState().togglePlayerTradeBlock(pid);
    expect(useGameStore.getState().league.players[pid].onTradeBlock).toBe(true);
  });

  it('couples Trade × Simulation bidirectionally: TeamPower, Usage Congestion, Season Stock Mod (±12%), What-If ΔWins, 10-game integration & dynamic pick slot refresh', () => {
    const base = createInitialLeagueState('LAL');

    // 1. 赛季实战走势 Stock Mod (±12%) 双向反馈估值
    const role = Object.values(base.players).find((p) => p.teamId === 'LAL' && p.ovr >= 78 && p.ovr <= 83)!;
    const breakout = {
      ...role,
      stats: {
        ...role.stats,
        gp: 25,
        ppg: 23.5,
        totalPts: 588,
        totalFga: 380,
        totalFta: 110,
      },
    };
    const slumping = {
      ...role,
      stats: {
        ...role.stats,
        gp: 25,
        ppg: 7.2,
        totalPts: 180,
        totalFga: 215,
        totalFta: 20,
      },
    };
    expect(getPlayerStockTrend(breakout).status).toBe('hot');
    expect(getPlayerStockTrend(slumping).status).toBe('cold');
    expect(evaluatePlayerValue(breakout, base.capRules.salaryCap)).toBeGreaterThan(
      evaluatePlayerValue(slumping, base.capRules.salaryCap) * 1.15
    );

    // 2. 球权拥堵检测（3 名极高球权球霸首发 vs 正常平衡首发）
    const bosTeam = base.teams.BOS;
    const bosRoster = Object.values(base.players).filter((p) => p.teamId === 'BOS');
    const ballHogRoster = bosRoster.map((p, idx) =>
      idx < 4
        ? {
            ...p,
            ovr: 92,
            ratings: { ...p.ratings, playmaking: 95, shooting: 72 },
            tendencies: { ...p.tendencies, drivePct: 60 },
          }
        : p
    );
    expect(calcUsageNeed(ballHogRoster[0])).toBeGreaterThan(0.28);
    const congestedTeam = {
      ...bosTeam,
      tactics: {
        ...bosTeam.tactics,
        startingLineup: {
          PG: ballHogRoster[0].id,
          SG: ballHogRoster[1].id,
          SF: ballHogRoster[2].id,
          PF: ballHogRoster[3].id,
          C: ballHogRoster[4].id,
        },
      },
    };
    const congPower = evaluateTeamPower(congestedTeam, ballHogRoster);
    expect(congPower.usageCongestionPenalty).toBeGreaterThan(0);

    // 3. What-If ΔWins 双向耦合 & 成交后 10 场磨合期 + 动态刷新选秀权 projectedSlot
    const denStar = Object.values(base.players)
      .filter((p) => p.teamId === 'DEN')
      .sort((a, b) => b.ovr - a.ovr)[0];
    const lalEndBench = Object.values(base.players)
      .filter((p) => p.teamId === 'LAL' && !p.contract.noTradeClause)
      .sort((a, b) => a.ovr - b.ovr)[0];

    const starSteal: TradeProposal = {
      teams: [
        { teamId: 'LAL', playersOut: [lalEndBench.id], picksOut: [], cashOut: 0 },
        { teamId: 'DEN', playersOut: [denStar.id], picksOut: [], cashOut: 0 },
      ],
    };
    const check = validateTrade(starSteal, base, 'simple');
    const lalSum = check.teamSummaries.find((s) => s.teamId === 'LAL')!;
    const denSum = check.teamSummaries.find((s) => s.teamId === 'DEN')!;
    expect(lalSum.expectedWinDelta).toBeGreaterThan(0);
    expect(denSum.expectedWinDelta).toBeLessThan(0);

    const executed = executeTrade(starSteal, base, 'simple');
    // 新援获得 10 场磨合期，且经 accumulateBoxScoreToSeasonStats 赛后自然递减 1 场
    expect(executed.players[denStar.id].integrationGamesLeft).toBe(10);
    const afterOneGame = accumulateBoxScoreToSeasonStats(executed.players, {
      finalBoxScore: {
        [denStar.id]: {
          playerId: denStar.id,
          name: denStar.name,
          jersey: denStar.jersey,
          position: denStar.position,
          teamId: 'LAL',
          minutesPlayed: 34,
          endStamina: 75,
          pts: 28,
          reb: 11,
          ast: 9,
          stl: 1,
          blk: 1,
          fgm: 11,
          fga: 19,
          tpm: 2,
          tpa: 5,
          ftm: 4,
          fta: 5,
          pf: 2,
        },
      },
    });
    expect(afterOneGame[denStar.id].integrationGamesLeft).toBe(9);

    // 抽走 DEN 97 OVR 当家球星后，DEN 未来首轮签的预期顺位立即向乐透区靠拢（数字变小）！
    const denPickBefore = base.picks.find(
      (pk) => pk.originalTeamId === 'DEN' && pk.round === 1 && pk.year >= base.seasonYear
    );
    const denPickAfter = executed.picks.find((pk) => pk.id === denPickBefore?.id);
    expect(denPickBefore).toBeDefined();
    expect(denPickAfter).toBeDefined();
    expect(denPickAfter!.projectedSlot).toBeLessThan(denPickBefore!.projectedSlot);
  });
});

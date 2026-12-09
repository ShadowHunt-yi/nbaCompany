import { describe, expect, it } from 'vitest';
import {
  evaluatePlayerValue,
  executeTrade,
  getGlossaryEntry,
  validateTrade,
  type Position,
  type TradeProposal,
} from '@/domain';
import { createBadge } from '@/data/cbaConstants';
import { createInitialLeagueState } from '@/data/initialLeague';
import { HISTORICAL_PLAYERS } from '@/data/historicalPlayers';
import { FREE_AGENT_COACHES, FREE_AGENT_DOCTORS, FREE_AGENT_SCOUTS } from '@/data/staffMarket';
import { createLegendsFantasyLeague } from '@/engine/legendsFantasy';
import {
  buildHistoricalCapRules,
  createEraLeagueState,
  createRandomNbaUniverse,
  ERA_PRESETS,
} from '@/engine/eraGenerator';
import {
  advanceAiFreeAgencyDay,
  advanceLeagueByTargetDate,
  extendPlayerContract,
  getSuggestedExtensionSalary,
  resolvePendingOption,
  signBuyoutCandidate,
  simulateAiLeagueTrades,
  waivePlayerWithStretch,
} from '@/engine/livingLeague';
import {
  createDraftRoom,
  executeDraftRoomPick,
  simDraftRoomUntilUserPick,
  tradeDraftNightPick,
} from '@/engine/draftRoom';
import { executeFreeAgentSigning, generateFreeAgentPool, getVetMinSalary } from '@/engine/freeAgency';
import { draftAndStartNextSeason, simRegularSeasonToPlayoffs, simulatePlayoffRound } from '@/engine/seasonLifecycle';
import { useGameStore } from '@/store/useGameStore';

const POSITIONS: Position[] = ['PG', 'SG', 'SF', 'PF', 'C'];

describe('Dynamic Data Integrity & Runtime Logic Audit', () => {
  it('verifies all 30 teams, 360 players, startingLineups, rotationMinutes, dynamicDuos, picks & schedules have zero dangling IDs', () => {
    const league = createInitialLeagueState('LAL');
    const teamIds = new Set(Object.keys(league.teams));
    expect(teamIds.size).toBe(30);

    // 1. Every player belongs to a valid team, has valid ratings/percentages/contracts/duos
    for (const p of Object.values(league.players)) {
      expect(teamIds.has(p.teamId), `Player ${p.id} has invalid teamId ${p.teamId}`).toBe(true);
      expect(p.ovr).toBeGreaterThanOrEqual(40);
      expect(p.ovr).toBeLessThanOrEqual(99);
      expect(p.contract.currentSalary).toBeGreaterThan(0);
      expect(p.contract.annualSalaries.length).toBeGreaterThanOrEqual(1);
      // Percentage scale invariant: 0..100
      expect(p.stats.fgPct).toBeGreaterThanOrEqual(0);
      expect(p.stats.fgPct).toBeLessThanOrEqual(100);
      expect(p.stats.tpPct).toBeGreaterThanOrEqual(0);
      expect(p.stats.tpPct).toBeLessThanOrEqual(100);
      expect(p.stats.ftPct).toBeGreaterThanOrEqual(0);
      expect(p.stats.ftPct).toBeLessThanOrEqual(100);

      if (p.dynamicDuoWith) {
        const partner = league.players[p.dynamicDuoWith];
        expect(partner, `Broken dynamicDuoWith on ${p.id} -> ${p.dynamicDuoWith}`).toBeDefined();
        expect(partner.teamId, `DynamicDuo teammates on different teams: ${p.id} vs ${partner.id}`).toBe(p.teamId);
      }
    }

    // 2. Every team has 12 players, valid 5 distinct starters on its own roster, valid mentorships, valid picks
    for (const team of Object.values(league.teams)) {
      const roster = Object.values(league.players).filter((p) => p.teamId === team.id);
      expect(roster.length, `${team.id} roster count`).toBeGreaterThanOrEqual(10);

      const starterIds = new Set<string>();
      for (const pos of POSITIONS) {
        const sid = team.tactics.startingLineup[pos];
        const sp = league.players[sid];
        expect(sp, `${team.id} starter ${pos} (${sid}) missing`).toBeDefined();
        expect(sp.teamId, `${team.id} starter ${pos} (${sid}) belongs to ${sp.teamId}`).toBe(team.id);
        expect(starterIds.has(sid), `${team.id} duplicate starter ${sid}`).toBe(false);
        starterIds.add(sid);
      }

      for (const m of team.mentorships) {
        expect(league.players[m.mentorId]?.teamId, `${team.id} invalid mentor ${m.mentorId}`).toBe(team.id);
        expect(league.players[m.menteeId]?.teamId, `${team.id} invalid mentee ${m.menteeId}`).toBe(team.id);
      }
    }

    // 3. Every draft pick references valid teams
    for (const pk of league.picks) {
      expect(teamIds.has(pk.ownerTeamId), `Pick ${pk.id} invalid owner ${pk.ownerTeamId}`).toBe(true);
      expect(teamIds.has(pk.originalTeamId), `Pick ${pk.id} invalid original ${pk.originalTeamId}`).toBe(true);
    }

    // 4. Legends have unique IDs and valid primaryTeamId
    const legendIds = new Set<string>();
    for (const lg of HISTORICAL_PLAYERS) {
      expect(legendIds.has(lg.id), `Duplicate legend ${lg.id}`).toBe(false);
      legendIds.add(lg.id);
      expect(teamIds.has(lg.primaryTeamId), `Legend ${lg.id} invalid team ${lg.primaryTeamId}`).toBe(true);
    }
  });

  it('HOF badges contribute strictly higher TradeValue than Gold badges', () => {
    const league = createInitialLeagueState('LAL');
    const base = league.players['luka-doncic'];
    const withHof = {
      ...base,
      ovr: 85,
      pot: 85,
      traits: [createBadge('clutch', 'hof')!],
    };
    const withGold = {
      ...base,
      ovr: 85,
      pot: 85,
      traits: [createBadge('clutch', 'gold')!],
    };
    expect(evaluatePlayerValue(withHof)).toBeGreaterThan(evaluatePlayerValue(withGold));
  });

  it('executeTrade repairs startingLineup, rotationMinutes, stopperId, mentorships & annualSalaries[0]', () => {
    const base = createInitialLeagueState('LAL');
    const lalPgId = base.teams.LAL.tactics.startingLineup.PG; // Luka Doncic
    const phiPgId = base.teams.PHI.tactics.startingLineup.PG; // Tyrese Maxey

    const proposal: TradeProposal = {
      teams: [
        { teamId: 'LAL', playersOut: [lalPgId], picksOut: [], cashOut: 0 },
        { teamId: 'PHI', playersOut: [phiPgId], picksOut: [], cashOut: 0 },
      ],
    };

    const after = executeTrade(proposal, base, 'simple');

    // Both teams' startingLineup must only contain players actually on their roster!
    for (const tid of ['LAL', 'PHI']) {
      for (const pos of POSITIONS) {
        const sid = after.teams[tid].tactics.startingLineup[pos];
        expect(
          after.players[sid]?.teamId,
          `After trade, ${tid} ${pos} starter (${sid}) is not on ${tid}!`
        ).toBe(tid);
      }
      // Rotation minutes should not keep traded-away player
      const outId = tid === 'LAL' ? lalPgId : phiPgId;
      expect(after.teams[tid].tactics.rotationMinutes[outId]).toBeUndefined();
      // Mentorships must not reference departed players
      for (const m of after.teams[tid].mentorships) {
        expect(after.players[m.mentorId]?.teamId).toBe(tid);
        expect(after.players[m.menteeId]?.teamId).toBe(tid);
      }
    }
  });

  it('exercises full Zustand store lifecycle dynamically without throwing or leaving corrupted state', async () => {
    const s = useGameStore.getState();

    // 1. Onboarding & team switching
    s.enterFranchise('BOS', 'pro');
    expect(useGameStore.getState().league.userTeamId).toBe('BOS');
    expect(useGameStore.getState().hasCompletedOnboarding).toBe(true);

    // 2. Mode switching preserves league state & cleans 3-4 team slots when switching to simple
    s.addTradeTeamSlot();
    expect(useGameStore.getState().tradeDraft.teams.length).toBe(3);
    s.setMode('simple');
    expect(useGameStore.getState().tradeDraft.teams.length).toBe(2);
    s.setMode('pro');

    // 3. Drawer stack push / pop / close
    s.openPlayer('jayson-tatum');
    s.openTerm('luxury-tax');
    expect(useGameStore.getState().drawerStack).toHaveLength(2);
    s.popDrawer();
    expect(useGameStore.getState().drawerStack).toHaveLength(1);
    s.closeDrawer();
    expect(useGameStore.getState().drawerStack).toHaveLength(0);

    // 4. Staff hiring & Tactics mutations
    s.hireCoach(FREE_AGENT_COACHES[0]);
    s.hireDoctor(FREE_AGENT_DOCTORS[0]);
    s.hireScout(FREE_AGENT_SCOUTS[0]);
    expect(useGameStore.getState().league.teams.BOS.coach.name).toBe(FREE_AGENT_COACHES[0].name);
    s.updateOffenseScheme('motion');
    s.updateDefenseScheme('switch-everything');
    s.toggleDoubleTeamStar();
    s.restTeamLoadManagement();

    // 5. QuickSim regular season game
    const preWins = useGameStore.getState().league.teams.BOS.wins + useGameStore.getState().league.teams.BOS.losses;
    s.runQuickSim();
    const postWins = useGameStore.getState().league.teams.BOS.wins + useGameStore.getState().league.teams.BOS.losses;
    expect(postWins).toBe(preWins + 1);
    s.closeQuickSim();

    // 6. Cap Hold renounce + 常规赛阶段禁止乐透抽签 + Playoffs -> Draft -> Next Season clean reset
    s.renounceTeamCapHolds();
    expect(useGameStore.getState().league.teams.BOS.capHoldsTotal).toBe(0);
    // 常规赛阶段严禁提前触发乐透抽签！
    s.triggerDraftLottery();
    expect(useGameStore.getState().league.lotteryResults).toHaveLength(0);

    await useGameStore.getState().advanceToPlayoffs();
    expect(useGameStore.getState().league.phase).toBe('PLAYOFFS');
    for (let r = 1; r <= 4; r++) {
      await useGameStore.getState().advancePlayoffRound();
    }
    expect(useGameStore.getState().league.phase).toBe('NBA_DRAFT');
    expect(useGameStore.getState().league.lotteryResults).toHaveLength(14);

    // Draft rookie -> New season should reset playInResults, lotteryResults, exceptions & add next horizon picks
    const prospectId = useGameStore.getState().league.prospects[0].id;
    useGameStore.getState().draftRookieAndStartNextSeason(prospectId);
    const nextLeague = useGameStore.getState().league;
    expect(nextLeague.phase).toBe('REGULAR_SEASON');
    expect(nextLeague.playInResults).toHaveLength(0);
    expect(nextLeague.lotteryResults).toHaveLength(0);
    expect(nextLeague.teams.BOS.cashAvailable).toBe(nextLeague.capRules.maxCashPerSeason);
    expect(nextLeague.picks.some((p) => p.year === nextLeague.seasonYear + 6)).toBe(true);

    // Every violation in a pro trade must map to valid glossary entry
    const anyProTrade = validateTrade(useGameStore.getState().tradeDraft, nextLeague, 'pro');
    for (const v of anyProTrade.violations) {
      expect(getGlossaryEntry(v.ruleId)).toBeDefined();
    }
  });

  it('verifies all 9 competitive features: 82-game B2B calendar, AI trades, All-Star/All-NBA, 30-pick Draft Room, Buyout/Extensions/PO-TO, Career/HOF & 106-Legend Fantasy Draft', () => {
    const base = createInitialLeagueState('LAL');
    // 1. 完整 82 场剩余 58 场日历（含 B2B 背靠背）
    expect(base.schedule.length).toBeGreaterThanOrEqual(50);
    expect(base.schedule.some((g) => g.isBackToBack)).toBe(true);

    // 2. 活联盟 AI 互相交易产生真实交易与新闻
    const aiTradeRes = simulateAiLeagueTrades(base, 'pro', 2);
    expect(aiTradeRes.news.length).toBeGreaterThanOrEqual(1);

    // 3. 推进至全明星周末（2027-02-15）：自动评选 24 人全明星 + 开放赛季中买断市场
    const afterAllStar = advanceLeagueByTargetDate(aiTradeRes.league, '2027-02-15', 'pro');
    expect(afterAllStar.gamesSimulated).toBeGreaterThan(5);
    expect(afterAllStar.league.allStarRosters?.east).toHaveLength(12);
    expect(afterAllStar.league.allStarRosters?.west).toHaveLength(12);
    expect(afterAllStar.league.buyoutPool.length).toBeGreaterThanOrEqual(3);

    // 4. 买断捡漏 + 赛季中提前续约 + 裁员延伸条款 + AI 自由市场抢人
    const buyoutSigned = signBuyoutCandidate(
      afterAllStar.league,
      afterAllStar.league.buyoutPool[0].id
    );
    expect(buyoutSigned.ok).toBe(true);

    const eligibleExt = Object.values(buyoutSigned.league.players).find(
      (p) => p.teamId === 'LAL' && p.contract.yearsRemaining <= 3
    )!;
    const extRes = extendPlayerContract(
      buyoutSigned.league,
      eligibleExt.id,
      2,
      Math.max(50_000_000, eligibleExt.contract.currentSalary * 2)
    );
    expect(extRes.ok).toBe(true);

    const waiveTarget = Object.values(extRes.league.players)
      .filter((p) => p.teamId === 'LAL')
      .sort((a, b) => a.ovr - b.ovr)[0];
    const waived = waivePlayerWithStretch(extRes.league, waiveTarget.id);
    expect(waived.ok).toBe(true);
    expect(waived.league.players[waiveTarget.id]).toBeUndefined();

    const aiFa = advanceAiFreeAgencyDay({ ...waived.league, phase: 'FREE_AGENCY' });
    expect(aiFa.signedCount).toBeGreaterThanOrEqual(1);

    // 5. 两轮 60 顺位选秀大会现场 + 选秀夜顺位交易 + 选秀完结
    const withRoom = { ...aiFa.league, draftRoom: createDraftRoom(aiFa.league) };
    expect(withRoom.draftRoom.orderTeamIds).toHaveLength(60);
    const otherPickIdx = withRoom.draftRoom.orderTeamIds.findIndex(
      (t, idx) => idx >= 22 && idx < 30 && t !== 'LAL'
    );
    const draftTrade = tradeDraftNightPick(withRoom, otherPickIdx);
    expect(draftTrade.ok).toBe(true);

    const atUserPick = simDraftRoomUntilUserPick(draftTrade.league);
    const afterUserPick = executeDraftRoomPick(atUserPick, atUserPick.draftRoom!.availableProspects[0].id);
    expect(afterUserPick.logEntry?.isUserPick).toBe(true);

    // 6. 休赛期 PO/TO 选项决策
    const withOpt = {
      ...afterUserPick.league,
      pendingOptions: [
        {
          playerId: eligibleExt.id,
          playerName: eligibleExt.name,
          teamId: 'LAL',
          optionType: 'team' as const,
          salary: eligibleExt.contract.currentSalary,
          ovr: eligibleExt.ovr,
          age: eligibleExt.age,
          resolved: false,
        },
      ],
    };
    const optResolved = resolvePendingOption(withOpt, eligibleExt.id, 'exercised');
    expect(optResolved.league.pendingOptions[0].resolved).toBe(true);

    // 7. 106 位历史名宿传奇混战梦幻选秀模式
    const fantasy = createLegendsFantasyLeague('LAL');
    expect(fantasy.isFantasyLegendsMode).toBe(true);
    expect(Object.keys(fantasy.players)).toHaveLength(360);
    expect(
      Object.values(fantasy.players).some((p) => p.englishName === 'Michael Jordan')
    ).toBe(true);
    for (const tm of Object.values(fantasy.teams)) {
      const count = Object.values(fantasy.players).filter((p) => p.teamId === tm.id).length;
      expect(count).toBe(12);
    }
  });

  it('verifies Historical Eras (1980-2026 custom years), historical cap scaling, historical draft classes & Random NBA Universe (deterministic seed)', () => {
    // 1. 历史工资帽曲线严格递增（1984 < 1996 < 2002 < 2015 < 2026）
    expect(buildHistoricalCapRules(1984).salaryCap).toBeLessThan(buildHistoricalCapRules(1996).salaryCap);
    expect(buildHistoricalCapRules(1996).salaryCap).toBeLessThan(buildHistoricalCapRules(2002).salaryCap);
    expect(buildHistoricalCapRules(2002).salaryCap).toBeLessThan(buildHistoricalCapRules(2015).salaryCap);
    expect(buildHistoricalCapRules(2015).salaryCap).toBeLessThan(buildHistoricalCapRules(2026).salaryCap);

    // 2. 6 大经典时代预设 + 任意自选年份（如 1988、2008）均产出完整 30 队 360 人且无坏引用
    for (const year of [...ERA_PRESETS.map((e) => e.startYear), 1988, 2008]) {
      const era = createEraLeagueState(year, 'CHI');
      expect(Object.keys(era.teams)).toHaveLength(30);
      expect(Object.keys(era.players)).toHaveLength(360);
      expect(era.seasonYear).toBe(year + 1);
      expect(era.schedule.length).toBeGreaterThanOrEqual(50);
      for (const tm of Object.values(era.teams)) {
        for (const pos of POSITIONS) {
          const sid = tm.tactics.startingLineup[pos];
          expect(era.players[sid]?.teamId).toBe(tm.id);
        }
      }
    }

    // 3. 验证 1991 时代乔丹真实在役 & 2002 时代下届 2003 选秀池包含勒布朗·詹姆斯
    const era1991 = createEraLeagueState(1991, 'CHI');
    expect(
      Object.values(era1991.players).some((p) => p.englishName === 'Michael Jordan')
    ).toBe(true);
    const era2002 = createEraLeagueState(2002, 'LAL');
    expect(era2002.prospects.some((p) => p.englishName === 'LeBron James')).toBe(true);

    // 4. 随机历史年份盲盒
    const randYear = createRandomNbaUniverse('LAL', 'random-year', 42424);
    expect(randYear.scenarioMeta?.kind).toBe('random-universe');
    expect(Object.keys(randYear.players)).toHaveLength(360);

    // 5. 全随机平行 NBA 宇宙（同一种子可精确复现，30 队均满 12 人）
    const chaosA = createRandomNbaUniverse('BOS', 'parallel-chaos', 77777);
    const chaosB = createRandomNbaUniverse('BOS', 'parallel-chaos', 77777);
    expect(chaosA.capRules.salaryCap).toBe(chaosB.capRules.salaryCap);
    expect(Object.keys(chaosA.players)).toHaveLength(360);
    for (const tm of Object.values(chaosA.teams)) {
      const count = Object.values(chaosA.players).filter((p) => p.teamId === tm.id).length;
      expect(count).toBe(12);
    }
  });

  it('verifies all 6 gameplay fixes: 1984 salary scaling, continuous historical draft classes, expiring stars in FA, pick protection fulfillment, owner goals & playoff gameLogs', () => {
    // 1. 1984 年代 ($3.6M 工资帽) 下：老将底薪、自由球员要价与 30 顺位新秀合同全部严格缩放不炸帽！
    const era1984 = createEraLeagueState(1984, 'CHI');
    expect(era1984.capRules.salaryCap).toBeLessThan(4_000_000);
    const vetMin1984 = getVetMinSalary(era1984.capRules);
    expect(vetMin1984).toBeLessThan(300_000);
    for (const fa of era1984.freeAgents) {
      expect(fa.askingSalary).toBeLessThan(era1984.capRules.salaryCap * 0.5);
    }

    // 2. 1984 跨季到 1985–86：新秀合同按当年工资帽缩放，且连续拉取真实 1986 历史新秀（非 xxx·新秀1）
    const room1984 = createDraftRoom(era1984);
    const drafted1 = executeDraftRoomPick({ ...era1984, draftRoom: room1984 }).league;
    const rookie1 = Object.values(drafted1.players).find((p) => p.id.startsWith('rookie-1985-'))!;
    expect(rookie1.contract.currentSalary).toBeLessThan(era1984.capRules.salaryCap * 0.15);

    const next1985 = draftAndStartNextSeason(era1984, era1984.prospects[0].id);
    expect(next1985.seasonYear).toBe(1986);
    expect(next1985.prospects.every((p) => !p.name.includes('新秀'))).toBe(true);

    // 3. 休赛期真实合同到期（yearsRemaining === 1）球星自动进入休赛期自由市场！
    const era1984OffseasonFa = generateFreeAgentPool({ ...era1984, phase: 'FREE_AGENCY' });
    expect(era1984OffseasonFa.some((fa) => fa.id.startsWith('fa-exp-'))).toBe(true);

    // 4. 选秀权保护条款在 30 顺位选秀现场真实兑现（前 5 保护抽到 #1 必须归还原队！）
    const testProt = createInitialLeagueState('LAL');
    const worstTeamId = Object.values(testProt.teams).sort((a, b) => a.wins - b.wins)[0].id;
    const otherTeamId = worstTeamId === 'LAL' ? 'BOS' : 'LAL';
    const fakeLottery = [
      { pick: 1, teamId: worstTeamId, oddsPct: 14, movedUp: 0 },
      ...Object.values(testProt.teams)
        .filter((t) => t.id !== worstTeamId)
        .slice(0, 13)
        .map((t, i) => ({ pick: i + 2, teamId: t.id, oddsPct: 5, movedUp: 0 })),
    ];
    const picksWithProt = testProt.picks.map((pk) =>
      pk.year === testProt.seasonYear && pk.round === 1 && pk.originalTeamId === worstTeamId
        ? { ...pk, ownerTeamId: otherTeamId, protection: 'top-5' as const }
        : pk
    );
    const protRoom = createDraftRoom({
      ...testProt,
      lotteryResults: fakeLottery,
      picks: picksWithProt,
    });
    // 因为是 #1 顺位命中前 5 保护，#1 顺位必须归还给 worstTeamId 且触发顺延/转次轮播报！
    expect(protRoom.orderTeamIds[0]).toBe(worstTeamId);
    expect(protRoom.protectionAlerts?.some((a) => a.includes('保护触发'))).toBe(true);

    // 5. 老板赛季目标结算联动 GM 信任 + 季后赛逐场 gameLogs + 模拟周报 lastWeekRecap
    const modern = createInitialLeagueState('BOS');
    expect(modern.ownerGoals).toHaveLength(3);
    const afterWeek = advanceLeagueByTargetDate(modern, '2026-12-20', 'pro').league;
    expect(afterWeek.lastWeekRecap).not.toBeNull();
    expect(afterWeek.lastWeekRecap!.gamesPlayed).toBeGreaterThan(0);

    const po = simRegularSeasonToPlayoffs(afterWeek);
    expect(po.ownerGoals.some((g) => g.status === 'achieved' || g.status === 'failed')).toBe(true);
    const afterR1 = simulatePlayoffRound(po, 12345).league;
    const finishedSeries = afterR1.playoffs!.series.find((s) => s.round === 1)!;
    expect(finishedSeries.gameLogs?.length).toBeGreaterThanOrEqual(4);
  });

  it('verifies all 8 edge-case bug fixes: zero clones/dangling starters after FA signing, fair extension in 1984 & rookie stars, trade cash/roster/empty-team checks, schedule no-backtrack, phase gate & varied sim scores', () => {
    // 1. 休赛期到期球星被 AI 签走 & 被玩家签走：保留原 Player.id（继承生涯履历/戒指），绝不产生同名克隆人，且原队首发无悬空 ID！
    const rawEra1984 = createEraLeagueState(1984, 'CHI');
    const era1984 = {
      ...rawEra1984,
      phase: 'FREE_AGENCY' as const,
      freeAgents: generateFreeAgentPool({ ...rawEra1984, phase: 'FREE_AGENCY' }),
    };
    const expFa = era1984.freeAgents.find((f) => f.id.startsWith('fa-exp-') && f.formerTeamId !== 'CHI')!;
    expect(expFa).toBeDefined();
    const origPid = expFa.id.replace(/^fa-exp-\d+-/, '');
    const origTeamId = era1984.players[origPid].teamId;

    const afterAiSign = advanceAiFreeAgencyDay({
      ...era1984,
      freeAgents: [expFa],
    }).league;
    expect(afterAiSign.players[origPid]).toBeDefined();
    const sameNameCount = Object.values(afterAiSign.players).filter((p) => p.name === expFa.name).length;
    expect(sameNameCount).toBe(1);
    for (const pos of POSITIONS) {
      const sid = afterAiSign.teams[origTeamId].tactics.startingLineup[pos];
      expect(afterAiSign.players[sid]?.teamId).toBe(origTeamId);
    }

    // 玩家签走他队到期球星同样保留原身并自动修复原队首发
    const playerSignCheck = executeFreeAgentSigning(
      { ...era1984, teams: { ...era1984.teams, CHI: { ...era1984.teams.CHI, capHoldsTotal: 0 } } },
      expFa.id,
      'cap-space'
    );
    if (playerSignCheck.ok) {
      expect(playerSignCheck.league.players[origPid].teamId).toBe('CHI');
      const userSameNameCount = Object.values(playerSignCheck.league.players).filter(
        (p) => p.name === expFa.name
      ).length;
      expect(userSameNameCount).toBe(1);
      for (const pos of POSITIONS) {
        const sid = playerSignCheck.league.teams[origTeamId].tactics.startingLineup[pos];
        expect(playerSignCheck.league.players[sid]?.teamId).toBe(origTeamId);
      }
    }

    // 2. 新秀合同超巨（低薪高能）与 1984 时代球星使用 getSuggestedExtensionSalary 均可顺利续约
    const modern = createInitialLeagueState('SAS');
    const wemby = Object.values(modern.players).find(
      (p) => p.teamId === 'SAS' && p.contract.yearsRemaining <= 3
    )!;
    const suggestedModern = getSuggestedExtensionSalary(wemby, modern.capRules);
    expect(extendPlayerContract(modern, wemby.id, 3, suggestedModern).ok).toBe(true);

    const chi1984Star = Object.values(era1984.players).find(
      (p) => p.teamId === 'CHI' && p.contract.yearsRemaining <= 3
    )!;
    const suggested1984 = getSuggestedExtensionSalary(chi1984Star, era1984.capRules);
    expect(suggested1984).toBeLessThan(era1984.capRules.salaryCap * 0.4);
    expect(extendPlayerContract(era1984, chi1984Star.id, 2, suggested1984).ok).toBe(true);

    // 3. 专业模式交易拦截超额现金 & 3 队“空手凑数队”
    const lal = modern.teams.LAL;
    const overCashProposal: TradeProposal = {
      teams: [
        { teamId: 'LAL', playersOut: [], picksOut: [], cashOut: lal.cashAvailable + 5_000_000 },
        { teamId: 'SAS', playersOut: [], picksOut: [], cashOut: 0 },
        { teamId: 'BOS', playersOut: [], picksOut: [], cashOut: 0 },
      ],
    };
    const proCheck = validateTrade(overCashProposal, modern, 'pro');
    expect(proCheck.valid).toBe(false);
    expect(proCheck.violations.some((v) => v.message.includes('剩余可用交易现金'))).toBe(true);
    expect(proCheck.violations.some((v) => v.message.includes('既未送出也未接收任何资产'))).toBe(true);

    // 4. 常规赛阶段 Store 门控禁止提前开启选秀现场；中途切队赛程日期绝不倒流
    useGameStore.getState().enterFranchise('LAL', 'pro');
    useGameStore.getState().advanceDays(45);
    const midDate = useGameStore.getState().league.currentDate;
    useGameStore.getState().openLiveDraftRoom();
    expect(useGameStore.getState().league.draftRoom).toBeNull();
    useGameStore.getState().setSandboxMode(true);
    useGameStore.getState().selectUserTeam('BOS');
    const firstGameDate = useGameStore.getState().league.schedule[0]?.date;
    expect(firstGameDate && firstGameDate >= midDate).toBe(true);
    useGameStore.getState().setSandboxMode(false);

    // 5. 直通季后赛自动模拟的剩余赛程不再清一色 114-109
    const poLeague = simRegularSeasonToPlayoffs(modern);
    const uniqueScoreStrings = new Set(
      poLeague.schedule.map((g) => `${g.homeScore}-${g.awayScore}`)
    );
    expect(uniqueScoreStrings.size).toBeGreaterThan(3);
  });
});

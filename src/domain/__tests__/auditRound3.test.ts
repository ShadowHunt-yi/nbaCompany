import { describe, expect, it } from 'vitest';
import {
  executeTrade,
  getTeamPayroll,
  validateTrade,
  type TradeProposal,
} from '@/domain';
import { createInitialLeagueState } from '@/data/initialLeague';
import { createEraLeagueState } from '@/engine/eraGenerator';
import {
  evaluateFreeAgentSigning,
  executeFreeAgentSigning,
  generateFreeAgentPool,
} from '@/engine/freeAgency';
import {
  advanceAiFreeAgencyDay,
  advanceLeagueByTargetDate,
  buildOffseasonOptions,
  selectAllNbaTeams,
} from '@/engine/livingLeague';
import {
  createDraftRoomWithPicks,
  executeDraftRoomPick,
  tradeDraftNightPick,
} from '@/engine/draftRoom';
import {
  draftAndStartNextSeason,
  simRegularSeasonToPlayoffs,
} from '@/engine/seasonLifecycle';
import { useGameStore } from '@/store/useGameStore';

describe('Third Audit 12-Item P0/P1/P2 Regression Suite', () => {
  it('P0-1: blocks regular-season active star poaching, prevents 1984 modern time-travel & eliminates multi-season FA clones', () => {
    const modern = createInitialLeagueState('LAL');
    // 1. 常规赛阶段自由市场不包含任何其他球队现役合同年球星（sourcePlayerId 为空）
    expect(modern.phase).toBe('REGULAR_SEASON');
    expect(modern.freeAgents.some((fa) => Boolean(fa.sourcePlayerId))).toBe(false);

    // 2. 即使旧存档强行塞入他队现役合同年球员，evaluateFreeAgentSigning 仍在常规赛拦截挖角
    const bosStar = Object.values(modern.players).find((p) => p.teamId === 'BOS')!;
    const spoofedFa = {
      id: `fa-exp-2027-${bosStar.id}`,
      sourcePlayerId: bosStar.id,
      name: bosStar.name,
      englishName: bosStar.englishName,
      position: bosStar.position,
      age: bosStar.age,
      ovr: bosStar.ovr,
      pot: bosStar.pot,
      archetype: bosStar.archetype,
      askingSalary: 3_300_000,
      yearsDesired: 1,
      isRFA: false,
      ratings: bosStar.ratings,
      traitIds: [],
    };
    const poachRes = evaluateFreeAgentSigning(modern, spoofedFa, 'vet-min');
    expect(poachRes.ok).toBe(false);
    expect(poachRes.reason).toContain('常规赛');

    // 3. 常规赛期间禁止 AI 自由市场竞价签人
    const aiFaReg = advanceAiFreeAgencyDay(modern);
    expect(aiFaReg.signedCount).toBe(0);

    // 4. 1984 历史模式绝不穿越出现 2026 现代球员（如 Clint Capela / Miles Bridges / Nicolas Batum）
    const era1984 = createEraLeagueState(1984, 'CHI');
    const modernNames = ['Clint Capela', 'Miles Bridges', 'Nicolas Batum', 'Malik Beasley'];
    for (const mn of modernNames) {
      expect(era1984.freeAgents.some((f) => f.englishName === mn)).toBe(false);
    }

    // 5. 跨季签约同一模板老将后，新赛季自由市场绝不再次克隆出同名球员
    const batum = modern.freeAgents.find((f) => f.englishName === 'Nicolas Batum');
    expect(batum).toBeDefined();
    const signed = executeFreeAgentSigning(modern, batum!.id, 'vet-min');
    expect(signed.ok).toBe(true);
    const nextSeasonPool = generateFreeAgentPool({
      ...signed.league,
      seasonYear: signed.league.seasonYear + 1,
      phase: 'FREE_AGENCY',
    });
    expect(nextSeasonPool.some((f) => f.englishName === 'Nicolas Batum')).toBe(false);
  });

  it('P0-2: avoids salary double-counting when re-signing own expiring star in Free Agency', () => {
    const base = createInitialLeagueState('LAL');
    const star = Object.values(base.players)
      .filter((p) => p.teamId === 'LAL')
      .sort((a, b) => b.contract.currentSalary - a.contract.currentSalary)[0];
    // 设定 LAL 触发第一土豪线硬帽，当前薪资距第一土豪线仅剩 $5M；若重复计算 star 旧合同将直接爆线！
    const currentPayroll = getTeamPayroll('LAL', base);
    const customFirstApron = currentPayroll + 5_000_000;
    const ask = star.contract.currentSalary + 3_000_000; // 净增量仅 +$3M < $5M 空间，完全合法！

    const league = {
      ...base,
      phase: 'FREE_AGENCY' as const,
      capRules: {
        ...base.capRules,
        firstApron: customFirstApron,
        secondApron: customFirstApron + 12_000_000,
      },
      teams: {
        ...base.teams,
        LAL: {
          ...base.teams.LAL,
          hardCappedAtFirstApron: true,
        },
      },
    };
    const ownFa = {
      id: `fa-exp-2027-${star.id}`,
      sourcePlayerId: star.id,
      name: star.name,
      englishName: star.englishName,
      position: star.position,
      age: star.age,
      ovr: star.ovr,
      pot: star.pot,
      archetype: star.archetype,
      askingSalary: ask,
      yearsDesired: 4,
      isRFA: false,
      formerTeamId: 'LAL',
      ratings: star.ratings,
      traitIds: [],
    };
    const check = evaluateFreeAgentSigning(league, ownFa, 'bird-rights');
    expect(check.ok).toBe(true);
  });

  it('P0-3: locks selectUserTeam unless explicit sandboxMode is enabled', () => {
    const store = useGameStore.getState();
    store.enterFranchise('LAL', 'pro');
    useGameStore.getState().setSandboxMode(false);

    // 标准王朝下尝试切换至 DEN 必须被拦截
    useGameStore.getState().selectUserTeam('DEN');
    expect(useGameStore.getState().league.userTeamId).toBe('LAL');
    expect(useGameStore.getState().lastNotice).toContain('标准王朝');

    // 显式开启沙盒模式后允许切换，测试完恢复关闭
    useGameStore.getState().setSandboxMode(true);
    useGameStore.getState().selectUserTeam('DEN');
    expect(useGameStore.getState().league.userTeamId).toBe('DEN');
    useGameStore.getState().setSandboxMode(false);
  });

  it('P0-4: bidirectionally syncs league.picks & draftRoom.orderTeamIds to prevent double-selling a pick', () => {
    // 选用 2027 年首轮在手的 BOS 测试选秀夜与交易机的双向选秀权同步
    const base = createInitialLeagueState('BOS');
    const offseason = { ...base, phase: 'NBA_DRAFT' as const };
    const { draftRoom, nextPicks } = createDraftRoomWithPicks(offseason);
    const withRoom = { ...offseason, draftRoom, picks: nextPicks };

    // 1. 找到 BOS 当年首轮签在 draftRoom 中的槽位，并在交易机中把它交易给 LAL -> draftRoom 必须同步更新为 LAL！
    const bosR1Slot = draftRoom.orderTeamIds.findIndex((tid, idx) => idx < 30 && tid === 'BOS');
    expect(bosR1Slot).toBeGreaterThanOrEqual(0);
    const bosR1PickId = draftRoom.orderPickIds![bosR1Slot];
    const bosR1Pick = nextPicks.find((pk) => pk.id === bosR1PickId)!;
    expect(bosR1Pick.ownerTeamId).toBe('BOS');

    const afterTrade = executeTrade(
      {
        teams: [
          { teamId: 'BOS', playersOut: [], picksOut: [bosR1Pick], cashOut: 0 },
          { teamId: 'LAL', playersOut: [], picksOut: [], cashOut: 0 },
        ],
      },
      withRoom,
      'simple'
    );
    expect(afterTrade.draftRoom!.orderTeamIds[bosR1Slot]).toBe('LAL');

    // 2. 反向验证：在选秀夜通过 tradeDraftNightPick 合理向上跳签时，league.picks 归属同步易主，交易机中无法再次出售！
    const targetSlot = draftRoom.orderTeamIds.findIndex(
      (tid, idx) => idx >= Math.max(0, bosR1Slot - 4) && idx < bosR1Slot && tid !== 'BOS'
    );
    expect(targetSlot).toBeGreaterThanOrEqual(0);
    const targetOrigOwner = draftRoom.orderTeamIds[targetSlot];
    const targetPickId = draftRoom.orderPickIds![targetSlot];
    const nightRes = tradeDraftNightPick(withRoom, targetSlot);
    expect(nightRes.ok).toBe(true);
    const updatedUserOldPick = nightRes.league.picks.find((pk) => pk.id === bosR1PickId)!;
    const updatedTargetPick = nightRes.league.picks.find((pk) => pk.id === targetPickId)!;
    expect(updatedUserOldPick.ownerTeamId).toBe(targetOrigOwner);
    expect(updatedTargetPick.ownerTeamId).toBe('BOS');

    // 3. 已完成选秀的顺位对应当年签从 league.picks 消费移除，无法“选完人后再卖一次”
    const firstPickId = withRoom.draftRoom.orderPickIds![0];
    const afterPick1 = executeDraftRoomPick(withRoom).league;
    expect(afterPick1.picks.some((pk) => pk.id === firstPickId)).toBe(false);
  });

  it('P0-5: leaves zero upcoming regular-season games upon entering PLAYOFFS and blocks launchSimCast/runQuickSim outside REGULAR_SEASON', () => {
    const base = createInitialLeagueState('LAL');
    const playoffsState = simRegularSeasonToPlayoffs(base);
    expect(playoffsState.phase).toBe('PLAYOFFS');
    expect(playoffsState.schedule.filter((g) => g.status === 'upcoming')).toHaveLength(0);

    // 季后赛阶段调用 runQuickSim / launchSimCast 必须被拦截
    useGameStore.setState({ league: playoffsState, activeSimCastGameId: null, quickSimResult: null });
    useGameStore.getState().launchSimCast();
    expect(useGameStore.getState().activeSimCastGameId).toBeNull();
    useGameStore.getState().runQuickSim();
    expect(useGameStore.getState().quickSimResult).toBeNull();
  });

  it('P1-6: trade engine blocks <2/duplicate teams, enforces 8-18 roster in simple mode, blocks cap-space+TPE double-dip & stops 0.85x discounting superstar upgrades', () => {
    const base = createInitialLeagueState('LAL');
    const lalPlayers = Object.values(base.players).filter((p) => p.teamId === 'LAL');
    const phiPlayers = Object.values(base.players).filter((p) => p.teamId === 'PHI' && !p.contract.noTradeClause);

    // 1. 单队或重复队 ID 拦截
    const singleTeam = validateTrade(
      { teams: [{ teamId: 'LAL', playersOut: [lalPlayers[0].id], picksOut: [], cashOut: 0 }] },
      base,
      'simple'
    );
    expect(singleTeam.valid).toBe(false);

    const dupTeam = validateTrade(
      {
        teams: [
          { teamId: 'LAL', playersOut: [lalPlayers[0].id], picksOut: [], cashOut: 0 },
          { teamId: 'LAL', playersOut: [], picksOut: [], cashOut: 0 },
        ],
      },
      base,
      'simple'
    );
    expect(dupTeam.valid).toBe(false);

    // 2. 简易模式同样强制校验 8-18 人大名单边界（送走 5 人使 12 人阵容跌破 8 人必须被阻断！）
    const stripToSeven = validateTrade(
      {
        teams: [
          {
            teamId: 'LAL',
            playersOut: lalPlayers.slice(0, 5).map((p) => p.id),
            picksOut: [],
            cashOut: 0,
          },
          { teamId: 'PHI', playersOut: [], picksOut: [], cashOut: 0 },
        ],
      },
      base,
      'simple'
    );
    expect(stripToSeven.valid).toBe(false);
    expect(stripToSeven.violations.some((v) => v.message.includes('8 人'))).toBe(true);

    // 3. 禁止「跌破工资帽拿到裸空间 + 同时白嫖 TPE」双吃
    const lalTop = [...lalPlayers].sort((a, b) => b.contract.currentSalary - a.contract.currentSalary)[0];
    const bknMin = Object.values(base.players)
      .filter((p) => p.teamId === 'BKN')
      .sort((a, b) => a.contract.currentSalary - b.contract.currentSalary)[0];
    const dumpUnderCap: TradeProposal = {
      teams: [
        { teamId: 'LAL', playersOut: [lalTop.id], picksOut: [], cashOut: 0 },
        { teamId: 'BKN', playersOut: [bknMin.id], picksOut: [], cashOut: 0 },
      ],
    };
    const dumpCheck = validateTrade(dumpUnderCap, base, 'pro');
    const lalSum = dumpCheck.teamSummaries.find((s) => s.teamId === 'LAL')!;
    if (lalSum.postTradeTier === 'under-cap') {
      expect(lalSum.tpeCreated).toBe(0);
    }

    // 4. 位置冗余 0.85 折不得误杀「97 OVR 超巨升级 84 OVR 同位置主力」
    const luka = base.players['luka-doncic']; // 97 OVR PG
    const targetTeamWith84Pg = Object.values(base.teams).find((t) => {
      if (t.id === 'LAL') return false;
      const pgs = Object.values(base.players).filter((p) => p.teamId === t.id && p.position === 'PG');
      return pgs.some((p) => p.ovr >= 84 && p.ovr <= 89);
    });
    if (luka && targetTeamWith84Pg) {
      const oppStar = Object.values(base.players)
        .filter((p) => p.teamId === targetTeamWith84Pg.id && !p.contract.noTradeClause)
        .sort((a, b) => b.ovr - a.ovr)[0];
      const checkUpgrade = validateTrade(
        {
          teams: [
            { teamId: 'LAL', playersOut: [luka.id], picksOut: [], cashOut: 0 },
            { teamId: targetTeamWith84Pg.id, playersOut: [oppStar.id], picksOut: [], cashOut: 0 },
          ],
        },
        base,
        'pro'
      );
      const oppSummary = checkUpgrade.teamSummaries.find((s) => s.teamId === targetTeamWith84Pg.id)!;
      expect(oppSummary.aiFeedback).not.toContain('85 折');
    }
    expect(phiPlayers.length).toBeGreaterThan(0);
  });

  it('P1-7: weekly advance recovers rest-day fatigue & progresses mentorships', () => {
    const base = createInitialLeagueState('LAL');
    const lalRoster = Object.values(base.players).filter((p) => p.teamId === 'LAL');
    const mentor = lalRoster.find((p) => p.age >= 26 && p.traits.length > 0)!;
    const mentee = lalRoster.find((p) => p.id !== mentor.id && p.age < mentor.age)!;

    // 预设一个高疲劳主力（80%）与一条老将导师记录，推进 14 天后检验：
    // 1) 导师进度推进 > 0；2) 休整日恢复生效，非出战球员疲劳不会锁死 80%
    const tiredPlayers = { ...base.players };
    for (const p of lalRoster) {
      tiredPlayers[p.id] = { ...p, fatigue: 80 };
    }
    const withMent = {
      ...base,
      players: tiredPlayers,
      teams: {
        ...base.teams,
        LAL: {
          ...base.teams.LAL,
          mentorships: [
            {
              id: 'ment-weekly-test',
              mentorId: mentor.id,
              menteeId: mentee.id,
              targetBadgeId: mentor.traits[0].id,
              progress: 10,
            },
          ],
        },
      },
    };
    const res = advanceLeagueByTargetDate(withMent, '2026-12-22', 'pro');
    expect(res.gamesSimulated).toBeGreaterThanOrEqual(2);
    expect(res.league.teams.LAL.mentorships[0].progress).toBeGreaterThan(10);
    // 经过休整日自然恢复，全队平均疲劳应低于 80%（不再一路飙到 95% 锁死）
    const avgFatigue =
      Object.values(res.league.players)
        .filter((p) => p.teamId === 'LAL')
        .reduce((s, p) => s + p.fatigue, 0) / lalRoster.length;
    expect(avgFatigue).toBeLessThan(72);
  });

  it('P1-9 & P1-10: Draft Room enforces 18-man cap & auto-drafts even when skipped; no fake PO on guaranteed stars; All-NBA min GP & true Sixth Man', () => {
    const base = createInitialLeagueState('LAL');

    // 1. 选秀室 18 人名单上限保护
    const fillerPlayers = { ...base.players };
    const templateP = Object.values(base.players).find((p) => p.teamId === 'LAL')!;
    let lalCount = Object.values(fillerPlayers).filter((p) => p.teamId === 'LAL').length;
    for (let k = 0; lalCount < 18; k++, lalCount++) {
      fillerPlayers[`filler-${k}`] = {
        ...templateP,
        id: `filler-${k}`,
        name: `边缘替补 ${k}`,
        ovr: 65,
        pot: 65,
      };
    }
    const fullLalLeague = { ...base, players: fillerPlayers };
    const { draftRoom } = createDraftRoomWithPicks(fullLalLeague);
    const forcedRoom = { ...draftRoom, orderTeamIds: ['LAL', ...draftRoom.orderTeamIds.slice(1)] };
    const afterDraft = executeDraftRoomPick({ ...fullLalLeague, draftRoom: forcedRoom }).league;
    const lalPostCount = Object.values(afterDraft.players).filter((p) => p.teamId === 'LAL').length;
    expect(lalPostCount).toBe(18);

    // 2. 跳过 Draft Room（draftRoom === null）直接进入下赛季，仍自动完成 60 顺位选秀，绝不蒸发整届新秀！
    const skippedDraftNext = draftAndStartNextSeason({ ...base, draftRoom: null });
    const rookiesAdded = Object.values(skippedDraftNext.players).filter((p) =>
      p.id.startsWith(`rookie-${base.seasonYear}-`)
    );
    expect(rookiesAdded.length).toBeGreaterThanOrEqual(40);

    // 3. 不再给全保障多年大合同球星伪造假球员选项（PO）
    const guaranteedOnlyPlayers = { ...base.players };
    for (const [pid, p] of Object.entries(guaranteedOnlyPlayers)) {
      if (p.teamId === 'LAL') {
        guaranteedOnlyPlayers[pid] = {
          ...p,
          contract: { ...p.contract, teamOption: false, playerOption: false, yearsRemaining: 3 },
        };
      }
    }
    expect(buildOffseasonOptions({ ...base, players: guaranteedOnlyPlayers })).toHaveLength(0);

    // 4. All-NBA 最低出场数门槛：gp=0 的 99 OVR 赛季报销球星不可入选一阵/二阵/三阵
    const atPlayoffs = simRegularSeasonToPlayoffs(base);
    const zeroGpStarId = Object.keys(atPlayoffs.players)[0];
    const withZeroGp = {
      ...atPlayoffs,
      players: {
        ...atPlayoffs.players,
        [zeroGpStarId]: {
          ...atPlayoffs.players[zeroGpStarId],
          ovr: 99,
          stats: { ...atPlayoffs.players[zeroGpStarId].stats, gp: 0, ppg: 40 },
        },
      },
    };
    const { allNba } = selectAllNbaTeams(withZeroGp);
    const allNbaIds = [
      ...allNba.firstTeam,
      ...allNba.secondTeam,
      ...allNba.thirdTeam,
    ].map((x) => x.playerId);
    expect(allNbaIds).not.toContain(zeroGpStarId);

    // 5. 最佳第六人绝不包含任何球队的 startingLineup 现役首发球员！
    const starterSet = new Set<string>();
    for (const t of Object.values(atPlayoffs.teams)) {
      for (const sid of Object.values(t.tactics.startingLineup)) {
        if (sid) starterSet.add(sid);
      }
    }
    expect(starterSet.has(atPlayoffs.latestAwards!.sixthMan.playerId)).toBe(false);
  });
});

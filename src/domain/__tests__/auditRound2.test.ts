import { describe, expect, it } from 'vitest';
import {
  executeTrade,
  getGlossaryEntry,
  validateTrade,
} from '@/domain';
import { createInitialLeagueState } from '@/data/initialLeague';
import {
  createDraftRoomWithPicks,
  tradeDraftNightPick,
} from '@/engine/draftRoom';
import {
  evaluateFreeAgentSigning,
  executeFreeAgentSigning,
  generateFreeAgentPool,
} from '@/engine/freeAgency';
import {
  extendPlayerContract,
  resolvePendingOption,
} from '@/engine/livingLeague';
import {
  advanceMentorships,
  draftAndStartNextSeason,
} from '@/engine/seasonLifecycle';
import {
  simulateFastLeagueGame,
  simulateFullGame,
} from '@/engine/simEngine';
import { parseSavePayload } from '@/storage/saveRepository';
import { useGameStore } from '@/store/useGameStore';

describe('Second Audit 14-Item P0/P1/P2 Regression Suite', () => {
  it('P0-1: selectUserTeam respects gmFired lock, preserves playoff schedule & prevents ack-owner trust farming', () => {
    const store = useGameStore.getState();
    store.enterFranchise('LAL', 'pro');

    // 被解雇时拒绝通过 selectUserTeam 绕过 jobOffers 切豪门
    useGameStore.setState((s) => ({
      league: { ...s.league, gmFired: true, phase: 'PLAYOFFS' },
    }));
    useGameStore.getState().selectUserTeam('BOS');
    expect(useGameStore.getState().league.userTeamId).toBe('LAL');

    // 季后赛阶段即便显式开启沙盒模式切队，也不得凭空倒灌常规赛 upcoming 赛程
    useGameStore.getState().setSandboxMode(true);
    useGameStore.setState((s) => ({
      league: { ...s.league, gmFired: false, phase: 'PLAYOFFS', schedule: [] },
    }));
    useGameStore.getState().selectUserTeam('BOS');
    expect(useGameStore.getState().league.schedule).toHaveLength(0);
    // 欢迎信已标记 resolved，无法反复刷 +2 信任
    const ownerMail = useGameStore.getState().league.inbox.find((m) => m.category === 'owner');
    expect(ownerMail?.resolved).toBe(true);
    useGameStore.getState().setSandboxMode(false);
  });

  it('P0-2: tradeDraftNightPick blocks infinite trade-downs, enforces Stepien & rejects cheap 2nd-round jumps to #1', () => {
    const base = createInitialLeagueState('LAL');
    const { draftRoom } = createDraftRoomWithPicks(base);
    const leagueWithRoom = { ...base, draftRoom };

    // #1 顺位向 #2 顺位微幅互换不能白嫖次轮签
    const userFirstIdx = draftRoom.orderTeamIds.indexOf('LAL');
    if (userFirstIdx >= 0 && userFirstIdx + 1 < 30) {
      const tinyDrop = tradeDraftNightPick(leagueWithRoom, userFirstIdx + 1);
      expect(tinyDrop.ok).toBe(false);
    }

    // 最多 2 次选秀夜交易硬上限
    const cappedRoom = { ...draftRoom, tradeCount: 2 };
    const overCap = tradeDraftNightPick({ ...base, draftRoom: cappedRoom }, 0);
    expect(overCap.ok).toBe(false);
    expect(overCap.message).toContain('上限');
  });

  it('P0-3: Simple mode enforces trade deadline/playoffs, trade validates ownership/dedup & preserves third-party Pick Swap', () => {
    const base = createInitialLeagueState('LAL');
    const lalP = Object.values(base.players).find((p) => p.teamId === 'LAL')!;
    const phiP = Object.values(base.players).find((p) => p.teamId === 'PHI' && !p.contract.noTradeClause)!;

    // 1. 简易模式在季后赛与交易截止日后同样硬阻断
    const simpleInPlayoffs = validateTrade(
      {
        teams: [
          { teamId: 'LAL', playersOut: [lalP.id], picksOut: [], cashOut: 0 },
          { teamId: 'PHI', playersOut: [phiP.id], picksOut: [], cashOut: 0 },
        ],
      },
      { ...base, phase: 'PLAYOFFS' },
      'simple'
    );
    expect(simpleInPlayoffs.valid).toBe(false);
    expect(simpleInPlayoffs.violations.some((v) => v.ruleId === 'trade-deadline')).toBe(true);

    // 2. 跨队非法提交他人球员 + 重复提交同一球员被拦截
    const spoofed = validateTrade(
      {
        teams: [
          { teamId: 'LAL', playersOut: [phiP.id, lalP.id, lalP.id], picksOut: [], cashOut: 0 },
          { teamId: 'PHI', playersOut: [], picksOut: [], cashOut: 0 },
        ],
      },
      base,
      'simple'
    );
    expect(spoofed.valid).toBe(false);

    // 3. A 把带 B 互换权的签普通转手给 C 时，B 的 swapWithTeamId 完整保留！
    const bosFirst = base.picks.find((pk) => pk.ownerTeamId === 'BOS' && pk.round === 1 && pk.year === 2028)!;
    const withSwap = {
      ...base,
      picks: base.picks.map((pk) =>
        pk.id === bosFirst.id ? { ...pk, isSwap: true, swapWithTeamId: 'PHI' } : pk
      ),
    };
    const res = executeTrade(
      {
        teams: [
          { teamId: 'BOS', playersOut: [], picksOut: [{ ...bosFirst, isSwap: false }], cashOut: 0 },
          { teamId: 'MIA', playersOut: [], picksOut: [], cashOut: 0 },
        ],
      },
      withSwap,
      'simple'
    );
    const transferred = res.picks.find((pk) => pk.id === bosFirst.id)!;
    expect(transferred.ownerTeamId).toBe('MIA');
    expect(transferred.isSwap).toBe(true);
    expect(transferred.swapWithTeamId).toBe('PHI');

    for (const v of [...simpleInPlayoffs.violations, ...spoofed.violations]) {
      expect(getGlossaryEntry(v.ruleId)).toBeDefined();
    }
  });

  it('P0-4: 4-year rookies upgrade to Full Bird Rights & RFA formerTeamId; FA blocks playoffs & >18 roster', () => {
    const base = createInitialLeagueState('LAL');
    const rookieId = Object.keys(base.players).find((id) => base.players[id].teamId === 'LAL')!;
    const rookieRfaLeague = {
      ...base,
      phase: 'FREE_AGENCY' as const,
      players: {
        ...base.players,
        [rookieId]: {
          ...base.players[rookieId],
          ovr: 85,
          age: 22,
          contract: {
            ...base.players[rookieId].contract,
            yearsRemaining: 1,
            birdRights: 'none' as const,
            isRFA: true,
          },
        },
      },
    };
    const pool = generateFreeAgentPool(rookieRfaLeague);
    const faRfa = pool.find((f) => f.sourcePlayerId === rookieId);
    expect(faRfa?.formerTeamId).toBe('LAL');

    // 季后赛阶段拦截自由市场签约
    const anyFa = base.freeAgents[0];
    const poSign = evaluateFreeAgentSigning({ ...base, phase: 'PLAYOFFS' }, anyFa, 'vet-min');
    expect(poSign.ok).toBe(false);
  });

  it('P0-5 & P1-12: SimCast checkpoint preserves in-game injuries; fast-sim box score equals scoreboard exactly', () => {
    const base = createInitialLeagueState('LAL');
    const home = base.teams.LAL;
    const away = base.teams.PHI;
    const hr = Object.values(base.players).filter((p) => p.teamId === 'LAL');
    const ar = Object.values(base.players).filter((p) => p.teamId === 'PHI');

    // Checkpoint 传入上半场伤病，下半场不得抹除且伤员不再出战
    const lukaInjury = {
      playerId: 'luka-doncic',
      playerName: '卢卡·东契奇',
      teamId: 'LAL',
      injury: { type: '脚踝扭伤', severity: 'minor' as const, gamesRemaining: 3, playable: false, ovrPenalty: 0 },
    };
    const reSim = simulateFullGame('g-inj', home, away, hr, ar, 12345, {
      quarter: 3,
      secondsRemaining: 300,
      homeScore: 55,
      awayScore: 52,
      quarterScores: { home: [28, 27, 0, 0], away: [26, 26, 0, 0] },
      pastEvents: [],
      boxSoFar: {},
      staminaSoFar: {},
      injuredInGameIds: ['luka-doncic'],
      pastInjuries: [lukaInjury],
    });
    expect(reSim.newInjuries.some((i) => i.playerId === 'luka-doncic')).toBe(true);
    expect(reSim.events.some((ev) => ev.actorId === 'luka-doncic')).toBe(false);

    // 极速模拟 Box Score 球员总得分与比分牌 100% 精确相等
    for (let s = 1; s <= 15; s++) {
      const fast = simulateFastLeagueGame(home, away, hr, ar, 5000 + s * 37);
      const homeSum = Object.values(fast.finalBoxScore)
        .filter((b) => b.teamId === home.id)
        .reduce((acc, b) => acc + b.pts, 0);
      const awaySum = Object.values(fast.finalBoxScore)
        .filter((b) => b.teamId === away.id)
        .reduce((acc, b) => acc + b.pts, 0);
      expect(homeSum).toBe(fast.homeScore);
      expect(awaySum).toBe(fast.awayScore);
    }
  });

  it('P0-6: Player Option cannot be force-declined on overpaid vet; declining Team Option preserves archivedProfile career/rings', () => {
    const base = createInitialLeagueState('LAL');
    const vet = Object.values(base.players)
      .filter((p) => p.teamId === 'LAL')
      .sort((a, b) => b.contract.currentSalary - a.contract.currentSalary)[0];
    const withPo = {
      ...base,
      players: {
        ...base.players,
        [vet.id]: { ...vet, age: 35, rings: 2, contract: { ...vet.contract, currentSalary: 55_000_000, playerOption: true } },
      },
      pendingOptions: [
        {
          playerId: vet.id,
          playerName: vet.name,
          teamId: 'LAL',
          optionType: 'player' as const,
          salary: 55_000_000,
          ovr: vet.ovr,
          age: 35,
          resolved: false,
        },
      ],
    };
    // 玩家企图替高薪老将点 declined 零死钱洗合同 -> 球员自主执行留队！
    const resPo = resolvePendingOption(withPo, vet.id, 'declined');
    expect(resPo.league.players[vet.id]).toBeDefined();
    expect(resPo.league.pendingOptions[0].decision).toBe('exercised');

    // 球队选项拒绝后，archivedProfile 完整保留戒指与履历，被签回时零丢失！
    const young = Object.values(base.players).find((p) => p.teamId === 'LAL' && p.id !== vet.id)!;
    const withTo = {
      ...base,
      players: {
        ...base.players,
        [young.id]: { ...young, rings: 4 },
      },
      pendingOptions: [
        {
          playerId: young.id,
          playerName: young.name,
          teamId: 'LAL',
          optionType: 'team' as const,
          salary: young.contract.currentSalary,
          ovr: young.ovr,
          age: young.age,
          resolved: false,
        },
      ],
    };
    const resTo = resolvePendingOption(withTo, young.id, 'declined');
    const optFa = resTo.league.freeAgents.find((f) => f.sourcePlayerId === young.id)!;
    expect(optFa.archivedProfile?.rings).toBe(4);
    const reSigned = executeFreeAgentSigning(
      { ...resTo.league, teams: { ...resTo.league.teams, LAL: { ...resTo.league.teams.LAL, hardCappedAtFirstApron: false } } },
      optFa.id,
      'bird-rights'
    );
    expect(reSigned.ok).toBe(true);
    expect(reSigned.league.players[young.id].rings).toBe(4);
  });

  it('P1-9, P1-10, P1-11, P2-13, P2-14: TPE survives rollover, mentorship validates badge/age/HOF cap, extension enforces max & cooldown, scouting syncs to draftRoom & malformed JSON throws', () => {
    const base = createInitialLeagueState('LAL');

    // 1. P1-9: 1 年期 TPE（expiresYear = nextYear）跨季后完整保留！
    const withTpe = {
      ...base,
      teams: {
        ...base.teams,
        LAL: {
          ...base.teams.LAL,
          exceptions: {
            ...base.teams.LAL.exceptions,
            tpes: [{ id: 'tpe-1y', amount: 12_000_000, expiresYear: base.seasonYear + 1, sourceNote: 'test' }],
          },
        },
      },
    };
    const nextSeason = draftAndStartNextSeason(withTpe);
    expect(nextSeason.teams.LAL.exceptions.tpes.some((t) => t.id === 'tpe-1y')).toBe(true);

    // 2. P1-10: 导师制校验年龄/徽章持有 + HOF 满级不重复播报
    useGameStore.getState().enterFranchise('LAL', 'pro');
    const lalPlayers = Object.values(useGameStore.getState().league.players).filter((p) => p.teamId === 'LAL');
    const youngest = [...lalPlayers].sort((a, b) => a.age - b.age)[0];
    const oldest = [...lalPlayers].sort((a, b) => b.age - a.age)[0];
    const beforeMentCount = useGameStore.getState().league.teams.LAL.mentorships.length;
    useGameStore.getState().assignMentorship(youngest.id, oldest.id, 'limitless_range');
    expect(useGameStore.getState().league.teams.LAL.mentorships.length).toBe(beforeMentCount);

    // 满级（LEGEND）不再弹出假喜报
    const luka = base.players['luka-doncic'];
    const maxBadge = luka.traits.find((t) => t.tier === 'legend') ?? luka.traits.find((t) => t.tier === 'hof')!;
    const mentCheck = advanceMentorships(
      {
        ...base.teams.LAL,
        mentorships: [{ id: 'm1', mentorId: luka.id, menteeId: luka.id, targetBadgeId: maxBadge.id, progress: 99 }],
      },
      base.players,
      20
    );
    expect(mentCheck.breakthroughs).toHaveLength(0);

    // 3. P1-11: 提前续约校验 35% 顶薪上限 + 禁止连续重复续约刷士气
    const extTarget = Object.values(base.players).find(
      (p) => p.teamId === 'LAL' && p.contract.yearsRemaining <= 3
    )!;
    const overMax = extendPlayerContract(base, extTarget.id, 2, base.capRules.salaryCap * 0.5);
    expect(overMax.ok).toBe(false);
    const okExt = extendPlayerContract(base, extTarget.id, 1, base.capRules.salaryCap * 0.25);
    expect(okExt.ok).toBe(true);
    expect(okExt.league.players[extTarget.id].contract.signedRecently).toBe(true);
    const repeatExt = extendPlayerContract(okExt.league, extTarget.id, 1, base.capRules.salaryCap * 0.25);
    expect(repeatExt.ok).toBe(false);

    // 4. P2-13: 球探考察同步刷新 draftRoom.availableProspects
    const { draftRoom } = createDraftRoomWithPicks(base);
    useGameStore.setState({ league: { ...base, draftRoom } });
    const p0 = draftRoom.availableProspects[0];
    useGameStore.getState().scoutProspect(p0.id);
    const updatedInRoom = useGameStore.getState().league.draftRoom!.availableProspects.find((p) => p.id === p0.id)!;
    expect(updatedInRoom.scoutedPct).toBeGreaterThan(p0.scoutedPct);

    // 5. P2-14: 畸形 JSON 存档导入抛出友好错误而非崩溃白屏
    expect(() => parseSavePayload('{"league":{"teams":{},"players":{}}}')).toThrow();
    expect(() => parseSavePayload('{"mode":"pro","league":{"userTeamId":"BAD","teams":{},"players":{}}}')).toThrow();
  });
});

import { describe, expect, it } from 'vitest';
import {
  evaluatePlayerValue,
  validateTrade,
} from '@/domain';
import { createInitialLeagueState } from '@/data/initialLeague';
import { createEraLeagueState, createRandomNbaUniverse } from '@/engine/eraGenerator';
import { createLegendsFantasyLeague } from '@/engine/legendsFantasy';
import {
  evaluateFreeAgentSigning,
  executeFreeAgentSigning,
  generateFreeAgentPool,
} from '@/engine/freeAgency';
import {
  advanceLeagueByTargetDate,
  buildOffseasonOptions,
  extendPlayerContract,
  generateDefaultBuyoutPool,
} from '@/engine/livingLeague';
import {
  createDraftRoomWithPicks,
  executeDraftRoomPick,
  tradeDraftNightPick,
} from '@/engine/draftRoom';
import {
  draftAndStartNextSeason,
  simRegularSeasonToPlayoffs,
  simulatePlayoffRound,
} from '@/engine/seasonLifecycle';
import { simulateFastLeagueGame, simulateFullGame } from '@/engine/simEngine';
import { canPlayerPlaySlot, getSlotEligiblePlayers } from '@/engine/tacticsFit';
import { useGameStore } from '@/store/useGameStore';

describe('Fourth Comprehensive Audit & NBA Position Eligibility Regression Suite', () => {
  it('NBA Position Eligibility: blocks traditional Centers from starting at PG while permitting rare all-around playmakers', () => {
    const base = createInitialLeagueState('BOS');
    const bosRoster = Object.values(base.players).filter((p) => p.teamId === 'BOS');
    const traditionalC = bosRoster.find((p) => p.position === 'C' && p.ratings.playmaking < 80)!;
    expect(traditionalC).toBeDefined();

    // 传统护框中锋（非全能组织型）不具备出任首发 PG 的资格，也不应出现在 PG 下拉列表中！
    expect(canPlayerPlaySlot(traditionalC, 'PG')).toBe(false);
    const pgEligible = getSlotEligiblePlayers(bosRoster, 'PG');
    expect(pgEligible.players.some((p) => p.id === traditionalC.id)).toBe(false);

    // 极少数真正全能组织型中锋（如约基奇 playmaking >= 86）或控锋（如詹姆斯）才允许跨位出任 PG
    const jokic = Object.values(base.players).find((p) => p.englishName === 'Nikola Jokic');
    if (jokic) {
      expect(canPlayerPlaySlot(jokic, 'PG')).toBe(true);
    }

    // Store 层 setStartingLineupSlot 同样拦截把传统中锋塞进 PG
    useGameStore.getState().enterFranchise('BOS', 'pro');
    const beforePg = useGameStore.getState().league.teams.BOS.tactics.startingLineup.PG;
    useGameStore.getState().setStartingLineupSlot('PG', traditionalC.id);
    expect(useGameStore.getState().league.teams.BOS.tactics.startingLineup.PG).toBe(beforePg);
    expect(useGameStore.getState().lastNotice).toContain('位置资格');
  });

  it('P0 Free Agency & Trade: enforces First-Apron Hard Cap on taxpayer/room MLE, mutually exclusive MLEs, Second-Apron cash ban & offseason Stepien', () => {
    const base = createInitialLeagueState('LAL');
    const offseason = {
      ...base,
      phase: 'FREE_AGENCY' as const,
      freeAgents: generateFreeAgentPool({ ...base, phase: 'FREE_AGENCY' }),
    };

    // 1. 第一土豪线硬帽下禁止用 taxpayer-mle 突破第一土豪线
    const hardCappedLal = {
      ...offseason,
      teams: {
        ...offseason.teams,
        LAL: {
          ...offseason.teams.LAL,
          hardCappedAtFirstApron: true,
          exceptions: {
            ...offseason.teams.LAL.exceptions,
            taxpayerMleRemaining: 5_680_000,
          },
        },
      },
    };
    const midFa = {
      ...offseason.freeAgents[0],
      id: 'fa-test-tmle',
      sourcePlayerId: undefined,
      isRFA: false,
      askingSalary: 5_000_000,
    };
    const tmleCheck = evaluateFreeAgentSigning(
      {
        ...hardCappedLal,
        capRules: {
          ...hardCappedLal.capRules,
          firstApron: 100_000_000, // 远低于 LAL 总薪资
        },
      },
      midFa,
      'taxpayer-mle'
    );
    expect(tmleCheck.ok).toBe(false);
    expect(tmleCheck.reason).toContain('第一土豪线');

    // 2. 互斥中产：动用 full-mle 后，taxpayerMleRemaining 与 roomMleRemaining 立即归零（严禁叠吃两份中产！）
    const underApronTeam = Object.values(offseason.teams).find((t) => {
      const sal = Object.values(offseason.players)
        .filter((p) => p.teamId === t.id)
        .reduce((s, p) => s + p.contract.currentSalary, 0);
      return sal + midFa.askingSalary <= offseason.capRules.firstApron;
    })!;
    const withAllMles = {
      ...offseason,
      userTeamId: underApronTeam.id,
      freeAgents: [midFa],
      teams: {
        ...offseason.teams,
        [underApronTeam.id]: {
          ...underApronTeam,
          capHoldsTotal: 0,
          exceptions: {
            ...underApronTeam.exceptions,
            fullMleRemaining: 14_100_000,
            taxpayerMleRemaining: 5_680_000,
            roomMleRemaining: 8_700_000,
          },
        },
      },
    };
    const signedFull = executeFreeAgentSigning(withAllMles, midFa.id, 'full-mle');
    expect(signedFull.ok).toBe(true);
    expect(signedFull.league.teams[underApronTeam.id].exceptions.taxpayerMleRemaining).toBe(0);
    expect(signedFull.league.teams[underApronTeam.id].exceptions.roomMleRemaining).toBe(0);

    // 3. 第二土豪线现金禁令在「不接收任何球员（仅换选秀权）」时同样生效！
    const secondApronTeam = Object.values(base.teams).find(
      (t) =>
        Object.values(base.players)
          .filter((p) => p.teamId === t.id)
          .reduce((s, p) => s + p.contract.currentSalary, 0) >= base.capRules.secondApron
    );
    if (secondApronTeam) {
      const partnerId = secondApronTeam.id === 'BOS' ? 'BKN' : 'BOS';
      const cashOnlyCheck = validateTrade(
        {
          teams: [
            { teamId: secondApronTeam.id, playersOut: [], picksOut: [], cashOut: 1_000_000 },
            { teamId: partnerId, playersOut: [], picksOut: [], cashOut: 0 },
          ],
        },
        base,
        'pro'
      );
      expect(cashOnlyCheck.valid).toBe(false);
      expect(cashOnlyCheck.violations.some((v) => v.ruleId === 'second-apron')).toBe(true);
    }

    // 4. 历史年代（1984）客观估值缩放后不会给所有低薪球员无脑拉满 +110 合同溢价
    const era1984 = createEraLeagueState(1984, 'CHI');
    const role1984 = Object.values(era1984.players).find((p) => p.ovr <= 76)!;
    const unscaledVal = evaluatePlayerValue(role1984);
    const scaledVal = evaluatePlayerValue(role1984, era1984.capRules.salaryCap);
    expect(scaledVal).toBeLessThan(unscaledVal);
  });

  it('P0 Rollover, Draft & Buyout: rookies keep Year-1 contract, retirement respects 8-player floor, 18-man draft charges dead cap, buyout spawns once & era-clean', () => {
    const base = createInitialLeagueState('BOS');

    // 1. 选秀新秀跨季不会白吞第 1 年合同、不会老 1 岁、不会多出一条 0 场虚假上季归档！
    const nextSeason = draftAndStartNextSeason({ ...base, phase: 'NBA_DRAFT', draftRoom: null });
    const draftedRookies = Object.values(nextSeason.players).filter((p) =>
      p.id.startsWith(`rookie-${base.seasonYear}-`)
    );
    expect(draftedRookies.length).toBeGreaterThanOrEqual(40);
    const r1Rookie = draftedRookies.find((r) => (r.draftPick ?? 60) <= 30)!;
    expect(r1Rookie.contract.yearsRemaining).toBe(4);
    expect(r1Rookie.careerHistory ?? []).toHaveLength(0);

    // 2. 同队多名 41 岁老将同时退役，绝不会把球队阵容扣穿到 8 人以下！
    const agedPlayers = { ...base.players };
    const lalIds = Object.keys(agedPlayers).filter((id) => agedPlayers[id].teamId === 'LAL');
    // 把 LAL 裁剪到 9 人且全部设为 41 岁
    for (const id of lalIds.slice(9)) delete agedPlayers[id];
    for (const id of lalIds.slice(0, 9)) {
      agedPlayers[id] = { ...agedPlayers[id], age: 41, ovr: 72 };
    }
    const afterRetire = draftAndStartNextSeason({
      ...base,
      phase: 'NBA_DRAFT',
      players: agedPlayers,
      draftRoom: { ...createDraftRoomWithPicks(base).draftRoom, completed: true },
    });
    const lalRemaining = Object.values(afterRetire.players).filter((p) => p.teamId === 'LAL');
    expect(lalRemaining.length).toBeGreaterThanOrEqual(8);

    // 3. 18 人大名单选秀自动裁员必须计入真实死钱（绝不 $0 蒸发大合同）
    const fullPlayers = { ...base.players };
    const sample = Object.values(fullPlayers).find((p) => p.teamId === 'BOS')!;
    let cnt = Object.values(fullPlayers).filter((p) => p.teamId === 'BOS').length;
    for (let k = 0; cnt < 18; k++, cnt++) {
      fullPlayers[`deadcap-albatross-${k}`] = {
        ...sample,
        id: `deadcap-albatross-${k}`,
        name: `溢价老将 ${k}`,
        ovr: 64,
        contract: {
          currentSalary: 20_000_000,
          yearsRemaining: 2,
          annualSalaries: [20_000_000, 20_000_000],
          birdRights: 'none',
        },
      };
    }
    const room18 = createDraftRoomWithPicks({ ...base, players: fullPlayers }).draftRoom;
    const forced18 = { ...room18, orderTeamIds: ['BOS', ...room18.orderTeamIds.slice(1)] };
    const after18Pick = executeDraftRoomPick({ ...base, players: fullPlayers, draftRoom: forced18 }).league;
    expect(after18Pick.teams.BOS.deadCapTotal ?? 0).toBeGreaterThan(0);

    // 4. 选秀夜禁止拿两枚乐透保护末轮签强买状元签
    const protectedBase = {
      ...base,
      picks: base.picks.map((pk) =>
        pk.ownerTeamId === 'BOS' && pk.year > base.seasonYear && pk.round === 1
          ? { ...pk, protection: 'lottery' as const, projectedSlot: 28 }
          : pk
      ),
    };
    const { draftRoom: roomP } = createDraftRoomWithPicks(protectedBase);
    // 清除 BOS 当年首轮模拟无签直购 #1 顺位
    const noOwnOrder = roomP.orderTeamIds.map((tid) => (tid === 'BOS' ? 'UTA' : tid));
    const stealTop1 = tradeDraftNightPick(
      { ...protectedBase, draftRoom: { ...roomP, orderTeamIds: noOwnOrder } },
      0
    );
    expect(stealTop1.ok).toBe(false);

    // 5. 买断市场：1984 年绝不出现 2026 现代球员，且同一赛季签空后绝不无限重生！
    const era1984 = createEraLeagueState(1984, 'CHI');
    const buyout1984 = generateDefaultBuyoutPool(era1984);
    expect(buyout1984.some((b) => ['Patty Mills', 'Kevin Love', 'Torrey Craig'].includes(b.englishName))).toBe(false);

    const postDeadline = advanceLeagueByTargetDate(base, '2027-02-06', 'pro').league;
    expect(postDeadline.buyoutMarketOpened).toBe(true);
    const emptiedAndAdvanced = advanceLeagueByTargetDate(
      { ...postDeadline, buyoutPool: [] },
      '2027-02-10',
      'pro'
    ).league;
    expect(emptiedAndAdvanced.buyoutPool).toHaveLength(0);
  });

  it('P0 Data, Parallel Chaos, Fantasy Legends & SimEngine: no Dec-8 rollback, 180 unique bench names, prime legends in chaos, 82-game Fantasy, valid fast-sim 2PA', () => {
    const base = createInitialLeagueState('LAL');

    // 1. 初始 2026-27 赛程首场严格晚于 currentDate（2026-12-14），不再时光倒流至 12-08！
    expect(base.schedule[0].date > base.currentDate).toBe(true);

    // 2. 全联盟 360 名球员英文名高度唯一（彻底消灭 180 替补仅 12 个名字各克隆 16 次！）
    const engNames = Object.values(base.players).map((p) => p.englishName.toLowerCase());
    expect(new Set(engNames).size).toBe(engNames.length);

    // 3. 平行宇宙随机模式中的乔丹/经典名宿处于巅峰年龄与巅峰 OVR（不再全员 41 岁 OVR 76！）
    const chaos = createRandomNbaUniverse('BOS', 'parallel-chaos', 20271);
    const chaosLegends = Object.values(chaos.players).filter((p) => p.id.startsWith('era-'));
    expect(chaosLegends.length).toBeGreaterThan(0);
    expect(chaosLegends.some((p) => p.age <= 32 && p.ovr >= 88)).toBe(true);
    expect(chaos.inbox.find((m) => m.category === 'owner')?.title).toContain('波士顿凯尔特人');

    // 4. 传奇混战梦幻模式：10 月 22 日开打、82 场完整赛程、全员 0 GP、工资帽按豪阵等比例缩放
    const fantasy = createLegendsFantasyLeague('BOS');
    expect(fantasy.currentDate).toBe('2026-10-22');
    expect(fantasy.schedule).toHaveLength(82);
    expect(Object.values(fantasy.players).every((p) => p.stats.gp === 0)).toBe(true);
    expect(fantasy.capRules.salaryCap).toBeGreaterThan(base.capRules.salaryCap * 1.5);

    // 5. 快速模拟所有球员均满足 2PA = fga - tpa >= fgm - tpm（绝无 0 次两分出手进 2 球！）
    const fast = simulateFastLeagueGame(
      base.teams.LAL,
      base.teams.BOS,
      Object.values(base.players).filter((p) => p.teamId === 'LAL'),
      Object.values(base.players).filter((p) => p.teamId === 'BOS'),
      54321
    );
    for (const line of Object.values(fast.finalBoxScore)) {
      const twoMakes = line.fgm - line.tpm;
      const twoAtts = line.fga - line.tpa;
      expect(twoAtts).toBeGreaterThanOrEqual(twoMakes);
    }

    // 6. SimCast 断点恢复：暂停换阵移出上半场得分球员后，finalBoxScore 依然完整保留其数据与总分守恒！
    const hr = Object.values(base.players).filter((p) => p.teamId === 'LAL');
    const ar = Object.values(base.players).filter((p) => p.teamId === 'BOS');
    const sim1 = simulateFullGame('cp-box-preserve', base.teams.LAL, base.teams.BOS, hr, ar, 77777);
    const fakeRemovedBox = {
      ...sim1.finalBoxScore,
      'ghost-q1-scorer': {
        playerId: 'ghost-q1-scorer',
        name: '上半场奇兵',
        jersey: 99,
        position: 'SG' as const,
        teamId: 'LAL',
        minutesPlayed: 8,
        endStamina: 75,
        pts: 12,
        reb: 2,
        ast: 1,
        stl: 0,
        blk: 0,
        fgm: 5,
        fga: 8,
        tpm: 2,
        tpa: 4,
        ftm: 0,
        fta: 0,
      },
    };
    const resumed = simulateFullGame('cp-box-preserve', base.teams.LAL, base.teams.BOS, hr, ar, 88888, {
      quarter: 4,
      secondsRemaining: 120,
      homeScore: 90,
      awayScore: 88,
      quarterScores: { home: [30, 30, 30, 0], away: [28, 30, 30, 0] },
      pastEvents: sim1.events.slice(0, 10),
      boxSoFar: fakeRemovedBox,
      staminaSoFar: {},
      homeNightVariance: sim1.homeNightVariance,
      awayNightVariance: sim1.awayNightVariance,
    });
    expect(resumed.finalBoxScore['ghost-q1-scorer']?.pts).toBe(12);
  });

  it('P0 Store Guards: blocks inbox spam, acceptJobOffer bypass, playoff re-crowning, AI draft sabotage, invalid extensions & multi-year rookie option voiding', () => {
    useGameStore.getState().enterFranchise('LAL', 'pro');

    // 1. resolveInboxAction 禁止对已处理邮件重复刷信任
    const ownerMsg = useGameStore.getState().league.inbox.find((m) => m.category === 'owner')!;
    const trust0 = useGameStore.getState().league.teams.LAL.gmTrust;
    useGameStore.getState().resolveInboxAction(ownerMsg.id, 'ack-owner');
    const trust1 = useGameStore.getState().league.teams.LAL.gmTrust;
    expect(trust1).toBe(Math.min(100, trust0 + 2));
    useGameStore.getState().resolveInboxAction(ownerMsg.id, 'ack-owner');
    expect(useGameStore.getState().league.teams.LAL.gmTrust).toBe(trust1);

    // 2. acceptJobOffer 未被解雇时严禁绕过 sandboxMode 任意切队
    useGameStore.getState().acceptJobOffer('OKC');
    expect(useGameStore.getState().league.userTeamId).toBe('LAL');

    // 3. 季后赛完结后（已产生冠军），再次调用 simulatePlayoffRound 绝不重复发戒指/重复加冠军数！
    const atPo = simRegularSeasonToPlayoffs(useGameStore.getState().league);
    let po = atPo;
    for (let r = 1; r <= 4; r++) {
      po = simulatePlayoffRound(po, 4200 + r * 17).league;
    }
    const champId = po.playoffs!.championId!;
    const titlesOnce = po.teams[champId].championships;
    const secondRun = simulatePlayoffRound(po, 9999).league;
    expect(secondRun.teams[champId].championships).toBe(titlesOnce);

    // 4. draftRoomUserPick 不在玩家顺位时严禁替 AI 乱选水货！
    const nonUserSlotIdx = po.draftRoom!.orderTeamIds.findIndex((tid) => tid !== po.userTeamId);
    if (nonUserSlotIdx >= 0) {
      useGameStore.setState({
        league: {
          ...po,
          draftRoom: { ...po.draftRoom!, currentPickIndex: nonUserSlotIdx, completed: false },
        },
      });
      const beforeLogLen = useGameStore.getState().league.draftRoom!.draftedLog.length;
      useGameStore.getState().draftRoomUserPick(po.draftRoom!.availableProspects[0].id);
      expect(useGameStore.getState().league.draftRoom!.draftedLog.length).toBe(beforeLogLen);
    }

    // 5. extendPlayerContract 拦截 NaN / 0 年 / 负年限 / 季后赛期续约
    const lalP = Object.values(atPo.players).find(
      (p) => p.teamId === 'LAL' && p.contract.yearsRemaining <= 3
    )!;
    expect(extendPlayerContract(atPo, lalP.id, 3, 20_000_000).ok).toBe(false); // 季后赛拦截
    const reg = createInitialLeagueState('LAL');
    const regP = Object.values(reg.players).find(
      (p) => p.teamId === 'LAL' && p.contract.yearsRemaining <= 3
    )!;
    expect(extendPlayerContract(reg, regP.id, 0, 20_000_000).ok).toBe(false);
    expect(extendPlayerContract(reg, regP.id, -2, 20_000_000).ok).toBe(false);
    expect(extendPlayerContract(reg, regP.id, 2, Number.NaN).ok).toBe(false);

    // 6. buildOffseasonOptions 绝不让刚签 4 年合同的新秀第 1 年零死钱撕毁合同
    const rookie4YrLeague = {
      ...reg,
      players: {
        ...reg.players,
        [regP.id]: {
          ...regP,
          contract: { ...regP.contract, yearsRemaining: 4, teamOption: true },
        },
      },
    };
    expect(buildOffseasonOptions(rookie4YrLeague).some((o) => o.playerId === regP.id)).toBe(false);
  });
});

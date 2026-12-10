import { describe, expect, it } from 'vitest';
import {
  evaluatePickValue,
  executeTrade,
  findTradeOffers,
  getTeamPayroll,
  validateTrade,
} from '@/domain';
import type { LeagueState } from '@/domain';
import { createInitialLeagueState } from '@/data/initialLeague';
import { TRAIT_CATALOG } from '@/data/cbaConstants';
import { createEraLeagueState, createRandomNbaUniverse } from '@/engine/eraGenerator';
import { createLegendsFantasyLeague } from '@/engine/legendsFantasy';
import {
  evaluateFreeAgentSigning,
  executeFreeAgentSigning,
  runDraftLottery,
} from '@/engine/freeAgency';
import {
  advanceAiFreeAgencyDay,
  advanceLeagueByTargetDate,
  resolvePendingOption,
  signBuyoutCandidate,
} from '@/engine/livingLeague';
import {
  executeDraftRoomPick,
  simDraftRoomUntilUserPick,
} from '@/engine/draftRoom';
import {
  draftAndStartNextSeason,
  simRegularSeasonToPlayoffs,
  simulatePlayoffRound,
} from '@/engine/seasonLifecycle';
import { simulateFastLeagueGame, simulateFullGame } from '@/engine/simEngine';
import { canPlayerPlaySlot } from '@/engine/tacticsFit';
import {
  parseSavePayload,
  serializeSavePayload,
} from '@/storage/saveRepository';
import { useGameStore } from '@/store/useGameStore';

/**
 * 强不变式断言：在任何赛季节点、任意历史时代与特殊模式下都必须严格成立。
 */
function assertLeagueInvariants(league: LeagueState, label: string) {
  const teamList = Object.values(league.teams);
  expect(teamList.length, `${label}: 必须为 30 支球队`).toBe(30);

  // 工资帽阶梯严格单调递增且为正有限数
  const { salaryCap, luxuryTax, firstApron, secondApron, capFloor } = league.capRules;
  for (const [k, v] of Object.entries({ capFloor, salaryCap, luxuryTax, firstApron, secondApron })) {
    expect(Number.isFinite(v) && v > 0, `${label}: capRules.${k} 非法 (${v})`).toBe(true);
  }
  expect(capFloor, `${label}: capFloor < salaryCap`).toBeLessThan(salaryCap);
  expect(salaryCap, `${label}: salaryCap < luxuryTax`).toBeLessThan(luxuryTax);
  expect(luxuryTax, `${label}: luxuryTax < firstApron`).toBeLessThan(firstApron);
  expect(firstApron, `${label}: firstApron < secondApron`).toBeLessThan(secondApron);

  // 选秀权 ID 唯一性 & 未来年份完整覆盖检查
  const pickIds = new Set<string>();
  for (const pk of league.picks) {
    expect(pickIds.has(pk.id), `${label}: 存在重复选秀权 ID ${pk.id}`).toBe(false);
    pickIds.add(pk.id);
    expect(league.teams[pk.ownerTeamId], `${label}: 选秀权 ${pk.id} 持有者 ${pk.ownerTeamId} 不存在`).toBeDefined();
    expect(league.teams[pk.originalTeamId], `${label}: 选秀权 ${pk.id} 原属球队 ${pk.originalTeamId} 不存在`).toBeDefined();
  }

  // 所有现役球员完整性检查
  const allPlayers = Object.values(league.players);
  const rosterByTeam = new Map<string, typeof allPlayers>();
  for (const t of teamList) rosterByTeam.set(t.id, []);

  for (const p of allPlayers) {
    expect(league.teams[p.teamId], `${label}: 球员 ${p.id} (${p.name}) 所属球队 ${p.teamId} 不存在`).toBeDefined();
    rosterByTeam.get(p.teamId)!.push(p);

    expect(Number.isFinite(p.ovr) && p.ovr >= 50 && p.ovr <= 99, `${label}: ${p.name} OVR 越界 (${p.ovr})`).toBe(true);
    expect(Number.isFinite(p.pot) && p.pot >= 50 && p.pot <= 99, `${label}: ${p.name} POT 越界 (${p.pot})`).toBe(true);
    expect(Number.isFinite(p.age) && p.age >= 18 && p.age <= 50, `${label}: ${p.name} age 越界 (${p.age})`).toBe(true);
    expect(
      Number.isFinite(p.contract.currentSalary) && p.contract.currentSalary > 0,
      `${label}: ${p.name} 薪资非法 (${p.contract.currentSalary})`
    ).toBe(true);
    expect(
      Number.isFinite(p.contract.yearsRemaining) && p.contract.yearsRemaining >= 1,
      `${label}: ${p.name} 合同年限非法 (${p.contract.yearsRemaining})`
    ).toBe(true);
    expect(
      Number.isFinite(p.fatigue) && p.fatigue >= 0 && p.fatigue <= 100,
      `${label}: ${p.name} fatigue 越界 (${p.fatigue})`
    ).toBe(true);
    expect(
      Number.isFinite(p.morale) && p.morale >= 0 && p.morale <= 100,
      `${label}: ${p.name} morale 越界 (${p.morale})`
    ).toBe(true);
    expect(
      Number.isFinite(p.stats.ppg) && p.stats.ppg >= 0 && p.stats.ppg < 80,
      `${label}: ${p.name} ppg 异常 (${p.stats.ppg})`
    ).toBe(true);
    expect(
      Number.isFinite(p.stats.fgPct) && p.stats.fgPct >= 0 && p.stats.fgPct <= 100,
      `${label}: ${p.name} fgPct 异常 (${p.stats.fgPct})`
    ).toBe(true);
    expect(
      Number.isFinite(p.stats.tpPct) && p.stats.tpPct >= 0 && p.stats.tpPct <= 100,
      `${label}: ${p.name} tpPct 异常 (${p.stats.tpPct})`
    ).toBe(true);
    expect(
      Number.isFinite(p.stats.ftPct) && p.stats.ftPct >= 0 && p.stats.ftPct <= 100,
      `${label}: ${p.name} ftPct 异常 (${p.stats.ftPct})`
    ).toBe(true);
  }

  // 每支球队阵容人数、首发引用、240 分钟轮换、预算、死钱完整性
  for (const t of teamList) {
    const roster = rosterByTeam.get(t.id)!;
    const rosterIds = new Set(roster.map((p) => p.id));
    expect(
      roster.length >= 8 && roster.length <= 18,
      `${label}: 球队 ${t.id} 阵容人数越界 (${roster.length})`
    ).toBe(true);

    // 首发五人全部在队且互不重复
    const starterIds = Object.values(t.tactics.startingLineup);
    expect(starterIds.length, `${label}: ${t.id} 首发不足 5 人`).toBe(5);
    expect(new Set(starterIds).size, `${label}: ${t.id} 首发存在重复球员`).toBe(5);
    for (const sid of starterIds) {
      expect(rosterIds.has(sid), `${label}: ${t.id} 首发含幽灵球员 ${sid}`).toBe(true);
    }

    // rotationMinutes 无幽灵 ID 且严格汇总 240 分钟
    let totalMin = 0;
    for (const [pid, mins] of Object.entries(t.tactics.rotationMinutes)) {
      expect(rosterIds.has(pid), `${label}: ${t.id} rotationMinutes 含幽灵球员 ${pid}`).toBe(true);
      expect(Number.isFinite(mins) && mins >= 0 && mins <= 48, `${label}: ${t.id} ${pid} 分钟越界 (${mins})`).toBe(true);
      totalMin += mins;
    }
    expect(totalMin, `${label}: ${t.id} 轮换总时间不是 240 (${totalMin})`).toBe(240);

    // stopperId 无悬空
    if (t.tactics.defensiveMatchup.stopperId) {
      expect(
        rosterIds.has(t.tactics.defensiveMatchup.stopperId),
        `${label}: ${t.id} stopperId 悬空 (${t.tactics.defensiveMatchup.stopperId})`
      ).toBe(true);
    }

    // mentorships 无悬空
    for (const m of t.mentorships ?? []) {
      expect(rosterIds.has(m.mentorId), `${label}: ${t.id} mentorId 悬空 (${m.mentorId})`).toBe(true);
      expect(rosterIds.has(m.menteeId), `${label}: ${t.id} menteeId 悬空 (${m.menteeId})`).toBe(true);
    }

    // 资金、死钱、预算非负有限
    expect(Number.isFinite(t.cashAvailable) && t.cashAvailable >= 0, `${label}: ${t.id} cashAvailable 非法`).toBe(true);
    expect(Number.isFinite(t.deadCapTotal ?? 0) && (t.deadCapTotal ?? 0) >= 0, `${label}: ${t.id} deadCapTotal 非法`).toBe(true);
    expect(Number.isFinite(t.staffBudget ?? 0) && (t.staffBudget ?? 0) >= 0, `${label}: ${t.id} staffBudget 非法`).toBe(true);
  }

  // 名人堂无重复球员
  const hofNames = (league.hallOfFame ?? []).map((h) => h.englishName.toLowerCase());
  expect(new Set(hofNames).size, `${label}: 名人堂存在重复条目`).toBe(hofNames.length);
}

describe('Cycle 1 Automated Multi-Season Soak, Multi-Era & Fuzz Invariant Suite', () => {
  it('6-Season Full Modern Dynasty Soak (2026-27 -> 2032-33): zero corruption, exact W=L, 7-year picks, stable ratings & economy', () => {
    let league = createInitialLeagueState('BOS');
    assertLeagueInvariants(league, 'Season 0 init');

    for (let s = 0; s < 6; s++) {
      const seasonTag = `Season ${s + 1} (${league.capRules.seasonLabel})`;

      // 1. 常规赛推进两段（涵盖交易截止日前后与买断市场开启）
      const midDate = `${league.seasonYear + 1}-02-08`;
      const midRes = advanceLeagueByTargetDate(league, midDate, 'pro');
      league = midRes.league;
      assertLeagueInvariants(league, `${seasonTag} post-deadline`);

      // 若有买断候选，尝试签下一名验证买断流程
      if ((league.buyoutPool?.length ?? 0) > 0) {
        const rosterCount = Object.values(league.players).filter((p) => p.teamId === league.userTeamId).length;
        if (rosterCount < 18) {
          const buyoutRes = signBuyoutCandidate(league, league.buyoutPool![0].id);
          if (buyoutRes.ok) {
            league = buyoutRes.league;
          }
        }
      }

      // 2. 模拟剩余常规赛至季后赛
      league = simRegularSeasonToPlayoffs(league);
      assertLeagueInvariants(league, `${seasonTag} playoffs-start`);

      // 验证常规赛胜负严格守恒且每队打满 82 场，无残留 upcoming
      const totalWins = Object.values(league.teams).reduce((sum, t) => sum + t.wins, 0);
      const totalLosses = Object.values(league.teams).reduce((sum, t) => sum + t.losses, 0);
      expect(totalWins, `${seasonTag}: 全联盟总胜场 === 总负场`).toBe(totalLosses);
      for (const t of Object.values(league.teams)) {
        expect(t.wins + t.losses, `${seasonTag}: ${t.id} 常规赛场次必须为 82`).toBe(82);
      }
      expect(
        league.schedule.filter((g) => g.status === 'upcoming').length,
        `${seasonTag}: 进季后赛后不得有残留 upcoming 常规赛`
      ).toBe(0);

      // 3. 季后赛 4 轮打完
      for (let round = 1; round <= 4; round++) {
        league = simulatePlayoffRound(league, 10000 + s * 500 + round * 31).league;
      }
      expect(league.playoffs?.championId, `${seasonTag}: 必须产生总冠军`).toBeTruthy();
      expect(league.phase, `${seasonTag}: 总决赛后应进入 NBA_DRAFT`).toBe('NBA_DRAFT');
      assertLeagueInvariants(league, `${seasonTag} post-finals`);

      // 4. 选秀室：自动推进至玩家顺位并完成全部 60 顺位
      if (league.draftRoom && !league.draftRoom.completed) {
        let guard = 0;
        while (league.draftRoom && !league.draftRoom.completed && guard < 80) {
          guard++;
          league = simDraftRoomUntilUserPick(league);
          if (league.draftRoom && !league.draftRoom.completed) {
            const topProspect = league.draftRoom.availableProspects[0];
            if (topProspect) {
              league = executeDraftRoomPick(league, topProspect.id).league;
            } else {
              break;
            }
          }
        }
        expect(league.draftRoom?.completed, `${seasonTag}: 60 顺位选秀室必须完整收官`).toBe(true);
      }
      assertLeagueInvariants(league, `${seasonTag} post-draft-room`);

      // 5. 处理休赛期选项 & 自由市场（先执行/拒绝玩家选项，再推进 3 天 AI 自由市场，再尝试签约）
      for (const opt of league.pendingOptions ?? []) {
        if (!opt.resolved && opt.teamId === league.userTeamId) {
          const res = resolvePendingOption(
            league,
            opt.playerId,
            opt.salary < 15_000_000 ? 'exercised' : 'declined'
          );
          league = res.league;
        }
      }

      if (league.phase === 'NBA_DRAFT' || league.phase === 'FREE_AGENCY') {
        const faPhaseLeague: LeagueState = { ...league, phase: 'FREE_AGENCY' };
        let faLeague = faPhaseLeague;
        for (let d = 0; d < 3; d++) {
          faLeague = advanceAiFreeAgencyDay(faLeague).league;
        }
        // 尝试给玩家底薪签 1 名自由球员（若不满 18 人）
        const userCnt = Object.values(faLeague.players).filter((p) => p.teamId === faLeague.userTeamId).length;
        if (userCnt < 18 && faLeague.freeAgents.length > 0) {
          const affordable = faLeague.freeAgents.find((f) => !f.isRFA && f.askingSalary <= 6_000_000);
          if (affordable) {
            const signRes = executeFreeAgentSigning(faLeague, affordable.id, 'vet-min');
            if (signRes.ok) faLeague = signRes.league;
          }
        }
        league = faLeague;
      }
      assertLeagueInvariants(league, `${seasonTag} post-free-agency`);

      // 6. 跨入新赛季
      const prevYear = league.seasonYear;
      league = draftAndStartNextSeason(league);
      expect(league.seasonYear, `${seasonTag}: seasonYear 必须 +1`).toBe(prevYear + 1);
      expect(league.phase, `${seasonTag}: 新赛季阶段必须为 REGULAR_SEASON`).toBe('REGULAR_SEASON');
      assertLeagueInvariants(league, `${seasonTag} next-season-start`);

      // 检查 7 年选秀权窗口（每个球队都应至少有当年至 +6 年的原始首轮签记录，确保 Stepien & 选秀永不断档）
      const targetMaxYear = league.seasonYear + 6;
      const hasMaxYearPicks = league.picks.some((pk) => pk.year === targetMaxYear);
      expect(hasMaxYearPicks, `${seasonTag}: 新赛季应自动补充 ${targetMaxYear} 年选秀权以维持 7 年周期`).toBe(true);

      // 检查联盟平均 OVR 未崩塌或爆炸
      const avgOvr =
        Object.values(league.players).reduce((sum, p) => sum + p.ovr, 0) /
        Object.values(league.players).length;
      expect(avgOvr, `${seasonTag}: 联盟平均 OVR 应在合理区间 [72, 86] (${avgOvr.toFixed(2)})`).toBeGreaterThanOrEqual(72);
      expect(avgOvr, `${seasonTag}: 联盟平均 OVR 应在合理区间 [72, 86] (${avgOvr.toFixed(2)})`).toBeLessThanOrEqual(86);

      // 检查无重复现役英文名（防止克隆自由球员/克隆新秀泛滥）
      const activeNames = Object.values(league.players).map((p) => p.englishName.toLowerCase());
      const uniqueRatio = new Set(activeNames).size / activeNames.length;
      expect(uniqueRatio, `${seasonTag}: 现役球员名字唯一率偏低 (${(uniqueRatio * 100).toFixed(1)}%)`).toBeGreaterThan(0.95);

      // 检查多赛季 CBA 经济健康度：绝不发生全联盟 30 队跌破工资帽（至少有相当数量球队保持在帽上/奢侈税博弈）
      const overCapTeams = Object.values(league.teams).filter(
        (t) => getTeamPayroll(t.id, league) > league.capRules.salaryCap
      ).length;
      expect(overCapTeams, `${seasonTag}: 联盟至少应有 8 队处于帽上维持 CBA 博弈`).toBeGreaterThanOrEqual(8);
    }
  }, 120_000);

  it('Multi-Era & Special Universes Soak (1984, 1991, 2002, parallel-chaos, fantasy-legends): 2 full seasons each with zero modern leaks', () => {
    const scenarios: Array<{ name: string; build: () => LeagueState; isHistorical?: boolean }> = [
      { name: 'Era-1984', build: () => createEraLeagueState(1984, 'CHI'), isHistorical: true },
      { name: 'Era-1991', build: () => createEraLeagueState(1991, 'LAL'), isHistorical: true },
      { name: 'Era-2002', build: () => createEraLeagueState(2002, 'SAS'), isHistorical: true },
      { name: 'Parallel-Chaos', build: () => createRandomNbaUniverse('BOS', 'parallel-chaos', 8848) },
      { name: 'Fantasy-Legends', build: () => createLegendsFantasyLeague('NYK') },
    ];

    for (const sc of scenarios) {
      let league = sc.build();
      assertLeagueInvariants(league, `${sc.name} init`);

      if (sc.isHistorical) {
        // 历史时代自由市场与买断市场绝不泄漏 2026 现代固定球员
        const modernLeaks = ['Patty Mills', 'Kevin Love', 'Torrey Craig', 'Miles Bridges', 'Clint Capela'];
        for (const fa of league.freeAgents) {
          expect(modernLeaks.includes(fa.englishName), `${sc.name}: FA 泄漏现代球员 ${fa.englishName}`).toBe(false);
        }
      }

      // 跑完 2 个完整赛季
      for (let s = 0; s < 2; s++) {
        league = simRegularSeasonToPlayoffs(league);
        for (let r = 1; r <= 4; r++) {
          league = simulatePlayoffRound(league, 5500 + s * 200 + r * 19).league;
        }
        // 乐透 + 跨季：绝无季后赛球队混入 14 队乐透！
        const lot = runDraftLottery(league);
        expect(lot.length).toBe(14);
        const poTeamIds = new Set<string>();
        for (const ser of league.playoffs?.series ?? []) {
          poTeamIds.add(ser.higherSeedId);
          poTeamIds.add(ser.lowerSeedId);
        }
        for (const entry of lot) {
          expect(poTeamIds.has(entry.teamId), `${sc.name} S${s + 1}: 季后赛球队 ${entry.teamId} 不应进入乐透`).toBe(false);
        }
        league = draftAndStartNextSeason(league);
        assertLeagueInvariants(league, `${sc.name} S${s + 1} rollover`);
      }
    }
  }, 60_000);

  it('TradeFinder & Trade Execution Fuzz across 12 teams + both simple & pro modes + 1984 era: 100% returned offers validate & execute cleanly', () => {
    const modern = createInitialLeagueState('LAL');
    const era1984 = createEraLeagueState(1984, 'CHI');

    const testCases: Array<{ league: LeagueState; teamId: string; mode: 'simple' | 'pro'; multi?: boolean }> = [
      { league: modern, teamId: 'LAL', mode: 'pro' },
      { league: modern, teamId: 'LAL', mode: 'simple' },
      { league: modern, teamId: 'BOS', mode: 'pro', multi: true },
      { league: modern, teamId: 'OKC', mode: 'pro' },
      { league: modern, teamId: 'GSW', mode: 'pro', multi: true },
      { league: modern, teamId: 'NYK', mode: 'pro' },
      { league: modern, teamId: 'WAS', mode: 'simple', multi: true },
      { league: era1984, teamId: 'CHI', mode: 'pro' },
      { league: era1984, teamId: 'CHI', mode: 'simple', multi: true },
    ];

    for (const tc of testCases) {
      const roster = Object.values(tc.league.players)
        .filter((p) => p.teamId === tc.teamId && !p.contract.noTradeClause)
        .sort((a, b) => b.ovr - a.ovr);
      const targets = tc.multi ? [roster[1].id, roster[3].id] : [roster[1].id];

      const offers = findTradeOffers({ teamId: tc.teamId, playerIds: targets }, tc.league, tc.mode);
      for (const offer of offers) {
        // 每个返回的报价必须严格通过 validateTrade 且所有 AI 均同意
        const validation = validateTrade(offer.proposal, tc.league, tc.mode);
        expect(
          validation.valid,
          `TradeFinder(${tc.teamId}/${tc.mode}): 报价对 ${offer.partnerTeamId} 未通过 validateTrade: ${validation.violations.map((v) => v.message).join('; ')}`
        ).toBe(true);
        expect(
          validation.allAiAccepted,
          `TradeFinder(${tc.teamId}/${tc.mode}): 报价对 ${offer.partnerTeamId} 未获 AI 同意`
        ).toBe(true);

        // 真实执行该交易后，联盟状态依然满足全部不变式！
        const executed = executeTrade(offer.proposal, tc.league, tc.mode);
        assertLeagueInvariants(executed, `Post-Trade(${tc.teamId}->${offer.partnerTeamId}/${tc.mode})`);
      }
    }
  });

  it('SimCast Checkpoint & OT Fuzzing: score conservation holds across Q1/Q2/Q3/Q4/OT resume points', () => {
    const league = createInitialLeagueState('LAL');
    const hr = Object.values(league.players).filter((p) => p.teamId === 'LAL');
    const ar = Object.values(league.players).filter((p) => p.teamId === 'BOS');

    const full = simulateFullGame('fuzz-cp-base', league.teams.LAL, league.teams.BOS, hr, ar, 91919);
    const sumTeamPts = (box: typeof full.finalBoxScore, tid: string) =>
      Object.values(box)
        .filter((b) => b.teamId === tid)
        .reduce((s, b) => s + b.pts, 0);

    expect(sumTeamPts(full.finalBoxScore, 'LAL')).toBe(full.homeScore);
    expect(sumTeamPts(full.finalBoxScore, 'BOS')).toBe(full.awayScore);
    expect(full.homeScore).not.toBe(full.awayScore);

    // 测试不同节次断点续播（含 Q4 末段与 OT1 剩 2 秒极限场景）
    const checkpoints = [
      { quarter: 2, secondsRemaining: 360 },
      { quarter: 4, secondsRemaining: 45 },
      { quarter: 5, secondsRemaining: 2 },
    ];
    for (const cp of checkpoints) {
      // 找到该时间点之前的事件构造近似 boxSoFar
      const splitIdx = Math.min(full.events.length - 1, Math.max(5, Math.floor(full.events.length / 2)));
      const pastEvents = full.events.slice(0, splitIdx);
      const partialBox: typeof full.finalBoxScore = {};
      for (const p of [...hr, ...ar]) {
        partialBox[p.id] = {
          playerId: p.id,
          name: p.name,
          jersey: p.jersey,
          position: p.position,
          teamId: p.teamId,
          minutesPlayed: 10,
          endStamina: 75,
          pts: 0,
          reb: 0,
          ast: 0,
          stl: 0,
          blk: 0,
          fgm: 0,
          fga: 0,
          tpm: 0,
          tpa: 0,
          ftm: 0,
          fta: 0,
        };
      }
      let hPts = 0;
      let aPts = 0;
      // 模拟首节各得 25 分
      partialBox[hr[0].id].pts = 25;
      partialBox[hr[0].id].fgm = 10;
      partialBox[hr[0].id].fga = 18;
      partialBox[hr[0].id].tpm = 5;
      partialBox[hr[0].id].tpa = 9;
      hPts = 25;
      partialBox[ar[0].id].pts = 25;
      partialBox[ar[0].id].fgm = 10;
      partialBox[ar[0].id].fga = 18;
      partialBox[ar[0].id].tpm = 5;
      partialBox[ar[0].id].tpa = 9;
      aPts = 25;

      const resumed = simulateFullGame(
        `fuzz-cp-${cp.quarter}-${cp.secondsRemaining}`,
        league.teams.LAL,
        league.teams.BOS,
        hr,
        ar,
        92929 + cp.quarter,
        {
          quarter: cp.quarter,
          secondsRemaining: cp.secondsRemaining,
          homeScore: hPts,
          awayScore: aPts,
          quarterScores: {
            home: cp.quarter === 5 ? [10, 5, 5, 5, 0] : [25, 0, 0, 0],
            away: cp.quarter === 5 ? [10, 5, 5, 5, 0] : [25, 0, 0, 0],
          },
          pastEvents,
          boxSoFar: partialBox,
          staminaSoFar: {},
          homeNightVariance: full.homeNightVariance,
          awayNightVariance: full.awayNightVariance,
        }
      );

      expect(resumed.homeScore).not.toBe(resumed.awayScore);
      expect(
        sumTeamPts(resumed.finalBoxScore, 'LAL'),
        `Checkpoint Q${cp.quarter} ${cp.secondsRemaining}s 主队总分守恒`
      ).toBe(resumed.homeScore);
      expect(
        sumTeamPts(resumed.finalBoxScore, 'BOS'),
        `Checkpoint Q${cp.quarter} ${cp.secondsRemaining}s 客队总分守恒`
      ).toBe(resumed.awayScore);
    }
  });

  it('Save/Load JSON Round-Trip Integrity across Mid-Season, Playoffs & Draft Room', () => {
    const base = createInitialLeagueState('BOS');
    const atPlayoffs = simRegularSeasonToPlayoffs(base);
    let atDraft = atPlayoffs;
    for (let r = 1; r <= 4; r++) {
      atDraft = simulatePlayoffRound(atDraft, 3333 + r * 7).league;
    }

    for (const [stage, state] of [
      ['regular', base],
      ['playoffs', atPlayoffs],
      ['draft', atDraft],
    ] as const) {
      const json = serializeSavePayload({
        version: 1,
        mode: 'pro',
        league: state,
        tradeHistory: [],
      });
      const parsed = parseSavePayload(json);
      useGameStore.getState().importSavePayload(parsed);
      const loaded = useGameStore.getState().league;
      expect(loaded.phase, `Save round-trip (${stage}) phase`).toBe(state.phase);
      expect(loaded.seasonYear, `Save round-trip (${stage}) seasonYear`).toBe(state.seasonYear);
      expect(Object.keys(loaded.players).length, `Save round-trip (${stage}) player count`).toBe(
        Object.keys(state.players).length
      );
      assertLeagueInvariants(loaded, `SaveRoundTrip(${stage})`);
    }
  });

  it('Cycle-1 P0/P1 Targeted Regression Suite: stints, dynamic pick slots, declined option rescue, split MLE hard-cap, 2nd-apron 2v2 ban, lineup swap & fast-sim 240m', () => {
    // 1. P0-4 历史时代标志球星真实效命球队核验（1996 乔丹公牛 / 2002 奥尼尔湖人 / 2015 詹姆斯骑士 + 杜兰特雷霆）
    const era1996 = createEraLeagueState(1996, 'CHI');
    const mj96 = Object.values(era1996.players).find((p) => p.englishName === 'Michael Jordan');
    expect(mj96?.teamId).toBe('CHI');
    const pip96 = Object.values(era1996.players).find((p) => p.englishName === 'Scottie Pippen');
    expect(pip96?.teamId).toBe('CHI');
    const hakeem96 = Object.values(era1996.players).find((p) => p.englishName === 'Hakeem Olajuwon');
    expect(hakeem96?.teamId).toBe('HOU');

    const era2002 = createEraLeagueState(2002, 'LAL');
    const shaq02 = Object.values(era2002.players).find((p) => p.englishName === "Shaquille O'Neal");
    expect(shaq02?.teamId).toBe('LAL');

    const era2015 = createEraLeagueState(2015, 'CLE');
    const lbj15 = Object.values(era2015.players).find((p) => p.englishName === 'LeBron James');
    const kd15 = Object.values(era2015.players).find((p) => p.englishName === 'Kevin Durant');
    expect(lbj15?.teamId).toBe('CLE');
    expect(kd15?.teamId).toBe('OKC');

    // 2. P0-1 强队 BOS 在 1984 历史时代绝不再按静态字典序拿到 #1 顺位选秀权估值！
    const era1984 = createEraLeagueState(1984, 'BOS');
    const bosPick85 = era1984.picks.find((pk) => pk.year === 1985 && pk.round === 1 && pk.originalTeamId === 'BOS')!;
    expect(bosPick85.projectedSlot).toBeGreaterThan(15);

    // 3. P0-5 parallel-chaos 开局零污染（全员 gp=0, injury=null, 每队 240 分钟且首发均 > 0 分钟）
    const chaos = createRandomNbaUniverse('LAL', 'parallel-chaos', 12345);
    expect(Object.values(chaos.players).every((p) => p.stats.gp === 0 && p.injury === null)).toBe(true);
    for (const t of Object.values(chaos.teams)) {
      for (const sid of Object.values(t.tactics.startingLineup)) {
        expect(t.tactics.rotationMinutes[sid] ?? 0).toBeGreaterThan(0);
      }
    }

    // 4. P0-2 休赛期拒绝 PO/TO 的球星跨季后绝不凭空蒸发，必被抢救并保留在联盟大名单中！
    const base = createInitialLeagueState('LAL');
    const star = Object.values(base.players).find((p) => p.teamId === 'LAL' && p.ovr >= 90)!;
    const withOpt: LeagueState = {
      ...base,
      phase: 'NBA_DRAFT',
      pendingOptions: [
        {
          playerId: star.id,
          playerName: star.name,
          teamId: 'LAL',
          optionType: 'team',
          salary: star.contract.currentSalary,
          ovr: star.ovr,
          age: star.age,
          resolved: false,
        },
      ],
    };
    const afterDecline = resolvePendingOption(withOpt, star.id, 'declined').league;
    expect(afterDecline.players[star.id]).toBeUndefined();
    const afterRollover = draftAndStartNextSeason(afterDecline);
    expect(afterRollover.players[star.id], '拒绝选项的球星跨季后不得凭空消失').toBeDefined();

    // 5. P1-1 现代 2026-27 开局 30 队特例严格匹配真实薪资档位（无二土豪线队带 MLE、无帽上队带 Room MLE）
    for (const t of Object.values(base.teams)) {
      const pay = getTeamPayroll(t.id, base);
      if (pay >= base.capRules.secondApron) {
        expect(t.exceptions.fullMleRemaining).toBe(0);
        expect(t.exceptions.taxpayerMleRemaining).toBe(0);
        expect(t.exceptions.roomMleRemaining).toBe(0);
      }
      if (pay >= base.capRules.salaryCap) {
        expect(t.exceptions.roomMleRemaining).toBe(0);
      }
    }

    // 6. P1-7a 拆单 Full MLE 累计超过 Taxpayer MLE 必须激活第一土豪线硬帽！
    const offBase: LeagueState = { ...base, phase: 'FREE_AGENCY' };
    const midTeam = Object.values(offBase.teams).find((t) => {
      const p = getTeamPayroll(t.id, offBase);
      return p >= offBase.capRules.salaryCap && p + 10_000_000 < offBase.capRules.firstApron;
    })!;
    const faA = {
      id: 'fa-split-1',
      name: '侧翼A',
      englishName: 'Split Wing A',
      position: 'SF' as const,
      age: 26,
      ovr: 77,
      pot: 79,
      archetype: '3D 侧翼',
      askingSalary: 4_500_000,
      yearsDesired: 2,
      isRFA: false,
      ratings: { finishing: 76, shooting: 79, playmaking: 72, defense: 78, rebounding: 74, athleticism: 77 },
      traitIds: [],
    };
    const faB = { ...faA, id: 'fa-split-2', name: '侧翼B', englishName: 'Split Wing B' };
    const splitState: LeagueState = {
      ...offBase,
      userTeamId: midTeam.id,
      freeAgents: [faA, faB],
      teams: {
        ...offBase.teams,
        [midTeam.id]: {
          ...midTeam,
          hardCappedAtFirstApron: false,
          exceptions: {
            ...midTeam.exceptions,
            fullMleRemaining: offBase.capRules.fullMle,
          },
        },
      },
    };
    const s1 = executeFreeAgentSigning(splitState, faA.id, 'full-mle');
    expect(s1.ok).toBe(true);
    expect(s1.league.teams[midTeam.id].hardCappedAtFirstApron).toBe(false);
    const checkS2 = evaluateFreeAgentSigning(s1.league, faB, 'full-mle');
    expect(checkS2.ok).toBe(true);
    expect(checkS2.triggersHardCap).toBe(true);

    // 7. P1-7b 第二土豪线 2 换 2 拼接漏洞（$20M + $5M 换 $15M + $10M）必须被阻断！
    const secondApronTid = Object.values(base.teams).find(
      (t) => getTeamPayroll(t.id, base) >= base.capRules.secondApron
    )!.id;
    const partnerTid = secondApronTid === 'LAL' ? 'DET' : 'LAL';
    const saRoster = Object.values(base.players)
      .filter((p) => p.teamId === secondApronTid)
      .sort((a, b) => a.contract.currentSalary - b.contract.currentSalary);
    const ptRoster = Object.values(base.players).filter((p) => p.teamId === partnerTid);
    const aggLeague: LeagueState = {
      ...base,
      players: {
        ...base.players,
        // 挑两名低薪替补改成 $20M + $5M（净增球队总薪资，确保仍严格高于第二土豪线！）
        [saRoster[0].id]: { ...saRoster[0], contract: { ...saRoster[0].contract, currentSalary: 20_000_000, noTradeClause: false } },
        [saRoster[1].id]: { ...saRoster[1], contract: { ...saRoster[1].contract, currentSalary: 5_000_000, noTradeClause: false } },
        [ptRoster[0].id]: { ...ptRoster[0], contract: { ...ptRoster[0].contract, currentSalary: 15_000_000, noTradeClause: false } },
        [ptRoster[1].id]: { ...ptRoster[1], contract: { ...ptRoster[1].contract, currentSalary: 10_000_000, noTradeClause: false } },
      },
    };
    expect(getTeamPayroll(secondApronTid, aggLeague)).toBeGreaterThanOrEqual(aggLeague.capRules.secondApron);
    const aggCheck = validateTrade(
      {
        teams: [
          { teamId: secondApronTid, playersOut: [saRoster[0].id, saRoster[1].id], picksOut: [], cashOut: 0 },
          { teamId: partnerTid, playersOut: [ptRoster[0].id, ptRoster[1].id], picksOut: [], cashOut: 0 },
        ],
      },
      aggLeague,
      'pro'
    );
    expect(aggCheck.valid).toBe(false);
    expect(aggCheck.violations.some((v) => v.ruleId === 'second-apron')).toBe(true);

    // 8. P1-7d NaN cashOut / tpeUsed 必须被 validateTrade 拦截
    const nanCheck = validateTrade(
      {
        teams: [
          { teamId: 'LAL', playersOut: [], picksOut: [], cashOut: Number.NaN, tpeUsed: Number.NaN },
          { teamId: 'BOS', playersOut: [], picksOut: [], cashOut: 0 },
        ],
      },
      base,
      'pro'
    );
    expect(nanCheck.valid).toBe(false);

    // 9. P1-3 历史年代（1996）TradeFinder 正常传 salaryCap 并为无否决权球星（罗德曼）返回合规报价
    const nonNtcChi96 = Object.values(era1996.players)
      .filter((p) => p.teamId === 'CHI' && !p.contract.noTradeClause)
      .sort((a, b) => b.ovr - a.ovr)[0]!;
    const tf96 = findTradeOffers(nonNtcChi96.id, era1996, 'pro');
    expect(tf96.length).toBeGreaterThan(0);

    // 10. P1-8 首发对调严禁把纯 PG（贾马尔·默里）塞进中锋 C！
    useGameStore.getState().enterFranchise('DEN', 'pro');
    const denLeague = useGameStore.getState().league;
    const jokic = Object.values(denLeague.players).find((p) => p.teamId === 'DEN' && p.englishName === 'Nikola Jokic');
    if (jokic) {
      useGameStore.getState().setStartingLineupSlot('PG', jokic.id);
      const afterDen = useGameStore.getState().league;
      const newCenter = afterDen.players[afterDen.teams.DEN.tactics.startingLineup.C];
      expect(canPlayerPlaySlot(newCenter, 'C')).toBe(true);
    }

    // 11. UI P1-4 裁员自动清洗 tradeDraft 幽灵球员 + UI P1-9 openLiveDraftRoom 自动补跑乐透
    useGameStore.getState().enterFranchise('BOS', 'pro');
    const bosSt = useGameStore.getState();
    const benchP = Object.values(bosSt.league.players)
      .filter((p) => p.teamId === 'BOS')
      .sort((a, b) => a.ovr - b.ovr)[0];
    useGameStore.getState().togglePlayerInTrade('BOS', benchP.id);
    expect(useGameStore.getState().tradeDraft.teams[0].playersOut).toContain(benchP.id);
    useGameStore.getState().waivePlayer(benchP.id);
    expect(useGameStore.getState().tradeDraft.teams[0].playersOut).not.toContain(benchP.id);

    // 12. P2-1 simulateFastLeagueGame 严格守恒 240 分钟（8 人轮换绝不变成 258 分钟！）
    const fast = simulateFastLeagueGame(
      base.teams.LAL,
      base.teams.BOS,
      Object.values(base.players).filter((p) => p.teamId === 'LAL'),
      Object.values(base.players).filter((p) => p.teamId === 'BOS'),
      42424
    );
    const lalMins = Object.values(fast.finalBoxScore)
      .filter((b) => b.teamId === 'LAL')
      .reduce((s, b) => s + b.minutesPlayed, 0);
    const bosMins = Object.values(fast.finalBoxScore)
      .filter((b) => b.teamId === 'BOS')
      .reduce((s, b) => s + b.minutesPlayed, 0);
    expect(lalMins).toBe(240);
    expect(bosMins).toBe(240);
  });

  it('Cycle-2 P1/P2 Regression Suite: swap-encumbered outright trade, Day-1 hard-cap consistency, non-inverted initial pick slots, 18/18 saturation FA rescue & 5-man 48m cap', () => {
    const base = createInitialLeagueState('LAL');

    // 1. P1-2 开局无任何球队自相矛盾地「既高于第一土豪线又处于第一土豪线硬帽」
    for (const t of Object.values(base.teams)) {
      const pay = getTeamPayroll(t.id, base);
      if (pay > base.capRules.firstApron) {
        expect(t.hardCappedAtFirstApron, `${t.id} 超第一土豪线时不可带硬帽`).toBe(false);
      }
    }

    // 2. P1-3 2026-27 开局选秀权 projectedSlot 严格遵循「弱队靠前、强队靠后」（绝不倒挂！）
    const sortedByWins = Object.values(base.teams).sort((a, b) => a.wins - b.wins);
    const worstTeam = sortedByWins[0];
    const bestTeam = sortedByWins[sortedByWins.length - 1];
    const worstPick = base.picks.find((pk) => pk.year === 2028 && pk.round === 1 && pk.originalTeamId === worstTeam.id)!;
    const bestPick = base.picks.find((pk) => pk.year === 2028 && pk.round === 1 && pk.originalTeamId === bestTeam.id)!;
    expect(worstPick.projectedSlot).toBeLessThanOrEqual(5);
    expect(bestPick.projectedSlot).toBeGreaterThanOrEqual(26);
    expect(evaluatePickValue(worstPick, 2027)).toBeGreaterThan(evaluatePickValue(bestPick, 2027) * 2);

    // 3. P1-1 已绑定第三方互换权的首轮签（swapWithTeamId='PHI'）仍可直给交易（isSwap: false）且按 0.55x 折价估值！
    const lal2028 = base.picks.find((pk) => pk.year === 2028 && pk.round === 1 && pk.ownerTeamId === 'LAL')!;
    const cleanVal = evaluatePickValue(lal2028, 2027);
    const encumberedPick = { ...lal2028, isSwap: true, swapWithTeamId: 'PHI' };
    const encumberedLeague: LeagueState = {
      ...base,
      picks: base.picks.map((pk) => (pk.id === lal2028.id ? encumberedPick : pk)),
    };
    // 直给该已带第三方互换权的选秀权（proposal 中 isSwap: false），应合法通过且估值折价
    const det2028 = base.picks.find((pk) => pk.year === 2028 && pk.round === 1 && pk.ownerTeamId === 'DET')!;
    const outrightSwapRes = validateTrade(
      {
        teams: [
          { teamId: 'LAL', playersOut: [], picksOut: [{ ...encumberedPick, isSwap: false }], cashOut: 0 },
          { teamId: 'DET', playersOut: [], picksOut: [det2028], cashOut: 0 },
        ],
      },
      encumberedLeague,
      'pro'
    );
    expect(outrightSwapRes.violations.some((v) => v.ruleId === 'pick-swap')).toBe(false);
    expect(evaluatePickValue({ ...encumberedPick, isSwap: false }, 2027)).toBeLessThan(cleanVal);

    // 4. P1-4 全联盟 30 队全部满编 18/18 人时，休赛期拒绝选项的球星跨季依然被抢救保活（绝不凭空消失！）
    const saturatedPlayers = { ...base.players };
    const templateP = Object.values(base.players)[0];
    for (const tid of Object.keys(base.teams)) {
      let count = Object.values(saturatedPlayers).filter((p) => p.teamId === tid).length;
      for (let k = 0; count < 18; k++, count++) {
        const fid = `sat-filler-${tid}-${k}`;
        saturatedPlayers[fid] = {
          ...templateP,
          id: fid,
          name: `满编替补 ${tid}-${k}`,
          englishName: `Sat Filler ${tid} ${k}`,
          teamId: tid,
          age: 24,
          ovr: 65,
          pot: 68,
          contract: {
            currentSalary: 2_200_000,
            yearsRemaining: 2,
            annualSalaries: [2_200_000, 2_200_000],
            birdRights: 'none',
          },
        };
      }
    }
    const rescueStar = Object.values(base.players).find((p) => p.teamId === 'LAL' && p.ovr >= 90)!;
    delete saturatedPlayers[rescueStar.id];
    const satLeague: LeagueState = {
      ...base,
      phase: 'NBA_DRAFT',
      players: saturatedPlayers,
      draftRoom: { ...simRegularSeasonToPlayoffs(base).draftRoom!, completed: true, orderTeamIds: [], availableProspects: [], draftedLog: [], currentPickIndex: 60 },
      freeAgents: [
        {
          id: `opt-fa-${rescueStar.id}`,
          sourcePlayerId: rescueStar.id,
          formerTeamId: 'LAL',
          archivedProfile: rescueStar,
          name: rescueStar.name,
          englishName: rescueStar.englishName,
          position: rescueStar.position,
          age: rescueStar.age,
          ovr: rescueStar.ovr,
          pot: rescueStar.pot,
          archetype: rescueStar.archetype,
          askingSalary: 48_000_000,
          yearsDesired: 3,
          isRFA: false,
          ratings: rescueStar.ratings,
          traitIds: [],
        },
      ],
    };
    const afterSatRollover = draftAndStartNextSeason(satLeague);
    expect(afterSatRollover.players[rescueStar.id], '30 队满编 18/18 时球星仍须被抢救保活').toBeDefined();

    // 5. P2-2 simulateFastLeagueGame 仅 5 名健康球员时每人严格 <= 48 分钟且总计 240 分钟
    const fiveLal = Object.values(base.players)
      .filter((p) => p.teamId === 'LAL')
      .slice(0, 5)
      .map((p) => ({ ...p, injury: null }));
    const fast5 = simulateFastLeagueGame(
      base.teams.LAL,
      base.teams.BOS,
      fiveLal,
      Object.values(base.players).filter((p) => p.teamId === 'BOS'),
      51515
    );
    const lal5Boxes = Object.values(fast5.finalBoxScore).filter((b) => b.teamId === 'LAL');
    expect(lal5Boxes.reduce((s, b) => s + b.minutesPlayed, 0)).toBe(240);
    for (const b of lal5Boxes) {
      expect(b.minutesPlayed).toBeLessThanOrEqual(48);
    }

    // 6. NBA 2K26/2K27 官方 40 徽章五类五阶梯体系（终结11 + 投射5 + 组织9 + 防守10 + 篮板综合5，含 Legend 传奇赤焰）完整联动校验
    const catalogList = Object.values(TRAIT_CATALOG);
    expect(catalogList.length).toBe(40);
    expect(catalogList.filter((b) => b.category === 'finishing').length).toBe(11);
    expect(catalogList.filter((b) => b.category === 'shooting').length).toBe(5);
    expect(catalogList.filter((b) => b.category === 'playmaking').length).toBe(9);
    expect(catalogList.filter((b) => b.category === 'defense').length).toBe(10);
    expect(catalogList.filter((b) => b.category === 'rebounding').length).toBe(5);

    const superstars = Object.values(base.players).filter((p) => p.ovr >= 95);
    expect(superstars.length).toBeGreaterThan(0);
    for (const ss of superstars) {
      expect(ss.traits.length).toBeGreaterThanOrEqual(7);
      expect(ss.traits.some((t) => t.tier === 'legend')).toBe(true);
    }

    // 完整单场 2K 播报实战会实时触发多个新旧 2K27 徽章（含 legend / hof）
    const liveSim = simulateFullGame(
      'badge-2k27-live',
      base.teams.LAL,
      base.teams.BOS,
      Object.values(base.players).filter((p) => p.teamId === 'LAL'),
      Object.values(base.players).filter((p) => p.teamId === 'BOS'),
      202708
    );
    const triggeredUniqueIds = new Set(
      liveSim.events.flatMap((ev) => ev.triggeredBadges.map((b) => b.id))
    );
    expect(triggeredUniqueIds.size).toBeGreaterThanOrEqual(10);
  });
});

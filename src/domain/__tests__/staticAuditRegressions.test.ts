import { describe, expect, it } from 'vitest';
import { createInitialLeagueState } from '@/data/initialLeague';
import { createBadge } from '@/data/cbaConstants';
import { evaluatePlayerValue, executeTrade, validateTrade } from '@/domain';
import { simulateFullGame } from '@/engine/simEngine';
import {
  createDraftRoomWithPicks,
  generateModernProspectClass,
  tradeDraftNightPick,
} from '@/engine/draftRoom';
import {
  advanceAiFreeAgencyDay,
  buildFull82Schedule,
  estimateDraftPickSlotValue,
  extendPlayerContract,
  resolvePendingOption,
  waivePlayerWithStretch,
} from '@/engine/livingLeague';
import { createEraLeagueState, createRandomNbaUniverse } from '@/engine/eraGenerator';
import { draftAndStartNextSeason, recordSinglePlayoffGame } from '@/engine/seasonLifecycle';
import { getPlayerBioMeta } from '@/data/playerBioMeta';
import { getPlayerPortraitUrl } from '@/data/playerMedia';
import { HISTORICAL_PLAYERS } from '@/data/historicalPlayers';
import { buildCardDataFromLegend } from '@/components/visuals/playerCardTheme';
import { parseSavePayload, serializeSavePayload } from '@/storage/saveRepository';

function canonicalKey(raw: string): string {
  return raw
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[\u2018\u2019'`.-]/g, ' ')
    .toLowerCase()
    .replace(/\b(jr|sr|ii|iii|iv|v)\b/g, ' ')
    .replace(/\balexandre\b/g, 'alex')
    .replace(/\bnicolas\b/g, 'nic')
    .replace(/\s+/g, ' ')
    .trim();
}

describe('Static Audit Regression Suite (P0/P1/P2 Invariants)', () => {
  it('P0-1 / P2-1 / P2-4: Day-1 roster has zero canonical duplicate players, zero same-team jersey collisions, valid under-cap TPEs, and Ron Holland II bio/portrait lookup', () => {
    const league = createInitialLeagueState('BOS');
    const players = Object.values(league.players);
    expect(players.length).toBe(360);

    const seen = new Map<string, string>();
    const dupes: string[] = [];
    for (const p of players) {
      const k = canonicalKey(p.englishName);
      if (seen.has(k)) {
        dupes.push(`${p.englishName} (${p.teamId}) vs ${seen.get(k)}`);
      } else {
        seen.set(k, `${p.englishName} (${p.teamId})`);
      }
    }
    expect(dupes).toEqual([]);

    // 任意球队无重复球衣号码
    for (const team of Object.values(league.teams)) {
      const roster = players.filter((p) => p.teamId === team.id);
      const jerseys = roster.map((p) => p.jersey);
      expect(new Set(jerseys).size).toBe(jerseys.length);
      // 帽下球队开局不得同时拥有活跃 TPE
      const payroll =
        roster.reduce((s, p) => s + p.contract.currentSalary, 0) + (team.capHoldsTotal ?? 0);
      if (payroll < league.capRules.salaryCap) {
        expect(team.exceptions.tpes.length).toBe(0);
      }
    }

    // 世代后缀回退查找验证（Ron Holland II -> ronald-holland.png 官方透明 PNG / bio meta）
    expect(getPlayerBioMeta('Ron Holland II')).not.toBeNull();
    expect(getPlayerBioMeta("D'Angelo Russell")).not.toBeNull();
    expect(getPlayerPortraitUrl('Ron Holland II', false)).toBe('/assets/players/ronald-holland.png');
  });

  it('P1-1: Legend-tier badges strictly outscore HOF-tier badges in evaluatePlayerValue', () => {
    const league = createInitialLeagueState('LAL');
    const sample = Object.values(league.players).find((p) => p.ovr >= 88)!;
    const hofBadge = createBadge('deadeye', 'hof')!;
    const legendBadge = createBadge('deadeye', 'legend')!;
    const withHof = { ...sample, traits: [hofBadge] };
    const withLegend = { ...sample, traits: [legendBadge] };
    const vHof = evaluatePlayerValue(withHof, league.capRules.salaryCap);
    const vLegend = evaluatePlayerValue(withLegend, league.capRules.salaryCap);
    expect(vLegend).toBeGreaterThan(vHof);
  });

  it('P0-2 / P0-3 / P1-6: Checkpoint resume preserves possession, quarter fouls/BONUS, run, active takeovers, and handles empty roster safely', () => {
    const league = createInitialLeagueState('LAL');
    const lal = league.teams.LAL;
    const bos = league.teams.BOS;
    const lalRoster = Object.values(league.players).filter((p) => p.teamId === 'LAL');
    const bosRoster = Object.values(league.players).filter((p) => p.teamId === 'BOS');

    // 空名单不崩溃
    const emptySim = simulateFullGame('empty-guard', lal, bos, [], bosRoster, 123);
    expect(emptySim.events.length).toBe(0);

    // 真实比赛中找到一回合带累计团队犯规且确定进球换球权的锚点（遍历全 4 节，避免某节犯规少时误判）
    const full = simulateFullGame('cp-base', lal, bos, lalRoster, bosRoster, 54321);
    const anchorIdx = full.events.findIndex(
      (ev, i) =>
        i > 10 &&
        ev.quarter <= 4 &&
        ev.secondsRemaining > 80 &&
        ((ev.homeQuarterFouls ?? 0) >= 2 || (ev.awayQuarterFouls ?? 0) >= 2) &&
        ev.points > 0 &&
        !ev.reboundPlayerId
    );
    expect(anchorIdx).toBeGreaterThan(10);
    const anchor = full.events[anchorIdx];

    // 连续校验 10 个不同随机种子：断点续演后下一回合的球权必须严格遵守上一回合进球交换球权（0% 抛硬币误翻）！
    for (let s = 0; s < 10; s++) {
      const resumed = simulateFullGame('cp-resume', lal, bos, lalRoster, bosRoster, 9000 + s * 137, {
        quarter: anchor.quarter,
        secondsRemaining: anchor.secondsRemaining,
        homeScore: anchor.homeScore,
        awayScore: anchor.awayScore,
        quarterScores: { home: [anchor.homeScore, 0, 0, 0], away: [anchor.awayScore, 0, 0, 0] },
        pastEvents: full.events.slice(0, anchorIdx + 1),
        boxSoFar: full.finalBoxScore,
        staminaSoFar: anchor.staminaSnapshot ?? {},
        momentumSoFar: anchor.momentum ?? 0,
        dampenMomentumOnTimeout: false,
      });
      const nextEv = resumed.events[anchorIdx + 1];
      expect(nextEv).toBeDefined();
      expect(nextEv.offenseTeamId).toBe(anchor.defenseTeamId);
      expect(nextEv.homeQuarterFouls ?? 0).toBeGreaterThanOrEqual(anchor.homeQuarterFouls ?? 0);
      expect(nextEv.awayQuarterFouls ?? 0).toBeGreaterThanOrEqual(anchor.awayQuarterFouls ?? 0);
    }

    // 伤病回合必须携带 elapsedSeconds 与 staminaSnapshot
    const injuryEvents = full.events.filter((e) => e.type === 'injury');
    for (const inj of injuryEvents) {
      expect(inj.elapsedSeconds).toBeGreaterThan(0);
      expect(inj.staminaSnapshot).toBeDefined();
    }
  });

  it('P1-2 / P1-3: Blocks current-year draft-room pick swaps in both modes, clears self-swap encumbrance, and blocks R2->R1 cheap draft-night jumps', () => {
    const league = createInitialLeagueState('LAL');
    const draftLeague = { ...league, phase: 'NBA_DRAFT' as const };
    const { draftRoom, nextPicks } = createDraftRoomWithPicks(draftLeague);
    const inDraft = { ...draftLeague, draftRoom, picks: nextPicks };

    // 1. 当前选秀室当年首轮签不允许附加 isSwap（即使简易模式也不允许白嫖空头互换权）
    const curYearR1 = inDraft.picks.find(
      (pk) => pk.ownerTeamId === 'LAL' && pk.round === 1 && pk.year === inDraft.seasonYear
    );
    if (curYearR1) {
      const swapCheck = validateTrade(
        {
          teams: [
            {
              teamId: 'LAL',
              playersOut: [],
              picksOut: [{ ...curYearR1, isSwap: true }],
              cashOut: 0,
              tpeUsed: 0,
            },
            { teamId: 'CHI', playersOut: [], picksOut: [], cashOut: 0, tpeUsed: 0 },
          ],
        },
        inDraft,
        'simple'
      );
      expect(swapCheck.valid).toBe(false);
    }

    // 2. 转手给原互换权持有方时自动清除自互换负担
    const futureR1 = inDraft.picks.find(
      (pk) => pk.ownerTeamId === 'LAL' && pk.round === 1 && pk.year > inDraft.seasonYear
    )!;
    const encumbered = {
      ...inDraft,
      picks: inDraft.picks.map((pk) =>
        pk.id === futureR1.id ? { ...pk, isSwap: true, swapWithTeamId: 'CHI' } : pk
      ),
    };
    const afterTransfer = executeTrade(
      {
        teams: [
          {
            teamId: 'LAL',
            playersOut: [],
            picksOut: [{ ...futureR1, isSwap: false }],
            cashOut: 0,
            tpeUsed: 0,
          },
          { teamId: 'CHI', playersOut: [], picksOut: [], cashOut: 0, tpeUsed: 0 },
        ],
      },
      encumbered,
      'simple'
    );
    const movedPick = afterTransfer.picks.find((pk) => pk.id === futureR1.id)!;
    expect(movedPick.ownerTeamId).toBe('CHI');
    expect(movedPick.isSwap).toBe(false);
    expect(movedPick.swapWithTeamId).toBeUndefined();

    // 3. 选秀夜次轮签估值修正（#31 <= 68）且禁止仅用次轮签从 #31 跳升至首轮 #20
    expect(estimateDraftPickSlotValue(31)).toBe(68);
    expect(estimateDraftPickSlotValue(60)).toBeLessThan(35);
    const userOnlyR2League = {
      ...inDraft,
      picks: inDraft.picks.filter(
        (pk) => !(pk.ownerTeamId === 'LAL' && pk.round === 1 && pk.year > inDraft.seasonYear)
      ),
      draftRoom: {
        ...inDraft.draftRoom,
        orderTeamIds: inDraft.draftRoom.orderTeamIds.map((tid, idx) =>
          idx === 30 ? 'LAL' : tid === 'LAL' ? 'DET' : tid
        ),
      },
    };
    const jumpRes = tradeDraftNightPick(userOnlyR2League, 19); // 尝试用 #31 + 次轮签换首轮 #20
    expect(jumpRes.ok).toBe(false);
  });

  it('P1-4 / P1-5 / P1-11 / P1-2(UI): Modern prospect dedup, offseason extension rolls completed year, mid-season schedule <= 04-15, and playoff gameId idempotency', () => {
    const league = createInitialLeagueState('BOS');

    // 1. 连续 15 届 2028-2042 新秀池零现役重名
    const existing = new Set<string>(
      Object.values(league.players).flatMap((p) => [p.name, p.englishName.toLowerCase()])
    );
    for (let yr = 2028; yr <= 2042; yr++) {
      const cls = generateModernProspectClass(yr, 12, existing);
      for (const p of cls) {
        expect(existing.has(p.englishName.toLowerCase())).toBe(false);
        existing.add(p.name);
        existing.add(p.englishName.toLowerCase());
      }
    }

    // 2. 休赛期提前续约跨季正常推进已打完的本季合同，不凭空多送 1 年旧薪资幽灵年
    const targetPlayer = Object.values(league.players).find(
      (p) => p.teamId === 'BOS' && p.contract.yearsRemaining === 2
    )!;
    const offseasonLeague = {
      ...league,
      phase: 'NBA_DRAFT' as const,
      currentDate: '2027-06-25',
    };
    const extRes = extendPlayerContract(
      offseasonLeague,
      targetPlayer.id,
      2,
      Math.max(targetPlayer.contract.currentSalary, 30_000_000)
    );
    expect(extRes.ok).toBe(true);
    expect(extRes.league.players[targetPlayer.id].contract.isExtension).toBe(true);
    expect(extRes.league.players[targetPlayer.id].contract.yearsRemaining).toBe(4);
    const nextSeason = draftAndStartNextSeason(extRes.league);
    // 已完成 2026-27 赛季后，4 年合同跨入新季必须剩 3 年而非 4 年！
    expect(nextSeason.players[targetPlayer.id].contract.yearsRemaining).toBe(3);

    // 3. 季中 3 月 10 日重建剩余 32 场赛程全部落在 04-15 当日或之前，永不越界卡死 advanceDays
    const lateSchedule = buildFull82Schedule('BOS', Object.keys(league.teams), 2026, 50, '2027-03-10');
    expect(lateSchedule.length).toBe(32);
    expect(lateSchedule.every((g) => g.date <= '2027-04-15')).toBe(true);

    // 4. 季后赛单场记账幂等防双击：同一 sim.gameId 调用两次仅记 1 胜
    const poLeague = {
      ...league,
      phase: 'PLAYOFFS' as const,
      playoffs: {
        seasonYear: 2027,
        currentRound: 1 as const,
        series: [
          {
            id: 'e-r1-1',
            round: 1 as const,
            conference: 'East' as const,
            higherSeedId: 'BOS',
            lowerSeedId: 'CHI',
            higherSeedRank: 1,
            lowerSeedRank: 8,
            higherWins: 0,
            lowerWins: 0,
            gameLogs: [],
          },
        ],
      },
    };
    const poSim = simulateFullGame(
      'e-r1-1-g1',
      league.teams.BOS,
      league.teams.CHI,
      Object.values(league.players).filter((p) => p.teamId === 'BOS'),
      Object.values(league.players).filter((p) => p.teamId === 'CHI'),
      8888
    );
    const once = recordSinglePlayoffGame(poLeague, 'e-r1-1', poSim);
    const twice = recordSinglePlayoffGame(once, 'e-r1-1', poSim);
    const s = twice.playoffs!.series[0];
    expect(s.higherWins + s.lowerWins).toBe(1);
    expect(s.gameLogs?.length).toBe(1);
  });

  it('SimCast Realism: 100% Day-1 portrait coverage, structured NBA stint rotations, and foul/2-FT/rebound/shotStyle telemetry', () => {
    const league = createInitialLeagueState('LAL');
    const players = Object.values(league.players);

    // 1. 现役 30 队 360 名球员 100% 拥有本地已校验真实头像（零缺失/零空白剪影）
    const missingPortraits = players
      .filter((p) => getPlayerPortraitUrl(p.englishName, false) === null)
      .map((p) => p.englishName);
    expect(missingPortraits).toEqual([]);
    // 传奇球星补全验证（奥尼尔等原缺口已补齐）
    expect(getPlayerPortraitUrl("Shaquille O'Neal", false)).toBe('/assets/players/shaquille-oneal.png');

    // 2. 真实 NBA 段落轮换（告别逐回合高频闪换，同时保证明确换人记录与替补出场时间）
    const lal = league.teams.LAL;
    const bos = league.teams.BOS;
    const lalRoster = players.filter((p) => p.teamId === 'LAL');
    const bosRoster = players.filter((p) => p.teamId === 'BOS');
    const sim = simulateFullGame('stint-rot-check', lal, bos, lalRoster, bosRoster, 4242);

    let lalSubWindows = 0;
    let bosSubWindows = 0;
    let q4LateSubWindows = 0;
    let prevLalIds = new Set<string>();
    let prevBosIds = new Set<string>();

    for (const ev of sim.events) {
      const curLalIds = new Set((ev.homeOnCourt ?? []).map((p) => p.id));
      const curBosIds = new Set((ev.awayOnCourt ?? []).map((p) => p.id));
      if (prevLalIds.size === 5) {
        const lalChanged = [...curLalIds].some((id) => !prevLalIds.has(id));
        const bosChanged = [...curBosIds].some((id) => !prevBosIds.has(id));
        if (lalChanged) lalSubWindows += 1;
        if (bosChanged) bosSubWindows += 1;
        if (ev.quarter === 4 && ev.secondsRemaining <= 120 && (lalChanged || bosChanged)) {
          q4LateSubWindows += 1;
        }
      }
      if (ev.substitutions && ev.substitutions.length > 0) {
        for (const sub of ev.substitutions) {
          const teamSet = sub.teamId === lal.id ? curLalIds : curBosIds;
          expect(teamSet.has(sub.inPlayer.id)).toBe(true);
          expect(teamSet.has(sub.outPlayer.id)).toBe(false);
        }
      }
      prevLalIds = curLalIds;
      prevBosIds = curBosIds;
    }

    expect(lalSubWindows).toBeGreaterThanOrEqual(5);
    expect(lalSubWindows).toBeLessThanOrEqual(35);
    expect(bosSubWindows).toBeGreaterThanOrEqual(5);
    expect(bosSubWindows).toBeLessThanOrEqual(35);
    expect(q4LateSubWindows).toBeLessThanOrEqual(3);

    const lalPlayed = Object.values(sim.finalBoxScore).filter(
      (b) => b.teamId === lal.id && b.minutesPlayed >= 1
    );
    const bosPlayed = Object.values(sim.finalBoxScore).filter(
      (b) => b.teamId === bos.id && b.minutesPlayed >= 1
    );
    expect(lalPlayed.length).toBeGreaterThanOrEqual(8);
    expect(bosPlayed.length).toBeGreaterThanOrEqual(8);

    // 3. 犯规、两次独立罚球、篮板与招牌投篮动作元数据完整，供 3D 播报精准演出
    const ftEvents = sim.events.filter((e) => e.type === 'free-throws');
    expect(ftEvents.length).toBeGreaterThan(5);
    for (const ft of ftEvents) {
      expect(ft.ftResults).toBeDefined();
      expect(ft.ftResults!.length).toBe(2);
      expect(ft.ftResults![0] + ft.ftResults![1]).toBe(ft.points);
      expect(ft.foulPlayerName).toBeTruthy();
      expect(ft.foulCountAfter ?? 0).toBeGreaterThanOrEqual(1);
    }

    const missEvents = sim.events.filter((e) => e.type === 'three-miss' || e.type === 'two-miss');
    expect(missEvents.length).toBeGreaterThan(20);
    for (const miss of missEvents) {
      expect(miss.reboundType === 'offensive' || miss.reboundType === 'defensive').toBe(true);
      expect(miss.rebounderName).toBeTruthy();
    }

    const shotStyleCount = sim.events.filter((e) => Boolean(e.shotStyle)).length;
    expect(shotStyleCount).toBeGreaterThan(40);

    // 4. 模拟引擎 ↔ 动画引擎空间因果契约不变量（遍历多场校验：绝不允许前场抢断/前场板/后场板逆向回传后场！）
    let stealTransitions = 0;
    let orebTransitions = 0;
    let drebTransitions = 0;
    for (let seedOffset = 0; seedOffset < 6; seedOffset++) {
      const g = simulateFullGame(`spatial-check-${seedOffset}`, lal, bos, lalRoster, bosRoster, 7000 + seedOffset * 97);
      for (let i = 0; i < g.events.length; i++) {
        const ev = g.events[i];
        expect(ev.startCourtX).toBeDefined();
        expect(ev.outletCourtX).toBeDefined();
        expect(ev.endCourtX).toBeDefined();

        const attackRight = ev.offenseTeamId === lal.id;
        // 同节连续回合空间严格承接（前一回合终点 === 下一回合起点，仅底线发球/边线死球可调整 Y）
        if (i > 0 && g.events[i - 1].quarter === ev.quarter && ev.transitionType !== 'tipoff') {
          const prev = g.events[i - 1];
          if (
            ev.transitionType === 'after-steal' ||
            ev.transitionType === 'after-oreb' ||
            ev.transitionType === 'after-dreb' ||
            ev.transitionType === 'after-block'
          ) {
            expect(ev.startCourtX).toBe(prev.endCourtX);
            expect(ev.startCourtY).toBe(prev.endCourtY);
          }
        }

        // 不变量 A：生断转换（after-steal）接球点必须严格沿进攻方向推进或原地直推，绝不允许前场抢断往后场回传！
        if (ev.transitionType === 'after-steal') {
          stealTransitions += 1;
          if (attackRight) {
            expect(ev.outletCourtX!).toBeGreaterThanOrEqual(ev.startCourtX!);
          } else {
            expect(ev.outletCourtX!).toBeLessThanOrEqual(ev.startCourtX!);
          }
        }

        // 不变量 B：前场进攻篮板（after-oreb）起点与分球接应点全部严格留在进攻前场，绝不回传过中线违例！
        if (ev.transitionType === 'after-oreb') {
          orebTransitions += 1;
          if (attackRight) {
            expect(ev.startCourtX!).toBeGreaterThanOrEqual(52);
            expect(ev.outletCourtX!).toBeGreaterThanOrEqual(52);
          } else {
            expect(ev.startCourtX!).toBeLessThanOrEqual(48);
            expect(ev.outletCourtX!).toBeLessThanOrEqual(48);
          }
        }

        // 不变量 C：防守篮板与盖帽收球出球（after-dreb / after-block）严格沿进攻方向前传！
        if (ev.transitionType === 'after-dreb' || ev.transitionType === 'after-block') {
          drebTransitions += 1;
          if (attackRight) {
            expect(ev.outletCourtX!).toBeGreaterThan(ev.startCourtX!);
          } else {
            expect(ev.outletCourtX!).toBeLessThan(ev.startCourtX!);
          }
        }
      }
    }
    expect(stealTransitions).toBeGreaterThan(10);
    expect(orebTransitions).toBeGreaterThan(10);
    expect(drebTransitions).toBeGreaterThan(40);

    // 5. 回合内多拍战术脚本（tacticalScript）+ 防守体系联动 + 场上球员英文名（球星签名动作映射）不变量校验
    let multiBeatPnR = 0;
    let multiBeatMotion = 0;
    let fastBreakBeats = 0;
    for (const ev of sim.events) {
      expect(ev.defenseScheme).toBeTruthy();
      for (const p of [...(ev.homeOnCourt ?? []), ...(ev.awayOnCourt ?? [])]) {
        expect(p.englishName && p.englishName.length > 2).toBe(true);
      }
      if (ev.tacticalScript && ev.tacticalScript.length > 0) {
        const offOnCourt = new Set(
          (ev.offenseTeamId === lal.id ? ev.homeOnCourt : ev.awayOnCourt)?.map((p) => p.id) ?? []
        );
        const attackRight = ev.offenseTeamId === lal.id;
        for (const beat of ev.tacticalScript) {
          expect(offOnCourt.has(beat.fromPlayerId)).toBe(true);
          expect(offOnCourt.has(beat.toPlayerId)).toBe(true);
          if (beat.helperPlayerId) {
            expect(offOnCourt.has(beat.helperPlayerId)).toBe(true);
          }
          if (beat.type === 'fastbreak-split') {
            fastBreakBeats += 1;
            if (attackRight) {
              expect(beat.toX).toBeGreaterThanOrEqual(beat.fromX);
            } else {
              expect(beat.toX).toBeLessThanOrEqual(beat.fromX);
            }
          }
        }
        if (ev.playCall === 'pick-and-roll' && ev.tacticalScript.length === 2) multiBeatPnR += 1;
        if (
          (ev.playCall === 'five-out-motion' || ev.playCall === 'horns-set') &&
          ev.tacticalScript.length === 2
        ) {
          multiBeatMotion += 1;
        }
      }
    }
    expect(multiBeatPnR + multiBeatMotion).toBeGreaterThan(30);
    expect(fastBreakBeats).toBeGreaterThan(5);
  });

  it('Wave 1–3 Regression: Fixed NBA person IDs, era/random jersey dedup, and Legend PlayerCard2K team & badge truth', () => {
    // 1. 升级后的 5 名名宿/自由球员头像解析精确验证（全部已离线落地至本地高清头像库，含维基/BBGM 经典老照片与官方透明 PNG）
    expect(getPlayerPortraitUrl('Patrick Ewing', true)).toBe('/assets/players/legend-patrickewing.jpg');
    expect(getPlayerPortraitUrl('Nick Smith Jr.', true)).toBe('/assets/players/nick-smith-jr.png');
    expect(getPlayerPortraitUrl('Darnell Hillman', true)).toBe('/assets/players/darnell-hillman.jpg');
    expect(getPlayerPortraitUrl('Chris Ford', true)).toBe('/assets/players/chris-ford.jpg');
    expect(getPlayerPortraitUrl('Eddie Johnson', true)).toBe('/assets/players/eddie-johnson.jpg');

    // 2. 历史纪元（1984）与随机平行宇宙均保证 30 队队内零重复球衣号码
    const era84 = createEraLeagueState(1984, 'CHI');
    const chaos = createRandomNbaUniverse('BOS', 'parallel-chaos', 2027);
    for (const universe of [era84, chaos]) {
      for (const team of Object.values(universe.teams)) {
        const jerseys = Object.values(universe.players)
          .filter((p) => p.teamId === team.id)
          .map((p) => p.jersey);
        expect(new Set(jerseys).size).toBe(jerseys.length);
      }
    }

    // 3. 传奇球员卡归属主队与徽章数严格对齐引擎真相（34/106 名宿不再错挂首个效力队，传奇徽章上限 ≤ 3 且 <95 必为 0）
    const checkLegendTeam = (eng: string, expectedTeam: string) => {
      const lg = HISTORICAL_PLAYERS.find((h) => h.englishName === eng);
      expect(lg).toBeDefined();
      const card = buildCardDataFromLegend(lg!);
      expect(card.teamAbbr).toBe(expectedTeam);
    };
    checkLegendTeam("Shaquille O'Neal", 'LAL');
    checkLegendTeam('Kareem Abdul-Jabbar', 'LAL');
    checkLegendTeam('LeBron James', 'LAL');
    checkLegendTeam('James Harden', 'HOU');
    checkLegendTeam('Shai Gilgeous-Alexander', 'OKC');

    for (const lg of HISTORICAL_PLAYERS) {
      const card = buildCardDataFromLegend(lg);
      expect(card.badgeCounts.legend).toBeLessThanOrEqual(3);
      if (lg.peakOvr < 95) {
        expect(card.badgeCounts.legend).toBe(0);
      }
      const badgeSum =
        card.badgeCounts.legend +
        card.badgeCounts.hof +
        card.badgeCounts.gold +
        card.badgeCounts.silver +
        card.badgeCounts.bronze;
      expect(badgeSum).toBe(card.totalBadges);
    }
  });

  it('Wave 1 CBA Regression: Pending option poaching protection, annualSalaries padding, 1-year stretch lock, and save payload validation', () => {
    const league = createInitialLeagueState('LAL');
    const target = Object.values(league.players).find((p) => p.teamId === 'LAL')!;

    // 1. resolvePendingOption 执行选项时强制补齐 annualSalaries 长度 === yearsRemaining
    const shortContractLeague = {
      ...league,
      phase: 'NBA_DRAFT' as const,
      players: {
        ...league.players,
        [target.id]: {
          ...target,
          contract: {
            ...target.contract,
            yearsRemaining: 1,
            annualSalaries: [target.contract.currentSalary],
            teamOption: true,
            playerOption: false,
          },
        },
      },
      pendingOptions: [
        {
          playerId: target.id,
          playerName: target.name,
          teamId: 'LAL',
          optionType: 'team' as const,
          salary: target.contract.currentSalary,
          ovr: target.ovr,
          age: target.age,
          resolved: false,
        },
      ],
    };
    const exercised = resolvePendingOption(shortContractLeague, target.id, 'exercised');
    const updatedTarget = exercised.league.players[target.id];
    expect(updatedTarget.contract.yearsRemaining).toBe(2);
    expect(updatedTarget.contract.annualSalaries.length).toBe(2);

    // 2. advanceAiFreeAgencyDay 绝不挖走仍在 pendingOptions 未决队列中的球员
    const poachTrapLeague = {
      ...shortContractLeague,
      freeAgents: [
        {
          id: `fa-trap-${target.id}`,
          sourcePlayerId: target.id,
          name: target.name,
          englishName: target.englishName,
          position: target.position,
          age: target.age,
          ovr: 90,
          pot: 92,
          archetype: target.archetype,
          askingSalary: 3_000_000,
          yearsDesired: 2,
          isRFA: false,
          formerTeamId: 'LAL',
          ratings: target.ratings,
          traitIds: [],
        },
      ],
    };
    const faDayRes = advanceAiFreeAgencyDay(poachTrapLeague);
    expect(faDayRes.signedCount).toBe(0);
    expect(faDayRes.league.players[target.id]?.teamId).toBe('LAL');

    // 3. 1 年到期合同延伸裁员只能按 1 季计死钱（不可拉长至 3 季逃避当季薪资）；2 年合同按 3 季延伸
    const oneYrRes = waivePlayerWithStretch(shortContractLeague, target.id);
    expect(oneYrRes.ok).toBe(true);
    expect(oneYrRes.league.teams.LAL.deadCapSchedule?.length).toBe(1);

    const twoYrPlayer = Object.values(league.players).find(
      (p) => p.teamId === 'LAL' && p.id !== target.id
    )!;
    const twoYrLeague = {
      ...league,
      players: {
        ...league.players,
        [twoYrPlayer.id]: {
          ...twoYrPlayer,
          contract: {
            ...twoYrPlayer.contract,
            yearsRemaining: 2,
            annualSalaries: [12_000_000, 12_600_000],
          },
        },
      },
    };
    const twoYrRes = waivePlayerWithStretch(twoYrLeague, twoYrPlayer.id);
    expect(twoYrRes.ok).toBe(true);
    expect(twoYrRes.league.teams.LAL.deadCapSchedule?.length).toBe(3);

    // 4. 损坏的存档 JSON（缺 luxuryTax / tactics / ratings）被 parseSavePayload 严厉拦截
    const validRaw = serializeSavePayload({
      version: 1,
      mode: 'pro',
      league,
      tradeHistory: [],
    });
    expect(parseSavePayload(validRaw).league.userTeamId).toBe('LAL');

    const badCap = JSON.parse(validRaw);
    delete badCap.league.capRules.luxuryTax;
    expect(() => parseSavePayload(JSON.stringify(badCap))).toThrow();

    const badTactics = JSON.parse(validRaw);
    delete badTactics.league.teams.LAL.tactics;
    expect(() => parseSavePayload(JSON.stringify(badTactics))).toThrow();
  });

  it('Wave 1 SimEngine Regression: Timeout lineup substitution immediately takes the court even during Q2 benchWindow', () => {
    const league = createInitialLeagueState('LAL');
    const lal = league.teams.LAL;
    const bos = league.teams.BOS;
    const lalRoster = Object.values(league.players).filter((p) => p.teamId === 'LAL');
    const bosRoster = Object.values(league.players).filter((p) => p.teamId === 'BOS');

    const baseSim = simulateFullGame('to-sub-base', lal, bos, lalRoster, bosRoster, 31415);
    // 精确落点在 Q2 benchWindow（secondsRemaining 360~560）
    const anchorIdx = baseSim.events.findIndex(
      (ev, i) => i > 20 && ev.quarter === 2 && ev.secondsRemaining >= 360 && ev.secondsRemaining <= 560
    );
    expect(anchorIdx).toBeGreaterThan(20);
    const anchor = baseSim.events[anchorIdx];
    const onCourtIds = new Set((anchor.homeOnCourt ?? []).map((p) => p.id));

    // 挑选一名当前不在场上的健康替补球员，在暂停期间将其换入首发 PG 槽位
    const freshSub = lalRoster.find(
      (p) => !onCourtIds.has(p.id) && !(p.injury && !p.injury.playable)
    )!;
    expect(freshSub).toBeDefined();

    const patchedHome = {
      ...lal,
      tactics: {
        ...lal.tactics,
        startingLineup: {
          ...lal.tactics.startingLineup,
          PG: freshSub.id,
        },
        rotationMinutes: {
          ...lal.tactics.rotationMinutes,
          [freshSub.id]: 34,
        },
      },
    };

    const resumed = simulateFullGame('to-sub-resumed', patchedHome, bos, lalRoster, bosRoster, 31415, {
      quarter: anchor.quarter,
      secondsRemaining: anchor.secondsRemaining,
      homeScore: anchor.homeScore,
      awayScore: anchor.awayScore,
      quarterScores: { home: [anchor.homeScore, 0, 0, 0], away: [anchor.awayScore, 0, 0, 0] },
      pastEvents: baseSim.events.slice(0, anchorIdx + 1),
      boxSoFar: baseSim.finalBoxScore,
      staminaSoFar: { ...(anchor.staminaSnapshot ?? {}), [freshSub.id]: 92 },
      momentumSoFar: anchor.momentum ?? 0,
      dampenMomentumOnTimeout: true,
    });

    const nextEv = resumed.events[anchorIdx + 1];
    expect(nextEv).toBeDefined();
    expect((nextEv.homeOnCourt ?? []).some((p) => p.id === freshSub.id)).toBe(true);
  });
});

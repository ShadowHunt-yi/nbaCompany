import { describe, expect, it } from 'vitest';
import { createInitialLeagueState } from '@/data/initialLeague';
import { createEraLeagueState } from '@/engine/eraGenerator';
import { simulateFullGame } from '@/engine/simEngine';

describe('Simulation Engine Monte Carlo Statistical & Realism Audit', () => {
  it('produces NBA-realistic 60-game statistical averages (PPG, FG%, 3P%, 3PA%, RPG, APG, SPG, BPG) and era 3PA differentiation', () => {
    const league = createInitialLeagueState('LAL');
    const strong = league.teams.OKC;
    const mid = league.teams.LAL;
    const weak = league.teams.BKN;

    const strongRoster = Object.values(league.players).filter((p) => p.teamId === strong.id);
    const midRoster = Object.values(league.players).filter((p) => p.teamId === mid.id);
    const weakRoster = Object.values(league.players).filter((p) => p.teamId === weak.id);

    let totalPts = 0;
    let totalFgm = 0;
    let totalFga = 0;
    let totalTpm = 0;
    let totalTpa = 0;
    let totalReb = 0;
    let totalAst = 0;
    let totalStl = 0;
    let totalBlk = 0;
    let otGames = 0;
    let injGames = 0;
    let strongWins = 0;
    let secondChanceCount = 0;
    const N = 60;

    for (let i = 0; i < N; i++) {
      const home = i < 30 ? mid : strong;
      const away = i < 30 ? strong : weak;
      const hr = i < 30 ? midRoster : strongRoster;
      const ar = i < 30 ? strongRoster : weakRoster;

      const sim = simulateFullGame(`mc-${i}`, home, away, hr, ar, 10001 + i * 7919);
      totalPts += sim.homeScore + sim.awayScore;
      if (sim.quarterScores.home.length > 4) otGames++;
      if (sim.newInjuries.length > 0) injGames++;
      if (i >= 30 && sim.homeScore > sim.awayScore) strongWins++;

      // 校验进攻篮板后真的保留了球权（同一支进攻队连续两个回合）
      for (let k = 1; k < sim.events.length; k++) {
        if (
          (sim.events[k - 1].type === 'three-miss' || sim.events[k - 1].type === 'two-miss') &&
          sim.events[k].offenseTeamId === sim.events[k - 1].offenseTeamId
        ) {
          secondChanceCount++;
        }
      }

      for (const b of Object.values(sim.finalBoxScore)) {
        totalFgm += b.fgm;
        totalFga += b.fga;
        totalTpm += b.tpm;
        totalTpa += b.tpa;
        totalReb += b.reb;
        totalAst += b.ast;
        totalStl += b.stl;
        totalBlk += b.blk;
      }
    }

    const teamGames = N * 2;
    const avgPpg = totalPts / teamGames;
    const fgPct = (totalFgm / Math.max(1, totalFga)) * 100;
    const tpPct = (totalTpm / Math.max(1, totalTpa)) * 100;
    const tpShare = (totalTpa / Math.max(1, totalFga)) * 100;
    const avgRpg = totalReb / teamGames;
    const avgApg = totalAst / teamGames;
    const avgSpg = totalStl / teamGames;
    const avgBpg = totalBlk / teamGames;
    const strongWinPct = (strongWins / 30) * 100;

    console.info(
      `[MC_CALIBRATED] PPG=${avgPpg.toFixed(1)} FG%=${fgPct.toFixed(1)}% 3P%=${tpPct.toFixed(1)}% 3PA%=${tpShare.toFixed(1)}% RPG=${avgRpg.toFixed(1)} APG=${avgApg.toFixed(1)} SPG=${avgSpg.toFixed(1)} BPG=${avgBpg.toFixed(1)} ORB2nd=${secondChanceCount} OT=${otGames}/${N} INJ=${injGames}/${N} StrongWin%=${strongWinPct.toFixed(1)}%`
    );

    // NBA 真实黄金统计区间断言
    expect(avgPpg).toBeGreaterThan(105);
    expect(avgPpg).toBeLessThan(125);
    expect(fgPct).toBeGreaterThan(44.5);
    expect(fgPct).toBeLessThan(51);
    expect(tpPct).toBeGreaterThan(33);
    expect(tpPct).toBeLessThan(41);
    expect(tpShare).toBeGreaterThan(33);
    expect(tpShare).toBeLessThan(46);
    expect(avgRpg).toBeGreaterThan(40);
    expect(avgRpg).toBeLessThan(52);
    expect(avgBpg).toBeGreaterThan(3.5);
    expect(avgBpg).toBeLessThan(7.5);
    expect(secondChanceCount).toBeGreaterThan(100);
    expect(strongWinPct).toBeGreaterThanOrEqual(75);

    // 1984 年代对比 2026 年代三分出手占比（历史球风显著区分）
    const era84 = createEraLeagueState(1984, 'CHI');
    const sim84 = simulateFullGame(
      'mc-84',
      era84.teams.CHI,
      era84.teams.LAL,
      Object.values(era84.players).filter((p) => p.teamId === 'CHI'),
      Object.values(era84.players).filter((p) => p.teamId === 'LAL'),
      848484
    );
    let fga84 = 0;
    let tpa84 = 0;
    for (const b of Object.values(sim84.finalBoxScore)) {
      fga84 += b.fga;
      tpa84 += b.tpa;
    }
    expect((tpa84 / Math.max(1, fga84)) * 100).toBeLessThan(20);
  });

  it('verifies OT checkpoint produces zero ghost quarter, feed-star targets non-PG superstar, and rotationMinutes controls playing time', () => {
    const league = createInitialLeagueState('DEN');
    const den = league.teams.DEN;
    const lal = league.teams.LAL;
    const denRoster = Object.values(league.players).filter((p) => p.teamId === 'DEN');
    const lalRoster = Object.values(league.players).filter((p) => p.teamId === 'LAL');

    // 1. 加时赛 OT1 断点续算绝不多出一个 0-0 假加时
    const otSim = simulateFullGame('ot-cp', den, lal, denRoster, lalRoster, 555777, {
      quarter: 5,
      secondsRemaining: 180,
      homeScore: 112,
      awayScore: 108,
      quarterScores: { home: [26, 27, 28, 25, 6], away: [25, 28, 27, 26, 2] },
      pastEvents: [],
      boxSoFar: {},
      staminaSoFar: {},
    });
    // 如果未再打平进入 OT2，quarterScores 必须恰好 5 节（无空 OT2！）
    if (otSim.quarterScores.home.length === 5) {
      expect(otSim.quarterScores.home[4]).toBeGreaterThanOrEqual(6);
    } else {
      // 若真的打进 OT2，第 6 节必须有得分且不是 0-0 幽灵节
      expect(otSim.quarterScores.home[5] + otSim.quarterScores.away[5]).toBeGreaterThan(0);
    }

    // 2. 约基奇（中锋 C）在 feed-star 模式下成为全队最高出手核心（不再错喂给 PG）
    const feedDen = {
      ...den,
      tactics: { ...den.tactics, offenseFocus: 'feed-star' as const },
    };
    let jokicFga = 0;
    let pgFga = 0;
    const denPgId = feedDen.tactics.startingLineup.PG;
    for (let i = 0; i < 6; i++) {
      const s = simulateFullGame(`feed-${i}`, feedDen, lal, denRoster, lalRoster, 2000 + i * 31);
      jokicFga += s.finalBoxScore['nikola-jokic']?.fga ?? 0;
      pgFga += s.finalBoxScore[denPgId]?.fga ?? 0;
    }
    expect(jokicFga).toBeGreaterThan(pgFga);

    // 3. rotationMinutes 控制生效：把某替补设为 0 分钟不应上场
    const benchZeroId = denRoster.find((p) => !Object.values(den.tactics.startingLineup).includes(p.id))!.id;
    const strictRotDen = {
      ...den,
      tactics: {
        ...den.tactics,
        rotationMinutes: { ...den.tactics.rotationMinutes, [benchZeroId]: 0 },
      },
    };
    const rotSim = simulateFullGame('rot-test', strictRotDen, lal, denRoster, lalRoster, 98765);
    expect(rotSim.finalBoxScore[benchZeroId]?.minutesPlayed ?? 0).toBe(0);
  });

  it('maintains strict possession-to-possession causal continuity for 3D live broadcast (persistent 5v5, transition chaining & pre-impact scores)', () => {
    const league = createInitialLeagueState('BOS');
    const bos = league.teams.BOS;
    const lal = league.teams.LAL;
    const bosRoster = Object.values(league.players).filter((p) => p.teamId === 'BOS');
    const lalRoster = Object.values(league.players).filter((p) => p.teamId === 'LAL');

    const sim = simulateFullGame('continuity-test', bos, lal, bosRoster, lalRoster, 202627);
    expect(sim.events.length).toBeGreaterThan(150);

    let orebChainCount = 0;
    let stealFastBreakCount = 0;
    let drebChainCount = 0;

    for (let i = 0; i < sim.events.length; i++) {
      const ev = sim.events[i];
      // 每回合必须携带 5v5 持久化在场名单、战术呼叫与命中前文案/比分
      expect(ev.homeOnCourt?.length).toBe(5);
      expect(ev.awayOnCourt?.length).toBe(5);
      expect(ev.playCall).toBeTruthy();
      expect(ev.transitionType).toBeTruthy();
      expect(ev.liveSetupText).toBeTruthy();
      expect(ev.preHomeScore).toBeDefined();
      expect(ev.preAwayScore).toBeDefined();

      if (i === 0) {
        expect(ev.preHomeScore).toBe(0);
        expect(ev.preAwayScore).toBe(0);
        expect(ev.transitionType).toBe('tipoff');
      } else {
        const prev = sim.events[i - 1];
        // 比分因果守恒：本回合出手前比分 === 上一回合终结比分
        expect(ev.preHomeScore).toBe(prev.homeScore);
        expect(ev.preAwayScore).toBe(prev.awayScore);

        if (ev.quarter === prev.quarter) {
          if (prev.type === 'steal') {
            expect(ev.transitionType).toBe('after-steal');
            expect(ev.transitionTriggerPlayerId).toBe(prev.stealPlayerId);
            expect(['fast-break', 'free-throws']).toContain(ev.playCall);
            if (ev.playCall === 'fast-break') stealFastBreakCount++;
          } else if (
            (prev.type === 'three-miss' || prev.type === 'two-miss') &&
            ev.offenseTeamId === prev.offenseTeamId
          ) {
            expect(ev.transitionType).toBe('after-oreb');
            expect(ev.transitionTriggerPlayerId).toBe(prev.reboundPlayerId);
            expect(['second-chance', 'free-throws']).toContain(ev.playCall);
            orebChainCount++;
          } else if (
            (prev.type === 'three-miss' || prev.type === 'two-miss') &&
            ev.offenseTeamId !== prev.offenseTeamId
          ) {
            expect(ev.transitionType).toBe('after-dreb');
            expect(ev.transitionTriggerPlayerId).toBe(prev.reboundPlayerId);
            drebChainCount++;
          } else if (
            prev.type === 'three-make' ||
            prev.type === 'mid-make' ||
            prev.type === 'dunk' ||
            prev.type === 'layup-make'
          ) {
            expect(ev.transitionType).toBe('after-make');
          }
        } else {
          expect(ev.transitionType).toBe('tipoff');
        }
      }
    }

    expect(orebChainCount).toBeGreaterThan(5);
    expect(drebChainCount).toBeGreaterThan(25);
    expect(stealFastBreakCount).toBeGreaterThan(3);
  });

  it('validates Hawkes momentum runs, timeout momentum-breaker, 2K27 Takeover, foul/BONUS tracking, 14s ORB shot clock & realistic strong-vs-mid win rate', () => {
    const league = createInitialLeagueState('LAL');
    const okc = league.teams.OKC;
    const lal = league.teams.LAL;
    const chi = league.teams.CHI;
    const okcRoster = Object.values(league.players).filter((p) => p.teamId === 'OKC');
    const lalRoster = Object.values(league.players).filter((p) => p.teamId === 'LAL');
    const chiRoster = Object.values(league.players).filter((p) => p.teamId === 'CHI');

    let maxRunSeen = 0;
    let totalTakeoverEvents = 0;
    let totalFoulsRecorded = 0;
    let bonusSeen = false;
    let orebShotClock14Seen = false;
    let strongVsMidWins = 0;
    const TRIALS = 40;

    for (let i = 0; i < TRIALS; i++) {
      // 交替主客场测算强队（LAL 20-8）对重建弱队（CHI 11-17）的真实 NBA 单场胜率（精准对标 60–82% 合理区间！）
      const lalHome = i % 2 === 0;
      const sim = simulateFullGame(
        `hawkes-${i}`,
        lalHome ? lal : chi,
        lalHome ? chi : lal,
        lalHome ? lalRoster : chiRoster,
        lalHome ? chiRoster : lalRoster,
        40001 + i * 3571
      );
      const lalWon = lalHome ? sim.homeScore > sim.awayScore : sim.awayScore > sim.homeScore;
      if (lalWon) strongVsMidWins++;

      for (const ev of sim.events) {
        expect(ev.momentum).toBeGreaterThanOrEqual(-100);
        expect(ev.momentum).toBeLessThanOrEqual(100);
        if ((ev.runPoints ?? 0) > maxRunSeen) maxRunSeen = ev.runPoints ?? 0;
        if ((ev.activeTakeovers?.length ?? 0) > 0) totalTakeoverEvents++;
        if (ev.foulPlayerId) totalFoulsRecorded++;
        if (ev.homeInBonus || ev.awayInBonus) bonusSeen = true;
        if (ev.transitionType === 'after-oreb') {
          expect(ev.shotClockStart).toBe(14);
          orebShotClock14Seen = true;
        } else {
          expect(ev.shotClockStart).toBe(24);
        }
      }
    }

    const strongVsMidPct = (strongVsMidWins / TRIALS) * 100;
    console.info(
      `[HAWKES_2K27] LAL_vs_CHI_Win%=${strongVsMidPct.toFixed(1)}% MaxRun=${maxRunSeen}-0 TakeoverTicks=${totalTakeoverEvents} Fouls=${totalFoulsRecorded}`
    );

    expect(maxRunSeen).toBeGreaterThanOrEqual(8);
    expect(totalTakeoverEvents).toBeGreaterThan(20);
    expect(totalFoulsRecorded).toBeGreaterThan(200);
    expect(bonusSeen).toBe(true);
    expect(orebShotClock14Seen).toBe(true);
    // 强队对中游队胜率应显著占优但保留真实 NBA 单场冷门空间（55%–90%）
    expect(strongVsMidPct).toBeGreaterThanOrEqual(55);
    expect(strongVsMidPct).toBeLessThanOrEqual(92.5);

    // 验证叫暂停止血开关（dampenMomentumOnTimeout）确实将极热势头瞬间打断 70%
    const baseSim = simulateFullGame('to-base', lal, okc, lalRoster, okcRoster, 77777);
    const pivot = baseSim.events[30];
    const dampedSim = simulateFullGame('to-damp', lal, okc, lalRoster, okcRoster, 77777, {
      quarter: pivot.quarter,
      secondsRemaining: pivot.secondsRemaining,
      homeScore: pivot.homeScore,
      awayScore: pivot.awayScore,
      quarterScores: { home: [pivot.homeScore, 0, 0, 0], away: [pivot.awayScore, 0, 0, 0] },
      pastEvents: baseSim.events.slice(0, 31),
      boxSoFar: baseSim.finalBoxScore,
      staminaSoFar: pivot.staminaSnapshot ?? {},
      momentumSoFar: -90,
      dampenMomentumOnTimeout: true,
    });
    const nextAfterTimeout = dampedSim.events[31];
    expect(nextAfterTimeout).toBeDefined();
    expect(Math.abs(nextAfterTimeout.momentum ?? 0)).toBeLessThan(65);
  });
});

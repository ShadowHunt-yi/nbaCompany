import { describe, expect, it } from 'vitest';
import { createInitialLeagueState } from '@/data/initialLeague';
import { HISTORICAL_PLAYERS } from '@/data/historicalPlayers';
import { getPlayerPortraitUrl } from '@/data/playerMedia';
import {
  ensureStarEraTimelineLoaded,
  getPlayerCrossEraSnapshots,
  pickHeadlineEraSnapshots,
} from '@/data/eraComparison';
import { createEraLeagueState, ERA_PRESETS } from '@/engine/eraGenerator';
import { getEraRulesProfile, getRuleEvolutionMilestone } from '@/engine/eraRules';
import { simulateFullGame } from '@/engine/simEngine';

describe('NBA 2K MyNBA Eras Historical Data, Era Rules & Portrait Completeness Audit', () => {
  it('differentiates LeBron James authentically across 2010 MIA, 2015 CLE, 2018 LAL, and 2026 PHI', () => {
    const era2010 = createEraLeagueState(2010, 'MIA');
    const era2015 = createEraLeagueState(2015, 'CLE');
    const era2018 = createEraLeagueState(2018, 'LAL');
    const modern2026 = createInitialLeagueState('PHI');

    const lbj10 = Object.values(era2010.players).find((p) => p.englishName === 'LeBron James')!;
    const lbj15 = Object.values(era2015.players).find((p) => p.englishName === 'LeBron James')!;
    const lbj18 = Object.values(era2018.players).find((p) => p.englishName === 'LeBron James')!;
    const lbj26 = Object.values(modern2026.players).find((p) => p.englishName === 'LeBron James')!;

    expect(lbj10).toBeDefined();
    expect(lbj15).toBeDefined();
    expect(lbj18).toBeDefined();
    expect(lbj26).toBeDefined();

    // 真实球队、年龄与背号变迁
    expect(lbj10.teamId).toBe('MIA');
    expect(lbj10.age).toBe(26);
    expect(lbj10.jersey).toBe(6);
    expect(lbj10.rings).toBe(0);

    expect(lbj15.teamId).toBe('CLE');
    expect(lbj15.age).toBe(31);
    expect(lbj15.jersey).toBe(23);
    expect(lbj15.rings).toBe(2);

    expect(lbj18.teamId).toBe('LAL');
    expect(lbj18.age).toBe(34);
    expect(lbj18.rings).toBe(3);

    expect(lbj26.teamId).toBe('PHI');
    expect(lbj26.age).toBe(41);

    // 2010/2015 巅峰詹姆斯与 2026 41 岁老将詹姆斯六维与 OVR 形成鲜明真实区分！
    expect(lbj10.ovr).toBeGreaterThanOrEqual(95);
    expect(lbj15.ovr).toBeGreaterThanOrEqual(94);
    expect(lbj15.ovr).toBeGreaterThan(lbj26.ovr);

    // 运动爆发力随年龄单调递减：26岁热火 > 31岁骑士 > 34岁湖人 >> 41岁费城
    expect(lbj10.ratings.athleticism).toBeGreaterThan(lbj15.ratings.athleticism);
    expect(lbj15.ratings.athleticism).toBeGreaterThan(lbj18.ratings.athleticism);
    expect(lbj15.ratings.athleticism - lbj26.ratings.athleticism).toBeGreaterThanOrEqual(12);

    // 41 岁老将版投射更成熟、篮下终结与防守体能明显回落
    expect(lbj26.ratings.shooting).toBeGreaterThan(lbj15.ratings.shooting);
    expect(lbj15.ratings.finishing).toBeGreaterThan(lbj26.ratings.finishing);

    // 透明数据出处基线完整存在
    expect(lbj15.historicalBaseline?.dataSource).toBe('FiveThirtyEight CC-BY 4.0');
    expect(lbj15.historicalBaseline?.ppg).toBeGreaterThan(24);
    expect(lbj15.eraVersionTag).toBe('2015–16');
  });

  it('captures distinct career arcs for MJ, Curry, Kobe, Giannis, and Jokic across eras', () => {
    const era1984 = createEraLeagueState(1984, 'CHI');
    const era1991 = createEraLeagueState(1991, 'CHI');
    const era1996 = createEraLeagueState(1996, 'CHI');
    const era2002 = createEraLeagueState(2002, 'WAS');
    const era2010 = createEraLeagueState(2010, 'GSW');
    const era2015 = createEraLeagueState(2015, 'GSW');
    const era2018 = createEraLeagueState(2018, 'MIL');

    // Michael Jordan: 21yo Rookie CHI -> 28yo Peak -> 33yo Fadeaway/Short-3 -> 39yo Wizards
    const mj84 = Object.values(era1984.players).find((p) => p.englishName === 'Michael Jordan')!;
    const mj91 = Object.values(era1991.players).find((p) => p.englishName === 'Michael Jordan')!;
    const mj96 = Object.values(era1996.players).find((p) => p.englishName === 'Michael Jordan')!;
    const mj02 = Object.values(era2002.players).find((p) => p.englishName === 'Michael Jordan')!;
    expect(mj84.teamId).toBe('CHI');
    expect(mj84.age).toBe(21);
    expect(mj84.pot).toBe(99);
    expect(mj84.rings).toBe(0);
    expect(mj91.ovr).toBeGreaterThan(mj84.ovr);
    expect(mj96.ratings.shooting).toBeGreaterThan(mj84.ratings.shooting);
    expect(mj02.teamId).toBe('WAS');
    expect(mj02.age).toBe(39);
    expect(mj84.ratings.athleticism - mj02.ratings.athleticism).toBeGreaterThanOrEqual(22);

    // Stephen Curry: 22yo Young GSW -> 27yo Unanimous MVP (SHT 99, 3P% 45.4%)
    const sc10 = Object.values(era2010.players).find((p) => p.englishName === 'Stephen Curry')!;
    const sc15 = Object.values(era2015.players).find((p) => p.englishName === 'Stephen Curry')!;
    expect(sc10.ovr).toBeLessThan(90);
    expect(sc10.pot).toBeGreaterThanOrEqual(96);
    expect(sc15.ovr).toBeGreaterThanOrEqual(96);
    expect(sc15.ratings.shooting).toBe(99);
    expect(sc15.tendencies.threePtPct).toBeGreaterThanOrEqual(85);

    // Kobe Bryant: 18yo #8 Rookie (OVR <= 81, POT >= 97) -> 24yo #8 Prime -> 37yo #24 Farewell
    const kb96 = Object.values(era1996.players).find((p) => p.englishName === 'Kobe Bryant')!;
    const kb02 = Object.values(era2002.players).find((p) => p.englishName === 'Kobe Bryant')!;
    const kb15 = Object.values(era2015.players).find((p) => p.englishName === 'Kobe Bryant')!;
    expect(kb96.jersey).toBe(8);
    expect(kb96.age).toBe(18);
    expect(kb96.ovr).toBeLessThanOrEqual(81);
    expect(kb96.pot).toBeGreaterThanOrEqual(97);
    expect(kb02.ovr).toBeGreaterThanOrEqual(94);
    expect(kb15.jersey).toBe(24);
    expect(kb15.age).toBe(37);
    expect(kb15.ovr).toBeLessThanOrEqual(82);

    // Giannis & Jokic: 2015 Raw Youngsters (High POT, Lower OVR) -> 2018 Superstars
    const gia15 = Object.values(era2015.players).find((p) => p.englishName === 'Giannis Antetokounmpo')!;
    const gia18 = Object.values(era2018.players).find((p) => p.englishName === 'Giannis Antetokounmpo')!;
    expect(gia15.age).toBe(21);
    expect(gia15.ovr).toBeLessThanOrEqual(85);
    expect(gia15.pot).toBeGreaterThanOrEqual(96);
    expect(gia18.ovr).toBeGreaterThanOrEqual(94);
    expect(gia18.ratings.finishing).toBeGreaterThan(gia15.ratings.finishing);

    const jok15 = Object.values(era2015.players).find((p) => p.englishName === 'Nikola Jokic')!;
    const jok18 = Object.values(era2018.players).find((p) => p.englishName === 'Nikola Jokic')!;
    expect(jok15.age).toBe(20);
    expect(jok15.ovr).toBeLessThanOrEqual(85);
    expect(jok15.pot).toBeGreaterThanOrEqual(97);
    expect(jok18.ovr).toBeGreaterThanOrEqual(92);
    expect(jok18.ratings.playmaking).toBeGreaterThan(jok15.ratings.playmaking + 12);
  });

  it('populates all 7 classic eras with 360 deduplicated players, real supporting casts, and iconic coaches', () => {
    const classicYears = [1984, 1991, 1996, 2002, 2010, 2015, 2018];
    expect(ERA_PRESETS.length).toBe(8);

    for (const yr of classicYears) {
      const league = createEraLeagueState(yr, 'LAL');
      const players = Object.values(league.players);
      expect(players.length).toBe(360);

      // 真实历史球员（含 FiveThirtyEight 单季基线）占比极高：1984 >= 290 人，1991+ >= 350 人！
      const realCount = players.filter((p) => Boolean(p.historicalBaseline)).length;
      expect(realCount).toBeGreaterThanOrEqual(yr === 1984 ? 290 : 350);

      // 无重名，各队 strictly 12 人且无重复球衣号码
      expect(new Set(players.map((p) => p.name)).size).toBe(360);
      for (const team of Object.values(league.teams)) {
        const roster = players.filter((p) => p.teamId === team.id);
        expect(roster.length).toBe(12);
        const jerseys = roster.map((p) => p.jersey);
        expect(new Set(jerseys).size).toBe(12);
      }
    }

    // 校验历史时代标志主帅准确就位
    expect(createEraLeagueState(1984, 'LAL').teams.LAL.coach.englishName).toBe('Pat Riley');
    expect(createEraLeagueState(1996, 'CHI').teams.CHI.coach.englishName).toBe('Phil Jackson');
    expect(createEraLeagueState(2010, 'MIA').teams.MIA.coach.englishName).toBe('Erik Spoelstra');
    expect(createEraLeagueState(2015, 'GSW').teams.GSW.coach.englishName).toBe('Steve Kerr');
    expect(createEraLeagueState(2015, 'SAS').teams.SAS.coach.englishName).toBe('Gregg Popovich');
  });

  it('enforces NBA 2K MyNBA Eras Rules Engine & drives authentic 3PA/rule differentiation in simulation', () => {
    const r85 = getEraRulesProfile(1985);
    const r97 = getEraRulesProfile(1997);
    const r03 = getEraRulesProfile(2003);
    const r16 = getEraRulesProfile(2016);
    const r19 = getEraRulesProfile(2019);
    const r27 = getEraRulesProfile(2027);

    expect(r85.handCheckingAllowed).toBe(true);
    expect(r85.illegalDefenseRule).toBe(true);
    expect(r85.orbShotClockSeconds).toBe(24);
    expect(r97.shortenedThreePointLine).toBe(true);
    expect(r97.threePointAccuracyBonus).toBeGreaterThan(0);
    expect(r03.illegalDefenseRule).toBe(false);
    expect(r03.handCheckingAllowed).toBe(true);
    expect(r03.eraPaceShift).toBeLessThan(-4);
    expect(r16.handCheckingAllowed).toBe(false);
    expect(r16.orbShotClockSeconds).toBe(24);
    expect(r19.orbShotClockSeconds).toBe(14);
    expect(r27.playInEnabled).toBe(true);
    expect(r27.doubleApronCba).toBe(true);

    // 规则变革里程碑年份触发播报
    for (const milestoneYr of [1995, 1998, 2002, 2005, 2019, 2021, 2024]) {
      expect(getRuleEvolutionMilestone(milestoneYr)).not.toBeNull();
    }

    // 真实模拟对比：1984 魔鸟时代 vs 2015 勇士三分时代 vs 2026 现代五外时代的三分出手占比严格递增
    const avg3paRate = (league: ReturnType<typeof createEraLeagueState>, t1: string, t2: string) => {
      const h = league.teams[t1];
      const a = league.teams[t2];
      const hr = Object.values(league.players).filter((p) => p.teamId === t1);
      const ar = Object.values(league.players).filter((p) => p.teamId === t2);
      let fga = 0;
      let tpa = 0;
      for (let i = 0; i < 8; i++) {
        const sim = simulateFullGame(`era-g-${i}`, h, a, hr, ar, 4001 + i * 37, undefined, league.seasonYear);
        for (const b of Object.values(sim.finalBoxScore)) {
          fga += b.fga;
          tpa += b.tpa;
        }
      }
      return tpa / Math.max(1, fga);
    };

    const rate84 = avg3paRate(createEraLeagueState(1984, 'BOS'), 'BOS', 'LAL');
    const rate15 = avg3paRate(createEraLeagueState(2015, 'GSW'), 'GSW', 'CLE');
    const rate26 = avg3paRate(createInitialLeagueState('BOS'), 'BOS', 'LAL');

    expect(rate84).toBeLessThan(0.18);
    expect(rate15).toBeGreaterThan(rate84 + 0.14);
    expect(rate26).toBeGreaterThan(rate84 + 0.18);
  });

  it('loads lazy Cross-Era Timeline cleanly and supports arbitrary custom historical years like 2003 Rookie LeBron', async () => {
    const modern = createInitialLeagueState('PHI');
    const modernLbj = Object.values(modern.players).find((p) => p.englishName === 'LeBron James')!;

    const snaps = await getPlayerCrossEraSnapshots('LeBron James', modernLbj, 2027);
    expect(snaps.length).toBeGreaterThanOrEqual(16); // 2003..2018 (16 seasons) + 2026 current
    expect(snaps[0].startYear).toBe(2003);
    expect(snaps[0].teamId).toBe('CLE');
    expect(snaps[0].age).toBe(19);
    expect(snaps[snaps.length - 1].isModernCurrent).toBe(true);
    expect(snaps[snaps.length - 1].teamId).toBe('PHI');

    const headline = pickHeadlineEraSnapshots(snaps);
    expect(headline.length).toBeLessThanOrEqual(6);
    expect(headline.some((s) => s.startYear === 2015)).toBe(true);
    expect(headline.some((s) => s.isModernCurrent)).toBe(true);

    // 缓存已就绪后，自定义年份 2003 直接激活真实 19 岁新秀詹姆斯！
    await ensureStarEraTimelineLoaded();
    const era2003 = createEraLeagueState(2003, 'CLE');
    const rookieLbj = Object.values(era2003.players).find((p) => p.englishName === 'LeBron James')!;
    expect(rookieLbj).toBeDefined();
    expect(rookieLbj.teamId).toBe('CLE');
    expect(rookieLbj.age).toBe(19);
    expect(rookieLbj.ovr).toBeLessThanOrEqual(88);
    expect(rookieLbj.pot).toBeGreaterThanOrEqual(98);
  });

  it('guarantees 100% local portrait coverage for all 360 modern players, 106 legends, and 8 2027 prospects', () => {
    const modern = createInitialLeagueState('LAL');

    const checkLocalPortrait = (eng: string, label: string) => {
      const url = getPlayerPortraitUrl(eng, false);
      expect(url, `Missing local portrait mapping for ${label} (${eng})`).not.toBeNull();
      expect(url!.startsWith('/assets/players/'), `Unexpected non-local portrait URL for ${label}: ${url}`).toBe(true);
    };

    for (const p of Object.values(modern.players)) {
      checkLocalPortrait(p.englishName, `Modern ${p.teamId}`);
    }
    for (const lg of HISTORICAL_PLAYERS) {
      checkLocalPortrait(lg.englishName, `Legend ${lg.id}`);
    }
    expect(modern.prospects.length).toBeGreaterThanOrEqual(8);
    for (const pr of modern.prospects) {
      checkLocalPortrait(pr.englishName, `Prospect ${pr.id}`);
    }
  });
});

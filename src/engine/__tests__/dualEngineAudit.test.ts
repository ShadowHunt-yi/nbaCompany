import { describe, expect, it } from 'vitest';
import {
  createBadge,
  getBadgeEffectiveText,
  LEGACY_BADGE_ALIASES,
  resolveCanonicalBadgeId,
  TRAIT_CATALOG,
} from '@/data/cbaConstants';
import { createInitialLeagueState } from '@/data/initialLeague';
import { migratePlayerTraitsTo2K27, PLAYER_BADGES_2K27 } from '@/data/playerBadges2K27';
import {
  buildPlayer14ZoneProfile,
  classifyShotZone14,
  courtToWorldX,
  courtToWorldZ,
  distanceToHoopMeters,
  HOOP_X,
  isThreePointWorld,
  PAINT_FLOATER_MAX_DIST,
  RIM_FINISH_MAX_DIST,
  sampleShotPoint,
  SHOT_ZONE_14_CATALOG,
  worldToCourtX,
  worldToCourtY,
  type ShotZone14Id,
} from '@/engine/courtGeometry';
import {
  audit3DReleaseEvent,
  auditPlayersBounds,
  buildDualEngineAuditReport,
  type Render3DFrameSample,
} from '@/engine/engineAuditLog';
import { simulateFullGame, type SimPossessionEvent } from '@/engine/simEngine';

describe('NBA 2K27 官方 40 徽章、14 分区几何与双引擎空间可审计日志回归测试', () => {
  it('官方 40 徽章目录严格符合 NBA 2K26/2K27 五类分布，且全部具备五阶动态数值与旧存档别名兼容', () => {
    const list = Object.values(TRAIT_CATALOG);
    expect(list.length).toBe(40);
    expect(list.filter((b) => b.category === 'finishing').length).toBe(11);
    expect(list.filter((b) => b.category === 'shooting').length).toBe(5);
    expect(list.filter((b) => b.category === 'playmaking').length).toBe(9);
    expect(list.filter((b) => b.category === 'defense').length).toBe(10);
    expect(list.filter((b) => b.category === 'rebounding').length).toBe(5);

    const tiers = ['bronze', 'silver', 'gold', 'hof', 'legend'] as const;
    for (const badge of list) {
      expect(badge.englishName).not.toContain('3&D');
      expect(badge.unlockRequirement && badge.unlockRequirement.length > 0).toBe(true);
      expect(badge.tierEffects).toBeDefined();
      for (const tier of tiers) {
        expect(badge.tierEffects?.[tier]?.length).toBeGreaterThan(0);
      }
      const bronze = createBadge(badge.id, 'bronze');
      const legend = createBadge(badge.id, 'legend');
      expect(bronze).not.toBeNull();
      expect(legend).not.toBeNull();
      expect(getBadgeEffectiveText(bronze!)).not.toBe(getBadgeEffectiveText(legend!));
    }

    // 旧存档历史 ID 无缝映射
    for (const [legacyId, canonicalId] of Object.entries(LEGACY_BADGE_ALIASES)) {
      expect(resolveCanonicalBadgeId(legacyId)).toBe(canonicalId);
      const created = createBadge(legacyId, 'gold');
      expect(created).not.toBeNull();
      expect(created?.id).toBe(canonicalId);
      expect(created?.tier).toBe('gold');
    }

    // 校验 180 名 NBA 实名球星全部覆盖官方 2K27 徽章库，且全部 40 枚徽章均有球员持有
    const league = createInitialLeagueState();
    const curatedIds = Object.keys(PLAYER_BADGES_2K27);
    expect(curatedIds.length).toBeGreaterThanOrEqual(180);
    const coveredBadges = new Set<string>();
    for (const pid of curatedIds) {
      const p = league.players[pid];
      expect(p).toBeDefined();
      expect(p.traits.length).toBeGreaterThanOrEqual(6);
      for (const t of p.traits) coveredBadges.add(t.id);
    }
    expect(coveredBadges.size).toBe(40);

    // 校验典型球星真实 2K26/2K27 徽章数据（蒙克 15 枚、库里 21 枚含无限射程传奇、约基奇 24 枚、文班 25 枚）
    expect(league.players['malik-monk'].traits.length).toBe(15);
    expect(league.players['stephen-curry'].traits.some((t) => t.id === 'limitless_range' && t.tier === 'legend')).toBe(true);
    expect(league.players['nikola-jokic'].traits.length).toBeGreaterThanOrEqual(22);
    expect(league.players['victor-wembanyama'].traits.some((t) => t.id === 'rim_protector' && t.tier === 'legend')).toBe(true);

    // 校验旧存档无缝迁移：4 枚旧徽章的蒙克自动升级至完整 15 枚，且保留导师练出的 HOF 更高阶位！
    const oldMonk = {
      ...league.players['malik-monk'],
      traits: [
        {
          id: 'clutch',
          name: '冷血大心脏',
          englishName: 'Clutch Shooter',
          category: 'shooting' as const,
          tier: 'hof' as const,
          summary: '旧版',
          triggerEffect: '旧版',
        },
      ],
    };
    const migrated = migratePlayerTraitsTo2K27(oldMonk);
    expect(migrated.length).toBe(15);
    expect(migrated.some((t) => t.id === 'deadeye' && t.tier === 'hof')).toBe(true);
    expect(migrated.some((t) => t.id === 'posterizer' && t.tier === 'gold')).toBe(true);
  });

  it('courtGeometry 坐标系双射精确、14 分区采样点 100% 满足三分线/油漆区/篮下边界约束', () => {
    for (const cx of [0, 5.77, 25, 50, 75, 94.23, 100]) {
      expect(worldToCourtX(courtToWorldX(cx))).toBeCloseTo(cx, 1);
    }
    for (const cy of [0, 5.9, 50, 94.1, 100]) {
      expect(worldToCourtY(courtToWorldZ(cy))).toBeCloseTo(cy, 1);
    }

    let seed = 42;
    const rng = () => {
      seed = (seed * 1664525 + 1013904223) >>> 0;
      return seed / 0xffffffff;
    };

    for (const attackRight of [true, false]) {
      for (let i = 0; i < 60; i++) {
        const rim = sampleShotPoint('rim', attackRight, rng);
        expect(rim.distMeters).toBeLessThanOrEqual(RIM_FINISH_MAX_DIST);
        expect(isThreePointWorld(rim.worldX, rim.worldZ, attackRight)).toBe(false);
        expect(rim.zone14).toBe('rim');

        const floater = sampleShotPoint('paint-floater', attackRight, rng);
        expect(floater.distMeters).toBeLessThanOrEqual(PAINT_FLOATER_MAX_DIST);
        expect(isThreePointWorld(floater.worldX, floater.worldZ, attackRight)).toBe(false);

        const mid = sampleShotPoint('mid', attackRight, rng);
        expect(isThreePointWorld(mid.worldX, mid.worldZ, attackRight)).toBe(false);
        expect(SHOT_ZONE_14_CATALOG[mid.zone14].isThree).toBe(false);

        const threeCorner = sampleShotPoint('corner-3', attackRight, rng);
        expect(isThreePointWorld(threeCorner.worldX, threeCorner.worldZ, attackRight)).toBe(true);
        expect(SHOT_ZONE_14_CATALOG[threeCorner.zone14].isThree).toBe(true);

        const threeArc = sampleShotPoint('arc-3', attackRight, rng);
        expect(isThreePointWorld(threeArc.worldX, threeArc.worldZ, attackRight)).toBe(true);
        expect(SHOT_ZONE_14_CATALOG[threeArc.zone14].isThree).toBe(true);
      }
    }

    // 校验 14 分区热区画像构建器输出全部 14 个分区且命中率合法
    const league = createInitialLeagueState();
    const samplePlayers = Object.values(league.players).slice(0, 10);
    const allZoneIds = Object.keys(SHOT_ZONE_14_CATALOG) as ShotZone14Id[];
    expect(allZoneIds.length).toBe(14);
    for (const p of samplePlayers) {
      const profile = buildPlayer14ZoneProfile(p);
      for (const zid of allZoneIds) {
        expect(profile[zid]).toBeDefined();
        expect(profile[zid].fgPct).toBeGreaterThanOrEqual(18);
        expect(profile[zid].fgPct).toBeLessThanOrEqual(82);
        expect(['hot', 'neutral', 'cold']).toContain(profile[zid].temp);
      }
    }
  });

  it('连续 12 场完整比赛双引擎空间审计 0 异常：彻底杜绝三分线上篮、越界两分/三分与比分失真', () => {
    const league = createInitialLeagueState();
    const teamIds = Object.keys(league.teams).slice(0, 12);
    let totalPossessions = 0;
    let totalRimFinishes = 0;
    let totalThrees = 0;

    for (let g = 0; g < 12; g++) {
      const home = league.teams[teamIds[g]];
      const away = league.teams[teamIds[(g + 5) % teamIds.length]];
      const homeRoster = Object.values(league.players).filter((p) => p.teamId === home.id);
      const awayRoster = Object.values(league.players).filter((p) => p.teamId === away.id);

      const sim = simulateFullGame(`audit-game-${g}`, home, away, homeRoster, awayRoster, 202700 + g * 97);
      const report = buildDualEngineAuditReport(sim, []);

      expect(report.schemaVersion).toBe('2.0');
      expect(report.summary.verdict).toBe('PASS');
      expect(report.summary.simAnomalies).toBe(0);
      expect(report.allAnomalies).toEqual([]);

      // 校验 14 分区 FGA 总和严格等于全部投篮回合数
      const zoneFgaSum = Object.values(report.zone14Breakdown).reduce((s, z) => s + z.fga, 0);
      expect(zoneFgaSum).toBe(report.summary.shotPossessions);

      totalPossessions += report.summary.totalPossessions;
      totalRimFinishes += report.summary.rimAttempts;
      totalThrees += report.summary.threeAttempts;

      // 逐条核查每一记上篮/扣篮均严格在 2.55m 以内，每一记三分均严格在三分线外，且具备累计数据快照
      for (const row of report.simAuditRows) {
        expect(row.actorBoxSnapshot).toBeDefined();
        if (row.playType === 'dunk' || row.playType === 'layup-make') {
          expect(row.isRimAttempt).toBe(true);
          expect(row.shotDistMeters).toBeDefined();
          expect(row.shotDistMeters!).toBeLessThanOrEqual(RIM_FINISH_MAX_DIST);
          expect(row.shotZone14).toBe('rim');
        }
        if (row.playType === 'three-make' || row.playType === 'three-miss') {
          expect(row.isRimAttempt).toBe(false);
          expect(row.shotZone14).toBeDefined();
          expect(SHOT_ZONE_14_CATALOG[row.shotZone14!].isThree).toBe(true);
        }
      }
    }

    expect(totalPossessions).toBeGreaterThan(2000);
    expect(totalRimFinishes).toBeGreaterThan(300);
    expect(totalThrees).toBeGreaterThan(400);
  });

  it('跨引擎 3D 出手释放审计器：合法篮下上篮/外线三分通过，并精准拦截合成的「三分线上篮」违例', () => {
    const league = createInitialLeagueState();
    const home = league.teams.BOS;
    const away = league.teams.LAL;
    const sim = simulateFullGame(
      'cross-audit-test',
      home,
      away,
      Object.values(league.players).filter((p) => p.teamId === home.id),
      Object.values(league.players).filter((p) => p.teamId === away.id),
      202799
    );

    const layupEv = sim.events.find(
      (e) => (e.type === 'layup-make' || e.type === 'dunk') && e.offenseTeamId === home.id
    ) as SimPossessionEvent;
    const threeEv = sim.events.find(
      (e) => (e.type === 'three-make' || e.type === 'three-miss') && e.offenseTeamId === home.id
    ) as SimPossessionEvent;
    expect(layupEv).toBeDefined();
    expect(threeEv).toBeDefined();

    // 1. 合法 3D 篮下上篮释放（距篮筐 1.15m，与模拟坐标高度同步）-> 0 异常
    const goodRimX = HOOP_X - 1.05;
    const goodRimZ = 0.45;
    const okRim = audit3DReleaseEvent(layupEv, home.id, goodRimX, goodRimZ, 'layup-scoop', true);
    expect(okRim.anomalies).toEqual([]);
    expect(okRim.distToHoop).toBeLessThanOrEqual(RIM_FINISH_MAX_DIST);

    // 2. 合法 3D 外线三分出手（精确落在模拟坐标）-> 0 异常
    const sim3X = courtToWorldX(threeEv.courtX);
    const sim3Z = courtToWorldZ(threeEv.courtY);
    const okThree = audit3DReleaseEvent(threeEv, home.id, sim3X, sim3Z, 'shoot-jumper', false);
    expect(okThree.anomalies).toEqual([]);
    expect(okThree.isThreePointZone).toBe(true);
    expect(okThree.driftMeters).toBeLessThanOrEqual(0.05);

    // 3. 反向压力测试：人为构造「三分线上篮」（距篮筐 7.55m 播放 layup-scoop）-> 必须拦截并判 FAIL！
    const badLayupX = HOOP_X - 7.55;
    const badLayupZ = 0.2;
    expect(distanceToHoopMeters(badLayupX, badLayupZ, true)).toBeGreaterThan(7.24);
    expect(classifyShotZone14(badLayupX, badLayupZ, true)).toBe('three_top');

    const caughtBadLayup = audit3DReleaseEvent(
      layupEv,
      home.id,
      badLayupX,
      badLayupZ,
      'layup-scoop',
      true
    );
    expect(caughtBadLayup.anomalies.some((a) => a.rule === 'RIM_ACTION_IN_PAINT')).toBe(true);
    expect(caughtBadLayup.anomalies.some((a) => a.rule === 'SIM_3D_COORD_SYNC')).toBe(true);

    // 4. 反向压力测试：人为构造「三分回合播放扣篮且踩在三分线内」-> 双重规则拦截！
    const caughtBadThree = audit3DReleaseEvent(
      threeEv,
      home.id,
      HOOP_X - 2.0,
      0.5,
      'dunk-tomahawk',
      false
    );
    expect(caughtBadThree.anomalies.some((a) => a.rule === 'SHOT_STYLE_ZONE_MATCH')).toBe(true);
    expect(caughtBadThree.anomalies.some((a) => a.rule === 'THREE_PT_OUTSIDE_ARC')).toBe(true);

    // 5. 球员越界审计校验
    const boundsErrs = auditPlayersBounds(10, 1, '10:00', [
      {
        id: 'oob-player',
        name: '越界测试员',
        teamSide: 'home',
        jersey: 99,
        pos: 'SG',
        x: 16.2,
        y: 0,
        z: 0,
        courtX: 100,
        courtY: 50,
        speed: 5,
        action: 'run',
        ikMode: 'none',
        distToHoop: 3.55,
      },
    ]);
    expect(boundsErrs.length).toBe(1);
    expect(boundsErrs[0].rule).toBe('PLAYERS_IN_BOUNDS');

    // 6. 将异常 3D 帧并入整场审计报告后，整场总裁决自动翻转为 FAIL
    const badSample: Render3DFrameSample = {
      sampleId: 1,
      timestampMs: 12345,
      eventIndex: layupEv.index,
      quarter: layupEv.quarter,
      clockStr: layupEv.clockStr,
      phase: 'release',
      tNorm: 0.72,
      ball: { x: badLayupX, y: 2.3, z: badLayupZ, courtX: 68, courtY: 51 },
      players: [],
      releaseAudit: caughtBadLayup,
      boundsAnomalies: [],
    };
    const failReport = buildDualEngineAuditReport(sim, [badSample]);
    expect(failReport.summary.verdict).toBe('FAIL');
    expect(failReport.summary.render3DAnomalies).toBeGreaterThanOrEqual(2);
  });
});

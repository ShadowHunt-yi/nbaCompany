import { beforeAll, describe, expect, it } from 'vitest';
import { createInitialLeagueState } from '@/data/initialLeague';
import { ensureRapierReady } from '@/engine/rapierPhysicsWorld';
import {
  courtToWorldX,
  courtToWorldZ,
  isThreePointToeClear,
  isTwoPointInsideClear,
  RIM_FINISH_MAX_DIST,
  SHOT_ZONE_14_CATALOG,
} from '@/engine/courtGeometry';
import {
  audit3DReleaseEvent,
  auditSpatialMatchTimeline,
  buildDualEngineAuditReport,
} from '@/engine/engineAuditLog';
import { simulateFullGame, type SimCheckpoint } from '@/engine/simEngine';
import {
  compileSpatialMatch,
  resolveBlockCallout,
  resolveRimMakeCallout,
  resolveShotMakeCallout,
  SPATIAL_BALL_RADIUS,
  SPATIAL_DT,
  SPATIAL_HZ,
} from '@/engine/spatialMatchEngine';
import {
  resolvePlayerMotionPackage,
  resolveSignatureProfile,
} from '@/features/simcast/signatureProfiles';

function resolveRealProfile(
  englishName: string | undefined,
  posLabel: string,
  playerId: string
) {
  const sig = resolveSignatureProfile(englishName, posLabel, playerId);
  const pkg = resolvePlayerMotionPackage(englishName, posLabel, playerId);
  return {
    heightScale: sig.heightScale,
    agility: pkg.agility,
    contactStrength: pkg.contactStrength,
    dribbleHz: pkg.dribbleStyle.dribbleHz,
    pocketHeight: pkg.dribbleStyle.pocketHeight,
    lateralWidth: pkg.dribbleStyle.lateralWidth,
    primaryDribbleAction: pkg.primaryDribblePkg.animAction,
    secondaryDribbleAction: pkg.secondaryDribblePkg.animAction,
    dribbleStyleLabelZh: pkg.dribbleStyle.labelZh,
    primaryDribblePkgLabelZh: pkg.primaryDribblePkg.labelZh,
    shotBaseLabelZh: pkg.shotBase.labelZh,
    shotUpperLabelZh: pkg.shotUpper.labelZh,
    jumpHeightMeters: pkg.shotBase.jumpHeightMeters,
    releaseSpeedMult: pkg.shotBase.releaseSpeedMult,
    arcPeakBonus: pkg.shotUpper.arcPeakBonus,
    backspinRadPerSec: pkg.shotUpper.backspinRadPerSec,
    isSuperstar: sig.isSuperstar,
    preferredDunk: sig.preferredDunk,
    preferredLayup: sig.preferredLayup,
    preferredShot: sig.preferredShot,
    shotCallout: sig.shotCallout,
    rimCallout: sig.rimCallout,
    signatureTag: sig.signatureTag,
  };
}

describe('FM-Standard Unified 60Hz Authoritative Spatial Match Engine (Option A + Rapier3D 120Hz WASM)', () => {
  beforeAll(async () => {
    const rapier = await ensureRapierReady();
    expect(rapier).not.toBeNull();
  });

  it('compiles 5 full NBA games with Rapier3D WASM physics, 100% shot audit coverage, 100% 3PT toe-clearance, 0.00m drift & 0 teleports', () => {
    const league = createInitialLeagueState('GSW');
    const matchups: Array<[string, string, number]> = [
      ['GSW', 'BOS', 202701],
      ['LAL', 'DEN', 202702],
      ['MIL', 'OKC', 202703],
      ['DAL', 'NYK', 202704],
      ['MIN', 'SAS', 202705],
    ];

    let totalPossessions = 0;
    let totalFrames = 0;
    let totalShots = 0;
    let totalThrees = 0;
    let totalRims = 0;
    let totalTwoMids = 0;
    let totalPassesAudited = 0;
    let totalOfficiatingAudited = 0;
    let totalAfterSteal1on0 = 0;
    let totalAfterSteal2on1 = 0;

    for (const [homeId, awayId, seed] of matchups) {
      const home = league.teams[homeId];
      const away = league.teams[awayId];
      const homeRoster = Object.values(league.players).filter((p) => p.teamId === homeId);
      const awayRoster = Object.values(league.players).filter((p) => p.teamId === awayId);

      const sim = simulateFullGame(
        `spatial-${homeId}-${awayId}`,
        home,
        away,
        homeRoster,
        awayRoster,
        seed
      );
      const spatial = compileSpatialMatch(sim, homeId, resolveRealProfile);

      expect(spatial.hz).toBe(60);
      expect(spatial.hz).toBe(SPATIAL_HZ);
      expect(spatial.dtSec).toBeCloseTo(1 / 60, 6);
      expect(spatial.dtSec).toBe(SPATIAL_DT);
      expect(spatial.possessions.length).toBe(sim.events.length);
      expect(spatial.compileMs).toBeLessThan(4000);
      expect(spatial.physicsTelemetry.backend).toBe('rapier3d-wasm');
      expect(spatial.physicsTelemetry.substepHz).toBe(120);
      expect(spatial.physicsTelemetry.substepHz / spatial.hz).toBe(2);
      expect(spatial.physicsTelemetry.capsuleContactSteps).toBeGreaterThan(12000);
      expect(spatial.physicsTelemetry.capsuleContactsResolved).toBeGreaterThan(20);
      expect(spatial.physicsTelemetry.rimCaromsSimulated).toBeGreaterThan(30);
      expect(spatial.physicsTelemetry.floorBouncesSimulated).toBeGreaterThan(5);

      const spatialAudit = auditSpatialMatchTimeline(spatial);
      expect(spatialAudit.anomalies).toEqual([]);
      expect(spatialAudit.teleportCount).toBe(0);
      expect(spatialAudit.shotCoveragePct).toBe(100);
      expect(spatialAudit.auditedShotCount).toBe(spatialAudit.expectedShotCount);
      expect(spatialAudit.passesAudited).toBeGreaterThan(80);
      expect(spatialAudit.officiatingEventsAudited).toBeGreaterThan(20);
      expect(spatialAudit.maxDriftMeters).toBeLessThanOrEqual(0.02);
      expect(spatialAudit.maxPlayerSpeedMps).toBeLessThanOrEqual(9.5);
      expect(spatialAudit.maxJumpHeightMeters).toBeLessThanOrEqual(1.2);

      // Q1 开赛必须存在权威裁判中圈跳球仪式！
      const q1First = spatial.possessions[0];
      expect(q1First.deadBallType).toBe('tipoff');
      expect(q1First.officiating?.refereeAction).toBe('jump-ball-toss');
      expect(q1First.frames[0].phase).toBe('officiating');
      expect(q1First.frames[0].referee.x).toBeCloseTo(0, 1);
      expect(q1First.frames[0].referee.z).toBeCloseTo(-1.85, 1);

      // Q2/Q3/Q4 开节必须由裁判鸣哨界外发球交球（绝无静默瞬移！）
      for (const q of [2, 3, 4]) {
        const qFirst = spatial.possessions.find((p) => p.quarter === q);
        expect(qFirst).toBeDefined();
        expect(qFirst!.deadBallType).toBe('quarter-start');
        expect(qFirst!.officiating).not.toBeNull();
        expect(qFirst!.frames.some((f) => f.phase === 'officiating')).toBe(true);
      }

      totalPassesAudited += spatialAudit.passesAudited;
      totalOfficiatingAudited += spatialAudit.officiatingEventsAudited;

      const fullReport = buildDualEngineAuditReport(sim, [], spatial);
      expect(fullReport.allAnomalies).toEqual([]);
      expect(fullReport.summary.verdict).toBe('PASS');
      expect(fullReport.summary.unifiedEngineMode).toBe(true);
      expect(fullReport.summary.spatialHz).toBe(60);
      expect(fullReport.summary.rapierSubstepHz).toBe(120);
      expect(fullReport.summary.shotAuditCoveragePct).toBe(100);
      expect(fullReport.summary.render3DReleasesAudited).toBe(fullReport.summary.shotPossessions);
      expect(fullReport.summary.maxSim3DDriftMeters).toBeLessThanOrEqual(0.02);
      expect(fullReport.summary.teleportAnomalies).toBe(0);

      // 逐回合反证校验：每一记三分 100% 满足鞋尖+光环清线，每一记两分 100% 在线内，每一记篮下 100% ≤ 2.55m，每一记生断快攻无停等回传！
      for (let i = 0; i < spatial.possessions.length; i++) {
        const pos = spatial.possessions[i];
        const ev = spatial.syncedSim.events[i];
        if (pos.transitionType === 'after-steal') {
          expect(pos.subInPlayerIds).toEqual([]);
          expect(pos.hasFastBreakStall).toBe(false);
          if (pos.passRecords.length === 0) {
            totalAfterSteal1on0 += 1;
          } else {
            totalAfterSteal2on1 += 1;
            for (const pr of pos.passRecords) {
              expect(pr.forwardDeltaMeters).toBeGreaterThanOrEqual(0);
              expect(pr.passerWaitSec).toBeLessThanOrEqual(0.35);
            }
          }
        }
        if (!pos.releaseRecord) continue;
        const rel = pos.releaseRecord;
        totalShots += 1;

        if (ev.type === 'three-make' || ev.type === 'three-miss') {
          totalThrees += 1;
          expect(rel.isThreePointZone).toBe(true);
          expect(rel.isThreeToeClear).toBe(true);
          expect(isThreePointToeClear(rel.worldX, rel.worldZ, pos.offenseIsHome)).toBe(true);
          expect(SHOT_ZONE_14_CATALOG[rel.zone14].isThree).toBe(true);
        } else if (rel.isRimFinish) {
          totalRims += 1;
          expect(rel.distToHoop).toBeLessThanOrEqual(RIM_FINISH_MAX_DIST);
          expect(rel.isThreePointZone).toBe(false);
        } else {
          totalTwoMids += 1;
          expect(rel.isThreePointZone).toBe(false);
          expect(isTwoPointInsideClear(rel.worldX, rel.worldZ, pos.offenseIsHome)).toBe(true);
        }
      }

      totalPossessions += spatial.possessions.length;
      totalFrames += spatial.totalFrames;
    }

    expect(totalPossessions).toBeGreaterThan(800);
    expect(totalFrames).toBeGreaterThan(125_000);
    expect(totalShots).toBeGreaterThan(600);
    expect(totalThrees).toBeGreaterThan(200);
    expect(totalRims).toBeGreaterThan(150);
    expect(totalTwoMids).toBeGreaterThan(100);
    expect(totalPassesAudited).toBeGreaterThan(600);
    expect(totalOfficiatingAudited).toBeGreaterThan(150);
    expect(totalAfterSteal1on0).toBeGreaterThan(10);
    expect(totalAfterSteal1on0 + totalAfterSteal2on1).toBeGreaterThan(20);
  });

  it('catches borderline 7.26m 3PT shooter (centroid outside, shoe toe inside) via THREE_PT_TOE_CLEARANCE hard-gate', () => {
    const league = createInitialLeagueState('GSW');
    const home = league.teams.GSW;
    const away = league.teams.BOS;
    const sim = simulateFullGame(
      'toe-gate-test',
      home,
      away,
      Object.values(league.players).filter((p) => p.teamId === 'GSW'),
      Object.values(league.players).filter((p) => p.teamId === 'BOS'),
      99123
    );
    const threeEv = sim.events.find(
      (e) => (e.type === 'three-make' || e.type === 'three-miss') && e.offenseTeamId === 'GSW'
    )!;
    expect(threeEv).toBeDefined();

    // 1. 质心距框 7.27m（旧版 centroid 判定放行，但前脚掌 + 光环视觉踩在三分线内！）-> 必须被 THREE_PT_TOE_CLEARANCE 拦截！
    const borderlineX = 12.65 - 7.27;
    const borderlineAudit = audit3DReleaseEvent(threeEv, 'GSW', borderlineX, 0, 'shoot-jumper', false);
    expect(borderlineAudit.isThreePointZone).toBe(true);
    expect(borderlineAudit.isThreeToeClear).toBe(false);
    expect(borderlineAudit.anomalies.some((a) => a.rule === 'THREE_PT_TOE_CLEARANCE')).toBe(true);

    // 2. 质心在真实清线外（7.82m）-> 0 异常！
    const syncedSpatial = compileSpatialMatch(sim, 'GSW', resolveRealProfile);
    const syncedThree = syncedSpatial.syncedSim.events[threeEv.index];
    const cleanAudit = audit3DReleaseEvent(
      syncedThree,
      'GSW',
      courtToWorldX(syncedThree.courtX),
      courtToWorldZ(syncedThree.courtY),
      'shoot-jumper',
      false
    );
    expect(cleanAudit.isThreeToeClear).toBe(true);
    expect(cleanAudit.driftMeters).toBeLessThanOrEqual(0.02);
    expect(cleanAudit.anomalies).toEqual([]);
  });

  it('preserves 0 anomalies and 100% shot coverage across mid-game Timeout ATO live re-simulation', () => {
    const league = createInitialLeagueState('BOS');
    const home = league.teams.BOS;
    const away = league.teams.LAL;
    const homeRoster = Object.values(league.players).filter((p) => p.teamId === 'BOS');
    const awayRoster = Object.values(league.players).filter((p) => p.teamId === 'LAL');

    const initialSim = simulateFullGame('ato-spatial-test', home, away, homeRoster, awayRoster, 77712);
    const anchorIdx = Math.floor(initialSim.events.length * 0.55);
    const anchorEv = initialSim.events[anchorIdx];
    const pastEvents = initialSim.events.slice(0, anchorIdx + 1);

    const checkpoint: SimCheckpoint = {
      quarter: anchorEv.quarter,
      secondsRemaining: anchorEv.secondsRemaining,
      homeScore: anchorEv.homeScore,
      awayScore: anchorEv.awayScore,
      quarterScores: { home: [25, 25, 10, 0], away: [24, 24, 10, 0] },
      pastEvents,
      boxSoFar: initialSim.finalBoxScore,
      staminaSoFar: anchorEv.staminaSnapshot ?? {},
      homeNightVariance: initialSim.homeNightVariance,
      awayNightVariance: initialSim.awayNightVariance,
      atoPlayCall: 'elevator-three',
      atoTeamId: 'BOS',
    };

    const resim = simulateFullGame(
      'ato-spatial-test',
      home,
      away,
      homeRoster,
      awayRoster,
      77799,
      checkpoint
    );
    const spatial = compileSpatialMatch(resim, 'BOS', resolveRealProfile);
    const audit = auditSpatialMatchTimeline(spatial);

    expect(audit.anomalies).toEqual([]);
    expect(audit.teleportCount).toBe(0);
    expect(audit.shotCoveragePct).toBe(100);
    expect(audit.maxDriftMeters).toBeLessThanOrEqual(0.02);

    // 暂停后第一攻必须具备 user-timeout 裁判吹哨边线发球执裁段！
    const postAtoPos = spatial.possessions[anchorIdx + 1];
    expect(postAtoPos).toBeDefined();
    expect(postAtoPos.deadBallType).toBe('user-timeout');
    expect(postAtoPos.officiating).not.toBeNull();
    expect(postAtoPos.frames.some((f) => f.phase === 'officiating')).toBe(true);
  });

  it('adversarial counter-proofs: catches 1-on-0 wasted breakaway pass, backcourt violation, live-ball sub & silent dead-ball teleport', () => {
    const league = createInitialLeagueState('GSW');
    const sim = simulateFullGame(
      'adversarial-rules-test',
      league.teams.GSW,
      league.teams.BOS,
      Object.values(league.players).filter((p) => p.teamId === 'GSW'),
      Object.values(league.players).filter((p) => p.teamId === 'BOS'),
      54321
    );
    const cleanSpatial = compileSpatialMatch(sim, 'GSW', resolveRealProfile);
    expect(auditSpatialMatchTimeline(cleanSpatial).anomalies).toEqual([]);

    // 反证 1：注入 1打0 抢断后无人阻挡却原地停等 0.65s 回传身后 3.2m 队友 -> 必须触发 NO_WASTED_BREAKAWAY_PASS + FASTBREAK_CONTINUOUS_PROGRESS！
    const brokenBreakaway = structuredClone(cleanSpatial);
    brokenBreakaway.possessions[2].transitionType = 'after-steal';
    brokenBreakaway.possessions[2].passRecords = [
      {
        timeSec: 0.9,
        passerId: 'p-stealer',
        passerName: '斯蒂芬·库里',
        receiverId: 'p-trailer',
        receiverName: '德雷蒙德·格林',
        passKind: 'fastbreak-lead',
        fromX: 4.5,
        fromZ: 1.0,
        toX: 1.2,
        toZ: -1.5,
        forwardDeltaMeters: -3.3,
        defendersAheadOfPasser: 0,
        receiverLeadMeters: -3.2,
        passerWaitSec: 0.65,
        frontcourtEstablishedBeforePass: true,
        causedBackcourtViolation: false,
      },
    ];
    const res1 = auditSpatialMatchTimeline(brokenBreakaway);
    expect(res1.anomalies.some((a) => a.rule === 'NO_WASTED_BREAKAWAY_PASS')).toBe(true);
    expect(res1.anomalies.some((a) => a.rule === 'FASTBREAK_CONTINUOUS_PROGRESS')).toBe(true);

    // 反证 2：注入前场建立后回传后场违例（NBA Rule 10 Sec IX）-> 必须触发 NO_BACKCOURT_VIOLATION！
    const brokenBackcourt = structuredClone(cleanSpatial);
    const homePoss = brokenBackcourt.possessions.find((p) => p.offSign === 1)!;
    homePoss.passRecords = [
      {
        timeSec: 1.4,
        passerId: 'p-a',
        passerName: '持球人',
        receiverId: 'p-b',
        receiverName: '后场队友',
        passKind: 'swing',
        fromX: 5.0,
        fromZ: 0,
        toX: -2.4,
        toZ: 0.5,
        forwardDeltaMeters: -7.4,
        defendersAheadOfPasser: 4,
        receiverLeadMeters: -7.4,
        passerWaitSec: 0,
        frontcourtEstablishedBeforePass: true,
        causedBackcourtViolation: true,
      },
    ];
    const res2 = auditSpatialMatchTimeline(brokenBackcourt);
    expect(res2.anomalies.some((a) => a.rule === 'NO_BACKCOURT_VIOLATION')).toBe(true);

    // 反证 3：注入活球生断转换期间非法换人（NBA Rule 3）-> 必须触发 NO_LIVE_BALL_SUBSTITUTION！
    const brokenLiveSub = structuredClone(cleanSpatial);
    brokenLiveSub.possessions[3].transitionType = 'after-steal';
    brokenLiveSub.possessions[3].subInPlayerIds = ['illegal-sub-1'];
    const res3 = auditSpatialMatchTimeline(brokenLiveSub);
    expect(res3.anomalies.some((a) => a.rule === 'NO_LIVE_BALL_SUBSTITUTION')).toBe(true);

    // 反证 4：注入无裁判执裁的静默死球位置重置（瞬移）-> 必须触发 DEAD_BALL_REFEREE_OFFICIATING！
    const brokenSilentReset = structuredClone(cleanSpatial);
    brokenSilentReset.possessions[0].officiating = null;
    brokenSilentReset.possessions[0].frames.forEach((f) => {
      if (f.phase === 'officiating') f.phase = 'inbound';
    });
    const res4 = auditSpatialMatchTimeline(brokenSilentReset);
    expect(res4.anomalies.some((a) => a.rule === 'DEAD_BALL_REFEREE_OFFICIATING')).toBe(true);
  });

  it('guarantees zero dribble floor penetration (ball.y >= 0.19m) and authentic 4-phase jump-shot gather/overhead-lift timing at 60Hz', () => {
    const league = createInitialLeagueState('GSW');
    const sim = simulateFullGame(
      'action-readability-60hz',
      league.teams.GSW,
      league.teams.BOS,
      Object.values(league.players).filter((p) => p.teamId === 'GSW'),
      Object.values(league.players).filter((p) => p.teamId === 'BOS'),
      247201
    );
    const spatial = compileSpatialMatch(sim, 'GSW', resolveRealProfile);

    let dribbleFrames = 0;
    let minDribbleBallY = Infinity;
    let maxDribbleBallY = 0;
    let jumpShotsChecked = 0;
    let minJumpShotGatherFrames = Infinity;
    let minOverheadBallY = Infinity;

    for (const pos of spatial.possessions) {
      for (const fr of pos.frames) {
        if (fr.ball.mode === 'dribble') {
          dribbleFrames += 1;
          if (fr.ball.y < minDribbleBallY) minDribbleBallY = fr.ball.y;
          if (fr.ball.y > maxDribbleBallY) maxDribbleBallY = fr.ball.y;
          expect(fr.ball.y).toBeGreaterThanOrEqual(SPATIAL_BALL_RADIUS - 0.005);
        }
      }

      if (
        pos.releaseRecord &&
        (pos.releaseRecord.action === 'shoot-jumper' ||
          pos.releaseRecord.action === 'shoot-stepback' ||
          pos.releaseRecord.action === 'shoot-fadeaway')
      ) {
        jumpShotsChecked += 1;
        const actorIdx = (pos.actorTeam === 'home' ? 0 : 5) + pos.actorSlot;
        const relIdx = pos.releaseRecord.frameIndex;
        // 统计出手前连续处于 drive-or-shot（Dip 下蹲 + Rise 举球过顶）的帧数与最高举球高度
        let preGatherFrames = 0;
        let peakBallYBeforeRelease = 0;
        for (let k = relIdx - 1; k >= 0; k--) {
          const fr = pos.frames[k];
          const pl = fr.players[actorIdx];
          if (
            fr.phase === 'drive-or-shot' &&
            (pl.action === 'shoot-jumper' ||
              pl.action === 'shoot-stepback' ||
              pl.action === 'shoot-fadeaway')
          ) {
            preGatherFrames += 1;
            if (fr.ball.y > peakBallYBeforeRelease) peakBallYBeforeRelease = fr.ball.y;
          } else {
            break;
          }
        }
        if (preGatherFrames < minJumpShotGatherFrames) minJumpShotGatherFrames = preGatherFrames;
        if (peakBallYBeforeRelease < minOverheadBallY) minOverheadBallY = peakBallYBeforeRelease;
      }
    }

    expect(dribbleFrames).toBeGreaterThan(5000);
    expect(minDribbleBallY).toBeGreaterThanOrEqual(0.185);
    expect(maxDribbleBallY).toBeGreaterThanOrEqual(1.0);
    expect(jumpShotsChecked).toBeGreaterThan(40);
    // 60Hz 下每记跳投至少 18 帧（≥ 0.30s，常规跳投 26–28 帧 = 0.45s，空中被封盖 20 帧）完整下蹲合球 + 举球过顶，绝不闪现！
    expect(minJumpShotGatherFrames).toBeGreaterThanOrEqual(18);
    // 举球至头顶 Set Point，高度清晰超过头顶（≥ 1.95m）
    expect(minOverheadBallY).toBeGreaterThanOrEqual(1.95);
  });

  it('matches superstar callout banners strictly to actual points/shotStyle/dunk vs layup and audits mismatches', () => {
    const trae = resolveRealProfile('Trae Young', 'PG', 'p-trae');
    const curry = resolveRealProfile('Stephen Curry', 'PG', 'p-curry');
    const giannis = resolveRealProfile('Giannis Antetokounmpo', 'PF', 'p-giannis');
    const lebron = resolveRealProfile('LeBron James', 'SF', 'p-lebron');
    const wemby = resolveRealProfile('Victor Wembanyama', 'C', 'p-wemby');

    // 复现用户实测缺陷：特雷·杨 2 分翻身后仰跳投绝不能出现「Logo三分 +2」！
    const traeFade2 = resolveShotMakeCallout(trae, 2, 4.9, '杨', {
      isStepback: false,
      isFadeaway: true,
      isFloater: false,
      isPostHook: false,
    });
    expect(traeFade2).toContain('翻身后仰跳投');
    expect(traeFade2).toContain('+2');
    expect(traeFade2).not.toMatch(/三分|Logo/i);

    // 特雷·杨 2 分抛投应精准触发他的招牌高抛文案（且无三分字样）
    const traeFloater2 = resolveShotMakeCallout(trae, 2, 2.8, '杨', {
      isStepback: false,
      isFadeaway: false,
      isFloater: true,
      isPostHook: false,
    });
    expect(traeFloater2).toContain('特雷杨招牌高抛打进');
    expect(traeFloater2).toContain('+2');
    expect(traeFloater2).not.toMatch(/三分|Logo/i);

    // 特雷·杨 8.5m 真超远三分才允许 Logo 三分；7.5m 常规三分不乱标 Logo
    const traeLogo3 = resolveShotMakeCallout(trae, 3, 8.5, '杨', {
      isStepback: false,
      isFadeaway: false,
      isFloater: false,
      isPostHook: false,
    });
    expect(traeLogo3).toContain('Logo三分');
    expect(traeLogo3).toContain('+3');

    const traeNormal3 = resolveShotMakeCallout(trae, 3, 7.5, '杨', {
      isStepback: false,
      isFadeaway: false,
      isFloater: false,
      isPostHook: false,
    });
    expect(traeNormal3).toContain('三分');
    expect(traeNormal3).not.toContain('Logo');

    // 库里 2 分中投绝不显示「后撤三分 +2」，字母哥 3 分绝不显示「小勾手 +3」
    const curryMid2 = resolveShotMakeCallout(curry, 2, 4.5, '库里', {
      isStepback: false,
      isFadeaway: false,
      isFloater: false,
      isPostHook: false,
    });
    expect(curryMid2).not.toMatch(/三分|Logo/i);
    expect(curryMid2).toContain('+2');

    const giannisThree = resolveShotMakeCallout(giannis, 3, 7.6, '字母哥', {
      isStepback: false,
      isFadeaway: false,
      isFloater: false,
      isPostHook: false,
    });
    expect(giannisThree).not.toMatch(/勾手|中投|抛投/);
    expect(giannisThree).toContain('+3');

    // 詹姆斯上篮绝不显示「战斧劈扣」，库里罕见扣篮绝不显示「高打板挑篮」
    const lebronLayup = resolveRimMakeCallout(
      lebron,
      false,
      false,
      'eurostep',
      'dunk-tomahawk',
      'layup-scoop',
      '詹姆斯'
    );
    expect(lebronLayup).not.toMatch(/劈扣|暴扣|砸筐/);
    const curryDunk = resolveRimMakeCallout(
      curry,
      true,
      false,
      undefined,
      'dunk-twohand',
      'layup-scoop',
      '库里'
    );
    expect(curryDunk).not.toMatch(/挑篮|上篮/);

    // 封盖横幅：库里不贴「库里极速三分」，文班保留「文班外星长臂」
    expect(resolveBlockCallout(curry, '库里')).not.toContain('三分');
    expect(resolveBlockCallout(wemby, '文班')).toContain('文班外星长臂');

    // 反证审计：若强行往 2 分回合注入「Logo三分 +2」横幅，审计引擎必须立刻检出 SHOT_STYLE_ZONE_MATCH 错误！
    const league = createInitialLeagueState('WAS');
    const sim = simulateFullGame(
      'callout-audit-proof',
      league.teams.WAS,
      league.teams.BOS,
      Object.values(league.players).filter((p) => p.teamId === 'WAS'),
      Object.values(league.players).filter((p) => p.teamId === 'BOS'),
      9017
    );
    const cleanSpatial = compileSpatialMatch(sim, 'WAS', resolveRealProfile);
    expect(auditSpatialMatchTimeline(cleanSpatial).anomalies).toEqual([]);

    const brokenCallout = structuredClone(cleanSpatial);
    const twoPtIdx = brokenCallout.syncedSim.events.findIndex(
      (e) => e.type === 'mid-make' && e.points === 2
    );
    expect(twoPtIdx).toBeGreaterThanOrEqual(0);
    brokenCallout.possessions[twoPtIdx].cues.push({
      timeSec: 2.0,
      text: '🌟 招牌绝技 · 特雷杨超远Logo三分！+2',
      tone: 'gold',
    });
    const auditRes = auditSpatialMatchTimeline(brokenCallout);
    expect(auditRes.anomalies.some((a) => a.rule === 'SHOT_STYLE_ZONE_MATCH')).toBe(true);
  });
});

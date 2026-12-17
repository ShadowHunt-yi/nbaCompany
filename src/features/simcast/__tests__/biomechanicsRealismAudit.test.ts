import { afterEach, describe, expect, it, vi } from 'vitest';
import * as THREE from 'three';
import { createInitialLeagueState } from '@/data/initialLeague';
import { simulateFullGame } from '@/engine/simEngine';
import {
  compileSpatialMatch,
  computeJumpShotGatherTicks,
  type SpatialPlayerKinematicsProfile,
} from '@/engine/spatialMatchEngine';
import { auditSpatialMatchTimeline } from '@/engine/engineAuditLog';
import {
  BALL_SURFACE_CONTACT_RADIUS,
  applyBallSurfaceHandIK,
  computeBallSurfaceHandTarget,
  createDualFootLockState,
  createHandContactHysteresisState,
  getPalmWorldNormal,
  solveDualFootGroundedLegIK,
  stepHandContactHysteresis,
} from '../biomechanicsIK';
import {
  CONTACT_BIT,
  auditPoseAnatomyBounds,
  clearMocapRegistryForTest,
  createMocapSampleMeta,
  getActionMocapProvenance,
  getMocapRuntimeStatus,
  loadMocapLibraries,
  registerMocapLibrary,
  resolveMocapClipForAction,
  resolveSignatureShotClipId,
  type CompiledMocapLibrary,
} from '../mocapClipRuntime';
import { BALL_RADIUS } from '../motionPackages';
import {
  FULL_BODY_MATCH_KEYS,
  createPoseSearchState,
  evaluateContinuousPoseSearch,
  resolveActionTransitionConfig,
  stepRigSpringsWithTransition,
  type ActionTransitionConfig,
  type PoseSearchResult,
} from '../poseSearch';
import {
  createRigQuatSpringState,
  snapRigQuatSpringState,
  stepAndApplyQuaternionInertializedRig,
  stepQuaternionSpring,
} from '../quaternionInertialization';
import {
  POSE_KEYS,
  applyPoseToRig,
  buildArticulatedRig,
  createRigSpringState,
  createSharedRigGeometries,
  createZeroPose,
  disposeSharedRigGeometries,
  evaluateBasketballPose,
  snapRigSpringState,
  type BasketballAction,
} from '../proceduralAnimEngine';
import { resolvePlayerMotionPackage, resolveSignatureProfile } from '../signatureProfiles';
import rokokoClipsJson from '../../../../public/assets/mocap/rokoko_clips.json';
import ballplayClipsJson from '../../../../public/assets/mocap/ballplay_clips.json';

function makeSpatialProfile(
  englishName: string | undefined,
  posLabel: string,
  playerId: string
): SpatialPlayerKinematicsProfile {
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
    fastRelease: sig.fastRelease,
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

describe('Biomechanics & Kinematics Realism Audit (Foot Lock, Surface Hand IK, Signature Priority, Continuous Pose Search)', () => {
  afterEach(() => {
    clearMocapRegistryForTest();
  });

  it('locks support feet in world space via dual-leg IK during deceleration/pivots with <= 0.035m XZ drift and zero knee hyperextension', () => {
    const sharedGeos = createSharedRigGeometries();
    const rig = buildArticulatedRig(
      sharedGeos,
      'home',
      0,
      new THREE.Color('#1d428a'),
      new THREE.Color('#ffc72c'),
      0xdcb995
    );
    const root = new THREE.Group();
    const bodyGroup = new THREE.Group();
    bodyGroup.add(rig.pelvisPivot);
    root.add(bodyGroup);

    const pose = createZeroPose();
    const footState = createDualFootLockState();

    // 先落地建立左脚世界支撑锁
    evaluateBasketballPose(
      {
        action: 'dribble-crossover',
        phase: 0.25,
        speed: 2.2,
        stridePhase: -0.4,
        nowSec: 1.0,
        dribblePhase: 1.0,
        jumpY: 0,
        slotIndex: 0,
      },
      pose
    );
    applyPoseToRig(rig, pose);
    root.position.set(0, 0, 0);
    bodyGroup.position.y = 0;
    solveDualFootGroundedLegIK(rig, bodyGroup, footState, {
      jumpY: 0,
      speed: 2.2,
      stridePhase: -0.4,
      dtSec: 0,
      heightScale: 1.0,
      contactMask: CONTACT_BIT.L_FOOT_FLOOR,
      mocapMatched: true,
      action: 'dribble-crossover',
    });

    expect(footState.left.locked).toBe(true);
    const initialLockX = footState.left.lockX;
    const initialLockZ = footState.left.lockZ;

    // 模拟急停重心横向转移 0.14m（12 帧），支撑左脚必须钉死在世界原位而非随骨盆滑步！
    const shoeL = new THREE.Vector3();
    const shoeR = new THREE.Vector3();
    let maxDrift = 0;
    for (let f = 1; f <= 12; f++) {
      const shift = (f / 12) * 0.14;
      applyPoseToRig(rig, pose);
      root.position.set(shift, 0, shift * 0.5);
      bodyGroup.position.y = 0;
      solveDualFootGroundedLegIK(rig, bodyGroup, footState, {
        jumpY: 0,
        speed: 1.4,
        stridePhase: -0.4,
        dtSec: 1 / 60,
        heightScale: 1.0,
        contactMask: CONTACT_BIT.L_FOOT_FLOOR,
        mocapMatched: true,
        action: 'dribble-crossover',
      });
      root.updateMatrixWorld(true);
      rig.leftShoeSlot.getWorldPosition(shoeL);
      rig.rightShoeSlot.getWorldPosition(shoeR);

      const worldDrift = Math.hypot(shoeL.x - initialLockX, shoeL.z - initialLockZ);
      if (worldDrift > maxDrift) maxDrift = worldDrift;

      // 膝关节严格前屈（防反屈），鞋底不穿入地板
      expect(rig.leftKneePivot.rotation.x).toBeGreaterThanOrEqual(0);
      expect(rig.rightKneePivot.rotation.x).toBeGreaterThanOrEqual(0);
      expect(Math.min(shoeL.y, shoeR.y)).toBeGreaterThanOrEqual(-0.025);
      expect(Math.min(shoeL.y, shoeR.y)).toBeLessThanOrEqual(0.035);
    }

    // 世界空间漂移 <= 0.035m（远优于未锁脚时的 0.156m 滑步！）
    expect(maxDrift).toBeLessThanOrEqual(0.035);

    // 起跳腾空后自动释放双脚锁
    solveDualFootGroundedLegIK(rig, bodyGroup, footState, {
      jumpY: 0.45,
      speed: 2.0,
      stridePhase: 0.5,
      dtSec: 1 / 60,
      heightScale: 1.0,
      contactMask: 0,
      mocapMatched: false,
      action: 'shoot-jumper',
    });
    expect(footState.left.locked).toBe(false);
    expect(footState.right.locked).toBe(false);

    disposeSharedRigGeometries(sharedGeos);
  });

  it('targets basketball surface (never ball center), separates both hands, and enforces contact hysteresis', () => {
    const sharedGeos = createSharedRigGeometries();
    const rig = buildArticulatedRig(
      sharedGeos,
      'home',
      0,
      new THREE.Color('#007a33'),
      new THREE.Color('#ffffff'),
      0xc68642
    );
    const root = new THREE.Group();
    const bodyGroup = new THREE.Group();
    bodyGroup.add(rig.pelvisPivot);
    root.add(bodyGroup);
    root.position.set(0, 0, 0);

    const ballPos = new THREE.Vector3(0.06, 1.38, 0.34);
    const hoopPos = new THREE.Vector3(12.65, 3.05, 0);
    const tgtL = new THREE.Vector3();
    const tgtR = new THREE.Vector3();

    // 1. 验证投篮合球 & 双手抢板的球面接触点精确落在外表面且双手无重叠
    for (const action of ['shoot-jumper', 'rebound-snatch'] as const) {
      computeBallSurfaceHandTarget(ballPos, 0, 'left', 'both-ball', action, 'hold', tgtL);
      computeBallSurfaceHandTarget(ballPos, 0, 'right', 'both-ball', action, 'hold', tgtR);
      expect(tgtL.distanceTo(ballPos)).toBeCloseTo(BALL_SURFACE_CONTACT_RADIUS, 4);
      expect(tgtR.distanceTo(ballPos)).toBeCloseTo(BALL_SURFACE_CONTACT_RADIUS, 4);
      expect(tgtL.distanceTo(tgtR)).toBeGreaterThanOrEqual(0.28);
    }

    // 2. 验证单手运球接触点位于篮球顶部偏后上表面（y > ballPos.y + 0.14m）
    computeBallSurfaceHandTarget(ballPos, 0, 'right', 'right-ball', 'dribble-run', 'dribble', tgtR);
    expect(tgtR.distanceTo(ballPos)).toBeCloseTo(BALL_SURFACE_CONTACT_RADIUS, 4);
    expect(tgtR.y).toBeGreaterThan(ballPos.y + 0.14);

    // 3. 实际接入骨骼 IK 校验：掌心 Socket 落在球面附近（绝不穿透至球心 < 0.12m），且双手掌心间距 >= 0.22m
    const pose = createZeroPose();
    evaluateBasketballPose(
      {
        action: 'shoot-jumper',
        phase: 0.36,
        speed: 0,
        stridePhase: 0,
        nowSec: 1.0,
        dribblePhase: 0,
        jumpY: 0,
        slotIndex: 0,
      },
      pose
    );
    applyPoseToRig(rig, pose);
    const hyst = createHandContactHysteresisState();
    applyBallSurfaceHandIK(
      rig,
      hyst,
      ballPos,
      hoopPos,
      0,
      'both-ball',
      1.0,
      0,
      'shoot-jumper',
      0.36,
      'hold',
      false
    );
    root.updateMatrixWorld(true);
    const handL = new THREE.Vector3();
    const handR = new THREE.Vector3();
    rig.leftHandSocket.getWorldPosition(handL);
    rig.rightHandSocket.getWorldPosition(handR);

    const distL = handL.distanceTo(ballPos);
    const distR = handR.distanceTo(ballPos);
    // 严格收紧门禁：左右掌心均绝不穿入篮球内部（>= BALL_RADIUS = 0.19m），且贴合目标球面半径（误差 <= 3.2cm）！
    expect(distL).toBeGreaterThanOrEqual(BALL_RADIUS);
    expect(distR).toBeGreaterThanOrEqual(BALL_RADIUS);
    expect(Math.abs(distL - BALL_SURFACE_CONTACT_RADIUS)).toBeLessThanOrEqual(0.032);
    expect(Math.abs(distR - BALL_SURFACE_CONTACT_RADIUS)).toBeLessThanOrEqual(0.032);
    expect(handL.distanceTo(handR)).toBeGreaterThanOrEqual(0.24);

    // 验证手腕/前臂朝向求解：左右掌心内法线必须真正朝向球心（dot >= 0.55），而非背对球面
    const palmNormL = new THREE.Vector3();
    const palmNormR = new THREE.Vector3();
    getPalmWorldNormal(rig, 'left', palmNormL);
    getPalmWorldNormal(rig, 'right', palmNormR);
    const toBallL = ballPos.clone().sub(handL).normalize();
    const toBallR = ballPos.clone().sub(handR).normalize();
    expect(palmNormL.dot(toBallL)).toBeGreaterThanOrEqual(0.55);
    expect(palmNormR.dot(toBallR)).toBeGreaterThanOrEqual(0.55);

    // 4. 接触迟滞校验：1 帧偶发脱靶不瞬时归零，进入球飞行态后立刻释放不隔空粘球
    const stepOut = { leftWeight: 0, rightWeight: 0 };
    stepHandContactHysteresis(hyst, 'both-ball', 0.9, 0.016, 'rebound-snatch', 0.4, false, stepOut);
    stepHandContactHysteresis(hyst, 'none', 0, 0.016, 'rebound-snatch', 0.42, false, stepOut);
    expect(stepOut.rightWeight).toBeGreaterThan(0.35);

    for (let k = 0; k < 10; k++) {
      stepHandContactHysteresis(hyst, 'none', 0, 0.03, 'idle', 0, true, stepOut);
    }
    expect(stepOut.leftWeight).toBeLessThan(0.05);
    expect(stepOut.rightWeight).toBeLessThan(0.05);

    disposeSharedRigGeometries(sharedGeos);
  });

  it('preserves superstar signature shot separation (Curry vs Durant) even with all 35 MoCap clips loaded and covers high-value actions', () => {
    registerMocapLibrary(rokokoClipsJson as unknown as CompiledMocapLibrary);
    registerMocapLibrary(ballplayClipsJson as unknown as CompiledMocapLibrary);

    const curryPkg = resolvePlayerMotionPackage('Stephen Curry', 'PG', 'p-curry');
    const kdPkg = resolvePlayerMotionPackage('Kevin Durant', 'PF', 'p-kd');
    const jokicPkg = resolvePlayerMotionPackage('Nikola Jokic', 'C', 'p-jokic');
    const birdPkg = resolvePlayerMotionPackage('Larry Bird', 'SF', 'p-bird');

    // 专属投篮切片路由（极速一段式 -> sm_jump_shot，高点/金鸡独立 -> sm_jump_shot_high，地板流颠投 -> sm_set_shot）
    expect(resolveSignatureShotClipId(curryPkg)).toBe('sm_jump_shot');
    expect(resolveSignatureShotClipId(kdPkg)).toBe('sm_jump_shot_high');
    expect(resolveSignatureShotClipId(jokicPkg)).toBe('sm_jump_shot_high');
    expect(resolveSignatureShotClipId(birdPkg)).toBe('sm_set_shot');

    // 同槽位、同阶段对比加载真实动捕后的库里 vs 杜兰特：必须完整保留球星出手差异（绝不再压成 0.146 rad！）
    const curryPose = createZeroPose();
    const kdPose = createZeroPose();
    const curryMeta = createMocapSampleMeta();
    const kdMeta = createMocapSampleMeta();

    let maxShoulderDiff = 0;
    let maxWristDiff = 0;
    let maxHipDiff = 0;
    for (const phase of [0.46, 0.54, 0.62, 0.72]) {
      evaluateBasketballPose(
        {
          action: 'shoot-jumper',
          phase,
          speed: 0,
          stridePhase: 0,
          nowSec: 2.0,
          dribblePhase: 0,
          jumpY: 0.35,
          slotIndex: 0,
          motionPkg: curryPkg,
          mocapMetaOut: curryMeta,
        },
        curryPose
      );
      evaluateBasketballPose(
        {
          action: 'shoot-jumper',
          phase,
          speed: 0,
          stridePhase: 0,
          nowSec: 2.0,
          dribblePhase: 0,
          jumpY: 0.45,
          slotIndex: 0,
          motionPkg: kdPkg,
          mocapMetaOut: kdMeta,
        },
        kdPose
      );

      expect(curryMeta.matched).toBe(true);
      expect(kdMeta.matched).toBe(true);
      expect(curryMeta.clipId).toBe('sm_jump_shot');
      expect(kdMeta.clipId).toBe('sm_jump_shot_high');
      expect(auditPoseAnatomyBounds(curryPose)).toEqual([]);
      expect(auditPoseAnatomyBounds(kdPose)).toEqual([]);

      maxShoulderDiff = Math.max(maxShoulderDiff, Math.abs(curryPose.rShoulderX - kdPose.rShoulderX));
      maxWristDiff = Math.max(maxWristDiff, Math.abs(curryPose.rWristX - kdPose.rWristX));
      maxHipDiff = Math.max(maxHipDiff, Math.abs(curryPose.lHipX - kdPose.lHipX));
    }

    expect(maxShoulderDiff).toBeGreaterThanOrEqual(0.32);
    expect(maxWristDiff).toBeGreaterThanOrEqual(0.11);
    expect(maxHipDiff).toBeGreaterThanOrEqual(0.03);

    // 验证原未绑定的高价值动作（扣篮/低位/卡位/对抗/封盖起落）全部纳入受控残差动捕且 0 解剖违规
    const newlyCoveredActions: BasketballAction[] = [
      'dunk-tomahawk',
      'dunk-twohand',
      'dunk-windmill',
      'post-backdown',
      'post-defend',
      'rebound-boxout',
      'rebound-chin',
      'rim-contact-finish',
      'block-load',
      'block-land',
      'contact-bump-off',
      'shoot-floater',
    ];
    const tmpPose = createZeroPose();
    const tmpMeta = createMocapSampleMeta();
    for (const act of newlyCoveredActions) {
      expect(resolveMocapClipForAction(act)).not.toBeNull();
      evaluateBasketballPose(
        {
          action: act,
          phase: 0.5,
          speed: 2.5,
          stridePhase: 0.8,
          nowSec: 1.5,
          dribblePhase: 0,
          jumpY: act.startsWith('dunk-') ? 0.55 : 0,
          slotIndex: 1,
          mocapMetaOut: tmpMeta,
        },
        tmpPose
      );
      expect(tmpMeta.matched).toBe(true);
      expect(auditPoseAnatomyBounds(tmpPose)).toEqual([]);
    }
  });

  it('makes fastRelease and releaseSpeedMult genuinely drive 24Hz spatial shot timing while keeping 0 timeline anomalies', () => {
    const curry = computeJumpShotGatherTicks(1.28, true, false);
    const balanced = computeJumpShotGatherTicks(1.04, false, false);
    const slowTwoMotion = computeJumpShotGatherTicks(0.88, false, false);

    // 库里极速出手（8 帧 = 0.333s）显著快于常规（11 帧）和滞空二段（13–14 帧），且严守 >= 8 帧防闪现底线！
    expect(curry.totalGatherTicks).toBeGreaterThanOrEqual(8);
    expect(curry.totalGatherTicks).toBeLessThan(balanced.totalGatherTicks);
    expect(balanced.totalGatherTicks).toBeLessThan(slowTwoMotion.totalGatherTicks);
    expect(slowTwoMotion.totalGatherTicks - curry.totalGatherTicks).toBeGreaterThanOrEqual(4);

    // 真实整场编译校验：对比 fastRelease 队伍 vs 慢速二段队伍的实际 24Hz 出手蓄力帧数均值
    const league = createInitialLeagueState('GSW');
    const gsw = league.teams['GSW'];
    const bos = league.teams['BOS'];
    const gswRoster = Object.values(league.players).filter((p) => p.teamId === 'GSW');
    const bosRoster = Object.values(league.players).filter((p) => p.teamId === 'BOS');
    const sim = simulateFullGame('release-timing-audit', gsw, bos, gswRoster, bosRoster, 202731);

    const fastCompiled = compileSpatialMatch(sim, gsw.id, (name, pos, id) => {
      const base = makeSpatialProfile(name, pos, id);
      return { ...base, releaseSpeedMult: 1.28, fastRelease: true };
    });
    const slowCompiled = compileSpatialMatch(sim, gsw.id, (name, pos, id) => {
      const base = makeSpatialProfile(name, pos, id);
      return { ...base, releaseSpeedMult: 0.86, fastRelease: false };
    });

    expect(auditSpatialMatchTimeline(fastCompiled).anomalies).toEqual([]);
    expect(auditSpatialMatchTimeline(slowCompiled).anomalies).toEqual([]);

    const avgNormalJumperGatherFrames = (compiled: typeof fastCompiled) => {
      let sum = 0;
      let count = 0;
      for (const pos of compiled.possessions) {
        if (!pos.releaseRecord || pos.releaseRecord.action !== 'shoot-jumper') continue;
        const actorIdx = (pos.actorTeam === 'home' ? 0 : 5) + pos.actorSlot;
        let frames = 0;
        for (let k = pos.releaseRecord.frameIndex - 1; k >= 0; k--) {
          const fr = pos.frames[k];
          if (fr.phase === 'drive-or-shot' && fr.players[actorIdx].action === 'shoot-jumper') {
            frames += 1;
          } else {
            break;
          }
        }
        if (frames > 0) {
          sum += frames;
          count += 1;
        }
      }
      return { avg: count > 0 ? sum / count : 0, count };
    };

    const fastStats = avgNormalJumperGatherFrames(fastCompiled);
    const slowStats = avgNormalJumperGatherFrames(slowCompiled);
    expect(fastStats.count).toBeGreaterThan(10);
    expect(slowStats.count).toBeGreaterThan(10);
    expect(fastStats.avg).toBeGreaterThanOrEqual(8);
    expect(slowStats.avg - fastStats.avg).toBeGreaterThanOrEqual(3.5);
  });

  it('performs continuous feature-based pose search with switch hysteresis and bounds angular velocity across abrupt action transitions', () => {
    registerMocapLibrary(rokokoClipsJson as unknown as CompiledMocapLibrary);
    registerMocapLibrary(ballplayClipsJson as unknown as CompiledMocapLibrary);

    const searchState = createPoseSearchState();
    const res: PoseSearchResult = {
      clipId: undefined,
      phaseOffset: 0,
      actionChanged: false,
      clipSwitched: false,
      matchedCrossAction: false,
    };
    expect(FULL_BODY_MATCH_KEYS.length).toBe(16);
    const curPose = createZeroPose();
    const searchSpring = createRigSpringState();
    snapRigSpringState(searchSpring, curPose);

    // 1. 连续特征搜索随横向变向方向与角速度自动择优切片
    evaluateContinuousPoseSearch(
      searchState,
      {
        action: 'dribble-crossover',
        curPose,
        springState: searchSpring,
        speed: 4.6,
        velLocalFwd: 2.0,
        velLocalLat: -2.6,
        accelMag: 4.0,
        ikMode: 'left-ball',
        jumpY: 0,
        slotIndex: 0,
        dtSec: 0.2,
      },
      res
    );
    const leftChoice = res.clipId;
    expect(leftChoice).toBeDefined();

    // 微小噪声下受切招滞回保护，不会抖动闪切
    let thrashSwitches = 0;
    for (let i = 0; i < 8; i++) {
      evaluateContinuousPoseSearch(
        searchState,
        {
          action: 'dribble-crossover',
          curPose,
          speed: 4.6 + (i % 2 === 0 ? 0.08 : -0.08),
          velLocalFwd: 2.0,
          velLocalLat: -2.4,
          accelMag: 3.8,
          ikMode: 'left-ball',
          jumpY: 0,
          slotIndex: 0,
          dtSec: 0.16,
        },
        res
      );
      if (res.clipSwitched) thrashSwitches += 1;
    }
    expect(thrashSwitches).toBe(0);

    // 2. 高冲击动作连续切换（变向 -> 后撤步跳投 -> 撞掩护 -> 封盖落地）：单帧角速度严格受控无尖峰
    const springState = createRigSpringState();
    const targetPose = createZeroPose();
    const livePose = createZeroPose();
    const prevPose = createZeroPose();
    const cfg: ActionTransitionConfig = {
      upperHalfLife: 0.044,
      lowerHalfLife: 0.048,
      maxAngularVel: 14.5,
      maxLinearVel: 2.8,
    };

    const sequence: Array<{ action: BasketballAction; phase: number; speed: number; jumpY: number }> = [
      { action: 'dribble-crossover', phase: 0.4, speed: 5.5, jumpY: 0 },
      { action: 'shoot-stepback', phase: 0.55, speed: 2.1, jumpY: 0.35 },
      { action: 'contact-screen-hit', phase: 0.35, speed: 3.4, jumpY: 0 },
      { action: 'block-swat', phase: 0.5, speed: 1.5, jumpY: 0.6 },
      { action: 'block-land', phase: 0.4, speed: 0.8, jumpY: 0 },
    ];

    const dt = 1 / 60;
    snapRigSpringState(springState, livePose);

    let prevAct: BasketballAction = 'idle';
    let peakAngularRate = 0;
    for (const seg of sequence) {
      resolveActionTransitionConfig(prevAct, seg.action, 1.0, cfg);
      for (let f = 0; f < 10; f++) {
        evaluateBasketballPose(
          {
            action: seg.action,
            phase: seg.phase,
            speed: seg.speed,
            stridePhase: f * 0.2,
            nowSec: f * dt,
            dribblePhase: f * 0.3,
            jumpY: seg.jumpY,
            slotIndex: 0,
          },
          targetPose
        );
        for (const k of POSE_KEYS) prevPose[k] = livePose[k];
        stepRigSpringsWithTransition(springState, targetPose, livePose, cfg, dt);

        for (const k of POSE_KEYS) {
          if (k === 'pelvisX' || k === 'pelvisY') continue;
          const angRate = Math.abs(livePose[k] - prevPose[k]) / dt;
          if (angRate > peakAngularRate) peakAngularRate = angRate;
          expect(Number.isFinite(livePose[k])).toBe(true);
        }
      }
      prevAct = seg.action;
    }

    // 所有动作切换过程的最大关节角速度严格受限（<= 17.5 rad/s，杜绝 1 帧突跳与爆帧抖动！）
    expect(peakAngularRate).toBeLessThanOrEqual(17.5);
  });

  it('uses SO(3) quaternion shortest-arc inertialization on ball joints and reports truthful mocap provenance & fallback status', async () => {
    // 1. 验证 SO(3) 四元数弹簧在大转肩/180° 翻身下沿最短测地弧平滑收敛，角速度受限且无万向翻转
    const qStart = new THREE.Quaternion().setFromEuler(new THREE.Euler(-0.2, 0.1, 0.15, 'XYZ'));
    const qTarget = new THREE.Quaternion().setFromEuler(new THREE.Euler(-2.45, -0.55, 0.45, 'XYZ'));
    // 故意取反号等价四元数 -qTarget 测试半球规范化（必须沿最短弧，而非绕 300° 远路！）
    const qTargetNeg = qTarget.clone();
    qTargetNeg.set(-qTarget.x, -qTarget.y, -qTarget.z, -qTarget.w);

    const joint = { q: qStart.clone(), w: new THREE.Vector3() };
    const dt = 1 / 60;
    const initAngle = qStart.angleTo(qTarget);
    let prevAngle = initAngle;
    let maxStepAngle = 0;

    for (let f = 0; f < 45; f++) {
      const prevQ = joint.q.clone();
      stepQuaternionSpring(joint, qTargetNeg, 0.04, dt, 14.0);
      const stepAngle = prevQ.angleTo(joint.q);
      if (stepAngle > maxStepAngle) maxStepAngle = stepAngle;
      expect(joint.w.length()).toBeLessThanOrEqual(14.01);
      const curAngle = joint.q.angleTo(qTarget);
      // 最短弧单调逼近目标（允许微小数值容差）
      expect(curAngle).toBeLessThanOrEqual(prevAngle + 1e-4);
      prevAngle = curAngle;
    }
    expect(joint.q.angleTo(qTarget)).toBeLessThan(0.05);
    expect(maxStepAngle / dt).toBeLessThanOrEqual(14.5);

    // 2. 完整骨骼混合四元数惯性化步进无 NaN 且保持单位四元数
    const sharedGeos = createSharedRigGeometries();
    const rig = buildArticulatedRig(
      sharedGeos,
      'home',
      0,
      new THREE.Color('#1d428a'),
      new THREE.Color('#ffc72c'),
      0xdcb995
    );
    const eulerState = createRigSpringState();
    const quatState = createRigQuatSpringState();
    const livePose = createZeroPose();
    const targetPose = createZeroPose();
    snapRigSpringState(eulerState, livePose);
    snapRigQuatSpringState(quatState, livePose);
    evaluateBasketballPose(
      {
        action: 'shoot-fadeaway',
        phase: 0.55,
        speed: 1.5,
        stridePhase: 0.4,
        nowSec: 1.2,
        dribblePhase: 0,
        jumpY: 0.48,
        slotIndex: 0,
      },
      targetPose
    );
    const cfg: ActionTransitionConfig = {
      upperHalfLife: 0.036,
      lowerHalfLife: 0.048,
      maxAngularVel: 15.0,
      maxLinearVel: 2.6,
    };
    for (let f = 0; f < 20; f++) {
      stepAndApplyQuaternionInertializedRig(rig, eulerState, quatState, targetPose, livePose, cfg, dt);
      expect(Math.abs(rig.rightShoulderPivot.quaternion.length() - 1)).toBeLessThan(1e-4);
      expect(Math.abs(rig.chestPivot.quaternion.length() - 1)).toBeLessThan(1e-4);
    }
    disposeSharedRigGeometries(sharedGeos);

    // 3. 诚实区分原生光学动捕 vs 程序化+借用残差 vs 纯程序化，以及加载失败时绝不展示 ready/PROPLAY！
    expect(getActionMocapProvenance('shoot-jumper')).toBe('native-mocap');
    expect(getActionMocapProvenance('dribble-crossover')).toBe('native-mocap');
    expect(getActionMocapProvenance('dunk-windmill')).toBe('procedural-plus-residual');
    expect(getActionMocapProvenance('post-backdown')).toBe('procedural-plus-residual');
    expect(getActionMocapProvenance('foul-call')).toBe('procedural-plus-residual');

    clearMocapRegistryForTest();
    expect(getMocapRuntimeStatus()).toBe('loading');
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new Error('offline')));
    await loadMocapLibraries('/');
    expect(getMocapRuntimeStatus()).toBe('procedural-fallback');
    vi.unstubAllGlobals();

    registerMocapLibrary(rokokoClipsJson as unknown as CompiledMocapLibrary);
    expect(getMocapRuntimeStatus()).toBe('ready');
  });
});

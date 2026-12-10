import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import {
  POSE_KEYS,
  RIG_JOINT_COUNT,
  applyPlayerAppearanceDNA,
  applyPoseToRig,
  applyTwoBoneArmIK,
  buildArticulatedRig,
  createSharedRigGeometries,
  createZeroPose,
  disposeSharedRigGeometries,
  evaluateBasketballPose,
  type BasketballAction,
} from '../proceduralAnimEngine';
import {
  BALL_RADIUS,
  DRIBBLE_PACKAGES,
  DRIBBLE_STYLES,
  JUMP_SHOT_BASES,
  JUMP_SHOT_UPPERS,
  evaluatePhysicsDribbleBall,
} from '../motionPackages';
import {
  sampleDribbleMocapCurve,
  sampleGaitMocapCurve,
  sampleHesiDribbleCurve,
  sampleJumpShotMocapCurve,
} from '../basketballMocapCurves';
import { resolvePlayerMotionPackage } from '../signatureProfiles';
import {
  resolveEraShortsFit,
  resolvePlayerAppearanceDNA,
} from '../playerAppearanceDNA';
import {
  audit3DPhysicsContinuity,
  buildDualEngineAuditReport,
  type Render3DFrameSample,
} from '@/engine/engineAuditLog';
import { createInitialLeagueState } from '@/data/initialLeague';
import { simulateFullGame } from '@/engine/simEngine';

const ALL_42_ACTIONS: BasketballAction[] = [
  'idle',
  'run',
  'defense-slide',
  'screen-set',
  'foul-call',
  'celebrate',
  'stumble',
  'pass-chest',
  'pass-lob',
  'dribble-run',
  'dribble-sizeup',
  'dribble-crossover',
  'dribble-between-legs',
  'dribble-behind-back',
  'dribble-hesi',
  'dribble-spin',
  'dribble-stepback-escape',
  'dribble-in-and-out',
  'contact-bump-off',
  'contact-bump-def',
  'contact-screen-hit',
  'post-backdown',
  'post-defend',
  'rim-contact-finish',
  'shoot-jumper',
  'shoot-stepback',
  'shoot-fadeaway',
  'shoot-floater',
  'shoot-hook',
  'shoot-ft',
  'layup-scoop',
  'layup-eurostep',
  'layup-reverse',
  'dunk-tomahawk',
  'dunk-twohand',
  'dunk-windmill',
  'block-load',
  'block-swat',
  'block-land',
  'rebound-boxout',
  'rebound-snatch',
  'rebound-chin',
];

describe('Round 1-3 Physics Continuity, 24-Joint Combinatorial Modeling & NBA 2K Motion Packages Audit', () => {
  it('upgrades skeleton to 24 anatomical joints with 36 spring channels (incl. pelvisX) and evaluates all 42 actions cleanly', () => {
    expect(RIG_JOINT_COUNT).toBe(24);
    expect(POSE_KEYS.length).toBe(36);

    const geos = createSharedRigGeometries();
    const rig = buildArticulatedRig(
      geos,
      'home',
      0,
      new THREE.Color('#007A33'),
      new THREE.Color('#BA9653'),
      0xdcb995
    );
    expect(rig.spinePivot).toBeDefined();
    expect(rig.chestPivot).toBeDefined();
    expect(rig.neckPivot).toBeDefined();
    expect(rig.leftClaviclePivot).toBeDefined();
    expect(rig.rightClaviclePivot).toBeDefined();
    expect(rig.leftWristPivot).toBeDefined();
    expect(rig.rightWristPivot).toBeDefined();
    expect(rig.leftAnklePivot).toBeDefined();
    expect(rig.rightAnklePivot).toBeDefined();

    const curryPkg = resolvePlayerMotionPackage('Stephen Curry', 'PG');
    const pose = createZeroPose();
    for (const action of ALL_42_ACTIONS) {
      for (const phase of [0, 0.2, 0.5, 0.8, 1.0]) {
        evaluateBasketballPose(
          {
            action,
            phase,
            speed: 7.4,
            stridePhase: phase * 8,
            nowSec: phase * 3.5,
            dribblePhase: phase * Math.PI * 4,
            jumpY: action.startsWith('dunk') ? 0.96 : action.startsWith('shoot') ? 0.45 : 0,
            slotIndex: 0,
            motionPkg: curryPkg,
          },
          pose
        );
        for (const k of POSE_KEYS) {
          expect(Number.isFinite(pose[k])).toBe(true);
        }
        expect(pose.lKneeX).toBeGreaterThanOrEqual(0);
        expect(pose.rKneeX).toBeGreaterThanOrEqual(0);
      }
    }

    // 校验 24 关节新层级（含胸椎旋转与锁骨抬肩）下 2-Bone Arm IK 依然精确命中目标（误差 < 0.08m）
    const root = new THREE.Group();
    root.add(rig.pelvisPivot);
    const twistedPose = createZeroPose();
    twistedPose.spineYaw = 0.25;
    twistedPose.chestYaw = 0.22;
    twistedPose.rClavicleZ = 0.14;
    applyPoseToRig(rig, twistedPose);
    root.updateMatrixWorld(true);

    const targetBall = new THREE.Vector3(0.32, 1.56, 0.45);
    applyTwoBoneArmIK(rig, 'right', targetBall, 1.0);
    root.updateMatrixWorld(true);
    const handPos = new THREE.Vector3();
    rig.rightHandSocket.getWorldPosition(handPos);
    expect(handPos.distanceTo(targetBall)).toBeLessThan(0.08);

    disposeSharedRigGeometries(geos);
  });

  it('delivers authentic NBA 2K Dribble Styles, 8 Dribble Packages, 36 Jump Shot Combinations & Gravity V-Cusp Bounce', () => {
    expect(Object.keys(DRIBBLE_STYLES).length).toBe(10);
    expect(Object.keys(DRIBBLE_PACKAGES).length).toBe(8);
    expect(Object.keys(JUMP_SHOT_BASES).length).toBe(6);
    expect(Object.keys(JUMP_SHOT_UPPERS).length).toBe(6);

    const curry = resolvePlayerMotionPackage('Stephen Curry', 'PG');
    const mj = resolvePlayerMotionPackage('Michael Jordan', 'SG');
    const jokic = resolvePlayerMotionPackage('Nikola Jokić', 'C');
    const dirk = resolvePlayerMotionPackage('Dirk Nowitzki', 'PF');
    const kd = resolvePlayerMotionPackage('Kevin Durant', 'PF');

    // 库里极速低弹一段式 vs 乔丹超高弹滞空二段式 vs 约基奇地板流
    expect(curry.dribbleStyle.dribbleHz).toBeGreaterThan(jokic.dribbleStyle.dribbleHz + 0.7);
    expect(mj.shotBase.jumpHeightMeters).toBeGreaterThan(curry.shotBase.jumpHeightMeters + 0.2);
    expect(mj.shotBase.twoMotionHitch).toBeGreaterThan(0.2);
    expect(dirk.shotBase.oneLegFade).toBe(true);
    expect(kd.shotUpper.releaseShoulderX).toBeLessThan(curry.shotUpper.releaseShoulderX);

    // 验证不同投篮包在骨骼层产出显著不同的肩部举球角、手腕压腕角与腿部姿态
    const pCurry = createZeroPose();
    const pDirk = createZeroPose();
    const pKD = createZeroPose();
    const baseInput = {
      action: 'shoot-jumper' as const,
      phase: 0.62,
      speed: 0.2,
      stridePhase: 0,
      nowSec: 2,
      dribblePhase: 0,
      jumpY: 0.5,
      slotIndex: 0,
    };
    evaluateBasketballPose({ ...baseInput, motionPkg: curry }, pCurry);
    evaluateBasketballPose({ ...baseInput, motionPkg: dirk }, pDirk);
    evaluateBasketballPose({ ...baseInput, motionPkg: kd }, pKD);
    // 诺维茨基单脚金鸡独立抬膝与库里双脚起跳显著不同
    expect(Math.abs(pDirk.lHipX - pCurry.lHipX) + Math.abs(pDirk.rHipX - pCurry.rHipX)).toBeGreaterThan(0.4);
    // 死神超高举球点 vs 库里胸前快推
    expect(Math.abs(pKD.rShoulderX - pCurry.rShoulderX)).toBeGreaterThan(0.25);

    // 验证真实重力 V 形触地反弹与触地橡胶压扁形变（Squash & Stretch）
    const carrierPos = new THREE.Vector3(0, 0, 0);
    const rightHand = new THREE.Vector3(0.3, 1.0, 0.35);
    const outFloor = new THREE.Vector3();
    const outPocket = new THREE.Vector3();
    // cycle = 0.5 (dribblePhase = Math.PI) 为触地瞬间
    const resFloor = evaluatePhysicsDribbleBall(
      carrierPos,
      0,
      Math.PI,
      curry.dribbleStyle,
      'dribble-run',
      rightHand,
      outFloor
    );
    const resPocket = evaluatePhysicsDribbleBall(
      carrierPos,
      0,
      0,
      curry.dribbleStyle,
      'dribble-run',
      rightHand,
      outPocket
    );
    expect(outFloor.y).toBeCloseTo(BALL_RADIUS, 2);
    expect(resFloor.scaleY).toBeLessThan(0.9);
    expect(resFloor.scaleXZ).toBeGreaterThan(1.05);
    expect(outPocket.y).toBeGreaterThan(0.75);
    expect(resPocket.scaleY).toBeCloseTo(1.0, 2);

    // 验证体前变向真实左右换手归属
    const outCross1 = new THREE.Vector3();
    const outCross2 = new THREE.Vector3();
    const crossA = evaluatePhysicsDribbleBall(
      carrierPos,
      0,
      0.1,
      curry.dribbleStyle,
      'dribble-crossover',
      rightHand,
      outCross1
    );
    const crossB = evaluatePhysicsDribbleBall(
      carrierPos,
      0,
      Math.PI * 1.9,
      curry.dribbleStyle,
      'dribble-crossover',
      rightHand,
      outCross2
    );
    expect(crossA.activeHand).not.toBe(crossB.activeHand);
  });

  it('produces unique combinatorial 24-joint models across eras and stars without slot-based skin bugs', () => {
    expect(resolveEraShortsFit(1984)).toBe('retro-short');
    expect(resolveEraShortsFit(2004)).toBe('baggy-2000s');
    expect(resolveEraShortsFit(2026)).toBe('modern-tailored');

    const bird84 = resolvePlayerAppearanceDNA('Larry Bird', 'bird', 'SF', 1.05, 1.0, 1.04, 1984);
    const mj84 = resolvePlayerAppearanceDNA('Michael Jordan', 'mj', 'SG', 1.01, 0.98, 1.06, 1984);
    const kareem84 = resolvePlayerAppearanceDNA('Kareem Abdul-Jabbar', 'kaj', 'C', 1.15, 0.96, 1.16, 1984);
    const harden26 = resolvePlayerAppearanceDNA('James Harden', 'jh', 'SG', 0.99, 1.08, 1.05, 2026);
    const ai01 = resolvePlayerAppearanceDNA('Allen Iverson', 'ai', 'PG', 0.9, 0.88, 0.96, 2001);
    const wemby26 = resolvePlayerAppearanceDNA('Victor Wembanyama', 'vw', 'C', 1.18, 0.86, 1.24, 2026);
    const shaq01 = resolvePlayerAppearanceDNA("Shaquille O'Neal", 'so', 'C', 1.15, 1.24, 1.18, 2001);

    // 真实球星标志特征校验
    expect(bird84.skinTone).toBe('fair-light');
    expect(bird84.hairStyle).toBe('long-flow');
    expect(bird84.facialHair).toBe('mustache');
    expect(bird84.shortsFit).toBe('retro-short');

    expect(kareem84.hasGoggles).toBe(true);
    expect(harden26.facialHair).toBe('bushy-beard');
    expect(ai01.hairStyle).toBe('cornrows');
    expect(ai01.armSleeve).toBe('right');
    expect(ai01.shortsFit).toBe('baggy-2000s');
    expect(shaq01.shoulderWidth).toBeGreaterThan(wemby26.shoulderWidth + 0.2);
    expect(mj84.skinTone).not.toBe(bird84.skinTone);

    // 组合式外观注入 24 关节骨骼验证：1984 超短裤 vs 2001 宽大长裤几何比例显著差异
    const geos = createSharedRigGeometries();
    const rig = buildArticulatedRig(
      geos,
      'home',
      0,
      new THREE.Color('#007A33'),
      new THREE.Color('#BA9653'),
      0xdcb995
    );
    const bodyGroup = new THREE.Group();
    bodyGroup.add(rig.pelvisPivot);

    applyPlayerAppearanceDNA(rig, bodyGroup, bird84, 'home', '#007A33');
    const retroShortsY = rig.shortsSlot.scale.y;
    expect(rig.appearance.gogglesGroup.visible).toBe(false);

    applyPlayerAppearanceDNA(rig, bodyGroup, kareem84, 'home', '#552583');
    expect(rig.appearance.gogglesGroup.visible).toBe(true);

    applyPlayerAppearanceDNA(rig, bodyGroup, ai01, 'away', '#006BB6');
    const baggyShortsY = rig.shortsSlot.scale.y;
    expect(baggyShortsY).toBeGreaterThan(retroShortsY + 0.35);

    // 50 名随机角色球员排列组合多样性 + 确定性幂等校验
    const seenCombos = new Set<string>();
    const seenSkins = new Set<string>();
    const seenHairs = new Set<string>();
    for (let i = 0; i < 50; i++) {
      const dna1 = resolvePlayerAppearanceDNA(`Role Player ${i}`, `rp-${i}`, 'SF', 1.0, 1.0, 1.0, 2026);
      const dna2 = resolvePlayerAppearanceDNA(`Role Player ${i}`, `rp-${i}`, 'SF', 1.0, 1.0, 1.0, 2026);
      expect(dna1).toEqual(dna2);
      seenSkins.add(dna1.skinTone);
      seenHairs.add(dna1.hairStyle);
      seenCombos.add(`${dna1.skinTone}|${dna1.hairStyle}|${dna1.facialHair}|${dna1.armSleeve}|${dna1.legTights}`);
    }
    expect(seenSkins.size).toBeGreaterThanOrEqual(5);
    expect(seenHairs.size).toBeGreaterThanOrEqual(6);
    expect(seenCombos.size).toBeGreaterThanOrEqual(30);

    disposeSharedRigGeometries(geos);
  });

  it('catches injected player/ball teleports, Flash speeds & moon-jumps while passing clean continuous physics', () => {
    const mkFrame = (
      sampleId: number,
      dtSimSec: number,
      px: number,
      py: number,
      speed: number,
      bx: number,
      opts?: { isDeadBallSnap?: boolean; subInPlayerIds?: string[] }
    ): Render3DFrameSample => ({
      sampleId,
      timestampMs: sampleId * 100,
      eventIndex: 1,
      quarter: 1,
      clockStr: '11:40',
      phase: 'play',
      tNorm: 0.4,
      dtSimSec,
      isDeadBallSnap: opts?.isDeadBallSnap,
      subInPlayerIds: opts?.subInPlayerIds,
      ball: { x: bx, y: 1.0, z: 0, courtX: 50, courtY: 50 },
      players: [
        {
          id: 'p1',
          name: 'Test Star',
          teamSide: 'home',
          jersey: 30,
          pos: 'PG',
          x: px,
          y: py,
          z: 0,
          courtX: 50,
          courtY: 50,
          speed,
          action: 'dribble-run',
          ikMode: 'right-ball',
          distToHoop: 7.5,
        },
      ],
      boundsAnomalies: [],
    });

    // 1. 干净连续运动（0.2s 内移动 1.5m，速度 7.5m/s，起跳 0.72m，球飞行 3.2m）→ 0 异常！
    const clean = audit3DPhysicsContinuity([
      mkFrame(1, 0, 0, 0, 7.5, 0, { isDeadBallSnap: true }),
      mkFrame(2, 0.2, 1.5, 0.72, 7.5, 3.2),
      mkFrame(3, 0.2, 3.0, 0.2, 7.5, 6.0),
    ]);
    expect(clean.anomalies.length).toBe(0);
    expect(clean.teleportCount).toBe(0);
    expect(clean.maxPlayerSpeedMps).toBe(7.5);
    expect(clean.maxJumpHeightMeters).toBe(0.72);

    // 2. 注入球员单步瞬移（0.05s 瞬移 3.8m）→ 必捕 PLAYER_TELEPORT_CONTINUITY！
    const pTeleport = audit3DPhysicsContinuity([
      mkFrame(1, 0, 0, 0, 6.0, 0, { isDeadBallSnap: true }),
      mkFrame(2, 0.05, 3.8, 0, 6.0, 0.4),
    ]);
    expect(pTeleport.anomalies.some((a) => a.rule === 'PLAYER_TELEPORT_CONTINUITY')).toBe(true);
    expect(pTeleport.teleportCount).toBeGreaterThanOrEqual(1);

    // 3. 注入篮球瞬移（模拟旧版 FT1→FT2 4.5m 瞬移）→ 必捕 BALL_TELEPORT_CONTINUITY！
    const bTeleport = audit3DPhysicsContinuity([
      mkFrame(1, 0, 0, 0, 1.0, 12.6, { isDeadBallSnap: true }),
      mkFrame(2, 0.05, 0.1, 0, 1.0, 8.1),
    ]);
    expect(bTeleport.anomalies.some((a) => a.rule === 'BALL_TELEPORT_CONTINUITY')).toBe(true);

    // 4. 注入闪电侠超速（14.8 m/s）与违背引力飞天（2.15m）→ 必捕两项异常！
    const superhuman = audit3DPhysicsContinuity([
      mkFrame(1, 0, 0, 2.15, 14.8, 0, { isDeadBallSnap: true }),
    ]);
    expect(superhuman.anomalies.some((a) => a.rule === 'REALISTIC_HUMAN_SPEED')).toBe(true);
    expect(superhuman.anomalies.some((a) => a.rule === 'REALISTIC_JUMP_HEIGHT')).toBe(true);

    // 5. 合法替补入场（subInPlayerIds）与死球快照绝不误报！
    const validSub = audit3DPhysicsContinuity([
      mkFrame(1, 0, 0, 0, 5.0, 0, { isDeadBallSnap: true }),
      mkFrame(2, 0.05, 8.0, 0, 5.0, 0.5, { subInPlayerIds: ['p1'] }),
    ]);
    expect(validSub.anomalies.length).toBe(0);

    // 6. 与完整模拟引擎端到端整合生成 DualEngineAuditReport
    const league = createInitialLeagueState('BOS');
    const bos = league.teams.BOS;
    const lal = league.teams.LAL;
    const sim = simulateFullGame(
      'physics-audit-check',
      bos,
      lal,
      Object.values(league.players).filter((p) => p.teamId === 'BOS'),
      Object.values(league.players).filter((p) => p.teamId === 'LAL'),
      202627
    );
    const report = buildDualEngineAuditReport(sim, [
      mkFrame(1, 0, 0, 0, 7.2, 0, { isDeadBallSnap: true }),
      mkFrame(2, 0.2, 1.4, 0.65, 7.2, 2.8),
    ]);
    expect(report.summary.verdict).toBe('PASS');
    expect(report.summary.teleportAnomalies).toBe(0);
    expect(report.summary.maxPlayerSpeedMps).toBe(7.2);
    expect(report.summary.maxJumpHeightMeters).toBe(0.65);
  });

  it('delivers Phase-2 distilled biomechanical MoCap curves, 0° dribble hand-ball phase lock, and zero floor penetration (r=0.19m)', () => {
    expect(BALL_RADIUS).toBe(0.19);

    // 1. 0° 零相位差运球周期校验：cycle=0(顶部迎球) vs phase=0.88π(触地前全力下压压腕) vs phase=π(触地冲击脉冲)
    // 注：曲线采样器采用零 GC 复用缓冲，多点对比须浅拷贝快照
    const topPocket = { ...sampleDribbleMocapCurve(0) };
    const pushDown = { ...sampleDribbleMocapCurve(Math.PI * 0.88) };
    expect(topPocket.ballHeightNorm).toBeCloseTo(1.0, 2);
    expect(topPocket.wristSnap).toBeLessThan(-0.15);
    expect(pushDown.armDrive).toBeGreaterThan(0.75);
    expect(pushDown.wristSnap).toBeGreaterThan(0.5);

    const curry = resolvePlayerMotionPackage('Stephen Curry', 'PG');
    const out = new THREE.Vector3();
    const carrierPos = new THREE.Vector3(0, 0, 0);
    const handPos = new THREE.Vector3(0.42, 1.05, 0.45);
    let minBallY = Infinity;
    let maxBallY = 0;
    let maxFloorPulse = 0;

    for (let i = 0; i < 64; i++) {
      const phase = (i / 64) * Math.PI * 2;
      const res = evaluatePhysicsDribbleBall(
        carrierPos,
        0,
        phase,
        curry.dribbleStyle,
        'dribble-crossover',
        handPos,
        out
      );
      if (out.y < minBallY) minBallY = out.y;
      if (out.y > maxBallY) maxBallY = out.y;
      if (res.floorImpactPulse > maxFloorPulse) maxFloorPulse = res.floorImpactPulse;
      expect(out.y).toBeGreaterThanOrEqual(BALL_RADIUS - 0.001);
    }
    expect(minBallY).toBeCloseTo(BALL_RADIUS, 2);
    expect(maxBallY).toBeGreaterThanOrEqual(1.0);
    expect(maxFloorPulse).toBeGreaterThan(0.9);

    // 2. 四拍跳投生物力学曲线校验：Dip下蹲(0.18) -> 举球过顶(0.45) -> 最高点鹅颈压腕(0.60) -> 持久随挥(0.88)
    const dip = { ...sampleJumpShotMocapCurve(0.18, 0.25) };
    const setPt = { ...sampleJumpShotMocapCurve(0.46, 0.25) };
    const release = { ...sampleJumpShotMocapCurve(0.60, 0.25) };
    const hold = { ...sampleJumpShotMocapCurve(0.88, 0.25) };

    expect(dip.pelvisY).toBeLessThan(-0.15);
    expect(dip.kneeFlex).toBeGreaterThan(1.05);
    expect(dip.wristFlex).toBeLessThan(-0.55);

    expect(setPt.shoulderLiftNorm).toBeGreaterThan(0.65);

    expect(release.elbowFlex).toBeGreaterThan(-0.2);
    expect(release.wristFlex).toBeGreaterThan(1.05);
    expect(release.guideHandSpread).toBeGreaterThan(0.55);

    // 随挥保持：即使落地后鹅颈手腕依旧保持明显下压（可读性远超旧版！）
    expect(hold.wristFlex).toBeGreaterThan(0.9);
  });

  it('eliminates locomotion & dribble stiffness via 3-axis gait, banking, ball-tracking gaze, catch-ready off-ball stance & dynamic hip-drop dribbling', () => {
    const curryPkg = resolvePlayerMotionPackage('Stephen Curry', 'PG');

    // 1. 双峰膝屈曲步态曲线与骨盆侧向重心转移（pelvisShiftX）
    const gStrike = { ...sampleGaitMocapCurve(0.16 * Math.PI * 2) };
    const gSwing = { ...sampleGaitMocapCurve(0.72 * Math.PI * 2) };
    expect(gStrike.lKneeX).toBeGreaterThan(0.3);
    expect(gSwing.lKneeX).toBeGreaterThan(1.1);
    expect(Math.abs(gStrike.pelvisShiftX)).toBeGreaterThan(0.015);

    // 2. 三轴方向步态分解 + 加速前倾 + 弧线向内压弯 Banking
    const fwdPose = createZeroPose();
    evaluateBasketballPose(
      {
        action: 'run',
        phase: 0.5,
        speed: 6.5,
        stridePhase: 1.2,
        nowSec: 1.0,
        dribblePhase: 0,
        jumpY: 0,
        slotIndex: 1,
        velLocalFwd: 6.5,
        velLocalLat: 0,
        accelLocalFwd: 4.0,
        accelLocalLat: 5.0,
        isOffense: true,
      },
      fwdPose
    );
    const brakePose = createZeroPose();
    evaluateBasketballPose(
      {
        action: 'run',
        phase: 0.5,
        speed: 4.0,
        stridePhase: 1.2,
        nowSec: 1.0,
        dribblePhase: 0,
        jumpY: 0,
        slotIndex: 1,
        velLocalFwd: 4.0,
        velLocalLat: 0,
        accelLocalFwd: -4.5,
        accelLocalLat: 0,
        isOffense: true,
      },
      brakePose
    );
    const strafePose = createZeroPose();
    evaluateBasketballPose(
      {
        action: 'run',
        phase: 0.5,
        speed: 4.5,
        stridePhase: 1.1,
        nowSec: 1.0,
        dribblePhase: 0,
        jumpY: 0,
        slotIndex: 1,
        velLocalFwd: 0.2,
        velLocalLat: 4.5,
        isOffense: false,
      },
      strafePose
    );
    // 加速前倾大于刹车直立，且向右侧拐弯产生负向内压弯 Roll！
    expect(fwdPose.spinePitch).toBeGreaterThan(brakePose.spinePitch);
    expect(fwdPose.spineRoll).toBeLessThan(-0.08);
    expect(brakePose.pelvisY).toBeLessThan(fwdPose.pelvisY);
    // 侧向滑步具备明显髋外展，绝不直腿前踢！
    expect(Math.abs(strafePose.lHipZ) + Math.abs(strafePose.rHipZ)).toBeGreaterThan(0.5);

    // 3. 无球进攻射手 Catch-Ready 接球架势 + 来球飞行张手要球 + 追球转头/仰头注视
    const readyPose = createZeroPose();
    evaluateBasketballPose(
      {
        action: 'run',
        phase: 0,
        speed: 0.05,
        stridePhase: 0,
        nowSec: 2.0,
        dribblePhase: 0,
        jumpY: 0,
        slotIndex: 2,
        isOffense: true,
        isBallInFlight: false,
        lookYawToBall: 0.72,
        lookPitchToBall: -0.35,
      },
      readyPose
    );
    const catchPrepPose = createZeroPose();
    evaluateBasketballPose(
      {
        action: 'run',
        phase: 0,
        speed: 0.05,
        stridePhase: 0,
        nowSec: 2.0,
        dribblePhase: 0,
        jumpY: 0,
        slotIndex: 2,
        isOffense: true,
        isBallInFlight: true,
        lookYawToBall: 0.72,
        lookPitchToBall: -0.35,
      },
      catchPrepPose
    );
    expect(readyPose.rShoulderX).toBeLessThan(-0.5);
    expect(readyPose.rElbowX).toBeLessThan(-1.0);
    expect(catchPrepPose.rShoulderX).toBeLessThan(readyPose.rShoulderX - 0.2);
    expect(readyPose.neckYaw).toBeGreaterThan(0.2);
    expect(readyPose.headYaw).toBeGreaterThan(0.3);
    expect(readyPose.headPitch).toBeLessThan(-0.2);

    // 4. 欧文/库里级活态运球：dribble-run 随拍律动（绝不雕像锁定副手与胸椎！）+ 胯下交替迈腿 + 拜佛真假起伏
    const drTop = createZeroPose();
    const drPound = createZeroPose();
    evaluateBasketballPose(
      {
        action: 'dribble-run',
        phase: 0.5,
        speed: 5.5,
        stridePhase: 0.5,
        nowSec: 1.0,
        dribblePhase: 0.0,
        jumpY: 0,
        slotIndex: 0,
        motionPkg: curryPkg,
      },
      drTop
    );
    evaluateBasketballPose(
      {
        action: 'dribble-run',
        phase: 0.5,
        speed: 5.5,
        stridePhase: 0.5,
        nowSec: 1.0,
        dribblePhase: Math.PI * 0.88,
        jumpY: 0,
        slotIndex: 0,
        motionPkg: curryPkg,
      },
      drPound
    );
    expect(Math.abs(drPound.lShoulderX - drTop.lShoulderX)).toBeGreaterThan(0.2);
    expect(Math.abs(drPound.chestYaw - drTop.chestYaw)).toBeGreaterThan(0.2);
    expect(drPound.rElbowX).toBeGreaterThan(drTop.rElbowX + 0.8);

    const btlRight = createZeroPose();
    const btlLeft = createZeroPose();
    evaluateBasketballPose(
      {
        action: 'dribble-between-legs',
        phase: 0.5,
        speed: 2.0,
        stridePhase: 0,
        nowSec: 1.0,
        dribblePhase: 0.0,
        jumpY: 0,
        slotIndex: 0,
        motionPkg: curryPkg,
      },
      btlRight
    );
    evaluateBasketballPose(
      {
        action: 'dribble-between-legs',
        phase: 0.5,
        speed: 2.0,
        stridePhase: 0,
        nowSec: 1.0,
        dribblePhase: Math.PI * 2.0,
        jumpY: 0,
        slotIndex: 0,
        motionPkg: curryPkg,
      },
      btlLeft
    );
    expect(btlRight.lHipX).toBeLessThan(btlRight.rHipX - 0.8);
    expect(btlLeft.rHipX).toBeLessThan(btlLeft.lHipX - 0.8);

    const hesiFloat = { ...sampleHesiDribbleCurve(0.22 * Math.PI * 2) };
    const hesiDrop = { ...sampleHesiDribbleCurve(0.52 * Math.PI * 2) };
    expect(hesiFloat.fakeRise).toBeGreaterThan(0.85);
    expect(hesiDrop.fakeRise).toBeLessThan(0.15);
    expect(hesiDrop.armDrive).toBeGreaterThan(0.6);
  });
});

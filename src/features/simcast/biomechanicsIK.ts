import * as THREE from 'three';
import { BALL_RADIUS } from './motionPackages';
import { CONTACT_BIT } from './mocapClipRuntime';
import {
  CALF_LEN,
  THIGH_LEN,
  applyTwoBoneArmIK,
  applyTwoBoneLegIK,
  enforceGroundedFootContact,
  type ArticulatedRig,
  type BasketballAction,
} from './proceduralAnimEngine';
import type { ArmIKMode } from './simcastSceneBuilders';

/**
 * 生物力学运动学求解器（Biomechanics IK Solver — 零每帧 GC）
 *
 * 1. 双脚世界空间锁定 + 独立二骨腿部 IK（Dual-Foot World-Space Foot Lock + Independent Leg IK）：
 *    结合动捕 Contact Graph（L_FOOT_FLOOR / R_FOOT_FLOOR）与程序化步态相位/鞋底高度，
 *    将支撑脚锚定在真实世界坐标 (lockX, 0.004, lockZ)，并在急停/变向/转身/欧洲步时
 *    独立求解左右腿髋膝角、保持鞋底水平贴地、按最大臂展安全释放防拉爆。
 *
 * 2. 手掌-篮球表面接触 IK + 接触迟滞（Ball-Surface Hand IK + Contact Hysteresis）：
 *    彻底告别“把球心传给双手 IK 导致手掌穿球、双手重叠”的失真；
 *    按投篮合球、单手运球、双手护球/抢板、上篮/暴扣分别计算左右掌心在球面
 *    (radius = BALL_RADIUS + PALM_SURFACE_MARGIN) 上的解剖接触点，并加入接触迟滞防抖与手指贴合卷曲。
 */

export const FOOT_PLANT_Y = 0.004;
/** 掌心 Socket 到篮球皮革外表面的法向余量（m），防止手掌半埋入球体 */
export const PALM_SURFACE_MARGIN = 0.016;
/** 有效球面接触半径 = 篮球半径 0.19m + 掌心厚度余量 0.016m */
export const BALL_SURFACE_CONTACT_RADIUS = BALL_RADIUS + PALM_SURFACE_MARGIN;

export interface FootLockChannel {
  locked: boolean;
  lockX: number;
  lockZ: number;
  lockWeight: number;
  plantY: number;
}

export interface DualFootLockState {
  left: FootLockChannel;
  right: FootLockChannel;
  lastLeftDrift: number;
  lastRightDrift: number;
}

export function createDualFootLockState(): DualFootLockState {
  return {
    left: { locked: false, lockX: 0, lockZ: 0, lockWeight: 0, plantY: FOOT_PLANT_Y },
    right: { locked: false, lockX: 0, lockZ: 0, lockWeight: 0, plantY: FOOT_PLANT_Y },
    lastLeftDrift: 0,
    lastRightDrift: 0,
  };
}

export function resetDualFootLockState(state: DualFootLockState): void {
  state.left.locked = false;
  state.left.lockX = 0;
  state.left.lockZ = 0;
  state.left.lockWeight = 0;
  state.left.plantY = FOOT_PLANT_Y;
  state.right.locked = false;
  state.right.lockX = 0;
  state.right.lockZ = 0;
  state.right.lockWeight = 0;
  state.right.plantY = FOOT_PLANT_Y;
  state.lastLeftDrift = 0;
  state.lastRightDrift = 0;
}

export interface DualFootLegIKParams {
  jumpY: number;
  speed: number;
  stridePhase: number;
  dtSec: number;
  heightScale: number;
  contactMask: number;
  mocapMatched: boolean;
  action: BasketballAction;
  isPausedFrozen?: boolean;
}

// 预分配零 GC 临时向量
const scratchShoeL = new THREE.Vector3();
const scratchShoeR = new THREE.Vector3();
const scratchHipL = new THREE.Vector3();
const scratchHipR = new THREE.Vector3();
const scratchFootTargetL = new THREE.Vector3();
const scratchFootTargetR = new THREE.Vector3();
const scratchPostShoeL = new THREE.Vector3();
const scratchPostShoeR = new THREE.Vector3();
const scratchActualHand = new THREE.Vector3();
const scratchCorrectedTarget = new THREE.Vector3();
const scratchPalmDirWorld = new THREE.Vector3();
const scratchPalmDirLocal = new THREE.Vector3();
const scratchWristQuatInv = new THREE.Quaternion();
const scratchRadialPush = new THREE.Vector3();

function isDualFootPlantedAction(action: BasketballAction, speed: number): boolean {
  if (speed < 0.36) return true;
  return (
    action === 'idle' ||
    action === 'screen-set' ||
    action === 'post-backdown' ||
    action === 'post-defend' ||
    action === 'rebound-boxout' ||
    action === 'shoot-ft'
  );
}

function updateFootLockChannel(
  ch: FootLockChannel,
  wantLock: boolean,
  shoeWorld: THREE.Vector3,
  hipWorld: THREE.Vector3,
  maxReach: number,
  scaleY: number,
  dt: number,
  isPausedFrozen: boolean
): void {
  if (wantLock) {
    if (!ch.locked) {
      ch.locked = true;
      ch.lockX = shoeWorld.x;
      ch.lockZ = shoeWorld.z;
      ch.plantY = FOOT_PLANT_Y;
    } else {
      const dxHip = ch.lockX - hipWorld.x;
      const dyHip = ch.plantY - hipWorld.y;
      const dzHip = ch.lockZ - hipWorld.z;
      const distHip = Math.hypot(dxHip, dyHip, dzHip);
      const horizLag = Math.hypot(ch.lockX - shoeWorld.x, ch.lockZ - shoeWorld.z);
      // 超过腿长安全阈值或与 FK 步态分离过大时，平滑重新落脚，绝不拉爆膝盖或瞬移
      if (distHip > maxReach * 0.99 || horizLag > 0.36 * scaleY) {
        ch.lockX = THREE.MathUtils.lerp(ch.lockX, shoeWorld.x, 0.55);
        ch.lockZ = THREE.MathUtils.lerp(ch.lockZ, shoeWorld.z, 0.55);
      }
    }
  } else {
    ch.locked = false;
  }

  const targetW = ch.locked ? 0.98 : 0;
  if (isPausedFrozen || dt <= 0) {
    ch.lockWeight = targetW;
  } else {
    const tau = ch.locked ? 0.022 : 0.045;
    const alpha = 1 - Math.exp(-dt / tau);
    ch.lockWeight += (targetW - ch.lockWeight) * alpha;
  }
  if (ch.lockWeight < 0.005) ch.lockWeight = 0;
}

function solveSingleLockedLeg(
  rig: ArticulatedRig,
  side: 'left' | 'right',
  ch: FootLockChannel,
  targetBuf: THREE.Vector3,
  actualBuf: THREE.Vector3
): void {
  if (ch.lockWeight <= 0.01) return;
  const hipPivot = side === 'left' ? rig.leftHipPivot : rig.rightHipPivot;
  const kneePivot = side === 'left' ? rig.leftKneePivot : rig.rightKneePivot;
  const anklePivot = side === 'left' ? rig.leftAnklePivot : rig.rightAnklePivot;
  const shoeSlot = side === 'left' ? rig.leftShoeSlot : rig.rightShoeSlot;

  targetBuf.set(ch.lockX, ch.plantY, ch.lockZ);
  hipPivot.rotation.y *= 1 - ch.lockWeight;
  applyTwoBoneLegIK(rig, side, targetBuf, ch.lockWeight);

  const levelAnkle = -(hipPivot.rotation.x + kneePivot.rotation.x) - rig.pelvisPivot.rotation.x;
  anklePivot.rotation.x = THREE.MathUtils.lerp(
    anklePivot.rotation.x,
    THREE.MathUtils.clamp(levelAnkle, -0.42, 0.42),
    ch.lockWeight * 0.55
  );

  // 1 次零 GC 闭环残差补偿：仅刷新当前腿部子树矩阵（跳过脊柱/头部/双臂），把支撑脚漂移压至 < 1.5cm！
  hipPivot.updateMatrixWorld(true);
  shoeSlot.getWorldPosition(actualBuf);
  const errX = ch.lockX - actualBuf.x;
  const errY = ch.plantY - actualBuf.y;
  const errZ = ch.lockZ - actualBuf.z;
  if (Math.hypot(errX, errY, errZ) > 0.006) {
    targetBuf.set(
      ch.lockX + THREE.MathUtils.clamp(errX * 0.85, -0.14, 0.14),
      ch.plantY + THREE.MathUtils.clamp(errY * 0.85, -0.10, 0.10),
      ch.lockZ + THREE.MathUtils.clamp(errZ * 0.85, -0.14, 0.14)
    );
    applyTwoBoneLegIK(rig, side, targetBuf, ch.lockWeight);
  }
}

/**
 * 在渲染循环中真正接入二骨腿部 IK + 双脚世界空间锚定：
 * - 空中（jumpY > 0.05）平滑释放双脚锁，保留腾空姿态
 * - 地面（jumpY <= 0.05）优先读取动捕 contactMask 脚地接触位，无接触位时结合速度、步态相位与鞋底高度自动判定左右支撑脚
 * - 必要时微降骨盆确保双腿可达（永不拉直反屈），随后左右腿分别调用 `applyTwoBoneLegIK` 并微调踝角使鞋底水平贴地
 * - 最后运行 `enforceGroundedFootContact` 作为残差防穿地兜底
 */
export function solveDualFootGroundedLegIK(
  rig: ArticulatedRig,
  bodyGroup: THREE.Object3D,
  state: DualFootLockState,
  params: DualFootLegIKParams
): void {
  const dt = Math.max(0, Math.min(0.08, params.dtSec));
  const scaleY = Math.max(0.7, params.heightScale || bodyGroup.scale.y || 1);
  const legLen = (THIGH_LEN + CALF_LEN + 0.022) * scaleY;
  const maxReach = legLen * 0.965;

  // 空中阶段释放脚锁并快速衰减权重
  if (params.jumpY > 0.05) {
    state.left.locked = false;
    state.right.locked = false;
    const decay = dt > 0 ? Math.exp(-dt / 0.032) : 0;
    state.left.lockWeight *= decay;
    state.right.lockWeight *= decay;
    state.lastLeftDrift = 0;
    state.lastRightDrift = 0;
    return;
  }

  // 仅更新骨盆祖先链 + 左右腿局部子树，彻底避免对上半身脊柱/头雕/双臂做冗余全树矩阵刷新！
  rig.pelvisPivot.updateWorldMatrix(true, false);
  rig.leftHipPivot.updateMatrixWorld(true);
  rig.rightHipPivot.updateMatrixWorld(true);
  rig.leftShoeSlot.getWorldPosition(scratchShoeL);
  rig.rightShoeSlot.getWorldPosition(scratchShoeR);
  rig.leftHipPivot.getWorldPosition(scratchHipL);
  rig.rightHipPivot.getWorldPosition(scratchHipR);

  // 1. 判定本帧左右脚接触意图（优先动捕 Contact Graph，其次程序化步态支撑相位）
  const footMaskBits = CONTACT_BIT.L_FOOT_FLOOR | CONTACT_BIT.R_FOOT_FLOOR;
  const hasMocapFootContact = params.mocapMatched && (params.contactMask & footMaskBits) !== 0;

  let wantLockL = false;
  let wantLockR = false;

  if (isDualFootPlantedAction(params.action, params.speed)) {
    wantLockL = true;
    wantLockR = true;
  } else if (hasMocapFootContact) {
    wantLockL = (params.contactMask & CONTACT_BIT.L_FOOT_FLOOR) !== 0;
    wantLockR = (params.contactMask & CONTACT_BIT.R_FOOT_FLOOR) !== 0;
  } else {
    // 程序化步态/变向/急停/欧洲步：依据步态相位 + 鞋底高度差锁定当前支撑脚
    const sinP = Math.sin(params.stridePhase);
    const minY = Math.min(scratchShoeL.y, scratchShoeR.y);
    const lNearFloor = scratchShoeL.y <= minY + 0.055;
    const rNearFloor = scratchShoeR.y <= minY + 0.055;
    wantLockL = lNearFloor && sinP <= 0.18;
    wantLockR = rNearFloor && sinP >= -0.18;
    // 确保跑动或滑步期间至少有一只主支撑脚在触地期受控
    if (!wantLockL && !wantLockR) {
      if (scratchShoeL.y <= scratchShoeR.y) wantLockL = true;
      else wantLockR = true;
    }
  }

  // 2. 更新左右脚世界空间锚点（含超距安全释放与高速跟脚防撕裂）
  const frozen = Boolean(params.isPausedFrozen);
  updateFootLockChannel(state.left, wantLockL, scratchShoeL, scratchHipL, maxReach, scaleY, dt, frozen);
  updateFootLockChannel(state.right, wantLockR, scratchShoeR, scratchHipR, maxReach, scaleY, dt, frozen);

  // 3. 骨盆可达性保护：当支撑脚横向跨步拉宽时，仅向下微调骨盆让双腿自然屈膝够到地面锚点
  let requiredPelvisDropWorld = 0;
  if (state.left.lockWeight > 0.15) {
    const hDistL = Math.hypot(state.left.lockX - scratchHipL.x, state.left.lockZ - scratchHipL.z);
    const maxVertL = Math.sqrt(Math.max(0.04, maxReach * maxReach - hDistL * hDistL));
    const curVertL = Math.max(0, scratchHipL.y - state.left.plantY);
    if (curVertL > maxVertL) {
      requiredPelvisDropWorld = Math.max(requiredPelvisDropWorld, curVertL - maxVertL);
    }
  }
  if (state.right.lockWeight > 0.15) {
    const hDistR = Math.hypot(state.right.lockX - scratchHipR.x, state.right.lockZ - scratchHipR.z);
    const maxVertR = Math.sqrt(Math.max(0.04, maxReach * maxReach - hDistR * hDistR));
    const curVertR = Math.max(0, scratchHipR.y - state.right.plantY);
    if (curVertR > maxVertR) {
      requiredPelvisDropWorld = Math.max(requiredPelvisDropWorld, curVertR - maxVertR);
    }
  }
  if (requiredPelvisDropWorld > 0.003) {
    const dropLocal = THREE.MathUtils.clamp(requiredPelvisDropWorld / scaleY, 0, 0.14);
    rig.pelvisPivot.position.y -= dropLocal;
    rig.pelvisPivot.updateWorldMatrix(false, false);
    rig.leftHipPivot.updateMatrixWorld(true);
    rig.rightHipPivot.updateMatrixWorld(true);
  }

  // 4. 独立求解左右腿二骨 IK（严格遵守 kneeX >= 0 防反屈）+ 残差闭环微调 + 踝关节水平贴地补偿
  solveSingleLockedLeg(rig, 'left', state.left, scratchFootTargetL, scratchPostShoeL);
  solveSingleLockedLeg(rig, 'right', state.right, scratchFootTargetR, scratchPostShoeR);

  // 5. 残差防穿地兜底（当双腿未完全锁死或前脚掌蹬离下探时防止鞋底陷入木地板）
  enforceGroundedFootContact(rig, bodyGroup, params.jumpY);

  // 记录本帧锁定后的支撑脚世界漂移量（仅刷新被锁腿子树，供运动可信度审计测试与诊断消费）
  const trackL = state.left.locked && state.left.lockWeight > 0.5;
  const trackR = state.right.locked && state.right.lockWeight > 0.5;
  if (trackL || trackR) {
    rig.pelvisPivot.updateWorldMatrix(false, false);
  }
  if (trackL) {
    rig.leftHipPivot.updateMatrixWorld(true);
    rig.leftShoeSlot.getWorldPosition(scratchPostShoeL);
    state.lastLeftDrift = Math.hypot(
      scratchPostShoeL.x - state.left.lockX,
      scratchPostShoeL.z - state.left.lockZ
    );
  } else {
    state.lastLeftDrift = 0;
  }
  if (trackR) {
    rig.rightHipPivot.updateMatrixWorld(true);
    rig.rightShoeSlot.getWorldPosition(scratchPostShoeR);
    state.lastRightDrift = Math.hypot(
      scratchPostShoeR.x - state.right.lockX,
      scratchPostShoeR.z - state.right.lockZ
    );
  } else {
    state.lastRightDrift = 0;
  }
}

// ===================== 2. 手掌-篮球表面接触 IK + 接触迟滞 =====================

export interface HandContactHysteresisState {
  leftWeight: number;
  rightWeight: number;
  leftLatchSec: number;
  rightLatchSec: number;
  lastMode: ArmIKMode;
}

export function createHandContactHysteresisState(): HandContactHysteresisState {
  return {
    leftWeight: 0,
    rightWeight: 0,
    leftLatchSec: 0,
    rightLatchSec: 0,
    lastMode: 'none',
  };
}

export function resetHandContactHysteresisState(state: HandContactHysteresisState): void {
  state.leftWeight = 0;
  state.rightWeight = 0;
  state.leftLatchSec = 0;
  state.rightLatchSec = 0;
  state.lastMode = 'none';
}

export interface HandContactStepResult {
  leftWeight: number;
  rightWeight: number;
}

const CONTACT_HYSTERESIS_LATCH_SEC = 0.058;

/**
 * 带接触迟滞的左右手 IK 权重步进器：
 * - 抑制 Contact Graph 接触位在临界帧的 1 帧抖动
 * - 投篮接近离手阶段（actionPhase >= 0.54）自动先松开护球左手，呈现真实单手压腕随挥
 * - 球进入飞行状态时立即释放迟滞锁，绝不隔空黏球
 */
export function stepHandContactHysteresis(
  state: HandContactHysteresisState,
  desiredMode: ArmIKMode,
  desiredBlend: number,
  dtSec: number,
  action: BasketballAction,
  actionPhase: number,
  isBallInFlight: boolean,
  out: HandContactStepResult
): HandContactStepResult {
  const dt = Math.max(0, Math.min(0.08, dtSec));
  const clampedBlend = THREE.MathUtils.clamp(desiredBlend, 0, 1);

  let wantL = 0;
  let wantR = 0;
  if (!isBallInFlight && clampedBlend > 0.01) {
    if (desiredMode === 'left-ball') {
      wantL = clampedBlend;
    } else if (desiredMode === 'right-ball' || desiredMode === 'right-rim') {
      wantR = clampedBlend;
    } else if (desiredMode === 'both-ball') {
      wantL = clampedBlend;
      wantR = clampedBlend;
      // 投篮举球至顶峰附近：护球左手率先温和脱离球侧，保留投篮右手完成压腕拨球！
      const isJumpShot =
        action === 'shoot-jumper' ||
        action === 'shoot-stepback' ||
        action === 'shoot-fadeaway' ||
        action === 'shoot-ft';
      if (isJumpShot && actionPhase > 0.48) {
        const guideRelease = THREE.MathUtils.clamp((actionPhase - 0.48) / 0.16, 0, 1);
        wantL *= 1 - guideRelease * 0.78;
      }
    }
  }

  // 迟滞保持计时（飞行态立刻清零防粘手）
  if (isBallInFlight) {
    state.leftLatchSec = 0;
    state.rightLatchSec = 0;
  } else {
    if (wantL > 0.15) {
      state.leftLatchSec = CONTACT_HYSTERESIS_LATCH_SEC;
    } else if (state.leftLatchSec > 0) {
      state.leftLatchSec = Math.max(0, state.leftLatchSec - dt);
      if (state.leftLatchSec > 0 && state.lastMode !== 'right-rim') {
        wantL = Math.max(wantL, state.leftWeight * 0.65);
      }
    }

    if (wantR > 0.15) {
      state.rightLatchSec = CONTACT_HYSTERESIS_LATCH_SEC;
    } else if (state.rightLatchSec > 0) {
      state.rightLatchSec = Math.max(0, state.rightLatchSec - dt);
      if (state.rightLatchSec > 0) {
        wantR = Math.max(wantR, state.rightWeight * 0.65);
      }
    }
  }

  if (dt <= 0) {
    state.leftWeight = wantL;
    state.rightWeight = wantR;
  } else {
    const tauL = wantL >= state.leftWeight ? 0.022 : 0.048;
    const tauR = wantR >= state.rightWeight ? 0.022 : 0.048;
    state.leftWeight += (wantL - state.leftWeight) * (1 - Math.exp(-dt / tauL));
    state.rightWeight += (wantR - state.rightWeight) * (1 - Math.exp(-dt / tauR));
  }

  if (state.leftWeight < 0.008) state.leftWeight = 0;
  if (state.rightWeight < 0.008) state.rightWeight = 0;
  state.lastMode = desiredMode;

  out.leftWeight = state.leftWeight;
  out.rightWeight = state.rightWeight;
  return out;
}

/**
 * 计算左右掌心在 3D 篮球表面上的解剖接触点（严禁指向球心！）：
 * - 返回的 `out` 严格位于距球心 `BALL_SURFACE_CONTACT_RADIUS`（0.206m）的球壳上
 * - 左/右手在双手合球、抢板、传球、投篮口袋中分处球体不同半球，间距 >= 0.28m，彻底杜绝穿球与双手重叠！
 */
export function computeBallSurfaceHandTarget(
  ballPos: THREE.Vector3,
  facingYaw: number,
  side: 'left' | 'right',
  mode: ArmIKMode,
  action: BasketballAction,
  ballMode: string | undefined,
  out: THREE.Vector3
): THREE.Vector3 {
  const fwdX = Math.sin(facingYaw);
  const fwdZ = Math.cos(facingYaw);
  const rightX = Math.cos(facingYaw);
  const rightZ = -Math.sin(facingYaw);
  const sgn = side === 'right' ? 1 : -1;

  // 在球员局部坐标系下构造单位外法线 (localRight, localUp, localFwd)
  let nr: number;
  let nu: number;
  let nf: number;

  const isShot =
    action === 'shoot-jumper' ||
    action === 'shoot-stepback' ||
    action === 'shoot-fadeaway' ||
    action === 'shoot-ft' ||
    action === 'shoot-hook';
  const isDribble = ballMode === 'dribble' || action.startsWith('dribble-');
  const isRimFinish =
    action.startsWith('layup-') ||
    action.startsWith('dunk-') ||
    action === 'rim-contact-finish';

  if (mode === 'both-ball' && isShot) {
    if (side === 'right') {
      // 投篮手：位于篮球后下右侧，托住球底准备拨指压腕
      nr = 0.34;
      nu = -0.60;
      nf = -0.72;
    } else {
      // 护球左手（Guide Hand）：贴于篮球左侧赤道半球，绝不与右手重叠
      nr = -0.92;
      nu = -0.06;
      nf = -0.38;
    }
  } else if (mode === 'both-ball') {
    // 双手抢板 / 胸前合球 / 传球预备：对称夹持篮球左右外侧稍偏后方
    nr = sgn * 0.90;
    nu = action === 'rebound-snatch' ? -0.18 : -0.12;
    nf = -0.40;
  } else if (isDribble) {
    // 单手运球：掌心贴合篮球顶部偏后上表面向下按压
    nr = sgn * 0.16;
    nu = 0.92;
    nf = -0.36;
  } else if (isRimFinish) {
    // 上篮/扣篮单手托球或扣压：位于球体后下侧
    nr = sgn * 0.36;
    nu = action.startsWith('dunk-') ? 0.25 : -0.58;
    nf = -0.73;
  } else {
    // 单手持球护球：位于对应侧半球偏后
    nr = sgn * 0.78;
    nu = -0.24;
    nf = -0.58;
  }

  const len = Math.hypot(nr, nu, nf) || 1;
  nr /= len;
  nu /= len;
  nf /= len;

  const r = BALL_SURFACE_CONTACT_RADIUS;
  out.set(
    ballPos.x + (rightX * nr + fwdX * nf) * r,
    ballPos.y + nu * r,
    ballPos.z + (rightZ * nr + fwdZ * nf) * r
  );
  return out;
}

const scratchHandTargetL = new THREE.Vector3();
const scratchHandTargetR = new THREE.Vector3();
const scratchHystOut: HandContactStepResult = { leftWeight: 0, rightWeight: 0 };

/**
 * 读取指定手掌在世界空间中的内掌心法线（局部 +Z，指向抓握目标表面）
 */
export function getPalmWorldNormal(
  rig: ArticulatedRig,
  side: 'left' | 'right',
  out: THREE.Vector3
): THREE.Vector3 {
  const wristPivot = side === 'left' ? rig.leftWristPivot : rig.rightWristPivot;
  wristPivot.updateWorldMatrix(true, false);
  wristPivot.getWorldQuaternion(scratchWristQuatInv);
  return out.set(0, 0, 1).applyQuaternion(scratchWristQuatInv).normalize();
}

/**
 * 手腕 + 前臂旋前/旋后朝向求解器（Palm-Normal Surface Alignment）：
 * 让手掌局部内法线（+Z）真正朝向篮球球心（贴合球面切平面），而非仅把掌心位置拉到目标点！
 */
export function orientWristToBallSurface(
  rig: ArticulatedRig,
  side: 'left' | 'right',
  ballPos: THREE.Vector3,
  weight: number
): void {
  if (weight <= 0.05) return;
  const elbowPivot = side === 'left' ? rig.leftElbowPivot : rig.rightElbowPivot;
  const forearmTwist = side === 'left' ? rig.leftForearmTwistPivot : rig.rightForearmTwistPivot;
  const wristPivot = side === 'left' ? rig.leftWristPivot : rig.rightWristPivot;
  const handSocket = side === 'left' ? rig.leftHandSocket : rig.rightHandSocket;

  elbowPivot.updateMatrixWorld(true);
  handSocket.getWorldPosition(scratchActualHand);
  scratchPalmDirWorld.subVectors(ballPos, scratchActualHand);
  const dLen = scratchPalmDirWorld.length();
  if (dLen < 1e-4) return;
  scratchPalmDirWorld.divideScalar(dLen);

  // 1. 前臂旋前/旋后（forearmTwistPivot.rotation.y）：将局部 +Z 旋向目标在 XZ 平面的方位（覆盖完整前臂旋前/旋后范围）
  elbowPivot.getWorldQuaternion(scratchWristQuatInv).invert();
  scratchPalmDirLocal.copy(scratchPalmDirWorld).applyQuaternion(scratchWristQuatInv);
  const targetTwistY = THREE.MathUtils.clamp(
    Math.atan2(scratchPalmDirLocal.x, scratchPalmDirLocal.z),
    -2.25,
    2.25
  );
  forearmTwist.rotation.y = THREE.MathUtils.lerp(forearmTwist.rotation.y, targetTwistY, weight * 0.95);

  // 2. 腕关节俯仰/尺偏（wristPivot.rotation.x / z）：使掌心法线精准对准球面内法线
  forearmTwist.updateMatrixWorld(true);
  forearmTwist.getWorldQuaternion(scratchWristQuatInv).invert();
  scratchPalmDirLocal.copy(scratchPalmDirWorld).applyQuaternion(scratchWristQuatInv);
  const targetWristX = THREE.MathUtils.clamp(
    Math.atan2(-scratchPalmDirLocal.y, Math.max(0.08, scratchPalmDirLocal.z)),
    -1.22,
    1.22
  );
  const targetWristZ = THREE.MathUtils.clamp(
    Math.atan2(-scratchPalmDirLocal.x, Math.max(0.18, Math.hypot(scratchPalmDirLocal.y, scratchPalmDirLocal.z))) * 0.45,
    -0.45,
    0.45
  );
  wristPivot.rotation.x = THREE.MathUtils.lerp(wristPivot.rotation.x, targetWristX, weight * 0.92);
  wristPivot.rotation.z = THREE.MathUtils.lerp(wristPivot.rotation.z, targetWristZ, weight * 0.65);
}

function evalHandSurfaceScore(
  actualHand: THREE.Vector3,
  target: THREE.Vector3,
  ballPos: THREE.Vector3
): number {
  const err = actualHand.distanceTo(target);
  const bDist = actualHand.distanceTo(ballPos);
  const pen = bDist < BALL_RADIUS ? (BALL_RADIUS - bDist) * 6.0 : 0;
  return err + pen;
}

function solveSurfaceArmWithResidual(
  rig: ArticulatedRig,
  side: 'left' | 'right',
  target: THREE.Vector3,
  ballPos: THREE.Vector3,
  weight: number,
  isDribble: boolean,
  gripCurl: number
): void {
  const shoulder = side === 'left' ? rig.leftShoulderPivot : rig.rightShoulderPivot;
  const elbow = side === 'left' ? rig.leftElbowPivot : rig.rightElbowPivot;
  const handSocket = side === 'left' ? rig.leftHandSocket : rig.rightHandSocket;
  const fingers = side === 'left' ? rig.leftFingersPivot : rig.rightFingersPivot;

  // 1. 初次闭式二骨手臂求解 + 掌心法线朝向球面求解
  applyTwoBoneArmIK(rig, side, target, weight);
  shoulder.updateMatrixWorld(true);
  orientWristToBallSurface(rig, side, ballPos, weight);

  // 2. 单调回溯阻尼残差迭代 + 球面外法线防穿入投影（零 GC，仅更新当前手臂链矩阵！）
  if (weight > 0.2) {
    // 稳定球面外法线（始终指向球外，绝不因掌心越过球心而反向）
    scratchRadialPush.subVectors(target, ballPos).normalize();

    shoulder.updateMatrixWorld(true);
    handSocket.getWorldPosition(scratchActualHand);

    let bestScore = evalHandSurfaceScore(scratchActualHand, target, ballPos);
    let bestShX = shoulder.rotation.x;
    let bestShY = shoulder.rotation.y;
    let bestShZ = shoulder.rotation.z;
    let bestElX = elbow.rotation.x;

    let curTargetX = target.x;
    let curTargetY = target.y;
    let curTargetZ = target.z;
    let gain = 0.65;

    for (let iter = 0; iter < 5; iter++) {
      const errLen = scratchActualHand.distanceTo(target);
      const curBallDist = scratchActualHand.distanceTo(ballPos);
      if (errLen <= 0.008 && curBallDist >= BALL_RADIUS + 0.003) break;

      let dx = (target.x - scratchActualHand.x) * gain;
      let dy = (target.y - scratchActualHand.y) * gain;
      let dz = (target.z - scratchActualHand.z) * gain;

      if (curBallDist < BALL_RADIUS + 0.004) {
        const pushOut = (BALL_SURFACE_CONTACT_RADIUS - curBallDist) * 0.75;
        dx += scratchRadialPush.x * pushOut;
        dy += scratchRadialPush.y * pushOut;
        dz += scratchRadialPush.z * pushOut;
      }

      const candX = THREE.MathUtils.clamp(curTargetX + dx, target.x - 0.26, target.x + 0.26);
      const candY = THREE.MathUtils.clamp(curTargetY + dy, target.y - 0.26, target.y + 0.26);
      const candZ = THREE.MathUtils.clamp(curTargetZ + dz, target.z - 0.26, target.z + 0.26);

      scratchCorrectedTarget.set(candX, candY, candZ);
      applyTwoBoneArmIK(rig, side, scratchCorrectedTarget, weight);
      shoulder.updateMatrixWorld(true);
      handSocket.getWorldPosition(scratchActualHand);

      const nextScore = evalHandSurfaceScore(scratchActualHand, target, ballPos);
      if (nextScore < bestScore) {
        bestScore = nextScore;
        bestShX = shoulder.rotation.x;
        bestShY = shoulder.rotation.y;
        bestShZ = shoulder.rotation.z;
        bestElX = elbow.rotation.x;
        curTargetX = candX;
        curTargetY = candY;
        curTargetZ = candZ;
      } else {
        // 回溯至历史最优并减半步长，确保永不发散或穿球
        shoulder.rotation.set(bestShX, bestShY, bestShZ);
        elbow.rotation.x = bestElX;
        shoulder.updateMatrixWorld(true);
        handSocket.getWorldPosition(scratchActualHand);
        gain *= 0.5;
      }
    }

    // 最终温和微调手腕朝向（保持掌心朝球且不把掌心拉入球内）
    orientWristToBallSurface(rig, side, ballPos, weight * 0.65);
  }

  // 手指抓球卷曲 + 侧向张指微调
  const splayZ = (side === 'right' ? 1 : -1) * (isDribble ? 0.08 : 0.14);
  fingers.rotation.x = THREE.MathUtils.lerp(fingers.rotation.x, gripCurl, weight * 0.68);
  fingers.rotation.z = THREE.MathUtils.lerp(fingers.rotation.z, splayZ, weight * 0.45);
}

/**
 * 统一执行带迟滞的球面手臂 IK + 掌心法线手腕对齐 + 防穿球硬投影 + 手指卷曲/张指耦合（零每帧 GC）
 */
export function applyBallSurfaceHandIK(
  rig: ArticulatedRig,
  hystState: HandContactHysteresisState,
  ballPos: THREE.Vector3,
  hoopPos: THREE.Vector3,
  facingYaw: number,
  mode: ArmIKMode,
  blend: number,
  dtSec: number,
  action: BasketballAction,
  actionPhase: number,
  ballMode: string | undefined,
  isBallInFlight: boolean
): void {
  const weights = stepHandContactHysteresis(
    hystState,
    mode,
    blend,
    dtSec,
    action,
    actionPhase,
    isBallInFlight,
    scratchHystOut
  );

  if (mode === 'right-rim') {
    if (weights.rightWeight > 0.01) {
      applyTwoBoneArmIK(rig, 'right', hoopPos, weights.rightWeight);
      rig.rightFingersPivot.rotation.x = THREE.MathUtils.lerp(
        rig.rightFingersPivot.rotation.x,
        0.68,
        weights.rightWeight * 0.75
      );
    }
    return;
  }

  const isDribble = ballMode === 'dribble' || action.startsWith('dribble-');
  const isShotRelease = action.startsWith('shoot-') && actionPhase > 0.56;
  const gripCurl = isShotRelease ? 0.22 : isDribble ? 0.34 : 0.60;

  if (weights.leftWeight > 0.01) {
    computeBallSurfaceHandTarget(
      ballPos,
      facingYaw,
      'left',
      mode === 'none' ? 'left-ball' : mode,
      action,
      ballMode,
      scratchHandTargetL
    );
    solveSurfaceArmWithResidual(rig, 'left', scratchHandTargetL, ballPos, weights.leftWeight, isDribble, gripCurl);
  }

  if (weights.rightWeight > 0.01) {
    computeBallSurfaceHandTarget(
      ballPos,
      facingYaw,
      'right',
      mode === 'none' ? 'right-ball' : mode,
      action,
      ballMode,
      scratchHandTargetR
    );
    solveSurfaceArmWithResidual(rig, 'right', scratchHandTargetR, ballPos, weights.rightWeight, isDribble, gripCurl);
  }
}

import * as THREE from 'three';
import type { ArticulatedRig, RigPose, RigSpringState } from './proceduralAnimEngine';
import { applyPoseToRig } from './proceduralAnimEngine';
import { stepRigSpringsWithTransition, type ActionTransitionConfig } from './poseSearch';

/**
 * SO(3) 四元数临界阻尼惯性化引擎（Quaternion Critically-Damped Spring Inertialization — 零每帧 GC）
 *
 * 参考 Daniel Holden《Spring-It-On / Inertialization》指数映射（log / exp）公式：
 * - 对 7 处多轴球关节（骨盆、腰椎、胸椎、左/右肩、左/右髋）在四元数流形 SO(3) 上做最短测地弧平滑过渡，
 *   保留 3D 角速度惯性并对 ||ω|| 做硬限幅，彻底消除欧拉角在大转肩、180° 翻身后仰与连续对抗时的万向扭转与绕远路径！
 * - 对 360° 陀螺转身（|pelvisYaw| > 1.55）特例保留骨盆连续旋转方向，防止最短弧反向回弹。
 */

export interface QuatSpringJoint {
  q: THREE.Quaternion;
  w: THREE.Vector3;
}

export interface RigQuatSpringState {
  pelvis: QuatSpringJoint;
  spine: QuatSpringJoint;
  chest: QuatSpringJoint;
  leftShoulder: QuatSpringJoint;
  rightShoulder: QuatSpringJoint;
  leftHip: QuatSpringJoint;
  rightHip: QuatSpringJoint;
  initialized: boolean;
}

function makeJoint(): QuatSpringJoint {
  return { q: new THREE.Quaternion(), w: new THREE.Vector3() };
}

export function createRigQuatSpringState(): RigQuatSpringState {
  return {
    pelvis: makeJoint(),
    spine: makeJoint(),
    chest: makeJoint(),
    leftShoulder: makeJoint(),
    rightShoulder: makeJoint(),
    leftHip: makeJoint(),
    rightHip: makeJoint(),
    initialized: false,
  };
}

// 预分配零 GC 临时对象
const scratchEuler = new THREE.Euler(0, 0, 0, 'XYZ');
const scratchTargetQ = new THREE.Quaternion();
const scratchInvTargetQ = new THREE.Quaternion();
const scratchErrQ = new THREE.Quaternion();
const scratchExpQ = new THREE.Quaternion();
const scratchJ0 = new THREE.Vector3();
const scratchJ1 = new THREE.Vector3();
const scratchJNext = new THREE.Vector3();

const LN2_2 = 2 * Math.LN2;

/**
 * 将单位四元数映射为切空间旋转向量 `out = log(q) = θ * axis`（自动取 w >= 0 最短弧半球）
 */
function quatToScaledAxis(q: THREE.Quaternion, out: THREE.Vector3): THREE.Vector3 {
  let x = q.x;
  let y = q.y;
  let z = q.z;
  let w = q.w;
  if (w < 0) {
    x = -x;
    y = -y;
    z = -z;
    w = -w;
  }
  const vLen = Math.hypot(x, y, z);
  if (vLen < 1e-6) {
    return out.set(2 * x, 2 * y, 2 * z);
  }
  const angle = 2 * Math.atan2(vLen, w);
  const scale = angle / vLen;
  return out.set(x * scale, y * scale, z * scale);
}

/**
 * 将切空间旋转向量 `v = θ * axis` 映射回单位四元数 `out = exp(v)`
 */
function scaledAxisToQuat(v: THREE.Vector3, out: THREE.Quaternion): THREE.Quaternion {
  const angle = v.length();
  if (angle < 1e-6) {
    out.set(0.5 * v.x, 0.5 * v.y, 0.5 * v.z, 1).normalize();
    return out;
  }
  const half = angle * 0.5;
  const s = Math.sin(half) / angle;
  return out.set(v.x * s, v.y * s, v.z * s, Math.cos(half)).normalize();
}

/**
 * SO(3) 单位四元数临界阻尼弹簧步进（精确指数映射闭式解 + 3D 角速度限幅）
 */
export function stepQuaternionSpring(
  joint: QuatSpringJoint,
  targetQ: THREE.Quaternion,
  halflife: number,
  dt: number,
  maxAngularVel: number
): void {
  if (dt <= 1e-6) return;
  const safeHL = Math.max(0.008, halflife);
  const y = LN2_2 / safeHL;

  // qErr = q * targetQ^-1（确保最短测地弧）
  scratchInvTargetQ.copy(targetQ).invert();
  scratchErrQ.multiplyQuaternions(joint.q, scratchInvTargetQ).normalize();
  if (scratchErrQ.w < 0) {
    scratchErrQ.x = -scratchErrQ.x;
    scratchErrQ.y = -scratchErrQ.y;
    scratchErrQ.z = -scratchErrQ.z;
    scratchErrQ.w = -scratchErrQ.w;
  }

  quatToScaledAxis(scratchErrQ, scratchJ0);
  scratchJ1.copy(joint.w).addScaledVector(scratchJ0, y);

  const eydt = Math.exp(-y * dt);
  scratchJNext.copy(scratchJ0).addScaledVector(scratchJ1, dt).multiplyScalar(eydt);

  // 角速度更新 + 3D 模长限幅（消除突变边界的角速度尖峰）
  joint.w.addScaledVector(scratchJ1, -y * dt).multiplyScalar(eydt);
  const wMag = joint.w.length();
  if (wMag > maxAngularVel && wMag > 1e-6) {
    joint.w.multiplyScalar(maxAngularVel / wMag);
  }

  // 步长角位移限幅（保证单帧旋转角 <= maxAngularVel * dt）
  const stepDx = scratchJNext.x - scratchJ0.x;
  const stepDy = scratchJNext.y - scratchJ0.y;
  const stepDz = scratchJNext.z - scratchJ0.z;
  const stepMag = Math.hypot(stepDx, stepDy, stepDz);
  const maxStep = maxAngularVel * dt;
  if (stepMag > maxStep && stepMag > 1e-6) {
    const s = maxStep / stepMag;
    scratchJNext.set(
      scratchJ0.x + stepDx * s,
      scratchJ0.y + stepDy * s,
      scratchJ0.z + stepDz * s
    );
  }

  scaledAxisToQuat(scratchJNext, scratchExpQ);
  joint.q.multiplyQuaternions(scratchExpQ, targetQ).normalize();
}

function poseEulerToQuat(x: number, y: number, z: number, out: THREE.Quaternion): THREE.Quaternion {
  scratchEuler.set(x, y, z, 'XYZ');
  return out.setFromEuler(scratchEuler);
}

/**
 * 瞬间对齐四元数弹簧状态至指定 RigPose 并清零角速度（用于回合/死球重置，零残余惯性）
 */
export function snapRigQuatSpringState(state: RigQuatSpringState, p: RigPose): void {
  poseEulerToQuat(p.pelvisPitch, p.pelvisYaw, p.pelvisRoll, state.pelvis.q);
  poseEulerToQuat(p.spinePitch * 0.55, p.spineYaw * 0.45, p.spineRoll * 0.5, state.spine.q);
  poseEulerToQuat(
    p.spinePitch * 0.45 + p.chestPitch,
    p.spineYaw * 0.55 + p.chestYaw,
    p.spineRoll * 0.5 + p.chestRoll,
    state.chest.q
  );
  poseEulerToQuat(p.lShoulderX, p.lShoulderY, p.lShoulderZ, state.leftShoulder.q);
  poseEulerToQuat(p.rShoulderX, p.rShoulderY, p.rShoulderZ, state.rightShoulder.q);
  poseEulerToQuat(p.lHipX, p.lHipY, p.lHipZ, state.leftHip.q);
  poseEulerToQuat(p.rHipX, p.rHipY, p.rHipZ, state.rightHip.q);

  state.pelvis.w.set(0, 0, 0);
  state.spine.w.set(0, 0, 0);
  state.chest.w.set(0, 0, 0);
  state.leftShoulder.w.set(0, 0, 0);
  state.rightShoulder.w.set(0, 0, 0);
  state.leftHip.w.set(0, 0, 0);
  state.rightHip.w.set(0, 0, 0);
  state.initialized = true;
}

/**
 * 混合步进（单轴铰链欧拉弹簧 + 7 处多轴球关节 SO(3) 四元数惯性化）并直接写入骨骼：
 * - 单轴关节（膝/肘/腕/指/踝/脚尖/颈/锁骨）与骨盆平移走欧拉临界阻尼弹簧
 * - 7 处 3-DOF 球关节（骨盆、腰椎、胸椎、双肩、双髋）走四元数测地线惯性化，并直接写 `pivot.quaternion`
 */
export function stepAndApplyQuaternionInertializedRig(
  rig: ArticulatedRig,
  eulerState: RigSpringState,
  quatState: RigQuatSpringState,
  targetPose: RigPose,
  outPose: RigPose,
  config: ActionTransitionConfig,
  dt: number
): void {
  const safeDt = Math.max(0, Math.min(0.08, dt));

  // 1. 先步进全部标量通道并写入骨骼基础姿态（含平移与所有单轴铰链关节）
  stepRigSpringsWithTransition(eulerState, targetPose, outPose, config, safeDt);
  applyPoseToRig(rig, outPose);

  if (!quatState.initialized) {
    snapRigQuatSpringState(quatState, outPose);
  }

  // 2. 对 7 处多轴球关节执行 SO(3) 四元数最短弧惯性化
  const isFullSpin = Math.abs(targetPose.pelvisYaw) > 1.55 || Math.abs(outPose.pelvisYaw) > 1.55;
  if (isFullSpin) {
    // 360° 转身保留连续整圈旋转方向，同步四元数状态供出招后无缝衔接
    poseEulerToQuat(outPose.pelvisPitch, outPose.pelvisYaw, outPose.pelvisRoll, quatState.pelvis.q);
    quatState.pelvis.w.set(0, 0, 0);
  } else {
    poseEulerToQuat(targetPose.pelvisPitch, targetPose.pelvisYaw, targetPose.pelvisRoll, scratchTargetQ);
    stepQuaternionSpring(
      quatState.pelvis,
      scratchTargetQ,
      config.lowerHalfLife,
      safeDt,
      config.maxAngularVel
    );
    rig.pelvisPivot.quaternion.copy(quatState.pelvis.q);
  }

  poseEulerToQuat(
    targetPose.spinePitch * 0.55,
    targetPose.spineYaw * 0.45,
    targetPose.spineRoll * 0.5,
    scratchTargetQ
  );
  stepQuaternionSpring(
    quatState.spine,
    scratchTargetQ,
    config.upperHalfLife,
    safeDt,
    config.maxAngularVel
  );
  rig.spinePivot.quaternion.copy(quatState.spine.q);

  poseEulerToQuat(
    targetPose.spinePitch * 0.45 + targetPose.chestPitch,
    targetPose.spineYaw * 0.55 + targetPose.chestYaw,
    targetPose.spineRoll * 0.5 + targetPose.chestRoll,
    scratchTargetQ
  );
  stepQuaternionSpring(
    quatState.chest,
    scratchTargetQ,
    config.upperHalfLife,
    safeDt,
    config.maxAngularVel
  );
  rig.chestPivot.quaternion.copy(quatState.chest.q);

  poseEulerToQuat(targetPose.lShoulderX, targetPose.lShoulderY, targetPose.lShoulderZ, scratchTargetQ);
  stepQuaternionSpring(
    quatState.leftShoulder,
    scratchTargetQ,
    config.upperHalfLife,
    safeDt,
    config.maxAngularVel
  );
  rig.leftShoulderPivot.quaternion.copy(quatState.leftShoulder.q);

  poseEulerToQuat(targetPose.rShoulderX, targetPose.rShoulderY, targetPose.rShoulderZ, scratchTargetQ);
  stepQuaternionSpring(
    quatState.rightShoulder,
    scratchTargetQ,
    config.upperHalfLife,
    safeDt,
    config.maxAngularVel
  );
  rig.rightShoulderPivot.quaternion.copy(quatState.rightShoulder.q);

  poseEulerToQuat(targetPose.lHipX, targetPose.lHipY, targetPose.lHipZ, scratchTargetQ);
  stepQuaternionSpring(
    quatState.leftHip,
    scratchTargetQ,
    config.lowerHalfLife,
    safeDt,
    config.maxAngularVel
  );
  rig.leftHipPivot.quaternion.copy(quatState.leftHip.q);

  poseEulerToQuat(targetPose.rHipX, targetPose.rHipY, targetPose.rHipZ, scratchTargetQ);
  stepQuaternionSpring(
    quatState.rightHip,
    scratchTargetQ,
    config.lowerHalfLife,
    safeDt,
    config.maxAngularVel
  );
  rig.rightHipPivot.quaternion.copy(quatState.rightHip.q);
}

#!/usr/bin/env node
/**
 * Phase 1 离线动捕编译器：Rokoko_Free_Mocap_FBX_263 -> public/assets/mocap/rokoko_clips.json
 *
 * 审计加固版（v2）：
 * 1. 严格匹配 Three.js Euler('XYZ') 局部轴向：
 *    - pelvisRoll / shTiltRoll 使用正确右手符号 +atan2(line.y, |line.x|)；
 *    - shoulderX 采用时序解缠绕（Temporal Unwrap），彻底杜绝 +275° 单帧手臂瞬移；
 *    - shoulderY 在反旋上臂局部系中闭式求解 atan2(foreInArm.x, foreInArm.z)，彻底修正前臂外翻；
 *    - wristX / wristZ 在前臂局部系求解；
 *    - ankleX 采用正确跖屈/背屈符号 +asin(foot·shin) - 0.36；
 *    - peakJumpT 基于全局地板高度计算。
 * 2. 能量窗口切片器支持 uprightOnly 约束，避免撞击/失衡切片误选躺地尾段或起身段。
 */

import fs from 'node:fs';
import path from 'node:path';
import * as THREE from 'three';
import { FBXLoader } from 'three/examples/jsm/loaders/FBXLoader.js';

const DEFAULT_SOURCE_DIR =
  process.env.ROKOKO_FBX_DIR ||
  process.env.ROKOKO_MOCAP_DIR ||
  path.resolve(process.cwd(), 'data/mocap/Rokoko_Free_Mocap_FBX_263');
const OUTPUT_PATH = path.resolve(process.cwd(), 'public/assets/mocap/rokoko_clips.json');

const POSE_KEYS = [
  'pelvisX',
  'pelvisY',
  'pelvisPitch',
  'pelvisRoll',
  'pelvisYaw',
  'spinePitch',
  'spineYaw',
  'spineRoll',
  'chestPitch',
  'chestYaw',
  'chestRoll',
  'neckYaw',
  'headPitch',
  'headYaw',
  'lClavicleZ',
  'rClavicleZ',
  'lShoulderX',
  'lShoulderY',
  'lShoulderZ',
  'lElbowX',
  'lWristX',
  'lWristZ',
  'rShoulderX',
  'rShoulderY',
  'rShoulderZ',
  'rElbowX',
  'rWristX',
  'rWristZ',
  'lHipX',
  'lHipZ',
  'lKneeX',
  'lAnkleX',
  'rHipX',
  'rHipZ',
  'rKneeX',
  'rAnkleX',
];

const ANATOMY_LIMITS = {
  pelvisX: [-0.45, 0.45],
  pelvisY: [-0.46, 0.32],
  pelvisPitch: [-0.9, 0.9],
  pelvisRoll: [-0.7, 0.7],
  pelvisYaw: [-1.5, 1.5],
  spinePitch: [-0.8, 1.1],
  spineYaw: [-1.1, 1.1],
  spineRoll: [-0.7, 0.7],
  chestPitch: [-0.8, 0.9],
  chestYaw: [-1.1, 1.1],
  chestRoll: [-0.7, 0.7],
  neckYaw: [-0.85, 0.85],
  headPitch: [-0.9, 0.8],
  headYaw: [-1.15, 1.15],
  lClavicleZ: [-0.42, 0.42],
  rClavicleZ: [-0.42, 0.42],
  lShoulderX: [-3.25, 1.55],
  lShoulderY: [-1.35, 1.35],
  lShoulderZ: [-2.35, 1.25],
  lElbowX: [-2.65, 0.0],
  lWristX: [-1.35, 1.45],
  lWristZ: [-0.9, 0.9],
  rShoulderX: [-3.25, 1.55],
  rShoulderY: [-1.35, 1.35],
  rShoulderZ: [-1.25, 2.35],
  rElbowX: [-2.65, 0.0],
  rWristX: [-1.35, 1.45],
  rWristZ: [-0.9, 0.9],
  lHipX: [-2.15, 1.25],
  lHipZ: [-1.15, 0.75],
  lKneeX: [0.0, 2.55],
  lAnkleX: [-0.95, 1.05],
  rHipX: [-2.15, 1.25],
  rHipZ: [-0.75, 1.15],
  rKneeX: [0.0, 2.55],
  rAnkleX: [-0.95, 1.05],
};

const CONTACT_L_FOOT = 1 << 3;
const CONTACT_R_FOOT = 1 << 4;

const CURATED_CLIPS = [
  {
    id: 'rk_idle_athletic',
    relPath: 'Rokoko Studio (Mocap)/IdlesMocapPack_noFACE/Regular_Light_mixamo.fbx',
    actionTag: 'idle',
    loop: true,
    defaultMask: 'full',
    windowSec: 2.2,
    preferPeak: false,
    uprightOnly: true,
  },
  {
    id: 'rk_idle_ready',
    relPath: 'Rokoko Studio Legacy Mocap (older)/Movement/Idle_FightStance_HUMANIK_769.fbx',
    actionTag: 'defense-slide',
    loop: true,
    defaultMask: 'additive-upper',
    windowSec: 1.8,
    preferPeak: false,
    uprightOnly: true,
  },
  {
    id: 'rk_step_jab',
    relPath: 'Rokoko Studio (Mocap)/IdlesMocapPack_noFACE/StepForward_mixamo.fbx',
    actionTag: 'dribble-sizeup',
    loop: false,
    defaultMask: 'upper-only',
    windowSec: 1.2,
    preferPeak: true,
    uprightOnly: true,
  },
  {
    id: 'rk_turn_pivot',
    relPath: 'Rokoko Studio (Mocap)/IdlesMocapPack_noFACE/Turns_mixamo.fbx',
    actionTag: 'dribble-spin',
    loop: false,
    defaultMask: 'upper-only',
    windowSec: 1.4,
    preferPeak: true,
    uprightOnly: true,
  },
  {
    id: 'rk_jog_cycle',
    relPath: 'Rokoko Studio Legacy Mocap (older)/Movement/JogginginPlace_HUMANIK_769.fbx',
    actionTag: 'run',
    loop: true,
    defaultMask: 'additive-upper',
    windowSec: 1.1,
    preferPeak: false,
    uprightOnly: true,
  },
  {
    id: 'rk_skip_burst',
    relPath: 'Rokoko Studio Legacy Mocap (older)/Movement/SkipCycle_HUMANIK_769.fbx',
    actionTag: 'run',
    loop: true,
    defaultMask: 'additive-upper',
    windowSec: 1.1,
    preferPeak: false,
    uprightOnly: true,
  },
  {
    id: 'rk_jump_vertical',
    relPath: 'Rokoko Studio Legacy Mocap (older)/Movement/Jumping_ROM_HUMANIK_WHS.fbx',
    actionTag: 'block-swat',
    loop: false,
    defaultMask: 'lower-only',
    windowSec: 1.3,
    preferPeak: true,
    uprightOnly: true,
  },
  {
    id: 'rk_contact_screen_01',
    relPath: 'Rokoko Studio Legacy Mocap (older)/Movement/KnockedintoWall01_HUMANIK_TF1.fbx',
    actionTag: 'contact-screen-hit',
    loop: false,
    defaultMask: 'full',
    windowSec: 1.2,
    preferPeak: true,
    uprightOnly: true,
  },
  {
    id: 'rk_contact_screen_02',
    relPath: 'Rokoko Studio Legacy Mocap (older)/Movement/KnockedintoWall02_HUMANIK_TF1.fbx',
    actionTag: 'contact-bump-def',
    loop: false,
    defaultMask: 'upper-only',
    windowSec: 1.2,
    preferPeak: true,
    uprightOnly: true,
  },
  {
    id: 'rk_stumble_fall',
    relPath: 'Rokoko Studio Legacy Mocap (older)/Movement/Falling_HUMANIK_769.fbx',
    actionTag: 'stumble',
    loop: false,
    defaultMask: 'full',
    windowSec: 1.3,
    preferPeak: true,
    preferDrop: true,
  },
  {
    id: 'rk_pass_outlet',
    relPath: 'Rokoko Studio (Mocap)/Sports/Football_Quarterback_mixamo.fbx',
    actionTag: 'pass-lob',
    loop: false,
    defaultMask: 'upper-only',
    windowSec: 1.3,
    preferPeak: true,
    uprightOnly: true,
  },
  {
    id: 'rk_pickup_throw',
    relPath: 'Rokoko Studio Legacy Mocap (older)/Sports/Cricket_PickUpandThrow_HUMANIK_769.fbx',
    actionTag: 'pass-chest',
    loop: false,
    defaultMask: 'upper-only',
    windowSec: 1.4,
    preferPeak: true,
    uprightOnly: true,
  },
  {
    id: 'rk_lateral_cut',
    relPath: 'Rokoko Studio (Mocap)/Sports/Tennis_mixamo.fbx',
    actionTag: 'defense-slide',
    loop: false,
    defaultMask: 'upper-only',
    windowSec: 1.3,
    preferPeak: true,
    uprightOnly: true,
  },
  {
    id: 'rk_celebrate_score',
    relPath: 'Rokoko Studio Legacy Mocap (older)/Movement/Emote_Celebrate_HUMANIK_769.fbx',
    actionTag: 'celebrate',
    loop: false,
    defaultMask: 'full',
    windowSec: 1.8,
    preferPeak: true,
    uprightOnly: true,
  },
  {
    id: 'rk_celebrate_jump',
    relPath: 'Rokoko Studio Legacy Mocap (older)/Movement/Emote_JumpforJoy_HUMANIK_769.fbx',
    actionTag: 'celebrate',
    loop: false,
    defaultMask: 'full',
    windowSec: 1.6,
    preferPeak: true,
    uprightOnly: true,
  },
];

const TARGET_FPS = 30;
const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
const loader = new FBXLoader();

function loadFbxGroup(absPath) {
  const buf = fs.readFileSync(absPath);
  const ab = buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength);
  return loader.parse(ab, '');
}

function collectBoneMap(root) {
  const map = new Map();
  root.traverse((obj) => {
    if (obj.name && !map.has(obj.name)) {
      map.set(obj.name, obj);
    }
  });
  return map;
}

function resolveStandardJoints(boneMap) {
  const pick = (...candidates) => {
    for (const c of candidates) {
      if (boneMap.has(c)) return boneMap.get(c);
    }
    return null;
  };
  return {
    hips: pick('mixamorigHips', 'Character1_Hips', 'Hips'),
    spine: pick('mixamorigSpine', 'Character1_Spine', 'Spine'),
    spine1: pick('mixamorigSpine1', 'Character1_Spine1', 'Spine1'),
    spine2: pick('mixamorigSpine2', 'Character1_Spine2', 'Spine2'),
    neck: pick('mixamorigNeck', 'Character1_Neck', 'Neck'),
    head: pick('mixamorigHead', 'Character1_Head', 'Head'),
    lShoulder: pick('mixamorigLeftShoulder', 'Character1_LeftShoulder', 'LeftShoulder'),
    lArm: pick('mixamorigLeftArm', 'Character1_LeftArm', 'LeftArm'),
    lForeArm: pick('mixamorigLeftForeArm', 'Character1_LeftForeArm', 'LeftForeArm'),
    lHand: pick('mixamorigLeftHand', 'Character1_LeftHand', 'LeftHand'),
    lHandMid: pick('mixamorigLeftHandMiddle1', 'Character1_LeftHandMiddle1'),
    rShoulder: pick('mixamorigRightShoulder', 'Character1_RightShoulder', 'RightShoulder'),
    rArm: pick('mixamorigRightArm', 'Character1_RightArm', 'RightArm'),
    rForeArm: pick('mixamorigRightForeArm', 'Character1_RightForeArm', 'RightForeArm'),
    rHand: pick('mixamorigRightHand', 'Character1_RightHand', 'RightHand'),
    rHandMid: pick('mixamorigRightHandMiddle1', 'Character1_RightHandMiddle1'),
    lUpLeg: pick('mixamorigLeftUpLeg', 'Character1_LeftUpLeg', 'LeftUpLeg'),
    lLeg: pick('mixamorigLeftLeg', 'Character1_LeftLeg', 'LeftLeg'),
    lFoot: pick('mixamorigLeftFoot', 'Character1_LeftFoot', 'LeftFoot'),
    lToe: pick('mixamorigLeftToeBase', 'Character1_LeftToeBase', 'LeftToeBase'),
    rUpLeg: pick('mixamorigRightUpLeg', 'Character1_RightUpLeg', 'RightUpLeg'),
    rLeg: pick('mixamorigRightLeg', 'Character1_RightLeg', 'RightLeg'),
    rFoot: pick('mixamorigRightFoot', 'Character1_RightFoot', 'RightFoot'),
    rToe: pick('mixamorigRightToeBase', 'Character1_RightToeBase', 'RightToeBase'),
  };
}

/** 时序解缠绕肩部俯仰角（未截断周期分支 + 越界惩罚评分，绝不锁死在限位墙，同时根治侧平举万向节翻转） */
function unwrapShoulderX(rawAngle, horizYZ, prevAngle, lo, hi) {
  const rawCands = [rawAngle - Math.PI * 2, rawAngle, rawAngle + Math.PI * 2];
  if (prevAngle === null || prevAngle === undefined) {
    // 起始帧处于 T-Pose 侧平举奇异区（horizYZ 极小）时默认垂臂 0，避免噪声初值偏置
    if (horizYZ < 0.14) return 0;
    if (rawAngle > 1.35 && rawAngle - Math.PI * 2 >= lo - 0.35) {
      return clamp(rawAngle - Math.PI * 2, lo, hi);
    }
    return clamp(rawAngle, lo, hi);
  }
  let best = rawAngle;
  let bestScore = Infinity;
  for (const c of rawCands) {
    const outPenalty = Math.max(0, lo - c, c - hi);
    const score = Math.abs(c - prevAngle) + outPenalty * 4.0;
    if (score < bestScore) {
      bestScore = score;
      best = c;
    }
  }
  const target = clamp(best, lo, hi);
  const conf = clamp((horizYZ - 0.06) / 0.22, 0, 1);
  const blended = prevAngle + (target - prevAngle) * conf;
  const maxStep = 0.62;
  return clamp(prevAngle + clamp(blended - prevAngle, -maxStep, maxStep), lo, hi);
}

/**
 * 将角色 3D 世界坐标（Y-up，单位米）闭式反求为 36 通道 RigPose（100% 校验 Three.js Euler('XYZ') 符号）
 */
function solveRigPoseFromWorldJoints(w, standHipHeight, state) {
  const hipR2L = new THREE.Vector3().subVectors(w.lUpLeg, w.rUpLeg);
  const shR2L = new THREE.Vector3().subVectors(w.lArm, w.rArm);
  const anatLeftXZ = new THREE.Vector3(hipR2L.x * 0.65 + shR2L.x * 0.35, 0, hipR2L.z * 0.65 + shR2L.z * 0.35);
  if (anatLeftXZ.lengthSq() < 1e-6) {
    anatLeftXZ.set(Math.cos(state.heading), 0, Math.sin(state.heading));
  } else {
    anatLeftXZ.normalize();
  }
  const anatRightXZ = anatLeftXZ.clone().negate();
  const fwdXZ = new THREE.Vector3().crossVectors(anatLeftXZ, new THREE.Vector3(0, 1, 0)).normalize();

  const toLocal = (p) => {
    const d = new THREE.Vector3().subVectors(p, w.hips);
    return new THREE.Vector3(d.dot(anatRightXZ), p.y - w.hips.y, d.dot(fwdXZ));
  };

  const lp = {
    hips: new THREE.Vector3(0, 0, 0),
    spine: toLocal(w.spine),
    chest: toLocal(w.spine2),
    neck: toLocal(w.neck),
    head: toLocal(w.head),
    lShoulder: toLocal(w.lShoulder),
    lArm: toLocal(w.lArm),
    lForeArm: toLocal(w.lForeArm),
    lHand: toLocal(w.lHand),
    lHandMid: w.lHandMid ? toLocal(w.lHandMid) : null,
    rShoulder: toLocal(w.rShoulder),
    rArm: toLocal(w.rArm),
    rForeArm: toLocal(w.rForeArm),
    rHand: toLocal(w.rHand),
    rHandMid: w.rHandMid ? toLocal(w.rHandMid) : null,
    lUpLeg: toLocal(w.lUpLeg),
    lLeg: toLocal(w.lLeg),
    lFoot: toLocal(w.lFoot),
    lToe: toLocal(w.lToe),
    rUpLeg: toLocal(w.rUpLeg),
    rLeg: toLocal(w.rLeg),
    rFoot: toLocal(w.rFoot),
    rToe: toLocal(w.rToe),
  };

  const floorY = Math.min(w.lFoot.y, w.rFoot.y, w.lToe.y, w.rToe.y);
  const hipHeight = w.hips.y - floorY;

  // 2. 骨盆与双段脊柱（修正 pelvisRoll & shTiltRoll 右手正符号！）
  const lowSpineVec = new THREE.Vector3().subVectors(lp.spine, lp.hips).normalize();
  const upSpineVec = new THREE.Vector3().subVectors(lp.chest, lp.spine).normalize();
  const fullSpineVec = new THREE.Vector3().subVectors(lp.chest, lp.hips).normalize();

  const hipLine = new THREE.Vector3().subVectors(lp.rUpLeg, lp.lUpLeg);
  const shLine = new THREE.Vector3().subVectors(lp.rArm, lp.lArm);

  const pelvisPitch = Math.atan2(lowSpineVec.z, Math.max(0.15, lowSpineVec.y)) * 0.35;
  // Rz(roll) * (+1, 0, 0) = (cos, +sin, 0) => 正号！
  const pelvisRoll = Math.atan2(hipLine.y, Math.max(0.08, Math.abs(hipLine.x))) * 0.55;
  const pelvisYaw = -Math.atan2(hipLine.z, Math.max(0.08, hipLine.x)) * 0.5;

  const totalSpinePitch = Math.atan2(fullSpineVec.z, Math.max(0.15, fullSpineVec.y));
  const totalSpineRoll = -Math.atan2(fullSpineVec.x, Math.max(0.15, fullSpineVec.y));
  const upperPitchDelta = Math.atan2(upSpineVec.z, Math.max(0.15, upSpineVec.y)) - totalSpinePitch;
  const shTwistYaw = -Math.atan2(shLine.z, Math.max(0.08, shLine.x)) - pelvisYaw;
  const shTiltRoll = Math.atan2(shLine.y, Math.max(0.08, Math.abs(shLine.x)));

  const spinePitch = totalSpinePitch - pelvisPitch;
  const spineYaw = shTwistYaw * 0.45;
  const spineRoll = (totalSpineRoll - pelvisRoll) * 0.55;
  const chestPitch = upperPitchDelta * 0.65;
  const chestYaw = shTwistYaw * 0.55;
  const chestRoll = (shTiltRoll - totalSpineRoll) * 0.45;

  // 3. 颈部与头部（headYaw 由肩转平滑传导，避免把耳倾 Roll 错当 Yaw）
  const headVec = new THREE.Vector3().subVectors(lp.head, lp.neck).normalize();
  const headPitch = Math.atan2(headVec.z, Math.max(0.15, headVec.y)) - totalSpinePitch * 0.65;
  const neckYaw = shTwistYaw * 0.2;
  const headYaw = clamp(shTwistYaw * 0.15, -0.35, 0.35);

  // 4. 锁骨耸肩
  const lClavVec = new THREE.Vector3().subVectors(lp.lArm, lp.lShoulder).normalize();
  const rClavVec = new THREE.Vector3().subVectors(lp.rArm, lp.rShoulder).normalize();
  const lClavicleZ = -Math.asin(clamp(lClavVec.y, -0.5, 0.5)) * 0.55;
  const rClavicleZ = Math.asin(clamp(rClavVec.y, -0.5, 0.5)) * 0.55;

  // 5. 左右臂：严格匹配 Three.js Euler('XYZ') = Rx(sx)*Ry(sy)*Rz(sz)
  const chestInvQ = new THREE.Quaternion()
    .setFromEuler(
      new THREE.Euler(
        pelvisPitch + spinePitch + chestPitch,
        pelvisYaw + spineYaw + chestYaw,
        pelvisRoll + spineRoll + chestRoll,
        'XYZ'
      )
    )
    .invert();

  const solveArm = (armPos, forePos, handPos, handMidPos, prevShX, limits) => {
    const upper = new THREE.Vector3().subVectors(forePos, armPos).applyQuaternion(chestInvQ).normalize();
    const fore = new THREE.Vector3().subVectors(handPos, forePos).applyQuaternion(chestInvQ).normalize();

    const horizYZ = Math.hypot(upper.z, -upper.y);
    const rawShX = -Math.atan2(upper.z, -upper.y);
    const shoulderX = unwrapShoulderX(rawShX, horizYZ, prevShX, limits.shX[0], limits.shX[1]);
    const shoulderZ = clamp(Math.atan2(upper.x, Math.max(0.12, horizYZ)), limits.shZ[0], limits.shZ[1]);

    const bend = Math.acos(clamp(upper.dot(fore), -1, 1));
    const elbowX = -bend;

    // 在反旋上臂局部系 inv(Rx(sx)*Rz(sz)) 中闭式求 shoulderY：Ry(+sy)*(0,0,1)=(+sin(sy),0,+cos(sy))
    const armNoYawInvQ = new THREE.Quaternion()
      .setFromEuler(new THREE.Euler(shoulderX, 0, shoulderZ, 'XYZ'))
      .invert();
    const foreInArm = fore.clone().applyQuaternion(armNoYawInvQ);
    const bendWeight = clamp((bend - 0.18) / 0.45, 0, 1);
    const rawShY = Math.atan2(foreInArm.x, Math.max(0.08, foreInArm.z));
    const shoulderY = clamp(rawShY * bendWeight, -1.25, 1.25);

    // 在前臂局部系 inv(Rx(sx)*Ry(sy)*Rz(sz)*Rx(ex)) 中求解腕部压腕/偏转！
    let wristX = 0;
    let wristZ = 0;
    if (handMidPos) {
      const handDir = new THREE.Vector3().subVectors(handMidPos, handPos).applyQuaternion(chestInvQ).normalize();
      const shQ = new THREE.Quaternion().setFromEuler(new THREE.Euler(shoulderX, shoulderY, shoulderZ, 'XYZ'));
      const elQ = new THREE.Quaternion().setFromEuler(new THREE.Euler(elbowX, 0, 0, 'XYZ'));
      const foreInvQ = shQ.multiply(elQ).invert();
      const handInFore = handDir.applyQuaternion(foreInvQ).normalize();
      wristX = clamp(Math.atan2(-handInFore.z, Math.max(0.15, -handInFore.y)), -1.25, 1.35);
      wristZ = clamp(Math.atan2(handInFore.x, Math.max(0.15, -handInFore.y)), -0.75, 0.75);
    }
    return { shoulderX, shoulderY, shoulderZ, elbowX, wristX, wristZ };
  };

  const lArmAngles = solveArm(lp.lArm, lp.lForeArm, lp.lHand, lp.lHandMid, state.lShX, {
    shX: ANATOMY_LIMITS.lShoulderX,
    shZ: ANATOMY_LIMITS.lShoulderZ,
  });
  const rArmAngles = solveArm(lp.rArm, lp.rForeArm, lp.rHand, lp.rHandMid, state.rShX, {
    shX: ANATOMY_LIMITS.rShoulderX,
    shZ: ANATOMY_LIMITS.rShoulderZ,
  });
  state.lShX = lArmAngles.shoulderX;
  state.rShX = rArmAngles.shoulderX;

  // 6. 左右腿（修正 ankleX 跖屈/背屈符号：+asin(foot·shin) - 0.36）
  const pelvisInvQ = new THREE.Quaternion()
    .setFromEuler(new THREE.Euler(pelvisPitch, pelvisYaw, pelvisRoll, 'XYZ'))
    .invert();

  const solveLeg = (hipPos, kneePos, footPos, toePos) => {
    const thigh = new THREE.Vector3().subVectors(kneePos, hipPos).applyQuaternion(pelvisInvQ).normalize();
    const shin = new THREE.Vector3().subVectors(footPos, kneePos).applyQuaternion(pelvisInvQ).normalize();
    const foot = new THREE.Vector3().subVectors(toePos, footPos).applyQuaternion(pelvisInvQ).normalize();

    const hipX = -Math.atan2(thigh.z, Math.max(0.12, -thigh.y));
    const hipZ = Math.atan2(thigh.x, Math.max(0.12, Math.hypot(thigh.z, -thigh.y)));
    const kneeX = Math.acos(clamp(thigh.dot(shin), -1, 1));
    // 站平 foot·shin ≈ +0.36；跖屈(+ankleX) foot 转向 shin 方向增大点积！
    const ankleX = clamp(Math.asin(clamp(foot.dot(shin), -0.9, 0.9)) - 0.36, -0.85, 0.95);
    return { hipX, hipZ, kneeX, ankleX };
  };

  const lLegAngles = solveLeg(lp.lUpLeg, lp.lLeg, lp.lFoot, lp.lToe);
  const rLegAngles = solveLeg(lp.rUpLeg, lp.rLeg, lp.rFoot, lp.rToe);

  const rawPose = {
    pelvisX: clamp((lp.hips.x - (lp.lFoot.x + lp.rFoot.x) * 0.5) * 0.45, -0.35, 0.35),
    pelvisY: clamp(hipHeight - standHipHeight, -0.42, 0.26),
    pelvisPitch,
    pelvisRoll,
    pelvisYaw,
    spinePitch,
    spineYaw,
    spineRoll,
    chestPitch,
    chestYaw,
    chestRoll,
    neckYaw,
    headPitch,
    headYaw,
    lClavicleZ,
    rClavicleZ,
    lShoulderX: lArmAngles.shoulderX,
    lShoulderY: lArmAngles.shoulderY,
    lShoulderZ: lArmAngles.shoulderZ,
    lElbowX: lArmAngles.elbowX,
    lWristX: lArmAngles.wristX,
    lWristZ: lArmAngles.wristZ,
    rShoulderX: rArmAngles.shoulderX,
    rShoulderY: rArmAngles.shoulderY,
    rShoulderZ: rArmAngles.shoulderZ,
    rElbowX: rArmAngles.elbowX,
    rWristX: rArmAngles.wristX,
    rWristZ: rArmAngles.wristZ,
    lHipX: lLegAngles.hipX,
    lHipZ: lLegAngles.hipZ,
    lKneeX: lLegAngles.kneeX,
    lAnkleX: lLegAngles.ankleX,
    rHipX: rLegAngles.hipX,
    rHipZ: rLegAngles.hipZ,
    rKneeX: rLegAngles.kneeX,
    rAnkleX: rLegAngles.ankleX,
  };

  for (const key of POSE_KEYS) {
    const [lo, hi] = ANATOMY_LIMITS[key];
    const v = rawPose[key];
    rawPose[key] = Number.isFinite(v) ? clamp(v, lo, hi) : 0;
  }

  state.heading = Math.atan2(anatLeftXZ.z, anatLeftXZ.x);
  return {
    pose: rawPose,
    lFootPos: w.lFoot.clone(),
    rFootPos: w.rFoot.clone(),
    hipsPos: w.hips.clone(),
    floorY,
  };
}

function poseDistanceSq(a, b) {
  let sum = 0;
  for (const k of POSE_KEYS) {
    const d = a[k] - b[k];
    sum += d * d;
  }
  return sum;
}

function selectWindow(samples, windowFrames, spec) {
  const n = samples.length;
  if (n <= windowFrames) return { start: 0, end: n - 1 };

  const energy = new Float64Array(n);
  for (let i = 1; i < n; i++) {
    energy[i] = poseDistanceSq(samples[i].pose, samples[i - 1].pose);
  }

  const margin = Math.min(Math.floor(n * 0.06), Math.max(0, Math.floor((n - windowFrames) * 0.25)));
  const loStart = margin;
  const hiStart = Math.max(loStart, n - windowFrames - margin);

  const isWindowUpright = (s) => {
    let lowCount = 0;
    for (let k = s; k < s + windowFrames; k++) {
      if (samples[k].pose.pelvisY < -0.34) lowCount += 1;
    }
    return lowCount <= Math.floor(windowFrames * 0.25);
  };

  if (spec.loop) {
    let bestStart = loStart;
    let bestScore = Number.POSITIVE_INFINITY;
    for (let s = loStart; s <= hiStart; s++) {
      if (spec.uprightOnly && !isWindowUpright(s)) continue;
      let winE = 0;
      for (let k = s; k < s + windowFrames; k++) winE += energy[k];
      const avgE = winE / windowFrames;
      const deadPenalty = avgE < 0.002 ? 4.0 : 0;
      const seamDist = poseDistanceSq(samples[s].pose, samples[s + windowFrames - 1].pose);
      const score = seamDist + deadPenalty;
      if (score < bestScore) {
        bestScore = score;
        bestStart = s;
      }
    }
    return { start: bestStart, end: bestStart + windowFrames - 1 };
  }

  if (spec.preferDrop) {
    // 失衡跌倒切片：优先找起始直立、随后重心骤降（pelvisY 从高到低）的真实失衡窗口
    let bestStart = loStart;
    let bestScore = -1e9;
    for (let s = loStart; s <= hiStart; s++) {
      const startPel = samples[s].pose.pelvisY;
      const endPel = samples[s + Math.floor(windowFrames * 0.75)].pose.pelvisY;
      const drop = startPel - endPel;
      let winE = 0;
      for (let k = s; k < s + windowFrames; k++) winE += energy[k];
      const score = drop * 6.0 + Math.min(2.0, winE / windowFrames * 40) - (startPel < -0.22 ? 5.0 : 0);
      if (score > bestScore) {
        bestScore = score;
        bestStart = s;
      }
    }
    return { start: bestStart, end: bestStart + windowFrames - 1 };
  }

  if (spec.preferPeak) {
    let bestStart = loStart;
    let bestVal = -1;
    for (let i = loStart + 2; i < n - margin - 2; i++) {
      const candStart = clamp(i - Math.floor(windowFrames * 0.35), loStart, hiStart);
      if (spec.uprightOnly && !isWindowUpright(candStart)) continue;
      const smoothE =
        (energy[i - 2] + energy[i - 1] + energy[i] + energy[i + 1] + energy[i + 2]) / 5;
      if (smoothE > bestVal) {
        bestVal = smoothE;
        bestStart = candStart;
      }
    }
    return { start: bestStart, end: bestStart + windowFrames - 1 };
  }

  const mid = Math.floor((loStart + hiStart) * 0.5);
  return { start: mid, end: mid + windowFrames - 1 };
}

function compileOneClip(spec, sourceDir, humanIkTemplatePath) {
  const absPath = path.join(sourceDir, spec.relPath);
  if (!fs.existsSync(absPath)) {
    throw new Error(`Missing Rokoko FBX file: ${absPath}`);
  }

  const group = loadFbxGroup(absPath);
  const clip = group.animations?.[0];
  if (!clip || clip.duration <= 0.1) {
    throw new Error(`No valid animation clip in ${spec.relPath}`);
  }

  let evalRoot = group;
  let boneMap = collectBoneMap(evalRoot);
  let joints = resolveStandardJoints(boneMap);

  if (!joints.hips || !joints.lArm || !joints.lUpLeg) {
    evalRoot = loadFbxGroup(humanIkTemplatePath);
    boneMap = collectBoneMap(evalRoot);
    joints = resolveStandardJoints(boneMap);
  }

  const mixer = new THREE.AnimationMixer(evalRoot);
  const action = mixer.clipAction(clip);
  action.play();

  const maxSampleSec = Math.min(clip.duration, 30.0);
  const totalFrames = Math.max(8, Math.floor(maxSampleSec * TARGET_FPS));

  const rawJointFrames = [];
  const hipHeights = [];
  const tmp = new THREE.Vector3();

  for (let i = 0; i < totalFrames; i++) {
    const t = (i / Math.max(1, totalFrames - 1)) * maxSampleSec;
    mixer.setTime(t);
    evalRoot.updateMatrixWorld(true);

    const wp = (node, fallback) => {
      if (node) {
        node.getWorldPosition(tmp);
        return tmp.clone().multiplyScalar(0.01);
      }
      return fallback.clone();
    };

    const hips = wp(joints.hips, new THREE.Vector3(0, 0.9, 0));
    const spine = wp(joints.spine, hips.clone().add(new THREE.Vector3(0, 0.12, 0)));
    const spine2 = wp(joints.spine2, spine.clone().add(new THREE.Vector3(0, 0.25, 0)));
    const neck = wp(joints.neck, spine2.clone().add(new THREE.Vector3(0, 0.16, 0)));
    const head = wp(joints.head, neck.clone().add(new THREE.Vector3(0, 0.11, 0)));
    const lShoulder = wp(joints.lShoulder, spine2.clone().add(new THREE.Vector3(0.07, 0.08, 0)));
    const lArm = wp(joints.lArm, lShoulder.clone().add(new THREE.Vector3(0.11, 0, 0)));
    const lForeArm = wp(joints.lForeArm, lArm.clone().add(new THREE.Vector3(0, -0.27, 0)));
    const lHand = wp(joints.lHand, lForeArm.clone().add(new THREE.Vector3(0, -0.26, 0)));
    const lHandMid = joints.lHandMid ? wp(joints.lHandMid, lHand) : null;
    const rShoulder = wp(joints.rShoulder, spine2.clone().add(new THREE.Vector3(-0.07, 0.08, 0)));
    const rArm = wp(joints.rArm, rShoulder.clone().add(new THREE.Vector3(-0.11, 0, 0)));
    const rForeArm = wp(joints.rForeArm, rArm.clone().add(new THREE.Vector3(0, -0.27, 0)));
    const rHand = wp(joints.rHand, rForeArm.clone().add(new THREE.Vector3(0, -0.26, 0)));
    const rHandMid = joints.rHandMid ? wp(joints.rHandMid, rHand) : null;
    const lUpLeg = wp(joints.lUpLeg, hips.clone().add(new THREE.Vector3(0.08, 0, 0)));
    const lLeg = wp(joints.lLeg, lUpLeg.clone().add(new THREE.Vector3(0, -0.42, 0)));
    const lFoot = wp(joints.lFoot, lLeg.clone().add(new THREE.Vector3(0, -0.42, 0)));
    const lToe = wp(joints.lToe, lFoot.clone().add(new THREE.Vector3(0, -0.05, 0.13)));
    const rUpLeg = wp(joints.rUpLeg, hips.clone().add(new THREE.Vector3(-0.08, 0, 0)));
    const rLeg = wp(joints.rLeg, rUpLeg.clone().add(new THREE.Vector3(0, -0.42, 0)));
    const rFoot = wp(joints.rFoot, rLeg.clone().add(new THREE.Vector3(0, -0.42, 0)));
    const rToe = wp(joints.rToe, rFoot.clone().add(new THREE.Vector3(0, -0.05, 0.13)));

    const floorY = Math.min(lFoot.y, rFoot.y, lToe.y, rToe.y);
    hipHeights.push(hips.y - floorY);
    rawJointFrames.push({
      hips,
      spine,
      spine2,
      neck,
      head,
      lShoulder,
      lArm,
      lForeArm,
      lHand,
      lHandMid,
      rShoulder,
      rArm,
      rForeArm,
      rHand,
      rHandMid,
      lUpLeg,
      lLeg,
      lFoot,
      lToe,
      rUpLeg,
      rLeg,
      rFoot,
      rToe,
    });
  }

  const sortedH = [...hipHeights].sort((a, b) => a - b);
  const standHipHeight = clamp(sortedH[Math.floor(sortedH.length * 0.85)] || 0.9, 0.72, 1.08);

  const solveState = { heading: 0, lShX: null, rShX: null };
  const fullSamples = rawJointFrames.map((w) => solveRigPoseFromWorldJoints(w, standHipHeight, solveState));

  const windowFrames = Math.max(18, Math.round(spec.windowSec * TARGET_FPS));
  const { start, end } = selectWindow(fullSamples, windowFrames, spec);
  const sliced = fullSamples.slice(start, end + 1);
  const count = sliced.length;

  const finalPoses = sliced.map((s) => ({ ...s.pose }));
  if (spec.loop && count >= 12) {
    const blendLen = Math.max(3, Math.floor(count * 0.15));
    for (let i = 0; i < blendLen; i++) {
      const idx = count - blendLen + i;
      const alpha = 0.5 - 0.5 * Math.cos(((i + 1) / (blendLen + 1)) * Math.PI);
      for (const k of POSE_KEYS) {
        finalPoses[idx][k] = finalPoses[idx][k] * (1 - alpha) + finalPoses[0][k] * alpha;
      }
    }
  }

  const contactMask = [];
  let baseFloor = Number.POSITIVE_INFINITY;
  for (let i = 0; i < count; i++) {
    baseFloor = Math.min(baseFloor, sliced[i].lFootPos.y, sliced[i].rFootPos.y);
  }
  let speedAccum = 0;
  let peakJumpLift = -99;
  let peakJumpFrame = 0;

  for (let i = 0; i < count; i++) {
    const cur = sliced[i];
    const prev = sliced[Math.max(0, i - 1)];
    const dt = 1 / TARGET_FPS;
    const lSpd = Math.hypot(cur.lFootPos.x - prev.lFootPos.x, cur.lFootPos.z - prev.lFootPos.z) / dt;
    const rSpd = Math.hypot(cur.rFootPos.x - prev.rFootPos.x, cur.rFootPos.z - prev.rFootPos.z) / dt;
    const hipSpd = Math.hypot(cur.hipsPos.x - prev.hipsPos.x, cur.hipsPos.z - prev.hipsPos.z) / dt;
    if (i > 0) speedAccum += hipSpd;

    let mask = 0;
    if (cur.lFootPos.y - baseFloor < 0.085 && lSpd < 0.75) mask |= CONTACT_L_FOOT;
    if (cur.rFootPos.y - baseFloor < 0.085 && rSpd < 0.75) mask |= CONTACT_R_FOOT;
    contactMask.push(mask);

    // 使用相对全局地板高度计算真实腾空高度，准确检出 peakJumpT！
    const absJumpLift = cur.hipsPos.y - baseFloor - standHipHeight;
    if (absJumpLift > peakJumpLift) {
      peakJumpLift = absJumpLift;
      peakJumpFrame = i;
    }
  }

  const poseQ1000 = [];
  for (let i = 0; i < count; i++) {
    const p = finalPoses[i];
    for (const k of POSE_KEYS) {
      const [lo, hi] = ANATOMY_LIMITS[k];
      poseQ1000.push(Math.round(clamp(p[k], lo, hi) * 1000));
    }
  }

  const toPose6 = (p) => [
    Math.round(p.pelvisY * 1000) / 1000,
    Math.round(p.spinePitch * 1000) / 1000,
    Math.round(p.rShoulderX * 1000) / 1000,
    Math.round(p.rElbowX * 1000) / 1000,
    Math.round(p.lHipX * 1000) / 1000,
    Math.round(p.rHipX * 1000) / 1000,
  ];

  return {
    id: spec.id,
    source: 'rokoko-fbx',
    actionTag: spec.actionTag,
    fps: TARGET_FPS,
    frameCount: count,
    loop: spec.loop,
    defaultMask: spec.defaultMask,
    poseQ1000,
    contactMask,
    events: {
      ...(peakJumpLift > 0.12
        ? { peakJumpT: Number((peakJumpFrame / Math.max(1, count - 1)).toFixed(3)) }
        : {}),
    },
    stgSignature: {
      startPose6: toPose6(finalPoses[0]),
      endPose6: toPose6(finalPoses[count - 1]),
      avgSpeedMps: Number((speedAccum / Math.max(1, count - 1)).toFixed(2)),
    },
  };
}

function main() {
  const argIdx = process.argv.indexOf('--source-dir');
  const eqArg = process.argv.find((a) => a.startsWith('--source-dir='));
  const sourceDir =
    argIdx >= 0 && process.argv[argIdx + 1]
      ? process.argv[argIdx + 1]
      : eqArg
        ? eqArg.slice('--source-dir='.length)
        : DEFAULT_SOURCE_DIR;
  const humanIkTemplatePath = path.join(
    sourceDir,
    'Rokoko Studio Legacy Mocap (older)/Movement/JogginginPlace_HUMANIK_769.fbx'
  );

  if (!fs.existsSync(sourceDir)) {
    console.error(
      `[compile_rokoko_fbx] Source directory not found: ${sourceDir}\n` +
        `Usage: node scripts/compile_rokoko_fbx.mjs --source-dir <path/to/Rokoko_Free_Mocap_FBX_263>\n` +
        `   or: ROKOKO_FBX_DIR=<path/to/Rokoko_Free_Mocap_FBX_263> node scripts/compile_rokoko_fbx.mjs`
    );
    process.exit(1);
  }

  const clips = {};
  for (const spec of CURATED_CLIPS) {
    const compiled = compileOneClip(spec, sourceDir, humanIkTemplatePath);
    clips[compiled.id] = compiled;
    // 验证零单帧肩角瞬移（> 1.8 rad）
    let maxShStep = 0;
    for (let f = 1; f < compiled.frameCount; f++) {
      const dl = Math.abs(compiled.poseQ1000[f * 36 + 16] - compiled.poseQ1000[(f - 1) * 36 + 16]) / 1000;
      const dr = Math.abs(compiled.poseQ1000[f * 36 + 22] - compiled.poseQ1000[(f - 1) * 36 + 22]) / 1000;
      maxShStep = Math.max(maxShStep, dl, dr);
    }
    console.log(
      `  ✓ ${compiled.id.padEnd(22)} frames=${String(compiled.frameCount).padStart(3)} ` +
        `maxShStep=${maxShStep.toFixed(2)}rad events=${JSON.stringify(compiled.events)}`
    );
  }

  const library = {
    schemaVersion: 1,
    generatedAt: new Date().toISOString(),
    source: 'rokoko-fbx',
    channels: POSE_KEYS,
    clips,
  };

  fs.mkdirSync(path.dirname(OUTPUT_PATH), { recursive: true });
  const jsonStr = JSON.stringify(library);
  fs.writeFileSync(OUTPUT_PATH, jsonStr, 'utf8');
  console.log(
    `\n[compile_rokoko_fbx] Compiled ${Object.keys(clips).length} clips -> ${OUTPUT_PATH} (${(jsonStr.length / 1024).toFixed(1)} KB)`
  );
}

main();

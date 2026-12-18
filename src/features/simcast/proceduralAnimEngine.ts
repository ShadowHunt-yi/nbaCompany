import * as THREE from 'three';
import {
  sampleDribbleMocapCurve,
  sampleGaitMocapCurve,
  sampleHesiDribbleCurve,
  sampleJumpShotMocapCurve,
  type GaitCycleSample,
} from './basketballMocapCurves';

const scratchFwdGait: GaitCycleSample = {
  lHipX: 0,
  rHipX: 0,
  lKneeX: 0.1,
  rKneeX: 0.1,
  lAnkleX: 0,
  rAnkleX: 0,
  pelvisBobY: 0,
  pelvisShiftX: 0,
  pelvisRoll: 0,
  pelvisYaw: 0,
};

const scratchBackGait: GaitCycleSample = {
  lHipX: 0,
  rHipX: 0,
  lKneeX: 0.1,
  rKneeX: 0.1,
  lAnkleX: 0,
  rAnkleX: 0,
  pelvisBobY: 0,
  pelvisShiftX: 0,
  pelvisRoll: 0,
  pelvisYaw: 0,
};
import type { PlayerMotionPackage } from './motionPackages';
import type { PlayerAppearanceDNA } from './playerAppearanceDNA';
import {
  applyAppearanceToHandles,
  attachHeadAppearanceNodes,
  createCombinatorialAppearanceGeometries,
  disposeCombinatorialAppearanceGeometries,
  type CombinatorialAppearanceGeometries,
  type RigAppearanceHandles,
} from './rigAppearanceBuilder';
import {
  POSE_KEYS,
  createZeroPose,
  resetPose,
  type BasketballAction,
  type RigPose,
} from './rigPoseTypes';
import {
  SHARED_MOCAP_META_BUF,
  SHARED_MOCAP_POSE_BUF,
  blendMocapOntoRigPose,
  resolveMocapClipForAction,
  resolveSignatureShotClipId,
  sampleCompiledMocapClip,
  type MocapSampleMeta,
} from './mocapClipRuntime';
import {
  NBA_ANKLE_DY,
  NBA_ANKLE_GROUND_OFFSET,
  NBA_CALF_LEN,
  NBA_CHEST_DY,
  NBA_CLAVICLE_DY,
  NBA_CLAVICLE_X,
  NBA_FOREARM_MID_DY,
  NBA_FORE_ARM_LEN,
  NBA_HEAD_DY,
  NBA_HEAD_ELLIPSOID,
  NBA_HIP_DY,
  NBA_HIP_X,
  NBA_NECK_DY,
  NBA_PALM_SOCKET_OFFSET,
  NBA_PELVIS_Y,
  NBA_SHOULDER_DX,
  NBA_SHOULDER_DY,
  NBA_SPINE_DY,
  NBA_THIGH_LEN,
  NBA_TOE_DY,
  NBA_TOE_DZ,
  NBA_TOE_GROUND_OFFSET,
  NBA_UPPER_ARM_LEN,
  NBA_WRIST_FROM_FOREARM_DY,
} from './nbaSkeletonSpec';

export { POSE_KEYS, createZeroPose, resetPose, type BasketballAction, type RigPose };

export const RIG_JOINT_COUNT = 30;

/**
 * 程序化 3D 篮球骨骼动画引擎（Procedural Basketball Animation Engine）
 *
 * 借鉴三大业界开源核心算法（纯 TypeScript / Three.js 零外部依赖、零每帧 GC）：
 * 1. 临界阻尼弹簧惯性过渡（Critically-Damped Spring Damper / Inertialization — 参考 Simon Clavet GDC & Daniel Holden Spring-It-On）
 *    让任意动作切换（运球 -> 欧洲步 -> 上篮 -> 落地缓冲）保留角速度惯性与自然弹性，彻底告别机械直线插值。
 * 2. 解析式二骨手臂逆向运动学（Analytic 2-Bone Arm IK — 余弦定理闭合解，10x 快于迭代 FABRIK 且零抖动）
 *    让封盖手掌精准追击 3D 篮球拦截点、抢板双手在空中精准抓实弹筐球、运球手掌实时贴合弹跳球体。
 * 3. 多拍关键帧程序化姿态合成 + 双源实测动捕分层融合（SkillMimic BallPlay-M + Rokoko FBX）
 *    将暴扣/上篮/变向过人/盖帽/抢板拆分为完整运动学曲线，并在动捕库就绪时按上下肢遮罩无损叠加真实人类姿态。
 */

/**
 * 临界阻尼弹簧步进器（精确闭式解 — Daniel Holden / Simon Clavet Inertialization 核心公式）
 * 优点：任意帧率/倍速下绝对数值稳定、永不震荡爆炸、天然保留切换时的惯性动量！
 */
export interface SpringChannel {
  x: number;
  v: number;
}

export function stepCriticalSpring(
  ch: SpringChannel,
  target: number,
  halflife: number,
  dt: number
): number {
  const safeDt = Math.max(0.0001, Math.min(0.05, dt));
  const y = 0.69314718056 / Math.max(0.008, halflife); // ln(2) / halflife
  const j0 = ch.x - target;
  const j1 = ch.v + j0 * y;
  const eydt = Math.exp(-y * safeDt);
  ch.x = eydt * (j0 + j1 * safeDt) + target;
  ch.v = eydt * (ch.v - j1 * y * safeDt);
  return ch.x;
}

/**
 * 全身 23 通道弹簧状态（每名球员仅分配 1 次，运行期零堆分配）
 */
export type RigSpringState = Record<keyof RigPose, SpringChannel>;

export function createRigSpringState(): RigSpringState {
  const base = createZeroPose();
  const state = {} as RigSpringState;
  for (const k of POSE_KEYS) {
    state[k] = { x: base[k], v: 0 };
  }
  return state;
}

export function snapRigSpringState(state: RigSpringState, pose: RigPose): void {
  for (const k of POSE_KEYS) {
    state[k].x = pose[k];
    state[k].v = 0;
  }
}

export function stepRigSprings(
  state: RigSpringState,
  target: RigPose,
  outPose: RigPose,
  halflife: number,
  dt: number
): void {
  for (const k of POSE_KEYS) {
    // 分通道弹簧半衰期：手腕/前臂旋腕/手指 0.30×（瞬发拍球、挑篮旋掌与鹅颈压腕！）、双臂/髋旋/前脚掌 0.48×、躯干下肢保留重量惯性！
    const hl =
      k === 'lWristX' ||
      k === 'rWristX' ||
      k === 'lWristZ' ||
      k === 'rWristZ' ||
      k === 'lForearmY' ||
      k === 'rForearmY' ||
      k === 'lFingerCurl' ||
      k === 'rFingerCurl'
        ? halflife * 0.30
        : k === 'lElbowX' ||
            k === 'rElbowX' ||
            k === 'lShoulderX' ||
            k === 'rShoulderX' ||
            k === 'lShoulderZ' ||
            k === 'rShoulderZ' ||
            k === 'lHipY' ||
            k === 'rHipY' ||
            k === 'lAnkleZ' ||
            k === 'rAnkleZ' ||
            k === 'lToeX' ||
            k === 'rToeX'
          ? halflife * 0.48
          : k === 'pelvisY' || k === 'pelvisX'
            ? halflife * 0.72
            : halflife;
    if (k === 'pelvisYaw') {
      // 360° 转身（2π -> 0）结束后按最短弧角平滑收敛，彻底杜绝倒转一圈抽搐！
      let diff = state[k].x - target[k];
      while (diff > Math.PI) {
        state[k].x -= Math.PI * 2;
        diff -= Math.PI * 2;
      }
      while (diff < -Math.PI) {
        state[k].x += Math.PI * 2;
        diff += Math.PI * 2;
      }
    }
    outPose[k] = stepCriticalSpring(state[k], target[k], hl, dt);
  }
}

/**
 * 30 节点精细化解剖篮球骨骼结构（46 通道弹簧驱动）：
 * 骨盆 -> 腰椎 -> 胸椎 -> 颈部 -> 头部(12发型×6胡须×护目镜×发带)
 * 胸椎 -> 左右锁骨 -> 左右肩 -> 左右肘 -> 左右前臂旋腕(ForearmTwist) -> 左右手腕 -> 左右4指弯折(Fingers) + 手掌挂点
 * 骨盆 -> 左右髋(3轴含内外旋) -> 左右膝 -> 左右踝(含侧倾) -> 左右前脚掌(ToePivot) -> 球鞋槽位 + 球体参考锚点！
 */
export interface ArticulatedRig {
  readonly jointCount: number;
  pelvisPivot: THREE.Group;
  spinePivot: THREE.Group;
  chestPivot: THREE.Group;
  neckPivot: THREE.Group;
  headPivot: THREE.Group;
  leftClaviclePivot: THREE.Group;
  rightClaviclePivot: THREE.Group;
  leftShoulderPivot: THREE.Group;
  leftElbowPivot: THREE.Group;
  leftForearmTwistPivot: THREE.Group;
  leftWristPivot: THREE.Group;
  leftFingersPivot: THREE.Group;
  leftHandSocket: THREE.Object3D;
  rightShoulderPivot: THREE.Group;
  rightElbowPivot: THREE.Group;
  rightForearmTwistPivot: THREE.Group;
  rightWristPivot: THREE.Group;
  rightFingersPivot: THREE.Group;
  rightHandSocket: THREE.Object3D;
  leftHipPivot: THREE.Group;
  leftKneePivot: THREE.Group;
  leftAnklePivot: THREE.Group;
  leftToePivot: THREE.Group;
  rightHipPivot: THREE.Group;
  rightKneePivot: THREE.Group;
  rightAnklePivot: THREE.Group;
  rightToePivot: THREE.Group;
  ballAnchorNode: THREE.Object3D;
  torsoSlot: THREE.Group;
  torsoMesh: THREE.Mesh;
  collarMesh: THREE.Mesh;
  hipShortsMesh: THREE.Mesh;
  shortsSlot: THREE.Group;
  headSlot: THREE.Group;
  leftShoeSlot: THREE.Group;
  rightShoeSlot: THREE.Group;
  leftUpperArmSlot: THREE.Group;
  rightUpperArmSlot: THREE.Group;
  leftForearmSlot: THREE.Group;
  rightForearmSlot: THREE.Group;
  leftHandSlot: THREE.Group;
  rightHandSlot: THREE.Group;
  leftThighSlot: THREE.Group;
  rightThighSlot: THREE.Group;
  leftCalfSlot: THREE.Group;
  rightCalfSlot: THREE.Group;
  leftUpperArmMesh: THREE.Mesh;
  leftForeArmMesh: THREE.Mesh;
  leftHandMesh: THREE.Mesh;
  rightUpperArmMesh: THREE.Mesh;
  rightForeArmMesh: THREE.Mesh;
  rightHandMesh: THREE.Mesh;
  torsoMat: THREE.MeshStandardMaterial;
  skinMat: THREE.MeshStandardMaterial;
  faceMat: THREE.MeshStandardMaterial;
  headbandMesh: THREE.Mesh;
  appearance: RigAppearanceHandles;
  upperArmLen: number;
  foreArmLen: number;
}

export const UPPER_ARM_LEN = NBA_UPPER_ARM_LEN;
export const FORE_ARM_LEN = NBA_FORE_ARM_LEN;
export const THIGH_LEN = NBA_THIGH_LEN;
export const CALF_LEN = NBA_CALF_LEN;

/**
 * 共享静态几何体缓存（10 名球员复用同一份骨骼网格缓冲，大幅降低 WebGL 显存与构建开销）
 */
export interface SharedRigGeometries {
  thigh: THREE.BufferGeometry;
  kneeCap: THREE.SphereGeometry;
  calf: THREE.BufferGeometry;
  sock: THREE.CylinderGeometry;
  shoe: THREE.BoxGeometry;
  sole: THREE.BoxGeometry;
  hipShorts: THREE.CylinderGeometry;
  torso: THREE.CylinderGeometry;
  collar: THREE.TorusGeometry;
  neck: THREE.CylinderGeometry;
  head: THREE.SphereGeometry;
  hairCap: THREE.SphereGeometry;
  headband: THREE.TorusGeometry;
  shoulderBall: THREE.SphereGeometry;
  upperArm: THREE.BufferGeometry;
  elbowBall: THREE.SphereGeometry;
  foreArm: THREE.BufferGeometry;
  hand: THREE.BufferGeometry;
  fingers: THREE.BufferGeometry;
  thumb: THREE.BufferGeometry;
  appearanceGeos: CombinatorialAppearanceGeometries;
}

/**
 * 构建带解剖学肌群起伏的平滑旋转体肢体（LatheGeometry），替代僵硬八角柱体并重叠覆盖关节球窝，弯曲零露缝！
 */
function createAnatomicalLimbGeo(
  profile: Array<[number, number]>,
  length: number,
  segments = 12
): THREE.LatheGeometry {
  const pts = profile.map(([t, r]) => new THREE.Vector2(Math.max(0.002, r), (t - 0.5) * length));
  const geo = new THREE.LatheGeometry(pts, segments);
  geo.computeVertexNormals();
  return geo;
}

export function createSharedRigGeometries(): SharedRigGeometries {
  return {
    // 8.1-Head NBA 真实比例股四头肌大腿轮廓（顶部球裤口略蓬松，向下修长收窄衔接膝盖）
    thigh: createAnatomicalLimbGeo(
      [
        [0.0, 0.062],
        [0.16, 0.068],
        [0.44, 0.078],
        [0.74, 0.086],
        [0.92, 0.088],
        [1.0, 0.080],
      ],
      THIGH_LEN + 0.03,
      12
    ),
    kneeCap: new THREE.SphereGeometry(0.058, 10, 10),
    // 8.1-Head 修长腓肠肌小腿轮廓（高位爆发力小腿峰，平滑收细至窄跟腱衔接 NBA 球袜）
    calf: createAnatomicalLimbGeo(
      [
        [0.0, 0.036],
        [0.24, 0.042],
        [0.62, 0.062],
        [0.82, 0.064],
        [1.0, 0.054],
      ],
      0.30,
      12
    ),
    sock: new THREE.CylinderGeometry(0.046, 0.041, 0.16, 10),
    shoe: new THREE.BoxGeometry(0.112, 0.084, 0.265),
    sole: new THREE.BoxGeometry(0.120, 0.025, 0.275),
    hipShorts: new THREE.CylinderGeometry(0.162, 0.196, 0.22, 14),
    torso: new THREE.CylinderGeometry(0.205, 0.156, 0.56, 14),
    collar: new THREE.TorusGeometry(0.112, 0.018, 8, 18),
    neck: new THREE.CylinderGeometry(0.055, 0.062, 0.12, 10),
    head: new THREE.SphereGeometry(NBA_HEAD_ELLIPSOID.ry, 14, 14),
    hairCap: new THREE.SphereGeometry(NBA_HEAD_ELLIPSOID.ry * 1.04, 12, 8, 0, Math.PI * 2, 0, Math.PI * 0.52),
    headband: new THREE.TorusGeometry(0.094, 0.015, 6, 18),
    // 8.1-Head NBA 倒三角肩臂轮廓（饱满三角肌 + 二头/三头肌峰 + 前臂收细至纤长手腕）
    shoulderBall: new THREE.SphereGeometry(0.068, 10, 10),
    upperArm: createAnatomicalLimbGeo(
      [
        [0.0, 0.046],
        [0.25, 0.052],
        [0.58, 0.058],
        [0.84, 0.062],
        [1.0, 0.056],
      ],
      UPPER_ARM_LEN + 0.025,
      12
    ),
    elbowBall: new THREE.SphereGeometry(0.048, 10, 10),
    foreArm: createAnatomicalLimbGeo(
      [
        [0.0, 0.034],
        [0.25, 0.040],
        [0.64, 0.050],
        [0.88, 0.052],
        [1.0, 0.046],
      ],
      FORE_ARM_LEN + 0.025,
      12
    ),
    // 三子网格“宽掌面 + 独立可弯 4 指簇 + 外张大拇指”握球手型（鹅颈拨指与挑篮旋掌清晰可读！）
    hand: new THREE.BoxGeometry(0.084, 0.078, 0.034),
    fingers: new THREE.BoxGeometry(0.080, 0.068, 0.022),
    thumb: new THREE.BoxGeometry(0.028, 0.062, 0.026),
    appearanceGeos: createCombinatorialAppearanceGeometries(),
  };
}

export function disposeSharedRigGeometries(geos: SharedRigGeometries): void {
  geos.thigh.dispose();
  geos.kneeCap.dispose();
  geos.calf.dispose();
  geos.sock.dispose();
  geos.shoe.dispose();
  geos.sole.dispose();
  geos.hipShorts.dispose();
  geos.torso.dispose();
  geos.collar.dispose();
  geos.neck.dispose();
  geos.head.dispose();
  geos.hairCap.dispose();
  geos.headband.dispose();
  geos.shoulderBall.dispose();
  geos.upperArm.dispose();
  geos.elbowBall.dispose();
  geos.foreArm.dispose();
  geos.hand.dispose();
  geos.fingers.dispose();
  geos.thumb.dispose();
  disposeCombinatorialAppearanceGeometries(geos.appearanceGeos);
}

export function buildArticulatedRig(
  geos: SharedRigGeometries,
  teamSide: 'home' | 'away',
  slotIndex: number,
  primaryColor: THREE.Color,
  secondaryColor: THREE.Color,
  skinHex: number
): ArticulatedRig {
  const pelvisPivot = new THREE.Group();
  pelvisPivot.position.set(0, NBA_PELVIS_Y, 0);

  const skinMat = new THREE.MeshStandardMaterial({
    color: skinHex,
    roughness: 0.68,
    metalness: 0.01,
    envMapIntensity: 0.34,
  });
  const faceMat = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    roughness: 0.66,
    metalness: 0.01,
    envMapIntensity: 0.3,
  });
  const shortsMat = new THREE.MeshStandardMaterial({
    color: primaryColor.clone().multiplyScalar(0.58),
    roughness: 0.78,
    metalness: 0.02,
    envMapIntensity: 0.3,
  });
  const sockMat = new THREE.MeshStandardMaterial({ color: 0xf1f5f9, roughness: 0.82, metalness: 0.01 });
  const shoeMat = new THREE.MeshStandardMaterial({
    color: teamSide === 'home' ? secondaryColor : primaryColor,
    roughness: 0.42,
    metalness: 0.16,
  });
  const soleMat = new THREE.MeshStandardMaterial({ color: 0xf8fafc, roughness: 0.62 });
  const sleeveMat = new THREE.MeshStandardMaterial({
    color: teamSide === 'home' ? 0xf8fafc : 0x111827,
    roughness: 0.74,
    metalness: 0.02,
  });
  const tightsMat = new THREE.MeshStandardMaterial({
    color: teamSide === 'home' ? 0xf1f5f9 : 0x0f172a,
    roughness: 0.76,
    metalness: 0.02,
  });
  const headbandMat = new THREE.MeshStandardMaterial({
    color: secondaryColor,
    roughness: 0.76,
    metalness: 0.01,
  });

  // 1. 骨盆球裤槽位（支持 1980s 超短裤 / 2000s 宽大长裤 / 现代修身短裤！）
  const shortsSlot = new THREE.Group();
  shortsSlot.position.y = -0.02;
  const hipShorts = new THREE.Mesh(geos.hipShorts, shortsMat);
  shortsSlot.add(hipShorts);
  pelvisPivot.add(shortsSlot);

  const ballAnchorNode = new THREE.Object3D();
  ballAnchorNode.position.set(0.28, 0.2, 0.36);
  pelvisPivot.add(ballAnchorNode);

  // 2. 四关节双腿（髋 -> 大腿模块槽 -> 膝关节 -> 小腿/球袜模块槽 -> 踝关节 -> 脚掌球鞋槽位）
  const buildLeg = (xOff: number) => {
    const hipPivot = new THREE.Group();
    hipPivot.position.set(xOff, NBA_HIP_DY, 0);

    const thighSlot = new THREE.Group();
    const thigh = new THREE.Mesh(geos.thigh, shortsMat);
    thigh.position.y = -THIGH_LEN * 0.5;
    thighSlot.add(thigh);
    hipPivot.add(thighSlot);

    const kneePivot = new THREE.Group();
    kneePivot.position.set(0, -THIGH_LEN, 0);

    const calfSlot = new THREE.Group();
    const kneeCap = new THREE.Mesh(geos.kneeCap, skinMat);
    const calf = new THREE.Mesh(geos.calf, skinMat);
    calf.position.y = -0.155;

    // 组合式腿部压缩紧身裤（全长 / 七分，降级模式可见）
    const tightsFull = new THREE.Mesh(geos.appearanceGeos.tightsLegFull, tightsMat);
    tightsFull.position.y = -0.19;
    tightsFull.scale.set(0.84, 1.25, 0.84);
    tightsFull.visible = false;
    const tightsThreeQtr = new THREE.Mesh(geos.appearanceGeos.tightsLegThreeQtr, tightsMat);
    tightsThreeQtr.position.y = -0.11;
    tightsThreeQtr.scale.set(0.84, 1.2, 0.84);
    tightsThreeQtr.visible = false;

    const sock = new THREE.Mesh(geos.sock, sockMat);
    sock.position.y = -0.35;
    calfSlot.add(kneeCap, calf, tightsFull, tightsThreeQtr, sock);

    // 独立踝关节（俯仰+侧倾） -> 前脚掌蹬离节点 toePivot -> 球鞋槽位（鞋底原点严格落于 y = 0.000m！）
    const anklePivot = new THREE.Group();
    anklePivot.position.set(0, NBA_ANKLE_DY, 0);

    const toePivot = new THREE.Group();
    toePivot.position.set(0, NBA_TOE_DY, NBA_TOE_DZ);

    const shoeSlot = new THREE.Group();
    shoeSlot.position.set(0, -NBA_TOE_GROUND_OFFSET, -NBA_TOE_DZ);
    const shoe = new THREE.Mesh(geos.shoe, shoeMat);
    shoe.position.set(0, 0.055, 0.048);
    const highCollar = new THREE.Mesh(geos.appearanceGeos.shoeHighCollar, shoeMat);
    highCollar.position.set(0, 0.095, 0.008);
    highCollar.scale.set(0.84, 1, 0.84);
    highCollar.visible = false;
    const sole = new THREE.Mesh(geos.sole, soleMat);
    sole.position.set(0, 0.0125, 0.048);
    shoeSlot.add(shoe, highCollar, sole);

    toePivot.add(shoeSlot);
    anklePivot.add(toePivot);
    kneePivot.add(calfSlot, anklePivot);
    hipPivot.add(kneePivot);
    pelvisPivot.add(hipPivot);
    return {
      hipPivot,
      kneePivot,
      anklePivot,
      toePivot,
      shoeSlot,
      thighSlot,
      calfSlot,
      thigh,
      calf,
      tightsFull,
      tightsThreeQtr,
      highCollar,
    };
  };

  const leftLeg = buildLeg(-NBA_HIP_X);
  const rightLeg = buildLeg(NBA_HIP_X);

  // 3. 分层双段脊柱（腰椎 spinePivot -> 胸椎 chestPivot），实现突破扭腰与投篮转肩解耦！
  const spinePivot = new THREE.Group();
  spinePivot.position.set(0, NBA_SPINE_DY, 0);
  pelvisPivot.add(spinePivot);

  const chestPivot = new THREE.Group();
  chestPivot.position.set(0, NBA_CHEST_DY, 0);
  spinePivot.add(chestPivot);

  const torsoSlot = new THREE.Group();
  const torsoMat = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    metalness: 0.02,
    roughness: 0.78,
    envMapIntensity: 0.34,
    emissive: primaryColor,
    emissiveIntensity: 0.03,
  });
  const torso = new THREE.Mesh(geos.torso, torsoMat);
  torso.position.y = -0.02;
  // CylinderGeometry U=0.25 位于 +X，绕 Y 轴旋转 -π/2 使其精准朝向正面 +Z（胸前队标/号码朝前、背号朝后）
  torso.rotation.y = -Math.PI / 2;
  torsoSlot.add(torso);
  chestPivot.add(torsoSlot);

  const collar = new THREE.Mesh(
    geos.collar,
    new THREE.MeshStandardMaterial({ color: secondaryColor, metalness: 0.55, roughness: 0.3 })
  );
  collar.rotation.x = Math.PI / 2;
  collar.position.y = 0.245;
  chestPivot.add(collar);

  // 4. 独立颈关节 neckPivot -> 头关节 headPivot（精确 8.1-Head 0.088×0.122×0.102 解剖头颅 + 组合发型/胡须！）
  const neckPivot = new THREE.Group();
  neckPivot.position.set(0, NBA_NECK_DY, 0);
  chestPivot.add(neckPivot);

  const headPivot = new THREE.Group();
  headPivot.position.set(0, NBA_HEAD_DY, 0);
  neckPivot.add(headPivot);

  const neck = new THREE.Mesh(geos.neck, skinMat);
  neck.position.y = 0.055;
  neckPivot.add(neck);

  const headSlot = new THREE.Group();
  headSlot.position.set(0, 0, 0);
  const head = new THREE.Mesh(geos.head, skinMat);
  head.position.y = NBA_HEAD_ELLIPSOID.centerY;
  head.scale.set(
    NBA_HEAD_ELLIPSOID.rx / NBA_HEAD_ELLIPSOID.ry,
    1,
    NBA_HEAD_ELLIPSOID.rz / NBA_HEAD_ELLIPSOID.ry
  );
  headSlot.add(head);

  const headbandMesh = new THREE.Mesh(geos.headband, headbandMat);
  headbandMesh.rotation.x = Math.PI / 2;
  headbandMesh.scale.set(1, NBA_HEAD_ELLIPSOID.rz / NBA_HEAD_ELLIPSOID.rx, 1);
  headbandMesh.position.y = NBA_HEAD_ELLIPSOID.centerY + 0.044;
  headbandMesh.visible = slotIndex % 2 === 0;
  headPivot.add(headSlot, headbandMesh);

  // Attach modular hair/beard/goggles directly on headPivot (preserving n.parent === headPivot invariant)
  // and scale each node cleanly onto the real 8.1-head 0.088 × 0.122 × 0.102 head ellipsoid
  const headApp = attachHeadAppearanceNodes(headPivot, geos.appearanceGeos);
  const appScaleX = NBA_HEAD_ELLIPSOID.rx / 0.185;
  const appScaleY = NBA_HEAD_ELLIPSOID.ry / 0.185;
  const appScaleZ = NBA_HEAD_ELLIPSOID.rz / 0.185;
  const appOffsetY = NBA_HEAD_ELLIPSOID.centerY - 0.21 * appScaleY;
  const fitHeadAccessory = (node: THREE.Object3D) => {
    node.scale.set(
      node.scale.x * appScaleX,
      node.scale.y * appScaleY,
      node.scale.z * appScaleZ
    );
    node.position.set(
      node.position.x * appScaleX,
      node.position.y * appScaleY + appOffsetY,
      node.position.z * appScaleZ
    );
  };
  Object.values(headApp.hairNodes).forEach(fitHeadAccessory);
  Object.values(headApp.beardNodes).forEach(fitHeadAccessory);
  fitHeadAccessory(headApp.gogglesGroup);
  // 默认开启短渐变（随后由 applyPlayerAppearanceDNA 实时按球员真貌精准切换）
  headApp.hairNodes['short-fade'].visible = true;

  // 5. 五关节精细双臂（锁骨 -> 肩/上臂模块槽 -> 肘/前臂模块槽 -> 手腕/5指手掌模块槽 + 手掌挂点 socket！）
  const buildArm = (sideSign: -1 | 1, withSleeve: boolean) => {
    const claviclePivot = new THREE.Group();
    claviclePivot.position.set(sideSign * NBA_CLAVICLE_X, NBA_CLAVICLE_DY, 0);
    chestPivot.add(claviclePivot);

    const shoulderPivot = new THREE.Group();
    shoulderPivot.position.set(sideSign * NBA_SHOULDER_DX, NBA_SHOULDER_DY, 0);
    claviclePivot.add(shoulderPivot);

    const upperArmSlot = new THREE.Group();
    const shoulderBall = new THREE.Mesh(geos.shoulderBall, skinMat);
    const upper = new THREE.Mesh(geos.upperArm, skinMat);
    upper.position.y = -UPPER_ARM_LEN * 0.5;
    upperArmSlot.add(shoulderBall, upper);
    shoulderPivot.add(upperArmSlot);

    const elbowPivot = new THREE.Group();
    elbowPivot.position.set(0, -UPPER_ARM_LEN, 0);

    // 独立前臂旋前/旋后关节（Forearm Pronation/Supination Twist，位于前臂中点 y = -0.135m！）
    const forearmTwistPivot = new THREE.Group();
    forearmTwistPivot.position.set(0, NBA_FOREARM_MID_DY, 0);

    const forearmSlot = new THREE.Group();
    const elbowBall = new THREE.Mesh(geos.elbowBall, withSleeve ? sleeveMat : skinMat);
    elbowPivot.add(elbowBall);
    const fore = new THREE.Mesh(geos.foreArm, withSleeve ? sleeveMat : skinMat);
    fore.position.y = 0;
    forearmSlot.add(fore);

    const wristband = new THREE.Mesh(geos.appearanceGeos.wristband, headbandMat);
    wristband.position.y = NBA_WRIST_FROM_FOREARM_DY + 0.045;
    wristband.scale.set(0.76, 1, 0.76);
    wristband.visible = false;

    const wristPivot = new THREE.Group();
    wristPivot.position.set(0, NBA_WRIST_FROM_FOREARM_DY, 0);

    const handSlot = new THREE.Group();
    const hand = new THREE.Mesh(geos.hand, skinMat);
    hand.position.set(0, -0.040, 0.010);

    const thumb = new THREE.Mesh(geos.thumb, skinMat);
    thumb.position.set(-sideSign * 0.048, -0.040, 0.025);
    thumb.rotation.z = sideSign * 0.58;
    thumb.rotation.x = -0.25;
    handSlot.add(hand, thumb);

    // 独立 4 指弯曲节点（位于指节脊 (0, -0.076, +0.002)，投篮鹅颈拨指与欧洲步挑篮张掌 100% 物理联动！）
    const fingersPivot = new THREE.Group();
    fingersPivot.position.set(0, -0.076, 0.002);
    const fallbackFingers = new THREE.Mesh(geos.fingers, skinMat);
    fallbackFingers.position.set(0, -0.036, 0.012);
    fingersPivot.add(fallbackFingers);

    const handSocket = new THREE.Object3D();
    handSocket.position.set(
      NBA_PALM_SOCKET_OFFSET.x,
      NBA_PALM_SOCKET_OFFSET.y,
      NBA_PALM_SOCKET_OFFSET.z
    );

    wristPivot.add(handSlot, fingersPivot, handSocket);
    forearmTwistPivot.add(forearmSlot, wristband, wristPivot);
    elbowPivot.add(forearmTwistPivot);
    shoulderPivot.add(elbowPivot);
    return {
      claviclePivot,
      shoulderPivot,
      elbowPivot,
      forearmTwistPivot,
      wristPivot,
      fingersPivot,
      handSocket,
      upperArmSlot,
      forearmSlot,
      handSlot,
      upper,
      fore,
      hand,
      elbowBall,
      wristband,
    };
  };

  const leftArm = buildArm(-1, slotIndex === 1 || slotIndex === 3);
  const rightArm = buildArm(1, slotIndex === 0 || slotIndex === 2);

  const appearance: RigAppearanceHandles = {
    hairMat: headApp.hairMat,
    beardMat: headApp.beardMat,
    sleeveMat,
    tightsMat,
    headbandMat,
    shoeMat,
    hairNodes: headApp.hairNodes,
    beardNodes: headApp.beardNodes,
    gogglesGroup: headApp.gogglesGroup,
    leftSleeveMeshes: [leftArm.elbowBall, leftArm.fore],
    rightSleeveMeshes: [rightArm.elbowBall, rightArm.fore],
    leftWristband: leftArm.wristband,
    rightWristband: rightArm.wristband,
    leftTightsFull: leftLeg.tightsFull,
    rightTightsFull: rightLeg.tightsFull,
    leftTightsThreeQtr: leftLeg.tightsThreeQtr,
    rightTightsThreeQtr: rightLeg.tightsThreeQtr,
    leftHighCollar: leftLeg.highCollar,
    rightHighCollar: rightLeg.highCollar,
    leftThighMesh: leftLeg.thigh,
    rightThighMesh: rightLeg.thigh,
    leftCalfMesh: leftLeg.calf,
    rightCalfMesh: rightLeg.calf,
  };

  return {
    jointCount: RIG_JOINT_COUNT,
    pelvisPivot,
    spinePivot,
    chestPivot,
    neckPivot,
    headPivot,
    leftClaviclePivot: leftArm.claviclePivot,
    rightClaviclePivot: rightArm.claviclePivot,
    leftShoulderPivot: leftArm.shoulderPivot,
    leftElbowPivot: leftArm.elbowPivot,
    leftForearmTwistPivot: leftArm.forearmTwistPivot,
    leftWristPivot: leftArm.wristPivot,
    leftFingersPivot: leftArm.fingersPivot,
    leftHandSocket: leftArm.handSocket,
    rightShoulderPivot: rightArm.shoulderPivot,
    rightElbowPivot: rightArm.elbowPivot,
    rightForearmTwistPivot: rightArm.forearmTwistPivot,
    rightWristPivot: rightArm.wristPivot,
    rightFingersPivot: rightArm.fingersPivot,
    rightHandSocket: rightArm.handSocket,
    leftHipPivot: leftLeg.hipPivot,
    leftKneePivot: leftLeg.kneePivot,
    leftAnklePivot: leftLeg.anklePivot,
    leftToePivot: leftLeg.toePivot,
    rightHipPivot: rightLeg.hipPivot,
    rightKneePivot: rightLeg.kneePivot,
    rightAnklePivot: rightLeg.anklePivot,
    rightToePivot: rightLeg.toePivot,
    ballAnchorNode,
    torsoSlot,
    torsoMesh: torso,
    collarMesh: collar,
    hipShortsMesh: hipShorts,
    shortsSlot,
    headSlot,
    leftShoeSlot: leftLeg.shoeSlot,
    rightShoeSlot: rightLeg.shoeSlot,
    leftUpperArmSlot: leftArm.upperArmSlot,
    rightUpperArmSlot: rightArm.upperArmSlot,
    leftForearmSlot: leftArm.forearmSlot,
    rightForearmSlot: rightArm.forearmSlot,
    leftHandSlot: leftArm.handSlot,
    rightHandSlot: rightArm.handSlot,
    leftThighSlot: leftLeg.thighSlot,
    rightThighSlot: rightLeg.thighSlot,
    leftCalfSlot: leftLeg.calfSlot,
    rightCalfSlot: rightLeg.calfSlot,
    leftUpperArmMesh: leftArm.upper,
    leftForeArmMesh: leftArm.fore,
    leftHandMesh: leftArm.hand,
    rightUpperArmMesh: rightArm.upper,
    rightForeArmMesh: rightArm.fore,
    rightHandMesh: rightArm.hand,
    torsoMat,
    skinMat,
    faceMat,
    headbandMesh,
    appearance,
    upperArmLen: UPPER_ARM_LEN,
    foreArmLen: FORE_ARM_LEN,
  };
}

/**
 * 将球星真实体型与臂展参数无损注入 17 关节骨骼（零非均匀父级剪切，2-Bone IK 100% 闭式精确！）
 * - `heightScale` 均匀缩放 `bodyGroup`，保证文班亚马 2.24m 与特雷杨 1.85m 一眼立判
 * - `torsoWidth` 精准调节胸廓与肩宽（锡安/奥尼尔/约基奇厚实，杜兰特/文班纤长）
 * - `wingspanScale` 按 `wingspanScale / heightScale` 真实拉长上下臂并同步更新 `rig.upperArmLen/foreArmLen`
 */
export function applyAthleteBuild(
  rig: ArticulatedRig,
  bodyGroup: THREE.Object3D,
  heightScale: number,
  torsoWidth: number,
  wingspanScale: number
): void {
  const safeHeight = THREE.MathUtils.clamp(heightScale, 0.84, 1.24);
  const safeWidth = THREE.MathUtils.clamp(torsoWidth, 0.82, 1.28);
  const extraArmRatio = THREE.MathUtils.clamp(wingspanScale / safeHeight, 0.88, 1.2);

  bodyGroup.scale.setScalar(safeHeight);

  const depthFactor = 0.88 + safeWidth * 0.12;
  rig.torsoSlot.scale.set(safeWidth, 1, depthFactor);
  rig.shortsSlot.scale.set(0.9 + safeWidth * 0.1, 1, 0.92 + safeWidth * 0.08);
  // 反向微补偿头颅与手掌比例（遵循 3D 建模规范：175cm–224cm 极端身高差下防止头手等比畸变！）
  const headAntiDistort = THREE.MathUtils.clamp(1 / (0.68 + safeHeight * 0.32), 0.86, 1.12);
  rig.headPivot.scale.setScalar(headAntiDistort);

  const clavX = NBA_CLAVICLE_X * (0.72 + safeWidth * 0.28);
  rig.leftClaviclePivot.position.x = -clavX;
  rig.rightClaviclePivot.position.x = clavX;

  const shoulderOffset = NBA_SHOULDER_DX * (0.55 + safeWidth * 0.45);
  rig.leftShoulderPivot.position.x = -shoulderOffset;
  rig.rightShoulderPivot.position.x = shoulderOffset;

  const l1 = UPPER_ARM_LEN * extraArmRatio;
  const l2 = FORE_ARM_LEN * extraArmRatio;
  rig.upperArmLen = l1;
  rig.foreArmLen = l2;

  const applyArmLen = (
    upperSlot: THREE.Group,
    upper: THREE.Mesh,
    elbow: THREE.Group,
    forearmTwist: THREE.Group,
    foreSlot: THREE.Group,
    fore: THREE.Mesh,
    wrist: THREE.Group
  ) => {
    upperSlot.scale.set(1, extraArmRatio, 1);
    upper.position.y = -UPPER_ARM_LEN * 0.5;
    elbow.position.y = -l1;
    forearmTwist.position.y = -l2 * 0.5;
    foreSlot.scale.set(1, extraArmRatio, 1);
    fore.position.y = 0;
    wrist.position.y = -l2 * 0.5;
  };

  applyArmLen(
    rig.leftUpperArmSlot,
    rig.leftUpperArmMesh,
    rig.leftElbowPivot,
    rig.leftForearmTwistPivot,
    rig.leftForearmSlot,
    rig.leftForeArmMesh,
    rig.leftWristPivot
  );
  applyArmLen(
    rig.rightUpperArmSlot,
    rig.rightUpperArmMesh,
    rig.rightElbowPivot,
    rig.rightForearmTwistPivot,
    rig.rightForearmSlot,
    rig.rightForeArmMesh,
    rig.rightWristPivot
  );
}

/**
 * 将模块化排列组合球员外观 DNA（12 发型 × 6 胡须 × 7 真实肤色 × 护臂/紧身裤/护目镜/时代球裤 × 6 维体型）一键注入 24 关节模型！
 */
export function applyPlayerAppearanceDNA(
  rig: ArticulatedRig,
  bodyGroup: THREE.Object3D,
  dna: PlayerAppearanceDNA,
  teamSide: 'home' | 'away',
  primaryHex: string
): void {
  applyAthleteBuild(rig, bodyGroup, dna.heightScale, dna.shoulderWidth, dna.wingspanScale);
  rig.torsoSlot.scale.set(dna.shoulderWidth, 1, dna.torsoDepth);
  const armM = dna.armMuscle;
  rig.leftUpperArmSlot.scale.x = armM;
  rig.leftUpperArmSlot.scale.z = armM;
  rig.rightUpperArmSlot.scale.x = armM;
  rig.rightUpperArmSlot.scale.z = armM;
  rig.leftForearmSlot.scale.x = armM;
  rig.leftForearmSlot.scale.z = armM;
  rig.rightForearmSlot.scale.x = armM;
  rig.rightForearmSlot.scale.z = armM;
  applyAppearanceToHandles(
    rig.appearance,
    rig.skinMat,
    rig.headbandMesh,
    rig.shortsSlot,
    dna,
    teamSide,
    primaryHex
  );
}

/**
 * 将平滑后的 36 通道 RigPose 写入 24 节点 Three.js 骨骼层级（含骨盆侧向重心转移 pelvisX！）
 */
export function applyPoseToRig(rig: ArticulatedRig, p: RigPose): void {
  rig.pelvisPivot.position.x = p.pelvisX;
  rig.pelvisPivot.position.y = NBA_PELVIS_Y + p.pelvisY;
  rig.pelvisPivot.rotation.set(p.pelvisPitch, p.pelvisYaw, p.pelvisRoll);

  // 分层腰椎 + 胸椎：45% 弯曲在腰椎、55% 弯曲叠加独立胸椎，姿态更具人类弹性曲线！
  rig.spinePivot.rotation.set(p.spinePitch * 0.55, p.spineYaw * 0.45, p.spineRoll * 0.5);
  rig.chestPivot.rotation.set(
    p.spinePitch * 0.45 + p.chestPitch,
    p.spineYaw * 0.55 + p.chestYaw,
    p.spineRoll * 0.5 + p.chestRoll
  );
  rig.neckPivot.rotation.set(0, p.neckYaw, 0);
  rig.headPivot.rotation.set(p.headPitch, p.headYaw, 0);

  rig.leftClaviclePivot.rotation.set(0, 0, p.lClavicleZ);
  rig.rightClaviclePivot.rotation.set(0, 0, p.rClavicleZ);

  rig.leftShoulderPivot.rotation.set(p.lShoulderX, p.lShoulderY, p.lShoulderZ);
  rig.leftElbowPivot.rotation.set(p.lElbowX, 0, 0);
  rig.leftForearmTwistPivot.rotation.set(0, p.lForearmY, 0);
  rig.leftWristPivot.rotation.set(p.lWristX, 0, p.lWristZ);
  rig.leftFingersPivot.rotation.set(p.lFingerCurl, 0, 0);

  rig.rightShoulderPivot.rotation.set(p.rShoulderX, p.rShoulderY, p.rShoulderZ);
  rig.rightElbowPivot.rotation.set(p.rElbowX, 0, 0);
  rig.rightForearmTwistPivot.rotation.set(0, p.rForearmY, 0);
  rig.rightWristPivot.rotation.set(p.rWristX, 0, p.rWristZ);
  rig.rightFingersPivot.rotation.set(p.rFingerCurl, 0, 0);

  rig.leftHipPivot.rotation.set(p.lHipX, p.lHipY, p.lHipZ);
  rig.leftKneePivot.rotation.set(Math.max(0, p.lKneeX), 0, 0);
  rig.leftAnklePivot.rotation.set(p.lAnkleX, 0, p.lAnkleZ);
  rig.leftToePivot.rotation.set(p.lToeX, 0, 0);

  rig.rightHipPivot.rotation.set(p.rHipX, p.rHipY, p.rHipZ);
  rig.rightKneePivot.rotation.set(Math.max(0, p.rKneeX), 0, 0);
  rig.rightAnklePivot.rotation.set(p.rAnkleX, 0, p.rAnkleZ);
  rig.rightToePivot.rotation.set(p.rToeX, 0, 0);
}

// 预分配 IK 计算临时向量（零每帧 GC！）
const ikShoulderWorld = new THREE.Vector3();
const ikLocalTarget = new THREE.Vector3();
const ikInvQuat = new THREE.Quaternion();
const ikParentScale = new THREE.Vector3();

/**
 * 解析式二骨手臂 IK（Analytic 2-Bone Arm IK — 余弦定理闭合解）
 * 将指定手臂（肩 + 肘）精准伸向 3D 世界坐标 `worldTarget`（如空中的篮球、封盖拦截点、篮筐！）
 * @param blend 0..1 IK 混合权重，允许自然融合 FK 动作与精确目标抓握
 */
export function applyTwoBoneArmIK(
  rig: ArticulatedRig,
  side: 'left' | 'right',
  worldTarget: THREE.Vector3,
  blend: number
): void {
  if (blend <= 0.01) return;
  const shoulderPivot = side === 'left' ? rig.leftShoulderPivot : rig.rightShoulderPivot;
  const elbowPivot = side === 'left' ? rig.leftElbowPivot : rig.rightElbowPivot;

  // 确保父链（锁骨 -> 胸椎 -> 腰椎）世界矩阵是当前帧最新
  const parentRef = side === 'left' ? rig.leftClaviclePivot : rig.rightClaviclePivot;
  parentRef.updateWorldMatrix(true, false);
  shoulderPivot.getWorldPosition(ikShoulderWorld);
  parentRef.getWorldQuaternion(ikInvQuat).invert();
  parentRef.getWorldScale(ikParentScale);

  // 将目标向量转换到脊柱局部空间（默认下垂方向为 -Y，前方为 +Z）
  ikLocalTarget.subVectors(worldTarget, ikShoulderWorld).applyQuaternion(ikInvQuat);
  const scaleAvg = Math.max(0.5, (ikParentScale.x + ikParentScale.y + ikParentScale.z) / 3);
  ikLocalTarget.divideScalar(scaleAvg);

  const l1 = rig.upperArmLen;
  const l2 = rig.foreArmLen + 0.068;
  const maxReach = (l1 + l2) * 0.985;
  const minReach = Math.abs(l1 - l2) + 0.08;
  const dist = THREE.MathUtils.clamp(ikLocalTarget.length(), minReach, maxReach);

  // 余弦定理求肘关节屈曲角与肩部俯仰偏移角
  const cosElbow = THREE.MathUtils.clamp((l1 * l1 + l2 * l2 - dist * dist) / (2 * l1 * l2), -1, 1);
  const interiorElbow = Math.acos(cosElbow);
  const elbowBend = -(Math.PI - interiorElbow); // 负 X 旋转向前屈肘

  const cosShoulderOff = THREE.MathUtils.clamp(
    (l1 * l1 + dist * dist - l2 * l2) / (2 * l1 * dist),
    -1,
    1
  );
  const shoulderOff = Math.acos(cosShoulderOff);

  // 相对 -Y 基准朝向 (x, y, z) 的 Three.js 'XYZ' 欧拉角精确闭式解（含屈肘后 R_z -> R_x 耦合补偿！）
  const basePitchX = -Math.atan2(ikLocalTarget.z, -ikLocalTarget.y); // +Z 前伸为 -PI/2，+Y 高举为 -PI
  const negYBent = Math.max(0.08, dist * Math.cos(shoulderOff));
  const targetShoulderZ = THREE.MathUtils.clamp(
    Math.asin(THREE.MathUtils.clamp(ikLocalTarget.x / negYBent, -0.94, 0.94)),
    -1.25,
    1.25
  );
  const effShoulderOff = Math.atan2(
    dist * Math.sin(shoulderOff),
    Math.max(1e-4, negYBent * Math.cos(targetShoulderZ))
  );
  const targetShoulderX = basePitchX + effShoulderOff;

  const w = THREE.MathUtils.clamp(blend, 0, 1);
  shoulderPivot.rotation.x = THREE.MathUtils.lerp(shoulderPivot.rotation.x, targetShoulderX, w);
  // 2-Bone IK 在肩部 (X, Z) 平面求解，必须同步将动捕残留的 shoulderY 归零，彻底消除 22-36cm 手掌错位！
  shoulderPivot.rotation.y = THREE.MathUtils.lerp(shoulderPivot.rotation.y, 0, w);
  shoulderPivot.rotation.z = THREE.MathUtils.lerp(shoulderPivot.rotation.z, targetShoulderZ, w);
  elbowPivot.rotation.x = THREE.MathUtils.lerp(elbowPivot.rotation.x, elbowBend, w);
}

// 预分配腿部与脚部贴地 IK 临时向量（零每帧 GC！）
const legHipWorld = new THREE.Vector3();
const legLocalTarget = new THREE.Vector3();
const legInvQuat = new THREE.Quaternion();
const legParentScale = new THREE.Vector3();
const footWorldL = new THREE.Vector3();
const footWorldR = new THREE.Vector3();
const toeWorldL = new THREE.Vector3();
const toeWorldR = new THREE.Vector3();

/**
 * 速度锁定步频步进器（Stride-Speed Frequency Locking）：
 * 按球员真实身高与生物力学步幅（strideLen = 1.62 * heightScale）严格推进步态相位，从根源消除快慢跑滑步！
 */
export function computeVelocityLockedStrideStep(
  speed: number,
  heightScale: number,
  dt: number
): number {
  if (speed < 0.08 || dt <= 0) return 0;
  const safeHeight = THREE.MathUtils.clamp(heightScale, 0.84, 1.24);
  const strideLen = 1.62 * safeHeight;
  return (speed / strideLen) * Math.PI * 2 * dt;
}

/**
 * 解析式二骨腿部 IK（Analytic 2-Bone Leg IK — 闭合余弦解，强制膝关节前屈 kneeX >= 0 防反屈）
 */
export function applyTwoBoneLegIK(
  rig: ArticulatedRig,
  side: 'left' | 'right',
  worldTarget: THREE.Vector3,
  blend: number
): void {
  if (blend <= 0.01) return;
  const hipPivot = side === 'left' ? rig.leftHipPivot : rig.rightHipPivot;
  const kneePivot = side === 'left' ? rig.leftKneePivot : rig.rightKneePivot;

  rig.pelvisPivot.updateWorldMatrix(true, false);
  hipPivot.getWorldPosition(legHipWorld);
  rig.pelvisPivot.getWorldQuaternion(legInvQuat).invert();
  rig.pelvisPivot.getWorldScale(legParentScale);

  legLocalTarget.subVectors(worldTarget, legHipWorld).applyQuaternion(legInvQuat);
  const scaleAvg = Math.max(0.5, (legParentScale.x + legParentScale.y + legParentScale.z) / 3);
  legLocalTarget.divideScalar(scaleAvg);

  const l1 = THIGH_LEN;
  const l2 = CALF_LEN + NBA_ANKLE_GROUND_OFFSET;
  const maxReach = (l1 + l2) * 0.99;
  const minReach = Math.abs(l1 - l2) + 0.08;
  const dist = THREE.MathUtils.clamp(legLocalTarget.length(), minReach, maxReach);

  const cosKnee = THREE.MathUtils.clamp((l1 * l1 + l2 * l2 - dist * dist) / (2 * l1 * l2), -1, 1);
  const kneeBend = Math.max(0, Math.PI - Math.acos(cosKnee)); // 正 X 旋转向后屈膝

  const cosHipOff = THREE.MathUtils.clamp(
    (l1 * l1 + dist * dist - l2 * l2) / (2 * l1 * dist),
    -1,
    1
  );
  const hipOff = Math.acos(cosHipOff);

  // Three.js 'XYZ' 欧拉角精确闭式腿部解（含屈膝后 R_z -> R_x 耦合补偿，大幅降低支撑脚锁漂移！）
  const basePitchX = -Math.atan2(legLocalTarget.z, -legLocalTarget.y);
  const negYBent = Math.max(0.10, dist * Math.cos(hipOff));
  const targetHipZ = THREE.MathUtils.clamp(
    Math.asin(THREE.MathUtils.clamp(legLocalTarget.x / negYBent, -0.75, 0.75)),
    -0.85,
    0.85
  );
  const effHipOff = Math.atan2(
    dist * Math.sin(hipOff),
    Math.max(1e-4, negYBent * Math.cos(targetHipZ))
  );
  const targetHipX = basePitchX - effHipOff;

  const w = THREE.MathUtils.clamp(blend, 0, 1);
  hipPivot.rotation.x = THREE.MathUtils.lerp(hipPivot.rotation.x, targetHipX, w);
  hipPivot.rotation.z = THREE.MathUtils.lerp(hipPivot.rotation.z, targetHipZ, w);
  kneePivot.rotation.x = Math.max(0, THREE.MathUtils.lerp(kneePivot.rotation.x, kneeBend, w));
}

/**
 * 接地脚锁贴地校准（Grounded Foot-Contact Lock）：
 * 当球员位于地面（jumpY <= 0.04）时，实时检测左右鞋底真实世界高度，动态补偿骨盆高度，
 * 确保支撑脚鞋底严丝合缝贴合木地板 y=0，彻底杜绝穿地或悬空滑步！
 */
export function enforceGroundedFootContact(
  rig: ArticulatedRig,
  bodyGroup: THREE.Object3D,
  jumpY: number
): void {
  if (jumpY > 0.04) return;
  // 仅刷新骨盆祖先链 + 左右腿子树，跳过脊柱/头雕/双臂的无谓全树矩阵刷新
  rig.pelvisPivot.updateWorldMatrix(true, false);
  rig.leftHipPivot.updateMatrixWorld(true);
  rig.rightHipPivot.updateMatrixWorld(true);
  rig.leftShoeSlot.getWorldPosition(footWorldL);
  rig.rightShoeSlot.getWorldPosition(footWorldR);
  const scaleY = Math.max(0.5, bodyGroup.scale.y);
  let lowestFootY = Math.min(footWorldL.y, footWorldR.y);
  if (Math.abs(rig.leftToePivot.rotation.x) > 0.05 || Math.abs(rig.rightToePivot.rotation.x) > 0.05) {
    rig.leftToePivot.getWorldPosition(toeWorldL);
    rig.rightToePivot.getWorldPosition(toeWorldR);
    const toeSoleOffset = NBA_TOE_GROUND_OFFSET * scaleY;
    lowestFootY = Math.min(lowestFootY, toeWorldL.y - toeSoleOffset, toeWorldR.y - toeSoleOffset);
  }
  // 容忍微小鞋底厚度偏差（0.008m），超出时在局部骨盆空间平滑校正
  const errLocal = (0.004 - lowestFootY) / scaleY;
  if (Math.abs(errLocal) > 0.004) {
    rig.pelvisPivot.position.y += THREE.MathUtils.clamp(errLocal, -0.28, 0.30);
  }
}

export interface ActionEvalInput {
  action: BasketballAction;
  /** 当前动作内部进度 0..1（供暴扣/上篮/盖帽/抢板/投篮多拍关键帧使用） */
  phase: number;
  /** 实时水平跑动速度 (m/s) */
  speed: number;
  /** 连续步态相位 (rad) */
  stridePhase: number;
  /** 连续时间 (sec) */
  nowSec: number;
  /** 统一运球相位 (rad)，确保手掌下压与球触地 100% 锁相！ */
  dribblePhase: number;
  /** 跳跃高度 (m) */
  jumpY: number;
  /** 球员槽位扰动种子 */
  slotIndex: number;
  /** 球员专属 NBA 2K 运球风格 / 投篮包（Base × Upper）/ 身体对抗参数 */
  motionPkg?: PlayerMotionPackage;
  /** 局部坐标系前进/后退速度（+前进，-倒退步 Backpedal，用于三轴方向步态分解！） */
  velLocalFwd?: number;
  /** 局部坐标系侧向滑步速度（+向右，-向左，消除横向移动仍踢正步的僵硬滑冰感！） */
  velLocalLat?: number;
  /** 平滑局部前向加速度（+爆发前倾启动，-急停坐胯减速！） */
  accelLocalFwd?: number;
  /** 平滑局部侧向向心加速度（驱动无球兜出掩护与弧线突破的真实向内压弯 Banking！） */
  accelLocalLat?: number;
  /** 视线追踪篮球的相对水平偏航角（rad，驱动颈椎/头部自然追球注视！） */
  lookYawToBall?: number;
  /** 视线追踪篮球的相对仰角（rad，高抛三分/空接时自然抬头盯球！） */
  lookPitchToBall?: number;
  /** 当前是否处于进攻方（区分无球接球投篮预备架势 vs 防守协防卡线架势！） */
  isOffense?: boolean;
  /** 篮球是否正在空中飞行（传球/投篮弧线 -> 激发无球射手张手接球预备！） */
  isBallInFlight?: boolean;
  /** 可选指定动捕切片 ID（由运动文法或 STG 显式路由） */
  mocapClipId?: string;
  /** 可选 STG 最优切入相位偏置 0..0.25 */
  mocapPhaseOffset?: number;
  /** 可选复用遥测输出（接收当帧命中的动捕切片与 6 边接触图位掩码，零 GC） */
  mocapMetaOut?: MocapSampleMeta;
  /** 可选禁用内部自动动捕混合（供 DYNASTY STUDIO 工作台由外部滑块单次精确控制权重，避免双重叠加） */
  disableInternalMocap?: boolean;
}

/**
 * 零 GC 全身防自穿模解剖安全护栏（Self-Collision & Clearance Guard）：
 * 1. 上臂/前臂防穿胸肋与穿臀：手臂在躯干高度时强制最小外展净空；背后运球伸向身后时外展清出臀胯并限制反向屈肘穿腰；
 * 2. 双腿防交叉穿模：保持髋外展最小间隔，杜绝急停变向/胯下运球左右大腿互穿；
 * 3. 膝关节零反屈 + 肘关节零反折。
 */
export function enforcePoseAntiClipping(pose: RigPose): void {
  // 1. 左/右上臂防内收刺入胸廓与肋骨
  if (pose.lShoulderX > -1.55 && pose.lShoulderX < 0.78) {
    const behindHip = pose.lShoulderX > 0.12;
    const minLeftAbd = behindHip ? -0.36 : -0.18;
    if (pose.lShoulderZ > minLeftAbd) {
      pose.lShoulderZ = minLeftAbd;
    }
    if (behindHip && pose.lElbowX < -0.82) {
      // 背后绕球时手臂在臀后舒展扫弧，禁止肘部大角前弯穿透后腰！
      pose.lElbowX = -0.82;
    }
  }
  if (pose.rShoulderX > -1.55 && pose.rShoulderX < 0.78) {
    const behindHip = pose.rShoulderX > 0.12;
    const minRightAbd = behindHip ? 0.36 : 0.18;
    if (pose.rShoulderZ < minRightAbd) {
      pose.rShoulderZ = minRightAbd;
    }
    if (behindHip && pose.rElbowX < -0.82) {
      pose.rElbowX = -0.82;
    }
  }

  // 2. 双大腿防内收交叉穿模（允许自然微内扣，但严禁左右大腿穿透互交）
  if (pose.lHipZ > -0.05) {
    pose.lHipZ = -0.05;
  }
  if (pose.rHipZ < 0.05) {
    pose.rHipZ = 0.05;
  }

  // 3. 肘/膝解剖边界兜底
  if (pose.lElbowX > 0) pose.lElbowX = 0;
  if (pose.rElbowX > 0) pose.rElbowX = 0;
  if (pose.lKneeX < 0) pose.lKneeX = 0;
  if (pose.rKneeX < 0) pose.rKneeX = 0;
}

const scratchGroundRunLoc = {
  moveBlend: 0,
  spFactor: 0,
  backpedalWeight: 0,
  strafeWeight: 0,
  forwardWeight: 1,
};

function smoothstep01(edge0: number, edge1: number, x: number): number {
  const u = THREE.MathUtils.clamp((x - edge0) / Math.max(1e-5, edge1 - edge0), 0, 1);
  return u * u * (3 - 2 * u);
}

/**
 * Computes the continuous, zero-snap 360° root spin overlay yaw (rad) for `dribble-spin`.
 * - Driven on `bodyGroup.rotation.y` / Hero `root.rotation.y` so `pelvisYaw` stays anatomically
 *   bounded in `[-0.85, +0.85]` for realistic hip-before-shoulder spotting.
 * - C¹ smooth: `0` at `phase=0` and `2π` at `phase=1` (zero slope & `yaw % 2π === 0` on entry/exit).
 */
export function computeDribbleSpinOverlayYaw(action: BasketballAction, phase: number): number {
  if (action !== 'dribble-spin') return 0;
  const safePhase = Number.isFinite(phase) ? THREE.MathUtils.clamp(phase, 0, 1) : 0;
  return smoothstep01(0, 1, safePhase) * Math.PI * 2;
}

/**
 * 42 种篮球专项动作的多拍程序化姿态生成器（融合 NBA ProPLAY 风格方向步态分解、加速度倾体、弧线压弯与追球注视，写入复用对象 `out`，零 GC）
 */
export function evaluateBasketballPose(inp: ActionEvalInput, out: RigPose): void {
  resetPose(out);
  const {
    action,
    phase,
    speed,
    stridePhase,
    nowSec,
    dribblePhase,
    jumpY,
    slotIndex,
    motionPkg,
    velLocalFwd = speed,
    velLocalLat = 0,
    accelLocalFwd = 0,
    accelLocalLat = 0,
    lookYawToBall = 0,
    lookPitchToBall = 0,
    isOffense = true,
    isBallInFlight = false,
  } = inp;
  const t = THREE.MathUtils.clamp(phase, 0, 1);

  // 实时物理惯性二阶修正：加速爆发前倾 / 急停刹车坐胯 / 弧线跑位向内压弯（Centripetal Banking）
  const accelPitch = THREE.MathUtils.clamp(accelLocalFwd * 0.036, -0.16, 0.22);
  const brakeSquat = THREE.MathUtils.clamp(-accelLocalFwd * 0.032, 0, 0.14);
  const curveBankRoll = -THREE.MathUtils.clamp(accelLocalLat * 0.034, -0.22, 0.22); // +X 右拐 -> 负 Z 倾倒向内压弯！

  // 上下半身解耦·三轴方向步态引擎（前冲 / 倒退 Backpedal / 侧向滑步 Shuffle + 双峰膝屈曲 + 骨盆侧向重心转移！）
  const applyGroundRunLegs = (intensity = 1.0, crouch = 0, allowDirectional = true) => {
    const moveBlend = smoothstep01(0.18, 1.25, speed) * intensity;
    const spFactor = Math.min(1, speed / 7.2) * intensity;
    const strideWarp = THREE.MathUtils.clamp(0.28 + spFactor * 0.72, 0.24, 1.0);
    const absFwd = Math.abs(velLocalFwd);
    const absLat = Math.abs(velLocalLat);

    // 判断主导运动方向（消除背跑/侧移时仍机械向前踢正步的僵硬感！）
    const backpedalWeight =
      allowDirectional && velLocalFwd < -0.35
        ? smoothstep01(0.35, 1.6, -velLocalFwd) * smoothstep01(0.6, 1.5, absFwd / Math.max(0.25, absLat))
        : 0;
    const strafeWeight =
      allowDirectional && absLat > 0.45
        ? smoothstep01(0.45, 1.7, absLat) * smoothstep01(0.75, 1.45, absLat / Math.max(0.25, absFwd))
        : 0;
    const forwardWeight = Math.max(0, 1 - Math.max(backpedalWeight, strafeWeight));

    // 1) 前进跑动：真实双峰膝屈曲 + 脚踝跖屈蹬地 + Trendelenburg 骨盆重心转移 + 腰胸反向拧转！
    const gait = sampleGaitMocapCurve(stridePhase, scratchFwdGait);
    // 2) 倒退步（Backpedal）：独立目标缓冲防止覆盖前进步态！
    const backGait = sampleGaitMocapCurve(-stridePhase * 1.15, scratchBackGait);
    // 3) 侧向滑步/碎步（Shuffle / Closeout Chop）：宽站距开合 + 低重心左右重心滑移
    const latSign = velLocalLat >= 0 ? 1 : -1;
    const shuffleWave = Math.sin(stridePhase * 1.3);

    const effCrouch = crouch + brakeSquat;
    const fwdLHipX = gait.lHipX * strideWarp * moveBlend - effCrouch * 0.46;
    const fwdRHipX = gait.rHipX * strideWarp * moveBlend - effCrouch * 0.46;
    const fwdLKnee = Math.max(0.1, gait.lKneeX * strideWarp * moveBlend + effCrouch);
    const fwdRKnee = Math.max(0.1, gait.rKneeX * strideWarp * moveBlend + effCrouch);

    const backLHipX = backGait.lHipX * 0.62 * strideWarp * moveBlend - (effCrouch + 0.14) * 0.5;
    const backRHipX = backGait.rHipX * 0.62 * strideWarp * moveBlend - (effCrouch + 0.14) * 0.5;
    const backLKnee = Math.max(0.22, backGait.lKneeX * 0.68 * strideWarp * moveBlend + effCrouch + 0.24);
    const backRKnee = Math.max(0.22, backGait.rKneeX * 0.68 * strideWarp * moveBlend + effCrouch + 0.24);

    const shufLHipX = -0.46 - effCrouch * 0.35 + shuffleWave * 0.16 * moveBlend;
    const shufRHipX = -0.46 - effCrouch * 0.35 - shuffleWave * 0.16 * moveBlend;
    const shufLKnee = 0.86 + effCrouch * 0.5 + Math.abs(shuffleWave) * 0.18 * moveBlend;
    const shufRKnee = 0.86 + effCrouch * 0.5 + Math.abs(shuffleWave) * 0.18 * moveBlend;

    const totalW = Math.max(1e-4, forwardWeight + backpedalWeight + strafeWeight);
    out.lHipX = (fwdLHipX * forwardWeight + backLHipX * backpedalWeight + shufLHipX * strafeWeight) / totalW;
    out.rHipX = (fwdRHipX * forwardWeight + backRHipX * backpedalWeight + shufRHipX * strafeWeight) / totalW;
    out.lKneeX = (fwdLKnee * forwardWeight + backLKnee * backpedalWeight + shufLKnee * strafeWeight) / totalW;
    out.rKneeX = (fwdRKnee * forwardWeight + backRKnee * backpedalWeight + shufRKnee * strafeWeight) / totalW;

    // 侧移开合髋外展（非侧移时保持自然肩宽微外展）
    out.lHipZ = -0.05 - strafeWeight * (0.24 + Math.max(0, shuffleWave) * 0.22 * moveBlend);
    out.rHipZ = 0.05 + strafeWeight * (0.24 + Math.max(0, -shuffleWave) * 0.22 * moveBlend);

    // 脚踝蹬地跖屈
    out.lAnkleX =
      (gait.lAnkleX * forwardWeight + backGait.lAnkleX * 0.6 * backpedalWeight + shuffleWave * 0.22 * strafeWeight) *
      strideWarp *
      moveBlend /
      totalW;
    out.rAnkleX =
      (gait.rAnkleX * forwardWeight + backGait.rAnkleX * 0.6 * backpedalWeight - shuffleWave * 0.22 * strafeWeight) *
      strideWarp *
      moveBlend /
      totalW;

    // 骨盆侧向重心转移（pelvisX）+ 垂直弹动（pelvisY）+ Trendelenburg 侧倾 + 弧线向内压弯（curveBankRoll）！
    out.pelvisX =
      gait.pelvisShiftX * spFactor * forwardWeight +
      shuffleWave * 0.058 * latSign * strafeWeight * moveBlend;
    out.pelvisY =
      -effCrouch * 0.15 -
      strafeWeight * 0.1 * moveBlend -
      backpedalWeight * 0.06 * moveBlend +
      gait.pelvisBobY * spFactor * (forwardWeight + backpedalWeight * 0.6);
    out.pelvisRoll =
      gait.pelvisRoll * spFactor * forwardWeight +
      shuffleWave * 0.06 * strafeWeight * moveBlend +
      curveBankRoll * 0.55 * moveBlend;

    // 躯干前倾（含加速前倾 / 倒退前压防后仰）+ 腰胸反向旋摆（平衡下肢角动量）+ 向内压弯
    out.spinePitch =
      0.08 +
      spFactor * 0.15 * forwardWeight +
      backpedalWeight * 0.22 * moveBlend +
      strafeWeight * 0.22 * moveBlend +
      effCrouch * 0.26 +
      accelPitch * moveBlend;
    out.spineRoll = curveBankRoll * 0.72 * moveBlend;
    out.chestRoll = curveBankRoll * 0.58 * moveBlend;
    out.pelvisYaw = gait.pelvisYaw * spFactor * (forwardWeight - backpedalWeight * 0.55);
    out.spineYaw = -out.pelvisYaw * 0.68;
    out.chestYaw = -out.pelvisYaw * 0.54;

    scratchGroundRunLoc.moveBlend = moveBlend;
    scratchGroundRunLoc.spFactor = spFactor;
    scratchGroundRunLoc.backpedalWeight = backpedalWeight;
    scratchGroundRunLoc.strafeWeight = strafeWeight;
    scratchGroundRunLoc.forwardWeight = forwardWeight;
    return scratchGroundRunLoc;
  };

  // 无球真实篮球预备架势（进攻方：克莱/库里胸前托掌接球投篮预备；防守方：NBA 协防卡线架势！）
  const applyOffBallReadyPose = (weight: number) => {
    if (weight <= 0.01) return;
    const phaseOff = slotIndex * 1.37;
    const bounce = Math.sin(nowSec * 3.1 + phaseOff);
    const microSway = Math.sin(nowSec * 1.65 + phaseOff * 0.7);

    if (isOffense) {
      // 进攻无球：弹性微屈膝、双脚肩宽微弹、双手抬至胸前「接球投篮口袋」随时准备 Catch & Shoot！
      const catchBoost = isBallInFlight ? 1.0 : 0.0;
      out.pelvisX += microSway * 0.026 * weight;
      out.pelvisY += (-0.095 + bounce * 0.018 - catchBoost * 0.04) * weight;
      out.spinePitch += (0.14 + catchBoost * 0.06) * weight;
      out.chestYaw += microSway * 0.08 * weight;
      out.lHipX += (-0.28 - catchBoost * 0.1) * weight;
      out.rHipX += (-0.28 - catchBoost * 0.1) * weight;
      out.lHipZ += -0.15 * weight;
      out.rHipZ += 0.15 * weight;
      out.lKneeX += (0.44 + bounce * 0.05 + catchBoost * 0.16) * weight;
      out.rKneeX += (0.44 - bounce * 0.04 + catchBoost * 0.16) * weight;
      // 接球目标手型（非垂手站军姿！来球飞行时双臂前伸张开要球！）
      out.lShoulderX += (-0.66 - catchBoost * 0.34 + bounce * 0.05) * weight;
      out.rShoulderX += (-0.66 - catchBoost * 0.34 - bounce * 0.04) * weight;
      out.lShoulderZ += (-0.18 - catchBoost * 0.14) * weight;
      out.rShoulderZ += (0.18 + catchBoost * 0.14) * weight;
      out.lElbowX += (-1.34 + catchBoost * 0.42) * weight;
      out.rElbowX += (-1.34 + catchBoost * 0.42) * weight;
      out.lWristX += (-0.34 - catchBoost * 0.18) * weight;
      out.rWristX += (-0.34 - catchBoost * 0.18) * weight;
    } else {
      // 防守无球：低重心协防枪手站姿（Ball-You-Man），一只手前伸干扰传球路线，重心左右弹性待命！
      const handSign = lookYawToBall >= 0 ? 1 : -1;
      const probe = Math.sin(nowSec * 4.4 + phaseOff) * 0.12;
      out.pelvisX += microSway * 0.032 * weight;
      out.pelvisY += (-0.15 + bounce * 0.016) * weight;
      out.spinePitch += 0.24 * weight;
      out.chestYaw += (handSign * 0.18 + microSway * 0.08) * weight;
      out.lHipX += -0.44 * weight;
      out.rHipX += -0.44 * weight;
      out.lHipZ += -0.24 * weight;
      out.rHipZ += 0.24 * weight;
      out.lKneeX += (0.76 + bounce * 0.05) * weight;
      out.rKneeX += (0.76 - bounce * 0.05) * weight;
      out.lShoulderX += (-0.82 + (handSign < 0 ? -0.35 + probe : probe * 0.5)) * weight;
      out.rShoulderX += (-0.82 + (handSign >= 0 ? -0.35 + probe : probe * 0.5)) * weight;
      out.lShoulderZ += -0.58 * weight;
      out.rShoulderZ += 0.58 * weight;
      out.lElbowX += (handSign < 0 ? -0.48 : -0.82) * weight;
      out.rElbowX += (handSign >= 0 ? -0.48 : -0.82) * weight;
    }
  };

  switch (action) {
    case 'idle': {
      applyOffBallReadyPose(1.0);
      break;
    }

    case 'run': {
      // 彻底移除旧版 if(speed > 0.65) 硬跳断层！平滑融合：无球预备架势 <-> 碎步启动 <-> 弧线切入冲刺！
      const loc = applyGroundRunLegs(1.0, 0.06, true);
      const readyW = 1 - loc.moveBlend;
      if (readyW > 0.01) {
        applyOffBallReadyPose(readyW);
      }
      if (loc.moveBlend > 0.01) {
        const s = Math.sin(stridePhase);
        const c = Math.cos(stridePhase);
        const sp = Math.min(1, speed / 7.8);
        const runArmW = loc.moveBlend;
        // 前进摆臂（真实运动员前摆屈肘收紧 -1.42、后摆舒展 -0.58）vs 侧移张臂护线 vs 倒退紧收胸前摆臂
        const fwdLSh = (s * 0.88 * sp - 0.16) * loc.forwardWeight;
        const fwdRSh = (-s * 0.88 * sp - 0.16) * loc.forwardWeight;
        const backLSh = (-s * 0.42 * sp - 0.52) * loc.backpedalWeight;
        const backRSh = (s * 0.42 * sp - 0.52) * loc.backpedalWeight;
        const shufSh = (-0.82 + Math.sin(nowSec * 5.0 + slotIndex) * 0.1) * loc.strafeWeight;

        // 进攻切出球手预抬（接球飞行中边跑边张手要球，宛如克莱/库里兜出掩护瞬间！）
        const preCatchRaise = isOffense && isBallInFlight ? -0.46 : 0;

        out.lShoulderX += (fwdLSh + backLSh + shufSh + preCatchRaise) * runArmW;
        out.rShoulderX += (fwdRSh + backRSh + shufSh + preCatchRaise) * runArmW;
        out.lShoulderZ += (-0.12 - loc.strafeWeight * 0.48 - (isOffense && isBallInFlight ? 0.16 : 0)) * runArmW;
        out.rShoulderZ += (0.12 + loc.strafeWeight * 0.48 + (isOffense && isBallInFlight ? 0.16 : 0)) * runArmW;
        // 左锁骨 x<0（+Z 下沉/-Z 耸肩），右锁骨 x>0（+Z 耸肩/-Z 下沉）→ 同号即左右反向自然摆肩！
        out.lClavicleZ += c * 0.06 * sp * loc.forwardWeight * runArmW;
        out.rClavicleZ += c * 0.06 * sp * loc.forwardWeight * runArmW;

        const fwdLElb = -0.82 - Math.max(0, s) * 0.56 * sp;
        const fwdRElb = -0.82 - Math.max(0, -s) * 0.56 * sp;
        out.lElbowX +=
          ((fwdLElb * loc.forwardWeight - 1.15 * loc.backpedalWeight - 0.68 * loc.strafeWeight) *
            (isOffense && isBallInFlight ? 0.72 : 1)) *
          runArmW;
        out.rElbowX +=
          ((fwdRElb * loc.forwardWeight - 1.15 * loc.backpedalWeight - 0.68 * loc.strafeWeight) *
            (isOffense && isBallInFlight ? 0.72 : 1)) *
          runArmW;
        out.lWristX += (-0.14 - (isOffense && isBallInFlight ? 0.24 : 0)) * runArmW;
        out.rWristX += (-0.14 - (isOffense && isBallInFlight ? 0.24 : 0)) * runArmW;
      }
      break;
    }

    case 'defense-slide': {
      // 真实 NBA 防守滑步 + 扑防碎步（Closeout Chop Steps）+ 侧向重心转移 + 球侧高举干扰手！
      const slideAmp = smoothstep01(0.15, 3.8, speed);
      const slide = Math.sin(stridePhase * 1.32) * slideAmp;
      const chopFreq = brakeSquat > 0.03 ? Math.sin(nowSec * 16 + slotIndex) * 0.12 : 0;
      const handWave = Math.sin(nowSec * 5.2 + slotIndex) * 0.14;
      const latSign = velLocalLat >= 0 ? 1 : -1;
      const ballSideSign = lookYawToBall >= 0 ? 1 : -1;

      out.pelvisX = slide * 0.068 * latSign;
      out.pelvisY = -0.18 - brakeSquat * 0.35 + Math.abs(slide) * 0.032;
      out.pelvisRoll = slide * 0.08 + curveBankRoll * 0.45;
      out.spinePitch = 0.28 + Math.max(0, accelPitch * 0.5);
      out.spineRoll = curveBankRoll * 0.5;
      out.chestYaw = ballSideSign * 0.16 - slide * 0.12;
      out.headPitch = -0.2;
      out.lHipX = -0.52 + (slide + chopFreq) * 0.26;
      out.rHipX = -0.52 - (slide + chopFreq) * 0.26;
      out.lHipZ = -0.28 - Math.max(0, slide) * 0.22;
      out.rHipZ = 0.28 + Math.max(0, -slide) * 0.22;
      out.lKneeX = 0.94 + brakeSquat * 0.8 + Math.abs(slide) * 0.16;
      out.rKneeX = 0.94 + brakeSquat * 0.8 + Math.abs(slide) * 0.16;
      out.lAnkleX = slide * 0.22;
      out.rAnkleX = -slide * 0.22;
      // 非对称活性防手：一只手高举封投篮视线，另一只手下探防突破切球！
      const contestHigh = isBallInFlight ? -0.42 : -0.18;
      // 紧凑曲肘 NBA 实战防守架势（双臂张开角度收敛防 T-Pose 僵直感）
      out.lShoulderX = -0.78 + (ballSideSign < 0 ? contestHigh : 0.14) + handWave;
      out.rShoulderX = -0.78 + (ballSideSign >= 0 ? contestHigh : 0.14) - handWave;
      out.lShoulderZ = -0.44;
      out.rShoulderZ = 0.44;
      out.lElbowX = ballSideSign < 0 ? -0.76 : -0.98;
      out.rElbowX = ballSideSign >= 0 ? -0.76 : -0.98;
      break;
    }

    case 'stumble': {
      // 脚踝终结者受迫失衡姿态：重心骤降、双腿踉跄交叉、双臂张开找平衡！
      const sway = Math.sin(t * Math.PI * 2.5);
      out.pelvisY = -0.19;
      out.pelvisRoll = sway * 0.26;
      out.spinePitch = -0.14;
      out.spineRoll = -sway * 0.22;
      out.spineYaw = sway * 0.42;
      out.lHipX = -0.55 - sway * 0.35;
      out.rHipX = -0.45 + sway * 0.35;
      out.lHipZ = -0.32;
      out.rHipZ = 0.36;
      out.lKneeX = 1.05;
      out.rKneeX = 0.85;
      out.lShoulderX = -1.15;
      out.rShoulderX = -0.75;
      out.lShoulderZ = -1.15;
      out.rShoulderZ = 1.12;
      out.lElbowX = -0.35;
      out.rElbowX = -0.35;
      break;
    }

    case 'screen-set': {
      // 扎马步掩护墙：双脚扎稳、双手护胸前收紧
      out.pelvisY = -0.12;
      out.spinePitch = 0.12;
      out.lHipX = -0.36;
      out.rHipX = -0.36;
      out.lHipZ = -0.22;
      out.rHipZ = 0.22;
      out.lKneeX = 0.68;
      out.rKneeX = 0.68;
      out.lShoulderX = -0.68;
      out.rShoulderX = -0.68;
      out.lShoulderZ = 0.28;
      out.rShoulderZ = -0.28;
      out.lElbowX = -1.55;
      out.rElbowX = -1.55;
      break;
    }

    case 'foul-call': {
      // 犯规认领：右臂笔直高举过顶向裁判示意，左手叉腰/自然下垂
      out.pelvisY = -0.03;
      out.spineRoll = -0.06;
      out.headPitch = -0.12;
      out.rShoulderX = -3.02;
      out.rShoulderZ = 0.08;
      out.rElbowX = -0.08;
      out.lShoulderX = -0.18;
      out.lShoulderZ = -0.24;
      out.lElbowX = -0.65;
      out.lKneeX = 0.16;
      out.rKneeX = 0.16;
      break;
    }

    case 'celebrate': {
      // 命中/暴扣霸气捶胸或双拳怒吼庆祝！
      const pump = Math.sin(nowSec * 15);
      out.pelvisY = Math.max(0, pump * 0.06);
      out.spinePitch = -0.16;
      out.headPitch = -0.24;
      out.lShoulderX = -2.15 + pump * 0.32;
      out.rShoulderX = -2.25 - pump * 0.32;
      out.lShoulderZ = -0.55;
      out.rShoulderZ = 0.55;
      out.lElbowX = -1.05;
      out.rElbowX = -1.05;
      out.lHipZ = -0.16;
      out.rHipZ = 0.16;
      out.lKneeX = 0.22;
      out.rKneeX = 0.22;
      break;
    }

    case 'pass-chest': {
      // 胸前大力击地/直塞传球：重心前压 + 双臂快速前推伸直
      applyGroundRunLegs(0.45, 0.18);
      out.spinePitch = 0.22;
      out.lShoulderX = -1.48;
      out.rShoulderX = -1.48;
      out.lShoulderZ = 0.16;
      out.rShoulderZ = -0.16;
      out.lElbowX = -0.22;
      out.rElbowX = -0.22;
      break;
    }

    case 'pass-lob': {
      // 高吊空接传球：右臂高举弧线甩出 + 抬头看篮筐
      applyGroundRunLegs(0.35, 0.12);
      out.spinePitch = -0.08;
      out.headPitch = -0.32;
      out.rShoulderX = -2.55;
      out.rElbowX = -0.45;
      out.lShoulderX = -0.95;
      out.lElbowX = -0.85;
      break;
    }

    case 'dribble-run': {
      // NBA 实战活态行进运球（欧文/库里生物力学：沉胯压重 + 随拍沉肩 + 活性副手护球探防 + 加速前倾与弧线压弯 + 抬头视野！）
      const dStyle = motionPkg?.dribbleStyle;
      const dCurve = sampleDribbleMocapCurve(dribblePhase);
      const crouch = dStyle ? dStyle.crouchDepth * 1.42 : 0.22;
      const loc = applyGroundRunLegs(0.96, crouch, true);
      const strideS = Math.sin(stridePhase) * loc.spFactor;
      const poundLoad = Math.max(0, dCurve.armDrive); // 0..1 拍球发力下沉峰值！

      // 沉胯 + 球侧微重心移位（彻底消除上身像雕像一样钉死的僵硬感！）
      out.pelvisX += 0.032 + dCurve.armDrive * 0.024;
      out.pelvisY += dCurve.bodyBobY * 1.25;
      out.lKneeX += poundLoad * 0.12;
      out.rKneeX += poundLoad * 0.14;

      // 躯干随拍球与步频呼吸扭转（平滑低频律动，杜绝高频抽搐！）
      out.spinePitch =
        (dStyle?.leanPitch ?? 0.26) +
        Math.min(0.16, speed * 0.018) +
        accelPitch * 0.85 +
        dCurve.armDrive * 0.06;
      out.spineYaw += 0.12 + dCurve.armDrive * 0.08 - strideS * 0.08;
      out.chestYaw += 0.10 + dCurve.armDrive * 0.115 - strideS * 0.06;
      out.chestRoll += -0.05 - dCurve.armDrive * 0.08 + curveBankRoll * 0.45;
      // 抬头保持球场视野（抵消躯干前倾，绝不低头看地板！）
      out.headPitch = -out.spinePitch * 0.62;

      // 运球右臂：外展脱离躯干 + 锁骨随拍沉肩 + 大幅伸肘下压 + 凌厉压腕！
      out.rClavicleZ = -dCurve.armDrive * 0.15;
      out.rShoulderX = -0.84 + dCurve.shoulderPump * 1.15 - strideS * 0.12;
      out.rShoulderZ = 0.36 + poundLoad * 0.06;
      out.rElbowX = -0.96 + dCurve.armDrive * 0.64; // -1.60 屈肘迎球 <-> -0.32 伸肘砸地！
      out.rWristX = dCurve.wristSnap; // -0.52 背屈迎球 <-> +0.76 掌屈发力拍球！

      // 活性护球副手（Off-Hand Guard）：反相位律动护球/探防（右拍下沉时左肩微耸对抗护球）
      const offGuard = dStyle?.offArmGuard ?? 0.56;
      out.lClavicleZ = -dCurve.armDrive * 0.09;
      out.lShoulderX = -0.74 - dCurve.armDrive * 0.22 + strideS * 0.24;
      out.lShoulderZ = -(offGuard + 0.08 * poundLoad);
      out.lElbowX = -1.22 + dCurve.armDrive * 0.22;
      out.lWristX = -0.22 + dCurve.armDrive * 0.18;
      break;
    }

    case 'dribble-sizeup': {
      // 库里/哈登式宽距试探摇摆：真实运动链相位滞后（骨盆领动 → 脊柱滞后 → 胸肩滞后 → 腕指末段发力）+ 松弛副手平衡！
      const dCurve = sampleDribbleMocapCurve(dribblePhase);
      const halfPh = dribblePhase * 0.5;
      const swayHip = Math.cos(halfPh);
      const swaySpine = Math.cos(halfPh - 0.18);
      const swayChest = Math.cos(halfPh - 0.32);
      const swayArm = Math.cos(halfPh - 0.44);
      const rightW = smoothstep01(-0.26, 0.26, swayArm);
      const leftW = 1 - rightW;
      const poundLoad = Math.max(0, dCurve.armDrive);
      out.pelvisX = swayHip * 0.105;
      out.pelvisY = -0.25 + dCurve.bodyBobY * 1.25;
      out.pelvisPitch = 0.12 + poundLoad * 0.04;
      out.pelvisRoll = -swayHip * 0.11;
      out.spinePitch = 0.34 + poundLoad * 0.06;
      out.spineRoll = -swaySpine * 0.13;
      out.spineYaw = -swaySpine * 0.14;
      out.chestRoll = -swayChest * 0.16;
      out.chestYaw = -swayChest * 0.22;
      out.neckYaw = swayChest * 0.18;
      out.headPitch = -0.24;
      out.lHipX = -0.56 - Math.max(0, -swayHip) * 0.16;
      out.rHipX = -0.56 - Math.max(0, swayHip) * 0.16;
      out.lHipZ = -0.40 - Math.max(0, -swayHip) * 0.08;
      out.rHipZ = 0.40 + Math.max(0, swayHip) * 0.08;
      out.lKneeX = 0.98 - swayHip * 0.22 + poundLoad * 0.08;
      out.rKneeX = 0.98 + swayHip * 0.22 + poundLoad * 0.08;
      out.lAnkleX = -0.22 - swayHip * 0.14;
      out.rAnkleX = -0.22 + swayHip * 0.14;
      out.lAnkleZ = -swayHip * 0.18;
      out.rAnkleZ = -swayHip * 0.18;
      out.lClavicleZ = -swayChest * 0.12;
      out.rClavicleZ = -swayChest * 0.12;
      out.lShoulderX = -0.78 + swayArm * 0.28 + leftW * dCurve.shoulderPump;
      out.rShoulderX = -0.78 - swayArm * 0.28 + rightW * dCurve.shoulderPump;
      out.lShoulderZ = -0.34 - rightW * 0.24;
      out.rShoulderZ = 0.34 + leftW * 0.24;
      // 非运球副手自然垂展平衡（不再像木偶僵硬端平）
      out.lElbowX = THREE.MathUtils.lerp(-0.56 + dCurve.armDrive * 0.14, -0.92 + dCurve.armDrive * 0.56, leftW);
      out.rElbowX = THREE.MathUtils.lerp(-0.56 + dCurve.armDrive * 0.14, -0.92 + dCurve.armDrive * 0.56, rightW);
      out.lWristX = THREE.MathUtils.lerp(-0.12, dCurve.wristSnap, leftW);
      out.rWristX = THREE.MathUtils.lerp(-0.12, dCurve.wristSnap, rightW);
      out.lFingerCurl = THREE.MathUtils.lerp(0.16, 0.34, leftW);
      out.rFingerCurl = THREE.MathUtils.lerp(0.16, 0.34, rightW);
      break;
    }

    case 'dribble-behind-back': {
      // 库里/欧文宽距背后运球：宽步深屈髋前倾给臀后留出净空，手臂沿臀外侧顺弧扫出（零穿腰穿臀）+ 运动链延迟！
      const dCurve = sampleDribbleMocapCurve(dribblePhase);
      const halfPh = dribblePhase * 0.5;
      const sideHip = Math.cos(halfPh);
      const sideSpine = Math.cos(halfPh - 0.18);
      const sideChest = Math.cos(halfPh - 0.32);
      const sideArm = Math.cos(halfPh - 0.42);
      const rightW = smoothstep01(-0.28, 0.28, sideArm);
      const leftW = 1 - rightW;
      const poundLoad = Math.max(0, dCurve.armDrive);
      out.pelvisX = sideHip * 0.115;
      out.pelvisY = -0.27 + dCurve.bodyBobY * 1.1;
      out.pelvisPitch = 0.16;
      out.pelvisRoll = -sideHip * 0.13;
      out.spinePitch = 0.44 + poundLoad * 0.06;
      out.chestPitch = 0.08;
      out.spineYaw = sideSpine * 0.16;
      out.chestYaw = sideChest * 0.28;
      out.chestRoll = -sideChest * 0.16;
      out.neckYaw = -sideChest * 0.18;
      out.headYaw = -sideChest * 0.22;
      out.headPitch = -0.32;
      // 宽步幅低重心（与参考图库里宽站姿同构），绝不并腿穿球！
      out.lHipX = -0.62 - Math.max(0, -sideHip) * 0.14;
      out.rHipX = -0.62 - Math.max(0, sideHip) * 0.14;
      out.lHipZ = -0.44 - Math.max(0, -sideHip) * 0.06;
      out.rHipZ = 0.44 + Math.max(0, sideHip) * 0.06;
      out.lKneeX = 1.02 - sideHip * 0.18 + poundLoad * 0.08;
      out.rKneeX = 1.02 + sideHip * 0.18 + poundLoad * 0.08;
      out.lAnkleX = -0.24 - sideHip * 0.12;
      out.rAnkleX = -0.24 + sideHip * 0.12;
      out.lAnkleZ = -sideHip * 0.20;
      out.rAnkleZ = -sideHip * 0.20;
      out.rClavicleZ = THREE.MathUtils.lerp(0.10, -0.14 * dCurve.armDrive, rightW);
      out.lClavicleZ = THREE.MathUtils.lerp(-0.10, 0.14 * dCurve.armDrive, leftW);
      // 运球手后摆绕臀外侧（外展 0.44 + 适度屈肘 -0.66，绝不刺穿腰臀），接应手自然垂于大腿外侧准备接球
      out.rShoulderX = THREE.MathUtils.lerp(-0.56, 0.34 + dCurve.armDrive * 0.18, rightW);
      out.rShoulderZ = THREE.MathUtils.lerp(0.42, 0.48, rightW);
      out.rElbowX = THREE.MathUtils.lerp(-0.48, -0.64 + dCurve.armDrive * 0.32, rightW);
      out.rWristX = THREE.MathUtils.lerp(-0.10, dCurve.wristSnap * 0.85, rightW);
      out.lShoulderX = THREE.MathUtils.lerp(-0.56, 0.34 + dCurve.armDrive * 0.18, leftW);
      out.lShoulderZ = THREE.MathUtils.lerp(-0.42, -0.48, leftW);
      out.lElbowX = THREE.MathUtils.lerp(-0.48, -0.64 + dCurve.armDrive * 0.32, leftW);
      out.lWristX = THREE.MathUtils.lerp(-0.10, dCurve.wristSnap * 0.85, leftW);
      out.lFingerCurl = THREE.MathUtils.lerp(0.14, 0.32, leftW);
      out.rFingerCurl = THREE.MathUtils.lerp(0.14, 0.32, rightW);
      break;
    }

    case 'dribble-in-and-out': {
      // 零错相内外翻腕假变向（In-and-Out）：运动链滞后 + 安全外展下界杜绝右臂穿胸！
      const dCurve = sampleDribbleMocapCurve(dribblePhase);
      const halfPh = dribblePhase * 0.5;
      const fakeHip = Math.cos(halfPh);
      const fakeChest = Math.cos(halfPh - 0.28);
      applyGroundRunLegs(0.86, 0.26, true);
      out.pelvisX += -fakeHip * 0.085;
      out.pelvisY += dCurve.bodyBobY * 1.2;
      out.spinePitch = 0.34 + accelPitch * 0.7;
      out.spineRoll = fakeChest * 0.15;
      out.chestRoll = fakeChest * 0.18;
      out.chestYaw = -fakeChest * 0.22;
      out.neckYaw = fakeChest * 0.18;
      out.headPitch = -0.22;
      out.rClavicleZ = -0.14 * dCurve.armDrive;
      out.rShoulderX = -0.86 + dCurve.shoulderPump;
      out.rShoulderZ = Math.max(0.20, 0.42 - fakeChest * 0.22); // 严格保持右臂外侧净空，绝不刺穿胸廓！
      out.rElbowX = -0.94 + dCurve.armDrive * 0.54;
      out.rWristZ = -fakeChest * 0.52;
      out.rWristX = dCurve.wristSnap;
      out.lShoulderX = -0.68 - dCurve.armDrive * 0.14;
      out.lShoulderZ = -0.56;
      out.lElbowX = -0.62 + dCurve.armDrive * 0.16;
      out.lFingerCurl = 0.16;
      break;
    }

    case 'dribble-stepback-escape': {
      // 哈登/东契奇撤步拉开空间（Step-Back Escape）：前脚重踏刹车 + 后蹬撤步 + 拉球收袋！
      const recoil = Math.sin(Math.min(1, t * 1.4) * Math.PI);
      out.pelvisY = -0.22 + recoil * 0.08;
      out.spinePitch = 0.32 - recoil * 0.42;
      out.chestYaw = -0.28 * recoil;
      out.lHipX = -0.68 + recoil * 0.42;
      out.rHipX = -0.35 - recoil * 0.32;
      out.lKneeX = 1.04 - recoil * 0.35;
      out.rKneeX = 0.82;
      out.lAnkleX = -0.35 * recoil;
      out.rAnkleX = 0.32 * recoil;
      out.rShoulderX = -0.95 - recoil * 0.42;
      out.rElbowX = -1.32;
      out.rWristX = 0.32;
      out.lShoulderX = -0.82 - recoil * 0.35;
      out.lShoulderZ = -0.42;
      out.lElbowX = -1.22;
      break;
    }

    case 'contact-bump-off': {
      // 突破顶防身体对抗（进攻方）：沉肩压低重心、护球侧肩撞击顶开防守人！
      applyGroundRunLegs(0.75, 0.34);
      const impact = Math.sin(Math.min(1, t * 1.3) * Math.PI);
      out.pelvisY = -0.24;
      out.spinePitch = 0.38;
      out.chestRoll = 0.28 * impact;
      out.chestYaw = -0.45 * impact;
      out.lClavicleZ = -0.18 * impact;
      out.lShoulderX = -0.95;
      out.lShoulderZ = -0.68; // 护球前臂格挡顶开对抗！
      out.lElbowX = -1.48;
      out.rShoulderX = -0.88;
      out.rShoulderZ = 0.26;
      out.rElbowX = -1.35;
      out.rWristX = 0.25;
      break;
    }

    case 'contact-bump-def': {
      // 突破顶防身体对抗（防守方受撞）：胸口硬抗后仰微顿 + 沉髋滑步二次追防！
      const hit = Math.sin(Math.min(1, t * 1.35) * Math.PI);
      out.pelvisY = -0.22;
      out.spinePitch = 0.14 - hit * 0.32; // 受撞胸口后仰顿挫！
      out.chestRoll = -0.2 * hit;
      out.chestYaw = 0.26 * hit;
      out.lHipX = -0.56;
      out.rHipX = -0.48;
      out.lHipZ = -0.3;
      out.rHipZ = 0.3;
      out.lKneeX = 0.98;
      out.rKneeX = 0.92;
      out.lShoulderX = -0.92;
      out.rShoulderX = -0.92;
      out.lShoulderZ = -0.88 - hit * 0.25; // 双臂高展防止裁判吹打手犯规！
      out.rShoulderZ = 0.88 + hit * 0.25;
      out.lElbowX = -0.58;
      out.rElbowX = -0.58;
      break;
    }

    case 'contact-screen-hit': {
      // 绕掩护撞墙受阻（Screen Hit Stagger）：撞上掩护墙肩部震退 + 双手拨开绕行挤过！
      const stagger = Math.sin(Math.min(1, t * 1.4) * Math.PI);
      out.pelvisY = -0.2;
      out.spinePitch = -0.18 * stagger;
      out.chestRoll = 0.3 * stagger;
      out.chestYaw = -0.48 * stagger;
      out.headPitch = 0.14 * stagger;
      out.lHipX = -0.48;
      out.rHipX = -0.58;
      out.lKneeX = 0.96;
      out.rKneeX = 1.06;
      out.lShoulderX = -1.18;
      out.rShoulderX = -0.82;
      out.lShoulderZ = -0.75;
      out.rShoulderZ = 0.72;
      out.lElbowX = -0.95;
      out.rElbowX = -1.1;
      break;
    }

    case 'post-backdown': {
      // 低位背身凿击（Post-Up Backdown）：2拍臀部沉肩碾压节奏 + 护球强力拍击 + 观察包夹！
      const bump = Math.sin(dribblePhase * 0.72);
      const thrust = Math.max(0, bump);
      out.pelvisY = -0.24 - thrust * 0.06;
      out.pelvisYaw = Math.PI * 0.82 - thrust * 0.14;
      out.spinePitch = 0.34 + thrust * 0.12;
      out.chestYaw = -0.28 + bump * 0.24;
      out.chestRoll = 0.16 * thrust;
      out.neckYaw = 0.24;
      out.headYaw = 0.42;
      out.lClavicleZ = -0.18 * thrust;
      out.lHipX = -0.64 - thrust * 0.12;
      out.rHipX = -0.52 + thrust * 0.1;
      out.lHipZ = -0.34;
      out.rHipZ = 0.34;
      out.lKneeX = 1.08 + thrust * 0.1;
      out.rKneeX = 0.96;
      out.lAnkleX = -0.16;
      out.rAnkleX = 0.18 * thrust;
      out.lShoulderX = -0.86;
      out.lShoulderZ = -0.78 - thrust * 0.14;
      out.lElbowX = -1.28;
      out.rShoulderX = -0.75 - bump * 0.22;
      out.rElbowX = -1.12 + bump * 0.38;
      out.rWristX = 0.28 - bump * 0.45;
      break;
    }

    case 'post-defend': {
      // 低位顶防（Post Defense）：屈膝扎稳马步 + 同步吸收背身撞击胸口微顿 + 前臂顶腰 + 单手高举封视线！
      const absorb = Math.max(0, Math.sin(dribblePhase * 0.72 - 0.35));
      out.pelvisY = -0.23 - absorb * 0.04;
      out.spinePitch = 0.32 - absorb * 0.18;
      out.chestPitch = -0.14 * absorb;
      out.chestRoll = -0.12 * absorb;
      out.lHipX = -0.58;
      out.rHipX = -0.58 - absorb * 0.1;
      out.lHipZ = -0.32;
      out.rHipZ = 0.32;
      out.lKneeX = 1.04 + absorb * 0.08;
      out.rKneeX = 1.04 + absorb * 0.08;
      out.lAnkleX = -0.14;
      out.rAnkleX = -0.14;
      out.lShoulderX = -1.12;
      out.lShoulderZ = -0.24;
      out.lElbowX = -1.24;
      out.rClavicleZ = 0.14;
      out.rShoulderX = -2.22;
      out.rShoulderZ = 0.24;
      out.rElbowX = -0.34;
      break;
    }

    case 'rim-contact-finish': {
      // 空中身体对抗拉杆强起终结（And-1 Contact Finish）：身体受撞微倾 + 护球臂顶开 + 高抛擦板！
      const ext = Math.sin(Math.min(1, t * 1.15) * Math.PI * 0.5);
      out.spinePitch = -0.18 * ext;
      out.chestRoll = 0.28 * ext;
      out.chestYaw = -0.34 * ext;
      out.rClavicleZ = 0.2 * ext;
      out.rShoulderX = THREE.MathUtils.lerp(-1.25, -2.86, ext);
      out.rShoulderZ = 0.22;
      out.rElbowX = THREE.MathUtils.lerp(-1.5, -0.22, ext);
      out.rWristX = 0.65 * ext;
      out.lShoulderX = -1.12;
      out.lShoulderZ = -0.74;
      out.lElbowX = -1.22;
      out.rHipX = -0.92 * ext;
      out.rKneeX = 1.28 * ext;
      out.lHipX = 0.28 * ext;
      out.lKneeX = 0.42 * ext;
      out.lAnkleX = 0.38 * ext;
      break;
    }

    case 'dribble-crossover': {
      // 库里/欧文宽步幅杀手体前变向：运动链相位滞后 + 宽距低重心 + 外侧踝咬地 + 松弛副手防穿胸！
      const dStyle = motionPkg?.dribbleStyle;
      const dCurve = sampleDribbleMocapCurve(dribblePhase);
      const swayMult = dStyle ? THREE.MathUtils.clamp(dStyle.lateralWidth / 0.36, 0.88, 1.32) : 1.08;
      const crouchBase = (dStyle?.crouchDepth ?? 0.26) + 0.11;
      const halfPh = dribblePhase * 0.5;
      const crossHip = Math.cos(halfPh);
      const crossSpine = Math.cos(halfPh - 0.18);
      const crossChest = Math.cos(halfPh - 0.32);
      const crossArm = Math.cos(halfPh - 0.42);
      const rightW = smoothstep01(-0.26, 0.26, crossArm);
      const leftW = 1 - rightW;
      const poundLoad = Math.max(0, dCurve.armDrive);
      applyGroundRunLegs(0.55, 0.38 + crouchBase * 0.38, true);
      out.pelvisX = crossHip * 0.115 * swayMult;
      out.pelvisY = -crouchBase + dCurve.bodyBobY * 1.25;
      out.pelvisPitch = 0.14;
      out.pelvisRoll = -crossHip * 0.15 * swayMult;
      out.spinePitch = (dStyle?.leanPitch ?? 0.38) + 0.07 + poundLoad * 0.05;
      out.spineRoll = -crossSpine * 0.17 * swayMult;
      out.chestRoll = -crossChest * 0.16 * swayMult;
      out.spineYaw = -crossSpine * 0.19 * swayMult;
      out.chestYaw = -crossChest * 0.22 * swayMult;
      out.neckYaw = crossChest * 0.22;
      out.headPitch = -0.26;
      out.lClavicleZ = -crossChest * 0.14;
      out.rClavicleZ = -crossChest * 0.14;
      out.lHipZ = -0.30;
      out.rHipZ = 0.30;
      out.lKneeX = 1.06 - crossHip * 0.24 + poundLoad * 0.08;
      out.rKneeX = 1.06 + crossHip * 0.24 + poundLoad * 0.08;
      out.lAnkleX = -0.20 + crossHip * 0.22;
      out.rAnkleX = -0.20 - crossHip * 0.22;
      out.lAnkleZ = -crossHip * 0.22;
      out.rAnkleZ = -crossHip * 0.22;
      out.lShoulderX = -0.82 + crossArm * 0.32 + leftW * dCurve.shoulderPump;
      out.rShoulderX = -0.82 - crossArm * 0.32 + rightW * dCurve.shoulderPump;
      // 严守外展净空（杜绝前臂交叉刺穿胸廓），副手自然垂展平衡！
      out.lShoulderZ = -0.42 + leftW * 0.14;
      out.rShoulderZ = 0.42 - rightW * 0.14;
      out.lElbowX = THREE.MathUtils.lerp(-0.54 + dCurve.armDrive * 0.16, -0.92 + dCurve.armDrive * 0.58, leftW);
      out.rElbowX = THREE.MathUtils.lerp(-0.54 + dCurve.armDrive * 0.16, -0.92 + dCurve.armDrive * 0.58, rightW);
      out.lWristX = THREE.MathUtils.lerp(-0.12, dCurve.wristSnap, leftW);
      out.rWristX = THREE.MathUtils.lerp(-0.12, dCurve.wristSnap, rightW);
      out.lFingerCurl = THREE.MathUtils.lerp(0.15, 0.34, leftW);
      out.rFingerCurl = THREE.MathUtils.lerp(0.15, 0.34, rightW);
      break;
    }

    case 'dribble-between-legs': {
      // 库里 ProPLAY 宽距深蹲胯下连续变向：超宽步幅（hipZ ±0.50）+ 深屈髋低背（spinePitch 0.50）腾出胯下球道 + 运动链延迟 + 松弛张指副手！
      const dStyle = motionPkg?.dribbleStyle;
      const dCurve = sampleDribbleMocapCurve(dribblePhase);
      const halfPh = dribblePhase * 0.5;
      const sideHip = Math.cos(halfPh);
      const sideSpine = Math.cos(halfPh - 0.18);
      const sideChest = Math.cos(halfPh - 0.32);
      const sideArm = Math.cos(halfPh - 0.42);
      const rightW = smoothstep01(-0.26, 0.26, sideArm);
      const leftW = 1 - rightW;
      const poundLoad = Math.max(0, dCurve.armDrive);
      out.pelvisX = sideHip * 0.135;
      out.pelvisY = -(dStyle?.crouchDepth ?? 0.26) - 0.08 + dCurve.bodyBobY * 1.15;
      out.pelvisPitch = 0.20;
      out.pelvisRoll = -sideHip * 0.14;
      out.spinePitch = 0.48 + poundLoad * 0.06;
      out.chestPitch = 0.10;
      out.spineYaw = sideSpine * 0.18;
      out.chestYaw = sideChest * 0.22;
      out.chestRoll = -sideChest * 0.16;
      out.neckYaw = -sideChest * 0.18;
      out.headPitch = -0.34;
      // 宽距弓步横跨（feet ~1.15m 间距，球道清晰敞开零穿大腿！）
      out.lHipX = -0.56 - sideHip * 0.46;
      out.rHipX = -0.56 + sideHip * 0.46;
      out.lHipZ = -0.48 - Math.max(0, -sideHip) * 0.06;
      out.rHipZ = 0.48 + Math.max(0, sideHip) * 0.06;
      out.lKneeX = 1.02 + sideHip * 0.22 + poundLoad * 0.08;
      out.rKneeX = 1.02 - sideHip * 0.22 + poundLoad * 0.08;
      out.lAnkleX = -0.24 - sideHip * 0.18;
      out.rAnkleX = -0.24 + sideHip * 0.18;
      out.lAnkleZ = -sideHip * 0.24;
      out.rAnkleZ = -sideHip * 0.24;
      out.lClavicleZ = -sideChest * 0.12;
      out.rClavicleZ = -sideChest * 0.12;
      out.lShoulderX = -0.76 - sideArm * 0.26 + leftW * dCurve.shoulderPump;
      out.rShoulderX = -0.76 + sideArm * 0.26 + rightW * dCurve.shoulderPump;
      // 运球手贴大腿外侧探入胯下，副手如参考图库里般松弛舒展张指平衡
      out.lShoulderZ = THREE.MathUtils.lerp(-0.56, -0.32, leftW);
      out.rShoulderZ = THREE.MathUtils.lerp(0.56, 0.32, rightW);
      out.lElbowX = THREE.MathUtils.lerp(-0.44 + dCurve.armDrive * 0.14, -0.84 + dCurve.armDrive * 0.52, leftW);
      out.rElbowX = THREE.MathUtils.lerp(-0.44 + dCurve.armDrive * 0.14, -0.84 + dCurve.armDrive * 0.52, rightW);
      out.lWristX = THREE.MathUtils.lerp(-0.08, dCurve.wristSnap, leftW);
      out.rWristX = THREE.MathUtils.lerp(-0.08, dCurve.wristSnap, rightW);
      out.lFingerCurl = THREE.MathUtils.lerp(0.12, 0.34, leftW);
      out.rFingerCurl = THREE.MathUtils.lerp(0.12, 0.34, rightW);
      break;
    }

    case 'dribble-hesi': {
      // 欧文/库里级拜佛犹豫步（Hesi Hang-Dribble）：dribblePhase 0..0.38 悬浮抬身抬头看框佯装干拔 -> 0.48 暴沉重心爆发突破！
      const hCurve = sampleHesiDribbleCurve(dribblePhase);
      const fakeRise = hCurve.fakeRise;
      applyGroundRunLegs(0.55 + (1 - fakeRise) * 0.38, 0.34 - fakeRise * 0.22, true);
      out.pelvisX += (1 - fakeRise) * 0.04;
      out.pelvisY = -0.22 + fakeRise * 0.17;
      out.spinePitch = 0.32 - fakeRise * 0.34 + accelPitch * 0.65;
      out.chestPitch = -0.12 * fakeRise;
      out.chestYaw = 0.14 * (1 - fakeRise);
      out.headPitch = -0.34 * fakeRise - 0.12; // 抬头直视篮筐诱骗防守起跳！
      out.rClavicleZ = 0.16 * fakeRise - 0.12 * Math.max(0, hCurve.armDrive);
      out.rShoulderX = -0.92 - fakeRise * 0.88 + Math.max(0, hCurve.armDrive) * 0.34;
      out.rShoulderZ = 0.32 - fakeRise * 0.12;
      out.rElbowX = -1.28 + hCurve.armDrive * 0.62;
      out.rWristX = hCurve.wristSnap; // -0.56 托球假投 -> +0.80 暴力下拍启动！
      // 副手配合靠近球侧做逼真合球假动作，随后猛然横摆加速！
      out.lShoulderX = -0.82 - fakeRise * 0.68;
      out.lShoulderZ = -0.46 + fakeRise * 0.26;
      out.lElbowX = -1.24 - fakeRise * 0.18;
      break;
    }

    case 'dribble-spin': {
      // 360° 转身过人（Spin Move）：
      // 整圈 360° 由 bodyGroup.rotation.y 的 computeDribbleSpinOverlayYaw 平滑驱动（t=0/t=1 零跳变且免疫解剖钳位回弹！），
      // 骨盆与胸腰在解剖安全域 [-0.85, +0.85] 内完成真实的先髋后肩拧转与甩头 Spotting 锁筐！
      const dCurve = sampleDribbleMocapCurve(dribblePhase);
      const spinLead = Math.sin(t * Math.PI); // 0 -> +1 -> 0（入招/出招零跳变）
      const spotWave = Math.sin(t * Math.PI * 2); // 前半程滞后观察，后半程提前甩头锁筐！
      applyGroundRunLegs(0.7, 0.32, false);
      out.pelvisYaw = spinLead * 0.42;
      out.pelvisX = spinLead * 0.055;
      out.spinePitch = 0.28;
      out.spineYaw = spinLead * 0.22;
      out.chestYaw = spinLead * 0.26;
      out.chestRoll = -spinLead * 0.18;
      out.neckYaw = -spotWave * 0.30; // 转身甩头提前锁定篮筐（Spotting）！
      out.headYaw = -spotWave * 0.24;
      out.rShoulderX = -0.92 + dCurve.shoulderPump * 0.5;
      out.rShoulderZ = -0.18;
      out.rElbowX = -1.48 + dCurve.armDrive * 0.32;
      out.rWristX = dCurve.wristSnap * 0.65;
      out.lShoulderX = -0.82;
      out.lShoulderZ = -0.48;
      out.lElbowX = -1.32;
      break;
    }

    case 'shoot-jumper':
    case 'shoot-ft': {
      // Phase 2 真实 NBA 四阶段生物力学蒸馏曲线（Dip 深蹲合球 -> Set Point 举球过顶 -> Apex 拨腕离手 -> Goose-Neck 鹅颈定型）
      // 融合 NBA 2K 招牌投篮包（Base × Upper Release）：库里快推 / 杜兰特头顶高射 / 乔丹滞空二段 / 约基奇金鸡独立！
      const isFt = action === 'shoot-ft';
      const sBase = motionPkg?.shotBase;
      const sUpper = motionPkg?.shotUpper;
      const hitch = isFt ? 0 : (sBase?.twoMotionHitch ?? 0.12);
      const mc = sampleJumpShotMocapCurve(t, hitch);
      const pocketShX = (sUpper?.setShoulderX ?? -1.65) * 0.62;
      const relShX = Math.min(-2.55, (sUpper?.releaseShoulderX ?? -2.72) - 0.14); // 高举脱离头胸轮廓，广播一眼可读！
      const flareZ = Math.max(0.10, sUpper?.elbowFlareZ ?? 0.10);
      const flickScale = (sUpper?.wristFlickX ?? 0.94) / 0.92;

      out.pelvisY = isFt ? mc.pelvisY * 0.72 : mc.pelvisY;
      out.spinePitch = isFt
        ? mc.spinePitch * 0.65
        : mc.spinePitch + (sBase?.bodyLeanBack ?? -0.06) * mc.shoulderLiftNorm;
      out.headPitch = -0.26 * Math.max(0.3, mc.shoulderLiftNorm);
      out.rClavicleZ = 0.20 * mc.shoulderLiftNorm; // 投篮侧锁骨耸肩拔高出手剪影！

      // 右投篮臂：严格沿蒸馏轨道从胸前口袋高举至头顶上方 + 爆发伸肘 + 夸张鹅颈压腕 + 4指拨球定型！
      out.rShoulderX = THREE.MathUtils.lerp(pocketShX, relShX, mc.shoulderLiftNorm);
      out.rShoulderZ = flareZ;
      out.rElbowX = mc.elbowFlex;
      out.rForearmY = 0.14 * mc.shoulderLiftNorm;
      out.rWristX = mc.wristFlex * flickScale;
      out.rFingerCurl = THREE.MathUtils.lerp(-0.24, 0.88, smoothstep01(0.42, 0.68, t));

      // 左护球臂：举球前紧贴球侧，离手瞬间清晰向左侧撤开负空间，单手鹅颈轮廓 100% 锐利！
      out.lShoulderX = THREE.MathUtils.lerp(
        pocketShX * 0.94,
        relShX * 0.72,
        mc.shoulderLiftNorm * (1 - mc.guideHandSpread * 0.35)
      );
      out.lShoulderZ = -0.14 - mc.guideHandSpread * 0.42;
      out.lElbowX = THREE.MathUtils.lerp(mc.elbowFlex * 0.94, -0.78, mc.guideHandSpread);
      out.lWristX = -0.28 * (1 - mc.guideHandSpread);
      out.lFingerCurl = THREE.MathUtils.lerp(0.28, -0.18, mc.guideHandSpread);

      // 下肢动力链（金鸡独立 / Sway & Sweep / 前脚掌蹬离 / 落地屈膝缓冲）
      if (!isFt && sBase?.oneLegFade && t > 0.26 && t < 0.78) {
        const air = Math.sin(((t - 0.26) / 0.52) * Math.PI);
        out.rHipX = -0.92 * air;
        out.rKneeX = 1.24 * air;
        out.lHipX = 0.18 * air;
        out.lKneeX = Math.max(0.18, mc.kneeFlex * 0.35);
      } else {
        const sweep = isFt ? 0 : (sBase?.legSweep ?? 0.24);
        const airLift = t > 0.26 && t < 0.72 ? Math.sin(((t - 0.26) / 0.46) * Math.PI) : 0;
        out.lHipX = (isFt ? mc.hipFlex * 0.75 : mc.hipFlex) - sweep * 0.65 * airLift;
        out.rHipX = (isFt ? mc.hipFlex * 0.75 : mc.hipFlex) - sweep * 0.42 * airLift;
        out.lKneeX = isFt ? mc.kneeFlex * 0.72 : mc.kneeFlex;
        out.rKneeX = isFt ? mc.kneeFlex * 0.72 : mc.kneeFlex;
      }
      out.lAnkleX = isFt ? mc.anklePlantar * 0.5 : mc.anklePlantar;
      out.rAnkleX = isFt ? mc.anklePlantar * 0.5 : mc.anklePlantar;
      const toePush = isFt ? 0.18 * mc.shoulderLiftNorm : 0.42 * smoothstep01(0.18, 0.42, t) * (1 - smoothstep01(0.68, 0.88, t));
      out.lToeX = toePush;
      out.rToeX = toePush;
      break;
    }

    case 'shoot-stepback': {
      // 后撤步急停三分（哈登/东契奇）：后蹬收球 + 适度后倾 + 双脚前扫 + 高位鹅颈拨指
      const sBase = motionPkg?.shotBase;
      const sUpper = motionPkg?.shotUpper;
      const mc = sampleJumpShotMocapCurve(t, sBase?.twoMotionHitch ?? 0.18);
      const air = t > 0.22 && t < 0.80 ? Math.sin(((t - 0.22) / 0.58) * Math.PI) : 0;
      const pocketShX = (sUpper?.setShoulderX ?? -1.62) * 0.64;
      const relShX = Math.min(-2.65, (sUpper?.releaseShoulderX ?? -2.82) - 0.12);

      out.pelvisY = mc.pelvisY;
      out.pelvisPitch = -0.10 * air;
      out.spinePitch = mc.spinePitch + (sBase?.bodyLeanBack ?? -0.16) - air * 0.22;
      out.chestYaw = -0.22 * air;
      out.headPitch = -0.22;
      out.rClavicleZ = 0.22 * mc.shoulderLiftNorm;
      out.rShoulderX = THREE.MathUtils.lerp(pocketShX, relShX, mc.shoulderLiftNorm);
      out.rShoulderZ = Math.max(0.10, sUpper?.elbowFlareZ ?? 0.10);
      out.rElbowX = mc.elbowFlex;
      out.rForearmY = 0.16 * mc.shoulderLiftNorm;
      out.rWristX = mc.wristFlex * 1.06;
      out.rFingerCurl = THREE.MathUtils.lerp(-0.26, 0.94, smoothstep01(0.42, 0.68, t));
      out.lShoulderX = THREE.MathUtils.lerp(
        pocketShX * 0.92,
        relShX * 0.68,
        mc.shoulderLiftNorm * (1 - mc.guideHandSpread * 0.35)
      );
      out.lShoulderZ = -0.16 - mc.guideHandSpread * 0.46;
      out.lElbowX = THREE.MathUtils.lerp(mc.elbowFlex * 0.92, -0.78, mc.guideHandSpread);
      out.lFingerCurl = THREE.MathUtils.lerp(0.28, -0.2, mc.guideHandSpread);
      const sweep = sBase?.legSweep ?? 0.38;
      out.lHipX = mc.hipFlex - (0.48 + sweep * 0.5) * air;
      out.lKneeX = Math.max(0.28, mc.kneeFlex * (1 - air * 0.45));
      out.rHipX = mc.hipFlex + 0.16 * air;
      out.rKneeX = Math.max(0.42, mc.kneeFlex * (1 - air * 0.3));
      out.lAnkleX = mc.anklePlantar;
      out.rAnkleX = mc.anklePlantar;
      out.lToeX = 0.42 * air;
      out.rToeX = 0.36 * air;
      break;
    }

    case 'shoot-fadeaway': {
      // 科比 / 乔丹 / 诺维茨基 4 拍专属翻身后仰跳投（与普通跳投形成广播机位一眼可辨的 46° 后仰香蕉弧剪影！）：
      // Beat 1 (0.00-0.28): 背身倚靠沉胯 + 科比经典左右晃肩假动作 + 回眸窥框
      // Beat 2 (0.28-0.44): 轴心脚强力扭髋 180° 翻身起跳 + 双手撕球举过头顶
      // Beat 3 (0.44-0.84): 空中大幅后仰 46° 反弓 + 金鸡独立抬膝 / 剪刀腿前踢 + 极高鹅颈压腕拨指！
      // Beat 4 (0.84-1.00): 后漂缓冲单脚落地 + 高举随挥定型！
      const sBase = motionPkg?.shotBase;
      const sUpper = motionPkg?.shotUpper;
      const oneLeg = Boolean(sBase?.oneLegFade) || (slotIndex >= 3);
      const relShX = Math.min(-2.82, (sUpper?.releaseShoulderX ?? -2.92) - 0.08);

      if (t < 0.28) {
        // Beat 1: 低位背身扎马步 + 科比左右晃肩假动作（Shoulder Shimmy Fake）
        const u = t / 0.28;
        const shimmy = Math.sin(u * Math.PI * 1.6);
        out.pelvisX = shimmy * 0.075;
        out.pelvisY = -0.25;
        out.pelvisPitch = 0.12;
        out.pelvisRoll = -shimmy * 0.14;
        out.spinePitch = 0.34;
        out.spineYaw = shimmy * 0.28;
        out.chestYaw = shimmy * 0.56;
        out.chestRoll = -shimmy * 0.24;
        out.neckYaw = -shimmy * 0.32;
        out.headYaw = -shimmy * 0.42;
        out.headPitch = -0.14;
        out.lClavicleZ = -shimmy * 0.16;
        out.rClavicleZ = -shimmy * 0.16;
        // 胸前/腰际抱紧护球
        out.rShoulderX = -1.12;
        out.rShoulderZ = 0.18 - shimmy * 0.16;
        out.rElbowX = -1.64;
        out.rForearmY = -0.22;
        out.rWristX = -0.32;
        out.rFingerCurl = 0.44;
        out.lShoulderX = -1.08;
        out.lShoulderZ = -0.34 - shimmy * 0.16;
        out.lElbowX = -1.58;
        out.lForearmY = 0.22;
        out.lWristX = -0.28;
        out.lFingerCurl = 0.44;
        // 宽距背身桩步 + 髋外旋扎稳轴心脚
        out.lHipX = -0.66;
        out.rHipX = -0.62;
        out.lHipY = -0.32;
        out.rHipY = 0.32;
        out.lHipZ = -0.36;
        out.rHipZ = 0.36;
        out.lKneeX = 1.12;
        out.rKneeX = 1.08;
        out.lAnkleX = -0.18;
        out.rAnkleX = -0.18;
        out.lAnkleZ = 0.16;
        out.rAnkleZ = -0.16;
      } else if (t < 0.44) {
        // Beat 2: 轴心脚猛蹬扭髋 + 翻身扯球直冲头顶蓄势！
        const u = (t - 0.28) / 0.16;
        const s = u * u * (3 - 2 * u);
        out.pelvisY = THREE.MathUtils.lerp(-0.24, 0.04, s);
        out.pelvisPitch = THREE.MathUtils.lerp(0.10, -0.22, s);
        out.spinePitch = THREE.MathUtils.lerp(0.30, -0.26, s);
        out.chestPitch = -0.08 * s;
        out.chestYaw = THREE.MathUtils.lerp(0.46, -0.34, s);
        out.spineRoll = -0.12 * s;
        out.headPitch = -0.20;
        out.rClavicleZ = 0.24 * s;
        out.rShoulderX = THREE.MathUtils.lerp(-1.18, -2.55, s);
        out.rShoulderZ = 0.14;
        out.rElbowX = THREE.MathUtils.lerp(-1.66, -1.32, s);
        out.rForearmY = 0.18 * s;
        out.rWristX = -0.58 * s;
        out.rFingerCurl = THREE.MathUtils.lerp(0.42, -0.24, s);
        out.lShoulderX = THREE.MathUtils.lerp(-1.12, -2.28, s);
        out.lShoulderZ = -0.22;
        out.lElbowX = THREE.MathUtils.lerp(-1.58, -1.26, s);
        out.lFingerCurl = 0.22;
        // 轴心脚髋部强力扭转 + 前脚掌爆发蹬离
        out.lHipX = THREE.MathUtils.lerp(-0.62, -0.18, s);
        out.rHipX = THREE.MathUtils.lerp(-0.58, -0.45, s);
        out.lHipY = -0.54 * (1 - s * 0.4);
        out.rHipY = 0.56 * (1 - s * 0.3);
        out.lKneeX = THREE.MathUtils.lerp(1.06, 0.24, s);
        out.rKneeX = THREE.MathUtils.lerp(1.02, 0.72, s);
        out.lAnkleX = 0.42 * s;
        out.rAnkleX = 0.36 * s;
        out.lToeX = 0.54 * s;
        out.rToeX = 0.44 * s;
      } else if (t < 0.84) {
        // Beat 3: 空中 46° 极致后仰反弓 + 极高出手鹅颈拨指 + 招牌金鸡独立/科比剪刀腿前踢！
        const u = (t - 0.44) / 0.40;
        const air = Math.sin(Math.min(1, u * 1.06) * Math.PI * 0.85 + 0.15);
        const rel = smoothstep01(0.18, 0.46, u);
        out.pelvisY = 0.02 * air;
        // 骨盆 + 腰椎 + 胸椎三段叠合形成 ~46° 夸张后仰香蕉弧剪影（每一节均严守人体解剖安全边界！）
        out.pelvisPitch = -0.30 * air;
        out.spinePitch = -0.36 * air;
        out.chestPitch = -0.14 * air;
        out.chestYaw = -0.36 * air;
        out.spineRoll = -0.14 * air;
        out.headPitch = 0.24 * air; // 后仰同时微低头保持视线死锁篮筐！
        out.rClavicleZ = 0.26;
        out.rShoulderX = THREE.MathUtils.lerp(-2.58, relShX, rel);
        out.rShoulderZ = 0.14;
        out.rElbowX = THREE.MathUtils.lerp(-1.26, -0.06, rel);
        out.rForearmY = 0.22;
        out.rWristX = THREE.MathUtils.lerp(-0.62, 1.24, rel);
        out.rFingerCurl = THREE.MathUtils.lerp(-0.26, 0.98, rel); // 4指利落鹅颈下压！

        // 护球左臂迅速撤开打开清晰负空间
        out.lShoulderX = THREE.MathUtils.lerp(-2.22, -1.78, rel);
        out.lShoulderZ = -0.24 - 0.54 * rel;
        out.lElbowX = THREE.MathUtils.lerp(-1.24, -0.78, rel);
        out.lWristX = -0.22;
        out.lFingerCurl = -0.24 * rel;

        if (oneLeg) {
          // 诺维茨基 / 约基奇 / 杜兰特 招牌高抬膝金鸡独立后仰！
          out.rHipX = -1.36 * air;
          out.rHipY = 0.34 * air;
          out.rHipZ = 0.22 * air;
          out.rKneeX = 1.62 * air;
          out.rAnkleX = 0.44 * air;
          out.lHipX = 0.34 * air;
          out.lHipY = -0.18 * air;
          out.lKneeX = 0.16;
          out.lAnkleX = 0.48 * air;
          out.lToeX = 0.48 * air;
        } else {
          // 科比 / 乔丹 招牌前踢平衡剪刀腿后仰（前腿笔直前踢指向篮筐，后腿自然下垂后拖！）
          out.lHipX = -0.96 * air;
          out.lHipY = -0.26 * air;
          out.lHipZ = -0.14 * air;
          out.lKneeX = 0.16;
          out.lAnkleX = 0.38 * air;
          out.lToeX = 0.32 * air;
          out.rHipX = 0.34 * air;
          out.rHipY = 0.20 * air;
          out.rKneeX = 0.62 * air;
          out.rAnkleX = 0.42 * air;
          out.rToeX = 0.40 * air;
        }
      } else {
        // Beat 4: 向后漂移单脚落地缓冲 + 继续保持高位鹅颈手型目送入网！
        const u = (t - 0.84) / 0.16;
        const sq = Math.sin(u * Math.PI);
        out.pelvisY = -0.18 * sq;
        out.pelvisPitch = -0.14 * (1 - u);
        out.spinePitch = -0.16 * (1 - u);
        out.chestYaw = -0.18 * (1 - u);
        out.headPitch = -0.18;
        out.rShoulderX = THREE.MathUtils.lerp(relShX, -2.25, u);
        out.rElbowX = -0.14;
        out.rForearmY = 0.16;
        out.rWristX = 1.12;
        out.rFingerCurl = 0.88;
        out.lShoulderX = -1.15;
        out.lShoulderZ = -0.45;
        out.lElbowX = -0.82;
        out.lHipX = -0.52 * sq;
        out.rHipX = -0.34 * sq;
        out.lKneeX = 0.94 * sq;
        out.rKneeX = 0.72 * sq;
      }
      break;
    }

    case 'shoot-floater':
    case 'shoot-hook': {
      // 抛投 / 天勾（Skyhook）：侧身护球、单臂划出高弧线，抬起同侧膝盖保护核心
      const isHook = action === 'shoot-hook';
      const air = Math.sin(Math.min(1, t * 1.15) * Math.PI);
      out.spineYaw = isHook ? -0.72 : -0.22;
      out.spineRoll = isHook ? -0.18 * air : 0.08 * air;
      out.headPitch = -0.28;
      out.rShoulderX = THREE.MathUtils.lerp(-1.25, -2.85, Math.min(1, t * 1.5));
      out.rShoulderZ = isHook ? 0.45 * air : 0.12;
      out.rElbowX = THREE.MathUtils.lerp(-1.35, -0.18, Math.min(1, t * 1.5));
      out.rForearmY = isHook ? 0.48 * air : 0.65 * air;
      out.rWristX = 0.68 * air;
      out.rFingerCurl = THREE.MathUtils.lerp(-0.25, 0.72, Math.min(1, t * 1.4));
      out.lShoulderX = -0.95;
      out.lShoulderZ = -0.58;
      out.lElbowX = -1.25;
      out.rHipX = -0.98 * air;
      out.rKneeX = 1.32 * air;
      out.lHipX = 0.25 * air;
      out.lKneeX = 0.35 * air;
      break;
    }

    case 'layup-scoop': {
      // 普通直线高速指尖挑篮（Straight Vertical Finger-Roll Layup）：
      // 躯干笔直竖向高跳 + 右臂垂直高伸 + 前臂旋后掌心向上柔和拨指挑篮（与低弧横摆欧洲步形成鲜明对照！）
      if (t < 0.22) {
        const u = t / 0.22;
        out.pelvisY = -0.18 * u;
        out.spinePitch = 0.22 * u;
        out.headPitch = -0.24;
        out.rShoulderX = -1.05;
        out.rShoulderZ = 0.14;
        out.rElbowX = -1.52;
        out.rForearmY = 0.25 * u;
        out.lShoulderX = -1.02;
        out.lShoulderZ = -0.22;
        out.lElbowX = -1.48;
        out.lHipX = -0.68 * u;
        out.rHipX = -0.44 * u;
        out.lKneeX = 1.04 * u;
        out.rKneeX = 0.76 * u;
        out.lToeX = 0.42 * u;
      } else if (t < 0.84) {
        const u = (t - 0.22) / 0.62;
        const ext = Math.sin(Math.min(1, u * 1.15) * Math.PI * 0.5);
        const flick = smoothstep01(0.55, 0.88, u);
        out.pelvisRoll = 0.06 * ext;
        out.spinePitch = 0.06 * (1 - ext);
        out.spineYaw = -0.16 * ext;
        out.headPitch = -0.36;
        out.rClavicleZ = 0.24 * ext;
        // 垂直高举指尖挑篮：前臂旋后掌心朝上 + 指尖轻盈挑出！
        out.rShoulderX = THREE.MathUtils.lerp(-1.25, -3.02, ext);
        out.rShoulderZ = 0.10;
        out.rElbowX = THREE.MathUtils.lerp(-1.38, -0.08, ext);
        out.rForearmY = 0.68 * ext;
        out.rWristX = THREE.MathUtils.lerp(-0.56, 0.42, flick);
        out.rFingerCurl = THREE.MathUtils.lerp(-0.34, 0.56, flick);
        // 左臂顺势微护胸侧
        out.lShoulderX = -0.96;
        out.lShoulderZ = -0.46;
        out.lElbowX = -1.16;
        // 经典「右手上篮笔直提右膝，左蹬地腿伸直脚尖绷紧」
        out.rHipX = -1.24 * ext;
        out.rKneeX = 1.56 * ext;
        out.lHipX = 0.34 * ext;
        out.lKneeX = 0.18 * ext;
        out.lAnkleX = 0.46 * ext;
        out.lToeX = 0.48 * ext;
      } else {
        const u = (t - 0.84) / 0.16;
        const sq = Math.sin(u * Math.PI);
        out.pelvisY = -0.16 * sq;
        out.spinePitch = 0.16 * sq;
        out.lHipX = -0.46 * sq;
        out.rHipX = -0.32 * sq;
        out.lKneeX = 0.88 * sq;
        out.rKneeX = 0.70 * sq;
        out.rShoulderX = THREE.MathUtils.lerp(-2.55, -0.95, u);
        out.rElbowX = -0.42;
        out.lShoulderX = -0.62;
        out.lElbowX = -0.78;
      }
      break;
    }

    case 'layup-eurostep': {
      // 吉诺比利 / 哈登 / 字母哥 4 拍专属蛇形欧洲步（30 节点全开，广播视角 100% 一眼区分普通上篮！）：
      // Beat 1 (0.00-0.34): Step 1 宽距侧向踩刹沉肩假晃（骨盆横移 -0.18m + 髋外旋 -0.54 + 踝侧倾 +0.38 + 低腰抱球护球！）
      // Beat 2 (0.34-0.62): Step 2 暴力反向跨步切入 + 双臂过头彩虹绕球摆臂（从左腰高高划弧越过防守手掌切向右肩！）
      // Beat 3 (0.62-0.88): 低弧横滑 + 远离封盖的宽臂旋后低手挑篮（rShoulderZ=+0.66 外展 + rForearmY=+1.28 掌心全翻！）
      // Beat 4 (0.88-1.00): 侧向顺势缓冲滑出落地
      if (t < 0.34) {
        const u = t / 0.34;
        const plant = Math.sin(Math.min(1, u * 1.12) * Math.PI * 0.5);
        out.pelvisX = -0.18 * plant;
        out.pelvisY = -0.30 * plant;
        out.pelvisRoll = 0.34 * plant;
        out.spinePitch = 0.34 * plant;
        out.spineRoll = 0.36 * plant;
        out.spineYaw = -0.26 * plant;
        out.chestYaw = -0.58 * plant;
        out.chestRoll = 0.24 * plant;
        out.neckYaw = 0.34 * plant; // 眼神锁框与假晃肩部形成反差欺骗！
        out.headPitch = -0.22;
        out.lClavicleZ = 0.18 * plant;
        out.rClavicleZ = 0.16 * plant;
        // 双手抱紧篮球藏在左腰外侧，彻底诱导防守人扑向左侧！
        out.rShoulderX = -0.94;
        out.rShoulderZ = -0.36 * plant;
        out.rElbowX = -1.78;
        out.rForearmY = -0.55 * plant;
        out.rWristX = -0.22;
        out.rFingerCurl = 0.52;
        out.lShoulderX = -0.98;
        out.lShoulderZ = -0.62 * plant;
        out.lElbowX = -1.68;
        out.lForearmY = 0.45 * plant;
        out.lFingerCurl = 0.52;
        // 左腿宽幅外展踩刹（髋外旋 + 脚踝内刃侧倾！），右腿大幅斜拖蓄力蹬返
        out.lHipX = -0.92 * plant;
        out.lHipY = -0.54 * plant;
        out.lHipZ = -0.52 * plant;
        out.lKneeX = 1.32 * plant;
        out.lAnkleX = -0.24 * plant;
        out.lAnkleZ = 0.38 * plant;
        out.lToeX = -0.24 * plant;
        out.rHipX = -0.24 * plant;
        out.rHipY = 0.26 * plant;
        out.rHipZ = 0.42 * plant;
        out.rKneeX = 0.62 * plant;
        out.rAnkleX = 0.28 * plant;
        out.rToeX = 0.44 * plant;
      } else if (t < 0.62) {
        // Step 2: 暴力反向交叉步 + 过头高弧绕球躲避抄截！
        const u = (t - 0.34) / 0.28;
        const s = u * u * (3 - 2 * u);
        const arcHigh = Math.sin(u * Math.PI);
        out.pelvisX = THREE.MathUtils.lerp(-0.18, 0.20, s);
        out.pelvisY = -0.26 + arcHigh * 0.08;
        out.pelvisRoll = THREE.MathUtils.lerp(0.34, -0.36, s);
        out.spinePitch = 0.26 - arcHigh * 0.14;
        out.spineRoll = THREE.MathUtils.lerp(0.36, -0.38, s);
        out.spineYaw = THREE.MathUtils.lerp(-0.26, 0.34, s);
        out.chestYaw = THREE.MathUtils.lerp(-0.58, 0.64, s);
        out.chestRoll = THREE.MathUtils.lerp(0.24, -0.28, s);
        out.neckYaw = THREE.MathUtils.lerp(0.34, -0.36, s);
        out.headPitch = -0.26;
        // 双臂将球高高画彩虹弧从左腰过头抡扫到右侧高点！
        out.rClavicleZ = 0.24 * arcHigh;
        out.lClavicleZ = -0.22 * arcHigh;
        out.rShoulderX = THREE.MathUtils.lerp(-0.96, -2.28, Math.min(1, s * 1.1 + arcHigh * 0.35));
        out.rShoulderZ = THREE.MathUtils.lerp(-0.36, 0.56, s);
        out.rElbowX = THREE.MathUtils.lerp(-1.76, -1.04, s);
        out.rForearmY = THREE.MathUtils.lerp(-0.55, 0.92, s);
        out.rWristX = -0.38 * s;
        out.rFingerCurl = THREE.MathUtils.lerp(0.50, -0.12, s);
        out.lShoulderX = THREE.MathUtils.lerp(-0.98, -2.10, arcHigh);
        out.lShoulderZ = THREE.MathUtils.lerp(-0.62, 0.14, arcHigh) - 0.52 * s;
        out.lElbowX = THREE.MathUtils.lerp(-1.66, -1.14, s);
        out.lFingerCurl = 0.28 * (1 - s);
        // 右腿大幅向右前方跨步踩实（髋外旋 + 脚踝反向侧倾！），左脚尖蹬离拖尾
        out.rHipX = THREE.MathUtils.lerp(-0.24, -0.98, s);
        out.rHipY = 0.58 * s;
        out.rHipZ = 0.54 * s;
        out.rKneeX = THREE.MathUtils.lerp(0.62, 1.36, s);
        out.rAnkleX = -0.22 * s;
        out.rAnkleZ = -0.40 * s;
        out.lHipX = THREE.MathUtils.lerp(-0.92, 0.36, s);
        out.lHipY = -0.36 * (1 - s);
        out.lHipZ = -0.28 * (1 - s);
        out.lKneeX = THREE.MathUtils.lerp(1.32, 0.54, s);
        out.lAnkleX = 0.42 * s;
        out.lToeX = 0.54 * s;
      } else if (t < 0.88) {
        // Step 3: 远离护框中锋的宽幅侧倾低手旋腕挑篮！
        const u = (t - 0.62) / 0.26;
        const ext = Math.sin(Math.min(1, u * 1.15) * Math.PI * 0.5);
        const flick = smoothstep01(0.42, 0.85, u);
        out.pelvisX = 0.15 * ext;
        out.pelvisRoll = -0.30 * ext;
        out.spinePitch = 0.08 * (1 - ext);
        out.spineRoll = -0.32 * ext;
        out.spineYaw = 0.42 * ext;
        out.chestYaw = 0.34 * ext;
        out.headPitch = -0.32;
        out.rClavicleZ = 0.22 * ext;
        // 宽外展右臂 + 完整旋后掌心朝上低手 Scoop 挑篮（rShoulderZ=+0.66, rForearmY=+1.28！）
        out.rShoulderX = THREE.MathUtils.lerp(-1.95, -2.48, ext);
        out.rShoulderZ = 0.66 * ext;
        out.rElbowX = THREE.MathUtils.lerp(-1.05, -0.16, ext);
        out.rForearmY = 1.28 * ext;
        out.rWristX = THREE.MathUtils.lerp(-0.54, 0.52, flick);
        out.rFingerCurl = THREE.MathUtils.lerp(-0.34, 0.44, flick);
        // 左臂大张横挡护球平衡
        out.lShoulderX = -1.16;
        out.lShoulderZ = -0.94 * ext;
        out.lElbowX = -1.12;
        out.lFingerCurl = -0.22;
        // 空中大幅非对称侧劈（左膝高提、右脚外摆平衡）
        out.lHipX = -1.06 * ext;
        out.lHipY = -0.28 * ext;
        out.lHipZ = -0.36 * ext;
        out.lKneeX = 1.42 * ext;
        out.rHipX = 0.38 * ext;
        out.rHipY = 0.30 * ext;
        out.rHipZ = 0.36 * ext;
        out.rKneeX = 0.34 * ext;
        out.rAnkleX = 0.42 * ext;
        out.rToeX = 0.44 * ext;
      } else {
        // Step 4: 顺势侧向缓冲落地
        const u = (t - 0.88) / 0.12;
        const sq = Math.sin(u * Math.PI);
        out.pelvisY = -0.18 * sq;
        out.pelvisRoll = -0.12 * (1 - u);
        out.spinePitch = 0.18 * sq;
        out.lHipX = -0.48 * sq;
        out.rHipX = -0.34 * sq;
        out.lKneeX = 0.92 * sq;
        out.rKneeX = 0.76 * sq;
        out.rShoulderX = THREE.MathUtils.lerp(-2.2, -0.95, u);
        out.rShoulderZ = 0.34 * (1 - u);
        out.rForearmY = 0.6 * (1 - u);
        out.rElbowX = -0.48;
      }
      break;
    }

    case 'layup-reverse': {
      // 欧文/乔丹底线钻篮下反手拉杆反篮（Reverse Layup）：
      // 钻过篮筐下方后躯干大幅反拧后仰，反手满幅旋腕回挑擦板！
      if (t < 0.24) {
        const u = t / 0.24;
        out.pelvisY = -0.22 * u;
        out.spinePitch = 0.30 * u;
        out.spineYaw = 0.24 * u;
        out.rShoulderX = -1.04;
        out.rElbowX = -1.58;
        out.lShoulderX = -1.02;
        out.lElbowX = -1.54;
        out.lHipX = -0.72 * u;
        out.rHipX = -0.52 * u;
        out.lKneeX = 1.10 * u;
        out.rKneeX = 0.86 * u;
      } else if (t < 0.84) {
        const u = (t - 0.24) / 0.60;
        const ext = Math.sin(Math.min(1, u * 1.12) * Math.PI * 0.5);
        const flick = smoothstep01(0.52, 0.86, u);
        out.pelvisPitch = -0.18 * ext;
        out.spinePitch = -0.28 * ext;
        out.spineYaw = 0.78 * ext;
        out.chestYaw = 0.52 * ext;
        out.spineRoll = 0.22 * ext;
        out.headPitch = -0.34;
        out.headYaw = 0.35 * ext;
        out.rClavicleZ = 0.22 * ext;
        out.rShoulderX = THREE.MathUtils.lerp(-1.35, -2.76, ext);
        out.rShoulderZ = 0.44 * ext;
        out.rElbowX = THREE.MathUtils.lerp(-1.42, -0.18, ext);
        out.rForearmY = 1.38 * ext; // 满幅旋后反手回挑！
        out.rWristX = THREE.MathUtils.lerp(-0.48, 0.62, flick);
        out.rFingerCurl = THREE.MathUtils.lerp(-0.32, 0.48, flick);
        out.lShoulderX = -1.14;
        out.lShoulderZ = -0.72;
        out.lElbowX = -1.24;
        out.rHipX = -1.10 * ext;
        out.rKneeX = 1.44 * ext;
        out.lHipX = 0.34 * ext;
        out.lKneeX = 0.32 * ext;
        out.lToeX = 0.42 * ext;
      } else {
        const u = (t - 0.84) / 0.16;
        const sq = Math.sin(u * Math.PI);
        out.pelvisY = -0.16 * sq;
        out.spinePitch = 0.18 * sq;
        out.lHipX = -0.46 * sq;
        out.rHipX = -0.34 * sq;
        out.lKneeX = 0.90 * sq;
        out.rKneeX = 0.72 * sq;
        out.rShoulderX = -1.65 + u * 0.85;
        out.rElbowX = -0.45;
      }
      break;
    }

    case 'dunk-tomahawk':
    case 'dunk-twohand':
    case 'dunk-windmill': {
      // 超级 4 拍 NBA 2K 级扣篮大戏：
      // 0.00-0.22 深度下蹲蹬地蓄力 -> 0.22-0.66 空中后拉/大风车/双持蓄势 -> 0.66-0.88 暴力劈扣下砸挂筐 -> 0.88-1.00 落地重重屈膝缓冲！
      const isTwoHand = action === 'dunk-twohand';
      const isWindmill = action === 'dunk-windmill';

      if (t < 0.22) {
        // 第 1 拍：起跳前极低蓄力深蹲（Anticipation）
        const u = t / 0.22;
        out.pelvisY = -0.26 * u;
        out.spinePitch = 0.38 * u;
        out.headPitch = -0.32 * u;
        out.lHipX = -0.88 * u;
        out.rHipX = -0.88 * u;
        out.lKneeX = 1.38 * u;
        out.rKneeX = 1.38 * u;
        out.rShoulderX = -0.65 * u;
        out.lShoulderX = -0.65 * u;
        out.rElbowX = -1.35 * u;
        out.lElbowX = -1.35 * u;
      } else if (t < 0.66) {
        // 第 2 拍：腾空爆发 & 空中舒展拉弓（Tomahawk 脑后战斧 / Windmill 360 挥臂 / Two-Hand 双手持球后拉）
        const u = (t - 0.22) / 0.44;
        const arc = Math.sin(u * Math.PI * 0.5);
        out.spinePitch = -0.28 * arc; // 胸腔反弓张力爆棚！
        out.headPitch = -0.25;
        if (isTwoHand) {
          // 双手霸王举鼎后拉蓄力
          out.rShoulderX = THREE.MathUtils.lerp(-1.4, -3.28, arc);
          out.lShoulderX = THREE.MathUtils.lerp(-1.4, -3.28, arc);
          out.rShoulderZ = -0.14;
          out.lShoulderZ = 0.14;
          out.rElbowX = THREE.MathUtils.lerp(-1.4, -0.82, arc);
          out.lElbowX = THREE.MathUtils.lerp(-1.4, -0.82, arc);
          // 空中屈膝收小腿（Power Slam 经典悬停）
          out.lHipX = 0.28 * arc;
          out.rHipX = 0.28 * arc;
          out.lKneeX = 1.45 * arc;
          out.rKneeX = 1.45 * arc;
        } else if (isWindmill) {
          // 大风车扣篮：右臂先下探腹前再画 270° 满圆甩至脑后！
          const wheelAngle = THREE.MathUtils.lerp(0.35, -3.35, u);
          out.spineYaw = -0.45 * Math.sin(u * Math.PI);
          out.rShoulderX = wheelAngle;
          out.rShoulderZ = 0.35;
          out.rElbowX = -0.24;
          out.lShoulderX = -1.25;
          out.lShoulderZ = -0.72;
          out.lElbowX = -0.78;
          // 空中潇洒剪刀腿
          out.lHipX = -0.72 * arc;
          out.lKneeX = 1.15 * arc;
          out.rHipX = 0.55 * arc;
          out.rKneeX = 0.92 * arc;
        } else {
          // 乔丹/詹姆斯式单手战斧劈扣：右臂狠狠拉到脑后，左手前指保持平衡，空中大幅分腿！
          out.spineYaw = -0.38 * arc;
          out.rShoulderX = THREE.MathUtils.lerp(-1.6, -3.32, arc);
          out.rShoulderZ = 0.24;
          out.rElbowX = THREE.MathUtils.lerp(-1.3, -0.68, arc);
          out.lShoulderX = -1.32;
          out.lShoulderZ = -0.58;
          out.lElbowX = -0.75;
          out.lHipX = -0.82 * arc;
          out.lKneeX = 0.85 * arc;
          out.rHipX = 0.62 * arc;
          out.rKneeX = 1.05 * arc;
        }
      } else if (t < 0.88) {
        // 第 3 拍：暴力下劈按入篮筐 + 躯干收腹折叠（Rim Slam Impact！）
        const u = (t - 0.66) / 0.22;
        const slam = Math.min(1, u * 1.45);
        out.spinePitch = THREE.MathUtils.lerp(-0.26, 0.34, slam);
        out.spineYaw = THREE.MathUtils.lerp(-0.35, 0.18, slam);
        out.headPitch = 0.1;
        if (isTwoHand) {
          out.rShoulderX = THREE.MathUtils.lerp(-3.28, -2.02, slam);
          out.lShoulderX = THREE.MathUtils.lerp(-3.28, -2.02, slam);
          out.rShoulderZ = -0.12;
          out.lShoulderZ = 0.12;
          out.rElbowX = -0.18;
          out.lElbowX = -0.18;
          out.lHipX = -0.65 * slam;
          out.rHipX = -0.65 * slam;
          out.lKneeX = 1.25;
          out.rKneeX = 1.25;
        } else {
          out.rShoulderX = THREE.MathUtils.lerp(-3.32, -1.92, slam);
          out.rShoulderZ = 0.1;
          out.rElbowX = -0.12;
          out.lShoulderX = -0.85;
          out.lShoulderZ = -0.68;
          out.lElbowX = -0.9;
          out.lHipX = -0.58 * slam;
          out.rHipX = 0.25 * (1 - slam);
          out.lKneeX = 1.05;
          out.rKneeX = 1.18;
        }
      } else {
        // 第 4 拍：重砸落地缓冲深蹲（弹性回弹）
        const u = (t - 0.88) / 0.12;
        const sq = Math.sin(u * Math.PI);
        out.pelvisY = -0.26 * sq;
        out.spinePitch = 0.32 * sq;
        out.lHipX = -0.85 * sq;
        out.rHipX = -0.85 * sq;
        out.lKneeX = 1.38 * sq;
        out.rKneeX = 1.38 * sq;
        out.rShoulderX = -1.2 + u * 0.6;
        out.lShoulderX = -0.9 + u * 0.5;
        out.rElbowX = -0.85;
        out.lElbowX = -0.85;
      }
      break;
    }

    case 'block-load': {
      // 护框起跳前极速蓄力下蹲 + 双臂后摆准备升空大帽！
      const u = Math.min(1, t * 1.4);
      out.pelvisY = -0.24 * u;
      out.spinePitch = 0.34 * u;
      out.headPitch = -0.35;
      out.lHipX = -0.82 * u;
      out.rHipX = -0.82 * u;
      out.lKneeX = 1.28 * u;
      out.rKneeX = 1.28 * u;
      out.lShoulderX = 0.48 * u;
      out.rShoulderX = 0.48 * u;
      out.lElbowX = -0.65 * u;
      out.rElbowX = -0.65 * u;
      break;
    }

    case 'block-swat': {
      // 排球扣杀式遮天大帽：腾空侧身拉长翼展 + 强力扇飞挥臂 + 非盖帽手维持平衡！
      const swatSnap = t > 0.52 ? Math.min(1, (t - 0.52) / 0.28) : 0;
      out.spinePitch = THREE.MathUtils.lerp(-0.18, 0.26, swatSnap);
      out.spineYaw = THREE.MathUtils.lerp(-0.52, 0.38, swatSnap); // 侧肩展臂最大化摸高，随后暴力挥扫！
      out.spineRoll = -0.16;
      out.headPitch = -0.3;
      // 右臂全力垂直升空至最高点，随后劈扫扇飞来球！
      out.rShoulderX = THREE.MathUtils.lerp(-3.12, -1.78, swatSnap);
      out.rShoulderZ = THREE.MathUtils.lerp(0.12, -0.45, swatSnap);
      out.rElbowX = THREE.MathUtils.lerp(-0.1, -0.32, swatSnap);
      // 左臂护体打开
      out.lShoulderX = -1.25;
      out.lShoulderZ = -0.78;
      out.lElbowX = -0.85;
      // 空中微收双腿
      out.lHipX = -0.35;
      out.rHipX = 0.28;
      out.lKneeX = 0.85;
      out.rKneeX = 0.95;
      break;
    }

    case 'block-land': {
      // 盖帽落地缓冲 + 霸气摇手指/攥拳威慑！
      const sq = t < 0.38 ? Math.sin((t / 0.38) * Math.PI) : 0;
      out.pelvisY = -0.22 * sq;
      out.spinePitch = 0.24 * sq - (t >= 0.38 ? 0.1 : 0);
      out.lHipX = -0.72 * sq;
      out.rHipX = -0.72 * sq;
      out.lKneeX = 1.22 * sq + 0.15;
      out.rKneeX = 1.22 * sq + 0.15;
      const wag = Math.sin(nowSec * 22) * 0.28;
      out.rShoulderX = t >= 0.38 ? -2.25 : -1.1;
      out.rShoulderZ = t >= 0.38 ? 0.18 + wag : 0.25;
      out.rElbowX = t >= 0.38 ? -0.85 : -0.6;
      out.lShoulderX = -0.45;
      out.lElbowX = -0.75;
      break;
    }

    case 'rebound-boxout': {
      // 教科书级卡位挡人（Box-Out Seal）：极宽站距 + 臀部后坐顶人 + 双臂张开封锁身位 + 抬头盯筐！
      out.pelvisY = -0.2;
      out.spinePitch = 0.22;
      out.headPitch = -0.38;
      out.lHipX = -0.62;
      out.rHipX = -0.62;
      out.lHipZ = -0.36;
      out.rHipZ = 0.36;
      out.lKneeX = 1.08;
      out.rKneeX = 1.08;
      out.lShoulderX = -0.45;
      out.rShoulderX = -0.45;
      out.lShoulderZ = -0.98;
      out.rShoulderZ = 0.98;
      out.lElbowX = -1.12;
      out.rElbowX = -1.12;
      break;
    }

    case 'rebound-snatch': {
      // 空中最高点双手摘板：双臂高举微合夹球（配合 Dual-Arm IK 锁球），空中霸气分腿！
      const air = Math.sin(Math.min(1, t * 1.1) * Math.PI);
      out.spinePitch = -0.16 * air;
      out.headPitch = -0.36;
      out.lShoulderX = -2.92;
      out.rShoulderX = -2.92;
      out.lShoulderZ = 0.18;
      out.rShoulderZ = -0.18;
      out.lElbowX = -0.32;
      out.rElbowX = -0.32;
      out.lHipX = -0.42 * air;
      out.rHipX = 0.32 * air;
      out.lHipZ = -0.22 * air;
      out.rHipZ = 0.22 * air;
      out.lKneeX = 0.95 * air;
      out.rKneeX = 0.95 * air;
      break;
    }

    case 'rebound-chin': {
      // 摘板重落地 + 下巴护球（Chin the Ball）：双肘狠狠向外撑开防切球，同时转头寻找快攻出球点！
      const sq = t < 0.45 ? Math.sin((t / 0.45) * Math.PI) : 0;
      out.pelvisY = -0.2 * sq - 0.08;
      out.spinePitch = 0.18 + 0.15 * sq;
      out.headYaw = Math.sin(nowSec * 6) * 0.28;
      out.lHipX = -0.48 - 0.35 * sq;
      out.rHipX = -0.48 - 0.35 * sq;
      out.lHipZ = -0.28;
      out.rHipZ = 0.28;
      out.lKneeX = 0.85 + 0.45 * sq;
      out.rKneeX = 0.85 + 0.45 * sq;
      // 双肘横撑、双手抱紧篮球于胸前下巴处
      out.lShoulderX = -1.22;
      out.rShoulderX = -1.22;
      out.lShoulderZ = -0.85;
      out.rShoulderZ = 0.85;
      out.lElbowX = -1.85;
      out.rElbowX = -1.85;
      break;
    }
  }

  // 双源真实动捕分层混合（SkillMimic BallPlay-M 人球同步动捕 + Rokoko FBX 精选切片）：
  // 按上下肢遮罩与权重叠加真实人类微运动学链，同时保留方向步态、球星风格包与视线追踪！
  const metaOut = inp.mocapMetaOut ?? SHARED_MOCAP_META_BUF;
  metaOut.matched = false;
  metaOut.clipId = '';
  metaOut.source = null;
  metaOut.contactMask = 0;
  metaOut.hasBallLocal = false;
  const isSignatureJumpShot =
    action === 'shoot-jumper' || action === 'shoot-stepback' || action === 'shoot-fadeaway';
  const preferredShotClip =
    !inp.mocapClipId && isSignatureJumpShot ? resolveSignatureShotClipId(motionPkg) : undefined;
  const resolvedMocap = resolveMocapClipForAction(
    action,
    inp.mocapClipId ?? preferredShotClip,
    slotIndex
  );
  if (resolvedMocap && !inp.disableInternalMocap) {
    const { clip, blendWeight, mask } = resolvedMocap;
    const phaseOff = THREE.MathUtils.clamp(inp.mocapPhaseOffset ?? 0, 0, 0.25);
    const clipDurSec = Math.max(0.35, clip.frameCount / clip.fps);
    let mocapT: number;
    if (action.startsWith('dribble-')) {
      // 运球动作与权威物理弹球相位严格锁相：
      // - 单拍运球切片已在编译期归一化 ballBounceT = [0.5]，严禁叠加 STG phaseOff 破坏触地对齐！
      // - 多拍花式运球（胯下/背后/变向/转身）按真实拍数同步推进并无缝循环，永不冻结在末帧！
      const bounceCount = clip.events.ballBounceT?.length ?? 1;
      mocapT =
        bounceCount > 1
          ? dribblePhase / (Math.PI * 2 * bounceCount)
          : dribblePhase / (Math.PI * 2);
    } else if (clip.loop) {
      mocapT = nowSec / clipDurSec + slotIndex * 0.17 + phaseOff;
    } else {
      mocapT = phaseOff + (1 - phaseOff) * THREE.MathUtils.clamp(phase, 0, 1);
    }
    sampleCompiledMocapClip(clip, mocapT, SHARED_MOCAP_POSE_BUF, metaOut);
    metaOut.mask = mask;
    // 球星签名动作优先：当存在 motionPkg 且走 residual-signature 残差模式时全额叠加有机微律动、绝不压平球星轮廓
    const effectiveWeight =
      motionPkg && isSignatureJumpShot && mask !== 'residual-signature'
        ? blendWeight * 0.88
        : blendWeight;
    blendMocapOntoRigPose(
      out,
      SHARED_MOCAP_POSE_BUF,
      effectiveWeight,
      mask,
      metaOut,
      false
    );
  }

  // 程序化追球视线系统（Procedural Ball-Tracking Gaze & Horizon Stabilization）：
  // 无球球员/防守人/掩护人/卡位人自然转头盯球、来球高抛自然仰头，彻底告别“全员目光呆滞直视前方”的假人感！
  const allowBallGaze =
    action === 'idle' ||
    action === 'run' ||
    action === 'defense-slide' ||
    action === 'screen-set' ||
    action === 'rebound-boxout';
  if (allowBallGaze) {
    const clampedYaw = THREE.MathUtils.clamp(lookYawToBall, -1.05, 1.05);
    const clampedPitch = THREE.MathUtils.clamp(lookPitchToBall, -0.58, 0.28);
    // 颈椎承担 38%、头颅承担 54%，并抵消躯干前倾实现真实人类地平线视觉稳定！
    out.neckYaw = THREE.MathUtils.clamp(out.neckYaw + clampedYaw * 0.38, -0.45, 0.45);
    out.headYaw = THREE.MathUtils.clamp(out.headYaw + clampedYaw * 0.54, -0.68, 0.68);
    out.headPitch = THREE.MathUtils.clamp(
      out.headPitch + clampedPitch * 0.72 - out.spinePitch * 0.42,
      -0.65,
      0.32
    );
  }

  // 若在空中且非地上跑动，确保骨盆不再叠地面的下蹲偏移造成浮空错位
  if (jumpY > 0.12 && out.pelvisY < 0) {
    out.pelvisY *= 0.25;
  }
  // 解剖学防自穿模护栏（防止前臂穿胸/穿腰臀、双大腿互穿、膝肘反折）
  enforcePoseAntiClipping(out);
}

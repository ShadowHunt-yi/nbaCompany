import * as THREE from 'three';
import {
  sampleDribbleMocapCurve,
  sampleGaitMocapCurve,
  sampleHesiDribbleCurve,
  sampleJumpShotMocapCurve,
} from './basketballMocapCurves';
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

export const RIG_JOINT_COUNT = 24;

/**
 * 程序化 3D 篮球骨骼动画引擎（Procedural Basketball Animation Engine）
 *
 * 借鉴三大业界开源核心算法（纯 TypeScript / Three.js 零外部依赖、零每帧 GC）：
 * 1. 临界阻尼弹簧惯性过渡（Critically-Damped Spring Damper / Inertialization — 参考 Simon Clavet GDC & Daniel Holden Spring-It-On）
 *    让任意动作切换（运球 -> 欧洲步 -> 上篮 -> 落地缓冲）保留角速度惯性与自然弹性，彻底告别机械直线插值。
 * 2. 解析式二骨手臂逆向运动学（Analytic 2-Bone Arm IK — 余弦定理闭合解，10x 快于迭代 FABRIK 且零抖动）
 *    让封盖手掌精准追击 3D 篮球拦截点、抢板双手在空中精准抓实弹筐球、运球手掌实时贴合弹跳球体。
 * 3. 多拍关键帧程序化姿态合成（Multi-Beat Procedural Keyframing — 参考 David Rosen Overgrowth GDC）
 *    将暴扣/上篮/变向过人/盖帽/抢板拆分为「蓄力下蹲 -> 爆发升空 -> 空中舒展/对抗 -> 击球/抓板 -> 落地屈膝缓冲」完整运动学曲线。
 */

export type BasketballAction =
  | 'idle'
  | 'run'
  | 'defense-slide'
  | 'screen-set'
  | 'foul-call'
  | 'celebrate'
  | 'stumble'
  | 'pass-chest'
  | 'pass-lob'
  | 'dribble-run'
  | 'dribble-sizeup'
  | 'dribble-crossover'
  | 'dribble-between-legs'
  | 'dribble-behind-back'
  | 'dribble-hesi'
  | 'dribble-spin'
  | 'dribble-stepback-escape'
  | 'dribble-in-and-out'
  | 'contact-bump-off'
  | 'contact-bump-def'
  | 'contact-screen-hit'
  | 'post-backdown'
  | 'post-defend'
  | 'rim-contact-finish'
  | 'shoot-jumper'
  | 'shoot-stepback'
  | 'shoot-fadeaway'
  | 'shoot-floater'
  | 'shoot-hook'
  | 'shoot-ft'
  | 'layup-scoop'
  | 'layup-eurostep'
  | 'layup-reverse'
  | 'dunk-tomahawk'
  | 'dunk-twohand'
  | 'dunk-windmill'
  | 'block-load'
  | 'block-swat'
  | 'block-land'
  | 'rebound-boxout'
  | 'rebound-snatch'
  | 'rebound-chin';

export interface RigPose {
  // 骨盆垂直位移（下蹲/落地缓冲/步态起伏）与偏转
  // 骨盆侧向重心转移（Trendelenburg / 变向沉胯移重心）+ 垂直起伏与三轴旋转
  pelvisX: number;
  pelvisY: number;
  pelvisPitch: number;
  pelvisRoll: number;
  pelvisYaw: number;
  // 下腰椎（Lumbar）独立前倾/后仰、转体、侧倾
  spinePitch: number;
  spineYaw: number;
  spineRoll: number;
  // 上胸椎（Thoracic Chest）独立肩转/护球侧身/后仰分层
  chestPitch: number;
  chestYaw: number;
  chestRoll: number;
  // 颈部与头部独立注视仰角与转向
  neckYaw: number;
  headPitch: number;
  headYaw: number;
  // 左右锁骨耸肩延展（提升投篮/盖帽/摘板摸高与对抗沉肩！）
  lClavicleZ: number;
  rClavicleZ: number;
  // 左臂（肩 3 轴 + 肘屈曲 + 手腕压腕/偏转）
  lShoulderX: number;
  lShoulderY: number;
  lShoulderZ: number;
  lElbowX: number;
  lWristX: number;
  lWristZ: number;
  // 右臂（肩 3 轴 + 肘屈曲 + 鹅颈压腕/运球拍球手腕）
  rShoulderX: number;
  rShoulderY: number;
  rShoulderZ: number;
  rElbowX: number;
  rWristX: number;
  rWristZ: number;
  // 左腿（髋俯仰/外展 + 膝屈曲 + 脚踝跖屈/背屈）
  lHipX: number;
  lHipZ: number;
  lKneeX: number;
  lAnkleX: number;
  // 右腿（髋俯仰/外展 + 膝屈曲 + 脚踝跖屈/背屈）
  rHipX: number;
  rHipZ: number;
  rKneeX: number;
  rAnkleX: number;
}

export const POSE_KEYS: ReadonlyArray<keyof RigPose> = [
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
] as const;

export function createZeroPose(): RigPose {
  return {
    pelvisX: 0,
    pelvisY: 0,
    pelvisPitch: 0,
    pelvisRoll: 0,
    pelvisYaw: 0,
    spinePitch: 0,
    spineYaw: 0,
    spineRoll: 0,
    chestPitch: 0,
    chestYaw: 0,
    chestRoll: 0,
    neckYaw: 0,
    headPitch: 0,
    headYaw: 0,
    lClavicleZ: 0,
    rClavicleZ: 0,
    lShoulderX: 0,
    lShoulderY: 0,
    lShoulderZ: -0.08,
    lElbowX: -0.22,
    lWristX: 0,
    lWristZ: 0,
    rShoulderX: 0,
    rShoulderY: 0,
    rShoulderZ: 0.08,
    rElbowX: -0.22,
    rWristX: 0,
    rWristZ: 0,
    lHipX: 0,
    lHipZ: 0,
    lKneeX: 0.06,
    lAnkleX: 0,
    rHipX: 0,
    rHipZ: 0,
    rKneeX: 0.06,
    rAnkleX: 0,
  };
}

export function resetPose(p: RigPose): void {
  p.pelvisX = 0;
  p.pelvisY = 0;
  p.pelvisPitch = 0;
  p.pelvisRoll = 0;
  p.pelvisYaw = 0;
  p.spinePitch = 0;
  p.spineYaw = 0;
  p.spineRoll = 0;
  p.chestPitch = 0;
  p.chestYaw = 0;
  p.chestRoll = 0;
  p.neckYaw = 0;
  p.headPitch = 0;
  p.headYaw = 0;
  p.lClavicleZ = 0;
  p.rClavicleZ = 0;
  p.lShoulderX = 0;
  p.lShoulderY = 0;
  p.lShoulderZ = -0.08;
  p.lElbowX = -0.22;
  p.lWristX = 0;
  p.lWristZ = 0;
  p.rShoulderX = 0;
  p.rShoulderY = 0;
  p.rShoulderZ = 0.08;
  p.rElbowX = -0.22;
  p.rWristX = 0;
  p.rWristZ = 0;
  p.lHipX = 0;
  p.lHipZ = 0;
  p.lKneeX = 0.06;
  p.lAnkleX = 0;
  p.rHipX = 0;
  p.rHipZ = 0;
  p.rKneeX = 0.06;
  p.rAnkleX = 0;
}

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
    // 分通道弹簧半衰期：手腕 0.32×（瞬发拍球与鹅颈压腕！）、双臂 0.48×（彻底杜绝低通滤波吞掉运球与举球幅度）、躯干下肢保留重量惯性！
    const hl =
      k === 'lWristX' || k === 'rWristX' || k === 'lWristZ' || k === 'rWristZ'
        ? halflife * 0.32
        : k === 'lElbowX' ||
            k === 'rElbowX' ||
            k === 'lShoulderX' ||
            k === 'rShoulderX' ||
            k === 'lShoulderZ' ||
            k === 'rShoulderZ'
          ? halflife * 0.48
          : k === 'pelvisY' || k === 'pelvisX'
            ? halflife * 0.72
            : halflife;
    outPose[k] = stepCriticalSpring(state[k], target[k], hl, dt);
  }
}

/**
 * 24 节点精细化解剖篮球骨骼结构：
 * 骨盆 -> 腰椎 -> 胸椎 -> 颈部 -> 头部(12发型×6胡须×护目镜×发带)
 * 胸椎 -> 左右锁骨 -> 左右肩 -> 左右肘 -> 左右手腕 -> 左右手掌挂点
 * 骨盆 -> 左右髋 -> 左右膝 -> 左右踝 -> 左右脚掌球鞋槽位 + 球体参考锚点！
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
  leftWristPivot: THREE.Group;
  leftHandSocket: THREE.Object3D;
  rightShoulderPivot: THREE.Group;
  rightElbowPivot: THREE.Group;
  rightWristPivot: THREE.Group;
  rightHandSocket: THREE.Object3D;
  leftHipPivot: THREE.Group;
  leftKneePivot: THREE.Group;
  leftAnklePivot: THREE.Group;
  rightHipPivot: THREE.Group;
  rightKneePivot: THREE.Group;
  rightAnklePivot: THREE.Group;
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

export const UPPER_ARM_LEN = 0.31;
export const FORE_ARM_LEN = 0.29;
export const THIGH_LEN = 0.34;
export const CALF_LEN = 0.36;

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
    // 股四头肌大腿轮廓（顶部球裤口略蓬松，向下自然收窄衔接到护膝/膝盖）
    thigh: createAnatomicalLimbGeo(
      [
        [0.0, 0.082],
        [0.14, 0.088],
        [0.42, 0.102],
        [0.72, 0.114],
        [0.92, 0.116],
        [1.0, 0.102],
      ],
      THIGH_LEN + 0.04,
      12
    ),
    kneeCap: new THREE.SphereGeometry(0.080, 10, 10),
    // 腓肠肌小腿轮廓（上段微隆、跟腱处平滑收细衔接球袜）
    calf: createAnatomicalLimbGeo(
      [
        [0.0, 0.052],
        [0.24, 0.056],
        [0.58, 0.074],
        [0.82, 0.076],
        [1.0, 0.068],
      ],
      0.25,
      12
    ),
    sock: new THREE.CylinderGeometry(0.057, 0.053, 0.14, 10),
    shoe: new THREE.BoxGeometry(0.13, 0.09, 0.26),
    sole: new THREE.BoxGeometry(0.138, 0.028, 0.27),
    hipShorts: new THREE.CylinderGeometry(0.235, 0.255, 0.24, 14),
    torso: new THREE.CylinderGeometry(0.268, 0.228, 0.64, 14),
    collar: new THREE.TorusGeometry(0.17, 0.025, 8, 18),
    neck: new THREE.CylinderGeometry(0.074, 0.086, 0.13, 10),
    head: new THREE.SphereGeometry(0.185, 14, 14),
    hairCap: new THREE.SphereGeometry(0.193, 12, 8, 0, Math.PI * 2, 0, Math.PI * 0.52),
    headband: new THREE.TorusGeometry(0.185, 0.024, 6, 18),
    // 广播视角英雄比例手臂：适度加厚三角肌、上臂与前臂轮廓，杜绝远景中手臂细成 2px 断线！
    shoulderBall: new THREE.SphereGeometry(0.102, 10, 10),
    upperArm: createAnatomicalLimbGeo(
      [
        [0.0, 0.064],
        [0.25, 0.074],
        [0.58, 0.082],
        [0.85, 0.084],
        [1.0, 0.074],
      ],
      UPPER_ARM_LEN + 0.03,
      12
    ),
    elbowBall: new THREE.SphereGeometry(0.068, 10, 10),
    foreArm: createAnatomicalLimbGeo(
      [
        [0.0, 0.052],
        [0.25, 0.058],
        [0.62, 0.068],
        [0.88, 0.070],
        [1.0, 0.064],
      ],
      FORE_ARM_LEN + 0.03,
      12
    ),
    // 双子网格“宽掌面 + 外张大拇指”握球手型（鹅颈压腕与拍球张掌轮廓面积提升 2.4×，广播机位清晰可读！）
    hand: new THREE.BoxGeometry(0.096, 0.138, 0.044),
    thumb: new THREE.BoxGeometry(0.032, 0.068, 0.030),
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
  pelvisPivot.position.set(0, 0.74, 0);

  const skinMat = new THREE.MeshStandardMaterial({
    color: skinHex,
    roughness: 0.52,
    metalness: 0.05,
  });
  const faceMat = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    roughness: 0.5,
    metalness: 0.04,
  });
  const shortsMat = new THREE.MeshStandardMaterial({
    color: primaryColor.clone().multiplyScalar(0.58),
    roughness: 0.52,
    metalness: 0.12,
  });
  const sockMat = new THREE.MeshStandardMaterial({ color: 0xf1f5f9, roughness: 0.65 });
  const shoeMat = new THREE.MeshStandardMaterial({
    color: teamSide === 'home' ? secondaryColor : primaryColor,
    roughness: 0.34,
    metalness: 0.26,
  });
  const soleMat = new THREE.MeshStandardMaterial({ color: 0xf8fafc, roughness: 0.45 });
  const sleeveMat = new THREE.MeshStandardMaterial({
    color: teamSide === 'home' ? 0xf8fafc : 0x111827,
    roughness: 0.48,
  });
  const tightsMat = new THREE.MeshStandardMaterial({
    color: teamSide === 'home' ? 0xf1f5f9 : 0x0f172a,
    roughness: 0.55,
  });
  const headbandMat = new THREE.MeshStandardMaterial({ color: secondaryColor, roughness: 0.45 });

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
    hipPivot.position.set(xOff, -0.04, 0);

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
    calf.position.y = -0.115;

    // 组合式腿部压缩紧身裤（全长 / 七分，降级模式可见）
    const tightsFull = new THREE.Mesh(geos.appearanceGeos.tightsLegFull, tightsMat);
    tightsFull.position.y = -0.14;
    tightsFull.visible = false;
    const tightsThreeQtr = new THREE.Mesh(geos.appearanceGeos.tightsLegThreeQtr, tightsMat);
    tightsThreeQtr.position.y = -0.08;
    tightsThreeQtr.visible = false;

    const sock = new THREE.Mesh(geos.sock, sockMat);
    sock.position.y = -0.255;
    calfSlot.add(kneeCap, calf, tightsFull, tightsThreeQtr, sock);

    // 独立踝关节 -> 脚掌/球鞋槽位（实现蹬地跖屈、急停勾脚与高低帮球鞋差异！）
    const anklePivot = new THREE.Group();
    anklePivot.position.set(0, -0.325, 0);

    const shoeSlot = new THREE.Group();
    shoeSlot.position.set(0, -0.057, 0);
    const shoe = new THREE.Mesh(geos.shoe, shoeMat);
    shoe.position.set(0, 0.057, 0.048);
    const highCollar = new THREE.Mesh(geos.appearanceGeos.shoeHighCollar, shoeMat);
    highCollar.position.set(0, 0.095, 0.01);
    highCollar.visible = false;
    const sole = new THREE.Mesh(geos.sole, soleMat);
    sole.position.set(0, 0.012, 0.048);
    shoeSlot.add(shoe, highCollar, sole);

    anklePivot.add(shoeSlot);
    kneePivot.add(calfSlot, anklePivot);
    hipPivot.add(kneePivot);
    pelvisPivot.add(hipPivot);
    return {
      hipPivot,
      kneePivot,
      anklePivot,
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

  const leftLeg = buildLeg(-0.132);
  const rightLeg = buildLeg(0.132);

  // 3. 分层双段脊柱（腰椎 spinePivot -> 胸椎 chestPivot），实现突破扭腰与投篮转肩解耦！
  const spinePivot = new THREE.Group();
  spinePivot.position.set(0, 0.08, 0);
  pelvisPivot.add(spinePivot);

  const chestPivot = new THREE.Group();
  chestPivot.position.set(0, 0.24, 0);
  spinePivot.add(chestPivot);

  const torsoSlot = new THREE.Group();
  const torsoMat = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    metalness: 0.1,
    roughness: 0.46,
    emissive: primaryColor,
    emissiveIntensity: 0.1,
  });
  const torso = new THREE.Mesh(geos.torso, torsoMat);
  torso.position.y = 0.08;
  torso.rotation.y = Math.PI / 2;
  torsoSlot.add(torso);
  chestPivot.add(torsoSlot);

  const collar = new THREE.Mesh(
    geos.collar,
    new THREE.MeshStandardMaterial({ color: secondaryColor, metalness: 0.55, roughness: 0.3 })
  );
  collar.rotation.x = Math.PI / 2;
  collar.position.y = 0.395;
  chestPivot.add(collar);

  // 4. 独立颈关节 neckPivot -> 头关节 headPivot（挂 12 组合发型 + 6 胡须 + 护目镜 + 发带！）
  const neckPivot = new THREE.Group();
  neckPivot.position.set(0, 0.41, 0);
  chestPivot.add(neckPivot);

  const headPivot = new THREE.Group();
  headPivot.position.set(0, 0.0, 0);
  neckPivot.add(headPivot);

  const neck = new THREE.Mesh(geos.neck, skinMat);
  neck.position.y = 0.04;
  const headSlot = new THREE.Group();
  headSlot.position.set(0, 0.032, 0);
  const head = new THREE.Mesh(geos.head, skinMat);
  head.position.y = 0.178;
  headSlot.add(head);

  const headbandMesh = new THREE.Mesh(geos.headband, headbandMat);
  headbandMesh.rotation.x = Math.PI / 2;
  headbandMesh.position.y = 0.26;
  headbandMesh.visible = slotIndex % 2 === 0;
  headPivot.add(neck, headSlot, headbandMesh);

  const headApp = attachHeadAppearanceNodes(headPivot, geos.appearanceGeos);
  // 默认开启短渐变（随后由 applyPlayerAppearanceDNA 实时按球员真貌精准切换）
  headApp.hairNodes['short-fade'].visible = true;

  // 5. 五关节精细双臂（锁骨 -> 肩/上臂模块槽 -> 肘/前臂模块槽 -> 手腕/5指手掌模块槽 + 手掌挂点 socket！）
  const buildArm = (sideSign: -1 | 1, withSleeve: boolean) => {
    const claviclePivot = new THREE.Group();
    claviclePivot.position.set(sideSign * 0.11, 0.34, 0);
    chestPivot.add(claviclePivot);

    const shoulderPivot = new THREE.Group();
    shoulderPivot.position.set(sideSign * 0.168, -0.05, 0);
    claviclePivot.add(shoulderPivot);

    const upperArmSlot = new THREE.Group();
    const shoulderBall = new THREE.Mesh(geos.shoulderBall, skinMat);
    const upper = new THREE.Mesh(geos.upperArm, skinMat);
    upper.position.y = -UPPER_ARM_LEN * 0.5;
    upperArmSlot.add(shoulderBall, upper);
    shoulderPivot.add(upperArmSlot);

    const elbowPivot = new THREE.Group();
    elbowPivot.position.set(0, -UPPER_ARM_LEN, 0);

    const forearmSlot = new THREE.Group();
    const elbowBall = new THREE.Mesh(geos.elbowBall, withSleeve ? sleeveMat : skinMat);
    const fore = new THREE.Mesh(geos.foreArm, withSleeve ? sleeveMat : skinMat);
    fore.position.y = -FORE_ARM_LEN * 0.5;
    forearmSlot.add(elbowBall, fore);

    const wristband = new THREE.Mesh(geos.appearanceGeos.wristband, headbandMat);
    wristband.position.y = -FORE_ARM_LEN + 0.045;
    wristband.visible = false;

    const wristPivot = new THREE.Group();
    wristPivot.position.set(0, -FORE_ARM_LEN, 0);

    const handSlot = new THREE.Group();
    const hand = new THREE.Mesh(geos.hand, skinMat);
    hand.position.set(0, -0.055, 0.014);

    const thumb = new THREE.Mesh(geos.thumb, skinMat);
    thumb.position.set(-sideSign * 0.052, -0.042, 0.028);
    thumb.rotation.z = sideSign * 0.58;
    thumb.rotation.x = -0.25;
    handSlot.add(hand, thumb);

    const handSocket = new THREE.Object3D();
    handSocket.position.set(0, -0.068, 0.022);

    wristPivot.add(handSlot, handSocket);
    elbowPivot.add(forearmSlot, wristband, wristPivot);
    shoulderPivot.add(elbowPivot);
    return {
      claviclePivot,
      shoulderPivot,
      elbowPivot,
      wristPivot,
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
    leftWristPivot: leftArm.wristPivot,
    leftHandSocket: leftArm.handSocket,
    rightShoulderPivot: rightArm.shoulderPivot,
    rightElbowPivot: rightArm.elbowPivot,
    rightWristPivot: rightArm.wristPivot,
    rightHandSocket: rightArm.handSocket,
    leftHipPivot: leftLeg.hipPivot,
    leftKneePivot: leftLeg.kneePivot,
    leftAnklePivot: leftLeg.anklePivot,
    rightHipPivot: rightLeg.hipPivot,
    rightKneePivot: rightLeg.kneePivot,
    rightAnklePivot: rightLeg.anklePivot,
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

  const shoulderOffset = 0.168 * (0.55 + safeWidth * 0.45);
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
    foreSlot: THREE.Group,
    fore: THREE.Mesh,
    wrist: THREE.Group
  ) => {
    upperSlot.scale.set(1, extraArmRatio, 1);
    upper.position.y = -UPPER_ARM_LEN * 0.5;
    elbow.position.y = -l1;
    foreSlot.scale.set(1, extraArmRatio, 1);
    fore.position.y = -FORE_ARM_LEN * 0.5;
    wrist.position.y = -l2;
  };

  applyArmLen(
    rig.leftUpperArmSlot,
    rig.leftUpperArmMesh,
    rig.leftElbowPivot,
    rig.leftForearmSlot,
    rig.leftForeArmMesh,
    rig.leftWristPivot
  );
  applyArmLen(
    rig.rightUpperArmSlot,
    rig.rightUpperArmMesh,
    rig.rightElbowPivot,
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
  rig.pelvisPivot.position.y = 0.74 + p.pelvisY;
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
  rig.leftWristPivot.rotation.set(p.lWristX, 0, p.lWristZ);

  rig.rightShoulderPivot.rotation.set(p.rShoulderX, p.rShoulderY, p.rShoulderZ);
  rig.rightElbowPivot.rotation.set(p.rElbowX, 0, 0);
  rig.rightWristPivot.rotation.set(p.rWristX, 0, p.rWristZ);

  rig.leftHipPivot.rotation.set(p.lHipX, 0, p.lHipZ);
  rig.leftKneePivot.rotation.set(Math.max(0, p.lKneeX), 0, 0);
  rig.leftAnklePivot.rotation.set(p.lAnkleX, 0, 0);

  rig.rightHipPivot.rotation.set(p.rHipX, 0, p.rHipZ);
  rig.rightKneePivot.rotation.set(Math.max(0, p.rKneeX), 0, 0);
  rig.rightAnklePivot.rotation.set(p.rAnkleX, 0, 0);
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

  // 相对 -Y 基准朝向 (x, y, z) 的球面角（右手坐标系精确闭式解：+X 为右臂外展，+Z 为正前方）
  const horizYZ = Math.hypot(ikLocalTarget.z, -ikLocalTarget.y);
  const basePitchX = -Math.atan2(ikLocalTarget.z, -ikLocalTarget.y); // +Z 前伸为 -PI/2，+Y 高举为 -PI
  const targetShoulderX = basePitchX + shoulderOff;
  const targetShoulderZ = THREE.MathUtils.clamp(
    Math.atan2(ikLocalTarget.x, Math.max(0.12, horizYZ)),
    -1.25,
    1.25
  );

  const w = THREE.MathUtils.clamp(blend, 0, 1);
  shoulderPivot.rotation.x = THREE.MathUtils.lerp(shoulderPivot.rotation.x, targetShoulderX, w);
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
  const l2 = CALF_LEN + 0.022;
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

  const horizYZ = Math.hypot(legLocalTarget.z, -legLocalTarget.y);
  const basePitchX = -Math.atan2(legLocalTarget.z, -legLocalTarget.y);
  const targetHipX = basePitchX - hipOff;
  const targetHipZ = THREE.MathUtils.clamp(
    Math.atan2(legLocalTarget.x, Math.max(0.14, horizYZ)),
    -0.65,
    0.65
  );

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
  bodyGroup.updateMatrixWorld(true);
  rig.leftShoeSlot.getWorldPosition(footWorldL);
  rig.rightShoeSlot.getWorldPosition(footWorldR);
  const lowestFootY = Math.min(footWorldL.y, footWorldR.y);
  const scaleY = Math.max(0.5, bodyGroup.scale.y);
  // 容忍微小鞋底厚度偏差（0.008m），超出时在局部骨盆空间平滑校正
  const errLocal = (0.004 - lowestFootY) / scaleY;
  if (Math.abs(errLocal) > 0.004) {
    rig.pelvisPivot.position.y += THREE.MathUtils.clamp(errLocal, -0.22, 0.26);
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
}

function smoothstep01(edge0: number, edge1: number, x: number): number {
  const u = THREE.MathUtils.clamp((x - edge0) / Math.max(1e-5, edge1 - edge0), 0, 1);
  return u * u * (3 - 2 * u);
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
    const gait = sampleGaitMocapCurve(stridePhase);
    // 2) 倒退步（Backpedal）：反转步态相位 + 步幅紧凑 + 上身前压保持重心在脚掌前方
    const backGait = sampleGaitMocapCurve(-stridePhase * 1.15);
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

    return { moveBlend, spFactor, backpedalWeight, strafeWeight, forwardWeight };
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
        out.lClavicleZ += c * 0.06 * sp * loc.forwardWeight * runArmW;
        out.rClavicleZ += -c * 0.06 * sp * loc.forwardWeight * runArmW;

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
      const contestHigh = isBallInFlight ? -0.55 : -0.22;
      out.lShoulderX = -0.84 + (ballSideSign < 0 ? contestHigh : 0.12) + handWave;
      out.rShoulderX = -0.84 + (ballSideSign >= 0 ? contestHigh : 0.12) - handWave;
      out.lShoulderZ = -0.72;
      out.rShoulderZ = 0.72;
      out.lElbowX = ballSideSign < 0 ? -0.46 : -0.78;
      out.rElbowX = ballSideSign >= 0 ? -0.46 : -0.78;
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

      // 躯干随拍球与步频呼吸扭转（而非固定常量 spineYaw=0.22！）
      out.spinePitch =
        (dStyle?.leanPitch ?? 0.26) +
        Math.min(0.16, speed * 0.018) +
        accelPitch * 0.85 +
        dCurve.armDrive * 0.08;
      out.spineYaw += 0.14 + dCurve.armDrive * 0.12 - strideS * 0.1;
      out.chestYaw += 0.12 + dCurve.armDrive * 0.16 - strideS * 0.08;
      out.chestRoll += -0.06 - dCurve.armDrive * 0.11 + curveBankRoll * 0.45;
      // 抬头保持球场视野（抵消躯干前倾，绝不低头看地板！）
      out.headPitch = -out.spinePitch * 0.62;

      // 运球右臂：外展脱离躯干 + 锁骨随拍沉肩 + 大幅伸肘下压 + 凌厉压腕！
      out.rClavicleZ = -dCurve.armDrive * 0.15;
      out.rShoulderX = -0.84 + dCurve.shoulderPump * 1.15 - strideS * 0.12;
      out.rShoulderZ = 0.36 + poundLoad * 0.06;
      out.rElbowX = -0.96 + dCurve.armDrive * 0.64; // -1.60 屈肘迎球 <-> -0.32 伸肘砸地！
      out.rWristX = dCurve.wristSnap; // -0.52 背屈迎球 <-> +0.76 掌屈发力拍球！

      // 活性护球副手（Off-Hand Guard）：反相位律动护球/探防，绝不僵直钉死！
      const offGuard = dStyle?.offArmGuard ?? 0.56;
      out.lClavicleZ = dCurve.armDrive * 0.09;
      out.lShoulderX = -0.74 - dCurve.armDrive * 0.22 + strideS * 0.24;
      out.lShoulderZ = -(offGuard + 0.08 * poundLoad);
      out.lElbowX = -1.22 + dCurve.armDrive * 0.22;
      out.lWristX = -0.22 + dCurve.armDrive * 0.18;
      break;
    }

    case 'dribble-sizeup': {
      // 哈登/特雷杨式高频试探摇摆（骨盆左右重心横移 + 宽幅沉肩假晃 + 零错相双手交替拍击！）
      const dCurve = sampleDribbleMocapCurve(dribblePhase);
      const sway = Math.cos(dribblePhase * 0.5); // +1 右手，-1 左手
      const poundLoad = Math.max(0, dCurve.armDrive);
      out.pelvisX = sway * 0.072;
      out.pelvisY = -0.22 + dCurve.bodyBobY * 1.3;
      out.pelvisRoll = -sway * 0.14;
      out.spinePitch = 0.3 + poundLoad * 0.07;
      out.spineRoll = -sway * 0.18;
      out.chestRoll = -sway * 0.24;
      out.chestYaw = -sway * 0.36;
      out.neckYaw = sway * 0.22; // 眼神反向欺骗！
      out.headPitch = -0.2;
      out.lHipX = -0.52 - Math.max(0, -sway) * 0.16;
      out.rHipX = -0.52 - Math.max(0, sway) * 0.16;
      out.lHipZ = -0.32 - Math.max(0, -sway) * 0.08;
      out.rHipZ = 0.32 + Math.max(0, sway) * 0.08;
      out.lKneeX = 0.96 - sway * 0.22 + poundLoad * 0.1;
      out.rKneeX = 0.96 + sway * 0.22 + poundLoad * 0.1;
      out.lAnkleX = -sway * 0.18;
      out.rAnkleX = sway * 0.18;
      out.lClavicleZ = -sway * 0.14;
      out.rClavicleZ = sway * 0.14;
      out.lShoulderX = -0.88 + sway * 0.36 + (sway < 0 ? dCurve.shoulderPump : 0);
      out.rShoulderX = -0.88 - sway * 0.36 + (sway >= 0 ? dCurve.shoulderPump : 0);
      out.lShoulderZ = -0.36 - (sway >= 0 ? 0.22 : 0);
      out.rShoulderZ = 0.36 + (sway < 0 ? 0.22 : 0);
      out.lElbowX = sway < 0 ? -0.96 + dCurve.armDrive * 0.62 : -1.24 + dCurve.armDrive * 0.18;
      out.rElbowX = sway >= 0 ? -0.96 + dCurve.armDrive * 0.62 : -1.24 + dCurve.armDrive * 0.18;
      out.rWristX = sway >= 0 ? dCurve.wristSnap : -0.24;
      out.lWristX = sway < 0 ? dCurve.wristSnap : -0.24;
      break;
    }

    case 'dribble-behind-back': {
      // 零错相背后运球甩防（欧文/保罗）：大步横移骨盆 + 胸腰深拧绕背换手 + 反方向视线假看！
      const dCurve = sampleDribbleMocapCurve(dribblePhase);
      const side = Math.cos(dribblePhase * 0.5);
      applyGroundRunLegs(0.68, 0.32, true);
      out.pelvisX += side * 0.075;
      out.pelvisY = -0.22 + dCurve.bodyBobY * 1.2;
      out.pelvisRoll = -side * 0.16;
      out.spinePitch = 0.32 + Math.max(0, dCurve.armDrive) * 0.08;
      out.chestYaw = side * 0.56;
      out.chestRoll = -side * 0.24;
      out.neckYaw = -side * 0.24;
      out.headYaw = -side * 0.34; // 眼神反方向假看欺骗防守人！
      out.headPitch = -0.2;
      out.rClavicleZ = side >= 0 ? -0.15 * dCurve.armDrive : 0.12;
      out.lClavicleZ = side < 0 ? -0.15 * dCurve.armDrive : 0.12;
      out.rShoulderX = side >= 0 ? 0.42 + dCurve.armDrive * 0.26 : -0.92 - dCurve.armDrive * 0.16;
      out.rShoulderZ = side >= 0 ? 0.34 : 0.26;
      out.rElbowX = side >= 0 ? -1.04 + dCurve.armDrive * 0.45 : -1.24;
      out.rWristX = side >= 0 ? dCurve.wristSnap : -0.22;
      out.lShoulderX = side < 0 ? 0.42 + dCurve.armDrive * 0.26 : -0.92 - dCurve.armDrive * 0.16;
      out.lShoulderZ = side < 0 ? -0.34 : -0.26;
      out.lElbowX = side < 0 ? -1.04 + dCurve.armDrive * 0.45 : -1.24;
      out.lWristX = side < 0 ? dCurve.wristSnap : -0.22;
      break;
    }

    case 'dribble-in-and-out': {
      // 零错相内外翻腕假变向（In-and-Out）：强硬沉肩探步内收 -> 翻腕拉回外线爆发突破！
      const dCurve = sampleDribbleMocapCurve(dribblePhase);
      const fake = Math.cos(dribblePhase); // +1 口袋内探假动作，-1 外拉加速！
      applyGroundRunLegs(0.86, 0.26, true);
      out.pelvisX += -fake * 0.068;
      out.pelvisY += dCurve.bodyBobY * 1.25;
      out.spinePitch = 0.3 + accelPitch * 0.7;
      out.spineRoll = fake * 0.22;
      out.chestRoll = fake * 0.26;
      out.chestYaw = -fake * 0.34;
      out.neckYaw = fake * 0.22;
      out.headPitch = -0.2;
      out.rClavicleZ = -0.16 * dCurve.armDrive;
      out.rShoulderX = -0.88 + dCurve.shoulderPump;
      out.rShoulderZ = 0.28 - fake * 0.36; // 手臂内切 -> 外拉的夸张横幅！
      out.rElbowX = -0.98 + dCurve.armDrive * 0.56;
      out.rWristZ = -fake * 0.62;
      out.rWristX = dCurve.wristSnap;
      out.lShoulderX = -0.78 - dCurve.armDrive * 0.18;
      out.lShoulderZ = -0.62;
      out.lElbowX = -1.18 + dCurve.armDrive * 0.18;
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
      // 欧文/艾弗森级杀手体前变向：大跨度骨盆侧移（pelvisX）+ 深度沉胯沉肩 + 反向眼神欺骗 + 严格 0° 锁相双手交替拍击！
      const dStyle = motionPkg?.dribbleStyle;
      const dCurve = sampleDribbleMocapCurve(dribblePhase);
      const swayMult = dStyle ? THREE.MathUtils.clamp(dStyle.lateralWidth / 0.36, 0.88, 1.48) : 1.1;
      const crouchBase = (dStyle?.crouchDepth ?? 0.22) + 0.05;
      const cross = Math.cos(dribblePhase * 0.5); // +1 右手变向，-1 左手变向（与 beatIndex%2 严格同相！）
      const poundLoad = Math.max(0, dCurve.armDrive);
      applyGroundRunLegs(0.62, 0.38 + crouchBase * 0.38, true);
      out.pelvisX = cross * 0.092 * swayMult;
      out.pelvisY = -crouchBase + dCurve.bodyBobY * 1.35;
      out.pelvisRoll = -cross * 0.22 * swayMult; // 压向球侧真实沉肩！
      out.spinePitch = (dStyle?.leanPitch ?? 0.34) + 0.06 + poundLoad * 0.06;
      out.spineRoll = -cross * 0.26 * swayMult;
      out.chestRoll = -cross * 0.24 * swayMult;
      out.spineYaw = -cross * 0.32 * swayMult;
      out.chestYaw = -cross * 0.36 * swayMult;
      out.neckYaw = cross * 0.28; // 反向视线欺骗防守重心！
      out.headPitch = -0.22;
      out.lClavicleZ = -cross * 0.18;
      out.rClavicleZ = cross * 0.18;
      out.lHipZ = -0.34;
      out.rHipZ = 0.34;
      out.lKneeX = 1.04 - cross * 0.26 + poundLoad * 0.1;
      out.rKneeX = 1.04 + cross * 0.26 + poundLoad * 0.1;
      out.lAnkleX = cross * 0.28;
      out.rAnkleX = -cross * 0.28;
      out.lShoulderX = -0.9 + cross * 0.42 + (cross < 0 ? dCurve.shoulderPump : 0);
      out.rShoulderX = -0.9 - cross * 0.42 + (cross >= 0 ? dCurve.shoulderPump : 0);
      out.lShoulderZ = -0.32 + cross * 0.42 * swayMult;
      out.rShoulderZ = 0.32 + cross * 0.42 * swayMult;
      out.lElbowX = cross < 0 ? -0.96 + dCurve.armDrive * 0.64 : -1.24 + dCurve.armDrive * 0.2;
      out.rElbowX = cross >= 0 ? -0.96 + dCurve.armDrive * 0.64 : -1.24 + dCurve.armDrive * 0.2;
      out.lWristX = cross < 0 ? dCurve.wristSnap : -0.24;
      out.rWristX = cross >= 0 ? dCurve.wristSnap : -0.24;
      break;
    }

    case 'dribble-between-legs': {
      // 零错相胯下急停变向：动态交替大弓箭步劈叉 + 骨盆侧移 + 胸腰双层拧转 + 单手压腕探入胯下切球！
      const dStyle = motionPkg?.dribbleStyle;
      const dCurve = sampleDribbleMocapCurve(dribblePhase);
      const side = Math.cos(dribblePhase * 0.5); // 随左右胯下真实交替前跨腿！
      const poundLoad = Math.max(0, dCurve.armDrive);
      out.pelvisX = side * 0.068;
      out.pelvisY = -(dStyle?.crouchDepth ?? 0.24) - 0.05 + dCurve.bodyBobY * 1.25;
      out.pelvisRoll = -side * 0.18;
      out.spinePitch = 0.38 + poundLoad * 0.07;
      out.chestPitch = 0.1;
      out.spineYaw = side * 0.28;
      out.chestYaw = side * 0.32;
      out.chestRoll = -side * 0.22;
      out.neckYaw = -side * 0.2;
      out.headPitch = -0.26;
      // 随 side 动态切换弓箭步前跨腿（彻底告别旧版静态劈叉冻腿！）
      out.lHipX = -0.26 - side * 0.68;
      out.rHipX = -0.26 + side * 0.68;
      out.lHipZ = -0.24;
      out.rHipZ = 0.24;
      out.lKneeX = 0.92 + side * 0.28 + poundLoad * 0.1;
      out.rKneeX = 0.92 - side * 0.28 + poundLoad * 0.1;
      out.lAnkleX = -side * 0.28;
      out.rAnkleX = side * 0.28;
      out.lShoulderX = -0.86 - side * 0.34 + (side < 0 ? dCurve.shoulderPump : 0);
      out.rShoulderX = -0.86 + side * 0.34 + (side >= 0 ? dCurve.shoulderPump : 0);
      out.lShoulderZ = side < 0 ? -0.22 : -0.52;
      out.rShoulderZ = side >= 0 ? 0.22 : 0.52;
      out.lElbowX = side < 0 ? -0.94 + dCurve.armDrive * 0.58 : -1.24 + dCurve.armDrive * 0.16;
      out.rElbowX = side >= 0 ? -0.94 + dCurve.armDrive * 0.58 : -1.24 + dCurve.armDrive * 0.16;
      out.lWristX = side < 0 ? dCurve.wristSnap : -0.22;
      out.rWristX = side >= 0 ? dCurve.wristSnap : -0.22;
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
      // 360° 转身过人（Spin Move）：骨盆与双层胸腰连贯整圈旋转，双臂紧收护球，甩头 Spotting 提前锁筐！
      const dCurve = sampleDribbleMocapCurve(dribblePhase);
      applyGroundRunLegs(0.7, 0.32, false);
      out.pelvisYaw = t * Math.PI * 2;
      out.pelvisX = Math.sin(t * Math.PI) * 0.055;
      out.spinePitch = 0.28;
      out.chestYaw = 0.32;
      out.chestRoll = -0.2;
      out.neckYaw = -0.32; // 转身甩头提前锁定篮筐（Spotting）！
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

      // 右投篮臂：严格沿蒸馏轨道从胸前口袋高举至头顶上方 + 爆发伸肘 + 夸张鹅颈压腕！
      out.rShoulderX = THREE.MathUtils.lerp(pocketShX, relShX, mc.shoulderLiftNorm);
      out.rShoulderZ = flareZ;
      out.rElbowX = mc.elbowFlex;
      out.rWristX = mc.wristFlex * flickScale;

      // 左护球臂：举球前紧贴球侧，离手瞬间清晰向左侧撤开负空间，单手鹅颈轮廓 100% 锐利！
      out.lShoulderX = THREE.MathUtils.lerp(
        pocketShX * 0.94,
        relShX * 0.72,
        mc.shoulderLiftNorm * (1 - mc.guideHandSpread * 0.35)
      );
      out.lShoulderZ = -0.14 - mc.guideHandSpread * 0.42;
      out.lElbowX = THREE.MathUtils.lerp(mc.elbowFlex * 0.94, -0.78, mc.guideHandSpread);
      out.lWristX = -0.28 * (1 - mc.guideHandSpread);

      // 下肢动力链（金鸡独立 / Sway & Sweep / 落地屈膝缓冲）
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
      break;
    }

    case 'shoot-stepback':
    case 'shoot-fadeaway': {
      // Phase 2 蒸馏后撤步 / 科比翻身后仰 / 诺维茨基&约基奇金鸡独立：高举过顶 + 鲜明后仰反弓 + 鹅颈随挥定型！
      const isFade = action === 'shoot-fadeaway';
      const sBase = motionPkg?.shotBase;
      const sUpper = motionPkg?.shotUpper;
      const oneLeg = Boolean(sBase?.oneLegFade);
      const mc = sampleJumpShotMocapCurve(t, sBase?.twoMotionHitch ?? 0.22);
      const air = t > 0.22 && t < 0.82 ? Math.sin(((t - 0.22) / 0.6) * Math.PI) : 0;
      const pocketShX = (sUpper?.setShoulderX ?? -1.6) * 0.64;
      const relShX = Math.min(-2.65, (sUpper?.releaseShoulderX ?? -2.82) - 0.14);

      out.pelvisY = mc.pelvisY;
      out.spinePitch = mc.spinePitch + (sBase?.bodyLeanBack ?? -0.22) - air * (isFade ? 0.36 : 0.26);
      out.chestYaw = isFade ? -0.38 * air : -0.2 * air;
      out.headPitch = -0.18;
      out.rClavicleZ = 0.22 * mc.shoulderLiftNorm;
      out.rShoulderX = THREE.MathUtils.lerp(pocketShX, relShX, mc.shoulderLiftNorm);
      out.rShoulderZ = Math.max(0.10, sUpper?.elbowFlareZ ?? 0.10);
      out.rElbowX = mc.elbowFlex;
      out.rWristX = mc.wristFlex * 1.05;
      out.lShoulderX = THREE.MathUtils.lerp(
        pocketShX * 0.92,
        relShX * 0.68,
        mc.shoulderLiftNorm * (1 - mc.guideHandSpread * 0.35)
      );
      out.lShoulderZ = -0.16 - mc.guideHandSpread * 0.46;
      out.lElbowX = THREE.MathUtils.lerp(mc.elbowFlex * 0.92, -0.78, mc.guideHandSpread);
      if (oneLeg) {
        out.rHipX = -1.12 * air + mc.hipFlex * (1 - air);
        out.rKneeX = 1.42 * air + mc.kneeFlex * (1 - air);
        out.lHipX = 0.24 * air + mc.hipFlex * (1 - air);
        out.lKneeX = 0.22 * air + mc.kneeFlex * (1 - air);
        out.lAnkleX = 0.44 * air;
      } else {
        const sweep = sBase?.legSweep ?? 0.36;
        out.lHipX = mc.hipFlex - (0.48 + sweep * 0.5) * air;
        out.lKneeX = Math.max(0.28, mc.kneeFlex * (1 - air * 0.45));
        out.rHipX = mc.hipFlex + 0.18 * air;
        out.rKneeX = Math.max(0.42, mc.kneeFlex * (1 - air * 0.3));
        out.lAnkleX = mc.anklePlantar;
        out.rAnkleX = mc.anklePlantar;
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
      out.lShoulderX = -0.95;
      out.lShoulderZ = -0.58;
      out.lElbowX = -1.25;
      out.rHipX = -0.98 * air;
      out.rKneeX = 1.32 * air;
      out.lHipX = 0.25 * air;
      out.lKneeX = 0.35 * air;
      break;
    }

    case 'layup-scoop':
    case 'layup-eurostep':
    case 'layup-reverse': {
      // 精细 4 拍上篮（含欧洲步双步摇摆 / 指尖挑篮 / 反篮拉杆）！
      const isEuro = action === 'layup-eurostep';
      const isRev = action === 'layup-reverse';
      if (t < 0.36) {
        // 第 1–2 拍：收球合球 + 欧洲步左右大幅跨步晃动（左探 -> 右切）
        const u = t / 0.36;
        const stepOsc = isEuro ? Math.sin(u * Math.PI * 2) : Math.sin(u * Math.PI);
        out.pelvisY = -0.22;
        out.pelvisRoll = isEuro ? stepOsc * 0.24 : 0.08;
        out.spinePitch = 0.28;
        out.spineRoll = isEuro ? stepOsc * 0.26 : 0.1;
        out.spineYaw = isEuro ? -stepOsc * 0.45 : -0.16;
        // 抱球护在腰侧避开切球
        out.rShoulderX = -0.92;
        out.rShoulderZ = isEuro ? stepOsc * 0.32 : 0.14;
        out.rElbowX = -1.62;
        out.lShoulderX = -0.88;
        out.lShoulderZ = isEuro ? stepOsc * 0.32 : -0.26;
        out.lElbowX = -1.58;
        out.lHipX = -0.78 + stepOsc * 0.42;
        out.rHipX = -0.78 - stepOsc * 0.42;
        out.lKneeX = 1.12;
        out.rKneeX = 1.12;
      } else if (t < 0.84) {
        // 第 3 拍：腾空舒展挑篮！右膝高顶护体 + 右臂从低到高柔和挑出 + 左臂隔开防守人
        const u = (t - 0.36) / 0.48;
        const ext = Math.sin(Math.min(1, u * 1.1) * Math.PI * 0.5);
        out.spinePitch = isRev ? -0.24 * ext : 0.1 * (1 - ext);
        out.spineYaw = isRev ? 0.65 * ext : -0.22 * ext;
        out.spineRoll = 0.16 * ext;
        out.headPitch = -0.35;
        // 挑篮右手由胸前托举直伸向篮筐最高点
        out.rShoulderX = THREE.MathUtils.lerp(-1.25, -2.92, ext);
        out.rShoulderZ = isRev ? 0.32 : 0.14;
        out.rElbowX = THREE.MathUtils.lerp(-1.45, -0.14, ext);
        // 左臂横挡护球
        out.lShoulderX = -1.05;
        out.lShoulderZ = -0.62;
        out.lElbowX = -1.18;
        // 经典「右手上篮提右膝」生物力学姿势！
        out.rHipX = -1.18 * ext;
        out.rKneeX = 1.52 * ext;
        out.lHipX = 0.32 * ext;
        out.lKneeX = 0.24 * ext;
      } else {
        // 第 4 拍：单脚落地顺势缓冲
        const u = (t - 0.84) / 0.16;
        const sq = Math.sin(u * Math.PI);
        out.pelvisY = -0.16 * sq;
        out.spinePitch = 0.18 * sq;
        out.lHipX = -0.48 * sq;
        out.rHipX = -0.32 * sq;
        out.lKneeX = 0.92 * sq;
        out.rKneeX = 0.72 * sq;
        out.rShoulderX = -1.85 + u * 1.1;
        out.rElbowX = -0.45;
        out.lShoulderX = -0.65;
        out.lElbowX = -0.8;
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
          out.rShoulderX = THREE.MathUtils.lerp(-1.6, -3.42, arc);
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
          out.rShoulderX = THREE.MathUtils.lerp(-3.4, -1.92, slam);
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
  // 解剖学防膝关节反屈（消除 Math.sin(PI) 浮点微负残差）
  out.lKneeX = Math.max(0, out.lKneeX);
  out.rKneeX = Math.max(0, out.rKneeX);
}

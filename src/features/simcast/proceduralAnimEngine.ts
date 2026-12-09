import * as THREE from 'three';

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
  | 'dribble-crossover'
  | 'dribble-between-legs'
  | 'dribble-hesi'
  | 'dribble-spin'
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
  pelvisY: number;
  pelvisPitch: number;
  pelvisRoll: number;
  pelvisYaw: number;
  // 脊柱独立前倾/后仰、转体、侧倾
  spinePitch: number;
  spineYaw: number;
  spineRoll: number;
  // 头部注视仰角与转向
  headPitch: number;
  headYaw: number;
  // 左臂（肩 3 轴 + 肘屈曲）
  lShoulderX: number;
  lShoulderY: number;
  lShoulderZ: number;
  lElbowX: number;
  // 右臂（肩 3 轴 + 肘屈曲）
  rShoulderX: number;
  rShoulderY: number;
  rShoulderZ: number;
  rElbowX: number;
  // 左腿（髋俯仰/外展 + 膝屈曲）
  lHipX: number;
  lHipZ: number;
  lKneeX: number;
  // 右腿（髋俯仰/外展 + 膝屈曲）
  rHipX: number;
  rHipZ: number;
  rKneeX: number;
}

export const POSE_KEYS: ReadonlyArray<keyof RigPose> = [
  'pelvisY',
  'pelvisPitch',
  'pelvisRoll',
  'pelvisYaw',
  'spinePitch',
  'spineYaw',
  'spineRoll',
  'headPitch',
  'headYaw',
  'lShoulderX',
  'lShoulderY',
  'lShoulderZ',
  'lElbowX',
  'rShoulderX',
  'rShoulderY',
  'rShoulderZ',
  'rElbowX',
  'lHipX',
  'lHipZ',
  'lKneeX',
  'rHipX',
  'rHipZ',
  'rKneeX',
] as const;

export function createZeroPose(): RigPose {
  return {
    pelvisY: 0,
    pelvisPitch: 0,
    pelvisRoll: 0,
    pelvisYaw: 0,
    spinePitch: 0,
    spineYaw: 0,
    spineRoll: 0,
    headPitch: 0,
    headYaw: 0,
    lShoulderX: 0,
    lShoulderY: 0,
    lShoulderZ: -0.08,
    lElbowX: -0.22,
    rShoulderX: 0,
    rShoulderY: 0,
    rShoulderZ: 0.08,
    rElbowX: -0.22,
    lHipX: 0,
    lHipZ: 0,
    lKneeX: 0.06,
    rHipX: 0,
    rHipZ: 0,
    rKneeX: 0.06,
  };
}

export function resetPose(p: RigPose): void {
  p.pelvisY = 0;
  p.pelvisPitch = 0;
  p.pelvisRoll = 0;
  p.pelvisYaw = 0;
  p.spinePitch = 0;
  p.spineYaw = 0;
  p.spineRoll = 0;
  p.headPitch = 0;
  p.headYaw = 0;
  p.lShoulderX = 0;
  p.lShoulderY = 0;
  p.lShoulderZ = -0.08;
  p.lElbowX = -0.22;
  p.rShoulderX = 0;
  p.rShoulderY = 0;
  p.rShoulderZ = 0.08;
  p.rElbowX = -0.22;
  p.lHipX = 0;
  p.lHipZ = 0;
  p.lKneeX = 0.06;
  p.rHipX = 0;
  p.rHipZ = 0;
  p.rKneeX = 0.06;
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
    // 手臂/肘部响应略快于躯干，呈现更凌厉的爆发甩腕与变向节奏
    const hl =
      k === 'lElbowX' || k === 'rElbowX' || k === 'lShoulderX' || k === 'rShoulderX'
        ? halflife * 0.78
        : k === 'pelvisY'
          ? halflife * 0.85
          : halflife;
    outPose[k] = stepCriticalSpring(state[k], target[k], hl, dt);
  }
}

/**
 * 17 关节层级人形篮球骨骼结构（含双肘、双膝、独立骨盆/脊柱/头颈与双手世界坐标挂点！）
 */
export interface ArticulatedRig {
  pelvisPivot: THREE.Group;
  spinePivot: THREE.Group;
  headPivot: THREE.Group;
  leftShoulderPivot: THREE.Group;
  leftElbowPivot: THREE.Group;
  leftHandSocket: THREE.Object3D;
  rightShoulderPivot: THREE.Group;
  rightElbowPivot: THREE.Group;
  rightHandSocket: THREE.Object3D;
  leftHipPivot: THREE.Group;
  leftKneePivot: THREE.Group;
  rightHipPivot: THREE.Group;
  rightKneePivot: THREE.Group;
  torsoMesh: THREE.Mesh;
  hipShortsMesh: THREE.Mesh;
  shortsSlot: THREE.Group;
  headSlot: THREE.Group;
  leftShoeSlot: THREE.Group;
  rightShoeSlot: THREE.Group;
  leftUpperArmMesh: THREE.Mesh;
  leftForeArmMesh: THREE.Mesh;
  leftHandMesh: THREE.Mesh;
  rightUpperArmMesh: THREE.Mesh;
  rightForeArmMesh: THREE.Mesh;
  rightHandMesh: THREE.Mesh;
  torsoMat: THREE.MeshStandardMaterial;
  skinMat: THREE.MeshStandardMaterial;
  headbandMesh: THREE.Mesh;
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
    // 加厚三角肌肩帽与肘关节桥接球，任意扣篮/背后运球均无关节裂缝
    shoulderBall: new THREE.SphereGeometry(0.092, 10, 10),
    upperArm: createAnatomicalLimbGeo(
      [
        [0.0, 0.054],
        [0.25, 0.062],
        [0.58, 0.070],
        [0.85, 0.072],
        [1.0, 0.064],
      ],
      UPPER_ARM_LEN + 0.03,
      12
    ),
    elbowBall: new THREE.SphereGeometry(0.060, 10, 10),
    foreArm: createAnatomicalLimbGeo(
      [
        [0.0, 0.041],
        [0.25, 0.046],
        [0.62, 0.056],
        [0.88, 0.059],
        [1.0, 0.054],
      ],
      FORE_ARM_LEN + 0.03,
      12
    ),
    // 略扁的手掌造型（更贴合握球与封盖轮廓）
    hand: createAnatomicalLimbGeo(
      [
        [0.0, 0.022],
        [0.25, 0.048],
        [0.62, 0.058],
        [0.88, 0.048],
        [1.0, 0.036],
      ],
      0.115,
      10
    ),
  };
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

  // 骨盆球裤槽位（默认程序化圆柱短裤，Sculta athlete-shorts.glb 就绪后全场 20x 无缝热替换！）
  const shortsSlot = new THREE.Group();
  shortsSlot.position.y = -0.02;
  const hipShorts = new THREE.Mesh(geos.hipShorts, shortsMat);
  shortsSlot.add(hipShorts);
  pelvisPivot.add(shortsSlot);

  // 二段可屈膝双腿（髋 -> 大腿 -> 膝关节 -> 小腿/球袜/高帮球鞋）
  const buildLeg = (xOff: number) => {
    const hipPivot = new THREE.Group();
    hipPivot.position.set(xOff, -0.04, 0);

    const thigh = new THREE.Mesh(geos.thigh, shortsMat);
    thigh.position.y = -THIGH_LEN * 0.5;
    hipPivot.add(thigh);

    const kneePivot = new THREE.Group();
    kneePivot.position.set(0, -THIGH_LEN, 0);

    const kneeCap = new THREE.Mesh(geos.kneeCap, skinMat);
    const calf = new THREE.Mesh(geos.calf, skinMat);
    calf.position.y = -0.115;
    const sock = new THREE.Mesh(geos.sock, sockMat);
    sock.position.y = -0.255;

    // 独立球鞋挂载槽位：默认显示程序化回退鞋盒，Sculta sneaker.glb 就绪后一键无损热替换（全场 20x 复用）！
    const shoeSlot = new THREE.Group();
    shoeSlot.position.set(0, -0.382, 0);
    const shoe = new THREE.Mesh(geos.shoe, shoeMat);
    shoe.position.set(0, 0.057, 0.048);
    const sole = new THREE.Mesh(geos.sole, soleMat);
    sole.position.set(0, 0.012, 0.048);
    shoeSlot.add(shoe, sole);

    kneePivot.add(kneeCap, calf, sock, shoeSlot);

    hipPivot.add(kneePivot);
    pelvisPivot.add(hipPivot);
    return { hipPivot, kneePivot, shoeSlot };
  };

  const leftLeg = buildLeg(-0.132);
  const rightLeg = buildLeg(0.132);

  // 独立脊柱与胸腔（允许突破/变向/暴扣/盖帽时上半身独立扭转与后仰！）
  const spinePivot = new THREE.Group();
  spinePivot.position.set(0, 0.08, 0);
  pelvisPivot.add(spinePivot);

  const torsoMat = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    metalness: 0.16,
    roughness: 0.42,
    emissive: primaryColor,
    emissiveIntensity: 0.12,
  });
  const torso = new THREE.Mesh(geos.torso, torsoMat);
  torso.position.y = 0.32;
  torso.rotation.y = Math.PI / 2;
  spinePivot.add(torso);

  const collar = new THREE.Mesh(
    geos.collar,
    new THREE.MeshStandardMaterial({ color: secondaryColor, metalness: 0.55, roughness: 0.3 })
  );
  collar.rotation.x = Math.PI / 2;
  collar.position.y = 0.635;
  spinePivot.add(collar);

  // 独立头颈关节（抬头瞄筐、追踪高抛传球与空中篮板！）
  const headPivot = new THREE.Group();
  headPivot.position.set(0, 0.65, 0);
  spinePivot.add(headPivot);

  const neck = new THREE.Mesh(geos.neck, skinMat);
  neck.position.y = 0.04;
  // 独立头雕挂载槽位：默认显示程序化球形头颅，Sculta athlete-head.glb 就绪后一键热替换（全场 20x 复用）！
  const headSlot = new THREE.Group();
  headSlot.position.set(0, 0.032, 0);
  const head = new THREE.Mesh(geos.head, skinMat);
  head.position.y = 0.178;
  headSlot.add(head);
  const hairCap = new THREE.Mesh(
    geos.hairCap,
    new THREE.MeshStandardMaterial({ color: 0x161414, roughness: 0.85 })
  );
  hairCap.position.y = 0.23;
  const headbandMesh = new THREE.Mesh(
    geos.headband,
    new THREE.MeshStandardMaterial({ color: secondaryColor, roughness: 0.45 })
  );
  headbandMesh.rotation.x = Math.PI / 2;
  headbandMesh.position.y = 0.26;
  headbandMesh.visible = slotIndex % 2 === 0;
  headPivot.add(neck, headSlot, hairCap, headbandMesh);

  // 二段可屈肘双臂（肩 3 轴 -> 上臂 -> 肘关节 -> 前臂/投篮护臂 -> 手掌世界挂点）
  const buildArm = (xOff: number, withSleeve: boolean) => {
    const shoulderPivot = new THREE.Group();
    shoulderPivot.position.set(xOff, 0.58, 0);

    const shoulderBall = new THREE.Mesh(geos.shoulderBall, skinMat);
    const upper = new THREE.Mesh(geos.upperArm, skinMat);
    upper.position.y = -UPPER_ARM_LEN * 0.5;
    shoulderPivot.add(shoulderBall, upper);

    const elbowPivot = new THREE.Group();
    elbowPivot.position.set(0, -UPPER_ARM_LEN, 0);

    const elbowBall = new THREE.Mesh(geos.elbowBall, withSleeve ? sleeveMat : skinMat);
    const fore = new THREE.Mesh(geos.foreArm, withSleeve ? sleeveMat : skinMat);
    fore.position.y = -FORE_ARM_LEN * 0.5;
    const hand = new THREE.Mesh(geos.hand, skinMat);
    hand.position.y = -FORE_ARM_LEN - 0.025;

    const handSocket = new THREE.Object3D();
    handSocket.position.set(0, -FORE_ARM_LEN - 0.06, 0.05);

    elbowPivot.add(elbowBall, fore, hand, handSocket);
    shoulderPivot.add(elbowPivot);
    spinePivot.add(shoulderPivot);
    return { shoulderPivot, elbowPivot, handSocket, upper, fore, hand };
  };

  const leftArm = buildArm(-0.325, slotIndex === 1 || slotIndex === 3);
  const rightArm = buildArm(0.325, slotIndex === 0 || slotIndex === 2);

  return {
    pelvisPivot,
    spinePivot,
    headPivot,
    leftShoulderPivot: leftArm.shoulderPivot,
    leftElbowPivot: leftArm.elbowPivot,
    leftHandSocket: leftArm.handSocket,
    rightShoulderPivot: rightArm.shoulderPivot,
    rightElbowPivot: rightArm.elbowPivot,
    rightHandSocket: rightArm.handSocket,
    leftHipPivot: leftLeg.hipPivot,
    leftKneePivot: leftLeg.kneePivot,
    rightHipPivot: rightLeg.hipPivot,
    rightKneePivot: rightLeg.kneePivot,
    torsoMesh: torso,
    hipShortsMesh: hipShorts,
    shortsSlot,
    headSlot,
    leftShoeSlot: leftLeg.shoeSlot,
    rightShoeSlot: rightLeg.shoeSlot,
    leftUpperArmMesh: leftArm.upper,
    leftForeArmMesh: leftArm.fore,
    leftHandMesh: leftArm.hand,
    rightUpperArmMesh: rightArm.upper,
    rightForeArmMesh: rightArm.fore,
    rightHandMesh: rightArm.hand,
    torsoMat,
    skinMat,
    headbandMesh,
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
  rig.torsoMesh.scale.set(safeWidth, 1, depthFactor);
  rig.shortsSlot.scale.set(0.9 + safeWidth * 0.1, 1, 0.92 + safeWidth * 0.08);
  // 反向微补偿头颅与手掌比例（遵循 3D 建模规范：175cm–224cm 极端身高差下防止头手等比畸变！）
  const headAntiDistort = THREE.MathUtils.clamp(1 / (0.68 + safeHeight * 0.32), 0.86, 1.12);
  rig.headPivot.scale.setScalar(headAntiDistort);

  const shoulderX = 0.325 * (0.55 + safeWidth * 0.45);
  rig.leftShoulderPivot.position.x = -shoulderX;
  rig.rightShoulderPivot.position.x = shoulderX;

  const l1 = UPPER_ARM_LEN * extraArmRatio;
  const l2 = FORE_ARM_LEN * extraArmRatio;
  rig.upperArmLen = l1;
  rig.foreArmLen = l2;

  const applyArmLen = (
    upper: THREE.Mesh,
    elbow: THREE.Group,
    fore: THREE.Mesh,
    hand: THREE.Mesh,
    socket: THREE.Object3D
  ) => {
    upper.scale.set(1, extraArmRatio, 1);
    upper.position.y = -l1 * 0.5;
    elbow.position.y = -l1;
    fore.scale.set(1, extraArmRatio, 1);
    fore.position.y = -l2 * 0.5;
    hand.position.y = -l2 - 0.025;
    socket.position.y = -l2 - 0.06;
  };

  applyArmLen(
    rig.leftUpperArmMesh,
    rig.leftElbowPivot,
    rig.leftForeArmMesh,
    rig.leftHandMesh,
    rig.leftHandSocket
  );
  applyArmLen(
    rig.rightUpperArmMesh,
    rig.rightElbowPivot,
    rig.rightForeArmMesh,
    rig.rightHandMesh,
    rig.rightHandSocket
  );
}

/**
 * 将平滑后的 RigPose 写入 17 关节 Three.js 骨骼层级
 */
export function applyPoseToRig(rig: ArticulatedRig, p: RigPose): void {
  rig.pelvisPivot.position.y = 0.74 + p.pelvisY;
  rig.pelvisPivot.rotation.set(p.pelvisPitch, p.pelvisYaw, p.pelvisRoll);

  rig.spinePivot.rotation.set(p.spinePitch, p.spineYaw, p.spineRoll);
  rig.headPivot.rotation.set(p.headPitch, p.headYaw, 0);

  rig.leftShoulderPivot.rotation.set(p.lShoulderX, p.lShoulderY, p.lShoulderZ);
  rig.leftElbowPivot.rotation.set(p.lElbowX, 0, 0);

  rig.rightShoulderPivot.rotation.set(p.rShoulderX, p.rShoulderY, p.rShoulderZ);
  rig.rightElbowPivot.rotation.set(p.rElbowX, 0, 0);

  rig.leftHipPivot.rotation.set(p.lHipX, 0, p.lHipZ);
  rig.leftKneePivot.rotation.set(Math.max(0, p.lKneeX), 0, 0);

  rig.rightHipPivot.rotation.set(p.rHipX, 0, p.rHipZ);
  rig.rightKneePivot.rotation.set(Math.max(0, p.rKneeX), 0, 0);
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

  // 确保父链世界矩阵是当前帧最新
  rig.spinePivot.updateWorldMatrix(true, false);
  shoulderPivot.getWorldPosition(ikShoulderWorld);
  rig.spinePivot.getWorldQuaternion(ikInvQuat).invert();
  rig.spinePivot.getWorldScale(ikParentScale);

  // 将目标向量转换到脊柱局部空间（默认下垂方向为 -Y，前方为 +Z）
  ikLocalTarget.subVectors(worldTarget, ikShoulderWorld).applyQuaternion(ikInvQuat);
  const scaleAvg = Math.max(0.5, (ikParentScale.x + ikParentScale.y + ikParentScale.z) / 3);
  ikLocalTarget.divideScalar(scaleAvg);

  const l1 = rig.upperArmLen;
  const l2 = rig.foreArmLen + 0.05;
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
}

/**
 * 26 种篮球专项动作的多拍程序化姿态生成器（写入复用对象 `out`，零 GC）
 */
export function evaluateBasketballPose(inp: ActionEvalInput, out: RigPose): void {
  resetPose(out);
  const { action, phase, speed, stridePhase, nowSec, dribblePhase, jumpY, slotIndex } = inp;
  const t = THREE.MathUtils.clamp(phase, 0, 1);

  // 上下半身解耦·下半身步幅扭曲与重心起伏（Stride Warping & Double-Support CoM Dip — 消除滑步！）
  const applyGroundRunLegs = (intensity = 1.0, crouch = 0) => {
    const spFactor = Math.min(1, speed / 7.2) * intensity;
    const strideWarp = THREE.MathUtils.clamp(0.32 + spFactor * 0.68, 0.25, 1.0);
    const s = Math.sin(stridePhase);
    const c = Math.cos(stridePhase);
    out.lHipX = -s * 0.82 * strideWarp * intensity - crouch * 0.44;
    out.rHipX = s * 0.82 * strideWarp * intensity - crouch * 0.44;
    // 生物力学双相屈膝：摆动期提膝高抬，支撑期缓冲微屈，落地瞬时重心下沉
    out.lKneeX = Math.max(0.08, (c > 0 ? c * 1.08 : -c * 0.28) * strideWarp * intensity + crouch);
    out.rKneeX = Math.max(0.08, (c < 0 ? -c * 1.08 : c * 0.28) * strideWarp * intensity + crouch);
    out.pelvisY = -crouch * 0.14 - Math.cos(stridePhase * 2) * 0.032 * spFactor;
    out.pelvisRoll = -s * 0.055 * spFactor;
    out.spinePitch = 0.08 + spFactor * 0.16 + crouch * 0.25;
    out.pelvisYaw = s * 0.12 * spFactor;
    out.spineYaw = -s * 0.14 * spFactor;
  };

  switch (action) {
    case 'idle': {
      const breathe = Math.sin(nowSec * 2.2 + slotIndex);
      out.pelvisY = breathe * 0.012;
      out.lKneeX = 0.14;
      out.rKneeX = 0.14;
      out.lHipX = -0.07;
      out.rHipX = -0.07;
      out.lShoulderX = -0.18 + breathe * 0.05;
      out.rShoulderX = -0.18 - breathe * 0.05;
      out.lElbowX = -0.45;
      out.rElbowX = -0.45;
      break;
    }

    case 'run': {
      if (speed > 0.65) {
        applyGroundRunLegs(1.0, 0.08);
        const s = Math.sin(stridePhase);
        const sp = Math.min(1, speed / 8.0);
        out.lShoulderX = s * 0.78 * sp - 0.12;
        out.rShoulderX = -s * 0.78 * sp - 0.12;
        out.lElbowX = -0.82 - Math.max(0, -s) * 0.45 * sp;
        out.rElbowX = -0.82 - Math.max(0, s) * 0.45 * sp;
      } else {
        const b = Math.sin(nowSec * 2.4 + slotIndex);
        out.lKneeX = 0.18;
        out.rKneeX = 0.18;
        out.lHipX = -0.09;
        out.rHipX = -0.09;
        out.lShoulderX = -0.22 + b * 0.06;
        out.rShoulderX = -0.22 - b * 0.06;
        out.lElbowX = -0.52;
        out.rElbowX = -0.52;
      }
      break;
    }

    case 'defense-slide': {
      // 速度锁定低重心蟹步滑防：移动速度驱动真实脚步开合，静止时保持沉稳防守戒备架势（零原地滑步！）
      const slideAmp = Math.min(1, speed / 4.2);
      const slide = Math.sin(stridePhase * 1.25) * slideAmp;
      const handWave = Math.sin(nowSec * 5.2 + slotIndex) * 0.12;
      out.pelvisY = -0.17 + Math.abs(slide) * 0.028;
      out.pelvisRoll = slide * 0.07;
      out.spinePitch = 0.28;
      out.headPitch = -0.18;
      out.lHipX = -0.52 + slide * 0.24;
      out.rHipX = -0.52 - slide * 0.24;
      out.lHipZ = -0.26 - Math.max(0, slide) * 0.18;
      out.rHipZ = 0.26 + Math.max(0, -slide) * 0.18;
      out.lKneeX = 0.92 + Math.abs(slide) * 0.14;
      out.rKneeX = 0.92 + Math.abs(slide) * 0.14;
      out.lShoulderX = -0.85 + handWave;
      out.rShoulderX = -0.85 - handWave;
      out.lShoulderZ = -0.68;
      out.rShoulderZ = 0.68;
      out.lElbowX = -0.62;
      out.rElbowX = -0.62;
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
      // 锁相推进运球：右手随 dribblePhase 上下按压篮球，左手前伸护球！
      applyGroundRunLegs(0.95, 0.18);
      const push = Math.sin(dribblePhase); // +1 高位接球，-1 向下拍球
      out.spineYaw = 0.18;
      out.rShoulderX = -0.78 - push * 0.24;
      out.rShoulderZ = 0.18;
      out.rElbowX = -1.12 + push * 0.45;
      // 护球臂横挡在身体斜前方
      out.lShoulderX = -0.72;
      out.lShoulderZ = -0.44;
      out.lElbowX = -1.25;
      break;
    }

    case 'dribble-crossover': {
      // 艾弗森/欧文式大幅体前变向过人（Killer Crossover）：
      // 低重心左右猛烈摆肩晃动，左右手交替向下拍球完成 V 字换手！
      const cross = Math.sin(dribblePhase * 0.5); // -1 左侧，+1 右侧
      const bounce = Math.abs(Math.cos(dribblePhase * 0.5));
      applyGroundRunLegs(0.55, 0.42);
      out.pelvisY = -0.21 + bounce * 0.04;
      out.pelvisRoll = cross * 0.18;
      out.spinePitch = 0.34;
      out.spineRoll = cross * 0.28; // 极具欺骗性的大幅沉肩假动作！
      out.spineYaw = -cross * 0.42;
      out.headPitch = -0.2;
      out.lHipZ = -0.24;
      out.rHipZ = 0.24;
      out.lKneeX = 0.96 - cross * 0.18;
      out.rKneeX = 0.96 + cross * 0.18;
      out.lShoulderX = -0.95 + cross * 0.38;
      out.rShoulderX = -0.95 - cross * 0.38;
      out.lShoulderZ = -0.18 + cross * 0.32;
      out.rShoulderZ = 0.18 + cross * 0.32;
      out.lElbowX = -1.15 + Math.max(0, -cross) * 0.55;
      out.rElbowX = -1.15 + Math.max(0, cross) * 0.55;
      break;
    }

    case 'dribble-between-legs': {
      // 胯下急停变向：大弓箭步劈叉 + 躯干下压 + 单手探入胯下切球！
      const side = Math.sin(dribblePhase * 0.5);
      out.pelvisY = -0.26;
      out.spinePitch = 0.42;
      out.spineYaw = side * 0.38;
      out.spineRoll = side * 0.18;
      out.headPitch = -0.25;
      out.lHipX = -0.95;
      out.rHipX = 0.48;
      out.lHipZ = -0.18;
      out.rHipZ = 0.18;
      out.lKneeX = 1.18;
      out.rKneeX = 0.62;
      out.lShoulderX = -0.82 - side * 0.35;
      out.rShoulderX = -0.82 + side * 0.35;
      out.lElbowX = -0.85;
      out.rElbowX = -0.85;
      break;
    }

    case 'dribble-hesi': {
      // 拜佛犹豫步（Hesitation Fake）：身体骤然抬高装投篮，随后瞬间下沉加速！
      const fakeRise = Math.sin(t * Math.PI);
      applyGroundRunLegs(0.5, 0.34 - fakeRise * 0.24);
      out.pelvisY = -0.18 + fakeRise * 0.16;
      out.spinePitch = 0.26 - fakeRise * 0.28;
      out.headPitch = -0.28 * fakeRise;
      out.rShoulderX = -0.95 - fakeRise * 0.92;
      out.rElbowX = -1.35;
      out.lShoulderX = -0.85 - fakeRise * 0.72;
      out.lElbowX = -1.25;
      break;
    }

    case 'dribble-spin': {
      // 360° 转身过人（Spin Move）：骨盆与脊柱连贯整圈旋转，双臂收拢护球！
      applyGroundRunLegs(0.65, 0.34);
      out.pelvisYaw = t * Math.PI * 2;
      out.spinePitch = 0.28;
      out.spineRoll = 0.16;
      out.rShoulderX = -0.92;
      out.rShoulderZ = -0.22;
      out.rElbowX = -1.52;
      out.lShoulderX = -0.82;
      out.lShoulderZ = -0.45;
      out.lElbowX = -1.3;
      break;
    }

    case 'shoot-jumper':
    case 'shoot-ft': {
      // 标准三段跳投 / 罚球：蓄力下沉 -> 举球瞄准 -> 空中最高点压腕拨球（鹅颈随挥）
      const isFt = action === 'shoot-ft';
      if (t < 0.26) {
        const u = t / 0.26;
        out.pelvisY = -0.16 * u;
        out.spinePitch = 0.16 * u;
        out.lHipX = -0.45 * u;
        out.rHipX = -0.45 * u;
        out.lKneeX = 0.85 * u;
        out.rKneeX = 0.85 * u;
        out.rShoulderX = -1.25 * u;
        out.lShoulderX = -1.18 * u;
        out.rElbowX = -1.65 * u;
        out.lElbowX = -1.55 * u;
      } else if (t < 0.62) {
        const u = (t - 0.26) / 0.36;
        out.pelvisY = THREE.MathUtils.lerp(-0.16, 0.03, u);
        out.spinePitch = THREE.MathUtils.lerp(0.14, -0.06, u);
        out.headPitch = -0.24;
        // 投篮臂从屈肘举到额前逐渐伸直拨腕，辅助手扶球随后自然打开
        out.rShoulderX = THREE.MathUtils.lerp(-1.55, -2.62, u);
        out.rShoulderZ = 0.06;
        out.rElbowX = THREE.MathUtils.lerp(-1.68, -0.28, u);
        out.lShoulderX = THREE.MathUtils.lerp(-1.48, -2.18, u);
        out.lShoulderZ = -0.14 - u * 0.16;
        out.lElbowX = THREE.MathUtils.lerp(-1.52, -0.78, u);
        out.lKneeX = isFt ? 0.14 : 0.22;
        out.rKneeX = isFt ? 0.14 : 0.16;
      } else {
        // 随挥保持（Follow-through Goose Neck）+ 柔和落地屈膝
        const u = (t - 0.62) / 0.38;
        const land = u > 0.55 ? Math.sin(((u - 0.55) / 0.45) * Math.PI) : 0;
        out.pelvisY = -land * 0.12;
        out.spinePitch = -0.05 + land * 0.12;
        out.headPitch = -0.2;
        out.rShoulderX = -2.55 + u * 0.35;
        out.rElbowX = -0.18;
        out.lShoulderX = -2.0 + u * 0.6;
        out.lShoulderZ = -0.28;
        out.lElbowX = -0.72;
        out.lKneeX = 0.18 + land * 0.62;
        out.rKneeX = 0.16 + land * 0.62;
        out.lHipX = -land * 0.32;
        out.rHipX = -land * 0.32;
      }
      break;
    }

    case 'shoot-stepback':
    case 'shoot-fadeaway': {
      // 东契奇后撤步 / 科比翻身后仰：明显后仰躯干 + 前腿踢腿平衡（Dirk/Kobe Kick）+ 高点出手！
      const isFade = action === 'shoot-fadeaway';
      const air = Math.sin(Math.min(1, t * 1.25) * Math.PI);
      out.pelvisY = t < 0.22 ? -0.18 : 0;
      out.spinePitch = -0.18 - air * (isFade ? 0.34 : 0.22);
      out.spineYaw = isFade ? -0.32 * air : -0.14 * air;
      out.headPitch = -0.12;
      out.rShoulderX = THREE.MathUtils.lerp(-1.45, -2.72, Math.min(1, t * 1.55));
      out.rElbowX = THREE.MathUtils.lerp(-1.7, -0.22, Math.min(1, t * 1.5));
      out.lShoulderX = THREE.MathUtils.lerp(-1.35, -2.15, Math.min(1, t * 1.4));
      out.lElbowX = THREE.MathUtils.lerp(-1.55, -0.75, Math.min(1, t * 1.4));
      // 后仰标志性单腿前伸平衡
      out.lHipX = -0.68 * air;
      out.lKneeX = 0.35 * air;
      out.rHipX = 0.22 * air;
      out.rKneeX = 0.58 * air;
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

  // 若在空中且非地上跑动，确保骨盆不再叠地面的下蹲偏移造成浮空错位
  if (jumpY > 0.12 && out.pelvisY < 0) {
    out.pelvisY *= 0.25;
  }
  // 解剖学防膝关节反屈（消除 Math.sin(PI) 浮点微负残差）
  out.lKneeX = Math.max(0, out.lKneeX);
  out.rKneeX = Math.max(0, out.rKneeX);
}

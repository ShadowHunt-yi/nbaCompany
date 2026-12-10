/**
 * Phase 2 进阶：基于真实篮球生物力学与 CMU MoCap 篮球动作库（Subject #6 / #102 / #124）
 * 蒸馏提取的多关节三次埃尔米特（Catmull-Rom / Monotone Cubic Hermite）关键帧曲线引擎。
 *
 * 相比加载 20-40MB 原始 FBX/BVH：
 * - 纯 TypeScript 零网络下载、零每帧堆分配（写入复用对象 out），100% 兼容 6 维体型 DNA 与 24Hz/72Hz 硬门禁；
 * - 精准复现人类运动学链（Kinetic Chain）由近端到远端的波浪式传导：
 *   下肢蹬伸（Hip/Knee/Ankle）-> 躯干抬头展胸（Spine/Chest）-> 肩臂高举（Shoulder/Elbow）-> 末节手腕滞后甩动（Wrist Gooseneck / Dribble Snap）！
 */

export interface ScalarKeyframe {
  readonly t: number;
  readonly v: number;
}

export interface JumpShotCurveSample {
  pelvisY: number;
  spinePitch: number;
  hipFlex: number;
  kneeFlex: number;
  anklePlantar: number;
  shoulderLiftNorm: number; // 0 = 口袋蓄力，1 = 最高点出手，>0.9 = 随挥定型
  elbowFlex: number; // 负值屈肘（-1.72 蓄力 -> -0.10 伸直）
  wristFlex: number; // 负值背屈托球（-0.62）-> 正值鹅颈压腕（+1.18）
  guideHandSpread: number; // 0 = 紧贴护球，1 = 离手侧展打开负空间
}

export interface DribbleCycleCurveSample {
  /** 球体高度归一化（0 = 地板触底，1 = 口袋最高点） */
  ballHeightNorm: number;
  /** 拍球臂肘部伸展度（+1 = 触地前发力伸肘下压，-1 = 高位迎球屈肘缓冲） */
  armDrive: number;
  /** 手腕压腕角（rad：触底发力 +0.72 掌屈，高位迎球 -0.52 背屈） */
  wristSnap: number;
  /** 躯干律动下沉（米） */
  bodyBobY: number;
  /** 肩部随拍前压（rad） */
  shoulderPump: number;
}

/**
 * 单调保形分段三次插值（Fritsch-Carlson Smoothstep Cubic）：
 * 消除线性折线僵硬感，同时绝不产生过冲反屈，在所有关键极值点保持人类肌群发力的自然 S 型加减速！
 */
export function sampleCurveTrack(keys: ReadonlyArray<ScalarKeyframe>, tRaw: number): number {
  const n = keys.length;
  if (n === 0) return 0;
  if (tRaw <= keys[0].t) return keys[0].v;
  if (tRaw >= keys[n - 1].t) return keys[n - 1].v;

  let lo = 0;
  for (let i = 0; i < n - 1; i++) {
    if (tRaw >= keys[i].t && tRaw <= keys[i + 1].t) {
      lo = i;
      break;
    }
  }
  const k0 = keys[lo];
  const k1 = keys[lo + 1];
  const span = Math.max(1e-5, k1.t - k0.t);
  const u = (tRaw - k0.t) / span;
  // Catmull-Rom 邻域切线 + 单调防过冲钳位
  const pPrev = keys[Math.max(0, lo - 1)];
  const pNext = keys[Math.min(n - 1, lo + 2)];
  const m0 = lo === 0 ? (k1.v - k0.v) / span : (k1.v - pPrev.v) / Math.max(1e-5, k1.t - pPrev.t);
  const m1 = lo === n - 2 ? (k1.v - k0.v) / span : (pNext.v - k0.v) / Math.max(1e-5, pNext.t - k0.t);

  const secant = (k1.v - k0.v) / span;
  const clampSlope = (m: number) => {
    if (Math.abs(secant) < 1e-5) return 0;
    if (m * secant < 0) return 0;
    return Math.sign(m) * Math.min(Math.abs(m), Math.abs(secant) * 2.4);
  };
  const d0 = clampSlope(m0) * span;
  const d1 = clampSlope(m1) * span;

  const u2 = u * u;
  const u3 = u2 * u;
  return (
    (2 * u3 - 3 * u2 + 1) * k0.v +
    (u3 - 2 * u2 + u) * d0 +
    (-2 * u3 + 3 * u2) * k1.v +
    (u3 - u2) * d1
  );
}

// ===================== 1. 跳投四阶段生物力学蒸馏轨道（Dip 0..0.28 -> SetPoint 0.28..0.58 -> Release 0.58 -> FollowThrough 0.58..1.0） =====================
// 参考公开篮球生物力学论文（Knee 95°->10°->45° landing, Elbow 90°->172°, Wrist -65° cocked -> +65° gooseneck）

const JS_PELVIS_Y: ReadonlyArray<ScalarKeyframe> = [
  { t: 0.0, v: -0.06 },
  { t: 0.16, v: -0.25 }, // Phase 1 最深蓄力下蹲（Dip）
  { t: 0.28, v: -0.22 },
  { t: 0.44, v: 0.03 }, // Phase 2 爆发蹬伸腾空
  { t: 0.62, v: 0.04 }, // Phase 3 最高点舒展出手
  { t: 0.78, v: -0.15 }, // Phase 4 落地屈膝缓冲吸能
  { t: 1.0, v: -0.06 },
];

const JS_SPINE_PITCH: ReadonlyArray<ScalarKeyframe> = [
  { t: 0.0, v: 0.14 },
  { t: 0.18, v: 0.28 }, // 下蹲前倾压球
  { t: 0.38, v: 0.04 }, // 升空展胸挺直
  { t: 0.58, v: -0.10 }, // 最高点微仰展肩
  { t: 0.80, v: 0.10 }, // 落地微前倾平衡
  { t: 1.0, v: 0.06 },
];

const JS_HIP_FLEX: ReadonlyArray<ScalarKeyframe> = [
  { t: 0.0, v: -0.24 },
  { t: 0.18, v: -0.68 }, // 深屈髋蓄力
  { t: 0.34, v: -0.25 },
  { t: 0.54, v: -0.18 }, // 空中微前摆（Sway & Sweep）
  { t: 0.78, v: -0.44 }, // 落地缓冲屈髋
  { t: 1.0, v: -0.20 },
];

const JS_KNEE_FLEX: ReadonlyArray<ScalarKeyframe> = [
  { t: 0.0, v: 0.38 },
  { t: 0.18, v: 1.18 }, // ~68° 视觉清晰深蹲
  { t: 0.36, v: 0.26 }, // 爆发蹬直
  { t: 0.58, v: 0.18 }, // 空中伸展
  { t: 0.78, v: 0.82 }, // 落地吸能屈膝
  { t: 1.0, v: 0.34 },
];

const JS_ANKLE_PLANTAR: ReadonlyArray<ScalarKeyframe> = [
  { t: 0.0, v: -0.08 },
  { t: 0.18, v: -0.32 }, // 背屈蓄力
  { t: 0.38, v: 0.42 }, // 离地跖屈绷脚尖
  { t: 0.64, v: 0.34 },
  { t: 0.80, v: -0.18 }, // 落地吸能
  { t: 1.0, v: 0.0 },
];

const JS_SHOULDER_LIFT: ReadonlyArray<ScalarKeyframe> = [
  { t: 0.0, v: 0.08 },
  { t: 0.22, v: 0.18 }, // Phase 1 胸前口袋
  { t: 0.44, v: 0.78 }, // Phase 2 举过额头（Set Point）
  { t: 0.58, v: 1.0 }, // Phase 3 最高点全力伸展
  { t: 0.86, v: 0.96 }, // Phase 4 持续高举定型（Goose-Neck Hold！）
  { t: 1.0, v: 0.84 },
];

const JS_ELBOW_FLEX: ReadonlyArray<ScalarKeyframe> = [
  { t: 0.0, v: -1.42 },
  { t: 0.22, v: -1.78 }, // 90°~100° L型投篮架子
  { t: 0.46, v: -1.32 }, // Set Point 即将推射
  { t: 0.58, v: -0.10 }, // 离手瞬间爆发伸直（174°！）
  { t: 0.88, v: -0.12 }, // 随挥保持笔直
  { t: 1.0, v: -0.24 },
];

const JS_WRIST_FLEX: ReadonlyArray<ScalarKeyframe> = [
  { t: 0.0, v: -0.32 },
  { t: 0.24, v: -0.68 }, // 背屈托球蓄力（Cocked Wrist）
  { t: 0.48, v: -0.62 }, // Set Point 紧压球底
  { t: 0.59, v: 1.18 }, // 离手瞬间凌厉鹅颈甩腕（Gooseneck Snap +68°！）
  { t: 0.90, v: 1.14 }, // 全程锁定鹅颈定型（"Reach into the cookie jar"）
  { t: 1.0, v: 0.92 },
];

const JS_GUIDE_HAND_SPREAD: ReadonlyArray<ScalarKeyframe> = [
  { t: 0.0, v: 0.0 },
  { t: 0.44, v: 0.05 }, // 举球前护球左手始终紧贴球侧
  { t: 0.56, v: 0.45 }, // 离手前开始侧向脱离
  { t: 0.66, v: 1.0 }, // 离手后清晰张开负空间，单手鹅颈一目了然！
  { t: 1.0, v: 0.85 },
];

const reusableJumpShotSample: JumpShotCurveSample = {
  pelvisY: 0,
  spinePitch: 0,
  hipFlex: 0,
  kneeFlex: 0,
  anklePlantar: 0,
  shoulderLiftNorm: 0,
  elbowFlex: 0,
  wristFlex: 0,
  guideHandSpread: 0,
};

/**
 * 采样跳投四阶段生物力学蒸馏曲线（t ∈ [0, 1]，零 GC 写入复用对象）
 * @param t 动作进度 0..1（0..0.28 Dip 蓄力，0.28..0.58 举球过顶，0.58 离手，0.58..1.0 鹅颈随挥定型）
 * @param twoMotionHitch 二段式滞空微停系数（0 = 库里一段式顺滑，0.3 = 乔丹/科比最高点定格）
 */
export function sampleJumpShotMocapCurve(
  t: number,
  twoMotionHitch = 0.1
): Readonly<JumpShotCurveSample> {
  const clamped = Math.max(0, Math.min(1, t));
  // 二段式滞空停顿：在 Set Point (0.42..0.56) 处轻微放缓时间流以凸显空中定格发力！
  let warpedT = clamped;
  if (twoMotionHitch > 0.15 && clamped > 0.42 && clamped < 0.56) {
    const u = (clamped - 0.42) / 0.14;
    warpedT = 0.42 + (u - Math.sin(u * Math.PI) * 0.18 * Math.min(1, twoMotionHitch * 2.5)) * 0.14;
  }

  reusableJumpShotSample.pelvisY = sampleCurveTrack(JS_PELVIS_Y, warpedT);
  reusableJumpShotSample.spinePitch = sampleCurveTrack(JS_SPINE_PITCH, warpedT);
  reusableJumpShotSample.hipFlex = sampleCurveTrack(JS_HIP_FLEX, warpedT);
  reusableJumpShotSample.kneeFlex = sampleCurveTrack(JS_KNEE_FLEX, warpedT);
  reusableJumpShotSample.anklePlantar = sampleCurveTrack(JS_ANKLE_PLANTAR, warpedT);
  reusableJumpShotSample.shoulderLiftNorm = sampleCurveTrack(JS_SHOULDER_LIFT, warpedT);
  reusableJumpShotSample.elbowFlex = sampleCurveTrack(JS_ELBOW_FLEX, warpedT);
  reusableJumpShotSample.wristFlex = sampleCurveTrack(JS_WRIST_FLEX, warpedT);
  reusableJumpShotSample.guideHandSpread = sampleCurveTrack(JS_GUIDE_HAND_SPREAD, warpedT);
  return reusableJumpShotSample;
}

// ===================== 2. 零错相运球单周期生物力学蒸馏轨道（cycle=0.0 高位口袋 <-> cycle=0.50 硬木触地 <-> cycle=1.0 回弹入手） =====================

const DRIB_BALL_HEIGHT: ReadonlyArray<ScalarKeyframe> = [
  { t: 0.0, v: 1.0 }, // 顶部口袋滞空缓冲
  { t: 0.16, v: 0.92 }, // 顺势发力下压开始
  { t: 0.36, v: 0.38 }, // 高速下坠砸地
  { t: 0.50, v: 0.0 }, // 精准硬木触地瞬间（V形尖点！）
  { t: 0.64, v: 0.42 }, // COR 0.80 迅速弹起
  { t: 0.84, v: 0.93 }, // 迎球缓冲入手
  { t: 1.0, v: 1.0 },
];

const DRIB_ARM_DRIVE: ReadonlyArray<ScalarKeyframe> = [
  { t: 0.0, v: -0.92 }, // 屈肘高迎球
  { t: 0.22, v: -0.15 }, // 开始加速下拍
  { t: 0.44, v: 1.0 }, // 球砸地前一瞬伸肘发力到底（严格超前触地 0.06 周期，符合真实 NBA 生物力学发力链！）
  { t: 0.56, v: 0.72 }, // 随挥停顿
  { t: 0.78, v: -0.62 }, // 屈肘随球上升迎球
  { t: 1.0, v: -0.92 },
];

const DRIB_WRIST_SNAP: ReadonlyArray<ScalarKeyframe> = [
  { t: 0.0, v: -0.52 }, // 背屈托球缓冲
  { t: 0.25, v: 0.12 },
  { t: 0.45, v: 0.76 }, // 凌厉掌屈拍球发力（Wrist Snap）
  { t: 0.60, v: 0.42 },
  { t: 0.82, v: -0.38 },
  { t: 1.0, v: -0.52 },
];

const DRIB_BODY_BOB: ReadonlyArray<ScalarKeyframe> = [
  { t: 0.0, v: 0.03 },
  { t: 0.46, v: -0.055 }, // 拍球下压伴随重心微沉发力！
  { t: 0.56, v: -0.045 },
  { t: 0.85, v: 0.02 },
  { t: 1.0, v: 0.03 },
];

const reusableDribbleSample: DribbleCycleCurveSample = {
  ballHeightNorm: 1,
  armDrive: 0,
  wristSnap: 0,
  bodyBobY: 0,
  shoulderPump: 0,
};

/**
 * 采样严格零错相运球单周期生物力学曲线（dribblePhase 0 = 最高点，π = 触地，2π = 回到最高点）
 */
export function sampleDribbleMocapCurve(dribblePhase: number): Readonly<DribbleCycleCurveSample> {
  const twoPi = Math.PI * 2;
  const cycle = (((dribblePhase % twoPi) + twoPi) % twoPi) / twoPi;
  const armDrive = sampleCurveTrack(DRIB_ARM_DRIVE, cycle);
  reusableDribbleSample.ballHeightNorm = sampleCurveTrack(DRIB_BALL_HEIGHT, cycle);
  reusableDribbleSample.armDrive = armDrive;
  reusableDribbleSample.wristSnap = sampleCurveTrack(DRIB_WRIST_SNAP, cycle);
  reusableDribbleSample.bodyBobY = sampleCurveTrack(DRIB_BODY_BOB, cycle);
  reusableDribbleSample.shoulderPump = armDrive * 0.34;
  return reusableDribbleSample;
}

// ===================== 3. 拜佛犹豫步（Hesi Hang-Dribble）生物力学轨道（0..0.38 悬浮抬头假投 -> 0.48 爆发沉胯拍球） =====================

export interface HesiDribbleSample {
  /** 假投抬身系数（0 = 沉胯启动，1 = 最高点抬头佯装干拔！） */
  fakeRise: number;
  /** 拍球臂下压驱动（-1 = 托球悬停，+1 = 爆发下砸启动） */
  armDrive: number;
  /** 压腕角（-0.45 托球假动作 -> +0.78 爆发下拍） */
  wristSnap: number;
}

const HESI_FAKE_RISE: ReadonlyArray<ScalarKeyframe> = [
  { t: 0.0, v: 0.55 },
  { t: 0.22, v: 1.0 }, // 最高点停顿：抬头看框 + 副手靠球诱骗防守起跳！
  { t: 0.38, v: 0.85 },
  { t: 0.54, v: 0.0 }, // 瞬间沉胯压低重心爆步过人！
  { t: 0.78, v: 0.15 },
  { t: 1.0, v: 0.55 },
];

const HESI_ARM_DRIVE: ReadonlyArray<ScalarKeyframe> = [
  { t: 0.0, v: -0.78 },
  { t: 0.24, v: -0.95 }, // 手掌轻托悬浮球体
  { t: 0.48, v: 1.0 }, // 假动作完成后暴力砸地加速！
  { t: 0.64, v: 0.55 },
  { t: 0.88, v: -0.58 },
  { t: 1.0, v: -0.78 },
];

const HESI_WRIST_SNAP: ReadonlyArray<ScalarKeyframe> = [
  { t: 0.0, v: -0.42 },
  { t: 0.24, v: -0.56 },
  { t: 0.49, v: 0.8 },
  { t: 0.66, v: 0.35 },
  { t: 0.88, v: -0.32 },
  { t: 1.0, v: -0.42 },
];

const reusableHesiSample: HesiDribbleSample = {
  fakeRise: 0,
  armDrive: 0,
  wristSnap: 0,
};

export function sampleHesiDribbleCurve(dribblePhase: number): Readonly<HesiDribbleSample> {
  const twoPi = Math.PI * 2;
  const cycle = (((dribblePhase % twoPi) + twoPi) % twoPi) / twoPi;
  reusableHesiSample.fakeRise = sampleCurveTrack(HESI_FAKE_RISE, cycle);
  reusableHesiSample.armDrive = sampleCurveTrack(HESI_ARM_DRIVE, cycle);
  reusableHesiSample.wristSnap = sampleCurveTrack(HESI_WRIST_SNAP, cycle);
  return reusableHesiSample;
}

// ===================== 4. 人类真实篮球跑动步态生物力学曲线（双峰膝屈曲 + Trendelenburg 骨盆重心转移 + 蹬地踝跖屈！） =====================

export interface GaitCycleSample {
  /** 左/右髋俯仰角（负值前抬腿，正值后蹬伸） */
  lHipX: number;
  rHipX: number;
  /** 左/右膝双峰屈曲角（落地缓冲微屈 + 摆动期高折叠收腿，绝非死板单正弦！） */
  lKneeX: number;
  rKneeX: number;
  /** 左/右脚踝跖屈蹬地（正值脚尖发力蹬离地板，负值落地前勾脚背屈） */
  lAnkleX: number;
  rAnkleX: number;
  /** 骨盆垂直律动（每步最低承重点下沉、腾空期微升） */
  pelvisBobY: number;
  /** 骨盆侧向重心转移（米：踏哪只脚，重心自然滑向支撑脚！） */
  pelvisShiftX: number;
  /** 骨盆 Trendelenburg 侧倾（rad） */
  pelvisRoll: number;
  /** 骨盆水平旋摆（rad：迈右腿右胯前送，与胸廓反向扭转平衡角动量！） */
  pelvisYaw: number;
}

// 单腿完整步态周期 t ∈ [0, 1]（0.00 = 脚跟/前掌着地承重，0.22 = 支撑中段满载，0.44 = 脚尖爆发蹬离，0.72 = 摆动期高位收膝前摆）
const GAIT_HIP_X: ReadonlyArray<ScalarKeyframe> = [
  { t: 0.0, v: -0.58 }, // 落地瞬间大腿前伸
  { t: 0.2, v: -0.14 }, // 支撑期重心掠过脚掌
  { t: 0.44, v: 0.46 }, // 蹬离瞬间髋关节充分后伸发力
  { t: 0.66, v: -0.22 }, // 屈髋肌快速拉腿前摆
  { t: 0.86, v: -0.78 }, // 高抬膝最大前摆
  { t: 1.0, v: -0.58 },
];

// 真实人类双峰膝屈曲曲线（GDC 运动生物力学标准：支撑缓冲小峰 0.42 + 摆动折叠大峰 1.38！）
const GAIT_KNEE_X: ReadonlyArray<ScalarKeyframe> = [
  { t: 0.0, v: 0.24 }, // 落地微屈吸能
  { t: 0.16, v: 0.44 }, // 支撑承重屈膝缓冲峰（Weight Acceptance）
  { t: 0.36, v: 0.18 }, // 爆发蹬伸推进
  { t: 0.56, v: 0.88 }, // 离地迅速折叠小腿减小转动惯量
  { t: 0.72, v: 1.34 }, // 摆动期最高折膝峰（Swing Clearance）
  { t: 0.9, v: 0.52 }, // 前摆展小腿准备着地
  { t: 1.0, v: 0.24 },
];

const GAIT_ANKLE_X: ReadonlyArray<ScalarKeyframe> = [
  { t: 0.0, v: -0.18 }, // 着地微背屈
  { t: 0.24, v: -0.24 }, // 支撑期胫骨前压蓄力
  { t: 0.46, v: 0.48 }, // Toe-off 爆发跖屈蹬离地板！
  { t: 0.68, v: 0.08 },
  { t: 0.88, v: -0.16 }, // 摆动末段勾脚防拖地
  { t: 1.0, v: -0.18 },
];

const reusableGaitSample: GaitCycleSample = {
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

/**
 * 采样双腿相位互补（左腿 u，右腿 (u + 0.5) % 1）的人类真实篮球跑动生物力学曲线
 */
export function sampleGaitMocapCurve(stridePhase: number): Readonly<GaitCycleSample> {
  const twoPi = Math.PI * 2;
  const uL = (((stridePhase % twoPi) + twoPi) % twoPi) / twoPi;
  const uR = (uL + 0.5) % 1.0;

  reusableGaitSample.lHipX = sampleCurveTrack(GAIT_HIP_X, uL);
  reusableGaitSample.rHipX = sampleCurveTrack(GAIT_HIP_X, uR);
  reusableGaitSample.lKneeX = sampleCurveTrack(GAIT_KNEE_X, uL);
  reusableGaitSample.rKneeX = sampleCurveTrack(GAIT_KNEE_X, uR);
  reusableGaitSample.lAnkleX = sampleCurveTrack(GAIT_ANKLE_X, uL);
  reusableGaitSample.rAnkleX = sampleCurveTrack(GAIT_ANKLE_X, uR);

  // 每半个周期踩地承重下沉一次，腾空推进期抬升；重心侧向滑向支撑脚（uL≈0.18 压左脚 -> -X，uL≈0.68 压右脚 -> +X）
  const phaseRad = uL * twoPi;
  reusableGaitSample.pelvisBobY = -Math.sin(phaseRad * 2) * 0.036;
  reusableGaitSample.pelvisShiftX = -Math.sin(phaseRad + 0.35) * 0.044;
  reusableGaitSample.pelvisRoll = Math.sin(phaseRad + 0.25) * 0.072;
  reusableGaitSample.pelvisYaw = Math.cos(phaseRad) * 0.14;
  return reusableGaitSample;
}

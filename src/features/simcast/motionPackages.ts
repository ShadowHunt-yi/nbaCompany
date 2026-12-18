import * as THREE from 'three';
import type {
  CelebrationStyleId,
  FrustrationStyleId,
  StarShotTiming,
  StarSignaturePack,
  TakeoffFoot,
} from './starSignaturePacks';

export type {
  CelebrationStyleId,
  FrustrationStyleId,
  StarShotTiming,
  StarSignaturePack,
  TakeoffFoot,
};

/**
 * NBA 2K 风格签名动作包体系：
 * 1. 10 大运球风格（Dribble Style）—— 决定推进姿态、运球频率、重心低度、护球臂与启动爆发
 * 2. 8 大招牌运球包（Signature Dribble Package）—— 真实重力 V 形触地反弹 + 弹性压扁形变 + 左右/胯下/背后/撤步/拜佛/陀螺轨迹
 * 3. 36 种组合投篮包（6 Base 起跳底座 × 6 Upper Release 上肢出手）—— 决定真实起跳高度、滞空二段、手腕压腕、出手点与弧度
 * 4. 身体对抗参数（Contact Profile）—— 驱动突破挤撞、掩护撞墙、低位背身凿击与卡位顶人
 */

export type DribbleStyleId =
  | 'curry-quick'
  | 'kyrie-shifty'
  | 'harden-rhythm'
  | 'luka-decel'
  | 'lebron-power'
  | 'giannis-stride'
  | 'kd-high-cross'
  | 'iverson-wide'
  | 'jokic-deliberate'
  | 'fundamental-pro';

export type DribblePackageId =
  | 'sizeup-rapid'
  | 'killer-crossover'
  | 'between-legs-snap'
  | 'behind-back-escape'
  | 'hesi-shamgod'
  | 'power-spin'
  | 'stepback-escape'
  | 'in-and-out';

export type JumpShotBaseId =
  | 'quick-one-motion'
  | 'high-apex-two-motion'
  | 'wide-stepback'
  | 'one-leg-flamingo'
  | 'set-grounded'
  | 'balanced-wing';

export type JumpShotUpperId =
  | 'low-chest-flick'
  | 'high-overhead-sniper'
  | 'classic-elbow-90'
  | 'sling-catapult'
  | 'push-wide'
  | 'fade-high-follow';

export interface DribbleStyleSpec {
  readonly id: DribbleStyleId;
  readonly labelZh: string;
  /** 每秒标准运球拍数（库里/欧文 2.8–3.1 Hz；东契奇/约基奇 1.9–2.1 Hz） */
  readonly dribbleHz: number;
  /** 持球低重心下蹲深度 (m) */
  readonly crouchDepth: number;
  /** 球反弹至手掌口袋最高高度 (m) */
  readonly pocketHeight: number;
  /** 运球横向变向摆幅 (m) */
  readonly lateralWidth: number;
  /** 护球非运球手臂张开格挡角 (rad) */
  readonly offArmGuard: number;
  /** 躯干前倾俯角 (rad) */
  readonly leanPitch: number;
  /** 默认偏好的招牌运球包序列 */
  readonly signaturePackages: readonly [DribblePackageId, DribblePackageId];
}

export interface DribblePackageSpec {
  readonly id: DribblePackageId;
  readonly labelZh: string;
  /** 对应的骨骼动作枚举 */
  readonly animAction:
    | 'dribble-sizeup'
    | 'dribble-crossover'
    | 'dribble-between-legs'
    | 'dribble-behind-back'
    | 'dribble-hesi'
    | 'dribble-spin'
    | 'dribble-stepback-escape'
    | 'dribble-in-and-out';
  /** 晃开防守人时的侧向/后撤位移幅度 (m) */
  readonly separationMeters: number;
  /** 球拍击地板的爆发频率倍率 */
  readonly tempoMult: number;
}

export interface JumpShotBaseSpec {
  readonly id: JumpShotBaseId;
  readonly labelZh: string;
  /** 真实物理起跳高度 (m)，严格符合人体 NBA 生物力学 0.24m–0.74m */
  readonly jumpHeightMeters: number;
  /** 出手速度倍率（1.25 = 库里极速，0.88 = 滞空二段） */
  readonly releaseSpeedMult: number;
  /** 二段滞空停顿权重（0 = 一段式推射，0.35 = 乔丹/科比最高点滞空） */
  readonly twoMotionHitch: number;
  /** 起跳后仰角度 (rad) */
  readonly bodyLeanBack: number;
  /** 起跳脚部前摆/分腿度 (rad) */
  readonly legSweep: number;
  /** 是否单脚后仰金鸡独立（诺维茨基 / 约基奇桑博式） */
  readonly oneLegFade: boolean;
}

export interface JumpShotUpperSpec {
  readonly id: JumpShotUpperId;
  readonly labelZh: string;
  /** 举球起始肩角 (rad，越大出手点越高) */
  readonly setShoulderX: number;
  /** 出手顶峰肩角 (rad) */
  readonly releaseShoulderX: number;
  /** 投篮手肘外展微调 (rad，杜兰特略内收，哈利伯顿略外展) */
  readonly elbowFlareZ: number;
  /** 鹅颈压腕角度 (rad，驱动 24 关节 rightWristPivot) */
  readonly wristFlickX: number;
  /** 投篮抛物线额外弧顶高度加成 (m) */
  readonly arcPeakBonus: number;
  /** 出手球体后旋速率 (rad/s，Magnus 软筐效应) */
  readonly backspinRadPerSec: number;
}

export interface PlayerMotionPackage {
  readonly dribbleStyle: DribbleStyleSpec;
  readonly primaryDribblePkg: DribblePackageSpec;
  readonly secondaryDribblePkg: DribblePackageSpec;
  readonly shotBase: JumpShotBaseSpec;
  readonly shotUpper: JumpShotUpperSpec;
  /** 身体对抗力量值 0.65–1.35（影响突破挤撞、背身凿击与掩护墙硬度） */
  readonly contactStrength: number;
  /** 敏捷/横移爆发 0.72–1.25（影响真实步速上限 6.8–9.1 m/s） */
  readonly agility: number;
  /** 可选 7 大类球星专属招牌动作包（M4a：投篮/运球/上篮/扣篮/防守/庆祝/情绪 10 指与姿态调制） */
  readonly starSignaturePack?: StarSignaturePack;
}

export const DRIBBLE_STYLES: Readonly<Record<DribbleStyleId, DribbleStyleSpec>> = Object.freeze({
  'curry-quick': {
    id: 'curry-quick',
    labelZh: '库里极速高频运球',
    dribbleHz: 3.05,
    crouchDepth: 0.14,
    pocketHeight: 0.88,
    lateralWidth: 0.42,
    offArmGuard: 0.52,
    leanPitch: 0.24,
    signaturePackages: ['between-legs-snap', 'behind-back-escape'],
  },
  'kyrie-shifty': {
    id: 'kyrie-shifty',
    labelZh: '欧文蝴蝶穿花运球',
    dribbleHz: 3.15,
    crouchDepth: 0.17,
    pocketHeight: 0.82,
    lateralWidth: 0.54,
    offArmGuard: 0.48,
    leanPitch: 0.28,
    signaturePackages: ['killer-crossover', 'hesi-shamgod'],
  },
  'harden-rhythm': {
    id: 'harden-rhythm',
    labelZh: '哈登节奏胯下撤步',
    dribbleHz: 2.35,
    crouchDepth: 0.15,
    pocketHeight: 0.94,
    lateralWidth: 0.46,
    offArmGuard: 0.62,
    leanPitch: 0.22,
    signaturePackages: ['sizeup-rapid', 'stepback-escape'],
  },
  'luka-decel': {
    id: 'luka-decel',
    labelZh: '东契奇慢速变速顶防',
    dribbleHz: 2.05,
    crouchDepth: 0.12,
    pocketHeight: 0.98,
    lateralWidth: 0.38,
    offArmGuard: 0.78,
    leanPitch: 0.2,
    signaturePackages: ['hesi-shamgod', 'stepback-escape'],
  },
  'lebron-power': {
    id: 'lebron-power',
    labelZh: '詹姆斯坦克推进运球',
    dribbleHz: 2.25,
    crouchDepth: 0.14,
    pocketHeight: 1.02,
    lateralWidth: 0.44,
    offArmGuard: 0.86,
    leanPitch: 0.3,
    signaturePackages: ['hesi-shamgod', 'power-spin'],
  },
  'giannis-stride': {
    id: 'giannis-stride',
    labelZh: '字母哥大跨步纵贯运球',
    dribbleHz: 1.95,
    crouchDepth: 0.13,
    pocketHeight: 1.12,
    lateralWidth: 0.48,
    offArmGuard: 0.84,
    leanPitch: 0.32,
    signaturePackages: ['power-spin', 'in-and-out'],
  },
  'kd-high-cross': {
    id: 'kd-high-cross',
    labelZh: '杜兰特长臂大幅体前变向',
    dribbleHz: 2.15,
    crouchDepth: 0.14,
    pocketHeight: 1.1,
    lateralWidth: 0.62,
    offArmGuard: 0.56,
    leanPitch: 0.24,
    signaturePackages: ['killer-crossover', 'hesi-shamgod'],
  },
  'iverson-wide': {
    id: 'iverson-wide',
    labelZh: '艾弗森宽幅杀手变向',
    dribbleHz: 2.9,
    crouchDepth: 0.19,
    pocketHeight: 0.84,
    lateralWidth: 0.64,
    offArmGuard: 0.54,
    leanPitch: 0.31,
    signaturePackages: ['killer-crossover', 'in-and-out'],
  },
  'jokic-deliberate': {
    id: 'jokic-deliberate',
    labelZh: '约基奇组织中锋沉稳控球',
    dribbleHz: 1.85,
    crouchDepth: 0.1,
    pocketHeight: 1.08,
    lateralWidth: 0.34,
    offArmGuard: 0.82,
    leanPitch: 0.16,
    signaturePackages: ['power-spin', 'hesi-shamgod'],
  },
  'fundamental-pro': {
    id: 'fundamental-pro',
    labelZh: '职业标准控球风格',
    dribbleHz: 2.45,
    crouchDepth: 0.13,
    pocketHeight: 0.94,
    lateralWidth: 0.4,
    offArmGuard: 0.55,
    leanPitch: 0.22,
    signaturePackages: ['between-legs-snap', 'in-and-out'],
  },
});

export const DRIBBLE_PACKAGES: Readonly<Record<DribblePackageId, DribblePackageSpec>> = Object.freeze({
  'sizeup-rapid': {
    id: 'sizeup-rapid',
    labelZh: '连续试探摇摆 Size-Up',
    animAction: 'dribble-sizeup',
    separationMeters: 0.65,
    tempoMult: 1.32,
  },
  'killer-crossover': {
    id: 'killer-crossover',
    labelZh: '大幅体前杀手变向',
    animAction: 'dribble-crossover',
    separationMeters: 1.15,
    tempoMult: 1.18,
  },
  'between-legs-snap': {
    id: 'between-legs-snap',
    labelZh: '疾速胯下切球变向',
    animAction: 'dribble-between-legs',
    separationMeters: 0.95,
    tempoMult: 1.24,
  },
  'behind-back-escape': {
    id: 'behind-back-escape',
    labelZh: '背后急转撤步甩防',
    animAction: 'dribble-behind-back',
    separationMeters: 1.18,
    tempoMult: 1.2,
  },
  'hesi-shamgod': {
    id: 'hesi-shamgod',
    labelZh: '拜佛停顿变速突破',
    animAction: 'dribble-hesi',
    separationMeters: 0.92,
    tempoMult: 0.95,
  },
  'power-spin': {
    id: 'power-spin',
    labelZh: '力量护球 360° 陀螺转身',
    animAction: 'dribble-spin',
    separationMeters: 1.05,
    tempoMult: 1.05,
  },
  'stepback-escape': {
    id: 'stepback-escape',
    labelZh: '招牌撤步拉开三分空间',
    animAction: 'dribble-stepback-escape',
    separationMeters: 1.25,
    tempoMult: 1.08,
  },
  'in-and-out': {
    id: 'in-and-out',
    labelZh: '内外翻腕假晃强突',
    animAction: 'dribble-in-and-out',
    separationMeters: 0.88,
    tempoMult: 1.16,
  },
});

export const JUMP_SHOT_BASES: Readonly<Record<JumpShotBaseId, JumpShotBaseSpec>> = Object.freeze({
  'quick-one-motion': {
    id: 'quick-one-motion',
    labelZh: '极速一段式快投底座',
    jumpHeightMeters: 0.36,
    releaseSpeedMult: 1.28,
    twoMotionHitch: 0.0,
    bodyLeanBack: -0.05,
    legSweep: 0.22,
    oneLegFade: false,
  },
  'high-apex-two-motion': {
    id: 'high-apex-two-motion',
    labelZh: '高弹跳二段滞空干拔底座',
    jumpHeightMeters: 0.72,
    releaseSpeedMult: 0.9,
    twoMotionHitch: 0.34,
    bodyLeanBack: -0.18,
    legSweep: 0.38,
    oneLegFade: false,
  },
  'wide-stepback': {
    id: 'wide-stepback',
    labelZh: '宽站距后撤三分底座',
    jumpHeightMeters: 0.44,
    releaseSpeedMult: 1.04,
    twoMotionHitch: 0.08,
    bodyLeanBack: -0.16,
    legSweep: 0.34,
    oneLegFade: false,
  },
  'one-leg-flamingo': {
    id: 'one-leg-flamingo',
    labelZh: '金鸡独立单脚后仰底座',
    jumpHeightMeters: 0.42,
    releaseSpeedMult: 0.92,
    twoMotionHitch: 0.22,
    bodyLeanBack: -0.26,
    legSweep: 0.56,
    oneLegFade: true,
  },
  'set-grounded': {
    id: 'set-grounded',
    labelZh: '地板流稳态颠投底座',
    jumpHeightMeters: 0.24,
    releaseSpeedMult: 0.96,
    twoMotionHitch: 0.06,
    bodyLeanBack: -0.04,
    legSweep: 0.12,
    oneLegFade: false,
  },
  'balanced-wing': {
    id: 'balanced-wing',
    labelZh: '现代侧翼平衡跳投底座',
    jumpHeightMeters: 0.54,
    releaseSpeedMult: 1.05,
    twoMotionHitch: 0.14,
    bodyLeanBack: -0.1,
    legSweep: 0.26,
    oneLegFade: false,
  },
});

export const JUMP_SHOT_UPPERS: Readonly<Record<JumpShotUpperId, JumpShotUpperSpec>> = Object.freeze({
  'low-chest-flick': {
    id: 'low-chest-flick',
    labelZh: '胸前快起鹅颈甩腕（库里式）',
    setShoulderX: -1.42,
    releaseShoulderX: -2.42,
    elbowFlareZ: 0.08,
    wristFlickX: 0.95,
    arcPeakBonus: 0.55,
    backspinRadPerSec: 17.5,
  },
  'high-overhead-sniper': {
    id: 'high-overhead-sniper',
    labelZh: '头顶超高点不可封盖（死神式）',
    setShoulderX: -2.05,
    releaseShoulderX: -2.86,
    elbowFlareZ: 0.04,
    wristFlickX: 0.82,
    arcPeakBonus: 0.32,
    backspinRadPerSec: 15.0,
  },
  'classic-elbow-90': {
    id: 'classic-elbow-90',
    labelZh: '90° 教科书标准手型（雷·阿伦/克莱式）',
    setShoulderX: -1.68,
    releaseShoulderX: -2.62,
    elbowFlareZ: 0.06,
    wristFlickX: 0.88,
    arcPeakBonus: 0.24,
    backspinRadPerSec: 16.0,
  },
  'sling-catapult': {
    id: 'sling-catapult',
    labelZh: '脑后高抛弹射（伯德/约基奇式）',
    setShoulderX: -2.28,
    releaseShoulderX: -2.92,
    elbowFlareZ: 0.18,
    wristFlickX: 0.72,
    arcPeakBonus: 0.72,
    backspinRadPerSec: 13.5,
  },
  'push-wide': {
    id: 'push-wide',
    labelZh: '低点胸推速射（哈利伯顿式）',
    setShoulderX: -1.28,
    releaseShoulderX: -2.24,
    elbowFlareZ: 0.24,
    wristFlickX: 0.76,
    arcPeakBonus: 0.18,
    backspinRadPerSec: 14.0,
  },
  'fade-high-follow': {
    id: 'fade-high-follow',
    labelZh: '滞空高定型压腕（乔丹/科比式）',
    setShoulderX: -1.94,
    releaseShoulderX: -2.78,
    elbowFlareZ: 0.07,
    wristFlickX: 0.96,
    arcPeakBonus: 0.42,
    backspinRadPerSec: 16.8,
  },
});

/** 真实物理重力 V 形运球球体轨迹计算结果（含地板压缩形变 Squash & Stretch + 控球手归属） */
export interface PhysicsDribbleResult {
  readonly activeHand: 'left' | 'right';
  readonly handContactStrength: number; // 0 = 空中/触地；1 = 紧贴手掌口袋
  readonly scaleY: number;
  readonly scaleXZ: number;
  readonly floorImpactPulse: number; // 0..1 触地瞬间高亮脉冲
}

export const BALL_RADIUS = 0.19; // 与 3D 视觉球半径 & 24Hz 物理球半径 1:1 统一，彻底 0 穿地！

/**
 * 物理真实重力 V 形运球计算器（取代假正弦波漂浮运球！）：
 * - 在一个周期 u ∈ [0, 1) 内，球遵循真实重力抛物线：
 *   u=0.00 手掌发力下压 -> u=0.50 触地瞬间 (y = BALL_RADIUS = 0.122m，发生 COR 弹性压扁 scaleY=0.86) -> u=1.00 回弹入手掌口袋缓冲！
 * - 支持 8 大招牌运球包的真实空间球路（体前 V 字、胯下斜穿、背后绕臀、拜佛悬停、撤步回拉、内外翻腕）
 */
export function evaluatePhysicsDribbleBall(
  carrierPos: THREE.Vector3,
  facingYaw: number,
  dribblePhase: number,
  style: DribbleStyleSpec,
  mode: string,
  rightHandWorld: THREE.Vector3,
  outBallPos: THREE.Vector3
): PhysicsDribbleResult {
  const fwdX = Math.sin(facingYaw);
  const fwdZ = Math.cos(facingYaw);
  const rightX = Math.cos(facingYaw);
  const rightZ = -Math.sin(facingYaw);

  // 陀螺 360° 转身：球紧贴护球手掌心旋转
  if (mode === 'dribble-spin') {
    outBallPos.copy(rightHandWorld);
    return {
      activeHand: 'right',
      handContactStrength: 0.95,
      scaleY: 1,
      scaleXZ: 1,
      floorImpactPulse: 0,
    };
  }

  // 归一化单拍相位 cycle ∈ [0, 1)（每 2π 为一完整拍球周期）
  const rawTurns = dribblePhase / (Math.PI * 2);
  const cycle = ((rawTurns % 1) + 1) % 1;
  const beatIndex = Math.floor(rawTurns);

  // 真实重力 V 形尖点曲线：u=0.5 触地 (v=0)，u=0 或 u=1 顶峰滞空 (v=1)
  // 使用带口袋缓冲的非对称二次抛物线：顶部滞空圆润（手掌迎球），底部触地尖锐（硬木弹起）
  const distFromBounce = Math.abs(cycle - 0.5) * 2; // 0 at floor, 1 at hand pocket
  const gravityV = Math.sqrt(Math.max(0, distFromBounce)) * 0.35 + distFromBounce * 0.65;

  // 触地瞬间明显弹性压扁（COR ≈ 0.80 橡胶形变，广播视角一眼可辨拍地节奏！）
  const impactProximity = Math.max(0, 1 - Math.abs(cycle - 0.5) / 0.12);
  const scaleY = 1 - impactProximity * impactProximity * 0.2;
  const scaleXZ = 1 + impactProximity * impactProximity * 0.13;
  const handContactStrength = distFromBounce > 0.58 ? (distFromBounce - 0.58) / 0.42 : 0;

  // 放大远景垂直弹跳落差（口袋 ~1.14m -> 硬木地板 0.19m = 0.95m 超清晰运球幅度！）
  const pocket = Math.max(1.06, style.pocketHeight + 0.16);
  const latW = Math.max(0.46, style.lateralWidth * 1.28);

  // 拜佛悬停：延长顶部口袋滞空时间（诱骗防守人起跳）
  if (mode === 'dribble-hesi') {
    const hesiV = cycle < 0.38 ? 0.94 + Math.sin((cycle / 0.38) * Math.PI) * 0.15 : gravityV;
    const y = BALL_RADIUS + hesiV * (pocket - BALL_RADIUS + 0.14);
    outBallPos.set(
      carrierPos.x + fwdX * 0.44 + rightX * 0.38,
      y,
      carrierPos.z + fwdZ * 0.44 + rightZ * 0.38
    );
    return {
      activeHand: 'right',
      handContactStrength: cycle < 0.38 ? 0.92 : handContactStrength,
      scaleY,
      scaleXZ,
      floorImpactPulse: impactProximity,
    };
  }

  // 双手交替类招牌运球（体前杀手变向 / 胯下切球 / 背后急转 / 连续 Size-Up）
  const isAlternating =
    mode === 'dribble-crossover' ||
    mode === 'dribble-between-legs' ||
    mode === 'dribble-behind-back' ||
    mode === 'dribble-sizeup';

  if (isAlternating) {
    const startSign = beatIndex % 2 === 0 ? 1 : -1; // +1 右手起拍 -> -1 左手接球
    const endSign = -startSign;
    // 球在 u=0.5 触地穿过身体中轴，从 startSign 弹向 endSign
    const latFrac = THREE.MathUtils.lerp(startSign, endSign, cycle);
    const width =
      mode === 'dribble-sizeup'
        ? latW * 0.88
        : mode === 'dribble-between-legs'
          ? latW * 0.95
          : latW * 1.18;
    const fwdDist =
      mode === 'dribble-behind-back'
        ? -0.32 - Math.sin(cycle * Math.PI) * 0.14 // 球真实绕过臀后！
        : mode === 'dribble-between-legs'
          ? 0.08 + Math.cos(cycle * Math.PI) * 0.16 // 球从身前斜穿胯下至斜后侧！
          : 0.48;
    const peak =
      mode === 'dribble-between-legs'
        ? pocket * 0.88
        : mode === 'dribble-behind-back'
          ? pocket * 0.9
          : pocket * 0.96;
    outBallPos.set(
      carrierPos.x + fwdX * fwdDist + rightX * (latFrac * width),
      BALL_RADIUS + gravityV * (peak - BALL_RADIUS),
      carrierPos.z + fwdZ * fwdDist + rightZ * (latFrac * width)
    );
    const activeHand: 'left' | 'right' = latFrac >= 0 ? 'right' : 'left';
    return {
      activeHand,
      handContactStrength,
      scaleY,
      scaleXZ,
      floorImpactPulse: impactProximity,
    };
  }

  // 内外翻腕假变向（单手内晃再外拉）
  if (mode === 'dribble-in-and-out') {
    const fakeIn = Math.sin(cycle * Math.PI) * 0.3;
    const lat = 0.42 - fakeIn;
    outBallPos.set(
      carrierPos.x + fwdX * 0.46 + rightX * lat,
      BALL_RADIUS + gravityV * (pocket - BALL_RADIUS),
      carrierPos.z + fwdZ * 0.46 + rightZ * lat
    );
    return {
      activeHand: 'right',
      handContactStrength,
      scaleY,
      scaleXZ,
      floorImpactPulse: impactProximity,
    };
  }

  // 撤步逃逸（重拍地板后随重心向后拉球入袋）
  if (mode === 'dribble-stepback-escape') {
    const pullBack = cycle > 0.5 ? (cycle - 0.5) * 0.42 : 0;
    outBallPos.set(
      carrierPos.x + fwdX * (0.44 - pullBack) + rightX * 0.38,
      BALL_RADIUS + gravityV * (pocket + 0.1 - BALL_RADIUS),
      carrierPos.z + fwdZ * (0.44 - pullBack) + rightZ * 0.38
    );
    return {
      activeHand: 'right',
      handContactStrength,
      scaleY,
      scaleXZ,
      floorImpactPulse: impactProximity,
    };
  }

  // 标准推进运球（球清晰外探至右前外侧 +0.44前 / +0.38右，彻底脱离躯干轮廓！）
  outBallPos.set(
    carrierPos.x + fwdX * 0.44 + rightX * 0.38,
    BALL_RADIUS + gravityV * (pocket - BALL_RADIUS),
    carrierPos.z + fwdZ * 0.44 + rightZ * 0.38
  );
  return {
    activeHand: 'right',
    handContactStrength,
    scaleY,
    scaleXZ,
    floorImpactPulse: impactProximity,
  };
}

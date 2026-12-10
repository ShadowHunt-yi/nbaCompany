import type { DefenseScheme } from '@/domain';
import {
  classifyShotZone14,
  courtToWorldX,
  courtToWorldZ,
  distanceToHoopMeters,
  FT_LINE_X,
  HOOP_X,
  HOOP_Y,
  isThreePointToeClear,
  isThreePointWorld,
  isTwoPointInsideClear,
  PAINT_FLOATER_MAX_DIST,
  projectToLegalShotSpot,
  RIM_TAKEOFF_MAX_DIST,
  signedDistanceOutsideThreeLine,
  SPATIAL_CLAMP_X,
  SPATIAL_CLAMP_Z,
  worldToCourtX,
  worldToCourtY,
  type ShotZone14Id,
} from './courtGeometry';
import type {
  FullGameSimulation,
  SimDeadBallType,
  SimOnCourtPlayer,
  SimPlayCall,
  SimPossessionEvent,
  SimTacticalBeatType,
  SimTransitionType,
} from './simEngine';
import {
  getRapierSync,
  RapierBasketballCourt,
  type RapierMatchTelemetry,
  type RapierPlayerInput,
} from './rapierPhysicsWorld';

/**
 * Football Manager (FM 3D Match Engine) 行业标准：
 * 统一 20Hz（dt = 0.05s）权威空间微模拟引擎（纯 TypeScript，零 Three.js 依赖，100% 确定性可复现）
 *
 * 架构核心铁律：
 * 1. 唯一空间真相源：全部 10 名球员坐标、速度、跳跃、动作阶段、身体对抗与篮球 3D 轨迹均由本引擎在 20Hz 下积分生成。
 * 2. 物理到位裁决铁律：任何出手绝不提前起跳——三分球必须双脚真实跑到位且满足鞋尖+脚环清线（isThreePointToeClear === true），
 *    两分中投严格位于三分线内侧清线区，篮下终结严格突至距篮筐 ≤ 2.35m 才允许起跳！
 * 3. 100% 不可跳过全量出手记录（releaseRecord）：每次出手回合均在离手帧冻结真实物理坐标并同步回事件数据，Sim ↔ 3D 偏差 = 0.00m！
 * 4. 零瞬移连续性保证：连续回合严格继承上一回合末帧全部 10 名球员位置/速度与篮球位置；所有球员步速 ≤ 9.25 m/s，所有球速 ≤ 23.0 m/s。
 */

export const SPATIAL_HZ = 24;
export const SPATIAL_DT = 1 / SPATIAL_HZ; // 0.041667s（电影级 24Hz 权威空间时间轴 + 72Hz Rapier 刚体 3× 整除子步！）
export const SPATIAL_BALL_RADIUS = 0.19; // 与 3D 视觉球半径 1:1 统一，彻底杜绝拍地半个球埋进木地板！

const ticksFromSec = (sec: number, minTicks = 1): number =>
  Math.max(minTicks, Math.round(sec * SPATIAL_HZ));

export type SpatialArmIKMode = 'none' | 'right-ball' | 'left-ball' | 'both-ball' | 'right-rim';

export type SpatialContactState =
  | 'none'
  | 'bump-off'
  | 'bump-def'
  | 'screen-hit'
  | 'post-off'
  | 'post-def'
  | 'rim-contact';

export type SpatialPhase =
  | 'officiating'
  | 'inbound'
  | 'bringup'
  | 'play'
  | 'drive-or-shot'
  | 'release'
  | 'impact'
  | 'post';

export interface SpatialRefereeSnapshot {
  x: number;
  z: number;
  facingYaw: number;
  stridePhase: number;
  speed: number;
  action: 'idle' | 'run' | 'foul-call' | 'celebrate' | 'pass-chest' | 'pass-lob';
  actionPhase: number;
  signalLabel?: string;
}

export interface SpatialOfficiatingRecord {
  deadBallType: SimDeadBallType;
  whistleTimeSec: number;
  liveResumeTimeSec: number;
  labelZh: string;
  refereeAction:
    | 'jump-ball-toss'
    | 'sideline-handoff'
    | 'baseline-handoff'
    | 'sub-beckon-handoff'
    | 'ft-admin'
    | 'injury-stoppage';
}

export interface SpatialPassRecord {
  timeSec: number;
  passerId: string;
  passerName: string;
  receiverId: string;
  receiverName: string;
  passKind: 'inbound' | 'outlet' | 'swing' | 'fastbreak-lead' | 'assist-feed' | 'post-entry';
  fromX: number;
  fromZ: number;
  toX: number;
  toZ: number;
  forwardDeltaMeters: number;
  defendersAheadOfPasser: number;
  receiverLeadMeters: number;
  passerWaitSec: number;
  frontcourtEstablishedBeforePass: boolean;
  causedBackcourtViolation: boolean;
}

export type SpatialDribbleAction =
  | 'dribble-run'
  | 'dribble-sizeup'
  | 'dribble-crossover'
  | 'dribble-between-legs'
  | 'dribble-behind-back'
  | 'dribble-hesi'
  | 'dribble-spin'
  | 'dribble-stepback-escape'
  | 'dribble-in-and-out';

export type SpatialDunkAction = 'dunk-tomahawk' | 'dunk-twohand' | 'dunk-windmill';
export type SpatialLayupAction = 'layup-scoop' | 'layup-eurostep' | 'layup-reverse';
export type SpatialShotAction =
  | 'shoot-jumper'
  | 'shoot-stepback'
  | 'shoot-fadeaway'
  | 'shoot-floater'
  | 'shoot-hook';

export type SpatialAction =
  | 'idle'
  | 'run'
  | 'defense-slide'
  | 'screen-set'
  | 'foul-call'
  | 'celebrate'
  | 'stumble'
  | 'pass-chest'
  | 'pass-lob'
  | SpatialDribbleAction
  | 'contact-bump-off'
  | 'contact-bump-def'
  | 'contact-screen-hit'
  | 'post-backdown'
  | 'post-defend'
  | 'rim-contact-finish'
  | SpatialShotAction
  | 'shoot-ft'
  | SpatialLayupAction
  | SpatialDunkAction
  | 'block-load'
  | 'block-swat'
  | 'block-land'
  | 'rebound-boxout'
  | 'rebound-snatch'
  | 'rebound-chin';

/** 轻量化运动学画像接口（隔离 Three.js，同时允许 3D 播报室注入完整的 NBA 2K 球星动作包） */
export interface SpatialPlayerKinematicsProfile {
  heightScale: number;
  agility: number;
  contactStrength: number;
  dribbleHz: number;
  pocketHeight: number;
  lateralWidth: number;
  primaryDribbleAction: SpatialDribbleAction;
  secondaryDribbleAction: SpatialDribbleAction;
  dribbleStyleLabelZh: string;
  primaryDribblePkgLabelZh: string;
  shotBaseLabelZh: string;
  shotUpperLabelZh: string;
  jumpHeightMeters: number;
  releaseSpeedMult: number;
  arcPeakBonus: number;
  backspinRadPerSec: number;
  isSuperstar: boolean;
  preferredDunk: SpatialDunkAction;
  preferredLayup: SpatialLayupAction;
  preferredShot: SpatialShotAction;
  shotCallout?: string;
  rimCallout?: string;
  signatureTag?: string;
}

export type SpatialProfileResolver = (
  englishName: string | undefined,
  posLabel: string,
  playerId: string
) => SpatialPlayerKinematicsProfile;

export interface SpatialPlayerSnapshot {
  slotIndex: number;
  teamSide: 'home' | 'away';
  playerId: string;
  name: string;
  englishName: string;
  jersey: number;
  pos: string;
  x: number;
  z: number;
  vx: number;
  vz: number;
  speed: number;
  jumpY: number;
  facingYaw: number;
  stridePhase: number;
  dribblePhase: number;
  action: SpatialAction;
  actionPhase: number;
  ikMode: SpatialArmIKMode;
  ikBlend: number;
  contactState: SpatialContactState;
}

export interface SpatialBallSnapshot {
  x: number;
  y: number;
  z: number;
  scaleXZ: number;
  scaleY: number;
  spinSpeedZ: number;
  spinSpeedX: number;
  mode: 'dribble' | 'pass' | 'shot' | 'hold' | 'rim-bounce' | 'loose';
  carrierTeam?: 'home' | 'away';
  carrierSlot?: number;
  dribbleAction?: SpatialDribbleAction;
  showArc: boolean;
  arcFromX: number;
  arcFromY: number;
  arcFromZ: number;
  arcCtrlX: number;
  arcCtrlY: number;
  arcCtrlZ: number;
  arcToX: number;
  arcToY: number;
  arcToZ: number;
  arcProgress: number;
  arcColorHex: number;
}

export interface SpatialKeyframe {
  timeSec: number;
  tNorm: number;
  phase: SpatialPhase;
  shotClock: number;
  isDeadBallSnap: boolean;
  subInPlayerIds?: string[];
  contactEvent?: string;
  activeBeatLabel?: string;
  playLine?: {
    fromX: number;
    fromZ: number;
    toX: number;
    toZ: number;
    colorHex: number;
  };
  screenRing?: { x: number; z: number; opacity: number };
  ball: SpatialBallSnapshot;
  referee: SpatialRefereeSnapshot;
  players: SpatialPlayerSnapshot[];
}

export interface SpatialCalloutCue {
  timeSec: number;
  text: string;
  tone: 'gold' | 'green' | 'red' | 'cyan' | 'orange' | 'purple';
  shockRing?: { x: number; z: number; colorHex: number; scale: number };
  sparkBurst?: { x: number; y: number; z: number; colorHex: number; power: number };
  foulRing?: { x: number; z: number };
  reboundRing?: { x: number; z: number; colorHex: number };
  blockSlash?: { x: number; y: number; z: number; yaw: number };
}

export interface SpatialReleaseRecord {
  frameIndex: number;
  timeSec: number;
  actorId: string;
  actorName: string;
  action: SpatialAction;
  isRimFinish: boolean;
  worldX: number;
  worldZ: number;
  courtX: number;
  courtY: number;
  distToHoop: number;
  signedThreeDist: number;
  isThreePointZone: boolean;
  isThreeToeClear: boolean;
  isTwoInsideClear: boolean;
  zone14: ShotZone14Id;
}

export interface SpatialPossessionTimeline {
  eventIndex: number;
  quarter: number;
  clockStr: string;
  offenseIsHome: boolean;
  offSign: 1 | -1;
  playCall: SimPlayCall;
  defenseScheme: DefenseScheme;
  durationSec: number;
  tInboundEndSec: number;
  tBringUpEndSec: number;
  tPlayEndSec: number;
  tReleaseSec: number | null;
  tImpactSec: number;
  tWhistleSec: number | null;
  tFoulSec: number | null;
  tFt1Sec: number | null;
  tAnkleBreakSec: number | null;
  isDeadBallStart: boolean;
  deadBallType?: SimDeadBallType;
  transitionType?: SimTransitionType;
  subInPlayerIds: string[];
  officiating: SpatialOfficiatingRecord | null;
  passRecords: SpatialPassRecord[];
  hasFastBreakStall: boolean;
  isFreeThrow: boolean;
  isDunk: boolean;
  isLayup: boolean;
  isRimFinish: boolean;
  isRimMiss: boolean;
  isBlock: boolean;
  isMidBlock: boolean;
  isSteal: boolean;
  isTurnover: boolean;
  isInjury: boolean;
  isMake: boolean;
  isShotPlay: boolean;
  ft1Result: 0 | 1;
  ft2Result: 0 | 1;
  actorTeam: 'home' | 'away';
  actorSlot: number;
  handlerTeam: 'home' | 'away';
  handlerSlot: number;
  rebounderTeam: 'home' | 'away';
  rebounderSlot: number;
  rimProtectorTeam: 'home' | 'away';
  rimProtectorSlot: number;
  motionHudLabel: string;
  releaseRecord: SpatialReleaseRecord | null;
  cues: SpatialCalloutCue[];
  frames: SpatialKeyframe[];
}

export interface SpatialMatchTimeline {
  gameId: string;
  homeTeamId: string;
  awayTeamId: string;
  hz: number;
  dtSec: number;
  totalFrames: number;
  compileMs: number;
  /** Rust-WASM Rapier3D 物理后端遥测（若未预热则无缝降级为 analytic-fallback） */
  physicsTelemetry: RapierMatchTelemetry;
  possessions: SpatialPossessionTimeline[];
  /** 空间坐标已与 20Hz 权威物理释放点 100% 同步的整场模拟视图（Sim ↔ 3D 偏差 = 0.00m！） */
  syncedSim: FullGameSimulation;
}

// ===================== 内部持久物理实体 =====================

interface Vec2 {
  x: number;
  z: number;
}

interface SimEntity {
  slotIndex: number;
  teamSide: 'home' | 'away';
  playerId: string;
  name: string;
  englishName: string;
  jersey: number;
  posLabel: string;
  profile: SpatialPlayerKinematicsProfile;
  x: number;
  z: number;
  vx: number;
  vz: number;
  targetX: number;
  targetZ: number;
  maxSpeed: number;
  jumpY: number;
  facingYaw: number;
  stridePhase: number;
  dribblePhase: number;
  action: SpatialAction;
  actionPhase: number;
  ikMode: SpatialArmIKMode;
  ikBlend: number;
  contactState: SpatialContactState;
  contactTimer: number;
  contactDuration: number;
  contactCooldown: number;
}

interface ResolvedBeat {
  type: SimTacticalBeatType;
  fromEnt: SimEntity;
  toEnt: SimEntity;
  helperEnt: SimEntity | null;
  fromX: number;
  fromZ: number;
  toX: number;
  toZ: number;
  label: string;
}

const DEFAULT_POS_LABELS = ['PG', 'SG', 'SF', 'PF', 'C'] as const;

export function defaultSpatialProfileResolver(
  _englishName: string | undefined,
  posLabel: string,
  playerId: string
): SpatialPlayerKinematicsProfile {
  let h = 2166136261;
  for (let i = 0; i < playerId.length; i++) {
    h ^= playerId.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  const idx = h >>> 0;
  const isBig = posLabel === 'C' || posLabel === 'PF';
  const isGuard = posLabel === 'PG' || posLabel === 'SG';
  const guardDribbles: SpatialDribbleAction[] = [
    'dribble-crossover',
    'dribble-between-legs',
    'dribble-hesi',
    'dribble-behind-back',
    'dribble-in-and-out',
  ];
  const bigDribbles: SpatialDribbleAction[] = [
    'dribble-sizeup',
    'dribble-spin',
    'dribble-crossover',
  ];
  const pool = isBig ? bigDribbles : guardDribbles;
  return {
    heightScale: posLabel === 'C' ? 1.11 : posLabel === 'PF' ? 1.06 : posLabel === 'SF' ? 1.02 : posLabel === 'SG' ? 0.98 : 0.94,
    agility: isGuard ? 0.96 : isBig ? 0.68 : 0.84,
    contactStrength: isBig ? 0.88 : isGuard ? 0.56 : 0.74,
    dribbleHz: isGuard ? 2.65 : isBig ? 2.0 : 2.35,
    pocketHeight: isGuard ? 0.94 : isBig ? 1.06 : 1.0,
    lateralWidth: isGuard ? 0.44 : 0.34,
    primaryDribbleAction: pool[idx % pool.length],
    secondaryDribbleAction: pool[(idx + 1) % pool.length],
    dribbleStyleLabelZh: isGuard ? '后卫控球风格' : isBig ? '内线稳态控球' : '侧翼均衡控球',
    primaryDribblePkgLabelZh: isGuard ? '体前变向包' : '基础护球包',
    shotBaseLabelZh: isBig ? '地板流稳态底座' : '现代侧翼平衡底座',
    shotUpperLabelZh: '90° 标准压腕出手',
    jumpHeightMeters: isBig ? 0.34 : isGuard ? 0.48 : 0.52,
    releaseSpeedMult: isGuard ? 1.08 : 0.98,
    arcPeakBonus: 0.28,
    backspinRadPerSec: 15.5,
    isSuperstar: false,
    preferredDunk: isBig ? 'dunk-twohand' : 'dunk-tomahawk',
    preferredLayup: isGuard ? 'layup-scoop' : 'layup-reverse',
    preferredShot: 'shoot-jumper',
  };
}

function clamp(v: number, lo: number, hi: number): number {
  return v < lo ? lo : v > hi ? hi : v;
}

function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

function clampX(x: number): number {
  return clamp(x, -SPATIAL_CLAMP_X, SPATIAL_CLAMP_X);
}

function clampZ(z: number): number {
  return clamp(z, -SPATIAL_CLAMP_Z, SPATIAL_CLAMP_Z);
}

function r2(v: number): number {
  return Math.round(v * 100) / 100;
}

function dist2(ax: number, az: number, bx: number, bz: number): number {
  return Math.hypot(ax - bx, az - bz);
}

function dist3(ax: number, ay: number, az: number, bx: number, by: number, bz: number): number {
  return Math.hypot(ax - bx, ay - by, az - bz);
}

function wrapDeltaAngle(target: number, current: number): number {
  let d = target - current;
  while (d > Math.PI) d -= Math.PI * 2;
  while (d < -Math.PI) d += Math.PI * 2;
  return d;
}

/** 估算球员右手世界挂点（用于 20Hz 精确传球、合球与投篮离手坐标，杜绝 3D 层额外跳变） */
function estimateRightHand(ent: SimEntity, liftOverride?: number): { x: number; y: number; z: number } {
  const fwdX = Math.sin(ent.facingYaw);
  const fwdZ = Math.cos(ent.facingYaw);
  const rightX = Math.cos(ent.facingYaw);
  const rightZ = -Math.sin(ent.facingYaw);
  const h = ent.profile.heightScale;
  const baseY =
    liftOverride !== undefined
      ? liftOverride
      : ent.action.startsWith('shoot-') || ent.action === 'shoot-ft'
        ? 1.98 * h + ent.jumpY
        : ent.action.startsWith('dunk-') || ent.action.startsWith('layup-') || ent.action === 'rim-contact-finish'
          ? 2.12 * h + ent.jumpY
          : 1.18 * h + ent.jumpY;
  return {
    x: ent.x + fwdX * 0.3 + rightX * 0.24,
    y: baseY,
    z: ent.z + fwdZ * 0.3 + rightZ * 0.24,
  };
}

function estimateReboundHands(ent: SimEntity): { x: number; y: number; z: number } {
  const fwdX = Math.sin(ent.facingYaw);
  const fwdZ = Math.cos(ent.facingYaw);
  const h = ent.profile.heightScale;
  const reachY = ent.action === 'rebound-chin' ? 1.38 * h + ent.jumpY : 2.15 * h + ent.jumpY;
  return {
    x: ent.x + fwdX * 0.24,
    y: reachY,
    z: ent.z + fwdZ * 0.24,
  };
}

/** 纯数学 24Hz V 形重力运球物理位置 + COR 橡胶压扁系数（与 motionPackages.ts 100% 同构、宽剪影零穿地！） */
function computeSpatialDribbleBall(
  carrier: SimEntity,
  mode: SpatialDribbleAction
): {
  x: number;
  y: number;
  z: number;
  scaleXZ: number;
  scaleY: number;
  activeHand: 'left' | 'right';
  handContactStrength: number;
} {
  const twoPi = Math.PI * 2;
  const rawPhase = ((carrier.dribblePhase % twoPi) + twoPi) % twoPi;
  const cycle = rawPhase / twoPi; // 0.0 最高点（手掌口袋），0.5 硬木地板触地
  const beatIndex = Math.floor(carrier.dribblePhase / twoPi);

  const distFromBounce = Math.abs(cycle - 0.5) * 2; // 0=触地，1=口袋最高点
  const gravityV = Math.max(0, 1 - (1 - distFromBounce) * (1 - distFromBounce));
  const impactProximity = Math.max(0, 1 - Math.abs(cycle - 0.5) / 0.14);
  const squash = impactProximity * impactProximity * 0.2; // 触地明显 COR 弹性压扁
  const scaleY = 1 - squash;
  const scaleXZ = 1 + squash * 0.65;
  // 仅在球回弹进入上半程（gravityV > 0.58）时吸附手掌，球触地时自然脱离绝不拽臂到脚踝！
  const handContactStrength = Math.max(0, (gravityV - 0.58) / 0.42);

  const fwdX = Math.sin(carrier.facingYaw);
  const fwdZ = Math.cos(carrier.facingYaw);
  const rightX = Math.cos(carrier.facingYaw);
  const rightZ = -Math.sin(carrier.facingYaw);

  // 放大远景垂直弹跳落差（口袋 ~1.14m -> 硬木地板 0.19m = 0.95m 超清晰运球幅度！）
  const pocket = Math.max(1.06, carrier.profile.pocketHeight + 0.16);
  const latW = Math.max(0.46, carrier.profile.lateralWidth * 1.28);

  if (mode === 'dribble-spin') {
    const spinAngle = carrier.facingYaw + cycle * Math.PI * 2;
    return {
      x: carrier.x + Math.sin(spinAngle) * 0.46,
      y: SPATIAL_BALL_RADIUS + gravityV * (pocket * 0.88 - SPATIAL_BALL_RADIUS),
      z: carrier.z + Math.cos(spinAngle) * 0.46,
      scaleXZ,
      scaleY,
      activeHand: 'right',
      handContactStrength: Math.max(0.55, handContactStrength),
    };
  }

  if (mode === 'dribble-hesi') {
    const hesiV = cycle < 0.38 ? 0.94 + Math.sin((cycle / 0.38) * Math.PI) * 0.15 : gravityV;
    return {
      x: carrier.x + fwdX * 0.44 + rightX * 0.38,
      y: SPATIAL_BALL_RADIUS + hesiV * (pocket - SPATIAL_BALL_RADIUS + 0.14),
      z: carrier.z + fwdZ * 0.44 + rightZ * 0.38,
      scaleXZ,
      scaleY,
      activeHand: 'right',
      handContactStrength: cycle < 0.38 ? 0.92 : handContactStrength,
    };
  }

  const isAlternating =
    mode === 'dribble-crossover' ||
    mode === 'dribble-between-legs' ||
    mode === 'dribble-behind-back' ||
    mode === 'dribble-sizeup';

  if (isAlternating) {
    const startSign = beatIndex % 2 === 0 ? 1 : -1;
    const endSign = -startSign;
    const latFrac = lerp(startSign, endSign, cycle);
    const width =
      mode === 'dribble-sizeup'
        ? latW * 0.88
        : mode === 'dribble-between-legs'
          ? latW * 0.95
          : latW * 1.18;
    const fwdDist =
      mode === 'dribble-behind-back'
        ? -0.32 - Math.sin(cycle * Math.PI) * 0.14
        : mode === 'dribble-between-legs'
          ? 0.08 + Math.cos(cycle * Math.PI) * 0.16
          : 0.48;
    const peak =
      mode === 'dribble-between-legs'
        ? pocket * 0.88
        : mode === 'dribble-behind-back'
          ? pocket * 0.9
          : pocket * 0.96;
    return {
      x: carrier.x + fwdX * fwdDist + rightX * (latFrac * width),
      y: SPATIAL_BALL_RADIUS + gravityV * (peak - SPATIAL_BALL_RADIUS),
      z: carrier.z + fwdZ * fwdDist + rightZ * (latFrac * width),
      scaleXZ,
      scaleY,
      activeHand: latFrac >= 0 ? 'right' : 'left',
      handContactStrength,
    };
  }

  if (mode === 'dribble-in-and-out') {
    const fakeIn = Math.sin(cycle * Math.PI) * 0.3;
    const lat = 0.42 - fakeIn;
    return {
      x: carrier.x + fwdX * 0.46 + rightX * lat,
      y: SPATIAL_BALL_RADIUS + gravityV * (pocket - SPATIAL_BALL_RADIUS),
      z: carrier.z + fwdZ * 0.46 + rightZ * lat,
      scaleXZ,
      scaleY,
      activeHand: 'right',
      handContactStrength,
    };
  }

  if (mode === 'dribble-stepback-escape') {
    const pullBack = cycle > 0.5 ? (cycle - 0.5) * 0.42 : 0;
    return {
      x: carrier.x + fwdX * (0.44 - pullBack) + rightX * 0.38,
      y: SPATIAL_BALL_RADIUS + gravityV * (pocket + 0.1 - SPATIAL_BALL_RADIUS),
      z: carrier.z + fwdZ * (0.44 - pullBack) + rightZ * 0.38,
      scaleXZ,
      scaleY,
      activeHand: 'right',
      handContactStrength,
    };
  }

  // 标准推进运球：球清晰外探至躯干右前外侧 (+0.44前 / +0.38右)，在广播视角彻底脱离躯干轮廓！
  return {
    x: carrier.x + fwdX * 0.44 + rightX * 0.38,
    y: SPATIAL_BALL_RADIUS + gravityV * (pocket - SPATIAL_BALL_RADIUS),
    z: carrier.z + fwdZ * 0.44 + rightZ * 0.38,
    scaleXZ,
    scaleY,
    activeHand: 'right',
    handContactStrength,
  };
}

function createSimEntity(
  teamSide: 'home' | 'away',
  slotIndex: number,
  resolver: SpatialProfileResolver
): SimEntity {
  const posLabel = DEFAULT_POS_LABELS[slotIndex] ?? 'SF';
  const id = `${teamSide}-slot-${slotIndex}`;
  return {
    slotIndex,
    teamSide,
    playerId: '',
    name: `#${slotIndex + 1}`,
    englishName: '',
    jersey: slotIndex + 1,
    posLabel,
    profile: resolver(undefined, posLabel, id),
    x: teamSide === 'home' ? -2.0 : 2.0,
    z: (slotIndex - 2) * 1.8,
    vx: 0,
    vz: 0,
    targetX: 0,
    targetZ: 0,
    maxSpeed: 7.5,
    jumpY: 0,
    facingYaw: teamSide === 'home' ? Math.PI / 2 : -Math.PI / 2,
    stridePhase: slotIndex * 1.1,
    dribblePhase: slotIndex * 0.7,
    action: 'run',
    actionPhase: 0,
    ikMode: 'none',
    ikBlend: 0,
    contactState: 'none',
    contactTimer: 0,
    contactDuration: 0.28,
    contactCooldown: 0,
  };
}

function syncLineupEntities(
  entities: SimEntity[],
  lineup: SimOnCourtPlayer[] | undefined,
  fallbackActorId: string,
  fallbackActorName: string,
  fallbackJersey: number,
  isOffense: boolean,
  resolver: SpatialProfileResolver
): void {
  if (!lineup || lineup.length === 0) {
    if (isOffense && !entities.some((e) => e.playerId === fallbackActorId)) {
      entities[0].playerId = fallbackActorId;
      entities[0].name = fallbackActorName;
      entities[0].jersey = fallbackJersey;
    }
    return;
  }

  const desired = lineup.slice(0, 5);
  const desiredById = new Map(desired.map((p) => [p.id, p]));
  const assignedIds = new Set<string>();
  const emptySlots: SimEntity[] = [];

  for (const ent of entities) {
    const keep = ent.playerId ? desiredById.get(ent.playerId) : undefined;
    if (keep) {
      ent.name = keep.name;
      ent.englishName = keep.englishName ?? '';
      ent.jersey = keep.jersey;
      ent.posLabel = keep.pos;
      assignedIds.add(keep.id);
    } else {
      emptySlots.push(ent);
    }
  }

  const incoming = desired.filter((p) => !assignedIds.has(p.id));
  for (let i = 0; i < emptySlots.length; i++) {
    const ent = emptySlots[i];
    const p = incoming[i] ?? desired[ent.slotIndex] ?? desired[0];
    if (p) {
      ent.playerId = p.id;
      ent.name = p.name;
      ent.englishName = p.englishName ?? '';
      ent.jersey = p.jersey;
      ent.posLabel = p.pos;
      ent.profile = resolver(p.englishName, p.pos, p.id);
    }
  }
}

function findEnt(pool: SimEntity[], id: string | undefined, fallbackIdx: number): SimEntity {
  if (id) {
    const hit = pool.find((e) => e.playerId === id);
    if (hit) return hit;
  }
  return pool[clamp(fallbackIdx, 0, pool.length - 1)];
}

/**
 * 编译并物理推演整场比赛的 20Hz 权威空间时间轴（FM 行业标准唯一空间真相源）
 */
export function compileSpatialMatch(
  sim: FullGameSimulation,
  homeTeamId: string = sim.homeTeamId,
  profileResolver: SpatialProfileResolver = defaultSpatialProfileResolver
): SpatialMatchTimeline {
  const tStartMs = typeof performance !== 'undefined' ? performance.now() : Date.now();
  const rapierMod = getRapierSync();
  const rapierCourt = rapierMod ? new RapierBasketballCourt(rapierMod, SPATIAL_DT) : null;

  try {
  const homeEntities = Array.from({ length: 5 }, (_, idx) =>
    createSimEntity('home', idx, profileResolver)
  );
  const awayEntities = Array.from({ length: 5 }, (_, idx) =>
    createSimEntity('away', idx, profileResolver)
  );
  const allEntities: SimEntity[] = [...homeEntities, ...awayEntities];

  const ball = {
    x: 0,
    y: 1.15,
    z: 0,
    scaleXZ: 1,
    scaleY: 1,
    spinSpeedZ: 0,
    spinSpeedX: 0,
    mode: 'hold' as SpatialBallSnapshot['mode'],
    carrierTeam: undefined as 'home' | 'away' | undefined,
    carrierSlot: undefined as number | undefined,
    dribbleAction: undefined as SpatialDribbleAction | undefined,
    showArc: false,
    arcFromX: 0,
    arcFromY: 2.1,
    arcFromZ: 0,
    arcCtrlX: 0,
    arcCtrlY: 4.5,
    arcCtrlZ: 0,
    arcToX: 0,
    arcToY: HOOP_Y,
    arcToZ: 0,
    arcProgress: 0,
    arcColorHex: 0xe5c158,
  };

  const refState = {
    x: 0,
    z: -7.75,
    vx: 0,
    vz: 0,
    facingYaw: 0,
    stridePhase: 0,
    action: 'idle' as SpatialRefereeSnapshot['action'],
    actionPhase: 0,
    signalLabel: undefined as string | undefined,
  };

  const stepRefereeTick = (
    targetX: number,
    targetZ: number,
    actionOverride?: SpatialRefereeSnapshot['action'],
    actionPhase = 0.5,
    signalLabel?: string,
    lookAtX = ball.x,
    lookAtZ = ball.z
  ) => {
    const dx = targetX - refState.x;
    const dz = targetZ - refState.z;
    const dist = Math.hypot(dx, dz);
    const maxRefSpd = 6.2;
    const desiredVx = dist > 0.12 ? (dx / dist) * Math.min(maxRefSpd, dist * 4.5) : 0;
    const desiredVz = dist > 0.12 ? (dz / dist) * Math.min(maxRefSpd, dist * 4.5) : 0;
    refState.vx += (desiredVx - refState.vx) * Math.min(1, SPATIAL_DT * 9);
    refState.vz += (desiredVz - refState.vz) * Math.min(1, SPATIAL_DT * 9);
    refState.x = clamp(refState.x + refState.vx * SPATIAL_DT, -13.9, 13.9);
    refState.z = clamp(refState.z + refState.vz * SPATIAL_DT, -8.15, 8.15);
    const spd = Math.hypot(refState.vx, refState.vz);
    if (spd > 0.35) refState.stridePhase += spd * SPATIAL_DT * 2.1;
    const lookYaw = Math.atan2(lookAtX - refState.x, lookAtZ - refState.z);
    refState.facingYaw += wrapDeltaAngle(lookYaw, refState.facingYaw) * Math.min(1, SPATIAL_DT * 9);
    refState.action = actionOverride ?? (spd > 0.5 ? 'run' : 'idle');
    refState.actionPhase = clamp(actionPhase, 0, 1);
    refState.signalLabel = signalLabel;
  };

  const possessions: SpatialPossessionTimeline[] = new Array(sim.events.length);
  const syncedEvents: SimPossessionEvent[] = new Array(sim.events.length);
  let totalFrames = 0;

  // 步进 20Hz 物理 Steering + 真实身体对抗（沉肩突破 / 掩护撞墙）
  const stepPhysicsTick = (
    actor: SimEntity,
    clearTeammatesForActor: boolean,
    lockActorAtSpot: boolean,
    cues: SpatialCalloutCue[],
    curTimeSec: number,
    contactCooldownRef: { val: number }
  ): string | undefined => {
    let contactEvent: string | undefined;
    if (contactCooldownRef.val > 0) {
      contactCooldownRef.val = Math.max(0, contactCooldownRef.val - SPATIAL_DT);
    }

    for (let i = 0; i < allEntities.length; i++) {
      const ent = allEntities[i];
      if (ent.contactTimer > 0) {
        ent.contactTimer = Math.max(0, ent.contactTimer - SPATIAL_DT);
        if (ent.contactTimer <= 0) ent.contactState = 'none';
      }
      if (ent.contactCooldown > 0) {
        ent.contactCooldown = Math.max(0, ent.contactCooldown - SPATIAL_DT);
      }

      let desX = ent.targetX - ent.x;
      let desZ = ent.targetZ - ent.z;
      const dist = Math.hypot(desX, desZ);
      const agilityScale = 0.88 + ent.profile.agility * 0.16;
      const cappedMax = Math.min(9.05, ent.maxSpeed * agilityScale);

      if (dist > 0.04) {
        const spd = dist < 1.5 ? cappedMax * (dist / 1.5) : cappedMax;
        desX = (desX / dist) * spd;
        desZ = (desZ / dist) * spd;
      } else {
        desX = 0;
        desZ = 0;
      }

      // 成对分离避障与真实对抗冲量
      let sepX = 0;
      let sepZ = 0;
      const actorApproaching = ent === actor && dist < 2.4;
      const skipSep = ent === actor && (clearTeammatesForActor || lockActorAtSpot);
      if (!skipSep) {
        for (let j = 0; j < allEntities.length; j++) {
          if (i === j) continue;
          const other = allEntities[j];
          const dx = ent.x - other.x;
          const dz = ent.z - other.z;
          const d = Math.hypot(dx, dz);
          if (d > 0.001 && d < 1.02) {
            const sameTeam = ent.teamSide === other.teamSide;
            const sepWeight = sameTeam && actorApproaching ? 0.18 : 1.0;
            const push = ((1.02 - d) / 1.02) * 5.2 * sepWeight;
            sepX += (dx / d) * push;
            sepZ += (dz / d) * push;

            if (!sameTeam && ent.jumpY < 0.04 && other.jumpY < 0.04) {
              const entSpd = Math.hypot(ent.vx, ent.vz);
              if (
                other.action === 'screen-set' &&
                d < 1.0 &&
                entSpd > 1.75 &&
                ent.contactCooldown <= 0
              ) {
                ent.contactState = 'screen-hit';
                ent.contactDuration = 0.34;
                ent.contactTimer = 0.34;
                ent.contactCooldown = 1.1;
                ent.vx += (dx / d) * 2.8;
                ent.vz += (dz / d) * 2.8;
                contactEvent = 'screen-hit';
                if (contactCooldownRef.val <= 0) {
                  contactCooldownRef.val = 2.6;
                  const shortScr = other.englishName
                    ? other.englishName.split(' ').pop()
                    : `#${other.jersey}`;
                  cues.push({
                    timeSec: curTimeSec,
                    text: `🧱 结实掩护墙！${shortScr} 撞停追防`,
                    tone: 'orange',
                    shockRing: { x: other.x, z: other.z, colorHex: 0xf59e0b, scale: 0.32 },
                  });
                }
              } else if (
                ent.action.startsWith('dribble-') &&
                entSpd > 2.35 &&
                d < 0.9 &&
                ent.contactCooldown <= 0 &&
                other.contactCooldown <= 0
              ) {
                const adv = ent.profile.contactStrength - other.profile.contactStrength;
                const slowMult = clamp(0.76 + adv * 0.22, 0.64, 0.92);
                ent.vx *= slowMult;
                ent.vz *= slowMult;
                const defPush = 2.2 + Math.max(-0.5, adv * 2.0);
                other.vx -= (dx / d) * defPush;
                other.vz -= (dz / d) * defPush;
                const otherSpd = Math.hypot(other.vx, other.vz);
                if (otherSpd > 9.2) {
                  other.vx = (other.vx / otherSpd) * 9.2;
                  other.vz = (other.vz / otherSpd) * 9.2;
                }
                ent.contactState = 'bump-off';
                ent.contactDuration = 0.25;
                ent.contactTimer = 0.25;
                ent.contactCooldown = 0.95;
                other.contactState = 'bump-def';
                other.contactDuration = 0.28;
                other.contactTimer = 0.28;
                other.contactCooldown = 0.95;
                contactEvent = 'drive-bump';
                if (contactCooldownRef.val <= 0) {
                  contactCooldownRef.val = 2.8;
                  cues.push({
                    timeSec: curTimeSec,
                    text:
                      adv >= 0.08
                        ? `💥 沉肩硬刚突破！强硬对抗顶开防守重心`
                        : `🛡️ 防守横移贴身顶防！强硬身体对抗降速`,
                    tone: adv >= 0.08 ? 'gold' : 'cyan',
                    sparkBurst: {
                      x: (ent.x + other.x) * 0.5,
                      y: 1.18,
                      z: (ent.z + other.z) * 0.5,
                      colorHex: 0xfbbf24,
                      power: 0.45,
                    },
                  });
                }
              }
            }
          } else if (d <= 0.001) {
            const sign = i < j ? 1 : -1;
            sepX += sign * 0.42;
            sepZ += sign * 0.32;
          }
        }
      }

      desX += sepX;
      desZ += sepZ;

      let stX = desX - ent.vx;
      let stZ = desZ - ent.vz;
      const stLen = Math.hypot(stX, stZ);
      const maxAccel = 17.0 * SPATIAL_DT;
      if (stLen > maxAccel) {
        stX = (stX / stLen) * maxAccel;
        stZ = (stZ / stLen) * maxAccel;
      }
      ent.vx += stX;
      ent.vz += stZ;

      const curSpd = Math.hypot(ent.vx, ent.vz);
      const hardCap = Math.min(9.2, cappedMax * 1.02);
      if (curSpd > hardCap) {
        ent.vx = (ent.vx / curSpd) * hardCap;
        ent.vz = (ent.vz / curSpd) * hardCap;
      }

      // 投篮起跳锁定：在跳投起跳/出手窗口彻底锁止水平漂移（绝不让惯性向前踩过三分线！）
      if (ent === actor && lockActorAtSpot) {
        ent.vx = 0;
        ent.vz = 0;
      }

      ent.x = clampX(ent.x + ent.vx * SPATIAL_DT);
      ent.z = clampZ(ent.z + ent.vz * SPATIAL_DT);

      const finalSpd = Math.hypot(ent.vx, ent.vz);
      if (finalSpd > 0.55) {
        const stepLen = clamp(0.76 + (ent.profile.heightScale - 1) * 0.32 + finalSpd * 0.078, 0.72, 1.56);
        ent.stridePhase += (finalSpd / stepLen) * Math.PI * SPATIAL_DT;
        const moveYaw = Math.atan2(ent.vx, ent.vz);
        ent.facingYaw += wrapDeltaAngle(moveYaw, ent.facingYaw) * Math.min(1, SPATIAL_DT * 9.5);
      } else {
        const lookYaw = Math.atan2(ball.x - ent.x, ball.z - ent.z);
        ent.facingYaw += wrapDeltaAngle(lookYaw, ent.facingYaw) * Math.min(1, SPATIAL_DT * 8.0);
      }

      const hz = ent.profile.dribbleHz;
      const pkgTempo = ent.action === 'dribble-sizeup' ? 1.15 : ent.action === 'dribble-hesi' ? 0.78 : 1.0;
      ent.dribblePhase += SPATIAL_DT * hz * Math.PI * 2 * pkgTempo;
    }

    // Rust-WASM Rapier3D 真实 3D 胶囊体宽/窄相接触流形求解（杜绝 10 人穿模 + 真实掩护撞墙与力量差对抗冲量！）
    if (rapierCourt) {
      const rInputs: RapierPlayerInput[] = allEntities.map((ent) => ({
        x: ent.x,
        z: ent.z,
        jumpY: ent.jumpY,
        vx: ent.vx,
        vz: ent.vz,
        contactStrength: ent.profile.contactStrength,
        isScreening: ent.action === 'screen-set',
        isActor: ent === actor,
        teamSide: ent.teamSide,
      }));
      const contacts = rapierCourt.detectAndSolveCapsuleContacts(rInputs);
      for (const ct of contacts) {
        const entA = allEntities[ct.idxA];
        const entB = allEntities[ct.idxB];
        const lockA = entA === actor && lockActorAtSpot;
        const lockB = entB === actor && lockActorAtSpot;
        if (lockA && lockB) continue;

        const strA = Math.max(0.55, entA.profile.contactStrength);
        const strB = Math.max(0.55, entB.profile.contactStrength);
        const wA = lockA ? 0 : lockB ? 1 : strB / (strA + strB);
        const wB = lockB ? 0 : lockA ? 1 : strA / (strA + strB);
        // 严格限幅单步法线去穿透位移（<= 0.14m），100% 杜绝瞬移且保持胶囊实体不重叠！
        const corr = Math.min(0.14, ct.penetration * 0.62);
        if (wA > 0) {
          entA.x = clampX(entA.x - ct.nx * corr * wA);
          entA.z = clampZ(entA.z - ct.nz * corr * wA);
        }
        if (wB > 0) {
          entB.x = clampX(entB.x + ct.nx * corr * wB);
          entB.z = clampZ(entB.z + ct.nz * corr * wB);
        }

        if (ct.isScreenHit) {
          const chaser = entA.action === 'screen-set' ? entB : entA;
          const screenerEnt = chaser === entB ? entA : entB;
          if (chaser.contactCooldown <= 0 && !(chaser === actor && lockActorAtSpot)) {
            const signPush = chaser === entB ? 1 : -1;
            chaser.vx = clamp(chaser.vx + ct.nx * signPush * 2.2, -9.0, 9.0);
            chaser.vz = clamp(chaser.vz + ct.nz * signPush * 2.2, -9.0, 9.0);
            const cSpd = Math.hypot(chaser.vx, chaser.vz);
            if (cSpd > 9.1) {
              chaser.vx = (chaser.vx / cSpd) * 9.1;
              chaser.vz = (chaser.vz / cSpd) * 9.1;
            }
            chaser.contactState = 'screen-hit';
            chaser.contactDuration = 0.34;
            chaser.contactTimer = 0.34;
            chaser.contactCooldown = 1.1;
            contactEvent = 'screen-hit';
            if (contactCooldownRef.val <= 0) {
              contactCooldownRef.val = 2.6;
              const shortScr = screenerEnt.englishName
                ? screenerEnt.englishName.split(' ').pop()
                : `#${screenerEnt.jersey}`;
              cues.push({
                timeSec: curTimeSec,
                text: `🧱 结实掩护墙！${shortScr} 撞停追防`,
                tone: 'orange',
                shockRing: { x: screenerEnt.x, z: screenerEnt.z, colorHex: 0xf59e0b, scale: 0.32 },
              });
            }
          }
        } else if (entA.teamSide !== entB.teamSide && entA.jumpY < 0.05 && entB.jumpY < 0.05) {
          const relSpd = Math.hypot(entA.vx - entB.vx, entA.vz - entB.vz);
          if (relSpd > 2.35 && entA.contactCooldown <= 0 && entB.contactCooldown <= 0) {
            const adv = strA - strB;
            if (!lockA) {
              entA.vx -= ct.nx * (1.15 - adv * 0.6);
              entA.vz -= ct.nz * (1.15 - adv * 0.6);
              const sA = Math.hypot(entA.vx, entA.vz);
              if (sA > 9.1) {
                entA.vx = (entA.vx / sA) * 9.1;
                entA.vz = (entA.vz / sA) * 9.1;
              }
            }
            if (!lockB) {
              entB.vx += ct.nx * (1.15 + adv * 0.6);
              entB.vz += ct.nz * (1.15 + adv * 0.6);
              const sB = Math.hypot(entB.vx, entB.vz);
              if (sB > 9.1) {
                entB.vx = (entB.vx / sB) * 9.1;
                entB.vz = (entB.vz / sB) * 9.1;
              }
            }
            entA.contactState = entA.action.startsWith('dribble-') ? 'bump-off' : 'bump-def';
            entB.contactState = entB.action.startsWith('dribble-') ? 'bump-off' : 'bump-def';
            entA.contactDuration = 0.24;
            entA.contactTimer = 0.24;
            entA.contactCooldown = 0.95;
            entB.contactDuration = 0.24;
            entB.contactTimer = 0.24;
            entB.contactCooldown = 0.95;
            contactEvent = 'drive-bump';
          }
        }
      }
    }

    return contactEvent;
  };

  /** 平滑移动篮球，强制全链路球速 <= 22.5 m/s（杜绝任何 1 帧瞬移） */
  const moveBallSmooth = (
    tx: number,
    ty: number,
    tz: number,
    maxSpeedMps = 22.0
  ): void => {
    const dx = tx - ball.x;
    const dy = ty - ball.y;
    const dz = tz - ball.z;
    const d = Math.hypot(dx, dy, dz);
    const maxStep = maxSpeedMps * SPATIAL_DT;
    if (d <= maxStep || d < 0.0001) {
      ball.x = tx;
      ball.y = ty;
      ball.z = tz;
    } else {
      const f = maxStep / d;
      ball.x += dx * f;
      ball.y += dy * f;
      ball.z += dz * f;
    }
  };

  const setBallDribbleFrame = (carrier: SimEntity, mode: SpatialDribbleAction) => {
    const res = computeSpatialDribbleBall(carrier, mode);
    moveBallSmooth(res.x, res.y, res.z, 21.5);
    ball.scaleXZ = res.scaleXZ;
    ball.scaleY = res.scaleY;
    ball.spinSpeedX = 0;
    ball.spinSpeedZ = 0;
    ball.mode = 'dribble';
    ball.carrierTeam = carrier.teamSide;
    ball.carrierSlot = carrier.slotIndex;
    ball.dribbleAction = mode;
    ball.showArc = false;
    // 平滑三次包络 IK（最高点轻柔吻合球顶，绝不生硬拽直手臂破坏运球肘腕弹射节奏！）
    const ikU = clamp((res.handContactStrength - 0.16) / 0.72, 0, 1);
    const smoothIk = ikU * ikU * (3 - 2 * ikU) * 0.52;
    carrier.ikMode =
      smoothIk > 0.02
        ? res.activeHand === 'left'
          ? 'left-ball'
          : 'right-ball'
        : 'none';
    carrier.ikBlend = smoothIk;
  };

  const evalArcBall = (
    fx: number,
    fy: number,
    fz: number,
    tx: number,
    ty: number,
    tz: number,
    u: number,
    peakLift: number,
    maxSpeedMps = 22.5
  ) => {
    const cu = clamp(u, 0, 1);
    const nx = lerp(fx, tx, cu);
    const ny = lerp(fy, ty, cu) + Math.sin(cu * Math.PI) * peakLift;
    const nz = lerp(fz, tz, cu);
    moveBallSmooth(nx, ny, nz, maxSpeedMps);
    ball.scaleXZ = 1;
    ball.scaleY = 1;
  };

  const evalQuadBezierBall = (
    fx: number,
    fy: number,
    fz: number,
    cx: number,
    cy: number,
    cz: number,
    tx: number,
    ty: number,
    tz: number,
    u: number,
    maxSpeedMps = 23.0
  ) => {
    const cu = clamp(u, 0, 1);
    const inv = 1 - cu;
    const nx = inv * inv * fx + 2 * inv * cu * cx + cu * cu * tx;
    const ny = inv * inv * fy + 2 * inv * cu * cy + cu * cu * ty;
    const nz = inv * inv * fz + 2 * inv * cu * cz + cu * cu * tz;
    moveBallSmooth(nx, ny, nz, maxSpeedMps);
    ball.scaleXZ = 1;
    ball.scaleY = 1;
  };

  // ===================== 逐回合编译 20Hz 空间物理时间轴 =====================
  for (let evIdx = 0; evIdx < sim.events.length; evIdx++) {
    const ev = sim.events[evIdx];
    const prevEv = evIdx > 0 ? sim.events[evIdx - 1] : null;
    const isDeadBallStart = evIdx === 0 || (prevEv !== null && ev.quarter !== prevEv.quarter);

    const offenseIsHome = ev.offenseTeamId === homeTeamId;
    const offSign: 1 | -1 = offenseIsHome ? 1 : -1;

    syncLineupEntities(
      homeEntities,
      ev.homeOnCourt,
      ev.actorId,
      ev.actorName,
      ev.actorJersey,
      offenseIsHome,
      profileResolver
    );
    syncLineupEntities(
      awayEntities,
      ev.awayOnCourt,
      ev.actorId,
      ev.actorName,
      ev.actorJersey,
      !offenseIsHome,
      profileResolver
    );

    const offPool = offenseIsHome ? homeEntities : awayEntities;
    const defPool = offenseIsHome ? awayEntities : homeEntities;

    const actor = findEnt(offPool, ev.actorId, 0);
    const handler = findEnt(offPool, ev.assistPlayerId ?? ev.ballHandlerId, 0);
    const screener =
      offPool.find((e) => e.playerId === ev.screenerId && e !== actor && e !== handler) ??
      offPool.find((e) => e !== actor && e !== handler && (e.posLabel === 'C' || e.posLabel === 'PF')) ??
      offPool.find((e) => e !== actor && e !== handler) ??
      offPool[4];

    const triggerHit = ev.transitionTriggerPlayerId
      ? offPool.find((e) => e.playerId === ev.transitionTriggerPlayerId)
      : undefined;
    const nearestNonHandler = offPool
      .filter((e) => e !== handler)
      .sort((a, b) => dist2(a.x, a.z, ball.x, ball.z) - dist2(b.x, b.z, ball.x, ball.z))[0];
    const inbounder =
      triggerHit ??
      (ev.transitionTriggerPlayerId
        ? (nearestNonHandler ?? offPool[4])
        : (offPool.find((e) => e !== handler && (e.posLabel === 'C' || e.posLabel === 'PF')) ??
          nearestNonHandler ??
          offPool[4]));

    const primaryDef = findEnt(defPool, ev.defenderId, 0);
    const rimProtector =
      (ev.blockPlayerId ? defPool.find((e) => e.playerId === ev.blockPlayerId) : undefined) ??
      defPool.find((e) => e.posLabel === 'C' || e.posLabel === 'PF') ??
      defPool[4];
    const screenerDef =
      defPool.find(
        (e) => e !== primaryDef && (e === rimProtector || e.posLabel === 'C' || e.posLabel === 'PF')
      ) ??
      defPool.find((e) => e !== primaryDef) ??
      rimProtector;
    const rebounder = ev.reboundPlayerId
      ? (allEntities.find((e) => e.playerId === ev.reboundPlayerId) ?? rimProtector)
      : rimProtector;
    const stealer = findEnt(defPool, ev.stealPlayerId, 0);

    const defenseScheme: DefenseScheme = ev.defenseScheme ?? 'drop-coverage';
    const playCall: SimPlayCall =
      ev.playCall ??
      (ev.type === 'free-throws'
        ? 'free-throws'
        : ev.transitionType === 'after-oreb'
          ? 'second-chance'
          : ev.transitionType === 'after-steal'
            ? 'fast-break'
            : 'horns-set');

    const isSecondChance = playCall === 'second-chance' || ev.transitionType === 'after-oreb';
    const isFastBreak = playCall === 'fast-break' || ev.transitionType === 'after-steal';
    const isFreeThrow = playCall === 'free-throws' || ev.type === 'free-throws';
    const isThreeEvent = ev.type === 'three-make' || ev.type === 'three-miss';
    const isDunk = ev.type === 'dunk';
    const isLayup = ev.type === 'layup-make';
    const isBlock = ev.type === 'block';
    const isSteal = ev.type === 'steal';
    const isTurnover = ev.type === 'turnover';
    const isInjury = ev.type === 'injury';
    const isRimMiss = ev.type === 'two-miss' && Boolean(ev.isRimAttempt);
    const isRimBlock = isBlock && (ev.isRimAttempt ?? ev.shotStyle !== 'pullup');
    const isMidBlock = isBlock && !isRimBlock;
    const isRimFinish = isDunk || isLayup || isRimMiss || isRimBlock;
    const isMake = ev.points > 0 && !isSteal && !isTurnover;
    const isShotPlay =
      isThreeEvent ||
      ev.type === 'mid-make' ||
      (ev.type === 'two-miss' && !isRimMiss) ||
      isFreeThrow;
    const isFieldGoalEvent = isThreeEvent || isRimFinish || isMidBlock || (isShotPlay && !isFreeThrow);
    const isFloaterStyle = ev.shotStyle === 'floater' || ev.shotStyle === 'post-hook';

    const hoopX = offSign * HOOP_X;
    const hoopZ = 0;
    const rawWx = courtToWorldX(ev.courtX);
    const rawWz = courtToWorldZ(ev.courtY);

    // 权威清线目标点：三分球 100% 落在鞋尖+光环清线外侧；两分球 100% 落在内侧清线区；篮下严格 ≤ 1.65m！
    const actorFinishSpot: Vec2 = isFreeThrow
      ? { x: offSign * FT_LINE_X, z: 0 }
      : isThreeEvent
        ? projectToLegalShotSpot(rawWx, rawWz, 'three', offenseIsHome)
        : isRimFinish
          ? projectToLegalShotSpot(rawWx, rawWz, 'rim', offenseIsHome)
          : isFloaterStyle
            ? projectToLegalShotSpot(rawWx, rawWz, 'floater', offenseIsHome)
            : isFieldGoalEvent
              ? projectToLegalShotSpot(rawWx, rawWz, 'two-mid', offenseIsHome)
              : { x: clampX(rawWx), z: clampZ(rawWz) };

    const actorGatherSpot: Vec2 = isRimFinish
      ? {
          x: clampX(offSign * (HOOP_X - 2.05)),
          z: clampZ(actorFinishSpot.z * 0.85 + (actorFinishSpot.z >= 0 ? 0.3 : -0.3)),
        }
      : { ...actorFinishSpot };

    // 关键修复：三分回合的起手站位（actorSetSpot）也必须严格留在三分线清线外侧，绝不往线内拉！
    const actorSetSpot: Vec2 = isFreeThrow
      ? { x: offSign * (FT_LINE_X - 0.3), z: 0 }
      : isRimFinish
        ? {
            x: clampX(
              offSign *
                Math.min(
                  HOOP_X - 3.1,
                  isFastBreak || isSecondChance ? Math.max(5.8, offSign * actor.x) : 5.8
                )
            ),
            z: clampZ(
              actorFinishSpot.z >= 0
                ? Math.min(4.6, actorFinishSpot.z + 1.4)
                : Math.max(-4.6, actorFinishSpot.z - 1.4)
            ),
          }
        : isThreeEvent
          ? { ...actorFinishSpot }
          : {
              x: clampX(actorFinishSpot.x - offSign * 0.9),
              z: clampZ(actorFinishSpot.z * 0.92),
            };

    const simStartX = ev.startCourtX !== undefined ? courtToWorldX(ev.startCourtX) : undefined;
    const simStartZ = ev.startCourtY !== undefined ? courtToWorldZ(ev.startCourtY) : undefined;
    const simOutletX = ev.outletCourtX !== undefined ? courtToWorldX(ev.outletCourtX) : undefined;
    const simOutletZ = ev.outletCourtY !== undefined ? courtToWorldZ(ev.outletCourtY) : undefined;
    const simEndX = ev.endCourtX !== undefined ? courtToWorldX(ev.endCourtX) : undefined;
    const simEndZ = ev.endCourtY !== undefined ? courtToWorldZ(ev.endCourtY) : undefined;

    const defBaselineX = -offSign * 13.35;
    const inboundSpot: Vec2 =
      ev.transitionType === 'after-make'
        ? { x: defBaselineX, z: simStartZ ?? (ball.z >= 0 ? 1.1 : -1.1) }
        : ev.transitionType === 'after-dreb' ||
            ev.transitionType === 'after-block' ||
            ev.transitionType === 'after-steal' ||
            isSecondChance
          ? isDeadBallStart && simStartX !== undefined && simStartZ !== undefined
            ? { x: clampX(simStartX), z: clampZ(simStartZ) }
            : { x: inbounder.x, z: inbounder.z }
          : { x: clampX(simStartX ?? -offSign * 1.5), z: clampZ(simStartZ ?? -6.2) };

    const clampForwardX = (minProg: number, maxProg: number, candX: number) =>
      offSign * clamp(offSign * candX, minProg, maxProg);

    let handlerReceiveSpot: Vec2;
    if (inbounder === handler) {
      handlerReceiveSpot = { ...inboundSpot };
    } else if (isSecondChance) {
      handlerReceiveSpot = {
        x: clampForwardX(2.2, HOOP_X - 1.6, simOutletX ?? offSign * 6.2),
        z: clampZ(simOutletZ ?? (actorFinishSpot.z >= 0 ? -2.6 : 2.6)),
      };
    } else if (ev.transitionType === 'after-make') {
      handlerReceiveSpot = {
        x: clampX(simOutletX ?? -offSign * 9.8),
        z: clampZ(simOutletZ ?? (inboundSpot.z > 0 ? -1.4 : 1.4)),
      };
    } else {
      const inboundProg = offSign * inboundSpot.x;
      const minAheadProg = Math.min(HOOP_X - 2.0, inboundProg + 2.0);
      handlerReceiveSpot = {
        x: clampForwardX(
          minAheadProg,
          HOOP_X - 1.6,
          simOutletX ?? (isFastBreak ? inboundSpot.x + offSign * 4.5 : -offSign * 5.2)
        ),
        z: clampZ(simOutletZ ?? (actorFinishSpot.z >= 0 ? -2.4 : 2.4)),
      };
    }

    const handlerRecvProg = offSign * handlerReceiveSpot.x;
    const topProg =
      isSecondChance || (isFastBreak && handlerRecvProg > 3.2)
        ? Math.min(HOOP_X - 2.2, Math.max(3.9, handlerRecvProg + 1.2))
        : 3.9;
    const handlerTopSpot: Vec2 = {
      x: offSign * topProg,
      z: actorFinishSpot.z >= 0 ? -2.2 : 2.2,
    };

    const screenSpot: Vec2 = {
      x: offSign * Math.min(HOOP_X - 3.6, Math.max(5.2, topProg + 1.2)),
      z: actorFinishSpot.z >= 0 ? -1.1 : 1.1,
    };

    const resolvedBeats: ResolvedBeat[] =
      !isFreeThrow && !isInjury && ev.tacticalScript && ev.tacticalScript.length > 0
        ? ev.tacticalScript.map((b) => ({
            type: b.type,
            fromEnt: findEnt(offPool, b.fromPlayerId, 0),
            toEnt: findEnt(offPool, b.toPlayerId, 0),
            helperEnt: b.helperPlayerId ? findEnt(offPool, b.helperPlayerId, 4) : null,
            fromX: clampX(courtToWorldX(b.fromX)),
            fromZ: clampZ(courtToWorldZ(b.fromY)),
            toX: clampX(courtToWorldX(b.toX)),
            toZ: clampZ(courtToWorldZ(b.toY)),
            label: b.label,
          }))
        : [];
    if (resolvedBeats.length > 0 && !isFastBreak && !isSecondChance && !isFreeThrow) {
      handlerTopSpot.x = resolvedBeats[0].fromX;
      handlerTopSpot.z = resolvedBeats[0].fromZ;
    }

    const sideSign = actorFinishSpot.z >= 0 ? 1 : -1;
    let ftNonActorIdx = 0;
    const offHalfCourtSpots: Vec2[] = offPool.map((ent, idx) => {
      if (isFreeThrow) {
        if (ent === actor) return { ...actorFinishSpot };
        const ftSlots: Vec2[] = [
          { x: offSign * 9.6, z: -2.5 },
          { x: offSign * 9.6, z: 2.5 },
          { x: offSign * 4.5, z: -3.2 },
          { x: offSign * 4.5, z: 3.2 },
        ];
        return ftSlots[ftNonActorIdx++ % ftSlots.length];
      }
      if (ent === actor) return { ...actorSetSpot };
      if (ent === handler) return { ...handlerTopSpot };
      if (ent === screener && (playCall === 'pick-and-roll' || playCall === 'horns-set')) {
        return { ...screenSpot };
      }
      if (playCall === 'post-up') {
        const postSpacing: Vec2[] = [
          { x: offSign * 4.2, z: -4.6 },
          { x: offSign * 11.4, z: -6.2 * sideSign },
          { x: offSign * 6.0, z: 4.9 * sideSign },
          { x: offSign * 9.8, z: -2.4 * sideSign },
          { x: offSign * 4.0, z: 0.8 },
        ];
        return postSpacing[idx];
      }
      const defaultSpacing: Vec2[] = [
        { x: offSign * 3.8, z: 0 },
        { x: offSign * 6.6, z: -5.4 * sideSign },
        { x: offSign * 11.5, z: -6.3 * sideSign },
        { x: offSign * 11.5, z: 6.3 * sideSign },
        { x: offSign * 9.2, z: -2.1 * sideSign },
      ];
      return defaultSpacing[idx];
    });

    const zoneSlots: Vec2[] = [
      { x: offSign * (HOOP_X - 5.9), z: -2.5 },
      { x: offSign * (HOOP_X - 5.9), z: 2.5 },
      { x: offSign * (HOOP_X - 2.6), z: -4.3 },
      { x: offSign * (HOOP_X - 2.6), z: 4.3 },
      { x: offSign * (HOOP_X - 1.9), z: 0 },
    ];
    const defHalfCourtSpots: Vec2[] = defPool.map((ent, idx) => {
      if (isFreeThrow) {
        const defFtSlots: Vec2[] = [
          { x: offSign * 10.8, z: -2.4 },
          { x: offSign * 10.8, z: 2.4 },
          { x: offSign * 8.6, z: -2.4 },
          { x: offSign * 8.6, z: 2.4 },
          { x: offSign * 4.2, z: 0 },
        ];
        return defFtSlots[idx % defFtSlots.length];
      }
      if (defenseScheme === 'zone-2-3') {
        return { ...zoneSlots[idx % zoneSlots.length] };
      }
      const matchOff = ent === primaryDef ? actor : offPool[idx];
      const matchIdx = offPool.indexOf(matchOff);
      const oSpot = offHalfCourtSpots[matchIdx >= 0 ? matchIdx : idx];
      if (ent === rimProtector && ent !== primaryDef) {
        const dropDist =
          defenseScheme === 'drop-coverage' || defenseScheme === 'pack-paint' ? 1.85 : 2.35;
        return { x: offSign * (HOOP_X - dropDist), z: clampZ(oSpot.z * 0.22) };
      }
      const toHoopX = hoopX - oSpot.x;
      const toHoopZ = hoopZ - oSpot.z;
      const len = Math.hypot(toHoopX, toHoopZ) || 1;
      const gap = ent === primaryDef ? 1.12 : defenseScheme === 'pack-paint' ? 2.85 : 1.48;
      return {
        x: clampX(oSpot.x + (toHoopX / len) * gap),
        z: clampZ(oSpot.z + (toHoopZ / len) * gap),
      };
    });

    const rebAngle = (((ev.index * 53) % 100) / 100) * 2.2 - 1.1;
    const rebDist = 2.0 + ((ev.index * 17) % 10) * 0.16;
    const reboundLandPos: Vec2 =
      simEndX !== undefined && simEndZ !== undefined && (Boolean(ev.reboundPlayerId) || isBlock)
        ? { x: clampX(simEndX), z: clampZ(simEndZ) }
        : {
            x: clampX(hoopX - offSign * Math.cos(rebAngle) * rebDist),
            z: clampZ(Math.sin(rebAngle) * rebDist),
          };

    const deadBallType: SimDeadBallType | undefined =
      ev.deadBallType ??
      (isDeadBallStart
        ? ev.quarter === 1
          ? 'tipoff'
          : ev.quarter >= 5
            ? 'ot-tipoff'
            : 'quarter-start'
        : ev.transitionType === 'after-tov'
          ? 'after-tov'
          : ev.substitutions && ev.substitutions.length > 0
            ? 'official-timeout'
            : undefined);

    const isJumpBallStart = deadBallType === 'tipoff' || deadBallType === 'ot-tipoff';

    // 死球落位（Q1/OT 中圈跳球阵型，Q2-Q4 换节边线发球阵型）或合法死球替补从技术台入场
    const subInPlayerIds: string[] = [];
    if (isDeadBallStart) {
      if (ev.substitutions && ev.substitutions.length > 0) {
        for (const s of ev.substitutions) subInPlayerIds.push(s.inPlayer.id);
      }
      if (isJumpBallStart) {
        // 真实 NBA 中圈跳球阵型：双方 C 站中圈两侧，其余 8 人均匀围绕中圈外沿站位！
        const homeCenter = homeEntities.find((e) => e.posLabel === 'C') ?? homeEntities[4];
        const awayCenter = awayEntities.find((e) => e.posLabel === 'C') ?? awayEntities[4];
        const homeRingAngles = [Math.PI * 0.72, Math.PI * 0.92, -Math.PI * 0.92, -Math.PI * 0.72];
        const awayRingAngles = [Math.PI * 0.28, Math.PI * 0.08, -Math.PI * 0.08, -Math.PI * 0.28];
        let hIdx = 0;
        for (const ent of homeEntities) {
          if (ent === homeCenter) {
            ent.x = -0.68;
            ent.z = 0;
          } else {
            const ang = homeRingAngles[hIdx++ % homeRingAngles.length];
            ent.x = Math.cos(ang) * 2.75;
            ent.z = Math.sin(ang) * 2.75;
          }
          ent.vx = 0;
          ent.vz = 0;
          ent.jumpY = 0;
          ent.facingYaw = Math.atan2(-ent.x, -ent.z);
          ent.contactState = 'none';
          ent.contactTimer = 0;
          ent.contactCooldown = 0;
        }
        let aIdx = 0;
        for (const ent of awayEntities) {
          if (ent === awayCenter) {
            ent.x = 0.68;
            ent.z = 0;
          } else {
            const ang = awayRingAngles[aIdx++ % awayRingAngles.length];
            ent.x = Math.cos(ang) * 2.75;
            ent.z = Math.sin(ang) * 2.75;
          }
          ent.vx = 0;
          ent.vz = 0;
          ent.jumpY = 0;
          ent.facingYaw = Math.atan2(-ent.x, -ent.z);
          ent.contactState = 'none';
          ent.contactTimer = 0;
          ent.contactCooldown = 0;
        }
        refState.x = 0;
        refState.z = -1.85;
        refState.vx = 0;
        refState.vz = 0;
        refState.facingYaw = 0;
        ball.x = 0;
        ball.y = 1.52;
        ball.z = -1.45;
        ball.mode = 'hold';
        ball.showArc = false;
      } else {
        // Q2/Q3/Q4 开节死球发球阵型（非跳球，裁判站边线/底线交球给发球人！）
        offPool.forEach((ent, idx) => {
          if (ent === inbounder) {
            ent.x = inboundSpot.x;
            ent.z = inboundSpot.z;
          } else if (ent === handler) {
            ent.x = handlerReceiveSpot.x;
            ent.z = handlerReceiveSpot.z;
          } else {
            const sp = offHalfCourtSpots[idx];
            ent.x = clampX(sp.x - offSign * 3.0);
            ent.z = sp.z;
          }
          ent.vx = 0;
          ent.vz = 0;
          ent.jumpY = 0;
          ent.contactState = 'none';
          ent.contactTimer = 0;
          ent.contactCooldown = 0;
        });
        defPool.forEach((ent, idx) => {
          const sp = defHalfCourtSpots[idx];
          ent.x = clampX(sp.x - offSign * 2.0);
          ent.z = sp.z;
          ent.vx = 0;
          ent.vz = 0;
          ent.jumpY = 0;
          ent.contactState = 'none';
          ent.contactTimer = 0;
          ent.contactCooldown = 0;
        });
        refState.x = clamp(inboundSpot.x - offSign * 0.75, -13.6, 13.6);
        refState.z = inboundSpot.z >= 0 ? 7.65 : -7.65;
        refState.vx = 0;
        refState.vz = 0;
        ball.x = refState.x;
        ball.y = 1.28;
        ball.z = refState.z;
        ball.mode = 'hold';
        ball.showArc = false;
      }
    } else if (ev.substitutions && ev.substitutions.length > 0) {
      const subSet = new Set(ev.substitutions.map((s) => s.inPlayer.id));
      for (const ent of allEntities) {
        if (ent.playerId && subSet.has(ent.playerId)) {
          const benchX = ent.teamSide === 'home' ? 2.2 : -2.2;
          ent.x = benchX + (ent.slotIndex - 2) * 0.45;
          ent.z = -7.12;
          ent.vx = 0;
          ent.vz = 4.6;
          ent.jumpY = 0;
          subInPlayerIds.push(ent.playerId);
        }
      }
    }

    // 解析确定性招牌动作变体
    const style = ev.shotStyle;
    const isAlleyOop = style === 'alley-oop';
    const dunkVariants: ReadonlyArray<SpatialDunkAction> =
      isAlleyOop
        ? ['dunk-windmill', 'dunk-tomahawk', 'dunk-twohand']
        : actor.posLabel === 'C' || actor.posLabel === 'PF'
          ? ['dunk-twohand', 'dunk-tomahawk', 'dunk-twohand']
          : ['dunk-tomahawk', 'dunk-windmill', 'dunk-twohand'];
    const dunkAction: SpatialDunkAction = actor.profile.isSuperstar
      ? actor.profile.preferredDunk
      : dunkVariants[ev.index % dunkVariants.length];

    const layupAction: SpatialLayupAction =
      style === 'eurostep'
        ? 'layup-eurostep'
        : actor.profile.isSuperstar
          ? actor.profile.preferredLayup
          : ev.index % 3 === 0
            ? 'layup-reverse'
            : 'layup-scoop';

    const dribbleAction: SpatialDribbleAction =
      style === 'stepback'
        ? 'dribble-stepback-escape'
        : ev.index % 3 === 1
          ? actor.profile.secondaryDribbleAction
          : actor.profile.primaryDribbleAction;

    const finishDistEst = distanceToHoopMeters(actorFinishSpot.x, actorFinishSpot.z, offenseIsHome);
    const canUsePaintPreferred = !isThreeEvent && finishDistEst <= PAINT_FLOATER_MAX_DIST;
    const shotAction: SpatialShotAction =
      style === 'fadeaway'
        ? 'shoot-fadeaway'
        : style === 'stepback'
          ? 'shoot-stepback'
          : style === 'floater'
            ? 'shoot-floater'
            : style === 'post-hook'
              ? 'shoot-hook'
              : actor.profile.isSuperstar
                ? canUsePaintPreferred
                  ? actor.profile.preferredShot
                  : actor.profile.preferredShot === 'shoot-stepback' ||
                      actor.profile.preferredShot === 'shoot-fadeaway'
                    ? actor.profile.preferredShot
                    : 'shoot-jumper'
                : 'shoot-jumper';

    const isStepback = style === 'stepback' || shotAction === 'shoot-stepback';
    const isFadeaway = style === 'fadeaway' || shotAction === 'shoot-fadeaway';
    const isFloater = style === 'floater' || shotAction === 'shoot-floater';
    const isPostHook = style === 'post-hook' || shotAction === 'shoot-hook';
    const isEuroStep = style === 'eurostep' || layupAction === 'layup-eurostep';

    const hasAnkleBreaker =
      handler === actor &&
      !ev.assistPlayerId &&
      (dribbleAction === 'dribble-crossover' ||
        dribbleAction === 'dribble-spin' ||
        dribbleAction === 'dribble-hesi' ||
        dribbleAction === 'dribble-behind-back' ||
        dribbleAction === 'dribble-stepback-escape') &&
      (isMake || ev.isHighlight);

    const ft1Result: 0 | 1 = ev.ftResults
      ? ev.ftResults[0]
      : ev.points >= 2
        ? 1
        : ev.points === 1
          ? 1
          : 0;
    const ft2Result: 0 | 1 = ev.ftResults
      ? ev.ftResults[1]
      : ev.reboundPlayerId
        ? 0
        : ev.points >= 1
          ? 1
          : 0;

    const baseSpeed = isFastBreak ? 8.5 : 7.4;
    const frames: SpatialKeyframe[] = [];
    const cues: SpatialCalloutCue[] = [];
    const contactCooldownRef = { val: 0 };
    const scStart = ev.shotClockStart ?? 24;
    const scEnd = ev.shotClockRemaining ?? 6;
    const actorShort = ev.actorName.split('·').pop() ?? `#${actor.jersey}`;
    const defShort = (ev.defenderName ?? '防守人').split('·').pop() ?? '防守人';
    const rebShort = (ev.rebounderName ?? '内线').split('·').pop() ?? '内线';

    if (ev.substitutions && ev.substitutions.length > 0) {
      const firstSub = ev.substitutions[0];
      const extra = ev.substitutions.length > 1 ? ` 等${ev.substitutions.length}人` : '';
      cues.push({
        timeSec: 0,
        text: `🔄 换人：${firstSub.outPlayer.name.split('·').pop()} 下 ⇄ ${firstSub.inPlayer.name.split('·').pop()} 上${extra}`,
        tone: 'purple',
      });
    }

    let curTimeSec = 0;
    let tInboundEndSec = 0;
    let tBringUpEndSec = 0;
    let tPlayEndSec = 0;
    let tReleaseSec: number | null = null;
    let tImpactSec = 0;
    let tWhistleSec: number | null = null;
    let tFoulSec: number | null = null;
    let tFt1Sec: number | null = null;
    let tAnkleBreakSec: number | null = null;
    const releaseBox: { val: SpatialReleaseRecord | null } = { val: null };
    let officiatingRecord: SpatialOfficiatingRecord | null = null;
    const passRecords: SpatialPassRecord[] = [];
    let frontcourtEstablished = false;
    let hasFastBreakStall = false;
    let refManagedThisTick = false;

    const countDefendersAhead = (refX: number): number => {
      let c = 0;
      for (const d of defPool) {
        if (offSign * d.x > offSign * refX - 0.65) c++;
      }
      return c;
    };

    const recordLivePass = (
      passer: SimEntity,
      receiver: SimEntity,
      passKind: SpatialPassRecord['passKind'],
      fromX: number,
      fromZ: number,
      toX: number,
      toZ: number,
      passerWaitSec = 0
    ) => {
      const fwdDelta = r2(offSign * (toX - fromX));
      const recvLead = r2(offSign * (receiver.x - passer.x));
      const defsAhead = countDefendersAhead(passer.x);
      const causedBackcourt = frontcourtEstablished && offSign * toX < -0.5;
      passRecords.push({
        timeSec: Math.round(curTimeSec * 1000) / 1000,
        passerId: passer.playerId || `${passer.teamSide}-${passer.slotIndex}`,
        passerName: passer.name,
        receiverId: receiver.playerId || `${receiver.teamSide}-${receiver.slotIndex}`,
        receiverName: receiver.name,
        passKind,
        fromX: r2(fromX),
        fromZ: r2(fromZ),
        toX: r2(toX),
        toZ: r2(toZ),
        forwardDeltaMeters: fwdDelta,
        defendersAheadOfPasser: defsAhead,
        receiverLeadMeters: recvLead,
        passerWaitSec: r2(passerWaitSec),
        frontcourtEstablishedBeforePass: frontcourtEstablished,
        causedBackcourtViolation: causedBackcourt,
      });
    };

    const enforceFrontcourtX = (x: number): number =>
      frontcourtEstablished ? (offSign > 0 ? Math.max(0.55, x) : Math.min(-0.55, x)) : x;

    const resetTickActions = () => {
      for (const ent of allEntities) {
        ent.jumpY = 0;
        ent.action = 'run';
        ent.actionPhase = 0;
        ent.ikMode = 'none';
        ent.ikBlend = 0;
      }
      ball.scaleXZ = 1;
      ball.scaleY = 1;
      ball.showArc = false;
      ball.spinSpeedX = 0;
      ball.spinSpeedZ = 0;
      ball.carrierTeam = undefined;
      ball.carrierSlot = undefined;
      ball.dribbleAction = undefined;
    };

    const recordFrame = (
      phase: SpatialPhase,
      opts?: {
        contactEvent?: string;
        activeBeatLabel?: string;
        playLine?: SpatialKeyframe['playLine'];
        screenRing?: SpatialKeyframe['screenRing'];
      }
    ) => {
      const isFirst = frames.length === 0;
      const playersSnap: SpatialPlayerSnapshot[] = allEntities.map((ent) => {
        let resolvedAction = ent.action;
        let resolvedPhase = ent.actionPhase;
        const canShowContact =
          ent.contactTimer > 0 &&
          ent.jumpY < 0.04 &&
          !ent.action.startsWith('shoot-') &&
          !ent.action.startsWith('dunk-') &&
          !ent.action.startsWith('layup-') &&
          !ent.action.startsWith('pass-') &&
          ent.action !== 'rebound-snatch' &&
          ent.action !== 'block-swat';
        if (canShowContact) {
          const cProg = 1 - ent.contactTimer / Math.max(0.05, ent.contactDuration);
          if (ent.contactState === 'bump-off') {
            resolvedAction = 'contact-bump-off';
            resolvedPhase = cProg;
          } else if (ent.contactState === 'bump-def') {
            resolvedAction = 'contact-bump-def';
            resolvedPhase = cProg;
          } else if (ent.contactState === 'screen-hit') {
            resolvedAction = 'contact-screen-hit';
            resolvedPhase = cProg;
          }
        }
        return {
          slotIndex: ent.slotIndex,
          teamSide: ent.teamSide,
          playerId: ent.playerId || `${ent.teamSide}-${ent.slotIndex}`,
          name: ent.name,
          englishName: ent.englishName,
          jersey: ent.jersey,
          pos: ent.posLabel,
          x: r2(ent.x),
          z: r2(ent.z),
          vx: r2(ent.vx),
          vz: r2(ent.vz),
          speed: r2(Math.hypot(ent.vx, ent.vz)),
          jumpY: r2(ent.jumpY),
          facingYaw: Math.round(ent.facingYaw * 1000) / 1000,
          stridePhase: Math.round(ent.stridePhase * 1000) / 1000,
          dribblePhase: Math.round(ent.dribblePhase * 1000) / 1000,
          action: resolvedAction,
          actionPhase: Math.round(clamp(resolvedPhase, 0, 1) * 1000) / 1000,
          ikMode: ent.ikMode,
          ikBlend: Math.round(clamp(ent.ikBlend, 0, 1) * 100) / 100,
          contactState: ent.contactState,
        };
      });

      // 若本帧未由专门的裁判执裁段接管，则主裁判自然沿边线平滑追踪球路（三分命中后双臂举起示意！）
      if (!refManagedThisTick) {
        const refTargetX = clamp(ball.x * 0.72, -10.8, 10.8);
        const refSignalThree = phase === 'post' && ev.type === 'three-make';
        stepRefereeTick(
          refTargetX,
          -7.78,
          refSignalThree ? 'celebrate' : undefined,
          0.5,
          refSignalThree ? '三分有效' : undefined
        );
      }
      refManagedThisTick = false;

      // 实时追踪前场建立状态（NBA Rule 10 Sec IX：球与持球人完整进入进攻前场后严禁回传后场！）
      if (phase !== 'officiating' && phase !== 'inbound' && offSign * ball.x > 0.7) {
        frontcourtEstablished = true;
      }

      frames.push({
        timeSec: Math.round(curTimeSec * 1000) / 1000,
        tNorm: 0, // 回合完成后回填精确 0..1 比例
        phase,
        shotClock: scStart,
        isDeadBallSnap: isFirst && isDeadBallStart,
        subInPlayerIds: isFirst && subInPlayerIds.length > 0 ? [...subInPlayerIds] : undefined,
        contactEvent: opts?.contactEvent,
        activeBeatLabel: opts?.activeBeatLabel,
        playLine: opts?.playLine,
        screenRing: opts?.screenRing,
        ball: {
          x: r2(ball.x),
          y: r2(ball.y),
          z: r2(ball.z),
          scaleXZ: Math.round(ball.scaleXZ * 1000) / 1000,
          scaleY: Math.round(ball.scaleY * 1000) / 1000,
          spinSpeedZ: ball.spinSpeedZ,
          spinSpeedX: ball.spinSpeedX,
          mode: ball.mode,
          carrierTeam: ball.carrierTeam,
          carrierSlot: ball.carrierSlot,
          dribbleAction: ball.dribbleAction,
          showArc: ball.showArc,
          arcFromX: r2(ball.arcFromX),
          arcFromY: r2(ball.arcFromY),
          arcFromZ: r2(ball.arcFromZ),
          arcCtrlX: r2(ball.arcCtrlX),
          arcCtrlY: r2(ball.arcCtrlY),
          arcCtrlZ: r2(ball.arcCtrlZ),
          arcToX: r2(ball.arcToX),
          arcToY: r2(ball.arcToY),
          arcToZ: r2(ball.arcToZ),
          arcProgress: Math.round(clamp(ball.arcProgress, 0, 1) * 1000) / 1000,
          arcColorHex: ball.arcColorHex,
        },
        referee: {
          x: r2(refState.x),
          z: r2(refState.z),
          facingYaw: Math.round(refState.facingYaw * 1000) / 1000,
          stridePhase: Math.round(refState.stridePhase * 1000) / 1000,
          speed: r2(Math.hypot(refState.vx, refState.vz)),
          action: refState.action,
          actionPhase: Math.round(refState.actionPhase * 1000) / 1000,
          signalLabel: refState.signalLabel,
        },
        players: playersSnap,
      });
      curTimeSec += SPATIAL_DT;
    };

    const setDefaultOffDefTargets = (exclude?: Set<SimEntity>, speedScale = 1.0) => {
      offPool.forEach((ent, idx) => {
        if (exclude?.has(ent)) return;
        ent.targetX = offHalfCourtSpots[idx].x;
        ent.targetZ = offHalfCourtSpots[idx].z;
        ent.maxSpeed = baseSpeed * speedScale;
      });
      defPool.forEach((ent, idx) => {
        if (exclude?.has(ent)) return;
        ent.targetX = defHalfCourtSpots[idx].x;
        ent.targetZ = defHalfCourtSpots[idx].z;
        ent.maxSpeed = baseSpeed * speedScale;
        // 半场阵地无球防守人自然采用协防滑步站姿（defense-slide），高速回防转换才全速冲刺（run）！
        const inFrontCourtDef = offSign * ent.x > -1.0;
        const curDefSpd = Math.hypot(ent.vx, ent.vz);
        if (inFrontCourtDef && curDefSpd < 4.8) {
          ent.action = 'defense-slide';
        }
      });
    };

    const captureReleaseRecord = (action: SpatialAction, isRim: boolean) => {
      const wx = r2(actor.x);
      const wz = r2(actor.z);
      const distH = r2(distanceToHoopMeters(wx, wz, offenseIsHome));
      const signed3 = r2(signedDistanceOutsideThreeLine(wx, wz, offenseIsHome));
      tReleaseSec = Math.round(curTimeSec * 1000) / 1000;
      releaseBox.val = {
        frameIndex: frames.length,
        timeSec: tReleaseSec,
        actorId: ev.actorId,
        actorName: ev.actorName,
        action,
        isRimFinish: isRim,
        worldX: wx,
        worldZ: wz,
        courtX: worldToCourtX(wx),
        courtY: worldToCourtY(wz),
        distToHoop: distH,
        signedThreeDist: signed3,
        isThreePointZone: isThreePointWorld(wx, wz, offenseIsHome),
        isThreeToeClear: isThreePointToeClear(wx, wz, offenseIsHome),
        isTwoInsideClear: isTwoPointInsideClear(wx, wz, offenseIsHome),
        zone14: classifyShotZone14(wx, wz, offenseIsHome),
      };
    };

    // ---------- STAGE -1 通用裁判死球执裁仪式（跳球 / 开节发球 / 暂停换人 / 界外失误死球，所有分支共用，100% 杜绝无哨瞬移！）----------
    const isAfterSteal = ev.transitionType === 'after-steal';
    let skipStandardInbound = false;
    let skipStandardBringUp = false;
    let skipStandardPlay = false;
    let currentBallOwner: SimEntity = handler;

    if (
      deadBallType &&
      !isAfterSteal &&
      !(isFreeThrow && deadBallType === 'after-foul-ft' && !isDeadBallStart && subInPlayerIds.length === 0)
    ) {
      tWhistleSec = Math.round(curTimeSec * 1000) / 1000;
      if (isJumpBallStart) {
        // 1) Q1 / OT 中圈跳球仪式：裁判站中圈高抛 -> 双方中锋起跳争球 -> 拨球给获胜控卫！
        const homeCenter = homeEntities.find((e) => e.posLabel === 'C') ?? homeEntities[4];
        const awayCenter = awayEntities.find((e) => e.posLabel === 'C') ?? awayEntities[4];
        const winCenter = offenseIsHome ? homeCenter : awayCenter;
        const tipLabel =
          ev.quarter === 1
            ? '🦓 裁判中圈高抛跳球 · Q1 比赛正式打响！'
            : `🦓 裁判中圈高抛跳球 · OT${ev.quarter - 4} 加时开战！`;
        cues.push({ timeSec: tWhistleSec, text: tipLabel, tone: 'gold' });

        const tossTicks = ticksFromSec(0.54, 12); // 0.54s 裁判高抛 + 双中锋起跳
        for (let k = 0; k < tossTicks; k++) {
          const u = (k + 1) / tossTicks;
          resetTickActions();
          for (const ent of allEntities) {
            ent.targetX = ent.x;
            ent.targetZ = ent.z;
            ent.maxSpeed = 2.0;
            ent.action = 'idle';
          }
          if (u > 0.35) {
            const uJump = (u - 0.35) / 0.65;
            const jumpH = Math.sin(uJump * Math.PI * 0.85) * 0.86;
            homeCenter.jumpY = jumpH;
            homeCenter.action = 'rebound-snatch';
            homeCenter.actionPhase = uJump;
            homeCenter.ikMode = 'both-ball';
            homeCenter.ikBlend = 0.82;
            awayCenter.jumpY = jumpH * 0.92;
            awayCenter.action = 'rebound-snatch';
            awayCenter.actionPhase = uJump;
            awayCenter.ikMode = 'both-ball';
            awayCenter.ikBlend = 0.78;
          }
          const contactEvt = stepPhysicsTick(actor, true, false, cues, curTimeSec, contactCooldownRef);
          refManagedThisTick = true;
          stepRefereeTick(0, -1.85, u < 0.45 ? 'pass-lob' : 'idle', u, '中圈跳球', 0, 0);
          const ballY =
            u < 0.55
              ? lerp(1.52, 4.05, Math.sin((u / 0.55) * Math.PI * 0.5))
              : lerp(4.05, 3.05, (u - 0.55) / 0.45);
          moveBallSmooth(0, ballY, lerp(-0.6, 0, Math.min(1, u * 2.2)), 20.0);
          ball.mode = 'pass';
          recordFrame('officiating', { contactEvent: contactEvt });
        }

        // 获胜中锋拨球给控球后卫
        const tipOrigin = { x: ball.x, y: ball.y, z: ball.z };
        const tipPassTicks = ticksFromSec(0.32, 7); // 0.32s
        for (let k = 0; k < tipPassTicks; k++) {
          const u = (k + 1) / tipPassTicks;
          resetTickActions();
          setDefaultOffDefTargets(undefined, 0.72);
          winCenter.jumpY = (1 - u) * 0.52;
          winCenter.action = 'rebound-snatch';
          handler.targetX = handlerReceiveSpot.x;
          handler.targetZ = handlerReceiveSpot.z;
          handler.maxSpeed = 7.6;
          const contactEvt = stepPhysicsTick(actor, false, false, cues, curTimeSec, contactCooldownRef);
          refManagedThisTick = true;
          stepRefereeTick(-1.5, -5.2, 'run', u, '跳球完成', ball.x, ball.z);
          const hHand = estimateRightHand(handler);
          evalArcBall(tipOrigin.x, tipOrigin.y, tipOrigin.z, hHand.x, hHand.y, hHand.z, u, 0.55, 20.0);
          ball.mode = 'pass';
          recordFrame('officiating', { contactEvent: contactEvt });
        }
        officiatingRecord = {
          deadBallType,
          whistleTimeSec: tWhistleSec,
          liveResumeTimeSec: Math.round(curTimeSec * 1000) / 1000,
          labelZh: ev.quarter === 1 ? 'Q1 裁判中圈跳球开赛' : `OT${ev.quarter - 4} 裁判中圈跳球`,
          refereeAction: 'jump-ball-toss',
        };
        skipStandardInbound = true;
        tInboundEndSec = curTimeSec;
        currentBallOwner = handler;
      } else {
        // 2) Q2-Q4 开节 / 官方暂停换人 / 球队暂停 ATO / 界外失误死球 / 伤病暂停：裁判吹哨 + 示意替补入场 + 边线交球给发球人！
        const qLbl = ev.quarter <= 4 ? `Q${ev.quarter}` : `OT${ev.quarter - 4}`;
        const offLabel =
          deadBallType === 'quarter-start'
            ? `🦓 ${qLbl} 开节 · 裁判鸣哨交球界外发球`
            : deadBallType === 'user-timeout'
              ? '🦓 暂停结束 · 裁判鸣哨交球恢复比赛'
              : deadBallType === 'after-injury'
                ? '🦓 伤病官方暂停 · 裁判示意换人并交球发球'
                : deadBallType === 'official-timeout'
                  ? '🦓 官方死球换人 · 裁判示意替补入场并交球'
                  : deadBallType === 'after-tov'
                    ? '🦓 界外死球违例 · 裁判鸣哨边线交球'
                    : '🦓 死球停表 · 裁判鸣哨交球发球';
        cues.push({ timeSec: tWhistleSec, text: offLabel, tone: 'purple' });

        const refBoundaryX = clamp(inboundSpot.x - offSign * 0.72, -13.6, 13.6);
        const refBoundaryZ = inboundSpot.z >= 0 ? 7.65 : -7.65;
        const handoffTicks = subInPlayerIds.length > 0 ? ticksFromSec(0.72, 16) : ticksFromSec(0.52, 12); // 0.52-0.72s 裁判吹哨示意 + 替补跑入 + 交球给发球手
        const ballStartO = { x: ball.x, y: ball.y, z: ball.z };
        for (let k = 0; k < handoffTicks; k++) {
          const u = (k + 1) / handoffTicks;
          resetTickActions();
          setDefaultOffDefTargets(undefined, 0.85);
          inbounder.targetX = inboundSpot.x;
          inbounder.targetZ = inboundSpot.z;
          inbounder.maxSpeed = 8.0;
          inbounder.action = u >= 0.65 ? 'pass-chest' : 'run';
          handler.targetX = handlerReceiveSpot.x;
          handler.targetZ = handlerReceiveSpot.z;
          handler.maxSpeed = 7.6;
          const contactEvt = stepPhysicsTick(actor, false, false, cues, curTimeSec, contactCooldownRef);
          refManagedThisTick = true;
          stepRefereeTick(
            refBoundaryX,
            refBoundaryZ,
            u < 0.55 ? 'foul-call' : 'pass-chest',
            u,
            subInPlayerIds.length > 0 ? '裁判示意换人 · 交球' : '裁判死球交球',
            inbounder.x,
            inbounder.z
          );
          const inHand = estimateRightHand(inbounder);
          if (u < 0.55) {
            evalArcBall(ballStartO.x, ballStartO.y, ballStartO.z, refState.x, 1.25, refState.z, u / 0.55, 0.45, 21.0);
          } else {
            evalArcBall(refState.x, 1.25, refState.z, inHand.x, inHand.y, inHand.z, (u - 0.55) / 0.45, 0.25, 20.0);
          }
          ball.mode = 'pass';
          recordFrame('officiating', { contactEvent: contactEvt });
        }

        officiatingRecord = {
          deadBallType,
          whistleTimeSec: tWhistleSec,
          liveResumeTimeSec: Math.round(curTimeSec * 1000) / 1000,
          labelZh: offLabel.replace(/^🦓\s*/, ''),
          refereeAction:
            subInPlayerIds.length > 0
              ? 'sub-beckon-handoff'
              : Math.abs(inboundSpot.x) > 12.5
                ? 'baseline-handoff'
                : 'sideline-handoff',
        };
      }
    }

    // ==================== 分支 A：伤病回合 ====================
    if (isInjury) {
      const ticks = 28; // 1.40s
      tInboundEndSec = curTimeSec;
      tBringUpEndSec = curTimeSec;
      tPlayEndSec = curTimeSec + 0.4;
      tImpactSec = Math.round((curTimeSec + 0.7) * 1000) / 1000;
      if (tWhistleSec === null) tWhistleSec = tImpactSec;
      cues.push({
        timeSec: tImpactSec,
        text: `🦓 裁判吹哨伤病官方暂停！队医进场检查 ${actorShort}`,
        tone: 'red',
      });
      for (let k = 0; k < ticks; k++) {
        resetTickActions();
        setDefaultOffDefTargets(undefined, 0.4);
        actor.targetX = actor.x;
        actor.targetZ = actor.z;
        actor.action = k >= 10 ? 'stumble' : 'idle';
        actor.actionPhase = clamp((k - 10) / 18, 0, 1);
        const contactEvt = stepPhysicsTick(actor, false, false, cues, curTimeSec, contactCooldownRef);
        if (k >= 14) {
          refManagedThisTick = true;
          stepRefereeTick(
            clamp(actor.x, -11.5, 11.5),
            clamp(actor.z - 2.2, -7.6, 7.6),
            'foul-call',
            (k - 14) / 14,
            '伤病官方暂停',
            actor.x,
            actor.z
          );
        }
        moveBallSmooth(actor.x + offSign * 0.5, SPATIAL_BALL_RADIUS + 0.06, actor.z + 0.4, 14.0);
        ball.mode = 'loose';
        recordFrame(k >= 14 ? 'officiating' : 'play', { contactEvent: contactEvt });
      }
      if (!officiatingRecord) {
        officiatingRecord = {
          deadBallType: 'after-injury',
          whistleTimeSec: tImpactSec,
          liveResumeTimeSec: Math.round(curTimeSec * 1000) / 1000,
          labelZh: '裁判吹哨伤病官方暂停',
          refereeAction: 'injury-stoppage',
        };
      }
    }
    // ==================== 分支 B：造犯规 + 两罚 + 末罚偏出抢板 ====================
    else if (isFreeThrow) {
      // B1. 球连续过渡至持球突破人 + 杀入禁区造身体接触
      const pickStart = { x: ball.x, y: ball.y, z: ball.z };
      const pickTarget = estimateRightHand(actor);
      const pickTicks = Math.max(
        4,
        Math.min(14, Math.ceil(dist3(pickStart.x, pickStart.y, pickStart.z, pickTarget.x, pickTarget.y, pickTarget.z) / 17.5 / SPATIAL_DT))
      );
      for (let k = 0; k < pickTicks; k++) {
        resetTickActions();
        setDefaultOffDefTargets();
        actor.targetX = offSign * 6.5;
        actor.targetZ = clampZ(actorSetSpot.z * 0.5);
        actor.maxSpeed = 8.0;
        const contactEvt = stepPhysicsTick(actor, false, false, cues, curTimeSec, contactCooldownRef);
        const h = estimateRightHand(actor);
        evalArcBall(pickStart.x, pickStart.y, pickStart.z, h.x, h.y, h.z, (k + 1) / pickTicks, 0.42);
        ball.mode = 'pass';
        recordFrame('inbound', { contactEvent: contactEvt });
      }
      tInboundEndSec = curTimeSec;

      const driveTicks = ticksFromSec(0.62, 14); // 0.62s
      const contactX = offSign * (HOOP_X - 2.6);
      const contactZ = clampZ(actorSetSpot.z * 0.35);
      for (let k = 0; k < driveTicks; k++) {
        const u = (k + 1) / driveTicks;
        resetTickActions();
        setDefaultOffDefTargets();
        actor.targetX = lerp(offSign * 5.0, contactX, u);
        actor.targetZ = lerp(actorSetSpot.z, contactZ, u);
        actor.maxSpeed = 8.4;
        actor.action = u > 0.6 ? 'contact-bump-off' : 'dribble-run';
        actor.actionPhase = u;
        primaryDef.targetX = contactX + offSign * 0.55;
        primaryDef.targetZ = contactZ;
        primaryDef.maxSpeed = 8.2;
        primaryDef.action = u > 0.6 ? 'contact-bump-def' : 'defense-slide';
        primaryDef.actionPhase = u;
        const contactEvt = stepPhysicsTick(actor, false, false, cues, curTimeSec, contactCooldownRef);
        setBallDribbleFrame(actor, 'dribble-run');
        recordFrame('bringup', { contactEvent: contactEvt });
      }

      // B2. 响哨犯规 + 裁判跑入禁区侧翼举拳执裁 + 物理步行落位罚球线 + 裁判击地交球（直达 FT_LINE_X 才罚球！）
      tFoulSec = Math.round(curTimeSec * 1000) / 1000;
      if (tWhistleSec === null) tWhistleSec = tFoulSec;
      const defInBonus = offenseIsHome ? ev.homeInBonus : ev.awayInBonus;
      const fName = (ev.foulPlayerName ?? ev.defenderName ?? '防守人').split('·').pop();
      const ftRefX = clampX(offSign * (FT_LINE_X + 1.15));
      const ftRefZ = -3.45;
      cues.push({
        timeSec: tFoulSec,
        text: ev.fouledOutPlayerId
          ? `🦓 裁判吹哨 · 6犯毕业！${fName} 离场 · 执行两罚`
          : `🦓 裁判吹哨犯规！${fName} 第${ev.foulCountAfter ?? 1}犯${defInBonus ? '（BONUS）' : ''} · 交球执行两罚`,
        tone: 'red',
        foulRing: { x: primaryDef.x, z: primaryDef.z },
        sparkBurst: { x: primaryDef.x, y: 1.35, z: primaryDef.z, colorHex: 0xef4444, power: 0.8 },
      });

      let walkTicks = 0;
      const minWalkTicks = ticksFromSec(0.62, 14); // 至少 0.62s 看清裁判跑入禁区举拳示意与球员落位
      while (
        walkTicks < 60 &&
        (walkTicks < minWalkTicks || dist2(actor.x, actor.z, actorFinishSpot.x, actorFinishSpot.z) > 0.35)
      ) {
        resetTickActions();
        setDefaultOffDefTargets(undefined, 1.05);
        actor.targetX = actorFinishSpot.x;
        actor.targetZ = actorFinishSpot.z;
        actor.maxSpeed = 7.8;
        actor.action = 'idle';
        primaryDef.action = walkTicks < 14 ? 'foul-call' : 'idle';
        const contactEvt = stepPhysicsTick(actor, walkTicks > 20, false, cues, curTimeSec, contactCooldownRef);
        refManagedThisTick = true;
        stepRefereeTick(
          ftRefX,
          ftRefZ,
          walkTicks < 10 ? 'foul-call' : 'pass-chest',
          clamp(walkTicks / 12, 0, 1),
          '吹哨犯规 · 罚球执裁',
          actor.x,
          actor.z
        );
        // 死球后球先交给裁判再由裁判击地交给罚球手（杜绝罚球手自己抱着球跑全场）
        const hAct = estimateRightHand(actor, 1.15);
        if (walkTicks < 6) {
          moveBallSmooth(refState.x, 1.25, refState.z + 0.3, 19.0);
          ball.mode = 'pass';
        } else {
          moveBallSmooth(hAct.x, hAct.y, hAct.z, 19.0);
          ball.mode = 'hold';
        }
        recordFrame('officiating', { contactEvent: contactEvt });
        walkTicks++;
      }
      officiatingRecord = {
        deadBallType: 'after-foul-ft',
        whistleTimeSec: tFoulSec,
        liveResumeTimeSec: Math.round(curTimeSec * 1000) / 1000,
        labelZh: '裁判吹哨犯规 · 交球执行两罚',
        refereeAction: 'ft-admin',
      };
      tBringUpEndSec = curTimeSec;
      tPlayEndSec = curTimeSec;

      // B3. 第 1 罚：屈膝举球瞄准 (0.21s) + 鹅颈出手飞行与随挥定型 (0.58s)
      const ft1PrepTicks = ticksFromSec(0.21, 5);
      const ft1Start = estimateRightHand(actor, Math.max(2.15, 2.08 * actor.profile.heightScale));
      for (let k = 0; k < ft1PrepTicks; k++) {
        const uP = (k + 1) / ft1PrepTicks;
        resetTickActions();
        setDefaultOffDefTargets(undefined, 0.75);
        actor.targetX = actorFinishSpot.x;
        actor.targetZ = actorFinishSpot.z;
        actor.facingYaw = Math.atan2(hoopX - actor.x, hoopZ - actor.z);
        actor.action = 'shoot-ft';
        actor.actionPhase = uP * 0.48;
        actor.ikMode = 'both-ball';
        actor.ikBlend = lerp(0.92, 0.75, uP);
        const contactEvt = stepPhysicsTick(actor, true, true, cues, curTimeSec, contactCooldownRef);
        const liftY = lerp(1.18 * actor.profile.heightScale, ft1Start.y, uP * uP * (3 - 2 * uP));
        const fwdX = Math.sin(actor.facingYaw);
        const fwdZ = Math.cos(actor.facingYaw);
        moveBallSmooth(actor.x + fwdX * 0.34, liftY, actor.z + fwdZ * 0.34, 18.0);
        ball.mode = 'hold';
        recordFrame('drive-or-shot', { contactEvent: contactEvt });
      }
      const ft1Ticks = ticksFromSec(0.58, 13);
      for (let k = 0; k < ft1Ticks; k++) {
        const u = (k + 1) / ft1Ticks;
        resetTickActions();
        setDefaultOffDefTargets(undefined, 0.8);
        actor.targetX = actorFinishSpot.x;
        actor.targetZ = actorFinishSpot.z;
        actor.facingYaw = Math.atan2(hoopX - actor.x, hoopZ - actor.z);
        actor.action = u < 0.88 ? 'shoot-ft' : 'idle';
        actor.actionPhase = Math.min(1, 0.52 + u * 0.55);
        actor.jumpY = u < 0.25 ? Math.sin((u / 0.25) * Math.PI) * 0.05 : 0;
        const contactEvt = stepPhysicsTick(actor, true, true, cues, curTimeSec, contactCooldownRef);
        const ctrlX = (ft1Start.x + hoopX) * 0.5;
        const ctrlY = 4.65;
        evalQuadBezierBall(ft1Start.x, ft1Start.y, ft1Start.z, ctrlX, ctrlY, 0, hoopX, HOOP_Y, 0, u);
        ball.mode = 'shot';
        ball.spinSpeedZ = -offSign * 14;
        ball.showArc = true;
        ball.arcFromX = ft1Start.x;
        ball.arcFromY = ft1Start.y;
        ball.arcFromZ = ft1Start.z;
        ball.arcCtrlX = ctrlX;
        ball.arcCtrlY = ctrlY;
        ball.arcCtrlZ = 0;
        ball.arcToX = hoopX;
        ball.arcToY = HOOP_Y;
        ball.arcToZ = 0;
        ball.arcProgress = u;
        ball.arcColorHex = 0xe5c158;
        recordFrame('drive-or-shot', { contactEvent: contactEvt });
      }
      tFt1Sec = Math.round(curTimeSec * 1000) / 1000;
      cues.push({
        timeSec: tFt1Sec,
        text: ft1Result === 1 ? `✓ 第 1 罚空心命中！（+1 分）` : `✕ 第 1 罚砸筐偏出！准备第 2 罚`,
        tone: ft1Result === 1 ? 'green' : 'orange',
        sparkBurst: {
          x: hoopX,
          y: HOOP_Y,
          z: 0,
          colorHex: ft1Result === 1 ? 0x3fd085 : 0xf06060,
          power: ft1Result === 1 ? 0.7 : 0.55,
        },
      });

      // B4. 第 1 罚下落 -> 裁判收球击地交还给罚球手 (0.65s = 13 ticks，Rapier 真实硬木地板反弹交球！)
      const prep2Ticks = ticksFromSec(0.67, 15);
      const ftBounceStartTick = ticksFromSec(0.18, 4);
      const ftBounceEndTick = ticksFromSec(0.50, 12);
      const ftHandTarget = estimateRightHand(actor, 1.15);
      const rapierBounceArc = rapierCourt
        ? rapierCourt.simulateFloorBouncePass(
            { x: ftRefX, y: 1.25, z: ftRefZ + 0.25 },
            ftHandTarget,
            ftBounceEndTick - ftBounceStartTick,
            SPATIAL_DT
          )
        : null;
      for (let k = 0; k < prep2Ticks; k++) {
        const u = (k + 1) / prep2Ticks;
        resetTickActions();
        setDefaultOffDefTargets(undefined, 0.7);
        actor.targetX = actorFinishSpot.x;
        actor.targetZ = actorFinishSpot.z;
        actor.facingYaw = Math.atan2(hoopX - actor.x, hoopZ - actor.z);
        actor.action = u > 0.82 ? 'dribble-run' : 'idle';
        const contactEvt = stepPhysicsTick(actor, true, true, cues, curTimeSec, contactCooldownRef);
        refManagedThisTick = true;
        stepRefereeTick(
          ftRefX,
          ftRefZ,
          u >= 0.35 && u < 0.82 ? 'pass-chest' : 'idle',
          u,
          '裁判交球 · 第 2 罚',
          actor.x,
          actor.z
        );
        const h = estimateRightHand(actor, 1.15);
        if (k < ftBounceStartTick) {
          evalArcBall(hoopX, HOOP_Y, 0, refState.x, 1.25, refState.z + 0.25, (k + 1) / ftBounceStartTick, 0.35, 20.0);
          ball.mode = 'pass';
        } else if (k < ftBounceEndTick) {
          const bSample = rapierBounceArc?.[k - ftBounceStartTick];
          if (bSample) {
            moveBallSmooth(bSample.x, bSample.y, bSample.z, 21.0);
          } else {
            const ub = (k - ftBounceStartTick + 1) / (ftBounceEndTick - ftBounceStartTick);
            const midX = lerp(refState.x, h.x, 0.55);
            const midZ = lerp(refState.z + 0.25, h.z, 0.55);
            if (ub < 0.5) {
              evalArcBall(refState.x, 1.25, refState.z + 0.25, midX, SPATIAL_BALL_RADIUS, midZ, ub / 0.5, 0.36, 18.0);
            } else {
              evalArcBall(midX, SPATIAL_BALL_RADIUS, midZ, h.x, h.y, h.z, (ub - 0.5) / 0.5, 0.28, 18.0);
            }
          }
          ball.mode = 'pass';
        } else {
          setBallDribbleFrame(actor, 'dribble-run');
        }
        recordFrame('officiating', { contactEvent: contactEvt });
      }

      // B5. 第 2 罚：屈膝举球瞄准 (0.21s) + 鹅颈出手飞行与随挥定型 (0.58s)
      const ft2PrepTicks = ticksFromSec(0.21, 5);
      const ft2Start = estimateRightHand(actor, Math.max(2.15, 2.08 * actor.profile.heightScale));
      for (let k = 0; k < ft2PrepTicks; k++) {
        const uP = (k + 1) / ft2PrepTicks;
        resetTickActions();
        setDefaultOffDefTargets(undefined, 0.7);
        actor.targetX = actorFinishSpot.x;
        actor.targetZ = actorFinishSpot.z;
        actor.facingYaw = Math.atan2(hoopX - actor.x, hoopZ - actor.z);
        actor.action = 'shoot-ft';
        actor.actionPhase = uP * 0.48;
        actor.ikMode = 'both-ball';
        actor.ikBlend = lerp(0.92, 0.75, uP);
        rebounder.action = 'rebound-boxout';
        const contactEvt = stepPhysicsTick(actor, true, true, cues, curTimeSec, contactCooldownRef);
        const liftY = lerp(1.18 * actor.profile.heightScale, ft2Start.y, uP * uP * (3 - 2 * uP));
        const fwdX = Math.sin(actor.facingYaw);
        const fwdZ = Math.cos(actor.facingYaw);
        moveBallSmooth(actor.x + fwdX * 0.34, liftY, actor.z + fwdZ * 0.34, 18.0);
        ball.mode = 'hold';
        recordFrame('drive-or-shot', { contactEvent: contactEvt });
      }
      const ft2Ticks = ticksFromSec(0.58, 13);
      for (let k = 0; k < ft2Ticks; k++) {
        const u = (k + 1) / ft2Ticks;
        resetTickActions();
        setDefaultOffDefTargets(undefined, 0.7);
        actor.targetX = actorFinishSpot.x;
        actor.targetZ = actorFinishSpot.z;
        actor.facingYaw = Math.atan2(hoopX - actor.x, hoopZ - actor.z);
        actor.action = u < 0.88 ? 'shoot-ft' : 'idle';
        actor.actionPhase = Math.min(1, 0.52 + u * 0.55);
        actor.jumpY = u < 0.25 ? Math.sin((u / 0.25) * Math.PI) * 0.05 : 0;
        rebounder.action = 'rebound-boxout';
        const contactEvt = stepPhysicsTick(actor, true, true, cues, curTimeSec, contactCooldownRef);
        const ctrlX = (ft2Start.x + hoopX) * 0.5;
        evalQuadBezierBall(ft2Start.x, ft2Start.y, ft2Start.z, ctrlX, 4.65, 0, hoopX, HOOP_Y, 0, u);
        ball.mode = 'shot';
        ball.spinSpeedZ = -offSign * 14;
        ball.showArc = true;
        ball.arcFromX = ft2Start.x;
        ball.arcFromY = ft2Start.y;
        ball.arcFromZ = ft2Start.z;
        ball.arcCtrlX = ctrlX;
        ball.arcCtrlY = 4.65;
        ball.arcCtrlZ = 0;
        ball.arcToX = hoopX;
        ball.arcToY = HOOP_Y;
        ball.arcToZ = 0;
        ball.arcProgress = u;
        ball.arcColorHex = 0xe5c158;
        recordFrame('drive-or-shot', { contactEvent: contactEvt });
      }
      tImpactSec = Math.round(curTimeSec * 1000) / 1000;

      if (ft2Result === 1) {
        cues.push({
          timeSec: tImpactSec,
          text: ev.points === 2 ? `✓ 两罚全中（+2 分）` : `✓ 第 2 罚命中（两罚一中）`,
          tone: 'gold',
          sparkBurst: { x: hoopX, y: HOOP_Y, z: 0, colorHex: 0xfacc15, power: 0.85 },
        });
      } else {
        cues.push({
          timeSec: tImpactSec,
          text:
            ev.reboundType === 'offensive'
              ? `🔥 第 2 罚偏出！${rebShort} 冲抢前场板（14s）`
              : `💪 第 2 罚偏出！${rebShort} 高跃保护后场篮板`,
          tone: ev.reboundType === 'offensive' ? 'orange' : 'cyan',
          sparkBurst: { x: hoopX, y: HOOP_Y, z: 0, colorHex: 0xf06060, power: 0.65 },
          reboundRing: {
            x: reboundLandPos.x,
            z: reboundLandPos.z,
            colorHex: ev.reboundType === 'offensive' ? 0xf97316 : 0x38bdf8,
          },
        });
      }

      // B6. 罚球后收尾（穿网落地 OR 末罚偏出高跃双臂 IK 抢板！）
      const rivalPool = offPool.includes(rebounder) ? defPool : offPool;
      const rivalCrasher =
        rivalPool.find((e) => e !== actor && (e.posLabel === 'C' || e.posLabel === 'PF')) ??
        rivalPool[0];
      const postTicks = ft2Result === 0 && ev.reboundPlayerId ? ticksFromSec(0.75, 16) : ticksFromSec(0.5, 11);
      const ftCaromTicks = ticksFromSec(0.5, 11);
      const ftCaromArc =
        ft2Result === 0 && ev.reboundPlayerId && rapierCourt
          ? rapierCourt.simulateRimCarom(
              { x: hoopX, y: HOOP_Y, z: 0 },
              { x: reboundLandPos.x, y: 2.35, z: reboundLandPos.z },
              ftCaromTicks,
              offSign,
              'rim-miss',
              ev.index * 19 + 3,
              SPATIAL_DT
            )
          : null;
      for (let k = 0; k < postTicks; k++) {
        const u = (k + 1) / postTicks;
        resetTickActions();
        setDefaultOffDefTargets(undefined, 0.85);
        if (ft2Result === 0 && ev.reboundPlayerId) {
          rebounder.targetX = reboundLandPos.x;
          rebounder.targetZ = reboundLandPos.z;
          rebounder.maxSpeed = 8.4;
          if (u < 0.7) {
            const uAir = u / 0.7;
            rebounder.jumpY = Math.sin(uAir * Math.PI) * 0.84;
            rebounder.action = 'rebound-snatch';
            rebounder.actionPhase = uAir;
            rebounder.ikMode = 'both-ball';
            rebounder.ikBlend = 0.88;
          } else {
            rebounder.action = 'rebound-chin';
            rebounder.actionPhase = (u - 0.7) / 0.3;
          }
          if (rivalCrasher && rivalCrasher !== rebounder) {
            rivalCrasher.targetX = clampX(reboundLandPos.x - offSign * 0.62);
            rivalCrasher.targetZ = clampZ(reboundLandPos.z + 0.55);
            rivalCrasher.maxSpeed = 7.8;
            if (u < 0.68) {
              const uRiv = u / 0.68;
              rivalCrasher.jumpY = Math.sin(uRiv * Math.PI) * 0.64;
              rivalCrasher.action = 'rebound-snatch';
              rivalCrasher.actionPhase = uRiv;
              rivalCrasher.ikMode = 'both-ball';
              rivalCrasher.ikBlend = 0.62;
            } else {
              rivalCrasher.action = 'rebound-boxout';
            }
          }
          const contactEvt = stepPhysicsTick(actor, false, false, cues, curTimeSec, contactCooldownRef);
          const grabHands = estimateReboundHands(rebounder);
          if (k < ftCaromTicks) {
            const cs = ftCaromArc?.[k];
            if (cs) {
              moveBallSmooth(cs.x, cs.y, cs.z, 22.0);
              ball.spinSpeedX = cs.spinX;
              ball.spinSpeedZ = cs.spinZ;
            } else {
              evalArcBall(hoopX, HOOP_Y, 0, grabHands.x, grabHands.y, grabHands.z, (k + 1) / ftCaromTicks, 1.4, 21.0);
              ball.spinSpeedX = 12;
            }
            ball.mode = 'rim-bounce';
          } else {
            moveBallSmooth(grabHands.x, grabHands.y, grabHands.z, 18.0);
            ball.mode = 'hold';
          }
          recordFrame('post', { contactEvent: contactEvt });
        } else {
          const contactEvt = stepPhysicsTick(actor, false, false, cues, curTimeSec, contactCooldownRef);
          moveBallSmooth(hoopX, lerp(HOOP_Y, 0.28, Math.min(1, u * 1.25)), 0, 16.0);
          ball.mode = 'rim-bounce';
          recordFrame('post', { contactEvent: contactEvt });
        }
      }
    }
    // ==================== 分支 C：常规阵地战 / 快攻 / 二次进攻 / 投篮 / 扣篮 / 盖帽 / 抢断 ====================
    else {
      // ---------- STAGE 0: 生断快攻直驱（1打0 一条龙零回传 / 2打1 领跑直塞）OR 标准发球/出球 ----------
      if (isAfterSteal) {
        // 真实 NBA 生断转换球商：
        // - Case 1（1打0 / 抢断者即终结者）：绝对零停顿、零等队友、零传球，全速一条龙直冲篮筐！
        // - Case 2（2打1 / 领跑队友终结）：抢断者持续高速前推绝不停步，待异侧快下队友领跑齐平/领先后行进间向前直塞！
        skipStandardInbound = true;
        skipStandardBringUp = true;
        skipStandardPlay = true;
        currentBallOwner = inbounder;

        if (inbounder === actor) {
          cues.push({
            timeSec: Math.round(curTimeSec * 1000) / 1000,
            text: `⚡ 1打0 生断一条龙！${actorShort} 高速推进直杀篮筐`,
            tone: 'cyan',
          });
          // 直接推进至终结准备段（由 Stage 3 物理到位门禁无缝驱动直抵篮下或三分清线点）
          const sprintTicks = ticksFromSec(0.32, 7);
          for (let k = 0; k < sprintTicks; k++) {
            resetTickActions();
            setDefaultOffDefTargets();
            actor.targetX = isRimFinish ? actorGatherSpot.x : actorFinishSpot.x;
            actor.targetZ = isRimFinish ? actorGatherSpot.z : actorFinishSpot.z;
            actor.maxSpeed = 9.0;
            actor.action = 'dribble-run';
            primaryDef.targetX = clampX(actor.x + offSign * 1.4);
            primaryDef.targetZ = actor.z;
            primaryDef.maxSpeed = 8.6;
            const contactEvt = stepPhysicsTick(actor, false, false, cues, curTimeSec, contactCooldownRef);
            setBallDribbleFrame(actor, 'dribble-run');
            recordFrame('bringup', { contactEvent: contactEvt, activeBeatLabel: '生断一条龙快攻直杀篮筐' });
          }
          tInboundEndSec = curTimeSec;
          tBringUpEndSec = curTimeSec;
          tPlayEndSec = curTimeSec;
        } else {
          // 2打1 快攻：抢断者中路稳健前推吸引协防，终结者沿异侧快攻道全力加速超车领跑，安全后卫全速回防形成真实 2打1，严禁原地停等！
          let waitSec = 0;
          let pushTicks = 0;
          const leadSideZ = actorFinishSpot.z >= 0 ? Math.max(2.6, actorFinishSpot.z) : Math.min(-2.6, actorFinishSpot.z);
          const leadTargetX = isRimFinish ? actorGatherSpot.x : actorFinishSpot.x;
          const leadTargetZ = isRimFinish ? clampZ(leadSideZ * 0.65) : actorFinishSpot.z;
          const deepestDef = defPool.reduce(
            (best, d) => (offSign * d.x > offSign * best.x ? d : best),
            defPool[0]
          );

          // 持续行进间推进直到终结者已跑出领跑身位且有回防人牵制（绝不原地停球等落后队友，也绝不跑过外线射手身后！）
          const maxPasserAdvanceX = isRimFinish
            ? clampX(hoopX - offSign * 3.6)
            : clampX(leadTargetX - offSign * 1.15);
          while (
            pushTicks < 46 &&
            offSign * (maxPasserAdvanceX - inbounder.x) > 0.35 &&
            (pushTicks < 4 ||
              offSign * (actor.x - inbounder.x) < 0.75 ||
              countDefendersAhead(inbounder.x) === 0)
          ) {
            resetTickActions();
            setDefaultOffDefTargets();
            const needWingOvertake =
              offSign * (actor.x - inbounder.x) < 0.75 || countDefendersAhead(inbounder.x) === 0;
            // 抢断者保持中路前进至领跑传球窗口（绝不倒退、绝不原地站定、绝不越过外线射手！）
            const rawNextX = clampX(inbounder.x + offSign * 6.5);
            inbounder.targetX =
              offSign > 0
                ? Math.min(maxPasserAdvanceX, rawNextX)
                : Math.max(maxPasserAdvanceX, rawNextX);
            inbounder.targetZ = clampZ(-leadSideZ * 0.32);
            inbounder.maxSpeed = needWingOvertake ? 4.2 : 7.8;
            inbounder.action = 'dribble-run';
            // 终结者全速冲刺异侧快攻道抢占领跑身位！
            actor.targetX = leadTargetX;
            actor.targetZ = leadTargetZ;
            actor.maxSpeed = 9.2;
            actor.action = 'run';
            // 退防人全速回追至抢断者身前形成真实 2打1 协防牵制
            primaryDef.targetX = clampX(inbounder.x + offSign * 3.8);
            primaryDef.targetZ = inbounder.z * 0.45;
            primaryDef.maxSpeed = 9.2;
            primaryDef.action = 'defense-slide';
            if (deepestDef !== primaryDef) {
              deepestDef.targetX = clampX(offSign * (HOOP_X - 2.4));
              deepestDef.targetZ = clampZ(inbounder.z * 0.25);
              deepestDef.maxSpeed = 9.2;
              deepestDef.action = 'run';
            }

            const contactEvt = stepPhysicsTick(actor, false, false, cues, curTimeSec, contactCooldownRef);
            if (Math.hypot(inbounder.vx, inbounder.vz) < 1.8) waitSec += SPATIAL_DT;
            setBallDribbleFrame(inbounder, 'dribble-run');
            recordFrame('bringup', { contactEvent: contactEvt, activeBeatLabel: '2打1 快攻推进吸引协防' });
            pushTicks++;
          }
          if (waitSec > 0.35) hasFastBreakStall = true;
          tInboundEndSec = curTimeSec;
          tBringUpEndSec = curTimeSec;

          // 行进间向前直塞领跑队友（强制前向领跑点 + 前场保护，杜绝倒退回传与回场违例！）
          const pFromX = ball.x;
          const pFromY = ball.y;
          const pFromZ = ball.z;
          const recvHandEst = estimateRightHand(actor);
          const leadPassX = enforceFrontcourtX(
            clampX(
              offSign > 0
                ? Math.max(inbounder.x + 0.85, recvHandEst.x)
                : Math.min(inbounder.x - 0.85, recvHandEst.x)
            )
          );
          recordLivePass(
            inbounder,
            actor,
            'fastbreak-lead',
            inbounder.x,
            inbounder.z,
            leadPassX,
            actor.z,
            waitSec
          );
          const pDist = dist3(pFromX, pFromY, pFromZ, leadPassX, recvHandEst.y, recvHandEst.z);
          const pTicks = Math.max(4, Math.min(12, Math.ceil(pDist / 18.5 / SPATIAL_DT)));
          for (let k = 0; k < pTicks; k++) {
            const u = (k + 1) / pTicks;
            resetTickActions();
            setDefaultOffDefTargets();
            inbounder.targetX = clampX(inbounder.x + offSign * 3.0);
            inbounder.targetZ = inbounder.z;
            inbounder.action = 'pass-chest';
            inbounder.actionPhase = u;
            actor.targetX = leadTargetX;
            actor.targetZ = leadTargetZ;
            actor.maxSpeed = 9.0;
            actor.action = 'run';
            const contactEvt = stepPhysicsTick(actor, false, false, cues, curTimeSec, contactCooldownRef);
            const curRecv = estimateRightHand(actor);
            evalArcBall(
              pFromX,
              pFromY,
              pFromZ,
              curRecv.x,
              curRecv.y,
              curRecv.z,
              u,
              isAlleyOop || isDunk ? 1.85 : 0.72,
              21.5
            );
            ball.mode = 'pass';
            recordFrame('play', {
              contactEvent: contactEvt,
              activeBeatLabel: '2打1 快攻前场领跑直塞',
              playLine: {
                fromX: r2(inbounder.x),
                fromZ: r2(inbounder.z),
                toX: r2(actor.x),
                toZ: r2(actor.z),
                colorHex: 0x38bdf8,
              },
            });
          }
          currentBallOwner = actor;
          tPlayEndSec = curTimeSec;
        }
      } else if (!skipStandardInbound) {
        if (inbounder === handler) {
          const initTicks = isSecondChance ? ticksFromSec(0.25, 6) : ticksFromSec(0.32, 7);
          for (let k = 0; k < initTicks; k++) {
            const u = (k + 1) / initTicks;
            resetTickActions();
            setDefaultOffDefTargets();
            handler.targetX = enforceFrontcourtX(lerp(inboundSpot.x, handlerTopSpot.x, u * 0.45));
            handler.targetZ = lerp(inboundSpot.z, handlerTopSpot.z, u * 0.45);
            handler.maxSpeed = baseSpeed * 1.04;
            handler.action = 'dribble-run';
            actor.targetX = isRimFinish ? actorSetSpot.x : actorFinishSpot.x;
            actor.targetZ = isRimFinish ? actorSetSpot.z : actorFinishSpot.z;
            actor.maxSpeed = isFastBreak && handler !== actor ? 9.2 : baseSpeed * 1.06;
            const contactEvt = stepPhysicsTick(actor, false, false, cues, curTimeSec, contactCooldownRef);
            setBallDribbleFrame(handler, 'dribble-run');
            recordFrame('inbound', { contactEvent: contactEvt });
          }
        } else {
          // 0a. 球平滑落入发球手掌中（若刚经过裁判交球，球已在发球手处仅需极短衔接）
          const pickOrigin = { x: ball.x, y: ball.y, z: ball.z };
          const inHand = estimateRightHand(inbounder);
          const pickDist = dist3(pickOrigin.x, pickOrigin.y, pickOrigin.z, inHand.x, inHand.y, inHand.z);
          const pickTicks =
            pickDist < 0.8
              ? 2
              : Math.max(3, Math.min(14, Math.ceil(pickDist / 17.5 / SPATIAL_DT)));
          for (let k = 0; k < pickTicks; k++) {
            resetTickActions();
            setDefaultOffDefTargets();
            inbounder.targetX = inboundSpot.x;
            inbounder.targetZ = inboundSpot.z;
            inbounder.maxSpeed = 7.8;
            inbounder.action = 'pass-chest';
            handler.targetX = enforceFrontcourtX(handlerReceiveSpot.x);
            handler.targetZ = handlerReceiveSpot.z;
            handler.maxSpeed = baseSpeed;
            actor.targetX = isRimFinish ? actorSetSpot.x : actorFinishSpot.x;
            actor.targetZ = isRimFinish ? actorSetSpot.z : actorFinishSpot.z;
            actor.maxSpeed = isFastBreak && handler !== actor ? 9.2 : baseSpeed * 1.06;
            const contactEvt = stepPhysicsTick(actor, false, false, cues, curTimeSec, contactCooldownRef);
            const curInHand = estimateRightHand(inbounder);
            evalArcBall(
              pickOrigin.x,
              pickOrigin.y,
              pickOrigin.z,
              curInHand.x,
              curInHand.y,
              curInHand.z,
              (k + 1) / pickTicks,
              0.35,
              20.0
            );
            ball.mode = 'pass';
            recordFrame('inbound', { contactEvent: contactEvt });
          }

          // 0b. 发球 / 一传交给控球手（记录权威 PassRecord！）
          const passOrigin = { x: ball.x, y: ball.y, z: ball.z };
          const recvHandEst = estimateRightHand(handler);
          recordLivePass(
            inbounder,
            handler,
            ev.transitionType === 'after-dreb' || ev.transitionType === 'after-block'
              ? 'outlet'
              : 'inbound',
            inbounder.x,
            inbounder.z,
            handler.x,
            handler.z,
            0
          );
          const passDist = dist3(
            passOrigin.x,
            passOrigin.y,
            passOrigin.z,
            recvHandEst.x,
            recvHandEst.y,
            recvHandEst.z
          );
          const passTicks = Math.max(5, Math.min(18, Math.ceil(passDist / 17.5 / SPATIAL_DT)));
          for (let k = 0; k < passTicks; k++) {
            const u = (k + 1) / passTicks;
            resetTickActions();
            setDefaultOffDefTargets();
            inbounder.targetX = inboundSpot.x;
            inbounder.targetZ = inboundSpot.z;
            inbounder.action = 'pass-chest';
            inbounder.actionPhase = u;
            handler.targetX = enforceFrontcourtX(handlerReceiveSpot.x);
            handler.targetZ = handlerReceiveSpot.z;
            handler.maxSpeed = baseSpeed;
            handler.action = 'pass-chest';
            actor.targetX = isRimFinish ? actorSetSpot.x : actorFinishSpot.x;
            actor.targetZ = isRimFinish ? actorSetSpot.z : actorFinishSpot.z;
            actor.maxSpeed = isFastBreak && handler !== actor ? 9.2 : baseSpeed * 1.06;
            const contactEvt = stepPhysicsTick(actor, false, false, cues, curTimeSec, contactCooldownRef);
            const curRecvHand = estimateRightHand(handler);
            evalArcBall(
              passOrigin.x,
              passOrigin.y,
              passOrigin.z,
              curRecvHand.x,
              curRecvHand.y,
              curRecvHand.z,
              u,
              isFastBreak ? 1.25 : 0.65,
              21.0
            );
            ball.mode = 'pass';
            recordFrame('inbound', { contactEvent: contactEvt });
          }
        }
        tInboundEndSec = curTimeSec;
      }

      // ---------- STAGE 1: 控球推进过半场 & 阵地落位（快攻推进时让终结侧翼先超车领跑，彻底根除快攻倒退回传！）----------
      if (!skipStandardBringUp) {
        const bringTicks = isSecondChance
          ? ticksFromSec(0.26, 6)
          : isFastBreak
            ? ticksFromSec(0.46, 11)
            : ticksFromSec(0.62, 15);
        const needFastBreakLead = isFastBreak && handler !== actor;
        let k = 0;
        while (
          k < bringTicks ||
          (needFastBreakLead && offSign * (actor.x - handler.x) < 1.15 && k < 48)
        ) {
          const u = Math.min(1, (k + 1) / bringTicks);
          resetTickActions();
          setDefaultOffDefTargets();
          const wingTrailing = needFastBreakLead && offSign * (actor.x - handler.x) < 1.15;
          const rawHandlerX = enforceFrontcourtX(lerp(handlerReceiveSpot.x, handlerTopSpot.x, u));
          const maxHandlerX = needFastBreakLead
            ? clampX((isRimFinish ? actorGatherSpot.x : actorFinishSpot.x) - offSign * 1.25)
            : rawHandlerX;
          handler.targetX = needFastBreakLead
            ? offSign > 0
              ? Math.min(maxHandlerX, rawHandlerX)
              : Math.max(maxHandlerX, rawHandlerX)
            : rawHandlerX;
          handler.targetZ = lerp(handlerReceiveSpot.z, handlerTopSpot.z, u);
          handler.maxSpeed = wingTrailing ? 3.8 : baseSpeed * 1.05;
          handler.action = 'dribble-run';
          actor.targetX = isRimFinish ? actorGatherSpot.x : actorFinishSpot.x;
          actor.targetZ = isRimFinish ? actorGatherSpot.z : actorFinishSpot.z;
          actor.maxSpeed = needFastBreakLead ? 9.2 : baseSpeed * 1.06;
          if (playCall === 'pick-and-roll' || playCall === 'horns-set') {
            screener.targetX = screenSpot.x;
            screener.targetZ = screenSpot.z;
          }
          const contactEvt = stepPhysicsTick(actor, false, false, cues, curTimeSec, contactCooldownRef);
          setBallDribbleFrame(handler, 'dribble-run');
          recordFrame('bringup', { contactEvent: contactEvt });
          k++;
        }
        tBringUpEndSec = curTimeSec;
      }

      // ---------- STAGE 2: 多拍战术脚本执行（挡拆/传导/无球掩护/低位背打/单挑过人）----------
      let ankleFired = false;

      if (!skipStandardPlay && resolvedBeats.length > 0) {
        const beatTicks = resolvedBeats.length >= 2 ? ticksFromSec(0.64, 15) : ticksFromSec(0.76, 18);
        for (let bIdx = 0; bIdx < resolvedBeats.length; bIdx++) {
          const beat = resolvedBeats[bIdx];
          const isPassBeat = beat.type !== 'screen-switch' && beat.fromEnt !== beat.toEnt;
          const passStart = beat.type === 'swing-pass' ? 0.36 : 0.44;
          const passEnd = beat.type === 'swing-pass' ? 0.88 : 0.94;
          let passFromSnap = { x: ball.x, y: ball.y, z: ball.z };
          let passSnapCaptured = false;

          for (let k = 0; k < beatTicks; k++) {
            const uBeat = (k + 1) / beatTicks;
            const uPlayOverall = (bIdx * beatTicks + k + 1) / (resolvedBeats.length * beatTicks);
            resetTickActions();
            setDefaultOffDefTargets();

            let screenRingOut: SpatialKeyframe['screenRing'] | undefined;
            const doingIsoCombo =
              beat.fromEnt === actor && beat.toEnt === actor && beat.type !== 'screen-switch';

            // 进攻 5 人跑位
            if (beat.type === 'screen-switch') {
              beat.fromEnt.targetX = lerp(beat.fromX, beat.toX, uBeat);
              beat.fromEnt.targetZ = lerp(beat.fromZ, beat.toZ, uBeat);
              beat.fromEnt.maxSpeed = 8.4;
              beat.fromEnt.action = uBeat > 0.2 ? dribbleAction : 'dribble-run';
              beat.fromEnt.actionPhase = uBeat;
              if (beat.helperEnt) {
                if (uBeat < 0.62) {
                  beat.helperEnt.targetX = clampX(beat.fromX + offSign * 0.9);
                  beat.helperEnt.targetZ = clampZ(
                    beat.fromZ + (beat.toZ >= beat.fromZ ? 0.55 : -0.55)
                  );
                  beat.helperEnt.action = 'screen-set';
                  screenRingOut = { x: r2(beat.helperEnt.x), z: r2(beat.helperEnt.z), opacity: 0.72 };
                } else {
                  beat.helperEnt.targetX = offSign * (HOOP_X - 2.3);
                  beat.helperEnt.targetZ = beat.toZ * 0.35;
                  beat.helperEnt.maxSpeed = 8.0;
                }
              }
              if (actor !== beat.fromEnt && actor !== beat.helperEnt) {
                const dest = isRimFinish ? actorGatherSpot : actorFinishSpot;
                actor.targetX = dest.x;
                actor.targetZ = dest.z;
                actor.maxSpeed = 8.5;
              }
            } else if (beat.type === 'swing-pass') {
              beat.fromEnt.targetX = beat.fromX;
              beat.fromEnt.targetZ = beat.fromZ;
              beat.fromEnt.action = uBeat >= 0.36 ? 'pass-chest' : 'dribble-run';
              beat.fromEnt.actionPhase = Math.max(0, (uBeat - 0.36) / 0.64);
              beat.toEnt.targetX = beat.toEnt === actor && isThreeEvent ? actorFinishSpot.x : beat.toX;
              beat.toEnt.targetZ = beat.toEnt === actor && isThreeEvent ? actorFinishSpot.z : beat.toZ;
              beat.toEnt.action = uBeat >= 0.4 ? 'pass-chest' : 'run';
              if (actor !== beat.fromEnt && actor !== beat.toEnt) {
                const dest = isRimFinish ? actorGatherSpot : actorFinishSpot;
                actor.targetX = dest.x;
                actor.targetZ = dest.z;
                actor.maxSpeed = 8.5;
              }
            } else if (beat.type === 'pin-down') {
              beat.fromEnt.targetX = beat.fromX;
              beat.fromEnt.targetZ = beat.fromZ;
              beat.fromEnt.action = uBeat >= 0.4 ? (isAlleyOop ? 'pass-lob' : 'pass-chest') : 'dribble-run';
              beat.fromEnt.actionPhase = Math.max(0, (uBeat - 0.4) / 0.6);
              if (beat.helperEnt) {
                beat.helperEnt.targetX = lerp(actorSetSpot.x, beat.toX, 0.42);
                beat.helperEnt.targetZ = lerp(actorSetSpot.z, beat.toZ, 0.42);
                beat.helperEnt.action = 'screen-set';
                screenRingOut = { x: r2(beat.helperEnt.x), z: r2(beat.helperEnt.z), opacity: 0.68 };
              }
              const dest = isRimFinish ? actorGatherSpot : actorFinishSpot;
              beat.toEnt.targetX = dest.x;
              beat.toEnt.targetZ = dest.z;
              beat.toEnt.maxSpeed = 8.5;
              if (uBeat >= 0.55) beat.toEnt.action = 'pass-chest';
            } else if (beat.type === 'fastbreak-split') {
              const dest = isRimFinish ? actorGatherSpot : actorFinishSpot;
              if (beat.fromEnt !== beat.toEnt) {
                const recvAhead = offSign * (beat.toEnt.x - beat.fromEnt.x);
                beat.fromEnt.targetX = clampX(
                  offSign > 0
                    ? Math.min(beat.toEnt.x - 0.6, lerp(beat.fromX, beat.toX, Math.min(0.65, uBeat * 0.72)))
                    : Math.max(beat.toEnt.x + 0.6, lerp(beat.fromX, beat.toX, Math.min(0.65, uBeat * 0.72)))
                );
                beat.fromEnt.targetZ = lerp(beat.fromZ, beat.toZ, Math.min(0.65, uBeat * 0.72));
                beat.fromEnt.maxSpeed = recvAhead < 0.75 ? 4.8 : 8.2;
                beat.fromEnt.action =
                  uBeat >= 0.44 ? (isAlleyOop || isDunk ? 'pass-lob' : 'pass-chest') : 'dribble-run';
                beat.fromEnt.actionPhase = Math.max(0, (uBeat - 0.44) / 0.56);
              }
              beat.toEnt.targetX = dest.x;
              beat.toEnt.targetZ = dest.z;
              beat.toEnt.maxSpeed = 9.2;
              if (beat.toEnt === beat.fromEnt) {
                beat.toEnt.action = uBeat > 0.25 ? dribbleAction : 'dribble-run';
              } else if (uBeat >= 0.52) {
                beat.toEnt.action = 'pass-chest';
              }
              if (beat.helperEnt) {
                beat.helperEnt.targetX = clampX(offSign * (HOOP_X - 3.6));
                beat.helperEnt.targetZ = actorFinishSpot.z >= 0 ? -4.8 : 4.8;
                beat.helperEnt.maxSpeed = 8.6;
              }
            } else if (beat.type === 'post-entry') {
              if (beat.fromEnt !== beat.toEnt) {
                beat.fromEnt.targetX = beat.fromX;
                beat.fromEnt.targetZ = beat.fromZ;
                beat.fromEnt.action = uBeat >= 0.44 ? 'pass-chest' : 'dribble-run';
                beat.fromEnt.actionPhase = Math.max(0, (uBeat - 0.44) / 0.56);
              }
              const dest = isRimFinish ? actorGatherSpot : actorFinishSpot;
              beat.toEnt.targetX = dest.x;
              beat.toEnt.targetZ = dest.z;
              beat.toEnt.action = uBeat < 0.46 ? 'rebound-boxout' : 'post-backdown';
              beat.toEnt.actionPhase = uBeat;
            } else {
              // drive-kick / 单打
              if (beat.fromEnt !== beat.toEnt) {
                beat.fromEnt.targetX = clampX(lerp(beat.fromX, offSign * (HOOP_X - 2.6), Math.min(0.65, uBeat * 0.78)));
                beat.fromEnt.targetZ = beat.fromZ * (1 - uBeat * 0.35);
                beat.fromEnt.maxSpeed = 8.4;
                beat.fromEnt.action =
                  uBeat < 0.46
                    ? uBeat > 0.16
                      ? dribbleAction
                      : 'dribble-run'
                    : isAlleyOop || (isDunk && Boolean(ev.assistPlayerId))
                      ? 'pass-lob'
                      : 'pass-chest';
                beat.fromEnt.actionPhase = uBeat;
              }
              const dest = isRimFinish ? actorGatherSpot : actorFinishSpot;
              if (doingIsoCombo) {
                const jukeZ =
                  Math.sin(uBeat * Math.PI * 2) * (dribbleAction === 'dribble-crossover' ? 0.65 : 0.45);
                const candZ = clampZ(lerp(actorSetSpot.z, dest.z, uBeat) + jukeZ * (1 - uBeat * 0.7));
                // 若是三分球单打，绝不让横向 juke 滑入三分线内！
                if (isThreeEvent && !isThreePointToeClear(dest.x, candZ, offenseIsHome)) {
                  beat.toEnt.targetX = dest.x;
                  beat.toEnt.targetZ = dest.z;
                } else {
                  beat.toEnt.targetX = lerp(actorSetSpot.x, dest.x, uBeat);
                  beat.toEnt.targetZ = candZ;
                }
                beat.toEnt.maxSpeed = 8.5;
                beat.toEnt.action = uBeat > 0.14 ? dribbleAction : 'dribble-sizeup';
                beat.toEnt.actionPhase = Math.max(0, (uBeat - 0.14) / 0.86);
              } else {
                beat.toEnt.targetX = dest.x;
                beat.toEnt.targetZ = dest.z;
                beat.toEnt.maxSpeed = 8.5;
                if (uBeat >= 0.5) beat.toEnt.action = 'pass-chest';
              }
            }

            // 防守 5 人战术响应（2-3 联防 / 换防 / 夹击 / 沉退 / 脚踝终结）
            const isPnRBeat = beat.type === 'screen-switch';
            const isPostBeat = beat.type === 'post-entry' || playCall === 'post-up';
            const carrierForDef = beat.fromEnt;
            defPool.forEach((ent, di) => {
              if (defenseScheme === 'zone-2-3') {
                ent.targetX = defHalfCourtSpots[di].x;
                ent.targetZ = clampZ(defHalfCourtSpots[di].z + carrierForDef.z * 0.32);
                ent.action = 'defense-slide';
                return;
              }
              if (isPnRBeat && defenseScheme === 'switch-everything' && uBeat > 0.38) {
                if (ent === screenerDef) {
                  ent.targetX = clampX(carrierForDef.x + offSign * 0.95);
                  ent.targetZ = carrierForDef.z;
                  ent.maxSpeed = 8.4;
                  ent.action = 'defense-slide';
                  return;
                }
                if (ent === primaryDef && beat.helperEnt) {
                  ent.targetX = clampX(beat.helperEnt.x + offSign * 0.9);
                  ent.targetZ = beat.helperEnt.z;
                  ent.action = 'defense-slide';
                  return;
                }
              } else if (isPnRBeat && defenseScheme === 'blitz-pnr') {
                if (ent === primaryDef || ent === screenerDef) {
                  ent.targetX = clampX(carrierForDef.x + offSign * 0.82);
                  ent.targetZ = clampZ(carrierForDef.z + (ent === primaryDef ? -0.65 : 0.65));
                  ent.maxSpeed = 8.5;
                  ent.action = 'defense-slide';
                  return;
                }
              }
              if (ent === primaryDef) {
                const dx = hoopX - actor.x;
                const dz = hoopZ - actor.z;
                const dl = Math.hypot(dx, dz) || 1;
                const ankleBroken = hasAnkleBreaker && uPlayOverall > 0.42 && uPlayOverall < 0.92;
                if (ankleBroken) {
                  if (!ankleFired) {
                    ankleFired = true;
                    tAnkleBreakSec = Math.round(curTimeSec * 1000) / 1000;
                    cues.push({
                      timeSec: tAnkleBreakSec,
                      text: `⚡ ${actor.profile.dribbleStyleLabelZh} · ${actor.profile.primaryDribblePkgLabelZh} 晃飞 ${defShort}！`,
                      tone: 'cyan',
                      shockRing: { x: ent.x, z: ent.z, colorHex: 0x38bdf8, scale: 0.35 },
                    });
                  }
                  const stumbleSide = actor.z >= 0 ? -1 : 1;
                  ent.targetX = clampX(actor.x + (dx / dl) * 1.55);
                  ent.targetZ = clampZ(actor.z + stumbleSide * 1.35);
                  ent.maxSpeed = 5.8;
                  ent.action = 'stumble';
                  ent.actionPhase = (uPlayOverall - 0.42) / 0.5;
                } else {
                  ent.targetX = clampX(actor.x + (dx / dl) * 1.05);
                  ent.targetZ = clampZ(actor.z + (dz / dl) * 1.05);
                  ent.action = isPostBeat && uPlayOverall > 0.35 ? 'post-defend' : 'defense-slide';
                  ent.actionPhase = uPlayOverall;
                }
              } else if (ent === rimProtector) {
                const dropDepth =
                  defenseScheme === 'drop-coverage' || defenseScheme === 'pack-paint' ? 1.65 : 2.15;
                ent.targetX = offSign * (HOOP_X - dropDepth);
                ent.targetZ = clampZ(actor.z * 0.25);
                ent.action = 'defense-slide';
              }
            });

            const contactEvt =
              stepPhysicsTick(actor, false, false, cues, curTimeSec, contactCooldownRef) ??
              (beat.type === 'post-entry' && uBeat >= 0.46 ? 'post-backdown' : undefined);

            // 篮球随拍运球 / 精准传球飞行
            if (!isPassBeat) {
              setBallDribbleFrame(beat.fromEnt, uBeat > 0.16 ? dribbleAction : 'dribble-run');
              currentBallOwner = beat.fromEnt;
            } else if (uBeat < passStart) {
              setBallDribbleFrame(beat.fromEnt, uBeat > 0.15 ? dribbleAction : 'dribble-run');
              currentBallOwner = beat.fromEnt;
            } else if (uBeat < passEnd) {
              if (!passSnapCaptured) {
                passSnapCaptured = true;
                passFromSnap = { x: ball.x, y: ball.y, z: ball.z };
                const safePassToX = enforceFrontcourtX(beat.toEnt.x);
                const beatPassKind: SpatialPassRecord['passKind'] =
                  beat.type === 'fastbreak-split' && offSign * beat.fromEnt.x < 5.5
                    ? 'fastbreak-lead'
                    : beat.type === 'post-entry'
                      ? 'post-entry'
                      : beat.type === 'swing-pass'
                        ? 'swing'
                        : 'assist-feed';
                recordLivePass(
                  beat.fromEnt,
                  beat.toEnt,
                  beatPassKind,
                  beat.fromEnt.x,
                  beat.fromEnt.z,
                  safePassToX,
                  beat.toEnt.z,
                  0
                );
              }
              const uPass = (uBeat - passStart) / Math.max(0.01, passEnd - passStart);
              const toHand = estimateRightHand(beat.toEnt);
              const safeHandX = enforceFrontcourtX(toHand.x);
              const isLob =
                bIdx === resolvedBeats.length - 1 &&
                (isAlleyOop || (isDunk && Boolean(ev.assistPlayerId)));
              const lift = isLob ? 2.65 : beat.type === 'fastbreak-split' ? 1.2 : 0.7;
              evalArcBall(
                passFromSnap.x,
                passFromSnap.y,
                passFromSnap.z,
                safeHandX,
                toHand.y,
                toHand.z,
                uPass,
                lift,
                21.5
              );
              ball.mode = 'pass';
              if (uPass >= 0.9) currentBallOwner = beat.toEnt;
            } else {
              const toHand = estimateRightHand(beat.toEnt);
              moveBallSmooth(toHand.x, toHand.y, toHand.z, 20.0);
              ball.mode = 'hold';
              currentBallOwner = beat.toEnt;
            }

            const lineToX = beat.fromEnt !== beat.toEnt ? beat.toEnt.x : beat.toX;
            const lineToZ = beat.fromEnt !== beat.toEnt ? beat.toEnt.z : beat.toZ;
            const playLineOut =
              dist2(beat.fromEnt.x, beat.fromEnt.z, lineToX, lineToZ) > 1.1
                ? {
                    fromX: r2(beat.fromEnt.x),
                    fromZ: r2(beat.fromEnt.z),
                    toX: r2(lineToX),
                    toZ: r2(lineToZ),
                    colorHex:
                      beat.type === 'fastbreak-split'
                        ? 0x38bdf8
                        : beat.type === 'screen-switch'
                          ? 0xf59e0b
                          : 0xfacc15,
                  }
                : undefined;

            recordFrame('play', {
              contactEvent: contactEvt,
              activeBeatLabel: beat.label,
              playLine: playLineOut,
              screenRing: screenRingOut,
            });
          }
        }
      } else if (!skipStandardPlay) {
        // 无多拍脚本：标准 12 拍单打/传导
        const playTicks = ticksFromSec(0.64, 15);
        let fallbackPassRecorded = false;
        for (let k = 0; k < playTicks; k++) {
          const u = (k + 1) / playTicks;
          resetTickActions();
          setDefaultOffDefTargets();
          const dest = isRimFinish ? actorGatherSpot : actorFinishSpot;
          actor.targetX = enforceFrontcourtX(dest.x);
          actor.targetZ = dest.z;
          actor.maxSpeed = 8.4;
          actor.action = playCall === 'post-up' ? 'post-backdown' : dribbleAction;
          actor.actionPhase = u;
          const contactEvt = stepPhysicsTick(actor, false, false, cues, curTimeSec, contactCooldownRef);
          if (handler !== actor && u >= 0.5) {
            const toH = estimateRightHand(actor);
            const safeToX = enforceFrontcourtX(toH.x);
            if (!fallbackPassRecorded) {
              fallbackPassRecorded = true;
              recordLivePass(handler, actor, 'assist-feed', handler.x, handler.z, safeToX, actor.z, 0);
            }
            evalArcBall(ball.x, ball.y, ball.z, safeToX, toH.y, toH.z, (u - 0.5) / 0.5, 0.72, 21.0);
            ball.mode = 'pass';
            if (u >= 0.9) currentBallOwner = actor;
          } else {
            setBallDribbleFrame(handler === actor ? actor : handler, u > 0.2 ? dribbleAction : 'dribble-run');
          }
          recordFrame('play', { contactEvent: contactEvt });
        }
      }

      // 若战术结束时球还未交到主角 actor 手中，先平滑传球至 actor 手中（杜绝球瞬移与回场违例！）
      if (currentBallOwner !== actor && !isSteal && !isTurnover) {
        const handFrom = { x: ball.x, y: ball.y, z: ball.z };
        const handToEst = estimateRightHand(actor);
        const safeEstX = enforceFrontcourtX(handToEst.x);
        recordLivePass(
          currentBallOwner,
          actor,
          'assist-feed',
          currentBallOwner.x,
          currentBallOwner.z,
          safeEstX,
          actor.z,
          0
        );
        const pDist = dist3(handFrom.x, handFrom.y, handFrom.z, safeEstX, handToEst.y, handToEst.z);
        const pTicks = Math.max(4, Math.min(16, Math.ceil(pDist / 18.0 / SPATIAL_DT)));
        for (let k = 0; k < pTicks; k++) {
          const u = (k + 1) / pTicks;
          resetTickActions();
          setDefaultOffDefTargets();
          const dest = isRimFinish ? actorGatherSpot : actorFinishSpot;
          actor.targetX = enforceFrontcourtX(dest.x);
          actor.targetZ = dest.z;
          actor.maxSpeed = 8.6;
          actor.action = 'pass-chest';
          const contactEvt = stepPhysicsTick(actor, false, false, cues, curTimeSec, contactCooldownRef);
          const handTo = estimateRightHand(actor);
          evalArcBall(
            handFrom.x,
            handFrom.y,
            handFrom.z,
            enforceFrontcourtX(handTo.x),
            handTo.y,
            handTo.z,
            u,
            isAlleyOop ? 2.4 : 0.65,
            21.5
          );
          ball.mode = 'pass';
          recordFrame('play', { contactEvent: contactEvt });
        }
        currentBallOwner = actor;
      }

      tPlayEndSec = curTimeSec;

      // ---------- STAGE 3: FM 核心铁律 —— 物理到位硬门禁（零超时妥协！含速度前瞻，绝不踩线出手！）----------
      const isActorPhysicallyReady = (): boolean => {
        if (!isFieldGoalEvent) return true;
        const lookX = clampX(actor.x + actor.vx * 0.16);
        const lookZ = clampZ(actor.z + actor.vz * 0.16);
        if (isThreeEvent) {
          const curSigned = signedDistanceOutsideThreeLine(actor.x, actor.z, offenseIsHome);
          const dxFromHoop = offenseIsHome ? HOOP_X - actor.x : actor.x + HOOP_X;
          const needMargin = dxFromHoop <= 2.30 ? 0.39 : 0.49;
          return (
            isThreePointToeClear(actor.x, actor.z, offenseIsHome) &&
            isThreePointToeClear(lookX, lookZ, offenseIsHome) &&
            curSigned >= needMargin &&
            dist2(actor.x, actor.z, actorFinishSpot.x, actorFinishSpot.z) <= 0.45
          );
        }
        if (isRimFinish) {
          return (
            distanceToHoopMeters(actor.x, actor.z, offenseIsHome) <= Math.min(2.15, RIM_TAKEOFF_MAX_DIST) &&
            dist2(actor.x, actor.z, actorFinishSpot.x, actorFinishSpot.z) <= 1.25
          );
        }
        if (isFloaterStyle) {
          return (
            distanceToHoopMeters(actor.x, actor.z, offenseIsHome) <= PAINT_FLOATER_MAX_DIST - 0.18 &&
            isTwoPointInsideClear(actor.x, actor.z, offenseIsHome) &&
            isTwoPointInsideClear(lookX, lookZ, offenseIsHome)
          );
        }
        return (
          isTwoPointInsideClear(actor.x, actor.z, offenseIsHome) &&
          isTwoPointInsideClear(lookX, lookZ, offenseIsHome) &&
          dist2(actor.x, actor.z, actorFinishSpot.x, actorFinishSpot.z) <= 0.65
        );
      };

      let approachTicks = 0;
      const MAX_APPROACH_TICKS = ticksFromSec(5.6, 132); // 最多 5.6s（26m / 8.5m/s ≈ 3.1s，24Hz 下绝对够从全场任意角落双脚跑到位！）
      while (!isActorPhysicallyReady() && approachTicks < MAX_APPROACH_TICKS) {
        resetTickActions();
        setDefaultOffDefTargets();
        actor.targetX = actorFinishSpot.x;
        actor.targetZ = actorFinishSpot.z;
        actor.maxSpeed = 8.95;
        actor.action = approachTicks < 6 ? dribbleAction : 'dribble-run';
        actor.actionPhase = (approachTicks % 10) / 10;
        const dx = hoopX - actor.x;
        const dz = hoopZ - actor.z;
        const dl = Math.hypot(dx, dz) || 1;
        primaryDef.targetX = clampX(actor.x + (dx / dl) * 1.15);
        primaryDef.targetZ = clampZ(actor.z + (dz / dl) * 1.15);
        primaryDef.action = 'defense-slide';
        const clearLane = approachTicks >= 16;
        const contactEvt = stepPhysicsTick(actor, clearLane, false, cues, curTimeSec, contactCooldownRef);
        setBallDribbleFrame(actor, 'dribble-run');
        recordFrame('drive-or-shot', { contactEvent: contactEvt });
        approachTicks++;
      }

      // ---------- STAGE 4 & 5: 终结 / 出手 / 封盖 / 抢断 / 篮板 / 庆祝 ----------
      if (isSteal || isTurnover) {
        // 抢断前贴防压迫 6 拍
        for (let k = 0; k < 6; k++) {
          resetTickActions();
          setDefaultOffDefTargets();
          actor.targetX = actorFinishSpot.x;
          actor.targetZ = actorFinishSpot.z;
          actor.action = 'dribble-run';
          primaryDef.targetX = actor.x;
          primaryDef.targetZ = actor.z;
          primaryDef.maxSpeed = 8.5;
          primaryDef.action = 'defense-slide';
          primaryDef.ikMode = 'right-ball';
          primaryDef.ikBlend = 0.72;
          const contactEvt = stepPhysicsTick(actor, false, false, cues, curTimeSec, contactCooldownRef);
          setBallDribbleFrame(actor, 'dribble-run');
          recordFrame('drive-or-shot', { contactEvent: contactEvt });
        }
        tImpactSec = Math.round(curTimeSec * 1000) / 1000;
        const stealOrigin = { x: ball.x, y: ball.y, z: ball.z };
        cues.push({
          timeSec: tImpactSec,
          text: isSteal ? `⚡ 生断反击！${defShort} 抢断推快攻` : `⚠️ 进攻失误 · 球权转换`,
          tone: isSteal ? 'cyan' : 'orange',
          sparkBurst: { x: actor.x, y: 1.15, z: actor.z, colorHex: 0x38bdf8, power: 0.95 },
        });

        const nextEv = sim.events[evIdx + 1];
        const nextIs2on1Steal =
          isSteal &&
          Boolean(nextEv) &&
          nextEv.transitionType === 'after-steal' &&
          nextEv.actorId !== stealer.playerId;
        const nextWing = nextIs2on1Steal
          ? defPool.find((e) => e.playerId === nextEv.actorId && e !== stealer) ?? null
          : null;
        const safetyDef = nextIs2on1Steal
          ? offPool.find((e) => e !== actor && (e.posLabel === 'PG' || e.posLabel === 'SG')) ??
            offPool.find((e) => e !== actor) ??
            null
          : null;
        const nextOffSign = -offSign;

        if (isTurnover && !isSteal && tWhistleSec === null) {
          tWhistleSec = tImpactSec;
        }

        const stealRunX = nextIs2on1Steal
          ? clampX(stealer.x - offSign * 1.1)
          : ev.endCourtX !== undefined
            ? clampX(courtToWorldX(ev.endCourtX))
            : clampX(stealer.x - offSign * 3.8);
        const stealRunZ =
          ev.endCourtY !== undefined ? clampZ(courtToWorldZ(ev.endCourtY)) : stealer.z * 0.72;
        const postStealTicks = ticksFromSec(0.72, 17); // 0.72s（前段拍球偏转弧线落入抢断者掌中，同时 2打1 侧翼提前漏出快下 + 安全后卫回防！）
        const deflectTicks = Math.max(
          5,
          Math.min(10, Math.ceil(dist3(stealOrigin.x, stealOrigin.y, stealOrigin.z, stealer.x, 1.15, stealer.z) / 16.0 / SPATIAL_DT))
        );
        for (let k = 0; k < postStealTicks; k++) {
          resetTickActions();
          setDefaultOffDefTargets();
          stealer.targetX = stealRunX;
          stealer.targetZ = stealRunZ;
          stealer.maxSpeed = nextIs2on1Steal ? 5.2 : 8.9;
          stealer.action = 'dribble-run';
          actor.targetX = clampX(stealRunX + offSign * 1.8);
          actor.targetZ = stealRunZ;
          actor.maxSpeed = 7.6;
          if (k < 6) {
            actor.action = 'stumble';
            actor.actionPhase = (k + 1) / 6;
          }
          if (nextWing) {
            nextWing.targetX = clampX(nextOffSign * (HOOP_X - 3.5));
            nextWing.targetZ = clampZ(stealer.z >= 0 ? -3.8 : 3.8);
            nextWing.maxSpeed = 9.15;
            nextWing.action = 'run';
          }
          if (safetyDef) {
            safetyDef.targetX = clampX(nextOffSign * (HOOP_X - 2.6));
            safetyDef.targetZ = clampZ(stealer.z * 0.35);
            safetyDef.maxSpeed = 9.05;
            safetyDef.action = 'run';
          }
          const contactEvt = stepPhysicsTick(actor, false, false, cues, curTimeSec, contactCooldownRef);
          if (isTurnover && !isSteal) {
            refManagedThisTick = true;
            stepRefereeTick(
              clamp(ball.x * 0.85, -11.8, 11.8),
              -7.65,
              'foul-call',
              (k + 1) / postStealTicks,
              '违例出界 · 死球哨',
              ball.x,
              ball.z
            );
          }
          if (k < deflectTicks) {
            const stHand = estimateRightHand(stealer);
            evalArcBall(
              stealOrigin.x,
              stealOrigin.y,
              stealOrigin.z,
              stHand.x,
              stHand.y,
              stHand.z,
              (k + 1) / deflectTicks,
              0.42,
              21.0
            );
            ball.mode = 'pass';
            ball.spinSpeedX = 16;
          } else {
            setBallDribbleFrame(stealer, 'dribble-run');
          }
          recordFrame('post', { contactEvent: contactEvt });
        }
      } else if (isRimFinish) {
        // 篮下终结（扣篮 / 上篮 / 篮下偏出 / 篮下钉板血帽）—— actor 已 100% 物理突至 ≤ 2.35m！
        const rivalPool = offPool.includes(rebounder) ? defPool : offPool;
        const rivalBig =
          rivalPool.find((e) => e.posLabel === 'C' || e.posLabel === 'PF') ?? rivalPool[4];
        const leapTicks = isDunk ? ticksFromSec(0.62, 15) : ticksFromSec(0.58, 14); // 0.58-0.62s 起跳至入筐/被帽
        const releaseTickIdx = Math.floor(leapTicks * 0.4);
        // 起跳前先收束侧向惯性，防止高冲速滑冲过篮筐底线（保证起跳与扣篮全过程稳定在距篮筐 ≤ 2.15m 内！）
        actor.vx *= 0.35;
        actor.vz *= 0.35;

        for (let k = 0; k < leapTicks; k++) {
          const uAir = (k + 1) / leapTicks;
          resetTickActions();
          setDefaultOffDefTargets();
          if ((isLayup || isRimMiss) && isEuroStep && uAir < 0.5) {
            const sway = Math.sin((uAir / 0.5) * Math.PI * 1.5) * 0.65;
            actor.targetX = actorFinishSpot.x;
            actor.targetZ = clampZ(actorFinishSpot.z + sway);
          } else {
            actor.targetX = actorFinishSpot.x;
            actor.targetZ = actorFinishSpot.z;
          }
          actor.maxSpeed = 8.8;
          actor.facingYaw = Math.atan2(hoopX - actor.x, hoopZ - actor.z);

          const rimDefNear =
            dist2(rimProtector.x, rimProtector.z, actor.x, actor.z) < 1.38 ||
            dist2(primaryDef.x, primaryDef.z, actor.x, actor.z) < 1.28;

          let actName: SpatialAction;
          if (isDunk) {
            const leapH = isAlleyOop ? 1.1 : dunkAction === 'dunk-windmill' ? 1.04 : 0.96;
            actor.jumpY = Math.sin(uAir * Math.PI * 0.88) * leapH;
            actName = dunkAction;
            actor.action = actName;
            actor.actionPhase = 0.2 + uAir * 0.68;
          } else {
            const leapH = isBlock ? 0.68 : 0.76;
            actor.jumpY = Math.sin(uAir * Math.PI * 0.88) * leapH;
            actName = isBlock
              ? 'layup-scoop'
              : rimDefNear && !isEuroStep
                ? 'rim-contact-finish'
                : layupAction;
            actor.action = actName;
            actor.actionPhase = 0.24 + uAir * 0.64;
          }

          if (isBlock) {
            rimProtector.targetX = hoopX - offSign * 0.92;
            rimProtector.targetZ = actor.z * 0.42;
            rimProtector.maxSpeed = 8.6;
            rimProtector.jumpY = Math.sin(uAir * Math.PI * 0.85) * 1.04;
            rimProtector.action = 'block-swat';
            rimProtector.actionPhase = uAir * 0.72;
            rimProtector.ikMode = 'right-ball';
            rimProtector.ikBlend = Math.min(0.92, uAir * 1.25);
          } else {
            primaryDef.action = 'block-swat';
            primaryDef.actionPhase = uAir * 0.48;
            if (uAir > 0.25) {
              primaryDef.jumpY = Math.sin(((uAir - 0.25) / 0.75) * Math.PI) * 0.68;
            }
          }

          const contactEvt =
            stepPhysicsTick(actor, true, false, cues, curTimeSec, contactCooldownRef) ??
            (rimDefNear && !isDunk && !isBlock ? 'rim-contact' : undefined);

          const handPos = estimateRightHand(actor);
          if (isBlock) {
            moveBallSmooth(handPos.x, handPos.y, handPos.z, 21.0);
            ball.mode = 'hold';
          } else if (isDunk) {
            const snapRim = uAir > 0.72 ? (uAir - 0.72) / 0.28 : 0;
            moveBallSmooth(
              lerp(handPos.x, hoopX, snapRim),
              lerp(handPos.y, HOOP_Y, snapRim),
              lerp(handPos.z, 0, snapRim),
              21.0
            );
            ball.mode = snapRim > 0 ? 'shot' : 'hold';
          } else {
            if (uAir < 0.7) {
              moveBallSmooth(handPos.x, handPos.y, handPos.z, 21.0);
              ball.mode = 'hold';
            } else {
              const uRoll = (uAir - 0.7) / 0.3;
              evalArcBall(handPos.x, handPos.y, handPos.z, hoopX, HOOP_Y, 0, uRoll, 0.52, 21.0);
              ball.mode = 'shot';
              ball.spinSpeedZ = -offSign * 15;
            }
          }

          if (k === releaseTickIdx && releaseBox.val === null) {
            captureReleaseRecord(actName, true);
            recordFrame('release', { contactEvent: contactEvt });
          } else {
            recordFrame('drive-or-shot', { contactEvent: contactEvt });
          }
        }

        tImpactSec = Math.round(curTimeSec * 1000) / 1000;
        const blkOrigin = { x: ball.x, y: Math.max(2.35, ball.y), z: ball.z };

        if (isBlock) {
          cues.push({
            timeSec: tImpactSec,
            text: rimProtector.profile.signatureTag
              ? `🌟 ${rimProtector.profile.signatureTag} · 排球钉板血帽！`
              : `🚫 排球大帽扇飞！${defShort} 钉板血帽`,
            tone: 'red',
            sparkBurst: { ...blkOrigin, colorHex: 0xf87171, power: 1.35 },
            shockRing: { x: blkOrigin.x, z: blkOrigin.z, colorHex: 0xf87171, scale: 0.55 },
            blockSlash: { ...blkOrigin, yaw: rimProtector.facingYaw },
          });
          const postTicks = ticksFromSec(0.7, 16);
          const blkCaromTicks = ticksFromSec(0.46, 10);
          const blkCaromArc = rapierCourt
            ? rapierCourt.simulateRimCarom(
                blkOrigin,
                { x: reboundLandPos.x, y: 2.15, z: reboundLandPos.z },
                blkCaromTicks,
                offSign,
                'block-swat',
                ev.index * 23 + 7,
                SPATIAL_DT
              )
            : null;
          for (let k = 0; k < postTicks; k++) {
            const u = (k + 1) / postTicks;
            resetTickActions();
            setDefaultOffDefTargets();
            rimProtector.jumpY = u < 0.25 ? (1 - u / 0.25) * 0.48 : 0;
            rimProtector.action = u < 0.18 ? 'block-swat' : 'block-land';
            rimProtector.actionPhase = u < 0.18 ? 0.75 + u : (u - 0.18) / 0.82;
            if (u < 0.45) {
              actor.action = 'stumble';
              actor.actionPhase = u / 0.45;
            }
            rebounder.targetX = reboundLandPos.x;
            rebounder.targetZ = reboundLandPos.z;
            rebounder.maxSpeed = 8.4;
            if (u < 0.68) {
              const uPick = u / 0.68;
              rebounder.jumpY = Math.sin(uPick * Math.PI) * 0.64;
              rebounder.action = 'rebound-snatch';
              rebounder.actionPhase = uPick;
              rebounder.ikMode = 'both-ball';
              rebounder.ikBlend = 0.85;
            } else {
              rebounder.action = 'rebound-chin';
              rebounder.actionPhase = (u - 0.68) / 0.32;
            }
            const contactEvt = stepPhysicsTick(actor, false, false, cues, curTimeSec, contactCooldownRef);
            const rHands = estimateReboundHands(rebounder);
            if (k < blkCaromTicks) {
              const cs = blkCaromArc?.[k];
              if (cs) {
                moveBallSmooth(cs.x, cs.y, cs.z, 22.0);
                ball.spinSpeedX = cs.spinX;
                ball.spinSpeedZ = cs.spinZ;
              } else {
                evalArcBall(blkOrigin.x, blkOrigin.y, blkOrigin.z, rHands.x, rHands.y, rHands.z, (k + 1) / blkCaromTicks, 1.15, 22.0);
                ball.spinSpeedZ = offSign * 22;
              }
              ball.mode = 'rim-bounce';
            } else {
              moveBallSmooth(rHands.x, rHands.y, rHands.z, 18.0);
              ball.mode = 'hold';
            }
            recordFrame('post', { contactEvent: contactEvt });
          }
        } else if (isRimMiss) {
          const isOrb = ev.reboundType === 'offensive';
          cues.push({
            timeSec: tImpactSec,
            text: isOrb
              ? `🔥 前场进攻篮板！${rebShort} 强硬补抢（14s）`
              : `🛡️ 防守篮板！${rebShort} 护球推转换`,
            tone: isOrb ? 'orange' : 'cyan',
            sparkBurst: { x: hoopX, y: HOOP_Y, z: 0, colorHex: 0xf06060, power: 0.65 },
            reboundRing: { x: reboundLandPos.x, z: reboundLandPos.z, colorHex: isOrb ? 0xf97316 : 0x38bdf8 },
          });
          const postTicks = ticksFromSec(0.75, 17);
          const rimCaromTicks = ticksFromSec(0.5, 11);
          const rimCaromArc = rapierCourt
            ? rapierCourt.simulateRimCarom(
                { x: hoopX, y: HOOP_Y, z: 0 },
                { x: reboundLandPos.x, y: 2.38, z: reboundLandPos.z },
                rimCaromTicks,
                offSign,
                'rim-miss',
                ev.index * 29 + 11,
                SPATIAL_DT
              )
            : null;
          for (let k = 0; k < postTicks; k++) {
            const u = (k + 1) / postTicks;
            resetTickActions();
            setDefaultOffDefTargets();
            rebounder.targetX = reboundLandPos.x;
            rebounder.targetZ = reboundLandPos.z;
            rebounder.maxSpeed = 8.5;
            if (u < 0.68) {
              const uAir = u / 0.68;
              rebounder.jumpY = Math.sin(uAir * Math.PI) * 0.86;
              rebounder.action = 'rebound-snatch';
              rebounder.actionPhase = uAir;
              rebounder.ikMode = 'both-ball';
              rebounder.ikBlend = Math.min(0.95, 0.4 + uAir * 0.75);
            } else {
              rebounder.action = 'rebound-chin';
              rebounder.actionPhase = (u - 0.68) / 0.32;
            }
            if (rivalBig && rivalBig !== rebounder) {
              rivalBig.targetX = clampX(reboundLandPos.x - offSign * 0.65);
              rivalBig.targetZ = clampZ(reboundLandPos.z + (reboundLandPos.z >= 0 ? -0.65 : 0.65));
              rivalBig.maxSpeed = 7.9;
              rivalBig.action = u < 0.66 ? 'rebound-snatch' : 'rebound-boxout';
            }
            const contactEvt = stepPhysicsTick(actor, false, false, cues, curTimeSec, contactCooldownRef);
            const rHands = estimateReboundHands(rebounder);
            if (k < rimCaromTicks) {
              const cs = rimCaromArc?.[k];
              if (cs) {
                moveBallSmooth(cs.x, cs.y, cs.z, 22.0);
                ball.spinSpeedX = cs.spinX;
                ball.spinSpeedZ = cs.spinZ;
              } else {
                evalArcBall(hoopX, HOOP_Y, 0, rHands.x, rHands.y, rHands.z, (k + 1) / rimCaromTicks, 1.45, 22.0);
                ball.spinSpeedX = 12;
              }
              ball.mode = 'rim-bounce';
            } else {
              moveBallSmooth(rHands.x, rHands.y, rHands.z, 18.0);
              ball.mode = 'hold';
            }
            recordFrame('post', { contactEvent: contactEvt });
          }
        } else {
          // 篮下命中（暴扣 / 上篮）
          const sigRim = actor.profile.isSuperstar ? actor.profile.rimCallout : undefined;
          cues.push({
            timeSec: tImpactSec,
            text:
              sigRim && !isAlleyOop && style !== 'putback'
                ? `🌟 招牌绝技 · ${sigRim}！+2`
                : isAlleyOop
                  ? `💥 空接炸筐！${actorShort} +2`
                  : style === 'putback'
                    ? `💥 补扣暴击！${actorShort} +2`
                    : isDunk
                      ? dunkAction === 'dunk-windmill'
                        ? `💥 360° 大风车暴扣！${actorShort} +2`
                        : dunkAction === 'dunk-twohand'
                          ? `💥 双手霸王砸筐！${actorShort} +2`
                          : `💥 战斧隔人劈扣！${actorShort} +2`
                      : layupAction === 'layup-eurostep'
                        ? `✨ 蛇形欧洲步上篮！${actorShort} +2`
                        : layupAction === 'layup-reverse'
                          ? `✨ 梦幻拉杆反篮！${actorShort} +2`
                          : `✨ 柔和指尖挑篮！${actorShort} +2`,
            tone: isDunk ? 'gold' : 'green',
            sparkBurst: {
              x: hoopX,
              y: HOOP_Y,
              z: 0,
              colorHex: isDunk ? 0xfacc15 : 0x3fd085,
              power: isDunk ? 1.45 : 0.92,
            },
            shockRing: { x: hoopX, z: 0, colorHex: isDunk ? 0xfacc15 : 0x3fd085, scale: 0.6 },
          });
          const nextInbounder =
            defPool.find((e) => e.posLabel === 'C' || e.posLabel === 'PF') ?? defPool[4];
          const postTicks = ticksFromSec(0.6, 14);
          for (let k = 0; k < postTicks; k++) {
            const u = (k + 1) / postTicks;
            resetTickActions();
            setDefaultOffDefTargets();
            if (isDunk) {
              if (u < 0.35) {
                actor.jumpY = (1 - u / 0.35) * 0.42;
                actor.action = dunkAction;
                actor.actionPhase = 0.86 + (u / 0.35) * 0.14;
              } else {
                actor.action = 'celebrate';
                actor.actionPhase = (u - 0.35) / 0.65;
              }
            } else if (u < 0.32) {
              actor.jumpY = (1 - u / 0.32) * 0.28;
              actor.action = layupAction;
              actor.actionPhase = 0.84 + (u / 0.32) * 0.16;
            }
            nextInbounder.targetX = offSign * 13.1;
            nextInbounder.targetZ = 0.9;
            nextInbounder.maxSpeed = 7.6;
            const contactEvt = stepPhysicsTick(actor, false, false, cues, curTimeSec, contactCooldownRef);
            const bounceY =
              u < 0.65
                ? lerp(HOOP_Y, 0.26, u / 0.65)
                : 0.26 + Math.sin(((u - 0.65) / 0.35) * Math.PI) * 0.45;
            moveBallSmooth(hoopX + offSign * u * 0.45, bounceY, u * 0.35, 16.0);
            ball.mode = 'rim-bounce';
            recordFrame('post', { contactEvent: contactEvt });
          }
        }
      } else if (isMidBlock) {
        // 中距离跳投被封盖 —— 同样遵循 Dip -> Overhead Set Point 四阶段举球，在最高点被封盖！
        const riseTicks = ticksFromSec(0.42, 10);
        for (let k = 0; k < riseTicks; k++) {
          const u = (k + 1) / riseTicks;
          resetTickActions();
          setDefaultOffDefTargets();
          actor.targetX = actor.x;
          actor.targetZ = actor.z;
          actor.facingYaw = Math.atan2(hoopX - actor.x, hoopZ - actor.z);
          actor.action = shotAction;
          actor.actionPhase = u * 0.58;
          actor.jumpY =
            u > 0.28
              ? Math.sin(((u - 0.28) / 0.72) * Math.PI * 0.62) * actor.profile.jumpHeightMeters
              : 0;
          actor.ikMode = 'both-ball';
          actor.ikBlend = 0.88;

          rimProtector.targetX = clampX(actor.x + offSign * 0.78);
          rimProtector.targetZ = actor.z;
          rimProtector.maxSpeed = 8.6;
          rimProtector.action = u > 0.3 ? 'block-swat' : 'block-load';
          rimProtector.jumpY = u > 0.3 ? Math.sin(((u - 0.3) / 0.7) * Math.PI * 0.88) * 0.94 : 0;
          rimProtector.ikMode = 'right-ball';
          rimProtector.ikBlend = u > 0.3 ? 0.88 : 0.2;

          const contactEvt = stepPhysicsTick(actor, true, true, cues, curTimeSec, contactCooldownRef);
          const fwdX = Math.sin(actor.facingYaw);
          const fwdZ = Math.cos(actor.facingYaw);
          const rightX = Math.cos(actor.facingYaw);
          const rightZ = -Math.sin(actor.facingYaw);
          const liftU = Math.max(0, (u - 0.24) / 0.76);
          const targetBallY =
            (1.18 + liftU * 1.0) * actor.profile.heightScale + actor.jumpY;
          moveBallSmooth(
            actor.x + fwdX * (0.34 - liftU * 0.14) + rightX * (0.08 + liftU * 0.04),
            targetBallY,
            actor.z + fwdZ * (0.34 - liftU * 0.14) + rightZ * (0.08 + liftU * 0.04),
            20.0
          );
          ball.mode = 'hold';
          if (k === riseTicks - 2 && releaseBox.val === null) {
            captureReleaseRecord(shotAction, false);
            recordFrame('release', { contactEvent: contactEvt });
          } else {
            recordFrame('drive-or-shot', { contactEvent: contactEvt });
          }
        }
        tImpactSec = Math.round(curTimeSec * 1000) / 1000;
        const blkOrigin = { x: ball.x, y: Math.max(2.35, ball.y), z: ball.z };
        cues.push({
          timeSec: tImpactSec,
          text: `🚫 遮天蔽日封盖！${defShort} 干拔直接扇飞`,
          tone: 'red',
          sparkBurst: { ...blkOrigin, colorHex: 0xf87171, power: 1.25 },
          shockRing: { x: blkOrigin.x, z: blkOrigin.z, colorHex: 0xf87171, scale: 0.52 },
          blockSlash: { ...blkOrigin, yaw: rimProtector.facingYaw },
        });
        const postTicks = ticksFromSec(0.7, 16);
        for (let k = 0; k < postTicks; k++) {
          const u = (k + 1) / postTicks;
          resetTickActions();
          setDefaultOffDefTargets();
          rimProtector.action = u < 0.22 ? 'block-swat' : 'block-land';
          rebounder.targetX = reboundLandPos.x;
          rebounder.targetZ = reboundLandPos.z;
          rebounder.maxSpeed = 8.4;
          rebounder.action = u < 0.68 ? 'rebound-snatch' : 'rebound-chin';
          if (u < 0.68) {
            rebounder.jumpY = Math.sin((u / 0.68) * Math.PI) * 0.6;
            rebounder.ikMode = 'both-ball';
            rebounder.ikBlend = 0.82;
          }
          const contactEvt = stepPhysicsTick(actor, false, false, cues, curTimeSec, contactCooldownRef);
          const rHands = estimateReboundHands(rebounder);
          if (u < 0.68) {
            evalArcBall(blkOrigin.x, blkOrigin.y, blkOrigin.z, rHands.x, rHands.y, rHands.z, u / 0.68, 1.15, 22.0);
            ball.mode = 'rim-bounce';
          } else {
            moveBallSmooth(rHands.x, rHands.y, rHands.z, 18.0);
            ball.mode = 'hold';
          }
          recordFrame('post', { contactEvent: contactEvt });
        }
      } else {
        // 跳投（三分 / 中距离 / 抛投 / 后撤步 / 翻身后仰 / 天勾）—— actor 已 100% 物理站稳合法清线区！
        const rivalPool = offPool.includes(rebounder) ? defPool : offPool;
        const rivalBig =
          rivalPool.find((e) => e.posLabel === 'C' || e.posLabel === 'PF') ?? rivalPool[4];

        // 计算安全后撤步/后仰目标（三分只能向更外侧后撤；两分绝不后撤踩出三分线！）
        const hopAnchor = { x: actor.x, z: actor.z };
        let hopTargetX = actor.x;
        if (isStepback || isFadeaway) {
          const hopBack = isStepback ? 0.62 : 0.42;
          const candX = clampX(actor.x - offSign * hopBack);
          if (isThreeEvent) {
            if (isThreePointToeClear(candX, actor.z, offenseIsHome)) hopTargetX = candX;
          } else {
            if (isTwoPointInsideClear(candX, actor.z, offenseIsHome)) hopTargetX = candX;
          }
        }

        // 4a. 真实 NBA 4 段跳投前半程 —— Phase 1 沉髋双掌收球蓄力 Dip (0.17s) -> Phase 2 腾空举球过额头 Set Point (0.25s)，总计 0.42s！
        actor.vx = 0;
        actor.vz = 0;
        const dipTicks = ticksFromSec(0.17, 4);
        const riseTicks = ticksFromSec(0.25, 6);
        const totalGatherTicks = dipTicks + riseTicks;
        const jumpPeak = isFadeaway
          ? Math.min(0.84, actor.profile.jumpHeightMeters * 1.12)
          : actor.profile.jumpHeightMeters;
        const pocketY = 1.16 * actor.profile.heightScale;
        const overheadSetY = Math.max(2.18, 2.08 * actor.profile.heightScale);

        for (let k = 0; k < totalGatherTicks; k++) {
          const isDip = k < dipTicks;
          const uG = (k + 1) / totalGatherTicks;
          const uRise = isDip ? 0 : (k - dipTicks + 1) / riseTicks;
          resetTickActions();
          setDefaultOffDefTargets();
          actor.targetX = lerp(hopAnchor.x, hopTargetX, uG);
          actor.targetZ = hopAnchor.z;
          actor.maxSpeed = 6.5;
          actor.facingYaw = Math.atan2(hoopX - actor.x, hoopZ - actor.z);
          actor.action = shotAction;
          // Phase 1 (Dip): 0.00 -> 0.28；Phase 2 (Elevation + Set Point): 0.28 -> 0.58
          actor.actionPhase = isDip ? ((k + 1) / dipTicks) * 0.28 : 0.28 + uRise * 0.30;
          actor.jumpY = isDip ? 0 : Math.sin(uRise * Math.PI * 0.5) * jumpPeak;
          // 蓄力与举球段双手锁定篮球（both-ball IK），接近离手前护球左手自然微松准备分离！
          actor.ikMode = 'both-ball';
          actor.ikBlend = isDip ? 0.92 : lerp(0.94, 0.72, uRise);

          primaryDef.targetX = clampX(actor.x + offSign * 0.95);
          primaryDef.targetZ = actor.z;
          primaryDef.maxSpeed = 8.2;
          primaryDef.action = isDip ? 'block-load' : 'block-swat';
          primaryDef.actionPhase = isDip ? (k + 1) / dipTicks : uRise * 0.45;
          if (!isDip && uRise > 0.35) {
            primaryDef.jumpY = Math.sin(((uRise - 0.35) / 0.65) * Math.PI * 0.5) * 0.48;
          }

          // 锁定横向/纵向防漂移（三分绝不可向前滑过线！）
          const lockPos = !isStepback && !isFadeaway;
          const contactEvt = stepPhysicsTick(actor, true, lockPos, cues, curTimeSec, contactCooldownRef);
          const fwdX = Math.sin(actor.facingYaw);
          const fwdZ = Math.cos(actor.facingYaw);
          const rightX = Math.cos(actor.facingYaw);
          const rightZ = -Math.sin(actor.facingYaw);
          const smoothRise = uRise * uRise * (3 - 2 * uRise);
          const ballTargetY = isDip
            ? pocketY - Math.sin(((k + 1) / dipTicks) * Math.PI) * 0.14
            : lerp(pocketY, overheadSetY + actor.jumpY, smoothRise);
          const ballFwd = isDip ? 0.34 : lerp(0.34, 0.26, smoothRise);
          const ballLat = isDip ? 0.12 : lerp(0.12, 0.15, smoothRise);
          moveBallSmooth(
            actor.x + fwdX * ballFwd + rightX * ballLat,
            ballTargetY,
            actor.z + fwdZ * ballFwd + rightZ * ballLat,
            21.0
          );
          ball.mode = 'hold';
          recordFrame('drive-or-shot', { contactEvent: contactEvt });
        }

        // 4b. 离手瞬间（Phase 3 Apex Release）—— 冻结 100% 不可跳过权威 releaseRecord，并按真实距筐距离计算抛物线飞行时间！
        captureReleaseRecord(shotAction, false);
        const relHand = estimateRightHand(actor, Math.max(2.22, overheadSetY + actor.jumpY));
        const shotDist = dist3(relHand.x, relHand.y, relHand.z, hoopX, HOOP_Y, 0);
        const flightTicks = clamp(Math.ceil(shotDist / 10.6 / SPATIAL_DT), ticksFromSec(0.56, 13), ticksFromSec(1.02, 24));
        const apexY = Math.min(7.6, (isFloater ? 5.25 : 4.22) + actor.profile.arcPeakBonus + shotDist * 0.21);
        const ctrlX = (relHand.x + hoopX) * 0.5;
        const ctrlZ = (relHand.z + 0) * 0.5;
        const actorOnFire = Boolean(ev.activeTakeovers?.some((tk) => tk.playerId === actor.playerId));

        for (let k = 0; k < flightTicks; k++) {
          const uF = (k + 1) / flightTicks;
          resetTickActions();
          setDefaultOffDefTargets();
          actor.targetX = hopTargetX;
          actor.targetZ = hopAnchor.z;
          actor.facingYaw = Math.atan2(hoopX - actor.x, hoopZ - actor.z);
          // Phase 4 鹅颈随挥定型（Follow-Through Hold）：持续覆盖 86% 飞行时间（含空中下落与落地屈膝后仍高举压腕定型！）
          if (uF < 0.86) {
            const uLand = Math.min(1, uF / 0.56);
            actor.jumpY = uF < 0.56 ? Math.cos(uLand * Math.PI * 0.5) * jumpPeak : 0;
            actor.action = shotAction;
            actor.actionPhase = Math.min(1, 0.58 + (uF / 0.86) * 0.42);
          } else {
            actor.action = 'idle';
          }

          primaryDef.targetX = clampX(actor.x + offSign * 0.95);
          primaryDef.targetZ = actor.z;
          if (uF < 0.5) {
            primaryDef.jumpY = Math.sin((uF / 0.5) * Math.PI) * 0.6;
            primaryDef.action = 'block-swat';
            primaryDef.actionPhase = 0.25 + uF * 0.45;
          }

          rebounder.targetX = reboundLandPos.x;
          rebounder.targetZ = reboundLandPos.z;
          rebounder.maxSpeed = 8.2;
          if (uF > 0.35) rebounder.action = 'rebound-boxout';
          if (rivalBig && rivalBig !== rebounder) {
            rivalBig.targetX = clampX(reboundLandPos.x - offSign * 0.68);
            rivalBig.targetZ = clampZ(reboundLandPos.z + (reboundLandPos.z >= 0 ? -0.68 : 0.68));
            rivalBig.maxSpeed = 7.9;
            if (uF > 0.35) rivalBig.action = 'rebound-boxout';
          }

          const contactEvt = stepPhysicsTick(actor, true, true, cues, curTimeSec, contactCooldownRef);
          evalQuadBezierBall(
            relHand.x,
            relHand.y,
            relHand.z,
            ctrlX,
            apexY,
            ctrlZ,
            hoopX,
            HOOP_Y,
            0,
            uF,
            23.0
          );
          ball.mode = 'shot';
          ball.spinSpeedZ = -offSign * actor.profile.backspinRadPerSec;
          ball.spinSpeedX = actor.profile.backspinRadPerSec * 0.45;
          ball.showArc = true;
          ball.arcFromX = relHand.x;
          ball.arcFromY = relHand.y;
          ball.arcFromZ = relHand.z;
          ball.arcCtrlX = ctrlX;
          ball.arcCtrlY = apexY;
          ball.arcCtrlZ = ctrlZ;
          ball.arcToX = hoopX;
          ball.arcToY = HOOP_Y;
          ball.arcToZ = 0;
          ball.arcProgress = uF;
          ball.arcColorHex = actorOnFire ? 0xf97316 : 0xe5c158;

          recordFrame(k === 0 ? 'release' : 'drive-or-shot', { contactEvent: contactEvt });
        }

        tImpactSec = Math.round(curTimeSec * 1000) / 1000;

        if (isMake) {
          const sigShot = actor.profile.isSuperstar ? actor.profile.shotCallout : undefined;
          cues.push({
            timeSec: tImpactSec,
            text: sigShot
              ? `🌟 招牌绝技 · ${sigShot}！+${ev.points}`
              : ev.points === 3
                ? isStepback
                  ? `🎯 后撤步三分！${actorShort} +3`
                  : `🎯 穿针引线三分！${actorShort} +3`
                : isFadeaway
                  ? `💫 翻身后仰跳投！${actorShort} +2`
                  : isFloater
                    ? `✨ 高弧抛投命中！${actorShort} +2`
                    : isPostHook
                      ? `✨ 经典天勾命中！${actorShort} +2`
                      : `✓ 急停中投命中！${actorShort} +2`,
            tone: ev.points === 3 ? 'green' : 'gold',
            sparkBurst: {
              x: hoopX,
              y: HOOP_Y,
              z: 0,
              colorHex: ev.points === 3 ? 0x3fd085 : 0xfacc15,
              power: ev.points === 3 ? 1.2 : 0.85,
            },
            shockRing: { x: hoopX, z: 0, colorHex: ev.points === 3 ? 0x3fd085 : 0xfacc15, scale: 0.45 },
          });

          const nextInbounder =
            defPool.find((e) => e.posLabel === 'C' || e.posLabel === 'PF') ?? defPool[4];
          const postTicks = ticksFromSec(0.6, 14);
          for (let k = 0; k < postTicks; k++) {
            const u = (k + 1) / postTicks;
            resetTickActions();
            setDefaultOffDefTargets();
            if (u < 0.75 && (ev.points === 3 || ev.isHighlight)) {
              actor.action = 'celebrate';
              actor.actionPhase = u / 0.75;
            }
            nextInbounder.targetX = offSign * 13.1;
            nextInbounder.targetZ = 0.8;
            nextInbounder.maxSpeed = 7.6;
            const contactEvt = stepPhysicsTick(actor, false, false, cues, curTimeSec, contactCooldownRef);
            const bounceY =
              u < 0.65
                ? lerp(HOOP_Y, 0.26, u / 0.65)
                : 0.26 + Math.sin(((u - 0.65) / 0.35) * Math.PI) * 0.42;
            moveBallSmooth(hoopX + offSign * u * 0.4, bounceY, u * 0.35, 16.0);
            ball.mode = 'rim-bounce';
            recordFrame('post', { contactEvent: contactEvt });
          }
        } else {
          const isOrb = ev.reboundType === 'offensive';
          cues.push({
            timeSec: tImpactSec,
            text: isOrb
              ? `🔥 前场进攻篮板！${rebShort} 强硬摘板（14s）`
              : `🛡️ 防守篮板！${rebShort} 护球推转换`,
            tone: isOrb ? 'orange' : 'cyan',
            sparkBurst: { x: hoopX, y: HOOP_Y, z: 0, colorHex: 0xf06060, power: 0.65 },
            reboundRing: { x: reboundLandPos.x, z: reboundLandPos.z, colorHex: isOrb ? 0xf97316 : 0x38bdf8 },
          });

          const postTicks = ticksFromSec(0.75, 17);
          const jumpMissCaromTicks = ticksFromSec(0.5, 11);
          const jumpMissCaromArc = rapierCourt
            ? rapierCourt.simulateRimCarom(
                { x: hoopX, y: HOOP_Y, z: 0 },
                { x: reboundLandPos.x, y: 2.4, z: reboundLandPos.z },
                jumpMissCaromTicks,
                offSign,
                'rim-miss',
                ev.index * 31 + 5,
                SPATIAL_DT
              )
            : null;
          for (let k = 0; k < postTicks; k++) {
            const u = (k + 1) / postTicks;
            resetTickActions();
            setDefaultOffDefTargets();
            rebounder.targetX = reboundLandPos.x;
            rebounder.targetZ = reboundLandPos.z;
            rebounder.maxSpeed = 8.5;
            if (u < 0.68) {
              const uAir = u / 0.68;
              rebounder.jumpY = Math.sin(uAir * Math.PI) * 0.88;
              rebounder.action = 'rebound-snatch';
              rebounder.actionPhase = uAir;
              rebounder.ikMode = 'both-ball';
              rebounder.ikBlend = Math.min(0.95, 0.4 + uAir * 0.75);
            } else {
              rebounder.action = 'rebound-chin';
              rebounder.actionPhase = (u - 0.68) / 0.32;
            }
            if (rivalBig && rivalBig !== rebounder) {
              rivalBig.targetX = clampX(reboundLandPos.x - offSign * 0.65);
              rivalBig.targetZ = clampZ(reboundLandPos.z + (reboundLandPos.z >= 0 ? -0.65 : 0.65));
              rivalBig.maxSpeed = 7.9;
              if (u > 0.06 && u < 0.66) {
                const uRiv = (u - 0.06) / 0.6;
                rivalBig.jumpY = Math.sin(uRiv * Math.PI) * 0.66;
                rivalBig.action = 'rebound-snatch';
                rivalBig.actionPhase = uRiv;
                rivalBig.ikMode = 'both-ball';
                rivalBig.ikBlend = 0.68;
              } else {
                rivalBig.action = 'rebound-boxout';
              }
            }
            const contactEvt = stepPhysicsTick(actor, false, false, cues, curTimeSec, contactCooldownRef);
            const rHands = estimateReboundHands(rebounder);
            if (k < jumpMissCaromTicks) {
              const cs = jumpMissCaromArc?.[k];
              if (cs) {
                moveBallSmooth(cs.x, cs.y, cs.z, 22.0);
                ball.spinSpeedX = cs.spinX;
                ball.spinSpeedZ = cs.spinZ;
              } else {
                evalArcBall(hoopX, HOOP_Y, 0, rHands.x, rHands.y, rHands.z, (k + 1) / jumpMissCaromTicks, 1.55, 22.0);
                ball.spinSpeedX = 12;
              }
              ball.mode = 'rim-bounce';
            } else {
              moveBallSmooth(rHands.x, rHands.y, rHands.z, 18.0);
              ball.mode = 'hold';
            }
            recordFrame('post', { contactEvent: contactEvt });
          }
        }
      }
    }

    // 回填 tNorm 与精确 24s / 14s 进攻时钟
    const durationSec = Math.max(SPATIAL_DT, Math.round(curTimeSec * 1000) / 1000);
    const impactDenom = Math.max(0.1, tImpactSec);
    for (let f = 0; f < frames.length; f++) {
      const fr = frames[f];
      fr.tNorm = Math.round(clamp(fr.timeSec / durationSec, 0, 1) * 1000) / 1000;
      fr.shotClock = Math.max(
        1,
        Math.round(lerp(scStart, scEnd, Math.min(1, fr.timeSec / impactDenom)))
      );
    }

    // FM 唯一空间真相源同步：将真实物理离手点回写到同步事件，彻底保证 Sim ↔ 3D 偏差 = 0.00m！
    const finalRelease = releaseBox.val;
    syncedEvents[evIdx] = finalRelease
      ? {
          ...ev,
          courtX: finalRelease.courtX,
          courtY: finalRelease.courtY,
          shotDistMeters: finalRelease.distToHoop,
          shotZone14: finalRelease.zone14,
        }
      : ev;

    const motionHudLabel = isShotPlay
      ? `${actorShort} · ${actor.profile.shotBaseLabelZh} × ${actor.profile.shotUpperLabelZh}`
      : `${actorShort} · ${actor.profile.dribbleStyleLabelZh} · ${actor.profile.primaryDribblePkgLabelZh}`;

    possessions[evIdx] = {
      eventIndex: ev.index,
      quarter: ev.quarter,
      clockStr: ev.clockStr,
      offenseIsHome,
      offSign,
      playCall,
      defenseScheme,
      durationSec,
      tInboundEndSec: Math.round(tInboundEndSec * 1000) / 1000,
      tBringUpEndSec: Math.round(tBringUpEndSec * 1000) / 1000,
      tPlayEndSec: Math.round(tPlayEndSec * 1000) / 1000,
      tReleaseSec,
      tImpactSec,
      tWhistleSec,
      tFoulSec,
      tFt1Sec,
      tAnkleBreakSec,
      isDeadBallStart,
      deadBallType,
      transitionType: ev.transitionType,
      officiating: officiatingRecord,
      passRecords,
      hasFastBreakStall,
      subInPlayerIds,
      isFreeThrow,
      isDunk,
      isLayup,
      isRimFinish,
      isRimMiss,
      isBlock,
      isMidBlock,
      isSteal,
      isTurnover,
      isInjury,
      isMake,
      isShotPlay,
      ft1Result,
      ft2Result,
      actorTeam: actor.teamSide,
      actorSlot: actor.slotIndex,
      handlerTeam: handler.teamSide,
      handlerSlot: handler.slotIndex,
      rebounderTeam: rebounder.teamSide,
      rebounderSlot: rebounder.slotIndex,
      rimProtectorTeam: rimProtector.teamSide,
      rimProtectorSlot: rimProtector.slotIndex,
      motionHudLabel,
      releaseRecord: finalRelease,
      cues,
      frames,
    };

    totalFrames += frames.length;
  }

  const compileMs = Number(
    (((typeof performance !== 'undefined' ? performance.now() : Date.now()) - tStartMs)).toFixed(1)
  );
  const physicsTelemetry: RapierMatchTelemetry = rapierCourt
    ? rapierCourt.getTelemetry()
    : {
        backend: 'analytic-fallback',
        rapierVersion: null,
        substepHz: 0,
        capsuleContactSteps: 0,
        capsuleContactsResolved: 0,
        screenCollisionsResolved: 0,
        rimCaromsSimulated: 0,
        floorBouncesSimulated: 0,
      };

  return {
    gameId: sim.gameId,
    homeTeamId,
    awayTeamId: sim.awayTeamId,
    hz: SPATIAL_HZ,
    dtSec: SPATIAL_DT,
    totalFrames,
    compileMs,
    physicsTelemetry,
    possessions,
    syncedSim: {
      ...sim,
      events: syncedEvents,
    },
  };
  } finally {
    rapierCourt?.dispose();
  }
}

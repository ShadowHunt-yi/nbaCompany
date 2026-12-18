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
import {
  advanceOnlineHandlerGrammar,
  canGrammarCommitThreePoint,
  canGrammarTransitionToDribble,
  createOnlineHandlerGrammarState,
  parsePossessionMotionGrammar,
  resetOnlineHandlerGrammarState,
  shouldGrammarSkipBreakawayPass,
  type PossessionGrammarAudit,
} from './basketballMotionGrammar';
import { selectTacticalFlow } from './tacticalFlowPlanner';

/**
 * Football Manager (FM 3D Match Engine) 行业标准：
 * 统一 60Hz（dt = 1/60s）权威空间微模拟引擎（纯 TypeScript，零 Three.js 依赖，100% 确定性可复现）
 *
 * 架构核心铁律：
 * 1. 唯一空间真相源：全部 10 名球员坐标、速度、跳跃、动作阶段、身体对抗与篮球 3D 轨迹均由本引擎在 60Hz 下积分生成。
 * 2. 物理到位裁决铁律：任何出手绝不提前起跳——三分球必须双脚真实跑到位且满足鞋尖+脚环清线（canGrammarCommitThreePoint === true），
 *    两分中投严格位于三分线内侧清线区，篮下终结严格突至距篮筐 ≤ 2.35m 才允许起跳！
 * 3. 100% 不可跳过全量出手记录（releaseRecord）：每次出手回合均在离手帧冻结真实物理坐标并同步回事件数据，Sim ↔ 3D 偏差 = 0.00m！
 * 4. 零瞬移连续性保证：连续回合严格继承上一回合末帧全部 10 名球员位置/速度与篮球位置；所有球员步速 ≤ 9.25 m/s，所有球速 ≤ 23.0 m/s。
 */

export const SPATIAL_HZ = 60;
export const SPATIAL_DT = 1 / SPATIAL_HZ; // 0.016667s（广播级 60Hz 权威空间时间轴 + 120Hz Rapier 刚体 2× 整除子步！）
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
  /** 极速出手标签（库里/特雷·杨/利拉德等）：与 releaseSpeedMult 共同缩短 60Hz 权威合球+拔起帧数 */
  fastRelease?: boolean;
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
  /** Optional explicit broadcast visibility duration / expiry for dead-ball or transient banners */
  durationSec?: number;
  endSec?: number;
  shockRing?: { x: number; z: number; colorHex: number; scale: number };
  sparkBurst?: { x: number; y: number; z: number; colorHex: number; power: number };
  foulRing?: { x: number; z: number };
  reboundRing?: { x: number; z: number; colorHex: number };
  blockSlash?: { x: number; y: number; z: number; yaw: number };
}

const DEAD_BALL_CALLOUT_CUE_RE =
  /死球停表|裁判鸣哨|交球发球|交球恢复|边线交球|中圈高抛跳球|官方死球换人|开节 · 裁判|🔄 换人/;
const BLOCK_LOAD_MAX_DIST = 3.2;
const BLOCK_SWAT_MAX_DIST = 2.4;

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
  /** L1 Basketball_Flow 范式 5v5 条件战术流 ID 与中文名 */
  tacticalFlowId?: string;
  tacticalFlowLabelZh?: string;
  /** L2 形式化篮球运动文法推导树与每帧 6-bit 接触图（Motion Grammars + Contact Graph） */
  grammarAudit?: PossessionGrammarAudit;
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
  /** 空间坐标已与 60Hz 权威物理释放点 100% 同步的整场模拟视图（Sim ↔ 3D 偏差 = 0.00m！） */
  syncedSim: FullGameSimulation;
}

const RE_THREE_PT_CALLOUT = /三分|Logo|3分/i;
const RE_MID_ONLY_CALLOUT = /中投|中距离/;
const RE_FADEAWAY_CALLOUT = /后仰|翻身|金鸡独立|干拔/;
const RE_FLOATER_CALLOUT = /抛投|高抛/;
const RE_HOOK_CALLOUT = /勾手/;
const RE_PAINT_ONLY_CALLOUT = /抛投|高抛|勾手|舔篮|篮下|禁区/;
const RE_DUNK_CALLOUT = /暴扣|劈扣|隔扣|扣篮|补扣|炸筐|灌篮|挂筐|砸筐/;
const RE_SPECIAL_DUNK_CALLOUT = /空接|补扣/;
const RE_LAYUP_CALLOUT = /挑篮|上篮|反篮|放篮|拉杆|欧洲步|抛投|高抛|勾手|舔篮/;
const RE_RIM_PROTECTOR_TAG = /护筐|禁飞区|长臂|封盖/;

/**
 * 按实际得分分值（2分/3分）、出手距离与投篮动作类型严格匹配球星招牌播报横幅，
 * 彻底杜绝「2分翻身后仰显示 Logo三分 +2」或「3分命中显示勾手/中投 +3」等图文/动画自相矛盾！
 */
export function resolveShotMakeCallout(
  profile: SpatialPlayerKinematicsProfile,
  points: number,
  releaseDistMeters: number,
  actorShort: string,
  flags: {
    isStepback: boolean;
    isFadeaway: boolean;
    isFloater: boolean;
    isPostHook: boolean;
  }
): string {
  const rawShot = profile.isSuperstar ? profile.shotCallout : undefined;
  const rawRim = profile.isSuperstar ? profile.rimCallout : undefined;

  if (points === 3) {
    if (
      rawShot &&
      !RE_MID_ONLY_CALLOUT.test(rawShot) &&
      !RE_PAINT_ONLY_CALLOUT.test(rawShot) &&
      !/后仰|翻身|金鸡独立|低位/.test(rawShot)
    ) {
      const normalized =
        /Logo/i.test(rawShot) && releaseDistMeters < 8.2
          ? rawShot.replace(/超远Logo三分|Logo三分/i, '招牌超远三分')
          : rawShot;
      return `🌟 招牌绝技 · ${normalized}！+3`;
    }
    return flags.isStepback
      ? `🎯 后撤步三分！${actorShort} +3`
      : `🎯 穿针引线三分！${actorShort} +3`;
  }

  // 两分跳投 / 抛投 / 勾手：严禁触发任何含「三分 / Logo / 3分」字样的招牌文案！
  if (flags.isFloater) {
    const floaterHit = [rawShot, rawRim].find(
      (txt): txt is string =>
        Boolean(txt) && !RE_THREE_PT_CALLOUT.test(txt!) && RE_FLOATER_CALLOUT.test(txt!)
    );
    return floaterHit
      ? `🌟 招牌绝技 · ${floaterHit}！+2`
      : `✨ 高弧抛投命中！${actorShort} +2`;
  }

  if (flags.isPostHook) {
    const hookHit = [rawShot, rawRim].find(
      (txt): txt is string =>
        Boolean(txt) && !RE_THREE_PT_CALLOUT.test(txt!) && RE_HOOK_CALLOUT.test(txt!)
    );
    return hookHit
      ? `🌟 招牌绝技 · ${hookHit}！+2`
      : `✨ 经典天勾命中！${actorShort} +2`;
  }

  if (flags.isFadeaway) {
    if (
      rawShot &&
      !RE_THREE_PT_CALLOUT.test(rawShot) &&
      !RE_PAINT_ONLY_CALLOUT.test(rawShot) &&
      RE_FADEAWAY_CALLOUT.test(rawShot)
    ) {
      return `🌟 招牌绝技 · ${rawShot}！+2`;
    }
    return `💫 翻身后仰跳投！${actorShort} +2`;
  }

  if (
    rawShot &&
    !RE_THREE_PT_CALLOUT.test(rawShot) &&
    !RE_PAINT_ONLY_CALLOUT.test(rawShot) &&
    !/后仰|翻身|金鸡独立/.test(rawShot)
  ) {
    return `🌟 招牌绝技 · ${rawShot}！+2`;
  }
  return `✓ 急停中投命中！${actorShort} +2`;
}

/**
 * 按实际篮下终结方式（扣篮 vs 上篮/挑篮/空接/补扣）严格匹配招牌播报，杜绝上篮显示「暴扣/抛投」或普通劈扣显示「空接/补扣」！
 */
export function resolveRimMakeCallout(
  profile: SpatialPlayerKinematicsProfile,
  isDunk: boolean,
  isAlleyOop: boolean,
  style: SimPossessionEvent['shotStyle'],
  dunkAction: SpatialDunkAction,
  layupAction: SpatialLayupAction,
  actorShort: string
): string {
  if (isAlleyOop) return `💥 空接炸筐！${actorShort} +2`;
  if (style === 'putback') return `💥 补扣暴击！${actorShort} +2`;

  const rawRim = profile.isSuperstar ? profile.rimCallout : undefined;
  const rawShot = profile.isSuperstar ? profile.shotCallout : undefined;
  if (isDunk) {
    if (
      rawRim &&
      RE_DUNK_CALLOUT.test(rawRim) &&
      !RE_LAYUP_CALLOUT.test(rawRim) &&
      !RE_SPECIAL_DUNK_CALLOUT.test(rawRim)
    ) {
      return `🌟 招牌绝技 · ${rawRim}！+2`;
    }
    return dunkAction === 'dunk-windmill'
      ? `💥 360° 大风车暴扣！${actorShort} +2`
      : dunkAction === 'dunk-twohand'
        ? `💥 双手霸王砸筐！${actorShort} +2`
        : `💥 战斧隔人劈扣！${actorShort} +2`;
  }

  // 上篮/挑篮：严禁触发扣篮、抛投或勾手文案（如欧洲步上篮绝不能写「高抛」或「勾手」！）
  const layupHit = [rawRim, rawShot].find(
    (txt): txt is string =>
      Boolean(txt) &&
      !RE_DUNK_CALLOUT.test(txt!) &&
      !RE_THREE_PT_CALLOUT.test(txt!) &&
      !RE_FLOATER_CALLOUT.test(txt!) &&
      !RE_HOOK_CALLOUT.test(txt!) &&
      RE_LAYUP_CALLOUT.test(txt!)
  );
  if (layupHit) {
    return `🌟 招牌绝技 · ${layupHit}！+2`;
  }
  return layupAction === 'layup-eurostep'
    ? `✨ 蛇形欧洲步上篮！${actorShort} +2`
    : layupAction === 'layup-reverse'
      ? `✨ 梦幻拉杆反篮！${actorShort} +2`
      : `✨ 柔和指尖挑篮！${actorShort} +2`;
}

/**
 * 封盖横幅仅展示具备护筐/长臂属性的招牌标签，避免外线三分标签（如「库里极速三分」）误贴在血帽上！
 */
export function resolveBlockCallout(
  profile: SpatialPlayerKinematicsProfile,
  defShort: string
): string {
  if (profile.signatureTag && RE_RIM_PROTECTOR_TAG.test(profile.signatureTag)) {
    return `🌟 ${profile.signatureTag} · 排球钉板血帽！`;
  }
  return `🚫 排球大帽扇飞！${defShort} 钉板血帽`;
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
    fastRelease: false,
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

/**
 * 计算 60Hz 权威跳投合球（Dip）+ 拔起（Rise）帧数：
 * - 让 `releaseSpeedMult` 与 `fastRelease` 真正改变空间引擎的出手节奏，而非仅做姿态标签！
 * - 库里一段式极速（releaseSpeedMult=1.28, fastRelease=true）→ ~9 + 12 = 21 帧（0.350s）
 * - 常规侧翼（releaseSpeedMult=1.04）→ ~12 + 16 = 28 帧（0.467s）
 * - 杜兰特/科比/诺维茨基二段滞空（releaseSpeedMult=0.88–0.92）→ ~14 + 19 = 33 帧（0.550s）
 */
export function computeJumpShotGatherTicks(
  releaseSpeedMult: number,
  fastRelease: boolean | undefined,
  isFadeaway: boolean
): { dipTicks: number; riseTicks: number; totalGatherTicks: number; effReleaseSpeed: number } {
  const effReleaseSpeed = clamp(
    (Number.isFinite(releaseSpeedMult) && releaseSpeedMult > 0 ? releaseSpeedMult : 1.0) *
      (fastRelease ? 1.08 : 1.0),
    0.78,
    1.42
  );
  const dipTicks = isFadeaway
    ? Math.max(ticksFromSec(0.20, 5), Math.round(0.29 / effReleaseSpeed / SPATIAL_DT))
    : Math.max(ticksFromSec(0.125, 3), Math.round(0.20 / effReleaseSpeed / SPATIAL_DT));
  const riseTicks = isFadeaway
    ? Math.max(ticksFromSec(0.29, 7), Math.round(0.38 / effReleaseSpeed / SPATIAL_DT))
    : Math.max(ticksFromSec(0.20, 5), Math.round(0.28 / effReleaseSpeed / SPATIAL_DT));
  return {
    dipTicks,
    riseTicks,
    totalGatherTicks: dipTicks + riseTicks,
    effReleaseSpeed,
  };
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

  const SLOT_POS_ORDER: readonly string[] = ['PG', 'SG', 'SF', 'PF', 'C'];
  const incoming = desired.filter((p) => !assignedIds.has(p.id));
  const usedIncoming = new Set<string>();
  for (const ent of emptySlots) {
    const slotPos = SLOT_POS_ORDER[ent.slotIndex] ?? '';
    const p =
      incoming.find((cand) => !usedIncoming.has(cand.id) && cand.pos === slotPos) ??
      incoming.find((cand) => !usedIncoming.has(cand.id)) ??
      desired[ent.slotIndex] ??
      desired[0];
    if (p) {
      usedIncoming.add(p.id);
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

export interface CompileSpatialMatchOptions {
  /** 为 true 时跳过逐回合 parsePossessionMotionGrammar 审计，仅在需要回放语法诊断时按需开启 */
  skipGrammarAudit?: boolean;
}

/**
 * 编译并物理推演整场比赛的 20Hz 权威空间时间轴（FM 行业标准唯一空间真相源）
 */
export function compileSpatialMatch(
  sim: FullGameSimulation,
  homeTeamId: string = sim.homeTeamId,
  profileResolver: SpatialProfileResolver = defaultSpatialProfileResolver,
  options?: CompileSpatialMatchOptions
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

  // 预分配每帧复用的 10 人 TypedArray 与 RapierPlayerInput 缓冲区，彻底消除 60Hz 单场编译 ~45,000 次短命数组/对象分配与 GC 压力
  const entityCount = allEntities.length;
  const preX = new Float64Array(entityCount);
  const preZ = new Float64Array(entityCount);
  const preSpd = new Float64Array(entityCount);
  const plantedCorrBudget = new Float64Array(entityCount);
  const rInputs: RapierPlayerInput[] = Array.from({ length: entityCount }, (_, idx) => ({
    x: 0,
    z: 0,
    jumpY: 0,
    vx: 0,
    vz: 0,
    contactStrength: 0.7,
    isScreening: false,
    isActor: false,
    teamSide: idx < 5 ? 'home' : 'away',
  }));
  const plantedCorrBudgetMax = Math.min(0.016, 0.38 * SPATIAL_DT);
  const maxContactCorrStep = Math.min(0.14, 3.36 * SPATIAL_DT);
  const maxStaticDisp = Math.min(0.048, 1.2 * SPATIAL_DT);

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

    for (let i = 0; i < entityCount; i++) {
      const e = allEntities[i];
      preX[i] = e.x;
      preZ[i] = e.z;
      preSpd[i] = Math.hypot(e.vx, e.vz);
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
      const hasAuthFacing =
        ent === actor &&
        (ent.action === 'shoot-fadeaway' ||
          ent.action === 'shoot-stepback' ||
          ent.action === 'shoot-jumper' ||
          ent.action === 'shoot-floater' ||
          ent.action === 'shoot-hook' ||
          ent.action === 'shoot-ft' ||
          ent.action === 'layup-eurostep' ||
          ent.action === 'layup-reverse' ||
          ent.action === 'layup-scoop');
      const isBallCarrier =
        (ball.carrierTeam === ent.teamSide && ball.carrierSlot === ent.slotIndex) ||
        ent.action.startsWith('dribble-');
      if (finalSpd > 0.55) {
        const stepLen = clamp(0.76 + (ent.profile.heightScale - 1) * 0.32 + finalSpd * 0.078, 0.72, 1.56);
        ent.stridePhase += (finalSpd / stepLen) * Math.PI * SPATIAL_DT;
      }
      if (!hasAuthFacing) {
        if (isBallCarrier) {
          // 真实 NBA 持球视角铁律：绝不低头追看自己脚边弹跳的篮球（彻底消除 0.25m 左右横摆引起的原地剧烈甩头/自旋抽搐！）
          // 使用 C1 连续平滑混合（零阈值跳变），杜绝在速度/夹角边界处产生来回震荡！
          const entHoopX = (ent.teamSide === 'home' ? 1 : -1) * HOOP_X;
          const hoopYaw = Math.atan2(entHoopX - ent.x, -ent.z);
          const isComboDribble =
            ent.action.startsWith('dribble-') &&
            ent.action !== 'dribble-run' &&
            ent.action !== 'dribble-spin';
          const spdWeight = clamp((finalSpd - 1.0) / 1.4, 0, 1);
          let targetYaw = hoopYaw;
          if (spdWeight > 0) {
            const moveYaw = Math.atan2(ent.vx, ent.vz);
            const moveRelHoop = wrapDeltaAngle(moveYaw, hoopYaw);
            if (isComboDribble) {
              // 变向/试探步/后撤运球始终面向篮筐与防守人，仅随重心微倾，杜绝左右反复甩身
              targetYaw = hoopYaw + clamp(moveRelHoop, -0.35, 0.35) * 0.3 * spdWeight;
            } else {
              // 向前/斜向推进时平滑融合跑动方向与篮筐视野；后撤退步时 C1 连续过渡回面向篮筐，绝不 180° 甩头
              const dirW = clamp(1 - (Math.abs(moveRelHoop) - 1.2) / 0.9, 0, 1);
              const dirSmooth = dirW * dirW * (3 - 2 * dirW);
              targetYaw = hoopYaw + moveRelHoop * 0.72 * dirSmooth * spdWeight;
            }
          }
          const rawDelta = wrapDeltaAngle(targetYaw, ent.facingYaw);
          const maxCarrierYawStep = 4.6 * SPATIAL_DT;
          ent.facingYaw += clamp(
            rawDelta * Math.min(1, SPATIAL_DT * 7.5),
            -maxCarrierYawStep,
            maxCarrierYawStep
          );
        } else if (finalSpd > 0.55) {
          const moveYaw = Math.atan2(ent.vx, ent.vz);
          const rawDelta = wrapDeltaAngle(moveYaw, ent.facingYaw);
          const maxOffballYawStep = 6.2 * SPATIAL_DT;
          ent.facingYaw += clamp(
            rawDelta * Math.min(1, SPATIAL_DT * 9.0),
            -maxOffballYawStep,
            maxOffballYawStep
          );
        } else {
          // 无球静止球员仅当球距自身 > 0.85m 时才平稳转头盯球，且限幅单帧角速度防抽搐
          const distBall = Math.hypot(ball.x - ent.x, ball.z - ent.z);
          if (distBall > 0.85) {
            const lookYaw = Math.atan2(ball.x - ent.x, ball.z - ent.z);
            const rawDelta = wrapDeltaAngle(lookYaw, ent.facingYaw);
            const maxLookYawStep = 6.2 * SPATIAL_DT;
            ent.facingYaw += clamp(
              rawDelta * Math.min(1, SPATIAL_DT * 7.5),
              -maxLookYawStep,
              maxLookYawStep
            );
          }
        }
      }

      const hz = ent.profile.dribbleHz;
      const pkgTempo = ent.action === 'dribble-sizeup' ? 1.15 : ent.action === 'dribble-hesi' ? 0.78 : 1.0;
      ent.dribblePhase += SPATIAL_DT * hz * Math.PI * 2 * pkgTempo;
    }

    // Rust-WASM Rapier3D 真实 3D 胶囊体宽/窄相接触流形求解（杜绝 10 人穿模 + 真实掩护撞墙与力量差对抗冲量！）
    if (rapierCourt) {
      for (let i = 0; i < entityCount; i++) {
        const ent = allEntities[i];
        const inp = rInputs[i];
        inp.x = ent.x;
        inp.z = ent.z;
        inp.jumpY = ent.jumpY;
        inp.vx = ent.vx;
        inp.vz = ent.vz;
        inp.contactStrength = ent.profile.contactStrength;
        inp.isScreening = ent.action === 'screen-set';
        inp.isActor = ent === actor;
        inp.teamSide = ent.teamSide;
      }
      const contacts = rapierCourt.detectAndSolveCapsuleContacts(rInputs);
      plantedCorrBudget.fill(plantedCorrBudgetMax);
      for (const ct of contacts) {
        const entA = allEntities[ct.idxA];
        const entB = allEntities[ct.idxB];
        const lockA = entA === actor && lockActorAtSpot;
        const lockB = entB === actor && lockActorAtSpot;
        if (lockA && lockB) continue;

        const strA = Math.max(0.55, entA.profile.contactStrength);
        const strB = Math.max(0.55, entB.profile.contactStrength);
        const spdA = Math.hypot(entA.vx, entA.vz);
        const spdB = Math.hypot(entB.vx, entB.vz);
        const plantedA =
          entA.jumpY <= 0.04 &&
          (preSpd[ct.idxA] < 0.65 || spdA < 0.65 || entA.action === 'screen-set');
        const plantedB =
          entB.jumpY <= 0.04 &&
          (preSpd[ct.idxB] < 0.65 || spdB < 0.65 || entB.action === 'screen-set');
        // 双脚扎地静止/掩护球员具备地面静摩擦锚定：优先由高速移动方绕行去穿透，且单帧多接触总位移预算 <= 0.036m 彻底杜绝滑步！
        let wA = lockA ? 0 : lockB ? 1 : strB / (strA + strB);
        let wB = lockB ? 0 : lockA ? 1 : strA / (strA + strB);
        if (plantedA && !plantedB && !lockB) {
          wA = Math.min(wA, 0.22);
          wB = 1 - wA;
        } else if (plantedB && !plantedA && !lockA) {
          wB = Math.min(wB, 0.22);
          wA = 1 - wB;
        }
        // 严格限幅单步法线去穿透位移（60Hz 下按时间步等比缩限，杜绝滑步与瞬移！）
        const corr = Math.min(maxContactCorrStep, ct.penetration * 0.48);
        const stepA = plantedA
          ? Math.min(plantedCorrBudget[ct.idxA], corr * wA)
          : corr * wA;
        const stepB = plantedB
          ? Math.min(plantedCorrBudget[ct.idxB], corr * wB)
          : corr * wB;
        if (plantedA) plantedCorrBudget[ct.idxA] = Math.max(0, plantedCorrBudget[ct.idxA] - stepA);
        if (plantedB) plantedCorrBudget[ct.idxB] = Math.max(0, plantedCorrBudget[ct.idxB] - stepB);
        if (stepA > 0) {
          entA.x = clampX(entA.x - ct.nx * stepA);
          entA.z = clampZ(entA.z - ct.nz * stepA);
        }
        if (stepB > 0) {
          entB.x = clampX(entB.x + ct.nx * stepB);
          entB.z = clampZ(entB.z + ct.nz * stepB);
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

    // 地面静摩擦守恒：若球员在单 60Hz 帧首尾均处于扎地静止态（speed < 0.45 且 jumpY <= 0.04），
    // 身体对抗反冲的瞬时水平滑移不得超过 maxStaticDisp（60Hz: 0.020m），彻底杜绝静态支撑脚滑步！
    for (let i = 0; i < allEntities.length; i++) {
      const ent = allEntities[i];
      if (r2(ent.jumpY) > 0.04 || r2(preSpd[i]) >= 0.45) continue;
      if (r2(Math.hypot(ent.vx, ent.vz)) >= 0.45) continue;
      const dx = ent.x - preX[i];
      const dz = ent.z - preZ[i];
      const disp = Math.hypot(dx, dz);
      if (disp > maxStaticDisp) {
        const s = maxStaticDisp / disp;
        ent.x = clampX(preX[i] + dx * s);
        ent.z = clampZ(preZ[i] + dz * s);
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

  // 在线篮球运动文法状态机（每回合重置；强制合球后禁二次运球）
  const handlerGrammar = createOnlineHandlerGrammarState();

  /** 显式持球锁手门禁：仅当篮球水平距离真正抵达持球人 ≤ 1.20m 时置 hold 并绑定 owner，否则忠实维持 pass 飞行态！ */
  const setBallHoldFrame = (
    owner: SimEntity,
    tx: number,
    ty: number,
    tz: number,
    maxSpeedMps: number,
    countAsLiveGather = false
  ) => {
    moveBallSmooth(tx, ty, tz, maxSpeedMps);
    const horizToOwner = Math.hypot(ball.x - owner.x, ball.z - owner.z);
    if (horizToOwner > 1.2) {
      ball.mode = 'pass';
      ball.carrierTeam = undefined;
      ball.carrierSlot = undefined;
      ball.dribbleAction = undefined;
      return;
    }
    ball.mode = 'hold';
    ball.carrierTeam = owner.teamSide;
    ball.carrierSlot = owner.slotIndex;
    ball.dribbleAction = undefined;
    if (countAsLiveGather) {
      advanceOnlineHandlerGrammar(
        handlerGrammar,
        `${owner.teamSide}-${owner.slotIndex}`,
        'hold',
        owner.action
      );
    }
  };

  const setBallDribbleFrame = (carrier: SimEntity, mode: SpatialDribbleAction) => {
    const carrierKey = `${carrier.teamSide}-${carrier.slotIndex}`;
    // 在线运动文法守卫：同一持球人合球后禁止二次运球，降级为双手持球护球态
    if (carrierKey === handlerGrammar.carrierKey && !canGrammarTransitionToDribble(handlerGrammar)) {
      const h = estimateRightHand(carrier, 1.18);
      carrier.action = 'idle';
      carrier.ikMode = 'both-ball';
      carrier.ikBlend = 0.82;
      setBallHoldFrame(carrier, h.x, h.y, h.z, 20.0, false);
      return;
    }
    const res = computeSpatialDribbleBall(carrier, mode);
    moveBallSmooth(res.x, res.y, res.z, 21.5);
    const horizToCarrier = Math.hypot(ball.x - carrier.x, ball.z - carrier.z);
    if (horizToCarrier > 1.15) {
      // 篮球仍在飞往持球人的最后 1~3 帧：维持 pass 飞行态与接球迎球姿态，彻底消除隔空拍球与错误 dribble 动作标记！
      ball.scaleXZ = 1;
      ball.scaleY = 1;
      ball.mode = 'pass';
      ball.carrierTeam = undefined;
      ball.carrierSlot = undefined;
      ball.dribbleAction = undefined;
      ball.showArc = false;
      carrier.action = 'pass-chest';
      carrier.ikMode = 'both-ball';
      carrier.ikBlend = 0.52;
      return;
    }
    ball.scaleXZ = res.scaleXZ;
    ball.scaleY = res.scaleY;
    ball.spinSpeedX = 0;
    ball.spinSpeedZ = 0;
    ball.mode = 'dribble';
    ball.carrierTeam = carrier.teamSide;
    ball.carrierSlot = carrier.slotIndex;
    ball.dribbleAction = mode;
    ball.showArc = false;
    advanceOnlineHandlerGrammar(handlerGrammar, carrierKey, 'dribble', mode);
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

  // ===================== 逐回合编译 24Hz 空间物理时间轴 =====================
  for (let evIdx = 0; evIdx < sim.events.length; evIdx++) {
    resetOnlineHandlerGrammarState(handlerGrammar, '');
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
    const sideSign = actorFinishSpot.z >= 0 ? 1 : -1;

    const isQuarterSidelineInbound =
      ev.transitionType === 'tipoff' && ev.quarter >= 2 && ev.quarter <= 4;
    const defBaselineX = -offSign * 13.35;
    const inboundSpot: Vec2 =
      ev.transitionType === 'after-make'
        ? { x: defBaselineX, z: simStartZ ?? (ball.z >= 0 ? 1.1 : -1.1) }
        : isQuarterSidelineInbound
          ? { x: 0, z: ev.quarter % 2 === 0 ? 7.25 : -7.25 }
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
    if (isJumpBallStart) {
      // Q1 / OT 开场跳球：控球后卫在中圈后沿顺步接中锋拨球，杜绝远距离盲跑导致接球滞后！
      handlerReceiveSpot = {
        x: clampX(-offSign * 1.45),
        z: clampZ(-sideSign * 0.85),
      };
    } else if (inbounder === handler) {
      handlerReceiveSpot = { ...inboundSpot };
    } else if (isSecondChance) {
      handlerReceiveSpot = {
        x: clampForwardX(2.2, HOOP_X - 1.6, simOutletX ?? offSign * 6.2),
        z: clampZ(simOutletZ ?? (actorFinishSpot.z >= 0 ? -2.6 : 2.6)),
      };
      // 二次进攻外传接球点避免与射手重叠在肘区
      if (
        handler !== actor &&
        dist2(handlerReceiveSpot.x, handlerReceiveSpot.z, actorFinishSpot.x, actorFinishSpot.z) < 2.8
      ) {
        handlerReceiveSpot = {
          x: clampForwardX(3.8, HOOP_X - 4.2, offSign * 5.2),
          z: clampZ(-sideSign * 3.4),
        };
      }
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
    if (
      isSecondChance &&
      handler !== actor &&
      dist2(handlerTopSpot.x, handlerTopSpot.z, actorSetSpot.x, actorSetSpot.z) < 2.8
    ) {
      handlerTopSpot.x = offSign * 4.5;
      handlerTopSpot.z = clampZ(-sideSign * 3.8);
    }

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

    // L1 宏观 5v5 条件战术流（借鉴 Basketball_Flow：按战术呼叫 × 防守策略 × 回合种子采样多变体连续样条）
    const tacticalFlow = selectTacticalFlow(
      playCall,
      defenseScheme,
      ev.index * 37 + ev.quarter * 13 + (offenseIsHome ? 5 : 11),
      offSign,
      sideSign
    );
    // 5v5 严格 1-to-1 双射对位表（精确对调 primaryDef 与 actor 槽位，且杜绝 rimProtector 错配控球手导致外线空防！）
    const actorOffIdx = Math.max(0, offPool.indexOf(actor));
    const handlerOffIdx = Math.max(0, offPool.indexOf(handler));
    const primaryDefIdx = Math.max(0, defPool.indexOf(primaryDef));
    const rimProtDefIdx = Math.max(0, defPool.indexOf(rimProtector));
    const defToOffMatchIdx: number[] = [0, 1, 2, 3, 4];
    if (primaryDefIdx !== actorOffIdx) {
      defToOffMatchIdx[primaryDefIdx] = actorOffIdx;
      defToOffMatchIdx[actorOffIdx] = primaryDefIdx;
    }
    if (
      handlerOffIdx !== actorOffIdx &&
      rimProtDefIdx !== primaryDefIdx &&
      defToOffMatchIdx[rimProtDefIdx] === handlerOffIdx
    ) {
      const swapDefIdx = defToOffMatchIdx.findIndex(
        (offI, dI) => dI !== primaryDefIdx && dI !== rimProtDefIdx && offI !== actorOffIdx
      );
      if (swapDefIdx >= 0) {
        const prevOff = defToOffMatchIdx[swapDefIdx];
        defToOffMatchIdx[swapDefIdx] = handlerOffIdx;
        defToOffMatchIdx[rimProtDefIdx] = prevOff;
      }
    }
    const handlerDefIdx = Math.max(
      0,
      defToOffMatchIdx.findIndex((offI) => offI === handlerOffIdx)
    );
    const handlerDef = defPool[handlerDefIdx] ?? primaryDef;

    // 前场篮板二次进攻：为非持球/非终结的 3 名无球进攻队友立即分配 5-Out 外线拉开锚点（弱侧底角 / 异侧45°翼 / 弧顶保护 / 强侧底角），杜绝肘区 3v3 扎堆！
    const secondChanceAnchorByIdx = new Map<number, Vec2>();
    if (isSecondChance && !isFreeThrow && !isInjury) {
      const candidateAnchors: Vec2[] = [
        { x: offSign * 11.4, z: -6.2 * sideSign }, // weak-side corner
        { x: offSign * 6.5, z: -5.3 * sideSign },  // opposite 45° wing
        { x: offSign * 4.2, z: -0.9 * sideSign },  // top-of-key safety
        { x: offSign * 11.4, z: 6.2 * sideSign },  // strong-side corner
        { x: offSign * 6.5, z: 5.3 * sideSign },   // strong-side 45° wing
      ];
      const occupiedSpots: Vec2[] = [{ ...actorSetSpot }, { ...actorFinishSpot }];
      if (handler !== actor) {
        occupiedSpots.push({ ...handlerTopSpot }, { ...handlerReceiveSpot });
      }
      for (const b of resolvedBeats) {
        occupiedSpots.push({ x: b.fromX, z: b.fromZ }, { x: b.toX, z: b.toZ });
      }
      const nonInvolvedIdxs: number[] = [];
      for (let idx = 0; idx < offPool.length; idx++) {
        const ent = offPool[idx];
        if (ent !== actor && ent !== handler) {
          nonInvolvedIdxs.push(idx);
        }
      }
      const usedAnchorMask = new Array<boolean>(candidateAnchors.length).fill(false);
      // 贪心就近分配有效且间距 >= 2.8m 的 5-Out 锚点，让每位无球队友第一时间沿最短直线散开而不交叉穿越肘区！
      for (const idx of nonInvolvedIdxs) {
        const ent = offPool[idx];
        let bestAnchorIdx = -1;
        let bestScore = Infinity;
        for (let ai = 0; ai < candidateAnchors.length; ai++) {
          if (usedAnchorMask[ai]) continue;
          const cand = candidateAnchors[ai];
          let minSep = Infinity;
          for (const occ of occupiedSpots) {
            const d = dist2(cand.x, cand.z, occ.x, occ.z);
            if (d < minSep) minSep = d;
          }
          // 强约束：与所有已占锚点/终结点保持 >= 2.8m 分离（不足时施加巨额惩罚）
          const sepPenalty = minSep < 2.8 ? (2.8 - minSep) * 25 : 0;
          const travel = dist2(ent.x, ent.z, cand.x, cand.z);
          const score = travel + sepPenalty;
          if (score < bestScore) {
            bestScore = score;
            bestAnchorIdx = ai;
          }
        }
        if (bestAnchorIdx >= 0) {
          usedAnchorMask[bestAnchorIdx] = true;
          const chosen = { ...candidateAnchors[bestAnchorIdx] };
          secondChanceAnchorByIdx.set(idx, chosen);
          occupiedSpots.push(chosen);
        }
      }
    }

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
      const scAnchor = secondChanceAnchorByIdx.get(idx);
      if (scAnchor) return { ...scAnchor };
      if (ent === screener && (playCall === 'pick-and-roll' || playCall === 'horns-set')) {
        return { ...screenSpot };
      }
      // 半场阵地无球槽位直接以 tacticalFlow u=0 为起始落位，确保 Stage 1 -> Stage 2 零跳变连续衔接！
      if (!isInjury && !tacticalFlow.isTransitionFlow) {
        const fp0 = tacticalFlow.sampleOffenseSlot(idx, 0);
        return { x: fp0.x, z: fp0.z };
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

    // 半场进攻落位防重叠微调：避免无球进攻槽位与 actorSetSpot / handlerTopSpot 堆叠在同一侧肘区
    if (!isFreeThrow && !isInjury) {
      for (let iter = 0; iter < 2; iter++) {
        for (let i = 0; i < offHalfCourtSpots.length; i++) {
          const entI = offPool[i];
          if (entI === actor || entI === handler) continue;
          if (entI === screener && (playCall === 'pick-and-roll' || playCall === 'horns-set')) continue;
          for (let j = 0; j < offHalfCourtSpots.length; j++) {
            if (i === j) continue;
            const dx = offHalfCourtSpots[i].x - offHalfCourtSpots[j].x;
            const dz = offHalfCourtSpots[i].z - offHalfCourtSpots[j].z;
            const d = Math.hypot(dx, dz);
            const minOffSep = isSecondChance ? 2.85 : 2.2;
            if (d < minOffSep) {
              const push = minOffSep - d + 0.15;
              const ux = d > 1e-3 ? dx / d : -offSign * 0.4;
              const uz = d > 1e-3 ? dz / d : i % 2 === 0 ? 1 : -1;
              offHalfCourtSpots[i].x = clampX(
                offSign > 0
                  ? Math.max(3.6, offHalfCourtSpots[i].x + ux * push)
                  : Math.min(-3.6, offHalfCourtSpots[i].x + ux * push)
              );
              offHalfCourtSpots[i].z = clampZ(offHalfCourtSpots[i].z + uz * push);
            }
          }
        }
      }
    }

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
      if (defenseScheme === 'zone-2-3' && !isJumpBallStart) {
        return { ...zoneSlots[idx % zoneSlots.length] };
      }
      const matchIdx = defToOffMatchIdx[idx] ?? idx;
      const oSpot = offHalfCourtSpots[matchIdx];
      if (ent === rimProtector && ent !== primaryDef && ent !== handlerDef) {
        const dropDist =
          defenseScheme === 'drop-coverage' || defenseScheme === 'pack-paint' ? 1.85 : 2.35;
        return { x: offSign * (HOOP_X - dropDist), z: clampZ(oSpot.z * 0.22) };
      }
      const toHoopX = hoopX - oSpot.x;
      const toHoopZ = hoopZ - oSpot.z;
      const len = Math.hypot(toHoopX, toHoopZ) || 1;
      const gap =
        ent === primaryDef || ent === handlerDef
          ? 1.15
          : defenseScheme === 'pack-paint' && !isJumpBallStart
            ? 2.45
            : 1.48;
      return {
        x: clampX(oSpot.x + (toHoopX / len) * gap),
        z: clampZ(oSpot.z + (toHoopZ / len) * gap),
      };
    });

    // 防守半场落位防扎堆微调：确保 4 名无球防守人按各自对位展开，杜绝 4 人同挤一侧翼/油漆区！
    if (!isFreeThrow && !isInjury) {
      for (let iter = 0; iter < 3; iter++) {
        for (let i = 0; i < defHalfCourtSpots.length; i++) {
          const entI = defPool[i];
          if (entI === primaryDef || entI === handlerDef) continue;
          for (let j = 0; j < defHalfCourtSpots.length; j++) {
            if (i === j) continue;
            const dx = defHalfCourtSpots[i].x - defHalfCourtSpots[j].x;
            const dz = defHalfCourtSpots[i].z - defHalfCourtSpots[j].z;
            const d = Math.hypot(dx, dz);
            const minDefSep = isJumpBallStart ? 2.65 : 2.25;
            if (d < minDefSep) {
              const push = (minDefSep - d) * 0.75 + 0.15;
              const ux = d > 1e-3 ? dx / d : 0;
              const uz = d > 1e-3 ? dz / d : i % 2 === 0 ? 1 : -1;
              defHalfCourtSpots[i].x = clampX(defHalfCourtSpots[i].x + ux * push);
              defHalfCourtSpots[i].z = clampZ(defHalfCourtSpots[i].z + uz * push);
            }
          }
        }
      }
    }

    const rebAngle = (((ev.index * 53) % 100) / 100) * 2.2 - 1.1;
    const rebDist = 2.0 + ((ev.index * 17) % 10) * 0.16;
    const reboundLandPos: Vec2 =
      simEndX !== undefined && simEndZ !== undefined && (Boolean(ev.reboundPlayerId) || isBlock)
        ? { x: clampX(simEndX), z: clampZ(simEndZ) }
        : {
            x: clampX(hoopX - offSign * Math.cos(rebAngle) * rebDist),
            z: clampZ(Math.sin(rebAngle) * rebDist),
          };

    // 死球落位（Q1/OT 中圈跳球阵型，Q2-Q4 换节边线发球阵型）或合法死球替补从技术台入场
    const subInPlayerIds: string[] = [];
    if (isDeadBallStart) {
      if (ev.substitutions && ev.substitutions.length > 0) {
        for (const s of ev.substitutions) subInPlayerIds.push(s.inPlayer.id);
      }
      if (isJumpBallStart) {
        // 真实 NBA 中圈跳球阵型：双方 C 站中圈两侧，获胜队控卫站中圈后沿顺步接拨球，其余球员均匀围绕中圈外沿展开！
        const homeCenter = homeEntities.find((e) => e.posLabel === 'C') ?? homeEntities[4];
        const awayCenter = awayEntities.find((e) => e.posLabel === 'C') ?? awayEntities[4];
        const homeRingAngles = [Math.PI * 0.70, Math.PI * 0.90, -Math.PI * 0.90, -Math.PI * 0.70];
        const awayRingAngles = [Math.PI * 0.30, Math.PI * 0.10, -Math.PI * 0.10, -Math.PI * 0.30];
        const placeRingTeam = (
          teamEnts: SimEntity[],
          centerEnt: SimEntity,
          centerX: number,
          ringAngles: number[]
        ) => {
          let rIdx = 0;
          for (const ent of teamEnts) {
            if (ent === centerEnt) {
              ent.x = centerX;
              ent.z = 0;
            } else if (ent === handler) {
              // 控球手站中圈后沿直线接应位，接中锋拨球零停顿无缝推进
              ent.x = clampX(-offSign * 2.45);
              ent.z = clampZ(-sideSign * 0.95);
            } else {
              const ang = ringAngles[rIdx++ % ringAngles.length];
              ent.x = Math.cos(ang) * 2.85;
              ent.z = Math.sin(ang) * 2.85;
              // 避免与 handler 起始位重合
              if (
                ent.teamSide === handler.teamSide &&
                dist2(ent.x, ent.z, clampX(-offSign * 2.45), clampZ(-sideSign * 0.95)) < 1.3
              ) {
                const nextAng = ringAngles[rIdx++ % ringAngles.length];
                ent.x = Math.cos(nextAng) * 2.85;
                ent.z = Math.sin(nextAng) * 2.85;
              }
            }
            ent.vx = 0;
            ent.vz = 0;
            ent.jumpY = 0;
            ent.facingYaw = Math.atan2(-ent.x, -ent.z);
            ent.contactState = 'none';
            ent.contactTimer = 0;
            ent.contactCooldown = 0;
          }
        };
        placeRingTeam(homeEntities, homeCenter, -0.68, homeRingAngles);
        placeRingTeam(awayEntities, awayCenter, 0.68, awayRingAngles);
        refState.x = 0;
        refState.z = -1.85;
        refState.vx = 0;
        refState.vz = 0;
        refState.facingYaw = 0;
        ball.x = 0;
        ball.y = 1.52;
        ball.z = -1.45;
        ball.mode = 'hold';
        ball.carrierTeam = undefined;
        ball.carrierSlot = undefined;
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
        ball.carrierTeam = undefined;
        ball.carrierSlot = undefined;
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
        : style === 'reverse-layup'
          ? 'layup-reverse'
          : style === 'layup'
            ? 'layup-scoop'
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
    let shotAction: SpatialShotAction =
      style === 'fadeaway'
        ? 'shoot-fadeaway'
        : style === 'stepback'
          ? 'shoot-stepback'
          : style === 'floater'
            ? 'shoot-floater'
            : style === 'post-hook'
              ? 'shoot-hook'
              : style === 'catch-and-shoot' || style === 'pullup'
                ? 'shoot-jumper'
                : actor.profile.isSuperstar
                  ? canUsePaintPreferred
                    ? actor.profile.preferredShot
                    : actor.profile.preferredShot === 'shoot-stepback' ||
                        actor.profile.preferredShot === 'shoot-fadeaway'
                      ? actor.profile.preferredShot
                      : 'shoot-jumper'
                  : 'shoot-jumper';

    let isStepback = style === 'stepback' || shotAction === 'shoot-stepback';
    let isFadeaway = style === 'fadeaway' || shotAction === 'shoot-fadeaway';
    const isFloater = style === 'floater' || shotAction === 'shoot-floater';
    const isPostHook = style === 'post-hook' || shotAction === 'shoot-hook';
    const isEuroStep = style === 'eurostep' || layupAction === 'layup-eurostep';

    const hasAnkleBreaker =
      handler === actor &&
      !ev.assistPlayerId &&
      !isBlock &&
      !isSteal &&
      !isTurnover &&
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
        // 与 basketballMotionGrammar 严格统一：防守人必须真实位于持球人前方 > 0.35m 才计为前方拦截人
        if (offSign * (d.x - refX) > 0.35) c++;
      }
      return c;
    };

    /** 实时检索射手前方/贴身有效扑防人（dot >= -0.25 或侧翼贴防 <= 1.2m），兼顾当前距离与 0.16s 速度前瞻，防止被晃飞远离的防守人误触发翻身后仰 */
    const findNearestContestingDef = (
      shooter: SimEntity
    ): { def: SimEntity | null; dist: number } => {
      const toHoopX = hoopX - shooter.x;
      const toHoopZ = hoopZ - shooter.z;
      const toHoopLen = Math.hypot(toHoopX, toHoopZ) || 1;
      const dirX = toHoopX / toHoopLen;
      const dirZ = toHoopZ / toHoopLen;
      let bestDef: SimEntity | null = null;
      let minDist = Infinity;
      for (let i = 0; i < defPool.length; i++) {
        const def = defPool[i];
        const dx = def.x - shooter.x;
        const dz = def.z - shooter.z;
        const dNow = Math.hypot(dx, dz);
        if (dNow < 1e-4) return { def, dist: 0 };
        const dot = (dx * dirX + dz * dirZ) / dNow;
        if (dot >= -0.25 || dNow <= 1.2) {
          const dProj = Math.hypot(
            def.x + def.vx * 0.16 - shooter.x,
            def.z + def.vz * 0.16 - shooter.z
          );
          const effectiveDist = Math.max(dNow, dProj);
          if (effectiveDist < minDist) {
            minDist = effectiveDist;
            bestDef = def;
          }
        }
      }
      return { def: bestDef, dist: minDist };
    };

    /** 判断持球人到篮筐直线走廊是否彻底空位（0 名防守人在前方，或 10m 内直线 2.4m 通道无拦截人） */
    const hasOpenRimCorridor = (carrier: SimEntity): boolean => {
      if (countDefendersAhead(carrier.x) === 0) return true;
      const toHoopX = hoopX - carrier.x;
      const toHoopZ = hoopZ - carrier.z;
      const segLen = Math.hypot(toHoopX, toHoopZ);
      if (segLen > 10.0 || segLen < 0.5) return false;
      const ux = toHoopX / segLen;
      const uz = toHoopZ / segLen;
      for (let i = 0; i < defPool.length; i++) {
        const d = defPool[i];
        const dx = d.x - carrier.x;
        const dz = d.z - carrier.z;
        const proj = dx * ux + dz * uz;
        if (proj <= -0.3 || proj >= segLen + 0.6) continue;
        const perp = Math.abs(dx * uz - dz * ux);
        if (perp < 2.4) return false;
      }
      return true;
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

    /** 真实 NBA 有效扑防/封盖射程门禁：仅距射手 <= 2.4m 允许 block-swat 起跳封盖，<= 3.2m 允许 block-load 压迫；超过 3.2m 严禁隔空举臂！ */
    const applyDefenderShotContest = (
      def: SimEntity,
      shooter: SimEntity,
      opts: {
        wantSwat: boolean;
        wantLoad?: boolean;
        phase: number;
        jumpY?: number;
        ikMode?: SpatialArmIKMode;
        ikBlend?: number;
      }
    ) => {
      const d = dist2(def.x, def.z, shooter.x, shooter.z);
      if (opts.wantSwat && d <= BLOCK_SWAT_MAX_DIST) {
        def.action = 'block-swat';
        def.actionPhase = clamp(opts.phase, 0, 1);
        if (opts.jumpY !== undefined) def.jumpY = opts.jumpY;
        if (opts.ikMode !== undefined) def.ikMode = opts.ikMode;
        if (opts.ikBlend !== undefined) def.ikBlend = opts.ikBlend;
      } else if ((opts.wantSwat || opts.wantLoad) && d <= BLOCK_LOAD_MAX_DIST) {
        def.action = 'block-load';
        def.actionPhase = clamp(opts.phase, 0, 1);
        def.jumpY = 0;
      } else {
        // 远端回追防守人保持全速冲刺或滑步卡位，绝不 10 米外隔空举手！
        const spd = Math.hypot(def.vx, def.vz);
        def.action = spd > 2.2 ? 'run' : 'defense-slide';
        def.jumpY = 0;
        def.ikMode = 'none';
        def.ikBlend = 0;
      }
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
      const playersSnap: SpatialPlayerSnapshot[] = new Array(entityCount);
      for (let i = 0; i < entityCount; i++) {
        const ent = allEntities[i];
        let resolvedAction = ent.action;
        let resolvedPhase = ent.actionPhase;
        let resolvedJumpY = ent.jumpY;
        let resolvedIkMode = ent.ikMode;
        let resolvedIkBlend = ent.ikBlend;
        // 物理后置铁律：严禁任何距出手人 > 2.4m 的防守人输出 block-swat，或 > 3.2m 输出 block-load！
        if (
          ent.teamSide !== actor.teamSide &&
          (resolvedAction === 'block-swat' || resolvedAction === 'block-load')
        ) {
          const distToShooter = dist2(ent.x, ent.z, actor.x, actor.z);
          if (resolvedAction === 'block-swat' && distToShooter > BLOCK_SWAT_MAX_DIST) {
            if (distToShooter <= BLOCK_LOAD_MAX_DIST) {
              resolvedAction = 'block-load';
              resolvedJumpY = 0;
              resolvedIkMode = 'none';
              resolvedIkBlend = 0;
            } else {
              resolvedAction = Math.hypot(ent.vx, ent.vz) > 2.2 ? 'run' : 'defense-slide';
              resolvedJumpY = 0;
              resolvedIkMode = 'none';
              resolvedIkBlend = 0;
            }
          } else if (resolvedAction === 'block-load' && distToShooter > BLOCK_LOAD_MAX_DIST) {
            resolvedAction = Math.hypot(ent.vx, ent.vz) > 2.2 ? 'run' : 'defense-slide';
            resolvedJumpY = 0;
            resolvedIkMode = 'none';
            resolvedIkBlend = 0;
          }
        }
        const canShowContact =
          ent.contactTimer > 0 &&
          resolvedJumpY < 0.04 &&
          !resolvedAction.startsWith('shoot-') &&
          !resolvedAction.startsWith('dunk-') &&
          !resolvedAction.startsWith('layup-') &&
          !resolvedAction.startsWith('pass-') &&
          resolvedAction !== 'rebound-snatch' &&
          resolvedAction !== 'block-swat';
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
        playersSnap[i] = {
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
          jumpY: r2(resolvedJumpY),
          facingYaw: Math.round(ent.facingYaw * 1000) / 1000,
          stridePhase: Math.round(ent.stridePhase * 1000) / 1000,
          dribblePhase: Math.round(ent.dribblePhase * 1000) / 1000,
          action: resolvedAction,
          actionPhase: Math.round(clamp(resolvedPhase, 0, 1) * 1000) / 1000,
          ikMode: resolvedIkMode,
          ikBlend: Math.round(clamp(resolvedIkBlend, 0, 1) * 100) / 100,
          contactState: ent.contactState,
        };
      }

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

      // 死球/发球/篮板松球节点同步清空在线文法状态（绝不在此处隐式篡改 ball.carrierTeam 或跨队劫持球权！）
      if (
        phase === 'officiating' ||
        phase === 'inbound' ||
        phase === 'post' ||
        ball.mode === 'rim-bounce' ||
        ball.mode === 'loose'
      ) {
        resetOnlineHandlerGrammarState(handlerGrammar, '');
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

    const setDefaultOffDefTargets = (
      exclude?: Set<SimEntity>,
      speedScale = 1.0,
      uFlow?: number
    ) => {
      const useTacticalFlow = uFlow !== undefined && !isFreeThrow && !isInjury;
      const useSecondChance5Out = isSecondChance && !isFreeThrow && !isInjury;
      for (let idx = 0; idx < offPool.length; idx++) {
        const ent = offPool[idx];
        if (exclude?.has(ent)) continue;
        if (useSecondChance5Out && secondChanceAnchorByIdx.has(idx)) {
          // 二次进攻外传：非持球/非终结的 3 名无球队友第一时间高速清空肘区，直奔 5-Out 外线锚点！
          ent.targetX = offHalfCourtSpots[idx].x;
          ent.targetZ = offHalfCourtSpots[idx].z;
          ent.maxSpeed = Math.max(baseSpeed * speedScale * 1.12, 8.6);
        } else if (
          useTacticalFlow &&
          !useSecondChance5Out &&
          ent !== actor &&
          ent !== handler &&
          ent !== screener
        ) {
          const fp = tacticalFlow.sampleOffenseSlot(idx, uFlow);
          ent.targetX = fp.x;
          ent.targetZ = fp.z;
          ent.maxSpeed = baseSpeed * speedScale * 0.96;
        } else {
          ent.targetX = offHalfCourtSpots[idx].x;
          ent.targetZ = offHalfCourtSpots[idx].z;
          ent.maxSpeed = baseSpeed * speedScale;
        }
      }
      for (let idx = 0; idx < defPool.length; idx++) {
        const ent = defPool[idx];
        if (exclude?.has(ent)) continue;
        const matchOffIdx = defToOffMatchIdx[idx] ?? idx;
        const matchedOff = offPool[matchOffIdx] ?? offPool[0];
        if (useTacticalFlow && ent !== primaryDef && !(isJumpBallStart && defenseScheme === 'zone-2-3')) {
          const matchedOffUsesFlow =
            !useSecondChance5Out &&
            matchedOff !== actor &&
            matchedOff !== handler &&
            matchedOff !== screener;
          // 2-3 区域联防按防守人自身防区槽位 idx 落位，杜绝与 primaryDef 堆叠在同一防区！
          const zoneOrMatchSlot = ev.defenseScheme === 'zone-2-3' ? idx : matchOffIdx;
          const dp = tacticalFlow.sampleDefenseReaction(
            zoneOrMatchSlot,
            matchedOff.targetX,
            matchedOff.targetZ,
            ball.x,
            ball.z,
            uFlow,
            ent === rimProtector && ent !== handlerDef,
            matchedOffUsesFlow
          );
          ent.targetX = dp.x;
          ent.targetZ = dp.z;
          ent.maxSpeed = baseSpeed * speedScale * 0.95;
        } else {
          ent.targetX = defHalfCourtSpots[idx].x;
          ent.targetZ = defHalfCourtSpots[idx].z;
          ent.maxSpeed = baseSpeed * speedScale;
        }
        // 半场阵地无球防守人自然采用协防滑步站姿（defense-slide）；罚球死球落位保持自然站姿 idle 绝不张臂滑步！
        const inFrontCourtDef = offSign * ent.x > -1.0;
        const curDefSpd = Math.hypot(ent.vx, ent.vz);
        if (isFreeThrow || isInjury) {
          if (curDefSpd < 1.2) ent.action = 'idle';
        } else if (inFrontCourtDef && curDefSpd < 4.8) {
          ent.action = 'defense-slide';
        }
      }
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

        const tossTicks = ticksFromSec(0.42, 10); // 0.42s 裁判高抛 + 双中锋起跳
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

        // 获胜中锋拨球给控球后卫：快速顺步接球 + 防守 5 人各自按 1v1 转换对位展开（杜绝 4 人同缩右翼/油漆区！）
        const tipOrigin = { x: ball.x, y: ball.y, z: ball.z };
        const tipPassTicks = ticksFromSec(0.24, 6); // 0.24s 干脆拨球上手
        for (let k = 0; k < tipPassTicks; k++) {
          const u = (k + 1) / tipPassTicks;
          resetTickActions();
          setDefaultOffDefTargets(undefined, 0.82);
          winCenter.jumpY = (1 - u) * 0.52;
          winCenter.action = 'rebound-snatch';
          handler.targetX = handlerReceiveSpot.x;
          handler.targetZ = handlerReceiveSpot.z;
          handler.maxSpeed = 8.0;
          // 控卫对位防守人提前迎上领防，其余 4 名防守人分别拉开向各自半场对位通道退防
          handlerDef.targetX = clampX(handler.x + offSign * 2.2);
          handlerDef.targetZ = clampZ(handler.z * 0.9);
          handlerDef.maxSpeed = 7.8;
          const contactEvt = stepPhysicsTick(actor, false, false, cues, curTimeSec, contactCooldownRef);
          refManagedThisTick = true;
          stepRefereeTick(-1.5, -5.2, 'run', u, '跳球完成', ball.x, ball.z);
          const hHand = estimateRightHand(handler);
          if (k >= tipPassTicks - 1) {
            setBallHoldFrame(handler, hHand.x, hHand.y, hHand.z, 22.0, false);
          } else {
            evalArcBall(
              tipOrigin.x,
              tipOrigin.y,
              tipOrigin.z,
              hHand.x,
              hHand.y,
              hHand.z,
              Math.min(1, (k + 1) / Math.max(1, tipPassTicks - 1)),
              0.42,
              22.0
            );
            ball.mode = 'pass';
          }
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

        const isBaselineInbound = Math.abs(inboundSpot.x) > 12.2;
        const refBoundaryX = isBaselineInbound
          ? (inboundSpot.x >= 0 ? 14.1 : -14.1)
          : clamp(inboundSpot.x - offSign * 0.72, -13.6, 13.6);
        const refBoundaryZ = isBaselineInbound
          ? clamp(inboundSpot.z + (inboundSpot.z >= 0 ? 1.15 : -1.15), -6.5, 6.5)
          : inboundSpot.z >= 0
            ? 7.65
            : -7.65;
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
      const ticks = ticksFromSec(1.40, 28); // 1.40s
      const stumbleStartTick = ticksFromSec(0.50, 10);
      const refStartTick = ticksFromSec(0.70, 14);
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
        actor.action = k >= stumbleStartTick ? 'stumble' : 'idle';
        actor.actionPhase = clamp((k - stumbleStartTick) / Math.max(1, ticks - stumbleStartTick), 0, 1);
        const contactEvt = stepPhysicsTick(actor, false, false, cues, curTimeSec, contactCooldownRef);
        if (k >= refStartTick) {
          refManagedThisTick = true;
          stepRefereeTick(
            clamp(actor.x, -11.5, 11.5),
            clamp(actor.z - 2.2, -7.6, 7.6),
            'foul-call',
            (k - refStartTick) / Math.max(1, ticks - refStartTick),
            '伤病官方暂停',
            actor.x,
            actor.z
          );
        }
        moveBallSmooth(actor.x + offSign * 0.5, SPATIAL_BALL_RADIUS + 0.06, actor.z + 0.4, 14.0);
        ball.mode = 'loose';
        recordFrame(k >= refStartTick ? 'officiating' : 'play', { contactEvent: contactEvt });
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
      const pickTicks = clamp(
        Math.ceil(dist3(pickStart.x, pickStart.y, pickStart.z, pickTarget.x, pickTarget.y, pickTarget.z) / 17.5 / SPATIAL_DT),
        ticksFromSec(0.17, 4),
        ticksFromSec(0.58, 14)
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
        // 活球转换期间推进至禁区造犯规绝不标记为 inbound（避免文法树误判为死球发球 DeadBallSetup！）
        recordFrame(isDeadBallStart ? 'inbound' : 'bringup', { contactEvent: contactEvt });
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
      const maxWalkTicks = ticksFromSec(2.50, 60);
      const defFoulCallTicks = ticksFromSec(0.58, 14);
      const clearWalkTicks = ticksFromSec(0.83, 20);
      const refWhistleTicks = ticksFromSec(0.42, 10);
      const refPhaseTicks = Math.max(1, ticksFromSec(0.50, 12));
      const ballToRefTicks = ticksFromSec(0.25, 6);
      while (
        walkTicks < maxWalkTicks &&
        (walkTicks < minWalkTicks || dist2(actor.x, actor.z, actorFinishSpot.x, actorFinishSpot.z) > 0.35)
      ) {
        resetTickActions();
        setDefaultOffDefTargets(undefined, 1.05);
        actor.targetX = actorFinishSpot.x;
        actor.targetZ = actorFinishSpot.z;
        actor.maxSpeed = 7.8;
        actor.action = 'idle';
        primaryDef.action = walkTicks < defFoulCallTicks ? 'foul-call' : 'idle';
        const contactEvt = stepPhysicsTick(actor, walkTicks > clearWalkTicks, false, cues, curTimeSec, contactCooldownRef);
        refManagedThisTick = true;
        stepRefereeTick(
          ftRefX,
          ftRefZ,
          walkTicks < refWhistleTicks ? 'foul-call' : 'pass-chest',
          clamp(walkTicks / refPhaseTicks, 0, 1),
          '吹哨犯规 · 罚球执裁',
          actor.x,
          actor.z
        );
        // 死球后球先交给裁判再由裁判击地交给罚球手（杜绝罚球手自己抱着球跑全场）
        const hAct = estimateRightHand(actor, 1.15);
        if (walkTicks < ballToRefTicks) {
          moveBallSmooth(refState.x, 1.25, refState.z + 0.3, 19.0);
          ball.mode = 'pass';
        } else {
          setBallHoldFrame(actor, hAct.x, hAct.y, hAct.z, 19.0, false);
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
        setBallHoldFrame(actor, actor.x + fwdX * 0.34, liftY, actor.z + fwdZ * 0.34, 18.0, false);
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
            { x: refState.x, y: 1.25, z: refState.z + 0.25 },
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
        setBallHoldFrame(actor, actor.x + fwdX * 0.34, liftY, actor.z + fwdZ * 0.34, 18.0, false);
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
            setBallHoldFrame(rebounder, grabHands.x, grabHands.y, grabHands.z, 18.0, false);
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
          // 2打1 快攻：抢断者沿快攻中轴持续向前推进绝不绕圈/绝不停步，待异侧快下终结者超车领跑或在 6.2m 传球窗前果断行进间直塞！
          let waitSec = 0;
          let pushTicks = 0;
          const leadSideZ = actorFinishSpot.z >= 0 ? Math.max(2.6, actorFinishSpot.z) : Math.min(-2.6, actorFinishSpot.z);
          const rawLeadTargetX = isRimFinish
            ? clampX(hoopX - offSign * 1.45)
            : actorFinishSpot.x;
          // 若生断后紧接失误/再抢断且 actorFinishSpot 落在抢断者身后，须先沿进攻方向前推领跑，严禁向后发出负前进量 fastbreak-lead 传球！
          const leadTargetX =
            !isRimFinish && offSign * (rawLeadTargetX - inbounder.x) < 1.2
              ? clampX(Math.min(HOOP_X - 1.35, Math.max(-(HOOP_X - 1.35), inbounder.x + offSign * 2.4)))
              : rawLeadTargetX;
          const leadTargetZ = isRimFinish ? clampZ(leadSideZ * 0.62) : actorFinishSpot.z;
          const deepestDef = defPool.reduce(
            (best, d) => (offSign * d.x > offSign * best.x ? d : best),
            defPool[0]
          );

          // 绝不让传球手孤身带球深入距筐 < 6.2m 处再刹车绕圈等队友！推进至弧顶传球窗前即在行进间果断长传/直塞领跑队友！
          const rawPassCutoffX = isRimFinish
            ? clampX(hoopX - offSign * 6.2)
            : clampX(Math.min(HOOP_X - 6.2, Math.max(-(HOOP_X - 6.2), leadTargetX - offSign * 1.5)));
          const passCutoffX = frontcourtEstablished
            ? enforceFrontcourtX(rawPassCutoffX)
            : rawPassCutoffX;
          const maxPushTicks = ticksFromSec(2.4, 58);
          const minPushTicks = ticksFromSec(0.15, 4);
          const accelGraceTicks = ticksFromSec(0.29, 7);
          const flowScaleTicks = Math.max(1, ticksFromSec(1.0, 24));

          while (pushTicks < maxPushTicks && waitSec < 0.24) {
            const actorLead = offSign * (actor.x - inbounder.x);
            const defsAhead = countDefendersAhead(inbounder.x);
            const openBreakaway = shouldGrammarSkipBreakawayPass(isAfterSteal, defsAhead);
            const distInbounderToHoop = distanceToHoopMeters(inbounder.x, inbounder.z, offenseIsHome);

            // 一旦终结者已抢占领跑/齐平身位（且满足快攻文法守卫），或持球人即将进入 6.2m 传球窗且满足传球条件，立刻行进间直塞，绝不停滞绕圈！
            if (pushTicks >= minPushTicks) {
              const readyForCleanLeadPass =
                (!openBreakaway && actorLead >= -0.35) ||
                (openBreakaway && actorLead >= 0.35);
              const reachedPassWindow =
                offSign * (passCutoffX - inbounder.x) <= 0.25 || distInbounderToHoop <= 6.2;
              if (readyForCleanLeadPass) break;
              if (reachedPassWindow && (actorLead >= -0.45 || defsAhead >= 1)) break;
            }

            resetTickActions();
            setDefaultOffDefTargets(
              undefined,
              1.05,
              tacticalFlow.isTransitionFlow ? Math.min(1, pushTicks / flowScaleTicks) : undefined
            );

            // 严禁任何椭圆绕圈或倒退！在 6.2m 传球窗外沿进攻方向顺滑推进，绝不盲目冲撞底线墙导致停球！
            const actorTrailing = actorLead < 0.45;
            const nearPassCutoff = offSign * (passCutoffX - inbounder.x) <= 0.6;
            const wingSlideZ = leadSideZ >= 0 ? -4.8 : 4.8;
            let goalInX: number;
            let goalInZ: number;
            if (nearPassCutoff && actorTrailing) {
              // 沿弧顶外侧斜切分球走廊（保持距筐 >= 6.0m 且恒速 >= 3.2 m/s，绝不撞底线或绕圈！）
              goalInX = enforceFrontcourtX(clampX(passCutoffX));
              goalInZ = clampZ(
                Math.abs(inbounder.z - wingSlideZ) > 1.8
                  ? wingSlideZ
                  : inbounder.z >= 0
                    ? -5.2
                    : 5.2
              );
            } else {
              const rawForwardX = clampX(inbounder.x + offSign * 5.8);
              goalInX = enforceFrontcourtX(
                offSign > 0
                  ? Math.min(passCutoffX, rawForwardX)
                  : Math.max(passCutoffX, rawForwardX)
              );
              goalInZ = clampZ(-leadSideZ * 0.32);
            }
            inbounder.targetX = goalInX;
            inbounder.targetZ = goalInZ;
            // 后场/中场扫视领跑队友时以 3.4 m/s 稳健控球推进（永不跌破 2.5 m/s），让 9.4 m/s 冲刺的终结者与退防人迅速形成 2打1 领先身位！
            inbounder.maxSpeed = actorTrailing ? 3.4 : 7.4;
            inbounder.action = 'dribble-run';

            // 终结者全速冲刺异侧快攻道抢占领跑身位！
            actor.targetX = leadTargetX;
            actor.targetZ = leadTargetZ;
            actor.maxSpeed = 9.4;
            actor.action = 'run';

            // 退防人全速回追至球前与禁区篮下形成真实 2打1 协防牵制
            primaryDef.targetX = clampX(
              offSign > 0
                ? Math.min(HOOP_X - 0.65, Math.max(inbounder.x + 2.4, HOOP_X - 2.6))
                : Math.max(-(HOOP_X - 0.65), Math.min(inbounder.x - 2.4, -(HOOP_X - 2.6)))
            );
            primaryDef.targetZ = inbounder.z * 0.45;
            primaryDef.maxSpeed = 9.4;
            primaryDef.action = 'defense-slide';
            if (deepestDef !== primaryDef) {
              deepestDef.targetX = clampX(offSign * (HOOP_X - 0.65));
              deepestDef.targetZ = clampZ(inbounder.z * 0.25);
              deepestDef.maxSpeed = 9.4;
              deepestDef.action = 'run';
            }

            const contactEvt = stepPhysicsTick(actor, true, false, cues, curTimeSec, contactCooldownRef);
            // 前 0.29s 属于抢断后反方向急停转身启动加速，不算原地等待
            if (pushTicks >= accelGraceTicks && Math.hypot(inbounder.vx, inbounder.vz) < 1.8) {
              waitSec += SPATIAL_DT;
            }
            setBallDribbleFrame(inbounder, 'dribble-run');
            recordFrame('bringup', { contactEvent: contactEvt, activeBeatLabel: '2打1 快攻推进吸引协防' });
            pushTicks++;
          }
          if (waitSec > 0.35) hasFastBreakStall = true;
          tInboundEndSec = curTimeSec;
          tBringUpEndSec = curTimeSec;

          // 行进间直塞领跑队友（若前场深位生断且防守已落位，按真实篮球突分回传拖车射手记为 assist-feed）
          const pFromX = ball.x;
          const pFromY = ball.y;
          const pFromZ = ball.z;
          const recvHandEst = estimateRightHand(actor);
          const rawPassX = enforceFrontcourtX(clampX(recvHandEst.x));
          const isFrontcourtKickout =
            !isAfterSteal &&
            offSign * inbounder.x > 2.5 &&
            offSign * (rawPassX - inbounder.x) < -0.4 &&
            countDefendersAhead(inbounder.x) >= 1;
          // 向前快攻领跑直塞自然给足提前量（>= 0.35m 领先身位），杜绝接球手回身接球出现 -0.05m 微负增量！
          const truePassX = isFrontcourtKickout
            ? rawPassX
            : clampX(
                offSign > 0
                  ? Math.max(rawPassX, inbounder.x + 0.35)
                  : Math.min(rawPassX, inbounder.x - 0.35)
              );
          const truePassZ = clampZ(recvHandEst.z);
          recordLivePass(
            inbounder,
            actor,
            isFrontcourtKickout ? 'assist-feed' : 'fastbreak-lead',
            inbounder.x,
            inbounder.z,
            truePassX,
            truePassZ,
            waitSec
          );
          const pDist = dist3(pFromX, pFromY, pFromZ, truePassX, recvHandEst.y, truePassZ);
          const pTicks = clamp(
            Math.ceil(pDist / 18.5 / SPATIAL_DT),
            ticksFromSec(0.17, 4),
            ticksFromSec(0.50, 12)
          );
          for (let k = 0; k < pTicks; k++) {
            const u = (k + 1) / pTicks;
            resetTickActions();
            setDefaultOffDefTargets(undefined, 1.0, tacticalFlow.isTransitionFlow ? 1.0 : undefined);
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
              enforceFrontcourtX(clampX(curRecv.x)),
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
              ? ticksFromSec(0.08, 2)
              : clamp(Math.ceil(pickDist / 17.5 / SPATIAL_DT), ticksFromSec(0.13, 3), ticksFromSec(0.58, 14));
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
          const passTicks = clamp(
            Math.ceil(passDist / 17.5 / SPATIAL_DT),
            ticksFromSec(0.21, 5),
            ticksFromSec(0.75, 18)
          );
          for (let k = 0; k < passTicks; k++) {
            const u = (k + 1) / passTicks;
            resetTickActions();
            setDefaultOffDefTargets();
            if (!(isSecondChance && u > 0.35 && inbounder !== actor && inbounder !== handler)) {
              inbounder.targetX = inboundSpot.x;
              inbounder.targetZ = inboundSpot.z;
            }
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
        const maxBringTicks = ticksFromSec(2.0, 48);
        const needFastBreakLead = isFastBreak && handler !== actor;
        const bringStartX = isJumpBallStart ? handler.x : handlerReceiveSpot.x;
        const bringStartZ = isJumpBallStart ? handler.z : handlerReceiveSpot.z;
        let k = 0;
        while (
          k < bringTicks ||
          (needFastBreakLead &&
            offSign * (actor.x - handler.x) < 0.85 &&
            offSign * handler.x < HOOP_X - 6.4 &&
            k < maxBringTicks)
        ) {
          // 前场进攻篮板二次进攻：若控球人已身处距筐 < 5.5m 的禁区附近，无需再做后场推进运球，直接进入分球/二次进攻！
          if (isSecondChance && distanceToHoopMeters(handler.x, handler.z, offenseIsHome) < 5.5) {
            break;
          }
          // 真实 NBA 球商：若终结者即持球人且通往篮筐走廊完全空位，无需在弧顶多做推进停顿，直接全速直杀篮下！
          if (
            k >= ticksFromSec(0.15, 4) &&
            handler === actor &&
            isRimFinish &&
            !isSteal &&
            !isTurnover &&
            hasOpenRimCorridor(actor)
          ) {
            break;
          }
          const u = Math.min(1, (k + 1) / bringTicks);
          resetTickActions();
          setDefaultOffDefTargets(undefined, tacticalFlow.isTransitionFlow ? 1.08 : 1.0, tacticalFlow.isTransitionFlow ? u : undefined);
          const wingTrailing = needFastBreakLead && offSign * (actor.x - handler.x) < 0.85;
          const rawHandlerX = enforceFrontcourtX(lerp(bringStartX, handlerTopSpot.x, u));
          const maxHandlerX = needFastBreakLead
            ? clampX(offSign * Math.min(HOOP_X - 6.2, offSign * (isRimFinish ? actorGatherSpot.x : actorFinishSpot.x) - 1.25))
            : rawHandlerX;
          handler.targetX = needFastBreakLead
            ? offSign > 0
              ? Math.min(maxHandlerX, rawHandlerX)
              : Math.max(maxHandlerX, rawHandlerX)
            : rawHandlerX;
          handler.targetZ = lerp(bringStartZ, handlerTopSpot.z, u);
          handler.maxSpeed = wingTrailing ? 4.8 : baseSpeed * 1.05;
          handler.action = 'dribble-run';
          actor.targetX = isRimFinish ? actorGatherSpot.x : actorFinishSpot.x;
          actor.targetZ = isRimFinish ? actorGatherSpot.z : actorFinishSpot.z;
          actor.maxSpeed = needFastBreakLead ? 9.2 : baseSpeed * 1.06;
          if (playCall === 'pick-and-roll' || playCall === 'horns-set') {
            screener.targetX = screenSpot.x;
            screener.targetZ = screenSpot.z;
          }
          // 推进段外线领防人主动对位延误持球人（尤其是开场跳球后），避免 4 名防守人缩成一团放空持球手！
          if (!isFastBreak && !isSecondChance && !(defenseScheme === 'zone-2-3' && !isJumpBallStart)) {
            const hToHoopX = hoopX - handler.x;
            const hToHoopZ = hoopZ - handler.z;
            const hLen = Math.hypot(hToHoopX, hToHoopZ) || 1;
            const pickGap = offSign * handler.x > -0.5 ? 1.35 : 2.15;
            handlerDef.targetX = clampX(handler.x + (hToHoopX / hLen) * pickGap);
            handlerDef.targetZ = clampZ(handler.z + (hToHoopZ / hLen) * pickGap);
            handlerDef.maxSpeed = baseSpeed * 1.04;
            if (offSign * handlerDef.x > -1.0 && Math.hypot(handlerDef.vx, handlerDef.vz) < 4.8) {
              handlerDef.action = 'defense-slide';
            }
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
      // 若持球主角已有完全空位篮下通道且无须再执行队友传球拍，直接杀向篮筐绝不在外线原地停顿试探！
      const soloOpenLaneBreak =
        currentBallOwner === actor &&
        isRimFinish &&
        !isSteal &&
        !isTurnover &&
        hasOpenRimCorridor(actor) &&
        (resolvedBeats.length === 0 ||
          resolvedBeats.every((b) => b.fromEnt === actor && b.toEnt === actor));

      if (!skipStandardPlay && !soloOpenLaneBreak && resolvedBeats.length > 0) {
        const beatTicks = resolvedBeats.length >= 2 ? ticksFromSec(0.64, 15) : ticksFromSec(0.76, 18);
        for (let bIdx = 0; bIdx < resolvedBeats.length; bIdx++) {
          const beat = resolvedBeats[bIdx];
          const isPassBeat = beat.type !== 'screen-switch' && beat.fromEnt !== beat.toEnt;
          // 若传球手已在禁区空位（如前场板二次分球，距筐 < 5.5m 且前方无人防守），原地直接高举快传，绝不背向空篮倒退运球！
          const isQuickPaintDish =
            isPassBeat &&
            distanceToHoopMeters(beat.fromEnt.x, beat.fromEnt.z, offenseIsHome) < 5.5 &&
            countDefendersAhead(beat.fromEnt.x) === 0;
          const passStart = isQuickPaintDish
            ? 0.06
            : beat.type === 'swing-pass'
              ? 0.36
              : 0.44;
          const passEnd = isQuickPaintDish
            ? 0.62
            : beat.type === 'swing-pass'
              ? 0.88
              : 0.94;
          let passFromSnap = { x: ball.x, y: ball.y, z: ball.z };
          let passSnapCaptured = false;

          for (let k = 0; k < beatTicks; k++) {
            const uBeat = (k + 1) / beatTicks;
            const uPlayOverall = (bIdx * beatTicks + k + 1) / (resolvedBeats.length * beatTicks);
            resetTickActions();
            setDefaultOffDefTargets(
              undefined,
              1.0,
              tacticalFlow.isTransitionFlow ? 1.0 : uPlayOverall * 0.85
            );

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
              if (beat.helperEnt && !isSecondChance) {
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
              if (beat.helperEnt && !isSecondChance) {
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
                const safePasserCapX = clampX(offSign * (HOOP_X - 6.0));
                const rawStepX = lerp(beat.fromX, beat.toX, Math.min(0.65, uBeat * 0.72));
                beat.fromEnt.targetX = clampX(
                  offSign > 0
                    ? Math.min(safePasserCapX, beat.toEnt.x - 0.6, rawStepX)
                    : Math.max(safePasserCapX, beat.toEnt.x + 0.6, rawStepX)
                );
                beat.fromEnt.targetZ = lerp(beat.fromZ, beat.toZ, Math.min(0.65, uBeat * 0.72));
                beat.fromEnt.maxSpeed = recvAhead < 0.75 ? 5.2 : 8.2;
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
              } else if (
                ent === handlerDef &&
                handler !== actor &&
                ent !== rimProtector &&
                carrierForDef === handler &&
                !(isPassBeat && uBeat >= passEnd)
              ) {
                const hdx = hoopX - handler.x;
                const hdz = hoopZ - handler.z;
                const hdl = Math.hypot(hdx, hdz) || 1;
                ent.targetX = clampX(handler.x + (hdx / hdl) * 1.25);
                ent.targetZ = clampZ(handler.z + (hdz / hdl) * 1.25);
                ent.action = 'defense-slide';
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
              if (isQuickPaintDish) {
                const fHand = estimateRightHand(beat.fromEnt, 1.38 * beat.fromEnt.profile.heightScale);
                setBallHoldFrame(beat.fromEnt, fHand.x, fHand.y, fHand.z, 20.0, false);
                beat.fromEnt.action = 'pass-chest';
                beat.fromEnt.ikMode = 'both-ball';
                beat.fromEnt.ikBlend = 0.85;
              } else {
                setBallDribbleFrame(beat.fromEnt, uBeat > 0.15 ? dribbleAction : 'dribble-run');
              }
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
              setBallHoldFrame(beat.toEnt, toHand.x, toHand.y, toHand.z, 20.0, false);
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
      } else if (!skipStandardPlay && !soloOpenLaneBreak) {
        // 无多拍脚本：标准 12 拍单打/传导
        const playTicks = ticksFromSec(0.64, 15);
        let fallbackPassRecorded = false;
        for (let k = 0; k < playTicks; k++) {
          const u = (k + 1) / playTicks;
          resetTickActions();
          setDefaultOffDefTargets(
            undefined,
            1.0,
            tacticalFlow.isTransitionFlow ? 1.0 : u * 0.85
          );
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
        const pTicks = clamp(
          Math.ceil(pDist / 18.0 / SPATIAL_DT),
          ticksFromSec(0.17, 4),
          ticksFromSec(0.67, 16)
        );
        for (let k = 0; k < pTicks; k++) {
          const u = (k + 1) / pTicks;
          resetTickActions();
          setDefaultOffDefTargets(
            undefined,
            1.0,
            tacticalFlow.isTransitionFlow ? 1.0 : 0.85 + u * 0.15
          );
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
          const needMargin = dxFromHoop <= 2.39 ? 0.39 : 0.49;
          return (
            canGrammarCommitThreePoint(actor.x, actor.z, offSign) &&
            canGrammarCommitThreePoint(lookX, lookZ, offSign) &&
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
      const MAX_APPROACH_TICKS = ticksFromSec(5.6, 132); // 最多 5.6s（26m / 8.5m/s ≈ 3.1s，60Hz 下绝对够从全场任意角落双脚跑到位！）
      const approachDribbleTicks = ticksFromSec(0.25, 6);
      const approachCycleTicks = Math.max(1, ticksFromSec(0.42, 10));
      const approachClearTicks = ticksFromSec(0.67, 16);
      while (!isActorPhysicallyReady() && approachTicks < MAX_APPROACH_TICKS) {
        resetTickActions();
        setDefaultOffDefTargets(undefined, 1.0, 1.0);
        actor.targetX = actorFinishSpot.x;
        actor.targetZ = actorFinishSpot.z;
        actor.maxSpeed = 8.95;
        actor.action = approachTicks < approachDribbleTicks ? dribbleAction : 'dribble-run';
        actor.actionPhase = (approachTicks % approachCycleTicks) / approachCycleTicks;
        const dx = hoopX - actor.x;
        const dz = hoopZ - actor.z;
        const dl = Math.hypot(dx, dz) || 1;
        primaryDef.targetX = clampX(actor.x + (dx / dl) * 1.15);
        primaryDef.targetZ = clampZ(actor.z + (dz / dl) * 1.15);
        primaryDef.action = 'defense-slide';
        const clearLane = approachTicks >= approachClearTicks;
        const contactEvt = stepPhysicsTick(actor, clearLane, false, cues, curTimeSec, contactCooldownRef);
        setBallDribbleFrame(actor, 'dribble-run');
        recordFrame('drive-or-shot', { contactEvent: contactEvt });
        approachTicks++;
      }

      // ---------- STAGE 4 & 5: 终结 / 出手 / 封盖 / 抢断 / 篮板 / 庆祝 ----------
      if (isSteal || isTurnover) {
        // 抢断前贴防压迫 0.25s
        const preStealTicks = ticksFromSec(0.25, 6);
        for (let k = 0; k < preStealTicks; k++) {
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

        const rawStealRunX = nextIs2on1Steal
          ? clampX(stealer.x - offSign * 1.1)
          : ev.endCourtX !== undefined
            ? clampX(courtToWorldX(ev.endCourtX))
            : clampX(stealer.x - offSign * 3.8);
        // 若下回合为 2打1 快攻，避免抢断者在衔接段提前冲进对方篮下 < 7.2m 导致无处传球
        const stealRunX = nextIs2on1Steal
          ? nextOffSign > 0
            ? Math.min(rawStealRunX, HOOP_X - 7.2)
            : Math.max(rawStealRunX, -(HOOP_X - 7.2))
          : rawStealRunX;
        const stealRunZ =
          ev.endCourtY !== undefined ? clampZ(courtToWorldZ(ev.endCourtY)) : stealer.z * 0.72;
        const postStealTicks = ticksFromSec(0.72, 17); // 0.72s（前段拍球偏转弧线落入抢断者掌中，同时 2打1 侧翼提前漏出快下 + 安全后卫回防！）
        const deflectTicks = clamp(
          Math.ceil(dist3(stealOrigin.x, stealOrigin.y, stealOrigin.z, stealer.x, 1.15, stealer.z) / 16.0 / SPATIAL_DT),
          ticksFromSec(0.21, 5),
          ticksFromSec(0.42, 10)
        );
        const tovStumbleTicks = ticksFromSec(0.21, 5);
        const stealStumbleTicks = ticksFromSec(0.25, 6);
        const refPassSpanTicks = Math.max(ticksFromSec(0.25, 6), postStealTicks - ticksFromSec(0.13, 3));
        for (let k = 0; k < postStealTicks; k++) {
          resetTickActions();
          setDefaultOffDefTargets();
          if (isTurnover && !isSteal) {
            // 非抢断违例/出界失误：哨响即停表死球，持球人与防守人自然减速站立，绝不哨后 8.9m/s 狂奔运球！
            stealer.targetX = stealer.x;
            stealer.targetZ = stealer.z;
            stealer.maxSpeed = 2.6;
            stealer.action = 'idle';
            actor.targetX = actor.x;
            actor.targetZ = actor.z;
            actor.maxSpeed = 2.6;
            actor.action = k < tovStumbleTicks ? 'stumble' : 'idle';
            if (k < tovStumbleTicks) actor.actionPhase = (k + 1) / tovStumbleTicks;
          } else {
            stealer.targetX = stealRunX;
            stealer.targetZ = stealRunZ;
            stealer.maxSpeed = nextIs2on1Steal ? 5.2 : 8.9;
            stealer.action = 'dribble-run';
            actor.targetX = clampX(stealRunX + offSign * 1.8);
            actor.targetZ = stealRunZ;
            actor.maxSpeed = 7.6;
            if (k < stealStumbleTicks) {
              actor.action = 'stumble';
              actor.actionPhase = (k + 1) / stealStumbleTicks;
            }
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
            const refHand = { x: refState.x, y: 1.2, z: refState.z + 0.28 };
            evalArcBall(
              stealOrigin.x,
              stealOrigin.y,
              stealOrigin.z,
              refHand.x,
              refHand.y,
              refHand.z,
              Math.min(1, (k + 1) / refPassSpanTicks),
              0.48,
              18.0
            );
            ball.mode = 'pass';
          } else if (k < deflectTicks) {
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
        // 篮下终结（扣篮 / 欧洲步双步横摆 / 直线指尖挑篮 / 底线拉杆反篮 / 钉板血帽）—— actor 已 100% 物理突至篮下！
        const rivalPool = offPool.includes(rebounder) ? defPool : offPool;
        const rivalBig =
          rivalPool.find((e) => e.posLabel === 'C' || e.posLabel === 'PF') ?? rivalPool[4];
        // 起跳前收束侧向惯性：无人防守的快攻扣篮/上篮保留冲筐爆发速度，阵地对抗适当收束防冲出底线
        const rimBrake = countDefendersAhead(actor.x) === 0 ? 0.68 : 0.38;
        actor.vx *= rimBrake;
        actor.vz *= rimBrake;

        const isReverseLayup = !isDunk && !isBlock && layupAction === 'layup-reverse';
        const isTrueEuroStep = !isDunk && !isBlock && isEuroStep;
        const euroDir: -1 | 1 = actorFinishSpot.z >= 0 ? 1 : -1;

        if (isTrueEuroStep) {
          // ═══ 欧洲步专属 3 拍地面→空中空间编排（彻底区分普通直线上篮！）═══
          // Step 1（地面大幅横探步 0.29s，jumpY=0）：向一侧大幅跨步沉肩假晃，诱骗协防人重心扑空！
          // Step 2（地面暴力折返交叉步 0.29s，jumpY=0）：跨过防守人切向篮筐另一侧 + 胸前/过头大幅绕球护球！
          // Step 3（低弧长距离滑翔宽臂挑篮 0.42s）：远离补防大个的反手宽臂低手挑篮！
          cues.push({
            timeSec: Math.round(curTimeSec * 1000) / 1000,
            text: `⚡ 蛇形欧洲步变向 · ${actorShort}`,
            tone: 'cyan',
          });
          const step1X = clampX(hoopX - offSign * 1.72);
          const step1Z = clampZ(euroDir * 1.38);
          const step2X = clampX(hoopX - offSign * 1.06);
          const step2Z = clampZ(-euroDir * 1.1);
          const glideEndX = clampX(hoopX - offSign * 0.68);
          const glideEndZ = clampZ(-euroDir * 1.16);

          const step1Ticks = ticksFromSec(0.29, 7);
          const step2Ticks = ticksFromSec(0.29, 7);
          const glideTicks = ticksFromSec(0.42, 10);

          // Step 1: 地面左/右大幅探步刹车 + 低位护球假晃
          for (let k = 0; k < step1Ticks; k++) {
            const u1 = (k + 1) / step1Ticks;
            resetTickActions();
            setDefaultOffDefTargets();
            actor.targetX = step1X;
            actor.targetZ = step1Z;
            actor.maxSpeed = 8.6;
            actor.jumpY = 0;
            actor.facingYaw = Math.atan2(
              step1X + offSign * 1.35 - actor.x,
              step1Z + euroDir * 0.9 - actor.z
            );
            actor.action = 'layup-eurostep';
            actor.actionPhase = u1 * 0.34;
            actor.ikMode = 'both-ball';
            actor.ikBlend = 0.88;

            // 防守人被 Step 1 假晃骗出重心，主动向假晃侧横移扑防！
            primaryDef.targetX = clampX(step1X + offSign * 0.42);
            primaryDef.targetZ = clampZ(step1Z + euroDir * 0.28);
            primaryDef.maxSpeed = 8.4;
            primaryDef.action = 'defense-slide';

            const contactEvt = stepPhysicsTick(actor, true, false, cues, curTimeSec, contactCooldownRef);
            const fX = Math.sin(actor.facingYaw);
            const fZ = Math.cos(actor.facingYaw);
            const rX = Math.cos(actor.facingYaw);
            const rZ = -Math.sin(actor.facingYaw);
            const ballLat = euroDir * (0.28 + u1 * 0.14);
            setBallHoldFrame(
              actor,
              actor.x + fX * 0.34 + rX * ballLat,
              1.06 * actor.profile.heightScale,
              actor.z + fZ * 0.34 + rZ * ballLat,
              21.0,
              true
            );
            recordFrame('drive-or-shot', { contactEvent: contactEvt });
          }

          // Step 2: 地面暴力反向交叉步切向篮筐另一侧 + 过头绕球大摆臂护球！
          for (let k = 0; k < step2Ticks; k++) {
            const u2 = (k + 1) / step2Ticks;
            resetTickActions();
            setDefaultOffDefTargets();
            actor.targetX = step2X;
            actor.targetZ = step2Z;
            actor.maxSpeed = 9.0;
            actor.jumpY = 0;
            actor.facingYaw = Math.atan2(
              hoopX - actor.x,
              -euroDir * 0.9 - actor.z
            );
            actor.action = 'layup-eurostep';
            actor.actionPhase = 0.34 + u2 * 0.28;
            actor.ikMode = 'both-ball';
            actor.ikBlend = 0.86;

            // 防守人重心仍留在 Step 1 侧失位反应慢半拍！
            primaryDef.targetX = clampX(step1X + offSign * 0.55);
            primaryDef.targetZ = clampZ(step1Z + euroDir * 0.18);
            primaryDef.maxSpeed = 5.4;
            primaryDef.action = u2 < 0.6 ? 'stumble' : 'defense-slide';
            primaryDef.actionPhase = u2;

            const contactEvt = stepPhysicsTick(actor, true, false, cues, curTimeSec, contactCooldownRef);
            const fX = Math.sin(actor.facingYaw);
            const fZ = Math.cos(actor.facingYaw);
            const rX = Math.cos(actor.facingYaw);
            const rZ = -Math.sin(actor.facingYaw);
            // 篮球沿过头彩虹弧从假晃侧大幅绕摆至反侧（欧洲步最核心辨识度！）
            const sweepLat = lerp(euroDir * 0.42, -euroDir * 0.42, u2);
            const sweepY =
              (1.08 + Math.sin(u2 * Math.PI) * 0.86 + u2 * 0.34) * actor.profile.heightScale;
            setBallHoldFrame(
              actor,
              actor.x + fX * 0.30 + rX * sweepLat,
              sweepY,
              actor.z + fZ * 0.30 + rZ * sweepLat,
              21.0,
              true
            );
            recordFrame('drive-or-shot', { contactEvent: contactEvt });
          }

          // Step 3: 低弧长距对侧滑翔 + 宽臂远离封盖的低手挑篮出手！
          const euroReleaseTick = Math.floor(glideTicks * 0.55);
          for (let k = 0; k < glideTicks; k++) {
            const uAir = (k + 1) / glideTicks;
            resetTickActions();
            setDefaultOffDefTargets();
            actor.targetX = glideEndX;
            actor.targetZ = glideEndZ;
            actor.maxSpeed = 8.4;
            actor.facingYaw = Math.atan2(hoopX - actor.x, hoopZ - actor.z);
            // 欧洲步低平长滑翔（0.66m 峰值，明显区别于普通直线上篮 0.86m 竖直起跳！）
            actor.jumpY = Math.sin(uAir * Math.PI * 0.88) * 0.66;
            actor.action = 'layup-eurostep';
            actor.actionPhase = 0.62 + uAir * 0.38;

            primaryDef.targetX = clampX(hoopX - offSign * 1.15);
            primaryDef.targetZ = clampZ(actor.z * 0.35);
            const euroContestDef =
              dist2(rimProtector.x, rimProtector.z, actor.x, actor.z) <
              dist2(primaryDef.x, primaryDef.z, actor.x, actor.z)
                ? rimProtector
                : primaryDef;
            applyDefenderShotContest(euroContestDef, actor, {
              wantSwat: true,
              phase: uAir * 0.46,
              jumpY: uAir > 0.32 ? Math.sin(((uAir - 0.32) / 0.68) * Math.PI) * 0.54 : 0,
            });

            const contactEvt = stepPhysicsTick(actor, true, false, cues, curTimeSec, contactCooldownRef);
            const rX = Math.cos(actor.facingYaw);
            const rZ = -Math.sin(actor.facingYaw);
            const handPos = estimateRightHand(actor);
            const scoopX = handPos.x + rX * (-euroDir * 0.24);
            const scoopZ = handPos.z + rZ * (-euroDir * 0.24);
            if (uAir < 0.62) {
              setBallHoldFrame(actor, scoopX, handPos.y + 0.08, scoopZ, 21.0, true);
            } else {
              const uRoll = (uAir - 0.62) / 0.38;
              evalArcBall(scoopX, handPos.y + 0.08, scoopZ, hoopX, HOOP_Y, 0, uRoll, 0.56, 21.0);
              ball.mode = 'shot';
              ball.spinSpeedZ = -offSign * 18;
            }

            if (k === euroReleaseTick && releaseBox.val === null) {
              captureReleaseRecord('layup-eurostep', true);
              recordFrame('release', { contactEvent: contactEvt });
            } else {
              recordFrame('drive-or-shot', { contactEvent: contactEvt });
            }
          }
        } else {
          // 普通直线高跳指尖挑篮 / 底线反篮 / 暴力劈扣 / 篮下钉板封盖
          const gatherTicks = isDunk || isBlock ? 0 : ticksFromSec(0.13, 3);
          for (let k = 0; k < gatherTicks; k++) {
            const uG = (k + 1) / gatherTicks;
            resetTickActions();
            setDefaultOffDefTargets();
            actor.targetX = actorFinishSpot.x;
            actor.targetZ = actorFinishSpot.z;
            actor.maxSpeed = 8.8;
            actor.jumpY = 0;
            actor.facingYaw = Math.atan2(hoopX - actor.x, hoopZ - actor.z);
            actor.action = isReverseLayup ? 'layup-reverse' : 'layup-scoop';
            actor.actionPhase = uG * 0.22;
            actor.ikMode = 'both-ball';
            actor.ikBlend = 0.84;
            const contactEvt = stepPhysicsTick(actor, true, false, cues, curTimeSec, contactCooldownRef);
            const handPos = estimateRightHand(actor);
            setBallHoldFrame(actor, handPos.x, handPos.y - 0.12, handPos.z, 21.0, true);
            recordFrame('drive-or-shot', { contactEvent: contactEvt });
          }

          const leapTicks = isDunk ? ticksFromSec(0.62, 15) : ticksFromSec(0.54, 13);
          const releaseTickIdx = Math.floor(leapTicks * 0.4);
          const revEndX = clampX(hoopX + offSign * 0.14);
          const revEndZ = clampZ(-euroDir * 1.12);

          for (let k = 0; k < leapTicks; k++) {
            const uAir = (k + 1) / leapTicks;
            resetTickActions();
            setDefaultOffDefTargets();
            if (isReverseLayup) {
              // 反篮：沿篮筐下方穿过至另一侧再反身回挑擦板！
              actor.targetX = lerp(actorFinishSpot.x, revEndX, Math.min(1, uAir * 1.2));
              actor.targetZ = lerp(actorFinishSpot.z, revEndZ, Math.min(1, uAir * 1.2));
            } else {
              actor.targetX = actorFinishSpot.x;
              actor.targetZ = actorFinishSpot.z;
            }
            actor.maxSpeed = 8.8;
            const toHoopYaw = Math.atan2(hoopX - actor.x, hoopZ - actor.z);
            actor.facingYaw = isReverseLayup
              ? toHoopYaw + Math.sin(uAir * Math.PI) * 0.85 * euroDir
              : toHoopYaw;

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
              // 普通直线上篮明显高跳（0.86m 高举指尖挑篮），与低弧蛇形欧洲步清晰分化！
              const leapH = isBlock ? 0.68 : isReverseLayup ? 0.78 : 0.86;
              actor.jumpY = Math.sin(uAir * Math.PI * 0.88) * leapH;
              actName = isBlock
                ? 'layup-scoop'
                : rimDefNear && !isReverseLayup
                  ? 'rim-contact-finish'
                  : layupAction;
              actor.action = actName;
              actor.actionPhase = 0.22 + uAir * 0.78;
            }

            if (isBlock) {
              rimProtector.targetX = hoopX - offSign * 0.92;
              rimProtector.targetZ = actor.z * 0.42;
              rimProtector.maxSpeed = 9.2;
              applyDefenderShotContest(rimProtector, actor, {
                wantSwat: true,
                phase: uAir * 0.72,
                jumpY: Math.sin(uAir * Math.PI * 0.85) * 1.04,
                ikMode: 'right-ball',
                ikBlend: Math.min(0.92, uAir * 1.25),
              });
            } else {
              // 1打0 快攻扣篮/空篮终结时，远在 8m+ 外的回追防守人严禁原地起跳举臂封盖！仅实际处于有效封盖射程内的防守人执行扑防
              const rimContestDef =
                dist2(rimProtector.x, rimProtector.z, actor.x, actor.z) <
                dist2(primaryDef.x, primaryDef.z, actor.x, actor.z)
                  ? rimProtector
                  : primaryDef;
              applyDefenderShotContest(rimContestDef, actor, {
                wantSwat: true,
                phase: uAir * 0.48,
                jumpY: uAir > 0.25 ? Math.sin(((uAir - 0.25) / 0.75) * Math.PI) * 0.68 : 0,
              });
            }

            const contactEvt =
              stepPhysicsTick(actor, true, false, cues, curTimeSec, contactCooldownRef) ??
              (rimDefNear && !isDunk && !isBlock ? 'rim-contact' : undefined);

            const handPos = estimateRightHand(actor);
            if (isBlock) {
              setBallHoldFrame(actor, handPos.x, handPos.y, handPos.z, 21.0, true);
            } else if (isDunk) {
              const snapRim = uAir > 0.72 ? (uAir - 0.72) / 0.28 : 0;
              if (snapRim > 0) {
                moveBallSmooth(
                  lerp(handPos.x, hoopX, snapRim),
                  lerp(handPos.y, HOOP_Y, snapRim),
                  lerp(handPos.z, 0, snapRim),
                  21.0
                );
                ball.mode = 'shot';
              } else {
                setBallHoldFrame(actor, handPos.x, handPos.y, handPos.z, 21.0, true);
              }
            } else {
              if (uAir < 0.66) {
                setBallHoldFrame(actor, handPos.x, handPos.y, handPos.z, 21.0, true);
              } else {
                const uRoll = (uAir - 0.66) / 0.34;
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
        }

        tImpactSec = Math.round(curTimeSec * 1000) / 1000;
        const blkOrigin = { x: ball.x, y: Math.max(2.35, ball.y), z: ball.z };

        if (isBlock) {
          cues.push({
            timeSec: tImpactSec,
            text: resolveBlockCallout(rimProtector.profile, defShort),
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
            const rimBlkDist = dist2(rimProtector.x, rimProtector.z, actor.x, actor.z);
            rimProtector.jumpY = u < 0.25 && rimBlkDist <= BLOCK_SWAT_MAX_DIST ? (1 - u / 0.25) * 0.48 : 0;
            rimProtector.action =
              u < 0.18 && rimBlkDist <= BLOCK_SWAT_MAX_DIST
                ? 'block-swat'
                : rimBlkDist <= 3.5
                  ? 'block-land'
                  : 'run';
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
              setBallHoldFrame(rebounder, rHands.x, rHands.y, rHands.z, 18.0, false);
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
              setBallHoldFrame(rebounder, rHands.x, rHands.y, rHands.z, 18.0, false);
            }
            recordFrame('post', { contactEvent: contactEvt });
          }
        } else {
          // 篮下命中（暴扣 / 上篮）
          cues.push({
            timeSec: tImpactSec,
            text: resolveRimMakeCallout(
              actor.profile,
              isDunk,
              isAlleyOop,
              style,
              dunkAction,
              layupAction,
              actorShort
            ),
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
        // 中距离跳投被封盖 —— 动态校验扑防人距离（无人贴防不强行后仰），优先由贴身对位防守人扑防封盖！
        const preBlkContest = findNearestContestingDef(actor);
        if (shotAction === 'shoot-fadeaway' && preBlkContest.dist > 1.50) {
          shotAction = 'shoot-jumper';
          isFadeaway = false;
        } else if (shotAction === 'shoot-stepback' && preBlkContest.dist > 2.25) {
          shotAction = 'shoot-jumper';
          isStepback = false;
        }
        const midBlocker =
          preBlkContest.def && preBlkContest.dist <= 2.2
            ? preBlkContest.def
            : dist2(primaryDef.x, primaryDef.z, actor.x, actor.z) <=
                dist2(rimProtector.x, rimProtector.z, actor.x, actor.z) + 1.2
              ? primaryDef
              : rimProtector;
        const blkRelSpeed = clamp(
          (actor.profile.releaseSpeedMult || 1.0) * (actor.profile.fastRelease ? 1.08 : 1.0),
          0.78,
          1.42
        );
        const riseTicks = ticksFromSec(0.45 / blkRelSpeed, 10);
        const midBlkReleaseTick = Math.max(1, Math.floor(riseTicks * 0.85));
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

          midBlocker.targetX = clampX(actor.x + offSign * 0.78);
          midBlocker.targetZ = actor.z;
          midBlocker.maxSpeed = 9.0;
          applyDefenderShotContest(midBlocker, actor, {
            wantSwat: u > 0.3,
            wantLoad: true,
            phase: u,
            jumpY: u > 0.3 ? Math.sin(((u - 0.3) / 0.7) * Math.PI * 0.88) * 0.94 : 0,
            ikMode: 'right-ball',
            ikBlend: u > 0.3 ? 0.88 : 0.2,
          });

          const contactEvt = stepPhysicsTick(actor, true, true, cues, curTimeSec, contactCooldownRef);
          const fwdX = Math.sin(actor.facingYaw);
          const fwdZ = Math.cos(actor.facingYaw);
          const rightX = Math.cos(actor.facingYaw);
          const rightZ = -Math.sin(actor.facingYaw);
          const liftU = Math.max(0, (u - 0.24) / 0.76);
          const targetBallY =
            (1.18 + liftU * 1.0) * actor.profile.heightScale + actor.jumpY;
          setBallHoldFrame(
            actor,
            actor.x + fwdX * (0.34 - liftU * 0.14) + rightX * (0.08 + liftU * 0.04),
            targetBallY,
            actor.z + fwdZ * (0.34 - liftU * 0.14) + rightZ * (0.08 + liftU * 0.04),
            20.0,
            true
          );
          if (k === midBlkReleaseTick && releaseBox.val === null) {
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
          blockSlash: { ...blkOrigin, yaw: midBlocker.facingYaw },
        });
        const postTicks = ticksFromSec(0.7, 16);
        for (let k = 0; k < postTicks; k++) {
          const u = (k + 1) / postTicks;
          resetTickActions();
          setDefaultOffDefTargets();
          const midBlkDist = dist2(midBlocker.x, midBlocker.z, actor.x, actor.z);
          midBlocker.action =
            u < 0.22 && midBlkDist <= BLOCK_SWAT_MAX_DIST
              ? 'block-swat'
              : midBlkDist <= 3.5
                ? 'block-land'
                : 'run';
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
            setBallHoldFrame(rebounder, rHands.x, rHands.y, rHands.z, 18.0, false);
          }
          recordFrame('post', { contactEvent: contactEvt });
        }
      } else {
        // 跳投（三分 / 中距离 / 抛投 / 后撤步 / 翻身后仰 / 天勾）—— actor 已 100% 物理站稳合法清线区！
        // 真实 NBA 球商硬门禁：出手蓄力前实时基于 3D 防守人真实站位裁决后仰与后撤步！
        // 无人贴身扑防时严禁对着空气做 180° 翻身后仰或凭空后撤，立刻降级为标准平衡跳投（shoot-jumper）！
        const preShotContest = findNearestContestingDef(actor);
        if (shotAction === 'shoot-fadeaway' && preShotContest.dist > 1.50) {
          shotAction = 'shoot-jumper';
          isFadeaway = false;
        } else if (shotAction === 'shoot-stepback' && preShotContest.dist > 2.25) {
          shotAction = 'shoot-jumper';
          isStepback = false;
        }
        const contestDef = preShotContest.def ?? primaryDef;

        const rivalPool = offPool.includes(rebounder) ? defPool : offPool;
        const rivalBig =
          rivalPool.find((e) => e.posLabel === 'C' || e.posLabel === 'PF') ?? rivalPool[4];

        // 计算安全后撤步 / 翻身后仰 1.15m 空中后漂目标（三分向更外侧漂移；两分严守三分线内，必要时沿切线向底线后仰！）
        const hopAnchor = { x: actor.x, z: actor.z };
        let hopTargetX = actor.x;
        let hopTargetZ = actor.z;
        const isZoneLegal = (cx: number, cz: number): boolean => {
          if (!isThreeEvent) return isTwoPointInsideClear(cx, cz, offenseIsHome);
          if (!isThreePointToeClear(cx, cz, offenseIsHome)) return false;
          const dxFromHoop = offenseIsHome ? HOOP_X - cx : cx + HOOP_X;
          const needExtra = dxFromHoop <= 2.75 ? 0.39 : 0.49;
          return signedDistanceOutsideThreeLine(cx, cz, offenseIsHome) >= needExtra;
        };
        // 分段连续路径校验：避免三分底角↔弧顶非凸拐角处出现「起点/终点合法但中段轨迹擦过凹口」的踩线漂移！
        const isHopPathLegal = (tx: number, tz: number): boolean =>
          isZoneLegal(lerp(hopAnchor.x, tx, 0.25), lerp(hopAnchor.z, tz, 0.25)) &&
          isZoneLegal(lerp(hopAnchor.x, tx, 0.5), lerp(hopAnchor.z, tz, 0.5)) &&
          isZoneLegal(lerp(hopAnchor.x, tx, 0.75), lerp(hopAnchor.z, tz, 0.75)) &&
          isZoneLegal(tx, tz);

        if (isFadeaway) {
          const rx = actor.x - hoopX;
          const rz = actor.z - 0;
          const rLen = Math.max(0.01, Math.hypot(rx, rz));
          const ux = rx / rLen;
          const uz = rz / rLen;
          const tryDirs: Array<[number, number]> = [
            [ux, uz],
            [ux * 0.82 - uz * 0.57, uz * 0.82 + ux * 0.57],
            [ux * 0.82 + uz * 0.57, uz * 0.82 - ux * 0.57],
            [-offSign, 0],
          ];
          const tryDists = [0.78, 0.64, 0.50, 0.38];
          let foundFade = false;
          for (const d of tryDists) {
            if (foundFade) break;
            for (const [dx, dz] of tryDirs) {
              const cx = clampX(actor.x + dx * d);
              const cz = clampZ(actor.z + dz * d);
              if (isHopPathLegal(cx, cz)) {
                hopTargetX = cx;
                hopTargetZ = cz;
                foundFade = true;
                break;
              }
            }
          }
        } else if (isStepback) {
          const rx = actor.x - hoopX;
          const rz = actor.z;
          const rLen = Math.max(0.01, Math.hypot(rx, rz));
          const stepCands: Array<[number, number]> = [
            [clampX(actor.x - offSign * 0.68), actor.z],
            [clampX(actor.x + (rx / rLen) * 0.68), clampZ(actor.z + (rz / rLen) * 0.68)],
            [clampX(actor.x - offSign * 0.48), clampZ(actor.z + (actor.z >= 0 ? 0.16 : -0.16))],
          ];
          for (const [cx, cz] of stepCands) {
            if (isHopPathLegal(cx, cz)) {
              hopTargetX = cx;
              hopTargetZ = cz;
              break;
            }
          }
        }

        // 4a. 跳投前半程（由球星真实 releaseSpeedMult 与 fastRelease 驱动 24Hz 权威出手节奏！）：
        // - 翻身后仰（shoot-fadeaway）：专属 2 拍「背身顶防+晃肩假动作 → 180° 翻身转体+后漂腾空」
        // - 普通跳投/后撤步：库里极速一段式（8 帧 = 0.333s）vs 标准翼侧（11 帧 = 0.458s）vs 二段滞空（13–14 帧）！
        actor.vx = 0;
        actor.vz = 0;
        const { dipTicks, riseTicks, totalGatherTicks } = computeJumpShotGatherTicks(
          actor.profile.releaseSpeedMult,
          actor.profile.fastRelease,
          isFadeaway
        );
        const jumpPeak = isFadeaway
          ? Math.min(0.88, actor.profile.jumpHeightMeters * 1.18)
          : actor.profile.jumpHeightMeters;
        const pocketY = 1.14 * actor.profile.heightScale;
        const overheadSetY = Math.max(
          isFadeaway ? 2.30 : 2.18,
          (isFadeaway ? 2.18 : 2.08) * actor.profile.heightScale
        );
        const baseHoopYaw = Math.atan2(hoopX - actor.x, hoopZ - actor.z);
        const fadeTurnDir: -1 | 1 = actor.z >= 0 ? -1 : 1;
        // 留出 0.14 rad 偏置，确保从背身 180° 翻向篮筐沿同一肩侧顺畅旋转、永不触发 ±π 万向跳变！
        const fadeBackYaw = baseHoopYaw + fadeTurnDir * (Math.PI - 0.14);

        for (let k = 0; k < totalGatherTicks; k++) {
          const isDip = k < dipTicks;
          const uDip = isDip ? (k + 1) / dipTicks : 1;
          const uG = (k + 1) / totalGatherTicks;
          const uRise = isDip ? 0 : (k - dipTicks + 1) / riseTicks;
          resetTickActions();
          setDefaultOffDefTargets(undefined, 1.0, 1.0);

          if (isFadeaway) {
            // 翻身跳投：Beat 1 立足原地背身晃肩；Beat 2 爆发 180° 转体并向后漂移至 62% 后仰落点！
            actor.targetX = isDip ? hopAnchor.x : lerp(hopAnchor.x, hopTargetX, uRise * 0.62);
            actor.targetZ = isDip ? hopAnchor.z : lerp(hopAnchor.z, hopTargetZ, uRise * 0.62);
            actor.maxSpeed = 7.8;
            const liveHoopYaw = Math.atan2(hoopX - actor.x, hoopZ - actor.z);
            if (isDip) {
              const shimmyYaw = Math.sin(uDip * Math.PI * 1.6) * 0.34;
              actor.facingYaw = fadeBackYaw + shimmyYaw;
            } else {
              const uSpin = Math.min(1, uRise / 0.68);
              const sSpin = uSpin * uSpin * (3 - 2 * uSpin);
              actor.facingYaw = fadeBackYaw + wrapDeltaAngle(liveHoopYaw, fadeBackYaw) * sSpin;
            }
          } else {
            actor.targetX = lerp(hopAnchor.x, hopTargetX, uG);
            actor.targetZ = lerp(hopAnchor.z, hopTargetZ, uG);
            actor.maxSpeed = 6.5;
            actor.facingYaw = Math.atan2(hoopX - actor.x, hoopZ - actor.z);
          }

          actor.action = shotAction;
          // Phase 1 (Dip/Post-Seal): 0.00 -> 0.28；Phase 2 (180° Turn/Elevation + Set Point): 0.28 -> 0.60
          actor.actionPhase = isDip ? uDip * 0.28 : 0.28 + uRise * 0.32;
          actor.jumpY = isDip ? 0 : Math.sin(uRise * Math.PI * 0.5) * jumpPeak;
          // 蓄力与举球段双手锁定篮球（both-ball IK），接近离手前护球左手自然微松准备分离！
          actor.ikMode = 'both-ball';
          actor.ikBlend = isDip ? 0.90 : lerp(0.92, 0.68, uRise);

          const defShimmyOff = isFadeaway && isDip ? Math.sin(uDip * Math.PI * 1.6) * 0.24 : 0;
          const contestToHoopX = hoopX - actor.x;
          const contestToHoopZ = hoopZ - actor.z;
          const contestToHoopLen = Math.hypot(contestToHoopX, contestToHoopZ) || 1;
          const contestGap = isFadeaway ? 0.52 : 0.95;
          contestDef.targetX = clampX(actor.x + (contestToHoopX / contestToHoopLen) * contestGap);
          contestDef.targetZ = clampZ(
            actor.z + (contestToHoopZ / contestToHoopLen) * contestGap + defShimmyOff
          );
          contestDef.maxSpeed = isFadeaway ? 9.0 : 8.2;
          if (isDip && isFadeaway) {
            const dFade = dist2(contestDef.x, contestDef.z, actor.x, actor.z);
            contestDef.action = dFade <= BLOCK_LOAD_MAX_DIST ? 'post-defend' : 'run';
            contestDef.actionPhase = uDip;
          } else {
            applyDefenderShotContest(contestDef, actor, {
              wantSwat: !isDip,
              wantLoad: true,
              phase: isDip ? uDip : uRise * 0.52,
              jumpY:
                !isDip && uRise > 0.35
                  ? Math.sin(((uRise - 0.35) / 0.65) * Math.PI * 0.5) * 0.52
                  : 0,
            });
          }

          // 锁定横向/纵向防漂移（普通跳投原地锁定；翻身后仰仅在 Beat 2 起跳后允许向安全后仰点漂移！）
          const lockPos = isFadeaway ? isDip : !isStepback;
          const contactEvt = stepPhysicsTick(actor, true, lockPos, cues, curTimeSec, contactCooldownRef);
          const fwdX = Math.sin(actor.facingYaw);
          const fwdZ = Math.cos(actor.facingYaw);
          const rightX = Math.cos(actor.facingYaw);
          const rightZ = -Math.sin(actor.facingYaw);
          const smoothRise = uRise * uRise * (3 - 2 * uRise);
          const ballTargetY = isDip
            ? pocketY - Math.sin(uDip * Math.PI) * 0.12
            : lerp(pocketY, overheadSetY + actor.jumpY, smoothRise);
          const ballFwd = isDip ? 0.34 : lerp(0.34, isFadeaway ? 0.22 : 0.26, smoothRise);
          const ballLat = isDip ? 0.14 : lerp(0.14, 0.16, smoothRise);
          setBallHoldFrame(
            actor,
            actor.x + fwdX * ballFwd + rightX * ballLat,
            ballTargetY,
            actor.z + fwdZ * ballFwd + rightZ * ballLat,
            21.0,
            true
          );
          recordFrame('drive-or-shot', { contactEvent: contactEvt });
        }

        // 4b. 离手瞬间（Phase 3 Apex Release）—— 冻结 100% 不可跳过权威 releaseRecord，并按真实距筐距离计算抛物线飞行时间！
        captureReleaseRecord(shotAction, false);
        const relHand = estimateRightHand(actor, Math.max(2.26, overheadSetY + actor.jumpY));
        const shotDist = dist3(relHand.x, relHand.y, relHand.z, hoopX, HOOP_Y, 0);
        const flightTicks = clamp(Math.ceil(shotDist / 10.6 / SPATIAL_DT), ticksFromSec(0.56, 13), ticksFromSec(1.02, 24));
        const apexY = Math.min(
          7.8,
          (isFloater ? 5.25 : isFadeaway ? 4.78 : 4.22) + actor.profile.arcPeakBonus + shotDist * 0.21
        );
        const ctrlX = (relHand.x + hoopX) * 0.5;
        const ctrlZ = (relHand.z + 0) * 0.5;
        const actorOnFire = Boolean(ev.activeTakeovers?.some((tk) => tk.playerId === actor.playerId));

        for (let k = 0; k < flightTicks; k++) {
          const uF = (k + 1) / flightTicks;
          resetTickActions();
          setDefaultOffDefTargets(undefined, 1.0, 1.0);
          actor.targetX = hopTargetX;
          actor.targetZ = hopTargetZ;
          actor.maxSpeed = isFadeaway ? 6.8 : 5.5;
          actor.facingYaw = Math.atan2(hoopX - actor.x, hoopZ - actor.z);
          // Phase 4 鹅颈随挥定型（Follow-Through Hold）：持续覆盖 74%~86% 飞行时间
          const followThroughEnd = isFadeaway ? 0.74 : 0.86;
          if (uF < followThroughEnd) {
            const uLand = Math.min(1, uF / 0.58);
            actor.jumpY = uF < 0.58 ? Math.cos(uLand * Math.PI * 0.5) * jumpPeak : 0;
            actor.action = shotAction;
            actor.actionPhase = Math.min(1, 0.60 + (uF / followThroughEnd) * 0.40);
          } else {
            actor.action = 'idle';
          }

          const flightToHoopX = hoopX - actor.x;
          const flightToHoopZ = hoopZ - actor.z;
          const flightToHoopLen = Math.hypot(flightToHoopX, flightToHoopZ) || 1;
          contestDef.targetX = clampX(actor.x + (flightToHoopX / flightToHoopLen) * 0.85);
          contestDef.targetZ = clampZ(actor.z + (flightToHoopZ / flightToHoopLen) * 0.85);
          contestDef.maxSpeed = isFadeaway ? 8.8 : 8.0;
          if (uF < 0.5) {
            applyDefenderShotContest(contestDef, actor, {
              wantSwat: true,
              phase: 0.25 + uF * 0.45,
              jumpY: Math.sin((uF / 0.5) * Math.PI) * 0.6,
            });
          }

          // 若扑防人正处于后仰跳投贴防空中/落地窗口，绝不提前覆盖其目标跑去抢板，待落地后（uF >= 0.74）再顺势冲板！
          if (!(isFadeaway && uF < 0.74 && rebounder === contestDef)) {
            rebounder.targetX = reboundLandPos.x;
            rebounder.targetZ = reboundLandPos.z;
            rebounder.maxSpeed = 8.2;
            if (uF > 0.35) rebounder.action = 'rebound-boxout';
          }
          if (
            rivalBig &&
            rivalBig !== rebounder &&
            !(isFadeaway && uF < 0.74 && rivalBig === contestDef)
          ) {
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
          const releaseDist = releaseBox.val?.distToHoop ?? (ev.points === 3 ? 7.6 : 4.8);
          cues.push({
            timeSec: tImpactSec,
            text: resolveShotMakeCallout(actor.profile, ev.points, releaseDist, actorShort, {
              isStepback,
              isFadeaway,
              isFloater,
              isPostHook,
            }),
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
              setBallHoldFrame(rebounder, rHands.x, rHands.y, rHands.z, 18.0, false);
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

    // 统一时间精度排序 + 死球鸣哨横幅自动过期替补（绝不允许死球/裁判横幅残留至 drive-or-shot 或 release 投篮出手瞬间！）
    for (let ci = 0; ci < cues.length; ci++) {
      cues[ci].timeSec = Math.round(cues[ci].timeSec * 1000) / 1000;
    }
    cues.sort((a, b) => a.timeSec - b.timeSec);
    if (!isFreeThrow && !isInjury && cues.length > 0) {
      let lastDeadBallCueIdx = -1;
      for (let ci = 0; ci < cues.length; ci++) {
        if (DEAD_BALL_CALLOUT_CUE_RE.test(cues[ci].text)) {
          lastDeadBallCueIdx = ci;
        }
      }
      if (lastDeadBallCueIdx >= 0) {
        const lastDeadCue = cues[lastDeadBallCueIdx];
        let officiatingEndSec = lastDeadCue.timeSec;
        let firstLiveHalfCourtSec: number | null = null;
        let firstShotPrepSec: number | null = null;
        for (let fi = 0; fi < frames.length; fi++) {
          const fr = frames[fi];
          if (fr.phase === 'officiating' || fr.phase === 'inbound') {
            officiatingEndSec = fr.timeSec;
          }
          if (
            firstLiveHalfCourtSec === null &&
            fr.timeSec > lastDeadCue.timeSec &&
            (fr.phase === 'play' || fr.phase === 'drive-or-shot' || fr.phase === 'release')
          ) {
            firstLiveHalfCourtSec = fr.timeSec;
          }
          if (
            firstShotPrepSec === null &&
            fr.timeSec > lastDeadCue.timeSec &&
            (fr.phase === 'drive-or-shot' || fr.phase === 'release')
          ) {
            firstShotPrepSec = fr.timeSec;
          }
        }
        const liveCandidateSec = firstLiveHalfCourtSec ?? firstShotPrepSec;
        if (liveCandidateSec !== null) {
          let replaceSec = Math.min(liveCandidateSec, Math.round((officiatingEndSec + 1.8) * 1000) / 1000);
          if (firstShotPrepSec !== null) {
            replaceSec = Math.min(replaceSec, firstShotPrepSec);
          }
          replaceSec = Math.max(
            Math.round((lastDeadCue.timeSec + SPATIAL_DT) * 1000) / 1000,
            Math.round(replaceSec * 1000) / 1000
          );
          const existingLiveCue = cues.find(
            (c, idx) =>
              idx > lastDeadBallCueIdx &&
              !DEAD_BALL_CALLOUT_CUE_RE.test(c.text) &&
              c.timeSec <= replaceSec + 1e-6
          );
          const expirySec = existingLiveCue ? existingLiveCue.timeSec : replaceSec;
          for (let ci = 0; ci <= lastDeadBallCueIdx; ci++) {
            if (DEAD_BALL_CALLOUT_CUE_RE.test(cues[ci].text)) {
              cues[ci].endSec = expirySec;
              cues[ci].durationSec = Math.round(Math.max(0.1, expirySec - cues[ci].timeSec) * 1000) / 1000;
            }
          }
          if (!existingLiveCue) {
            const livePrefix = isFastBreak
              ? '⚡ 转换推进'
              : isSecondChance
                ? '🔥 二次进攻'
                : '🏀 阵地战术';
            cues.push({
              timeSec: replaceSec,
              text: `${livePrefix} · ${tacticalFlow.labelZh}`,
              tone: 'cyan',
            });
            cues.sort((a, b) => a.timeSec - b.timeSec);
          }
        }
      }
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

    const compiledPos: SpatialPossessionTimeline = {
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
      tacticalFlowId: tacticalFlow.flowId,
      tacticalFlowLabelZh: tacticalFlow.labelZh,
    };
    if (!options?.skipGrammarAudit) {
      compiledPos.grammarAudit = parsePossessionMotionGrammar(compiledPos);
    }
    possessions[evIdx] = compiledPos;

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

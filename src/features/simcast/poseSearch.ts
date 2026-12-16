import {
  CONTACT_BIT,
  computeStgBestEntryPhase,
  getMocapBindingsForAction,
  resolveSignatureShotClipId,
  type CompiledMocapClip,
} from './mocapClipRuntime';
import type { PlayerMotionPackage } from './motionPackages';
import {
  POSE_KEYS,
  stepCriticalSpring,
  type BasketballAction,
  type RigPose,
  type RigSpringState,
} from './proceduralAnimEngine';
import { MOCAP_CHANNEL_KEYS } from './rigPoseTypes';
import type { ArmIKMode } from './simcastSceneBuilders';

/**
 * 连续特征姿态搜索 + 动作专属惯性化过渡器（Continuous Pose Search & Action-Aware Inertialization）
 *
 * 零每帧 GC：
 * 1. 从“仅切动作瞬间按 slotIndex 挑切片”升级为按（速度、侧移、加速度、接触状态、当前 6 维姿态）
 *    持续评分匹配最优动捕切片与切入相位，并带切招滞回代价（SWITCH_COST_HYSTERESIS）杜绝抖动；
 * 2. 按动作类别（急停变向/对抗冲撞/封盖落地/投篮出手/常规跑动）定制上下肢分离过渡半衰期，
 *    并对角速度做平滑限幅，消除高速对抗、抢断启动与封盖落地边界的瞬时重心/手臂跳动。
 */

export interface PoseSearchState {
  currentAction: BasketballAction;
  prevAction: BasketballAction;
  selectedClipId: string | undefined;
  phaseOffset: number;
  timeSinceSearchSec: number;
  lastSpeed: number;
  lastVelLat: number;
  switchCount: number;
}

export function createPoseSearchState(): PoseSearchState {
  return {
    currentAction: 'idle',
    prevAction: 'idle',
    selectedClipId: undefined,
    phaseOffset: 0,
    timeSinceSearchSec: 0,
    lastSpeed: 0,
    lastVelLat: 0,
    switchCount: 0,
  };
}

export function resetPoseSearchState(state: PoseSearchState): void {
  state.currentAction = 'idle';
  state.prevAction = 'idle';
  state.selectedClipId = undefined;
  state.phaseOffset = 0;
  state.timeSinceSearchSec = 0;
  state.lastSpeed = 0;
  state.lastVelLat = 0;
  state.switchCount = 0;
}

export interface PoseSearchQuery {
  action: BasketballAction;
  curPose: RigPose;
  speed: number;
  velLocalFwd: number;
  velLocalLat: number;
  accelMag: number;
  ikMode: ArmIKMode;
  jumpY: number;
  motionPkg?: PlayerMotionPackage;
  slotIndex: number;
  dtSec: number;
  forcedClipId?: string;
}

export interface PoseSearchResult {
  clipId: string | undefined;
  phaseOffset: number;
  actionChanged: boolean;
  clipSwitched: boolean;
}

const SEARCH_INTERVAL_SEC = 0.15; // ~6.7Hz 连续姿态搜索，兼顾响应与稳定
const SWITCH_COST_HYSTERESIS = 0.18;

const POSE6_INDICES: readonly number[] = [
  MOCAP_CHANNEL_KEYS.indexOf('pelvisY'),
  MOCAP_CHANNEL_KEYS.indexOf('spinePitch'),
  MOCAP_CHANNEL_KEYS.indexOf('rShoulderX'),
  MOCAP_CHANNEL_KEYS.indexOf('rElbowX'),
  MOCAP_CHANNEL_KEYS.indexOf('lHipX'),
  MOCAP_CHANNEL_KEYS.indexOf('rHipX'),
];

const POSE6_WEIGHTS: readonly number[] = [2.2, 1.5, 1.2, 0.9, 1.1, 1.1];
const CHANNEL_COUNT = MOCAP_CHANNEL_KEYS.length;

function computePose6ErrorAtFrame(curPose: RigPose, clip: CompiledMocapClip, frameIdx: number): number {
  const safeIdx = Math.max(0, Math.min(clip.frameCount - 1, frameIdx));
  const base = safeIdx * CHANNEL_COUNT;
  const q = clip.poseQ1000;
  let err = 0;
  for (let i = 0; i < POSE6_INDICES.length; i++) {
    const chIdx = POSE6_INDICES[i];
    const key = MOCAP_CHANNEL_KEYS[chIdx];
    const diff = curPose[key] - q[base + chIdx] * 0.001;
    err += diff * diff * POSE6_WEIGHTS[i];
  }
  return Math.sqrt(err);
}

function isSignatureShotAction(action: BasketballAction): boolean {
  return (
    action === 'shoot-jumper' ||
    action === 'shoot-stepback' ||
    action === 'shoot-fadeaway'
  );
}

/**
 * 连续特征姿态搜索（零堆分配）：
 * - 动作切换瞬间立即搜索最优切片与切入相位
 * - 同动作持续期内按 6.7Hz 或速度/侧移突变时复评候选切片（带 0.18 滞回阈值防止来回抖动）
 * - 球星投篮优先锁定 `resolveSignatureShotClipId(motionPkg)` 专属切片
 */
export function evaluateContinuousPoseSearch(
  state: PoseSearchState,
  query: PoseSearchQuery,
  out: PoseSearchResult
): PoseSearchResult {
  const actionChanged = query.action !== state.currentAction;
  const dt = Math.max(0, Math.min(0.1, query.dtSec));
  state.timeSinceSearchSec += dt;

  const speedDelta = Math.abs(query.speed - state.lastSpeed);
  const latDelta = Math.abs(query.velLocalLat - state.lastVelLat);
  const shouldSearch =
    actionChanged ||
    !state.selectedClipId ||
    Boolean(query.forcedClipId && query.forcedClipId !== state.selectedClipId) ||
    state.timeSinceSearchSec >= SEARCH_INTERVAL_SEC ||
    speedDelta > 1.5 ||
    latDelta > 1.15;

  if (actionChanged) {
    state.prevAction = state.currentAction;
    state.currentAction = query.action;
  }

  let clipSwitched = false;

  if (shouldSearch) {
    state.timeSinceSearchSec = 0;
    state.lastSpeed = query.speed;
    state.lastVelLat = query.velLocalLat;

    // 1. 显式强指定切片（如左手运球镜像 sm_dribble_left_hand）
    if (query.forcedClipId) {
      if (state.selectedClipId !== query.forcedClipId) {
        state.selectedClipId = query.forcedClipId;
        clipSwitched = true;
      }
      state.phaseOffset = query.action.startsWith('dribble-') ? 0 : state.phaseOffset;
    } else if (isSignatureShotAction(query.action) && query.motionPkg) {
      // 2. 球星投篮包优先：按 shotBase / shotUpper 选择专属投篮切片，绝不随机轮播冲淡球星轮廓
      const sigClipId = resolveSignatureShotClipId(query.motionPkg);
      if (sigClipId && state.selectedClipId !== sigClipId) {
        state.selectedClipId = sigClipId;
        clipSwitched = true;
      }
      state.phaseOffset = 0;
    } else {
      // 3. 特征驱动连续搜索候选切片
      const candidates = getMocapBindingsForAction(query.action);
      if (candidates.length === 0) {
        state.selectedClipId = undefined;
        state.phaseOffset = 0;
      } else if (candidates.length === 1) {
        const only = candidates[0].clip;
        if (state.selectedClipId !== only.id) {
          state.selectedClipId = only.id;
          clipSwitched = true;
        }
        state.phaseOffset =
          actionChanged && !query.action.startsWith('dribble-')
            ? computeStgBestEntryPhase(query.curPose, only)
            : state.phaseOffset;
      } else {
        let bestClip: CompiledMocapClip = candidates[0].clip;
        let bestCost = Number.POSITIVE_INFINITY;
        let bestEntryPhase = 0;

        const isDribble = query.action.startsWith('dribble-');
        const isAirborne = query.jumpY > 0.08;

        for (let i = 0; i < candidates.length; i++) {
          const clip = candidates[i].clip;
          const entryPhase = isDribble ? 0 : computeStgBestEntryPhase(query.curPose, clip, 0.25);
          const entryFrame = Math.min(
            clip.frameCount - 1,
            Math.floor(entryPhase * Math.max(1, clip.frameCount - 1))
          );

          // (a) 速度匹配代价（消费编译期 stgSignature.avgSpeedMps）
          const clipAvgSpeed = clip.stgSignature?.avgSpeedMps ?? 2.5;
          let cost = Math.abs(query.speed - clipAvgSpeed) * 0.22;

          // (b) 姿态连续性代价
          cost += computePose6ErrorAtFrame(query.curPose, clip, entryFrame) * 0.45;

          // (c) 侧移方向 / 爆发加速度方向特征奖励
          if (query.velLocalLat < -0.55 && clip.id.includes('left')) cost -= 0.24;
          if (query.velLocalLat > 0.55 && clip.id.includes('right')) cost -= 0.24;
          if (
            query.accelMag > 3.0 &&
            (clip.id.includes('burst') || clip.id.includes('cut') || clip.id.includes('jab'))
          ) {
            cost -= 0.18;
          }
          if (query.speed < 1.2 && clip.id.includes('ready')) {
            cost -= 0.12;
          }

          // (d) 接触状态一致性（空中/接地/双手持球）
          const cMask = clip.contactMask[entryFrame] ?? 0;
          const hasFootContact = (cMask & (CONTACT_BIT.L_FOOT_FLOOR | CONTACT_BIT.R_FOOT_FLOOR)) !== 0;
          const hasBothHands =
            (cMask & CONTACT_BIT.L_HAND_BALL) !== 0 && (cMask & CONTACT_BIT.R_HAND_BALL) !== 0;
          if (isAirborne && !hasFootContact) cost -= 0.10;
          if (!isAirborne && hasFootContact) cost -= 0.08;
          if (query.ikMode === 'both-ball' && hasBothHands) cost -= 0.12;

          // (e) 微小槽位扰动仅用于完全打平的打破对称，避免 10 人同步机械感
          cost += ((query.slotIndex + i) % candidates.length) * 0.015;

          // (f) 切招滞回代价：同动作下非当前切片须显著更优才切换，彻底消除频繁闪切
          if (!actionChanged && state.selectedClipId && clip.id !== state.selectedClipId) {
            cost += SWITCH_COST_HYSTERESIS;
          }

          if (cost < bestCost) {
            bestCost = cost;
            bestClip = clip;
            bestEntryPhase = entryPhase;
          }
        }

        if (state.selectedClipId !== bestClip.id) {
          state.selectedClipId = bestClip.id;
          clipSwitched = true;
          state.switchCount += 1;
          state.phaseOffset = isDribble ? 0 : bestEntryPhase;
        } else if (actionChanged) {
          state.phaseOffset = isDribble ? 0 : bestEntryPhase;
        }
      }
    }
  }

  out.clipId = state.selectedClipId;
  out.phaseOffset = state.phaseOffset;
  out.actionChanged = actionChanged;
  out.clipSwitched = clipSwitched;
  return out;
}

// ===================== 动作专属过渡窗口与角速度防抖保护 =====================

export interface ActionTransitionConfig {
  /** 上肢过渡半衰期 (sec) */
  upperHalfLife: number;
  /** 下肢与骨盆过渡半衰期 (sec) */
  lowerHalfLife: number;
  /** 关节最大角速度限幅 (rad/s)，消除对抗/落地/急停切换瞬间的尖峰加加速度 */
  maxAngularVel: number;
  /** 骨盆平移最大线速度限幅 (m/s) */
  maxLinearVel: number;
}

function isLandingOrContactAction(action: BasketballAction): boolean {
  return (
    action === 'block-land' ||
    action === 'stumble' ||
    action === 'contact-screen-hit' ||
    action === 'contact-bump-def' ||
    action === 'contact-bump-off' ||
    action === 'post-backdown' ||
    action === 'post-defend'
  );
}

function isExplosiveAction(action: BasketballAction): boolean {
  return (
    action === 'dribble-crossover' ||
    action === 'dribble-between-legs' ||
    action === 'dribble-behind-back' ||
    action === 'dribble-stepback-escape' ||
    action === 'dribble-spin' ||
    action === 'block-swat' ||
    action === 'rebound-snatch' ||
    action.startsWith('dunk-') ||
    action.startsWith('layup-')
  );
}

/**
 * 按动作转换类型定制上下肢分离的惯性化过渡窗口：
 * - 落地与身体对抗缓冲：更柔和的半衰期（0.056–0.064s），吸收冲击不弹跳
 * - 急停变向/封盖/抢板启动：敏捷上肢响应（0.032s）+ 稳健下肢（0.044s）
 * - 投篮出手：干脆上肢轮廓（0.036s）+ 稳定下盘（0.048s）
 */
export function resolveActionTransitionConfig(
  prevAction: BasketballAction,
  nextAction: BasketballAction,
  effScale: number,
  out: ActionTransitionConfig
): ActionTransitionConfig {
  const timeDiv = Math.sqrt(Math.max(1, effScale));

  let upperBase = 0.044;
  let lowerBase = 0.048;
  let maxAngVel = 14.5;
  let maxLinVel = 2.8;

  if (isLandingOrContactAction(nextAction) || (prevAction === 'block-swat' && nextAction === 'idle')) {
    upperBase = 0.056;
    lowerBase = 0.064;
    maxAngVel = 13.0;
    maxLinVel = 2.4;
  } else if (nextAction.startsWith('shoot-')) {
    upperBase = 0.036;
    lowerBase = 0.048;
    maxAngVel = 15.0;
    maxLinVel = 2.6;
  } else if (isExplosiveAction(nextAction)) {
    upperBase = 0.032;
    lowerBase = 0.044;
    maxAngVel = 16.5;
    maxLinVel = 3.2;
  }

  out.upperHalfLife = Math.max(0.018, upperBase / timeDiv);
  out.lowerHalfLife = Math.max(0.020, lowerBase / timeDiv);
  out.maxAngularVel = maxAngVel * Math.min(2.0, timeDiv);
  out.maxLinearVel = maxLinVel * Math.min(2.0, timeDiv);
  return out;
}

const LOWER_CHANNEL_SET: ReadonlySet<keyof RigPose> = new Set<keyof RigPose>([
  'pelvisX',
  'pelvisY',
  'pelvisPitch',
  'pelvisRoll',
  'pelvisYaw',
  'lHipX',
  'lHipY',
  'lHipZ',
  'lKneeX',
  'lAnkleX',
  'lAnkleZ',
  'lToeX',
  'rHipX',
  'rHipY',
  'rHipZ',
  'rKneeX',
  'rAnkleX',
  'rAnkleZ',
  'rToeX',
]);

/**
 * 上下肢分离惯性化弹簧步进 + 关节角速度平滑限幅（零每帧 GC）：
 * 在动作突变瞬间（如对抗撞墙、抢断急起、封盖落地），限制单通道速度尖峰，
 * 避免传统“直接切 targetPose”造成的手臂或重心 1 帧突跳。
 */
export function stepRigSpringsWithTransition(
  state: RigSpringState,
  target: RigPose,
  out: RigPose,
  config: ActionTransitionConfig,
  dt: number
): void {
  const safeDt = Math.max(0, Math.min(0.08, dt));
  const maxAng = config.maxAngularVel;
  const maxLin = config.maxLinearVel;

  for (let i = 0; i < POSE_KEYS.length; i++) {
    const k = POSE_KEYS[i];
    const ch = state[k];
    const isLower = LOWER_CHANNEL_SET.has(k);
    const hl = isLower ? config.lowerHalfLife : config.upperHalfLife;
    const prevX = ch.x;

    stepCriticalSpring(ch, target[k], hl, safeDt);

    // 360° 陀螺转身 pelvisYaw 不限角速度，保证流畅整圈旋转；其余关节做柔和速度限幅抑制 Jerk 尖峰
    const isFullSpin = k === 'pelvisYaw' && Math.abs(target.pelvisYaw) > 1.55;
    if (!isFullSpin && safeDt > 1e-4) {
      const isLinear = k === 'pelvisX' || k === 'pelvisY';
      const maxV = isLinear ? maxLin : maxAng;
      if (ch.v > maxV) ch.v = maxV;
      else if (ch.v < -maxV) ch.v = -maxV;

      const maxStep = maxV * safeDt;
      const dx = ch.x - prevX;
      if (dx > maxStep) ch.x = prevX + maxStep;
      else if (dx < -maxStep) ch.x = prevX - maxStep;
    }

    out[k] = ch.x;
  }
}

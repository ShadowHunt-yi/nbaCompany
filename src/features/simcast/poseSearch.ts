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
 * 全身 16 通道 + 角速度 + 轨迹 + 跨动作邻域 Motion Matching 与动作专属过渡器（零每帧 GC）
 *
 * 相比初版 6 通道 / 6.7Hz / 仅当前动作内选切片，本模块升级为：
 * 1. 16 维全身特征向量（骨盆/脊柱/双肩/双肘/手腕/双髋/双膝）+ 6 维核心关节角速度匹配；
 * 2. 根节点速度/侧移/加速度与双帧接触轨迹前瞻（entryFrame + lookaheadFrame）；
 * 3. 允许跨兼容动作邻域（如 dribble-* 族、run/defense-slide/idle 移动族、layup 终结族）桥接过渡切片，
 *    通过 CROSS_ACTION_COST 与 SWITCH_COST_HYSTERESIS 兼顾丝滑衔接与防抖稳定；
 * 4. 15Hz 连续检索频率，零堆分配。
 */

export interface PoseSearchState {
  currentAction: BasketballAction;
  prevAction: BasketballAction;
  selectedClipId: string | undefined;
  selectedFromCrossAction: boolean;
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
    selectedFromCrossAction: false,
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
  state.selectedFromCrossAction = false;
  state.phaseOffset = 0;
  state.timeSinceSearchSec = 0;
  state.lastSpeed = 0;
  state.lastVelLat = 0;
  state.switchCount = 0;
}

export interface PoseSearchQuery {
  action: BasketballAction;
  curPose: RigPose;
  /** 可选实时弹簧状态，用于读取全身关节角速度进行 Motion Matching 速度连续性评分 */
  springState?: RigSpringState;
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
  matchedCrossAction: boolean;
}

const SEARCH_INTERVAL_SEC = 0.066; // ~15Hz 连续全身 Motion Matching
const SWITCH_COST_HYSTERESIS = 0.18;
const CROSS_ACTION_TRANSITION_COST = 0.24;

/** 16 维全身姿态特征索引（覆盖骨盆、脊柱、双肩、双肘、投篮手腕、双髋、双膝） */
export const FULL_BODY_MATCH_KEYS: ReadonlyArray<keyof RigPose> = [
  'pelvisY',
  'pelvisPitch',
  'pelvisRoll',
  'spinePitch',
  'spineYaw',
  'lShoulderX',
  'lShoulderZ',
  'rShoulderX',
  'rShoulderZ',
  'lElbowX',
  'rElbowX',
  'rWristX',
  'lHipX',
  'rHipX',
  'lKneeX',
  'rKneeX',
];

const FULL_BODY_INDICES: readonly number[] = FULL_BODY_MATCH_KEYS.map((k) =>
  MOCAP_CHANNEL_KEYS.indexOf(k)
);

const FULL_BODY_WEIGHTS: readonly number[] = [
  2.2, 1.2, 0.9, 1.5, 0.9, // pelvis & spine
  1.1, 0.8, 1.3, 0.9, // shoulders
  0.85, 0.95, 0.75, // elbows & shooting wrist
  1.15, 1.15, 1.0, 1.0, // hips & knees
];

/** 6 维核心关节角速度特征索引（与 springState[k].v 对比，降低切招加速度突跳） */
const ANGVEL_MATCH_KEYS: ReadonlyArray<keyof RigPose> = [
  'spinePitch',
  'lShoulderX',
  'rShoulderX',
  'rElbowX',
  'lHipX',
  'rHipX',
];

const ANGVEL_INDICES: readonly number[] = ANGVEL_MATCH_KEYS.map((k) =>
  MOCAP_CHANNEL_KEYS.indexOf(k)
);

const CHANNEL_COUNT = MOCAP_CHANNEL_KEYS.length;

/** 允许跨动作平滑桥接的兼容邻域表（仅限生物力学相容的动作族，绝不把投篮误匹配成运球！） */
const CROSS_ACTION_NEIGHBORS: Partial<Record<BasketballAction, readonly BasketballAction[]>> = {
  run: ['defense-slide', 'idle'],
  'defense-slide': ['run', 'idle'],
  'dribble-run': ['dribble-sizeup', 'dribble-crossover', 'dribble-in-and-out'],
  'dribble-sizeup': ['dribble-run', 'dribble-crossover'],
  'dribble-crossover': ['dribble-between-legs', 'dribble-in-and-out', 'dribble-run'],
  'dribble-between-legs': ['dribble-crossover', 'dribble-behind-back'],
  'dribble-behind-back': ['dribble-between-legs', 'dribble-crossover'],
  'dribble-hesi': ['dribble-run', 'dribble-sizeup'],
  'dribble-stepback-escape': ['dribble-crossover', 'dribble-run'],
  'dribble-in-and-out': ['dribble-crossover', 'dribble-run'],
  'layup-scoop': ['layup-reverse', 'rim-contact-finish'],
  'layup-reverse': ['layup-scoop'],
  'contact-bump-def': ['contact-screen-hit', 'defense-slide'],
};

function computeFullBody16ErrorAtFrame(
  curPose: RigPose,
  clip: CompiledMocapClip,
  frameIdx: number
): number {
  const safeIdx = Math.max(0, Math.min(clip.frameCount - 1, frameIdx));
  const base = safeIdx * CHANNEL_COUNT;
  const q = clip.poseQ1000;
  let err = 0;
  for (let i = 0; i < FULL_BODY_INDICES.length; i++) {
    const chIdx = FULL_BODY_INDICES[i];
    const key = FULL_BODY_MATCH_KEYS[i];
    const diff = curPose[key] - q[base + chIdx] * 0.001;
    err += diff * diff * FULL_BODY_WEIGHTS[i];
  }
  return Math.sqrt(err / FULL_BODY_INDICES.length);
}

function computeAngVelErrorAtFrame(
  springState: RigSpringState | undefined,
  clip: CompiledMocapClip,
  frameIdx: number
): number {
  if (!springState || clip.frameCount < 2) return 0;
  const fPrev = Math.max(0, frameIdx - 1);
  const fNext = Math.min(clip.frameCount - 1, frameIdx + 1);
  const spanFrames = Math.max(1, fNext - fPrev);
  const invDt = clip.fps / spanFrames;
  const q = clip.poseQ1000;
  const basePrev = fPrev * CHANNEL_COUNT;
  const baseNext = fNext * CHANNEL_COUNT;

  let errSq = 0;
  for (let i = 0; i < ANGVEL_INDICES.length; i++) {
    const chIdx = ANGVEL_INDICES[i];
    const key = ANGVEL_MATCH_KEYS[i];
    const clipVel = (q[baseNext + chIdx] - q[basePrev + chIdx]) * 0.001 * invDt;
    const curVel = springState[key].v;
    const diff = curVel - clipVel;
    errSq += diff * diff;
  }
  // 归一化角速度误差（典型角速度量级 ~3–8 rad/s）
  return Math.sqrt(errSq / ANGVEL_INDICES.length) * 0.08;
}

function isSignatureShotAction(action: BasketballAction): boolean {
  return (
    action === 'shoot-jumper' ||
    action === 'shoot-stepback' ||
    action === 'shoot-fadeaway'
  );
}

// 零 GC 候选去重缓冲
const scratchSeenClipIds = new Set<string>();

/**
 * 15Hz 连续全身 Motion Matching（16 通道姿态 + 6 通道角速度 + 轨迹/接触前瞻 + 跨动作桥接，零堆分配）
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
    speedDelta > 1.2 ||
    latDelta > 0.95;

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
        state.selectedFromCrossAction = false;
        clipSwitched = true;
      }
      state.phaseOffset = query.action.startsWith('dribble-') ? 0 : state.phaseOffset;
    } else if (isSignatureShotAction(query.action) && query.motionPkg) {
      // 2. 球星投篮包优先：按 shotBase / shotUpper 锁定专属投篮切片，保护库里/杜兰特/伯德辨识度
      const sigClipId = resolveSignatureShotClipId(query.motionPkg);
      if (sigClipId && state.selectedClipId !== sigClipId) {
        state.selectedClipId = sigClipId;
        state.selectedFromCrossAction = false;
        clipSwitched = true;
      }
      state.phaseOffset = 0;
    } else {
      // 3. 16 维全身姿态 + 角速度 + 轨迹 + 跨动作邻域连续评分
      const primaryCandidates = getMocapBindingsForAction(query.action);
      const neighborActions = CROSS_ACTION_NEIGHBORS[query.action];

      if (primaryCandidates.length === 0) {
        state.selectedClipId = undefined;
        state.selectedFromCrossAction = false;
        state.phaseOffset = 0;
      } else {
        let bestClip: CompiledMocapClip = primaryCandidates[0].clip;
        let bestCost = Number.POSITIVE_INFINITY;
        let bestEntryPhase = 0;
        let bestIsCross = false;

        const isDribble = query.action.startsWith('dribble-');
        const isAirborne = query.jumpY > 0.08;
        scratchSeenClipIds.clear();

        const evaluateCandidate = (clip: CompiledMocapClip, idxHint: number, isCross: boolean) => {
          if (scratchSeenClipIds.has(clip.id)) return;
          scratchSeenClipIds.add(clip.id);

          const entryPhase = isDribble ? 0 : computeStgBestEntryPhase(query.curPose, clip, 0.30);
          const entryFrame = Math.min(
            clip.frameCount - 1,
            Math.floor(entryPhase * Math.max(1, clip.frameCount - 1))
          );
          const lookaheadFrame = Math.min(clip.frameCount - 1, entryFrame + 3);

          // (a) 根节点速度轨迹匹配代价
          const clipAvgSpeed = clip.stgSignature?.avgSpeedMps ?? 2.5;
          let cost = Math.abs(query.speed - clipAvgSpeed) * 0.22;

          // (b) 16 维全身姿态连续性代价
          cost += computeFullBody16ErrorAtFrame(query.curPose, clip, entryFrame) * 0.62;

          // (c) 6 维核心关节角速度连续性代价（防止反向角动量突跳）
          cost += computeAngVelErrorAtFrame(query.springState, clip, entryFrame);

          // (d) 侧移方向 / 爆发加速度方向特征奖励
          if (query.velLocalLat < -0.55 && clip.id.includes('left')) cost -= 0.24;
          if (query.velLocalLat > 0.55 && clip.id.includes('right')) cost -= 0.24;
          if (
            query.accelMag > 2.8 &&
            (clip.id.includes('burst') || clip.id.includes('cut') || clip.id.includes('jab'))
          ) {
            cost -= 0.18;
          }
          if (query.speed < 1.2 && clip.id.includes('ready')) {
            cost -= 0.14;
          }

          // (e) 双帧接触轨迹前瞻（当前帧 + 3 帧后 ~100ms 触地/双手接触一致性）
          const cMask0 = clip.contactMask[entryFrame] ?? 0;
          const cMask1 = clip.contactMask[lookaheadFrame] ?? cMask0;
          const footNow = (cMask0 & (CONTACT_BIT.L_FOOT_FLOOR | CONTACT_BIT.R_FOOT_FLOOR)) !== 0;
          const footSoon = (cMask1 & (CONTACT_BIT.L_FOOT_FLOOR | CONTACT_BIT.R_FOOT_FLOOR)) !== 0;
          const bothHands =
            (cMask0 & CONTACT_BIT.L_HAND_BALL) !== 0 && (cMask0 & CONTACT_BIT.R_HAND_BALL) !== 0;
          if (isAirborne && !footNow && !footSoon) cost -= 0.12;
          if (!isAirborne && footNow && footSoon) cost -= 0.10;
          if (query.ikMode === 'both-ball' && bothHands) cost -= 0.12;

          // (f) 跨动作邻域过渡代价：仅在全身运动学显著更顺时桥接
          if (isCross) {
            cost += CROSS_ACTION_TRANSITION_COST;
          }

          // (g) 微小槽位打破对称
          cost += ((query.slotIndex + idxHint) % 5) * 0.01;

          // (h) 切招滞回代价：防止噪声帧来回闪切
          if (!actionChanged && state.selectedClipId && clip.id !== state.selectedClipId) {
            cost += SWITCH_COST_HYSTERESIS;
          }

          if (cost < bestCost) {
            bestCost = cost;
            bestClip = clip;
            bestEntryPhase = entryPhase;
            bestIsCross = isCross;
          }
        };

        for (let i = 0; i < primaryCandidates.length; i++) {
          evaluateCandidate(primaryCandidates[i].clip, i, false);
        }

        if (neighborActions) {
          for (let n = 0; n < neighborActions.length; n++) {
            const nList = getMocapBindingsForAction(neighborActions[n]);
            for (let j = 0; j < nList.length; j++) {
              evaluateCandidate(nList[j].clip, primaryCandidates.length + j, true);
            }
          }
        }

        if (state.selectedClipId !== bestClip.id) {
          state.selectedClipId = bestClip.id;
          state.selectedFromCrossAction = bestIsCross;
          clipSwitched = true;
          state.switchCount += 1;
          state.phaseOffset = isDribble ? 0 : bestEntryPhase;
        } else if (actionChanged) {
          state.selectedFromCrossAction = bestIsCross;
          state.phaseOffset = isDribble ? 0 : bestEntryPhase;
        }
      }
    }
  }

  out.clipId = state.selectedClipId;
  out.phaseOffset = state.phaseOffset;
  out.actionChanged = actionChanged;
  out.clipSwitched = clipSwitched;
  out.matchedCrossAction = state.selectedFromCrossAction;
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
 * 上下肢分离惯性化弹簧步进 + 关节角速度平滑限幅（零每帧 GC）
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

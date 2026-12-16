import {
  MOCAP_CHANNEL_KEYS,
  POSE_ANATOMY_LIMITS,
  auditPoseAnatomyBounds,
  createZeroPose,
  type BasketballAction,
  type PoseAnatomyViolation,
  type RigPose,
} from './rigPoseTypes';
import type { PlayerMotionPackage } from './motionPackages';

export { POSE_ANATOMY_LIMITS, auditPoseAnatomyBounds, type PoseAnatomyViolation };

/**
 * 统一动捕原语运行时（Compiled MoCap Runtime + Contact Graph + STG Entry Selector）
 *
 * 零 Three.js 依赖，支持双源离线编译产物（零首屏增重，仅进入 3D SimCast 时异步懒加载）：
 * 1. `public/assets/mocap/rokoko_clips.json`（精选 Rokoko FBX 通用运动/对抗/长传/庆祝）
 * 2. `public/assets/mocap/ballplay_clips.json`（SkillMimic BallPlay-M 光学动捕人球同步库）
 *
 * 性能铁律：渲染热循环零堆分配（所有采样写入复用缓冲对象 `out`，绑定查找 O(1) 缓存）。
 */

export type MocapSourceTag = 'skillmimic-ballplay-m' | 'rokoko-fbx';

export type MocapBodyMask =
  | 'full'
  | 'upper-only'
  | 'lower-only'
  | 'additive-upper'
  | 'residual-signature';

/** 6 边接触图位掩码（融合 SkillMimic Contact Graph 与 Foot-Lock 锁地信号） */
export const CONTACT_BIT = {
  L_HAND_BALL: 1 << 0,
  R_HAND_BALL: 1 << 1,
  BALL_FLOOR: 1 << 2,
  L_FOOT_FLOOR: 1 << 3,
  R_FOOT_FLOOR: 1 << 4,
  BALL_RIM: 1 << 5,
} as const;

export interface CompiledMocapClipEvents {
  readonly ballBounceT?: readonly number[];
  readonly releaseT?: number;
  readonly gatherT?: number;
  readonly peakJumpT?: number;
}

export interface CompiledMocapStgSignature {
  /** 6 维核心姿态摘要：[pelvisY, spinePitch, rShoulderX, rElbowX, lHipX, rHipX] */
  readonly startPose6: readonly [number, number, number, number, number, number];
  readonly endPose6: readonly [number, number, number, number, number, number];
  readonly avgSpeedMps: number;
}

export interface CompiledMocapClip {
  readonly id: string;
  readonly source: MocapSourceTag;
  readonly actionTag: string;
  readonly fps: 30;
  readonly frameCount: number;
  readonly loop: boolean;
  readonly defaultMask: MocapBodyMask;
  /** 36 通道 RigPose 定点数组（长度 = frameCount * 36，存储 Math.round(val * 1000)） */
  readonly poseQ1000: readonly number[];
  /** 可选篮球相对骨盆 3D 偏移（兼容旧版，v2 编译器默认省略减重） */
  readonly ballLocalMm?: readonly number[];
  /** 每帧 6-bit 接触图位掩码（长度 = frameCount） */
  readonly contactMask: readonly number[];
  readonly events: CompiledMocapClipEvents;
  readonly stgSignature: CompiledMocapStgSignature;
}

export interface CompiledMocapLibrary {
  readonly schemaVersion: 1;
  readonly generatedAt: string;
  readonly source: MocapSourceTag;
  readonly channels: readonly string[];
  readonly clips: Record<string, CompiledMocapClip>;
}

export interface MocapSampleMeta {
  matched: boolean;
  clipId: string;
  source: MocapSourceTag | null;
  mask: MocapBodyMask;
  contactMask: number;
  /** Frame-0 中性姿态偏移（供 additive-upper 仅叠加周期律动，不双重下蹲/双重前倾） */
  neutralPelvisY: number;
  neutralSpinePitch: number;
  hasBallLocal: boolean;
  ballLocalX: number;
  ballLocalY: number;
  ballLocalZ: number;
}

const CHANNEL_COUNT = MOCAP_CHANNEL_KEYS.length; // 36（与离线编译 JSON poseQ1000 严格一致）
const PELVIS_Y_IDX = MOCAP_CHANNEL_KEYS.indexOf('pelvisY');
const SPINE_PITCH_IDX = MOCAP_CHANNEL_KEYS.indexOf('spinePitch');

const clamp = (v: number, lo: number, hi: number): number =>
  v < lo ? lo : v > hi ? hi : v;

const UPPER_BODY_KEYS: ReadonlyArray<keyof RigPose> = [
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
];

const LOWER_BODY_KEYS: ReadonlyArray<keyof RigPose> = [
  'pelvisX',
  'pelvisY',
  'pelvisPitch',
  'pelvisRoll',
  'pelvisYaw',
  'lHipX',
  'lHipZ',
  'lKneeX',
  'lAnkleX',
  'rHipX',
  'rHipZ',
  'rKneeX',
  'rAnkleX',
];

const ADDITIVE_UPPER_CLAMP_KEYS: ReadonlyArray<keyof RigPose> = [
  'spinePitch',
  'spineYaw',
  'spineRoll',
  'chestYaw',
  'chestRoll',
  'lClavicleZ',
  'rClavicleZ',
  'pelvisY',
];

export type ActionMocapProvenance =
  | 'native-mocap'
  | 'procedural-plus-residual'
  | 'procedural-only';

export type MocapRuntimeStatus = 'loading' | 'ready' | 'procedural-fallback';

/** 动作 → 动捕切片优先级路由表（唯一权威来源：运行时与语法树共享） */
interface ActionMocapBinding {
  readonly clipIds: readonly string[];
  readonly blendWeight: number;
  readonly maskOverride?: MocapBodyMask;
  /** 诚实标明动捕来源：native-mocap（原生光学采集）vs procedural-plus-residual（程序化主轮廓+借用近似切片残差） */
  readonly provenance?: 'native-mocap' | 'procedural-plus-residual';
}

const ACTION_MOCAP_BINDINGS: Partial<Record<BasketballAction, ActionMocapBinding>> = {
  // === SkillMimic BallPlay-M 核心篮球人球同步动捕（20 条真实光学动捕切片） ===
  'dribble-run': {
    clipIds: ['sm_dribble_forward', 'sm_dribble_run2', 'sm_dribble_right'],
    blendWeight: 0.72,
    maskOverride: 'upper-only',
  },
  'dribble-sizeup': {
    clipIds: ['sm_dribble_run2', 'sm_dribble_forward', 'sm_dribble_left', 'rk_step_jab'],
    blendWeight: 0.7,
    maskOverride: 'upper-only',
  },
  'dribble-crossover': {
    clipIds: ['sm_dribble_crossover', 'sm_dribble_left', 'sm_dribble_right'],
    blendWeight: 0.76,
    maskOverride: 'upper-only',
  },
  'dribble-between-legs': {
    clipIds: ['sm_dribble_between_legs_1', 'sm_dribble_between_legs_2'],
    blendWeight: 0.78,
    maskOverride: 'upper-only',
  },
  'dribble-behind-back': {
    clipIds: ['sm_dribble_behind_back', 'sm_dribble_right'],
    blendWeight: 0.78,
    maskOverride: 'upper-only',
  },
  'dribble-hesi': {
    clipIds: ['sm_dribble_run2', 'sm_dribble_forward'],
    blendWeight: 0.66,
    maskOverride: 'upper-only',
  },
  'dribble-spin': {
    clipIds: ['sm_dribble_turn', 'rk_turn_pivot'],
    blendWeight: 0.74,
    maskOverride: 'upper-only',
  },
  'dribble-stepback-escape': {
    clipIds: ['sm_dribble_left', 'sm_dribble_crossover', 'rk_lateral_cut'],
    blendWeight: 0.64,
    maskOverride: 'upper-only',
  },
  'dribble-in-and-out': {
    clipIds: ['sm_dribble_right', 'sm_dribble_crossover'],
    blendWeight: 0.68,
    maskOverride: 'upper-only',
  },
  'shoot-jumper': {
    // 球星签名投篮包优先：保留 shotBase/shotUpper 主姿态，以 residual-signature 残差叠加共享动捕有机律动，杜绝压平库里/杜兰特差异！
    clipIds: ['sm_jump_shot', 'sm_jump_shot_high', 'sm_set_shot'],
    blendWeight: 0.56,
    maskOverride: 'residual-signature',
  },
  'shoot-stepback': {
    clipIds: ['sm_jump_shot_high', 'sm_jump_shot'],
    blendWeight: 0.34,
    maskOverride: 'additive-upper',
  },
  'shoot-fadeaway': {
    // 保留 180° 翻身背打与 43° 夸张后仰剪影，仅叠加 18% 轻量上肢动捕微律动，杜绝直立跳投切片把后仰拉直！
    clipIds: ['sm_jump_shot_high', 'sm_jump_shot'],
    blendWeight: 0.18,
    maskOverride: 'additive-upper',
  },
  'shoot-floater': {
    clipIds: ['sm_layup_right', 'sm_jump_shot'],
    blendWeight: 0.24,
    maskOverride: 'additive-upper',
    provenance: 'procedural-plus-residual',
  },
  'shoot-hook': {
    clipIds: ['sm_turn_hook', 'sm_layup_turnaround'],
    blendWeight: 0.74,
    maskOverride: 'full',
  },
  'shoot-ft': {
    clipIds: ['sm_set_shot', 'sm_jump_shot'],
    blendWeight: 0.58,
    maskOverride: 'upper-only',
  },
  'layup-scoop': {
    clipIds: ['sm_layup_right', 'sm_layup_left'],
    blendWeight: 0.62,
    maskOverride: 'full',
  },
  'layup-eurostep': {
    // 保护欧洲步两拍大幅横跨、过头/胸前绕球摆臂与低手宽臂挑篮轮廓，仅叠加 16% 动捕微律动，杜绝通用直线上篮冲淡差异！
    clipIds: ['sm_layup_left', 'sm_layup_right'],
    blendWeight: 0.16,
    maskOverride: 'additive-upper',
  },
  'layup-reverse': {
    clipIds: ['sm_layup_turnaround', 'sm_layup_left'],
    blendWeight: 0.42,
    maskOverride: 'additive-upper',
  },
  'rebound-boxout': {
    clipIds: ['rk_contact_screen_01', 'rk_idle_ready'],
    blendWeight: 0.28,
    maskOverride: 'additive-upper',
    provenance: 'procedural-plus-residual',
  },
  'rebound-snatch': {
    clipIds: ['sm_rebound_pickup', 'rk_jump_vertical'],
    blendWeight: 0.64,
    maskOverride: 'full',
  },
  'rebound-chin': {
    clipIds: ['sm_rebound_pickup', 'rk_idle_athletic'],
    blendWeight: 0.24,
    maskOverride: 'additive-upper',
    provenance: 'procedural-plus-residual',
  },
  'dunk-tomahawk': {
    clipIds: ['rk_jump_vertical', 'sm_layup_right'],
    blendWeight: 0.24,
    maskOverride: 'additive-upper',
    provenance: 'procedural-plus-residual',
  },
  'dunk-twohand': {
    clipIds: ['rk_jump_vertical', 'sm_rebound_pickup'],
    blendWeight: 0.24,
    maskOverride: 'additive-upper',
    provenance: 'procedural-plus-residual',
  },
  'dunk-windmill': {
    clipIds: ['rk_jump_vertical', 'sm_layup_turnaround'],
    blendWeight: 0.22,
    maskOverride: 'additive-upper',
    provenance: 'procedural-plus-residual',
  },
  'post-backdown': {
    clipIds: ['rk_contact_screen_01', 'rk_turn_pivot'],
    blendWeight: 0.26,
    maskOverride: 'additive-upper',
    provenance: 'procedural-plus-residual',
  },
  'post-defend': {
    clipIds: ['rk_contact_screen_02', 'rk_idle_ready'],
    blendWeight: 0.28,
    maskOverride: 'additive-upper',
    provenance: 'procedural-plus-residual',
  },
  'rim-contact-finish': {
    clipIds: ['sm_layup_right', 'rk_contact_screen_02'],
    blendWeight: 0.24,
    maskOverride: 'additive-upper',
    provenance: 'procedural-plus-residual',
  },
  'contact-bump-off': {
    clipIds: ['rk_contact_screen_01', 'rk_lateral_cut'],
    blendWeight: 0.26,
    maskOverride: 'additive-upper',
    provenance: 'procedural-plus-residual',
  },
  'screen-set': {
    clipIds: ['rk_idle_ready', 'rk_contact_screen_02'],
    blendWeight: 0.22,
    maskOverride: 'additive-upper',
    provenance: 'procedural-plus-residual',
  },

  // === Rokoko FBX 精选通用运动 / 对抗 / 长传 / 庆祝动捕 ===
  idle: {
    clipIds: ['rk_idle_athletic', 'rk_idle_ready'],
    blendWeight: 0.48,
    maskOverride: 'full',
  },
  run: {
    // 无球跑动严格绑定纯跑姿 Rokoko 切片，绝不使用带球运球切片
    clipIds: ['rk_jog_cycle', 'rk_skip_burst'],
    blendWeight: 0.42,
    maskOverride: 'additive-upper',
  },
  'defense-slide': {
    clipIds: ['rk_idle_ready', 'rk_lateral_cut'],
    blendWeight: 0.34,
    maskOverride: 'additive-upper',
  },
  'contact-screen-hit': {
    clipIds: ['rk_contact_screen_01', 'rk_contact_screen_02'],
    blendWeight: 0.72,
    maskOverride: 'full',
  },
  'contact-bump-def': {
    clipIds: ['rk_contact_screen_02', 'rk_contact_screen_01'],
    blendWeight: 0.56,
    maskOverride: 'upper-only',
  },
  stumble: {
    clipIds: ['rk_stumble_fall', 'rk_contact_screen_01'],
    blendWeight: 0.64,
    maskOverride: 'full',
  },
  'pass-lob': {
    clipIds: ['rk_pass_outlet', 'rk_pickup_throw'],
    blendWeight: 0.66,
    maskOverride: 'upper-only',
  },
  'pass-chest': {
    clipIds: ['sm_pass_chest', 'rk_pickup_throw'],
    blendWeight: 0.52,
    maskOverride: 'upper-only',
  },
  'block-load': {
    clipIds: ['rk_idle_ready', 'rk_jump_vertical'],
    blendWeight: 0.26,
    maskOverride: 'additive-upper',
    provenance: 'procedural-plus-residual',
  },
  'block-swat': {
    clipIds: ['rk_jump_vertical'],
    blendWeight: 0.38,
    maskOverride: 'lower-only',
  },
  'block-land': {
    clipIds: ['rk_jump_vertical', 'rk_idle_athletic'],
    blendWeight: 0.30,
    maskOverride: 'additive-upper',
    provenance: 'procedural-plus-residual',
  },
  celebrate: {
    clipIds: ['rk_celebrate_score', 'rk_celebrate_jump'],
    blendWeight: 0.82,
    maskOverride: 'full',
  },
};

/** 供语法树与审计抽屉共享的权威主切片查询（单一数据源，杜绝双表漂移） */
export function getPrimaryMocapClipIdForAction(action: BasketballAction): string | undefined {
  return ACTION_MOCAP_BINDINGS[action]?.clipIds[0];
}

/** 查询动作的真实动捕来源分类（原生光学动捕 vs 程序化主轮廓+近似残差 vs 纯程序化） */
export function getActionMocapProvenance(action: BasketballAction): ActionMocapProvenance {
  const binding = ACTION_MOCAP_BINDINGS[action];
  if (!binding) return 'procedural-only';
  return binding.provenance ?? 'native-mocap';
}

// ===================== 单例动捕注册表 + 零 GC 绑定缓存 =====================

export interface ResolvedMocapBinding {
  readonly clip: CompiledMocapClip;
  readonly blendWeight: number;
  readonly mask: MocapBodyMask;
}

const clipRegistry = new Map<string, CompiledMocapClip>();
const resolvedBindingsCache = new Map<BasketballAction, readonly ResolvedMocapBinding[]>();
const directBindingCache = new Map<string, ResolvedMocapBinding>();
let loadedSources = new Set<MocapSourceTag>();
let loadPromise: Promise<{ rokokoCount: number; ballplayCount: number }> | null = null;

function rebuildBindingCaches(): void {
  resolvedBindingsCache.clear();
  directBindingCache.clear();

  for (const [actionKey, binding] of Object.entries(ACTION_MOCAP_BINDINGS) as Array<
    [BasketballAction, ActionMocapBinding | undefined]
  >) {
    if (!binding) continue;
    let firstSource: MocapSourceTag | null = null;
    const list: ResolvedMocapBinding[] = [];
    for (const id of binding.clipIds) {
      const clip = clipRegistry.get(id);
      if (!clip) continue;
      if (firstSource === null) firstSource = clip.source;
      if (clip.source === firstSource) {
        list.push({
          clip,
          blendWeight: binding.blendWeight,
          mask: binding.maskOverride ?? clip.defaultMask,
        });
      }
    }
    if (list.length > 0) {
      resolvedBindingsCache.set(actionKey, list);
    }
  }
}

let mocapRuntimeStatus: MocapRuntimeStatus = 'loading';
const statusListeners = new Set<(status: MocapRuntimeStatus) => void>();

function setMocapRuntimeStatus(next: MocapRuntimeStatus): void {
  if (mocapRuntimeStatus === next) return;
  mocapRuntimeStatus = next;
  for (const fn of statusListeners) fn(next);
}

/** 查询当前动捕运行时状态，防止动捕未就绪或失败时误挂 PROPLAY 标签 */
export function getMocapRuntimeStatus(): MocapRuntimeStatus {
  if (clipRegistry.size > 0) return 'ready';
  return mocapRuntimeStatus;
}

export function subscribeMocapRuntimeStatus(
  listener: (status: MocapRuntimeStatus) => void
): () => void {
  statusListeners.add(listener);
  return () => {
    statusListeners.delete(listener);
  };
}

export function registerMocapLibrary(lib: CompiledMocapLibrary): number {
  if (!lib || lib.schemaVersion !== 1 || !lib.clips) return 0;
  let added = 0;
  for (const [id, clip] of Object.entries(lib.clips)) {
    if (
      !clip ||
      clip.frameCount <= 0 ||
      clip.poseQ1000.length !== clip.frameCount * CHANNEL_COUNT ||
      clip.contactMask.length !== clip.frameCount
    ) {
      continue;
    }
    clipRegistry.set(id, clip);
    added += 1;
  }
  if (added > 0) {
    loadedSources.add(lib.source);
    rebuildBindingCaches();
    setMocapRuntimeStatus('ready');
  }
  return added;
}

export function clearMocapRegistryForTest(): void {
  clipRegistry.clear();
  resolvedBindingsCache.clear();
  directBindingCache.clear();
  loadedSources = new Set<MocapSourceTag>();
  loadPromise = null;
  setMocapRuntimeStatus('loading');
}

export function getRegisteredMocapClips(): IterableIterator<CompiledMocapClip> {
  return clipRegistry.values();
}

export function getMocapRegistryStats(): {
  totalClips: number;
  rokokoClips: number;
  ballplayClips: number;
  loadedSources: MocapSourceTag[];
} {
  let rokokoClips = 0;
  let ballplayClips = 0;
  for (const clip of clipRegistry.values()) {
    if (clip.source === 'rokoko-fbx') rokokoClips += 1;
    else if (clip.source === 'skillmimic-ballplay-m') ballplayClips += 1;
  }
  return {
    totalClips: clipRegistry.size,
    rokokoClips,
    ballplayClips,
    loadedSources: Array.from(loadedSources),
  };
}

export function getMocapClip(clipId: string): CompiledMocapClip | undefined {
  return clipRegistry.get(clipId);
}

/** 异步懒加载双源编译动捕库（首屏零预载；单源失败不永久缓存，允许后续重试） */
export function loadMocapLibraries(
  baseUrl?: string
): Promise<{ rokokoCount: number; ballplayCount: number }> {
  if (loadedSources.has('rokoko-fbx') && loadedSources.has('skillmimic-ballplay-m')) {
    setMocapRuntimeStatus('ready');
    const stats = getMocapRegistryStats();
    return Promise.resolve({
      rokokoCount: stats.rokokoClips,
      ballplayCount: stats.ballplayClips,
    });
  }
  if (loadPromise) return loadPromise;
  if (clipRegistry.size === 0) {
    setMocapRuntimeStatus('loading');
  }

  const resolvedBase =
    baseUrl ??
    (typeof import.meta !== 'undefined' && import.meta.env?.BASE_URL
      ? import.meta.env.BASE_URL
      : '/');
  const normBase = resolvedBase.endsWith('/') ? resolvedBase : `${resolvedBase}/`;

  const fetchOne = async (fileName: string, sourceTag: MocapSourceTag): Promise<number> => {
    if (loadedSources.has(sourceTag)) {
      const stats = getMocapRegistryStats();
      return sourceTag === 'rokoko-fbx' ? stats.rokokoClips : stats.ballplayClips;
    }
    if (typeof fetch !== 'function') return 0;
    try {
      const res = await fetch(`${normBase}assets/mocap/${fileName}`);
      if (!res.ok) return 0;
      const json = (await res.json()) as CompiledMocapLibrary;
      return registerMocapLibrary(json);
    } catch {
      return 0;
    }
  };

  const pending = Promise.all([
    fetchOne('rokoko_clips.json', 'rokoko-fbx'),
    fetchOne('ballplay_clips.json', 'skillmimic-ballplay-m'),
  ]).then(([rokokoCount, ballplayCount]) => {
    // 任意源加载失败（如离线/瞬断）时清空 Promise 锁，允许下次重新拉取
    if (!loadedSources.has('rokoko-fbx') || !loadedSources.has('skillmimic-ballplay-m')) {
      loadPromise = null;
    }
    setMocapRuntimeStatus(clipRegistry.size > 0 ? 'ready' : 'procedural-fallback');
    return { rokokoCount, ballplayCount };
  });

  loadPromise = pending;
  return pending;
}

const EMPTY_BINDINGS: readonly ResolvedMocapBinding[] = Object.freeze([]);

/** 获取动作全部候选动捕切片（供连续姿态搜索 `poseSearch.ts` 零分配评分使用） */
export function getMocapBindingsForAction(
  action: BasketballAction
): readonly ResolvedMocapBinding[] {
  return resolvedBindingsCache.get(action) ?? EMPTY_BINDINGS;
}

/**
 * 球星投篮包专属动捕切片选择：
 * 按 `shotBase` / `shotUpper` 映射至对应出手高度与节奏的原语切片，再以残差模式叠加有机微运动，
 * 让库里一段式极速推射与杜兰特/科比高位二段狙击各走专属切片且不被共享均值压平。
 */
export function resolveSignatureShotClipId(
  motionPkg?: PlayerMotionPackage
): string | undefined {
  if (!motionPkg) return undefined;
  const baseId = motionPkg.shotBase.id;
  const upperId = motionPkg.shotUpper.id;
  if (baseId === 'set-grounded') {
    return 'sm_set_shot';
  }
  if (
    baseId === 'high-apex-two-motion' ||
    baseId === 'one-leg-flamingo' ||
    upperId === 'high-overhead-sniper' ||
    upperId === 'fade-high-follow'
  ) {
    return 'sm_jump_shot_high';
  }
  return 'sm_jump_shot';
}

/** O(1) 零 GC 动作路由查找 */
export function resolveMocapClipForAction(
  action: BasketballAction,
  preferredClipId?: string,
  variantSeed = 0
): ResolvedMocapBinding | null {
  if (preferredClipId) {
    const cacheKey = `${action}|${preferredClipId}`;
    const cached = directBindingCache.get(cacheKey);
    if (cached) return cached;
    const direct = clipRegistry.get(preferredClipId);
    if (direct) {
      const route = ACTION_MOCAP_BINDINGS[action];
      const entry: ResolvedMocapBinding = {
        clip: direct,
        blendWeight: route?.blendWeight ?? 0.68,
        mask: route?.maskOverride ?? direct.defaultMask,
      };
      directBindingCache.set(cacheKey, entry);
      return entry;
    }
  }
  const list = resolvedBindingsCache.get(action);
  if (!list || list.length === 0) return null;
  const idx = Math.abs(Math.floor(variantSeed)) % list.length;
  return list[idx];
}

// ===================== 零 GC 动捕采样、STG 选帧与分层混合 =====================

export function createMocapSampleMeta(): MocapSampleMeta {
  return {
    matched: false,
    clipId: '',
    source: null,
    mask: 'full',
    contactMask: 0,
    neutralPelvisY: 0,
    neutralSpinePitch: 0,
    hasBallLocal: false,
    ballLocalX: 0,
    ballLocalY: 0,
    ballLocalZ: 0,
  };
}

/** 复用 Frame-0 中性参考姿态（供 residual-signature 残差叠加使用，零堆分配） */
export const SHARED_MOCAP_NEUTRAL_BUF: RigPose = createZeroPose();

const RESIDUAL_SIGNATURE_PRESERVE_KEYS: ReadonlyArray<keyof RigPose> = [
  'rShoulderX',
  'rShoulderZ',
  'rElbowX',
  'rWristX',
  'rWristZ',
  'lShoulderX',
  'lElbowX',
  'lHipX',
  'rHipX',
  'lKneeX',
  'rKneeX',
  'pelvisPitch',
];

const RESIDUAL_SIGNATURE_ORGANIC_KEYS: ReadonlyArray<keyof RigPose> = [
  'pelvisY',
  'pelvisRoll',
  'spinePitch',
  'spineYaw',
  'spineRoll',
  'chestYaw',
  'chestRoll',
  'lClavicleZ',
  'rClavicleZ',
  'lAnkleX',
  'rAnkleX',
];

/** 采样定点压缩动捕切片至复用 `RigPose`，带 NaN 防御、无缝闭环插值与解剖边界硬钳位（零堆分配） */
export function sampleCompiledMocapClip(
  clip: CompiledMocapClip,
  tNormRaw: number,
  outPose: RigPose,
  outMeta?: MocapSampleMeta
): void {
  const n = clip.frameCount;
  if (n <= 0) return;

  const safeT = Number.isFinite(tNormRaw) ? tNormRaw : 0;
  const tNorm = clip.loop ? ((safeT % 1) + 1) % 1 : clamp(safeT, 0, 1);

  // loop 模式下采用 tNorm * n 覆盖末帧 (n-1) -> 首帧 (0) 的无缝闭环跨度！
  const fPos = clip.loop ? tNorm * n : tNorm * Math.max(0, n - 1);
  const f0 = Math.min(n - 1, Math.floor(fPos));
  const f1 = clip.loop ? (f0 + 1) % n : Math.min(n - 1, f0 + 1);
  const alpha = fPos - Math.floor(fPos);
  // 平滑插值权重，消除 30fps -> 60fps 折线拐点
  const u = alpha * alpha * (3 - 2 * alpha);

  const base0 = f0 * CHANNEL_COUNT;
  const base1 = f1 * CHANNEL_COUNT;
  const q = clip.poseQ1000;

  for (let i = 0; i < CHANNEL_COUNT; i++) {
    const key = MOCAP_CHANNEL_KEYS[i];
    const v0 = q[base0 + i] * 0.001;
    const v1 = q[base1 + i] * 0.001;
    const val = v0 + (v1 - v0) * u;
    const [minV, maxV] = POSE_ANATOMY_LIMITS[key];
    outPose[key] = Number.isFinite(val) ? clamp(val, minV, maxV) : 0;
    const neutralVal = q[i] * 0.001;
    SHARED_MOCAP_NEUTRAL_BUF[key] = Number.isFinite(neutralVal)
      ? clamp(neutralVal, minV, maxV)
      : 0;
  }

  if (outMeta) {
    outMeta.matched = true;
    outMeta.clipId = clip.id;
    outMeta.source = clip.source;
    outMeta.mask = clip.defaultMask;
    outMeta.contactMask = clip.contactMask[u < 0.5 ? f0 : f1] ?? 0;
    outMeta.neutralPelvisY = q[PELVIS_Y_IDX] * 0.001;
    outMeta.neutralSpinePitch = q[SPINE_PITCH_IDX] * 0.001;
    if (clip.ballLocalMm && clip.ballLocalMm.length === n * 3) {
      const b0 = f0 * 3;
      const b1 = f1 * 3;
      outMeta.hasBallLocal = true;
      outMeta.ballLocalX =
        (clip.ballLocalMm[b0] + (clip.ballLocalMm[b1] - clip.ballLocalMm[b0]) * u) * 0.001;
      outMeta.ballLocalY =
        (clip.ballLocalMm[b0 + 1] + (clip.ballLocalMm[b1 + 1] - clip.ballLocalMm[b0 + 1]) * u) *
        0.001;
      outMeta.ballLocalZ =
        (clip.ballLocalMm[b0 + 2] + (clip.ballLocalMm[b1 + 2] - clip.ballLocalMm[b0 + 2]) * u) *
        0.001;
    } else {
      outMeta.hasBallLocal = false;
      outMeta.ballLocalX = 0;
      outMeta.ballLocalY = 0;
      outMeta.ballLocalZ = 0;
    }
  }
}

/**
 * 上下肢分层遮罩混合器：
 * - `full`：全 36 通道平滑融合（仅在非 360° 转身状态钳位 pelvisYaw）
 * - `upper-only`：脊柱/胸椎/锁骨/双臂取动捕 + 38% 骨盆律动，双腿保留 3 轴方向步态零滑步，并保护 360° 转身 pelvisYaw！
 * - `lower-only`：骨盆 + 双腿取动捕，上肢保留控球/封盖/护球动作
 * - `additive-upper`：将动捕上肢相对 Frame-0 中性姿态的周期微律动叠加到程序化基础姿态上（杜绝双重下蹲/前倾）
 */
export function blendMocapOntoRigPose(
  basePose: RigPose,
  mocapPose: RigPose,
  weightRaw: number,
  mask: MocapBodyMask,
  meta?: MocapSampleMeta,
  preserveSpinYaw = false
): void {
  const w = clamp(weightRaw, 0, 1);
  if (w <= 0.001) return;

  // dribble-spin 等 360° 转身动作允许 pelvisYaw ∈ [0, 2π]，全程保护不截断、杜绝 1.55rad 突变跳变！
  const preserveFullSpinYaw = preserveSpinYaw || Math.abs(basePose.pelvisYaw) > 1.55;

  if (mask === 'full') {
    for (let i = 0; i < CHANNEL_COUNT; i++) {
      const k = MOCAP_CHANNEL_KEYS[i];
      if (k === 'pelvisYaw' && preserveFullSpinYaw) continue;
      const [minV, maxV] = POSE_ANATOMY_LIMITS[k];
      basePose[k] = clamp(basePose[k] + (mocapPose[k] - basePose[k]) * w, minV, maxV);
    }
  } else if (mask === 'upper-only') {
    for (let i = 0; i < UPPER_BODY_KEYS.length; i++) {
      const k = UPPER_BODY_KEYS[i];
      const [minV, maxV] = POSE_ANATOMY_LIMITS[k];
      basePose[k] = clamp(basePose[k] + (mocapPose[k] - basePose[k]) * w, minV, maxV);
    }
    const pw = w * 0.38;
    const [pyMin, pyMax] = POSE_ANATOMY_LIMITS.pelvisY;
    const [prMin, prMax] = POSE_ANATOMY_LIMITS.pelvisRoll;
    basePose.pelvisY = clamp(basePose.pelvisY + (mocapPose.pelvisY - basePose.pelvisY) * pw, pyMin, pyMax);
    basePose.pelvisRoll = clamp(
      basePose.pelvisRoll + (mocapPose.pelvisRoll - basePose.pelvisRoll) * pw,
      prMin,
      prMax
    );
    if (!preserveFullSpinYaw) {
      const [ywMin, ywMax] = POSE_ANATOMY_LIMITS.pelvisYaw;
      basePose.pelvisYaw = clamp(
        basePose.pelvisYaw + (mocapPose.pelvisYaw - basePose.pelvisYaw) * pw,
        ywMin,
        ywMax
      );
    }
  } else if (mask === 'lower-only') {
    for (let i = 0; i < LOWER_BODY_KEYS.length; i++) {
      const k = LOWER_BODY_KEYS[i];
      if (k === 'pelvisYaw' && preserveFullSpinYaw) continue;
      const [minV, maxV] = POSE_ANATOMY_LIMITS[k];
      basePose[k] = clamp(basePose[k] + (mocapPose[k] - basePose[k]) * w, minV, maxV);
    }
  } else if (mask === 'residual-signature') {
    // 球星签名动作优先残差叠加：保留 100% 程序化球星出手轮廓，仅叠加相对 Frame-0 的动捕有机时序残差！
    const sigW = w * 0.14;
    for (let i = 0; i < RESIDUAL_SIGNATURE_PRESERVE_KEYS.length; i++) {
      const k = RESIDUAL_SIGNATURE_PRESERVE_KEYS[i];
      const delta = mocapPose[k] - SHARED_MOCAP_NEUTRAL_BUF[k];
      const [minV, maxV] = POSE_ANATOMY_LIMITS[k];
      basePose[k] = clamp(basePose[k] + delta * sigW, minV, maxV);
    }
    const orgW = w * 0.42;
    for (let i = 0; i < RESIDUAL_SIGNATURE_ORGANIC_KEYS.length; i++) {
      const k = RESIDUAL_SIGNATURE_ORGANIC_KEYS[i];
      const delta = mocapPose[k] - SHARED_MOCAP_NEUTRAL_BUF[k];
      const [minV, maxV] = POSE_ANATOMY_LIMITS[k];
      basePose[k] = clamp(basePose[k] + delta * orgW, minV, maxV);
    }
  } else {
    // additive-upper：仅叠加相对 Frame-0 中性姿态的微律动（防止与跑动/滑步程序化前倾叠加出驼背）
    const aw = w * 0.45;
    const dSpinePitch = mocapPose.spinePitch - (meta ? meta.neutralSpinePitch : 0);
    const dPelvisY = mocapPose.pelvisY - (meta ? meta.neutralPelvisY : 0);
    basePose.spinePitch += dSpinePitch * aw * 0.45;
    basePose.spineYaw += mocapPose.spineYaw * aw * 0.55;
    basePose.spineRoll += mocapPose.spineRoll * aw * 0.55;
    basePose.chestYaw += mocapPose.chestYaw * aw * 0.6;
    basePose.chestRoll += mocapPose.chestRoll * aw * 0.6;
    basePose.lClavicleZ += mocapPose.lClavicleZ * aw;
    basePose.rClavicleZ += mocapPose.rClavicleZ * aw;
    basePose.pelvisY += dPelvisY * aw * 0.35;

    for (let i = 0; i < ADDITIVE_UPPER_CLAMP_KEYS.length; i++) {
      const k = ADDITIVE_UPPER_CLAMP_KEYS[i];
      const [minV, maxV] = POSE_ANATOMY_LIMITS[k];
      basePose[k] = clamp(basePose[k], minV, maxV);
    }
  }
}

const STG_INDICES: readonly number[] = [
  MOCAP_CHANNEL_KEYS.indexOf('pelvisY'),
  MOCAP_CHANNEL_KEYS.indexOf('spinePitch'),
  MOCAP_CHANNEL_KEYS.indexOf('rShoulderX'),
  MOCAP_CHANNEL_KEYS.indexOf('rElbowX'),
  MOCAP_CHANNEL_KEYS.indexOf('lHipX'),
  MOCAP_CHANNEL_KEYS.indexOf('rHipX'),
];
const STG_WEIGHTS: readonly number[] = [2.2, 1.4, 1.3, 1.1, 1.0, 1.0];
const STG_CUR6 = new Float64Array(6);

/**
 * 借鉴 SkillMimic-V2 STG（Stitched Trajectory Graph）切招选帧（零 GC）：
 * 在目标动作切入窗口 `[0, maxEntryWindow]` 内搜索与当前骨骼姿态欧氏距离最小的切入相位 `tNorm`。
 */
export function computeStgBestEntryPhase(
  currentPose: RigPose,
  targetClip: CompiledMocapClip,
  maxEntryWindow = 0.25
): number {
  const n = targetClip.frameCount;
  if (n <= 2) return 0;
  const maxFrame = Math.max(1, Math.min(n - 1, Math.floor((n - 1) * maxEntryWindow)));
  STG_CUR6[0] = currentPose.pelvisY;
  STG_CUR6[1] = currentPose.spinePitch;
  STG_CUR6[2] = currentPose.rShoulderX;
  STG_CUR6[3] = currentPose.rElbowX;
  STG_CUR6[4] = currentPose.lHipX;
  STG_CUR6[5] = currentPose.rHipX;

  let bestFrame = 0;
  let bestDistSq = Number.POSITIVE_INFINITY;
  const q = targetClip.poseQ1000;

  for (let f = 0; f <= maxFrame; f++) {
    const base = f * CHANNEL_COUNT;
    let dSq = 0;
    for (let j = 0; j < 6; j++) {
      const targetVal = q[base + STG_INDICES[j]] * 0.001;
      const diff = targetVal - STG_CUR6[j];
      dSq += diff * diff * STG_WEIGHTS[j];
    }
    if (dSq < bestDistSq) {
      bestDistSq = dSq;
      bestFrame = f;
    }
  }

  return bestFrame / Math.max(1, n - 1);
}

// 预分配复用缓冲供 proceduralAnimEngine.ts 热路径直接借用（零 GC）
export const SHARED_MOCAP_POSE_BUF: RigPose = createZeroPose();
export const SHARED_MOCAP_META_BUF: MocapSampleMeta = createMocapSampleMeta();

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
  /** v2 可选：每帧局部朝向系根速度 [vx, vy, vz] ×1000 (m/s，长度 = frameCount * 3) */
  readonly rootVelQ1000?: readonly number[];
  /** v2 可选：每帧未来根位移轨迹 [dx200, dz200, dx400, dz400, dx600, dz600] (mm，长度 = frameCount * 6) */
  readonly rootTrajMm?: readonly number[];
  /** v2 可选：每帧 10 指独立弯曲度 [lThumb..lPinky, rThumb..rPinky] ∈ [0..1000]（长度 = frameCount * 10） */
  readonly fingerQ1000?: readonly number[];
  /** 每帧 6-bit 接触图位掩码（长度 = frameCount） */
  readonly contactMask: readonly number[];
  readonly events: CompiledMocapClipEvents;
  readonly stgSignature: CompiledMocapStgSignature;
}

export interface CompiledMocapLibrary {
  readonly schemaVersion: 1 | 2;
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
const PELVIS_YAW_IDX = MOCAP_CHANNEL_KEYS.indexOf('pelvisYaw');
const SPINE_YAW_IDX = MOCAP_CHANNEL_KEYS.indexOf('spineYaw');
const CHEST_YAW_IDX = MOCAP_CHANNEL_KEYS.indexOf('chestYaw');

/** 循环切片末段 12% 无缝回绕跨帧融合通道掩码（覆盖骨盆/脊柱/胸椎偏航侧倾与全上肢，消除 t=1->0 接缝抖动） */
const LOOP_SEAM_BLEND_FRAC = 0.12;
const LOOP_SEAM_BLEND_START = 1 - LOOP_SEAM_BLEND_FRAC;
const LOOP_SEAM_UPPER_YAW_KEYS: ReadonlySet<keyof RigPose> = new Set<keyof RigPose>([
  'pelvisYaw',
  'pelvisRoll',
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
]);
const LOOP_SEAM_BLEND_MASK = new Uint8Array(CHANNEL_COUNT);
for (let i = 0; i < CHANNEL_COUNT; i++) {
  if (LOOP_SEAM_UPPER_YAW_KEYS.has(MOCAP_CHANNEL_KEYS[i])) {
    LOOP_SEAM_BLEND_MASK[i] = 1;
  }
}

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
  // === SkillMimic BallPlay-M 核心篮球人球同步动捕（28 条真实光学动捕切片） ===
  'dribble-run': {
    clipIds: ['sm_dribble_forward', 'sm_dribble_run2', 'sm_dribble_right', 'sm_dribble_pickup_run'],
    blendWeight: 0.72,
    maskOverride: 'upper-only',
  },
  'dribble-sizeup': {
    clipIds: [
      'sm_dribble_run2',
      'sm_dribble_forward',
      'sm_dribble_left',
      'sm_dribble_pickup_run',
      'rk_step_jab',
      'rk_step_first_burst',
    ],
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
    clipIds: ['sm_dribble_pickup_run', 'sm_dribble_run2', 'sm_dribble_forward', 'rk_step_first_burst'],
    blendWeight: 0.66,
    maskOverride: 'upper-only',
  },
  'dribble-spin': {
    clipIds: ['sm_dribble_turn', 'sm_dribble_turn_right', 'rk_turn_pivot'],
    blendWeight: 0.74,
    maskOverride: 'upper-only',
  },
  'dribble-stepback-escape': {
    clipIds: ['sm_dribble_left', 'sm_dribble_crossover', 'rk_tennis_stepback', 'rk_lateral_cut'],
    blendWeight: 0.64,
    maskOverride: 'upper-only',
  },
  'dribble-in-and-out': {
    clipIds: ['sm_dribble_right', 'sm_dribble_crossover', 'sm_dribble_left'],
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
    clipIds: ['sm_turn_hook', 'sm_turn_hook_left', 'sm_layup_turnaround'],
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
    clipIds: ['sm_layup_turnaround', 'sm_layup_contact_finish', 'sm_layup_left'],
    blendWeight: 0.42,
    maskOverride: 'additive-upper',
  },
  'rebound-boxout': {
    clipIds: ['rk_wall_brace_boxout', 'rk_contact_screen_01', 'rk_def_stance_post', 'rk_idle_ready'],
    blendWeight: 0.32,
    maskOverride: 'additive-upper',
    provenance: 'procedural-plus-residual',
  },
  'rebound-snatch': {
    clipIds: [
      'sm_rebound_pickup',
      'sm_rebound_high_snatch',
      'sm_pickup_loose',
      'rk_rebound_tip_juggle',
      'rk_jump_vertical',
    ],
    blendWeight: 0.64,
    maskOverride: 'full',
  },
  'rebound-chin': {
    clipIds: ['sm_rebound_chin_secure', 'sm_rebound_pickup', 'rk_rebound_chin_fast', 'rk_idle_athletic'],
    blendWeight: 0.42,
    maskOverride: 'additive-upper',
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
    clipIds: ['rk_post_power_bump', 'rk_turn_post_seal', 'rk_contact_screen_01', 'rk_turn_pivot'],
    blendWeight: 0.3,
    maskOverride: 'additive-upper',
    provenance: 'procedural-plus-residual',
  },
  'post-defend': {
    clipIds: ['rk_def_stance_post', 'rk_contact_screen_02', 'rk_idle_ready'],
    blendWeight: 0.32,
    maskOverride: 'additive-upper',
    provenance: 'procedural-plus-residual',
  },
  'rim-contact-finish': {
    clipIds: ['sm_layup_contact_finish', 'sm_layup_right', 'rk_contact_screen_02'],
    blendWeight: 0.34,
    maskOverride: 'additive-upper',
  },
  'contact-bump-off': {
    clipIds: ['rk_wall_hit_recoil', 'rk_contact_screen_01', 'rk_lateral_cut'],
    blendWeight: 0.3,
    maskOverride: 'additive-upper',
    provenance: 'procedural-plus-residual',
  },
  'screen-set': {
    clipIds: ['rk_step_screen_plant', 'rk_screen_point_call', 'rk_idle_ready', 'rk_contact_screen_02'],
    blendWeight: 0.28,
    maskOverride: 'additive-upper',
    provenance: 'procedural-plus-residual',
  },

  // === Rokoko FBX 深度多窗口切片：通用运动 / 防守滑步 / 对抗 / 长传 / 犯规 / 庆祝 ===
  idle: {
    clipIds: ['rk_idle_athletic', 'rk_idle_court_scan', 'rk_idle_ready', 'rk_rise_recover_03'],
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
    clipIds: [
      'rk_idle_ready',
      'rk_def_stance_low',
      'rk_def_stance_shift',
      'rk_def_shuffle_lat',
      'rk_def_closeout_react',
      'rk_lateral_cut',
      'rk_tennis_closeout',
    ],
    blendWeight: 0.38,
    maskOverride: 'additive-upper',
  },
  'contact-screen-hit': {
    clipIds: ['rk_contact_screen_01', 'rk_contact_heavy_absorb', 'rk_contact_screen_02'],
    blendWeight: 0.72,
    maskOverride: 'full',
  },
  'contact-bump-def': {
    clipIds: ['rk_contact_screen_02', 'rk_contact_heavy_absorb', 'rk_contact_screen_01'],
    blendWeight: 0.56,
    maskOverride: 'upper-only',
  },
  stumble: {
    clipIds: ['rk_stumble_fall', 'rk_loose_dive_reach', 'rk_rise_recover_01', 'rk_contact_screen_01'],
    blendWeight: 0.64,
    maskOverride: 'full',
  },
  'pass-lob': {
    clipIds: ['rk_pass_outlet', 'rk_pickup_throw'],
    blendWeight: 0.66,
    maskOverride: 'upper-only',
  },
  'pass-chest': {
    clipIds: ['sm_pass_chest', 'sm_catch_high', 'rk_pickup_throw'],
    blendWeight: 0.52,
    maskOverride: 'upper-only',
  },
  'block-load': {
    clipIds: ['rk_def_contest_hand', 'rk_idle_ready', 'rk_jump_vertical'],
    blendWeight: 0.3,
    maskOverride: 'additive-upper',
    provenance: 'procedural-plus-residual',
  },
  'block-swat': {
    clipIds: ['rk_jump_vertical'],
    blendWeight: 0.38,
    maskOverride: 'lower-only',
  },
  'block-land': {
    clipIds: ['rk_rise_recover_02', 'rk_jump_vertical', 'rk_idle_athletic'],
    blendWeight: 0.32,
    maskOverride: 'additive-upper',
    provenance: 'procedural-plus-residual',
  },
  celebrate: {
    clipIds: [
      'rk_celebrate_score',
      'rk_celebrate_jump',
      'rk_celebrate_fistpump',
      'rk_celebrate_shimmy',
      'rk_celebrate_fan_roar',
    ],
    blendWeight: 0.82,
    maskOverride: 'full',
  },
  'foul-call': {
    clipIds: ['rk_foul_shrug', 'rk_foul_clap_react'],
    blendWeight: 0.68,
    maskOverride: 'full',
    provenance: 'procedural-plus-residual',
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
  if (!lib || (lib.schemaVersion !== 1 && lib.schemaVersion !== 2) || !lib.clips) return 0;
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

  const useSmoothSeamClosure = clip.loop && n >= 8;
  // loop 模式下采用平滑残差闭合（末段 12% 均匀消解 frame(n-1)->frame(0) 接缝差值，绝不压缩到单帧突跳！）
  const fPos = useSmoothSeamClosure
    ? tNorm * (n - 1)
    : clip.loop
      ? tNorm * n
      : tNorm * Math.max(0, n - 1);
  const f0 = Math.min(n - 1, Math.floor(fPos));
  const f1 = useSmoothSeamClosure
    ? Math.min(n - 1, f0 + 1)
    : clip.loop
      ? (f0 + 1) % n
      : Math.min(n - 1, f0 + 1);
  const alpha = fPos - Math.floor(fPos);
  // 平滑插值权重，消除 30fps -> 60fps 折线拐点
  const u = alpha * alpha * (3 - 2 * alpha);

  const base0 = f0 * CHANNEL_COUNT;
  const base1 = f1 * CHANNEL_COUNT;
  const baseLast = (n - 1) * CHANNEL_COUNT;
  const q = clip.poseQ1000;

  // 循环切片末段 12% 残差闭合权重（tNorm=0.88 时为 0，tNorm=1.0 时精确闭合到 Frame 0！）
  let seamW = 0;
  const isDribbleLoop =
    useSmoothSeamClosure && (clip.actionTag.startsWith('dribble-') || clip.id.includes('dribble'));
  if (useSmoothSeamClosure && tNorm > LOOP_SEAM_BLEND_START) {
    const seamU = clamp((tNorm - LOOP_SEAM_BLEND_START) / LOOP_SEAM_BLEND_FRAC, 0, 1);
    seamW = seamU * seamU * (3 - 2 * seamU);
  }
  const f0Prev = f0 > 0 ? f0 - 1 : n - 1;
  const f0Next = f0 + 1 < n ? f0 + 1 : 0;
  const f1Prev = f1 > 0 ? f1 - 1 : n - 1;
  const f1Next = f1 + 1 < n ? f1 + 1 : 0;

  for (let i = 0; i < CHANNEL_COUNT; i++) {
    const key = MOCAP_CHANNEL_KEYS[i];
    let v0: number;
    let v1: number;
    if (
      isDribbleLoop &&
      (i === PELVIS_YAW_IDX || i === SPINE_YAW_IDX || i === CHEST_YAW_IDX)
    ) {
      // 3-tap [0.25, 0.5, 0.25] 零 GC 光学动捕偏航高频抖动滤波，保留运球躯干韵律并消除 30Hz 标记点抽搐
      v0 =
        (q[f0Prev * CHANNEL_COUNT + i] * 0.25 +
          q[base0 + i] * 0.5 +
          q[f0Next * CHANNEL_COUNT + i] * 0.25) *
        0.001;
      v1 =
        (q[f1Prev * CHANNEL_COUNT + i] * 0.25 +
          q[base1 + i] * 0.5 +
          q[f1Next * CHANNEL_COUNT + i] * 0.25) *
        0.001;
    } else {
      v0 = q[base0 + i] * 0.001;
      v1 = q[base1 + i] * 0.001;
    }
    let val = v0 + (v1 - v0) * u;
    const neutralVal = q[i] * 0.001;
    if (seamW > 0 && (isDribbleLoop || LOOP_SEAM_BLEND_MASK[i] === 1)) {
      const endVal =
        isDribbleLoop && (i === PELVIS_YAW_IDX || i === SPINE_YAW_IDX || i === CHEST_YAW_IDX)
          ? (q[(n - 2) * CHANNEL_COUNT + i] * 0.25 + q[baseLast + i] * 0.5 + q[i] * 0.25) * 0.001
          : q[baseLast + i] * 0.001;
      const startVal =
        isDribbleLoop && (i === PELVIS_YAW_IDX || i === SPINE_YAW_IDX || i === CHEST_YAW_IDX)
          ? (q[baseLast + i] * 0.25 + q[i] * 0.5 + q[CHANNEL_COUNT + i] * 0.25) * 0.001
          : neutralVal;
      val += (startVal - endVal) * seamW;
    }
    const [minV, maxV] = POSE_ANATOMY_LIMITS[key];
    outPose[key] = Number.isFinite(val) ? clamp(val, minV, maxV) : 0;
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
    const yawW = w * 0.42;
    for (let i = 0; i < UPPER_BODY_KEYS.length; i++) {
      const k = UPPER_BODY_KEYS[i];
      const [minV, maxV] = POSE_ANATOMY_LIMITS[k];
      const kw = k === 'spineYaw' || k === 'chestYaw' ? yawW : w;
      basePose[k] = clamp(basePose[k] + (mocapPose[k] - basePose[k]) * kw, minV, maxV);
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

// ===================== 零 GC 10 指采样 + Motion Matching 2.0 引擎 =====================

/** 10 指零 GC 复用缓冲：[lThumb, lIndex, lMiddle, lRing, lPinky, rThumb, rIndex, rMiddle, rRing, rPinky] ∈ [0..1] */
export const SHARED_MOCAP_FINGER_BUF = new Float32Array(10);

/**
 * 零 GC 采样 10 指独立弯曲度 ∈ [0..1]：
 * - v2 切片（含 fingerQ1000）直接做无缝闭环 smoothstep 插值；
 * - v1 切片（无 fingerQ1000）按 contactMask + events.releaseT + actionTag 优雅回退至解剖手型默认曲线。
 */
export function sampleClipFingers(
  clip: CompiledMocapClip,
  phase: number,
  out10: Float32Array = SHARED_MOCAP_FINGER_BUF
): Float32Array {
  const n = clip.frameCount;
  if (n <= 0) {
    for (let i = 0; i < 10; i++) out10[i] = 0.25;
    return out10;
  }

  const safeT = Number.isFinite(phase) ? phase : 0;
  const tNorm = clip.loop ? ((safeT % 1) + 1) % 1 : clamp(safeT, 0, 1);
  const fPos = clip.loop ? tNorm * n : tNorm * Math.max(0, n - 1);
  const f0 = Math.min(n - 1, Math.floor(fPos));
  const f1 = clip.loop ? (f0 + 1) % n : Math.min(n - 1, f0 + 1);
  const alpha = fPos - Math.floor(fPos);
  const u = alpha * alpha * (3 - 2 * alpha);

  const fq = clip.fingerQ1000;
  if (fq && fq.length === n * 10) {
    const b0 = f0 * 10;
    const b1 = f1 * 10;
    for (let i = 0; i < 10; i++) {
      const v0 = fq[b0 + i];
      const v1 = fq[b1 + i];
      const val = (v0 + (v1 - v0) * u) * 0.001;
      out10[i] = Number.isFinite(val) ? clamp(val, 0, 1) : 0.25;
    }
    return out10;
  }

  // 优雅降级：基于接触图与动作语义提供解剖默认 10 指弯曲
  const cMask = clip.contactMask[u < 0.5 ? f0 : f1] ?? 0;
  const lBall = (cMask & CONTACT_BIT.L_HAND_BALL) !== 0;
  const rBall = (cMask & CONTACT_BIT.R_HAND_BALL) !== 0;
  const tag = clip.actionTag;
  const isShot = tag.startsWith('shoot-') || tag.startsWith('layup-');
  const isPostRelease =
    isShot && clip.events.releaseT !== undefined && tNorm >= clip.events.releaseT;
  const isFist = tag === 'celebrate' || tag.startsWith('contact-') || tag.startsWith('post-');

  // Left hand [0..4]
  if (lBall) {
    out10[0] = 0.38;
    out10[1] = 0.30;
    out10[2] = 0.28;
    out10[3] = 0.32;
    out10[4] = 0.36;
  } else if (isFist) {
    out10[0] = 0.56;
    out10[1] = 0.64;
    out10[2] = 0.68;
    out10[3] = 0.72;
    out10[4] = 0.74;
  } else {
    out10[0] = 0.28;
    out10[1] = 0.24;
    out10[2] = 0.27;
    out10[3] = 0.31;
    out10[4] = 0.35;
  }

  // Right hand [5..9]
  if (rBall) {
    out10[5] = 0.38;
    out10[6] = 0.30;
    out10[7] = 0.28;
    out10[8] = 0.32;
    out10[9] = 0.36;
  } else if (isPostRelease) {
    // 鹅颈拨指：食指/中指深压随挥
    const dtRel = clamp((tNorm - (clip.events.releaseT ?? 0.5)) / 0.25, 0, 1);
    out10[5] = 0.26 + dtRel * 0.10;
    out10[6] = 0.36 + dtRel * 0.36;
    out10[7] = 0.38 + dtRel * 0.38;
    out10[8] = 0.32 + dtRel * 0.24;
    out10[9] = 0.28 + dtRel * 0.20;
  } else if (isFist) {
    out10[5] = 0.56;
    out10[6] = 0.64;
    out10[7] = 0.68;
    out10[8] = 0.72;
    out10[9] = 0.74;
  } else {
    out10[5] = 0.28;
    out10[6] = 0.24;
    out10[7] = 0.27;
    out10[8] = 0.31;
    out10[9] = 0.35;
  }

  return out10;
}

/** 16 通道全身姿态匹配特征（覆盖骨盆、脊柱、双肩、双肘、手腕、双髋、双膝） */
const MM_POSE16_KEYS: ReadonlyArray<keyof RigPose> = [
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
const MM_POSE16_INDICES: readonly number[] = MM_POSE16_KEYS.map((k) =>
  MOCAP_CHANNEL_KEYS.indexOf(k)
);
const MM_POSE16_WEIGHTS: readonly number[] = [
  2.2, 1.2, 0.9, 1.5, 0.9,
  1.1, 0.8, 1.3, 0.9,
  0.85, 0.95, 0.75,
  1.15, 1.15, 1.0, 1.0,
];
const MM_CUR_POSE16 = new Float64Array(16);
const MM_CUR_YAW3 = new Float64Array(3);

const MM_ANGVEL6_KEYS: ReadonlyArray<keyof RigPose> = [
  'spinePitch',
  'lShoulderX',
  'rShoulderX',
  'rElbowX',
  'lHipX',
  'rHipX',
];
const MM_ANGVEL6_INDICES: readonly number[] = MM_ANGVEL6_KEYS.map((k) =>
  MOCAP_CHANNEL_KEYS.indexOf(k)
);
const MM_CUR_ANGVEL6 = new Float64Array(6);
const MM_DESIRED_TRAJ6 = new Float64Array(6);

export interface MotionMatchingEntryOpts {
  /** 期望局部根速度 (m/s)：+X 右侧移，+Y 垂直，+Z 前进 */
  readonly desiredVelLocalX?: number;
  readonly desiredVelLocalY?: number;
  readonly desiredVelLocalZ?: number;
  /** 期望未来根轨迹位移 (m)：[dx200, dz200, dx400, dz400, dx600, dz600] */
  readonly desiredTrajM?: readonly number[];
  /** 当前 6 核心关节角速度（rad/s，零分配传入或由外部弹簧态提供） */
  readonly currentAngVel?: Partial<Record<keyof RigPose, number>>;
  /** 期望接触图掩码（CONTACT_BIT 组合） */
  readonly desiredContactMask?: number;
}

export interface MotionMatchingQuery extends MotionMatchingEntryOpts {
  readonly currentPose: RigPose;
  /** 切入搜索窗口上限 [0..1]，默认 0.30 */
  readonly maxEntryWindow?: number;
  /** 当前正在播放的切片 ID（用于防抖滞回） */
  readonly currentClipId?: string;
  /** 切换滞回代价，默认 0.16 */
  readonly switchHysteresis?: number;
  /** 躯干偏航连续性权重（pelvisYaw + spineYaw + chestYaw），默认 0.45；运球期间可加重至 1.4+ 杜绝旋转抽搐 */
  readonly yawContinuityWeight?: number;
  /** 切离当前切片时允许的最大躯干累计偏航跳变（rad），超限直接拒绝切换 */
  readonly maxYawJumpRad?: number;
}

export interface MotionMatchingResult {
  clip: CompiledMocapClip | null;
  entryPhase: number;
  entryFrame: number;
  totalCost: number;
  poseCost: number;
  trajectoryCost: number;
  contactCost: number;
  angVelCost: number;
}

export function createMotionMatchingResult(): MotionMatchingResult {
  return {
    clip: null,
    entryPhase: 0,
    entryFrame: 0,
    totalCost: Number.POSITIVE_INFINITY,
    poseCost: 0,
    trajectoryCost: 0,
    contactCost: 0,
    angVelCost: 0,
  };
}

export const SHARED_MOTION_MATCH_RESULT: MotionMatchingResult = createMotionMatchingResult();

interface InternalFrameCostScratch {
  total: number;
  pose: number;
  traj: number;
  contact: number;
  angVel: number;
  yawDiff: number;
}

const FRAME_COST_SCRATCH: InternalFrameCostScratch = {
  total: 0,
  pose: 0,
  traj: 0,
  contact: 0,
  angVel: 0,
  yawDiff: 0,
};

function loadCurrentPose16(pose: RigPose): void {
  for (let i = 0; i < 16; i++) {
    MM_CUR_POSE16[i] = pose[MM_POSE16_KEYS[i]];
  }
  MM_CUR_YAW3[0] = Number.isFinite(pose.pelvisYaw) ? pose.pelvisYaw : 0;
  MM_CUR_YAW3[1] = Number.isFinite(pose.spineYaw) ? pose.spineYaw : 0;
  MM_CUR_YAW3[2] = Number.isFinite(pose.chestYaw) ? pose.chestYaw : 0;
}

function loadCurrentAngVel6(angVel?: Partial<Record<keyof RigPose, number>>): boolean {
  if (!angVel) return false;
  let any = false;
  for (let i = 0; i < 6; i++) {
    const v = angVel[MM_ANGVEL6_KEYS[i]];
    if (v !== undefined && Number.isFinite(v)) {
      MM_CUR_ANGVEL6[i] = v;
      any = true;
    } else {
      MM_CUR_ANGVEL6[i] = 0;
    }
  }
  return any;
}

function loadDesiredTraj6(opts?: MotionMatchingEntryOpts): {
  hasVel: boolean;
  hasTraj: boolean;
  vx: number;
  vy: number;
  vz: number;
} {
  if (!opts) {
    return { hasVel: false, hasTraj: false, vx: 0, vy: 0, vz: 0 };
  }
  const hasVel =
    opts.desiredVelLocalX !== undefined ||
    opts.desiredVelLocalY !== undefined ||
    opts.desiredVelLocalZ !== undefined;
  const vx = Number.isFinite(opts.desiredVelLocalX) ? (opts.desiredVelLocalX as number) : 0;
  const vy = Number.isFinite(opts.desiredVelLocalY) ? (opts.desiredVelLocalY as number) : 0;
  const vz = Number.isFinite(opts.desiredVelLocalZ) ? (opts.desiredVelLocalZ as number) : 0;

  if (opts.desiredTrajM && opts.desiredTrajM.length >= 6) {
    for (let i = 0; i < 6; i++) {
      const v = opts.desiredTrajM[i];
      MM_DESIRED_TRAJ6[i] = Number.isFinite(v) ? v : 0;
    }
    return { hasVel, hasTraj: true, vx, vy, vz };
  }
  if (hasVel) {
    // 无显式轨迹时由局部速度线性前推 +200ms / +400ms / +600ms 轨迹用于对齐
    MM_DESIRED_TRAJ6[0] = vx * 0.2;
    MM_DESIRED_TRAJ6[1] = vz * 0.2;
    MM_DESIRED_TRAJ6[2] = vx * 0.4;
    MM_DESIRED_TRAJ6[3] = vz * 0.4;
    MM_DESIRED_TRAJ6[4] = vx * 0.6;
    MM_DESIRED_TRAJ6[5] = vz * 0.6;
    return { hasVel: true, hasTraj: true, vx, vy, vz };
  }
  return { hasVel: false, hasTraj: false, vx: 0, vy: 0, vz: 0 };
}

function evaluateClipFrameCost(
  clip: CompiledMocapClip,
  f: number,
  hasAngVel: boolean,
  hasVel: boolean,
  hasTraj: boolean,
  desVx: number,
  desVy: number,
  desVz: number,
  desiredContactMask: number | undefined,
  yawContinuityWeight: number,
  out: InternalFrameCostScratch
): void {
  const n = clip.frameCount;
  const q = clip.poseQ1000;
  const base = f * CHANNEL_COUNT;

  // 1. 16 通道全身姿态误差 + 3 轴躯干偏航连续性代价（pelvisYaw / spineYaw / chestYaw）
  let poseErrSq = 0;
  for (let j = 0; j < 16; j++) {
    const diff = q[base + MM_POSE16_INDICES[j]] * 0.001 - MM_CUR_POSE16[j];
    poseErrSq += diff * diff * MM_POSE16_WEIGHTS[j];
  }
  const dPy = Math.abs(q[base + PELVIS_YAW_IDX] * 0.001 - MM_CUR_YAW3[0]);
  const dSy = Math.abs(q[base + SPINE_YAW_IDX] * 0.001 - MM_CUR_YAW3[1]);
  const dCy = Math.abs(q[base + CHEST_YAW_IDX] * 0.001 - MM_CUR_YAW3[2]);
  const yawDiff = dPy + dSy + dCy;
  const poseCost = Math.sqrt(poseErrSq / 16) * 0.65 + yawDiff * yawContinuityWeight;

  // 2. 6 通道核心关节角速度连续性误差
  let angVelCost = 0;
  if (hasAngVel && n >= 2) {
    const fPrev = f > 0 ? f - 1 : 0;
    const fNext = f + 1 < n ? f + 1 : n - 1;
    const invDt = clip.fps / Math.max(1, fNext - fPrev);
    const bPrev = fPrev * CHANNEL_COUNT;
    const bNext = fNext * CHANNEL_COUNT;
    let avErrSq = 0;
    for (let j = 0; j < 6; j++) {
      const ch = MM_ANGVEL6_INDICES[j];
      const clipVel = (q[bNext + ch] - q[bPrev + ch]) * 0.001 * invDt;
      const d = clipVel - MM_CUR_ANGVEL6[j];
      avErrSq += d * d;
    }
    angVelCost = Math.sqrt(avErrSq / 6) * 0.085;
  }

  // 3. v2 根速度 + 200/400/600ms 未来轨迹对齐代价（v1 切片优雅降级至 avgSpeedMps）
  let trajCost = 0;
  if (hasVel || hasTraj) {
    const rv = clip.rootVelQ1000;
    const rt = clip.rootTrajMm;
    if (hasVel && rv && rv.length === n * 3) {
      const rb = f * 3;
      const dvx = rv[rb] * 0.001 - desVx;
      const dvy = rv[rb + 1] * 0.001 - desVy;
      const dvz = rv[rb + 2] * 0.001 - desVz;
      trajCost += Math.sqrt(dvx * dvx * 1.25 + dvy * dvy * 0.45 + dvz * dvz * 1.25) * 0.32;
    } else if (hasVel) {
      const desSpeed = Math.hypot(desVx, desVz);
      const clipSpd = clip.stgSignature?.avgSpeedMps ?? 0;
      trajCost += Math.abs(desSpeed - clipSpd) * 0.22;
    }
    if (hasTraj && rt && rt.length === n * 6) {
      const tb = f * 6;
      const dx2 = rt[tb] * 0.001 - MM_DESIRED_TRAJ6[0];
      const dz2 = rt[tb + 1] * 0.001 - MM_DESIRED_TRAJ6[1];
      const dx4 = rt[tb + 2] * 0.001 - MM_DESIRED_TRAJ6[2];
      const dz4 = rt[tb + 3] * 0.001 - MM_DESIRED_TRAJ6[3];
      const dx6 = rt[tb + 4] * 0.001 - MM_DESIRED_TRAJ6[4];
      const dz6 = rt[tb + 5] * 0.001 - MM_DESIRED_TRAJ6[5];
      const trajRms = Math.sqrt(
        (dx2 * dx2 + dz2 * dz2) * 1.4 +
          (dx4 * dx4 + dz4 * dz4) * 1.0 +
          (dx6 * dx6 + dz6 * dz6) * 0.7
      );
      trajCost += trajRms * 0.42;
    }
  }

  // 4. 接触图兼容性代价（当前帧 + 3 帧前瞻 ~100ms）
  let contactCost = 0;
  if (desiredContactMask !== undefined) {
    const cNow = clip.contactMask[f] ?? 0;
    const cSoon = clip.contactMask[Math.min(n - 1, f + 3)] ?? cNow;
    const footBits = CONTACT_BIT.L_FOOT_FLOOR | CONTACT_BIT.R_FOOT_FLOOR;
    const handBits = CONTACT_BIT.L_HAND_BALL | CONTACT_BIT.R_HAND_BALL;

    const wantFoot = (desiredContactMask & footBits) !== 0;
    const clipFootNow = (cNow & footBits) !== 0;
    const clipFootSoon = (cSoon & footBits) !== 0;
    if (wantFoot !== clipFootNow) contactCost += 0.16;
    if (wantFoot !== clipFootSoon) contactCost += 0.08;

    const wantLHand = (desiredContactMask & CONTACT_BIT.L_HAND_BALL) !== 0;
    const wantRHand = (desiredContactMask & CONTACT_BIT.R_HAND_BALL) !== 0;
    if ((desiredContactMask & handBits) !== 0) {
      if (wantLHand !== ((cNow & CONTACT_BIT.L_HAND_BALL) !== 0)) contactCost += 0.14;
      if (wantRHand !== ((cNow & CONTACT_BIT.R_HAND_BALL) !== 0)) contactCost += 0.14;
    }
  }

  out.pose = poseCost;
  out.angVel = angVelCost;
  out.traj = trajCost;
  out.contact = contactCost;
  out.yawDiff = yawDiff;
  out.total = poseCost + angVelCost + trajCost + contactCost;
}

/**
 * Motion Matching 2.0 / STG 切招选帧（零 GC，100% 向后兼容 2/3 参数旧调用）：
 * 在目标动作切入窗口 `[0, maxEntryWindow]` 内综合评估 16 通道姿态 + 角速度 + 局部根速度/未来轨迹 + 接触图兼容性，
 * 返回最优切入相位 `tNorm ∈ [0, maxEntryWindow]`。
 */
export function computeStgBestEntryPhase(
  currentPose: RigPose,
  targetClip: CompiledMocapClip,
  maxEntryWindow = 0.25,
  opts?: MotionMatchingEntryOpts
): number {
  const n = targetClip.frameCount;
  if (n <= 2) return 0;
  const maxFrame = Math.max(
    1,
    Math.min(n - 1, Math.floor((n - 1) * clamp(maxEntryWindow, 0, 1)))
  );
  loadCurrentPose16(currentPose);
  const hasAngVel = loadCurrentAngVel6(opts?.currentAngVel);
  const trajSpec = loadDesiredTraj6(opts);

  let bestFrame = 0;
  let bestCost = Number.POSITIVE_INFINITY;
  for (let f = 0; f <= maxFrame; f++) {
    evaluateClipFrameCost(
      targetClip,
      f,
      hasAngVel,
      trajSpec.hasVel,
      trajSpec.hasTraj,
      trajSpec.vx,
      trajSpec.vy,
      trajSpec.vz,
      opts?.desiredContactMask,
      0.45,
      FRAME_COST_SCRATCH
    );
    if (FRAME_COST_SCRATCH.total < bestCost) {
      bestCost = FRAME_COST_SCRATCH.total;
      bestFrame = f;
    }
  }

  return bestFrame / Math.max(1, n - 1);
}

/**
 * Motion Matching 2.0 候选切片检索（零 GC）：
 * 在候选切片列表（支持 `CompiledMocapClip[]` 或 `ResolvedMocapBinding[]`）上联合评分
 * 16 通道全身姿态 + 6 通道角速度 + v2 根速度/200-600ms 未来轨迹对齐 + 接触图兼容性 + 切招滞回，
 * 写入复用 `out` 对象并返回。
 */
export function selectMotionMatchedClip(
  candidates: readonly (CompiledMocapClip | ResolvedMocapBinding)[],
  query: MotionMatchingQuery,
  out: MotionMatchingResult = SHARED_MOTION_MATCH_RESULT
): MotionMatchingResult {
  out.clip = null;
  out.entryPhase = 0;
  out.entryFrame = 0;
  out.totalCost = Number.POSITIVE_INFINITY;
  out.poseCost = 0;
  out.trajectoryCost = 0;
  out.contactCost = 0;
  out.angVelCost = 0;

  if (!candidates || candidates.length === 0) return out;

  const maxWin = clamp(query.maxEntryWindow ?? 0.3, 0, 1);
  const hysteresis = query.switchHysteresis ?? 0.16;
  const yawWeight = query.yawContinuityWeight ?? 0.45;
  const maxYawJump = query.maxYawJumpRad;
  loadCurrentPose16(query.currentPose);
  const hasAngVel = loadCurrentAngVel6(query.currentAngVel);
  const trajSpec = loadDesiredTraj6(query);

  for (let c = 0; c < candidates.length; c++) {
    const raw = candidates[c];
    const clip = 'clip' in raw ? raw.clip : raw;
    if (!clip || clip.frameCount <= 0) continue;

    const n = clip.frameCount;
    const maxFrame =
      n <= 1 ? 0 : Math.max(0, Math.min(n - 1, Math.floor((n - 1) * maxWin)));
    const isSwitchingClip = Boolean(query.currentClipId && clip.id !== query.currentClipId);
    const switchPenalty = isSwitchingClip ? hysteresis : 0;

    for (let f = 0; f <= maxFrame; f++) {
      evaluateClipFrameCost(
        clip,
        f,
        hasAngVel,
        trajSpec.hasVel,
        trajSpec.hasTraj,
        trajSpec.vx,
        trajSpec.vy,
        trajSpec.vz,
        query.desiredContactMask,
        yawWeight,
        FRAME_COST_SCRATCH
      );
      if (isSwitchingClip && maxYawJump !== undefined && FRAME_COST_SCRATCH.yawDiff > maxYawJump) {
        continue;
      }
      const total = FRAME_COST_SCRATCH.total + switchPenalty;
      if (total < out.totalCost) {
        out.clip = clip;
        out.entryFrame = f;
        out.entryPhase = n <= 1 ? 0 : f / (n - 1);
        out.totalCost = total;
        out.poseCost = FRAME_COST_SCRATCH.pose;
        out.trajectoryCost = FRAME_COST_SCRATCH.traj;
        out.contactCost = FRAME_COST_SCRATCH.contact;
        out.angVelCost = FRAME_COST_SCRATCH.angVel;
      }
    }
  }

  return out;
}

/** 便捷入口：直接对指定篮球动作的全部已注册候选切片运行零 GC Motion Matching 2.0 */
export function selectMotionMatchedClipForAction(
  action: BasketballAction,
  query: MotionMatchingQuery,
  out: MotionMatchingResult = SHARED_MOTION_MATCH_RESULT
): MotionMatchingResult {
  const candidates = getMocapBindingsForAction(action);
  return selectMotionMatchedClip(candidates, query, out);
}

// 预分配复用缓冲供 proceduralAnimEngine.ts 热路径直接借用（零 GC）
export const SHARED_MOCAP_POSE_BUF: RigPose = createZeroPose();
export const SHARED_MOCAP_META_BUF: MocapSampleMeta = createMocapSampleMeta();

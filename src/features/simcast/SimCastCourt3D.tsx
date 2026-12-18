import React, { useEffect, useRef, useState } from 'react';
import * as THREE from 'three';
import { Camera, Lock, Maximize2, Minimize2, Sparkles, Unlock } from 'lucide-react';
import { cn } from '@/utils/cn';
import type { Team } from '@/domain';
import type { SimPlayCall, SimPossessionEvent } from '@/engine/simEngine';
import {
  COURT_LENGTH,
  COURT_WIDTH,
  distanceToHoopMeters,
  HOOP_X,
  HOOP_Y,
  worldToCourtX,
  worldToCourtY,
} from '@/engine/courtGeometry';
import {
  audit3DReleaseEvent,
  auditPlayersBounds,
  type Render3DFrameSample,
  type Render3DPlayerFrame,
} from '@/engine/engineAuditLog';
import {
  SPATIAL_DT,
  SPATIAL_HZ,
  type SpatialCalloutCue,
  type SpatialPossessionTimeline,
} from '@/engine/spatialMatchEngine';
import { resolveCanonicalBadgeId, TRAIT_CATALOG } from '@/data/cbaConstants';
import { BadgeEmblem2K } from '@/components/visuals/BadgeEmblem2K';
import {
  applyPlayerAppearanceDNA,
  applyPoseToRig,
  buildArticulatedRig,
  computeDribbleSpinOverlayYaw,
  createRigSpringState,
  createSharedRigGeometries,
  createZeroPose,
  disposeSharedRigGeometries,
  enforceGroundedFootContact,
  evaluateBasketballPose,
  snapRigSpringState,
  stepRigSprings,
  type ActionEvalInput,
  type ArticulatedRig,
  type BasketballAction,
} from './proceduralAnimEngine';
import {
  instantiateCameraRig,
  instantiateHead,
  instantiateHoopStanchion,
  instantiateInstancedBenchSet,
  instantiateJumbotronFrame,
  instantiateModularCalf,
  instantiateModularForearm,
  instantiateModularHair,
  instantiateModularHand,
  instantiateModularThigh,
  instantiateModularTorso,
  instantiateModularUpperArm,
  instantiateScorersTable,
  instantiateShorts,
  instantiateSneaker,
  loadScultaAssets,
  type ScultaAssetPack,
  type SculptedHairModuleKey,
} from './scultaAssetLoader';
import {
  createCgFaceTexture,
  loadPbrTexturePack,
  type PbrTexturePack,
} from './pbrPlayerTextures';
import {
  CONTACT_BIT,
  SHARED_MOTION_MATCH_RESULT,
  createMocapSampleMeta,
  getMocapClip,
  getMocapRuntimeStatus,
  loadMocapLibraries,
  sampleClipFingers,
  selectMotionMatchedClipForAction,
  subscribeMocapRuntimeStatus,
  type MocapRuntimeStatus,
  type MocapSampleMeta,
} from './mocapClipRuntime';
import {
  applyFiveFingerBallWrap,
  applyHeroAthleteBuild,
  applyHeroClothInertia,
  applyHeroExpression,
  applyHeroTeamUniform,
  applyHeroWrinkleFlex,
  createHeroSkinnedRigFromAsset,
  createLod1SkinnedRigFromAsset,
  preloadHeroAthleteAsset,
  preloadLod1AthleteAsset,
  setHeroShadowCasting,
  type FiveFingerBallWrapOpts,
  type HeroExpressionMood,
  type HeroSkinnedRig,
} from './heroSkinnedRig';
import {
  NBA_HEAD_ELLIPSOID,
  NBA_PELVIS_Y,
  NBA_TOE_GROUND_OFFSET,
} from './nbaSkeletonSpec';
import { createFootContactShadowPool } from './footContactShadows';
import { POSE_KEYS, type RigPose } from './rigPoseTypes';
import {
  applyBallTrackingGaze,
  applyCollisionRecoilToPose,
  applyFootRollAndLandingRebound,
  applySecondaryBioMotion,
  createEntityContactBioState,
  resetEntityContactBioState,
  solveCourtCollisionProxies,
  type BallTrackingGazeParams,
  type CollisionPlayerSample,
  type EntityContactBioState,
  type FootRollAndLandingParams,
  type SecondaryBioMotionParams,
} from './contactDrivenKinematics';
import {
  applyStarSignaturePoseModulation,
  resolveStarSignaturePack,
  type StarPoseModulationContext,
  type StarSignaturePack,
} from './starSignaturePacks';
import {
  HeroLodManager,
  MAX_HERO_LOD_SLOTS,
  computeMocapSamplePhase,
  createFiveFingerWrapPlan,
  resolveFiveFingerWrapPlan,
  syncHeroRigFromArticulatedRig,
  type HeroLodCandidateInput,
  type HeroLodFrameInput,
} from './heroLodManager';
import { attachHeadAppearanceNodes } from './rigAppearanceBuilder';
import {
  applyBallSurfaceHandIK,
  createDualFootLockState,
  createHandContactHysteresisState,
  resetDualFootLockState,
  resetHandContactHysteresisState,
  solveDualFootGroundedLegIK,
  type DualFootLegIKParams,
  type DualFootLockState,
  type HandContactHysteresisState,
} from './biomechanicsIK';
import {
  createPoseSearchState,
  evaluateContinuousPoseSearch,
  resetPoseSearchState,
  resolveActionTransitionConfig,
  type ActionTransitionConfig,
  type PoseSearchQuery,
  type PoseSearchResult,
  type PoseSearchState,
} from './poseSearch';
import {
  createRigQuatSpringState,
  snapRigQuatSpringState,
  stepAndApplyQuaternionInertializedRig,
  type RigQuatSpringState,
} from './quaternionInertialization';
import {
  resolvePlayerMotionPackage,
  resolveSignatureProfile,
} from './signatureProfiles';
import { BALL_RADIUS, evaluatePhysicsDribbleBall } from './motionPackages';
import {
  resolvePlayerAppearanceDNA,
  type FacialHairId,
  type HairStyleId,
} from './playerAppearanceDNA';
import {
  createBasketballTexture,
  createCourtCanvasTexture,
  createCourtRoughnessTexture,
  createJerseyTorsoTexture,
  createNumberSpriteTexture,
  createRefereeShirtTexture,
  createSpotlightPoolTexture,
} from './simcastTextures';
import {
  buildHoopAssembly,
  buildStadiumAtmosphere,
  createPersistentPlayer,
  type PersistentPlayer3D,
} from './simcastSceneBuilders';
import { resolveTeamArenaTheme } from './arenaThemes';
import {
  SIM_QUALITY_ORDER,
  SIM_QUALITY_PRESETS,
  createAutoDowngradeState,
  downgradeQualityTier,
  resolveInitialQualityTier,
  stepAutoDowngradeClock,
  type SimQualityTier,
} from './qualityTiers';
import {
  buildBroadcastLightingRig,
  createContactShadowTexture,
  enablePrimaryRigShadows,
  enablePropShadows,
} from './lightingAndPostFx';
import {
  createCameraDirectorOutput,
  evaluateCameraDirector,
  isCameraSightlineOccluded,
  type CameraDirectorInput,
  type ReplayCameraCut,
} from './cameraDirector';
import {
  SimCastVisualAuditTracker,
  evaluateFocusScreenFraming,
  evaluateForegroundPlayerAreaPct,
  sampleWebGLCanvasPixelMetrics,
  shouldSampleInRafPixelMetrics,
  type FocusScreenFramingResult,
  type InRafPixelSampleGateInput,
  type PixelLuminanceMetrics,
} from './visualAudit';

export type SimCameraMode = 'broadcast' | 'director' | '2k-cam' | 'closeup' | 'tactical';

interface SimCastCourt3DProps {
  event: SimPossessionEvent;
  /** FM 行业标准 20Hz 权威空间时间轴（唯一空间真相源：Three.js 仅做纯表现插值渲染，Sim↔3D 0.00m 偏差！） */
  spatialPossession?: SpatialPossessionTimeline;
  homeTeam: Team;
  awayTeam: Team;
  /** 当前联盟赛季年份（驱动 1980s 超短裤 / 2000s 宽大球裤 / 现代修身球裤与年代护具建模） */
  seasonYear?: number;
  playing: boolean;
  /** 连续时间倍率：1.0 直播 / 2.0 流畅 / 4.0 快节奏 / 12.0 极速 */
  timeScale: number;
  awayGrade: string;
  homeGrade: string;
  /** 是否处于 2K27 即时慢镜回放模式 */
  replayMode?: boolean;
  /** 回放触发序号（递增即可重复重放同一回合） */
  replayNonce?: number;
  /** 退出回放返回直播回调 */
  onExitReplay?: () => void;
  /** 外部快捷键循环切换机位信号 */
  cameraCycleSignal?: number;
  /** 投篮入网 / 打铁 / 封盖 / 生断物理命中瞬间回调 */
  onPlayImpact?: (eventIndex: number) => void;
  /** 犯规吹哨瞬间回调 */
  onFoulWhistle?: (eventIndex: number) => void;
  /** 第 1 罚命中/偏出瞬间回调 */
  onFreeThrowShot?: (eventIndex: number, made: boolean) => void;
  /** 脚踝终结变向触发瞬间回调 */
  onAnkleBreak?: (eventIndex: number) => void;
  /** 当前回合是否已揭晓结果（避免徽章胶囊在投篮出手前剧透） */
  isRevealed?: boolean;
  /** 当前回合平滑收尾后回调 */
  onPossessionComplete?: (eventIndex: number) => void;
  /** 实时 24s/14s 进攻计时器整秒变化回调 */
  onShotClockTick?: (seconds: number) => void;
  /** 实时 3D 渲染验证采样回调（校验 3D 网格与 20Hz 权威空间引擎 0.00m 零漂移） */
  onAuditSample?: (sample: Render3DFrameSample) => void;
  /** 是否处于全幅影院模式（隐藏右侧数据栏，3D 舞台扩展至 ≥ 1180×600） */
  cinemaMode?: boolean;
  /** 切换影院模式回调 */
  onToggleCinemaMode?: () => void;
  /** 视觉回归审计专用：切回指定回合索引以便冻结复现同一帧 */
  onAuditSeekEvent?: (eventIndex: number) => void;
}

const PLAY_CALL_LABELS: Record<SimPlayCall, string> = {
  'fast-break': '转换快攻 · FAST BREAK',
  'second-chance': '前场二次进攻 · 2ND CHANCE',
  'pick-and-roll': '高位挡拆 · PICK & ROLL',
  'five-out-motion': '五外传切 · 5-OUT MOTION',
  'horns-set': '牛角战术 · HORNS SET',
  'iso-drive': '拉开单打 · ISO DRIVE',
  'post-up': '低位背打 · POST UP',
  'free-throws': '罚球线 · FREE THROWS',
};

interface BroadcastCallout {
  text: string;
  tone: 'gold' | 'green' | 'red' | 'cyan' | 'orange' | 'purple';
}

export type EntityRenderTier = 'hero-lod0' | 'lod1' | 'modular';

export interface EntityRenderVisibilityPlan {
  readonly tier: EntityRenderTier;
  readonly heroVisible: boolean;
  readonly lod1Visible: boolean;
  readonly modularVisible: boolean;
}

/**
 * Pure 3-tier mutual-exclusivity resolver for on-court athlete rendering:
 * - `'hero-lod0'`: Promoted focus/ball-handler entity with active 43-bone Hero LOD0 slot
 * - `'lod1'`: Lightweight 23-bone Court LOD1 continuous SkinnedMesh (`court-athlete-lod1.glb`)
 * - `'modular'`: Graceful ArticulatedRig fallback before LOD1 resolves or on fetch failure
 */
export function resolveEntityRenderTier(
  hasHeroSlot: boolean,
  hasLod1Rig: boolean
): EntityRenderTier {
  if (hasHeroSlot) return 'hero-lod0';
  if (hasLod1Rig) return 'lod1';
  return 'modular';
}

/**
 * Strict visibility flags derived from `EntityRenderTier` (exact 1 of 3 visible, zero double rendering).
 */
export function resolveEntityVisibilityFlags(
  tier: EntityRenderTier
): EntityRenderVisibilityPlan {
  return {
    tier,
    heroVisible: tier === 'hero-lod0',
    lod1Visible: tier === 'lod1',
    modularVisible: tier === 'modular',
  };
}

/**
 * Check whether a `SpatialCalloutCue` has expired at `playbackSec` via `endSec` or `durationSec`.
 */
export function isCalloutCueExpired(
  cue: SpatialCalloutCue,
  playbackSec: number
): boolean {
  if (cue.endSec !== undefined && playbackSec > cue.endSec) {
    return true;
  }
  if (cue.durationSec !== undefined && playbackSec > cue.timeSec + cue.durationSec) {
    return true;
  }
  return false;
}

/**
 * Resolve the currently active broadcast callout cue at `playbackSec` (zero-GC).
 * Returns `null` when no cue has started yet or when the latest triggered cue has expired
 * (`endSec` or `timeSec + durationSec`), ensuring dead-ball banners clear before live shots.
 */
export function resolveActiveCalloutCue(
  cues: readonly SpatialCalloutCue[],
  playbackSec: number
): SpatialCalloutCue | null {
  if (!cues || cues.length === 0 || !Number.isFinite(playbackSec)) {
    return null;
  }
  let latestCue: SpatialCalloutCue | null = null;
  for (let i = 0; i < cues.length; i++) {
    const cue = cues[i];
    if (playbackSec >= cue.timeSec) {
      if (!latestCue || cue.timeSec >= latestCue.timeSec) {
        latestCue = cue;
      }
    }
  }
  if (!latestCue) return null;
  return isCalloutCueExpired(latestCue, playbackSec) ? null : latestCue;
}

export interface SimCastAuditControlApi {
  setCameraMode: (mode: SimCameraMode) => void;
  setQualityTier: (tier: SimQualityTier, auto?: boolean) => void;
  freezeAtSec: (sec: number) => void;
  unfreeze: () => void;
  setCinemaMode?: (enabled: boolean) => void;
  seekEventIndex?: (eventIndex: number) => void;
}

declare global {
  interface Window {
    __SIMCAST_AUDIT_CONTROL__?: SimCastAuditControlApi;
  }
}

const CALLOUT_TONE_CLASSES: Readonly<Record<BroadcastCallout['tone'], string>> = {
  red: 'bg-[#7F1D1D]/90 border-[#F87171]/75 text-[#FEE2E2]',
  orange: 'bg-[#7C2D12]/90 border-[#FB923C]/75 text-[#FFEDD5]',
  cyan: 'bg-[#0C4A6E]/90 border-[#38BDF8]/75 text-[#E0F2FE]',
  green: 'bg-[#064E3B]/90 border-[#34D399]/75 text-[#D1FAE5]',
  purple: 'bg-[#4C1D95]/90 border-[#C084FC]/75 text-[#F3E8FF]',
  gold: 'bg-[#713F12]/90 border-[#FACC15]/75 text-[#FEF08A]',
};

const BADGE_TIER_CLASSES: Readonly<Record<string, string>> = {
  legend: 'bg-[#7F1D1D]/90 text-[#FEF2F2] border-[#FB7185]',
  hof: 'bg-[#581C87]/90 text-[#F3E8FF] border-[#C084FC]',
  gold: 'bg-[#713F12]/90 text-[#FEF9C3] border-[#FACC15]',
  silver: 'bg-[#1E293B]/90 text-[#F1F5F9] border-[#94A3B8]',
  bronze: 'bg-[#431407]/90 text-[#FFEDD5] border-[#D97706]',
};

function courtStageContainerClass(cinemaMode: boolean): string {
  return cn(
    'relative w-full bg-[#070A12] overflow-hidden',
    cinemaMode ? 'h-full min-h-[420px]' : 'aspect-[16/9] max-h-[46vh] xl:max-h-[50vh]'
  );
}

function wrapDeltaAngle(target: number, current: number): number {
  let d = target - current;
  while (d > Math.PI) d -= Math.PI * 2;
  while (d < -Math.PI) d += Math.PI * 2;
  return d;
}

function wrapAnglePi(rad: number): number {
  if (!Number.isFinite(rad)) return 0;
  let a = (rad + Math.PI) % (Math.PI * 2);
  if (a < 0) a += Math.PI * 2;
  return a - Math.PI;
}

interface SculptedHairTransformConfig {
  readonly key: SculptedHairModuleKey;
  readonly sx: number;
  readonly sy: number;
  readonly sz: number;
  readonly oy: number;
  readonly oz: number;
}

const SCULPTED_HAIR_CONFIGS: Readonly<Record<Exclude<HairStyleId, 'bald'>, SculptedHairTransformConfig>> = {
  buzz: { key: 'fade', sx: 0.98, sy: 0.88, sz: 0.98, oy: -0.008, oz: 0 },
  'short-fade': { key: 'fade', sx: 1.0, sy: 1.0, sz: 1.0, oy: 0, oz: 0 },
  'high-top': { key: 'fade', sx: 0.96, sy: 1.15, sz: 0.96, oy: 0.012, oz: 0 },
  'receding-vet': { key: 'fade', sx: 0.98, sy: 0.92, sz: 0.92, oy: -0.004, oz: -0.022 },
  manbun: { key: 'fade', sx: 0.98, sy: 0.95, sz: 1.05, oy: 0, oz: -0.018 },
  afro: { key: 'afro', sx: 1.0, sy: 1.0, sz: 1.0, oy: 0, oz: 0 },
  'curly-mop': { key: 'afro', sx: 0.94, sy: 0.92, sz: 0.95, oy: -0.006, oz: 0.006 },
  dreadlocks: { key: 'dreads', sx: 1.0, sy: 1.0, sz: 1.0, oy: 0, oz: 0 },
  cornrows: { key: 'dreads', sx: 0.97, sy: 0.82, sz: 0.95, oy: 0.016, oz: 0 },
  'long-flow': { key: 'long-flow', sx: 1.0, sy: 1.0, sz: 1.0, oy: 0, oz: 0 },
  'side-part': { key: 'long-flow', sx: 0.98, sy: 0.94, sz: 0.96, oy: 0.004, oz: 0.004 },
};

export const SKINNED_HEAD_CENTER_Y = NBA_HEAD_ELLIPSOID.centerY;

/**
 * Calibrated anatomical fit constants mapping legacy modular 0.185m-sphere head accessories
 * (`attachHeadAppearanceNodes`: beards, goggles, fallback hair) onto the 8.1-head `NBA_HEAD_ELLIPSOID`
 * (`rx=0.088, ry=0.122, rz=0.102`, centered at `y=+0.132` on `Head` bone).
 */
export const SKINNED_HEAD_ACCESSORY_FIT = {
  scaleX: 0.52,
  scaleY: 0.68,
  scaleZ: 0.575,
  pivotOffsetY: NBA_HEAD_ELLIPSOID.centerY - 0.212 * 0.68,
} as const;

/**
 * Calibrated anatomical fit constants for Sculta sculpted hair GLBs mounted on `HeroHead` / `Lod1Head`.
 * Maps sculpted hair cleanly onto the 8.1-head `NBA_HEAD_ELLIPSOID` (`0.088 × 0.122 × 0.102`, crown `y=+0.254`)
 * with 0 upper-scalp pokes across all 11 hairstyles and zero mushroom-cap side overhang.
 */
export const SKINNED_SCULPTED_HAIR_FIT = {
  mountY: 0.002,
  scaleX: 0.62,
  scaleY: 0.68,
  scaleZ: 0.65,
  minStyleScaleY: 0.96,
  maxStyleScaleY: 1.06,
  minStyleScaleZ: 0.95,
  minOffsetY: 0.0,
  maxOffsetY: 0.004,
  minOffsetZ: -0.006,
} as const;

/**
 * Compute calibrated sculpted hair transform for `HeroHead` / `Lod1Head` so low-cut styles
 * (`buzz`, `receding-vet`) never dip below the `y=+0.254` cranium crown and high-top styles stay aligned.
 */
export function resolveSkinnedSculptedHairTransform(
  hairStyle: Exclude<HairStyleId, 'bald'>
): SculptedHairTransformConfig {
  const cfg = SCULPTED_HAIR_CONFIGS[hairStyle];
  return {
    key: cfg.key,
    sx: cfg.sx,
    sy: THREE.MathUtils.clamp(
      cfg.sy,
      SKINNED_SCULPTED_HAIR_FIT.minStyleScaleY,
      SKINNED_SCULPTED_HAIR_FIT.maxStyleScaleY
    ),
    sz: Math.max(SKINNED_SCULPTED_HAIR_FIT.minStyleScaleZ, cfg.sz),
    oy: THREE.MathUtils.clamp(
      cfg.oy,
      SKINNED_SCULPTED_HAIR_FIT.minOffsetY,
      SKINNED_SCULPTED_HAIR_FIT.maxOffsetY
    ),
    oz: Math.max(SKINNED_SCULPTED_HAIR_FIT.minOffsetZ, cfg.oz),
  };
}

/**
 * Shot clock should synchronize on both live playback and deterministic frozen audit frames.
 */
export function shouldSyncShotClock(playing: boolean, isAuditFrozen: boolean): boolean {
  return playing || isAuditFrozen;
}

export interface ActiveSculptedHairSlot {
  style: HairStyleId | null;
  group: THREE.Group | null;
  fallbackDetached: boolean;
}

const SCRATCH_HAIR_SCALE = new THREE.Vector3();
const SCRATCH_MOD_EULER_PRE = new THREE.Euler(0, 0, 0, 'XYZ');
const SCRATCH_MOD_EULER_POST = new THREE.Euler(0, 0, 0, 'XYZ');
const SCRATCH_MOD_QUAT_PRE = new THREE.Quaternion();
const SCRATCH_MOD_QUAT_POST = new THREE.Quaternion();
const SCRATCH_MOD_QUAT_DELTA = new THREE.Quaternion();

interface MutableCollisionPlayerSample {
  x: number;
  y: number;
  z: number;
  facingYaw: number;
  teamSide: 'home' | 'away';
  heightScale: number;
  torsoWidth: number;
  weightKg?: number;
  strengthRating?: number;
  action?: BasketballAction;
  bioState: EntityContactBioState;
}

interface MutableStarPoseModulationContext {
  pack: StarSignaturePack;
  action: BasketballAction;
  progress: number;
  timeSec: number;
  dribblePhase: number;
  weight: number;
}

/**
 * Derive M4b Hero facial expression mood cleanly from active basketball action (zero-GC).
 */
export function deriveHeroExpressionMood(action: BasketballAction): HeroExpressionMood {
  if (action === 'celebrate') return 'celebrate';
  if (action === 'foul-call' || action === 'stumble') return 'frustrated';
  if (
    action.startsWith('dunk-') ||
    action.startsWith('block-') ||
    action === 'rim-contact-finish' ||
    action.startsWith('contact-bump-') ||
    action === 'contact-screen-hit' ||
    action === 'post-backdown' ||
    action === 'post-defend' ||
    action === 'rebound-boxout' ||
    action === 'rebound-snatch'
  ) {
    return 'intense';
  }
  if (
    action.startsWith('shoot-') ||
    action.startsWith('dribble-') ||
    action === 'defense-slide' ||
    action.startsWith('layup-')
  ) {
    return 'focus';
  }
  return 'neutral';
}

/**
 * Reset M4b cloth inertia spring state cleanly on possession cuts, timeline seeks, or Hero slot swaps.
 */
export function resetHeroClothInertiaState(hero: HeroSkinnedRig): void {
  const st = hero.clothInertia;
  st.swayX = 0;
  st.swayZ = 0;
  st.hemLiftY = 0;
  st.velX = 0;
  st.velZ = 0;
  st.velY = 0;
  st.appliedSwayX = 0;
  st.appliedSwayZ = 0;
  st.appliedHemLiftY = 0;
}

function isSignatureFingerAction(action: BasketballAction): boolean {
  return (
    action.startsWith('shoot-') ||
    action.startsWith('dribble-') ||
    action.startsWith('layup-') ||
    action.startsWith('dunk-') ||
    action.startsWith('block-') ||
    action === 'rim-contact-finish' ||
    action === 'defense-slide' ||
    action === 'post-defend' ||
    action === 'rebound-boxout' ||
    action === 'celebrate' ||
    action === 'foul-call' ||
    action === 'stumble'
  );
}

function copyRigPoseInPlace(dst: RigPose, src: RigPose): void {
  for (let i = 0; i < POSE_KEYS.length; i++) {
    const k = POSE_KEYS[i];
    dst[k] = src[k];
  }
}

function applyBallJointDelta(
  pivot: THREE.Object3D,
  preX: number,
  preY: number,
  preZ: number,
  postX: number,
  postY: number,
  postZ: number
): void {
  if (Math.abs(postX - preX) + Math.abs(postY - preY) + Math.abs(postZ - preZ) <= 1e-6) {
    return;
  }
  SCRATCH_MOD_EULER_PRE.set(preX, preY, preZ, 'XYZ');
  SCRATCH_MOD_EULER_POST.set(postX, postY, postZ, 'XYZ');
  SCRATCH_MOD_QUAT_PRE.setFromEuler(SCRATCH_MOD_EULER_PRE);
  SCRATCH_MOD_QUAT_POST.setFromEuler(SCRATCH_MOD_EULER_POST);
  // qDelta = qPre^-1 * qPost -> exact qPost when pivot.quaternion === qPre, preserving SO(3) inertialization
  SCRATCH_MOD_QUAT_DELTA.copy(SCRATCH_MOD_QUAT_PRE).invert().multiply(SCRATCH_MOD_QUAT_POST);
  pivot.quaternion.multiply(SCRATCH_MOD_QUAT_DELTA).normalize();
}

/**
 * Propagate post-SO(3) M4a + M3a pose modulations onto `ArticulatedRig` with zero per-frame GC:
 * - Writes all scalar/hinge channels directly from `postPose`
 * - Composes exact quaternion deltas (`qPre^-1 * qPost`) onto the 7 SO(3) ball joints so
 *   M1 SO(3) inertialization is preserved without drift while M4a/M3a offsets apply accurately.
 */
export function applyPostModulationToArticulatedRig(
  rig: ArticulatedRig,
  prePose: RigPose,
  postPose: RigPose
): void {
  rig.pelvisPivot.position.x = postPose.pelvisX;
  rig.pelvisPivot.position.y = NBA_PELVIS_Y + postPose.pelvisY;
  applyBallJointDelta(
    rig.pelvisPivot,
    prePose.pelvisPitch,
    prePose.pelvisYaw,
    prePose.pelvisRoll,
    postPose.pelvisPitch,
    postPose.pelvisYaw,
    postPose.pelvisRoll
  );
  applyBallJointDelta(
    rig.spinePivot,
    prePose.spinePitch * 0.55,
    prePose.spineYaw * 0.45,
    prePose.spineRoll * 0.5,
    postPose.spinePitch * 0.55,
    postPose.spineYaw * 0.45,
    postPose.spineRoll * 0.5
  );
  applyBallJointDelta(
    rig.chestPivot,
    prePose.spinePitch * 0.45 + prePose.chestPitch,
    prePose.spineYaw * 0.55 + prePose.chestYaw,
    prePose.spineRoll * 0.5 + prePose.chestRoll,
    postPose.spinePitch * 0.45 + postPose.chestPitch,
    postPose.spineYaw * 0.55 + postPose.chestYaw,
    postPose.spineRoll * 0.5 + postPose.chestRoll
  );

  rig.neckPivot.rotation.set(0, postPose.neckYaw, 0);
  rig.headPivot.rotation.set(postPose.headPitch, postPose.headYaw, 0);

  rig.leftClaviclePivot.rotation.set(0, 0, postPose.lClavicleZ);
  rig.rightClaviclePivot.rotation.set(0, 0, postPose.rClavicleZ);

  applyBallJointDelta(
    rig.leftShoulderPivot,
    prePose.lShoulderX,
    prePose.lShoulderY,
    prePose.lShoulderZ,
    postPose.lShoulderX,
    postPose.lShoulderY,
    postPose.lShoulderZ
  );
  rig.leftElbowPivot.rotation.set(postPose.lElbowX, 0, 0);
  rig.leftForearmTwistPivot.rotation.set(0, postPose.lForearmY, 0);
  rig.leftWristPivot.rotation.set(postPose.lWristX, 0, postPose.lWristZ);
  rig.leftFingersPivot.rotation.set(postPose.lFingerCurl, 0, 0);

  applyBallJointDelta(
    rig.rightShoulderPivot,
    prePose.rShoulderX,
    prePose.rShoulderY,
    prePose.rShoulderZ,
    postPose.rShoulderX,
    postPose.rShoulderY,
    postPose.rShoulderZ
  );
  rig.rightElbowPivot.rotation.set(postPose.rElbowX, 0, 0);
  rig.rightForearmTwistPivot.rotation.set(0, postPose.rForearmY, 0);
  rig.rightWristPivot.rotation.set(postPose.rWristX, 0, postPose.rWristZ);
  rig.rightFingersPivot.rotation.set(postPose.rFingerCurl, 0, 0);

  applyBallJointDelta(
    rig.leftHipPivot,
    prePose.lHipX,
    prePose.lHipY,
    prePose.lHipZ,
    postPose.lHipX,
    postPose.lHipY,
    postPose.lHipZ
  );
  rig.leftKneePivot.rotation.set(Math.max(0, postPose.lKneeX), 0, 0);
  rig.leftAnklePivot.rotation.set(postPose.lAnkleX, 0, postPose.lAnkleZ);
  rig.leftToePivot.rotation.set(postPose.lToeX, 0, 0);

  applyBallJointDelta(
    rig.rightHipPivot,
    prePose.rHipX,
    prePose.rHipY,
    prePose.rHipZ,
    postPose.rHipX,
    postPose.rHipY,
    postPose.rHipZ
  );
  rig.rightKneePivot.rotation.set(Math.max(0, postPose.rKneeX), 0, 0);
  rig.rightAnklePivot.rotation.set(postPose.rAnkleX, 0, postPose.rAnkleZ);
  rig.rightToePivot.rotation.set(postPose.rToeX, 0, 0);
}

/**
 * 按需挂载单套 Sculta 雕塑发型：
 * - 首次接入时从 headPivot 彻底卸除全部 11 组程序化回退发型节点（不销毁共享几何体）
 * - 每名球员仅挂载当前 appearanceDNA.hairStyle 对应的 1 组雕塑发型（光头挂 0 组），消除 100+ 隐藏子树！
 * - 换人/发型变化时安全卸除旧发型并热挂新发型（几何为 scultaShared、材质为 rig.appearance.hairMat，零误销毁）
 */
export function syncRigSculptedHairOnDemand(
  rig: ArticulatedRig,
  slot: ActiveSculptedHairSlot,
  hairStyle: HairStyleId,
  pack: ScultaAssetPack
): void {
  if (!slot.fallbackDetached) {
    for (const oldNode of Object.values(rig.appearance.hairNodes)) {
      oldNode.visible = false;
      oldNode.removeFromParent();
    }
    slot.fallbackDetached = true;
  }

  if (slot.style === hairStyle && (hairStyle === 'bald' || slot.group !== null)) {
    if (slot.group) slot.group.visible = true;
    return;
  }

  if (slot.group) {
    slot.group.removeFromParent();
    slot.group = null;
  }

  if (hairStyle !== 'bald') {
    const cfg = resolveSkinnedSculptedHairTransform(hairStyle);
    const sculpted = instantiateModularHair(pack, cfg.key, rig.appearance.hairMat);
    sculpted.scale.multiply(
      SCRATCH_HAIR_SCALE.set(
        cfg.sx * SKINNED_SCULPTED_HAIR_FIT.scaleX,
        cfg.sy * SKINNED_SCULPTED_HAIR_FIT.scaleY,
        cfg.sz * SKINNED_SCULPTED_HAIR_FIT.scaleZ
      )
    );
    sculpted.position.set(
      0,
      SKINNED_SCULPTED_HAIR_FIT.mountY + cfg.oy * SKINNED_SCULPTED_HAIR_FIT.scaleY,
      cfg.oz * SKINNED_SCULPTED_HAIR_FIT.scaleZ
    );
    sculpted.visible = true;
    rig.headSlot.add(sculpted);
    slot.group = sculpted;
  }

  slot.style = hairStyle;
}

/**
 * NBA 2K27 / FM 3D 标准纯表现渲染器（Pure Presentation & Interpolation Layer）
 * - 彻底移除重复 Steering AI 与路线猜演逻辑：所有 10 名球员与篮球坐标 100% 忠实插值自 20Hz 权威 SpatialPossessionTimeline
 * - 完整保留 24 关节组合式建模、35 通道临界阻尼弹簧、2-Bone Arm IK、接地脚锁、NBA 2K 10 运球风格/8 运球包/36 投篮包、Sculta 资产、5 机位与广播 VFX
 */
export const SimCastCourt3D: React.FC<SimCastCourt3DProps> = React.memo(({
  event,
  spatialPossession,
  homeTeam,
  awayTeam,
  seasonYear = 2026,
  playing,
  timeScale,
  awayGrade,
  homeGrade,
  replayMode = false,
  replayNonce = 0,
  onExitReplay,
  cameraCycleSignal = 0,
  onPlayImpact,
  onFoulWhistle,
  onFreeThrowShot,
  onAnkleBreak,
  isRevealed = true,
  onPossessionComplete,
  onShotClockTick,
  onAuditSample,
  cinemaMode = false,
  onToggleCinemaMode,
  onAuditSeekEvent,
}) => {
  const mountRef = useRef<HTMLDivElement>(null);
  const [cameraMode, setCameraMode] = useState<SimCameraMode>('broadcast');
  const [qualityTier, setQualityTier] = useState<SimQualityTier>(() => resolveInitialQualityTier());
  const [autoQualityEnabled, setAutoQualityEnabled] = useState<boolean>(true);
  const [qualityNotice, setQualityNotice] = useState<{
    fromTier: SimQualityTier;
    toTier: SimQualityTier;
  } | null>(null);
  const [webglFailed, setWebglFailed] = useState(false);
  const [slowMoBadge, setSlowMoBadge] = useState(false);
  const [callout, setCallout] = useState<BroadcastCallout | null>(null);
  const [liveBeatLabel, setLiveBeatLabel] = useState<string | null>(null);
  const [motionHudLabel, setMotionHudLabel] = useState<string | null>(null);
  const [mocapStatus, setMocapStatus] = useState<MocapRuntimeStatus>(() => getMocapRuntimeStatus());
  const [activeReplayCut, setActiveReplayCut] = useState<ReplayCameraCut | null>(null);

  useEffect(() => {
    setMocapStatus(getMocapRuntimeStatus());
    return subscribeMocapRuntimeStatus(setMocapStatus);
  }, []);

  const prevCycleSigRef = useRef(cameraCycleSignal);
  useEffect(() => {
    if (cameraCycleSignal !== prevCycleSigRef.current) {
      prevCycleSigRef.current = cameraCycleSignal;
      const order: SimCameraMode[] = ['broadcast', 'director', '2k-cam', 'closeup', 'tactical'];
      setCameraMode((prev) => order[(order.indexOf(prev) + 1) % order.length]);
    }
  }, [cameraCycleSignal]);

  const eventRef = useRef(event);
  const spatialRef = useRef(spatialPossession);
  const seasonYearRef = useRef(seasonYear);
  const playingRef = useRef(playing);
  const timeScaleRef = useRef(timeScale);
  const camModeRef = useRef<SimCameraMode>(cameraMode);
  const qualityTierRef = useRef<SimQualityTier>(qualityTier);
  const autoQualityRef = useRef<boolean>(autoQualityEnabled);
  const auditFreezeSecRef = useRef<number | null>(null);
  const cinemaModeRef = useRef<boolean>(cinemaMode);
  const onToggleCinemaRef = useRef(onToggleCinemaMode);
  const onAuditSeekEventRef = useRef(onAuditSeekEvent);
  const replayModeRef = useRef(replayMode);
  const replayNonceRef = useRef(replayNonce);
  const isRevealedRef = useRef(isRevealed);
  const onImpactRef = useRef(onPlayImpact);
  const onFoulWhistleRef = useRef(onFoulWhistle);
  const onFreeThrowShotRef = useRef(onFreeThrowShot);
  const onAnkleBreakRef = useRef(onAnkleBreak);
  const onCompleteRef = useRef(onPossessionComplete);
  const onShotClockRef = useRef(onShotClockTick);
  const onAuditSampleRef = useRef(onAuditSample);

  eventRef.current = event;
  spatialRef.current = spatialPossession;
  seasonYearRef.current = seasonYear;
  playingRef.current = playing;
  timeScaleRef.current = timeScale;
  camModeRef.current = cameraMode;
  qualityTierRef.current = qualityTier;
  autoQualityRef.current = autoQualityEnabled;
  cinemaModeRef.current = cinemaMode;
  onToggleCinemaRef.current = onToggleCinemaMode;
  onAuditSeekEventRef.current = onAuditSeekEvent;
  replayModeRef.current = replayMode;
  replayNonceRef.current = replayNonce;
  isRevealedRef.current = isRevealed;
  onImpactRef.current = onPlayImpact;
  onFoulWhistleRef.current = onFoulWhistle;
  onFreeThrowShotRef.current = onFreeThrowShot;
  onAnkleBreakRef.current = onAnkleBreak;
  onCompleteRef.current = onPossessionComplete;
  onShotClockRef.current = onShotClockTick;
  onAuditSampleRef.current = onAuditSample;

  const fallbackImpactDoneRef = useRef(false);
  const fallbackProgressRef = useRef<{ ev: SimPossessionEvent | null; nonce: number; ratio: number }>({
    ev: null,
    nonce: -1,
    ratio: 0,
  });

  // WebGL 降级模式：严格按权威时间轴节拍推进（每个回合/每次回放仅触发 1 次 onPlayImpact，杜绝双触发！）
  useEffect(() => {
    if (!webglFailed) return;
    setSlowMoBadge(false);
    const isFreshTrigger =
      fallbackProgressRef.current.ev !== event || fallbackProgressRef.current.nonce !== replayNonce;
    if (isFreshTrigger) {
      fallbackProgressRef.current = { ev: event, nonce: replayNonce, ratio: 0 };
      fallbackImpactDoneRef.current = false;
      onShotClockRef.current?.(event.shotClockStart ?? 24);
    }
    if (!playing) return;

    const baseSec = spatialPossession?.durationSec ?? 3.1;
    const impactRatio = spatialPossession
      ? Math.min(0.92, Math.max(0.4, spatialPossession.tImpactSec / Math.max(0.2, spatialPossession.durationSec)))
      : 0.78;
    const scaledMs = Math.max(140, (baseSec * 1000) / Math.max(0.5, timeScale));
    const startRatio = fallbackProgressRef.current.ratio;
    const startedAt = performance.now();

    let impactTimer: number | null = null;
    if (!fallbackImpactDoneRef.current && startRatio < impactRatio) {
      impactTimer = window.setTimeout(() => {
        if (!fallbackImpactDoneRef.current) {
          fallbackImpactDoneRef.current = true;
          onShotClockRef.current?.(event.shotClockRemaining ?? 6);
          onImpactRef.current?.(event.index);
        }
      }, Math.max(10, Math.round(scaledMs * (impactRatio - startRatio))));
    }

    const completeTimer = window.setTimeout(() => {
      if (!fallbackImpactDoneRef.current) {
        fallbackImpactDoneRef.current = true;
        onShotClockRef.current?.(event.shotClockRemaining ?? 6);
        onImpactRef.current?.(event.index);
      }
      fallbackProgressRef.current = { ev: event, nonce: replayNonce, ratio: 1 };
      onCompleteRef.current?.(event.index);
    }, Math.max(20, Math.round(scaledMs * (1 - startRatio))));

    return () => {
      const elapsedRatio = (performance.now() - startedAt) / scaledMs;
      fallbackProgressRef.current = {
        ev: event,
        nonce: replayNonce,
        ratio: Math.min(0.99, startRatio + Math.max(0, elapsedRatio)),
      };
      if (impactTimer !== null) window.clearTimeout(impactTimer);
      window.clearTimeout(completeTimer);
    };
  }, [webglFailed, playing, event, spatialPossession, timeScale, replayMode, replayNonce]);

  useEffect(() => {
    const container = mountRef.current;
    if (!container) return;

    let renderer: THREE.WebGLRenderer | null = null;
    try {
      renderer = new THREE.WebGLRenderer({
        antialias: true,
        alpha: false,
        powerPreference: 'high-performance',
      });
    } catch {
      setWebglFailed(true);
      return;
    }

    const initialPreset = SIM_QUALITY_PRESETS[qualityTierRef.current];
    const w = container.clientWidth || 640;
    const h = container.clientHeight || 360;
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, initialPreset.maxPixelRatio));
    renderer.setSize(w, h, false);
    renderer.shadowMap.enabled = initialPreset.enableShadows;
    // Three.js 0.187 已移除 PCFSoftShadowMap，使用标准 PCFShadowMap + shadow.radius 柔化边缘（0 控制台告警）
    renderer.shadowMap.type = THREE.PCFShadowMap;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.0;
    renderer.domElement.style.width = '100%';
    renderer.domElement.style.height = '100%';
    renderer.domElement.style.display = 'block';
    container.innerHTML = '';
    container.appendChild(renderer.domElement);

    let disposed = false;
    let cleanedUp = false;
    let rafId = 0;
    let runCleanup: (() => void) | null = null;

    const handleContextLost = (e: Event) => {
      e.preventDefault();
      if (!disposed) {
        disposed = true;
        cancelAnimationFrame(rafId);
        rafId = 0;
        runCleanup?.();
        setWebglFailed(true);
      }
    };
    renderer.domElement.addEventListener('webglcontextlost', handleContextLost, false);

    const arenaTheme = resolveTeamArenaTheme(homeTeam);
    const scene = new THREE.Scene();
    scene.background = new THREE.Color(arenaTheme.sceneBgHex);
    scene.fog = new THREE.FogExp2(arenaTheme.sceneBgHex, arenaTheme.fogDensity);

    // 36° 广播级长焦压缩机位（对标 NBA ESPN/TNT 主转播镜头，人物剪影与动作幅度扩大 +24%！）
    const camera = new THREE.PerspectiveCamera(36, w / Math.max(1, h), 0.1, 125);
    camera.position.set(0, 11.4, 17.6);
    const camLookTarget = new THREE.Vector3(0, 1.35, 0);
    const camDesiredPos = new THREE.Vector3(0, 11.4, 17.6);
    const camDesiredLook = new THREE.Vector3(0, 1.35, 0);

    // 30 支球队定制主场广播级三点灯光 + PCF 软阴影 + 柔和球馆 PMREM 环境反射贴图
    const lightingRig = buildBroadcastLightingRig(
      renderer,
      scene,
      arenaTheme,
      homeTeam,
      awayTeam,
      initialPreset
    );
    const contactShadowTex = createContactShadowTexture();
    const visualAudit = new SimCastVisualAuditTracker();
    const pixelScratchCanvas = document.createElement('canvas');
    let latestPixelMetrics: PixelLuminanceMetrics | null = null;
    let dirtyAuditSample = true;
    let appliedQualityTier: SimQualityTier = qualityTierRef.current;
    let autoDowngradeCount = 0;
    const autoDowngradeState = createAutoDowngradeState(1.5);

    const { texture: courtTex, cancel: cancelCourtLogo } = createCourtCanvasTexture(
      homeTeam,
      awayTeam,
      () => disposed
    );
    const courtRoughTex = createCourtRoughnessTexture(arenaTheme.floorPattern);
    const courtMat = new THREE.MeshPhysicalMaterial({
      map: courtTex,
      roughnessMap: courtRoughTex,
      roughness: Math.min(0.68, arenaTheme.floorRoughness + 0.06),
      metalness: 0.04,
      clearcoat: initialPreset.floorClearcoat,
      clearcoatRoughness: initialPreset.floorClearcoatRoughness,
      envMapIntensity: initialPreset.envMapIntensity * 0.72,
    });
    const courtMesh = new THREE.Mesh(
      new THREE.PlaneGeometry(COURT_LENGTH + 2.6, COURT_WIDTH + 2.2),
      courtMat
    );
    courtMesh.rotation.x = -Math.PI / 2;
    courtMesh.receiveShadow = true;
    scene.add(courtMesh);

    // 1-Draw-Call 20-foot instanced soft contact shadow pool (zero per-frame GC)
    const footContactShadows = createFootContactShadowPool(20);
    scene.add(footContactShadows.mesh);
    const scratchLeftToeWorld = new THREE.Vector3();
    const scratchRightToeWorld = new THREE.Vector3();

    const apron = new THREE.Mesh(
      new THREE.PlaneGeometry(64, 42),
      new THREE.MeshStandardMaterial({
        color: arenaTheme.sceneBgHex,
        roughness: 0.92,
        metalness: 0.02,
      })
    );
    apron.rotation.x = -Math.PI / 2;
    apron.position.y = -0.04;
    apron.receiveShadow = true;
    scene.add(apron);

    const leftHoop = buildHoopAssembly(-1);
    const rightHoop = buildHoopAssembly(1);
    enablePropShadows(leftHoop.group, true);
    enablePropShadows(rightHoop.group, true);
    scene.add(leftHoop.group, rightHoop.group);

    const stadium = buildStadiumAtmosphere(homeTeam, awayTeam);
    scene.add(stadium.group);

    // 10 名持久化 30 关节球队实体（[0..4] 主队，[5..9] 客队，1:1 映射 24Hz 权威帧 players[0..9]！）
    const sharedRigGeos = createSharedRigGeometries();
    const homeEntities = Array.from({ length: 5 }, (_, idx) =>
      createPersistentPlayer(
        sharedRigGeos,
        'home',
        idx,
        homeTeam.colors.primary,
        homeTeam.colors.secondary,
        contactShadowTex
      )
    );
    const awayEntities = Array.from({ length: 5 }, (_, idx) =>
      createPersistentPlayer(
        sharedRigGeos,
        'away',
        idx,
        awayTeam.colors.primary,
        awayTeam.colors.secondary,
        contactShadowTex
      )
    );
    const allEntities: PersistentPlayer3D[] = [...homeEntities, ...awayEntities];
    allEntities.forEach((ent) => {
      ent.haloMesh.visible = ent.haloMat.opacity > 0.005;
      enablePrimaryRigShadows(ent.rig, true);
      scene.add(ent.root);
    });
    const entityLabelSprites: Array<THREE.Sprite | undefined> = allEntities.map(
      (ent) => ent.root.children.find((c) => c instanceof THREE.Sprite) as THREE.Sprite | undefined
    );
    const entityMocapMetas: MocapSampleMeta[] = allEntities.map(() => createMocapSampleMeta());
    const entityFootLockStates: DualFootLockState[] = allEntities.map(() => createDualFootLockState());
    const entityHandHystStates: HandContactHysteresisState[] = allEntities.map(() =>
      createHandContactHysteresisState()
    );
    const entityPoseSearchStates: PoseSearchState[] = allEntities.map(() => createPoseSearchState());
    const entityQuatSpringStates: RigQuatSpringState[] = allEntities.map(() =>
      createRigQuatSpringState()
    );
    // M3a / M4a / M4b 预分配零 GC 状态与缓存数组（10 名球员全生命周期复用，每帧零堆分配！）
    const entityContactBioStates: EntityContactBioState[] = allEntities.map((_, idx) =>
      createEntityContactBioState(idx * 0.63)
    );
    const entityStarPacks: StarSignaturePack[] = allEntities.map((ent) =>
      resolveStarSignaturePack(ent.englishName, ent.posLabel)
    );
    const entityStarPackInit = new Uint8Array(allEntities.length);
    const entityWeightKg = new Float32Array(allEntities.length).fill(100);
    const entityStrengthRating = new Float32Array(allEntities.length).fill(72);
    const entityFingers10: Float32Array[] = allEntities.map(() => new Float32Array(10));
    const entityVelLocalY = new Float32Array(allEntities.length);
    const entityCurSpd = new Float32Array(allEntities.length);
    const entityVelLocalFwd = new Float32Array(allEntities.length);
    const entityVelLocalLat = new Float32Array(allEntities.length);
    const entityAccelLocalFwd = new Float32Array(allEntities.length);
    const entityAccelLocalLat = new Float32Array(allEntities.length);
    const entityValidFrame = new Uint8Array(allEntities.length);
    // 60fps 表现层平滑朝向 + 360° 运球转身叠加角 + 运球切片滞回计时（零 GC）
    const entityRenderFacingYaw = new Float64Array(allEntities.length);
    const entitySpinOverlayYaw = new Float64Array(allEntities.length);
    const entityPrevWasSpin = new Uint8Array(allEntities.length);
    const entityDribbleClipAgeSec = new Float64Array(allEntities.length);
    const collisionSamples: MutableCollisionPlayerSample[] = allEntities.map((ent, idx) => ({
      x: 0,
      y: 0,
      z: 0,
      facingYaw: 0,
      teamSide: ent.teamSide,
      heightScale: 1,
      torsoWidth: 1,
      weightKg: 100,
      strengthRating: 72,
      action: 'idle',
      bioState: entityContactBioStates[idx],
    }));
    const scratchPreModPose = createZeroPose();
    const scratchStarCtx: MutableStarPoseModulationContext = {
      pack: entityStarPacks[0],
      action: 'idle',
      progress: 0,
      timeSec: 0,
      dribblePhase: 0,
      weight: 1,
    };
    const scratchFootRollParams: FootRollAndLandingParams = {
      dt: 0,
      worldY: 0,
      verticalVel: 0,
      localVx: 0,
      localVz: 0,
      contactMask: 0,
      gaitPhase: 0,
      isAirborne: false,
      isCutting: false,
    };
    const scratchBioMotionParams: SecondaryBioMotionParams = {
      dt: 0,
      stamina: 0.85,
      speed: 0,
      localAx: 0,
      localAz: 0,
      isAirborne: false,
      action: 'idle',
    };
    const scratchGazeParams: BallTrackingGazeParams = {
      dt: 0,
      playerX: 0,
      playerY: 0,
      playerZ: 0,
      facingYaw: 0,
      heightScale: 1,
      ballX: 0,
      ballY: 1,
      ballZ: 0,
      rimX: HOOP_X,
      rimY: HOOP_Y,
      rimZ: 0,
      trackRim: false,
      action: 'idle',
      weight: 1,
    };
    const scratchPoseSearchQuery: PoseSearchQuery = {
      action: 'idle',
      curPose: allEntities[0].curPose,
      springState: allEntities[0].springState,
      speed: 0,
      velLocalFwd: 0,
      velLocalLat: 0,
      accelMag: 0,
      ikMode: 'none',
      jumpY: 0,
      slotIndex: 0,
      dtSec: 0,
    };
    const scratchPoseSearchResult: PoseSearchResult = {
      clipId: undefined,
      phaseOffset: 0,
      actionChanged: false,
      clipSwitched: false,
      matchedCrossAction: false,
    };
    const scratchTransitionConfig: ActionTransitionConfig = {
      upperHalfLife: 0.044,
      lowerHalfLife: 0.048,
      maxAngularVel: 14.5,
      maxLinearVel: 2.8,
    };
    const scratchFootIKParams: DualFootLegIKParams = {
      jumpY: 0,
      speed: 0,
      stridePhase: 0,
      dtSec: 0,
      heightScale: 1,
      contactMask: 0,
      mocapMatched: false,
      action: 'idle',
      isPausedFrozen: false,
    };
    const scratchEvalInput: ActionEvalInput = {
      action: 'idle',
      phase: 0,
      speed: 0,
      stridePhase: 0,
      nowSec: 0,
      dribblePhase: 0,
      jumpY: 0,
      slotIndex: 0,
      velLocalFwd: 0,
      velLocalLat: 0,
      accelLocalFwd: 0,
      accelLocalLat: 0,
      lookYawToBall: 0,
      lookPitchToBall: 0,
      isOffense: true,
      isBallInFlight: false,
      mocapClipId: undefined,
      mocapPhaseOffset: 0,
      mocapMetaOut: undefined,
    };
    const scratchRefEvalInput: ActionEvalInput = {
      action: 'idle',
      phase: 0,
      speed: 0,
      stridePhase: 0,
      nowSec: 0,
      dribblePhase: 0,
      jumpY: 0,
      slotIndex: 7,
    };
    const scratchDirectorOut = createCameraDirectorOutput();
    const scratchFramingOut: FocusScreenFramingResult = {
      heightRatio: 0,
      headroomRatio: 0,
      inSafeFrame: true,
    };
    const scratchPixelGateInput: InRafPixelSampleGateInput = {
      auditMode: false,
      auditFrozen: false,
      externalPixels: false,
      needImmediateAudit: false,
      frameParity: 0,
      documentHidden: false,
    };
    let loadedScultaPack: ScultaAssetPack | null = null;
    let loadedPbrPack: PbrTexturePack | null = null;
    let loadedHeroTemplate: THREE.Group | null = null;
    let loadedLod1Template: THREE.Group | null = null;
    const entityActiveHairSlots: ActiveSculptedHairSlot[] = allEntities.map(() => ({
      style: null,
      group: null,
      fallbackDetached: false,
    }));

    // Unified Continuous SkinnedMesh Pool Slot:
    // - Hero LOD0 pool (<= 2 focus slots, 43-bone hero-athlete.glb)
    // - Court LOD1 pool (10 entity slots, 23-bone court-athlete-lod1.glb, 2,436 tris shared geometry buffer)
    interface SkinnedPoolSlot {
      rig: HeroSkinnedRig;
      isLod1: boolean;
      boundEntityIdx: number;
      boundPlayerId: string;
      boundAppearanceKey: string;
      boundJerseyTexKey: string;
      boundScultaReady: boolean;
      boundPbrReady: boolean;
      hairMat: THREE.MeshStandardMaterial;
      beardMat: THREE.MeshStandardMaterial;
      headbandMat: THREE.MeshStandardMaterial;
      headbandMesh: THREE.Mesh;
      hairNodes: Record<Exclude<HairStyleId, 'bald'>, THREE.Object3D>;
      beardNodes: Record<Exclude<FacialHairId, 'none'>, THREE.Object3D>;
      gogglesGroup: THREE.Group;
      sculptedHairMount: THREE.Group;
      sculptedHairSlot: ActiveSculptedHairSlot;
      pbrApplied: boolean;
    }
    const heroPool: Array<SkinnedPoolSlot | null> = Array.from(
      { length: MAX_HERO_LOD_SLOTS },
      () => null
    );
    const lod1Pool: Array<SkinnedPoolSlot | null> = Array.from(
      { length: allEntities.length },
      () => null
    );
    const entityHeroSlotIdx = new Int8Array(allEntities.length);
    const heroLodManager = new HeroLodManager();
    const heroLodCandidates: HeroLodCandidateInput[] = allEntities.map((_, idx) => ({
      entityIndex: idx,
      playerId: '',
      dist: 25,
      heightM: 2.0,
      isFocusPlayer: false,
      isBallHandler: false,
      isClosestDefender: false,
      isReplayHighlight: false,
    }));
    const scratchHeroLodInput: HeroLodFrameInput = {
      cameraMode: camModeRef.current,
      qualityTier: qualityTierRef.current,
      fovDeg: camera.fov,
      isReplay: false,
      possessionCut: false,
      heroAssetReady: false,
      candidates: heroLodCandidates,
      candidateCount: allEntities.length,
    };
    const scratchHeroWrapPlan = createFiveFingerWrapPlan();
    const scratchHeroWrapOpts: FiveFingerBallWrapOpts = {
      hand: 'right',
      ballWorldPos: new THREE.Vector3(),
      ballRadius: BALL_RADIUS,
      mode: 'hold',
      releaseProgress: 0,
    };
    const scratchHeroPrimaryCol = new THREE.Color();
    const scratchHeroSecondaryCol = new THREE.Color();
    const scratchEntCenter = new THREE.Vector3();
    const scratchHeroAngVel = {
      spinePitch: 0,
      lShoulderX: 0,
      rShoulderX: 0,
      rElbowX: 0,
      lHipX: 0,
      rHipX: 0,
    };
    const scratchMotionMatchQuery = {
      currentPose: allEntities[0].curPose,
      desiredVelLocalX: 0,
      desiredVelLocalY: 0,
      desiredVelLocalZ: 0,
      currentAngVel: scratchHeroAngVel,
      desiredContactMask: 0,
      currentClipId: undefined as string | undefined,
      maxEntryWindow: 0.3,
      switchHysteresis: 0.16,
      yawContinuityWeight: 0.45,
      maxYawJumpRad: undefined as number | undefined,
    };
    let pendingHeroLodCut = false;

    const disableShadowCastingOnSubtree = (obj: THREE.Object3D) => {
      obj.traverse((child) => {
        const mesh = child as THREE.Mesh;
        if (mesh.isMesh) {
          mesh.castShadow = false;
          mesh.receiveShadow = false;
        }
      });
    };

    const createSkinnedPoolSlot = (
      template: THREE.Group,
      isLod1: boolean
    ): SkinnedPoolSlot => {
      const castShadow = SIM_QUALITY_PRESETS[appliedQualityTier].enableShadows;
      const rig = isLod1
        ? createLod1SkinnedRigFromAsset(template, { castShadow })
        : createHeroSkinnedRigFromAsset(template, { castShadow });
      rig.root.visible = false;

      // Fit legacy 0.185m-sphere head accessories (beards, goggles, fallback hair) around NBA_HEAD_ELLIPSOID
      // (0.088 × 0.122 × 0.102, centered at y=+0.132 on Head bone)
      const accessoryFitMount = new THREE.Group();
      accessoryFitMount.name = 'HeadAccessoryFitMount';
      accessoryFitMount.scale.set(
        SKINNED_HEAD_ACCESSORY_FIT.scaleX,
        SKINNED_HEAD_ACCESSORY_FIT.scaleY,
        SKINNED_HEAD_ACCESSORY_FIT.scaleZ
      );
      accessoryFitMount.position.set(0, SKINNED_HEAD_ACCESSORY_FIT.pivotOffsetY, 0);
      rig.headAccessoryMount.add(accessoryFitMount);

      const headApp = attachHeadAppearanceNodes(
        accessoryFitMount,
        sharedRigGeos.appearanceGeos
      );
      // sharedRigGeos.headband is already calibrated to 8.1-head NBA_HEAD_ELLIPSOID (r=0.094),
      // so mount directly on headAccessoryMount matching ArticulatedRig forehead alignment
      const headbandMat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.85 });
      const headbandMesh = new THREE.Mesh(sharedRigGeos.headband, headbandMat);
      headbandMesh.rotation.x = Math.PI / 2;
      headbandMesh.scale.set(1, NBA_HEAD_ELLIPSOID.rz / NBA_HEAD_ELLIPSOID.rx, 1);
      headbandMesh.position.y = NBA_HEAD_ELLIPSOID.centerY + 0.044;
      headbandMesh.visible = false;
      rig.headAccessoryMount.add(headbandMesh);

      const sculptedHairMount = new THREE.Group();
      sculptedHairMount.name = 'SculptedHairFitMount';
      sculptedHairMount.position.set(0, SKINNED_SCULPTED_HAIR_FIT.mountY, 0);
      sculptedHairMount.scale.set(
        SKINNED_SCULPTED_HAIR_FIT.scaleX,
        SKINNED_SCULPTED_HAIR_FIT.scaleY,
        SKINNED_SCULPTED_HAIR_FIT.scaleZ
      );
      rig.headAccessoryMount.add(sculptedHairMount);

      // Keep tiny head accessories shadow-free so hair/headband/beard/goggles never inflate shadow-pass draw calls
      disableShadowCastingOnSubtree(rig.headAccessoryMount);

      scene.add(rig.root);

      return {
        rig,
        isLod1,
        boundEntityIdx: -1,
        boundPlayerId: '',
        boundAppearanceKey: '',
        boundJerseyTexKey: '',
        boundScultaReady: false,
        boundPbrReady: false,
        hairMat: headApp.hairMat,
        beardMat: headApp.beardMat,
        headbandMat,
        headbandMesh,
        hairNodes: headApp.hairNodes,
        beardNodes: headApp.beardNodes,
        gogglesGroup: headApp.gogglesGroup,
        sculptedHairMount,
        sculptedHairSlot: {
          style: null,
          group: null,
          fallbackDetached: false,
        },
        pbrApplied: false,
      };
    };

    const ensureHeroPoolSlot = (slotIdx: number): SkinnedPoolSlot | null => {
      if (slotIdx < 0 || slotIdx >= MAX_HERO_LOD_SLOTS || !loadedHeroTemplate) return null;
      const existing = heroPool[slotIdx];
      if (existing) return existing;
      const slot = createSkinnedPoolSlot(loadedHeroTemplate, false);
      heroPool[slotIdx] = slot;
      return slot;
    };

    const ensureLod1PoolSlot = (entityIdx: number): SkinnedPoolSlot | null => {
      if (entityIdx < 0 || entityIdx >= lod1Pool.length || !loadedLod1Template) return null;
      const existing = lod1Pool[entityIdx];
      if (existing) return existing;
      const slot = createSkinnedPoolSlot(loadedLod1Template, true);
      lod1Pool[entityIdx] = slot;
      return slot;
    };

    const bindSkinnedSlotToEntity = (
      slot: SkinnedPoolSlot,
      ent: PersistentPlayer3D,
      entityIdx: number
    ) => {
      const scultaReady = loadedScultaPack !== null;
      const pbrReady = loadedPbrPack !== null;
      if (
        slot.boundEntityIdx === entityIdx &&
        slot.boundPlayerId === ent.playerId &&
        slot.boundAppearanceKey === ent.lastAppearanceKey &&
        slot.boundJerseyTexKey === ent.lastJerseyTexKey &&
        slot.boundScultaReady === scultaReady &&
        slot.boundPbrReady === pbrReady
      ) {
        return;
      }

      if (!slot.isLod1 && slot.boundEntityIdx !== entityIdx) {
        resetHeroClothInertiaState(slot.rig);
      }

      scratchHeroPrimaryCol.set(ent.teamHex);
      scratchHeroSecondaryCol.set(ent.secondaryHex);
      applyHeroTeamUniform(slot.rig, {
        jerseyTexture: ent.rig.torsoMat.map,
        primaryColor: scratchHeroPrimaryCol,
        secondaryColor: scratchHeroSecondaryCol,
        skinHex: ent.appearanceDNA.skinHex,
        expression: deriveHeroExpressionMood(ent.action),
        isHome: ent.teamSide === 'home',
      });

      if (loadedPbrPack && !slot.pbrApplied) {
        slot.pbrApplied = true;
        slot.rig.materials.jerseyMat.normalMap = loadedPbrPack.jerseyNormal;
        slot.rig.materials.jerseyMat.normalScale.set(0.55, 0.55);
        slot.rig.materials.jerseyMat.roughnessMap = loadedPbrPack.jerseyRoughness;
        slot.rig.materials.jerseyMat.needsUpdate = true;
        slot.rig.materials.shortsMat.normalMap = loadedPbrPack.jerseyNormal;
        slot.rig.materials.shortsMat.normalScale.set(0.45, 0.45);
        slot.rig.materials.shortsMat.needsUpdate = true;
        slot.headbandMat.normalMap = loadedPbrPack.knitNormal;
        slot.headbandMat.normalScale.set(0.45, 0.45);
        slot.headbandMat.needsUpdate = true;
      }

      applyHeroAthleteBuild(
        slot.rig,
        ent.appearanceDNA,
        ent.appearanceDNA.heightScale * 198,
        ent.appearanceDNA.wingspanScale
      );
      setHeroShadowCasting(slot.rig, SIM_QUALITY_PRESETS[appliedQualityTier].enableShadows);

      // Hair / Headband / Beard / Goggles parity on headAccessoryMount (only active accessories visible, castShadow = false)
      const dna = ent.appearanceDNA;
      slot.hairMat.color.setHex(dna.hairHex);
      slot.beardMat.color.setHex(dna.hairHex);
      slot.headbandMat.color.set(ent.teamHex);
      slot.headbandMesh.visible = dna.hasHeadband;
      slot.gogglesGroup.visible = dna.hasGoggles;

      for (const [beardId, node] of Object.entries(slot.beardNodes)) {
        node.visible = dna.facialHair === beardId;
      }

      if (loadedScultaPack) {
        if (!slot.sculptedHairSlot.fallbackDetached) {
          for (const oldNode of Object.values(slot.hairNodes)) {
            oldNode.visible = false;
            oldNode.removeFromParent();
          }
          slot.sculptedHairSlot.fallbackDetached = true;
        }
        if (
          slot.sculptedHairSlot.style !== dna.hairStyle ||
          (dna.hairStyle !== 'bald' && !slot.sculptedHairSlot.group)
        ) {
          if (slot.sculptedHairSlot.group) {
            slot.sculptedHairSlot.group.removeFromParent();
            slot.sculptedHairSlot.group = null;
          }
          if (dna.hairStyle !== 'bald') {
            const cfg = resolveSkinnedSculptedHairTransform(dna.hairStyle);
            const sculpted = instantiateModularHair(loadedScultaPack, cfg.key, slot.hairMat);
            sculpted.scale.multiply(SCRATCH_HAIR_SCALE.set(cfg.sx, cfg.sy, cfg.sz));
            sculpted.position.set(0, cfg.oy, cfg.oz);
            sculpted.visible = true;
            disableShadowCastingOnSubtree(sculpted);
            slot.sculptedHairMount.add(sculpted);
            slot.sculptedHairSlot.group = sculpted;
          }
          slot.sculptedHairSlot.style = dna.hairStyle;
        }
      } else {
        for (const [styleId, node] of Object.entries(slot.hairNodes)) {
          node.visible = dna.hairStyle === styleId;
        }
      }

      slot.boundEntityIdx = entityIdx;
      slot.boundPlayerId = ent.playerId;
      slot.boundAppearanceKey = ent.lastAppearanceKey;
      slot.boundJerseyTexKey = ent.lastJerseyTexKey;
      slot.boundScultaReady = scultaReady;
      slot.boundPbrReady = pbrReady;
    };
    const disposedGeosOnHotSwap = new Set<THREE.BufferGeometry>();
    const disposedMatsOnHotSwap = new Set<THREE.Material>();
    const detachedMaterialsToDispose = new Set<THREE.Material>();

    const disposeSubtreeFallback = (
      rootObj: THREE.Object3D,
      protectedMats?: ReadonlySet<THREE.Material>,
      preserveGeos = false
    ) => {
      rootObj.visible = false;
      rootObj.removeFromParent();
      rootObj.traverse((obj) => {
        const m = obj as unknown as {
          geometry?: THREE.BufferGeometry;
          material?: THREE.Material | THREE.Material[];
        };
        if (
          !preserveGeos &&
          m.geometry &&
          !m.geometry.userData?.scultaShared &&
          !disposedGeosOnHotSwap.has(m.geometry)
        ) {
          disposedGeosOnHotSwap.add(m.geometry);
          m.geometry.dispose();
        }
        if (m.material) {
          const mats = Array.isArray(m.material) ? m.material : [m.material];
          for (const mat of mats) {
            if (
              !mat.userData?.scultaShared &&
              !protectedMats?.has(mat) &&
              !disposedMatsOnHotSwap.has(mat)
            ) {
              disposedMatsOnHotSwap.add(mat);
              mat.dispose();
            }
          }
        }
      });
    };

    const detachFallbackSlotChildren = (
      slot: THREE.Group,
      protectedMats: ReadonlySet<THREE.Material>
    ) => {
      const existing = [...slot.children];
      for (const child of existing) {
        // 球员程序化占位网格复用 sharedRigGeos（在 cleanup 统一销毁），此处仅从场景树移除并释放不再被引用的独占材质
        disposeSubtreeFallback(child, protectedMats, true);
      }
    };

    // 场边 3D 主裁判
    const refShirtTex = createRefereeShirtTexture();
    const refRoot = new THREE.Group();
    const refBodyGroup = new THREE.Group();
    refRoot.add(refBodyGroup);
    const refRig = buildArticulatedRig(
      sharedRigGeos,
      'away',
      99,
      new THREE.Color('#1e293b'),
      new THREE.Color('#0f172a'),
      0xdcb995
    );
    refRig.headbandMesh.visible = false;
    refRig.torsoMat.map = refShirtTex;
    refRig.torsoMat.emissiveIntensity = 0.04;
    refRig.torsoMat.needsUpdate = true;
    refBodyGroup.add(refRig.pelvisPivot);
    refBodyGroup.scale.setScalar(0.95);
    refRoot.position.set(0, 0, -7.82);
    enablePrimaryRigShadows(refRig, true);
    scene.add(refRoot);
    const refSpring = createRigSpringState();
    const refTargetPose = createZeroPose();
    const refCurPose = createZeroPose();

    // 地面焦点聚光光斑（克制氛围微光，避免把木地板照成发光白斑）
    const spotlightTex = createSpotlightPoolTexture();
    const spotlightMat = new THREE.MeshBasicMaterial({
      map: spotlightTex,
      color: 0xfde68a,
      transparent: true,
      opacity: 0.08,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    const spotlightPool = new THREE.Mesh(new THREE.PlaneGeometry(4.4, 4.4), spotlightMat);
    spotlightPool.rotation.x = -Math.PI / 2;
    spotlightPool.position.set(0, 0.025, 0);
    scene.add(spotlightPool);

    // 异步懒加载双源离线编译动捕库（Rokoko FBX 精选 + SkillMimic BallPlay-M，首屏零预载，缺失优雅降级）
    void loadMocapLibraries();

    // 非阻塞并行预加载 M2a 连续蒙皮 Hero LOD0（最多 2 槽位）与 10 人轻量 23 骨 Court LOD1（2,436 tris 共享几何）
    void preloadHeroAthleteAsset().then((tpl) => {
      if (disposed || !tpl) return;
      loadedHeroTemplate = tpl;
      dirtyAuditSample = true;
    });
    void preloadLod1AthleteAsset().then((tpl) => {
      if (disposed || !tpl) return;
      loadedLod1Template = tpl;
      for (let ei = 0; ei < allEntities.length; ei++) {
        ensureLod1PoolSlot(ei);
      }
      dirtyAuditSample = true;
    });

    // 异步热替换全套模块化高精度 CG Sculta 球员部位 GLB + 真实 CC0 Poly Haven PBR 法线/粗糙度贴图！
    void Promise.all([loadScultaAssets(), loadPbrTexturePack()]).then(([pack, pbr]) => {
      if (disposed || !pack) return;
      loadedScultaPack = pack;
      loadedPbrPack = pbr;
      enablePropShadows(leftHoop.stanchionFallbackGroup, false);
      enablePropShadows(rightHoop.stanchionFallbackGroup, false);
      disposeSubtreeFallback(leftHoop.stanchionFallbackGroup);
      disposeSubtreeFallback(rightHoop.stanchionFallbackGroup);
      const lStanchion = instantiateHoopStanchion(pack, -1, HOOP_X);
      const rStanchion = instantiateHoopStanchion(pack, 1, HOOP_X);
      enablePropShadows(lStanchion, true);
      enablePropShadows(rStanchion, true);
      leftHoop.group.add(lStanchion);
      rightHoop.group.add(rStanchion);

      // 为 3D 篮球注入真实 CC0 Poly Haven 皮革法线与粗糙度贴图
      if (pbr) {
        const bMat = ballMesh.material as THREE.MeshStandardMaterial;
        bMat.normalMap = pbr.leatherNormal;
        bMat.normalScale = new THREE.Vector2(0.72, 0.72);
        bMat.roughnessMap = pbr.leatherRoughness;
        bMat.needsUpdate = true;
      }

      const homePrimaryCol = new THREE.Color(homeTeam.colors.primary);
      const homeSecondaryCol = new THREE.Color(homeTeam.colors.secondary);
      const awayPrimaryCol = new THREE.Color(awayTeam.colors.primary);
      const awaySecondaryCol = new THREE.Color(awayTeam.colors.secondary);

      for (let ei = 0; ei < allEntities.length; ei++) {
        const ent = allEntities[ei];
        const isHomeEnt = ent.teamSide === 'home';
        const teamPrimary = isHomeEnt ? homePrimaryCol : awayPrimaryCol;
        const teamSecondary = isHomeEnt ? homeSecondaryCol : awaySecondaryCol;
        const shortsCol = teamPrimary.clone().multiplyScalar(0.62);

        // 保留仍被 Sculta 模块或 applyPlayerAppearanceDNA 实时读写的材质，其余被替代的独占回退材质立即释放！
        const protectedEntMats = new Set<THREE.Material>([
          ent.rig.torsoMat,
          ent.rig.skinMat,
          ent.rig.faceMat,
          ent.rig.appearance.hairMat,
          ent.rig.appearance.beardMat,
          ent.rig.appearance.sleeveMat,
          ent.rig.appearance.tightsMat,
          ent.rig.appearance.headbandMat,
          ent.rig.appearance.shoeMat,
        ]);
        // shoeMat 从场景树卸载后仍可能被 applyPlayerAppearanceDNA 改色，登记在 unmount 时统一销毁防泄漏
        detachedMaterialsToDispose.add(ent.rig.appearance.shoeMat);

        // 注入真实 CC0 Poly Haven 织物法线与粗糙度贴图至球衣/袖套/压缩裤/发带
        if (pbr) {
          ent.rig.torsoMat.normalMap = pbr.jerseyNormal;
          ent.rig.torsoMat.normalScale = new THREE.Vector2(0.65, 0.65);
          ent.rig.torsoMat.roughnessMap = pbr.jerseyRoughness;
          ent.rig.torsoMat.needsUpdate = true;
          ent.rig.appearance.sleeveMat.normalMap = pbr.knitNormal;
          ent.rig.appearance.sleeveMat.normalScale = new THREE.Vector2(0.55, 0.55);
          ent.rig.appearance.sleeveMat.roughnessMap = pbr.knitRoughness;
          ent.rig.appearance.sleeveMat.needsUpdate = true;
          ent.rig.appearance.tightsMat.normalMap = pbr.knitNormal;
          ent.rig.appearance.tightsMat.normalScale = new THREE.Vector2(0.55, 0.55);
          ent.rig.appearance.tightsMat.needsUpdate = true;
          ent.rig.appearance.headbandMat.normalMap = pbr.knitNormal;
          ent.rig.appearance.headbandMat.normalScale = new THREE.Vector2(0.5, 0.5);
          ent.rig.appearance.headbandMat.needsUpdate = true;
        }

        // 1. 模块化高精度 V 型肌肉躯干 + 罗纹领口/袖口 + 斜方肌颈部皮肤
        detachFallbackSlotChildren(ent.rig.torsoSlot, protectedEntMats);
        disposeSubtreeFallback(ent.rig.collarMesh, protectedEntMats, true);
        const modTorso = instantiateModularTorso(
          pack,
          ent.rig.torsoMat,
          ent.rig.skinMat,
          teamSecondary,
          pbr
        );
        ent.rig.torsoSlot.add(modTorso.group);

        // 2. 模块化高精度头雕（保留 3D 光泽眼球/虹膜/眉弓/雕塑双唇 + CG 面部贴图 + 按需单发型热插拔！）
        detachFallbackSlotChildren(ent.rig.headSlot, protectedEntMats);
        const modHead = instantiateHead(pack, ent.rig.skinMat, {
          faceMat: ent.rig.faceMat,
          browMat: ent.rig.appearance.hairMat,
        });
        modHead.group.scale.multiply(
          SCRATCH_HAIR_SCALE.set(
            SKINNED_SCULPTED_HAIR_FIT.scaleX,
            SKINNED_SCULPTED_HAIR_FIT.scaleY,
            SKINNED_SCULPTED_HAIR_FIT.scaleZ
          )
        );
        modHead.group.position.y = 0.004;
        ent.rig.headSlot.add(modHead.group);
        ent.rig.appearance.lipMeshes = modHead.lipMeshes;

        // 3. 模块化雕塑双臂（三角肌上臂 + 肱桡肌前臂 + 5 指独立抓球手掌！）
        detachFallbackSlotChildren(ent.rig.leftUpperArmSlot, protectedEntMats);
        detachFallbackSlotChildren(ent.rig.rightUpperArmSlot, protectedEntMats);
        ent.rig.leftUpperArmSlot.add(instantiateModularUpperArm(pack, 'left', ent.rig.skinMat).group);
        ent.rig.rightUpperArmSlot.add(instantiateModularUpperArm(pack, 'right', ent.rig.skinMat).group);

        detachFallbackSlotChildren(ent.rig.leftForearmSlot, protectedEntMats);
        detachFallbackSlotChildren(ent.rig.rightForearmSlot, protectedEntMats);
        const lFore = instantiateModularForearm(pack, 'left', ent.rig.skinMat);
        const rFore = instantiateModularForearm(pack, 'right', ent.rig.skinMat);
        ent.rig.leftForearmSlot.add(lFore.group);
        ent.rig.rightForearmSlot.add(rFore.group);
        ent.rig.appearance.sculptedLeftForearmMesh = lFore.mesh;
        ent.rig.appearance.sculptedRightForearmMesh = rFore.mesh;

        detachFallbackSlotChildren(ent.rig.leftHandSlot, protectedEntMats);
        detachFallbackSlotChildren(ent.rig.rightHandSlot, protectedEntMats);
        detachFallbackSlotChildren(ent.rig.leftFingersPivot, protectedEntMats);
        detachFallbackSlotChildren(ent.rig.rightFingersPivot, protectedEntMats);
        const lHandMod = instantiateModularHand(pack, 'left', ent.rig.skinMat);
        const rHandMod = instantiateModularHand(pack, 'right', ent.rig.skinMat);
        ent.rig.leftHandSlot.add(lHandMod.palmGroup);
        ent.rig.leftFingersPivot.add(lHandMod.fingersGroup);
        ent.rig.rightHandSlot.add(rHandMod.palmGroup);
        ent.rig.rightFingersPivot.add(rHandMod.fingersGroup);

        // 4. 模块化短裤骨盆 + 双段联动短裤裤管/股四头肌大腿 + 腓肠肌/NBA罗纹球袜小腿 + 签名高帮战靴！
        const sculptedShorts = instantiateShorts(pack, shortsCol, teamSecondary, pbr);
        if (sculptedShorts) {
          detachFallbackSlotChildren(ent.rig.shortsSlot, protectedEntMats);
          ent.rig.shortsSlot.add(sculptedShorts);
        }

        detachFallbackSlotChildren(ent.rig.leftThighSlot, protectedEntMats);
        detachFallbackSlotChildren(ent.rig.rightThighSlot, protectedEntMats);
        const lThigh = instantiateModularThigh(pack, shortsCol, teamSecondary, ent.rig.skinMat, pbr);
        const rThigh = instantiateModularThigh(pack, shortsCol, teamSecondary, ent.rig.skinMat, pbr);
        ent.rig.leftThighSlot.add(lThigh.group);
        ent.rig.rightThighSlot.add(rThigh.group);
        ent.rig.appearance.sculptedLeftQuadMesh = lThigh.quadMesh;
        ent.rig.appearance.sculptedRightQuadMesh = rThigh.quadMesh;
        ent.rig.appearance.sculptedLeftThighGroup = lThigh.group;
        ent.rig.appearance.sculptedRightThighGroup = rThigh.group;

        detachFallbackSlotChildren(ent.rig.leftCalfSlot, protectedEntMats);
        detachFallbackSlotChildren(ent.rig.rightCalfSlot, protectedEntMats);
        const lCalf = instantiateModularCalf(pack, ent.rig.skinMat, teamSecondary, pbr);
        const rCalf = instantiateModularCalf(pack, ent.rig.skinMat, teamSecondary, pbr);
        ent.rig.leftCalfSlot.add(lCalf.group);
        ent.rig.rightCalfSlot.add(rCalf.group);
        ent.rig.appearance.sculptedLeftCalfMesh = lCalf.calfMesh;
        ent.rig.appearance.sculptedRightCalfMesh = rCalf.calfMesh;
        ent.rig.appearance.sculptedLeftCalfGroup = lCalf.group;
        ent.rig.appearance.sculptedRightCalfGroup = rCalf.group;

        const upperCol = isHomeEnt ? homeSecondaryCol : awayPrimaryCol;
        const accentCol = isHomeEnt ? homePrimaryCol : awaySecondaryCol;
        detachFallbackSlotChildren(ent.rig.leftShoeSlot, protectedEntMats);
        detachFallbackSlotChildren(ent.rig.rightShoeSlot, protectedEntMats);
        ent.rig.leftShoeSlot.add(instantiateSneaker(pack, upperCol, accentCol, pbr));
        ent.rig.rightShoeSlot.add(instantiateSneaker(pack, upperCol, accentCol, pbr));
        ent.rig.appearance.hasSculptedShoes = true;

        // 立即重新刷一遍外观 DNA，按需仅挂载当前球员的 1 组雕塑发型，并仅为主要剪影肢体启用阴影！
        applyPlayerAppearanceDNA(ent.rig, ent.bodyGroup, ent.appearanceDNA, ent.teamSide, ent.teamHex);
        syncRigSculptedHairOnDemand(ent.rig, entityActiveHairSlots[ei], ent.appearanceDNA.hairStyle, pack);
        enablePrimaryRigShadows(ent.rig, true);
      }

      // 场边 3D 主裁判同样装配全套高精度模块化躯干/头雕/双臂/5指手掌/双腿与黑色战靴，并清理被替代回退子节点
      const refPantsCol = new THREE.Color('#0f172a');
      const refTrimCol = new THREE.Color('#334155');
      const refShortsMat = refRig.hipShortsMesh.material as THREE.Material;
      const protectedRefMats = new Set<THREE.Material>([
        refRig.torsoMat,
        refRig.skinMat,
        refRig.faceMat,
        refShortsMat, // 裁判左右大腿沿用程序化短裤材质，保留不销毁
        refRig.appearance.hairMat,
        refRig.appearance.beardMat,
        refRig.appearance.sleeveMat,
        refRig.appearance.tightsMat,
        refRig.appearance.headbandMat,
        refRig.appearance.shoeMat,
      ]);
      detachedMaterialsToDispose.add(refRig.appearance.shoeMat);
      for (const [styleId, node] of Object.entries(refRig.appearance.hairNodes)) {
        if (styleId !== 'short-fade') {
          node.visible = false;
          node.removeFromParent();
        }
      }
      detachFallbackSlotChildren(refRig.torsoSlot, protectedRefMats);
      disposeSubtreeFallback(refRig.collarMesh, protectedRefMats, true);
      refRig.torsoSlot.add(
        instantiateModularTorso(pack, refRig.torsoMat, refRig.skinMat, refTrimCol, pbr).group
      );
      detachFallbackSlotChildren(refRig.headSlot, protectedRefMats);
      const refHead = instantiateHead(pack, refRig.skinMat).group;
      refHead.scale.multiply(
        SCRATCH_HAIR_SCALE.set(
          SKINNED_SCULPTED_HAIR_FIT.scaleX,
          SKINNED_SCULPTED_HAIR_FIT.scaleY,
          SKINNED_SCULPTED_HAIR_FIT.scaleZ
        )
      );
      refHead.position.y = 0.004;
      refRig.headSlot.add(refHead);
      detachFallbackSlotChildren(refRig.leftUpperArmSlot, protectedRefMats);
      detachFallbackSlotChildren(refRig.rightUpperArmSlot, protectedRefMats);
      refRig.leftUpperArmSlot.add(instantiateModularUpperArm(pack, 'left', refRig.skinMat).group);
      refRig.rightUpperArmSlot.add(instantiateModularUpperArm(pack, 'right', refRig.skinMat).group);
      detachFallbackSlotChildren(refRig.leftForearmSlot, protectedRefMats);
      detachFallbackSlotChildren(refRig.rightForearmSlot, protectedRefMats);
      refRig.leftForearmSlot.add(instantiateModularForearm(pack, 'left', refRig.skinMat).group);
      refRig.rightForearmSlot.add(instantiateModularForearm(pack, 'right', refRig.skinMat).group);
      detachFallbackSlotChildren(refRig.leftHandSlot, protectedRefMats);
      detachFallbackSlotChildren(refRig.rightHandSlot, protectedRefMats);
      detachFallbackSlotChildren(refRig.leftFingersPivot, protectedRefMats);
      detachFallbackSlotChildren(refRig.rightFingersPivot, protectedRefMats);
      const refLHand = instantiateModularHand(pack, 'left', refRig.skinMat);
      const refRHand = instantiateModularHand(pack, 'right', refRig.skinMat);
      refRig.leftHandSlot.add(refLHand.palmGroup);
      refRig.leftFingersPivot.add(refLHand.fingersGroup);
      refRig.rightHandSlot.add(refRHand.palmGroup);
      refRig.rightFingersPivot.add(refRHand.fingersGroup);
      const refShorts = instantiateShorts(pack, refPantsCol, refTrimCol, pbr);
      if (refShorts) {
        detachFallbackSlotChildren(refRig.shortsSlot, protectedRefMats);
        refRig.shortsSlot.add(refShorts);
      }
      detachFallbackSlotChildren(refRig.leftShoeSlot, protectedRefMats);
      detachFallbackSlotChildren(refRig.rightShoeSlot, protectedRefMats);
      refRig.leftShoeSlot.add(instantiateSneaker(pack, refPantsCol, refTrimCol, pbr));
      refRig.rightShoeSlot.add(instantiateSneaker(pack, refPantsCol, refTrimCol, pbr));
      enablePrimaryRigShadows(refRig, true);

      // InstancedMesh 批渲染替补席 10 张折叠皮椅 + 10 名轻量低模替补躯干/头雕（140+ Draw Calls → 5 Draw Calls！）
      // 并彻底从场景树卸除并释放被替代的占位替补席/技术台/大屏几何与独占材质
      const protectedBenchHeadMats = new Set<THREE.Material>([stadium.benchHeadMat]);
      disposeSubtreeFallback(stadium.benchSeatsFallback);
      for (const bTorso of stadium.benchTorsoMeshes) disposeSubtreeFallback(bTorso);
      for (const bHead of stadium.benchHeadMeshes) disposeSubtreeFallback(bHead, protectedBenchHeadMats);
      stadium.group.add(
        instantiateInstancedBenchSet(pack, stadium.benchChairAnchors, stadium.benchHeadMat)
      );

      disposeSubtreeFallback(stadium.scorersTableFallback);
      const scorersDesk = instantiateScorersTable(pack, homeTeam.colors.secondary);
      scorersDesk.position.set(0, 0, -8.18);
      scorersDesk.rotation.y = Math.PI;
      stadium.group.add(scorersDesk);

      const camCorners = [
        { x: -14.85, z: -5.85, aimX: -7.5, aimZ: 0 },
        { x: 14.85, z: -5.85, aimX: 7.5, aimZ: 0 },
        { x: -14.85, z: 5.85, aimX: -7.5, aimZ: 0 },
        { x: 14.85, z: 5.85, aimX: 7.5, aimZ: 0 },
      ];
      for (const cc of camCorners) {
        const camRig = instantiateCameraRig(pack);
        camRig.position.set(cc.x, 0, cc.z);
        camRig.rotation.y = Math.atan2(-(cc.aimX - cc.x), -(cc.aimZ - cc.z));
        stadium.group.add(camRig);
      }

      const protectedJumboMats = new Set<THREE.Material>([stadium.jumboScreenMat]);
      disposeSubtreeFallback(stadium.jumboFallbackBox, protectedJumboMats);
      stadium.jumboGroup.add(instantiateJumbotronFrame(pack));
      const screenGeo = new THREE.PlaneGeometry(4.55, 1.88);
      const screenFaces: Array<{ pos: [number, number, number]; ry: number }> = [
        { pos: [0, 0, 2.57], ry: 0 },
        { pos: [0, 0, -2.57], ry: Math.PI },
        { pos: [2.57, 0, 0], ry: Math.PI / 2 },
        { pos: [-2.57, 0, 0], ry: -Math.PI / 2 },
      ];
      for (const sf of screenFaces) {
        const panel = new THREE.Mesh(screenGeo, stadium.jumboScreenMat);
        panel.position.set(sf.pos[0], sf.pos[1], sf.pos[2]);
        panel.rotation.y = sf.ry;
        stadium.jumboGroup.add(panel);
      }
    });

    // 3D 篮球（物理与视觉半径 1:1 锁定 0.19m，零穿地板！）+ 软阴影 + 地板拍球波纹 + 速度光带
    const ballTex = createBasketballTexture();
    const ballMesh = new THREE.Mesh(
      new THREE.SphereGeometry(BALL_RADIUS, 24, 24),
      new THREE.MeshStandardMaterial({
        map: ballTex,
        roughness: 0.38,
        metalness: 0.04,
        emissive: 0x7c2d12,
        emissiveIntensity: 0.22,
      })
    );
    ballMesh.castShadow = true;
    scene.add(ballMesh);

    const ballShadowMat = new THREE.MeshBasicMaterial({
      map: contactShadowTex,
      transparent: true,
      opacity: 0.68,
      depthWrite: false,
    });
    const ballShadow = new THREE.Mesh(new THREE.PlaneGeometry(0.62, 0.62), ballShadowMat);
    ballShadow.rotation.x = -Math.PI / 2;
    ballShadow.position.y = 0.018;
    scene.add(ballShadow);

    // 运球触地白金微涟漪（由 floorImpactPulse 精准驱动，每一次拍球触地一眼可见！）
    const dribbleRippleMat = new THREE.MeshBasicMaterial({
      color: 0xfef08a,
      transparent: true,
      opacity: 0,
      side: THREE.DoubleSide,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    const dribbleRippleMesh = new THREE.Mesh(
      new THREE.RingGeometry(0.14, 0.25, 28),
      dribbleRippleMat
    );
    dribbleRippleMesh.rotation.x = -Math.PI / 2;
    dribbleRippleMesh.position.y = 0.036;
    dribbleRippleMesh.visible = false;
    scene.add(dribbleRippleMesh);

    // 短距篮球速度轨迹光带（仅在高速体前变向 / 传球 / 弹筐时浮现，强化运球轨迹与传球视线引导）
    const TRAIL_POINTS = 8;
    const trailBuf: THREE.Vector3[] = Array.from({ length: TRAIL_POINTS }, () => new THREE.Vector3());
    const trailPos = new Float32Array(TRAIL_POINTS * 3);
    const trailGeo = new THREE.BufferGeometry();
    trailGeo.setAttribute('position', new THREE.BufferAttribute(trailPos, 3));
    const trailMat = new THREE.LineBasicMaterial({
      color: 0xfdba74,
      transparent: true,
      opacity: 0,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    const ballTrailLine = new THREE.Line(trailGeo, trailMat);
    ballTrailLine.visible = false;
    scene.add(ballTrailLine);

    // 投篮发光弧线
    const ARC_POINTS = 28;
    const arcPositions = new Float32Array(ARC_POINTS * 3);
    const arcGeo = new THREE.BufferGeometry();
    arcGeo.setAttribute('position', new THREE.BufferAttribute(arcPositions, 3));
    const arcMat = new THREE.LineBasicMaterial({ color: 0x3fd085, transparent: true, opacity: 0 });
    const arcLine = new THREE.Line(arcGeo, arcMat);
    arcLine.visible = false;
    scene.add(arcLine);

    // 地面特效环 & PlayVision 战术虚线 & 粒子
    const shockMat = new THREE.MeshBasicMaterial({
      color: 0xf5c842,
      transparent: true,
      opacity: 0,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    const shockRing = new THREE.Mesh(new THREE.RingGeometry(0.45, 0.72, 36), shockMat);
    shockRing.rotation.x = -Math.PI / 2;
    shockRing.position.y = 0.064;
    shockRing.visible = false;
    scene.add(shockRing);

    const screenRingMat = new THREE.MeshBasicMaterial({
      color: 0xe5c158,
      transparent: true,
      opacity: 0,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    const screenRing = new THREE.Mesh(new THREE.RingGeometry(0.56, 0.76, 28), screenRingMat);
    screenRing.rotation.x = -Math.PI / 2;
    screenRing.position.y = 0.055;
    screenRing.visible = false;
    scene.add(screenRing);

    const playLinePos = new Float32Array(6);
    const playLineDist = new Float32Array(2);
    const playLineDistAttr = new THREE.BufferAttribute(playLineDist, 1);
    const playLineGeo = new THREE.BufferGeometry();
    playLineGeo.setAttribute('position', new THREE.BufferAttribute(playLinePos, 3));
    playLineGeo.setAttribute('lineDistance', playLineDistAttr);
    const playLineMat = new THREE.LineDashedMaterial({
      color: 0xfacc15,
      dashSize: 0.48,
      gapSize: 0.28,
      transparent: true,
      opacity: 0,
      depthWrite: false,
    });
    const playLine = new THREE.Line(playLineGeo, playLineMat);
    playLine.visible = false;
    scene.add(playLine);

    const foulRingMat = new THREE.MeshBasicMaterial({
      color: 0xef4444,
      transparent: true,
      opacity: 0,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    const foulRing = new THREE.Mesh(new THREE.RingGeometry(0.5, 0.92, 32), foulRingMat);
    foulRing.rotation.x = -Math.PI / 2;
    foulRing.position.y = 0.065;
    foulRing.visible = false;
    scene.add(foulRing);

    const reboundRingMat = new THREE.MeshBasicMaterial({
      color: 0x38bdf8,
      transparent: true,
      opacity: 0,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    const reboundRing = new THREE.Mesh(new THREE.RingGeometry(0.42, 0.86, 32), reboundRingMat);
    reboundRing.rotation.x = -Math.PI / 2;
    reboundRing.position.y = 0.062;
    reboundRing.visible = false;
    scene.add(reboundRing);

    const blockSlashMat = new THREE.MeshBasicMaterial({
      color: 0xfca5a5,
      transparent: true,
      opacity: 0,
      side: THREE.DoubleSide,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    const blockSlashMesh = new THREE.Mesh(
      new THREE.RingGeometry(0.48, 0.96, 24, 1, 0, Math.PI * 1.15),
      blockSlashMat
    );
    blockSlashMesh.visible = false;
    scene.add(blockSlashMesh);
    let blockSlashLife = 0;

    const SPARK_COUNT = 28;
    const sparkPos = new Float32Array(SPARK_COUNT * 3);
    const sparkVel: THREE.Vector3[] = Array.from({ length: SPARK_COUNT }, () => new THREE.Vector3());
    let sparkLife = 0;
    const sparkGeo = new THREE.BufferGeometry();
    sparkGeo.setAttribute('position', new THREE.BufferAttribute(sparkPos, 3));
    const sparkMat = new THREE.PointsMaterial({
      color: 0xfde047,
      size: 0.2,
      transparent: true,
      opacity: 0,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    const sparkPoints = new THREE.Points(sparkGeo, sparkMat);
    sparkPoints.visible = false;
    scene.add(sparkPoints);

    const triggerSparkBurst = (ox: number, oy: number, oz: number, colorHex: number, power = 1) => {
      sparkMat.color.setHex(colorHex);
      sparkLife = 1.0;
      for (let i = 0; i < SPARK_COUNT; i++) {
        sparkPos[i * 3] = ox;
        sparkPos[i * 3 + 1] = oy;
        sparkPos[i * 3 + 2] = oz;
        const angle = (i / SPARK_COUNT) * Math.PI * 2 + (i % 3) * 0.2;
        const speed = (2.1 + ((i * 19) % 10) * 0.34) * power;
        sparkVel[i].set(
          Math.cos(angle) * speed,
          (2.3 + ((i * 13) % 7) * 0.42) * power,
          Math.sin(angle) * speed
        );
      }
      sparkGeo.attributes.position.needsUpdate = true;
    };

    const labelTexCache = new Map<string, THREE.CanvasTexture>();
    const getCachedLabelTex = (label: string, accentHex: string, active: boolean) => {
      const key = `${label}|${accentHex}|${active ? 1 : 0}`;
      let tex = labelTexCache.get(key);
      if (!tex) {
        tex = createNumberSpriteTexture(label, accentHex, active);
        labelTexCache.set(key, tex);
      }
      return tex;
    };

    const jerseyTexCache = new Map<string, THREE.CanvasTexture>();
    const getCachedJerseyTex = (
      primaryHex: string,
      secondaryHex: string,
      jersey: number,
      teamAbbr: string
    ) => {
      const key = `${primaryHex}|${secondaryHex}|${jersey}|${teamAbbr}`;
      let tex = jerseyTexCache.get(key);
      if (!tex) {
        tex = createJerseyTorsoTexture(primaryHex, secondaryHex, jersey, teamAbbr);
        jerseyTexCache.set(key, tex);
      }
      return tex;
    };

    const faceTexCache = new Map<string, THREE.CanvasTexture>();
    const getCachedFaceTex = (
      skinHex: number,
      hairHex: number,
      facialHair: PersistentPlayer3D['appearanceDNA']['facialHair'],
      hasTaper: boolean
    ) => {
      const key = `${skinHex}|${hairHex}|${facialHair}|${hasTaper ? 1 : 0}`;
      let tex = faceTexCache.get(key);
      if (!tex) {
        tex = createCgFaceTexture(skinHex, hairHex, facialHair, hasTaper);
        faceTexCache.set(key, tex);
      }
      return tex;
    };

    // ===================== 纯表现回放状态 =====================
    const scratchHandR = new THREE.Vector3();
    const scratchDribbleOut = new THREE.Vector3();
    const scratchHoopVec = new THREE.Vector3();
    const prevBallWorldPos = new THREE.Vector3();
    let ballTrailSeeded = false;
    let dribbleRippleLife = 0;
    let dribbleRippleCooldown = 0;

    let activePos: SpatialPossessionTimeline | null = null;
    let lastEventObj: SimPossessionEvent | null = null;
    let lastReplayNonce = replayNonceRef.current;
    let playbackSec = 0;
    let firedCueIdx = 0;
    let lastCalloutText: string | null = null;
    let lastCalloutTone: BroadcastCallout['tone'] | null = null;
    let impactFired = false;
    let completeFired = false;
    let refWhistleFired = false;
    let foulWhistleFired = false;
    let ft1Fired = false;
    let ankleBreakFired = false;
    let releaseAuditEmitted = false;
    let leftNetSwish = 0;
    let rightNetSwish = 0;
    let leftRimFlex = 0;
    let rightRimFlex = 0;
    let shakePower = 0;
    let crowdBurstEnergy = 0;
    let lastReportedShotClock = -1;
    let lastReportedBeatLabel: string | null = null;
    let slowMoActiveRef = false;
    let auditSampleSeq = 0;
    let lastAuditSimSec = -1;
    let simSecSinceLastAudit = 0;
    let pendingDeadBallSnap = true;
    let pendingSubInIds: string[] = [];

    const resetAllBioAndClothStates = () => {
      for (let i = 0; i < entityContactBioStates.length; i++) {
        resetEntityContactBioState(entityContactBioStates[i]);
      }
      for (let s = 0; s < heroPool.length; s++) {
        const slot = heroPool[s];
        if (slot) resetHeroClothInertiaState(slot.rig);
      }
    };

    const syncEntitiesAppearance = (pos: SpatialPossessionTimeline, snapSprings: boolean) => {
      const f0 = pos.frames[0];
      if (!f0) return;
      const curSeasonYear = seasonYearRef.current;
      const actorEntIdx = (pos.actorTeam === 'home' ? 0 : 5) + pos.actorSlot;

      for (let i = 0; i < 10; i++) {
        const ent = allEntities[i];
        const snap = f0.players[i];
        if (!snap) continue;
        const playerSwapped = ent.playerId !== snap.playerId;
        ent.playerId = snap.playerId;
        ent.englishName = snap.englishName;
        ent.jersey = snap.jersey;
        ent.posLabel = snap.pos;

        if (snapSprings || playerSwapped) {
          resetPoseSearchState(entityPoseSearchStates[i]);
          resetDualFootLockState(entityFootLockStates[i]);
          resetHandContactHysteresisState(entityHandHystStates[i]);
          resetEntityContactBioState(entityContactBioStates[i]);
          entityMocapMetas[i].matched = false;
          entityMocapMetas[i].clipId = '';
          entityMocapMetas[i].source = null;
          entityMocapMetas[i].contactMask = 0;
        }

        const isFeatured = i === actorEntIdx;
        const lbl = `#${ent.jersey}`;
        const lKey = `${lbl}|${ent.teamHex}|${isFeatured ? 1 : 0}`;
        if (ent.lastLabelKey !== lKey) {
          ent.lastLabelKey = lKey;
          ent.spriteMat.map = getCachedLabelTex(lbl, ent.teamHex, isFeatured);
          ent.spriteMat.needsUpdate = true;
        }
        const teamAbbrStr = ent.teamSide === 'home' ? homeTeam.abbr : awayTeam.abbr;
        const jKey = `${ent.teamHex}|${ent.secondaryHex}|${ent.jersey}|${teamAbbrStr}`;
        if (ent.lastJerseyTexKey !== jKey) {
          ent.lastJerseyTexKey = jKey;
          ent.rig.torsoMat.map = getCachedJerseyTex(
            ent.teamHex,
            ent.secondaryHex,
            ent.jersey,
            teamAbbrStr
          );
          ent.rig.torsoMat.needsUpdate = true;
        }

        const sig = resolveSignatureProfile(ent.englishName, ent.posLabel, ent.playerId);
        ent.sigProfile = sig;
        ent.motionPkg = resolvePlayerMotionPackage(ent.englishName, ent.posLabel, ent.playerId);
        if (playerSwapped || !entityStarPackInit[i]) {
          entityStarPacks[i] = resolveStarSignaturePack(ent.englishName, ent.posLabel);
          entityStarPackInit[i] = 1;
          entityWeightKg[i] = THREE.MathUtils.clamp(
            98 * sig.heightScale * sig.torsoWidth * sig.torsoWidth,
            74,
            148
          );
          const posUpper = ent.posLabel.toUpperCase();
          const baseStr =
            posUpper === 'C'
              ? 82
              : posUpper === 'PF'
                ? 78
                : posUpper === 'SF'
                  ? 72
                  : posUpper === 'SG'
                    ? 66
                    : 62;
          entityStrengthRating[i] = THREE.MathUtils.clamp(
            baseStr + (sig.torsoWidth - 1.0) * 85,
            42,
            99
          );
        }
        const dna = resolvePlayerAppearanceDNA(
          ent.englishName,
          ent.playerId,
          ent.posLabel,
          sig.heightScale,
          sig.torsoWidth,
          sig.wingspanScale,
          curSeasonYear
        );
        ent.appearanceDNA = dna;
        const appKey = `${ent.playerId}|${ent.englishName}|${curSeasonYear}|${dna.hairStyle}|${dna.facialHair}|${dna.shortsFit}|${dna.skinHex}`;
        if (ent.lastAppearanceKey !== appKey) {
          ent.lastAppearanceKey = appKey;
          ent.lastBuildKey = appKey;
          applyPlayerAppearanceDNA(ent.rig, ent.bodyGroup, dna, ent.teamSide, ent.teamHex);
          if (loadedScultaPack) {
            syncRigSculptedHairOnDemand(ent.rig, entityActiveHairSlots[i], dna.hairStyle, loadedScultaPack);
          }
          ent.rig.faceMat.map = getCachedFaceTex(
            dna.skinHex,
            dna.hairHex,
            dna.facialHair,
            dna.hairStyle !== 'bald'
          );
          ent.rig.faceMat.needsUpdate = true;
        }

        if (snapSprings) {
          ent.pos.set(snap.x, 0, snap.z);
          ent.prevFramePos.copy(ent.pos);
          ent.vel.set(snap.vx, 0, snap.vz);
          ent.prevVel.copy(ent.vel);
          ent.smoothAccel.set(0, 0, 0);
          ent.jumpY = snap.jumpY;
          ent.prevJumpY = snap.jumpY;
          ent.facingYaw = snap.facingYaw;
          entityRenderFacingYaw[i] = snap.facingYaw;
          entitySpinOverlayYaw[i] = 0;
          entityPrevWasSpin[i] = 0;
          entityDribbleClipAgeSec[i] = 0;
          ent.stridePhase = snap.stridePhase;
          ent.dribblePhase = snap.dribblePhase;
          snapRigSpringState(ent.springState, ent.curPose);
          snapRigQuatSpringState(entityQuatSpringStates[i], ent.curPose);
          ent.root.position.set(ent.pos.x, 0, ent.pos.z);
        }
      }
      if (snapSprings) {
        for (let s = 0; s < heroPool.length; s++) {
          const slot = heroPool[s];
          if (slot) resetHeroClothInertiaState(slot.rig);
        }
        ballMesh.position.set(f0.ball.x, f0.ball.y, f0.ball.z);
        prevBallWorldPos.copy(ballMesh.position);
        ballTrailSeeded = false;
        trailMat.opacity = 0;
        dribbleRippleLife = 0;
        dribbleRippleCooldown = 0;
        dribbleRippleMat.opacity = 0;
        if (f0.referee) {
          refRoot.position.set(f0.referee.x, 0, f0.referee.z);
          refBodyGroup.rotation.set(0, f0.referee.facingYaw, 0);
          snapRigSpringState(refSpring, refCurPose);
        }
      }
    };

    const emitRenderVerificationSample = (
      pos: SpatialPossessionTimeline,
      evCur: SimPossessionEvent,
      phase: Render3DFrameSample['phase'],
      tNorm: number,
      withReleaseAudit: boolean
    ) => {
      const cb = onAuditSampleRef.current;
      if (!cb) return;
      const actorEntIdx = (pos.actorTeam === 'home' ? 0 : 5) + pos.actorSlot;
      const actorEnt = allEntities[actorEntIdx];

      const players: Render3DPlayerFrame[] = allEntities.map((ent) => {
        const isOff = ent.teamSide === (pos.offenseIsHome ? 'home' : 'away');
        const distHoop = distanceToHoopMeters(
          ent.pos.x,
          ent.pos.z,
          isOff ? pos.offenseIsHome : !pos.offenseIsHome
        );
        return {
          id: ent.playerId || `${ent.teamSide}-${ent.slotIndex}`,
          name: ent.englishName || `#${ent.jersey}`,
          teamSide: ent.teamSide,
          jersey: ent.jersey,
          pos: ent.posLabel,
          x: Number(ent.pos.x.toFixed(2)),
          y: Number(ent.jumpY.toFixed(2)),
          z: Number(ent.pos.z.toFixed(2)),
          courtX: worldToCourtX(ent.pos.x),
          courtY: worldToCourtY(ent.pos.z),
          speed: Number(ent.vel.length().toFixed(2)),
          action: ent.action,
          ikMode: ent.ikMode,
          distToHoop: Number(distHoop.toFixed(2)),
        };
      });

      const boundsAnomalies = auditPlayersBounds(evCur.index, evCur.quarter, evCur.clockStr, players);
      // 真实检验 Three.js 渲染网格坐标（仅在当前渲染帧落于出手释放帧 ±1.5 个权威物理帧窗口内时采样实时网格，
      // 防止低帧率/高倍速单帧跨过释放时刻 0.2s+ 后误将“落地/回防位置”当作出手点！）
      const useLiveRenderedPos =
        pos.releaseRecord !== null &&
        Math.abs(playbackSec - pos.releaseRecord.timeSec) <= Math.max(0.05, SPATIAL_DT * 1.5);
      const releaseAudit = withReleaseAudit
        ? audit3DReleaseEvent(
            evCur,
            homeTeam.id,
            useLiveRenderedPos ? actorEnt.pos.x : (pos.releaseRecord?.worldX ?? actorEnt.pos.x),
            useLiveRenderedPos ? actorEnt.pos.z : (pos.releaseRecord?.worldZ ?? actorEnt.pos.z),
            pos.releaseRecord?.action ?? actorEnt.action,
            pos.releaseRecord?.isRimFinish ?? pos.isRimFinish
          )
        : undefined;

      const dtSincePrev = Number(simSecSinceLastAudit.toFixed(4));
      const snapFlag = pendingDeadBallSnap;
      const subFlag = pendingSubInIds.length > 0 ? [...pendingSubInIds] : undefined;
      simSecSinceLastAudit = 0;
      pendingDeadBallSnap = false;
      pendingSubInIds = [];

      cb({
        sampleId: ++auditSampleSeq,
        timestampMs: Math.round(performance.now()),
        eventIndex: evCur.index,
        quarter: evCur.quarter,
        clockStr: evCur.clockStr,
        phase,
        tNorm: Number(tNorm.toFixed(3)),
        dtSimSec: dtSincePrev,
        isDeadBallSnap: snapFlag,
        subInPlayerIds: subFlag,
        ball: {
          x: Number(ballMesh.position.x.toFixed(2)),
          y: Number(ballMesh.position.y.toFixed(2)),
          z: Number(ballMesh.position.z.toFixed(2)),
          courtX: worldToCourtX(ballMesh.position.x),
          courtY: worldToCourtY(ballMesh.position.z),
        },
        players,
        releaseAudit,
        boundsAnomalies,
      });
    };

    const applyLiveQualityTier = (tier: SimQualityTier) => {
      if (!renderer || !container) return;
      const preset = SIM_QUALITY_PRESETS[tier];
      const rw = container.clientWidth || 640;
      const rh = container.clientHeight || 360;
      renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, preset.maxPixelRatio));
      renderer.setSize(rw, rh, false);
      renderer.shadowMap.enabled = preset.enableShadows;
      lightingRig.mainSpot.castShadow = preset.enableShadows;
      if (preset.enableShadows && preset.shadowMapSize > 0) {
        lightingRig.mainSpot.shadow.radius = preset.shadowRadius;
        lightingRig.mainSpot.shadow.camera.updateProjectionMatrix();
        if (lightingRig.mainSpot.shadow.mapSize.x !== preset.shadowMapSize) {
          lightingRig.mainSpot.shadow.mapSize.set(preset.shadowMapSize, preset.shadowMapSize);
          if (lightingRig.mainSpot.shadow.map) {
            lightingRig.mainSpot.shadow.map.dispose();
            lightingRig.mainSpot.shadow.map = null;
          }
        }
      }
      renderer.shadowMap.needsUpdate = true;
      courtMat.clearcoat = preset.floorClearcoat;
      courtMat.clearcoatRoughness = preset.floorClearcoatRoughness;
      courtMat.envMapIntensity = preset.envMapIntensity * 0.72;
      if (preset.enablePmremEnv) {
        lightingRig.ensurePmremEnv(preset.envMapIntensity);
      } else {
        scene.environment = null;
      }
      courtMat.needsUpdate = true;
      appliedQualityTier = tier;
      for (let s = 0; s < heroPool.length; s++) {
        const slot = heroPool[s];
        if (slot) {
          setHeroShadowCasting(slot.rig, preset.enableShadows);
        }
      }
      for (let ei = 0; ei < lod1Pool.length; ei++) {
        const slot = lod1Pool[ei];
        if (slot) {
          setHeroShadowCasting(slot.rig, preset.enableShadows);
        }
      }
      visualAudit.resetFrameWindow();
      autoDowngradeState.warmupSecRemaining = 1.5;
      autoDowngradeState.evalElapsedSec = 0;
      autoDowngradeState.consecutiveSlowWindows = 0;
      latestPixelMetrics = null;
    };

    const handleResize = () => {
      if (disposed || !container || !renderer) return;
      const rw = container.clientWidth || 640;
      const rh = container.clientHeight || 360;
      camera.aspect = rw / Math.max(1, rh);
      camera.updateProjectionMatrix();
      renderer.setSize(rw, rh, false);
      dirtyAuditSample = true;
    };
    const resizeObs =
      typeof ResizeObserver !== 'undefined' ? new ResizeObserver(handleResize) : null;
    resizeObs?.observe(container);
    window.addEventListener('resize', handleResize);

    let lastTs = performance.now();
    let frameParity = 0;
    let lastReplayMode = replayModeRef.current;
    let lastIsRevealed = isRevealedRef.current;
    let prevReplayCut: ReplayCameraCut | null = null;
    const otherPlayerPosScratch: THREE.Vector3[] = Array.from({ length: 10 }, () => new THREE.Vector3());
    const scratchDirectorInput: CameraDirectorInput = {
      mode: 'broadcast',
      replayMode: false,
      fovDeg: camera.fov,
      aspect: camera.aspect,
      playbackSec: 0,
      tNorm: 0,
      tReleaseSec: null,
      tImpactSec: 0,
      tPlayEndSec: 0,
      offSign: 1,
      isShotPlay: false,
      isDunk: false,
      isBlock: false,
      isFreeThrow: false,
      isHighlight: false,
      isIsoDribble: false,
      focusPos: allEntities[0].pos,
      focusJumpY: 0,
      focusHeightMeters: 2.0,
      actorPos: allEntities[0].pos,
      ballPos: ballMesh.position,
      otherPlayerPositions: otherPlayerPosScratch,
    };

    const animate = (now: number) => {
      if (disposed || !renderer) return;
      if (document.hidden) {
        rafId = 0;
        return;
      }
      rafId = requestAnimationFrame(animate);
      frameParity++;

      const rawFrameMs = Math.max(1, now - lastTs);
      const dtSec = Math.min(0.05, Math.max(0.001, rawFrameMs / 1000));
      lastTs = now;

      // 实时响应画质档位与自动/手动自适应开关
      autoDowngradeState.autoEnabled = autoQualityRef.current;
      if (qualityTierRef.current !== appliedQualityTier) {
        applyLiveQualityTier(qualityTierRef.current);
      }

      const ev = eventRef.current;
      const pos = spatialRef.current;
      if (!pos || pos.frames.length === 0) {
        renderer.render(scene, camera);
        return;
      }

      const replayTriggered = replayNonceRef.current !== lastReplayNonce;
      if (activePos !== pos || ev !== lastEventObj || replayTriggered) {
        const isConsecutive =
          !replayTriggered &&
          !replayModeRef.current &&
          activePos !== null &&
          pos.eventIndex === activePos.eventIndex + 1 &&
          pos.quarter === activePos.quarter &&
          !pos.isDeadBallStart;
        activePos = pos;
        lastEventObj = ev;
        lastReplayNonce = replayNonceRef.current;
        playbackSec = 0;
        firedCueIdx = 0;
        impactFired = false;
        completeFired = false;
        refWhistleFired = false;
        foulWhistleFired = false;
        ft1Fired = false;
        ankleBreakFired = false;
        releaseAuditEmitted = false;
        lastAuditSimSec = -1;
        lastReportedBeatLabel = null;
        setLiveBeatLabel(null);
        setMotionHudLabel(pos.motionHudLabel);
        pendingDeadBallSnap = !isConsecutive;
        if (!isConsecutive || replayTriggered) {
          pendingHeroLodCut = true;
        }
        pendingSubInIds = pos.subInPlayerIds.length > 0 ? [...pos.subInPlayerIds] : [];

        if (!isConsecutive) {
          leftRimFlex = 0;
          rightRimFlex = 0;
          leftNetSwish = 0;
          rightNetSwish = 0;
          shakePower = 0;
          blockSlashLife = 0;
          blockSlashMat.opacity = 0;
          sparkLife = 0;
          sparkMat.opacity = 0;
          shockMat.opacity = 0;
          foulRingMat.opacity = 0;
          reboundRingMat.opacity = 0;
          screenRingMat.opacity = 0;
          arcMat.opacity = 0;
          playLineMat.opacity = 0;
          trailMat.opacity = 0;
          ballTrailSeeded = false;
          dribbleRippleLife = 0;
          dribbleRippleCooldown = 0;
          dribbleRippleMat.opacity = 0;
        }
        lastCalloutText = null;
        lastCalloutTone = null;
        setCallout(null);
        syncEntitiesAppearance(pos, !isConsecutive);

        const initClock = pos.frames[0].shotClock;
        lastReportedShotClock = initClock;
        onShotClockRef.current?.(initClock);
        leftHoop.updateShotClock(initClock);
        rightHoop.updateShotClock(initClock);

        const qLbl = ev.quarter <= 4 ? `Q${ev.quarter}` : `OT${ev.quarter - 4}`;
        const showFinalJumbotron = isRevealedRef.current && !replayModeRef.current;
        if (!playingRef.current && showFinalJumbotron) {
          // 跳至终场或已揭晓暂停态：直接定格在回合落幕帧，不从 0 预览重演也不触发预演音效！
          playbackSec = pos.durationSec;
          impactFired = true;
          resetAllBioAndClothStates();
        }
        stadium.updateJumbotron(
          showFinalJumbotron ? ev.awayScore : (ev.preAwayScore ?? ev.awayScore),
          showFinalJumbotron ? ev.homeScore : (ev.preHomeScore ?? ev.homeScore),
          qLbl,
          ev.clockStr
        );

        const runPts = ev.runPoints ?? 0;
        const runTm = ev.runTeamId === homeTeam.id ? homeTeam : awayTeam;
        const hasTakeover = (ev.activeTakeovers?.length ?? 0) > 0;
        // 严禁在球未落地前用本回合结果剧透 RUN / TAKEOVER LED 灯带！
        if (showFinalJumbotron && runPts >= 7 && ev.runTeamId) {
          stadium.updateLedText(`🔥 ${runTm.abbr} ${runPts}-0 RUN · MAKE SOME NOISE!`, runTm.colors.primary);
        } else if (showFinalJumbotron && hasTakeover && ev.activeTakeovers?.[0]) {
          const tk = ev.activeTakeovers[0];
          const tkTm = tk.teamId === homeTeam.id ? homeTeam : awayTeam;
          stadium.updateLedText(`🔥 TAKEOVER · ${tk.label} ACTIVE!`, tkTm.colors.primary);
        } else if (ev.offenseTeamId !== homeTeam.id) {
          stadium.updateLedText(`⚡ DEFENSE!  ·  ${homeTeam.abbr} ARENA  ·  DEFENSE!`, homeTeam.colors.primary);
        } else {
          stadium.updateLedText(`${homeTeam.abbr} vs ${awayTeam.abbr}  ·  NBA 2K27 SIMCAST LIVE`, homeTeam.colors.primary);
        }
      } else if (
        !replayModeRef.current &&
        (lastReplayMode || (!lastIsRevealed && isRevealedRef.current))
      ) {
        // 终场后退出回放或点击跳至终场：立即恢复 3D 悬吊大屏为最新真实比分（绝不残留在 preScore）
        const qLbl = ev.quarter <= 4 ? `Q${ev.quarter}` : `OT${ev.quarter - 4}`;
        stadium.updateJumbotron(
          isRevealedRef.current ? ev.awayScore : (ev.preAwayScore ?? ev.awayScore),
          isRevealedRef.current ? ev.homeScore : (ev.preHomeScore ?? ev.homeScore),
          qLbl,
          ev.clockStr
        );
        if (!playingRef.current && isRevealedRef.current) {
          playbackSec = pos.durationSec;
          impactFired = true;
          resetAllBioAndClothStates();
        }
      }
      lastReplayMode = replayModeRef.current;
      lastIsRevealed = isRevealedRef.current;

      // 1. 影院级十佳球子弹慢镜 + 跳投4拍可读性缓拍（1x/2x 自动清晰呈现屈膝→举球→压腕，4x/12x 零干扰！）
      const baseScale = Math.max(0.5, timeScaleRef.current);
      const shouldSlowMo =
        playingRef.current &&
        baseScale <= 2.05 &&
        (pos.isDunk || pos.isBlock || (ev.isHighlight && pos.isMake)) &&
        playbackSec >= pos.tImpactSec - 0.38 &&
        playbackSec <= pos.tImpactSec + 0.14;
      if (shouldSlowMo !== slowMoActiveRef) {
        slowMoActiveRef = shouldSlowMo;
        setSlowMoBadge(shouldSlowMo);
      }

      const tRelSec = pos.releaseRecord?.timeSec ?? pos.tReleaseSec;
      const inShotReadabilityWindow =
        playingRef.current &&
        baseScale <= 2.05 &&
        !shouldSlowMo &&
        pos.isShotPlay &&
        !pos.isDunk &&
        !pos.isLayup &&
        tRelSec !== null &&
        playbackSec >= tRelSec - 0.44 &&
        playbackSec <= tRelSec + 0.14;

      const effScale = shouldSlowMo
        ? baseScale * 0.42
        : inShotReadabilityWindow
          ? baseScale * 0.72
          : baseScale;
      const dtSim = playingRef.current ? dtSec * effScale : 0;
      const isFinalSettledPause =
        !playingRef.current && isRevealedRef.current && !replayModeRef.current;
      const previewStopSec = Math.min(pos.tBringUpEndSec + 0.2, pos.durationSec * 0.35);
      const isAuditFrozen = auditFreezeSecRef.current !== null;
      const isPausedFrozen =
        isAuditFrozen || (!playingRef.current && (isFinalSettledPause || playbackSec >= previewStopSec));
      const fxDt = isPausedFrozen ? 0 : dtSec;
      const canRevealOutcomeFx =
        impactFired || (isRevealedRef.current && !replayModeRef.current);
      if (isAuditFrozen) {
        playbackSec = THREE.MathUtils.clamp(auditFreezeSecRef.current!, 0, pos.durationSec);
      } else if (playingRef.current) {
        playbackSec = Math.min(pos.durationSec, playbackSec + dtSim);
        simSecSinceLastAudit += dtSim;
      } else if (!isPausedFrozen) {
        playbackSec = Math.min(previewStopSec, playbackSec + dtSec * 0.85);
      }

      // 2. 忠实插值 24Hz 权威关键帧 (frameA <-> frameB, alpha ∈ [0,1])
      const fFloat = Math.max(0, playbackSec / SPATIAL_DT);
      const maxIdx = pos.frames.length - 1;
      const idxA = Math.min(maxIdx, Math.floor(fFloat));
      const idxB = Math.min(maxIdx, idxA + 1);
      const alpha = idxA === idxB ? 0 : Math.max(0, Math.min(1, fFloat - idxA));
      const frameA = pos.frames[idxA];
      const frameB = pos.frames[idxB];
      const tNorm = THREE.MathUtils.lerp(frameA.tNorm, frameB.tNorm, alpha);

      // 进攻时钟与顶部战术后撤标签（直播态与定格审计帧均精确同步当前 playbackSec 对应的权威时钟！）
      if (shouldSyncShotClock(playingRef.current, isAuditFrozen) && frameA.shotClock !== lastReportedShotClock) {
        lastReportedShotClock = frameA.shotClock;
        onShotClockRef.current?.(frameA.shotClock);
        leftHoop.updateShotClock(frameA.shotClock);
        rightHoop.updateShotClock(frameA.shotClock);
      }
      const nextBeat = frameA.activeBeatLabel ?? null;
      if (nextBeat !== lastReportedBeatLabel) {
        lastReportedBeatLabel = nextBeat;
        setLiveBeatLabel(nextBeat);
      }

      // 3. Step A: 忠实插值 10 名持久化球员的 24Hz 权威坐标/速度，并执行全场地 10 人解剖体碰撞代理求解（零改写 24Hz 真相源！）
      const nowSec = isAuditFrozen ? playbackSec : now * 0.001;
      const bioDt = isPausedFrozen ? 0 : dtSec;
      const bioTimeSec = isPausedFrozen ? playbackSec : nowSec;
      const actorEntIdx = (pos.actorTeam === 'home' ? 0 : 5) + pos.actorSlot;
      const handlerEntIdx = (pos.handlerTeam === 'home' ? 0 : 5) + pos.handlerSlot;
      const actorEnt = allEntities[actorEntIdx];
      const handlerEnt = allEntities[handlerEntIdx];
      const bA = frameA.ball;
      const bB = frameB.ball;
      const interpBallX = THREE.MathUtils.lerp(bA.x, bB.x, alpha);
      const interpBallY = THREE.MathUtils.lerp(bA.y, bB.y, alpha);
      const interpBallZ = THREE.MathUtils.lerp(bA.z, bB.z, alpha);
      const isBallInFlightNow =
        bA.showArc || bA.mode === 'pass' || bA.mode === 'shot' || bA.mode === 'loose';
      const accelLerp = 1 - Math.exp(-dtSec * 8.5);
      const targetRimX = pos.offSign * HOOP_X;
      let activeCollisionCount = 0;

      for (let i = 0; i < 10; i++) {
        const ent = allEntities[i];
        const pA = frameA.players[i];
        const pB = frameB.players[i];
        if (!pA || !pB) {
          entityValidFrame[i] = 0;
          entityMocapMetas[i].matched = false;
          entityMocapMetas[i].contactMask = 0;
          continue;
        }
        entityValidFrame[i] = 1;

        ent.pos.set(
          THREE.MathUtils.lerp(pA.x, pB.x, alpha),
          0,
          THREE.MathUtils.lerp(pA.z, pB.z, alpha)
        );
        ent.vel.set(
          THREE.MathUtils.lerp(pA.vx, pB.vx, alpha),
          0,
          THREE.MathUtils.lerp(pA.vz, pB.vz, alpha)
        );
        // 平滑世界空间加速度（加速爆发前倾 / 刹车坐胯 / 弧线向内压弯 Banking，绝不抖动！）
        const rawDtAcc = Math.max(0.012, dtSim > 0 ? dtSim : dtSec);
        const rawAx = isPausedFrozen ? 0 : THREE.MathUtils.clamp((ent.vel.x - ent.prevVel.x) / rawDtAcc, -14, 14);
        const rawAz = isPausedFrozen ? 0 : THREE.MathUtils.clamp((ent.vel.z - ent.prevVel.z) / rawDtAcc, -14, 14);
        if (isPausedFrozen) {
          ent.smoothAccel.set(0, 0, 0);
        } else {
          ent.smoothAccel.x = THREE.MathUtils.lerp(ent.smoothAccel.x, rawAx, accelLerp);
          ent.smoothAccel.z = THREE.MathUtils.lerp(ent.smoothAccel.z, rawAz, accelLerp);
        }
        ent.prevVel.copy(ent.vel);

        ent.jumpY = THREE.MathUtils.lerp(pA.jumpY, pB.jumpY, alpha);
        ent.facingYaw = pA.facingYaw + wrapDeltaAngle(pB.facingYaw, pA.facingYaw) * alpha;
        ent.stridePhase = THREE.MathUtils.lerp(pA.stridePhase, pB.stridePhase, alpha);
        ent.dribblePhase = THREE.MathUtils.lerp(pA.dribblePhase, pB.dribblePhase, alpha);
        ent.action = (alpha < 0.5 ? pA.action : pB.action) as BasketballAction;
        ent.actionPhase =
          pA.action === pB.action
            ? THREE.MathUtils.lerp(pA.actionPhase, pB.actionPhase, alpha)
            : alpha < 0.5
              ? pA.actionPhase
              : pB.actionPhase;
        ent.ikMode = alpha < 0.5 ? pA.ikMode : pB.ikMode;
        ent.ikBlend = THREE.MathUtils.lerp(pA.ikBlend, pB.ikBlend, alpha);

        const velLocalY = isPausedFrozen
          ? 0
          : THREE.MathUtils.clamp((ent.jumpY - ent.prevJumpY) / rawDtAcc, -8, 8);
        ent.prevJumpY = ent.jumpY;

        // 将速度、加速度投影到球员局部坐标系（+Z 正前，+X 右侧）
        const fwdX = Math.sin(ent.facingYaw);
        const fwdZ = Math.cos(ent.facingYaw);
        const rightX = Math.cos(ent.facingYaw);
        const rightZ = -Math.sin(ent.facingYaw);
        const curSpd = isPausedFrozen ? 0 : ent.vel.length();
        const velLocalFwd = isPausedFrozen ? 0 : ent.vel.x * fwdX + ent.vel.z * fwdZ;
        const velLocalLat = isPausedFrozen ? 0 : ent.vel.x * rightX + ent.vel.z * rightZ;
        const accelLocalFwd = ent.smoothAccel.x * fwdX + ent.smoothAccel.z * fwdZ;
        const accelLocalLat = ent.smoothAccel.x * rightX + ent.smoothAccel.z * rightZ;

        entityVelLocalY[i] = velLocalY;
        entityCurSpd[i] = curSpd;
        entityVelLocalFwd[i] = velLocalFwd;
        entityVelLocalLat[i] = velLocalLat;
        entityAccelLocalFwd[i] = accelLocalFwd;
        entityAccelLocalLat[i] = accelLocalLat;

        // 填充预分配碰撞代理采样结构体（零 GC，严禁改写 ent.pos / ent.jumpY）
        const cSample = collisionSamples[activeCollisionCount++];
        cSample.x = ent.pos.x;
        cSample.y = ent.jumpY;
        cSample.z = ent.pos.z;
        cSample.facingYaw = ent.facingYaw;
        cSample.teamSide = ent.teamSide;
        cSample.heightScale = ent.sigProfile.heightScale;
        cSample.torsoWidth = ent.sigProfile.torsoWidth;
        cSample.weightKg = entityWeightKg[i];
        cSample.strengthRating = entityStrengthRating[i];
        cSample.action = ent.action;
        cSample.bioState = entityContactBioStates[i];
      }

      if (activeCollisionCount > 0) {
        solveCourtCollisionProxies(
          collisionSamples as readonly CollisionPlayerSample[],
          activeCollisionCount,
          bioDt
        );
      }

      // Step B: 逐球员执行 Base/M1 + SO(3) 惯性化 → M4a 球星招牌包 → M3a 接触/次级生物力学 → 双脚世界锁定 IK！
      for (let i = 0; i < 10; i++) {
        if (!entityValidFrame[i]) continue;
        const ent = allEntities[i];
        const velLocalY = entityVelLocalY[i];
        const curSpd = entityCurSpd[i];
        const velLocalFwd = entityVelLocalFwd[i];
        const velLocalLat = entityVelLocalLat[i];
        const accelLocalFwd = entityAccelLocalFwd[i];
        const accelLocalLat = entityAccelLocalLat[i];

        const dxBall = interpBallX - ent.pos.x;
        const dzBall = interpBallZ - ent.pos.z;
        const horizBallDist = Math.hypot(dxBall, dzBall);
        const ballYawWorld = horizBallDist > 0.25 ? Math.atan2(dxBall, dzBall) : ent.facingYaw;
        const lookYawToBall = horizBallDist > 0.25 ? wrapDeltaAngle(ballYawWorld, ent.facingYaw) : 0;
        const eyeY = 1.66 * ent.sigProfile.heightScale + ent.jumpY;
        const lookPitchToBall =
          horizBallDist > 0.35 ? -Math.atan2(interpBallY - eyeY, horizBallDist) : 0;
        const entIsOffense = ent.teamSide === (pos.offenseIsHome ? 'home' : 'away');

        // 左手运球强制路由至左手镜像动捕切片；运球动作启用强滞回 + 拍顶接缝切招防抖，彻底杜绝拍球中途高频切换切片引发躯干旋转抽搐！
        const forcedClipId =
          ent.action === 'dribble-run' && ent.ikMode === 'left-ball'
            ? 'sm_dribble_left_hand'
            : undefined;
        const isDribbleAct = ent.action.startsWith('dribble-');
        const isSignatureShotAct =
          ent.action === 'shoot-jumper' ||
          ent.action === 'shoot-stepback' ||
          ent.action === 'shoot-fadeaway';

        if (isDribbleAct) {
          const psState = entityPoseSearchStates[i];
          const actionChanged = ent.action !== psState.currentAction;
          if (actionChanged) {
            psState.prevAction = psState.currentAction;
            psState.currentAction = ent.action;
            entityDribbleClipAgeSec[i] = 0;
          } else {
            entityDribbleClipAgeSec[i] += bioDt;
          }

          if (forcedClipId) {
            const switched = psState.selectedClipId !== forcedClipId;
            psState.selectedClipId = forcedClipId;
            psState.selectedFromCrossAction = false;
            psState.phaseOffset = 0;
            if (switched) entityDribbleClipAgeSec[i] = 0;
            scratchPoseSearchResult.clipId = forcedClipId;
            scratchPoseSearchResult.phaseOffset = 0;
            scratchPoseSearchResult.actionChanged = actionChanged;
            scratchPoseSearchResult.clipSwitched = switched;
            scratchPoseSearchResult.matchedCrossAction = false;
          } else {
            const twoPi = Math.PI * 2;
            const dribbleCycleNorm = (((ent.dribblePhase % twoPi) + twoPi) % twoPi) / twoPi;
            // 仅在动作切换、尚无选中切片，或处于高位口袋接缝且已稳定播放 >=0.65s 时才评估切换运球切片
            const atDribbleSeam = dribbleCycleNorm < 0.12 || dribbleCycleNorm > 0.88;
            const canEvaluateDribbleSwitch =
              actionChanged ||
              !psState.selectedClipId ||
              (atDribbleSeam && entityDribbleClipAgeSec[i] >= 0.65);

            if (canEvaluateDribbleSwitch) {
              let desiredContact = ent.jumpY <= 0.05 ? CONTACT_BIT.L_FOOT_FLOOR | CONTACT_BIT.R_FOOT_FLOOR : 0;
              if (ent.ikMode === 'right-ball') desiredContact |= CONTACT_BIT.R_HAND_BALL;
              else if (ent.ikMode === 'left-ball') desiredContact |= CONTACT_BIT.L_HAND_BALL;
              else if (ent.ikMode === 'both-ball') {
                desiredContact |= CONTACT_BIT.L_HAND_BALL | CONTACT_BIT.R_HAND_BALL;
              }
              scratchHeroAngVel.spinePitch = ent.springState.spinePitch.v;
              scratchHeroAngVel.lShoulderX = ent.springState.lShoulderX.v;
              scratchHeroAngVel.rShoulderX = ent.springState.rShoulderX.v;
              scratchHeroAngVel.rElbowX = ent.springState.rElbowX.v;
              scratchHeroAngVel.lHipX = ent.springState.lHipX.v;
              scratchHeroAngVel.rHipX = ent.springState.rHipX.v;

              scratchMotionMatchQuery.currentPose = ent.curPose;
              scratchMotionMatchQuery.desiredVelLocalX = velLocalLat;
              scratchMotionMatchQuery.desiredVelLocalY = velLocalY;
              scratchMotionMatchQuery.desiredVelLocalZ = velLocalFwd;
              scratchMotionMatchQuery.desiredContactMask = desiredContact;
              scratchMotionMatchQuery.currentClipId = actionChanged ? undefined : psState.selectedClipId;
              scratchMotionMatchQuery.maxEntryWindow = 0.0;
              scratchMotionMatchQuery.switchHysteresis = actionChanged ? 0.16 : 0.65;
              scratchMotionMatchQuery.yawContinuityWeight = 1.45;
              scratchMotionMatchQuery.maxYawJumpRad = actionChanged ? undefined : 0.35;

              const mmRes = selectMotionMatchedClipForAction(
                ent.action,
                scratchMotionMatchQuery,
                SHARED_MOTION_MATCH_RESULT
              );
              if (mmRes.clip) {
                const switched = psState.selectedClipId !== mmRes.clip.id;
                psState.selectedClipId = mmRes.clip.id;
                psState.selectedFromCrossAction = false;
                psState.phaseOffset = 0;
                if (switched) entityDribbleClipAgeSec[i] = 0;
                scratchPoseSearchResult.clipId = mmRes.clip.id;
                scratchPoseSearchResult.phaseOffset = 0;
                scratchPoseSearchResult.actionChanged = actionChanged;
                scratchPoseSearchResult.clipSwitched = switched;
                scratchPoseSearchResult.matchedCrossAction = false;
              } else {
                scratchPoseSearchResult.clipId = psState.selectedClipId;
                scratchPoseSearchResult.phaseOffset = 0;
                scratchPoseSearchResult.actionChanged = actionChanged;
                scratchPoseSearchResult.clipSwitched = false;
                scratchPoseSearchResult.matchedCrossAction = false;
              }
            } else {
              scratchPoseSearchResult.clipId = psState.selectedClipId;
              scratchPoseSearchResult.phaseOffset = 0;
              scratchPoseSearchResult.actionChanged = false;
              scratchPoseSearchResult.clipSwitched = false;
              scratchPoseSearchResult.matchedCrossAction = false;
            }
          }
        } else {
          entityDribbleClipAgeSec[i] = 0;
          scratchPoseSearchQuery.action = ent.action;
          scratchPoseSearchQuery.curPose = ent.curPose;
          scratchPoseSearchQuery.springState = ent.springState;
          scratchPoseSearchQuery.speed = curSpd;
          scratchPoseSearchQuery.velLocalFwd = velLocalFwd;
          scratchPoseSearchQuery.velLocalLat = velLocalLat;
          scratchPoseSearchQuery.accelMag = Math.hypot(accelLocalFwd, accelLocalLat);
          scratchPoseSearchQuery.ikMode = ent.ikMode;
          scratchPoseSearchQuery.jumpY = ent.jumpY;
          scratchPoseSearchQuery.motionPkg = ent.motionPkg;
          scratchPoseSearchQuery.slotIndex = ent.slotIndex;
          scratchPoseSearchQuery.dtSec = bioDt;
          scratchPoseSearchQuery.forcedClipId = forcedClipId;
          evaluateContinuousPoseSearch(
            entityPoseSearchStates[i],
            scratchPoseSearchQuery,
            scratchPoseSearchResult
          );

          // Motion Matching 2.0 速度/轨迹/接触图协同精选（15Hz 零 GC，保留签名投篮包优先权）
          if (
            !forcedClipId &&
            !isSignatureShotAct &&
            (scratchPoseSearchResult.actionChanged ||
              scratchPoseSearchResult.clipSwitched ||
              frameParity % 4 === i % 4)
          ) {
            let desiredContact = ent.jumpY <= 0.05 ? CONTACT_BIT.L_FOOT_FLOOR | CONTACT_BIT.R_FOOT_FLOOR : 0;
            if (ent.ikMode === 'both-ball') {
              desiredContact |= CONTACT_BIT.L_HAND_BALL | CONTACT_BIT.R_HAND_BALL;
            } else if (ent.ikMode === 'right-ball') {
              desiredContact |= CONTACT_BIT.R_HAND_BALL;
            } else if (ent.ikMode === 'left-ball') {
              desiredContact |= CONTACT_BIT.L_HAND_BALL;
            }
            scratchHeroAngVel.spinePitch = ent.springState.spinePitch.v;
            scratchHeroAngVel.lShoulderX = ent.springState.lShoulderX.v;
            scratchHeroAngVel.rShoulderX = ent.springState.rShoulderX.v;
            scratchHeroAngVel.rElbowX = ent.springState.rElbowX.v;
            scratchHeroAngVel.lHipX = ent.springState.lHipX.v;
            scratchHeroAngVel.rHipX = ent.springState.rHipX.v;

            scratchMotionMatchQuery.currentPose = ent.curPose;
            scratchMotionMatchQuery.desiredVelLocalX = velLocalLat;
            scratchMotionMatchQuery.desiredVelLocalY = velLocalY;
            scratchMotionMatchQuery.desiredVelLocalZ = velLocalFwd;
            scratchMotionMatchQuery.desiredContactMask = desiredContact;
            scratchMotionMatchQuery.currentClipId = entityPoseSearchStates[i].selectedClipId;
            scratchMotionMatchQuery.maxEntryWindow = 0.3;
            scratchMotionMatchQuery.switchHysteresis = 0.16;
            scratchMotionMatchQuery.yawContinuityWeight = 0.45;
            scratchMotionMatchQuery.maxYawJumpRad = undefined;

            const mmRes = selectMotionMatchedClipForAction(
              ent.action,
              scratchMotionMatchQuery,
              SHARED_MOTION_MATCH_RESULT
            );
            if (mmRes.clip) {
              const switched = entityPoseSearchStates[i].selectedClipId !== mmRes.clip.id;
              entityPoseSearchStates[i].selectedClipId = mmRes.clip.id;
              if (switched || scratchPoseSearchResult.actionChanged) {
                entityPoseSearchStates[i].phaseOffset = mmRes.entryPhase;
              }
              scratchPoseSearchResult.clipId = mmRes.clip.id;
              scratchPoseSearchResult.phaseOffset = entityPoseSearchStates[i].phaseOffset;
            }
          }
        }

        scratchEvalInput.action = ent.action;
        scratchEvalInput.phase = ent.actionPhase;
        scratchEvalInput.speed = curSpd;
        scratchEvalInput.stridePhase = ent.stridePhase;
        scratchEvalInput.nowSec = nowSec;
        scratchEvalInput.dribblePhase = ent.dribblePhase;
        scratchEvalInput.jumpY = ent.jumpY;
        scratchEvalInput.slotIndex = ent.slotIndex;
        scratchEvalInput.motionPkg = ent.motionPkg;
        scratchEvalInput.velLocalFwd = velLocalFwd;
        scratchEvalInput.velLocalLat = velLocalLat;
        scratchEvalInput.accelLocalFwd = accelLocalFwd;
        scratchEvalInput.accelLocalLat = accelLocalLat;
        scratchEvalInput.lookYawToBall = lookYawToBall;
        scratchEvalInput.lookPitchToBall = lookPitchToBall;
        scratchEvalInput.isOffense = entIsOffense;
        scratchEvalInput.isBallInFlight = isBallInFlightNow;
        scratchEvalInput.mocapClipId = scratchPoseSearchResult.clipId;
        scratchEvalInput.mocapPhaseOffset = scratchPoseSearchResult.phaseOffset;
        scratchEvalInput.mocapMetaOut = entityMocapMetas[i];
        evaluateBasketballPose(scratchEvalInput, ent.targetPose);

        // 采样 M1 零 GC 10 指独立动捕通道（或从目标姿态填充自然中性回退）
        const fingersBuf = entityFingers10[i];
        const meta = entityMocapMetas[i];
        let hasMocapFingers = false;
        if (meta.matched && meta.clipId) {
          const clip = getMocapClip(meta.clipId);
          if (clip) {
            const mPhase = computeMocapSamplePhase(
              clip,
              ent.action,
              ent.actionPhase,
              ent.dribblePhase,
              bioTimeSec,
              ent.slotIndex,
              entityPoseSearchStates[i].phaseOffset
            );
            if (sampleClipFingers(clip, mPhase, fingersBuf)) {
              hasMocapFingers = true;
            }
          }
        }
        if (!hasMocapFingers) {
          const lc = ent.targetPose.lFingerCurl;
          const rc = ent.targetPose.rFingerCurl;
          fingersBuf[0] = lc * 0.72;
          fingersBuf[1] = lc * 0.94;
          fingersBuf[2] = lc;
          fingersBuf[3] = lc * 1.04;
          fingersBuf[4] = lc * 1.08;
          fingersBuf[5] = rc * 0.72;
          fingersBuf[6] = rc * 0.94;
          fingersBuf[7] = rc;
          fingersBuf[8] = rc * 1.04;
          fingersBuf[9] = rc * 1.08;
        }

        // B.1: M4a 7 大类球星招牌动作包调制在 SO(3) 惯性化之前施加于 ent.targetPose，
        // 让所有运球变向、投篮过渡与招牌手势都自动享受临界阻尼四元数平滑与角速度限幅，根除无滤波偏航注入！
        scratchStarCtx.pack = entityStarPacks[i];
        scratchStarCtx.action = ent.action;
        scratchStarCtx.progress = ent.actionPhase;
        scratchStarCtx.timeSec = bioTimeSec;
        scratchStarCtx.dribblePhase = ent.dribblePhase;
        scratchStarCtx.weight = 1.0;
        const shouldModFingers = !hasMocapFingers || isSignatureFingerAction(ent.action);
        applyStarSignaturePoseModulation(
          ent.targetPose,
          shouldModFingers ? fingersBuf : null,
          scratchStarCtx as StarPoseModulationContext
        );

        // B.2: 按动作类型定制上下肢分离过渡半衰期 + SO(3) 球关节四元数惯性化与角速度限幅
        resolveActionTransitionConfig(
          entityPoseSearchStates[i].prevAction,
          ent.action,
          effScale,
          scratchTransitionConfig
        );
        stepAndApplyQuaternionInertializedRig(
          ent.rig,
          ent.springState,
          entityQuatSpringStates[i],
          ent.targetPose,
          ent.curPose,
          scratchTransitionConfig,
          dtSec
        );

        // 记录 SO(3) 后基础姿态快照，随后叠加内部自带弹簧滤波的 M3a 并无漂移桥接回 ent.rig
        copyRigPoseInPlace(scratchPreModPose, ent.curPose);

        // B.3: M3a 接触驱动运动学（三段滚足+落地缓冲回弹 + 碰撞对抗回弹 + 体能呼吸/质心惯性滞后 + 球/篮筐注视追踪）
        const bioState = entityContactBioStates[i];
        const isAirborne = ent.jumpY > 0.04;
        const isCutting =
          ent.action === 'dribble-crossover' ||
          ent.action === 'dribble-between-legs' ||
          ent.action === 'dribble-behind-back' ||
          ent.action === 'dribble-in-and-out' ||
          ent.action === 'dribble-stepback-escape' ||
          ent.action === 'dribble-spin' ||
          ent.action === 'defense-slide' ||
          ent.action === 'layup-eurostep' ||
          Math.abs(accelLocalLat) > 3.0;

        scratchFootRollParams.dt = bioDt;
        scratchFootRollParams.worldY = ent.jumpY;
        scratchFootRollParams.verticalVel = velLocalY;
        scratchFootRollParams.localVx = velLocalLat;
        scratchFootRollParams.localVz = velLocalFwd;
        scratchFootRollParams.contactMask = meta.contactMask;
        scratchFootRollParams.gaitPhase = ent.stridePhase;
        scratchFootRollParams.isAirborne = isAirborne;
        scratchFootRollParams.isCutting = isCutting;
        applyFootRollAndLandingRebound(ent.curPose, bioState, scratchFootRollParams);

        applyCollisionRecoilToPose(ent.curPose, bioState, bioDt);

        const rawStamina = ev.staminaSnapshot?.[ent.playerId];
        const playerStamina =
          rawStamina !== undefined && Number.isFinite(rawStamina)
            ? THREE.MathUtils.clamp(rawStamina / 100, 0, 1)
            : 0.82;
        scratchBioMotionParams.dt = bioDt;
        scratchBioMotionParams.stamina = playerStamina;
        scratchBioMotionParams.speed = curSpd;
        scratchBioMotionParams.localAx = accelLocalLat;
        scratchBioMotionParams.localAz = accelLocalFwd;
        scratchBioMotionParams.isAirborne = isAirborne;
        scratchBioMotionParams.action = ent.action;
        applySecondaryBioMotion(ent.curPose, bioState, scratchBioMotionParams);

        const gazeWeight =
          ent.action === 'celebrate' ? 0 : ent.action === 'foul-call' ? 0.2 : 0.88;
        scratchGazeParams.dt = bioDt;
        scratchGazeParams.playerX = ent.pos.x;
        scratchGazeParams.playerY = ent.jumpY;
        scratchGazeParams.playerZ = ent.pos.z;
        scratchGazeParams.facingYaw = ent.facingYaw;
        scratchGazeParams.heightScale = ent.sigProfile.heightScale;
        scratchGazeParams.ballX = interpBallX;
        scratchGazeParams.ballY = interpBallY;
        scratchGazeParams.ballZ = interpBallZ;
        scratchGazeParams.rimX = entIsOffense ? targetRimX : undefined;
        scratchGazeParams.rimY = entIsOffense ? HOOP_Y : undefined;
        scratchGazeParams.rimZ = entIsOffense ? 0 : undefined;
        scratchGazeParams.trackRim = false;
        scratchGazeParams.action = ent.action;
        scratchGazeParams.weight = gazeWeight;
        applyBallTrackingGaze(ent.curPose, bioState, scratchGazeParams);

        // 将 M3a 调制增量精准写入 ent.rig（完整保留 7 处 SO(3) 球关节惯性化状态！）
        applyPostModulationToArticulatedRig(ent.rig, scratchPreModPose, ent.curPose);

        // B.3b: 60fps 表现层平滑朝向（renderFacingYaw 指数跟随 + dribble-spin 360° 零跳变平滑叠加，定格/切回合即刻对齐！）
        if (isAuditFrozen) {
          entityRenderFacingYaw[i] = ent.facingYaw;
        } else {
          if (entityPrevWasSpin[i] === 1 && ent.action !== 'dribble-spin') {
            // 若转身中途被抢断/合球打断，将残余旋转角折入 renderFacingYaw，保证最短弧丝滑过渡、零瞬跳！
            entityRenderFacingYaw[i] = wrapAnglePi(
              entityRenderFacingYaw[i] + entitySpinOverlayYaw[i]
            );
          }
          const yawFollowAlpha = bioDt > 0 ? 1 - Math.exp(-18 * bioDt) : 1;
          entityRenderFacingYaw[i] = wrapAnglePi(
            entityRenderFacingYaw[i] +
              wrapDeltaAngle(ent.facingYaw, entityRenderFacingYaw[i]) * yawFollowAlpha
          );
        }
        const spinOverlayYaw = computeDribbleSpinOverlayYaw(ent.action, ent.actionPhase);
        entitySpinOverlayYaw[i] = spinOverlayYaw;
        entityPrevWasSpin[i] = ent.action === 'dribble-spin' ? 1 : 0;
        const renderTotalYaw = entityRenderFacingYaw[i] + spinOverlayYaw;

        ent.root.position.set(ent.pos.x, 0, ent.pos.z);
        ent.bodyGroup.position.y = ent.jumpY;
        ent.bodyGroup.rotation.set(0, renderTotalYaw, 0);

        // B.4a: 真正接入双脚世界空间锁定 + 独立二骨腿部 IK（结合 contactMask 支撑脚锁 + 落地贴地残差校准）
        scratchFootIKParams.jumpY = ent.jumpY;
        scratchFootIKParams.speed = curSpd;
        scratchFootIKParams.stridePhase = ent.stridePhase;
        scratchFootIKParams.dtSec = bioDt;
        scratchFootIKParams.heightScale = ent.sigProfile.heightScale;
        scratchFootIKParams.contactMask = meta.contactMask;
        scratchFootIKParams.mocapMatched = meta.matched;
        scratchFootIKParams.action = ent.action;
        scratchFootIKParams.isPausedFrozen = isPausedFrozen;
        solveDualFootGroundedLegIK(
          ent.rig,
          ent.bodyGroup,
          entityFootLockStates[i],
          scratchFootIKParams
        );

        // 动态接触阴影：离地越高，地面接触阴影越扩散、越柔和（让球员真正踩在木地板上！）
        const jumpSpread = 1 + Math.min(0.85, ent.jumpY * 0.55);
        ent.shadowMesh.scale.set(jumpSpread, jumpSpread, 1);
        ent.shadowMat.opacity = Math.max(0.18, 0.72 - ent.jumpY * 0.42);

        // 广播/导演/2K/特写彻底取消常驻彩色脚环，仅在「俯视战术」保留球队脚环
        const isTacticalView = camModeRef.current === 'tactical';
        ent.ringMesh.visible = isTacticalView;

        const inTakeover =
          canRevealOutcomeFx && ev.activeTakeovers?.some((tk) => tk.playerId === ent.playerId);
        if (inTakeover) {
          const pulse = 1.04 + Math.sin(nowSec * 10) * 0.08;
          ent.haloMesh.scale.set(pulse, pulse, 1);
          ent.haloMat.opacity = isTacticalView ? 0.78 : 0.34;
          ent.haloMat.color.setHex(0xf43f5e);
        } else if (i === actorEntIdx && isTacticalView) {
          const pulse = 1 + Math.sin(nowSec * 7) * 0.08;
          ent.haloMesh.scale.set(pulse, pulse, 1);
          ent.haloMat.opacity = 0.65;
          ent.haloMat.color.setHex(
            !canRevealOutcomeFx
              ? 0xf5c842
              : ev.triggeredBadges.some((b) => b.tier === 'legend')
                ? 0xf43f5e
                : ev.triggeredBadges.some((b) => b.tier === 'hof')
                  ? 0xc084fc
                  : 0xf5c842
          );
        } else {
          ent.haloMat.opacity = 0;
        }
        ent.haloMesh.visible = ent.haloMat.opacity > 0.005;
      }

      // 4. 篮球忠实表现（60fps 丝滑重力 V 形运球压扁 + 触地涟漪 + 短距运动光带 + 精确投篮弧线 + 24Hz 权威插值！）
      let showArc = false;
      let floorImpactPulseLive = 0;

      dribbleRippleCooldown = Math.max(0, dribbleRippleCooldown - fxDt);

      if (
        bA.mode === 'dribble' &&
        bB.mode === 'dribble' &&
        bA.carrierTeam !== undefined &&
        bA.carrierSlot !== undefined
      ) {
        const carrier = allEntities[(bA.carrierTeam === 'home' ? 0 : 5) + bA.carrierSlot];
        carrier.rig.rightHandSocket.getWorldPosition(scratchHandR);
        const dribRes = evaluatePhysicsDribbleBall(
          carrier.pos,
          carrier.facingYaw,
          carrier.dribblePhase,
          carrier.motionPkg.dribbleStyle,
          (bA.dribbleAction ?? 'dribble-run') as BasketballAction,
          scratchHandR,
          scratchDribbleOut
        );
        // 若刚从传球切入运球（权威球位距理想运球位 > 0.55m），优先贴合权威平滑球位，确保零跳变！
        const dErr = Math.hypot(
          scratchDribbleOut.x - interpBallX,
          scratchDribbleOut.z - interpBallZ
        );
        if (dErr > 0.55) {
          ballMesh.position.set(interpBallX, interpBallY, interpBallZ);
          ballMesh.scale.set(1, 1, 1);
        } else {
          ballMesh.position.copy(scratchDribbleOut);
          ballMesh.scale.set(dribRes.scaleXZ, dribRes.scaleY, dribRes.scaleXZ);
          floorImpactPulseLive = dribRes.floorImpactPulse;
          if (!isPausedFrozen && dribRes.floorImpactPulse > 0.85 && dribbleRippleCooldown <= 0) {
            dribbleRippleMesh.position.set(ballMesh.position.x, 0.036, ballMesh.position.z);
            dribbleRippleMesh.scale.set(1, 1, 1);
            dribbleRippleLife = 1.0;
            dribbleRippleCooldown = 0.16;
          }
        }
        // 运球滚动自旋，让高对比度 8 瓣黑缝在弹跳中清晰可辨（暂停定格时静止）
        ballMesh.rotation.x += (carrier.vel.length() * 2.1 + 3.4) * fxDt;
      } else if (bA.showArc) {
        showArc = true;
        const arcProg = bB.showArc
          ? THREE.MathUtils.lerp(bA.arcProgress, bB.arcProgress, alpha)
          : bA.arcProgress;
        const invB = 1 - arcProg;
        ballMesh.position.set(
          invB * invB * bA.arcFromX + 2 * invB * arcProg * bA.arcCtrlX + arcProg * arcProg * bA.arcToX,
          invB * invB * bA.arcFromY + 2 * invB * arcProg * bA.arcCtrlY + arcProg * arcProg * bA.arcToY,
          invB * invB * bA.arcFromZ + 2 * invB * arcProg * bA.arcCtrlZ + arcProg * arcProg * bA.arcToZ
        );
        ballMesh.scale.set(1, 1, 1);
        for (let i = 0; i < ARC_POINTS; i++) {
          const u = (i / (ARC_POINTS - 1)) * arcProg;
          const iu = 1 - u;
          arcPositions[i * 3] = iu * iu * bA.arcFromX + 2 * iu * u * bA.arcCtrlX + u * u * bA.arcToX;
          arcPositions[i * 3 + 1] = iu * iu * bA.arcFromY + 2 * iu * u * bA.arcCtrlY + u * u * bA.arcToY;
          arcPositions[i * 3 + 2] = iu * iu * bA.arcFromZ + 2 * iu * u * bA.arcCtrlZ + u * u * bA.arcToZ;
        }
        arcGeo.attributes.position.needsUpdate = true;
        arcMat.color.setHex(bA.arcColorHex);
        arcMat.opacity = 0.82;
      } else {
        ballMesh.position.set(interpBallX, interpBallY, interpBallZ);
        const sXZ = THREE.MathUtils.lerp(bA.scaleXZ, bB.scaleXZ, alpha);
        const sY = THREE.MathUtils.lerp(bA.scaleY, bB.scaleY, alpha);
        ballMesh.scale.set(sXZ, sY, sXZ);
      }

      if (bA.spinSpeedZ !== 0) ballMesh.rotation.z += bA.spinSpeedZ * fxDt;
      if (bA.spinSpeedX !== 0) ballMesh.rotation.x += bA.spinSpeedX * fxDt;

      // 触地涟漪扩散与淡出
      if (dribbleRippleLife > 0) {
        dribbleRippleLife = Math.max(0, dribbleRippleLife - fxDt * 4.4);
        const expand = 1.0 + (1.0 - dribbleRippleLife) * 1.45;
        dribbleRippleMesh.scale.set(expand, expand, 1);
        dribbleRippleMat.opacity = dribbleRippleLife * 0.62;
      } else {
        dribbleRippleMat.opacity = 0;
      }

      // 短距篮球速度轨迹光带更新（防瞬切拉丝：位移 > 3.5m 立即重置；暂停冻结时保持画面定格）
      const ballStepDist = ballTrailSeeded ? ballMesh.position.distanceTo(prevBallWorldPos) : 0;
      if (!ballTrailSeeded || ballStepDist > 3.5) {
        for (let t = 0; t < TRAIL_POINTS; t++) {
          trailBuf[t].copy(ballMesh.position);
          trailPos[t * 3] = ballMesh.position.x;
          trailPos[t * 3 + 1] = ballMesh.position.y;
          trailPos[t * 3 + 2] = ballMesh.position.z;
        }
        ballTrailSeeded = true;
        trailMat.opacity = 0;
      } else if (!isPausedFrozen) {
        for (let t = TRAIL_POINTS - 1; t >= 1; t--) {
          trailBuf[t].copy(trailBuf[t - 1]);
        }
        trailBuf[0].copy(ballMesh.position);
        for (let t = 0; t < TRAIL_POINTS; t++) {
          trailPos[t * 3] = trailBuf[t].x;
          trailPos[t * 3 + 1] = trailBuf[t].y;
          trailPos[t * 3 + 2] = trailBuf[t].z;
        }
        const instSpeed = ballStepDist / Math.max(0.005, dtSec);
        if (!showArc && instSpeed > 4.2) {
          const targetAlpha = Math.min(0.68, (instSpeed - 4.2) * 0.075);
          trailMat.opacity = THREE.MathUtils.lerp(trailMat.opacity, targetAlpha, Math.min(1, dtSec * 14));
        } else {
          trailMat.opacity = Math.max(0, trailMat.opacity - dtSec * 4.8);
        }
      }
      trailGeo.attributes.position.needsUpdate = true;
      prevBallWorldPos.copy(ballMesh.position);

      ballShadow.position.set(ballMesh.position.x, 0.018, ballMesh.position.z);
      const bounceShadowTighten = 1 - floorImpactPulseLive * 0.18;
      const ballHeightLift = Math.max(0, ballMesh.position.y - BALL_RADIUS);
      const shadowScale = Math.min(
        1.75,
        Math.max(0.72, (0.95 + ballHeightLift * 0.24) * bounceShadowTighten)
      );
      ballShadow.scale.set(shadowScale, shadowScale, 1);
      ballShadowMat.opacity = Math.max(
        0.14,
        0.68 - ballHeightLift * 0.16 + floorImpactPulseLive * 0.18
      );

      if (!showArc) {
        arcMat.opacity = Math.max(0, arcMat.opacity - fxDt * 3.8);
      }

      // PlayVision 地板虚线与掩护环
      if (frameA.playLine) {
        const pl = frameA.playLine;
        playLinePos[0] = pl.fromX;
        playLinePos[1] = 0.058;
        playLinePos[2] = pl.fromZ;
        playLinePos[3] = pl.toX;
        playLinePos[4] = 0.058;
        playLinePos[5] = pl.toZ;
        playLineGeo.attributes.position.needsUpdate = true;
        playLineDist[0] = 0;
        playLineDist[1] = Math.hypot(pl.toX - pl.fromX, pl.toZ - pl.fromZ);
        playLineDistAttr.needsUpdate = true;
        playLineMat.color.setHex(pl.colorHex);
        playLineMat.opacity = 0.74;
      } else {
        playLineMat.opacity = Math.max(0, playLineMat.opacity - fxDt * 4.2);
      }

      if (frameA.screenRing) {
        screenRing.position.set(frameA.screenRing.x, 0.055, frameA.screenRing.z);
        screenRingMat.opacity = frameA.screenRing.opacity;
      } else if (screenRingMat.opacity > 0.01) {
        screenRingMat.opacity = Math.max(0, screenRingMat.opacity - fxDt * 2.2);
      } else {
        screenRingMat.opacity = 0;
      }

      // 5. 解析式二骨手臂 IK（手掌精确贴合 3D 篮球 / 篮筐，融合 SkillMimic Contact Graph 手球接触锁！）
      scratchHoopVec.set(pos.offSign * HOOP_X, HOOP_Y, 0);
      const bCur = alpha < 0.5 ? bA : bB;
      const isBallFlightLocked =
        bA.showArc ||
        bCur.showArc ||
        bCur.mode === 'shot' ||
        bCur.mode === 'pass' ||
        bCur.mode === 'loose';
      const activeCarrierIdx =
        !isBallFlightLocked &&
        bCur.carrierTeam !== undefined &&
        bCur.carrierSlot !== undefined
          ? (bCur.carrierTeam === 'home' ? 0 : 5) + bCur.carrierSlot
          : -1;
      for (let ei = 0; ei < allEntities.length; ei++) {
        const ent = allEntities[ei];
        const cgMask = entityMocapMetas[ei]?.contactMask ?? 0;
        let mode = ent.ikMode;
        let blend = ent.ikBlend;
        // 严格防误吸附：仅在非投篮/上篮/扣篮/飞行弧线状态，且运球处于手腕高位（y >= 0.55m 避免猛拽手臂砸地板）时，
        // 才按 Contact Graph 温和补强，绝不覆盖既定单手运球模式为双手捧球！
        const isShotFinishAct =
          ent.action.startsWith('shoot-') ||
          ent.action.startsWith('layup-') ||
          ent.action.startsWith('dunk-');
        const allowContactBoost =
          ei === activeCarrierIdx &&
          !isShotFinishAct &&
          (bCur.mode === 'hold' || (bCur.mode === 'dribble' && ballMesh.position.y >= 0.55));
        if (allowContactBoost) {
          const lHit = (cgMask & CONTACT_BIT.L_HAND_BALL) !== 0;
          const rHit = (cgMask & CONTACT_BIT.R_HAND_BALL) !== 0;
          if (mode === 'none') {
            if (lHit && rHit && bCur.mode === 'hold') {
              mode = 'both-ball';
              blend = Math.max(blend, 0.72);
            } else if (rHit) {
              mode = 'right-ball';
              blend = Math.max(blend, 0.68);
            } else if (lHit) {
              mode = 'left-ball';
              blend = Math.max(blend, 0.68);
            }
          } else if (mode === 'right-ball' && rHit) {
            blend = Math.max(blend, 0.74);
          } else if (mode === 'left-ball' && lHit) {
            blend = Math.max(blend, 0.74);
          } else if (mode === 'both-ball' && (lHit || rHit)) {
            blend = Math.max(blend, 0.78);
          }
        }
        const hyst = entityHandHystStates[ei];
        if (
          (mode === 'none' || blend <= 0.01) &&
          hyst.leftWeight <= 0.008 &&
          hyst.rightWeight <= 0.008
        ) {
          continue;
        }
        applyBallSurfaceHandIK(
          ent.rig,
          hyst,
          ballMesh.position,
          scratchHoopVec,
          entityRenderFacingYaw[ei] + entitySpinOverlayYaw[ei],
          mode,
          blend,
          isPausedFrozen ? 0 : dtSec,
          ent.action,
          ent.actionPhase,
          bCur.mode,
          isBallFlightLocked
        );
      }

      // 6. 精确触发权威离散事件（吹哨/一罚/晃倒/命中/字幕/特效 —— 仅播放态触发，暂停预览严禁提前吹哨或剧透！）
      if (playingRef.current) {
        while (firedCueIdx < pos.cues.length && playbackSec >= pos.cues[firedCueIdx].timeSec) {
          const cue = pos.cues[firedCueIdx++];
          if (cue.shockRing) {
            shockRing.position.set(cue.shockRing.x, 0.06, cue.shockRing.z);
            shockMat.color.setHex(cue.shockRing.colorHex);
            shockMat.opacity = 0.82;
            shockRing.scale.set(cue.shockRing.scale, cue.shockRing.scale, 1);
          }
          if (cue.sparkBurst) {
            triggerSparkBurst(
              cue.sparkBurst.x,
              cue.sparkBurst.y,
              cue.sparkBurst.z,
              cue.sparkBurst.colorHex,
              cue.sparkBurst.power
            );
          }
          if (cue.foulRing) {
            foulRing.position.set(cue.foulRing.x, 0.065, cue.foulRing.z);
            foulRing.scale.set(0.65, 0.65, 1);
            foulRingMat.opacity = 0.95;
          }
          if (cue.reboundRing) {
            reboundRing.position.set(cue.reboundRing.x, 0.062, cue.reboundRing.z);
            reboundRing.scale.set(0.55, 0.55, 1);
            reboundRingMat.color.setHex(cue.reboundRing.colorHex);
            reboundRingMat.opacity = 0.92;
          }
          if (cue.blockSlash) {
            blockSlashMesh.position.set(cue.blockSlash.x, cue.blockSlash.y, cue.blockSlash.z);
            blockSlashMesh.rotation.set(0.35, cue.blockSlash.yaw, -0.6);
            blockSlashMesh.scale.set(0.65, 0.65, 0.65);
            blockSlashLife = 1.0;
          }
        }

        if (!refWhistleFired && pos.tWhistleSec !== null && playbackSec >= pos.tWhistleSec) {
          refWhistleFired = true;
          onFoulWhistleRef.current?.(ev.index);
        }
        if (!foulWhistleFired && pos.tFoulSec !== null && playbackSec >= pos.tFoulSec) {
          foulWhistleFired = true;
          if (!refWhistleFired || pos.tWhistleSec === null || Math.abs(pos.tFoulSec - pos.tWhistleSec) > 0.15) {
            onFoulWhistleRef.current?.(ev.index);
          }
        }
        if (!ft1Fired && pos.tFt1Sec !== null && playbackSec >= pos.tFt1Sec) {
          ft1Fired = true;
          onFreeThrowShotRef.current?.(ev.index, pos.ft1Result === 1);
          if (pos.ft1Result === 1) {
            if (pos.offenseIsHome) rightNetSwish = 1.0;
            else leftNetSwish = 1.0;
          } else {
            if (pos.offenseIsHome) rightRimFlex = 0.7;
            else leftRimFlex = 0.7;
          }
        }
        if (!ankleBreakFired && pos.tAnkleBreakSec !== null && playbackSec >= pos.tAnkleBreakSec) {
          ankleBreakFired = true;
          onAnkleBreakRef.current?.(ev.index);
        }
        if (!impactFired && playbackSec >= pos.tImpactSec) {
          impactFired = true;
          onImpactRef.current?.(ev.index);
          const qLbl = ev.quarter <= 4 ? `Q${ev.quarter}` : `OT${ev.quarter - 4}`;
          stadium.updateJumbotron(ev.awayScore, ev.homeScore, qLbl, ev.clockStr);
          // 仅在物理命中这一帧触发一次人浪脉冲与 LED 庆典灯带，避免逐帧重绘 CanvasTexture！
          const offPrimary = pos.offenseIsHome ? homeTeam.colors.primary : awayTeam.colors.primary;
          const runPts = ev.runPoints ?? 0;
          const runTm = ev.runTeamId === homeTeam.id ? homeTeam : awayTeam;
          if (pos.isDunk || (pos.isMake && (ev.points === 3 || ev.isHighlight))) {
            crowdBurstEnergy = Math.max(crowdBurstEnergy, pos.isDunk ? 1.0 : 0.72);
            if (pos.isDunk) {
              stadium.updateLedText(`💥 POSTER DUNK · ${ev.actorName}!`, offPrimary);
            } else if (ev.points === 3) {
              stadium.updateLedText(`🎯 THREE POINTER · ${ev.actorName}!`, offPrimary);
            }
          } else if (runPts >= 7 && ev.runTeamId) {
            stadium.updateLedText(`🔥 ${runTm.abbr} ${runPts}-0 RUN · MAKE SOME NOISE!`, runTm.colors.primary);
          } else if (ev.activeTakeovers?.[0]) {
            const tk = ev.activeTakeovers[0];
            const tkTm = tk.teamId === homeTeam.id ? homeTeam : awayTeam;
            stadium.updateLedText(`🔥 TAKEOVER · ${tk.label} ACTIVE!`, tkTm.colors.primary);
          }

          if (pos.isFreeThrow) {
            if (pos.ft2Result === 1) {
              if (pos.offenseIsHome) rightNetSwish = 1.0;
              else leftNetSwish = 1.0;
            } else {
              if (pos.offenseIsHome) rightRimFlex = 0.85;
              else leftRimFlex = 0.85;
            }
          } else if (pos.isMake) {
            if (pos.offenseIsHome) {
              rightNetSwish = 1.0;
              if (pos.isDunk) rightRimFlex = 1.0;
            } else {
              leftNetSwish = 1.0;
              if (pos.isDunk) leftRimFlex = 1.0;
            }
            if (pos.isDunk) shakePower = 0.48;
          } else if (pos.isBlock) {
            shakePower = 0.36;
          } else if (pos.isShotPlay || pos.isRimMiss) {
            if (pos.offenseIsHome) rightRimFlex = 0.85;
            else leftRimFlex = 0.85;
          }
        }
      }

      // Sync broadcast callout banner from SpatialCalloutCue window (playing, frozen audit frame, or clearing stale paused banners)
      const activeCalloutCue = resolveActiveCalloutCue(pos.cues, playbackSec);
      const nextCalloutText = activeCalloutCue ? activeCalloutCue.text : null;
      const nextCalloutTone = activeCalloutCue ? activeCalloutCue.tone : null;
      if (
        (playingRef.current || isAuditFrozen || lastCalloutText !== null) &&
        (nextCalloutText !== lastCalloutText || nextCalloutTone !== lastCalloutTone)
      ) {
        lastCalloutText = nextCalloutText;
        lastCalloutTone = nextCalloutTone;
        setCallout(
          activeCalloutCue
            ? { text: activeCalloutCue.text, tone: activeCalloutCue.tone }
            : null
        );
      }

      // 7. 场边主裁判、观众席人浪、LED 灯带、聚光灯、篮筐/篮网与粒子动画
      const isImpactActive = isAuditFrozen ? playbackSec >= pos.tImpactSec : impactFired;
      const ledUrgent = frameA.shotClock <= 4 || (isImpactActive && pos.isMake);
      leftHoop.ledStripMat.opacity = !pos.offenseIsHome && ledUrgent ? 0.92 : 0.16;
      rightHoop.ledStripMat.opacity = pos.offenseIsHome && ledUrgent ? 0.92 : 0.16;

      if (isAuditFrozen) {
        stadium.ledTex.offset.x = (playbackSec * 0.11) % 1;
      } else {
        stadium.ledTex.offset.x += fxDt * (crowdBurstEnergy > 0.2 ? 0.24 : 0.11);
      }
      crowdBurstEnergy = Math.max(0, crowdBurstEnergy - fxDt * 0.42);
      const momEnergy = canRevealOutcomeFx ? Math.max(0, (Math.abs(ev.momentum ?? 0) - 24) / 76) : 0;
      if (!isPausedFrozen) {
        stadium.updateCrowd(nowSec, Math.max(momEnergy, crowdBurstEnergy), frameParity);
      }

      // 权威 20Hz 裁判位置与执裁动作插值驱动（中圈跳球 / 边线交球 / 换人示意 / 禁区吹哨发罚球 / 活球跟跑！）
      const rA = frameA.referee;
      const rB = frameB.referee;
      const refPosX = THREE.MathUtils.lerp(rA.x, rB.x, alpha);
      const refPosZ = THREE.MathUtils.lerp(rA.z, rB.z, alpha);
      const refYaw = rA.facingYaw + wrapDeltaAngle(rB.facingYaw, rA.facingYaw) * alpha;
      const refSpd = isPausedFrozen ? 0 : THREE.MathUtils.lerp(rA.speed, rB.speed, alpha);
      const refStride = THREE.MathUtils.lerp(rA.stridePhase, rB.stridePhase, alpha);
      const refAct = (alpha < 0.5 ? rA.action : rB.action) as BasketballAction;
      const refActPhase =
        rA.action === rB.action
          ? THREE.MathUtils.lerp(rA.actionPhase, rB.actionPhase, alpha)
          : alpha < 0.5
            ? rA.actionPhase
            : rB.actionPhase;
      scratchRefEvalInput.action = refAct;
      scratchRefEvalInput.phase = refActPhase;
      scratchRefEvalInput.speed = refSpd;
      scratchRefEvalInput.stridePhase = refStride;
      scratchRefEvalInput.nowSec = nowSec;
      evaluateBasketballPose(scratchRefEvalInput, refTargetPose);
      stepRigSprings(refSpring, refTargetPose, refCurPose, 0.065, dtSec);
      applyPoseToRig(refRig, refCurPose);
      refRoot.position.set(refPosX, 0, refPosZ);
      refBodyGroup.rotation.set(0, refYaw, 0);
      enforceGroundedFootContact(refRig, refBodyGroup, 0);

      const spotLerp = 1 - Math.exp(-dtSec * 7.5);
      const focusEnt = playbackSec < pos.tBringUpEndSec ? handlerEnt : actorEnt;
      spotlightPool.position.x = THREE.MathUtils.lerp(spotlightPool.position.x, focusEnt.pos.x, spotLerp);
      spotlightPool.position.z = THREE.MathUtils.lerp(spotlightPool.position.z, focusEnt.pos.z, spotLerp);
      const focusInTakeover =
        canRevealOutcomeFx && ev.activeTakeovers?.some((tk) => tk.playerId === focusEnt.playerId);
      spotlightMat.color.setHex(
        replayModeRef.current ? 0x38bdf8 : focusInTakeover ? 0xfb7185 : 0xd4af37
      );
      // 广播/特写压低地面发光圆斑，避免人物显得“漂浮在光圈上”
      spotlightMat.opacity =
        camModeRef.current === 'tactical'
          ? 0.2
          : replayModeRef.current
            ? 0.1
            : focusInTakeover
              ? 0.16
              : 0.05;

      if (blockSlashLife > 0) {
        blockSlashLife = Math.max(0, blockSlashLife - fxDt * 3.2);
        blockSlashMat.opacity = blockSlashLife * 0.92;
        blockSlashMesh.scale.addScalar(fxDt * 2.8);
        blockSlashMesh.rotation.z += fxDt * 12;
      } else {
        blockSlashMat.opacity = 0;
      }
      if (leftRimFlex > 0) {
        leftRimFlex = Math.max(0, leftRimFlex - fxDt * 2.4);
        leftHoop.rimPivot.rotation.z = -Math.sin(leftRimFlex * Math.PI * 3.5) * leftRimFlex * 0.24;
      } else {
        leftHoop.rimPivot.rotation.z = 0;
      }
      if (rightRimFlex > 0) {
        rightRimFlex = Math.max(0, rightRimFlex - fxDt * 2.4);
        rightHoop.rimPivot.rotation.z = Math.sin(rightRimFlex * Math.PI * 3.5) * rightRimFlex * 0.24;
      } else {
        rightHoop.rimPivot.rotation.z = 0;
      }
      if (leftNetSwish > 0) {
        leftNetSwish = Math.max(0, leftNetSwish - fxDt * 2.2);
        const wave = Math.sin(leftNetSwish * Math.PI * 3) * leftNetSwish * 0.28;
        leftHoop.netMesh.scale.set(1 + Math.abs(wave), 1 - wave * 0.35, 1 + Math.abs(wave));
      } else {
        leftHoop.netMesh.scale.set(1, 1, 1);
      }
      if (rightNetSwish > 0) {
        rightNetSwish = Math.max(0, rightNetSwish - fxDt * 2.2);
        const wave = Math.sin(rightNetSwish * Math.PI * 3) * rightNetSwish * 0.28;
        rightHoop.netMesh.scale.set(1 + Math.abs(wave), 1 - wave * 0.35, 1 + Math.abs(wave));
      } else {
        rightHoop.netMesh.scale.set(1, 1, 1);
      }
      if (foulRingMat.opacity > 0.01) {
        foulRing.scale.addScalar(fxDt * 2.6);
        foulRingMat.opacity = Math.max(0, foulRingMat.opacity - fxDt * 1.15);
      } else {
        foulRingMat.opacity = 0;
      }
      if (reboundRingMat.opacity > 0.01) {
        reboundRing.scale.addScalar(fxDt * 1.9);
        reboundRingMat.opacity = Math.max(0, reboundRingMat.opacity - fxDt * 1.25);
      } else {
        reboundRingMat.opacity = 0;
      }
      if (shockMat.opacity > 0.01) {
        shockRing.scale.addScalar(fxDt * 6.5);
        shockMat.opacity = Math.max(0, shockMat.opacity - fxDt * 1.9);
      } else {
        shockMat.opacity = 0;
      }
      if (sparkLife > 0) {
        sparkLife = Math.max(0, sparkLife - fxDt * 1.75);
        sparkMat.opacity = sparkLife;
        for (let i = 0; i < SPARK_COUNT; i++) {
          sparkVel[i].y -= 8.8 * fxDt;
          sparkPos[i * 3] += sparkVel[i].x * fxDt;
          sparkPos[i * 3 + 1] = Math.max(0.08, sparkPos[i * 3 + 1] + sparkVel[i].y * fxDt);
          sparkPos[i * 3 + 2] += sparkVel[i].z * fxDt;
        }
        sparkGeo.attributes.position.needsUpdate = true;
      } else {
        sparkMat.opacity = 0;
      }

      // 彻底剔除透明态闲置 VFX 网格的 Draw Call（opacity <= 0.005 时零渲染提交）
      dribbleRippleMesh.visible = dribbleRippleMat.opacity > 0.005;
      ballTrailLine.visible = trailMat.opacity > 0.005;
      arcLine.visible = arcMat.opacity > 0.005;
      shockRing.visible = shockMat.opacity > 0.005;
      screenRing.visible = screenRingMat.opacity > 0.005;
      playLine.visible = playLineMat.opacity > 0.005;
      foulRing.visible = foulRingMat.opacity > 0.005;
      reboundRing.visible = reboundRingMat.opacity > 0.005;
      blockSlashMesh.visible = blockSlashMat.opacity > 0.005;
      sparkPoints.visible = sparkMat.opacity > 0.005;

      // 8. 预知型 3D 虚拟镜头导演（提前 0.4s 预判出手 + 安全框构图 + 球馆遮挡避障 + 3 镜头电影回放剪辑）
      const isIsoDribble =
        bA.mode === 'dribble' &&
        (bA.dribbleAction === 'dribble-crossover' || bA.dribbleAction === 'dribble-sizeup');
      const effectiveCamMode: SimCameraMode = camModeRef.current;
      const focusHeightMeters = 2.0 * focusEnt.sigProfile.heightScale;

      for (let ei = 0; ei < allEntities.length; ei++) {
        otherPlayerPosScratch[ei].copy(allEntities[ei].pos);
      }

      scratchDirectorInput.mode = effectiveCamMode;
      scratchDirectorInput.replayMode = replayModeRef.current;
      scratchDirectorInput.fovDeg = camera.fov;
      scratchDirectorInput.aspect = camera.aspect;
      scratchDirectorInput.playbackSec = playbackSec;
      scratchDirectorInput.tNorm = tNorm;
      scratchDirectorInput.tReleaseSec = tRelSec;
      scratchDirectorInput.tImpactSec = pos.tImpactSec;
      scratchDirectorInput.tPlayEndSec = pos.tPlayEndSec;
      scratchDirectorInput.offSign = pos.offSign;
      scratchDirectorInput.isShotPlay = pos.isShotPlay;
      scratchDirectorInput.isDunk = pos.isDunk;
      scratchDirectorInput.isBlock = pos.isBlock;
      scratchDirectorInput.isFreeThrow = pos.isFreeThrow;
      scratchDirectorInput.isHighlight = Boolean(ev.isHighlight);
      scratchDirectorInput.isIsoDribble = isIsoDribble;
      scratchDirectorInput.focusPos = focusEnt.pos;
      scratchDirectorInput.focusJumpY = focusEnt.jumpY;
      scratchDirectorInput.focusHeightMeters = focusHeightMeters;
      scratchDirectorInput.actorPos = actorEnt.pos;
      scratchDirectorInput.ballPos = ballMesh.position;
      const directorOut = evaluateCameraDirector(
        scratchDirectorInput,
        prevReplayCut,
        scratchDirectorOut
      );

      if (directorOut.replayCut !== prevReplayCut) {
        prevReplayCut = directorOut.replayCut;
        setActiveReplayCut(directorOut.replayCut);
      }

      stadium.jumboGroup.visible = !directorOut.hideJumbotron;
      // 特写与俯视机位隐藏顶棚体积光锥，防止半透明光柱切过近景镜头造成局部发雾！
      stadium.beamGroup.visible = effectiveCamMode !== 'closeup' && effectiveCamMode !== 'tactical';
      camDesiredPos.copy(directorOut.desiredPos);
      camDesiredLook.copy(directorOut.desiredLook);

      if (directorOut.shouldSnapCut || auditFreezeSecRef.current !== null) {
        camera.position.copy(camDesiredPos);
        camLookTarget.copy(camDesiredLook);
      } else {
        const camSmooth = 1 - Math.exp(-dtSec * directorOut.posSmoothRate);
        camera.position.lerp(camDesiredPos, camSmooth);
        camLookTarget.lerp(camDesiredLook, 1 - Math.exp(-dtSec * directorOut.lookSmoothRate));
      }

      for (let ei = 0; ei < allEntities.length; ei++) {
        const ent = allEntities[ei];
        const spriteObj = entityLabelSprites[ei];
        // 克制悬浮号码牌：特写模式彻底隐藏旁人标签（避免棋盘感）；广播/导演模式缩小淡化，仅战术俯视全显
        if (effectiveCamMode === 'closeup') {
          if (spriteObj) spriteObj.visible = false;
          ent.spriteMat.opacity = 0;
        } else if (effectiveCamMode === 'tactical') {
          if (spriteObj) {
            spriteObj.visible = true;
            spriteObj.scale.set(1.02, 0.51, 1);
          }
          ent.spriteMat.opacity = 0.94;
        } else {
          const isFocusBadge = ent === focusEnt || ent === actorEnt;
          if (spriteObj) {
            spriteObj.visible = isFocusBadge;
            spriteObj.scale.set(0.76, 0.38, 1);
          }
          ent.spriteMat.opacity = isFocusBadge ? 0.72 : 0;
        }
      }

      if (shakePower > 0.005 && !isPausedFrozen) {
        shakePower = Math.max(0, shakePower - fxDt * 1.4);
        // 克制镜头微震（不超过 0.14m，避免画面发晕）
        const clampedShake = Math.min(0.14, shakePower * 0.45);
        camera.position.x += (Math.random() - 0.5) * clampedShake;
        camera.position.y += (Math.random() - 0.5) * clampedShake;
      }

      camera.lookAt(camLookTarget);
      camera.updateMatrixWorld();

      // 8a. Dual-LOD 滞回调度 + 2 槽位池化连续蒙皮 Hero 球员无缝同步（严格 <= 2 实例，单源姿态+IK+10指+5指包裹零漂移！）
      const focusEntIdx = focusEnt === handlerEnt ? handlerEntIdx : actorEntIdx;
      let closestDefenderIdx = -1;
      let closestDefDistSq = Infinity;
      for (let ei = 0; ei < allEntities.length; ei++) {
        const candEnt = allEntities[ei];
        if (candEnt.teamSide === focusEnt.teamSide) continue;
        const dxD = candEnt.pos.x - focusEnt.pos.x;
        const dzD = candEnt.pos.z - focusEnt.pos.z;
        const dSq = dxD * dxD + dzD * dzD;
        if (dSq < closestDefDistSq) {
          closestDefDistSq = dSq;
          closestDefenderIdx = ei;
        }
      }

      for (let ei = 0; ei < allEntities.length; ei++) {
        const ent = allEntities[ei];
        const cand = heroLodCandidates[ei];
        scratchEntCenter.set(ent.pos.x, ent.jumpY + 1.0, ent.pos.z);
        cand.entityIndex = ei;
        cand.playerId = ent.playerId || `${ent.teamSide}-${ent.slotIndex}`;
        cand.dist = camera.position.distanceTo(scratchEntCenter);
        cand.heightM = 2.0 * ent.sigProfile.heightScale;
        cand.isFocusPlayer = ei === focusEntIdx;
        cand.isBallHandler = ei === activeCarrierIdx || ei === handlerEntIdx;
        cand.isClosestDefender = ei === closestDefenderIdx;
        cand.isReplayHighlight =
          replayModeRef.current && (ei === actorEntIdx || ei === focusEntIdx);
      }

      scratchHeroLodInput.cameraMode = effectiveCamMode;
      scratchHeroLodInput.qualityTier = appliedQualityTier;
      scratchHeroLodInput.fovDeg = camera.fov;
      scratchHeroLodInput.isReplay = replayModeRef.current;
      scratchHeroLodInput.possessionCut = pendingHeroLodCut;
      scratchHeroLodInput.heroAssetReady = loadedHeroTemplate !== null;
      pendingHeroLodCut = false;

      const heroLodRes = heroLodManager.evaluate(scratchHeroLodInput);

      // Hide all Hero slots first & map promoted entity -> Hero slot index (zero-GC)
      entityHeroSlotIdx.fill(-1);
      for (let s = 0; s < MAX_HERO_LOD_SLOTS; s++) {
        const existingHero = heroPool[s];
        if (existingHero) existingHero.rig.root.visible = false;
        const ei = heroLodRes.slotToEntity[s];
        if (ei >= 0 && ei < allEntities.length) {
          const slot = ensureHeroPoolSlot(s);
          if (slot) {
            entityHeroSlotIdx[ei] = s;
          }
        }
      }

      // Strict 3-tier mutual exclusivity across all 10 on-court players (zero double rendering):
      // 1) Hero LOD0 (43-bone continuous SkinnedMesh + 5-finger wrap + cloth inertia)
      // 2) Court LOD1 (23-bone continuous SkinnedMesh, 2,436 tris shared geometry, 5 SkinnedMeshes/player)
      // 3) Modular ArticulatedRig fallback (graceful fallback before LOD1 GLB resolves or on fetch failure)
      let heroActiveCount = 0;
      let lod1ActiveCount = 0;
      footContactShadows.beginFrame();
      for (let ei = 0; ei < allEntities.length; ei++) {
        const ent = allEntities[ei];
        const heroSlotIdx = entityHeroSlotIdx[ei];
        const heroSlot = heroSlotIdx >= 0 ? heroPool[heroSlotIdx] : null;
        const lod1Slot = loadedLod1Template ? ensureLod1PoolSlot(ei) : null;
        const tier = resolveEntityRenderTier(heroSlot !== null, lod1Slot !== null);
        const renderYaw = entityRenderFacingYaw[ei] + entitySpinOverlayYaw[ei];
        const maxHipFlex = Math.max(Math.abs(ent.curPose.lHipX), Math.abs(ent.curPose.rHipX));

        if (tier === 'hero-lod0' && heroSlot) {
          bindSkinnedSlotToEntity(heroSlot, ent, ei);

          // B.5: 单一运动真相源同步 46 通道姿态 + SO(3) 惯性化 + M4a/M3a + 双脚接地 IK + 球面手臂 IK + 10 指手势
          const meta = entityMocapMetas[ei];
          syncHeroRigFromArticulatedRig(heroSlot.rig, ent.rig, ent.curPose, entityFingers10[ei]);

          // M4b: O(1) 零 GC 动态面部表情（celebrate / frustrated / intense / focus / neutral）
          applyHeroExpression(heroSlot.rig, deriveHeroExpressionMood(ent.action));

          // 动态球衣/短裤褶皱张力调制（零 GC，随俯身与深蹲平滑增强布料法线褶皱）
          applyHeroWrinkleFlex(heroSlot.rig, ent.curPose.spinePitch, maxHipFlex);

          // M4b: 零 GC 球衣/短裤次级惯性摆动（<= 0.04 rad / <= 0.012 m，零脚滑零手球穿透）
          applyHeroClothInertia(
            heroSlot.rig,
            entityAccelLocalLat[ei],
            entityAccelLocalFwd[ei],
            entityVelLocalY[ei],
            bioDt
          );

          heroSlot.rig.root.position.set(ent.pos.x, ent.jumpY, ent.pos.z);
          heroSlot.rig.root.rotation.set(0, renderYaw, 0);
          heroSlot.rig.root.updateMatrixWorld(true);
          heroSlot.rig.bones.L_Toe.getWorldPosition(scratchLeftToeWorld);
          heroSlot.rig.bones.R_Toe.getWorldPosition(scratchRightToeWorld);

          // 解析式 5 指篮球包络（持球 / 投篮口袋 / 鹅颈压腕 / 运球下压 / 抢板抓扣）
          resolveFiveFingerWrapPlan(
            ent.action,
            ent.actionPhase,
            ent.ikMode,
            meta.contactMask,
            ei === activeCarrierIdx,
            isBallFlightLocked,
            bCur.mode,
            scratchHeroWrapPlan
          );
          if (scratchHeroWrapPlan.leftMode) {
            scratchHeroWrapOpts.hand = 'left';
            scratchHeroWrapOpts.ballWorldPos = ballMesh.position;
            scratchHeroWrapOpts.ballRadius = BALL_RADIUS;
            scratchHeroWrapOpts.mode = scratchHeroWrapPlan.leftMode;
            scratchHeroWrapOpts.releaseProgress = scratchHeroWrapPlan.releaseProgress;
            applyFiveFingerBallWrap(heroSlot.rig, scratchHeroWrapOpts);
          }
          if (scratchHeroWrapPlan.rightMode) {
            scratchHeroWrapOpts.hand = 'right';
            scratchHeroWrapOpts.ballWorldPos = ballMesh.position;
            scratchHeroWrapOpts.ballRadius = BALL_RADIUS;
            scratchHeroWrapOpts.mode = scratchHeroWrapPlan.rightMode;
            scratchHeroWrapOpts.releaseProgress = scratchHeroWrapPlan.releaseProgress;
            applyFiveFingerBallWrap(heroSlot.rig, scratchHeroWrapOpts);
          }

          heroSlot.rig.root.visible = true;
          if (lod1Slot) lod1Slot.rig.root.visible = false;
          ent.rig.pelvisPivot.visible = false;
          heroActiveCount += 1;
        } else if (tier === 'lod1' && lod1Slot) {
          bindSkinnedSlotToEntity(lod1Slot, ent, ei);

          // Lightweight 23-bone post-IK sync (null fingers -> zero finger work; omits heavy 5-finger wrap & cloth inertia)
          syncHeroRigFromArticulatedRig(lod1Slot.rig, ent.rig, ent.curPose, null);
          applyHeroExpression(lod1Slot.rig, deriveHeroExpressionMood(ent.action));
          applyHeroWrinkleFlex(lod1Slot.rig, ent.curPose.spinePitch, maxHipFlex);

          lod1Slot.rig.root.position.set(ent.pos.x, ent.jumpY, ent.pos.z);
          lod1Slot.rig.root.rotation.set(0, renderYaw, 0);
          lod1Slot.rig.root.updateMatrixWorld(true);
          lod1Slot.rig.bones.L_Toe.getWorldPosition(scratchLeftToeWorld);
          lod1Slot.rig.bones.R_Toe.getWorldPosition(scratchRightToeWorld);

          lod1Slot.rig.root.visible = true;
          ent.rig.pelvisPivot.visible = false;
          lod1ActiveCount += 1;
        } else {
          if (lod1Slot) lod1Slot.rig.root.visible = false;
          ent.rig.pelvisPivot.visible = true;
          ent.root.updateMatrixWorld(true);
          ent.rig.leftToePivot.getWorldPosition(scratchLeftToeWorld);
          ent.rig.rightToePivot.getWorldPosition(scratchRightToeWorld);
        }

        const footScale = ent.appearanceDNA.heightScale;
        footContactShadows.setFootShadow(
          ei * 2,
          scratchLeftToeWorld.x,
          scratchLeftToeWorld.z,
          Math.max(0, scratchLeftToeWorld.y - NBA_TOE_GROUND_OFFSET),
          renderYaw,
          footScale
        );
        footContactShadows.setFootShadow(
          ei * 2 + 1,
          scratchRightToeWorld.x,
          scratchRightToeWorld.z,
          Math.max(0, scratchRightToeWorld.y - NBA_TOE_GROUND_OFFSET),
          renderYaw,
          footScale
        );
      }
      footContactShadows.commitFrame();

      renderer.render(scene, camera);

      // 8b. 实时像素级画质与按时间步进的性能保护（不依赖帧数预热，5fps 设备也可在 ~3.5s 内可靠自动降档）
      const liveCenterOccluded =
        (effectiveCamMode === 'closeup' || effectiveCamMode === 'director' || replayModeRef.current) &&
        isCameraSightlineOccluded(camera.position, camLookTarget);

      if (playingRef.current && !document.hidden) {
        const wallDtSec = Math.min(0.5, rawFrameMs / 1000);
        if (autoDowngradeState.warmupSecRemaining <= 0) {
          visualAudit.recordFrame(rawFrameMs, liveCenterOccluded);
        }
        if (
          stepAutoDowngradeClock(
            autoDowngradeState,
            wallDtSec,
            visualAudit.getRecentFrameTimes(),
            appliedQualityTier,
            1.0
          )
        ) {
          const prevTier = appliedQualityTier;
          const nextTier = downgradeQualityTier(appliedQualityTier);
          if (nextTier !== appliedQualityTier) {
            autoDowngradeCount += 1;
            autoDowngradeState.cooldownSec = 20.0;
            qualityTierRef.current = nextTier;
            applyLiveQualityTier(nextTier);
            setQualityTier(nextTier);
            setQualityNotice({ fromTier: prevTier, toTier: nextTier });
          }
        }
      }

      // 仅在显式审计模式（window.__SIMCAST_AUDIT_MODE__ 或冻结帧）且未声明外部像素分析时才执行 RAF 帧内 gl.readPixels，
      // 生产正常观赛零 GPU 管线同步阻塞！
      const skipInRafPixelReadback = Boolean(
        typeof window !== 'undefined' && window.__SIMCAST_AUDIT_EXTERNAL_PIXELS__
      );
      const auditModeFlag = Boolean(
        typeof window !== 'undefined' && window.__SIMCAST_AUDIT_MODE__
      );
      const explicitAuditActive = auditModeFlag || auditFreezeSecRef.current !== null;
      const needImmediateAudit = dirtyAuditSample && frameParity >= 2;
      scratchPixelGateInput.auditMode = auditModeFlag;
      scratchPixelGateInput.auditFrozen = auditFreezeSecRef.current !== null;
      scratchPixelGateInput.externalPixels = skipInRafPixelReadback;
      scratchPixelGateInput.needImmediateAudit = needImmediateAudit;
      scratchPixelGateInput.frameParity = frameParity;
      scratchPixelGateInput.documentHidden = document.hidden;
      if (shouldSampleInRafPixelMetrics(scratchPixelGateInput)) {
        latestPixelMetrics = sampleWebGLCanvasPixelMetrics(
          renderer.domElement,
          pixelScratchCanvas,
          renderer.getContext()
        );
      }

      const publishStride = auditFreezeSecRef.current !== null ? 5 : 15;
      if (needImmediateAudit || frameParity % publishStride === 0) {
        if (
          needImmediateAudit &&
          (latestPixelMetrics || skipInRafPixelReadback || !explicitAuditActive)
        ) {
          dirtyAuditSample = false;
        }
        const framing = evaluateFocusScreenFraming(
          camera,
          focusEnt.pos,
          focusEnt.jumpY,
          focusHeightMeters,
          scratchFramingOut
        );
        const fgAreaPct = evaluateForegroundPlayerAreaPct(
          camera,
          focusEnt.pos,
          otherPlayerPosScratch
        );
        visualAudit.publishSnapshot({
          timestampMs: Math.round(now),
          canvasCssWidth: container.clientWidth || 0,
          canvasCssHeight: container.clientHeight || 0,
          cinemaMode: cinemaModeRef.current,
          cameraMode: effectiveCamMode,
          replayMode: replayModeRef.current,
          replayCut: prevReplayCut,
          qualityTier: appliedQualityTier,
          shadowsEnabled: renderer.shadowMap.enabled,
          shadowMapType: renderer.shadowMap.enabled ? 'PCFShadowMap' : 'disabled',
          postFxEnabled: false,
          bloomEnabled: false,
          permanentFootRingsVisible: effectiveCamMode === 'tactical',
          focusScreenHeightRatio: framing.heightRatio,
          focusHeadroomRatio: framing.headroomRatio,
          focusInSafeFrame: framing.inSafeFrame,
          foregroundPlayerAreaPct: fgAreaPct,
          centerOcclusionDetected: liveCenterOccluded,
          occlusionRatePct: visualAudit.getOcclusionRatePct(),
          p95FrameTimeMs: visualAudit.getP95FrameTimeMs(),
          avgFrameTimeMs: visualAudit.getAvgFrameTimeMs(),
          autoDowngradeCount,
          drawCalls: renderer.info.render.calls,
          triangles: renderer.info.render.triangles,
          pixelMetrics: latestPixelMetrics,
          heroLodActiveCount: heroActiveCount,
          heroLodPlayerIds: heroLodRes.activePlayerIds.slice(),
          heroAssetLoaded: loadedHeroTemplate !== null,
          lod1AssetLoaded: loadedLod1Template !== null,
          lod1ActiveCount,
        });
      }

      // 9. 实时渲染核验采样（仅直播态采样，即时慢镜回放绝不重复写入审计日志或制造虚假瞬移！）
      if (!replayModeRef.current && onAuditSampleRef.current) {
        let shouldEmitRelease = false;
        if (
          !releaseAuditEmitted &&
          pos.releaseRecord !== null &&
          playbackSec >= pos.releaseRecord.timeSec
        ) {
          releaseAuditEmitted = true;
          shouldEmitRelease = true;
        }
        const needPeriodicAudit =
          playingRef.current && (lastAuditSimSec < 0 || playbackSec - lastAuditSimSec >= 0.45);
        if (shouldEmitRelease || needPeriodicAudit) {
          lastAuditSimSec = playbackSec;
          emitRenderVerificationSample(
            pos,
            ev,
            shouldEmitRelease ? 'release' : frameA.phase,
            tNorm,
            shouldEmitRelease
          );
        }
      }

      // 10. 回合自然完成：零停顿无缝推进下一回合！
      if (playingRef.current && playbackSec >= pos.durationSec && !completeFired) {
        completeFired = true;
        if (!impactFired) {
          impactFired = true;
          onImpactRef.current?.(ev.index);
        }
        onCompleteRef.current?.(ev.index);
      }
    };

    const handleVisibility = () => {
      if (!document.hidden && !disposed) {
        // 切回前台时按时间重置 1.5s 预热，避免后台节流触发误降档
        visualAudit.resetFrameWindow();
        autoDowngradeState.warmupSecRemaining = 1.5;
        autoDowngradeState.evalElapsedSec = 0;
        autoDowngradeState.consecutiveSlowWindows = 0;
        if (rafId === 0) {
          lastTs = performance.now();
          rafId = requestAnimationFrame(animate);
        }
      }
    };
    document.addEventListener('visibilitychange', handleVisibility);

    // 暴露确定性视觉回归控制接口（仅操作表现层机位/画质/定格帧，绝不修改 24Hz 权威数据）
    if (typeof window !== 'undefined') {
      window.__SIMCAST_AUDIT_CONTROL__ = {
        setCameraMode: (m: SimCameraMode) => {
          camModeRef.current = m;
          setCameraMode(m);
          if (auditFreezeSecRef.current !== null) {
            pendingHeroLodCut = true;
          }
          dirtyAuditSample = true;
        },
        setQualityTier: (tier: SimQualityTier, auto = false) => {
          autoQualityRef.current = auto;
          setAutoQualityEnabled(auto);
          qualityTierRef.current = tier;
          setQualityTier(tier);
          setQualityNotice(null);
          dirtyAuditSample = true;
        },
        freezeAtSec: (sec: number) => {
          const nextSec = Math.max(0, sec);
          if (auditFreezeSecRef.current !== nextSec) {
            resetAllBioAndClothStates();
          }
          auditFreezeSecRef.current = nextSec;
          lastReportedShotClock = -1;
          latestPixelMetrics = null;
          dirtyAuditSample = true;
        },
        unfreeze: () => {
          auditFreezeSecRef.current = null;
        },
        setCinemaMode: (enabled: boolean) => {
          if (enabled !== cinemaModeRef.current) {
            onToggleCinemaRef.current?.();
          }
          dirtyAuditSample = true;
        },
        seekEventIndex: (idx: number) => {
          onAuditSeekEventRef.current?.(idx);
          dirtyAuditSample = true;
        },
      };
    }

    const cleanup = () => {
      if (cleanedUp) return;
      cleanedUp = true;
      disposed = true;
      if (typeof window !== 'undefined') {
        delete window.__SIMCAST_AUDIT_CONTROL__;
      }
      cancelCourtLogo();
      setSlowMoBadge(false);
      setCallout(null);
      setLiveBeatLabel(null);
      setMotionHudLabel(null);
      if (rafId !== 0) {
        cancelAnimationFrame(rafId);
        rafId = 0;
      }
      renderer?.domElement.removeEventListener('webglcontextlost', handleContextLost, false);
      document.removeEventListener('visibilitychange', handleVisibility);
      resizeObs?.disconnect();
      window.removeEventListener('resize', handleResize);
      labelTexCache.forEach((tx) => tx.dispose());
      labelTexCache.clear();
      jerseyTexCache.forEach((tx) => tx.dispose());
      jerseyTexCache.clear();
      faceTexCache.forEach((tx) => tx.dispose());
      faceTexCache.clear();
      courtTex.dispose();
      courtRoughTex.dispose();
      contactShadowTex.dispose();
      ballTex.dispose();
      refShirtTex.dispose();
      spotlightTex.dispose();
      lightingRig.dispose();
      leftHoop.shotClockTex.dispose();
      rightHoop.shotClockTex.dispose();
      stadium.ledTex.dispose();
      stadium.jumbotronTex.dispose();
      stadium.rafterTextures.forEach((tex) => tex.dispose());
      // 先安全销毁池化 Hero LOD0 与 10 人 Court LOD1 连续蒙皮实例（保留全局共享 heroSharedGeo 与 sharedRigGeos），避免被下方 scene.traverse 误伤
      const disposeSkinnedPoolSlot = (slot: SkinnedPoolSlot) => {
        slot.rig.root.removeFromParent();
        slot.hairMat.dispose();
        slot.beardMat.dispose();
        slot.headbandMat.dispose();
        slot.gogglesGroup.traverse((gObj) => {
          const gm = gObj as unknown as { material?: THREE.Material | THREE.Material[] };
          if (gm.material) {
            const mats = Array.isArray(gm.material) ? gm.material : [gm.material];
            for (const mat of mats) mat.dispose();
          }
        });
        slot.rig.dispose();
      };
      for (let s = 0; s < heroPool.length; s++) {
        const slot = heroPool[s];
        if (!slot) continue;
        disposeSkinnedPoolSlot(slot);
        heroPool[s] = null;
      }
      for (let ei = 0; ei < lod1Pool.length; ei++) {
        const slot = lod1Pool[ei];
        if (!slot) continue;
        disposeSkinnedPoolSlot(slot);
        lod1Pool[ei] = null;
      }
      heroLodManager.reset();
      footContactShadows.mesh.removeFromParent();
      footContactShadows.dispose();
      const disposedGeos = new Set<THREE.BufferGeometry>(disposedGeosOnHotSwap);
      const disposedMats = new Set<THREE.Material>(disposedMatsOnHotSwap);
      scene.traverse((obj) => {
        if (obj instanceof THREE.InstancedMesh) {
          obj.dispose();
        }
        const m = obj as unknown as {
          geometry?: THREE.BufferGeometry;
          material?: THREE.Material | THREE.Material[];
        };
        if (
          m.geometry &&
          !m.geometry.userData?.scultaShared &&
          !m.geometry.userData?.heroSharedGeo &&
          !disposedGeos.has(m.geometry)
        ) {
          disposedGeos.add(m.geometry);
          m.geometry.dispose();
        }
        if (m.material) {
          const mats = Array.isArray(m.material) ? m.material : [m.material];
          for (const mat of mats) {
            if (!mat.userData?.scultaShared && !disposedMats.has(mat)) {
              disposedMats.add(mat);
              mat.dispose();
            }
          }
        }
      });
      detachedMaterialsToDispose.forEach((mat) => {
        if (!mat.userData?.scultaShared && !disposedMats.has(mat)) {
          disposedMats.add(mat);
          mat.dispose();
        }
      });
      detachedMaterialsToDispose.clear();
      disposeSharedRigGeometries(sharedRigGeos);
      if (!disposedGeos.has(stadium.benchTorsoFallbackGeo)) {
        disposedGeos.add(stadium.benchTorsoFallbackGeo);
        stadium.benchTorsoFallbackGeo.dispose();
      }
      renderer?.domElement.remove();
      renderer?.dispose();
    };
    runCleanup = cleanup;

    if (disposed) {
      cleanup();
      return cleanup;
    }

    rafId = requestAnimationFrame(animate);

    return cleanup;
  }, [
    homeTeam.id,
    awayTeam.id,
    homeTeam.abbr,
    homeTeam.colors.primary,
    homeTeam.colors.secondary,
    awayTeam.colors.primary,
    awayTeam.colors.secondary,
  ]);

  const CAMERA_LABELS: Array<{ id: SimCameraMode; label: string }> = [
    { id: 'broadcast', label: '广播' },
    { id: 'director', label: '导演' },
    { id: '2k-cam', label: '2K' },
    { id: 'closeup', label: '特写' },
    { id: 'tactical', label: '俯视' },
  ];
  const REPLAY_CUT_LABELS: Record<ReplayCameraCut, string> = {
    'baseline-closeup': '镜头 1 · 底线特写',
    'side-slowmo': '镜头 2 · 侧翼慢镜',
    'rim-landing': '镜头 3 · 篮筐落点',
  };

  const activePlayLabel = event.playCall ? PLAY_CALL_LABELS[event.playCall] : null;
  const homeArenaTheme = resolveTeamArenaTheme(homeTeam);
  const activeQualityPreset = SIM_QUALITY_PRESETS[qualityTier];
  const cleanBroadcastHud = cinemaMode || cameraMode === 'closeup';

  const handleCycleQualityTier = () => {
    const idx = SIM_QUALITY_ORDER.indexOf(qualityTier);
    const next = SIM_QUALITY_ORDER[(idx + 1) % SIM_QUALITY_ORDER.length];
    autoQualityRef.current = false;
    setAutoQualityEnabled(false);
    setQualityNotice(null);
    setQualityTier(next);
  };

  const handleToggleAutoQuality = () => {
    setAutoQualityEnabled((prev) => {
      const next = !prev;
      autoQualityRef.current = next;
      return next;
    });
  };

  const handleRestoreQualityTier = () => {
    if (!qualityNotice) return;
    autoQualityRef.current = false;
    setAutoQualityEnabled(false);
    setQualityTier(qualityNotice.fromTier);
    setQualityNotice(null);
  };

  return (
    <div className={courtStageContainerClass(cinemaMode)} data-testid="simcast-3d-stage">
      {!webglFailed ? (
        <div ref={mountRef} className="w-full h-full" />
      ) : (
        <div className="w-full h-full flex items-center justify-center bg-[#0B0F19] text-xs text-[var(--text-secondary)]">
          当前环境未启用 WebGL，已切换文字实况播报模式
        </div>
      )}

      {/* 零 GPU 额外开销的轻量 CSS 广播暗角层（仅 High / Ultra 启用，彻底替代为暗角跑整套 HDR EffectComposer！） */}
      {!webglFailed && activeQualityPreset.enableVignette && activeQualityPreset.vignetteStrength > 0 && (
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-0"
          style={{
            background: `radial-gradient(ellipse at center, transparent 58%, rgba(4, 6, 12, ${activeQualityPreset.vignetteStrength.toFixed(2)}) 100%)`,
          }}
        />
      )}

      {/* 左上角：克制广播演播标识 + 当前战术与多机位回放剪辑标签 */}
      <div className="absolute top-2.5 left-3 flex flex-wrap items-center gap-1.5 pointer-events-none max-w-[52%]">
        <div className="px-2 py-0.5 rounded bg-[#070A12]/78 border border-[var(--border-gold)]/40 text-[10px] font-mono-code text-[var(--accent-gold-hover)] flex items-center gap-1.5 backdrop-blur-md">
          <span
            className={cn(
              'w-1.5 h-1.5 rounded-full animate-pulse',
              replayMode ? 'bg-[#38BDF8]' : 'bg-[#3FD085]'
            )}
          />
          <span>{replayMode ? 'INSTANT REPLAY' : `3D LIVE · ${SPATIAL_HZ}Hz`}</span>
          {!cleanBroadcastHud && (
            <>
              <span className="text-white/30">|</span>
              <span>
                {awayTeam.abbr} {awayGrade} · {homeTeam.abbr} {homeGrade}
              </span>
            </>
          )}
        </div>
        {replayMode && activeReplayCut && (
          <div className="px-2 py-0.5 rounded bg-[#0C4A6E]/85 border border-[#38BDF8]/55 text-[10px] font-mono-code text-[#E0F2FE] backdrop-blur-md">
            {REPLAY_CUT_LABELS[activeReplayCut]}
          </div>
        )}
        {replayMode && onExitReplay && (
          <button
            type="button"
            onClick={onExitReplay}
            className="pointer-events-auto px-2 py-0.5 rounded bg-[#0C4A6E]/90 hover:bg-[#075985] border border-[#38BDF8]/70 text-[10px] font-semibold text-[#E0F2FE] cursor-pointer transition-colors"
          >
            ↺ 退出回放 · 返回直播
          </button>
        )}
        {activePlayLabel && (
          <div className="px-2 py-0.5 rounded bg-[#070A12]/76 border border-white/15 text-[10px] font-mono-code text-[var(--text-primary)] backdrop-blur-md">
            {activePlayLabel}
          </div>
        )}
        {liveBeatLabel && !cleanBroadcastHud && (
          <div className="px-2 py-0.5 rounded bg-[#713F12]/80 border border-[#FACC15]/50 text-[10px] font-medium text-[#FEF08A]">
            ▸ {liveBeatLabel}
          </div>
        )}
      </div>

      {/* 顶部中央（避让左上战术标识）：高光慢镜标识 + 克制动作播报横幅 */}
      <div className="absolute top-[54px] left-1/2 -translate-x-1/2 flex flex-col items-center gap-1 pointer-events-none max-w-[70%]">
        {slowMoBadge && (
          <div className="px-2.5 py-0.5 rounded-full bg-[#991B1B]/88 border border-[#F43F5E] text-[10px] font-mono-code font-bold tracking-wider text-[#FECACA] shadow-[0_0_14px_rgba(244,63,94,0.4)] animate-pulse">
            ⚡ 2K27 HIGHLIGHT SLOW-MO
          </div>
        )}
        {callout && (
          <div
            className={cn(
              'px-3 py-1 rounded-full text-[11px] font-semibold border backdrop-blur-md shadow-lg truncate',
              CALLOUT_TONE_CLASSES[callout.tone]
            )}
          >
            {callout.text}
          </div>
        )}
      </div>

      {/* 右上角：3D 转播机位 + 画质档位（含明确自动/手动状态切换）+ 一键影院模式切换 */}
      {!webglFailed && (
        <div className="absolute top-2.5 right-3 flex flex-col items-end gap-1">
          <div className="flex items-center gap-1.5">
            <div className="flex items-center gap-0.5 bg-[#070A12]/80 border border-white/15 rounded-lg p-0.5 backdrop-blur-md">
              <Camera className="w-3 h-3 text-[var(--accent-gold)] ml-1.5 mr-0.5" />
              {CAMERA_LABELS.map((cm) => (
                <button
                  key={cm.id}
                  type="button"
                  data-testid={`simcast-camera-${cm.id}`}
                  onClick={() => setCameraMode(cm.id)}
                  className={cn(
                    'px-2 py-0.5 rounded text-[10px] font-medium transition-colors cursor-pointer',
                    cameraMode === cm.id
                      ? 'bg-[var(--accent-gold)] text-[#05070B] font-bold'
                      : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                  )}
                >
                  {cm.label}
                </button>
              ))}
            </div>

            <div className="inline-flex items-center h-[26px] rounded-lg bg-[#070A12]/80 border border-white/15 backdrop-blur-md overflow-hidden">
              <button
                type="button"
                data-testid="simcast-quality-btn"
                onClick={handleCycleQualityTier}
                title={`切换 3D 画质档位（当前：${activeQualityPreset.label} / ${qualityTier.toUpperCase()}）`}
                className="h-full px-2 hover:bg-[#0F172A]/90 text-[10px] font-mono-code text-[#CBD5E1] hover:text-white inline-flex items-center gap-1 cursor-pointer transition-colors"
              >
                <Sparkles className="w-3 h-3 text-[var(--accent-gold)]" />
                <span>{activeQualityPreset.label}</span>
              </button>
              <button
                type="button"
                data-testid="simcast-quality-auto-btn"
                onClick={handleToggleAutoQuality}
                title={
                  autoQualityEnabled
                    ? '当前为自适应画质（持续低帧率将自动降档），点击切换为手动锁定'
                    : '当前为手动锁定画质，点击恢复自适应自动降档'
                }
                className={cn(
                  'h-full px-1.5 border-l border-white/12 text-[9px] font-mono-code inline-flex items-center gap-0.5 cursor-pointer transition-colors',
                  autoQualityEnabled
                    ? 'text-[#6EE7B7] hover:bg-white/10'
                    : 'text-[#FDE68A] bg-[#78350F]/45 hover:bg-[#78350F]/65'
                )}
              >
                {autoQualityEnabled ? <Unlock className="w-2.5 h-2.5" /> : <Lock className="w-2.5 h-2.5" />}
                <span>{autoQualityEnabled ? '自动' : '锁定'}</span>
              </button>
            </div>

            {onToggleCinemaMode && (
              <button
                type="button"
                data-testid="simcast-cinema-btn"
                onClick={onToggleCinemaMode}
                title={cinemaMode ? '退出影院模式，恢复双栏工作台 (F)' : '开启全幅影院模式，放大 3D 赛场画面 (F)'}
                className={cn(
                  'h-[26px] px-2 rounded-lg border text-[10px] font-medium inline-flex items-center gap-1 backdrop-blur-md cursor-pointer transition-colors',
                  cinemaMode
                    ? 'bg-[var(--accent-gold)] border-[var(--accent-gold)] text-[#05070B] font-bold'
                    : 'bg-[#070A12]/80 hover:bg-[#0F172A]/90 border-white/15 text-[#E2E8F0]'
                )}
              >
                {cinemaMode ? <Minimize2 className="w-3 h-3" /> : <Maximize2 className="w-3 h-3" />}
                <span>{cinemaMode ? '双栏' : '影院'}</span>
              </button>
            )}
          </div>

          {!cleanBroadcastHud && (
            <div className="pointer-events-none px-2 py-0.5 rounded bg-[#070A12]/72 border border-white/10 text-[10px] text-[#E2E8F0] backdrop-blur-md flex items-center gap-1.5">
              <span
                className="w-2 h-2 rounded-full shrink-0"
                style={{ backgroundColor: homeArenaTheme.apronAccentHex }}
              />
              <span className="font-semibold text-[var(--accent-gold-hover)]">
                {homeArenaTheme.arenaChinese}
              </span>
              <span className="text-white/30">·</span>
              <span className="text-[#CBD5E1]">{homeArenaTheme.themeBadge}</span>
            </div>
          )}

          {qualityNotice && (
            <div className="pointer-events-auto px-2.5 py-1 rounded-lg bg-[#0F172A]/92 border border-[#F59E0B]/55 text-[10px] text-[#FEF3C7] backdrop-blur-md flex items-center gap-2 shadow-lg">
              <span>
                帧率偏低，已自动切换为「{SIM_QUALITY_PRESETS[qualityNotice.toTier].label}」
              </span>
              <button
                type="button"
                onClick={handleRestoreQualityTier}
                className="px-1.5 py-0.5 rounded bg-[#F59E0B]/25 hover:bg-[#F59E0B]/40 border border-[#F59E0B]/60 text-[#FDE68A] font-semibold cursor-pointer"
              >
                锁定{SIM_QUALITY_PRESETS[qualityNotice.fromTier].label}
              </button>
              <button
                type="button"
                onClick={() => setQualityNotice(null)}
                aria-label="关闭画质提示"
                className="text-[#94A3B8] hover:text-white cursor-pointer"
              >
                ×
              </button>
            </div>
          )}
        </div>
      )}

      {/* 左下角：NBA 2K27 金属盾徽胶囊（影院/特写模式下保持精简，最多 2 枚） */}
      {isRevealed && event.triggeredBadges.length > 0 && (
        <div className="absolute bottom-2.5 left-3 flex flex-wrap items-center gap-1 pointer-events-none max-w-[50%]">
          {event.triggeredBadges.slice(0, cleanBroadcastHud ? 2 : 3).map((b) => {
            const canonical = TRAIT_CATALOG[resolveCanonicalBadgeId(b.id)];
            const cat = canonical?.category ?? 'shooting';
            return (
              <span
                key={`${event.index}-${b.id}`}
                className={cn(
                  'inline-flex items-center gap-1 text-[10px] pl-1 pr-2 py-0.5 rounded-full font-semibold border backdrop-blur-md shadow-md',
                  BADGE_TIER_CLASSES[b.tier] ?? BADGE_TIER_CLASSES.bronze
                )}
              >
                <BadgeEmblem2K badgeId={b.id} category={cat} tier={b.tier} size="xs" />
                <span>{b.name}</span>
              </span>
            );
          })}
          {event.triggeredBadges.length > (cleanBroadcastHud ? 2 : 3) && (
            <span className="px-1.5 py-0.5 rounded-full bg-[#070A12]/80 border border-white/20 text-[9px] font-mono-code text-[var(--text-secondary)]">
              +{event.triggeredBadges.length - (cleanBroadcastHud ? 2 : 3)}
            </span>
          )}
        </div>
      )}

      {/* 右下角：动捕状态与动作遥测标签（仅动捕真正就绪时展示 PROPLAY，加载中/失败降级诚实区分） */}
      {motionHudLabel && !cleanBroadcastHud && (
        <div className="absolute bottom-2.5 right-3 pointer-events-none max-w-[44%]">
          <div className="px-2 py-0.5 rounded bg-[#070A12]/76 border border-white/12 text-[10px] font-mono-code text-[#CBD5E1] truncate backdrop-blur-md">
            {mocapStatus === 'ready' ? (
              <span className="text-[var(--accent-gold-hover)] font-bold mr-1">PROPLAY 动捕</span>
            ) : mocapStatus === 'loading' ? (
              <span className="text-slate-400 font-semibold mr-1">动捕加载中</span>
            ) : (
              <span className="text-amber-400 font-semibold mr-1">程序化降级</span>
            )}
            {motionHudLabel}
          </div>
        </div>
      )}
    </div>
  );
});

import * as THREE from 'three';
import {
  applyPoseToHeroRig,
  type BallWrapMode,
  type HeroSkinnedRig,
} from './heroSkinnedRig';
import {
  CONTACT_BIT,
  type CompiledMocapClip,
} from './mocapClipRuntime';
import type { ArticulatedRig, BasketballAction, RigPose } from './proceduralAnimEngine';
import type { SimQualityTier } from './qualityTiers';
import type { ArmIKMode } from './simcastSceneBuilders';

/**
 * Dual-LOD Hysteresis Manager & Hero Rig Parity Bridge (M2b)
 *
 * Pure, deterministic, zero-per-frame-GC controller that governs which 0..2 on-court
 * players are promoted from the lightweight modular `ArticulatedRig` to the pooled
 * 43-bone / 5-SkinnedMesh `HeroSkinnedRig` LOD, plus zero-GC IK/wrap/phase helpers.
 *
 * Hard Guarantees:
 * - Pool cap strictly <= 2 (`MAX_HERO_LOD_SLOTS = 2`) across all quality tiers.
 * - Quality tier budgets: `low: 0`, `medium: 1`, `high: 2`, `ultra: 2`.
 * - Wide broadcast / 2K / tactical shots (`dist > 10.5m && screenHeightPct < 0.24`): 0 Hero slots.
 * - Hysteresis hold timer (>= 12 frames) + distance/screen-height deadband (8.5m..10.5m, 0.24..0.17)
 *   eliminates boundary flickering when the camera tracks in/out.
 * - Single Motion Source: mirrors post-SO(3) + post-DualFootIK + post-HandIK joint transforms
 *   directly from `ArticulatedRig` onto `HeroSkinnedRig` with zero authority leak.
 */

export const MAX_HERO_LOD_SLOTS = 2;
export const HERO_DEFAULT_MIN_HOLD_FRAMES = 12;
export const HERO_PROMOTE_MAX_DIST_M = 8.5;
export const HERO_PROMOTE_MIN_SCREEN_PCT = 0.24;
export const HERO_CLOSEUP_MAX_DIST_M = 11.5;
export const HERO_REPLAY_MAX_DIST_M = 10.5;
export const HERO_DEMOTE_MIN_DIST_M = 10.5;
export const HERO_DEMOTE_MAX_SCREEN_PCT = 0.17;
export const HERO_WIDE_SKIP_DIST_M = 10.5;
export const HERO_WIDE_SKIP_SCREEN_PCT = 0.24;

export type HeroLodQualityTier = SimQualityTier | 'ultra';
export type HeroLodCameraMode = 'broadcast' | 'director' | '2k-cam' | '2k' | 'closeup' | 'tactical';

export interface HeroLodCandidateInput {
  entityIndex: number;
  playerId: string;
  dist: number;
  heightM: number;
  isFocusPlayer: boolean;
  isBallHandler: boolean;
  isClosestDefender: boolean;
  isReplayHighlight: boolean;
}

export interface HeroLodFrameInput {
  cameraMode: HeroLodCameraMode;
  qualityTier: HeroLodQualityTier;
  fovDeg: number;
  isReplay: boolean;
  /** Instant cut (possession switch / deadball snap / hard camera cut) bypassing hold timer */
  possessionCut?: boolean;
  /** Gate promotion until hero-athlete.glb template is loaded (default true for pure unit tests) */
  heroAssetReady?: boolean;
  candidates: readonly HeroLodCandidateInput[];
  candidateCount?: number;
}

export interface HeroLodConfig {
  readonly maxHeroSlots?: number;
  readonly minHoldFrames?: number;
  readonly tierBudgets?: Readonly<Record<HeroLodQualityTier, number>>;
}

export interface HeroLodSlotState {
  entityIndex: number;
  playerId: string;
  holdFrames: number;
  lastScore: number;
}

export interface HeroLodEvaluationResult {
  /** Indexed by entityIndex (0..maxEntities-1): `-1` = modular LOD, `0` or `1` = Hero pool slot */
  readonly entityToSlot: Int8Array;
  /** Indexed by pool slot (0..MAX_HERO_LOD_SLOTS-1): `-1` = idle, `0..9` = assigned entityIndex */
  readonly slotToEntity: Int8Array;
  activeCount: number;
  /** Reused array of active Hero playerIds (length === activeCount, zero per-frame allocation) */
  readonly activePlayerIds: string[];
  budget: number;
}

export const DEFAULT_HERO_TIER_BUDGETS: Readonly<Record<HeroLodQualityTier, number>> = {
  low: 0,
  medium: 1,
  high: 2,
  ultra: 2,
};

export function getHeroSlotBudget(
  qualityTier: HeroLodQualityTier,
  tierBudgets: Readonly<Record<HeroLodQualityTier, number>> = DEFAULT_HERO_TIER_BUDGETS,
  hardCap = MAX_HERO_LOD_SLOTS
): number {
  const raw = tierBudgets[qualityTier] ?? 0;
  return Math.max(0, Math.min(hardCap, Math.floor(raw)));
}

/**
 * Pure projection estimate of player screen height fraction:
 * `screenHeightPct = heightM / max(0.5, dist * 2 * tan(fovRad / 2))`
 */
export function computeProjectedScreenHeightPct(
  heightM: number,
  distM: number,
  fovDeg: number
): number {
  const safeHeight = Number.isFinite(heightM) && heightM > 0.2 ? heightM : 2.0;
  const safeDist = Number.isFinite(distM) ? Math.max(0.1, distM) : 25.0;
  const safeFovDeg = Number.isFinite(fovDeg) ? Math.max(10, Math.min(120, fovDeg)) : 36;
  const fovRad = (safeFovDeg * Math.PI) / 180;
  const denom = Math.max(0.5, safeDist * 2 * Math.tan(fovRad * 0.5));
  return safeHeight / denom;
}

const DEFAULT_MAX_ENTITIES = 10;
const SLOT_SWAP_SCORE_MARGIN = 32;

export class HeroLodManager {
  private readonly hardCap: number;
  private readonly minHoldFrames: number;
  private readonly tierBudgets: Readonly<Record<HeroLodQualityTier, number>>;
  private readonly slots: HeroLodSlotState[];
  private readonly maxEntities: number;

  // Pre-allocated zero-GC scratch buffers
  private readonly candScreenPct: Float32Array;
  private readonly candScore: Float32Array;
  private readonly candPromote: Uint8Array;
  private readonly candDemote: Uint8Array;
  private readonly candAssignedSlot: Int8Array;
  private readonly entityToCandIdx: Int8Array;

  public readonly result: HeroLodEvaluationResult;

  constructor(config: HeroLodConfig = {}, maxEntities = DEFAULT_MAX_ENTITIES) {
    this.hardCap = Math.max(0, Math.min(MAX_HERO_LOD_SLOTS, config.maxHeroSlots ?? MAX_HERO_LOD_SLOTS));
    this.minHoldFrames = Math.max(1, config.minHoldFrames ?? HERO_DEFAULT_MIN_HOLD_FRAMES);
    this.tierBudgets = config.tierBudgets ?? DEFAULT_HERO_TIER_BUDGETS;
    this.maxEntities = Math.max(10, maxEntities);

    this.slots = Array.from({ length: MAX_HERO_LOD_SLOTS }, () => ({
      entityIndex: -1,
      playerId: '',
      holdFrames: 0,
      lastScore: -1e9,
    }));

    this.candScreenPct = new Float32Array(this.maxEntities);
    this.candScore = new Float32Array(this.maxEntities);
    this.candPromote = new Uint8Array(this.maxEntities);
    this.candDemote = new Uint8Array(this.maxEntities);
    this.candAssignedSlot = new Int8Array(this.maxEntities);
    this.entityToCandIdx = new Int8Array(this.maxEntities);

    this.result = {
      entityToSlot: new Int8Array(this.maxEntities).fill(-1),
      slotToEntity: new Int8Array(MAX_HERO_LOD_SLOTS).fill(-1),
      activeCount: 0,
      activePlayerIds: [],
      budget: 0,
    };
  }

  public reset(): void {
    for (let s = 0; s < this.slots.length; s++) {
      this.slots[s].entityIndex = -1;
      this.slots[s].playerId = '';
      this.slots[s].holdFrames = 0;
      this.slots[s].lastScore = -1e9;
      this.result.slotToEntity[s] = -1;
    }
    this.result.entityToSlot.fill(-1);
    this.result.activeCount = 0;
    this.result.activePlayerIds.length = 0;
    this.result.budget = 0;
  }

  public getSlotState(slotIdx: number): Readonly<HeroLodSlotState> | undefined {
    return this.slots[slotIdx];
  }

  /**
   * Evaluate one frame of Dual-LOD promotion/hysteresis with ZERO heap allocations.
   */
  public evaluate(input: HeroLodFrameInput): HeroLodEvaluationResult {
    const budget = getHeroSlotBudget(input.qualityTier, this.tierBudgets, this.hardCap);
    this.result.budget = budget;
    const assetReady = input.heroAssetReady !== false;
    const isInstantCut = Boolean(input.possessionCut) || input.qualityTier === 'low';

    if (budget <= 0 || !assetReady) {
      this.reset();
      this.result.budget = budget;
      return this.result;
    }

    const count = Math.min(
      this.maxEntities,
      input.candidateCount ?? input.candidates.length
    );

    this.entityToCandIdx.fill(-1);
    this.candAssignedSlot.fill(-1);

    const camMode = input.cameraMode;
    const isTactical = camMode === 'tactical';
    const isCloseup = camMode === 'closeup';
    const isWideCam = camMode === 'broadcast' || camMode === '2k-cam' || camMode === '2k' || isTactical;

    // 1. Score and classify every candidate (zero allocation)
    for (let i = 0; i < count; i++) {
      const c = input.candidates[i];
      if (!c || c.entityIndex < 0 || c.entityIndex >= this.maxEntities) continue;
      this.entityToCandIdx[c.entityIndex] = i;

      const dist = Number.isFinite(c.dist) ? Math.max(0.1, c.dist) : 30;
      const screenPct = computeProjectedScreenHeightPct(c.heightM, dist, input.fovDeg);
      this.candScreenPct[i] = screenPct;

      const isWideOutOfRange =
        isTactical ||
        (isWideCam && dist > HERO_WIDE_SKIP_DIST_M && screenPct < HERO_WIDE_SKIP_SCREEN_PCT);

      let promote = false;
      if (!isWideOutOfRange) {
        const closeupMatch =
          isCloseup &&
          dist <= HERO_CLOSEUP_MAX_DIST_M &&
          (c.isFocusPlayer || c.isBallHandler || c.isClosestDefender);
        const replayMatch = input.isReplay && dist <= HERO_REPLAY_MAX_DIST_M;
        const nearMatch =
          dist <= HERO_PROMOTE_MAX_DIST_M && screenPct >= HERO_PROMOTE_MIN_SCREEN_PCT;
        promote = closeupMatch || replayMatch || nearMatch;
      }

      const demote =
        isTactical ||
        (dist >= HERO_DEMOTE_MIN_DIST_M &&
          screenPct <= HERO_DEMOTE_MAX_SCREEN_PCT &&
          !isCloseup);

      this.candPromote[i] = promote ? 1 : 0;
      this.candDemote[i] = demote ? 1 : 0;

      // Priority score combining role + distance + projected screen ratio
      const distScore = Math.max(0, Math.min(56, (14 - dist) * 4));
      const screenScore = Math.min(1.2, screenPct) * 35;
      let score = distScore + screenScore;
      if (c.isFocusPlayer) score += 120;
      if (c.isBallHandler) score += 95;
      if (c.isReplayHighlight) score += 80;
      if (c.isClosestDefender) score += 55;
      this.candScore[i] = score;
    }

    // 2. Evaluate existing Hero pool slots (sticky hold + hysteresis demotion)
    for (let s = 0; s < MAX_HERO_LOD_SLOTS; s++) {
      const slot = this.slots[s];
      if (slot.entityIndex < 0) continue;

      // If quality tier shrank budget below this slot index, demote excess slot
      if (s >= budget) {
        slot.entityIndex = -1;
        slot.playerId = '';
        slot.holdFrames = 0;
        slot.lastScore = -1e9;
        continue;
      }

      const cIdx = slot.entityIndex < this.maxEntities ? this.entityToCandIdx[slot.entityIndex] : -1;
      if (cIdx < 0) {
        slot.entityIndex = -1;
        slot.playerId = '';
        slot.holdFrames = 0;
        slot.lastScore = -1e9;
        continue;
      }

      const cand = input.candidates[cIdx];
      const playerSwapped = Boolean(slot.playerId && cand.playerId && slot.playerId !== cand.playerId);
      const canDemoteNow = isInstantCut || playerSwapped || slot.holdFrames >= this.minHoldFrames;

      if (canDemoteNow && this.candDemote[cIdx] === 1) {
        slot.entityIndex = -1;
        slot.playerId = '';
        slot.holdFrames = 0;
        slot.lastScore = -1e9;
      } else {
        // Keep promoted; update playerId if substituted in place, bump hold counter & stickiness
        if (playerSwapped) {
          slot.playerId = cand.playerId;
          slot.holdFrames = 1;
        } else {
          slot.holdFrames += 1;
        }
        // Stickiness bonus prevents ping-pong between near-tied defenders
        slot.lastScore = this.candScore[cIdx] + 24;
        this.candAssignedSlot[cIdx] = s;
      }
    }

    // 3. Fill any open slots within budget with highest-scoring promote-eligible candidates
    for (let s = 0; s < budget; s++) {
      if (this.slots[s].entityIndex >= 0) continue;

      let bestCandIdx = -1;
      let bestScore = -1e9;
      for (let i = 0; i < count; i++) {
        if (this.candPromote[i] !== 1 || this.candAssignedSlot[i] >= 0) continue;
        if (this.candScore[i] > bestScore) {
          bestScore = this.candScore[i];
          bestCandIdx = i;
        }
      }

      if (bestCandIdx >= 0) {
        const chosen = input.candidates[bestCandIdx];
        this.slots[s].entityIndex = chosen.entityIndex;
        this.slots[s].playerId = chosen.playerId;
        this.slots[s].holdFrames = 1;
        this.slots[s].lastScore = bestScore;
        this.candAssignedSlot[bestCandIdx] = s;
      }
    }

    // 4. Priority preemption: if an unassigned high-priority candidate (e.g. new ball-handler/focus)
    //    significantly outscores an active slot whose hold timer has elapsed (or on possession cut),
    //    swap that slot cleanly without churning the other slot.
    for (let pass = 0; pass < budget; pass++) {
      let bestUnassignedIdx = -1;
      let bestUnassignedScore = -1e9;
      for (let i = 0; i < count; i++) {
        if (this.candPromote[i] !== 1 || this.candAssignedSlot[i] >= 0) continue;
        if (this.candScore[i] > bestUnassignedScore) {
          bestUnassignedScore = this.candScore[i];
          bestUnassignedIdx = i;
        }
      }
      if (bestUnassignedIdx < 0) break;

      let worstSlot = -1;
      let worstSlotScore = 1e9;
      for (let s = 0; s < budget; s++) {
        const slot = this.slots[s];
        if (slot.entityIndex < 0) continue;
        const canSwap = isInstantCut || slot.holdFrames >= this.minHoldFrames;
        if (!canSwap) continue;
        if (slot.lastScore < worstSlotScore) {
          worstSlotScore = slot.lastScore;
          worstSlot = s;
        }
      }

      if (worstSlot >= 0 && bestUnassignedScore > worstSlotScore + SLOT_SWAP_SCORE_MARGIN) {
        const prevEnt = this.slots[worstSlot].entityIndex;
        const prevCandIdx = prevEnt >= 0 ? this.entityToCandIdx[prevEnt] : -1;
        if (prevCandIdx >= 0) {
          this.candAssignedSlot[prevCandIdx] = -1;
        }
        const chosen = input.candidates[bestUnassignedIdx];
        this.slots[worstSlot].entityIndex = chosen.entityIndex;
        this.slots[worstSlot].playerId = chosen.playerId;
        this.slots[worstSlot].holdFrames = 1;
        this.slots[worstSlot].lastScore = bestUnassignedScore;
        this.candAssignedSlot[bestUnassignedIdx] = worstSlot;
      } else {
        break;
      }
    }

    // 5. Commit zero-GC output views
    this.result.entityToSlot.fill(-1);
    let activeCount = 0;
    for (let s = 0; s < MAX_HERO_LOD_SLOTS; s++) {
      const slot = this.slots[s];
      if (s < budget && slot.entityIndex >= 0) {
        this.result.slotToEntity[s] = slot.entityIndex;
        this.result.entityToSlot[slot.entityIndex] = s;
        this.result.activePlayerIds[activeCount] = slot.playerId;
        activeCount += 1;
      } else {
        this.result.slotToEntity[s] = -1;
      }
    }
    this.result.activeCount = activeCount;
    this.result.activePlayerIds.length = activeCount;

    return this.result;
  }
}

/**
 * Exact phase calculation matching `evaluateBasketballPose` in `proceduralAnimEngine.ts`,
 * keeping M1's `sampleClipFingers` 100% phase-locked with the sampled body mocap clip.
 */
export function computeMocapSamplePhase(
  clip: CompiledMocapClip,
  action: BasketballAction,
  actionPhase: number,
  dribblePhase: number,
  nowSec: number,
  slotIndex: number,
  phaseOffset = 0
): number {
  const safeOff = THREE.MathUtils.clamp(phaseOffset, 0, 0.25);
  const clipDurSec = Math.max(0.35, clip.frameCount / clip.fps);
  if (action.startsWith('dribble-')) {
    const bounceCount = clip.events.ballBounceT?.length ?? 1;
    return bounceCount > 1
      ? dribblePhase / (Math.PI * 2 * bounceCount)
      : dribblePhase / (Math.PI * 2);
  }
  if (clip.loop) {
    return nowSec / clipDurSec + slotIndex * 0.17 + safeOff;
  }
  return safeOff + (1 - safeOff) * THREE.MathUtils.clamp(actionPhase, 0, 1);
}

/**
 * Single Motion Source parity bridge (zero per-frame GC):
 * 1. Applies all 46 `RigPose` channels + optional M1 10-channel finger array onto `HeroSkinnedRig`.
 * 2. Mirrors post-SO(3) inertialization, post-DualFootIK, and post-BallSurfaceHandIK solved
 *    joint quaternions and pelvis translation directly from `ArticulatedRig` onto `HeroSkinnedRig`
 *    so Hero arms & feet stay 100% locked to the ball and court floor with zero drift.
 */
export function syncHeroRigFromArticulatedRig(
  hero: HeroSkinnedRig,
  rig: ArticulatedRig,
  pose: RigPose,
  fingers10?: Float32Array | null
): void {
  applyPoseToHeroRig(hero, pose, fingers10);

  const b = hero.bones;

  // Pelvis translation (includes Dual-Foot IK reach drop & grounded floor clamp) + SO(3) quaternion
  b.Pelvis.position.copy(rig.pelvisPivot.position);
  b.Pelvis.quaternion.copy(rig.pelvisPivot.quaternion);

  // Spine, Chest, Neck, Head (post-SO(3) inertialization + ball-tracking gaze)
  b.Spine.quaternion.copy(rig.spinePivot.quaternion);
  b.Chest.quaternion.copy(rig.chestPivot.quaternion);
  b.Neck.quaternion.copy(rig.neckPivot.quaternion);
  b.Head.quaternion.copy(rig.headPivot.quaternion);

  // Left arm (post-SO(3) + post-BallSurfaceHandIK + wrist surface normal alignment)
  b.L_Clavicle.quaternion.copy(rig.leftClaviclePivot.quaternion);
  b.L_Shoulder.quaternion.copy(rig.leftShoulderPivot.quaternion);
  b.L_Elbow.quaternion.copy(rig.leftElbowPivot.quaternion);
  b.L_Forearm.quaternion.copy(rig.leftForearmTwistPivot.quaternion);
  b.L_Wrist.quaternion.copy(rig.leftWristPivot.quaternion);

  // Right arm (post-SO(3) + post-BallSurfaceHandIK + wrist surface normal alignment)
  b.R_Clavicle.quaternion.copy(rig.rightClaviclePivot.quaternion);
  b.R_Shoulder.quaternion.copy(rig.rightShoulderPivot.quaternion);
  b.R_Elbow.quaternion.copy(rig.rightElbowPivot.quaternion);
  b.R_Forearm.quaternion.copy(rig.rightForearmTwistPivot.quaternion);
  b.R_Wrist.quaternion.copy(rig.rightWristPivot.quaternion);

  // Left & Right legs (post-SO(3) + post-DualFootGroundedLegIK + ankle leveling)
  b.L_Hip.quaternion.copy(rig.leftHipPivot.quaternion);
  b.L_Knee.quaternion.copy(rig.leftKneePivot.quaternion);
  b.L_Ankle.quaternion.copy(rig.leftAnklePivot.quaternion);
  b.L_Toe.quaternion.copy(rig.leftToePivot.quaternion);

  b.R_Hip.quaternion.copy(rig.rightHipPivot.quaternion);
  b.R_Knee.quaternion.copy(rig.rightKneePivot.quaternion);
  b.R_Ankle.quaternion.copy(rig.rightAnklePivot.quaternion);
  b.R_Toe.quaternion.copy(rig.rightToePivot.quaternion);
}

export interface FiveFingerWrapPlan {
  leftMode: BallWrapMode | null;
  rightMode: BallWrapMode | null;
  releaseProgress: number;
}

export function createFiveFingerWrapPlan(): FiveFingerWrapPlan {
  return {
    leftMode: null,
    rightMode: null,
    releaseProgress: 0,
  };
}

/**
 * Determine which hands (left/right) and which `BallWrapMode` should run
 * `applyFiveFingerBallWrap` on an active Hero player (zero heap allocations).
 */
export function resolveFiveFingerWrapPlan(
  action: BasketballAction,
  actionPhase: number,
  ikMode: ArmIKMode,
  contactMask: number,
  isActiveCarrier: boolean,
  isBallInFlight: boolean,
  ballMode: string | undefined,
  out: FiveFingerWrapPlan
): FiveFingerWrapPlan {
  out.leftMode = null;
  out.rightMode = null;
  out.releaseProgress = 0;

  const lContact = (contactMask & CONTACT_BIT.L_HAND_BALL) !== 0;
  const rContact = (contactMask & CONTACT_BIT.R_HAND_BALL) !== 0;
  const hasBallAssociation = isActiveCarrier || ikMode !== 'none' || lContact || rContact;

  // 1. Shooting actions (load pocket -> gooseneck follow-through even after ball leaves hand)
  if (action.startsWith('shoot-')) {
    if (!hasBallAssociation && !isBallInFlight) return out;
    const isOneHandShot = action === 'shoot-hook' || action === 'shoot-floater';
    if (actionPhase < 0.52 && !isBallInFlight) {
      out.rightMode = 'shoot-load';
      out.leftMode = isOneHandShot ? null : 'hold';
    } else {
      out.rightMode = 'shoot-release';
      out.releaseProgress = THREE.MathUtils.clamp((actionPhase - 0.52) / 0.24, 0, 1);
      out.leftMode = null;
    }
    return out;
  }

  // 2. Dunks & Layups / Rim contact finishes
  if (action.startsWith('dunk-')) {
    if (!hasBallAssociation) return out;
    if (action === 'dunk-twohand') {
      out.leftMode = 'rebound-grab';
      out.rightMode = 'rebound-grab';
    } else {
      out.rightMode = 'rebound-grab';
      out.leftMode = actionPhase < 0.42 ? 'hold' : null;
    }
    return out;
  }

  if (action.startsWith('layup-') || action === 'rim-contact-finish') {
    if (!hasBallAssociation && !isBallInFlight) return out;
    if (actionPhase < 0.58 && !isBallInFlight) {
      out.rightMode = 'hold';
      out.leftMode = actionPhase < 0.45 ? 'hold' : null;
    } else {
      out.rightMode = 'shoot-release';
      out.releaseProgress = THREE.MathUtils.clamp((actionPhase - 0.58) / 0.25, 0, 1);
      out.leftMode = null;
    }
    return out;
  }

  // 3. Rebounding
  if (action === 'rebound-snatch') {
    if (hasBallAssociation) {
      out.leftMode = 'rebound-grab';
      out.rightMode = 'rebound-grab';
    }
    return out;
  }
  if (action === 'rebound-chin' && isActiveCarrier && !isBallInFlight) {
    out.leftMode = 'hold';
    out.rightMode = 'hold';
    return out;
  }

  // 4. Dribbling (requires active carrier or hand-ball contact while ball is not in flight)
  const isDribble = action.startsWith('dribble-') || ballMode === 'dribble';
  if (isDribble && !isBallInFlight && (isActiveCarrier || ikMode !== 'none')) {
    if (ikMode === 'left-ball' || (lContact && !rContact && ikMode !== 'right-ball')) {
      out.leftMode = 'dribble-push';
    } else if (ikMode === 'both-ball') {
      out.leftMode = 'dribble-push';
      out.rightMode = 'dribble-push';
    } else {
      out.rightMode = 'dribble-push';
    }
    return out;
  }

  // 5. General ball hold / gather / pass windup via IK or Contact Graph
  if (!isBallInFlight && hasBallAssociation) {
    if (ikMode === 'both-ball' || (lContact && rContact)) {
      out.leftMode = 'hold';
      out.rightMode = 'hold';
    } else if (ikMode === 'right-ball' || rContact) {
      out.rightMode = 'hold';
    } else if (ikMode === 'left-ball' || lContact) {
      out.leftMode = 'hold';
    } else if (isActiveCarrier && ballMode === 'hold') {
      out.leftMode = 'hold';
      out.rightMode = 'hold';
    }
  }

  return out;
}

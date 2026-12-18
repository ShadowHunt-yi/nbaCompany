import {
  POSE_ANATOMY_LIMITS,
  POSE_KEYS,
  type BasketballAction,
  type RigPose,
} from './rigPoseTypes';

/**
 * NBA 2K27 M4a: 7-Category Superstar Signature Motion Packs (`starSignaturePacks.ts`)
 *
 * Drives full-body star identity across ALL 7 biomechanical categories:
 * 1. `shot`        — dip/rise/apex-hang timing, set-point height, stance width, foot turn,
 *                    one-leg fade lift, torso fade, elbow tuck, and 5-finger gooseneck snap.
 * 2. `dribble`     — crouch depth, crossover snap, shoulder dip, hesitation hang, off-hand shield.
 * 3. `layup`       — takeoff foot, stride stretch, airborne lean, rim finish extension, scoop wrist twist.
 * 4. `dunk`        — takeoff foot, cock-back angle, rim-hang tuck, off-arm flare, landing stomp.
 * 5. `defense`     — crouch depth, stance width, active contest hand height, mirror lean, closeout lunge.
 * 6. `celebration` — 8 iconic NBA celebrations with explicit pose + 10-finger gesture keyframes.
 * 7. `frustration` — 4 expressive referee/foul frustration styles with explicit pose + 10-finger keyframes.
 *
 * Runtime modulators (`resolveStarShotTiming` & `applyStarSignaturePoseModulation`) are
 * 100% zero-GC, strictly clamped against `POSE_ANATOMY_LIMITS`, and directly compatible with
 * Hero 43-bone `Float32Array(10)` finger buffers (`[L_Thumb..L_Pinky, R_Thumb..R_Pinky]`).
 */

export type TakeoffFoot = 'left' | 'right' | 'two-foot';

export type CelebrationStyleId =
  | 'night-night'
  | 'silencer'
  | 'shimmy'
  | 'three-goggles'
  | 'ice-in-veins'
  | 'flex-roar'
  | 'bow-arrow'
  | 'point-sky';

export type FrustrationStyleId =
  | 'palms-up-ref'
  | 'hands-on-hips'
  | 'head-shake-clap'
  | 'towel-drop';

export type StarSignatureArchetypeId =
  | 'guard-sniper'
  | 'wing-slasher'
  | 'two-way-stopper'
  | 'point-forward'
  | 'post-big';

/** 10-finger curl tuple: `[L_Thumb, L_Index, L_Middle, L_Ring, L_Pinky, R_Thumb, R_Index, R_Middle, R_Ring, R_Pinky]` */
export type FingerCurl10 = readonly [
  number,
  number,
  number,
  number,
  number,
  number,
  number,
  number,
  number,
  number,
];

/** 5-finger goose-neck follow-through profile for the shooting hand */
export interface ShotFingerFollowThroughProfile {
  /** Thumb splay/opposition angle (negative = wide open splay, positive = inward tuck) */
  readonly thumbSplay: number;
  /** Index finger goose-neck follow-through curl (rad, ~0.85..1.25) */
  readonly indexSnap: number;
  /** Middle finger goose-neck follow-through curl (rad, ~0.82..1.20) */
  readonly middleSnap: number;
  /** Ring finger trailing follow-through curl (rad, ~0.45..0.85) */
  readonly ringTrail: number;
  /** Pinky finger trailing balance curl (rad, ~0.32..0.72) */
  readonly pinkyTrail: number;
}

export interface StarShotSignature {
  /** Gather / dip phase duration in seconds */
  readonly dipSec: number;
  /** Upward knee/shoulder rise duration in seconds */
  readonly riseSec: number;
  /** Airborne apex hang / two-motion hitch duration in seconds */
  readonly apexHangSec: number;
  /** Set-point height bias (rad; positive = higher overhead release like KD/Jokic, negative = quick low chest like Curry) */
  readonly setPointHeightBias: number;
  /** Shooting base width bias (rad added to hipZ spread) */
  readonly stanceWidthBias: number;
  /** Foot/pelvis turn-away yaw bias (rad; negative = classic right-hander left-hip turn) */
  readonly footTurnYaw: number;
  /** One-leg flamingo / fade lift bias (0..1; Dirk ~0.96, Jokic ~0.72, Curry ~0.04) */
  readonly oneLegLiftBias: number;
  /** Backward torso lean/fade bias (rad; positive = deeper fadeaway lean) */
  readonly bodyFadeBias: number;
  /** Elbow tuck bias (rad; positive = tighter tucked elbow, negative = wider sling flare) */
  readonly elbowTuckBias: number;
  /** 5-finger goose-neck snap profile */
  readonly fingerFollowThrough: ShotFingerFollowThroughProfile;
}

export interface StarDribbleSignature {
  /** Extra stance crouch depth (m; positive = lower hips & deeper knee bend) */
  readonly crouchBias: number;
  /** Lateral crossover / change-of-direction snap multiplier (~0.75..1.45) */
  readonly crossSnapMult: number;
  /** Shoulder & torso roll dip intensity during drive/cross (rad) */
  readonly shoulderDipBias: number;
  /** Hesitation pocket hang duration (seconds) */
  readonly hesiHangSec: number;
  /** Extra off-hand protective arm spread (rad) */
  readonly offHandSpread: number;
}

export interface StarLayupSignature {
  readonly takeoffFoot: TakeoffFoot;
  /** Gather/eurostep stride stretch multiplier (~0.85..1.45) */
  readonly strideStretch: number;
  /** Airborne torso lean/contortion bias (rad) */
  readonly airHangLean: number;
  /** Extra rim-finish arm elevation/extension (rad) */
  readonly finishArmExtend: number;
  /** Forearm supination + finger-roll scoop wrist twist (rad) */
  readonly scoopWristTwist: number;
}

export interface StarDunkSignature {
  readonly takeoffFoot: TakeoffFoot;
  /** Extra airborne cock-back shoulder & chest arch angle (rad) */
  readonly cockBackAngle: number;
  /** Post-slam rim hang & knee-tuck bias (0..1) */
  readonly rimHangBias: number;
  /** Non-dunking off-arm flare angle (rad) */
  readonly offArmFlare: number;
  /** Post-dunk landing stomp / chest-puff intensity (0..0.4) */
  readonly landingStomp: number;
}

export interface StarDefenseSignature {
  /** Extra defensive slide crouch depth (m) */
  readonly stanceCrouch: number;
  /** Extra defensive hip abduction stance width (rad) */
  readonly stanceWidth: number;
  /** Active high-hand contest elevation bias (rad) */
  readonly activeHandHeight: number;
  /** Lateral mirror-lean upper-body reactivity (rad) */
  readonly mirrorLeanBias: number;
  /** Closeout forward lunge & burst bias (rad) */
  readonly closeoutLunge: number;
}

/** Explicit upper/lower pose target snapshot for celebration & frustration keyframes */
export interface GesturePoseKeyframe {
  readonly pelvisY: number;
  readonly pelvisRoll: number;
  readonly spinePitch: number;
  readonly spineYaw: number;
  readonly spineRoll: number;
  readonly chestPitch: number;
  readonly chestYaw: number;
  readonly chestRoll: number;
  readonly headPitch: number;
  readonly headYaw: number;
  readonly lClavicleZ: number;
  readonly rClavicleZ: number;
  readonly lShoulderX: number;
  readonly lShoulderY: number;
  readonly lShoulderZ: number;
  readonly lElbowX: number;
  readonly lForearmY: number;
  readonly lWristX: number;
  readonly lWristZ: number;
  readonly rShoulderX: number;
  readonly rShoulderY: number;
  readonly rShoulderZ: number;
  readonly rElbowX: number;
  readonly rForearmY: number;
  readonly rWristX: number;
  readonly rWristZ: number;
  readonly lHipX: number;
  readonly lHipZ: number;
  readonly lKneeX: number;
  readonly rHipX: number;
  readonly rHipZ: number;
  readonly rKneeX: number;
}

export interface StarCelebrationSignature {
  readonly style: CelebrationStyleId;
  readonly labelZh: string;
  readonly cadenceHz: number;
  readonly torsoLean: number;
  readonly poseKeyframes: readonly [GesturePoseKeyframe, GesturePoseKeyframe];
  readonly fingers10Keyframes: readonly [FingerCurl10, FingerCurl10];
}

export interface StarFrustrationSignature {
  readonly style: FrustrationStyleId;
  readonly labelZh: string;
  readonly intensity: number;
  readonly poseKeyframes: readonly [GesturePoseKeyframe, GesturePoseKeyframe];
  readonly fingers10Keyframes: readonly [FingerCurl10, FingerCurl10];
}

export interface StarSignaturePack {
  readonly id: string;
  readonly displayName: string;
  readonly isSuperstar: boolean;
  readonly archetype: StarSignatureArchetypeId;
  readonly shot: StarShotSignature;
  readonly dribble: StarDribbleSignature;
  readonly layup: StarLayupSignature;
  readonly dunk: StarDunkSignature;
  readonly defense: StarDefenseSignature;
  readonly celebration: StarCelebrationSignature;
  readonly frustration: StarFrustrationSignature;
}

export interface StarShotTiming {
  readonly dipSec: number;
  readonly riseSec: number;
  readonly apexHangSec: number;
  readonly totalShotSec: number;
}

export interface StarSignatureRatingsHint {
  readonly threePoint?: number;
  readonly midRange?: number;
  readonly shooting?: number;
  readonly dunk?: number;
  readonly finishing?: number;
  readonly speed?: number;
  readonly playmaking?: number;
  readonly ballHandle?: number;
  readonly defense?: number;
  readonly perimeterDefense?: number;
  readonly interiorDefense?: number;
  readonly strength?: number;
  readonly height?: number;
}

export interface StarPoseModulationContext {
  readonly pack: StarSignaturePack;
  readonly action: BasketballAction;
  /** Normalized action progress in [0, 1] */
  readonly progress: number;
  /** Simulation time in seconds (used for rhythmic oscillations) */
  readonly timeSec?: number;
  /** Optional dribble phase in radians */
  readonly dribblePhase?: number;
  /** Modulation strength in [0, 1], default 1 */
  readonly weight?: number;
  /** Optional celebration style override */
  readonly celebrationOverride?: CelebrationStyleId;
  /** Optional frustration style override */
  readonly frustrationOverride?: FrustrationStyleId;
}

function normalizeStarKey(name: string | undefined): string {
  if (!name) return '';
  return name
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/['’.`]/g, '')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

function clamp(v: number, min: number, max: number): number {
  if (!Number.isFinite(v)) return min <= 0 && max >= 0 ? 0 : min;
  return v < min ? min : v > max ? max : v;
}

function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

function smoothstep01(edge0: number, edge1: number, x: number): number {
  if (edge1 <= edge0) return x >= edge1 ? 1 : 0;
  const u = clamp((x - edge0) / (edge1 - edge0), 0, 1);
  return u * u * (3 - 2 * u);
}

// ============================================================================
// Explicit Celebration Pose + 10-Finger Gesture Keyframes (All 8 Styles)
// ============================================================================

export const CELEBRATION_SIGNATURES: Readonly<Record<CelebrationStyleId, StarCelebrationSignature>> =
  Object.freeze({
    'night-night': Object.freeze({
      style: 'night-night',
      labelZh: '晚安安（Night-Night）',
      cadenceHz: 2.2,
      torsoLean: -0.08,
      poseKeyframes: Object.freeze([
        // Frame A: bringing both palms together toward right cheek
        Object.freeze({
          pelvisY: -0.02,
          pelvisRoll: 0.04,
          spinePitch: -0.04,
          spineYaw: 0.14,
          spineRoll: 0.12,
          chestPitch: -0.04,
          chestYaw: 0.12,
          chestRoll: 0.14,
          headPitch: 0.14,
          headYaw: 0.28,
          lClavicleZ: -0.06,
          rClavicleZ: 0.10,
          lShoulderX: -1.48,
          lShoulderY: 0.42,
          lShoulderZ: 0.48,
          lElbowX: -2.05,
          lForearmY: -0.75,
          lWristX: -0.18,
          lWristZ: 0.12,
          rShoulderX: -1.62,
          rShoulderY: -0.36,
          rShoulderZ: -0.22,
          rElbowX: -2.18,
          rForearmY: 0.72,
          rWristX: -0.14,
          rWristZ: -0.12,
          lHipX: -0.16,
          lHipZ: -0.14,
          lKneeX: 0.24,
          rHipX: -0.12,
          rHipZ: 0.14,
          rKneeX: 0.20,
        }),
        // Frame B: resting cheek snugly on stacked flat palms with gentle lull sway
        Object.freeze({
          pelvisY: -0.04,
          pelvisRoll: 0.08,
          spinePitch: -0.08,
          spineYaw: 0.18,
          spineRoll: 0.20,
          chestPitch: -0.06,
          chestYaw: 0.16,
          chestRoll: 0.22,
          headPitch: 0.22,
          headYaw: 0.36,
          lClavicleZ: -0.08,
          rClavicleZ: 0.12,
          lShoulderX: -1.64,
          lShoulderY: 0.50,
          lShoulderZ: 0.56,
          lElbowX: -2.24,
          lForearmY: -0.88,
          lWristX: -0.22,
          lWristZ: 0.16,
          rShoulderX: -1.78,
          rShoulderY: -0.44,
          rShoulderZ: -0.28,
          rElbowX: -2.32,
          rForearmY: 0.84,
          rWristX: -0.18,
          rWristZ: -0.16,
          lHipX: -0.20,
          lHipZ: -0.16,
          lKneeX: 0.30,
          rHipX: -0.16,
          rHipZ: 0.16,
          rKneeX: 0.26,
        }),
      ] as const),
      // Both hands pressed flat together like a pillow (all 10 fingers flat & aligned!)
      fingers10Keyframes: Object.freeze([
        Object.freeze([0.04, 0.06, 0.06, 0.08, 0.10, 0.04, 0.06, 0.06, 0.08, 0.10] as const),
        Object.freeze([0.02, 0.04, 0.04, 0.06, 0.08, 0.02, 0.04, 0.04, 0.06, 0.08] as const),
      ] as const),
    }),

    silencer: Object.freeze({
      style: 'silencer',
      labelZh: '霸王步下压消音（The Silencer）',
      cadenceHz: 3.4,
      torsoLean: 0.14,
      poseKeyframes: Object.freeze([
        // Frame A: palms raised chest-high + right high knee lift preparing to stomp
        Object.freeze({
          pelvisY: 0.04,
          pelvisRoll: -0.12,
          spinePitch: 0.08,
          spineYaw: -0.14,
          spineRoll: -0.08,
          chestPitch: 0.06,
          chestYaw: -0.10,
          chestRoll: -0.06,
          headPitch: -0.10,
          headYaw: 0.08,
          lClavicleZ: -0.12,
          rClavicleZ: 0.12,
          lShoulderX: -1.18,
          lShoulderY: 0.12,
          lShoulderZ: -0.32,
          lElbowX: -1.42,
          lForearmY: -0.62,
          lWristX: -0.68,
          lWristZ: 0.0,
          rShoulderX: -1.18,
          rShoulderY: -0.12,
          rShoulderZ: 0.32,
          rElbowX: -1.42,
          rForearmY: 0.62,
          rWristX: -0.68,
          rWristZ: 0.0,
          lHipX: -0.16,
          lHipZ: -0.16,
          lKneeX: 0.28,
          rHipX: -1.24,
          rHipZ: 0.20,
          rKneeX: 1.56,
        }),
        // Frame B: violent downward palm push + thunderous stomp squat + proud chest lock
        Object.freeze({
          pelvisY: -0.18,
          pelvisRoll: 0.06,
          spinePitch: 0.20,
          spineYaw: 0.08,
          spineRoll: 0.04,
          chestPitch: 0.10,
          chestYaw: 0.06,
          chestRoll: 0.04,
          headPitch: -0.22,
          headYaw: -0.06,
          lClavicleZ: 0.10,
          rClavicleZ: -0.10,
          lShoulderX: -0.46,
          lShoulderY: 0.06,
          lShoulderZ: -0.46,
          lElbowX: -0.24,
          lForearmY: -0.78,
          lWristX: -0.92,
          lWristZ: 0.0,
          rShoulderX: -0.46,
          rShoulderY: -0.06,
          rShoulderZ: 0.46,
          rElbowX: -0.24,
          rForearmY: 0.78,
          rWristX: -0.92,
          rWristZ: 0.0,
          lHipX: -0.56,
          lHipZ: -0.26,
          lKneeX: 1.02,
          rHipX: -0.62,
          rHipZ: 0.28,
          rKneeX: 1.08,
        }),
      ] as const),
      // Wide splayed flat palms pushing the crowd down!
      fingers10Keyframes: Object.freeze([
        Object.freeze([-0.14, -0.16, -0.18, -0.14, -0.10, -0.14, -0.16, -0.18, -0.14, -0.10] as const),
        Object.freeze([-0.24, -0.26, -0.28, -0.24, -0.20, -0.24, -0.26, -0.28, -0.24, -0.20] as const),
      ] as const),
    }),

    shimmy: Object.freeze({
      style: 'shimmy',
      labelZh: '魔性抖肩摇摆（The Shimmy）',
      cadenceHz: 6.4,
      torsoLean: -0.06,
      poseKeyframes: Object.freeze([
        // Frame A: left shoulder high, right shoulder dropped, counter-rotated chest
        Object.freeze({
          pelvisY: -0.06,
          pelvisRoll: -0.10,
          spinePitch: -0.04,
          spineYaw: -0.20,
          spineRoll: -0.14,
          chestPitch: -0.04,
          chestYaw: -0.34,
          chestRoll: -0.20,
          headPitch: -0.12,
          headYaw: 0.24,
          lClavicleZ: -0.28,
          rClavicleZ: -0.26,
          lShoulderX: -0.82,
          lShoulderY: -0.12,
          lShoulderZ: -0.42,
          lElbowX: -1.48,
          lForearmY: -0.24,
          lWristX: -0.16,
          lWristZ: -0.12,
          rShoulderX: -0.46,
          rShoulderY: 0.14,
          rShoulderZ: 0.34,
          rElbowX: -1.32,
          rForearmY: 0.28,
          rWristX: 0.12,
          rWristZ: 0.14,
          lHipX: -0.24,
          lHipZ: -0.20,
          lKneeX: 0.44,
          rHipX: -0.20,
          rHipZ: 0.18,
          rKneeX: 0.36,
        }),
        // Frame B: mirrored right shoulder high, left shoulder dropped
        Object.freeze({
          pelvisY: -0.06,
          pelvisRoll: 0.10,
          spinePitch: -0.04,
          spineYaw: 0.20,
          spineRoll: 0.14,
          chestPitch: -0.04,
          chestYaw: 0.34,
          chestRoll: 0.20,
          headPitch: -0.12,
          headYaw: -0.24,
          lClavicleZ: 0.26,
          rClavicleZ: 0.28,
          lShoulderX: -0.46,
          lShoulderY: -0.14,
          lShoulderZ: -0.34,
          lElbowX: -1.32,
          lForearmY: -0.28,
          lWristX: 0.12,
          lWristZ: -0.14,
          rShoulderX: -0.82,
          rShoulderY: 0.12,
          rShoulderZ: 0.42,
          rElbowX: -1.48,
          rForearmY: 0.24,
          rWristX: -0.16,
          rWristZ: 0.12,
          lHipX: -0.20,
          lHipZ: -0.18,
          lKneeX: 0.36,
          rHipX: -0.24,
          rHipZ: 0.20,
          rKneeX: 0.44,
        }),
      ] as const),
      // Loose lively splayed bounce hands
      fingers10Keyframes: Object.freeze([
        Object.freeze([-0.08, 0.16, 0.18, 0.22, 0.12, -0.12, 0.10, 0.12, 0.18, 0.10] as const),
        Object.freeze([-0.12, 0.10, 0.12, 0.18, 0.10, -0.08, 0.16, 0.18, 0.22, 0.12] as const),
      ] as const),
    }),

    'three-goggles': Object.freeze({
      style: 'three-goggles',
      labelZh: '三分护目镜（Three-Goggles）',
      cadenceHz: 2.6,
      torsoLean: -0.10,
      poseKeyframes: Object.freeze([
        // Frame A: raising both OK-ring hands up toward eyes
        Object.freeze({
          pelvisY: -0.02,
          pelvisRoll: 0.0,
          spinePitch: -0.08,
          spineYaw: 0.0,
          spineRoll: 0.0,
          chestPitch: -0.06,
          chestYaw: 0.0,
          chestRoll: 0.0,
          headPitch: -0.16,
          headYaw: 0.06,
          lClavicleZ: -0.14,
          rClavicleZ: 0.14,
          lShoulderX: -1.72,
          lShoulderY: 0.32,
          lShoulderZ: -0.52,
          lElbowX: -1.96,
          lForearmY: -0.45,
          lWristX: -0.12,
          lWristZ: 0.18,
          rShoulderX: -1.72,
          rShoulderY: -0.32,
          rShoulderZ: 0.52,
          rElbowX: -1.96,
          rForearmY: 0.45,
          rWristX: -0.12,
          rWristZ: -0.18,
          lHipX: -0.14,
          lHipZ: -0.16,
          lKneeX: 0.22,
          rHipX: -0.14,
          rHipZ: 0.16,
          rKneeX: 0.22,
        }),
        // Frame B: locked three-goggles framed around both eyes with chest puff
        Object.freeze({
          pelvisY: 0.02,
          pelvisRoll: 0.0,
          spinePitch: -0.14,
          spineYaw: 0.04,
          spineRoll: 0.0,
          chestPitch: -0.08,
          chestYaw: 0.04,
          chestRoll: 0.0,
          headPitch: -0.22,
          headYaw: -0.06,
          lClavicleZ: -0.18,
          rClavicleZ: 0.18,
          lShoulderX: -1.92,
          lShoulderY: 0.38,
          lShoulderZ: -0.62,
          lElbowX: -2.18,
          lForearmY: -0.58,
          lWristX: -0.18,
          lWristZ: 0.22,
          rShoulderX: -1.92,
          rShoulderY: -0.38,
          rShoulderZ: 0.62,
          rElbowX: -2.18,
          rForearmY: 0.58,
          rWristX: -0.18,
          rWristZ: -0.22,
          lHipX: -0.10,
          lHipZ: -0.18,
          lKneeX: 0.18,
          rHipX: -0.10,
          rHipZ: 0.18,
          rKneeX: 0.18,
        }),
      ] as const),
      // Iconic 3-Goggles: Thumb + Index curled into tight O-ring (0.94 / 1.06), Middle/Ring/Pinky extended (-0.26..-0.18)!
      fingers10Keyframes: Object.freeze([
        Object.freeze([0.88, 1.00, -0.22, -0.20, -0.16, 0.88, 1.00, -0.22, -0.20, -0.16] as const),
        Object.freeze([0.96, 1.08, -0.28, -0.24, -0.20, 0.96, 1.08, -0.28, -0.24, -0.20] as const),
      ] as const),
    }),

    'ice-in-veins': Object.freeze({
      style: 'ice-in-veins',
      labelZh: '大心脏冰血脉（Ice In My Veins）',
      cadenceHz: 4.2,
      torsoLean: -0.05,
      poseKeyframes: Object.freeze([
        // Frame A: left arm presented forward horizontally, right index poised above left forearm
        Object.freeze({
          pelvisY: -0.04,
          pelvisRoll: 0.0,
          spinePitch: -0.04,
          spineYaw: -0.18,
          spineRoll: 0.0,
          chestPitch: -0.04,
          chestYaw: -0.22,
          chestRoll: 0.0,
          headPitch: 0.06,
          headYaw: -0.16,
          lClavicleZ: -0.06,
          rClavicleZ: 0.10,
          lShoulderX: -1.32,
          lShoulderY: 0.24,
          lShoulderZ: -0.12,
          lElbowX: -0.46,
          lForearmY: -1.18,
          lWristX: -0.18,
          lWristZ: 0.0,
          rShoulderX: -1.26,
          rShoulderY: -0.48,
          rShoulderZ: -0.18,
          rElbowX: -1.62,
          rForearmY: 0.34,
          rWristX: 0.12,
          rWristZ: -0.08,
          lHipX: -0.18,
          lHipZ: -0.16,
          lKneeX: 0.28,
          rHipX: -0.14,
          rHipZ: 0.16,
          rKneeX: 0.22,
        }),
        // Frame B: right index tapping inner left elbow/vein emphatically!
        Object.freeze({
          pelvisY: -0.06,
          pelvisRoll: -0.04,
          spinePitch: -0.06,
          spineYaw: -0.22,
          spineRoll: -0.04,
          chestPitch: -0.04,
          chestYaw: -0.26,
          chestRoll: -0.04,
          headPitch: 0.10,
          headYaw: -0.18,
          lClavicleZ: -0.08,
          rClavicleZ: 0.14,
          lShoulderX: -1.36,
          lShoulderY: 0.28,
          lShoulderZ: -0.08,
          lElbowX: -0.42,
          lForearmY: -1.28,
          lWristX: -0.24,
          lWristZ: 0.0,
          rShoulderX: -1.14,
          rShoulderY: -0.58,
          rShoulderZ: -0.28,
          rElbowX: -1.44,
          rForearmY: 0.42,
          rWristX: 0.28,
          rWristZ: -0.12,
          lHipX: -0.20,
          lHipZ: -0.18,
          lKneeX: 0.32,
          rHipX: -0.16,
          rHipZ: 0.18,
          rKneeX: 0.26,
        }),
      ] as const),
      // Left hand curled tense fist presenting vein, Right hand pointing strictly with extended index (-0.34)
      fingers10Keyframes: Object.freeze([
        Object.freeze([0.78, 0.88, 0.92, 0.96, 1.00, 1.02, -0.32, 1.08, 1.12, 1.16] as const),
        Object.freeze([0.84, 0.94, 0.98, 1.02, 1.06, 1.06, -0.36, 1.12, 1.16, 1.20] as const),
      ] as const),
    }),

    'flex-roar': Object.freeze({
      style: 'flex-roar',
      labelZh: '双臂怒吼爆肌（Flex & Roar）',
      cadenceHz: 2.8,
      torsoLean: -0.24,
      poseKeyframes: Object.freeze([
        // Frame A: loading fists wide while inhaling and arching chest
        Object.freeze({
          pelvisY: -0.10,
          pelvisRoll: 0.0,
          spinePitch: -0.14,
          spineYaw: 0.0,
          spineRoll: 0.0,
          chestPitch: -0.10,
          chestYaw: 0.0,
          chestRoll: 0.0,
          headPitch: -0.26,
          headYaw: 0.0,
          lClavicleZ: -0.18,
          rClavicleZ: 0.18,
          lShoulderX: -0.95,
          lShoulderY: -0.22,
          lShoulderZ: -1.08,
          lElbowX: -1.58,
          lForearmY: -0.75,
          lWristX: 0.32,
          lWristZ: 0.08,
          rShoulderX: -0.95,
          rShoulderY: 0.22,
          rShoulderZ: 1.08,
          rElbowX: -1.58,
          rForearmY: 0.75,
          rWristX: 0.32,
          rWristZ: -0.08,
          lHipX: -0.34,
          lHipZ: -0.28,
          lKneeX: 0.62,
          rHipX: -0.34,
          rHipZ: 0.28,
          rKneeX: 0.62,
        }),
        // Frame B: full chest puff + deep bicep flex + roaring head tilt back!
        Object.freeze({
          pelvisY: -0.14,
          pelvisRoll: 0.0,
          spinePitch: -0.26,
          spineYaw: 0.0,
          spineRoll: 0.0,
          chestPitch: -0.18,
          chestYaw: 0.0,
          chestRoll: 0.0,
          headPitch: -0.44,
          headYaw: 0.0,
          lClavicleZ: -0.24,
          rClavicleZ: 0.24,
          lShoulderX: -1.16,
          lShoulderY: -0.34,
          lShoulderZ: -1.26,
          lElbowX: -1.86,
          lForearmY: -0.96,
          lWristX: 0.44,
          lWristZ: 0.12,
          rShoulderX: -1.16,
          rShoulderY: 0.34,
          rShoulderZ: 1.26,
          rElbowX: -1.86,
          rForearmY: 0.96,
          rWristX: 0.44,
          rWristZ: -0.12,
          lHipX: -0.42,
          lHipZ: -0.34,
          lKneeX: 0.78,
          rHipX: -0.42,
          rHipZ: 0.34,
          rKneeX: 0.78,
        }),
      ] as const),
      // All 10 fingers clenched tightly into roaring power fists (1.12..1.25)!
      fingers10Keyframes: Object.freeze([
        Object.freeze([1.08, 1.14, 1.18, 1.20, 1.22, 1.08, 1.14, 1.18, 1.20, 1.22] as const),
        Object.freeze([1.14, 1.20, 1.24, 1.26, 1.28, 1.14, 1.20, 1.24, 1.26, 1.28] as const),
      ] as const),
    }),

    'bow-arrow': Object.freeze({
      style: 'bow-arrow',
      labelZh: '拉弓射箭（Bow & Arrow）',
      cadenceHz: 2.0,
      torsoLean: -0.06,
      poseKeyframes: Object.freeze([
        // Frame A: full draw — left arm extended straight aiming bow, right elbow pulled high across cheek
        Object.freeze({
          pelvisY: -0.08,
          pelvisRoll: 0.0,
          spinePitch: -0.04,
          spineYaw: 0.42,
          spineRoll: 0.04,
          chestPitch: -0.04,
          chestYaw: 0.38,
          chestRoll: 0.04,
          headPitch: -0.14,
          headYaw: -0.58,
          lClavicleZ: -0.10,
          rClavicleZ: 0.18,
          lShoulderX: -1.56,
          lShoulderY: -0.18,
          lShoulderZ: -0.74,
          lElbowX: -0.12,
          lForearmY: 0.24,
          lWristX: -0.12,
          lWristZ: 0.0,
          rShoulderX: -1.48,
          rShoulderY: 0.26,
          rShoulderZ: 0.88,
          rElbowX: -1.94,
          rForearmY: -0.42,
          rWristX: 0.06,
          rWristZ: -0.06,
          lHipX: -0.28,
          lHipZ: -0.28,
          lKneeX: 0.46,
          rHipX: -0.24,
          rHipZ: 0.26,
          rKneeX: 0.42,
        }),
        // Frame B: release & follow-through — string hand snaps open behind ear!
        Object.freeze({
          pelvisY: -0.04,
          pelvisRoll: -0.04,
          spinePitch: -0.10,
          spineYaw: 0.48,
          spineRoll: 0.06,
          chestPitch: -0.08,
          chestYaw: 0.44,
          chestRoll: 0.06,
          headPitch: -0.24,
          headYaw: -0.62,
          lClavicleZ: -0.14,
          rClavicleZ: 0.22,
          lShoulderX: -1.68,
          lShoulderY: -0.20,
          lShoulderZ: -0.78,
          lElbowX: -0.08,
          lForearmY: 0.28,
          lWristX: -0.16,
          lWristZ: 0.0,
          rShoulderX: -1.62,
          rShoulderY: 0.48,
          rShoulderZ: 1.06,
          rElbowX: -1.42,
          rForearmY: -0.26,
          rWristX: -0.24,
          rWristZ: 0.08,
          lHipX: -0.22,
          lHipZ: -0.26,
          lKneeX: 0.36,
          rHipX: -0.20,
          rHipZ: 0.24,
          rKneeX: 0.34,
        }),
      ] as const),
      // Left hand grips bow firmly; Right hand pinches bowstring (index/middle hooked) -> snaps open on release!
      fingers10Keyframes: Object.freeze([
        Object.freeze([0.82, 0.90, 0.92, 0.94, 0.96, 0.84, 0.88, 0.90, 1.12, 1.14] as const),
        Object.freeze([0.76, 0.84, 0.86, 0.88, 0.90, -0.18, -0.24, -0.22, 0.14, 0.18] as const),
      ] as const),
    }),

    'point-sky': Object.freeze({
      style: 'point-sky',
      labelZh: '单指指天致敬（Point To The Sky）',
      cadenceHz: 2.0,
      torsoLean: -0.10,
      poseKeyframes: Object.freeze([
        // Frame A: raising right arm upward toward rafters, left hand over heart/chest
        Object.freeze({
          pelvisY: 0.0,
          pelvisRoll: -0.04,
          spinePitch: -0.08,
          spineYaw: -0.08,
          spineRoll: -0.06,
          chestPitch: -0.06,
          chestYaw: -0.08,
          chestRoll: -0.06,
          headPitch: -0.32,
          headYaw: 0.04,
          lClavicleZ: -0.04,
          rClavicleZ: 0.22,
          lShoulderX: -0.72,
          lShoulderY: 0.24,
          lShoulderZ: 0.18,
          lElbowX: -1.52,
          lForearmY: -0.45,
          lWristX: -0.08,
          lWristZ: 0.0,
          rShoulderX: -2.84,
          rShoulderY: 0.0,
          rShoulderZ: 0.14,
          rElbowX: -0.24,
          rForearmY: 0.18,
          rWristX: -0.08,
          rWristZ: 0.0,
          lHipX: -0.12,
          lHipZ: -0.14,
          lKneeX: 0.18,
          rHipX: -0.10,
          rHipZ: 0.14,
          rKneeX: 0.16,
        }),
        // Frame B: full skyward extension pointing #1 finger straight up!
        Object.freeze({
          pelvisY: 0.04,
          pelvisRoll: -0.06,
          spinePitch: -0.14,
          spineYaw: -0.12,
          spineRoll: -0.08,
          chestPitch: -0.10,
          chestYaw: -0.10,
          chestRoll: -0.08,
          headPitch: -0.44,
          headYaw: 0.08,
          lClavicleZ: -0.04,
          rClavicleZ: 0.28,
          lShoulderX: -0.82,
          lShoulderY: 0.28,
          lShoulderZ: 0.22,
          lElbowX: -1.64,
          lForearmY: -0.52,
          lWristX: -0.06,
          lWristZ: 0.0,
          rShoulderX: -3.08,
          rShoulderY: 0.0,
          rShoulderZ: 0.10,
          rElbowX: -0.10,
          rForearmY: 0.24,
          rWristX: -0.12,
          rWristZ: 0.0,
          lHipX: -0.08,
          lHipZ: -0.14,
          lKneeX: 0.14,
          rHipX: -0.08,
          rHipZ: 0.14,
          rKneeX: 0.14,
        }),
      ] as const),
      // Left hand flat over chest, Right hand iconic #1 finger pointing straight up (-0.36) while other 4 curl!
      fingers10Keyframes: Object.freeze([
        Object.freeze([0.06, 0.08, 0.08, 0.10, 0.12, 0.96, -0.32, 1.04, 1.08, 1.12] as const),
        Object.freeze([0.04, 0.06, 0.06, 0.08, 0.10, 1.02, -0.38, 1.10, 1.14, 1.18] as const),
      ] as const),
    }),
  });

// ============================================================================
// Explicit Frustration Pose + 10-Finger Gesture Keyframes (All 4 Styles)
// ============================================================================

export const FRUSTRATION_SIGNATURES: Readonly<Record<FrustrationStyleId, StarFrustrationSignature>> =
  Object.freeze({
    'palms-up-ref': Object.freeze({
      style: 'palms-up-ref',
      labelZh: '双手摊掌向裁判申诉（Palms-Up Ref）',
      intensity: 1.0,
      poseKeyframes: Object.freeze([
        // Frame A: arms opening outward, forearms supinating upward
        Object.freeze({
          pelvisY: -0.06,
          pelvisRoll: 0.0,
          spinePitch: -0.04,
          spineYaw: 0.0,
          spineRoll: 0.0,
          chestPitch: -0.06,
          chestYaw: 0.06,
          chestRoll: 0.0,
          headPitch: -0.18,
          headYaw: 0.12,
          lClavicleZ: -0.14,
          rClavicleZ: 0.14,
          lShoulderX: -0.78,
          lShoulderY: -0.24,
          lShoulderZ: -0.58,
          lElbowX: -1.12,
          lForearmY: -1.08,
          lWristX: -0.32,
          lWristZ: -0.12,
          rShoulderX: -0.78,
          rShoulderY: 0.24,
          rShoulderZ: 0.58,
          rElbowX: -1.12,
          rForearmY: 1.08,
          rWristX: -0.32,
          rWristZ: 0.12,
          lHipX: -0.22,
          lHipZ: -0.20,
          lKneeX: 0.36,
          rHipX: -0.22,
          rHipZ: 0.20,
          rKneeX: 0.36,
        }),
        // Frame B: full exasperated shrug — palms flat skyward, supinated forearms, upturned head!
        Object.freeze({
          pelvisY: -0.08,
          pelvisRoll: 0.0,
          spinePitch: -0.10,
          spineYaw: -0.06,
          spineRoll: 0.0,
          chestPitch: -0.10,
          chestYaw: -0.08,
          chestRoll: 0.0,
          headPitch: -0.28,
          headYaw: -0.18,
          lClavicleZ: -0.24,
          rClavicleZ: 0.24,
          lShoulderX: -0.94,
          lShoulderY: -0.36,
          lShoulderZ: -0.82,
          lElbowX: -0.86,
          lForearmY: -1.32,
          lWristX: -0.44,
          lWristZ: -0.18,
          rShoulderX: -0.94,
          rShoulderY: 0.36,
          rShoulderZ: 0.82,
          rElbowX: -0.86,
          rForearmY: 1.32,
          rWristX: -0.44,
          rWristZ: 0.18,
          lHipX: -0.24,
          lHipZ: -0.24,
          lKneeX: 0.40,
          rHipX: -0.24,
          rHipZ: 0.24,
          rKneeX: 0.40,
        }),
      ] as const),
      // All 10 fingers open flat & wide-splayed upward (-0.30..-0.20)!
      fingers10Keyframes: Object.freeze([
        Object.freeze([-0.22, -0.24, -0.26, -0.22, -0.18, -0.22, -0.24, -0.26, -0.22, -0.18] as const),
        Object.freeze([-0.28, -0.30, -0.32, -0.28, -0.24, -0.28, -0.30, -0.32, -0.28, -0.24] as const),
      ] as const),
    }),

    'hands-on-hips': Object.freeze({
      style: 'hands-on-hips',
      labelZh: '双手叉腰叹气（Hands On Hips）',
      intensity: 0.88,
      poseKeyframes: Object.freeze([
        Object.freeze({
          pelvisY: -0.04,
          pelvisRoll: 0.02,
          spinePitch: 0.06,
          spineYaw: 0.0,
          spineRoll: 0.0,
          chestPitch: 0.04,
          chestYaw: 0.0,
          chestRoll: 0.0,
          headPitch: 0.14,
          headYaw: -0.12,
          lClavicleZ: 0.06,
          rClavicleZ: -0.06,
          lShoulderX: -0.14,
          lShoulderY: -0.22,
          lShoulderZ: -0.58,
          lElbowX: -1.42,
          lForearmY: 0.24,
          lWristX: -0.22,
          lWristZ: 0.14,
          rShoulderX: -0.14,
          rShoulderY: 0.22,
          rShoulderZ: 0.58,
          rElbowX: -1.42,
          rForearmY: -0.24,
          rWristX: -0.22,
          rWristZ: -0.14,
          lHipX: -0.14,
          lHipZ: -0.16,
          lKneeX: 0.22,
          rHipX: -0.14,
          rHipZ: 0.16,
          rKneeX: 0.22,
        }),
        Object.freeze({
          pelvisY: -0.06,
          pelvisRoll: -0.02,
          spinePitch: 0.10,
          spineYaw: 0.0,
          spineRoll: 0.0,
          chestPitch: 0.08,
          chestYaw: 0.0,
          chestRoll: 0.0,
          headPitch: 0.24,
          headYaw: 0.14,
          lClavicleZ: 0.10,
          rClavicleZ: -0.10,
          lShoulderX: -0.10,
          lShoulderY: -0.26,
          lShoulderZ: -0.66,
          lElbowX: -1.54,
          lForearmY: 0.30,
          lWristX: -0.28,
          lWristZ: 0.18,
          rShoulderX: -0.10,
          rShoulderY: 0.26,
          rShoulderZ: 0.66,
          rElbowX: -1.54,
          rForearmY: -0.30,
          rWristX: -0.28,
          rWristZ: -0.18,
          lHipX: -0.16,
          lHipZ: -0.18,
          lKneeX: 0.26,
          rHipX: -0.16,
          rHipZ: 0.18,
          rKneeX: 0.26,
        }),
      ] as const),
      // Fingers resting curved over iliac crest (thumb back, 4 fingers softly hooked)
      fingers10Keyframes: Object.freeze([
        Object.freeze([0.18, 0.38, 0.42, 0.46, 0.50, 0.18, 0.38, 0.42, 0.46, 0.50] as const),
        Object.freeze([0.22, 0.44, 0.48, 0.52, 0.56, 0.22, 0.44, 0.48, 0.52, 0.56] as const),
      ] as const),
    }),

    'head-shake-clap': Object.freeze({
      style: 'head-shake-clap',
      labelZh: '摇头击掌自责（Head-Shake Clap）',
      intensity: 0.94,
      poseKeyframes: Object.freeze([
        // Frame A: hands separated preparing sharp clap, head turned left
        Object.freeze({
          pelvisY: -0.05,
          pelvisRoll: 0.0,
          spinePitch: 0.08,
          spineYaw: 0.0,
          spineRoll: 0.0,
          chestPitch: 0.04,
          chestYaw: -0.06,
          chestRoll: 0.0,
          headPitch: 0.12,
          headYaw: -0.42,
          lClavicleZ: -0.06,
          rClavicleZ: 0.06,
          lShoulderX: -0.96,
          lShoulderY: 0.14,
          lShoulderZ: -0.32,
          lElbowX: -1.24,
          lForearmY: -0.12,
          lWristX: -0.10,
          lWristZ: 0.0,
          rShoulderX: -0.96,
          rShoulderY: -0.14,
          rShoulderZ: 0.32,
          rElbowX: -1.24,
          rForearmY: 0.12,
          rWristX: -0.10,
          rWristZ: 0.0,
          lHipX: -0.18,
          lHipZ: -0.16,
          lKneeX: 0.28,
          rHipX: -0.18,
          rHipZ: 0.16,
          rKneeX: 0.28,
        }),
        // Frame B: sharp clap together in front of chest, head shaking right
        Object.freeze({
          pelvisY: -0.07,
          pelvisRoll: 0.0,
          spinePitch: 0.12,
          spineYaw: 0.0,
          spineRoll: 0.0,
          chestPitch: 0.08,
          chestYaw: 0.06,
          chestRoll: 0.0,
          headPitch: 0.16,
          headYaw: 0.42,
          lClavicleZ: 0.06,
          rClavicleZ: -0.06,
          lShoulderX: -1.04,
          lShoulderY: 0.36,
          lShoulderZ: 0.24,
          lElbowX: -1.36,
          lForearmY: 0.08,
          lWristX: -0.04,
          lWristZ: 0.0,
          rShoulderX: -1.04,
          rShoulderY: -0.36,
          rShoulderZ: -0.24,
          rElbowX: -1.36,
          rForearmY: -0.08,
          rWristX: -0.04,
          rWristZ: 0.0,
          lHipX: -0.22,
          lHipZ: -0.18,
          lKneeX: 0.34,
          rHipX: -0.22,
          rHipZ: 0.18,
          rKneeX: 0.34,
        }),
      ] as const),
      // Crisp flat clapping palms
      fingers10Keyframes: Object.freeze([
        Object.freeze([-0.08, 0.02, 0.02, 0.06, 0.08, -0.08, 0.02, 0.02, 0.06, 0.08] as const),
        Object.freeze([0.04, 0.10, 0.10, 0.12, 0.14, 0.04, 0.10, 0.10, 0.12, 0.14] as const),
      ] as const),
    }),

    'towel-drop': Object.freeze({
      style: 'towel-drop',
      labelZh: '垂肩低头懊恼（Towel-Drop Slump）',
      intensity: 0.90,
      poseKeyframes: Object.freeze([
        Object.freeze({
          pelvisY: -0.06,
          pelvisRoll: 0.0,
          spinePitch: 0.16,
          spineYaw: 0.0,
          spineRoll: 0.0,
          chestPitch: 0.12,
          chestYaw: 0.0,
          chestRoll: 0.0,
          headPitch: 0.28,
          headYaw: -0.08,
          lClavicleZ: 0.18,
          rClavicleZ: -0.18,
          lShoulderX: -0.26,
          lShoulderY: 0.08,
          lShoulderZ: -0.14,
          lElbowX: -0.38,
          lForearmY: 0.16,
          lWristX: 0.18,
          lWristZ: 0.0,
          rShoulderX: -0.26,
          rShoulderY: -0.08,
          rShoulderZ: 0.14,
          rElbowX: -0.38,
          rForearmY: -0.16,
          rWristX: 0.18,
          rWristZ: 0.0,
          lHipX: -0.20,
          lHipZ: -0.14,
          lKneeX: 0.32,
          rHipX: -0.20,
          rHipZ: 0.14,
          rKneeX: 0.32,
        }),
        Object.freeze({
          pelvisY: -0.10,
          pelvisRoll: 0.0,
          spinePitch: 0.24,
          spineYaw: 0.0,
          spineRoll: 0.0,
          chestPitch: 0.18,
          chestYaw: 0.0,
          chestRoll: 0.0,
          headPitch: 0.38,
          headYaw: 0.08,
          lClavicleZ: 0.26,
          rClavicleZ: -0.26,
          lShoulderX: -0.18,
          lShoulderY: 0.12,
          lShoulderZ: -0.10,
          lElbowX: -0.24,
          lForearmY: 0.22,
          lWristX: 0.26,
          lWristZ: 0.0,
          rShoulderX: -0.18,
          rShoulderY: -0.12,
          rShoulderZ: 0.10,
          rElbowX: -0.24,
          rForearmY: -0.22,
          rWristX: 0.26,
          rWristZ: 0.0,
          lHipX: -0.24,
          lHipZ: -0.16,
          lKneeX: 0.40,
          rHipX: -0.24,
          rHipZ: 0.16,
          rKneeX: 0.40,
        }),
      ] as const),
      // Heavy relaxed/limp dangling fingers
      fingers10Keyframes: Object.freeze([
        Object.freeze([0.28, 0.36, 0.40, 0.44, 0.48, 0.28, 0.36, 0.40, 0.44, 0.48] as const),
        Object.freeze([0.34, 0.42, 0.46, 0.50, 0.54, 0.34, 0.42, 0.46, 0.50, 0.54] as const),
      ] as const),
    }),
  });

function freezePack(pack: StarSignaturePack): StarSignaturePack {
  return Object.freeze({
    ...pack,
    shot: Object.freeze({
      ...pack.shot,
      fingerFollowThrough: Object.freeze({ ...pack.shot.fingerFollowThrough }),
    }),
    dribble: Object.freeze({ ...pack.dribble }),
    layup: Object.freeze({ ...pack.layup }),
    dunk: Object.freeze({ ...pack.dunk }),
    defense: Object.freeze({ ...pack.defense }),
  });
}

// ============================================================================
// 16 Historically Faithful Marquee Superstar Signature Packs
// ============================================================================

export const SUPERSTAR_SIGNATURE_PACKS: Readonly<Record<string, StarSignaturePack>> = Object.freeze({
  'stephen curry': freezePack({
    id: 'stephen curry',
    displayName: 'Stephen Curry',
    isSuperstar: true,
    archetype: 'guard-sniper',
    shot: {
      dipSec: 0.085,
      riseSec: 0.195,
      apexHangSec: 0.050,
      setPointHeightBias: -0.26,
      stanceWidthBias: 0.02,
      footTurnYaw: -0.14,
      oneLegLiftBias: 0.04,
      bodyFadeBias: 0.04,
      elbowTuckBias: 0.08,
      fingerFollowThrough: {
        thumbSplay: -0.22,
        indexSnap: 1.20,
        middleSnap: 1.14,
        ringTrail: 0.72,
        pinkyTrail: 0.52,
      },
    },
    dribble: {
      crouchBias: 0.06,
      crossSnapMult: 1.28,
      shoulderDipBias: 0.18,
      hesiHangSec: 0.16,
      offHandSpread: 0.10,
    },
    layup: {
      takeoffFoot: 'left',
      strideStretch: 1.06,
      airHangLean: 0.16,
      finishArmExtend: 0.22,
      scoopWristTwist: 0.34,
    },
    dunk: {
      takeoffFoot: 'left',
      cockBackAngle: 0.10,
      rimHangBias: 0.08,
      offArmFlare: 0.12,
      landingStomp: 0.08,
    },
    defense: {
      stanceCrouch: 0.05,
      stanceWidth: 0.06,
      activeHandHeight: 0.14,
      mirrorLeanBias: 0.16,
      closeoutLunge: 0.16,
    },
    celebration: CELEBRATION_SIGNATURES['night-night'],
    frustration: FRUSTRATION_SIGNATURES['head-shake-clap'],
  }),

  'kevin durant': freezePack({
    id: 'kevin durant',
    displayName: 'Kevin Durant',
    isSuperstar: true,
    archetype: 'wing-slasher',
    shot: {
      dipSec: 0.115,
      riseSec: 0.215,
      apexHangSec: 0.095,
      setPointHeightBias: 0.44,
      stanceWidthBias: 0.06,
      footTurnYaw: -0.06,
      oneLegLiftBias: 0.30,
      bodyFadeBias: 0.16,
      elbowTuckBias: 0.18,
      fingerFollowThrough: {
        thumbSplay: -0.12,
        indexSnap: 0.96,
        middleSnap: 0.92,
        ringTrail: 0.62,
        pinkyTrail: 0.46,
      },
    },
    dribble: {
      crouchBias: 0.03,
      crossSnapMult: 1.30,
      shoulderDipBias: 0.16,
      hesiHangSec: 0.24,
      offHandSpread: 0.16,
    },
    layup: {
      takeoffFoot: 'left',
      strideStretch: 1.24,
      airHangLean: 0.14,
      finishArmExtend: 0.30,
      scoopWristTwist: 0.18,
    },
    dunk: {
      takeoffFoot: 'left',
      cockBackAngle: 0.28,
      rimHangBias: 0.34,
      offArmFlare: 0.22,
      landingStomp: 0.18,
    },
    defense: {
      stanceCrouch: 0.03,
      stanceWidth: 0.08,
      activeHandHeight: 0.30,
      mirrorLeanBias: 0.14,
      closeoutLunge: 0.24,
    },
    celebration: CELEBRATION_SIGNATURES['three-goggles'],
    frustration: FRUSTRATION_SIGNATURES['hands-on-hips'],
  }),

  'lebron james': freezePack({
    id: 'lebron james',
    displayName: 'LeBron James',
    isSuperstar: true,
    archetype: 'point-forward',
    shot: {
      dipSec: 0.135,
      riseSec: 0.225,
      apexHangSec: 0.110,
      setPointHeightBias: 0.18,
      stanceWidthBias: 0.10,
      footTurnYaw: -0.12,
      oneLegLiftBias: 0.46,
      bodyFadeBias: 0.20,
      elbowTuckBias: -0.06,
      fingerFollowThrough: {
        thumbSplay: -0.14,
        indexSnap: 1.02,
        middleSnap: 0.98,
        ringTrail: 0.68,
        pinkyTrail: 0.50,
      },
    },
    dribble: {
      crouchBias: 0.05,
      crossSnapMult: 1.08,
      shoulderDipBias: 0.24,
      hesiHangSec: 0.22,
      offHandSpread: 0.28,
    },
    layup: {
      takeoffFoot: 'left',
      strideStretch: 1.26,
      airHangLean: 0.18,
      finishArmExtend: 0.28,
      scoopWristTwist: 0.14,
    },
    dunk: {
      takeoffFoot: 'left',
      cockBackAngle: 0.38,
      rimHangBias: 0.58,
      offArmFlare: 0.34,
      landingStomp: 0.34,
    },
    defense: {
      stanceCrouch: 0.06,
      stanceWidth: 0.12,
      activeHandHeight: 0.26,
      mirrorLeanBias: 0.18,
      closeoutLunge: 0.26,
    },
    celebration: CELEBRATION_SIGNATURES['silencer'],
    frustration: FRUSTRATION_SIGNATURES['palms-up-ref'],
  }),

  'luka doncic': freezePack({
    id: 'luka doncic',
    displayName: 'Luka Doncic',
    isSuperstar: true,
    archetype: 'point-forward',
    shot: {
      dipSec: 0.140,
      riseSec: 0.220,
      apexHangSec: 0.095,
      setPointHeightBias: 0.20,
      stanceWidthBias: 0.18,
      footTurnYaw: -0.16,
      oneLegLiftBias: 0.28,
      bodyFadeBias: 0.18,
      elbowTuckBias: -0.10,
      fingerFollowThrough: {
        thumbSplay: -0.18,
        indexSnap: 0.94,
        middleSnap: 0.96,
        ringTrail: 0.60,
        pinkyTrail: 0.44,
      },
    },
    dribble: {
      crouchBias: 0.04,
      crossSnapMult: 1.02,
      shoulderDipBias: 0.20,
      hesiHangSec: 0.30,
      offHandSpread: 0.28,
    },
    layup: {
      takeoffFoot: 'two-foot',
      strideStretch: 1.14,
      airHangLean: 0.22,
      finishArmExtend: 0.20,
      scoopWristTwist: 0.28,
    },
    dunk: {
      takeoffFoot: 'two-foot',
      cockBackAngle: 0.16,
      rimHangBias: 0.22,
      offArmFlare: 0.14,
      landingStomp: 0.16,
    },
    defense: {
      stanceCrouch: 0.02,
      stanceWidth: 0.10,
      activeHandHeight: 0.16,
      mirrorLeanBias: 0.10,
      closeoutLunge: 0.12,
    },
    celebration: CELEBRATION_SIGNATURES['shimmy'],
    frustration: FRUSTRATION_SIGNATURES['palms-up-ref'],
  }),

  'kyrie irving': freezePack({
    id: 'kyrie irving',
    displayName: 'Kyrie Irving',
    isSuperstar: true,
    archetype: 'guard-sniper',
    shot: {
      dipSec: 0.105,
      riseSec: 0.205,
      apexHangSec: 0.090,
      setPointHeightBias: 0.10,
      stanceWidthBias: 0.06,
      footTurnYaw: -0.16,
      oneLegLiftBias: 0.12,
      bodyFadeBias: 0.16,
      elbowTuckBias: 0.10,
      fingerFollowThrough: {
        thumbSplay: -0.20,
        indexSnap: 1.14,
        middleSnap: 1.10,
        ringTrail: 0.68,
        pinkyTrail: 0.48,
      },
    },
    dribble: {
      crouchBias: 0.09,
      crossSnapMult: 1.42,
      shoulderDipBias: 0.26,
      hesiHangSec: 0.22,
      offHandSpread: 0.14,
    },
    layup: {
      takeoffFoot: 'right',
      strideStretch: 1.16,
      airHangLean: 0.34,
      finishArmExtend: 0.24,
      scoopWristTwist: 0.38,
    },
    dunk: {
      takeoffFoot: 'left',
      cockBackAngle: 0.14,
      rimHangBias: 0.12,
      offArmFlare: 0.16,
      landingStomp: 0.10,
    },
    defense: {
      stanceCrouch: 0.06,
      stanceWidth: 0.08,
      activeHandHeight: 0.14,
      mirrorLeanBias: 0.20,
      closeoutLunge: 0.18,
    },
    celebration: CELEBRATION_SIGNATURES['ice-in-veins'],
    frustration: FRUSTRATION_SIGNATURES['head-shake-clap'],
  }),

  'giannis antetokounmpo': freezePack({
    id: 'giannis antetokounmpo',
    displayName: 'Giannis Antetokounmpo',
    isSuperstar: true,
    archetype: 'wing-slasher',
    shot: {
      dipSec: 0.165,
      riseSec: 0.255,
      apexHangSec: 0.085,
      setPointHeightBias: 0.28,
      stanceWidthBias: 0.12,
      footTurnYaw: -0.06,
      oneLegLiftBias: 0.18,
      bodyFadeBias: 0.04,
      elbowTuckBias: -0.12,
      fingerFollowThrough: {
        thumbSplay: -0.10,
        indexSnap: 0.86,
        middleSnap: 0.84,
        ringTrail: 0.56,
        pinkyTrail: 0.42,
      },
    },
    dribble: {
      crouchBias: 0.04,
      crossSnapMult: 1.14,
      shoulderDipBias: 0.28,
      hesiHangSec: 0.14,
      offHandSpread: 0.26,
    },
    layup: {
      takeoffFoot: 'left',
      strideStretch: 1.42,
      airHangLean: 0.24,
      finishArmExtend: 0.34,
      scoopWristTwist: 0.12,
    },
    dunk: {
      takeoffFoot: 'left',
      cockBackAngle: 0.36,
      rimHangBias: 0.74,
      offArmFlare: 0.30,
      landingStomp: 0.34,
    },
    defense: {
      stanceCrouch: 0.06,
      stanceWidth: 0.14,
      activeHandHeight: 0.34,
      mirrorLeanBias: 0.20,
      closeoutLunge: 0.30,
    },
    celebration: CELEBRATION_SIGNATURES['flex-roar'],
    frustration: FRUSTRATION_SIGNATURES['towel-drop'],
  }),

  'nikola jokic': freezePack({
    id: 'nikola jokic',
    displayName: 'Nikola Jokic',
    isSuperstar: true,
    archetype: 'post-big',
    shot: {
      dipSec: 0.155,
      riseSec: 0.240,
      apexHangSec: 0.090,
      setPointHeightBias: 0.48,
      stanceWidthBias: 0.14,
      footTurnYaw: -0.08,
      oneLegLiftBias: 0.72,
      bodyFadeBias: 0.18,
      elbowTuckBias: -0.22,
      fingerFollowThrough: {
        thumbSplay: -0.08,
        indexSnap: 0.84,
        middleSnap: 0.88,
        ringTrail: 0.58,
        pinkyTrail: 0.46,
      },
    },
    dribble: {
      crouchBias: -0.04,
      crossSnapMult: 0.78,
      shoulderDipBias: 0.08,
      hesiHangSec: 0.24,
      offHandSpread: 0.26,
    },
    layup: {
      takeoffFoot: 'two-foot',
      strideStretch: 0.88,
      airHangLean: 0.08,
      finishArmExtend: 0.20,
      scoopWristTwist: 0.24,
    },
    dunk: {
      takeoffFoot: 'two-foot',
      cockBackAngle: 0.06,
      rimHangBias: 0.12,
      offArmFlare: 0.08,
      landingStomp: 0.10,
    },
    defense: {
      stanceCrouch: -0.02,
      stanceWidth: 0.12,
      activeHandHeight: 0.22,
      mirrorLeanBias: 0.08,
      closeoutLunge: 0.10,
    },
    celebration: CELEBRATION_SIGNATURES['point-sky'],
    frustration: FRUSTRATION_SIGNATURES['palms-up-ref'],
  }),

  'victor wembanyama': freezePack({
    id: 'victor wembanyama',
    displayName: 'Victor Wembanyama',
    isSuperstar: true,
    archetype: 'post-big',
    shot: {
      dipSec: 0.130,
      riseSec: 0.230,
      apexHangSec: 0.080,
      setPointHeightBias: 0.42,
      stanceWidthBias: 0.08,
      footTurnYaw: -0.10,
      oneLegLiftBias: 0.26,
      bodyFadeBias: 0.12,
      elbowTuckBias: 0.10,
      fingerFollowThrough: {
        thumbSplay: -0.14,
        indexSnap: 0.94,
        middleSnap: 0.92,
        ringTrail: 0.60,
        pinkyTrail: 0.44,
      },
    },
    dribble: {
      crouchBias: -0.01,
      crossSnapMult: 1.22,
      shoulderDipBias: 0.14,
      hesiHangSec: 0.18,
      offHandSpread: 0.18,
    },
    layup: {
      takeoffFoot: 'left',
      strideStretch: 1.38,
      airHangLean: 0.16,
      finishArmExtend: 0.38,
      scoopWristTwist: 0.20,
    },
    dunk: {
      takeoffFoot: 'two-foot',
      cockBackAngle: 0.26,
      rimHangBias: 0.66,
      offArmFlare: 0.24,
      landingStomp: 0.22,
    },
    defense: {
      stanceCrouch: 0.02,
      stanceWidth: 0.12,
      activeHandHeight: 0.40,
      mirrorLeanBias: 0.16,
      closeoutLunge: 0.34,
    },
    celebration: CELEBRATION_SIGNATURES['flex-roar'],
    frustration: FRUSTRATION_SIGNATURES['towel-drop'],
  }),

  'michael jordan': freezePack({
    id: 'michael jordan',
    displayName: 'Michael Jordan',
    isSuperstar: true,
    archetype: 'wing-slasher',
    shot: {
      dipSec: 0.130,
      riseSec: 0.225,
      apexHangSec: 0.155,
      setPointHeightBias: 0.26,
      stanceWidthBias: 0.08,
      footTurnYaw: -0.22,
      oneLegLiftBias: 0.14,
      bodyFadeBias: 0.28,
      elbowTuckBias: 0.12,
      fingerFollowThrough: {
        thumbSplay: -0.16,
        indexSnap: 1.14,
        middleSnap: 1.12,
        ringTrail: 0.72,
        pinkyTrail: 0.56,
      },
    },
    dribble: {
      crouchBias: 0.07,
      crossSnapMult: 1.26,
      shoulderDipBias: 0.22,
      hesiHangSec: 0.20,
      offHandSpread: 0.20,
    },
    layup: {
      takeoffFoot: 'left',
      strideStretch: 1.22,
      airHangLean: 0.36,
      finishArmExtend: 0.32,
      scoopWristTwist: 0.32,
    },
    dunk: {
      takeoffFoot: 'left',
      cockBackAngle: 0.38,
      rimHangBias: 0.44,
      offArmFlare: 0.36,
      landingStomp: 0.22,
    },
    defense: {
      stanceCrouch: 0.09,
      stanceWidth: 0.12,
      activeHandHeight: 0.26,
      mirrorLeanBias: 0.26,
      closeoutLunge: 0.24,
    },
    celebration: CELEBRATION_SIGNATURES['point-sky'],
    frustration: FRUSTRATION_SIGNATURES['head-shake-clap'],
  }),

  'kobe bryant': freezePack({
    id: 'kobe bryant',
    displayName: 'Kobe Bryant',
    isSuperstar: true,
    archetype: 'wing-slasher',
    shot: {
      dipSec: 0.135,
      riseSec: 0.225,
      apexHangSec: 0.145,
      setPointHeightBias: 0.28,
      stanceWidthBias: 0.08,
      footTurnYaw: -0.24,
      oneLegLiftBias: 0.16,
      bodyFadeBias: 0.30,
      elbowTuckBias: 0.14,
      fingerFollowThrough: {
        thumbSplay: -0.18,
        indexSnap: 1.16,
        middleSnap: 1.14,
        ringTrail: 0.74,
        pinkyTrail: 0.54,
      },
    },
    dribble: {
      crouchBias: 0.07,
      crossSnapMult: 1.22,
      shoulderDipBias: 0.20,
      hesiHangSec: 0.22,
      offHandSpread: 0.18,
    },
    layup: {
      takeoffFoot: 'right',
      strideStretch: 1.16,
      airHangLean: 0.30,
      finishArmExtend: 0.26,
      scoopWristTwist: 0.28,
    },
    dunk: {
      takeoffFoot: 'two-foot',
      cockBackAngle: 0.36,
      rimHangBias: 0.38,
      offArmFlare: 0.30,
      landingStomp: 0.24,
    },
    defense: {
      stanceCrouch: 0.09,
      stanceWidth: 0.11,
      activeHandHeight: 0.24,
      mirrorLeanBias: 0.24,
      closeoutLunge: 0.22,
    },
    celebration: CELEBRATION_SIGNATURES['bow-arrow'],
    frustration: FRUSTRATION_SIGNATURES['hands-on-hips'],
  }),

  'james harden': freezePack({
    id: 'james harden',
    displayName: 'James Harden',
    isSuperstar: true,
    archetype: 'guard-sniper',
    shot: {
      dipSec: 0.120,
      riseSec: 0.210,
      apexHangSec: 0.075,
      setPointHeightBias: -0.14,
      stanceWidthBias: 0.20,
      footTurnYaw: -0.18,
      oneLegLiftBias: 0.08,
      bodyFadeBias: 0.16,
      elbowTuckBias: 0.06,
      fingerFollowThrough: {
        thumbSplay: -0.20,
        indexSnap: 1.08,
        middleSnap: 1.06,
        ringTrail: 0.66,
        pinkyTrail: 0.48,
      },
    },
    dribble: {
      crouchBias: 0.06,
      crossSnapMult: 1.20,
      shoulderDipBias: 0.20,
      hesiHangSec: 0.28,
      offHandSpread: 0.22,
    },
    layup: {
      takeoffFoot: 'left',
      strideStretch: 1.30,
      airHangLean: 0.20,
      finishArmExtend: 0.24,
      scoopWristTwist: 0.26,
    },
    dunk: {
      takeoffFoot: 'two-foot',
      cockBackAngle: 0.18,
      rimHangBias: 0.24,
      offArmFlare: 0.16,
      landingStomp: 0.18,
    },
    defense: {
      stanceCrouch: 0.03,
      stanceWidth: 0.12,
      activeHandHeight: 0.18,
      mirrorLeanBias: 0.12,
      closeoutLunge: 0.12,
    },
    celebration: CELEBRATION_SIGNATURES['shimmy'],
    frustration: FRUSTRATION_SIGNATURES['palms-up-ref'],
  }),

  'anthony edwards': freezePack({
    id: 'anthony edwards',
    displayName: 'Anthony Edwards',
    isSuperstar: true,
    archetype: 'wing-slasher',
    shot: {
      dipSec: 0.115,
      riseSec: 0.215,
      apexHangSec: 0.125,
      setPointHeightBias: 0.22,
      stanceWidthBias: 0.08,
      footTurnYaw: -0.14,
      oneLegLiftBias: 0.10,
      bodyFadeBias: 0.16,
      elbowTuckBias: 0.08,
      fingerFollowThrough: {
        thumbSplay: -0.16,
        indexSnap: 1.06,
        middleSnap: 1.04,
        ringTrail: 0.66,
        pinkyTrail: 0.48,
      },
    },
    dribble: {
      crouchBias: 0.07,
      crossSnapMult: 1.28,
      shoulderDipBias: 0.24,
      hesiHangSec: 0.16,
      offHandSpread: 0.20,
    },
    layup: {
      takeoffFoot: 'two-foot',
      strideStretch: 1.22,
      airHangLean: 0.28,
      finishArmExtend: 0.28,
      scoopWristTwist: 0.22,
    },
    dunk: {
      takeoffFoot: 'two-foot',
      cockBackAngle: 0.40,
      rimHangBias: 0.62,
      offArmFlare: 0.34,
      landingStomp: 0.32,
    },
    defense: {
      stanceCrouch: 0.08,
      stanceWidth: 0.12,
      activeHandHeight: 0.24,
      mirrorLeanBias: 0.22,
      closeoutLunge: 0.26,
    },
    celebration: CELEBRATION_SIGNATURES['flex-roar'],
    frustration: FRUSTRATION_SIGNATURES['head-shake-clap'],
  }),

  'shai gilgeous alexander': freezePack({
    id: 'shai gilgeous alexander',
    displayName: 'Shai Gilgeous-Alexander',
    isSuperstar: true,
    archetype: 'guard-sniper',
    shot: {
      dipSec: 0.125,
      riseSec: 0.215,
      apexHangSec: 0.115,
      setPointHeightBias: 0.18,
      stanceWidthBias: 0.10,
      footTurnYaw: -0.16,
      oneLegLiftBias: 0.20,
      bodyFadeBias: 0.22,
      elbowTuckBias: 0.10,
      fingerFollowThrough: {
        thumbSplay: -0.18,
        indexSnap: 1.04,
        middleSnap: 1.02,
        ringTrail: 0.64,
        pinkyTrail: 0.48,
      },
    },
    dribble: {
      crouchBias: 0.08,
      crossSnapMult: 1.32,
      shoulderDipBias: 0.24,
      hesiHangSec: 0.26,
      offHandSpread: 0.20,
    },
    layup: {
      takeoffFoot: 'left',
      strideStretch: 1.32,
      airHangLean: 0.26,
      finishArmExtend: 0.28,
      scoopWristTwist: 0.30,
    },
    dunk: {
      takeoffFoot: 'left',
      cockBackAngle: 0.24,
      rimHangBias: 0.30,
      offArmFlare: 0.24,
      landingStomp: 0.16,
    },
    defense: {
      stanceCrouch: 0.07,
      stanceWidth: 0.11,
      activeHandHeight: 0.26,
      mirrorLeanBias: 0.24,
      closeoutLunge: 0.22,
    },
    celebration: CELEBRATION_SIGNATURES['ice-in-veins'],
    frustration: FRUSTRATION_SIGNATURES['hands-on-hips'],
  }),

  'jayson tatum': freezePack({
    id: 'jayson tatum',
    displayName: 'Jayson Tatum',
    isSuperstar: true,
    archetype: 'wing-slasher',
    shot: {
      dipSec: 0.130,
      riseSec: 0.225,
      apexHangSec: 0.105,
      setPointHeightBias: 0.30,
      stanceWidthBias: 0.14,
      footTurnYaw: -0.14,
      oneLegLiftBias: 0.18,
      bodyFadeBias: 0.18,
      elbowTuckBias: 0.08,
      fingerFollowThrough: {
        thumbSplay: -0.16,
        indexSnap: 1.04,
        middleSnap: 1.00,
        ringTrail: 0.64,
        pinkyTrail: 0.46,
      },
    },
    dribble: {
      crouchBias: 0.05,
      crossSnapMult: 1.18,
      shoulderDipBias: 0.18,
      hesiHangSec: 0.22,
      offHandSpread: 0.22,
    },
    layup: {
      takeoffFoot: 'left',
      strideStretch: 1.24,
      airHangLean: 0.18,
      finishArmExtend: 0.30,
      scoopWristTwist: 0.18,
    },
    dunk: {
      takeoffFoot: 'left',
      cockBackAngle: 0.30,
      rimHangBias: 0.42,
      offArmFlare: 0.26,
      landingStomp: 0.20,
    },
    defense: {
      stanceCrouch: 0.06,
      stanceWidth: 0.11,
      activeHandHeight: 0.26,
      mirrorLeanBias: 0.18,
      closeoutLunge: 0.22,
    },
    celebration: CELEBRATION_SIGNATURES['three-goggles'],
    frustration: FRUSTRATION_SIGNATURES['hands-on-hips'],
  }),

  'dirk nowitzki': freezePack({
    id: 'dirk nowitzki',
    displayName: 'Dirk Nowitzki',
    isSuperstar: true,
    archetype: 'post-big',
    shot: {
      dipSec: 0.145,
      riseSec: 0.230,
      apexHangSec: 0.120,
      setPointHeightBias: 0.38,
      stanceWidthBias: 0.10,
      footTurnYaw: -0.18,
      oneLegLiftBias: 0.96,
      bodyFadeBias: 0.32,
      elbowTuckBias: 0.12,
      fingerFollowThrough: {
        thumbSplay: -0.14,
        indexSnap: 1.06,
        middleSnap: 1.04,
        ringTrail: 0.68,
        pinkyTrail: 0.50,
      },
    },
    dribble: {
      crouchBias: -0.02,
      crossSnapMult: 0.86,
      shoulderDipBias: 0.10,
      hesiHangSec: 0.22,
      offHandSpread: 0.18,
    },
    layup: {
      takeoffFoot: 'left',
      strideStretch: 1.02,
      airHangLean: 0.12,
      finishArmExtend: 0.24,
      scoopWristTwist: 0.20,
    },
    dunk: {
      takeoffFoot: 'two-foot',
      cockBackAngle: 0.14,
      rimHangBias: 0.20,
      offArmFlare: 0.12,
      landingStomp: 0.12,
    },
    defense: {
      stanceCrouch: 0.0,
      stanceWidth: 0.08,
      activeHandHeight: 0.24,
      mirrorLeanBias: 0.10,
      closeoutLunge: 0.14,
    },
    celebration: CELEBRATION_SIGNATURES['three-goggles'],
    frustration: FRUSTRATION_SIGNATURES['towel-drop'],
  }),

  'kawhi leonard': freezePack({
    id: 'kawhi leonard',
    displayName: 'Kawhi Leonard',
    isSuperstar: true,
    archetype: 'two-way-stopper',
    shot: {
      dipSec: 0.130,
      riseSec: 0.220,
      apexHangSec: 0.125,
      setPointHeightBias: 0.24,
      stanceWidthBias: 0.10,
      footTurnYaw: -0.14,
      oneLegLiftBias: 0.16,
      bodyFadeBias: 0.20,
      elbowTuckBias: 0.14,
      fingerFollowThrough: {
        thumbSplay: -0.14,
        indexSnap: 1.02,
        middleSnap: 1.00,
        ringTrail: 0.66,
        pinkyTrail: 0.48,
      },
    },
    dribble: {
      crouchBias: 0.06,
      crossSnapMult: 1.12,
      shoulderDipBias: 0.20,
      hesiHangSec: 0.20,
      offHandSpread: 0.26,
    },
    layup: {
      takeoffFoot: 'two-foot',
      strideStretch: 1.16,
      airHangLean: 0.16,
      finishArmExtend: 0.30,
      scoopWristTwist: 0.16,
    },
    dunk: {
      takeoffFoot: 'left',
      cockBackAngle: 0.30,
      rimHangBias: 0.40,
      offArmFlare: 0.24,
      landingStomp: 0.16,
    },
    defense: {
      stanceCrouch: 0.10,
      stanceWidth: 0.15,
      activeHandHeight: 0.34,
      mirrorLeanBias: 0.28,
      closeoutLunge: 0.28,
    },
    celebration: CELEBRATION_SIGNATURES['bow-arrow'],
    frustration: FRUSTRATION_SIGNATURES['hands-on-hips'],
  }),
});

// ============================================================================
// 5 Deterministic Archetype Fallback Packs
// ============================================================================

export const ARCHETYPE_SIGNATURE_PACKS: Readonly<
  Record<StarSignatureArchetypeId, StarSignaturePack>
> = Object.freeze({
  'guard-sniper': freezePack({
    id: 'archetype:guard-sniper',
    displayName: 'Guard Sniper Archetype',
    isSuperstar: false,
    archetype: 'guard-sniper',
    shot: {
      dipSec: 0.098,
      riseSec: 0.202,
      apexHangSec: 0.068,
      setPointHeightBias: -0.10,
      stanceWidthBias: 0.06,
      footTurnYaw: -0.14,
      oneLegLiftBias: 0.06,
      bodyFadeBias: 0.08,
      elbowTuckBias: 0.10,
      fingerFollowThrough: {
        thumbSplay: -0.20,
        indexSnap: 1.14,
        middleSnap: 1.08,
        ringTrail: 0.68,
        pinkyTrail: 0.50,
      },
    },
    dribble: {
      crouchBias: 0.06,
      crossSnapMult: 1.24,
      shoulderDipBias: 0.18,
      hesiHangSec: 0.18,
      offHandSpread: 0.12,
    },
    layup: {
      takeoffFoot: 'left',
      strideStretch: 1.10,
      airHangLean: 0.20,
      finishArmExtend: 0.22,
      scoopWristTwist: 0.30,
    },
    dunk: {
      takeoffFoot: 'left',
      cockBackAngle: 0.16,
      rimHangBias: 0.16,
      offArmFlare: 0.16,
      landingStomp: 0.12,
    },
    defense: {
      stanceCrouch: 0.06,
      stanceWidth: 0.08,
      activeHandHeight: 0.16,
      mirrorLeanBias: 0.18,
      closeoutLunge: 0.18,
    },
    celebration: CELEBRATION_SIGNATURES['three-goggles'],
    frustration: FRUSTRATION_SIGNATURES['head-shake-clap'],
  }),

  'wing-slasher': freezePack({
    id: 'archetype:wing-slasher',
    displayName: 'Wing Slasher Archetype',
    isSuperstar: false,
    archetype: 'wing-slasher',
    shot: {
      dipSec: 0.122,
      riseSec: 0.218,
      apexHangSec: 0.115,
      setPointHeightBias: 0.20,
      stanceWidthBias: 0.08,
      footTurnYaw: -0.16,
      oneLegLiftBias: 0.14,
      bodyFadeBias: 0.18,
      elbowTuckBias: 0.08,
      fingerFollowThrough: {
        thumbSplay: -0.16,
        indexSnap: 1.04,
        middleSnap: 1.00,
        ringTrail: 0.64,
        pinkyTrail: 0.48,
      },
    },
    dribble: {
      crouchBias: 0.06,
      crossSnapMult: 1.20,
      shoulderDipBias: 0.22,
      hesiHangSec: 0.18,
      offHandSpread: 0.20,
    },
    layup: {
      takeoffFoot: 'left',
      strideStretch: 1.24,
      airHangLean: 0.26,
      finishArmExtend: 0.28,
      scoopWristTwist: 0.22,
    },
    dunk: {
      takeoffFoot: 'two-foot',
      cockBackAngle: 0.34,
      rimHangBias: 0.48,
      offArmFlare: 0.28,
      landingStomp: 0.26,
    },
    defense: {
      stanceCrouch: 0.06,
      stanceWidth: 0.10,
      activeHandHeight: 0.24,
      mirrorLeanBias: 0.18,
      closeoutLunge: 0.22,
    },
    celebration: CELEBRATION_SIGNATURES['flex-roar'],
    frustration: FRUSTRATION_SIGNATURES['hands-on-hips'],
  }),

  'two-way-stopper': freezePack({
    id: 'archetype:two-way-stopper',
    displayName: 'Two-Way Stopper Archetype',
    isSuperstar: false,
    archetype: 'two-way-stopper',
    shot: {
      dipSec: 0.125,
      riseSec: 0.218,
      apexHangSec: 0.105,
      setPointHeightBias: 0.18,
      stanceWidthBias: 0.10,
      footTurnYaw: -0.12,
      oneLegLiftBias: 0.10,
      bodyFadeBias: 0.14,
      elbowTuckBias: 0.12,
      fingerFollowThrough: {
        thumbSplay: -0.16,
        indexSnap: 1.02,
        middleSnap: 1.00,
        ringTrail: 0.64,
        pinkyTrail: 0.48,
      },
    },
    dribble: {
      crouchBias: 0.05,
      crossSnapMult: 1.10,
      shoulderDipBias: 0.18,
      hesiHangSec: 0.18,
      offHandSpread: 0.22,
    },
    layup: {
      takeoffFoot: 'two-foot',
      strideStretch: 1.16,
      airHangLean: 0.16,
      finishArmExtend: 0.26,
      scoopWristTwist: 0.18,
    },
    dunk: {
      takeoffFoot: 'left',
      cockBackAngle: 0.26,
      rimHangBias: 0.34,
      offArmFlare: 0.22,
      landingStomp: 0.18,
    },
    defense: {
      stanceCrouch: 0.09,
      stanceWidth: 0.14,
      activeHandHeight: 0.32,
      mirrorLeanBias: 0.26,
      closeoutLunge: 0.28,
    },
    celebration: CELEBRATION_SIGNATURES['bow-arrow'],
    frustration: FRUSTRATION_SIGNATURES['hands-on-hips'],
  }),

  'point-forward': freezePack({
    id: 'archetype:point-forward',
    displayName: 'Point Forward Archetype',
    isSuperstar: false,
    archetype: 'point-forward',
    shot: {
      dipSec: 0.135,
      riseSec: 0.222,
      apexHangSec: 0.102,
      setPointHeightBias: 0.18,
      stanceWidthBias: 0.14,
      footTurnYaw: -0.14,
      oneLegLiftBias: 0.34,
      bodyFadeBias: 0.18,
      elbowTuckBias: -0.06,
      fingerFollowThrough: {
        thumbSplay: -0.16,
        indexSnap: 0.98,
        middleSnap: 0.96,
        ringTrail: 0.64,
        pinkyTrail: 0.46,
      },
    },
    dribble: {
      crouchBias: 0.04,
      crossSnapMult: 1.08,
      shoulderDipBias: 0.22,
      hesiHangSec: 0.26,
      offHandSpread: 0.26,
    },
    layup: {
      takeoffFoot: 'left',
      strideStretch: 1.22,
      airHangLean: 0.20,
      finishArmExtend: 0.26,
      scoopWristTwist: 0.20,
    },
    dunk: {
      takeoffFoot: 'left',
      cockBackAngle: 0.28,
      rimHangBias: 0.42,
      offArmFlare: 0.26,
      landingStomp: 0.24,
    },
    defense: {
      stanceCrouch: 0.04,
      stanceWidth: 0.11,
      activeHandHeight: 0.22,
      mirrorLeanBias: 0.16,
      closeoutLunge: 0.20,
    },
    celebration: CELEBRATION_SIGNATURES['silencer'],
    frustration: FRUSTRATION_SIGNATURES['palms-up-ref'],
  }),

  'post-big': freezePack({
    id: 'archetype:post-big',
    displayName: 'Post Big Archetype',
    isSuperstar: false,
    archetype: 'post-big',
    shot: {
      dipSec: 0.150,
      riseSec: 0.238,
      apexHangSec: 0.090,
      setPointHeightBias: 0.38,
      stanceWidthBias: 0.14,
      footTurnYaw: -0.08,
      oneLegLiftBias: 0.48,
      bodyFadeBias: 0.14,
      elbowTuckBias: -0.12,
      fingerFollowThrough: {
        thumbSplay: -0.10,
        indexSnap: 0.88,
        middleSnap: 0.88,
        ringTrail: 0.60,
        pinkyTrail: 0.46,
      },
    },
    dribble: {
      crouchBias: -0.02,
      crossSnapMult: 0.86,
      shoulderDipBias: 0.10,
      hesiHangSec: 0.20,
      offHandSpread: 0.22,
    },
    layup: {
      takeoffFoot: 'two-foot',
      strideStretch: 0.96,
      airHangLean: 0.10,
      finishArmExtend: 0.24,
      scoopWristTwist: 0.20,
    },
    dunk: {
      takeoffFoot: 'two-foot',
      cockBackAngle: 0.18,
      rimHangBias: 0.46,
      offArmFlare: 0.16,
      landingStomp: 0.20,
    },
    defense: {
      stanceCrouch: 0.0,
      stanceWidth: 0.12,
      activeHandHeight: 0.30,
      mirrorLeanBias: 0.10,
      closeoutLunge: 0.16,
    },
    celebration: CELEBRATION_SIGNATURES['point-sky'],
    frustration: FRUSTRATION_SIGNATURES['towel-drop'],
  }),
});

const SUPERSTAR_PACK_IDS: readonly string[] = Object.freeze(
  Object.keys(SUPERSTAR_SIGNATURE_PACKS)
);

const ARCHETYPE_PACK_IDS: readonly StarSignatureArchetypeId[] = Object.freeze([
  'guard-sniper',
  'wing-slasher',
  'two-way-stopper',
  'point-forward',
  'post-big',
]);

export function listStarSignaturePackIds(): readonly string[] {
  return SUPERSTAR_PACK_IDS;
}

export function listArchetypeSignaturePackIds(): readonly StarSignatureArchetypeId[] {
  return ARCHETYPE_PACK_IDS;
}

function resolveArchetypeFromContext(
  position?: string,
  ratings?: StarSignatureRatingsHint
): StarSignatureArchetypeId {
  const pos = (position ?? '').toUpperCase().trim();
  if (ratings) {
    const shootScore = ratings.threePoint ?? ratings.shooting ?? ratings.midRange ?? 0;
    const defScore = ratings.defense ?? ratings.perimeterDefense ?? ratings.interiorDefense ?? 0;
    const playScore = ratings.playmaking ?? ratings.ballHandle ?? 0;
    const finishScore = ratings.dunk ?? ratings.finishing ?? 0;
    const strengthScore = ratings.strength ?? 0;

    if ((pos === 'C' || (pos === 'PF' && strengthScore >= 80)) && playScore < 84) {
      return 'post-big';
    }
    if (defScore >= 86 && defScore >= shootScore && defScore >= finishScore) {
      return 'two-way-stopper';
    }
    if ((pos === 'SF' || pos === 'PF') && playScore >= 82) {
      return 'point-forward';
    }
    if ((pos === 'PG' || pos === 'SG') && shootScore >= 82) {
      return 'guard-sniper';
    }
    if (finishScore >= 82) {
      return 'wing-slasher';
    }
    if (shootScore >= 84 && pos !== 'C') {
      return 'guard-sniper';
    }
  }

  switch (pos) {
    case 'PG':
      return 'guard-sniper';
    case 'SG':
      return 'wing-slasher';
    case 'SF':
      return 'two-way-stopper';
    case 'PF':
      return 'point-forward';
    case 'C':
      return 'post-big';
    default:
      return 'wing-slasher';
  }
}

/**
 * Resolves a player's 7-category `StarSignaturePack` (zero allocation!).
 * - Matches any of the 16 marquee superstars (handles accents, punctuation, hyphens, casing).
 * - Also accepts explicit archetype IDs (`'guard-sniper'`, `'post-big'`, etc.).
 * - Falls back deterministically to one of the 5 archetype packs using `position` & optional `ratings`.
 */
export function resolveStarSignaturePack(
  playerName?: string,
  position?: string,
  ratings?: StarSignatureRatingsHint
): StarSignaturePack {
  const key = normalizeStarKey(playerName);
  if (key) {
    const direct = SUPERSTAR_SIGNATURE_PACKS[key];
    if (direct) return direct;

    // Allow direct lookup by archetype id (normalized hyphen -> space or exact)
    if (playerName && playerName in ARCHETYPE_SIGNATURE_PACKS) {
      return ARCHETYPE_SIGNATURE_PACKS[playerName as StarSignatureArchetypeId];
    }
    const dashed = key.replace(/\s+/g, '-') as StarSignatureArchetypeId;
    if (dashed in ARCHETYPE_SIGNATURE_PACKS) {
      return ARCHETYPE_SIGNATURE_PACKS[dashed];
    }
  }

  const archetype = resolveArchetypeFromContext(position, ratings);
  return ARCHETYPE_SIGNATURE_PACKS[archetype];
}

// ============================================================================
// Zero-GC Shot Timing Resolver
// ============================================================================

const SHOT_TIMING_CACHE = new Map<string, StarShotTiming>();

/**
 * Returns exact `{ dipSec, riseSec, apexHangSec, totalShotSec }` for a player's shot pack
 * and shot action (zero-GC via cached frozen timing entries).
 */
export function resolveStarShotTiming(
  pack: StarSignaturePack,
  action: BasketballAction = 'shoot-jumper'
): StarShotTiming {
  const cacheKey = `${pack.id}|${action}`;
  const cached = SHOT_TIMING_CACHE.get(cacheKey);
  if (cached) return cached;

  const s = pack.shot;
  let dipMult = 1.0;
  let riseMult = 1.0;
  let hangMult = 1.0;

  switch (action) {
    case 'shoot-stepback':
      dipMult = 1.12;
      riseMult = 1.05;
      hangMult = 1.15;
      break;
    case 'shoot-fadeaway':
      dipMult = 1.18;
      riseMult = 1.08;
      hangMult = 1.32;
      break;
    case 'shoot-floater':
      dipMult = 0.72;
      riseMult = 0.88;
      hangMult = 0.55;
      break;
    case 'shoot-hook':
      dipMult = 1.08;
      riseMult = 1.10;
      hangMult = 0.90;
      break;
    case 'shoot-ft':
      dipMult = 1.25;
      riseMult = 1.15;
      hangMult = 0.75;
      break;
    default:
      break;
  }

  const dipSec = Number((s.dipSec * dipMult).toFixed(4));
  const riseSec = Number((s.riseSec * riseMult).toFixed(4));
  const apexHangSec = Number((s.apexHangSec * hangMult).toFixed(4));
  const totalShotSec = Number((dipSec + riseSec + apexHangSec).toFixed(4));

  const timing: StarShotTiming = Object.freeze({
    dipSec,
    riseSec,
    apexHangSec,
    totalShotSec,
  });

  if (SHOT_TIMING_CACHE.size > 512) SHOT_TIMING_CACHE.clear();
  SHOT_TIMING_CACHE.set(cacheKey, timing);
  return timing;
}

// ============================================================================
// Zero-GC In-Place Runtime Modulator (`applyStarSignaturePoseModulation`)
// ============================================================================

function clampPoseAnatomyInPlace(pose: RigPose): void {
  for (let i = 0; i < POSE_KEYS.length; i++) {
    const k = POSE_KEYS[i];
    const lim = POSE_ANATOMY_LIMITS[k];
    pose[k] = clamp(pose[k], lim[0], lim[1]);
  }
}

function writeFingers10(
  pose: RigPose,
  fingers10: Float32Array | null | undefined,
  l0: number,
  l1: number,
  l2: number,
  l3: number,
  l4: number,
  r0: number,
  r1: number,
  r2: number,
  r3: number,
  r4: number,
  blend: number
): void {
  const b = clamp(blend, 0, 1);
  const cl0 = clamp(l0, -0.45, 1.35);
  const cl1 = clamp(l1, -0.45, 1.35);
  const cl2 = clamp(l2, -0.45, 1.35);
  const cl3 = clamp(l3, -0.45, 1.35);
  const cl4 = clamp(l4, -0.45, 1.35);
  const cr0 = clamp(r0, -0.45, 1.35);
  const cr1 = clamp(r1, -0.45, 1.35);
  const cr2 = clamp(r2, -0.45, 1.35);
  const cr3 = clamp(r3, -0.45, 1.35);
  const cr4 = clamp(r4, -0.45, 1.35);

  if (fingers10 && fingers10.length >= 10) {
    fingers10[0] = clamp(lerp(Number.isFinite(fingers10[0]) ? fingers10[0] : 0, cl0, b), -0.45, 1.35);
    fingers10[1] = clamp(lerp(Number.isFinite(fingers10[1]) ? fingers10[1] : 0, cl1, b), -0.45, 1.35);
    fingers10[2] = clamp(lerp(Number.isFinite(fingers10[2]) ? fingers10[2] : 0, cl2, b), -0.45, 1.35);
    fingers10[3] = clamp(lerp(Number.isFinite(fingers10[3]) ? fingers10[3] : 0, cl3, b), -0.45, 1.35);
    fingers10[4] = clamp(lerp(Number.isFinite(fingers10[4]) ? fingers10[4] : 0, cl4, b), -0.45, 1.35);
    fingers10[5] = clamp(lerp(Number.isFinite(fingers10[5]) ? fingers10[5] : 0, cr0, b), -0.45, 1.35);
    fingers10[6] = clamp(lerp(Number.isFinite(fingers10[6]) ? fingers10[6] : 0, cr1, b), -0.45, 1.35);
    fingers10[7] = clamp(lerp(Number.isFinite(fingers10[7]) ? fingers10[7] : 0, cr2, b), -0.45, 1.35);
    fingers10[8] = clamp(lerp(Number.isFinite(fingers10[8]) ? fingers10[8] : 0, cr3, b), -0.45, 1.35);
    fingers10[9] = clamp(lerp(Number.isFinite(fingers10[9]) ? fingers10[9] : 0, cr4, b), -0.45, 1.35);
  }

  // Mirror dominant finger curl onto RigPose so LOD1 articulated rigs stay synchronized
  const lAvg = (cl1 + cl2 + cl3 + cl4) * 0.25;
  const rAvg = (cr1 + cr2 + cr3 + cr4) * 0.25;
  pose.lFingerCurl = lerp(pose.lFingerCurl, lAvg, b);
  pose.rFingerCurl = lerp(pose.rFingerCurl, rAvg, b);
}

function blendGestureKeyframes(
  pose: RigPose,
  fingers10: Float32Array | null | undefined,
  kfA: GesturePoseKeyframe,
  kfB: GesturePoseKeyframe,
  fA: FingerCurl10,
  fB: FingerCurl10,
  phase: number,
  blend: number
): void {
  const p = clamp(phase, 0, 1);
  const w = clamp(blend, 0, 1);

  pose.pelvisY = lerp(pose.pelvisY, lerp(kfA.pelvisY, kfB.pelvisY, p), w);
  pose.pelvisRoll = lerp(pose.pelvisRoll, lerp(kfA.pelvisRoll, kfB.pelvisRoll, p), w);
  pose.spinePitch = lerp(pose.spinePitch, lerp(kfA.spinePitch, kfB.spinePitch, p), w);
  pose.spineYaw = lerp(pose.spineYaw, lerp(kfA.spineYaw, kfB.spineYaw, p), w);
  pose.spineRoll = lerp(pose.spineRoll, lerp(kfA.spineRoll, kfB.spineRoll, p), w);
  pose.chestPitch = lerp(pose.chestPitch, lerp(kfA.chestPitch, kfB.chestPitch, p), w);
  pose.chestYaw = lerp(pose.chestYaw, lerp(kfA.chestYaw, kfB.chestYaw, p), w);
  pose.chestRoll = lerp(pose.chestRoll, lerp(kfA.chestRoll, kfB.chestRoll, p), w);
  pose.headPitch = lerp(pose.headPitch, lerp(kfA.headPitch, kfB.headPitch, p), w);
  pose.headYaw = lerp(pose.headYaw, lerp(kfA.headYaw, kfB.headYaw, p), w);
  pose.lClavicleZ = lerp(pose.lClavicleZ, lerp(kfA.lClavicleZ, kfB.lClavicleZ, p), w);
  pose.rClavicleZ = lerp(pose.rClavicleZ, lerp(kfA.rClavicleZ, kfB.rClavicleZ, p), w);
  pose.lShoulderX = lerp(pose.lShoulderX, lerp(kfA.lShoulderX, kfB.lShoulderX, p), w);
  pose.lShoulderY = lerp(pose.lShoulderY, lerp(kfA.lShoulderY, kfB.lShoulderY, p), w);
  pose.lShoulderZ = lerp(pose.lShoulderZ, lerp(kfA.lShoulderZ, kfB.lShoulderZ, p), w);
  pose.lElbowX = lerp(pose.lElbowX, lerp(kfA.lElbowX, kfB.lElbowX, p), w);
  pose.lForearmY = lerp(pose.lForearmY, lerp(kfA.lForearmY, kfB.lForearmY, p), w);
  pose.lWristX = lerp(pose.lWristX, lerp(kfA.lWristX, kfB.lWristX, p), w);
  pose.lWristZ = lerp(pose.lWristZ, lerp(kfA.lWristZ, kfB.lWristZ, p), w);
  pose.rShoulderX = lerp(pose.rShoulderX, lerp(kfA.rShoulderX, kfB.rShoulderX, p), w);
  pose.rShoulderY = lerp(pose.rShoulderY, lerp(kfA.rShoulderY, kfB.rShoulderY, p), w);
  pose.rShoulderZ = lerp(pose.rShoulderZ, lerp(kfA.rShoulderZ, kfB.rShoulderZ, p), w);
  pose.rElbowX = lerp(pose.rElbowX, lerp(kfA.rElbowX, kfB.rElbowX, p), w);
  pose.rForearmY = lerp(pose.rForearmY, lerp(kfA.rForearmY, kfB.rForearmY, p), w);
  pose.rWristX = lerp(pose.rWristX, lerp(kfA.rWristX, kfB.rWristX, p), w);
  pose.rWristZ = lerp(pose.rWristZ, lerp(kfA.rWristZ, kfB.rWristZ, p), w);
  pose.lHipX = lerp(pose.lHipX, lerp(kfA.lHipX, kfB.lHipX, p), w);
  pose.lHipZ = lerp(pose.lHipZ, lerp(kfA.lHipZ, kfB.lHipZ, p), w);
  pose.lKneeX = lerp(pose.lKneeX, lerp(kfA.lKneeX, kfB.lKneeX, p), w);
  pose.rHipX = lerp(pose.rHipX, lerp(kfA.rHipX, kfB.rHipX, p), w);
  pose.rHipZ = lerp(pose.rHipZ, lerp(kfA.rHipZ, kfB.rHipZ, p), w);
  pose.rKneeX = lerp(pose.rKneeX, lerp(kfA.rKneeX, kfB.rKneeX, p), w);

  writeFingers10(
    pose,
    fingers10,
    lerp(fA[0], fB[0], p),
    lerp(fA[1], fB[1], p),
    lerp(fA[2], fB[2], p),
    lerp(fA[3], fB[3], p),
    lerp(fA[4], fB[4], p),
    lerp(fA[5], fB[5], p),
    lerp(fA[6], fB[6], p),
    lerp(fA[7], fB[7], p),
    lerp(fA[8], fB[8], p),
    lerp(fA[9], fB[9], p),
    w
  );
}

/**
 * Applies 7-category superstar signature modulation in-place on `pose` and optional `fingers10`.
 * - Strictly ZERO heap allocations.
 * - Guarantees 0 NaN and 0 `POSE_ANATOMY_LIMITS` violations on exit.
 */
export function applyStarSignaturePoseModulation(
  pose: RigPose,
  fingers10: Float32Array | null | undefined,
  ctx: StarPoseModulationContext
): void {
  const w = clamp(ctx.weight ?? 1.0, 0, 1);
  if (w <= 1e-4) {
    clampPoseAnatomyInPlace(pose);
    return;
  }

  const pack = ctx.pack;
  const action = ctx.action;
  const t = clamp(ctx.progress, 0, 1);
  const timeSec = Number.isFinite(ctx.timeSec) ? (ctx.timeSec as number) : t * 1.2;

  switch (action) {
    // ------------------------------------------------------------------------
    // Category 1: Shooting (`shoot-*`)
    // ------------------------------------------------------------------------
    case 'shoot-jumper':
    case 'shoot-stepback':
    case 'shoot-fadeaway':
    case 'shoot-floater':
    case 'shoot-hook':
    case 'shoot-ft': {
      const shot = pack.shot;
      const timing = resolveStarShotTiming(pack, action);
      const isFt = action === 'shoot-ft';
      // Map physical (dip + rise + apexHang) onto the active 0..0.78 shot window (leaving 0.78..1.00 for follow-through hold & landing).
      // Fast 1-motion shooters (short totalShotSec & minimal apexHangSec, e.g. Curry ~0.33s) release earlier in the clip;
      // 2-motion high-apex shooters (e.g. Kobe/MJ ~0.50s) hold cocked through the hang before snapping release!
      const speedNorm = clamp((timing.totalShotSec - 0.30) / 0.24, 0, 1); // 0 = ultra-fast 1-motion, 1 = deliberate 2-motion
      const activeWindow = 0.62 + speedNorm * 0.18; // Curry ~0.64, KD ~0.71, Jokic/Kobe ~0.77
      const dipEnd = (timing.dipSec / timing.totalShotSec) * activeWindow;
      const riseEnd = ((timing.dipSec + timing.riseSec) / timing.totalShotSec) * activeWindow;
      const hangFrac = timing.apexHangSec / timing.totalShotSec;
      const releaseStart = Math.max(dipEnd + 0.05, riseEnd - (0.12 - hangFrac * 0.22));
      const releaseEnd = Math.min(0.86, releaseStart + 0.16 + hangFrac * 0.18);

      const dipW = (1 - smoothstep01(dipEnd * 0.45, dipEnd * 1.35, t)) * w;
      const liftW = smoothstep01(dipEnd * 0.4, riseEnd, t) * w;
      const airW =
        !isFt && t > dipEnd * 0.65 && t < 0.90
          ? Math.sin(((t - dipEnd * 0.65) / (0.90 - dipEnd * 0.65)) * Math.PI) * w
          : 0;
      const releaseW = smoothstep01(releaseStart, Math.max(releaseStart + 0.08, releaseEnd), t) * w;

      // Footwork & stance base
      pose.lHipZ -= shot.stanceWidthBias * (0.65 * dipW + 0.35 * w);
      pose.rHipZ += shot.stanceWidthBias * (0.65 * dipW + 0.35 * w);
      pose.pelvisYaw += shot.footTurnYaw * (0.40 * w + 0.60 * liftW);
      pose.lHipY += shot.footTurnYaw * 0.42 * (0.40 * w + 0.60 * dipW);
      pose.rHipY += shot.footTurnYaw * 0.42 * (0.40 * w + 0.60 * dipW);
      pose.lToeX += 0.16 * liftW * (1 - releaseW * 0.45);
      pose.rToeX += 0.16 * liftW * (1 - releaseW * 0.45);

      // One-leg flamingo / Dirk / Jokic lift
      if (!isFt && shot.oneLegLiftBias > 0.12 && airW > 0) {
        const legFactor = shot.oneLegLiftBias * airW;
        pose.rHipX -= 0.64 * legFactor;
        pose.rKneeX += 0.82 * legFactor;
        pose.lHipX += 0.20 * legFactor;
      }

      // Torso fade & eye lock compensation
      if (!isFt && airW > 0) {
        const fade = shot.bodyFadeBias * airW;
        pose.pelvisPitch -= 0.42 * fade;
        pose.spinePitch -= 0.82 * fade;
        pose.chestPitch -= 0.38 * fade;
        pose.headPitch += 0.38 * fade;
      }

      // Set-point height, elbow tuck, forearm & gooseneck wrist flick
      const setLift = 0.58 * liftW + 0.42 * releaseW;
      pose.rShoulderX -= shot.setPointHeightBias * setLift;
      pose.rClavicleZ += shot.setPointHeightBias * 0.24 * liftW;
      pose.lShoulderX -= shot.setPointHeightBias * 0.38 * liftW * (1 - releaseW * 0.55);
      pose.rShoulderZ -= shot.elbowTuckBias * (0.52 * w + 0.48 * liftW);
      pose.rElbowX += (shot.setPointHeightBias * 0.36 - shot.elbowTuckBias * 0.24) * liftW * (1 - releaseW * 0.50);
      pose.rForearmY += shot.elbowTuckBias * 0.28 * liftW;
      pose.rWristX += (shot.fingerFollowThrough.indexSnap * 0.42 - 0.18) * releaseW;

      // 10-finger shooting pocket -> 5-finger gooseneck snap
      const ff = shot.fingerFollowThrough;
      const guideOpen = releaseW / Math.max(0.001, w);
      const relFrac = releaseW / Math.max(0.001, w);
      writeFingers10(
        pose,
        fingers10,
        lerp(0.18, -0.16, guideOpen),
        lerp(0.26, -0.18, guideOpen),
        lerp(0.28, -0.20, guideOpen),
        lerp(0.26, -0.16, guideOpen),
        lerp(0.22, -0.12, guideOpen),
        lerp(-0.26 + ff.thumbSplay * 0.25, ff.thumbSplay, relFrac),
        lerp(-0.22, ff.indexSnap, relFrac),
        lerp(-0.24, ff.middleSnap, relFrac),
        lerp(-0.18, ff.ringTrail, relFrac),
        lerp(-0.14, ff.pinkyTrail, relFrac),
        w
      );
      break;
    }

    // ------------------------------------------------------------------------
    // Category 2: Dribbling (`dribble-*`)
    // ------------------------------------------------------------------------
    case 'dribble-run':
    case 'dribble-sizeup':
    case 'dribble-crossover':
    case 'dribble-between-legs':
    case 'dribble-behind-back':
    case 'dribble-hesi':
    case 'dribble-spin':
    case 'dribble-stepback-escape':
    case 'dribble-in-and-out': {
      const dr = pack.dribble;
      const phase = Number.isFinite(ctx.dribblePhase) ? (ctx.dribblePhase as number) : t * Math.PI * 2;
      // 与 proceduralAnimEngine.ts 严格同频同相（cos(phase * 0.5)），杜绝 sin(phase) 2倍频拍频扭动抽搐！
      const sway = Math.cos(phase * 0.5);
      const pound = Math.max(0, Math.cos(phase));
      const snapDelta = dr.crossSnapMult - 1.0;
      const hesiFactor = clamp(dr.hesiHangSec / 0.30, 0, 1);
      const isAlternatingLateral =
        action === 'dribble-crossover' ||
        action === 'dribble-sizeup' ||
        action === 'dribble-between-legs' ||
        action === 'dribble-behind-back';
      const latSwayScale = action === 'dribble-spin' ? 0 : isAlternatingLateral ? 1.0 : 0.35;

      // Crouch & knee flexion bias
      pose.pelvisY -= dr.crouchBias * w;
      pose.lKneeX += dr.crouchBias * 2.1 * w;
      pose.rKneeX += dr.crouchBias * 2.1 * w;
      pose.lHipX -= dr.crouchBias * 1.3 * w;
      pose.rHipX -= dr.crouchBias * 1.3 * w;

      // Crossover snap & shoulder dip（平滑低频耦合，按动作类型分级抑制直线/转身侧摆）
      pose.pelvisX += sway * snapDelta * 0.055 * latSwayScale * w;
      pose.chestYaw += sway * snapDelta * 0.24 * latSwayScale * w;
      pose.spineRoll -= sway * dr.shoulderDipBias * 0.62 * latSwayScale * w;
      pose.chestRoll -= sway * dr.shoulderDipBias * 0.72 * latSwayScale * w;
      pose.rClavicleZ -= dr.shoulderDipBias * 0.40 * pound * w;
      pose.rShoulderZ += snapDelta * 0.24 * w;
      pose.rWristX += snapDelta * 0.22 * pound * w;

      // Hesitation hang lift (sells shot fake when ball rises into pocket)
      const hesiBoost = action === 'dribble-hesi' || action === 'dribble-sizeup' ? 1.25 : 0.65;
      const pocketUp = (1 - pound) * hesiFactor * hesiBoost * w;
      pose.spinePitch -= 0.16 * pocketUp;
      pose.headPitch -= 0.14 * pocketUp;
      pose.rShoulderX -= 0.24 * pocketUp;

      // Off-hand shield spread
      pose.lShoulderZ -= dr.offHandSpread * w;
      pose.lElbowX -= dr.offHandSpread * 0.35 * w;

      // 10-finger dribble palm push vs pocket cup + off-hand protective ward
      const guardFlat = -0.14 - dr.offHandSpread * 0.35;
      writeFingers10(
        pose,
        fingers10,
        guardFlat,
        guardFlat + 0.04,
        guardFlat + 0.04,
        guardFlat + 0.08,
        guardFlat + 0.10,
        lerp(0.18, -0.24, pound),
        lerp(0.28, -0.22, pound),
        lerp(0.30, -0.24, pound),
        lerp(0.28, -0.18, pound),
        lerp(0.24, -0.14, pound),
        w
      );
      break;
    }

    // ------------------------------------------------------------------------
    // Category 3: Layups (`layup-*`, `rim-contact-finish`)
    // ------------------------------------------------------------------------
    case 'layup-scoop':
    case 'layup-eurostep':
    case 'layup-reverse':
    case 'rim-contact-finish': {
      const lu = pack.layup;
      const gatherW = (1 - smoothstep01(0.18, 0.42, t)) * w;
      const airW = (t > 0.16 && t < 0.88 ? Math.sin(((t - 0.16) / 0.72) * Math.PI) : 0) * w;
      const finishW = smoothstep01(0.46, 0.82, t) * w;
      const stretchDelta = lu.strideStretch - 1.0;

      // Takeoff foot biomechanics
      if (lu.takeoffFoot === 'left') {
        pose.rHipX -= 0.24 * airW;
        pose.rKneeX += 0.30 * airW;
        pose.lToeX += 0.20 * gatherW;
      } else if (lu.takeoffFoot === 'right') {
        pose.lHipX -= 0.24 * airW;
        pose.lKneeX += 0.30 * airW;
        pose.rToeX += 0.20 * gatherW;
      } else {
        pose.lHipX -= 0.16 * gatherW;
        pose.rHipX -= 0.16 * gatherW;
        pose.lKneeX += 0.26 * gatherW;
        pose.rKneeX += 0.26 * gatherW;
      }

      // Eurostep / stride stretch
      pose.pelvisX += stretchDelta * 0.12 * Math.sin(t * Math.PI * 2) * w;
      const posStretch = Math.max(0, stretchDelta);
      pose.lHipZ -= posStretch * 0.30 * gatherW;
      pose.rHipZ += posStretch * 0.30 * gatherW;

      // Air hang lean, rim extension & scoop wrist twist
      pose.spineRoll += lu.airHangLean * 0.72 * airW;
      pose.spinePitch -= lu.airHangLean * 0.46 * airW;
      pose.rShoulderX -= lu.finishArmExtend * airW;
      pose.rClavicleZ += lu.finishArmExtend * 0.34 * airW;
      pose.rElbowX += lu.finishArmExtend * 0.32 * airW;
      pose.rForearmY += lu.scoopWristTwist * airW;
      pose.rWristX += lu.scoopWristTwist * 0.48 * finishW;

      // 10-finger soft fingertip English roll
      const fRoll = finishW / Math.max(0.001, w);
      const rollCurl = 0.48 + lu.scoopWristTwist * 0.75;
      writeFingers10(
        pose,
        fingers10,
        -0.14,
        -0.12,
        -0.12,
        -0.08,
        -0.06,
        lerp(-0.22, 0.16, fRoll),
        lerp(-0.28, rollCurl, fRoll),
        lerp(-0.30, rollCurl * 0.96, fRoll),
        lerp(-0.24, rollCurl * 0.76, fRoll),
        lerp(-0.18, rollCurl * 0.62, fRoll),
        w
      );
      break;
    }

    // ------------------------------------------------------------------------
    // Category 4: Dunks (`dunk-*`)
    // ------------------------------------------------------------------------
    case 'dunk-tomahawk':
    case 'dunk-twohand':
    case 'dunk-windmill': {
      const dk = pack.dunk;
      const loadAirW = (t > 0.16 && t < 0.68 ? Math.sin(((t - 0.16) / 0.52) * Math.PI) : 0) * w;
      const rimW = smoothstep01(0.60, 0.76, t) * (1 - smoothstep01(0.84, 0.96, t)) * w;
      const landW = smoothstep01(0.82, 0.95, t) * w;

      // Takeoff foot profile
      if (dk.takeoffFoot === 'left') {
        pose.lHipX -= 0.18 * loadAirW;
        pose.rHipX += 0.16 * loadAirW;
        pose.rKneeX += 0.24 * loadAirW;
      } else if (dk.takeoffFoot === 'right') {
        pose.rHipX -= 0.18 * loadAirW;
        pose.lHipX += 0.16 * loadAirW;
        pose.lKneeX += 0.24 * loadAirW;
      } else {
        pose.lKneeX += 0.28 * loadAirW;
        pose.rKneeX += 0.28 * loadAirW;
      }

      // Cock-back angle & off-arm flare
      pose.rShoulderX -= dk.cockBackAngle * 0.65 * loadAirW;
      pose.spinePitch -= dk.cockBackAngle * 0.55 * loadAirW;
      pose.chestYaw -= dk.cockBackAngle * 0.45 * loadAirW;
      pose.lShoulderZ -= dk.offArmFlare * 0.75 * loadAirW;
      pose.lShoulderX -= dk.offArmFlare * 0.35 * loadAirW;

      // Rim hang pull-up & leg tuck
      pose.rShoulderX -= dk.rimHangBias * 0.34 * rimW;
      pose.lHipX -= dk.rimHangBias * 0.42 * rimW;
      pose.rHipX -= dk.rimHangBias * 0.42 * rimW;
      pose.lKneeX += dk.rimHangBias * 0.48 * rimW;
      pose.rKneeX += dk.rimHangBias * 0.48 * rimW;

      // Landing stomp + chest puff
      pose.pelvisY -= dk.landingStomp * 0.26 * landW;
      pose.lKneeX += dk.landingStomp * 0.68 * landW;
      pose.rKneeX += dk.landingStomp * 0.68 * landW;
      pose.spinePitch -= dk.landingStomp * 0.28 * landW;

      // 10-finger palming ball -> fierce rim-clamp grip
      const rimClamp = rimW / Math.max(0.001, w);
      const isTwoHand = action === 'dunk-twohand';
      const lCurl = isTwoHand ? lerp(0.72, 1.12, rimClamp) : lerp(0.14, 0.56, rimClamp);
      const rCurl = lerp(0.76, 1.16, rimClamp);
      writeFingers10(
        pose,
        fingers10,
        lCurl * 0.86,
        lCurl,
        lCurl * 1.02,
        lCurl * 1.04,
        lCurl * 1.04,
        rCurl * 0.86,
        rCurl,
        rCurl * 1.02,
        rCurl * 1.04,
        rCurl * 1.04,
        w
      );
      break;
    }

    // ------------------------------------------------------------------------
    // Category 5: Defense (`defense-slide`, `block-*`, `post-defend`, `rebound-boxout`)
    // ------------------------------------------------------------------------
    case 'defense-slide':
    case 'block-load':
    case 'block-swat':
    case 'block-land':
    case 'post-defend':
    case 'rebound-boxout': {
      const def = pack.defense;
      const mirrorWave = Math.sin(timeSec * 4.2);

      pose.pelvisY -= def.stanceCrouch * w;
      pose.lKneeX += def.stanceCrouch * 2.4 * w;
      pose.rKneeX += def.stanceCrouch * 2.4 * w;
      pose.lHipZ -= def.stanceWidth * w;
      pose.rHipZ += def.stanceWidth * w;

      pose.rShoulderX -= def.activeHandHeight * w;
      pose.lShoulderX -= def.activeHandHeight * 0.45 * w;
      pose.rClavicleZ += def.activeHandHeight * 0.28 * w;
      pose.spinePitch += def.closeoutLunge * 0.34 * w;
      pose.chestRoll += mirrorWave * def.mirrorLeanBias * 0.55 * w;
      pose.chestYaw += mirrorWave * def.mirrorLeanBias * 0.68 * w;

      // Active wide-splayed deflection hands ("The Klaw" / long wingspan contest)
      const splay = -0.18 - def.activeHandHeight * 0.36;
      writeFingers10(
        pose,
        fingers10,
        splay,
        splay - 0.04,
        splay - 0.06,
        splay - 0.02,
        splay,
        splay,
        splay - 0.04,
        splay - 0.06,
        splay - 0.02,
        splay,
        w
      );
      break;
    }

    // ------------------------------------------------------------------------
    // Category 6: Celebration (`celebrate`)
    // ------------------------------------------------------------------------
    case 'celebrate': {
      const celeb = ctx.celebrationOverride
        ? CELEBRATION_SIGNATURES[ctx.celebrationOverride]
        : pack.celebration;
      const osc = 0.5 - 0.5 * Math.cos(timeSec * celeb.cadenceHz * Math.PI * 2);
      const env = smoothstep01(0.0, 0.18, t) * (1 - smoothstep01(0.88, 1.0, t) * 0.25);
      const phase = clamp(0.25 + 0.75 * osc, 0, 1);

      blendGestureKeyframes(
        pose,
        fingers10,
        celeb.poseKeyframes[0],
        celeb.poseKeyframes[1],
        celeb.fingers10Keyframes[0],
        celeb.fingers10Keyframes[1],
        phase,
        w * Math.max(0.65, env)
      );
      break;
    }

    // ------------------------------------------------------------------------
    // Category 7: Frustration / Foul (`foul-call`, `stumble`)
    // ------------------------------------------------------------------------
    case 'foul-call':
    case 'stumble': {
      const frust = ctx.frustrationOverride
        ? FRUSTRATION_SIGNATURES[ctx.frustrationOverride]
        : pack.frustration;
      const osc = 0.5 - 0.5 * Math.cos(timeSec * 3.2 * Math.PI);
      const phase = clamp(0.2 + 0.8 * Math.max(t, osc * 0.85), 0, 1);
      const actionBlend = action === 'stumble' ? 0.45 : 1.0;

      blendGestureKeyframes(
        pose,
        fingers10,
        frust.poseKeyframes[0],
        frust.poseKeyframes[1],
        frust.fingers10Keyframes[0],
        frust.fingers10Keyframes[1],
        phase,
        w * frust.intensity * actionBlend
      );
      break;
    }

    default: {
      // Subtle off-ball posture & natural finger sync for non-signature actions
      if (fingers10 && fingers10.length >= 10) {
        const lc = pose.lFingerCurl;
        const rc = pose.rFingerCurl;
        writeFingers10(
          pose,
          fingers10,
          lc * 0.72,
          lc * 0.94,
          lc,
          lc * 1.04,
          lc * 1.08,
          rc * 0.72,
          rc * 0.94,
          rc,
          rc * 1.04,
          rc * 1.08,
          w
        );
      }
      break;
    }
  }

  clampPoseAnatomyInPlace(pose);
}

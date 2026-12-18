/**
 * Single Source of Truth — Real NBA 1.98m 8.1-Head Anthropometric Skeleton Specification
 *
 * Shared across:
 *  - `ArticulatedRig` (`src/features/simcast/proceduralAnimEngine.ts`)
 *  - `HeroSkinnedRig` (`src/features/simcast/heroSkinnedRig.ts`)
 *  - `hero-athlete.glb` (`scripts/build_hero_skinned_glb.mjs`, 43 bones)
 *  - `court-athlete-lod1.glb` (`scripts/build_lod1_skinned_glb.mjs`, 23 bones)
 *  - Head accessory alignment (`SimCastCourt3D.tsx` / `StudioViewport.tsx`)
 *
 * Coordinate convention: Y-up, facing +Z, Left = -X, Right = +X, Ground / Outsole = y 0.000m.
 * Total bare height = 1.969m (+ hair ≈ 1.98m exact), head height = 0.244m -> 8.11 heads tall.
 */

export const NBA_GROUND_Y = 0.0;
export const NBA_TOTAL_HEIGHT_M = 1.98;

// Lower body (Ground 0.000 -> Toe 0.025 -> Ankle 0.095 -> Knee 0.535 -> Hip 0.990 -> Pelvis 1.035)
export const NBA_PELVIS_Y = 1.035;
export const NBA_HIP_X = 0.098;
export const NBA_HIP_DY = -0.045;
export const NBA_THIGH_LEN = 0.455;
export const NBA_CALF_LEN = 0.440;
export const NBA_ANKLE_DY = -NBA_CALF_LEN;
export const NBA_TOE_DY = -0.070;
export const NBA_TOE_DZ = 0.078;

/** Vertical offset from Toe bone (y=0.025m) down to shoe outsole ground contact (y=0.000m). */
export const NBA_TOE_GROUND_OFFSET = 0.025;
/** Vertical offset from Ankle bone (y=0.095m) down to shoe outsole ground contact (y=0.000m). */
export const NBA_ANKLE_GROUND_OFFSET = 0.095;

// Spine / Torso / Head (Pelvis 1.035 -> Spine 1.125 -> Chest 1.355 -> Neck 1.615 -> Head 1.715)
export const NBA_SPINE_DY = 0.090;
export const NBA_CHEST_DY = 0.230;
export const NBA_NECK_DY = 0.260;
export const NBA_HEAD_DY = 0.100;

// Shoulders / Arms (Chest 1.355 -> Clavicle 1.545 -> Shoulder 1.555 -> Elbow 1.243 -> Forearm 1.108 -> Wrist 0.973)
export const NBA_CLAVICLE_X = 0.042;
export const NBA_CLAVICLE_DY = 0.190;
export const NBA_SHOULDER_DX = 0.150;
export const NBA_SHOULDER_DY = 0.010;
export const NBA_UPPER_ARM_LEN = 0.312;
export const NBA_FOREARM_MID_DY = -0.135;
export const NBA_WRIST_FROM_FOREARM_DY = -0.135;
export const NBA_FORE_ARM_LEN = 0.270;

/** Palm contact socket offset relative to Wrist bone (shared by ArticulatedRig & HeroSkinnedRig). */
export const NBA_PALM_SOCKET_OFFSET = {
  x: 0,
  y: -0.068,
  z: 0.022,
} as const;

/**
 * Anatomical Head Ellipsoid relative to `Head` bone (`y = 1.715m`):
 * - World center Y = 1.715 + 0.132 = 1.847m
 * - Chin Y = 1.725m, Crown Y = 1.969m (+ hair ≈ 1.98m)
 * - Head height = 2 * 0.122 = 0.244m (8.11 heads tall)
 */
export const NBA_HEAD_ELLIPSOID = {
  centerY: 0.132,
  rx: 0.088,
  ry: 0.122,
  rz: 0.102,
} as const;

/** Derived world rest-pose coordinates (neutral stance, scale = 1.0) for verification & geometry alignment. */
export const NBA_WORLD_PIVOTS = {
  Pelvis: [0, 1.035, 0],
  Spine: [0, 1.125, 0],
  Chest: [0, 1.355, 0],
  Neck: [0, 1.615, 0],
  Head: [0, 1.715, 0],
  HeadCenter: [0, 1.847, 0],
  HeadCrown: [0, 1.969, 0],
  L_Clavicle: [-0.042, 1.545, 0],
  R_Clavicle: [0.042, 1.545, 0],
  L_Shoulder: [-0.192, 1.555, 0],
  R_Shoulder: [0.192, 1.555, 0],
  L_Elbow: [-0.192, 1.243, 0],
  R_Elbow: [0.192, 1.243, 0],
  L_Forearm: [-0.192, 1.108, 0],
  R_Forearm: [0.192, 1.108, 0],
  L_Wrist: [-0.192, 0.973, 0],
  R_Wrist: [0.192, 0.973, 0],
  L_Hip: [-0.098, 0.990, 0],
  R_Hip: [0.098, 0.990, 0],
  L_Knee: [-0.098, 0.535, 0],
  R_Knee: [0.098, 0.535, 0],
  L_Ankle: [-0.098, 0.095, 0],
  R_Ankle: [0.098, 0.095, 0],
  L_Toe: [-0.098, 0.025, 0.078],
  R_Toe: [0.098, 0.025, 0.078],
} as const;

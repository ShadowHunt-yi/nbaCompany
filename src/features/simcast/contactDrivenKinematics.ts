import { CONTACT_BIT } from './mocapClipRuntime';
import {
  POSE_ANATOMY_LIMITS,
  POSE_KEYS,
  type BasketballAction,
  type RigPose,
} from './rigPoseTypes';

/**
 * M3a: Contact-Driven Kinematics & Secondary Organic Motion (Zero-GC Hot-Loop Module)
 *
 * Pure TypeScript / zero-Three.js biomechanical post-layer designed to run after
 * procedural/mocap pose evaluation without ever mutating 24Hz authoritative world `(x, y, z)`:
 * 1. Per-entity persistent contact & bio state (`EntityContactBioState`)
 * 2. Critically-damped landing compression & rebound + 3-phase foot roll + lateral ankle bite
 * 3. Pre-allocated world-space anatomical collision proxy solver (pelvis / chest / L&R shoulders)
 *    with mass-weighted recoil impulses & upper-body recoil projection
 * 4. Stamina-modulated chest/clavicle breathing, horizontal-acceleration COM inertial trunk lag,
 *    and velocity-smoothed ball/rim gaze tracking with strict `POSE_ANATOMY_LIMITS` clamping.
 *
 * Coordinate & Rig Sign Conventions (verified against `proceduralAnimEngine.ts` & `SimCastCourt3D.tsx`):
 * - Local `+Z` = Forward (`[sin(facingYaw), cos(facingYaw)]`), `+X` = Right (`[cos(facingYaw), -sin(facingYaw)]`), `+Y` = Up.
 * - `pelvisY < 0` = crouch/drop; `lKneeX/rKneeX >= 0` = flexion; `lAnkleX/rAnkleX < 0` = dorsiflex, `> 0` = plantarflex.
 * - `lToeX/rToeX > 0` = forefoot push-off roll; `pelvisRoll/spineRoll < 0` = lean toward `+X` (right).
 * - `lClavicleZ < 0` = left shrug up, `> 0` = left dip down; `rClavicleZ > 0` = right shrug up, `< 0` = right dip down.
 * - `lShoulderZ < 0` = left arm abduct outward (`-X`); `rShoulderZ > 0` = right arm abduct outward (`+X`).
 * - `neckYaw/headYaw/chestYaw > 0` = turn right (`+X`); `headPitch < 0` = look up (`+Y`).
 */

const TWO_PI = Math.PI * 2;
const LN2 = 0.6931471805599453;

/** Maximum on-court players handled by the pre-allocated collision proxy scratch buffers. */
export const MAX_COLLISION_PLAYERS = 16;

/** Base anatomical proxy radii (meters) before `torsoWidth` & `heightScale` scaling. */
export const COLLISION_PROXY_RADII = {
  PELVIS: 0.22,
  CHEST: 0.24,
  SHOULDER: 0.14,
} as const;

export interface EntityContactBioState {
  // Foot contact & airborne tracking
  prevLeftFootContact: boolean;
  prevRightFootContact: boolean;
  wasAirborne: boolean;
  prevWorldY: number;
  prevVerticalVel: number;
  initialized: boolean;

  // Critically-damped landing compression & rebound spring
  landingCompression: number;
  landingVel: number;

  // Previous local horizontal velocity & smoothed acceleration / COM inertial lag
  prevVx: number;
  prevVz: number;
  smoothLocalAx: number;
  smoothLocalAz: number;
  inertialPitch: number;
  inertialPitchVel: number;
  inertialRoll: number;
  inertialRollVel: number;

  // Smoothed lateral cut ankle bite & counter-lean
  smoothAnkleBiteL: number;
  smoothAnkleBiteR: number;
  smoothLateralLean: number;

  // Stamina-aware breathing phase & envelope
  breathPhase: number;
  breathEnvelope: number;

  // Smoothed ball / rim tracking gaze
  gazeYaw: number;
  gazeYawVel: number;
  gazePitch: number;
  gazePitchVel: number;

  // Body-to-body collision recoil channels (written by solveCourtCollisionProxies, decayed by applyCollisionRecoilToPose)
  impactPitch: number;
  impactRoll: number;
  impactYaw: number;
  impactCrouch: number;
  impactArmWardL: number;
  impactArmWardR: number;
  impactShoulderDipL: number;
  impactShoulderDipR: number;

  // Critically-damped spring velocities for recoil channels
  impactPitchVel: number;
  impactRollVel: number;
  impactYawVel: number;
  impactCrouchVel: number;
  impactArmWardLVel: number;
  impactArmWardRVel: number;
  impactShoulderDipLVel: number;
  impactShoulderDipRVel: number;

  // Diagnostic telemetry: max proxy penetration depth on last solve (m)
  lastCollisionDepth: number;
}

export interface FootRollAndLandingParams {
  dt: number;
  worldY: number;
  verticalVel: number;
  localVx: number;
  localVz: number;
  contactMask: number;
  gaitPhase: number;
  isAirborne: boolean;
  isCutting: boolean;
}

export interface CollisionPlayerSample {
  /** Authoritative world X (m) — NEVER mutated */
  readonly x: number;
  /** Authoritative world elevation Y (m, 0 = hardwood floor) — NEVER mutated */
  readonly y: number;
  /** Authoritative world Z (m) — NEVER mutated */
  readonly z: number;
  /** Player facing yaw (rad): fwd = [sin(yaw), cos(yaw)], right = [cos(yaw), -sin(yaw)] */
  readonly facingYaw: number;
  /** Team identifier for opposing-vs-teammate contact weighting */
  readonly teamSide: 'home' | 'away';
  /** Height scale (~0.84..1.24) */
  readonly heightScale: number;
  /** Torso/shoulder width scale (~0.82..1.28) */
  readonly torsoWidth: number;
  /** Player body mass in kg (default 100) */
  readonly weightKg?: number;
  /** Optional strength rating (0..99 or 0..1; blended into effective resistance mass) */
  readonly strengthRating?: number;
  /** Optional active basketball action for screen/post/boxout contact bracing */
  readonly action?: BasketballAction;
  /** Target bio state receiving recoil impulses */
  readonly bioState: EntityContactBioState;
}

export interface SecondaryBioMotionParams {
  dt: number;
  /** Player stamina in [0, 1] (1 = fresh, 0 = exhausted) */
  stamina: number;
  /** Current horizontal speed (m/s) */
  speed: number;
  /** Local horizontal acceleration X (+right / -left, m/s²). Optional if using prevVx/prevVz state. */
  localAx?: number;
  /** Local horizontal acceleration Z (+forward / -backward, m/s²). Optional if using prevVx/prevVz state. */
  localAz?: number;
  /** Whether the player is airborne */
  isAirborne?: boolean;
  /** Optional active action (idle / shoot-ft emphasizes visible breathing) */
  action?: BasketballAction;
}

export interface BallTrackingGazeParams {
  dt: number;
  playerX: number;
  playerY: number;
  playerZ: number;
  facingYaw: number;
  heightScale?: number;
  ballX: number;
  ballY: number;
  ballZ: number;
  rimX?: number;
  rimY?: number;
  rimZ?: number;
  /** Explicitly steer gaze to target rim (auto-enabled on shot actions when rim coords are supplied) */
  trackRim?: boolean;
  action?: BasketballAction;
  /** Blend weight 0..1 (default 1.0) */
  weight?: number;
}

// ============================================================================
// Pure Zero-GC Math Helpers
// ============================================================================

function clamp(v: number, lo: number, hi: number): number {
  if (!Number.isFinite(v)) return lo <= 0 && hi >= 0 ? 0 : lo;
  return v < lo ? lo : v > hi ? hi : v;
}

function safeFinite(v: number, fallback = 0): number {
  return Number.isFinite(v) ? v : fallback;
}

function safeDt(dt: number): number {
  if (!Number.isFinite(dt) || dt <= 0) return 0;
  return dt > 0.05 ? 0.05 : dt;
}

function smoothstep01(edge0: number, edge1: number, x: number): number {
  const span = edge1 - edge0;
  if (span <= 1e-6) return x >= edge1 ? 1 : 0;
  const u = clamp((x - edge0) / span, 0, 1);
  return u * u * (3 - 2 * u);
}

function wrapAnglePi(rad: number): number {
  if (!Number.isFinite(rad)) return 0;
  let a = (rad + Math.PI) % TWO_PI;
  if (a < 0) a += TWO_PI;
  return a - Math.PI;
}

function clampChannel(pose: RigPose, key: keyof RigPose): void {
  const limits = POSE_ANATOMY_LIMITS[key];
  pose[key] = clamp(pose[key], limits[0], limits[1]);
}

/**
 * Clamps all 46 RigPose channels to `POSE_ANATOMY_LIMITS`, neutralizing any NaN/Infinity.
 */
export function clampRigPoseToAnatomyLimits(pose: RigPose): void {
  for (let i = 0; i < POSE_KEYS.length; i++) {
    const key = POSE_KEYS[i];
    const limits = POSE_ANATOMY_LIMITS[key];
    pose[key] = clamp(pose[key], limits[0], limits[1]);
  }
}

/**
 * Exact closed-form critically-damped spring step (returns new [x, v] via out-params on state).
 * Uses scratch tuple to remain 100% zero-GC without allocating wrapper objects.
 */
let springOutX = 0;
let springOutV = 0;

function stepCriticallyDamped(
  x: number,
  v: number,
  target: number,
  halflife: number,
  dt: number
): void {
  if (dt <= 0) {
    springOutX = safeFinite(x, target);
    springOutV = safeFinite(v, 0);
    return;
  }
  const sx = safeFinite(x, target);
  const sv = safeFinite(v, 0);
  const st = safeFinite(target, 0);
  const y = LN2 / (halflife > 0.008 ? halflife : 0.008);
  const j0 = sx - st;
  const j1 = sv + j0 * y;
  const eydt = Math.exp(-y * dt);
  springOutX = eydt * (j0 + j1 * dt) + st;
  springOutV = eydt * (sv - j1 * y * dt);
}

// ============================================================================
// 1. Per-Entity Contact & Secondary Bio State Lifecycle
// ============================================================================

export function createEntityContactBioState(phaseSeed = 0): EntityContactBioState {
  const safeSeed = Number.isFinite(phaseSeed) ? ((phaseSeed % TWO_PI) + TWO_PI) % TWO_PI : 0;
  return {
    prevLeftFootContact: true,
    prevRightFootContact: true,
    wasAirborne: false,
    prevWorldY: 0,
    prevVerticalVel: 0,
    initialized: false,

    landingCompression: 0,
    landingVel: 0,

    prevVx: 0,
    prevVz: 0,
    smoothLocalAx: 0,
    smoothLocalAz: 0,
    inertialPitch: 0,
    inertialPitchVel: 0,
    inertialRoll: 0,
    inertialRollVel: 0,

    smoothAnkleBiteL: 0,
    smoothAnkleBiteR: 0,
    smoothLateralLean: 0,

    breathPhase: safeSeed,
    breathEnvelope: 0.015,

    gazeYaw: 0,
    gazeYawVel: 0,
    gazePitch: 0,
    gazePitchVel: 0,

    impactPitch: 0,
    impactRoll: 0,
    impactYaw: 0,
    impactCrouch: 0,
    impactArmWardL: 0,
    impactArmWardR: 0,
    impactShoulderDipL: 0,
    impactShoulderDipR: 0,

    impactPitchVel: 0,
    impactRollVel: 0,
    impactYawVel: 0,
    impactCrouchVel: 0,
    impactArmWardLVel: 0,
    impactArmWardRVel: 0,
    impactShoulderDipLVel: 0,
    impactShoulderDipRVel: 0,

    lastCollisionDepth: 0,
  };
}

/**
 * Resets all dynamic contact, spring, gaze, and collision channels cleanly (zero-GC)
 * for possession cuts, substitutions, or replay seeks/teleports.
 */
export function resetEntityContactBioState(st: EntityContactBioState): void {
  st.prevLeftFootContact = true;
  st.prevRightFootContact = true;
  st.wasAirborne = false;
  st.prevWorldY = 0;
  st.prevVerticalVel = 0;
  st.initialized = false;

  st.landingCompression = 0;
  st.landingVel = 0;

  st.prevVx = 0;
  st.prevVz = 0;
  st.smoothLocalAx = 0;
  st.smoothLocalAz = 0;
  st.inertialPitch = 0;
  st.inertialPitchVel = 0;
  st.inertialRoll = 0;
  st.inertialRollVel = 0;

  st.smoothAnkleBiteL = 0;
  st.smoothAnkleBiteR = 0;
  st.smoothLateralLean = 0;

  st.breathPhase = 0;
  st.breathEnvelope = 0.015;

  st.gazeYaw = 0;
  st.gazeYawVel = 0;
  st.gazePitch = 0;
  st.gazePitchVel = 0;

  st.impactPitch = 0;
  st.impactRoll = 0;
  st.impactYaw = 0;
  st.impactCrouch = 0;
  st.impactArmWardL = 0;
  st.impactArmWardR = 0;
  st.impactShoulderDipL = 0;
  st.impactShoulderDipR = 0;

  st.impactPitchVel = 0;
  st.impactRollVel = 0;
  st.impactYawVel = 0;
  st.impactCrouchVel = 0;
  st.impactArmWardLVel = 0;
  st.impactArmWardRVel = 0;
  st.impactShoulderDipLVel = 0;
  st.impactShoulderDipRVel = 0;

  st.lastCollisionDepth = 0;
}

// ============================================================================
// 2. 3-Phase Foot Roll, Lateral Ankle Bite & Landing Rebound
// ============================================================================

/** Scratch outputs for single-leg 3-phase foot roll evaluation (zero-GC). */
let footRollAnkleOut = 0;
let footRollToeOut = 0;

/**
 * Evaluates a single leg's 3-phase biomechanical foot roll for normalized gait cycle `u ∈ [0, 1)`:
 * - `[0.00, 0.14)`: Heel Strike — ankle dorsiflexes (`< 0`), toes slightly lifted (`<= 0`)
 * - `[0.14, 0.34)`: Midstance Flat Compression — sole flat on court, gentle tibial progression
 * - `[0.34, 0.56)`: Forefoot Toe-Off — ankle plantarflexes (`> 0`), forefoot/toe hinge rolls cleanly (`> 0`)
 * - `[0.56, 1.00)`: Swing Clearance — toe relaxes to neutral, slight pre-strike dorsiflexion
 */
function evalSingleLegFootRoll(u: number, forwardDirScale: number): void {
  if (u < 0.14) {
    // Phase 1: Heel Strike -> loading onto sole
    const t = u / 0.14;
    const strikePeak = Math.sin(t * Math.PI);
    const heelBias = 0.35 + 0.65 * Math.max(0, forwardDirScale);
    footRollAnkleOut = (-0.17 * strikePeak - 0.04 * (1 - t)) * heelBias;
    footRollToeOut = -0.07 * strikePeak * heelBias;
  } else if (u < 0.34) {
    // Phase 2: Midstance Flat Compression — foot pressed flat, shin rolls forward smoothly
    const t = (u - 0.14) / 0.20;
    const flatCurve = Math.sin(t * Math.PI);
    footRollAnkleOut = -0.05 * flatCurve + 0.04 * t;
    footRollToeOut = 0.04 * t * t;
  } else if (u < 0.56) {
    // Phase 3: Forefoot Toe-Off — heel lifts, ankle plantarflexes, toe pivot rolls strongly
    const t = (u - 0.34) / 0.22;
    const pushEnv = Math.sin(t * Math.PI);
    const toeEnv = Math.sin(Math.pow(t, 0.85) * Math.PI);
    footRollAnkleOut = 0.04 * (1 - t) + 0.28 * pushEnv;
    footRollToeOut = 0.04 * (1 - t) + 0.44 * toeEnv;
  } else {
    // Swing phase: smooth release from toe-off into slight swing clearance dorsiflexion
    const t = (u - 0.56) / 0.44;
    const prepStrike = smoothstep01(0.55, 1.0, t);
    footRollAnkleOut = -0.08 * prepStrike;
    footRollToeOut = -0.02 * prepStrike;
  }
}

export function applyFootRollAndLandingRebound(
  pose: RigPose,
  state: EntityContactBioState,
  params: FootRollAndLandingParams
): void {
  const dt = safeDt(params.dt);
  const worldY = safeFinite(params.worldY, 0);
  const verticalVel = safeFinite(params.verticalVel, 0);
  const localVx = safeFinite(params.localVx, 0);
  const localVz = safeFinite(params.localVz, 0);
  const contactMask = Number.isFinite(params.contactMask) ? params.contactMask | 0 : 0;
  const gaitPhase = safeFinite(params.gaitPhase, 0);
  const isAirborne = Boolean(params.isAirborne);
  const isCutting = Boolean(params.isCutting);

  // 0. Estimate horizontal acceleration from previous local velocity (for lateral bite & fallback COM lag)
  if (state.initialized && dt > 0) {
    const instAx = clamp((localVx - state.prevVx) / dt, -18, 18);
    const instAz = clamp((localVz - state.prevVz) / dt, -18, 18);
    const accelAlpha = 1 - Math.exp(-dt / 0.065);
    state.smoothLocalAx += (instAx - state.smoothLocalAx) * accelAlpha;
    state.smoothLocalAz += (instAz - state.smoothLocalAz) * accelAlpha;
  } else if (!state.initialized) {
    state.smoothLocalAx = 0;
    state.smoothLocalAz = 0;
  }

  // 1. Landing Compression & Critically-Damped Rebound
  const explicitDownwardSpeed = Math.max(0, -verticalVel, -state.prevVerticalVel);
  const inferredDropVel =
    explicitDownwardSpeed < 0.05 && state.initialized && dt > 0
      ? clamp((state.prevWorldY - worldY) / dt, 0, 6.5)
      : 0;
  const downwardSpeed = explicitDownwardSpeed >= 0.05 ? explicitDownwardSpeed : inferredDropVel;
  const touchdownFromAir = state.wasAirborne && !isAirborne;
  const sharpGroundImpact =
    !isAirborne &&
    worldY <= 0.06 &&
    verticalVel < -1.15 &&
    state.landingCompression < 0.025 &&
    state.landingVel <= 0.15;

  if (touchdownFromAir || sharpGroundImpact) {
    const effectiveImpact = Math.max(touchdownFromAir ? 0.65 : 0, downwardSpeed);
    if (effectiveImpact > 0.35) {
      // Critically-damped impulse velocity (halflife = 0.075s -> peak compression at ~108ms, smooth zero-ring rebound)
      const impulseVel = clamp(effectiveImpact * 0.68, 0.22, 4.4);
      state.landingVel = Math.min(4.6, Math.max(state.landingVel, 0) + impulseVel);
    }
  }

  if (isAirborne) {
    // Smoothly release any leftover landing squat while airborne
    stepCriticallyDamped(state.landingCompression, state.landingVel, 0, 0.035, dt);
    state.landingCompression = Math.max(0, springOutX);
    state.landingVel = springOutV;
  } else {
    stepCriticallyDamped(state.landingCompression, state.landingVel, 0, 0.075, dt);
    // Clamp non-negative so rebound smoothly returns to 0 without lifting pelvis artificially above ground
    if (springOutX < 0) {
      state.landingCompression = 0;
      state.landingVel = 0;
    } else {
      state.landingCompression = Math.min(0.20, springOutX);
      state.landingVel = springOutV;
    }
  }

  if (state.landingCompression > 1e-4) {
    const comp = state.landingCompression;
    const kneeFlex = comp * 3.15;
    const hipFlex = -comp * 1.40;
    const dorsiflex = comp * 1.35;
    const forwardAbsorb = comp * 1.15;

    pose.pelvisY -= comp;
    pose.lHipX += hipFlex;
    pose.rHipX += hipFlex;
    pose.lKneeX += kneeFlex;
    pose.rKneeX += kneeFlex;
    pose.lAnkleX -= dorsiflex;
    pose.rAnkleX -= dorsiflex;
    pose.spinePitch += forwardAbsorb;
  }

  // 2. 3-Phase Foot Roll during Grounded Locomotion
  const speed = Math.hypot(localVx, localVz);
  const footMaskBits = CONTACT_BIT.L_FOOT_FLOOR | CONTACT_BIT.R_FOOT_FLOOR;
  const hasExplicitFootMask = (contactMask & footMaskBits) !== 0;

  const uL = (((gaitPhase % TWO_PI) + TWO_PI) % TWO_PI) / TWO_PI;
  const uR = (uL + 0.5) % 1.0;

  const leftContact = !isAirborne && (hasExplicitFootMask ? (contactMask & CONTACT_BIT.L_FOOT_FLOOR) !== 0 : uL < 0.54);
  const rightContact = !isAirborne && (hasExplicitFootMask ? (contactMask & CONTACT_BIT.R_FOOT_FLOOR) !== 0 : uR < 0.54);

  if (!isAirborne && speed > 0.25) {
    const speedBlend = smoothstep01(0.25, 1.45, speed);
    const fwdDirScale = clamp(localVz / Math.max(0.4, speed), -1, 1);
    // Pure lateral slides reduce sagittal heel-toe roll slightly while preserving forefoot push
    const sagittalScale = 0.52 + 0.48 * Math.abs(fwdDirScale);
    const lContactScale = hasExplicitFootMask ? (leftContact ? 1.0 : 0.38) : 1.0;
    const rContactScale = hasExplicitFootMask ? (rightContact ? 1.0 : 0.38) : 1.0;

    evalSingleLegFootRoll(uL, fwdDirScale);
    const lWeight = speedBlend * sagittalScale * lContactScale;
    pose.lAnkleX += footRollAnkleOut * lWeight;
    pose.lToeX += footRollToeOut * lWeight;

    evalSingleLegFootRoll(uR, fwdDirScale);
    const rWeight = speedBlend * sagittalScale * rContactScale;
    pose.rAnkleX += footRollAnkleOut * rWeight;
    pose.rToeX += footRollToeOut * rWeight;
  }

  // 3. Lateral Friction & Outside-Edge Ankle Bite
  let targetAnkleBiteL = 0;
  let targetAnkleBiteR = 0;
  let targetLateralLean = 0;

  if (!isAirborne) {
    const absLatVel = Math.abs(localVx);
    const absLatAcc = Math.abs(state.smoothLocalAx);
    const velSignal =
      absLatVel > 1.2
        ? Math.sign(localVx) * smoothstep01(1.2, 4.2, absLatVel)
        : isCutting && absLatVel > 0.4
          ? Math.sign(localVx) * smoothstep01(0.4, 1.8, absLatVel) * 0.7
          : 0;
    const accSignal =
      absLatAcc > 2.2 ? Math.sign(state.smoothLocalAx) * smoothstep01(2.2, 9.5, absLatAcc) : 0;

    const cutBoost = isCutting ? 1.32 : 1.0;
    const latDrive = clamp((velSignal * 0.78 + accSignal * 0.52) * cutBoost, -1.25, 1.25);

    if (Math.abs(latDrive) > 1e-4) {
      // Cutting/leaning toward +X -> pelvisRoll < 0, shin angles right -> ankle counter-rolls +Z to bite court!
      targetLateralLean = -0.13 * latDrive;
      // Outside/pushing shoe gets stronger edge bite than trailing shoe
      if (latDrive > 0) {
        targetAnkleBiteL = 0.24 * latDrive;
        targetAnkleBiteR = 0.18 * latDrive;
      } else {
        targetAnkleBiteL = 0.18 * latDrive;
        targetAnkleBiteR = 0.24 * latDrive;
      }
    }
  }

  const biteAlpha = dt > 0 ? 1 - Math.exp(-dt / 0.055) : 1;
  state.smoothAnkleBiteL += (targetAnkleBiteL - state.smoothAnkleBiteL) * biteAlpha;
  state.smoothAnkleBiteR += (targetAnkleBiteR - state.smoothAnkleBiteR) * biteAlpha;
  state.smoothLateralLean += (targetLateralLean - state.smoothLateralLean) * biteAlpha;

  if (Math.abs(state.smoothAnkleBiteL) > 1e-4 || Math.abs(state.smoothAnkleBiteR) > 1e-4) {
    pose.lAnkleZ += state.smoothAnkleBiteL;
    pose.rAnkleZ += state.smoothAnkleBiteR;
    pose.pelvisRoll += state.smoothLateralLean;
  }

  // Clamp every modified channel strictly to anatomical limits
  clampChannel(pose, 'pelvisY');
  clampChannel(pose, 'pelvisRoll');
  clampChannel(pose, 'spinePitch');
  clampChannel(pose, 'lHipX');
  clampChannel(pose, 'rHipX');
  clampChannel(pose, 'lKneeX');
  clampChannel(pose, 'rKneeX');
  clampChannel(pose, 'lAnkleX');
  clampChannel(pose, 'rAnkleX');
  clampChannel(pose, 'lAnkleZ');
  clampChannel(pose, 'rAnkleZ');
  clampChannel(pose, 'lToeX');
  clampChannel(pose, 'rToeX');

  // Persist history for next frame
  state.prevLeftFootContact = leftContact;
  state.prevRightFootContact = rightContact;
  state.wasAirborne = isAirborne;
  state.prevWorldY = worldY;
  state.prevVerticalVel = verticalVel;
  state.prevVx = localVx;
  state.prevVz = localVz;
  state.initialized = true;
}

// ============================================================================
// 3. Anatomical Body-to-Body Collision Proxies (Pre-Allocated Zero-GC Solver)
// ============================================================================

const pPelvisX = new Float64Array(MAX_COLLISION_PLAYERS);
const pPelvisY = new Float64Array(MAX_COLLISION_PLAYERS);
const pPelvisZ = new Float64Array(MAX_COLLISION_PLAYERS);
const pPelvisR = new Float64Array(MAX_COLLISION_PLAYERS);

const pChestX = new Float64Array(MAX_COLLISION_PLAYERS);
const pChestY = new Float64Array(MAX_COLLISION_PLAYERS);
const pChestZ = new Float64Array(MAX_COLLISION_PLAYERS);
const pChestR = new Float64Array(MAX_COLLISION_PLAYERS);

const pLShX = new Float64Array(MAX_COLLISION_PLAYERS);
const pLShY = new Float64Array(MAX_COLLISION_PLAYERS);
const pLShZ = new Float64Array(MAX_COLLISION_PLAYERS);
const pLShR = new Float64Array(MAX_COLLISION_PLAYERS);

const pRShX = new Float64Array(MAX_COLLISION_PLAYERS);
const pRShY = new Float64Array(MAX_COLLISION_PLAYERS);
const pRShZ = new Float64Array(MAX_COLLISION_PLAYERS);
const pRShR = new Float64Array(MAX_COLLISION_PLAYERS);

const pFwdX = new Float64Array(MAX_COLLISION_PLAYERS);
const pFwdZ = new Float64Array(MAX_COLLISION_PLAYERS);
const pRightX = new Float64Array(MAX_COLLISION_PLAYERS);
const pRightZ = new Float64Array(MAX_COLLISION_PLAYERS);
const pEffMass = new Float64Array(MAX_COLLISION_PLAYERS);
const pContactActive = new Uint8Array(MAX_COLLISION_PLAYERS);

const accPitch = new Float64Array(MAX_COLLISION_PLAYERS);
const accRoll = new Float64Array(MAX_COLLISION_PLAYERS);
const accYaw = new Float64Array(MAX_COLLISION_PLAYERS);
const accCrouch = new Float64Array(MAX_COLLISION_PLAYERS);
const accWardL = new Float64Array(MAX_COLLISION_PLAYERS);
const accWardR = new Float64Array(MAX_COLLISION_PLAYERS);
const accDipL = new Float64Array(MAX_COLLISION_PLAYERS);
const accDipR = new Float64Array(MAX_COLLISION_PLAYERS);
const accMaxDepth = new Float64Array(MAX_COLLISION_PLAYERS);

function isHighContactAction(action: BasketballAction | undefined): boolean {
  if (!action) return false;
  return (
    action === 'screen-set' ||
    action === 'contact-bump-off' ||
    action === 'contact-bump-def' ||
    action === 'contact-screen-hit' ||
    action === 'post-backdown' ||
    action === 'post-defend' ||
    action === 'rebound-boxout' ||
    action === 'rim-contact-finish' ||
    action === 'layup-eurostep' ||
    action === 'layup-scoop' ||
    action === 'layup-reverse' ||
    action === 'dunk-tomahawk' ||
    action === 'dunk-twohand' ||
    action === 'dunk-windmill'
  );
}

function isBracedAction(action: BasketballAction | undefined): boolean {
  if (!action) return false;
  return (
    action === 'screen-set' ||
    action === 'post-backdown' ||
    action === 'post-defend' ||
    action === 'rebound-boxout'
  );
}

/**
 * Evaluates a single sphere-sphere proxy overlap between player `i` and player `j`,
 * accumulating mass-weighted anatomical recoil into the pre-allocated scratch buffers.
 * `sideHintI` / `sideHintJ`: `-1` = left shoulder, `0` = central (pelvis/chest), `+1` = right shoulder.
 * `zoneWeight`: `0` = pelvis/hip, `1` = chest, `2` = shoulder.
 */
function accumulateProxyPair(
  i: number,
  j: number,
  ax: number,
  ay: number,
  az: number,
  ar: number,
  bx: number,
  by: number,
  bz: number,
  br: number,
  sideHintI: number,
  sideHintJ: number,
  zoneWeight: number,
  shareI: number,
  shareJ: number,
  pairMult: number
): void {
  const dx = ax - bx;
  const dy = ay - by;
  const dz = az - bz;
  const sumR = ar + br;
  const distSq = dx * dx + dy * dy + dz * dz;
  if (distSq >= sumR * sumR) return;

  const dist = Math.sqrt(distSq);
  const pen = sumR - dist;
  if (pen <= 1e-5) return;

  // Push normal pointing from B -> A (horizontal projection dominates upper-body recoil)
  const horizDist = Math.hypot(dx, dz);
  let nx: number;
  let nz: number;
  if (horizDist > 1e-4) {
    nx = dx / horizDist;
    nz = dz / horizDist;
  } else {
    // Exact vertical coincidence fallback: push back along each player's own backward direction
    nx = -pFwdX[i];
    nz = -pFwdZ[i];
  }

  // Normalized overlap intensity (0..1.2)
  const normPen = clamp(pen / Math.max(0.14, sumR * 0.55), 0, 1.2) * pairMult;
  if (pen > accMaxDepth[i]) accMaxDepth[i] = pen;
  if (pen > accMaxDepth[j]) accMaxDepth[j] = pen;

  const zoneScale = zoneWeight === 0 ? 0.72 : zoneWeight === 1 ? 1.0 : 0.85;
  const impI = normPen * shareI * zoneScale;
  const impJ = normPen * shareJ * zoneScale;

  // --- Apply directional recoil to Player i (pushed by +n) ---
  {
    const pushRight = nx * pRightX[i] + nz * pRightZ[i];
    const pushFwd = nx * pFwdX[i] + nz * pFwdZ[i];

    // Protective center-of-gravity drop
    accCrouch[i] += impI * (zoneWeight === 0 ? 0.085 : 0.058);

    // Pitch recoil: chest hits knock upper body back/forward; hip hits induce protective crunch
    accPitch[i] += impI * (pushFwd * 0.18 + (zoneWeight === 0 ? 0.11 : 0.03));

    // Lateral roll away from push: pushed left (pushRight < 0) -> roll > 0
    accRoll[i] += -pushRight * impI * 0.22;

    // Torso twist (chestYaw): shoulder-lever torque + lateral deflection twist
    const leverYaw = -sideHintI * pushFwd * 0.28;
    const lateralYaw = -pushRight * 0.30;
    accYaw[i] += (leverYaw + lateralYaw) * impI;

    // Shoulder dip on the struck side (lClavicleZ + dips L, rClavicleZ - dips R)
    const leftHit = sideHintI < 0 ? 1.0 : Math.max(0, pushRight);
    const rightHit = sideHintI > 0 ? 1.0 : Math.max(0, -pushRight);
    accDipL[i] += leftHit * impI * 0.18;
    accDipR[i] += rightHit * impI * 0.18;

    // Subtle off-arm brace/ward
    accWardL[i] += (0.25 + leftHit * 0.75) * impI * 0.24;
    accWardR[i] += (0.25 + rightHit * 0.75) * impI * 0.24;
  }

  // --- Apply opposite directional recoil to Player j (pushed by -n) ---
  {
    const pushRight = -nx * pRightX[j] - nz * pRightZ[j];
    const pushFwd = -nx * pFwdX[j] - nz * pFwdZ[j];

    accCrouch[j] += impJ * (zoneWeight === 0 ? 0.085 : 0.058);
    accPitch[j] += impJ * (pushFwd * 0.18 + (zoneWeight === 0 ? 0.11 : 0.03));
    accRoll[j] += -pushRight * impJ * 0.22;

    const leverYaw = -sideHintJ * pushFwd * 0.28;
    const lateralYaw = -pushRight * 0.30;
    accYaw[j] += (leverYaw + lateralYaw) * impJ;

    const leftHit = sideHintJ < 0 ? 1.0 : Math.max(0, pushRight);
    const rightHit = sideHintJ > 0 ? 1.0 : Math.max(0, -pushRight);
    accDipL[j] += leftHit * impJ * 0.18;
    accDipR[j] += rightHit * impJ * 0.18;

    accWardL[j] += (0.25 + leftHit * 0.75) * impJ * 0.24;
    accWardR[j] += (0.25 + rightHit * 0.75) * impJ * 0.24;
  }
}

/**
 * Solves pairwise anatomical proxy collisions (Pelvis, Chest, Left/Right Shoulders)
 * across up to 10+ on-court players using strictly pre-allocated scratch buffers (zero-GC).
 * Writes mass-weighted recoil impulses into each player's `bioState` and NEVER mutates `(x, y, z)`.
 */
export function solveCourtCollisionProxies(
  samples: readonly CollisionPlayerSample[],
  activeCount: number = samples.length,
  dt = 1 / 60
): void {
  const n = Math.min(samples.length, Math.min(MAX_COLLISION_PLAYERS, Math.max(0, activeCount | 0)));
  if (n === 0) return;

  const stepDt = safeDt(dt);

  // 1. Populate world-space anatomical proxy spheres & reset accumulators
  for (let i = 0; i < n; i++) {
    const s = samples[i];
    const x = safeFinite(s.x, 0);
    const y = safeFinite(s.y, 0);
    const z = safeFinite(s.z, 0);
    const yaw = safeFinite(s.facingYaw, 0);
    const hScale = clamp(s.heightScale, 0.84, 1.24);
    const wScale = clamp(s.torsoWidth, 0.82, 1.28);
    const rScale = wScale * (0.65 + 0.35 * hScale);

    const fwdX = Math.sin(yaw);
    const fwdZ = Math.cos(yaw);
    const rightX = Math.cos(yaw);
    const rightZ = -Math.sin(yaw);
    pFwdX[i] = fwdX;
    pFwdZ[i] = fwdZ;
    pRightX[i] = rightX;
    pRightZ[i] = rightZ;

    // Effective mass from weightKg + strengthRating + braced stance
    const weightKg = clamp(s.weightKg ?? 100, 65, 160);
    const rawStr = s.strengthRating;
    const strNorm =
      rawStr === undefined || !Number.isFinite(rawStr)
        ? 0.5
        : rawStr > 1.5
          ? clamp(rawStr / 99, 0.15, 1.15)
          : clamp(rawStr, 0.15, 1.15);
    const braceMult = isBracedAction(s.action) ? 1.18 : 1.0;
    pEffMass[i] = weightKg * (0.72 + 0.56 * strNorm) * braceMult;
    pContactActive[i] = isHighContactAction(s.action) ? 1 : 0;

    // Pelvis / Hip volume
    pPelvisX[i] = x;
    pPelvisY[i] = y + 0.90 * hScale;
    pPelvisZ[i] = z;
    pPelvisR[i] = COLLISION_PROXY_RADII.PELVIS * rScale;

    // Chest volume
    pChestX[i] = x;
    pChestY[i] = y + 1.32 * hScale;
    pChestZ[i] = z;
    pChestR[i] = COLLISION_PROXY_RADII.CHEST * rScale;

    // Left (-right) & Right (+right) shoulder volumes
    const shOff = 0.21 * wScale * hScale;
    const shY = y + 1.44 * hScale;
    const shR = COLLISION_PROXY_RADII.SHOULDER * rScale;
    pLShX[i] = x - rightX * shOff;
    pLShY[i] = shY;
    pLShZ[i] = z - rightZ * shOff;
    pLShR[i] = shR;

    pRShX[i] = x + rightX * shOff;
    pRShY[i] = shY;
    pRShZ[i] = z + rightZ * shOff;
    pRShR[i] = shR;

    accPitch[i] = 0;
    accRoll[i] = 0;
    accYaw[i] = 0;
    accCrouch[i] = 0;
    accWardL[i] = 0;
    accWardR[i] = 0;
    accDipL[i] = 0;
    accDipR[i] = 0;
    accMaxDepth[i] = 0;
  }

  // 2. Pairwise broadphase + 3-volume (Pelvis / Chest / Shoulders) narrowphase
  for (let i = 0; i < n; i++) {
    const sI = samples[i];
    const xi = pPelvisX[i];
    const zi = pPelvisZ[i];
    const massI = pEffMass[i];

    for (let j = i + 1; j < n; j++) {
      const sJ = samples[j];
      const dx = xi - pPelvisX[j];
      const dz = zi - pPelvisZ[j];
      // Broadphase reject (> 1.35m horizontal separation cannot intersect any proxy)
      if (dx * dx + dz * dz > 1.8225) continue;

      const isOpponent = sI.teamSide !== sJ.teamSide;
      const teamMult = isOpponent ? 1.0 : 0.30;
      const activeMult = pContactActive[i] || pContactActive[j] ? 1.20 : 1.0;
      const pairMult = teamMult * activeMult;

      const massJ = pEffMass[j];
      const totalMass = massI + massJ;
      // Newton mass-weighted impulse share: heavier player recoils less, lighter absorbs more
      const shareI = (massJ / totalMass) * 2.0;
      const shareJ = (massI / totalMass) * 2.0;

      // Pelvis - Pelvis
      accumulateProxyPair(
        i, j,
        pPelvisX[i], pPelvisY[i], pPelvisZ[i], pPelvisR[i],
        pPelvisX[j], pPelvisY[j], pPelvisZ[j], pPelvisR[j],
        0, 0, 0, shareI, shareJ, pairMult
      );

      // Chest - Chest
      accumulateProxyPair(
        i, j,
        pChestX[i], pChestY[i], pChestZ[i], pChestR[i],
        pChestX[j], pChestY[j], pChestZ[j], pChestR[j],
        0, 0, 1, shareI, shareJ, pairMult
      );

      // Chest <-> Shoulders
      accumulateProxyPair(
        i, j,
        pChestX[i], pChestY[i], pChestZ[i], pChestR[i],
        pLShX[j], pLShY[j], pLShZ[j], pLShR[j],
        0, -1, 2, shareI, shareJ, pairMult * 0.72
      );
      accumulateProxyPair(
        i, j,
        pChestX[i], pChestY[i], pChestZ[i], pChestR[i],
        pRShX[j], pRShY[j], pRShZ[j], pRShR[j],
        0, 1, 2, shareI, shareJ, pairMult * 0.72
      );
      accumulateProxyPair(
        i, j,
        pLShX[i], pLShY[i], pLShZ[i], pLShR[i],
        pChestX[j], pChestY[j], pChestZ[j], pChestR[j],
        -1, 0, 2, shareI, shareJ, pairMult * 0.72
      );
      accumulateProxyPair(
        i, j,
        pRShX[i], pRShY[i], pRShZ[i], pRShR[i],
        pChestX[j], pChestY[j], pChestZ[j], pChestR[j],
        1, 0, 2, shareI, shareJ, pairMult * 0.72
      );

      // Shoulders <-> Shoulders
      accumulateProxyPair(
        i, j,
        pLShX[i], pLShY[i], pLShZ[i], pLShR[i],
        pLShX[j], pLShY[j], pLShZ[j], pLShR[j],
        -1, -1, 2, shareI, shareJ, pairMult * 0.85
      );
      accumulateProxyPair(
        i, j,
        pLShX[i], pLShY[i], pLShZ[i], pLShR[i],
        pRShX[j], pRShY[j], pRShZ[j], pRShR[j],
        -1, 1, 2, shareI, shareJ, pairMult * 0.85
      );
      accumulateProxyPair(
        i, j,
        pRShX[i], pRShY[i], pRShZ[i], pRShR[i],
        pLShX[j], pLShY[j], pLShZ[j], pLShR[j],
        1, -1, 2, shareI, shareJ, pairMult * 0.85
      );
      accumulateProxyPair(
        i, j,
        pRShX[i], pRShY[i], pRShZ[i], pRShR[i],
        pRShX[j], pRShY[j], pRShZ[j], pRShR[j],
        1, 1, 2, shareI, shareJ, pairMult * 0.85
      );
    }
  }

  // 3. Inject bounded, angular-velocity-limited recoil impulses into each player's EntityContactBioState
  const blendAlpha = stepDt > 0 ? clamp(1 - Math.exp(-stepDt / 0.042), 0.16, 0.72) : 1.0;
  const maxYawStep = stepDt > 0 ? 10.5 * stepDt : 1.0;
  for (let i = 0; i < n; i++) {
    const bio = samples[i].bioState;
    const depth = accMaxDepth[i];
    bio.lastCollisionDepth = depth;
    if (depth <= 1e-5) continue;

    // Anatomically bounded target recoils
    const tgtPitch = clamp(accPitch[i], -0.28, 0.30);
    const tgtRoll = clamp(accRoll[i], -0.32, 0.32);
    const tgtYaw = clamp(accYaw[i], -0.48, 0.48);
    const tgtCrouch = clamp(accCrouch[i], 0, 0.16);
    const tgtWardL = clamp(accWardL[i], 0, 0.42);
    const tgtWardR = clamp(accWardR[i], 0, 0.42);
    const tgtDipL = clamp(accDipL[i], 0, 0.26);
    const tgtDipR = clamp(accDipR[i], 0, 0.26);

    bio.impactPitch += (tgtPitch - bio.impactPitch) * blendAlpha;
    bio.impactRoll += (tgtRoll - bio.impactRoll) * blendAlpha;
    const rawYawStep = (tgtYaw - bio.impactYaw) * blendAlpha;
    bio.impactYaw += clamp(rawYawStep, -maxYawStep, maxYawStep);
    bio.impactCrouch += (tgtCrouch - bio.impactCrouch) * blendAlpha;
    bio.impactArmWardL += (tgtWardL - bio.impactArmWardL) * blendAlpha;
    bio.impactArmWardR += (tgtWardR - bio.impactArmWardR) * blendAlpha;
    bio.impactShoulderDipL += (tgtDipL - bio.impactShoulderDipL) * blendAlpha;
    bio.impactShoulderDipR += (tgtDipR - bio.impactShoulderDipR) * blendAlpha;
  }
}

/**
 * Projects smoothed collision recoil channels from `EntityContactBioState` onto `RigPose`
 * (clavicle dip, chest twist, protective pelvis/spine crunch, subtle off-arm ward) and
 * decays all recoil channels cleanly back toward 0 via critically-damped springs.
 */
export function applyCollisionRecoilToPose(
  pose: RigPose,
  state: EntityContactBioState,
  dt: number
): void {
  const stepDt = safeDt(dt);

  // Apply current recoil offsets onto pose before decaying for next frame
  const hasActiveRecoil =
    Math.abs(state.impactYaw) > 1e-4 ||
    Math.abs(state.impactRoll) > 1e-4 ||
    Math.abs(state.impactPitch) > 1e-4 ||
    state.impactCrouch > 1e-4 ||
    state.impactArmWardL > 1e-4 ||
    state.impactArmWardR > 1e-4 ||
    state.impactShoulderDipL > 1e-4 ||
    state.impactShoulderDipR > 1e-4;

  if (hasActiveRecoil) {
    // Protective crunch (pelvis drop + spine forward brace + directional pitch knockback)
    pose.pelvisY -= state.impactCrouch;
    pose.spinePitch += state.impactPitch + state.impactCrouch * 0.85;
    pose.chestPitch += state.impactPitch * 0.50;

    // Chest twist & distributed lumbar follow
    pose.chestYaw += state.impactYaw;
    pose.spineYaw += state.impactYaw * 0.35;

    // Lateral torso give
    pose.chestRoll += state.impactRoll;
    pose.spineRoll += state.impactRoll * 0.50;

    // Shoulder dip (left +Z dips down, right -Z dips down)
    pose.lClavicleZ += state.impactShoulderDipL;
    pose.rClavicleZ -= state.impactShoulderDipR;

    // Subtle off-arm ward/brace (left -Z abducts outward, right +Z abducts outward)
    pose.lShoulderZ -= state.impactArmWardL;
    pose.rShoulderZ += state.impactArmWardR;

    clampChannel(pose, 'pelvisY');
    clampChannel(pose, 'spinePitch');
    clampChannel(pose, 'spineYaw');
    clampChannel(pose, 'spineRoll');
    clampChannel(pose, 'chestPitch');
    clampChannel(pose, 'chestYaw');
    clampChannel(pose, 'chestRoll');
    clampChannel(pose, 'lClavicleZ');
    clampChannel(pose, 'rClavicleZ');
    clampChannel(pose, 'lShoulderZ');
    clampChannel(pose, 'rShoulderZ');
  }

  // Smooth critically-damped decay back toward 0 when not actively sustained
  if (stepDt > 0) {
    const recoilHl = 0.085;
    const armHl = 0.105;

    stepCriticallyDamped(state.impactPitch, state.impactPitchVel, 0, recoilHl, stepDt);
    state.impactPitch = springOutX;
    state.impactPitchVel = springOutV;

    stepCriticallyDamped(state.impactRoll, state.impactRollVel, 0, recoilHl, stepDt);
    state.impactRoll = springOutX;
    state.impactRollVel = springOutV;

    stepCriticallyDamped(state.impactYaw, state.impactYawVel, 0, recoilHl, stepDt);
    state.impactYaw = springOutX;
    state.impactYawVel = springOutV;

    stepCriticallyDamped(state.impactCrouch, state.impactCrouchVel, 0, recoilHl, stepDt);
    state.impactCrouch = Math.max(0, springOutX);
    state.impactCrouchVel = springOutV;

    stepCriticallyDamped(state.impactShoulderDipL, state.impactShoulderDipLVel, 0, recoilHl, stepDt);
    state.impactShoulderDipL = Math.max(0, springOutX);
    state.impactShoulderDipLVel = springOutV;

    stepCriticallyDamped(state.impactShoulderDipR, state.impactShoulderDipRVel, 0, recoilHl, stepDt);
    state.impactShoulderDipR = Math.max(0, springOutX);
    state.impactShoulderDipRVel = springOutV;

    stepCriticallyDamped(state.impactArmWardL, state.impactArmWardLVel, 0, armHl, stepDt);
    state.impactArmWardL = Math.max(0, springOutX);
    state.impactArmWardLVel = springOutV;

    stepCriticallyDamped(state.impactArmWardR, state.impactArmWardRVel, 0, armHl, stepDt);
    state.impactArmWardR = Math.max(0, springOutX);
    state.impactArmWardRVel = springOutV;
  }
}

// ============================================================================
// 4. Secondary Organic Motion (Breathing, COM Inertial Lag & Ball/Rim Gaze)
// ============================================================================

/**
 * Applies stamina-aware chest/clavicle micro-breathing and critically-damped
 * center-of-mass inertial trunk lag (`spinePitch` / `spineRoll`) onto `RigPose`.
 */
export function applySecondaryBioMotion(
  pose: RigPose,
  state: EntityContactBioState,
  params: SecondaryBioMotionParams
): void {
  const dt = safeDt(params.dt);
  const stamina = clamp(params.stamina, 0, 1);
  const fatigue = 1 - stamina;
  const speed = Math.max(0, safeFinite(params.speed, 0));
  const isAirborne = Boolean(params.isAirborne);
  const action = params.action;

  // 1. Stamina-aware chest/clavicle micro-breathing
  // Fresh resting ~0.28 Hz (17 bpm); exhausted ~0.62 Hz (37 bpm) with visibly deeper chest expansion
  const breathHz = 0.28 + fatigue * 0.34;
  if (dt > 0) {
    state.breathPhase = (state.breathPhase + TWO_PI * breathHz * dt) % TWO_PI;
  }

  // Active sprinting subtly suppresses visible chest heaving; idle / free-throw accentuates it
  const sprintSuppress = 1 - 0.58 * smoothstep01(2.2, 6.4, speed);
  const calmBoost = action === 'shoot-ft' || action === 'idle' ? 1.24 : 1.0;
  const targetBreathAmp = (0.014 + fatigue * 0.044) * sprintSuppress * calmBoost;
  const envAlpha = dt > 0 ? 1 - Math.exp(-dt / 0.22) : 1;
  state.breathEnvelope += (targetBreathAmp - state.breathEnvelope) * envAlpha;

  // Slightly asymmetric organic inhale/exhale wave centered at 0
  const breathWave = Math.sin(state.breathPhase) + 0.16 * Math.sin(2 * state.breathPhase);
  const breathAmt = breathWave * state.breathEnvelope;

  // Inhale (> 0): subtle chest expansion (-chestPitch) & symmetric clavicle lift (-lClavicleZ, +rClavicleZ)
  pose.chestPitch -= breathAmt * 0.92;
  pose.spinePitch -= breathAmt * 0.30;
  pose.lClavicleZ -= breathAmt * 1.15;
  pose.rClavicleZ += breathAmt * 1.15;

  // 2. Center-of-mass inertial trunk lag from horizontal acceleration
  const localAx =
    params.localAx !== undefined ? clamp(params.localAx, -18, 18) : state.smoothLocalAx;
  const localAz =
    params.localAz !== undefined ? clamp(params.localAz, -18, 18) : state.smoothLocalAz;

  const airScale = isAirborne ? 0.25 : 1.0;
  // +localAz (forward accel) -> +spinePitch forward burst lean; -localAz (braking) -> -spinePitch lean back
  const targetInertialPitch = clamp(localAz * 0.022, -0.14, 0.18) * airScale;
  // +localAx (turning/cutting right +X) -> -spineRoll bank right
  const targetInertialRoll = -clamp(localAx * 0.024, -0.16, 0.16) * airScale;

  const lagHl = 0.095;
  stepCriticallyDamped(state.inertialPitch, state.inertialPitchVel, targetInertialPitch, lagHl, dt);
  state.inertialPitch = springOutX;
  state.inertialPitchVel = springOutV;

  stepCriticallyDamped(state.inertialRoll, state.inertialRollVel, targetInertialRoll, lagHl, dt);
  state.inertialRoll = springOutX;
  state.inertialRollVel = springOutV;

  pose.spinePitch += state.inertialPitch;
  pose.spineRoll += state.inertialRoll;
  pose.chestRoll += state.inertialRoll * 0.35;

  clampChannel(pose, 'spinePitch');
  clampChannel(pose, 'spineRoll');
  clampChannel(pose, 'chestPitch');
  clampChannel(pose, 'chestRoll');
  clampChannel(pose, 'lClavicleZ');
  clampChannel(pose, 'rClavicleZ');
}

function isShotFocusAction(action: BasketballAction | undefined): boolean {
  if (!action) return false;
  return (
    action === 'shoot-jumper' ||
    action === 'shoot-stepback' ||
    action === 'shoot-fadeaway' ||
    action === 'shoot-floater' ||
    action === 'shoot-hook' ||
    action === 'shoot-ft' ||
    action === 'layup-scoop' ||
    action === 'layup-eurostep' ||
    action === 'layup-reverse' ||
    action === 'dunk-tomahawk' ||
    action === 'dunk-twohand' ||
    action === 'dunk-windmill'
  );
}

/**
 * Smoothly steers `neckYaw`, `headYaw`, and `headPitch` toward the basketball
 * (or target rim during shot load/release) with critically-damped velocity smoothing
 * and strict anatomical limits — zero owl-neck snapping even when the ball is behind the player!
 */
export function applyBallTrackingGaze(
  pose: RigPose,
  state: EntityContactBioState,
  params: BallTrackingGazeParams
): void {
  const dt = safeDt(params.dt);
  const px = safeFinite(params.playerX, 0);
  const py = safeFinite(params.playerY, 0);
  const pz = safeFinite(params.playerZ, 0);
  const facingYaw = safeFinite(params.facingYaw, 0);
  const hScale = clamp(params.heightScale ?? 1.0, 0.84, 1.24);
  const weight = clamp(params.weight ?? 1.0, 0, 1);

  const hasRim =
    params.rimX !== undefined &&
    params.rimY !== undefined &&
    params.rimZ !== undefined &&
    Number.isFinite(params.rimX) &&
    Number.isFinite(params.rimY) &&
    Number.isFinite(params.rimZ);
  const useRim = hasRim && (Boolean(params.trackRim) || isShotFocusAction(params.action));

  const tx = useRim ? (params.rimX as number) : safeFinite(params.ballX, px);
  const ty = useRim ? (params.rimY as number) : safeFinite(params.ballY, py + 1.2);
  const tz = useRim ? (params.rimZ as number) : safeFinite(params.ballZ, pz + 1.0);

  const dx = tx - px;
  const dz = tz - pz;
  const horizDist = Math.hypot(dx, dz);
  const eyeY = py + 1.66 * hScale;

  let desiredYaw = 0;
  let desiredPitch = 0;

  if (horizDist > 0.20) {
    const worldTargetYaw = Math.atan2(dx, dz);
    const relYaw = wrapAnglePi(worldTargetYaw - facingYaw);
    const absRelYaw = Math.abs(relYaw);

    // Clamp total yaw within human anatomical gaze cone (~±66° = ±1.15 rad).
    // When target passes directly behind (> 145°), gently ease peripheral turn so +/-PI wrap never snaps the neck.
    if (absRelYaw > 2.55) {
      const behindFade = 1 - smoothstep01(2.55, Math.PI, absRelYaw);
      desiredYaw = Math.sign(relYaw) * 1.15 * (0.25 + 0.75 * behindFade);
    } else {
      desiredYaw = clamp(relYaw, -1.15, 1.15);
    }

    // Negative X rotation tilts nose upward toward +Y (matching proceduralAnimEngine & SimCastCourt3D)
    desiredPitch = clamp(-Math.atan2(ty - eyeY, horizDist), -0.68, 0.42);
  }

  // Critically-damped smooth tracking with angular velocity limiter (zero neck snapping)
  const gazeHl = 0.085;
  if (dt > 0) {
    stepCriticallyDamped(state.gazeYaw, state.gazeYawVel, desiredYaw, gazeHl, dt);
    const maxYawStep = 6.5 * dt;
    const rawYawDelta = springOutX - state.gazeYaw;
    if (Math.abs(rawYawDelta) > maxYawStep) {
      state.gazeYaw += Math.sign(rawYawDelta) * maxYawStep;
      state.gazeYawVel = Math.sign(rawYawDelta) * 6.5;
    } else {
      state.gazeYaw = springOutX;
      state.gazeYawVel = clamp(springOutV, -6.5, 6.5);
    }

    stepCriticallyDamped(state.gazePitch, state.gazePitchVel, desiredPitch, gazeHl, dt);
    const maxPitchStep = 5.0 * dt;
    const rawPitchDelta = springOutX - state.gazePitch;
    if (Math.abs(rawPitchDelta) > maxPitchStep) {
      state.gazePitch += Math.sign(rawPitchDelta) * maxPitchStep;
      state.gazePitchVel = Math.sign(rawPitchDelta) * 5.0;
    } else {
      state.gazePitch = springOutX;
      state.gazePitchVel = clamp(springOutV, -5.0, 5.0);
    }
  } else {
    state.gazeYaw = desiredYaw;
    state.gazeYawVel = 0;
    state.gazePitch = desiredPitch;
    state.gazePitchVel = 0;
  }

  // Clamp internal state safely as well
  state.gazeYaw = clamp(state.gazeYaw, -1.18, 1.18);
  state.gazePitch = clamp(state.gazePitch, -0.72, 0.46);

  if (weight > 1e-4) {
    // 40% cervical neck, 60% head yaw + horizon-stabilized pitch compensating torso forward lean
    const targetNeckYaw = clamp(state.gazeYaw * 0.40, -0.52, 0.52);
    const targetHeadYaw = clamp(state.gazeYaw * 0.60, -0.76, 0.76);
    const targetHeadPitch = clamp(state.gazePitch - safeFinite(pose.spinePitch, 0) * 0.35, -0.72, 0.48);

    pose.neckYaw = pose.neckYaw + (targetNeckYaw - pose.neckYaw) * weight;
    pose.headYaw = pose.headYaw + (targetHeadYaw - pose.headYaw) * weight;
    pose.headPitch = pose.headPitch + (targetHeadPitch - pose.headPitch) * weight;

    clampChannel(pose, 'neckYaw');
    clampChannel(pose, 'headYaw');
    clampChannel(pose, 'headPitch');
  }
}

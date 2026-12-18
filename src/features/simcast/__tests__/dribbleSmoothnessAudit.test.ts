import { beforeAll, describe, expect, it } from 'vitest';
import * as THREE from 'three';
import {
  buildArticulatedRig,
  computeDribbleSpinOverlayYaw,
  createRigSpringState,
  createSharedRigGeometries,
  createZeroPose,
  disposeSharedRigGeometries,
  evaluateBasketballPose,
  snapRigSpringState,
  type BasketballAction,
  type RigPose,
} from '../proceduralAnimEngine';
import {
  clearMocapRegistryForTest,
  createMocapSampleMeta,
  createMotionMatchingResult,
  getMocapBindingsForAction,
  getMocapClip,
  registerMocapLibrary,
  sampleCompiledMocapClip,
  selectMotionMatchedClipForAction,
  type CompiledMocapLibrary,
} from '../mocapClipRuntime';
import {
  createRigQuatSpringState,
  snapRigQuatSpringState,
  stepAndApplyQuaternionInertializedRig,
} from '../quaternionInertialization';
import { resolveActionTransitionConfig, type ActionTransitionConfig } from '../poseSearch';
import {
  applyBallTrackingGaze,
  applyCollisionRecoilToPose,
  applyFootRollAndLandingRebound,
  applySecondaryBioMotion,
  createEntityContactBioState,
} from '../contactDrivenKinematics';
import {
  applyStarSignaturePoseModulation,
  resolveStarSignaturePack,
} from '../starSignaturePacks';
import { resolvePlayerMotionPackage } from '../signatureProfiles';
import { auditPoseAnatomyBounds, POSE_KEYS } from '../rigPoseTypes';
import rokokoClipsJson from '../../../../public/assets/mocap/rokoko_clips.json';
import ballplayClipsJson from '../../../../public/assets/mocap/ballplay_clips.json';
import simCastModalSrc from '../SimCastModal.tsx?raw';
import engineAuditDrawerSrc from '../EngineAuditDrawer.tsx?raw';
import simCastCourt3DSrc from '../SimCastCourt3D.tsx?raw';

const ALL_DRIBBLE_ACTIONS: readonly BasketballAction[] = [
  'dribble-run',
  'dribble-sizeup',
  'dribble-crossover',
  'dribble-between-legs',
  'dribble-behind-back',
  'dribble-hesi',
  'dribble-in-and-out',
  'dribble-stepback-escape',
  'dribble-spin',
];

const NON_SPIN_DRIBBLE_ACTIONS: readonly BasketballAction[] = ALL_DRIBBLE_ACTIONS.filter(
  (a) => a !== 'dribble-spin'
);

function wrapDeltaAngle(target: number, current: number): number {
  let d = target - current;
  while (d > Math.PI) d -= Math.PI * 2;
  while (d < -Math.PI) d += Math.PI * 2;
  return d;
}

function wrapAnglePi(rad: number): number {
  let a = (rad + Math.PI) % (Math.PI * 2);
  if (a < 0) a += Math.PI * 2;
  return a - Math.PI;
}

/**
 * Counts genuine back-and-forth rotational twitches (`+ -> - -> +` or `- -> + -> -`
 * with |ω| >= thresholdRadPerSec) whose full round-trip reversal completes within `windowFrames`
 * (e.g. 15 frames = 0.25s @ 60fps). A smooth single-frequency crossover beat reverses once per half-beat
 * (~0.31s), whereas jitter/snap-back reverses back-and-forth (>= 2 sign flips) inside 0.25s.
 */
function countRapidBackAndForthTwitches(
  velocities: readonly number[],
  thresholdRadPerSec: number,
  windowFrames: number
): number {
  const reversalFrames: number[] = [];
  let lastStrongSign = 0;
  for (let i = 0; i < velocities.length; i++) {
    const v = velocities[i];
    if (Math.abs(v) < thresholdRadPerSec) continue;
    const sign = v > 0 ? 1 : -1;
    if (lastStrongSign !== 0 && sign !== lastStrongSign) {
      reversalFrames.push(i);
    }
    lastStrongSign = sign;
  }
  let twitches = 0;
  for (let i = 1; i < reversalFrames.length; i++) {
    if (reversalFrames[i] - reversalFrames[i - 1] <= windowFrames) {
      twitches += 1;
    }
  }
  return twitches;
}

describe('Dribble Smoothness & Anti-Twitch Audit (60fps Full Pipeline)', () => {
  beforeAll(() => {
    clearMocapRegistryForTest();
    registerMocapLibrary(rokokoClipsJson as unknown as CompiledMocapLibrary);
    registerMocapLibrary(ballplayClipsJson as unknown as CompiledMocapLibrary);
  });

  it('runs 120 consecutive 60fps frames (2.0s) for EVERY dribble action with mocap + M4a(pre-SO3) + M3a active: 0 NaN, 0 anatomy violations, bounded yaw rates, and 0 rapid twitch reversals', () => {
    const sharedGeos = createSharedRigGeometries();
    const kyriePkg = resolvePlayerMotionPackage('Kyrie Irving', 'PG');
    const kyriePack = resolveStarSignaturePack('Kyrie Irving', 'PG');
    const primary = new THREE.Color('#1d4ed8');
    const secondary = new THREE.Color('#ffffff');
    const dt = 1 / 60;
    const totalFrames = 120;
    const dribbleHz = kyriePkg.dribbleStyle.dribbleHz; // ~2.4 Hz
    const transCfg: ActionTransitionConfig = {
      upperHalfLife: 0.044,
      lowerHalfLife: 0.048,
      maxAngularVel: 14.5,
      maxLinearVel: 2.8,
    };

    try {
      for (const action of ALL_DRIBBLE_ACTIONS) {
        const rig = buildArticulatedRig(sharedGeos, 'home', 11, primary, secondary, 0x8d5524);
        const springState = createRigSpringState();
        const quatState = createRigQuatSpringState();
        const bioState = createEntityContactBioState(0.4);
        const targetPose = createZeroPose();
        const curPose = createZeroPose();
        const mocapMeta = createMocapSampleMeta();
        const fingers10 = new Float32Array(10);

        const pelvisYawVel: number[] = [];
        const spineYawVel: number[] = [];
        const chestYawVel: number[] = [];

        let maxPelvisYawRate = 0;
        let maxSpineYawRate = 0;
        let maxChestYawRate = 0;
        let prevPelvisYaw = 0;
        let prevSpineYaw = 0;
        let prevChestYaw = 0;

        for (let f = 0; f < totalFrames; f++) {
          const tSec = f * dt;
          const phase = action === 'dribble-spin' ? Math.min(1, f / (totalFrames - 1)) : (f % 60) / 60;
          // Monotonically increasing continuous dribblePhase (exact match with spatialMatchEngine)
          const dribblePhase = tSec * dribbleHz * Math.PI * 2;
          const stridePhase = tSec * 7.2;
          const speed = action === 'dribble-sizeup' ? 1.4 : 4.6;

          evaluateBasketballPose(
            {
              action,
              phase,
              speed,
              stridePhase,
              nowSec: tSec,
              dribblePhase,
              jumpY: 0,
              slotIndex: 0,
              motionPkg: kyriePkg,
              velLocalFwd: speed * 0.85,
              velLocalLat: Math.sin(tSec * 2.2) * 1.1,
              accelLocalFwd: Math.cos(tSec * 2.0) * 1.4,
              accelLocalLat: Math.cos(tSec * 2.2) * 2.2,
              isOffense: true,
              isBallInFlight: false,
              mocapMetaOut: mocapMeta,
            },
            targetPose
          );
          expect(mocapMeta.matched, `${action} must match a compiled mocap clip`).toBe(true);

          // M4a applied BEFORE SO(3) inertialization onto targetPose (matches SimCastCourt3D)
          applyStarSignaturePoseModulation(targetPose, fingers10, {
            pack: kyriePack,
            action,
            progress: phase,
            timeSec: tSec,
            dribblePhase,
            weight: 1.0,
          });

          if (f === 0) {
            for (const k of POSE_KEYS) curPose[k] = targetPose[k];
            snapRigSpringState(springState, curPose);
            snapRigQuatSpringState(quatState, curPose);
          } else {
            resolveActionTransitionConfig(action, action, 1.0, transCfg);
            stepAndApplyQuaternionInertializedRig(
              rig,
              springState,
              quatState,
              targetPose,
              curPose,
              transCfg,
              dt
            );
          }

          // M3a contact-driven kinematics & secondary bio motion
          applyFootRollAndLandingRebound(curPose, bioState, {
            dt,
            worldY: 0,
            verticalVel: 0,
            localVx: Math.sin(tSec * 2.2) * 1.1,
            localVz: speed * 0.85,
            contactMask: mocapMeta.contactMask,
            gaitPhase: stridePhase,
            isAirborne: false,
            isCutting: action !== 'dribble-run',
          });
          applyCollisionRecoilToPose(curPose, bioState, dt);
          applySecondaryBioMotion(curPose, bioState, {
            dt,
            stamina: 0.8,
            speed,
            localAx: Math.cos(tSec * 2.2) * 2.2,
            localAz: Math.cos(tSec * 2.0) * 1.4,
            isAirborne: false,
            action,
          });
          applyBallTrackingGaze(curPose, bioState, {
            dt,
            playerX: 0,
            playerY: 0,
            playerZ: 0,
            facingYaw: 0,
            ballX: 0.35,
            ballY: 0.55 + Math.abs(Math.cos(dribblePhase * 0.5)) * 0.45,
            ballZ: 0.42,
            action,
            weight: 0.88,
          });

          // Zero NaN & zero anatomy violations
          const violations = auditPoseAnatomyBounds(curPose);
          expect(violations, `${action} frame ${f} anatomy violations`).toEqual([]);
          for (let k = 0; k < 10; k++) {
            expect(Number.isFinite(fingers10[k]), `${action} frame ${f} finger[${k}] finite`).toBe(
              true
            );
          }

          if (action === 'dribble-spin') {
            expect(Math.abs(curPose.pelvisYaw)).toBeLessThanOrEqual(0.85);
          }

          if (f > 0) {
            const pVel = (curPose.pelvisYaw - prevPelvisYaw) / dt;
            const sVel = (curPose.spineYaw - prevSpineYaw) / dt;
            const cVel = (curPose.chestYaw - prevChestYaw) / dt;
            pelvisYawVel.push(pVel);
            spineYawVel.push(sVel);
            chestYawVel.push(cVel);
            maxPelvisYawRate = Math.max(maxPelvisYawRate, Math.abs(pVel));
            maxSpineYawRate = Math.max(maxSpineYawRate, Math.abs(sVel));
            maxChestYawRate = Math.max(maxChestYawRate, Math.abs(cVel));
          }
          prevPelvisYaw = curPose.pelvisYaw;
          prevSpineYaw = curPose.spineYaw;
          prevChestYaw = curPose.chestYaw;
        }

        expect(maxPelvisYawRate, `${action} max |ΔpelvisYaw/dt|`).toBeLessThan(6.5);
        expect(maxSpineYawRate, `${action} max |ΔspineYaw/dt|`).toBeLessThan(6.5);
        expect(maxChestYawRate, `${action} max |ΔchestYaw/dt|`).toBeLessThan(8.5);

        // Zero rapid back-and-forth rotational twitches (+ -> - -> +) within 0.25s (15 frames @ 60fps)
        expect(
          countRapidBackAndForthTwitches(pelvisYawVel, 1.5, 15),
          `${action} pelvisYaw rapid back-and-forth twitches within 0.25s`
        ).toBe(0);
        expect(
          countRapidBackAndForthTwitches(spineYawVel, 1.5, 15),
          `${action} spineYaw rapid back-and-forth twitches within 0.25s`
        ).toBe(0);
        expect(
          countRapidBackAndForthTwitches(chestYawVel, 1.8, 15),
          `${action} chestYaw rapid back-and-forth twitches within 0.25s`
        ).toBe(0);
      }
    } finally {
      disposeSharedRigGeometries(sharedGeos);
    }
  });

  it('completes a continuous smooth 360° spin in dribble-spin with 0 snap at entry (t=0), exit (t=1), or mid-spin interruption', () => {
    const dt = 1 / 60;
    // 1. Entry/exit continuity & exact 2π modulo equivalence
    expect(computeDribbleSpinOverlayYaw('dribble-spin', 0)).toBe(0);
    expect(computeDribbleSpinOverlayYaw('dribble-spin', 1)).toBeCloseTo(Math.PI * 2, 10);
    expect(computeDribbleSpinOverlayYaw('dribble-spin', 1) % (Math.PI * 2)).toBeCloseTo(0, 10);
    expect(computeDribbleSpinOverlayYaw('dribble-run', 0.5)).toBe(0);

    // 2. Full 120-frame transition: dribble-run (30f) -> dribble-spin (60f) -> dribble-run (30f)
    const sharedGeos = createSharedRigGeometries();
    const primary = new THREE.Color('#1d4ed8');
    const secondary = new THREE.Color('#ffffff');
    const rig = buildArticulatedRig(sharedGeos, 'home', 11, primary, secondary, 0x8d5524);
    const springState = createRigSpringState();
    const quatState = createRigQuatSpringState();
    const targetPose = createZeroPose();
    const curPose = createZeroPose();
    const transCfg: ActionTransitionConfig = {
      upperHalfLife: 0.044,
      lowerHalfLife: 0.048,
      maxAngularVel: 14.5,
      maxLinearVel: 2.8,
    };

    try {
      let prevAction: BasketballAction = 'dribble-run';
      let prevOverlayYaw = 0;
      let prevPelvisYaw = 0;
      let maxSpinStepRad = 0;
      let maxPelvisStepRad = 0;

      for (let f = 0; f < 120; f++) {
        const action: BasketballAction = f < 30 || f >= 90 ? 'dribble-run' : 'dribble-spin';
        const phase = action === 'dribble-spin' ? (f - 30) / 59 : (f % 30) / 30;
        const overlayYaw = computeDribbleSpinOverlayYaw(action, phase);

        evaluateBasketballPose(
          {
            action,
            phase,
            speed: 4.5,
            stridePhase: f * dt * 7,
            nowSec: f * dt,
            dribblePhase: f * dt * 14,
            jumpY: 0,
            slotIndex: 0,
          },
          targetPose
        );
        if (f === 0) {
          for (const k of POSE_KEYS) curPose[k] = targetPose[k];
          snapRigSpringState(springState, curPose);
          snapRigQuatSpringState(quatState, curPose);
        } else {
          resolveActionTransitionConfig(prevAction, action, 1.0, transCfg);
          stepAndApplyQuaternionInertializedRig(
            rig,
            springState,
            quatState,
            targetPose,
            curPose,
            transCfg,
            dt
          );
          const spinDelta = Math.abs(wrapDeltaAngle(overlayYaw, prevOverlayYaw));
          const pelvisDelta = Math.abs(curPose.pelvisYaw - prevPelvisYaw);
          maxSpinStepRad = Math.max(maxSpinStepRad, spinDelta);
          maxPelvisStepRad = Math.max(maxPelvisStepRad, pelvisDelta);
        }

        // Strict monotonicity during spin
        if (f > 30 && f < 90) {
          expect(overlayYaw).toBeGreaterThanOrEqual(prevOverlayYaw);
        }
        expect(Math.abs(curPose.pelvisYaw)).toBeLessThanOrEqual(0.85);
        expect(auditPoseAnatomyBounds(curPose)).toEqual([]);

        prevAction = action;
        prevOverlayYaw = overlayYaw;
        prevPelvisYaw = curPose.pelvisYaw;
      }

      // Smooth angular step throughout spin + entry + exit (zero 360° snap!)
      expect(maxSpinStepRad).toBeLessThan(0.18);
      expect(maxPelvisStepRad).toBeLessThan(0.12);

      // 3. Mid-spin interruption at t=0.65 folding residual into renderFacingYaw has zero orientation jump
      let renderFacingYaw = 0.25;
      const targetFacingYaw = 0.25;
      const interruptedOverlay = computeDribbleSpinOverlayYaw('dribble-spin', 0.65);
      const totalBeforeInterrupt = renderFacingYaw + interruptedOverlay;
      // Exit spin -> fold residual into renderFacingYaw, then smooth follow
      renderFacingYaw = wrapAnglePi(renderFacingYaw + interruptedOverlay);
      const yawFollowAlpha = 1 - Math.exp(-18 * dt);
      renderFacingYaw = wrapAnglePi(
        renderFacingYaw + wrapDeltaAngle(targetFacingYaw, renderFacingYaw) * yawFollowAlpha
      );
      const totalAfterInterrupt = renderFacingYaw + 0;
      const interruptJump = Math.abs(wrapDeltaAngle(totalAfterInterrupt, totalBeforeInterrupt));
      expect(interruptJump).toBeLessThan(0.65);
    } finally {
      disposeSharedRigGeometries(sharedGeos);
    }
  });

  it('blends the last 12% of looping dribble mocap clips seamlessly into frame 0 and keeps spinning clips exclusive to dribble-spin with yaw-continuity hysteresis', () => {
    // 1. Verify spinning/turning clips are NEVER bound to non-spin dribble actions
    for (const action of NON_SPIN_DRIBBLE_ACTIONS) {
      const bindings = getMocapBindingsForAction(action);
      expect(bindings.length, `${action} must have mocap bindings`).toBeGreaterThan(0);
      for (const b of bindings) {
        expect(b.clip.id).not.toContain('turn');
      }
    }
    const spinClipIds = getMocapBindingsForAction('dribble-spin').map((b) => b.clip.id);
    expect(spinClipIds).toContain('sm_dribble_turn');

    // 2. Verify looping dribble clips have smooth seam transition across t=0.88 -> 1.0 -> 0.02
    const dribbleClipIds = [
      'sm_dribble_forward',
      'sm_dribble_run2',
      'sm_dribble_left',
      'sm_dribble_right',
      'sm_dribble_left_hand',
      'sm_dribble_pickup_run',
      'sm_dribble_crossover',
      'sm_dribble_between_legs_1',
      'sm_dribble_between_legs_2',
      'sm_dribble_behind_back',
      'sm_dribble_turn',
      'sm_dribble_turn_right',
    ];
    const seamChannels: ReadonlyArray<keyof RigPose> = [
      'pelvisYaw',
      'spineYaw',
      'chestYaw',
      'rShoulderX',
      'rElbowX',
      'rWristX',
      'lShoulderX',
      'lElbowX',
      'lWristX',
    ];

    const poseA = createZeroPose();
    const poseB = createZeroPose();
    for (const clipId of dribbleClipIds) {
      const clip = getMocapClip(clipId);
      expect(clip, `clip ${clipId} should be registered`).toBeDefined();
      if (!clip || !clip.loop) continue;

      // Step smoothly across wrap boundary [0.86 .. 1.04] in 60fps-equivalent increments
      const dtNorm = 1 / Math.max(24, clip.frameCount * 2);
      sampleCompiledMocapClip(clip, 0.86, poseA);
      for (let step = 1; step <= 20; step++) {
        const curT = 0.86 + step * dtNorm;
        sampleCompiledMocapClip(clip, curT, poseB);
        for (const ch of seamChannels) {
          const jump = Math.abs(poseB[ch] - poseA[ch]);
          const isYaw = ch === 'pelvisYaw' || ch === 'spineYaw' || ch === 'chestYaw';
          expect(jump, `${clipId} seam jump on ${ch} at t=${curT.toFixed(3)}`).toBeLessThan(
            isYaw ? 0.08 : 0.42
          );
        }
        for (const k of POSE_KEYS) poseA[k] = poseB[k];
      }
      // At t=0.9999 vs t=0.0, loop seam must converge cleanly to frame 0!
      sampleCompiledMocapClip(clip, 0.9999, poseA);
      sampleCompiledMocapClip(clip, 0.0, poseB);
      for (const ch of seamChannels) {
        expect(
          Math.abs(poseA[ch] - poseB[ch]),
          `${clipId} exact wrap convergence on ${ch}`
        ).toBeLessThan(0.01);
      }
    }

    // 3. Verify yaw-continuity hysteresis prevents mid-dribble clip swap on mismatched torso yaw
    const curPose = createZeroPose();
    const fwdClip = getMocapClip('sm_dribble_forward')!;
    sampleCompiledMocapClip(fwdClip, 0.0, curPose);
    const mmOut = createMotionMatchingResult();
    selectMotionMatchedClipForAction(
      'dribble-run',
      {
        currentPose: curPose,
        currentClipId: 'sm_dribble_forward',
        desiredVelLocalZ: 4.0,
        desiredVelLocalX: 0.4,
        maxEntryWindow: 0.0,
        switchHysteresis: 0.65,
        yawContinuityWeight: 1.45,
        maxYawJumpRad: 0.35,
      },
      mmOut
    );
    expect(mmOut.clip?.id).toBe('sm_dribble_forward');
  });

  it('uses dynamic SPATIAL_HZ / RAPIER_BALL_SUBSTEP_HZ in SimCast UI and has zero hardcoded 24Hz/72Hz display strings or 1/24 playback steps', () => {
    expect(simCastModalSrc).toContain('${SPATIAL_HZ}Hz');
    expect(simCastModalSrc).toContain('${RAPIER_BALL_SUBSTEP_HZ}Hz');
    expect(simCastModalSrc).not.toContain('72Hz & 24Hz');
    expect(simCastModalSrc).not.toContain('统一 24Hz 权威引擎');

    expect(engineAuditDrawerSrc).toContain('${SPATIAL_HZ}Hz');
    expect(engineAuditDrawerSrc).toContain('summary.spatialHz ?? SPATIAL_HZ');
    expect(engineAuditDrawerSrc).toContain('summary.rapierSubstepHz ?? RAPIER_BALL_SUBSTEP_HZ');
    expect(engineAuditDrawerSrc).not.toContain('?? 24}Hz');
    expect(engineAuditDrawerSrc).not.toContain('?? 72}Hz');

    expect(simCastCourt3DSrc).toContain('SPATIAL_DT');
    expect(simCastCourt3DSrc).toContain('`3D LIVE · ${SPATIAL_HZ}Hz`');
    expect(simCastCourt3DSrc).not.toMatch(/\b1\s*\/\s*24\b/);
  });
});

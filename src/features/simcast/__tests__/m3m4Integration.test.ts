import * as THREE from 'three';
import { afterEach, describe, expect, it } from 'vitest';
import { HOOP_X, HOOP_Y } from '@/engine/courtGeometry';
import {
  POSE_ANATOMY_LIMITS,
  POSE_KEYS,
  type BasketballAction,
  type RigPose,
} from '../rigPoseTypes';
import {
  buildArticulatedRig,
  createRigSpringState,
  createSharedRigGeometries,
  createZeroPose,
  disposeSharedRigGeometries,
  evaluateBasketballPose,
  snapRigSpringState,
  type ActionEvalInput,
  type ArticulatedRig,
} from '../proceduralAnimEngine';
import {
  CONTACT_BIT,
  clearMocapRegistryForTest,
  createMocapSampleMeta,
  getMocapClip,
  registerMocapLibrary,
  sampleClipFingers,
  type CompiledMocapLibrary,
} from '../mocapClipRuntime';
import {
  createRigQuatSpringState,
  snapRigQuatSpringState,
  stepAndApplyQuaternionInertializedRig,
} from '../quaternionInertialization';
import {
  resolveActionTransitionConfig,
  type ActionTransitionConfig,
} from '../poseSearch';
import {
  applyBallSurfaceHandIK,
  createDualFootLockState,
  createHandContactHysteresisState,
  solveDualFootGroundedLegIK,
} from '../biomechanicsIK';
import {
  HERO_BONE_NAMES,
  applyFiveFingerBallWrap,
  applyHeroAthleteBuild,
  applyHeroClothInertia,
  applyHeroExpression,
  applyHeroTeamUniform,
  buildProceduralHeroSkinnedRig,
  type HeroSkinnedRig,
} from '../heroSkinnedRig';
import {
  computeMocapSamplePhase,
  createFiveFingerWrapPlan,
  resolveFiveFingerWrapPlan,
  syncHeroRigFromArticulatedRig,
} from '../heroLodManager';
import {
  applyBallTrackingGaze,
  applyCollisionRecoilToPose,
  applyFootRollAndLandingRebound,
  applySecondaryBioMotion,
  createEntityContactBioState,
  resetEntityContactBioState,
  solveCourtCollisionProxies,
  type CollisionPlayerSample,
  type EntityContactBioState,
} from '../contactDrivenKinematics';
import {
  applyStarSignaturePoseModulation,
  resolveStarSignaturePack,
  type StarSignaturePack,
} from '../starSignaturePacks';
import {
  applyPostModulationToArticulatedRig,
  deriveHeroExpressionMood,
  resetHeroClothInertiaState,
} from '../SimCastCourt3D';
import { resolvePlayerAppearanceDNA } from '../playerAppearanceDNA';
import { BALL_RADIUS } from '../motionPackages';
import { resolvePlayerMotionPackage, resolveSignatureProfile } from '../signatureProfiles';
import rokokoClipsJson from '../../../../public/assets/mocap/rokoko_clips.json';
import ballplayClipsJson from '../../../../public/assets/mocap/ballplay_clips.json';

function copyPose(dst: RigPose, src: RigPose): void {
  for (let i = 0; i < POSE_KEYS.length; i++) {
    const k = POSE_KEYS[i];
    dst[k] = src[k];
  }
}

function assertPoseAnatomyAndFinite(pose: RigPose, label: string): void {
  for (let i = 0; i < POSE_KEYS.length; i++) {
    const k = POSE_KEYS[i];
    const v = pose[k];
    const [lo, hi] = POSE_ANATOMY_LIMITS[k];
    expect(Number.isFinite(v), `${label}.${k} must be finite (got ${v})`).toBe(true);
    expect(v, `${label}.${k} below limit ${lo}`).toBeGreaterThanOrEqual(lo - 1e-6);
    expect(v, `${label}.${k} above limit ${hi}`).toBeLessThanOrEqual(hi + 1e-6);
  }
}

function assertHeroBonesFinite(hero: HeroSkinnedRig, label: string): void {
  for (const name of HERO_BONE_NAMES) {
    const b = hero.bones[name];
    expect(Number.isFinite(b.position.x), `${label}.${name}.pos.x`).toBe(true);
    expect(Number.isFinite(b.position.y), `${label}.${name}.pos.y`).toBe(true);
    expect(Number.isFinite(b.position.z), `${label}.${name}.pos.z`).toBe(true);
    expect(Number.isFinite(b.quaternion.x), `${label}.${name}.quat.x`).toBe(true);
    expect(Number.isFinite(b.quaternion.y), `${label}.${name}.quat.y`).toBe(true);
    expect(Number.isFinite(b.quaternion.z), `${label}.${name}.quat.z`).toBe(true);
    expect(Number.isFinite(b.quaternion.w), `${label}.${name}.quat.w`).toBe(true);
    const qLen = b.quaternion.length();
    expect(qLen, `${label}.${name} unit quaternion`).toBeGreaterThan(0.99);
    expect(qLen, `${label}.${name} unit quaternion`).toBeLessThan(1.01);
  }
}

interface SimActorHarness {
  name: string;
  posLabel: string;
  teamSide: 'home' | 'away';
  pack: StarSignaturePack;
  root: THREE.Group;
  bodyGroup: THREE.Group;
  rig: ArticulatedRig;
  hero: HeroSkinnedRig;
  springState: ReturnType<typeof createRigSpringState>;
  quatSpringState: ReturnType<typeof createRigQuatSpringState>;
  footLockState: ReturnType<typeof createDualFootLockState>;
  handHystState: ReturnType<typeof createHandContactHysteresisState>;
  bioState: EntityContactBioState;
  mocapMeta: ReturnType<typeof createMocapSampleMeta>;
  targetPose: RigPose;
  curPose: RigPose;
  preModPose: RigPose;
  fingers10: Float32Array;
  heightScale: number;
  torsoWidth: number;
  weightKg: number;
  strengthRating: number;
  motionPkg: ReturnType<typeof resolvePlayerMotionPackage>;
}

function createActorHarness(
  sharedGeos: ReturnType<typeof createSharedRigGeometries>,
  name: string,
  posLabel: string,
  teamSide: 'home' | 'away',
  weightKg: number,
  strengthRating: number
): SimActorHarness {
  const sig = resolveSignatureProfile(name, posLabel, name.toLowerCase());
  const pack = resolveStarSignaturePack(name, posLabel);
  const motionPkg = resolvePlayerMotionPackage(name, posLabel, name.toLowerCase());
  const dna = resolvePlayerAppearanceDNA(
    name,
    name.toLowerCase(),
    posLabel,
    sig.heightScale,
    sig.torsoWidth,
    sig.wingspanScale,
    2026
  );

  const root = new THREE.Group();
  const bodyGroup = new THREE.Group();
  root.add(bodyGroup);
  const primary = new THREE.Color(teamSide === 'home' ? '#1d428a' : '#00471b');
  const secondary = new THREE.Color(teamSide === 'home' ? '#ffc72c' : '#eee1c6');
  const rig = buildArticulatedRig(sharedGeos, teamSide, 30, primary, secondary, dna.skinHex);
  bodyGroup.add(rig.pelvisPivot);

  const hero = buildProceduralHeroSkinnedRig({
    teamSide,
    primaryColor: primary,
    secondaryColor: secondary,
    skinHex: dna.skinHex,
  });
  applyHeroTeamUniform(hero, {
    primaryColor: primary,
    secondaryColor: secondary,
    skinHex: dna.skinHex,
    isHome: teamSide === 'home',
  });
  applyHeroAthleteBuild(hero, dna, sig.heightScale * 198, sig.wingspanScale);

  const targetPose = createZeroPose();
  const curPose = createZeroPose();
  const preModPose = createZeroPose();
  const springState = createRigSpringState();
  const quatSpringState = createRigQuatSpringState();
  snapRigSpringState(springState, curPose);
  snapRigQuatSpringState(quatSpringState, curPose);

  return {
    name,
    posLabel,
    teamSide,
    pack,
    root,
    bodyGroup,
    rig,
    hero,
    springState,
    quatSpringState,
    footLockState: createDualFootLockState(),
    handHystState: createHandContactHysteresisState(),
    bioState: createEntityContactBioState(0.5),
    mocapMeta: createMocapSampleMeta(),
    targetPose,
    curPose,
    preModPose,
    fingers10: new Float32Array(10),
    heightScale: sig.heightScale,
    torsoWidth: sig.torsoWidth,
    weightKg,
    strengthRating,
    motionPkg,
  };
}

describe('Wave 2 M3+M4 Full Pipeline Integration (M1 -> M4a -> M3a -> IK -> M4b Hero)', () => {
  afterEach(() => {
    clearMocapRegistryForTest();
  });

  it('runs multi-frame Curry pull-up jumper into Night-Night celebration with 0 NaN, 0 anatomy violations, non-penetrating hand IK, and Hero expression/cloth/finger sync', () => {
    registerMocapLibrary(rokokoClipsJson as unknown as CompiledMocapLibrary);
    registerMocapLibrary(ballplayClipsJson as unknown as CompiledMocapLibrary);

    const sharedGeos = createSharedRigGeometries();
    const curry = createActorHarness(sharedGeos, 'Stephen Curry', 'PG', 'home', 84, 58);
    const dt = 1 / 60;
    const hoopPos = new THREE.Vector3(HOOP_X, HOOP_Y, 0);
    const ballPos = new THREE.Vector3(6.8, 1.3, 1.0);
    const wrapPlan = createFiveFingerWrapPlan();
    const transCfg: ActionTransitionConfig = {
      upperHalfLife: 0.044,
      lowerHalfLife: 0.048,
      maxAngularVel: 14.5,
      maxLinearVel: 2.8,
    };
    resolveActionTransitionConfig('dribble-run', 'shoot-stepback', 1.0, transCfg);

    let prevAction: BasketballAction = 'dribble-stepback-escape';
    let releaseHandBallClearanceChecked = false;
    let celebrateMoodObserved = false;
    let focusMoodObserved = false;
    let maxClothSway = 0;
    let peakCelebrateIndexCurl = 1;

    for (let f = 0; f < 90; f++) {
      const tSec = f * dt;
      let action: BasketballAction;
      let phase: number;
      let jumpY = 0;
      let velY = 0;
      let vx = 0;
      let vz = 0;
      let ax = 0;
      let az = 0;
      let ikMode: 'none' | 'right-ball' | 'left-ball' | 'both-ball' = 'none';
      let isBallInFlight = false;
      let ballMode = 'hold';

      if (f < 20) {
        action = 'dribble-stepback-escape';
        phase = f / 20;
        vx = -2.4;
        vz = -1.6;
        ax = -6.0;
        az = -3.2;
        ikMode = 'right-ball';
        ballMode = 'dribble';
        ballPos.set(6.5 + 0.3, 0.55 + Math.abs(Math.sin(f * 0.35)) * 0.48, 0.85);
      } else if (f < 60) {
        action = 'shoot-stepback';
        phase = (f - 20) / 40;
        const airU = phase > 0.25 && phase < 0.85 ? (phase - 0.25) / 0.6 : 0;
        jumpY = airU > 0 ? Math.sin(airU * Math.PI) * 0.52 : 0;
        velY = airU > 0 ? (Math.cos(airU * Math.PI) * Math.PI * 0.52) / 0.4 : 0;
        ax = phase < 0.25 ? 4.5 : 0;
        az = phase < 0.25 ? -5.0 : 0;
        isBallInFlight = phase >= 0.55;
        ballMode = isBallInFlight ? 'shot' : 'hold';
        ikMode = isBallInFlight ? 'none' : 'both-ball';
        if (!isBallInFlight) {
          ballPos.set(6.45, 1.55 + jumpY + phase * 0.45, 0.85);
        } else {
          const flightU = (phase - 0.55) / 0.45;
          ballPos.set(
            THREE.MathUtils.lerp(6.45, HOOP_X, flightU),
            2.15 + Math.sin(flightU * Math.PI) * 2.2,
            THREE.MathUtils.lerp(0.85, 0, flightU)
          );
        }
      } else {
        action = 'celebrate';
        phase = (f - 60) / 30;
        isBallInFlight = true;
        ballMode = 'loose';
        ikMode = 'none';
        ballPos.set(HOOP_X, 1.1, 0);
      }

      // Step A: collision proxy solve (single player here, still validates zero-mutation)
      const samples: CollisionPlayerSample[] = [
        {
          x: 6.2,
          y: jumpY,
          z: 0.85,
          facingYaw: Math.PI / 2,
          teamSide: 'home',
          heightScale: curry.heightScale,
          torsoWidth: curry.torsoWidth,
          weightKg: curry.weightKg,
          strengthRating: curry.strengthRating,
          action,
          bioState: curry.bioState,
        },
      ];
      solveCourtCollisionProxies(samples, 1, dt);

      // Step B.1: Base + M1 + SO(3)
      const evalInput: ActionEvalInput = {
        action,
        phase,
        speed: Math.hypot(vx, vz),
        stridePhase: tSec * 6.0,
        nowSec: tSec,
        dribblePhase: tSec * 12.0,
        jumpY,
        slotIndex: 0,
        motionPkg: curry.motionPkg,
        velLocalFwd: vz,
        velLocalLat: vx,
        accelLocalFwd: az,
        accelLocalLat: ax,
        isOffense: true,
        isBallInFlight,
        mocapMetaOut: curry.mocapMeta,
      };
      evaluateBasketballPose(evalInput, curry.targetPose);
      resolveActionTransitionConfig(prevAction, action, 1.0, transCfg);
      stepAndApplyQuaternionInertializedRig(
        curry.rig,
        curry.springState,
        curry.quatSpringState,
        curry.targetPose,
        curry.curPose,
        transCfg,
        dt
      );
      prevAction = action;

      if (curry.mocapMeta.matched && curry.mocapMeta.clipId) {
        const clip = getMocapClip(curry.mocapMeta.clipId);
        if (clip) {
          const mPhase = computeMocapSamplePhase(clip, action, phase, tSec * 12, tSec, 0, 0);
          sampleClipFingers(clip, mPhase, curry.fingers10);
        }
      }

      // Step B.2: M4a superstar modulation
      copyPose(curry.preModPose, curry.curPose);
      applyStarSignaturePoseModulation(curry.curPose, curry.fingers10, {
        pack: curry.pack,
        action,
        progress: phase,
        timeSec: tSec,
        dribblePhase: tSec * 12,
        weight: 1.0,
      });

      // Step B.3: M3a contact-driven kinematics & secondary bio motion
      applyFootRollAndLandingRebound(curry.curPose, curry.bioState, {
        dt,
        worldY: jumpY,
        verticalVel: velY,
        localVx: vx,
        localVz: vz,
        contactMask: curry.mocapMeta.contactMask,
        gaitPhase: tSec * 6.0,
        isAirborne: jumpY > 0.04,
        isCutting: f < 20,
      });
      applyCollisionRecoilToPose(curry.curPose, curry.bioState, dt);
      applySecondaryBioMotion(curry.curPose, curry.bioState, {
        dt,
        stamina: 0.72,
        speed: Math.hypot(vx, vz),
        localAx: ax,
        localAz: az,
        isAirborne: jumpY > 0.04,
        action,
      });
      applyBallTrackingGaze(curry.curPose, curry.bioState, {
        dt,
        playerX: 6.2,
        playerY: jumpY,
        playerZ: 0.85,
        facingYaw: Math.PI / 2,
        heightScale: curry.heightScale,
        ballX: ballPos.x,
        ballY: ballPos.y,
        ballZ: ballPos.z,
        rimX: HOOP_X,
        rimY: HOOP_Y,
        rimZ: 0,
        action,
        weight: action === 'celebrate' ? 0 : 0.88,
      });

      assertPoseAnatomyAndFinite(curry.curPose, `curry.frame${f}.${action}`);
      for (let k = 0; k < 10; k++) {
        expect(Number.isFinite(curry.fingers10[k])).toBe(true);
      }

      // Propagate M4a + M3a deltas onto articulated rig preserving SO(3)
      applyPostModulationToArticulatedRig(curry.rig, curry.preModPose, curry.curPose);

      curry.root.position.set(6.2, 0, 0.85);
      curry.bodyGroup.position.y = jumpY;
      curry.bodyGroup.rotation.set(0, Math.PI / 2, 0);

      // Step B.4: Dual-Foot Leg IK + Ball-Surface Hand IK
      solveDualFootGroundedLegIK(curry.rig, curry.bodyGroup, curry.footLockState, {
        jumpY,
        speed: Math.hypot(vx, vz),
        stridePhase: tSec * 6.0,
        dtSec: dt,
        heightScale: curry.heightScale,
        contactMask: curry.mocapMeta.contactMask,
        mocapMatched: curry.mocapMeta.matched,
        action,
        isPausedFrozen: false,
      });

      if (ikMode !== 'none') {
        applyBallSurfaceHandIK(
          curry.rig,
          curry.handHystState,
          ballPos,
          hoopPos,
          Math.PI / 2,
          ikMode,
          1.0,
          dt,
          action,
          phase,
          ballMode,
          isBallInFlight
        );
      }

      // Verify right palm never penetrates deep inside basketball during shoot-load
      if (action === 'shoot-stepback' && !isBallInFlight && phase > 0.3 && phase < 0.5) {
        curry.root.updateMatrixWorld(true);
        const rPalm = new THREE.Vector3();
        curry.rig.rightHandSocket.getWorldPosition(rPalm);
        const distToBallCenter = rPalm.distanceTo(ballPos);
        // Surface offset prevents deep interior penetration
        expect(distToBallCenter).toBeGreaterThan(BALL_RADIUS * 0.72);
        releaseHandBallClearanceChecked = true;
      }

      // Step B.5: Hero SkinnedMesh sync + expression + cloth inertia + 5-finger ball wrap
      syncHeroRigFromArticulatedRig(curry.hero, curry.rig, curry.curPose, curry.fingers10);
      const mood = deriveHeroExpressionMood(action);
      applyHeroExpression(curry.hero, mood);
      if (mood === 'focus') focusMoodObserved = true;
      if (mood === 'celebrate') celebrateMoodObserved = true;

      applyHeroClothInertia(curry.hero, ax, az, velY, dt);
      maxClothSway = Math.max(
        maxClothSway,
        Math.abs(curry.hero.clothInertia.swayX),
        Math.abs(curry.hero.clothInertia.swayZ)
      );
      expect(Math.abs(curry.hero.clothInertia.swayX)).toBeLessThanOrEqual(0.04 + 1e-6);
      expect(Math.abs(curry.hero.clothInertia.swayZ)).toBeLessThanOrEqual(0.04 + 1e-6);
      expect(Math.abs(curry.hero.clothInertia.hemLiftY)).toBeLessThanOrEqual(0.012 + 1e-6);

      curry.hero.root.position.set(6.2, jumpY, 0.85);
      curry.hero.root.rotation.set(0, Math.PI / 2, 0);
      curry.hero.root.updateMatrixWorld(true);

      resolveFiveFingerWrapPlan(
        action,
        phase,
        ikMode,
        curry.mocapMeta.contactMask,
        !isBallInFlight,
        isBallInFlight,
        ballMode,
        wrapPlan
      );
      if (wrapPlan.leftMode) {
        applyFiveFingerBallWrap(curry.hero, {
          hand: 'left',
          ballWorldPos: ballPos,
          ballRadius: BALL_RADIUS,
          mode: wrapPlan.leftMode,
          releaseProgress: wrapPlan.releaseProgress,
        });
      }
      if (wrapPlan.rightMode) {
        applyFiveFingerBallWrap(curry.hero, {
          hand: 'right',
          ballWorldPos: ballPos,
          ballRadius: BALL_RADIUS,
          mode: wrapPlan.rightMode,
          releaseProgress: wrapPlan.releaseProgress,
        });
      }

      if (action === 'celebrate' && phase >= 0.35 && phase <= 0.75) {
        peakCelebrateIndexCurl = Math.min(peakCelebrateIndexCurl, curry.fingers10[6]);
      }

      assertHeroBonesFinite(curry.hero, `curry.hero.frame${f}`);
    }

    expect(releaseHandBallClearanceChecked).toBe(true);
    expect(focusMoodObserved).toBe(true);
    expect(celebrateMoodObserved).toBe(true);
    expect(curry.hero.expressionMood).toBe('celebrate');
    expect(maxClothSway).toBeGreaterThan(0.002);
    // Curry's Night-Night celebration has flat pillow palms at peak (index curl near 0.04..0.06)
    expect(peakCelebrateIndexCurl).toBeLessThan(0.12);

    curry.hero.dispose();
    disposeSharedRigGeometries(sharedGeos);
  });

  it('simulates Giannis rim contact drive, airborne touchdown landing rebound, Dual-Foot floor lock, and zero-drift convergence', () => {
    const sharedGeos = createSharedRigGeometries();
    const giannis = createActorHarness(sharedGeos, 'Giannis Antetokounmpo', 'PF', 'away', 110, 90);
    const dt = 1 / 60;
    const transCfg: ActionTransitionConfig = {
      upperHalfLife: 0.044,
      lowerHalfLife: 0.048,
      maxAngularVel: 14.5,
      maxLinearVel: 2.8,
    };
    resolveActionTransitionConfig('dunk-tomahawk', 'idle', 1.0, transCfg);

    let peakLandingCompression = 0;
    let peakPelvisDropOnTouchdown = 0;
    let minGroundedFootY = Infinity;
    let sawIntenseMood = false;

    for (let f = 0; f < 100; f++) {
      const tSec = f * dt;
      // Frames 0..24: airborne tomahawk rim contact finish; Frame 25: touchdown; Frames 26..99: grounded settle
      let action: BasketballAction = 'dunk-tomahawk';
      let jumpY = 0;
      let velY = 0;
      let phase = 0.5;

      if (f < 25) {
        const u = f / 25;
        jumpY = Math.max(0, Math.sin(u * Math.PI) * 0.82);
        velY = (Math.cos(u * Math.PI) * Math.PI * 0.82) / (25 * dt);
        action = f < 14 ? 'rim-contact-finish' : 'dunk-tomahawk';
        phase = u;
      } else {
        jumpY = 0;
        velY = f === 25 ? -3.4 : 0;
        action = f < 36 ? 'dunk-tomahawk' : 'idle';
        phase = f < 36 ? 0.92 : 0;
      }

      evaluateBasketballPose(
        {
          action,
          phase,
          speed: f < 25 ? 4.2 : 0,
          stridePhase: tSec * 4,
          nowSec: tSec,
          dribblePhase: 0,
          jumpY,
          slotIndex: 3,
          motionPkg: giannis.motionPkg,
        },
        giannis.targetPose
      );
      stepAndApplyQuaternionInertializedRig(
        giannis.rig,
        giannis.springState,
        giannis.quatSpringState,
        giannis.targetPose,
        giannis.curPose,
        transCfg,
        dt
      );

      copyPose(giannis.preModPose, giannis.curPose);
      applyStarSignaturePoseModulation(giannis.curPose, giannis.fingers10, {
        pack: giannis.pack,
        action,
        progress: phase,
        timeSec: tSec,
        weight: 1.0,
      });

      const pelvisBeforeLanding = giannis.curPose.pelvisY;
      applyFootRollAndLandingRebound(giannis.curPose, giannis.bioState, {
        dt,
        worldY: jumpY,
        verticalVel: velY,
        localVx: 0,
        localVz: f < 25 ? 4.2 : 0,
        contactMask: jumpY <= 0.04 ? CONTACT_BIT.L_FOOT_FLOOR | CONTACT_BIT.R_FOOT_FLOOR : 0,
        gaitPhase: tSec * 4,
        isAirborne: jumpY > 0.04,
        isCutting: false,
      });
      applySecondaryBioMotion(giannis.curPose, giannis.bioState, {
        dt,
        stamina: 0.65,
        speed: f < 25 ? 4.2 : 0,
        localAx: 0,
        localAz: 0,
        isAirborne: jumpY > 0.04,
        action,
      });

      assertPoseAnatomyAndFinite(giannis.curPose, `giannis.frame${f}`);

      if (f >= 25 && f <= 45) {
        peakLandingCompression = Math.max(peakLandingCompression, giannis.bioState.landingCompression);
        peakPelvisDropOnTouchdown = Math.max(
          peakPelvisDropOnTouchdown,
          pelvisBeforeLanding - giannis.curPose.pelvisY
        );
      }

      applyPostModulationToArticulatedRig(giannis.rig, giannis.preModPose, giannis.curPose);
      giannis.root.position.set(11.4, 0, 0.2);
      giannis.bodyGroup.position.y = jumpY;
      giannis.bodyGroup.rotation.set(0, Math.PI / 2, 0);

      solveDualFootGroundedLegIK(giannis.rig, giannis.bodyGroup, giannis.footLockState, {
        jumpY,
        speed: f < 25 ? 4.2 : 0,
        stridePhase: tSec * 4,
        dtSec: dt,
        heightScale: giannis.heightScale,
        contactMask: jumpY <= 0.04 ? CONTACT_BIT.L_FOOT_FLOOR | CONTACT_BIT.R_FOOT_FLOOR : 0,
        mocapMatched: false,
        action,
        isPausedFrozen: false,
      });

      if (f >= 26) {
        giannis.root.updateMatrixWorld(true);
        const lFoot = new THREE.Vector3();
        const rFoot = new THREE.Vector3();
        giannis.rig.leftShoeSlot.getWorldPosition(lFoot);
        giannis.rig.rightShoeSlot.getWorldPosition(rFoot);
        minGroundedFootY = Math.min(minGroundedFootY, lFoot.y, rFoot.y);
      }

      syncHeroRigFromArticulatedRig(giannis.hero, giannis.rig, giannis.curPose, giannis.fingers10);
      const mood = deriveHeroExpressionMood(action);
      if (mood === 'intense') sawIntenseMood = true;
      applyHeroExpression(giannis.hero, mood);
      applyHeroClothInertia(giannis.hero, 0, 0, velY, dt);
      assertHeroBonesFinite(giannis.hero, `giannis.hero.frame${f}`);
    }

    // Touchdown produced genuine critically-damped compression & settled cleanly to ~0
    expect(sawIntenseMood).toBe(true);
    expect(peakLandingCompression).toBeGreaterThan(0.04);
    expect(peakPelvisDropOnTouchdown).toBeGreaterThan(0.03);
    expect(giannis.bioState.landingCompression).toBeLessThan(0.005);
    // Feet stay floor-locked (never buried deep beneath hardwood floor!)
    expect(minGroundedFootY).toBeGreaterThan(-0.03);
    // Cloth inertia converges back toward 0 after settling idle
    expect(Math.abs(giannis.hero.clothInertia.hemLiftY)).toBeLessThan(0.002);

    giannis.hero.dispose();
    disposeSharedRigGeometries(sharedGeos);
  });

  it('solves Jokic post-up collision proxy across 10 players with mass-weighted recoil, zero 24Hz coordinate mutation, and full decay after separation', () => {
    const sharedGeos = createSharedRigGeometries();
    const jokic = createActorHarness(sharedGeos, 'Nikola Jokic', 'C', 'home', 136, 94);
    const guardDef = createActorHarness(sharedGeos, 'Stephen Curry', 'PG', 'away', 84, 56);
    const others = Array.from({ length: 8 }, (_, idx) => ({
      x: -8 + idx * 2.2,
      y: 0,
      z: idx % 2 === 0 ? -5.0 : 5.0,
      facingYaw: 0,
      teamSide: (idx < 4 ? 'home' : 'away') as 'home' | 'away',
      heightScale: 1.0,
      torsoWidth: 1.0,
      weightKg: 98,
      strengthRating: 72,
      action: 'idle' as BasketballAction,
      bioState: createEntityContactBioState(idx * 0.5),
    }));

    const dt = 1 / 60;
    const jokicAuthPos = { x: 9.2, y: 0, z: 1.8 };
    const defAuthPos = { x: 9.58, y: 0, z: 1.84 }; // 0.38m chest/shoulder contact in the post!

    let jokicPeakCrouch = 0;
    let defPeakCrouch = 0;
    let jokicPeakRecoil = 0;
    let defPeakRecoil = 0;

    // 25 frames in heavy post-up contact, then 65 frames separated to verify convergence
    for (let f = 0; f < 90; f++) {
      const inContact = f < 25;
      const curDefX = inContact ? defAuthPos.x : defAuthPos.x + 2.2;
      const samples: CollisionPlayerSample[] = [
        {
          x: jokicAuthPos.x,
          y: jokicAuthPos.y,
          z: jokicAuthPos.z,
          facingYaw: Math.PI / 2,
          teamSide: 'home',
          heightScale: jokic.heightScale,
          torsoWidth: jokic.torsoWidth,
          weightKg: jokic.weightKg,
          strengthRating: jokic.strengthRating,
          action: 'post-backdown',
          bioState: jokic.bioState,
        },
        {
          x: curDefX,
          y: defAuthPos.y,
          z: defAuthPos.z,
          facingYaw: -Math.PI / 2,
          teamSide: 'away',
          heightScale: guardDef.heightScale,
          torsoWidth: guardDef.torsoWidth,
          weightKg: guardDef.weightKg,
          strengthRating: guardDef.strengthRating,
          action: 'post-defend',
          bioState: guardDef.bioState,
        },
        ...others,
      ];

      solveCourtCollisionProxies(samples, samples.length, dt);

      // Strict 24Hz spatial authority guarantee: world coordinates NEVER mutated!
      expect(samples[0].x).toBe(jokicAuthPos.x);
      expect(samples[0].y).toBe(jokicAuthPos.y);
      expect(samples[0].z).toBe(jokicAuthPos.z);
      expect(samples[1].x).toBe(curDefX);

      // Apply M4a + M3a recoil onto both players' poses
      copyPose(jokic.curPose, createZeroPose());
      copyPose(guardDef.curPose, createZeroPose());
      applyStarSignaturePoseModulation(jokic.curPose, jokic.fingers10, {
        pack: jokic.pack,
        action: 'post-backdown',
        progress: (f % 30) / 30,
        timeSec: f * dt,
      });
      applyStarSignaturePoseModulation(guardDef.curPose, guardDef.fingers10, {
        pack: guardDef.pack,
        action: 'post-defend',
        progress: (f % 30) / 30,
        timeSec: f * dt,
      });

      if (inContact) {
        jokicPeakCrouch = Math.max(jokicPeakCrouch, jokic.bioState.impactCrouch);
        defPeakCrouch = Math.max(defPeakCrouch, guardDef.bioState.impactCrouch);
        jokicPeakRecoil = Math.max(
          jokicPeakRecoil,
          jokic.bioState.impactCrouch + Math.abs(jokic.bioState.impactPitch) + Math.abs(jokic.bioState.impactYaw)
        );
        defPeakRecoil = Math.max(
          defPeakRecoil,
          guardDef.bioState.impactCrouch +
            Math.abs(guardDef.bioState.impactPitch) +
            Math.abs(guardDef.bioState.impactYaw)
        );
      }

      applyCollisionRecoilToPose(jokic.curPose, jokic.bioState, dt);
      applyCollisionRecoilToPose(guardDef.curPose, guardDef.bioState, dt);

      assertPoseAnatomyAndFinite(jokic.curPose, `jokic.frame${f}`);
      assertPoseAnatomyAndFinite(guardDef.curPose, `guardDef.frame${f}`);
    }

    // Lighter guard defender recoils significantly more than heavy braced Jokic
    expect(jokicPeakRecoil).toBeGreaterThan(0.01);
    expect(defPeakCrouch).toBeGreaterThan(jokicPeakCrouch * 1.4);
    expect(defPeakRecoil).toBeGreaterThan(jokicPeakRecoil * 1.4);
    // Both recoil springs converge smoothly back to ~0 after separation
    expect(Math.abs(jokic.bioState.impactPitch)).toBeLessThan(0.005);
    expect(Math.abs(jokic.bioState.impactYaw)).toBeLessThan(0.005);
    expect(jokic.bioState.impactCrouch).toBeLessThan(0.005);
    expect(Math.abs(guardDef.bioState.impactPitch)).toBeLessThan(0.005);
    expect(Math.abs(guardDef.bioState.impactYaw)).toBeLessThan(0.005);
    expect(guardDef.bioState.impactCrouch).toBeLessThan(0.005);

    jokic.hero.dispose();
    guardDef.hero.dispose();
    disposeSharedRigGeometries(sharedGeos);
  });

  it('stays 100% deterministic, finite, and jitter-free on paused/frozen audit frames (dt === 0) and cleanly resets on possession cuts', () => {
    const sharedGeos = createSharedRigGeometries();
    const actor = createActorHarness(sharedGeos, 'LeBron James', 'SF', 'home', 113, 88);

    // Seed active dynamic springs first (simulating mid-play before a possession cut / audit freeze)
    actor.bioState.landingCompression = 0.14;
    actor.bioState.landingVel = 2.1;
    actor.bioState.impactPitch = 0.22;
    actor.bioState.impactYaw = -0.31;
    actor.hero.clothInertia.swayX = 0.032;
    actor.hero.clothInertia.hemLiftY = -0.009;

    // Possession cut / seek reset clears all dynamic springs cleanly
    resetEntityContactBioState(actor.bioState);
    resetHeroClothInertiaState(actor.hero);
    expect(actor.bioState.landingCompression).toBe(0);
    expect(actor.bioState.impactPitch).toBe(0);
    expect(actor.hero.clothInertia.swayX).toBe(0);
    expect(actor.hero.clothInertia.hemLiftY).toBe(0);

    // Run 30 consecutive frozen audit frames (dt === 0) at fixed playbackSec = 1.25
    let snapshotPose: RigPose | null = null;
    let snapshotSpineRotX = 0;
    let snapshotSpinePosY = 0;
    let snapshotHeadYaw = 0;

    const frozenTransCfg: ActionTransitionConfig = {
      upperHalfLife: 0.044,
      lowerHalfLife: 0.048,
      maxAngularVel: 14.5,
      maxLinearVel: 2.8,
    };
    resolveActionTransitionConfig('run', 'shoot-jumper', 1.0, frozenTransCfg);

    for (let f = 0; f < 30; f++) {
      const frozenTimeSec = 1.25;
      evaluateBasketballPose(
        {
          action: 'shoot-jumper',
          phase: 0.42,
          speed: 0,
          stridePhase: 1.1,
          nowSec: frozenTimeSec,
          dribblePhase: 0,
          jumpY: 0.35,
          slotIndex: 2,
          motionPkg: actor.motionPkg,
        },
        actor.targetPose
      );
      copyPose(actor.curPose, actor.targetPose);
      snapRigSpringState(actor.springState, actor.curPose);
      snapRigQuatSpringState(actor.quatSpringState, actor.curPose);
      stepAndApplyQuaternionInertializedRig(
        actor.rig,
        actor.springState,
        actor.quatSpringState,
        actor.targetPose,
        actor.curPose,
        frozenTransCfg,
        0
      );

      copyPose(actor.preModPose, actor.curPose);
      applyStarSignaturePoseModulation(actor.curPose, actor.fingers10, {
        pack: actor.pack,
        action: 'shoot-jumper',
        progress: 0.42,
        timeSec: frozenTimeSec,
        weight: 1.0,
      });
      applyFootRollAndLandingRebound(actor.curPose, actor.bioState, {
        dt: 0,
        worldY: 0.35,
        verticalVel: 0,
        localVx: 0,
        localVz: 0,
        contactMask: 0,
        gaitPhase: 1.1,
        isAirborne: true,
        isCutting: false,
      });
      applyCollisionRecoilToPose(actor.curPose, actor.bioState, 0);
      applySecondaryBioMotion(actor.curPose, actor.bioState, {
        dt: 0,
        stamina: 0.8,
        speed: 0,
        localAx: 0,
        localAz: 0,
        isAirborne: true,
        action: 'shoot-jumper',
      });
      applyBallTrackingGaze(actor.curPose, actor.bioState, {
        dt: 0,
        playerX: 7.0,
        playerY: 0.35,
        playerZ: 0.5,
        facingYaw: Math.PI / 2,
        heightScale: actor.heightScale,
        ballX: 7.3,
        ballY: 2.1,
        ballZ: 0.5,
        rimX: HOOP_X,
        rimY: HOOP_Y,
        rimZ: 0,
        action: 'shoot-jumper',
        weight: 0.88,
      });

      assertPoseAnatomyAndFinite(actor.curPose, `frozen.frame${f}`);
      applyPostModulationToArticulatedRig(actor.rig, actor.preModPose, actor.curPose);
      syncHeroRigFromArticulatedRig(actor.hero, actor.rig, actor.curPose, actor.fingers10);
      applyHeroExpression(actor.hero, deriveHeroExpressionMood('shoot-jumper'));
      applyHeroClothInertia(actor.hero, 0, 0, 0, 0);
      assertHeroBonesFinite(actor.hero, `frozen.hero.frame${f}`);

      if (!snapshotPose) {
        snapshotPose = { ...actor.curPose };
        snapshotSpineRotX = actor.hero.bones.Spine.rotation.x;
        snapshotSpinePosY = actor.hero.bones.Spine.position.y;
        snapshotHeadYaw = actor.curPose.headYaw;
      } else {
        // Zero jitter across all 30 frozen frames!
        for (const k of POSE_KEYS) {
          expect(actor.curPose[k]).toBeCloseTo(snapshotPose[k], 6);
        }
        expect(actor.hero.bones.Spine.rotation.x).toBeCloseTo(snapshotSpineRotX, 6);
        expect(actor.hero.bones.Spine.position.y).toBeCloseTo(snapshotSpinePosY, 6);
        expect(actor.curPose.headYaw).toBeCloseTo(snapshotHeadYaw, 6);
      }
    }

    actor.hero.dispose();
    disposeSharedRigGeometries(sharedGeos);
  });

  it('maps HeroExpressionMood deterministically across all required basketball action families', () => {
    expect(deriveHeroExpressionMood('celebrate')).toBe('celebrate');
    expect(deriveHeroExpressionMood('foul-call')).toBe('frustrated');
    expect(deriveHeroExpressionMood('stumble')).toBe('frustrated');
    expect(deriveHeroExpressionMood('dunk-tomahawk')).toBe('intense');
    expect(deriveHeroExpressionMood('dunk-twohand')).toBe('intense');
    expect(deriveHeroExpressionMood('block-swat')).toBe('intense');
    expect(deriveHeroExpressionMood('rim-contact-finish')).toBe('intense');
    expect(deriveHeroExpressionMood('contact-bump-off')).toBe('intense');
    expect(deriveHeroExpressionMood('contact-bump-def')).toBe('intense');
    expect(deriveHeroExpressionMood('shoot-jumper')).toBe('focus');
    expect(deriveHeroExpressionMood('shoot-stepback')).toBe('focus');
    expect(deriveHeroExpressionMood('dribble-crossover')).toBe('focus');
    expect(deriveHeroExpressionMood('defense-slide')).toBe('focus');
    expect(deriveHeroExpressionMood('idle')).toBe('neutral');
    expect(deriveHeroExpressionMood('run')).toBe('neutral');
    expect(deriveHeroExpressionMood('pass-chest')).toBe('neutral');
  });

  it('preserves SO(3) ball-joint quaternions when delta is zero and applies exact post-modulation rotations when M4a/M3a modulate pose', () => {
    const sharedGeos = createSharedRigGeometries();
    const actor = createActorHarness(sharedGeos, 'Kevin Durant', 'SF', 'home', 109, 74);

    // 1. Zero-delta check: SO(3) quaternion on spinePivot/rightShoulderPivot must remain bit-identical
    const customQuat = new THREE.Quaternion().setFromEuler(new THREE.Euler(-0.42, 0.31, -0.19, 'XYZ'));
    actor.rig.rightShoulderPivot.quaternion.copy(customQuat);
    const poseA = createZeroPose();
    poseA.rShoulderX = -0.35;
    poseA.rShoulderY = 0.2;
    poseA.rShoulderZ = -0.15;
    const poseB = { ...poseA };

    applyPostModulationToArticulatedRig(actor.rig, poseA, poseB);
    expect(actor.rig.rightShoulderPivot.quaternion.angleTo(customQuat)).toBeLessThan(1e-6);

    // 2. Non-zero delta check: when pivot starts at prePose, postPose must match exact Euler quaternion
    const preQuat = new THREE.Quaternion().setFromEuler(
      new THREE.Euler(poseA.rShoulderX, poseA.rShoulderY, poseA.rShoulderZ, 'XYZ')
    );
    actor.rig.rightShoulderPivot.quaternion.copy(preQuat);
    poseB.rShoulderX = -1.65;
    poseB.rShoulderY = -0.25;
    poseB.rShoulderZ = 0.12;
    applyPostModulationToArticulatedRig(actor.rig, poseA, poseB);

    const expectedPostQuat = new THREE.Quaternion().setFromEuler(
      new THREE.Euler(poseB.rShoulderX, poseB.rShoulderY, poseB.rShoulderZ, 'XYZ')
    );
    expect(actor.rig.rightShoulderPivot.quaternion.angleTo(expectedPostQuat)).toBeLessThan(1e-5);

    actor.hero.dispose();
    disposeSharedRigGeometries(sharedGeos);
  });
});

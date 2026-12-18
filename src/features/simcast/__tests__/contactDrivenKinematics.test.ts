import { describe, expect, it } from 'vitest';
import {
  applyBallTrackingGaze,
  applyCollisionRecoilToPose,
  applyFootRollAndLandingRebound,
  applySecondaryBioMotion,
  clampRigPoseToAnatomyLimits,
  createEntityContactBioState,
  resetEntityContactBioState,
  solveCourtCollisionProxies,
  type CollisionPlayerSample,
} from '../contactDrivenKinematics';
import { CONTACT_BIT } from '../mocapClipRuntime';
import {
  POSE_ANATOMY_LIMITS,
  auditPoseAnatomyBounds,
  createZeroPose,
  resetPose,
} from '../rigPoseTypes';

describe('M3a Contact-Driven Kinematics & Secondary Organic Motion', () => {
  it('initializes and cleanly resets EntityContactBioState on possession cuts / teleports', () => {
    const bio = createEntityContactBioState(1.2);
    expect(bio.breathPhase).toBeCloseTo(1.2, 5);
    expect(bio.landingCompression).toBe(0);
    expect(bio.initialized).toBe(false);

    // Excite dynamic channels
    bio.wasAirborne = true;
    bio.landingCompression = 0.11;
    bio.landingVel = 1.4;
    bio.prevVx = 3.2;
    bio.prevVz = 4.5;
    bio.gazeYaw = 0.5;
    bio.gazePitch = -0.25;
    bio.impactYaw = 0.28;
    bio.impactCrouch = 0.08;
    bio.impactArmWardL = 0.2;
    bio.impactArmWardR = 0.15;
    bio.initialized = true;

    resetEntityContactBioState(bio);

    expect(bio.wasAirborne).toBe(false);
    expect(bio.initialized).toBe(false);
    expect(bio.landingCompression).toBe(0);
    expect(bio.landingVel).toBe(0);
    expect(bio.prevVx).toBe(0);
    expect(bio.prevVz).toBe(0);
    expect(bio.gazeYaw).toBe(0);
    expect(bio.gazePitch).toBe(0);
    expect(bio.impactYaw).toBe(0);
    expect(bio.impactCrouch).toBe(0);
    expect(bio.impactArmWardL).toBe(0);
    expect(bio.impactArmWardR).toBe(0);
  });

  it('produces landing compression proportional to drop velocity and smoothly rebounds back to 0', () => {
    const runLandingSim = (dropVel: number) => {
      const bio = createEntityContactBioState();
      const pose = createZeroPose();

      // Airborne frame just prior to touchdown
      applyFootRollAndLandingRebound(pose, bio, {
        dt: 1 / 60,
        worldY: 0.35,
        verticalVel: dropVel,
        localVx: 0,
        localVz: 0,
        contactMask: 0,
        gaitPhase: 0,
        isAirborne: true,
        isCutting: false,
      });

      let peakCompression = 0;
      let peakPelvisDrop = 0;
      let peakKneeFlex = 0;
      let peakAnkleDorsi = 0;
      let peakSpineAbsorb = 0;
      let minCompressionAfterTouchdown = Infinity;

      // Simulate 1.2s (72 frames @ 60Hz) on ground after touchdown
      for (let f = 0; f < 72; f++) {
        resetPose(pose);
        applyFootRollAndLandingRebound(pose, bio, {
          dt: 1 / 60,
          worldY: 0,
          verticalVel: f === 0 ? dropVel : 0,
          localVx: 0,
          localVz: 0,
          contactMask: CONTACT_BIT.L_FOOT_FLOOR | CONTACT_BIT.R_FOOT_FLOOR,
          gaitPhase: 0,
          isAirborne: false,
          isCutting: false,
        });
        expect(auditPoseAnatomyBounds(pose)).toHaveLength(0);
        peakCompression = Math.max(peakCompression, bio.landingCompression);
        peakPelvisDrop = Math.max(peakPelvisDrop, -pose.pelvisY);
        peakKneeFlex = Math.max(peakKneeFlex, pose.lKneeX - 0.06);
        peakAnkleDorsi = Math.max(peakAnkleDorsi, -pose.lAnkleX);
        peakSpineAbsorb = Math.max(peakSpineAbsorb, pose.spinePitch);
        minCompressionAfterTouchdown = Math.min(minCompressionAfterTouchdown, bio.landingCompression);
      }

      return {
        peakCompression,
        peakPelvisDrop,
        peakKneeFlex,
        peakAnkleDorsi,
        peakSpineAbsorb,
        finalCompression: bio.landingCompression,
        minCompressionAfterTouchdown,
      };
    };

    const softHop = runLandingSim(-1.4);
    const heavyDunk = runLandingSim(-5.2);

    // Proportional to drop velocity
    expect(heavyDunk.peakCompression).toBeGreaterThan(softHop.peakCompression * 2.2);
    expect(heavyDunk.peakPelvisDrop).toBeGreaterThan(softHop.peakPelvisDrop * 2.2);
    expect(heavyDunk.peakKneeFlex).toBeGreaterThan(softHop.peakKneeFlex * 2.0);
    expect(heavyDunk.peakAnkleDorsi).toBeGreaterThan(softHop.peakAnkleDorsi * 2.0);
    expect(heavyDunk.peakSpineAbsorb).toBeGreaterThan(softHop.peakSpineAbsorb * 2.0);

    // Smooth critically-damped rebound back near 0 without ringing below 0
    expect(heavyDunk.minCompressionAfterTouchdown).toBeGreaterThanOrEqual(0);
    expect(heavyDunk.finalCompression).toBeLessThan(0.004);
    expect(softHop.finalCompression).toBeLessThan(0.002);
  });

  it('generates distinct 3-phase foot roll (heel strike -> midstance -> toe-off) and lateral cut ankle bite', () => {
    const samplePhase = (uNormalized: number) => {
      const bio = createEntityContactBioState();
      const pose = createZeroPose();
      applyFootRollAndLandingRebound(pose, bio, {
        dt: 1 / 60,
        worldY: 0,
        verticalVel: 0,
        localVx: 0,
        localVz: 4.6,
        contactMask: 0,
        gaitPhase: uNormalized * Math.PI * 2,
        isAirborne: false,
        isCutting: false,
      });
      expect(auditPoseAnatomyBounds(pose)).toHaveLength(0);
      return pose;
    };

    const heelStrike = samplePhase(0.05);
    const midstance = samplePhase(0.24);
    const toeOff = samplePhase(0.45);

    // Phase 1: Heel Strike -> ankle dorsiflexed (< 0), toes slightly lifted (<= 0)
    expect(heelStrike.lAnkleX).toBeLessThan(-0.10);
    expect(heelStrike.lToeX).toBeLessThan(0);

    // Phase 2: Midstance -> sole flat (toe near 0, ankle near neutral)
    expect(Math.abs(midstance.lToeX)).toBeLessThan(0.05);
    expect(midstance.lAnkleX).toBeGreaterThan(heelStrike.lAnkleX);
    expect(midstance.lAnkleX).toBeLessThan(toeOff.lAnkleX);

    // Phase 3: Forefoot Toe-Off -> ankle plantarflexed (> 0) and forefoot/toe strongly rolled (> 0.25)
    expect(toeOff.lAnkleX).toBeGreaterThan(0.18);
    expect(toeOff.lToeX).toBeGreaterThan(0.30);

    // Stationary or airborne should not apply gait foot roll
    const idleBio = createEntityContactBioState();
    const idlePose = createZeroPose();
    applyFootRollAndLandingRebound(idlePose, idleBio, {
      dt: 1 / 60,
      worldY: 0,
      verticalVel: 0,
      localVx: 0,
      localVz: 0.1,
      contactMask: 0,
      gaitPhase: 0.45 * Math.PI * 2,
      isAirborne: false,
      isCutting: false,
    });
    expect(idlePose.lToeX).toBe(0);
    expect(idlePose.lAnkleX).toBe(0);

    // Lateral cut ankle bite & counter-lean (right cut vs left cut are symmetric opposites)
    const runLateralCut = (localVx: number) => {
      const bio = createEntityContactBioState();
      const pose = createZeroPose();
      for (let f = 0; f < 10; f++) {
        resetPose(pose);
        applyFootRollAndLandingRebound(pose, bio, {
          dt: 1 / 60,
          worldY: 0,
          verticalVel: 0,
          localVx,
          localVz: 1.0,
          contactMask: CONTACT_BIT.L_FOOT_FLOOR | CONTACT_BIT.R_FOOT_FLOOR,
          gaitPhase: f * 0.2,
          isAirborne: false,
          isCutting: true,
        });
      }
      expect(auditPoseAnatomyBounds(pose)).toHaveLength(0);
      return pose;
    };

    const cutRight = runLateralCut(3.4);
    const cutLeft = runLateralCut(-3.4);

    // Cutting right (+X): pelvis leans into +X (pelvisRoll < 0), ankles counter-roll +Z to bite hardwood
    expect(cutRight.pelvisRoll).toBeLessThan(-0.06);
    expect(cutRight.lAnkleZ).toBeGreaterThan(0.12);
    expect(cutRight.rAnkleZ).toBeGreaterThan(0.08);

    // Cutting left (-X): exact opposite signs
    expect(cutLeft.pelvisRoll).toBeGreaterThan(0.06);
    expect(cutLeft.lAnkleZ).toBeLessThan(-0.08);
    expect(cutLeft.rAnkleZ).toBeLessThan(-0.12);
    expect(cutRight.lAnkleZ).toBeCloseTo(-cutLeft.rAnkleZ, 4);
  });

  it('solves body-to-body collision proxies with opposite-sign torso twist, mass weighting, zero non-overlap impulse, and immutable world positions', () => {
    // 1. Overlapping opposing players (hip/shoulder drive side-by-side): heavy center vs light guard
    const heavyBio = createEntityContactBioState();
    const lightBio = createEntityContactBioState();

    const heavyPlayer: CollisionPlayerSample = {
      x: 0.0,
      y: 0.0,
      z: 0.0,
      facingYaw: 0,
      teamSide: 'home',
      heightScale: 1.12,
      torsoWidth: 1.15,
      weightKg: 124,
      strengthRating: 92,
      action: 'screen-set',
      bioState: heavyBio,
    };
    const lightPlayer: CollisionPlayerSample = {
      x: 0.26,
      y: 0.0,
      z: 0.04,
      facingYaw: 0,
      teamSide: 'away',
      heightScale: 0.94,
      torsoWidth: 0.92,
      weightKg: 82,
      strengthRating: 56,
      action: 'dribble-run',
      bioState: lightBio,
    };

    solveCourtCollisionProxies([heavyPlayer, lightPlayer], 2, 1 / 60);

    // Authoritative world (x, y, z) MUST NEVER be mutated
    expect(heavyPlayer.x).toBe(0.0);
    expect(heavyPlayer.y).toBe(0.0);
    expect(heavyPlayer.z).toBe(0.0);
    expect(lightPlayer.x).toBe(0.26);
    expect(lightPlayer.y).toBe(0.0);
    expect(lightPlayer.z).toBe(0.04);

    // Opposite-sign torso twist & lateral roll
    expect(Math.abs(heavyBio.impactYaw)).toBeGreaterThan(0.02);
    expect(Math.abs(lightBio.impactYaw)).toBeGreaterThan(0.02);
    expect(heavyBio.impactYaw * lightBio.impactYaw).toBeLessThan(0);
    expect(heavyBio.impactRoll * lightBio.impactRoll).toBeLessThan(0);

    // Heavier/stronger player recoils strictly LESS than lighter player
    expect(Math.abs(heavyBio.impactYaw)).toBeLessThan(Math.abs(lightBio.impactYaw));
    expect(Math.abs(heavyBio.impactRoll)).toBeLessThan(Math.abs(lightBio.impactRoll));
    expect(heavyBio.impactCrouch).toBeLessThan(lightBio.impactCrouch);

    // Applying recoil onto RigPose drives clavicle dip, chest twist, pelvis/spine crunch, and arm ward within anatomy limits
    const lightPose = createZeroPose();
    applyCollisionRecoilToPose(lightPose, lightBio, 1 / 60);
    expect(auditPoseAnatomyBounds(lightPose)).toHaveLength(0);
    expect(lightPose.pelvisY).toBeLessThan(-0.01);
    expect(Math.abs(lightPose.chestYaw)).toBeGreaterThan(0.05);
    expect(lightPose.lClavicleZ).toBeGreaterThan(0.01); // Light player struck on left side -> left clavicle dips (+Z)
    expect(lightPose.lShoulderZ).toBeLessThan(-0.08); // Left arm braces outward (-Z)

    // Recoil smoothly decays back to 0 when players separate
    for (let f = 0; f < 60; f++) {
      resetPose(lightPose);
      applyCollisionRecoilToPose(lightPose, lightBio, 1 / 60);
    }
    expect(Math.abs(lightBio.impactYaw)).toBeLessThan(0.005);
    expect(lightBio.impactCrouch).toBeLessThan(0.002);

    // 2. Non-overlapping players receive strictly zero impulse
    const farBioA = createEntityContactBioState();
    const farBioB = createEntityContactBioState();
    const farSamples: CollisionPlayerSample[] = [
      {
        x: -3.0,
        y: 0,
        z: 0,
        facingYaw: 0,
        teamSide: 'home',
        heightScale: 1.0,
        torsoWidth: 1.0,
        weightKg: 98,
        bioState: farBioA,
      },
      {
        x: 3.0,
        y: 0,
        z: 1.5,
        facingYaw: Math.PI,
        teamSide: 'away',
        heightScale: 1.0,
        torsoWidth: 1.0,
        weightKg: 98,
        bioState: farBioB,
      },
    ];
    solveCourtCollisionProxies(farSamples, 2, 1 / 60);
    expect(farBioA.impactYaw).toBe(0);
    expect(farBioA.impactRoll).toBe(0);
    expect(farBioA.impactPitch).toBe(0);
    expect(farBioA.impactCrouch).toBe(0);
    expect(farBioA.impactArmWardL).toBe(0);
    expect(farBioA.impactArmWardR).toBe(0);
    expect(farBioB.impactYaw).toBe(0);
    expect(farBioB.impactCrouch).toBe(0);

    // 3. Full 10-player on-court solve runs cleanly with teammates yielding gentler than opponents
    const mateBioA = createEntityContactBioState();
    const mateBioB = createEntityContactBioState();
    const oppBioA = createEntityContactBioState();
    const oppBioB = createEntityContactBioState();
    solveCourtCollisionProxies(
      [
        { x: 0, y: 0, z: 0, facingYaw: 0, teamSide: 'home', heightScale: 1, torsoWidth: 1, weightKg: 100, bioState: mateBioA },
        { x: 0.26, y: 0, z: 0, facingYaw: 0, teamSide: 'home', heightScale: 1, torsoWidth: 1, weightKg: 100, bioState: mateBioB },
        { x: 5, y: 0, z: 0, facingYaw: 0, teamSide: 'home', heightScale: 1, torsoWidth: 1, weightKg: 100, bioState: oppBioA },
        { x: 5.26, y: 0, z: 0, facingYaw: 0, teamSide: 'away', heightScale: 1, torsoWidth: 1, weightKg: 100, bioState: oppBioB },
      ],
      4,
      1 / 60
    );
    expect(Math.abs(oppBioA.impactYaw)).toBeGreaterThan(Math.abs(mateBioA.impactYaw) * 2.0);
  });

  it('modulates breathing by stamina & sprint speed and applies critically-damped COM inertial lag', () => {
    const measureBreath = (stamina: number, speed: number, action: 'idle' | 'shoot-ft' | 'run') => {
      const bio = createEntityContactBioState(0);
      const pose = createZeroPose();
      let maxChestSwing = 0;
      let maxClavSwing = 0;
      let totalPhaseAdvance = 0;
      let prevPhase = bio.breathPhase;

      for (let f = 0; f < 180; f++) {
        resetPose(pose);
        applySecondaryBioMotion(pose, bio, {
          dt: 1 / 60,
          stamina,
          speed,
          localAx: 0,
          localAz: 0,
          action,
        });
        expect(auditPoseAnatomyBounds(pose)).toHaveLength(0);
        // Clavicles lift/lower symmetrically (opposite Z signs for L and R)
        expect(pose.lClavicleZ).toBeCloseTo(-pose.rClavicleZ, 5);
        maxChestSwing = Math.max(maxChestSwing, Math.abs(pose.chestPitch));
        maxClavSwing = Math.max(maxClavSwing, Math.abs(pose.rClavicleZ));
        const dPhase = (bio.breathPhase - prevPhase + Math.PI * 2) % (Math.PI * 2);
        totalPhaseAdvance += dPhase;
        prevPhase = bio.breathPhase;
      }
      return { maxChestSwing, maxClavSwing, totalPhaseAdvance };
    };

    const freshIdle = measureBreath(1.0, 0.0, 'idle');
    const fatiguedFt = measureBreath(0.05, 0.0, 'shoot-ft');
    const fatiguedSprint = measureBreath(0.05, 6.8, 'run');

    // Fatigued player breathes both faster and noticeably deeper than fresh player
    expect(fatiguedFt.totalPhaseAdvance).toBeGreaterThan(freshIdle.totalPhaseAdvance * 1.8);
    expect(fatiguedFt.maxChestSwing).toBeGreaterThan(freshIdle.maxChestSwing * 2.5);
    expect(fatiguedFt.maxClavSwing).toBeGreaterThan(freshIdle.maxClavSwing * 2.5);

    // Active sprint suppresses visible chest heaving compared to fatigued idle/FT
    expect(fatiguedSprint.maxChestSwing).toBeLessThan(fatiguedFt.maxChestSwing * 0.65);

    // COM inertial lag: forward acceleration -> +spinePitch, right turn accel -> -spineRoll
    const lagBio = createEntityContactBioState();
    const lagPose = createZeroPose();
    for (let f = 0; f < 25; f++) {
      resetPose(lagPose);
      applySecondaryBioMotion(lagPose, lagBio, {
        dt: 1 / 60,
        stamina: 1.0,
        speed: 4.5,
        localAx: 5.5, // turning right
        localAz: 6.0, // accelerating forward
      });
    }
    expect(auditPoseAnatomyBounds(lagPose)).toHaveLength(0);
    expect(lagBio.inertialPitch).toBeGreaterThan(0.08);
    expect(lagBio.inertialRoll).toBeLessThan(-0.08);
    expect(lagPose.spinePitch).toBeGreaterThan(0.06);
    expect(lagPose.spineRoll).toBeLessThan(-0.06);

    // Hard braking reverses pitch lean into stop
    for (let f = 0; f < 30; f++) {
      resetPose(lagPose);
      applySecondaryBioMotion(lagPose, lagBio, {
        dt: 1 / 60,
        stamina: 1.0,
        speed: 2.0,
        localAx: -5.5,
        localAz: -6.0,
      });
    }
    expect(lagBio.inertialPitch).toBeLessThan(-0.06);
    expect(lagBio.inertialRoll).toBeGreaterThan(0.06);

    // Decays cleanly back to 0 when acceleration ceases
    for (let f = 0; f < 60; f++) {
      resetPose(lagPose);
      applySecondaryBioMotion(lagPose, lagBio, {
        dt: 1 / 60,
        stamina: 1.0,
        speed: 0,
        localAx: 0,
        localAz: 0,
      });
    }
    expect(Math.abs(lagBio.inertialPitch)).toBeLessThan(0.005);
    expect(Math.abs(lagBio.inertialRoll)).toBeLessThan(0.005);
  });

  it('smoothly tracks ball or target rim with zero neck snapping and clamps safely when ball is behind player', () => {
    const bio = createEntityContactBioState();
    const pose = createZeroPose();

    // 1. Ball front-right (+X, +Z) and high (+Y): should turn right (+yaw) and look up (-headPitch) smoothly
    let prevHeadYaw = 0;
    let maxSingleFrameJump = 0;
    for (let f = 0; f < 40; f++) {
      resetPose(pose);
      applyBallTrackingGaze(pose, bio, {
        dt: 1 / 60,
        playerX: 0,
        playerY: 0,
        playerZ: 0,
        facingYaw: 0,
        heightScale: 1.0,
        ballX: 2.5,
        ballY: 3.4,
        ballZ: 2.5,
      });
      expect(auditPoseAnatomyBounds(pose)).toHaveLength(0);
      maxSingleFrameJump = Math.max(maxSingleFrameJump, Math.abs(pose.headYaw - prevHeadYaw));
      prevHeadYaw = pose.headYaw;
    }

    expect(pose.neckYaw).toBeGreaterThan(0.20);
    expect(pose.headYaw).toBeGreaterThan(0.32);
    expect(pose.headPitch).toBeLessThan(-0.20);
    // Smooth velocity-limited turn (zero single-frame neck snap!)
    expect(maxSingleFrameJump).toBeLessThan(0.12);

    // 2. Ball behind player (-Z) at steep behind-left and dead-behind angles: must clamp safely inside anatomy bounds
    const behindCoords: Array<[number, number]> = [
      [-1.0, -3.0],
      [0.01, -3.0],
      [-0.01, -3.0],
      [1.2, -2.5],
    ];
    for (const [bx, bz] of behindCoords) {
      for (let f = 0; f < 30; f++) {
        resetPose(pose);
        applyBallTrackingGaze(pose, bio, {
          dt: 1 / 60,
          playerX: 0,
          playerY: 0,
          playerZ: 0,
          facingYaw: 0,
          ballX: bx,
          ballY: 1.2,
          ballZ: bz,
        });
        expect(auditPoseAnatomyBounds(pose)).toHaveLength(0);
        expect(pose.neckYaw).toBeGreaterThanOrEqual(POSE_ANATOMY_LIMITS.neckYaw[0]);
        expect(pose.neckYaw).toBeLessThanOrEqual(POSE_ANATOMY_LIMITS.neckYaw[1]);
        expect(pose.headYaw).toBeGreaterThanOrEqual(POSE_ANATOMY_LIMITS.headYaw[0]);
        expect(pose.headYaw).toBeLessThanOrEqual(POSE_ANATOMY_LIMITS.headYaw[1]);
        expect(pose.headPitch).toBeGreaterThanOrEqual(POSE_ANATOMY_LIMITS.headPitch[0]);
        expect(pose.headPitch).toBeLessThanOrEqual(POSE_ANATOMY_LIMITS.headPitch[1]);
      }
    }

    // 3. During shoot-jumper with rim coords provided, gaze tracks elevated rim rather than low ball
    const shotBio = createEntityContactBioState();
    const shotPose = createZeroPose();
    for (let f = 0; f < 40; f++) {
      resetPose(shotPose);
      applyBallTrackingGaze(shotPose, shotBio, {
        dt: 1 / 60,
        playerX: 0,
        playerY: 0,
        playerZ: 0,
        facingYaw: 0,
        ballX: -2.0,
        ballY: 0.4,
        ballZ: 2.0,
        rimX: 0.0,
        rimY: 3.05,
        rimZ: 5.0,
        action: 'shoot-jumper',
      });
    }
    expect(auditPoseAnatomyBounds(shotPose)).toHaveLength(0);
    // Looking straight ahead toward rim (yaw ~ 0) and upward (headPitch < -0.18)
    expect(Math.abs(shotPose.headYaw)).toBeLessThan(0.05);
    expect(shotPose.headPitch).toBeLessThan(-0.18);
  });

  it('neutralizes NaN / Infinity inputs and guarantees strict POSE_ANATOMY_LIMITS compliance', () => {
    const bio = createEntityContactBioState(Number.NaN);
    const pose = createZeroPose();
    pose.pelvisY = Number.NaN;
    pose.lKneeX = -5;
    pose.rAnkleZ = Number.POSITIVE_INFINITY;

    applyFootRollAndLandingRebound(pose, bio, {
      dt: Number.NaN,
      worldY: Number.NaN,
      verticalVel: Number.NEGATIVE_INFINITY,
      localVx: Number.POSITIVE_INFINITY,
      localVz: Number.NaN,
      contactMask: Number.NaN,
      gaitPhase: Number.NaN,
      isAirborne: false,
      isCutting: true,
    });
    applySecondaryBioMotion(pose, bio, {
      dt: 1 / 60,
      stamina: Number.NaN,
      speed: Number.POSITIVE_INFINITY,
      localAx: Number.NaN,
      localAz: Number.NEGATIVE_INFINITY,
    });
    applyBallTrackingGaze(pose, bio, {
      dt: 1 / 60,
      playerX: Number.NaN,
      playerY: 0,
      playerZ: 0,
      facingYaw: Number.NaN,
      ballX: Number.POSITIVE_INFINITY,
      ballY: Number.NaN,
      ballZ: 1,
    });
    clampRigPoseToAnatomyLimits(pose);

    expect(auditPoseAnatomyBounds(pose)).toHaveLength(0);
    expect(Number.isFinite(bio.landingCompression)).toBe(true);
    expect(Number.isFinite(bio.gazeYaw)).toBe(true);
    expect(Number.isFinite(bio.inertialPitch)).toBe(true);
  });

  it('runs a full 10-player 60-frame combined pipeline with zero anatomy violations and immutable world coordinates', () => {
    const poses = Array.from({ length: 10 }, () => createZeroPose());
    const bios = Array.from({ length: 10 }, (_, idx) => createEntityContactBioState(idx * 0.6));
    const samples: CollisionPlayerSample[] = Array.from({ length: 10 }, (_, idx) => ({
      x: (idx % 5) * 0.45 - 0.9,
      y: 0,
      z: idx < 5 ? 0 : 0.25,
      facingYaw: idx < 5 ? 0 : Math.PI,
      teamSide: idx < 5 ? 'home' : 'away',
      heightScale: 0.92 + (idx % 5) * 0.05,
      torsoWidth: 0.94 + (idx % 3) * 0.08,
      weightKg: 84 + (idx % 5) * 9,
      strengthRating: 60 + (idx % 5) * 8,
      action: idx === 0 ? 'shoot-jumper' : idx === 5 ? 'screen-set' : 'dribble-run',
      bioState: bios[idx],
    }));

    const initialCoords = samples.map((s) => [s.x, s.y, s.z] as const);

    for (let f = 0; f < 60; f++) {
      solveCourtCollisionProxies(samples, 10, 1 / 60);
      for (let i = 0; i < 10; i++) {
        const pose = poses[i];
        const bio = bios[i];
        const s = samples[i];
        resetPose(pose);

        applyFootRollAndLandingRebound(pose, bio, {
          dt: 1 / 60,
          worldY: s.y,
          verticalVel: f === 10 && i === 2 ? -3.4 : 0, // sharp ground impact on player 2 at frame 10
          localVx: i % 2 === 0 ? 2.4 : -1.8,
          localVz: 3.2,
          contactMask: CONTACT_BIT.L_FOOT_FLOOR | CONTACT_BIT.R_FOOT_FLOOR,
          gaitPhase: f * 0.22 + i,
          isAirborne: false,
          isCutting: i % 3 === 0,
        });
        applyCollisionRecoilToPose(pose, bio, 1 / 60);
        applySecondaryBioMotion(pose, bio, {
          dt: 1 / 60,
          stamina: 0.2 + (i % 5) * 0.18,
          speed: 3.6,
          localAx: Math.sin(f * 0.15 + i) * 4.5,
          localAz: Math.cos(f * 0.12 + i) * 3.8,
          action: s.action,
        });
        applyBallTrackingGaze(pose, bio, {
          dt: 1 / 60,
          playerX: s.x,
          playerY: s.y,
          playerZ: s.z,
          facingYaw: s.facingYaw,
          heightScale: s.heightScale,
          ballX: Math.sin(f * 0.1) * 3.0,
          ballY: 1.4 + Math.abs(Math.cos(f * 0.2)) * 1.6,
          ballZ: Math.cos(f * 0.1) * 3.0,
          rimX: 0,
          rimY: 3.05,
          rimZ: 8.0,
          action: s.action,
        });

        expect(auditPoseAnatomyBounds(pose)).toHaveLength(0);
      }
    }

    // Verify zero mutation of world positions across all 10 players
    for (let i = 0; i < 10; i++) {
      expect(samples[i].x).toBe(initialCoords[i][0]);
      expect(samples[i].y).toBe(initialCoords[i][1]);
      expect(samples[i].z).toBe(initialCoords[i][2]);
    }
  });
});

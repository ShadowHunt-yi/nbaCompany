import * as THREE from 'three';
import { afterEach, describe, expect, it } from 'vitest';
import {
  HeroLodManager,
  MAX_HERO_LOD_SLOTS,
  computeMocapSamplePhase,
  computeProjectedScreenHeightPct,
  createFiveFingerWrapPlan,
  getHeroSlotBudget,
  resolveFiveFingerWrapPlan,
  syncHeroRigFromArticulatedRig,
  type HeroLodCandidateInput,
} from '../heroLodManager';
import {
  HERO_BONE_NAMES,
  applyFiveFingerBallWrap,
  applyHeroAthleteBuild,
  applyHeroTeamUniform,
  createHeroSkinnedRigFromAsset,
  parseHeroAthleteGlbBuffer,
  type HeroSkinnedRig,
} from '../heroSkinnedRig';
import {
  CONTACT_BIT,
  SHARED_MOCAP_FINGER_BUF,
  clearMocapRegistryForTest,
  createMocapSampleMeta,
  getMocapClip,
  registerMocapLibrary,
  sampleClipFingers,
  selectMotionMatchedClipForAction,
  type CompiledMocapLibrary,
} from '../mocapClipRuntime';
import {
  buildArticulatedRig,
  createRigSpringState,
  createSharedRigGeometries,
  createZeroPose,
  disposeSharedRigGeometries,
  evaluateBasketballPose,
  snapRigSpringState,
  type BasketballAction,
} from '../proceduralAnimEngine';
import {
  applyBallSurfaceHandIK,
  createDualFootLockState,
  createHandContactHysteresisState,
  solveDualFootGroundedLegIK,
} from '../biomechanicsIK';
import {
  createRigQuatSpringState,
  snapRigQuatSpringState,
  stepAndApplyQuaternionInertializedRig,
} from '../quaternionInertialization';
import { resolvePlayerAppearanceDNA } from '../playerAppearanceDNA';
import { BALL_RADIUS } from '../motionPackages';
import rokokoClipsJson from '../../../../public/assets/mocap/rokoko_clips.json';
import ballplayClipsJson from '../../../../public/assets/mocap/ballplay_clips.json';

const GLB_FILE_URL = new URL('../../../../public/assets/models/hero-athlete.glb', import.meta.url);

async function loadHeroTemplateFromDisk(): Promise<THREE.Group> {
  const fsModName = 'node:fs/promises';
  const fsPromises = (await import(/* @vite-ignore */ fsModName)) as {
    readFile: (path: URL) => Promise<Uint8Array>;
  };
  const bytes = await fsPromises.readFile(GLB_FILE_URL);
  const ab = bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer;
  return parseHeroAthleteGlbBuffer(ab);
}

function makeTenCandidates(
  dists: readonly number[],
  opts: {
    focusIdx?: number;
    handlerIdx?: number;
    defenderIdx?: number;
    replayHighlightIdx?: number;
    idPrefix?: string;
  } = {}
): HeroLodCandidateInput[] {
  const focusIdx = opts.focusIdx ?? 0;
  const handlerIdx = opts.handlerIdx ?? 0;
  const defenderIdx = opts.defenderIdx ?? 5;
  const replayHighlightIdx = opts.replayHighlightIdx ?? -1;
  const prefix = opts.idPrefix ?? 'p';

  return Array.from({ length: 10 }, (_, idx) => ({
    entityIndex: idx,
    playerId: `${prefix}-${idx}`,
    dist: dists[idx] ?? 18,
    heightM: 2.0,
    isFocusPlayer: idx === focusIdx,
    isBallHandler: idx === handlerIdx,
    isClosestDefender: idx === defenderIdx,
    isReplayHighlight: idx === replayHighlightIdx,
  }));
}

describe('Dual-LOD Hysteresis Manager & Pooled Hero SkinnedMesh Integration (M2b)', () => {
  afterEach(() => {
    clearMocapRegistryForTest();
  });

  it('keeps 0 Hero slots on wide broadcast/2k/tactical shots and promotes 1-2 Hero slots on closeup/replay strictly capped at <= 2', () => {
    expect(getHeroSlotBudget('low')).toBe(0);
    expect(getHeroSlotBudget('medium')).toBe(1);
    expect(getHeroSlotBudget('high')).toBe(2);
    expect(getHeroSlotBudget('ultra')).toBe(2);

    const mgr = new HeroLodManager();

    // 1. Wide broadcast (~18-24m at 36deg FOV => screenHeightPct ~0.13-0.17 < 0.24): 0 Hero slots
    const wideDists = [19.5, 20.2, 21.0, 22.4, 23.1, 18.8, 19.9, 20.6, 21.8, 22.9];
    for (const cam of ['broadcast', '2k-cam', '2k', 'tactical'] as const) {
      const res = mgr.evaluate({
        cameraMode: cam,
        qualityTier: 'high',
        fovDeg: 36,
        isReplay: false,
        candidates: makeTenCandidates(wideDists),
      });
      expect(res.activeCount, `wide ${cam} should keep 0 Hero slots`).toBe(0);
      expect(res.activePlayerIds).toEqual([]);
    }

    // 2. Closeup on high: focus (5.6m) + closest defender (6.4m) promoted, strictly <= 2 even when all 10 are near
    const closeDists = [5.6, 6.9, 7.2, 7.8, 8.1, 6.4, 7.1, 7.5, 8.0, 8.4];
    const closeupHigh = mgr.evaluate({
      cameraMode: 'closeup',
      qualityTier: 'high',
      fovDeg: 36,
      isReplay: false,
      candidates: makeTenCandidates(closeDists, { focusIdx: 0, handlerIdx: 0, defenderIdx: 5 }),
    });
    expect(closeupHigh.activeCount).toBe(2);
    expect(closeupHigh.activeCount).toBeLessThanOrEqual(MAX_HERO_LOD_SLOTS);
    expect(closeupHigh.activePlayerIds).toContain('p-0');
    expect(closeupHigh.activePlayerIds).toContain('p-5');

    // 3. Closeup on medium: budget = 1 (only top-priority focus player stays Hero)
    const closeupMed = mgr.evaluate({
      cameraMode: 'closeup',
      qualityTier: 'medium',
      fovDeg: 36,
      isReplay: false,
      candidates: makeTenCandidates(closeDists, { focusIdx: 0, handlerIdx: 0, defenderIdx: 5 }),
    });
    expect(closeupMed.activeCount).toBe(1);
    expect(closeupMed.activePlayerIds).toEqual(['p-0']);

    // 4. Low quality tier: instant demotion to 0 Hero slots
    const closeupLow = mgr.evaluate({
      cameraMode: 'closeup',
      qualityTier: 'low',
      fovDeg: 36,
      isReplay: false,
      candidates: makeTenCandidates(closeDists, { focusIdx: 0, handlerIdx: 0, defenderIdx: 5 }),
    });
    expect(closeupLow.activeCount).toBe(0);

    // 5. Asset not yet loaded: gracefully stays on modular LOD (0 Hero slots)
    const pendingAsset = mgr.evaluate({
      cameraMode: 'closeup',
      qualityTier: 'high',
      fovDeg: 36,
      isReplay: false,
      heroAssetReady: false,
      candidates: makeTenCandidates(closeDists),
    });
    expect(pendingAsset.activeCount).toBe(0);

    // 6. Replay close range (dist <= 10.5m): promotes up to 2 Hero slots
    const replayRes = mgr.evaluate({
      cameraMode: 'director',
      qualityTier: 'high',
      fovDeg: 36,
      isReplay: true,
      candidates: makeTenCandidates([8.2, 13.0, 14.0, 15.0, 16.0, 9.4, 13.5, 14.5, 15.5, 16.5], {
        focusIdx: 0,
        handlerIdx: 0,
        defenderIdx: 5,
        replayHighlightIdx: 0,
      }),
    });
    expect(replayRes.activeCount).toBe(2);
    expect(replayRes.activePlayerIds).toContain('p-0');
    expect(replayRes.activePlayerIds).toContain('p-5');
  });

  it('maintains hysteresis stability across oscillating boundary distances (8.4m <-> 9.6m) and demotes only past 10.5m after >= 12 hold frames', () => {
    const mgr = new HeroLodManager({ minHoldFrames: 12 });
    // At fovDeg = 55deg, 2 * tan(27.5deg) ≈ 1.041:
    // dist = 8.0m => screenPct = 0.240 (>= 0.24 promote)
    // dist = 8.4m => screenPct = 0.229
    // dist = 9.6m => screenPct = 0.200 (in deadband: > 0.17 and < 10.5m)
    // dist = 11.8m => screenPct = 0.163 (<= 0.17 AND >= 10.5m demote)
    const fovDeg = 55;
    expect(computeProjectedScreenHeightPct(2.0, 8.0, fovDeg)).toBeGreaterThanOrEqual(0.24);
    expect(computeProjectedScreenHeightPct(2.0, 11.8, fovDeg)).toBeLessThanOrEqual(0.17);

    // Frame 1: Promote at 7.8m
    let res = mgr.evaluate({
      cameraMode: 'director',
      qualityTier: 'high',
      fovDeg,
      isReplay: false,
      candidates: makeTenCandidates([7.8, 22, 22, 22, 22, 22, 22, 22, 22, 22]),
    });
    expect(res.activeCount).toBe(1);
    const assignedSlot = res.entityToSlot[0];
    expect(assignedSlot).toBeGreaterThanOrEqual(0);

    // Frames 2..41: Oscillate 8.4m <-> 9.6m — MUST stay promoted in exact same slot with 0 flickers!
    for (let f = 0; f < 40; f++) {
      const dist = f % 2 === 0 ? 8.4 : 9.6;
      res = mgr.evaluate({
        cameraMode: 'director',
        qualityTier: 'high',
        fovDeg,
        isReplay: false,
        candidates: makeTenCandidates([dist, 22, 22, 22, 22, 22, 22, 22, 22, 22]),
      });
      expect(res.activeCount, `oscillation frame ${f} at ${dist}m must stay promoted`).toBe(1);
      expect(res.entityToSlot[0]).toBe(assignedSlot);
    }

    // Now move past 10.5m AND screenPct <= 0.17 (11.8m) — since holdFrames >= 12, demotes cleanly
    res = mgr.evaluate({
      cameraMode: 'director',
      qualityTier: 'high',
      fovDeg,
      isReplay: false,
      candidates: makeTenCandidates([11.8, 22, 22, 22, 22, 22, 22, 22, 22, 22]),
    });
    expect(res.activeCount).toBe(0);
    expect(res.entityToSlot[0]).toBe(-1);

    // Verify 12-frame hold timer prevents premature demotion right after promotion
    res = mgr.evaluate({
      cameraMode: 'director',
      qualityTier: 'high',
      fovDeg,
      isReplay: false,
      candidates: makeTenCandidates([7.6, 22, 22, 22, 22, 22, 22, 22, 22, 22]),
    });
    expect(res.activeCount).toBe(1);

    // Immediately pull out to 12.0m for 11 frames (holdFrames reaches 1..11 < 12): stays promoted
    for (let f = 1; f < 12; f++) {
      res = mgr.evaluate({
        cameraMode: 'director',
        qualityTier: 'high',
        fovDeg,
        isReplay: false,
        candidates: makeTenCandidates([12.0, 22, 22, 22, 22, 22, 22, 22, 22, 22]),
      });
      expect(res.activeCount, `hold frame ${f} (< 12) must resist demotion`).toBe(1);
    }

    // Frame 12: hold timer elapsed => demotes!
    res = mgr.evaluate({
      cameraMode: 'director',
      qualityTier: 'high',
      fovDeg,
      isReplay: false,
      candidates: makeTenCandidates([12.0, 22, 22, 22, 22, 22, 22, 22, 22, 22]),
    });
    expect(res.activeCount).toBe(0);

    // Verify possessionCut bypasses hold timer immediately
    mgr.evaluate({
      cameraMode: 'director',
      qualityTier: 'high',
      fovDeg,
      isReplay: false,
      candidates: makeTenCandidates([7.5, 22, 22, 22, 22, 22, 22, 22, 22, 22]),
    });
    res = mgr.evaluate({
      cameraMode: 'broadcast',
      qualityTier: 'high',
      fovDeg,
      isReplay: false,
      possessionCut: true,
      candidates: makeTenCandidates([19.5, 22, 22, 22, 22, 22, 22, 22, 22, 22]),
    });
    expect(res.activeCount).toBe(0);
  });

  it('reuses a strict 2-slot HeroSkinnedRig pool across 10 player switches without ever exceeding 2 Hero instances', async () => {
    const template = await loadHeroTemplateFromDisk();
    const mgr = new HeroLodManager({ minHoldFrames: 4 });

    let totalAllocations = 0;
    const pool: Array<HeroSkinnedRig | null> = [null, null];
    const ensureSlot = (s: number): HeroSkinnedRig => {
      if (!pool[s]) {
        totalAllocations += 1;
        pool[s] = createHeroSkinnedRigFromAsset(template, {
          teamSide: s === 0 ? 'home' : 'away',
          primaryColor: new THREE.Color(0x1d4ed8),
          secondaryColor: new THREE.Color(0xf8fafc),
        });
      }
      return pool[s]!;
    };

    const rosterNames = [
      'Stephen Curry',
      'Klay Thompson',
      'LeBron James',
      'Kevin Durant',
      'Victor Wembanyama',
      'Jrue Holiday',
      'Anthony Edwards',
      'Kawhi Leonard',
      'Giannis Antetokounmpo',
      'Nikola Jokic',
    ];
    const positions = ['PG', 'SG', 'SF', 'PF', 'C', 'PG', 'SG', 'SF', 'PF', 'C'];
    const heightsCm = [188, 198, 206, 211, 224, 193, 193, 201, 211, 211];
    const seenPromotedPlayers = new Set<string>();

    // Rotate spotlight across all 5 matchups (10 distinct players) with possession cuts
    for (let matchup = 0; matchup < 5; matchup++) {
      const offIdx = matchup;
      const defIdx = 5 + matchup;
      const dists = Array.from({ length: 10 }, (_, idx) =>
        idx === offIdx ? 5.8 : idx === defIdx ? 6.6 : 14.5
      );

      for (let f = 0; f < 6; f++) {
        const res = mgr.evaluate({
          cameraMode: 'closeup',
          qualityTier: 'high',
          fovDeg: 36,
          isReplay: false,
          possessionCut: f === 0,
          candidates: makeTenCandidates(dists, {
            focusIdx: offIdx,
            handlerIdx: offIdx,
            defenderIdx: defIdx,
          }),
        });

        expect(res.activeCount).toBe(2);
        for (let s = 0; s < MAX_HERO_LOD_SLOTS; s++) {
          const ei = res.slotToEntity[s];
          if (ei < 0) continue;
          const hero = ensureSlot(s);
          seenPromotedPlayers.add(`p-${ei}`);

          const dna = resolvePlayerAppearanceDNA(
            rosterNames[ei],
            `p-${ei}`,
            positions[ei],
            heightsCm[ei] / 198,
            1.0,
            1.06,
            2026
          );
          applyHeroTeamUniform(hero, {
            primaryColor: new THREE.Color(ei < 5 ? 0x1d4ed8 : 0xce1141),
            secondaryColor: new THREE.Color(0xf8fafc),
            skinHex: dna.skinHex,
            isHome: ei < 5,
          });
          applyHeroAthleteBuild(hero, dna, heightsCm[ei], dna.wingspanScale);
          hero.root.updateMatrixWorld(true);

          // Verify positive determinants (zero matrix distortion on reused pooled slots)
          expect(hero.bones.Pelvis.matrixWorld.determinant()).toBeGreaterThan(0.2);
          expect(hero.bones.Head.matrixWorld.determinant()).toBeGreaterThan(0.2);
        }
      }
    }

    // All 10 players took turns in Hero LOD while pool strictly stayed at 2 instances!
    expect(seenPromotedPlayers.size).toBe(10);
    expect(totalAllocations).toBe(2);
    expect(pool[0]!.bodySkinMesh.geometry).toBe(pool[1]!.bodySkinMesh.geometry);

    pool.forEach((h) => h?.dispose());
    // Shared template geometry remains intact after pool disposal
    const tplMesh = template.getObjectByName('HeroBodySkin') as THREE.SkinnedMesh;
    expect(tplMesh.geometry.attributes.position.count).toBeGreaterThan(100);
  });

  it('maintains pose + SO(3) + Dual-Foot IK + Hand-Ball IK parity and 5-finger ball wrap across pull-up jumper, catch-and-shoot, rim drive, dribble, and rebound', async () => {
    registerMocapLibrary(rokokoClipsJson as unknown as CompiledMocapLibrary);
    registerMocapLibrary(ballplayClipsJson as unknown as CompiledMocapLibrary);

    const template = await loadHeroTemplateFromDisk();
    const hero = createHeroSkinnedRigFromAsset(template);
    const sharedGeos = createSharedRigGeometries();
    const artRig = buildArticulatedRig(
      sharedGeos,
      'home',
      0,
      new THREE.Color(0x1d4ed8),
      new THREE.Color(0xf8fafc),
      0xc6946b
    );

    const artRoot = new THREE.Group();
    const artBody = new THREE.Group();
    artBody.add(artRig.pelvisPivot);
    artRoot.add(artBody);

    const springState = createRigSpringState();
    const quatState = createRigQuatSpringState();
    const footLock = createDualFootLockState();
    const handHyst = createHandContactHysteresisState();
    const mocapMeta = createMocapSampleMeta();
    const targetPose = createZeroPose();
    const curPose = createZeroPose();
    const wrapPlan = createFiveFingerWrapPlan();
    const hoopPos = new THREE.Vector3(12.5, 3.05, 0);
    const pHero = new THREE.Vector3();
    const pArt = new THREE.Vector3();

    const slices: Array<{
      label: string;
      action: BasketballAction;
      phase: number;
      speed: number;
      jumpY: number;
      ikMode: 'both-ball' | 'right-ball' | 'none';
      ballMode: string;
      isBallInFlight: boolean;
      ballOffset: [number, number, number];
      expectedRightWrap: 'shoot-load' | 'shoot-release' | 'hold' | 'dribble-push' | 'rebound-grab';
    }> = [
      {
        label: 'pull-up jumper load',
        action: 'shoot-jumper',
        phase: 0.35,
        speed: 2.6,
        jumpY: 0.32,
        ikMode: 'both-ball',
        ballMode: 'hold',
        isBallInFlight: false,
        ballOffset: [0.12, 1.98, 0.32],
        expectedRightWrap: 'shoot-load',
      },
      {
        label: 'pull-up jumper release',
        action: 'shoot-jumper',
        phase: 0.76,
        speed: 1.2,
        jumpY: 0.44,
        ikMode: 'none',
        ballMode: 'shot',
        isBallInFlight: true,
        ballOffset: [0.22, 2.55, 0.65],
        expectedRightWrap: 'shoot-release',
      },
      {
        label: 'catch-and-shoot pocket',
        action: 'shoot-jumper',
        phase: 0.32,
        speed: 0.25,
        jumpY: 0.0,
        ikMode: 'both-ball',
        ballMode: 'hold',
        isBallInFlight: false,
        ballOffset: [0.1, 1.72, 0.36],
        expectedRightWrap: 'shoot-load',
      },
      {
        label: 'rim drive finish gather',
        action: 'layup-eurostep',
        phase: 0.42,
        speed: 5.4,
        jumpY: 0.28,
        ikMode: 'both-ball',
        ballMode: 'hold',
        isBallInFlight: false,
        ballOffset: [0.24, 1.78, 0.35],
        expectedRightWrap: 'hold',
      },
      {
        label: 'dribble crossover push',
        action: 'dribble-crossover',
        phase: 0.45,
        speed: 4.8,
        jumpY: 0.0,
        ikMode: 'right-ball',
        ballMode: 'dribble',
        isBallInFlight: false,
        ballOffset: [0.34, 0.72, 0.32],
        expectedRightWrap: 'dribble-push',
      },
      {
        label: 'aerial rebound snatch',
        action: 'rebound-snatch',
        phase: 0.5,
        speed: 1.4,
        jumpY: 0.48,
        ikMode: 'both-ball',
        ballMode: 'hold',
        isBallInFlight: false,
        ballOffset: [0.0, 2.25, 0.28],
        expectedRightWrap: 'rebound-grab',
      },
    ];

    const fingerFlexBySlice = new Map<string, { rIndex1: number; rMiddle1: number; rPinky1: number }>();

    for (const s of slices) {
      const mmRes = selectMotionMatchedClipForAction(s.action, {
        currentPose: curPose,
        desiredVelLocalZ: s.speed,
        desiredContactMask: s.jumpY <= 0.05 ? CONTACT_BIT.L_FOOT_FLOOR | CONTACT_BIT.R_FOOT_FLOOR : 0,
      });

      evaluateBasketballPose(
        {
          action: s.action,
          phase: s.phase,
          speed: s.speed,
          stridePhase: s.phase * Math.PI * 2,
          nowSec: 1.25,
          dribblePhase: s.phase * Math.PI * 2,
          jumpY: s.jumpY,
          slotIndex: 0,
          mocapClipId: mmRes.clip?.id,
          mocapPhaseOffset: mmRes.entryPhase,
          mocapMetaOut: mocapMeta,
        },
        targetPose
      );

      snapRigSpringState(springState, targetPose);
      snapRigQuatSpringState(quatState, targetPose);
      stepAndApplyQuaternionInertializedRig(
        artRig,
        springState,
        quatState,
        targetPose,
        curPose,
        {
          upperHalfLife: 0.036,
          lowerHalfLife: 0.048,
          maxAngularVel: 15.0,
          maxLinearVel: 2.8,
        },
        0.016
      );

      artRoot.position.set(3.2, 0, -1.4);
      artBody.position.y = s.jumpY;
      artBody.rotation.set(0, 0.65, 0);

      solveDualFootGroundedLegIK(artRig, artBody, footLock, {
        jumpY: s.jumpY,
        speed: s.speed,
        stridePhase: s.phase * Math.PI * 2,
        dtSec: 0.016,
        heightScale: 1.0,
        contactMask: mocapMeta.contactMask,
        mocapMatched: mocapMeta.matched,
        action: s.action,
        isPausedFrozen: false,
      });

      const ballWorld = new THREE.Vector3(
        artRoot.position.x + s.ballOffset[0],
        s.ballOffset[1],
        artRoot.position.z + s.ballOffset[2]
      );

      if (s.ikMode !== 'none') {
        applyBallSurfaceHandIK(
          artRig,
          handHyst,
          ballWorld,
          hoopPos,
          0.65,
          s.ikMode,
          0.85,
          0.016,
          s.action,
          s.phase,
          s.ballMode,
          s.isBallInFlight
        );
      }

      // Sample M1 10-finger zero-GC channel
      let fingers10: Float32Array | null = null;
      if (mocapMeta.matched && mocapMeta.clipId) {
        const clip = getMocapClip(mocapMeta.clipId);
        if (clip) {
          const mPhase = computeMocapSamplePhase(
            clip,
            s.action,
            s.phase,
            s.phase * Math.PI * 2,
            1.25,
            0,
            mmRes.entryPhase
          );
          fingers10 = sampleClipFingers(clip, mPhase, SHARED_MOCAP_FINGER_BUF);
          expect(fingers10).toBe(SHARED_MOCAP_FINGER_BUF);
        }
      }

      // Mirror authoritative post-SO(3) + post-DualFootIK + post-HandIK transforms onto HeroSkinnedRig
      syncHeroRigFromArticulatedRig(hero, artRig, curPose, fingers10);
      hero.root.position.set(artRoot.position.x, s.jumpY, artRoot.position.z);
      hero.root.rotation.set(0, 0.65, 0);
      hero.root.updateMatrixWorld(true);
      artRoot.updateMatrixWorld(true);

      // Verify all 43 Hero bones have finite matrices
      for (const bn of HERO_BONE_NAMES) {
        const elems = hero.bones[bn].matrixWorld.elements;
        for (let e = 0; e < 16; e++) {
          expect(Number.isFinite(elems[e]), `${s.label} ${bn}[${e}] finite`).toBe(true);
        }
      }

      // Verify exact post-IK world-space parity (< 1mm) between HeroSkinnedRig and ArticulatedRig
      const parityPairs: Array<[string, THREE.Object3D, THREE.Object3D]> = [
        ['Pelvis', hero.bones.Pelvis, artRig.pelvisPivot],
        ['L_Shoulder', hero.bones.L_Shoulder, artRig.leftShoulderPivot],
        ['R_Shoulder', hero.bones.R_Shoulder, artRig.rightShoulderPivot],
        ['L_Elbow', hero.bones.L_Elbow, artRig.leftElbowPivot],
        ['R_Elbow', hero.bones.R_Elbow, artRig.rightElbowPivot],
        ['L_Wrist', hero.bones.L_Wrist, artRig.leftWristPivot],
        ['R_Wrist', hero.bones.R_Wrist, artRig.rightWristPivot],
        ['L_PalmSocket', hero.leftPalmSocket, artRig.leftHandSocket],
        ['R_PalmSocket', hero.rightPalmSocket, artRig.rightHandSocket],
        ['L_Knee', hero.bones.L_Knee, artRig.leftKneePivot],
        ['R_Knee', hero.bones.R_Knee, artRig.rightKneePivot],
        ['L_Ankle', hero.bones.L_Ankle, artRig.leftAnklePivot],
        ['R_Ankle', hero.bones.R_Ankle, artRig.rightAnklePivot],
        ['L_Toe', hero.bones.L_Toe, artRig.leftToePivot],
        ['R_Toe', hero.bones.R_Toe, artRig.rightToePivot],
      ];
      for (const [jName, hObj, aObj] of parityPairs) {
        hObj.getWorldPosition(pHero);
        aObj.getWorldPosition(pArt);
        expect(
          pHero.distanceTo(pArt),
          `${s.label} post-IK parity for ${jName}`
        ).toBeLessThan(1e-3);
      }

      // Resolve & apply 5-finger ball wrap
      resolveFiveFingerWrapPlan(
        s.action,
        s.phase,
        s.ikMode,
        mocapMeta.contactMask,
        !s.isBallInFlight,
        s.isBallInFlight,
        s.ballMode,
        wrapPlan
      );
      expect(wrapPlan.rightMode, `${s.label} wrap mode`).toBe(s.expectedRightWrap);

      if (wrapPlan.leftMode) {
        applyFiveFingerBallWrap(hero, {
          hand: 'left',
          ballWorldPos: ballWorld,
          ballRadius: BALL_RADIUS,
          mode: wrapPlan.leftMode,
          releaseProgress: wrapPlan.releaseProgress,
        });
      }
      if (wrapPlan.rightMode) {
        applyFiveFingerBallWrap(hero, {
          hand: 'right',
          ballWorldPos: ballWorld,
          ballRadius: BALL_RADIUS,
          mode: wrapPlan.rightMode,
          releaseProgress: wrapPlan.releaseProgress,
        });
      }

      fingerFlexBySlice.set(s.label, {
        rIndex1: hero.bones.R_Index1.rotation.x,
        rMiddle1: hero.bones.R_Middle1.rotation.x,
        rPinky1: hero.bones.R_Pinky1.rotation.x,
      });
    }

    // Verify gooseneck follow-through differentiation between shoot-load and shoot-release
    const loadF = fingerFlexBySlice.get('pull-up jumper load')!;
    const relF = fingerFlexBySlice.get('pull-up jumper release')!;
    const dribF = fingerFlexBySlice.get('dribble crossover push')!;
    const rebF = fingerFlexBySlice.get('aerial rebound snatch')!;

    expect(relF.rMiddle1).toBeGreaterThan(loadF.rMiddle1 + 0.35);
    expect(relF.rIndex1).toBeGreaterThan(relF.rPinky1 + 0.25);
    expect(dribF.rMiddle1).toBeLessThan(rebF.rMiddle1 - 0.35);

    hero.dispose();
    disposeSharedRigGeometries(sharedGeos);
  });
});

import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import {
  HERO_ATHLETE_GLB_URL,
  HERO_BONE_NAMES,
  HERO_MESH_NAMES,
  applyFiveFingerBallWrap,
  applyHeroAthleteBuild,
  applyHeroTeamUniform,
  applyPoseToHeroRig,
  buildProceduralHeroSkinnedRig,
  createHeroSkinnedRigFromAsset,
  parseHeroAthleteGlbBuffer,
  setHeroShadowCasting,
} from '../heroSkinnedRig';
import {
  applyPoseToRig,
  buildArticulatedRig,
  createSharedRigGeometries,
  createZeroPose,
  disposeSharedRigGeometries,
  evaluateBasketballPose,
  type BasketballAction,
} from '../proceduralAnimEngine';
import { resolvePlayerAppearanceDNA } from '../playerAppearanceDNA';

const GLB_FILE_URL = new URL('../../../../public/assets/models/hero-athlete.glb', import.meta.url);

async function readHeroGlbBytes(): Promise<Uint8Array> {
  // Dynamically load Node fs/promises so browser tsconfig (no @types/node) typechecks cleanly
  const fsModName = 'node:fs/promises';
  const fsPromises = (await import(/* @vite-ignore */ fsModName)) as {
    readFile: (path: URL) => Promise<Uint8Array>;
  };
  return fsPromises.readFile(GLB_FILE_URL);
}

async function loadHeroTemplateFromDisk(): Promise<THREE.Group> {
  const bytes = await readHeroGlbBytes();
  const ab = bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer;
  return parseHeroAthleteGlbBuffer(ab);
}

describe('Hero Continuous SkinnedMesh GLB & Runtime Rig (M2a)', () => {
  it('exports a valid, compact glTF 2.0 binary hero-athlete.glb with all 5 SkinnedMeshes and 43 bones', async () => {
    expect(HERO_ATHLETE_GLB_URL).toMatch(/\/assets\/models\/hero-athlete\.glb$/);

    const bytes = await readHeroGlbBytes();
    expect(bytes.byteLength).toBeGreaterThan(20 * 1024);
    expect(bytes.byteLength).toBeLessThan(450 * 1024);
    // glTF 2.0 binary magic header ('glTF' = 0x46546C67) + version 2
    const dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    const magic = String.fromCharCode(bytes[0], bytes[1], bytes[2], bytes[3]);
    expect(magic).toBe('glTF');
    expect(dv.getUint32(4, true)).toBe(2);

    const template = await loadHeroTemplateFromDisk();
    const boneSet = new Set<string>();
    const skinnedMeshes = new Map<string, THREE.SkinnedMesh>();
    let hasHeadMount = false;

    template.traverse((obj) => {
      if ((obj as THREE.Bone).isBone) boneSet.add(obj.name);
      if (obj.name === 'HeadMount') hasHeadMount = true;
      if ((obj as THREE.SkinnedMesh).isSkinnedMesh) {
        skinnedMeshes.set(obj.name, obj as THREE.SkinnedMesh);
      }
    });

    expect(hasHeadMount).toBe(true);
    expect(boneSet.size).toBe(HERO_BONE_NAMES.length);
    for (const boneName of HERO_BONE_NAMES) {
      expect(boneSet.has(boneName)).toBe(true);
    }

    // Verify all 10 fingers x 2 phalanges = 20 finger bones exist
    const fingerBones = HERO_BONE_NAMES.filter((n) =>
      /^[LR]_(Thumb|Index|Middle|Ring|Pinky)[12]$/.test(n)
    );
    expect(fingerBones).toHaveLength(20);

    let totalTris = 0;
    for (const meshName of HERO_MESH_NAMES) {
      const mesh = skinnedMeshes.get(meshName);
      expect(mesh).toBeDefined();
      const geo = mesh!.geometry;
      totalTris += geo.index ? geo.index.count / 3 : geo.attributes.position.count / 3;
    }

    // Performance budget: 6,000 - 10,000 triangles per Hero athlete
    expect(totalTris).toBeGreaterThanOrEqual(6000);
    expect(totalTris).toBeLessThanOrEqual(10000);
  });

  it('has normalized skinWeights (sum = 1.0 ± 0.01), valid skinIndices, 0 NaNs, and non-mirrored jersey UVs', async () => {
    const template = await loadHeroTemplateFromDisk();

    let checkedMeshes = 0;
    template.traverse((obj) => {
      const mesh = obj as THREE.SkinnedMesh;
      if (!mesh.isSkinnedMesh) return;
      checkedMeshes++;

      const geo = mesh.geometry;
      const pos = geo.attributes.position as THREE.BufferAttribute;
      const norm = geo.attributes.normal as THREE.BufferAttribute;
      const uv = geo.attributes.uv as THREE.BufferAttribute;
      const si = geo.attributes.skinIndex as THREE.BufferAttribute;
      const sw = geo.attributes.skinWeight as THREE.BufferAttribute;
      const maxBoneIndex = mesh.skeleton.bones.length - 1;

      expect(pos).toBeDefined();
      expect(norm).toBeDefined();
      expect(uv).toBeDefined();
      expect(si).toBeDefined();
      expect(sw).toBeDefined();

      for (let i = 0; i < pos.count; i++) {
        expect(Number.isFinite(pos.getX(i))).toBe(true);
        expect(Number.isFinite(pos.getY(i))).toBe(true);
        expect(Number.isFinite(pos.getZ(i))).toBe(true);

        expect(Number.isFinite(norm.getX(i))).toBe(true);
        expect(Number.isFinite(norm.getY(i))).toBe(true);
        expect(Number.isFinite(norm.getZ(i))).toBe(true);

        expect(Number.isFinite(uv.getX(i))).toBe(true);
        expect(Number.isFinite(uv.getY(i))).toBe(true);

        const wSum = sw.getX(i) + sw.getY(i) + sw.getZ(i) + sw.getW(i);
        expect(Number.isFinite(wSum)).toBe(true);
        expect(Math.abs(wSum - 1)).toBeLessThanOrEqual(0.01);

        const indices = [si.getX(i), si.getY(i), si.getZ(i), si.getW(i)];
        for (const bIdx of indices) {
          expect(bIdx).toBeGreaterThanOrEqual(0);
          expect(bIdx).toBeLessThanOrEqual(maxBoneIndex);
        }
      }
    });

    expect(checkedMeshes).toBe(5);

    // Check cylindrical UV layout on HeroJersey (front chest +Z => u ≈ 0.25, back -Z => u ≈ 0.75, non-mirrored)
    const jersey = template.getObjectByName('HeroJersey') as THREE.SkinnedMesh;
    const jPos = jersey.geometry.attributes.position as THREE.BufferAttribute;
    const jUv = jersey.geometry.attributes.uv as THREE.BufferAttribute;
    const frontCenterU: number[] = [];
    const backCenterU: number[] = [];
    const frontLeftU: number[] = [];
    const frontRightU: number[] = [];

    for (let i = 0; i < jPos.count; i++) {
      const x = jPos.getX(i);
      const y = jPos.getY(i);
      const z = jPos.getZ(i);
      const u = jUv.getX(i);
      if (y > 1.0 && y < 1.3) {
        if (z > 0.12 && Math.abs(x) < 0.03) frontCenterU.push(u);
        if (z < -0.10 && Math.abs(x) < 0.03) backCenterU.push(u);
        if (z > 0.08 && x < -0.05 && x > -0.15) frontLeftU.push(u);
        if (z > 0.08 && x > 0.05 && x < 0.15) frontRightU.push(u);
      }
    }
    const mean = (arr: number[]) => arr.reduce((a, b) => a + b, 0) / arr.length;
    expect(frontCenterU.length).toBeGreaterThan(0);
    expect(backCenterU.length).toBeGreaterThan(0);
    expect(Math.abs(mean(frontCenterU) - 0.25)).toBeLessThan(0.03);
    expect(Math.abs(mean(backCenterU) - 0.75)).toBeLessThan(0.03);
    // Non-mirrored reading order on front chest: viewer's left (-X) has lower u than viewer's right (+X)
    expect(mean(frontLeftU)).toBeLessThan(mean(frontRightU));
  });

  it('clones independent skeletons while sharing immutable geometry buffers across Hero instances', async () => {
    const template = await loadHeroTemplateFromDisk();
    const heroA = createHeroSkinnedRigFromAsset(template, {
      teamSide: 'home',
      primaryColor: new THREE.Color(0x552583),
      secondaryColor: new THREE.Color(0xfdb927),
      skinHex: 0x9c6844,
    });
    const heroB = createHeroSkinnedRigFromAsset(template, {
      teamSide: 'away',
      primaryColor: new THREE.Color(0x007a33),
      secondaryColor: new THREE.Color(0xffffff),
      skinHex: 0xbe8960,
    });

    // Shared immutable geometries
    expect(heroA.bodySkinMesh.geometry).toBe(heroB.bodySkinMesh.geometry);
    expect(heroA.jerseyMesh.geometry).toBe(heroB.jerseyMesh.geometry);
    expect(heroA.shortsMesh.geometry).toBe(heroB.shortsMesh.geometry);
    expect(heroA.headMesh.geometry).toBe(heroB.headMesh.geometry);
    expect(heroA.shoesMesh.geometry).toBe(heroB.shoesMesh.geometry);

    // Independent skeletons, bones, sockets, and materials
    expect(heroA.bones.Pelvis).not.toBe(heroB.bones.Pelvis);
    expect(heroA.bones.R_Index1).not.toBe(heroB.bones.R_Index1);
    expect(heroA.materials.jerseyMat).not.toBe(heroB.materials.jerseyMat);
    expect(heroA.headAccessoryMount.parent).toBe(heroA.bones.Head);
    expect(heroA.leftPalmSocket.parent).toBe(heroA.bones.L_Wrist);
    expect(heroA.rightPalmSocket.parent).toBe(heroA.bones.R_Wrist);

    // Shadow casting toggle affects only the 5 Hero meshes
    setHeroShadowCasting(heroA, false);
    expect(heroA.bodySkinMesh.castShadow).toBe(false);
    expect(heroA.jerseyMesh.castShadow).toBe(false);
    expect(heroA.shoesMesh.castShadow).toBe(false);
    setHeroShadowCasting(heroA, true);
    expect(heroA.bodySkinMesh.castShadow).toBe(true);

    // Uniform re-skinning
    applyHeroTeamUniform(heroB, {
      primaryColor: new THREE.Color(0xce1141),
      secondaryColor: new THREE.Color(0x111111),
      skinHex: 0x7b4c2f,
      isHome: false,
    });
    expect(heroB.materials.skinMat.color.getHex()).toBe(0x7b4c2f);
    expect(heroB.materials.shoeMat.color.getHex()).toBe(0xce1141);

    // Disposing heroA must NOT corrupt heroB's shared geometries
    heroA.dispose();
    expect(heroB.bodySkinMesh.geometry.attributes.position.count).toBeGreaterThan(100);
    heroB.dispose();
  });

  it('matches ArticulatedRig world joint positions across 3 vertical-slice basketball poses', async () => {
    const template = await loadHeroTemplateFromDisk();
    const hero = createHeroSkinnedRigFromAsset(template);
    const sharedGeos = createSharedRigGeometries();
    const articulated = buildArticulatedRig(
      sharedGeos,
      'home',
      0,
      new THREE.Color(0x1d4ed8),
      new THREE.Color(0xf8fafc),
      0xbe8960
    );

    const artRoot = new THREE.Group();
    artRoot.add(articulated.pelvisPivot);

    const verticalSlices: Array<{ label: string; action: BasketballAction; phase: number; speed: number; jumpY: number }> = [
      { label: 'pull-up jumper', action: 'shoot-jumper', phase: 0.58, speed: 3.4, jumpY: 0.42 },
      { label: 'catch-and-shoot', action: 'shoot-jumper', phase: 0.36, speed: 0.4, jumpY: 0.08 },
      { label: 'rim drive finish', action: 'layup-eurostep', phase: 0.65, speed: 6.2, jumpY: 0.35 },
    ];

    const pose = createZeroPose();
    const pHero = new THREE.Vector3();
    const pArt = new THREE.Vector3();

    for (const slice of verticalSlices) {
      evaluateBasketballPose(
        {
          action: slice.action,
          phase: slice.phase,
          speed: slice.speed,
          stridePhase: slice.phase * Math.PI * 2,
          nowSec: 1.5,
          dribblePhase: slice.phase * Math.PI * 2,
          jumpY: slice.jumpY,
          slotIndex: 0,
        },
        pose
      );

      applyPoseToRig(articulated, pose);
      applyPoseToHeroRig(hero, pose);

      artRoot.updateMatrixWorld(true);
      hero.root.updateMatrixWorld(true);

      // Every bone world matrix must be completely finite
      for (const boneName of HERO_BONE_NAMES) {
        const m = hero.bones[boneName].matrixWorld.elements;
        for (let i = 0; i < 16; i++) {
          expect(Number.isFinite(m[i]), `${slice.label} ${boneName} elem[${i}]`).toBe(true);
        }
      }

      // Check 100% coordinate parity on key joints (Pelvis, Shoulders, Elbows, Wrists, Palms, Knees, Feet)
      const pairs: Array<[string, THREE.Object3D, THREE.Object3D]> = [
        ['Pelvis', hero.bones.Pelvis, articulated.pelvisPivot],
        ['L_Shoulder', hero.bones.L_Shoulder, articulated.leftShoulderPivot],
        ['R_Shoulder', hero.bones.R_Shoulder, articulated.rightShoulderPivot],
        ['L_Elbow', hero.bones.L_Elbow, articulated.leftElbowPivot],
        ['R_Elbow', hero.bones.R_Elbow, articulated.rightElbowPivot],
        ['L_Wrist', hero.bones.L_Wrist, articulated.leftWristPivot],
        ['R_Wrist', hero.bones.R_Wrist, articulated.rightWristPivot],
        ['L_PalmSocket', hero.leftPalmSocket, articulated.leftHandSocket],
        ['R_PalmSocket', hero.rightPalmSocket, articulated.rightHandSocket],
        ['L_Knee', hero.bones.L_Knee, articulated.leftKneePivot],
        ['R_Knee', hero.bones.R_Knee, articulated.rightKneePivot],
        ['L_Toe', hero.bones.L_Toe, articulated.leftToePivot],
        ['R_Toe', hero.bones.R_Toe, articulated.rightToePivot],
      ];

      for (const [jointLabel, hObj, aObj] of pairs) {
        hObj.getWorldPosition(pHero);
        aObj.getWorldPosition(pArt);
        expect(
          pHero.distanceTo(pArt),
          `${slice.label} joint ${jointLabel} world parity`
        ).toBeLessThan(1e-4);
      }
    }

    // Verify 10-channel independent finger array drives each finger individually
    const fingers10 = new Float32Array([0.1, 0.2, 0.3, 0.4, 0.5, 0.2, 0.85, 0.9, 0.45, 0.35]);
    applyPoseToHeroRig(hero, pose, fingers10);
    expect(hero.bones.R_Middle1.rotation.x).toBeGreaterThan(hero.bones.R_Pinky1.rotation.x);
    expect(hero.bones.L_Pinky1.rotation.x).toBeGreaterThan(hero.bones.L_Index1.rotation.x);

    hero.dispose();
    disposeSharedRigGeometries(sharedGeos);
  });

  it('applies anthropometric DNA build cleanly without negative or sheared bone determinants', () => {
    const hero = buildProceduralHeroSkinnedRig();
    const wembyDna = resolvePlayerAppearanceDNA(
      'Victor Wembanyama',
      'wemby-1',
      'C',
      1.13,
      0.88,
      1.24,
      2026
    );
    const shaqDna = resolvePlayerAppearanceDNA(
      "Shaquille O'Neal",
      'shaq-34',
      'C',
      1.09,
      1.24,
      1.12,
      2001
    );

    for (const [dna, heightCm] of [
      [wembyDna, 224],
      [shaqDna, 216],
    ] as const) {
      applyHeroAthleteBuild(hero, dna, heightCm);
      hero.root.updateMatrixWorld(true);

      for (const boneName of HERO_BONE_NAMES) {
        const det = hero.bones[boneName].matrixWorld.determinant();
        expect(Number.isFinite(det)).toBe(true);
        expect(det).toBeGreaterThan(0.2);
      }
    }

    // Wingspan scaling properly updates dynamic arm lengths
    applyHeroAthleteBuild(hero, wembyDna, 224, 1.32);
    expect(hero.upperArmLen).toBeGreaterThan(0.31);
    expect(hero.foreArmLen).toBeGreaterThan(0.29);
    expect(hero.bones.R_Elbow.position.y).toBeCloseTo(-hero.upperArmLen, 5);
    expect(hero.bones.R_Wrist.position.y).toBeCloseTo(-hero.foreArmLen, 5);

    hero.dispose();
  });

  it('differentiates hold, shoot-release gooseneck, and dribble-push in applyFiveFingerBallWrap with valid anatomical bounds', async () => {
    const template = await loadHeroTemplateFromDisk();
    const hero = createHeroSkinnedRigFromAsset(template);
    const pose = createZeroPose();
    pose.rShoulderX = -1.6;
    pose.rElbowX = -1.1;
    applyPoseToHeroRig(hero, pose);
    hero.root.updateMatrixWorld(true);

    const ballRadius = 0.19;
    const palmWorld = new THREE.Vector3();
    hero.rightPalmSocket.getWorldPosition(palmWorld);
    const ballPos = palmWorld.clone().add(new THREE.Vector3(0, 0.05, ballRadius));

    // 1. Hold mode: cupped around 0.19m sphere with opposed thumb
    applyFiveFingerBallWrap(hero, {
      hand: 'right',
      ballWorldPos: ballPos,
      ballRadius,
      mode: 'hold',
    });
    const holdIndex1 = hero.bones.R_Index1.rotation.x;
    const holdMiddle1 = hero.bones.R_Middle1.rotation.x;
    const holdIndexSplay = hero.bones.R_Index1.rotation.z;
    const holdThumbOpp = hero.bones.R_Thumb1.rotation.z;
    expect(holdIndex1).toBeGreaterThan(0.35);
    expect(holdMiddle1).toBeGreaterThan(0.35);
    // On right hand (medialSign = -1), opposed thumb curls in +Z direction across palm
    expect(holdThumbOpp).toBeGreaterThan(0.2);

    // 2. Shoot-release mode: index + middle goose-neck follow-through snaps deeper than ring/pinky/thumb
    applyFiveFingerBallWrap(hero, {
      hand: 'right',
      ballWorldPos: ballPos,
      ballRadius,
      mode: 'shoot-release',
      releaseProgress: 1.0,
    });
    const relIndex1 = hero.bones.R_Index1.rotation.x;
    const relMiddle1 = hero.bones.R_Middle1.rotation.x;
    const relRing1 = hero.bones.R_Ring1.rotation.x;
    const relPinky1 = hero.bones.R_Pinky1.rotation.x;
    const relThumb1 = hero.bones.R_Thumb1.rotation.x;

    expect(relIndex1).toBeGreaterThan(holdIndex1 + 0.2);
    expect(relMiddle1).toBeGreaterThan(holdMiddle1 + 0.2);
    expect(relIndex1).toBeGreaterThan(relRing1 + 0.25);
    expect(relMiddle1).toBeGreaterThan(relPinky1 + 0.35);
    expect(relMiddle1).toBeGreaterThan(relThumb1 + 0.5);

    // 3. Dribble-push mode: flatter proximal MCP (wide spread palm pressure) + wider finger splay than hold
    applyFiveFingerBallWrap(hero, {
      hand: 'right',
      ballWorldPos: ballPos,
      ballRadius,
      mode: 'dribble-push',
    });
    const dribIndex1 = hero.bones.R_Index1.rotation.x;
    const dribMiddle1 = hero.bones.R_Middle1.rotation.x;
    const dribIndexSplay = hero.bones.R_Index1.rotation.z;
    const dribPinkySplay = hero.bones.R_Pinky1.rotation.z;

    expect(dribIndex1).toBeLessThan(holdIndex1 - 0.15);
    expect(dribMiddle1).toBeLessThan(holdMiddle1 - 0.15);
    expect(Math.abs(dribIndexSplay)).toBeGreaterThan(Math.abs(holdIndexSplay));
    expect(Math.abs(dribPinkySplay - dribIndexSplay)).toBeGreaterThan(0.45);

    // 4. Verify all 5 modes stay strictly within anatomical bounds on both left & right hands
    const modes = ['hold', 'shoot-load', 'shoot-release', 'dribble-push', 'rebound-grab'] as const;
    for (const hand of ['left', 'right'] as const) {
      const prefix = hand === 'left' ? 'L' : 'R';
      for (const mode of modes) {
        applyFiveFingerBallWrap(hero, {
          hand,
          ballWorldPos: ballPos,
          ballRadius,
          mode,
          releaseProgress: 0.85,
        });
        for (const f of ['Thumb', 'Index', 'Middle', 'Ring', 'Pinky'] as const) {
          const b1 = hero.bones[`${prefix}_${f}1`];
          const b2 = hero.bones[`${prefix}_${f}2`];
          expect(b1.rotation.x).toBeGreaterThanOrEqual(-0.4);
          expect(b1.rotation.x).toBeLessThanOrEqual(1.35);
          expect(b2.rotation.x).toBeGreaterThanOrEqual(-0.3);
          expect(b2.rotation.x).toBeLessThanOrEqual(1.4);
          expect(Math.abs(b1.rotation.z)).toBeLessThanOrEqual(0.65);
        }
      }
    }

    hero.dispose();
  });
});

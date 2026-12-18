import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import {
  HERO_ATHLETE_GLB_URL,
  HERO_BONE_NAMES,
  HERO_EXPRESSION_MOODS,
  HERO_MESH_NAMES,
  HERO_PELVIS_Y,
  HERO_SPINE_Y,
  applyFiveFingerBallWrap,
  applyHeroAthleteBuild,
  applyHeroClothInertia,
  applyHeroExpression,
  applyHeroTeamUniform,
  applyHeroWrinkleFlex,
  applyPoseToHeroRig,
  buildProceduralHeroSkinnedRig,
  createHeroSkinnedRigFromAsset,
  getHeroFabricWeaveTexture,
  getHeroFaceTexture,
  getHeroJerseyWrinkleTexture,
  getHeroShortsTexture,
  getHeroShortsWrinkleTexture,
  getHeroSkinMicroTexture,
  groundHeroRigToFloor,
  parseHeroAthleteGlbBuffer,
  setHeroShadowCasting,
} from '../heroSkinnedRig';
import {
  NBA_FORE_ARM_LEN,
  NBA_HEAD_ELLIPSOID,
  NBA_PELVIS_Y,
  NBA_UPPER_ARM_LEN,
  NBA_WORLD_PIVOTS,
} from '../nbaSkeletonSpec';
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
      if (y > 1.20 && y < 1.50) {
        if (z > 0.10 && Math.abs(x) < 0.03) frontCenterU.push(u);
        if (z < -0.09 && Math.abs(x) < 0.03) backCenterU.push(u);
        if (z > 0.06 && x < -0.04 && x > -0.15) frontLeftU.push(u);
        if (z > 0.06 && x > 0.04 && x < 0.15) frontRightU.push(u);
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

    // Uniform re-skinning with crisp multi-tone DataTextures on HeroShoes & HeroShorts
    applyHeroTeamUniform(heroB, {
      primaryColor: new THREE.Color(0xce1141),
      secondaryColor: new THREE.Color(0x111111),
      skinHex: 0x7b4c2f,
      isHome: false,
    });
    expect(heroB.materials.skinMat.color.getHex()).toBe(0x7b4c2f);
    expect(heroB.materials.shoeMat.map).toBeInstanceOf(THREE.DataTexture);
    expect(heroB.materials.shortsMat.map).toBeInstanceOf(THREE.DataTexture);
    expect(heroB.materials.shoeMat.color.getHex()).toBe(0xffffff);
    expect(heroB.materials.shortsMat.color.getHex()).toBe(0xffffff);

    // Verify HeroShoes texture contains crisp white midsole (v≈0.16), team red upper (v≈0.45), and white crew sock (v≈0.82)
    const shoeImg = (heroB.materials.shoeMat.map as THREE.DataTexture).image;
    const shoeData = shoeImg.data as Uint8Array;
    const samplePixel = (data: Uint8Array, w: number, h: number, u: number, v: number) => {
      const px = Math.min(w - 1, Math.max(0, Math.round(u * (w - 1))));
      const py = Math.min(h - 1, Math.max(0, Math.round(v * (h - 1))));
      const i = (py * w + px) * 4;
      return [data[i], data[i + 1], data[i + 2]] as const;
    };
    const [msR, msG, msB] = samplePixel(shoeData, shoeImg.width, shoeImg.height, 0.5, 0.16);
    expect(msR).toBeGreaterThan(225);
    expect(msG).toBeGreaterThan(225);
    expect(msB).toBeGreaterThan(225);
    const [upR, upG] = samplePixel(shoeData, shoeImg.width, shoeImg.height, 0.5, 0.58);
    expect(upR).toBeGreaterThan(150);
    expect(upG).toBeLessThan(60);
    const [skR, skG, skB] = samplePixel(shoeData, shoeImg.width, shoeImg.height, 0.5, 0.82);
    expect(skR).toBeGreaterThan(225);
    expect(skG).toBeGreaterThan(225);
    expect(skB).toBeGreaterThan(225);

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

      // Check 100% coordinate parity across ALL 23 body bones + palm sockets
      const pairs: Array<[string, THREE.Object3D, THREE.Object3D]> = [
        ['Pelvis', hero.bones.Pelvis, articulated.pelvisPivot],
        ['Spine', hero.bones.Spine, articulated.spinePivot],
        ['Chest', hero.bones.Chest, articulated.chestPivot],
        ['Neck', hero.bones.Neck, articulated.neckPivot],
        ['Head', hero.bones.Head, articulated.headPivot],
        ['L_Clavicle', hero.bones.L_Clavicle, articulated.leftClaviclePivot],
        ['R_Clavicle', hero.bones.R_Clavicle, articulated.rightClaviclePivot],
        ['L_Shoulder', hero.bones.L_Shoulder, articulated.leftShoulderPivot],
        ['R_Shoulder', hero.bones.R_Shoulder, articulated.rightShoulderPivot],
        ['L_Elbow', hero.bones.L_Elbow, articulated.leftElbowPivot],
        ['R_Elbow', hero.bones.R_Elbow, articulated.rightElbowPivot],
        ['L_Forearm', hero.bones.L_Forearm, articulated.leftForearmTwistPivot],
        ['R_Forearm', hero.bones.R_Forearm, articulated.rightForearmTwistPivot],
        ['L_Wrist', hero.bones.L_Wrist, articulated.leftWristPivot],
        ['R_Wrist', hero.bones.R_Wrist, articulated.rightWristPivot],
        ['L_PalmSocket', hero.leftPalmSocket, articulated.leftHandSocket],
        ['R_PalmSocket', hero.rightPalmSocket, articulated.rightHandSocket],
        ['L_Hip', hero.bones.L_Hip, articulated.leftHipPivot],
        ['R_Hip', hero.bones.R_Hip, articulated.rightHipPivot],
        ['L_Knee', hero.bones.L_Knee, articulated.leftKneePivot],
        ['R_Knee', hero.bones.R_Knee, articulated.rightKneePivot],
        ['L_Ankle', hero.bones.L_Ankle, articulated.leftAnklePivot],
        ['R_Ankle', hero.bones.R_Ankle, articulated.rightAnklePivot],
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

    // Wingspan scaling properly updates dynamic arm lengths (split cleanly across L/R_Forearm & L/R_Wrist)
    applyHeroAthleteBuild(hero, wembyDna, 224, 1.32);
    expect(hero.upperArmLen).toBeGreaterThan(NBA_UPPER_ARM_LEN);
    expect(hero.foreArmLen).toBeGreaterThan(NBA_FORE_ARM_LEN);
    expect(hero.bones.R_Elbow.position.y).toBeCloseTo(-hero.upperArmLen, 5);
    expect(hero.bones.R_Forearm.position.y).toBeCloseTo(-hero.foreArmLen * 0.5, 5);
    expect(hero.bones.R_Wrist.position.y).toBeCloseTo(-hero.foreArmLen * 0.5, 5);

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

  it('prevents thigh-through-shorts clipping in deep defensive squat via matched hip skinning and clearance', async () => {
    const template = await loadHeroTemplateFromDisk();
    const hero = createHeroSkinnedRigFromAsset(template);

    // Extreme deep defensive squat (wide athletic stance + deep hip & knee flexion)
    const squat = createZeroPose();
    squat.pelvisY = -0.22;
    squat.pelvisPitch = 0.24;
    squat.lHipX = -1.35;
    squat.rHipX = -1.35;
    squat.lHipZ = -0.35;
    squat.rHipZ = 0.35;
    squat.lKneeX = 1.85;
    squat.rKneeX = 1.85;
    squat.lAnkleX = -0.45;
    squat.rAnkleX = -0.45;

    applyPoseToHeroRig(hero, squat);
    hero.root.updateMatrixWorld(true);
    hero.skeleton.update();

    // Helper: compute exact Linear Blend Skinning world position for a vertex
    const boneMats = hero.skeleton.bones.map((bone, idx) =>
      new THREE.Matrix4().multiplyMatrices(bone.matrixWorld, hero.skeleton.boneInverses[idx])
    );
    const skinVertex = (
      geo: THREE.BufferGeometry,
      vertIdx: number,
      out: THREE.Vector3
    ): THREE.Vector3 => {
      const pos = geo.attributes.position as THREE.BufferAttribute;
      const si = geo.attributes.skinIndex as THREE.BufferAttribute;
      const sw = geo.attributes.skinWeight as THREE.BufferAttribute;
      const bindV = new THREE.Vector3(pos.getX(vertIdx), pos.getY(vertIdx), pos.getZ(vertIdx));
      const tmp = new THREE.Vector3();
      out.set(0, 0, 0);
      const bIds = [si.getX(vertIdx), si.getY(vertIdx), si.getZ(vertIdx), si.getW(vertIdx)];
      const wts = [sw.getX(vertIdx), sw.getY(vertIdx), sw.getZ(vertIdx), sw.getW(vertIdx)];
      for (let k = 0; k < 4; k++) {
        if (wts[k] <= 1e-6) continue;
        tmp.copy(bindV).applyMatrix4(boneMats[bIds[k]]);
        out.addScaledVector(tmp, wts[k]);
      }
      return out;
    };

    const hipPosL = new THREE.Vector3();
    const kneePosL = new THREE.Vector3();
    const hipPosR = new THREE.Vector3();
    const kneePosR = new THREE.Vector3();
    hero.bones.L_Hip.getWorldPosition(hipPosL);
    hero.bones.L_Knee.getWorldPosition(kneePosL);
    hero.bones.R_Hip.getWorldPosition(hipPosR);
    hero.bones.R_Knee.getWorldPosition(kneePosR);

    const radialDistFromAxis = (p: THREE.Vector3, a: THREE.Vector3, b: THREE.Vector3) => {
      const ab = b.clone().sub(a);
      const t = THREE.MathUtils.clamp(p.clone().sub(a).dot(ab) / Math.max(1e-6, ab.lengthSq()), 0, 1);
      const proj = a.clone().addScaledVector(ab, t);
      return { r: p.distanceTo(proj), t };
    };

    // Measure min outer shorts radius vs max concealed thigh radius along each thigh axis (t ∈ [0.10, 0.72])
    const shortsGeo = hero.shortsMesh.geometry;
    const shortsPos = shortsGeo.attributes.position as THREE.BufferAttribute;
    const minShortsRadiusL = new Array<number>(6).fill(Infinity);
    const minShortsRadiusR = new Array<number>(6).fill(Infinity);
    const skinned = new THREE.Vector3();

    for (let i = 0; i < shortsPos.count; i++) {
      const by = shortsPos.getY(i);
      const bx = shortsPos.getX(i);
      // Exclude inner hem return lip (by ≈ 0.642, smaller inner radius) and top waistband (by > 0.99)
      if (by < 0.65 || by > 0.98 || Math.abs(bx) < 0.02) continue;
      skinVertex(shortsGeo, i, skinned);
      const isLeft = bx < 0;
      const { r, t } = radialDistFromAxis(
        skinned,
        isLeft ? hipPosL : hipPosR,
        isLeft ? kneePosL : kneePosR
      );
      if (t >= 0.08 && t <= 0.84) {
        const bin = Math.min(5, Math.floor(((t - 0.08) / 0.76) * 6));
        if (isLeft) minShortsRadiusL[bin] = Math.min(minShortsRadiusL[bin], r);
        else minShortsRadiusR[bin] = Math.min(minShortsRadiusR[bin], r);
      }
    }

    const skinGeo = hero.bodySkinMesh.geometry;
    const skinPos = skinGeo.attributes.position as THREE.BufferAttribute;
    const skinSi = skinGeo.attributes.skinIndex as THREE.BufferAttribute;
    const legBoneIndices = new Set<number>([
      hero.skeleton.bones.indexOf(hero.bones.L_Hip),
      hero.skeleton.bones.indexOf(hero.bones.R_Hip),
      hero.skeleton.bones.indexOf(hero.bones.L_Knee),
      hero.skeleton.bones.indexOf(hero.bones.R_Knee),
      hero.skeleton.bones.indexOf(hero.bones.Pelvis),
    ]);
    let checkedConcealedThighVerts = 0;
    let clippedVerts = 0;
    let hipCreaseSkinVerts = 0;

    for (let i = 0; i < skinPos.count; i++) {
      if (!legBoneIndices.has(skinSi.getX(i))) continue;
      const by = skinPos.getY(i);
      const bx = skinPos.getX(i);
      // Verify no redundant skin leg geometry sits inside the hip-flexion crease (y ∈ (0.75, 0.99))
      if (by > 0.75 && by < 0.99) {
        hipCreaseSkinVerts++;
      }
      // Concealed upper-thigh vertices (inside HeroShorts leg sleeves, y ∈ [0.64, 0.74])
      if (by < 0.64 || by > 0.74) continue;
      skinVertex(skinGeo, i, skinned);
      const isLeft = bx < 0;
      const { r, t } = radialDistFromAxis(
        skinned,
        isLeft ? hipPosL : hipPosR,
        isLeft ? kneePosL : kneePosR
      );
      if (t >= 0.08 && t <= 0.84) {
        const bin = Math.min(5, Math.floor(((t - 0.08) / 0.76) * 6));
        const shortsR = isLeft ? minShortsRadiusL[bin] : minShortsRadiusR[bin];
        if (Number.isFinite(shortsR)) {
          checkedConcealedThighVerts++;
          if (r >= shortsR - 0.002) clippedVerts++;
        }
      }
    }

    expect(hipCreaseSkinVerts).toBe(0);
    expect(checkedConcealedThighVerts).toBeGreaterThanOrEqual(30);
    expect(clippedVerts).toBe(0);

    hero.dispose();
  });

  it('preserves strict M4b GLB budget (<=8000 tris, <320KB) and non-mirrored HeroHead front-face + eyeball UVs', async () => {
    const bytes = await readHeroGlbBytes();
    expect(bytes.byteLength).toBeLessThan(320 * 1024);

    const template = await loadHeroTemplateFromDisk();
    let totalTris = 0;
    let meshCount = 0;
    template.traverse((obj) => {
      const m = obj as THREE.SkinnedMesh;
      if (!m.isSkinnedMesh) return;
      meshCount++;
      totalTris += m.geometry.index
        ? m.geometry.index.count / 3
        : m.geometry.attributes.position.count / 3;
    });
    expect(meshCount).toBe(5);
    expect(totalTris).toBeLessThanOrEqual(8000);

    const head = template.getObjectByName('HeroHead') as THREE.SkinnedMesh;
    const pos = head.geometry.attributes.position as THREE.BufferAttribute;
    const uv = head.geometry.attributes.uv as THREE.BufferAttribute;

    const frontCenterU: number[] = [];
    const frontLeftU: number[] = [];
    const frontRightU: number[] = [];
    const leftEyeU: number[] = [];
    const rightEyeU: number[] = [];
    const eyeV: number[] = [];

    for (let i = 0; i < pos.count; i++) {
      const x = pos.getX(i);
      const y = pos.getY(i);
      const z = pos.getZ(i);
      const u = uv.getX(i);
      const v = uv.getY(i);

      if (z > 0.075 && y > 1.78 && y < 1.92) {
        if (Math.abs(x) < 0.012) frontCenterU.push(u);
        if (x < -0.018 && x > -0.07) frontLeftU.push(u);
        if (x > 0.018 && x < 0.07) frontRightU.push(u);
      }

      // Eyeball domes centered at (±0.0232, 1.8543, 0.0900), radius 0.0105
      const side = x < 0 ? -1 : 1;
      const distEye = Math.hypot(x - side * 0.0232, y - 1.8543, z - 0.0900);
      if (z > 0.0900 && distEye <= 0.0115) {
        if (side < 0) leftEyeU.push(u);
        else rightEyeU.push(u);
        eyeV.push(v);
      }
    }

    const mean = (arr: number[]) => arr.reduce((a, b) => a + b, 0) / arr.length;
    expect(frontCenterU.length).toBeGreaterThan(0);
    expect(Math.abs(mean(frontCenterU) - 0.25)).toBeLessThan(0.015);
    // Non-mirrored reading order on front face (+Z): viewer's left (-X) < viewer's right (+X)
    expect(mean(frontLeftU)).toBeLessThan(0.24);
    expect(mean(frontRightU)).toBeGreaterThan(0.26);
    expect(mean(frontLeftU)).toBeLessThan(mean(frontRightU));

    // Eyeball domes must have continuous UV spread (not collapsed to a single UV point!)
    expect(leftEyeU.length).toBeGreaterThanOrEqual(20);
    expect(rightEyeU.length).toBeGreaterThanOrEqual(20);
    expect(Math.max(...leftEyeU) - Math.min(...leftEyeU)).toBeGreaterThan(0.02);
    expect(Math.max(...rightEyeU) - Math.min(...rightEyeU)).toBeGreaterThan(0.02);
    expect(Math.max(...eyeV) - Math.min(...eyeV)).toBeGreaterThan(0.03);
  });

  it('generates expressive HeroHead face DataTextures with sclera, dark iris/pupil, bright arena catchlights, and 5 distinct moods', () => {
    const skinHex = 0xc8916b;
    const neutralTex = getHeroFaceTexture(skinHex, 'neutral');
    expect(neutralTex).toBeInstanceOf(THREE.DataTexture);
    expect(neutralTex.userData.heroSharedTex).toBe(true);
    // Cache hit returns identical instance
    expect(getHeroFaceTexture(skinHex, 'neutral')).toBe(neutralTex);

    const img = neutralTex.image;
    const data = img.data as Uint8Array;
    const w = img.width;
    const h = img.height;

    const sampleRgb = (tex: THREE.DataTexture, u: number, v: number) => {
      const d = tex.image.data as Uint8Array;
      const tw = tex.image.width;
      const th = tex.image.height;
      const px = Math.min(tw - 1, Math.max(0, Math.round(u * (tw - 1))));
      const py = Math.min(th - 1, Math.max(0, Math.round(v * (th - 1))));
      const i = (py * tw + px) * 4;
      return [d[i], d[i + 1], d[i + 2]] as const;
    };

    // Check BOTH left & right eyes for crisp sclera, dark pupil, and bright white arena catchlight
    for (const eyeU of [0.25 - 0.0462, 0.25 + 0.0462]) {
      const [scR, scG, scB] = sampleRgb(neutralTex, eyeU + 0.0105, 0.519);
      expect(scR).toBeGreaterThan(195);
      expect(scG).toBeGreaterThan(190);
      expect(scB).toBeGreaterThan(185);

      const [puR, puG, puB] = sampleRgb(neutralTex, eyeU, 0.519);
      expect(puR).toBeLessThan(40);
      expect(puG).toBeLessThan(35);
      expect(puB).toBeLessThan(35);

      const [clR, clG, clB] = sampleRgb(neutralTex, eyeU - 0.0024, 0.519 + 0.0036);
      expect(clR).toBeGreaterThanOrEqual(245);
      expect(clG).toBeGreaterThanOrEqual(245);
      expect(clB).toBeGreaterThanOrEqual(245);
    }

    // Warm tonal depth (nose bridge highlight brighter than under-chin/jaw shadow — NOT flat plastic!)
    const [noseR] = sampleRgb(neutralTex, 0.25, 0.48);
    const [chinShadowR] = sampleRgb(neutralTex, 0.25, 0.04);
    expect(noseR).toBeGreaterThan(chinShadowR + 25);

    // Every pair of the 5 expression moods must differ cleanly in brow/mouth pixels
    const moodTextures = HERO_EXPRESSION_MOODS.map((m) => getHeroFaceTexture(skinHex, m));
    for (let a = 0; a < moodTextures.length; a++) {
      for (let b = a + 1; b < moodTextures.length; b++) {
        const dA = moodTextures[a].image.data as Uint8Array;
        const dB = moodTextures[b].image.data as Uint8Array;
        let diffPixels = 0;
        for (let py = Math.floor(h * 0.24); py <= Math.ceil(h * 0.65); py++) {
          for (let px = Math.floor(w * 0.16); px <= Math.ceil(w * 0.34); px++) {
            const idx = (py * w + px) * 4;
            const delta =
              Math.abs(dA[idx] - dB[idx]) +
              Math.abs(dA[idx + 1] - dB[idx + 1]) +
              Math.abs(dA[idx + 2] - dB[idx + 2]);
            if (delta > 15) diffPixels++;
          }
        }
        expect(
          diffPixels,
          `Mood pair ${HERO_EXPRESSION_MOODS[a]} vs ${HERO_EXPRESSION_MOODS[b]} should be distinct`
        ).toBeGreaterThan(35);
      }
    }
    expect(data.byteLength).toBe(w * h * 4);
  });

  it('makes applyHeroExpression idempotent and zero-alloc on repeat mood while swapping cached textures in O(1)', async () => {
    const template = await loadHeroTemplateFromDisk();
    const hero = createHeroSkinnedRigFromAsset(template, { skinHex: 0x9c6844 });

    expect(hero.expressionMood).toBe('neutral');
    const initialMap = hero.materials.headMat.map;
    expect(initialMap).toBe(getHeroFaceTexture(0x9c6844, 'neutral'));

    const versionBefore = hero.materials.headMat.version;
    // Repeat call with unchanged mood must be a strict no-op
    applyHeroExpression(hero, 'neutral');
    expect(hero.materials.headMat.map).toBe(initialMap);
    expect(hero.materials.headMat.version).toBe(versionBefore);

    // Switching through all moods swaps cached textures without triggering shader recompile
    for (const mood of HERO_EXPRESSION_MOODS) {
      applyHeroExpression(hero, mood);
      expect(hero.expressionMood).toBe(mood);
      expect(hero.materials.headMat.map).toBe(getHeroFaceTexture(0x9c6844, mood));
      expect(hero.materials.headMat.version).toBe(versionBefore);
      // Repeat call stays idempotent
      applyHeroExpression(hero, mood);
      expect(hero.materials.headMat.map).toBe(getHeroFaceTexture(0x9c6844, mood));
      expect(hero.materials.headMat.version).toBe(versionBefore);
    }

    // Re-skinning uniform updates skinHex and keeps current expression mood active
    applyHeroExpression(hero, 'celebrate');
    applyHeroTeamUniform(hero, {
      primaryColor: new THREE.Color(0x007a33),
      secondaryColor: new THREE.Color(0xffffff),
      skinHex: 0xbe8960,
      isHome: true,
    });
    expect(hero.skinHex).toBe(0xbe8960);
    expect(hero.expressionMood).toBe('celebrate');
    expect(hero.materials.headMat.map).toBe(getHeroFaceTexture(0xbe8960, 'celebrate'));

    hero.dispose();
  });

  it('calibrates skin sheen, fabric micro-weave, shorts brightness, and strict anti-overexposure bounds', async () => {
    const skinMicro = getHeroSkinMicroTexture();
    const fabricWeave = getHeroFabricWeaveTexture();
    const jerseyWrinkle = getHeroJerseyWrinkleTexture();
    const shortsWrinkle = getHeroShortsWrinkleTexture();
    // Singleton cache guarantee
    expect(getHeroSkinMicroTexture()).toBe(skinMicro);
    expect(getHeroFabricWeaveTexture()).toBe(fabricWeave);
    expect(getHeroJerseyWrinkleTexture()).toBe(jerseyWrinkle);
    expect(getHeroShortsWrinkleTexture()).toBe(shortsWrinkle);
    expect(skinMicro.userData.heroSharedTex).toBe(true);
    expect(fabricWeave.userData.heroSharedTex).toBe(true);
    expect(jerseyWrinkle.userData.heroSharedTex).toBe(true);
    expect(shortsWrinkle.userData.heroSharedTex).toBe(true);
    expect(jerseyWrinkle.image.width).toBe(256);
    expect(jerseyWrinkle.image.height).toBe(256);
    expect(shortsWrinkle.image.width).toBe(256);
    expect(shortsWrinkle.image.height).toBe(256);

    // All micro-detail & dynamic wrinkle bump maps must contain rich non-flat micro-relief variation
    for (const tex of [skinMicro, fabricWeave, jerseyWrinkle, shortsWrinkle]) {
      const bytes = tex.image.data as Uint8Array;
      let minV = 255;
      let maxV = 0;
      for (let i = 0; i < bytes.length; i += 4) {
        if (bytes[i] < minV) minV = bytes[i];
        if (bytes[i] > maxV) maxV = bytes[i];
      }
      expect(maxV - minV).toBeGreaterThan(35);
    }

    const template = await loadHeroTemplateFromDisk();
    const hero = createHeroSkinnedRigFromAsset(template, {
      primaryColor: new THREE.Color(0x1d4ed8),
      secondaryColor: new THREE.Color(0xf8fafc),
      skinHex: 0xc8916b,
    });

    const { skinMat, headMat, jerseyMat, shortsMat, shoeMat } = hero.materials;

    // Skin sheen + micro-detail calibrated against bloom/overexposure
    expect(skinMat.roughness).toBeCloseTo(0.56, 2);
    expect(skinMat.metalness).toBeLessThanOrEqual(0.05);
    expect(skinMat.bumpMap).toBe(skinMicro);
    expect(skinMat.bumpScale).toBeCloseTo(0.0025, 4);
    expect(skinMat.envMapIntensity).toBeLessThanOrEqual(0.45);
    expect(skinMat.emissiveIntensity).toBe(0);

    expect(headMat.roughness).toBeGreaterThanOrEqual(0.52);
    expect(headMat.roughness).toBeLessThanOrEqual(0.66);
    expect(headMat.bumpMap).toBe(skinMicro);
    expect(headMat.envMapIntensity).toBeLessThanOrEqual(0.45);
    expect(headMat.emissiveIntensity).toBe(0);

    // Jersey & Shorts athletic mesh + dynamic wrinkle bump maps & anti-overexposure
    expect(jerseyMat.roughness).toBeCloseTo(0.74, 2);
    expect(jerseyMat.bumpMap).toBe(jerseyWrinkle);
    expect(jerseyMat.bumpScale).toBeCloseTo(0.004, 4);
    expect(jerseyMat.envMapIntensity).toBeLessThanOrEqual(0.4);
    expect(jerseyMat.emissiveIntensity).toBeLessThanOrEqual(0.03);

    expect(shortsMat.roughness).toBeCloseTo(0.74, 2);
    expect(shortsMat.bumpMap).toBe(shortsWrinkle);
    expect(shortsMat.bumpScale).toBeCloseTo(0.004, 4);
    expect(shortsMat.envMapIntensity).toBeLessThanOrEqual(0.4);
    expect(shortsMat.emissiveIntensity).toBe(0);

    expect(shoeMat.emissiveIntensity).toBe(0);

    // Calibrated HeroShorts base tone reads cohesively with primary jersey color (not over-darkened)
    const shortsTex = getHeroShortsTexture(new THREE.Color(0x1d4ed8), new THREE.Color(0xf8fafc));
    const sData = shortsTex.image.data as Uint8Array;
    const sw = shortsTex.image.width;
    const sh = shortsTex.image.height;
    const midIdx = (Math.round(sh * 0.5) * sw + Math.round(sw * 0.25)) * 4;
    // Blue channel of 0x1d4ed8 is 216; at calibrated 0.86x it should sit cleanly > 165 (vs old ~130)
    expect(sData[midIdx + 2]).toBeGreaterThan(165);
    expect(sData[midIdx + 2]).toBeLessThanOrEqual(216);

    hero.dispose();
  });

  it('produces bounded, finite cloth/hem inertia that preserves foot-lock and decays smoothly to zero', async () => {
    const template = await loadHeroTemplateFromDisk();
    const hero = createHeroSkinnedRigFromAsset(template);
    const pose = createZeroPose();
    pose.pelvisY = -0.05;
    pose.spinePitch = 0.08;
    applyPoseToHeroRig(hero, pose);
    hero.root.updateMatrixWorld(true);

    const lFootBefore = new THREE.Vector3();
    const rFootBefore = new THREE.Vector3();
    hero.bones.L_Toe.getWorldPosition(lFootBefore);
    hero.bones.R_Toe.getWorldPosition(rFootBefore);

    // Drive explosive lateral cut + forward burst + vertical jump
    for (let f = 0; f < 30; f++) {
      applyHeroClothInertia(hero, 12.0, -9.0, 3.8, 1 / 60);
      expect(Number.isFinite(hero.clothInertia.swayX)).toBe(true);
      expect(Number.isFinite(hero.clothInertia.swayZ)).toBe(true);
      expect(Number.isFinite(hero.clothInertia.hemLiftY)).toBe(true);
      expect(Math.abs(hero.clothInertia.swayX)).toBeLessThanOrEqual(0.04 + 1e-6);
      expect(Math.abs(hero.clothInertia.swayZ)).toBeLessThanOrEqual(0.04 + 1e-6);
      expect(Math.abs(hero.clothInertia.hemLiftY)).toBeLessThanOrEqual(0.012 + 1e-6);
    }

    const peakSwayX = Math.abs(hero.clothInertia.swayX);
    const peakSwayZ = Math.abs(hero.clothInertia.swayZ);
    const peakHemY = Math.abs(hero.clothInertia.hemLiftY);
    expect(peakSwayX).toBeGreaterThan(0.01);
    expect(peakSwayZ).toBeGreaterThan(0.01);
    expect(peakHemY).toBeGreaterThan(0.004);

    // Foot world positions must remain 100% locked (0 drift!)
    hero.root.updateMatrixWorld(true);
    const lFootAfter = new THREE.Vector3();
    const rFootAfter = new THREE.Vector3();
    hero.bones.L_Toe.getWorldPosition(lFootAfter);
    hero.bones.R_Toe.getWorldPosition(rFootAfter);
    expect(lFootAfter.distanceTo(lFootBefore)).toBeLessThan(1e-6);
    expect(rFootAfter.distanceTo(rFootBefore)).toBeLessThan(1e-6);

    // Extreme & NaN inputs must stay strictly clamped and finite without runaway accumulation
    for (let f = 0; f < 20; f++) {
      applyHeroClothInertia(hero, 9999, -9999, 5000, 0.05);
      expect(Math.abs(hero.clothInertia.swayX)).toBeLessThanOrEqual(0.04 + 1e-6);
      expect(Math.abs(hero.clothInertia.swayZ)).toBeLessThanOrEqual(0.04 + 1e-6);
      expect(Math.abs(hero.clothInertia.hemLiftY)).toBeLessThanOrEqual(0.012 + 1e-6);
      expect(Math.abs(hero.bones.Spine.rotation.x - pose.spinePitch * 0.55)).toBeLessThanOrEqual(
        0.04 + 1e-5
      );
      expect(Math.abs(hero.bones.Spine.position.y - HERO_SPINE_Y)).toBeLessThanOrEqual(
        0.012 + 1e-5
      );
    }
    applyHeroClothInertia(hero, Number.NaN, Number.POSITIVE_INFINITY, Number.NEGATIVE_INFINITY, Number.NaN);
    expect(Number.isFinite(hero.bones.Spine.rotation.x)).toBe(true);
    expect(Number.isFinite(hero.bones.Spine.rotation.z)).toBe(true);
    expect(Number.isFinite(hero.bones.Spine.position.y)).toBe(true);

    // When acceleration stops, cloth inertia decays smoothly back toward 0
    for (let f = 0; f < 100; f++) {
      applyHeroClothInertia(hero, 0, 0, 0, 1 / 60);
    }
    expect(Math.abs(hero.clothInertia.swayX)).toBeLessThan(1e-4);
    expect(Math.abs(hero.clothInertia.swayZ)).toBeLessThan(1e-4);
    expect(Math.abs(hero.clothInertia.hemLiftY)).toBeLessThan(1e-4);
    expect(hero.bones.Spine.position.y).toBeCloseTo(HERO_SPINE_Y, 4);

    hero.dispose();
  });

  it('enforces real 8.1-head 1.98m NBA proportions, exact ground contact, and smooth dynamic wrinkle flexion', async () => {
    const template = await loadHeroTemplateFromDisk();
    const hero = createHeroSkinnedRigFromAsset(template);
    hero.root.updateMatrixWorld(true);

    // 1. Exact 8.1-head skeleton proportions (pelvisY ≈ 1.035m, exact world pivots)
    const pelvisWorld = new THREE.Vector3();
    const headWorld = new THREE.Vector3();
    const lAnkleWorld = new THREE.Vector3();
    const lToeWorld = new THREE.Vector3();
    hero.bones.Pelvis.getWorldPosition(pelvisWorld);
    hero.bones.Head.getWorldPosition(headWorld);
    hero.bones.L_Ankle.getWorldPosition(lAnkleWorld);
    hero.bones.L_Toe.getWorldPosition(lToeWorld);

    expect(HERO_PELVIS_Y).toBeCloseTo(NBA_PELVIS_Y, 5);
    expect(pelvisWorld.y).toBeCloseTo(1.035, 4);
    expect(headWorld.y).toBeCloseTo(NBA_WORLD_PIVOTS.Head[1], 4);
    expect(lAnkleWorld.y).toBeCloseTo(0.095, 4);
    expect(lToeWorld.y).toBeCloseTo(0.025, 4);

    // 2. Measure true full-body bounding height and head-to-body ratio (>= 7.5 heads, target ~8.1!)
    let minY = Infinity;
    let maxY = -Infinity;
    for (const mesh of [
      hero.bodySkinMesh,
      hero.jerseyMesh,
      hero.shortsMesh,
      hero.headMesh,
      hero.shoesMesh,
    ]) {
      const pos = mesh.geometry.attributes.position as THREE.BufferAttribute;
      for (let i = 0; i < pos.count; i++) {
        const y = pos.getY(i);
        if (y < minY) minY = y;
        if (y > maxY) maxY = y;
      }
    }
    const headPos = hero.headMesh.geometry.attributes.position as THREE.BufferAttribute;
    let headMinY = Infinity;
    let headMaxY = -Infinity;
    for (let i = 0; i < headPos.count; i++) {
      const y = headPos.getY(i);
      if (y < headMinY) headMinY = y;
      if (y > headMaxY) headMaxY = y;
    }

    const totalHeight = maxY - minY;
    const headHeight = headMaxY - headMinY;
    const headsTall = totalHeight / headHeight;

    expect(minY).toBeCloseTo(0.0, 2);
    expect(totalHeight).toBeGreaterThanOrEqual(1.94);
    expect(totalHeight).toBeLessThanOrEqual(2.02);
    expect(headHeight).toBeCloseTo(NBA_HEAD_ELLIPSOID.ry * 2, 2);
    expect(headsTall).toBeGreaterThanOrEqual(7.5);
    expect(headsTall).toBeLessThanOrEqual(8.5);

    // 3. groundHeroRigToFloor preserves y=0 grounding on neutral stance & corrects lifted rigs
    hero.root.position.y = 0.14;
    groundHeroRigToFloor(hero, 0);
    expect(hero.root.position.y).toBeCloseTo(0.0, 3);

    // 4. applyHeroWrinkleFlex smoothly increases jersey & shorts bumpScale with spinePitch / hipFlex
    applyHeroWrinkleFlex(hero, 0, 0);
    const baseJerseyBump = hero.materials.jerseyMat.bumpScale;
    const baseShortsBump = hero.materials.shortsMat.bumpScale;
    expect(baseJerseyBump).toBeCloseTo(0.004, 5);
    expect(baseShortsBump).toBeCloseTo(0.004, 5);

    applyHeroWrinkleFlex(hero, 0.25, 0.55);
    const midJerseyBump = hero.materials.jerseyMat.bumpScale;
    const midShortsBump = hero.materials.shortsMat.bumpScale;
    expect(midJerseyBump).toBeGreaterThan(baseJerseyBump);
    expect(midShortsBump).toBeGreaterThan(baseShortsBump);

    applyHeroWrinkleFlex(hero, 0.58, 1.35);
    const peakJerseyBump = hero.materials.jerseyMat.bumpScale;
    const peakShortsBump = hero.materials.shortsMat.bumpScale;
    expect(peakJerseyBump).toBeGreaterThan(midJerseyBump);
    expect(peakShortsBump).toBeGreaterThan(midShortsBump);
    expect(peakJerseyBump).toBeLessThanOrEqual(0.011 + 1e-6);
    expect(peakShortsBump).toBeLessThanOrEqual(0.012 + 1e-6);

    // Extreme & NaN inputs stay strictly clamped & finite
    applyHeroWrinkleFlex(hero, 999, -999);
    expect(hero.materials.jerseyMat.bumpScale).toBeCloseTo(0.011, 5);
    expect(hero.materials.shortsMat.bumpScale).toBeCloseTo(0.012, 5);
    applyHeroWrinkleFlex(hero, Number.NaN, Number.POSITIVE_INFINITY);
    expect(Number.isFinite(hero.materials.jerseyMat.bumpScale)).toBe(true);
    expect(Number.isFinite(hero.materials.shortsMat.bumpScale)).toBe(true);
    expect(hero.materials.jerseyMat.bumpScale).toBeGreaterThanOrEqual(0.004);
    expect(hero.materials.jerseyMat.bumpScale).toBeLessThanOrEqual(0.011);

    hero.dispose();
  });
});

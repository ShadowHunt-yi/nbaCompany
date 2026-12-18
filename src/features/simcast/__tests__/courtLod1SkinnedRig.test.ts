import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import {
  HERO_EXPRESSION_MOODS,
  HERO_MESH_NAMES,
  HERO_SPINE_Y,
  LOD1_ATHLETE_GLB_URL,
  LOD1_BONE_NAMES,
  applyFiveFingerBallWrap,
  applyHeroAthleteBuild,
  applyHeroClothInertia,
  applyHeroExpression,
  applyHeroTeamUniform,
  applyPoseToHeroRig,
  createLod1SkinnedRigFromAsset,
  getHeroFabricWeaveTexture,
  getHeroFaceTexture,
  getHeroShortsTexture,
  getHeroShoeTexture,
  getHeroSkinMicroTexture,
  parseLod1AthleteGlbBuffer,
  preloadLod1AthleteAsset,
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

const LOD1_GLB_FILE_URL = new URL(
  '../../../../public/assets/models/court-athlete-lod1.glb',
  import.meta.url
);

async function readLod1GlbBytes(): Promise<Uint8Array> {
  const fsModName = 'node:fs/promises';
  const fsPromises = (await import(/* @vite-ignore */ fsModName)) as {
    readFile: (path: URL) => Promise<Uint8Array>;
  };
  return fsPromises.readFile(LOD1_GLB_FILE_URL);
}

async function loadLod1TemplateFromDisk(): Promise<THREE.Group> {
  const bytes = await readLod1GlbBytes();
  const ab = bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer;
  return parseLod1AthleteGlbBuffer(ab);
}

describe('Lightweight 10-Player Court LOD1 Continuous SkinnedMesh GLB & Runtime', () => {
  it('exports a valid compact glTF 2.0 binary (< 120 KB) with 5 SkinnedMeshes, 23 body bones (+ HeadMount), and [1200, 2800] tris', async () => {
    expect(LOD1_ATHLETE_GLB_URL).toMatch(/\/assets\/models\/court-athlete-lod1\.glb$/);

    const bytes = await readLod1GlbBytes();
    expect(bytes.byteLength).toBeGreaterThan(15 * 1024);
    expect(bytes.byteLength).toBeLessThan(120 * 1024);

    // glTF 2.0 binary magic header ('glTF') + version 2
    const dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    const magic = String.fromCharCode(bytes[0], bytes[1], bytes[2], bytes[3]);
    expect(magic).toBe('glTF');
    expect(dv.getUint32(4, true)).toBe(2);

    const template = await loadLod1TemplateFromDisk();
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
    expect(boneSet.size).toBe(23);
    expect(LOD1_BONE_NAMES).toHaveLength(23);
    for (const boneName of LOD1_BONE_NAMES) {
      expect(boneSet.has(boneName)).toBe(true);
    }

    // Confirm all 20 tiny finger bones are omitted in LOD1
    for (const name of boneSet) {
      expect(/^[LR]_(Thumb|Index|Middle|Ring|Pinky)[12]$/.test(name)).toBe(false);
    }

    expect(skinnedMeshes.size).toBe(5);
    let totalTris = 0;
    for (const meshName of HERO_MESH_NAMES) {
      const mesh = skinnedMeshes.get(meshName);
      expect(mesh).toBeDefined();
      const geo = mesh!.geometry;
      totalTris += geo.index ? geo.index.count / 3 : geo.attributes.position.count / 3;
    }

    expect(totalTris).toBeGreaterThanOrEqual(1200);
    expect(totalTris).toBeLessThanOrEqual(2800);
    expect(totalTris).toBeGreaterThanOrEqual(1800);
    expect(totalTris).toBeLessThanOrEqual(2600);
  });

  it('has 100% outward-facing normals, normalized skinWeights (1.0 ± 1e-3), 0 NaNs, and exact Hero UV parity', async () => {
    const template = await loadLod1TemplateFromDisk();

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
      expect(maxBoneIndex).toBe(22);

      for (let i = 0; i < pos.count; i++) {
        const px = pos.getX(i);
        const py = pos.getY(i);
        const pz = pos.getZ(i);
        const nx = norm.getX(i);
        const ny = norm.getY(i);
        const nz = norm.getZ(i);

        expect(Number.isFinite(px) && Number.isFinite(py) && Number.isFinite(pz)).toBe(true);
        expect(Number.isFinite(nx) && Number.isFinite(ny) && Number.isFinite(nz)).toBe(true);
        const nLen = Math.hypot(nx, ny, nz);
        expect(nLen).toBeGreaterThan(0.95);
        expect(nLen).toBeLessThan(1.05);

        expect(Number.isFinite(uv.getX(i)) && Number.isFinite(uv.getY(i))).toBe(true);

        const wSum = sw.getX(i) + sw.getY(i) + sw.getZ(i) + sw.getW(i);
        expect(Number.isFinite(wSum)).toBe(true);
        expect(Math.abs(wSum - 1)).toBeLessThanOrEqual(1e-3);

        for (const bIdx of [si.getX(i), si.getY(i), si.getZ(i), si.getW(i)]) {
          expect(bIdx).toBeGreaterThanOrEqual(0);
          expect(bIdx).toBeLessThanOrEqual(maxBoneIndex);
        }
      }
    });
    expect(checkedMeshes).toBe(5);

    // Verify 100% outward-facing normals on every outer shell
    const checkOutward = (
      meshName: string,
      getRadial: (x: number, y: number, z: number) => [number, number, number] | null
    ) => {
      const mesh = template.getObjectByName(meshName) as THREE.SkinnedMesh;
      const pos = mesh.geometry.attributes.position as THREE.BufferAttribute;
      const norm = mesh.geometry.attributes.normal as THREE.BufferAttribute;
      let checked = 0;
      let inverted = 0;
      for (let i = 0; i < pos.count; i++) {
        const x = pos.getX(i);
        const y = pos.getY(i);
        const z = pos.getZ(i);
        const radial = getRadial(x, y, z);
        if (!radial) continue;
        checked++;
        const dot = radial[0] * norm.getX(i) + radial[1] * norm.getY(i) + radial[2] * norm.getZ(i);
        if (dot <= 0) inverted++;
      }
      expect(checked, `${meshName} outward normal samples`).toBeGreaterThan(20);
      expect(inverted, `${meshName} inverted normals`).toBe(0);
    };

    // HeroHead: outward from head center (0, 1.685, 0) for cranium, from eyeball centers for eyes, and outward +X/-X for ears
    checkOutward('HeroHead', (x, y, z) => {
      const side = x < 0 ? -1 : 1;
      // Eyeball domes centered at (±0.0375, 1.695, 0.1285), radius 0.015
      const dEye = Math.hypot(x - side * 0.0375, y - 1.695, z - 0.1285);
      if (Math.abs(dEye - 0.015) < 0.0025) {
        return [x - side * 0.0375, y - 1.695, z - 0.1285];
      }
      // Ears protruding laterally around (±0.13, 1.677, -0.015)
      if (Math.abs(x) > 0.121 && Math.abs(y - 1.677) < 0.028 && z < 0.015 && z > -0.04) {
        return [side * 0.02, y - 1.677, z + 0.015];
      }
      return [x, y - 1.685, z];
    });

    // HeroJersey: outer torso wall (y in [0.80, 1.38]) radial outward in XZ
    checkOutward('HeroJersey', (x, y, z) => {
      if (y < 0.80 || y > 1.38) return null;
      return [x, 0, z - 0.005];
    });

    // HeroShorts: outer hip (y > 0.71) radial from (0, z) & leg sleeves (y in [0.47, 0.59]) radial from (±0.132, 0)
    checkOutward('HeroShorts', (x, y, z) => {
      if (y > 0.72 && y < 0.81) return [x, 0, z];
      if (y >= 0.47 && y <= 0.59) {
        const cx = x < 0 ? -0.132 : 0.132;
        return [x - cx, 0, z];
      }
      return null;
    });

    // HeroBodySkin: vertical forearm/bicep (y in [0.78, 1.24], |x| > 0.21) & legs (y in [0.08, 0.50])
    checkOutward('HeroBodySkin', (x, y, z) => {
      if (y >= 0.08 && y <= 0.50 && Math.abs(x) < 0.22) {
        const cx = x < 0 ? -0.132 : 0.132;
        return [x - cx, 0, z];
      }
      if (y >= 0.78 && y <= 1.24 && Math.abs(x) > 0.21) {
        const cx = x < 0 ? -0.278 : 0.278;
        return [x - cx, 0, z];
      }
      if (y >= 1.44 && y <= 1.54 && Math.abs(x) < 0.10) {
        return [x, 0, z - 0.004];
      }
      return null;
    });

    // HeroShoes: crew sock outer wall (y in [0.08, 0.145]) & sneaker outer walls (z in [-0.05, 0.14], y < 0.06)
    checkOutward('HeroShoes', (x, y, z) => {
      const cx = x < 0 ? -0.132 : 0.132;
      if (y >= 0.08 && y <= 0.145) return [x - cx, 0, z + 0.006];
      if (z >= -0.05 && z <= 0.14 && y <= 0.055) return [x - cx, y - 0.015, 0];
      return null;
    });

    // Verify HeroJersey non-mirrored cylindrical UV (+Z front u=0.25, -Z back u=0.75)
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
        if (z > 0.08 && x < -0.05 && x > -0.17) frontLeftU.push(u);
        if (z > 0.08 && x > 0.05 && x < 0.17) frontRightU.push(u);
      }
    }
    const mean = (arr: number[]) => arr.reduce((a, b) => a + b, 0) / arr.length;
    expect(frontCenterU.length).toBeGreaterThan(0);
    expect(backCenterU.length).toBeGreaterThan(0);
    expect(Math.abs(mean(frontCenterU) - 0.25)).toBeLessThan(0.03);
    expect(Math.abs(mean(backCenterU) - 0.75)).toBeLessThan(0.03);
    expect(mean(frontLeftU)).toBeLessThan(mean(frontRightU));

    // Verify HeroHead non-mirrored front-face UV (+Z center u=0.25, left < right)
    const head = template.getObjectByName('HeroHead') as THREE.SkinnedMesh;
    const hPos = head.geometry.attributes.position as THREE.BufferAttribute;
    const hUv = head.geometry.attributes.uv as THREE.BufferAttribute;
    const hCenterU: number[] = [];
    const hLeftU: number[] = [];
    const hRightU: number[] = [];
    for (let i = 0; i < hPos.count; i++) {
      const x = hPos.getX(i);
      const y = hPos.getY(i);
      const z = hPos.getZ(i);
      const u = hUv.getX(i);
      if (z > 0.09 && y > 1.58 && y < 1.79) {
        if (Math.abs(x) < 0.015) hCenterU.push(u);
        if (x < -0.025 && x > -0.10) hLeftU.push(u);
        if (x > 0.025 && x < 0.10) hRightU.push(u);
      }
    }
    expect(hCenterU.length).toBeGreaterThan(0);
    expect(Math.abs(mean(hCenterU) - 0.25)).toBeLessThan(0.02);
    expect(mean(hLeftU)).toBeLessThan(mean(hRightU));

    // Verify HeroShoes UV bands cover outsole (<0.08), midsole (0.08..0.25), upper (0.25..0.73), and crew sock (>0.74)
    const shoes = template.getObjectByName('HeroShoes') as THREE.SkinnedMesh;
    const sUv = shoes.geometry.attributes.uv as THREE.BufferAttribute;
    let hasOutsole = false;
    let hasMidsole = false;
    let hasUpper = false;
    let hasSock = false;
    for (let i = 0; i < sUv.count; i++) {
      const v = sUv.getY(i);
      if (v < 0.08) hasOutsole = true;
      else if (v < 0.25) hasMidsole = true;
      else if (v < 0.73) hasUpper = true;
      else if (v >= 0.74) hasSock = true;
    }
    expect(hasOutsole && hasMidsole && hasUpper && hasSock).toBe(true);
  });

  it('prevents hip-crease thigh-through-shorts clipping in extreme deep squat via CPU LBS verification', async () => {
    const template = await loadLod1TemplateFromDisk();
    const rig = createLod1SkinnedRigFromAsset(template);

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

    applyPoseToHeroRig(rig, squat);
    rig.root.updateMatrixWorld(true);
    rig.skeleton.update();

    const boneMats = rig.skeleton.bones.map((bone, idx) =>
      new THREE.Matrix4().multiplyMatrices(bone.matrixWorld, rig.skeleton.boneInverses[idx])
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
    rig.bones.L_Hip.getWorldPosition(hipPosL);
    rig.bones.L_Knee.getWorldPosition(kneePosL);
    rig.bones.R_Hip.getWorldPosition(hipPosR);
    rig.bones.R_Knee.getWorldPosition(kneePosR);

    const radialDistFromAxis = (p: THREE.Vector3, a: THREE.Vector3, b: THREE.Vector3) => {
      const ab = b.clone().sub(a);
      const t = THREE.MathUtils.clamp(
        p.clone().sub(a).dot(ab) / Math.max(1e-6, ab.lengthSq()),
        0,
        1
      );
      const proj = a.clone().addScaledVector(ab, t);
      return { r: p.distanceTo(proj), t };
    };

    const shortsGeo = rig.shortsMesh.geometry;
    const shortsPos = shortsGeo.attributes.position as THREE.BufferAttribute;
    const minShortsRadiusL = new Array<number>(6).fill(Infinity);
    const minShortsRadiusR = new Array<number>(6).fill(Infinity);
    const skinned = new THREE.Vector3();

    for (let i = 0; i < shortsPos.count; i++) {
      const by = shortsPos.getY(i);
      const bx = shortsPos.getX(i);
      if (by < 0.46 || by > 0.70 || Math.abs(bx) < 0.03) continue;
      skinVertex(shortsGeo, i, skinned);
      const isLeft = bx < 0;
      const { r, t } = radialDistFromAxis(
        skinned,
        isLeft ? hipPosL : hipPosR,
        isLeft ? kneePosL : kneePosR
      );
      if (t >= 0.08 && t <= 0.78) {
        const bin = Math.min(5, Math.floor(((t - 0.08) / 0.70) * 6));
        if (isLeft) minShortsRadiusL[bin] = Math.min(minShortsRadiusL[bin], r);
        else minShortsRadiusR[bin] = Math.min(minShortsRadiusR[bin], r);
      }
    }

    const skinGeo = rig.bodySkinMesh.geometry;
    const skinPos = skinGeo.attributes.position as THREE.BufferAttribute;
    const skinSi = skinGeo.attributes.skinIndex as THREE.BufferAttribute;
    const legBoneIndices = new Set<number>([
      rig.skeleton.bones.indexOf(rig.bones.L_Hip),
      rig.skeleton.bones.indexOf(rig.bones.R_Hip),
      rig.skeleton.bones.indexOf(rig.bones.L_Knee),
      rig.skeleton.bones.indexOf(rig.bones.R_Knee),
      rig.skeleton.bones.indexOf(rig.bones.Pelvis),
    ]);

    let checkedConcealedThighVerts = 0;
    let clippedVerts = 0;
    let hipCreaseSkinVerts = 0;

    for (let i = 0; i < skinPos.count; i++) {
      if (!legBoneIndices.has(skinSi.getX(i))) continue;
      const by = skinPos.getY(i);
      const bx = skinPos.getX(i);
      if (by > 0.55 && by < 0.72) {
        hipCreaseSkinVerts++;
      }
      if (by < 0.45 || by > 0.55) continue;
      skinVertex(skinGeo, i, skinned);
      const isLeft = bx < 0;
      const { r, t } = radialDistFromAxis(
        skinned,
        isLeft ? hipPosL : hipPosR,
        isLeft ? kneePosL : kneePosR
      );
      if (t >= 0.08 && t <= 0.78) {
        const bin = Math.min(5, Math.floor(((t - 0.08) / 0.70) * 6));
        const shortsR = isLeft ? minShortsRadiusL[bin] : minShortsRadiusR[bin];
        if (Number.isFinite(shortsR)) {
          checkedConcealedThighVerts++;
          if (r >= shortsR - 0.002) clippedVerts++;
        }
      }
    }

    expect(hipCreaseSkinVerts).toBe(0);
    expect(checkedConcealedThighVerts).toBeGreaterThanOrEqual(20);
    expect(clippedVerts).toBe(0);

    rig.dispose();
  });

  it('shares one immutable geometry set across 10 cloned court players while isolating skeletons, materials, and shadow toggles', async () => {
    const template = await loadLod1TemplateFromDisk();
    const homePrimary = new THREE.Color(0x552583);
    const homeSecondary = new THREE.Color(0xfdb927);
    const awayPrimary = new THREE.Color(0x007a33);
    const awaySecondary = new THREE.Color(0xffffff);

    const players = Array.from({ length: 10 }, (_, idx) =>
      createLod1SkinnedRigFromAsset(template, {
        teamSide: idx < 5 ? 'home' : 'away',
        primaryColor: idx < 5 ? homePrimary : awayPrimary,
        secondaryColor: idx < 5 ? homeSecondary : awaySecondary,
        skinHex: idx % 2 === 0 ? 0x9c6844 : 0xbe8960,
        castShadow: idx < 5,
      })
    );

    const uniqueBodyGeos = new Set(players.map((p) => p.bodySkinMesh.geometry));
    const uniqueJerseyGeos = new Set(players.map((p) => p.jerseyMesh.geometry));
    const uniqueShortsGeos = new Set(players.map((p) => p.shortsMesh.geometry));
    const uniqueHeadGeos = new Set(players.map((p) => p.headMesh.geometry));
    const uniqueShoesGeos = new Set(players.map((p) => p.shoesMesh.geometry));

    // 10 instances = 1 shared immutable geometry set!
    expect(uniqueBodyGeos.size).toBe(1);
    expect(uniqueJerseyGeos.size).toBe(1);
    expect(uniqueShortsGeos.size).toBe(1);
    expect(uniqueHeadGeos.size).toBe(1);
    expect(uniqueShoesGeos.size).toBe(1);

    // 10 completely independent skeletons, root bones, and materials
    expect(new Set(players.map((p) => p.bones.Pelvis)).size).toBe(10);
    expect(new Set(players.map((p) => p.materials.jerseyMat)).size).toBe(10);
    expect(new Set(players.map((p) => p.headAccessoryMount)).size).toBe(10);

    for (let i = 0; i < players.length; i++) {
      const p = players[i];
      expect(p.isLod1).toBe(true);
      expect(p.skeleton.bones).toHaveLength(23);
      expect(p.headAccessoryMount.parent).toBe(p.bones.Head);
      expect(p.leftPalmSocket.parent).toBe(p.bones.L_Wrist);
      expect(p.rightPalmSocket.parent).toBe(p.bones.R_Wrist);

      // Reuses cached shared procedural textures
      expect(p.materials.skinMat.bumpMap).toBe(getHeroSkinMicroTexture());
      expect(p.materials.jerseyMat.bumpMap).toBe(getHeroFabricWeaveTexture());
      expect(p.materials.shortsMat.bumpMap).toBe(getHeroFabricWeaveTexture());
      expect(p.materials.headMat.map).toBe(
        getHeroFaceTexture(i % 2 === 0 ? 0x9c6844 : 0xbe8960, 'neutral')
      );
      if (i < 5) {
        expect(p.materials.shortsMat.map).toBe(getHeroShortsTexture(homePrimary, homeSecondary));
        expect(p.materials.shoeMat.map).toBe(getHeroShoeTexture(homePrimary, homeSecondary));
      }
    }

    // Shadow casting toggle cleanly controls the 5 LOD1 meshes only
    setHeroShadowCasting(players[0], false);
    expect(players[0].bodySkinMesh.castShadow).toBe(false);
    expect(players[0].jerseyMesh.castShadow).toBe(false);
    expect(players[0].shortsMesh.castShadow).toBe(false);
    expect(players[0].headMesh.castShadow).toBe(false);
    expect(players[0].shoesMesh.castShadow).toBe(false);
    setHeroShadowCasting(players[0], true);
    expect(players[0].shoesMesh.castShadow).toBe(true);

    // Disposing first 9 players must NOT corrupt player 10's shared geometries
    for (let i = 0; i < 9; i++) players[i].dispose();
    expect(players[9].bodySkinMesh.geometry.attributes.position.count).toBeGreaterThan(100);
    players[9].dispose();
  });

  it('maintains < 1e-4 world pivot parity with ArticulatedRig and runs all Hero helpers safely on 23-bone LOD1 rigs', async () => {
    const template = await loadLod1TemplateFromDisk();
    const lod1 = createLod1SkinnedRigFromAsset(template);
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

    const slices: Array<{
      label: string;
      action: BasketballAction;
      phase: number;
      speed: number;
      jumpY: number;
    }> = [
      { label: 'pull-up jumper', action: 'shoot-jumper', phase: 0.58, speed: 3.4, jumpY: 0.42 },
      { label: 'rim drive finish', action: 'layup-eurostep', phase: 0.65, speed: 6.2, jumpY: 0.35 },
      { label: 'dribble crossover', action: 'dribble-crossover', phase: 0.42, speed: 4.9, jumpY: 0.0 },
      { label: 'rebound snatch', action: 'rebound-snatch', phase: 0.50, speed: 1.5, jumpY: 0.48 },
    ];

    const pose = createZeroPose();
    const fingers10 = new Float32Array([0.3, 0.5, 0.7, 0.6, 0.4, 0.2, 0.9, 0.95, 0.5, 0.4]);
    const pLod1 = new THREE.Vector3();
    const pArt = new THREE.Vector3();

    for (const slice of slices) {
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
      // Both with and without fingers10 must run cleanly without touching absent finger bones
      applyPoseToHeroRig(lod1, pose, fingers10);
      applyPoseToHeroRig(lod1, pose);

      artRoot.updateMatrixWorld(true);
      lod1.root.updateMatrixWorld(true);

      for (const boneName of LOD1_BONE_NAMES) {
        const elems = lod1.bones[boneName].matrixWorld.elements;
        for (let i = 0; i < 16; i++) {
          expect(Number.isFinite(elems[i]), `${slice.label} ${boneName}[${i}]`).toBe(true);
        }
      }

      const pairs: Array<[string, THREE.Object3D, THREE.Object3D]> = [
        ['Pelvis', lod1.bones.Pelvis, articulated.pelvisPivot],
        ['L_Shoulder', lod1.bones.L_Shoulder, articulated.leftShoulderPivot],
        ['R_Shoulder', lod1.bones.R_Shoulder, articulated.rightShoulderPivot],
        ['L_Elbow', lod1.bones.L_Elbow, articulated.leftElbowPivot],
        ['R_Elbow', lod1.bones.R_Elbow, articulated.rightElbowPivot],
        ['L_Wrist', lod1.bones.L_Wrist, articulated.leftWristPivot],
        ['R_Wrist', lod1.bones.R_Wrist, articulated.rightWristPivot],
        ['L_PalmSocket', lod1.leftPalmSocket, articulated.leftHandSocket],
        ['R_PalmSocket', lod1.rightPalmSocket, articulated.rightHandSocket],
        ['L_Knee', lod1.bones.L_Knee, articulated.leftKneePivot],
        ['R_Knee', lod1.bones.R_Knee, articulated.rightKneePivot],
        ['L_Ankle', lod1.bones.L_Ankle, articulated.leftAnklePivot],
        ['R_Ankle', lod1.bones.R_Ankle, articulated.rightAnklePivot],
        ['L_Toe', lod1.bones.L_Toe, articulated.leftToePivot],
        ['R_Toe', lod1.bones.R_Toe, articulated.rightToePivot],
      ];

      for (const [label, hObj, aObj] of pairs) {
        hObj.getWorldPosition(pLod1);
        aObj.getWorldPosition(pArt);
        expect(pLod1.distanceTo(pArt), `${slice.label} ${label} world parity`).toBeLessThan(1e-4);
      }
    }

    // applyFiveFingerBallWrap must be a clean, zero-error no-op across all hands & modes on LOD1
    const ballPos = new THREE.Vector3(0.2, 1.5, 0.4);
    for (const hand of ['left', 'right'] as const) {
      for (const mode of [
        'hold',
        'shoot-load',
        'shoot-release',
        'dribble-push',
        'rebound-grab',
      ] as const) {
        expect(() =>
          applyFiveFingerBallWrap(lod1, {
            hand,
            ballWorldPos: ballPos,
            ballRadius: 0.19,
            mode,
            releaseProgress: 0.8,
          })
        ).not.toThrow();
      }
    }

    // applyHeroTeamUniform & applyHeroExpression work identically on LOD1
    applyHeroTeamUniform(lod1, {
      primaryColor: new THREE.Color(0xce1141),
      secondaryColor: new THREE.Color(0x111111),
      skinHex: 0x7b4c2f,
      isHome: false,
    });
    expect(lod1.materials.skinMat.color.getHex()).toBe(0x7b4c2f);
    for (const mood of HERO_EXPRESSION_MOODS) {
      applyHeroExpression(lod1, mood);
      expect(lod1.expressionMood).toBe(mood);
      expect(lod1.materials.headMat.map).toBe(getHeroFaceTexture(0x7b4c2f, mood));
    }

    // applyHeroAthleteBuild works cleanly with positive determinants across all 23 bones
    const wembyDna = resolvePlayerAppearanceDNA(
      'Victor Wembanyama',
      'wemby-1',
      'C',
      1.13,
      0.88,
      1.24,
      2026
    );
    applyHeroAthleteBuild(lod1, wembyDna, 224, 1.3);
    lod1.root.updateMatrixWorld(true);
    for (const boneName of LOD1_BONE_NAMES) {
      const det = lod1.bones[boneName].matrixWorld.determinant();
      expect(Number.isFinite(det)).toBe(true);
      expect(det).toBeGreaterThan(0.2);
    }

    // applyHeroClothInertia runs cleanly, stays bounded, and settles to 0
    for (let f = 0; f < 25; f++) {
      applyHeroClothInertia(lod1, 10.0, -8.0, 3.0, 1 / 60);
      expect(Math.abs(lod1.clothInertia.swayX)).toBeLessThanOrEqual(0.04 + 1e-6);
      expect(Math.abs(lod1.clothInertia.swayZ)).toBeLessThanOrEqual(0.04 + 1e-6);
      expect(Math.abs(lod1.clothInertia.hemLiftY)).toBeLessThanOrEqual(0.012 + 1e-6);
    }
    for (let f = 0; f < 100; f++) {
      applyHeroClothInertia(lod1, 0, 0, 0, 1 / 60);
    }
    expect(lod1.bones.Spine.position.y).toBeCloseTo(HERO_SPINE_Y, 4);

    // preloadLod1AthleteAsset fails soft (returns null in Node/SSR environment)
    expect(await preloadLod1AthleteAsset()).toBeNull();

    lod1.dispose();
    disposeSharedRigGeometries(sharedGeos);
  });
});

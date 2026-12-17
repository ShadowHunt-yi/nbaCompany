import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import * as SkeletonUtils from 'three/examples/jsm/utils/SkeletonUtils.js';
import type { PlayerAppearanceDNA } from './playerAppearanceDNA';
import type { RigPose } from './rigPoseTypes';
import { FORE_ARM_LEN, THIGH_LEN, UPPER_ARM_LEN } from './proceduralAnimEngine';

/**
 * Runtime Hero Continuous SkinnedMesh Rig (M2a)
 *
 * Loads & instantiates the continuous 43-bone / 5-SkinnedMesh `hero-athlete.glb` asset
 * with 100% coordinate/pivot/orientation parity with `ArticulatedRig`, zero per-frame GC,
 * immutable shared geometry buffers across Hero players, and an analytic 5-finger basketball
 * wrap solver (hold / shoot-load / shoot-release gooseneck / dribble-push / rebound-grab).
 */

const ASSET_BASE = (import.meta.env?.BASE_URL ?? '/').replace(/\/?$/, '/');

export const HERO_ATHLETE_GLB_URL = `${ASSET_BASE}assets/models/hero-athlete.glb`;

export const HERO_PELVIS_Y = 0.74;
export const HERO_HIP_X = 0.132;
export const HERO_CLAVICLE_X = 0.11;
export const HERO_CLAVICLE_Y = 0.34;
export const HERO_SHOULDER_DX = 0.168;
export const HERO_SHOULDER_DY = -0.05;
export const HERO_ANKLE_DY = -0.325;
export const HERO_TOE_DY = -0.057;
export const HERO_TOE_DZ = 0.068;

export const HERO_BONE_NAMES = [
  'Pelvis',
  'Spine',
  'Chest',
  'Neck',
  'Head',
  'L_Clavicle',
  'L_Shoulder',
  'L_Elbow',
  'L_Forearm',
  'L_Wrist',
  'L_Thumb1',
  'L_Thumb2',
  'L_Index1',
  'L_Index2',
  'L_Middle1',
  'L_Middle2',
  'L_Ring1',
  'L_Ring2',
  'L_Pinky1',
  'L_Pinky2',
  'R_Clavicle',
  'R_Shoulder',
  'R_Elbow',
  'R_Forearm',
  'R_Wrist',
  'R_Thumb1',
  'R_Thumb2',
  'R_Index1',
  'R_Index2',
  'R_Middle1',
  'R_Middle2',
  'R_Ring1',
  'R_Ring2',
  'R_Pinky1',
  'R_Pinky2',
  'L_Hip',
  'L_Knee',
  'L_Ankle',
  'L_Toe',
  'R_Hip',
  'R_Knee',
  'R_Ankle',
  'R_Toe',
] as const;

export type HeroBoneName = (typeof HERO_BONE_NAMES)[number];

export const HERO_MESH_NAMES = [
  'HeroBodySkin',
  'HeroJersey',
  'HeroShorts',
  'HeroHead',
  'HeroShoes',
] as const;

export interface HeroRigCreateOpts {
  teamSide?: 'home' | 'away';
  primaryColor?: THREE.Color | THREE.ColorRepresentation;
  secondaryColor?: THREE.Color | THREE.ColorRepresentation;
  skinHex?: number;
  jerseyTexture?: THREE.Texture | null;
  faceTexture?: THREE.Texture | null;
  castShadow?: boolean;
}

export interface HeroTeamUniformOpts {
  jerseyTexture?: THREE.Texture | null;
  primaryColor: THREE.Color;
  secondaryColor: THREE.Color;
  skinHex: number;
  isHome: boolean;
}

export type BallWrapMode =
  | 'hold'
  | 'shoot-load'
  | 'shoot-release'
  | 'dribble-push'
  | 'rebound-grab';

export interface FiveFingerBallWrapOpts {
  hand: 'left' | 'right';
  ballWorldPos: THREE.Vector3;
  ballRadius: number;
  mode: BallWrapMode;
  releaseProgress?: number;
}

export interface HeroSkinnedRig {
  root: THREE.Group;
  skeleton: THREE.Skeleton;
  bones: Record<HeroBoneName, THREE.Bone>;
  bodySkinMesh: THREE.SkinnedMesh;
  jerseyMesh: THREE.SkinnedMesh;
  shortsMesh: THREE.SkinnedMesh;
  headMesh: THREE.SkinnedMesh;
  shoesMesh: THREE.SkinnedMesh;
  headAccessoryMount: THREE.Group;
  leftPalmSocket: THREE.Object3D;
  rightPalmSocket: THREE.Object3D;
  materials: {
    skinMat: THREE.MeshStandardMaterial;
    jerseyMat: THREE.MeshStandardMaterial;
    shortsMat: THREE.MeshStandardMaterial;
    shoeMat: THREE.MeshStandardMaterial;
    headMat: THREE.MeshStandardMaterial;
  };
  upperArmLen: number;
  foreArmLen: number;
  dispose(): void;
}

// Singleton asset cache (fail-soft)
let cachedHeroAssetPromise: Promise<THREE.Group | null> | null = null;
let cachedFallbackTemplate: THREE.Group | null = null;

// Cached pure-JS procedural DataTextures for HeroShoes (white sole + contrast upper + white NBA crew sock)
// and HeroShorts (waistband + vertical side stripes + hem piping). Works in both WebGL and Node/Vitest!
const heroShoeTexCache = new Map<string, THREE.DataTexture>();
const heroShortsTexCache = new Map<string, THREE.DataTexture>();

function clampByte(v: number): number {
  return Math.max(0, Math.min(255, Math.round(v)));
}

function setPixelRgba(
  data: Uint8Array,
  idx: number,
  r: number,
  g: number,
  b: number,
  a = 255
): void {
  data[idx] = clampByte(r);
  data[idx + 1] = clampByte(g);
  data[idx + 2] = clampByte(b);
  data[idx + 3] = a;
}

/**
 * Generates (and caches) a crisp 128×128 RGBA DataTexture for `HeroShoes` matching its UV bands:
 *   v ∈ [0.00, 0.08]: dark rubber traction outsole
 *   v ∈ [0.08, 0.25]: bright white sculpted basketball midsole + sole welt seam
 *   v ∈ [0.25, 0.73]: team/signature sneaker upper + contrast side wing + heel counter + padded collar
 *   v ∈ [0.73, 1.00]: crisp white ribbed NBA crew sock + twin team-color athletic cuff stripes
 */
export function getHeroShoeTexture(
  upperColor: THREE.Color,
  accentColor: THREE.Color
): THREE.DataTexture {
  const key = `${upperColor.getHexString()}-${accentColor.getHexString()}`;
  const cached = heroShoeTexCache.get(key);
  if (cached) return cached;

  const w = 128;
  const h = 128;
  const data = new Uint8Array(w * h * 4);

  const ur = upperColor.r * 255;
  const ug = upperColor.g * 255;
  const ub = upperColor.b * 255;
  const ar = accentColor.r * 255;
  const ag = accentColor.g * 255;
  const ab = accentColor.b * 255;

  // Pick a crisp high-contrast swoosh/collar trim if upper and accent are very close in luminance
  const upperLum = (ur * 0.299 + ug * 0.587 + ub * 0.114) / 255;
  const accentLum = (ar * 0.299 + ag * 0.587 + ab * 0.114) / 255;
  const useCrispWhiteAccent = Math.abs(upperLum - accentLum) < 0.18 && upperLum < 0.72;
  const sr = useCrispWhiteAccent ? 246 : ar;
  const sg = useCrispWhiteAccent ? 248 : ag;
  const sb = useCrispWhiteAccent ? 252 : ab;

  for (let py = 0; py < h; py++) {
    // DataTexture flipY = false => py=0 maps to v=0.0 (outsole), py=h-1 maps to v=1.0 (sock top)
    const v = py / (h - 1);
    for (let px = 0; px < w; px++) {
      const u = px / (w - 1);
      const idx = (py * w + px) * 4;

      if (v < 0.08) {
        // Traction rubber outsole (charcoal with subtle herringbone tread variation)
        const tread = ((px >> 2) + (py >> 1)) & 1 ? 8 : 0;
        setPixelRgba(data, idx, 34 + tread, 38 + tread, 44 + tread);
      } else if (v < 0.25) {
        // Crisp bright-white sculpted EVA midsole + subtle top welt line
        const isWelt = v > 0.232;
        const shade = isWelt ? 0.72 : 0.96 + 0.04 * Math.sin(u * Math.PI);
        setPixelRgba(data, idx, 248 * shade, 250 * shade, 253 * shade);
      } else if (v < 0.73) {
        // Sneaker upper
        let r = ur;
        let g = ug;
        let b = ub;

        // Subtle sculpted upper depth & breathable forefoot micro-mesh
        const mesh = ((px + py) & 3) === 0 ? 0.94 : 1.0;
        const vNorm = (v - 0.25) / 0.48;
        const grad = (0.90 + 0.14 * Math.sin(vNorm * Math.PI)) * mesh;
        r *= grad;
        g *= grad;
        b *= grad;

        // Subtle darker reinforced heel counter (u < 0.19) and toe mudguard (u > 0.80, v < 0.42)
        if (u < 0.19 && v < 0.56) {
          r *= 0.80;
          g *= 0.80;
          b *= 0.80;
        } else if (u > 0.80 && v < 0.40) {
          r = r * 0.82 + 245 * 0.18;
          g = g * 0.82 + 247 * 0.18;
          b = b * 0.82 + 250 * 0.18;
        }

        // Dynamic swept side athletic wing / swoosh panel across midfoot (u ∈ [0.22, 0.74])
        if (u >= 0.22 && u <= 0.74) {
          const wingCenter = 0.34 + 0.19 * ((u - 0.22) / 0.52);
          const wingHalfH = 0.048 * (1 - 0.42 * Math.abs((u - 0.46) / 0.28));
          const dv = Math.abs(v - wingCenter);
          if (dv < wingHalfH) {
            r = sr;
            g = sg;
            b = sb;
          } else if (dv < wingHalfH + 0.014) {
            // Thin crisp outline around wing
            r = r * 0.35 + 248 * 0.65;
            g = g * 0.35 + 250 * 0.65;
            b = b * 0.35 + 252 * 0.65;
          }
        }

        // Padded contrast ankle collar rim at top of sneaker (v ∈ [0.64, 0.73])
        if (v >= 0.64) {
          const collarMix = v >= 0.67 ? 0.88 : 0.45;
          r = r * (1 - collarMix) + sr * collarMix;
          g = g * (1 - collarMix) + sg * collarMix;
          b = b * (1 - collarMix) + sb * collarMix;
        }

        setPixelRgba(data, idx, r, g, b);
      } else {
        // Athletic bright-white ribbed NBA crew sock (v ∈ [0.73, 1.00])
        const rib = (px & 3) < 2 ? 248 : 235;
        let r = rib;
        let g = rib + 1;
        let b = rib + 4;

        // Twin athletic team-color knit stripes near top elastic cuff
        if ((v >= 0.88 && v <= 0.915) || (v >= 0.935 && v <= 0.962)) {
          r = ur * 0.85 + ar * 0.15;
          g = ug * 0.85 + ag * 0.15;
          b = ub * 0.85 + ab * 0.15;
        } else if (v < 0.76) {
          // Subtle soft collar shadow where sock enters sneaker
          r *= 0.88;
          g *= 0.88;
          b *= 0.90;
        }
        setPixelRgba(data, idx, r, g, b);
      }
    }
  }

  const tex = new THREE.DataTexture(data, w, h, THREE.RGBAFormat);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.ClampToEdgeWrapping;
  tex.wrapT = THREE.ClampToEdgeWrapping;
  tex.magFilter = THREE.LinearFilter;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.generateMipmaps = true;
  tex.userData.heroSharedTex = true;
  tex.needsUpdate = true;

  heroShoeTexCache.set(key, tex);
  return tex;
}

/**
 * Generates (and caches) a crisp 128×128 RGBA DataTexture for `HeroShorts` matching its UV layout:
 *   v ∈ [0.88, 1.00]: contrast elastic waistband + drawstring shadow seam
 *   v ∈ [0.00, 0.13]: contrast hem trim band + crisp white piping line
 *   u ≈ 0.0 / 0.5 / 1.0: continuous outer athletic vertical side stripes aligned with jersey ribs!
 */
export function getHeroShortsTexture(
  primaryColor: THREE.Color,
  secondaryColor: THREE.Color
): THREE.DataTexture {
  const key = `${primaryColor.getHexString()}-${secondaryColor.getHexString()}`;
  const cached = heroShortsTexCache.get(key);
  if (cached) return cached;

  const w = 128;
  const h = 128;
  const data = new Uint8Array(w * h * 4);

  // Match Modular LOD athletic shorts depth (primaryColor * 0.62)
  const br = primaryColor.r * 255 * 0.62;
  const bg = primaryColor.g * 255 * 0.62;
  const bb = primaryColor.b * 255 * 0.62;
  const sr = secondaryColor.r * 255;
  const sg = secondaryColor.g * 255;
  const sb = secondaryColor.b * 255;

  for (let py = 0; py < h; py++) {
    const v = py / (h - 1);
    for (let px = 0; px < w; px++) {
      const u = px / (w - 1);
      const idx = (py * w + px) * 4;

      // Subtle breathable athletic shorts mesh micro-weave
      const meshShade = ((px & 1) === 0 && (py & 1) === 0) ? 0.93 : 1.02;
      let r = br * meshShade;
      let g = bg * meshShade;
      let b = bb * meshShade;

      // Continuous vertical outer athletic side stripes (u near 0.0, 0.5, 1.0)
      const distSide = Math.min(u, Math.abs(u - 0.5), 1 - u);
      if (distSide < 0.055) {
        r = sr * 0.92;
        g = sg * 0.92;
        b = sb * 0.92;
      } else if (distSide < 0.072) {
        // Crisp white piping edge along side panel
        r = 244;
        g = 246;
        b = 250;
      }

      // Contrast elastic waistband at top (v >= 0.88)
      if (v >= 0.895) {
        const rib = (py & 1) === 0 ? 0.92 : 1.0;
        r = (sr * 0.72 + br * 0.28) * rib;
        g = (sg * 0.72 + bg * 0.28) * rib;
        b = (sb * 0.72 + bb * 0.28) * rib;
      } else if (v >= 0.875) {
        // Subtle waistband tuck shadow seam
        r *= 0.62;
        g *= 0.62;
        b *= 0.62;
      }

      // Crisp bottom hem trim band + thin white piping (v <= 0.145)
      if (v <= 0.115) {
        r = sr * 0.92;
        g = sg * 0.92;
        b = sb * 0.92;
      } else if (v <= 0.140) {
        r = 244;
        g = 246;
        b = 250;
      }

      setPixelRgba(data, idx, r, g, b);
    }
  }

  const tex = new THREE.DataTexture(data, w, h, THREE.RGBAFormat);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.ClampToEdgeWrapping;
  tex.magFilter = THREE.LinearFilter;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.generateMipmaps = true;
  tex.userData.heroSharedTex = true;
  tex.needsUpdate = true;

  heroShortsTexCache.set(key, tex);
  return tex;
}

// Pre-allocated scratch math objects for zero-GC runtime updates
const scratchInvMat = new THREE.Matrix4();
const scratchBallLocal = new THREE.Vector3();
const scratchPalmCenter = new THREE.Vector3();
const scratchToBall = new THREE.Vector3();
const HERO_CRISP_WHITE = new THREE.Color(0xf8fafc);

function toThreeColor(input: THREE.Color | THREE.ColorRepresentation | undefined, fallback: number): THREE.Color {
  if (input instanceof THREE.Color) return input.clone();
  if (input !== undefined) return new THREE.Color(input);
  return new THREE.Color(fallback);
}

/**
 * Mark all geometries in a template as shared immutable buffers so per-player
 * `rig.dispose()` never disposes geometry shared across Hero clones.
 */
function markTemplateSharedGeometries(template: THREE.Group): THREE.Group {
  template.traverse((obj) => {
    const mesh = obj as THREE.SkinnedMesh;
    if (mesh.isMesh && mesh.geometry) {
      mesh.geometry.userData.heroSharedGeo = true;
    }
  });
  return template;
}

/**
 * Parse a binary `.glb` ArrayBuffer into a Hero athlete template `THREE.Group`.
 * Useful for both browser asset loading and Node/Vitest offline verification.
 */
export async function parseHeroAthleteGlbBuffer(buffer: ArrayBuffer): Promise<THREE.Group> {
  const loader = new GLTFLoader();
  const gltf = await loader.parseAsync(buffer, '');
  return markTemplateSharedGeometries(gltf.scene);
}

/**
 * Cached singleton preloader for `public/assets/models/hero-athlete.glb` (fail-soft: returns `null` on error or SSR).
 */
export function preloadHeroAthleteAsset(): Promise<THREE.Group | null> {
  if (cachedHeroAssetPromise) return cachedHeroAssetPromise;
  if (typeof window === 'undefined' || typeof fetch === 'undefined') {
    return Promise.resolve(null);
  }
  const loader = new GLTFLoader();
  cachedHeroAssetPromise = new Promise<THREE.Group | null>((resolve) => {
    loader.load(
      HERO_ATHLETE_GLB_URL,
      (gltf) => {
        resolve(markTemplateSharedGeometries(gltf.scene));
      },
      undefined,
      () => {
        cachedHeroAssetPromise = null;
        resolve(null);
      }
    );
  });
  return cachedHeroAssetPromise;
}

/**
 * Build a lightweight shared procedural Hero template synchronously (43 bones + 5 SkinnedMeshes)
 * so unit tests and pre-GLB startup always have a valid continuous skinned fallback.
 */
function createLightweightProceduralHeroTemplate(): THREE.Group {
  if (cachedFallbackTemplate) return cachedFallbackTemplate;

  const root = new THREE.Group();
  root.name = 'HeroAthleteFallbackRoot';

  const bones: THREE.Bone[] = [];
  const boneIndex = {} as Record<HeroBoneName, number>;

  const addBone = (name: HeroBoneName, parent: THREE.Object3D | null, x: number, y: number, z: number) => {
    const b = new THREE.Bone();
    b.name = name;
    b.position.set(x, y, z);
    if (parent) parent.add(b);
    boneIndex[name] = bones.length;
    bones.push(b);
    return b;
  };

  const Pelvis = addBone('Pelvis', null, 0, HERO_PELVIS_Y, 0);
  const Spine = addBone('Spine', Pelvis, 0, 0.08, 0);
  const Chest = addBone('Chest', Spine, 0, 0.24, 0);
  const Neck = addBone('Neck', Chest, 0, 0.41, 0);
  const Head = addBone('Head', Neck, 0, 0, 0);

  const headMount = new THREE.Group();
  headMount.name = 'HeadMount';
  Head.add(headMount);

  const addArm = (prefix: 'L' | 'R', sideSign: -1 | 1) => {
    const m = -sideSign;
    const Clav = addBone(`${prefix}_Clavicle`, Chest, sideSign * HERO_CLAVICLE_X, HERO_CLAVICLE_Y, 0);
    const Shld = addBone(`${prefix}_Shoulder`, Clav, sideSign * HERO_SHOULDER_DX, HERO_SHOULDER_DY, 0);
    const Elb = addBone(`${prefix}_Elbow`, Shld, 0, -UPPER_ARM_LEN, 0);
    const Fore = addBone(`${prefix}_Forearm`, Elb, 0, 0, 0);
    const Wrist = addBone(`${prefix}_Wrist`, Fore, 0, -FORE_ARM_LEN, 0);

    const Thumb1 = addBone(`${prefix}_Thumb1`, Wrist, m * 0.036, -0.028, -0.010);
    addBone(`${prefix}_Thumb2`, Thumb1, m * 0.018, -0.028, -0.010);
    const Index1 = addBone(`${prefix}_Index1`, Wrist, m * 0.028, -0.076, -0.002);
    addBone(`${prefix}_Index2`, Index1, m * 0.003, -0.036, 0);
    const Middle1 = addBone(`${prefix}_Middle1`, Wrist, m * 0.008, -0.080, -0.002);
    addBone(`${prefix}_Middle2`, Middle1, 0, -0.041, 0);
    const Ring1 = addBone(`${prefix}_Ring1`, Wrist, -m * 0.012, -0.078, -0.002);
    addBone(`${prefix}_Ring2`, Ring1, -m * 0.002, -0.038, 0);
    const Pinky1 = addBone(`${prefix}_Pinky1`, Wrist, -m * 0.031, -0.072, -0.002);
    addBone(`${prefix}_Pinky2`, Pinky1, -m * 0.003, -0.030, 0);
  };

  addArm('L', -1);
  addArm('R', 1);

  const addLeg = (prefix: 'L' | 'R', sideSign: -1 | 1) => {
    const Hip = addBone(`${prefix}_Hip`, Pelvis, sideSign * HERO_HIP_X, -0.04, 0);
    const Knee = addBone(`${prefix}_Knee`, Hip, 0, -THIGH_LEN, 0);
    const Ankle = addBone(`${prefix}_Ankle`, Knee, 0, HERO_ANKLE_DY, 0);
    addBone(`${prefix}_Toe`, Ankle, 0, HERO_TOE_DY, HERO_TOE_DZ);
  };

  addLeg('L', -1);
  addLeg('R', 1);

  root.add(Pelvis);

  const assignRigidSkin = (geo: THREE.BufferGeometry, bIdx: number): THREE.BufferGeometry => {
    const count = geo.attributes.position.count;
    const si = new Uint16Array(count * 4);
    const sw = new Float32Array(count * 4);
    for (let i = 0; i < count; i++) {
      si[i * 4] = bIdx;
      sw[i * 4] = 1;
    }
    geo.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(si, 4));
    geo.setAttribute('skinWeight', new THREE.Float32BufferAttribute(sw, 4));
    geo.userData.heroSharedGeo = true;
    return geo;
  };

  const skinGeo = new THREE.CylinderGeometry(0.068, 0.056, 0.62, 10);
  skinGeo.translate(0, 1.06, 0);
  assignRigidSkin(skinGeo, boneIndex.Chest);

  const jerseyGeo = new THREE.CylinderGeometry(0.21, 0.18, 0.66, 16);
  jerseyGeo.rotateY(-Math.PI / 2);
  jerseyGeo.translate(0, 1.10, 0);
  assignRigidSkin(jerseyGeo, boneIndex.Chest);

  const shortsGeo = new THREE.CylinderGeometry(0.20, 0.22, 0.34, 14);
  shortsGeo.translate(0, 0.64, 0);
  assignRigidSkin(shortsGeo, boneIndex.Pelvis);

  const headGeo = new THREE.SphereGeometry(0.145, 14, 12);
  headGeo.scale(0.92, 1.14, 1.02);
  headGeo.translate(0, 1.685, 0);
  assignRigidSkin(headGeo, boneIndex.Head);

  const shoesGeo = new THREE.BoxGeometry(0.36, 0.09, 0.24);
  shoesGeo.translate(0, 0.023, 0.045);
  const sPos = shoesGeo.attributes.position;
  const sSi = new Uint16Array(sPos.count * 4);
  const sSw = new Float32Array(sPos.count * 4);
  for (let i = 0; i < sPos.count; i++) {
    const isLeft = sPos.getX(i) < 0;
    const isToe = sPos.getZ(i) > 0.06;
    sSi[i * 4] = isLeft
      ? isToe
        ? boneIndex.L_Toe
        : boneIndex.L_Ankle
      : isToe
        ? boneIndex.R_Toe
        : boneIndex.R_Ankle;
    sSw[i * 4] = 1;
  }
  shoesGeo.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(sSi, 4));
  shoesGeo.setAttribute('skinWeight', new THREE.Float32BufferAttribute(sSw, 4));
  shoesGeo.userData.heroSharedGeo = true;

  const placeholderMat = new THREE.MeshStandardMaterial({ color: 0xffffff });
  const skeleton = new THREE.Skeleton(bones);
  root.updateMatrixWorld(true);

  const specs: Array<[string, THREE.BufferGeometry]> = [
    ['HeroBodySkin', skinGeo],
    ['HeroJersey', jerseyGeo],
    ['HeroShorts', shortsGeo],
    ['HeroHead', headGeo],
    ['HeroShoes', shoesGeo],
  ];

  for (const [name, geo] of specs) {
    const mesh = new THREE.SkinnedMesh(geo, placeholderMat);
    mesh.name = name;
    mesh.bind(skeleton);
    root.add(mesh);
  }

  cachedFallbackTemplate = markTemplateSharedGeometries(root);
  return cachedFallbackTemplate;
}

/**
 * Instantiate an independent `HeroSkinnedRig` from a loaded/cached template using `SkeletonUtils.clone`
 * so each Hero player has its own bones/skeleton/materials while sharing immutable geometry buffers.
 */
export function createHeroSkinnedRigFromAsset(
  template: THREE.Group,
  opts: HeroRigCreateOpts = {}
): HeroSkinnedRig {
  const cloned = SkeletonUtils.clone(template);
  const root = new THREE.Group();
  root.name = 'HeroSkinnedRigRoot';
  root.add(cloned);

  // Collect all 43 bones by name and all 5 SkinnedMeshes
  const boneMap = {} as Partial<Record<HeroBoneName, THREE.Bone>>;
  const meshMap = new Map<string, THREE.SkinnedMesh>();
  let existingHeadMount: THREE.Group | null = null;

  cloned.traverse((obj) => {
    if ((obj as THREE.Bone).isBone) {
      const name = obj.name as HeroBoneName;
      if ((HERO_BONE_NAMES as readonly string[]).includes(name)) {
        boneMap[name] = obj as THREE.Bone;
      }
    } else if (obj.name === 'HeadMount' && obj instanceof THREE.Group) {
      existingHeadMount = obj;
    }
    if ((obj as THREE.SkinnedMesh).isSkinnedMesh) {
      meshMap.set(obj.name, obj as THREE.SkinnedMesh);
    }
  });

  for (const boneName of HERO_BONE_NAMES) {
    if (!boneMap[boneName]) {
      throw new Error(`HeroSkinnedRig template missing required bone '${boneName}'`);
    }
  }
  const bones = boneMap as Record<HeroBoneName, THREE.Bone>;

  const bodySkinMesh = meshMap.get('HeroBodySkin');
  const jerseyMesh = meshMap.get('HeroJersey');
  const shortsMesh = meshMap.get('HeroShorts');
  const headMesh = meshMap.get('HeroHead');
  const shoesMesh = meshMap.get('HeroShoes');

  if (!bodySkinMesh || !jerseyMesh || !shortsMesh || !headMesh || !shoesMesh) {
    throw new Error(
      `HeroSkinnedRig template missing required SkinnedMesh parts (found: ${Array.from(meshMap.keys()).join(', ')})`
    );
  }

  // Ensure all 5 meshes have frustumCulled = false or bounding spheres safe for dynamic skinning
  const allMeshes = [bodySkinMesh, jerseyMesh, shortsMesh, headMesh, shoesMesh];
  for (const m of allMeshes) {
    m.frustumCulled = false;
  }

  const primaryColor = toThreeColor(opts.primaryColor, 0x1d4ed8);
  const secondaryColor = toThreeColor(opts.secondaryColor, 0xf8fafc);
  const skinHex = opts.skinHex ?? 0xc8916b;
  const isHome = (opts.teamSide ?? 'home') === 'home';

  const skinMat = new THREE.MeshStandardMaterial({
    color: skinHex,
    roughness: 0.66,
    metalness: 0.01,
    envMapIntensity: 0.34,
  });
  const jerseyMat = new THREE.MeshStandardMaterial({
    color: opts.jerseyTexture ? 0xffffff : primaryColor.clone(),
    map: opts.jerseyTexture ?? null,
    roughness: 0.78,
    metalness: 0.02,
    envMapIntensity: 0.34,
    emissive: primaryColor.clone(),
    emissiveIntensity: 0.03,
  });
  const shortsTex = getHeroShortsTexture(primaryColor, secondaryColor);
  const shoeTex = getHeroShoeTexture(
    primaryColor,
    isHome ? secondaryColor : HERO_CRISP_WHITE
  );

  const shortsMat = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    map: shortsTex,
    roughness: 0.78,
    metalness: 0.02,
    envMapIntensity: 0.3,
  });
  const headMat = new THREE.MeshStandardMaterial({
    color: opts.faceTexture ? 0xffffff : skinHex,
    map: opts.faceTexture ?? null,
    roughness: 0.64,
    metalness: 0.01,
    envMapIntensity: 0.32,
  });
  const shoeMat = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    map: shoeTex,
    roughness: 0.44,
    metalness: 0.12,
  });

  bodySkinMesh.material = skinMat;
  jerseyMesh.material = jerseyMat;
  shortsMesh.material = shortsMat;
  headMesh.material = headMat;
  shoesMesh.material = shoeMat;

  // Head accessory mount (hair / beard / headband / goggles DNA)
  let headAccessoryMount: THREE.Group;
  if (existingHeadMount) {
    headAccessoryMount = existingHeadMount;
  } else {
    headAccessoryMount = new THREE.Group();
    headAccessoryMount.name = 'HeadMount';
    bones.Head.add(headAccessoryMount);
  }

  // Exact palm contact sockets matching ArticulatedRig.leftHandSocket / rightHandSocket
  const leftPalmSocket = new THREE.Object3D();
  leftPalmSocket.name = 'LeftPalmSocket';
  leftPalmSocket.position.set(0, -0.068, 0.022);
  bones.L_Wrist.add(leftPalmSocket);

  const rightPalmSocket = new THREE.Object3D();
  rightPalmSocket.name = 'RightPalmSocket';
  rightPalmSocket.position.set(0, -0.068, 0.022);
  bones.R_Wrist.add(rightPalmSocket);

  const hero: HeroSkinnedRig = {
    root,
    skeleton: bodySkinMesh.skeleton,
    bones,
    bodySkinMesh,
    jerseyMesh,
    shortsMesh,
    headMesh,
    shoesMesh,
    headAccessoryMount,
    leftPalmSocket,
    rightPalmSocket,
    materials: {
      skinMat,
      jerseyMat,
      shortsMat,
      shoeMat,
      headMat,
    },
    upperArmLen: UPPER_ARM_LEN,
    foreArmLen: FORE_ARM_LEN,
    dispose() {
      skinMat.dispose();
      jerseyMat.dispose();
      shortsMat.dispose();
      shoeMat.dispose();
      headMat.dispose();
      for (const m of allMeshes) {
        if (m.geometry && !m.geometry.userData.heroSharedGeo) {
          m.geometry.dispose();
        }
        m.skeleton?.dispose();
      }
    },
  };

  setHeroShadowCasting(hero, opts.castShadow ?? true);
  return hero;
}

/**
 * Synchronous fallback Hero SkinnedMesh rig builder (uses cached shared lightweight template).
 */
export function buildProceduralHeroSkinnedRig(opts: HeroRigCreateOpts = {}): HeroSkinnedRig {
  const tpl = createLightweightProceduralHeroTemplate();
  return createHeroSkinnedRigFromAsset(tpl, opts);
}

/**
 * Toggle shadow casting on the 5 Hero meshes only (respects Phase 1/2 shadow budget).
 */
export function setHeroShadowCasting(hero: HeroSkinnedRig, castShadow: boolean): void {
  hero.bodySkinMesh.castShadow = castShadow;
  hero.jerseyMesh.castShadow = castShadow;
  hero.shortsMesh.castShadow = castShadow;
  hero.headMesh.castShadow = castShadow;
  hero.shoesMesh.castShadow = castShadow;
  hero.bodySkinMesh.receiveShadow = castShadow;
  hero.jerseyMesh.receiveShadow = castShadow;
  hero.shortsMesh.receiveShadow = castShadow;
  hero.headMesh.receiveShadow = castShadow;
  hero.shoesMesh.receiveShadow = castShadow;
}

/**
 * Apply uniform colors, jersey CanvasTexture, and skin tone to a Hero rig without recreating materials.
 */
export function applyHeroTeamUniform(hero: HeroSkinnedRig, opts: HeroTeamUniformOpts): void {
  const { skinMat, jerseyMat, shortsMat, shoeMat, headMat } = hero.materials;

  skinMat.color.setHex(opts.skinHex);
  if (!headMat.map) {
    headMat.color.setHex(opts.skinHex);
  } else {
    headMat.color.setHex(0xffffff);
  }

  const nextMap = opts.jerseyTexture ?? null;
  const mapPresenceChanged = Boolean(jerseyMat.map) !== Boolean(nextMap);
  jerseyMat.map = nextMap;
  if (nextMap) {
    jerseyMat.color.setHex(0xffffff);
    jerseyMat.emissive.copy(opts.primaryColor);
    jerseyMat.emissiveIntensity = 0.03;
  } else {
    jerseyMat.color.copy(opts.primaryColor);
    jerseyMat.emissive.setHex(0x000000);
    jerseyMat.emissiveIntensity = 0;
  }
  if (mapPresenceChanged) {
    jerseyMat.needsUpdate = true;
  }

  const nextShortsTex = getHeroShortsTexture(opts.primaryColor, opts.secondaryColor);
  if (shortsMat.map !== nextShortsTex) {
    shortsMat.map = nextShortsTex;
    shortsMat.needsUpdate = true;
  }
  shortsMat.color.setHex(0xffffff);

  // Home wears clean team-primary/secondary contrast sneaker (white midsole + white crew sock + vibrant upper);
  // Away wears bold primary upper with secondary wing accent + crisp white midsole & crew sock.
  const nextShoeTex = getHeroShoeTexture(
    opts.primaryColor,
    opts.isHome ? opts.secondaryColor : HERO_CRISP_WHITE
  );
  if (shoeMat.map !== nextShoeTex) {
    shoeMat.map = nextShoeTex;
    shoeMat.needsUpdate = true;
  }
  shoeMat.color.setHex(0xffffff);
}

/**
 * Apply anthropometric build (height, shoulder width, torso bulk, arm/leg proportions)
 * cleanly without introducing negative or severely sheared bone matrix determinants.
 */
export function applyHeroAthleteBuild(
  hero: HeroSkinnedRig,
  dna: PlayerAppearanceDNA,
  heightCm: number,
  wingspanScale?: number
): void {
  const rawHeightScale =
    Number.isFinite(heightCm) && heightCm > 120 ? heightCm / 198 : dna.heightScale;
  const safeHeight = THREE.MathUtils.clamp(rawHeightScale, 0.84, 1.24);
  const safeWidth = THREE.MathUtils.clamp(dna.shoulderWidth, 0.82, 1.28);
  const safeDepth = THREE.MathUtils.clamp(dna.torsoDepth, 0.82, 1.28);
  const effWingspan =
    wingspanScale !== undefined && Number.isFinite(wingspanScale)
      ? wingspanScale
      : dna.wingspanScale ?? safeHeight;
  const extraArmRatio = THREE.MathUtils.clamp(effWingspan / safeHeight, 0.88, 1.2);

  // Uniform root height scale (zero matrix distortion!)
  hero.root.scale.setScalar(safeHeight);

  // Anti-distortion uniform head scale compensation (matches applyAthleteBuild)
  const headAntiDistort = THREE.MathUtils.clamp(1 / (0.68 + safeHeight * 0.32), 0.86, 1.12);
  hero.bones.Head.scale.setScalar(headAntiDistort);

  // Pure bone translation for shoulder width & hip stance (preserves det = +1 orthogonal frames!)
  const clavX = HERO_CLAVICLE_X * (0.72 + safeWidth * 0.28);
  const shoulderDx = HERO_SHOULDER_DX * (0.55 + safeWidth * 0.45);
  hero.bones.L_Clavicle.position.x = -clavX;
  hero.bones.R_Clavicle.position.x = clavX;
  hero.bones.L_Shoulder.position.x = -shoulderDx;
  hero.bones.R_Shoulder.position.x = shoulderDx;

  const hipX = HERO_HIP_X * (0.82 + safeWidth * 0.18);
  hero.bones.L_Hip.position.x = -hipX;
  hero.bones.R_Hip.position.x = hipX;

  // Mild uniform torso bulk factor on Chest (strictly positive, isotropic -> zero shear!)
  const torsoBulk = THREE.MathUtils.clamp(
    0.94 + ((safeWidth + safeDepth) * 0.5 - 1) * 0.28,
    0.9,
    1.12
  );
  hero.bones.Spine.scale.setScalar(1);
  hero.bones.Chest.scale.setScalar(torsoBulk);
  // Counter-scale Neck uniformly so head size remains governed purely by headAntiDistort
  hero.bones.Neck.scale.setScalar(1 / torsoBulk);

  // Pure bone-length translation along -Y for wingspan (no non-uniform arm scale shear!)
  const l1 = UPPER_ARM_LEN * extraArmRatio;
  const l2 = FORE_ARM_LEN * extraArmRatio;
  hero.upperArmLen = l1;
  hero.foreArmLen = l2;
  hero.bones.L_Elbow.position.y = -l1;
  hero.bones.R_Elbow.position.y = -l1;
  hero.bones.L_Wrist.position.y = -l2;
  hero.bones.R_Wrist.position.y = -l2;
}

/**
 * Helper to apply 5 finger curl values to one hand (zero allocations).
 */
function applyHandFingerCurls(
  bones: Record<HeroBoneName, THREE.Bone>,
  isLeft: boolean,
  thumbCurl: number,
  indexCurl: number,
  middleCurl: number,
  ringCurl: number,
  pinkyCurl: number
): void {
  // medialSign: +1 on Left (+X toward body), -1 on Right (-X toward body)
  const m = isLeft ? 1 : -1;

  const cT = THREE.MathUtils.clamp(thumbCurl, -0.45, 1.35);
  const cI = THREE.MathUtils.clamp(indexCurl, -0.45, 1.35);
  const cM = THREE.MathUtils.clamp(middleCurl, -0.45, 1.35);
  const cR = THREE.MathUtils.clamp(ringCurl, -0.45, 1.35);
  const cP = THREE.MathUtils.clamp(pinkyCurl, -0.45, 1.35);

  if (isLeft) {
    bones.L_Thumb1.rotation.set(cT * 0.54, 0, -m * (0.08 + Math.max(0, cT) * 0.34));
    bones.L_Thumb2.rotation.set(cT * 0.62, 0, 0);

    bones.L_Index1.rotation.set(cI * 0.62, 0, m * 0.08);
    bones.L_Index2.rotation.set(cI * 0.72, 0, 0);

    bones.L_Middle1.rotation.set(cM * 0.64, 0, 0);
    bones.L_Middle2.rotation.set(cM * 0.74, 0, 0);

    bones.L_Ring1.rotation.set(cR * 0.66, 0, -m * 0.06);
    bones.L_Ring2.rotation.set(cR * 0.76, 0, 0);

    bones.L_Pinky1.rotation.set(cP * 0.68, 0, -m * 0.13);
    bones.L_Pinky2.rotation.set(cP * 0.78, 0, 0);
  } else {
    bones.R_Thumb1.rotation.set(cT * 0.54, 0, -m * (0.08 + Math.max(0, cT) * 0.34));
    bones.R_Thumb2.rotation.set(cT * 0.62, 0, 0);

    bones.R_Index1.rotation.set(cI * 0.62, 0, m * 0.08);
    bones.R_Index2.rotation.set(cI * 0.72, 0, 0);

    bones.R_Middle1.rotation.set(cM * 0.64, 0, 0);
    bones.R_Middle2.rotation.set(cM * 0.74, 0, 0);

    bones.R_Ring1.rotation.set(cR * 0.66, 0, -m * 0.06);
    bones.R_Ring2.rotation.set(cR * 0.76, 0, 0);

    bones.R_Pinky1.rotation.set(cP * 0.68, 0, -m * 0.13);
    bones.R_Pinky2.rotation.set(cP * 0.78, 0, 0);
  }
}

/**
 * Map all 46 `RigPose` channels + optional 10 independent finger channels onto `hero.bones`
 * with ZERO per-frame heap allocation and 100% orientation/position parity with `applyPoseToRig`.
 */
export function applyPoseToHeroRig(
  hero: HeroSkinnedRig,
  pose: RigPose,
  fingers10?: Float32Array | null
): void {
  const b = hero.bones;

  // Pelvis (exact parity with ArticulatedRig: y = 0.74 + pelvisY)
  b.Pelvis.position.x = pose.pelvisX;
  b.Pelvis.position.y = HERO_PELVIS_Y + pose.pelvisY;
  b.Pelvis.rotation.set(pose.pelvisPitch, pose.pelvisYaw, pose.pelvisRoll);

  // Split lumbar Spine (55/45/50%) + thoracic Chest (45/55/50% + chest*)
  b.Spine.rotation.set(pose.spinePitch * 0.55, pose.spineYaw * 0.45, pose.spineRoll * 0.5);
  b.Chest.rotation.set(
    pose.spinePitch * 0.45 + pose.chestPitch,
    pose.spineYaw * 0.55 + pose.chestYaw,
    pose.spineRoll * 0.5 + pose.chestRoll
  );
  b.Neck.rotation.set(0, pose.neckYaw, 0);
  b.Head.rotation.set(pose.headPitch, pose.headYaw, 0);

  // Clavicles
  b.L_Clavicle.rotation.set(0, 0, pose.lClavicleZ);
  b.R_Clavicle.rotation.set(0, 0, pose.rClavicleZ);

  // Left arm (Shoulder -> Elbow -> Forearm twist -> Wrist)
  b.L_Shoulder.rotation.set(pose.lShoulderX, pose.lShoulderY, pose.lShoulderZ);
  b.L_Elbow.rotation.set(pose.lElbowX, 0, 0);
  b.L_Forearm.rotation.set(0, pose.lForearmY, 0);
  b.L_Wrist.rotation.set(pose.lWristX, 0, pose.lWristZ);

  // Right arm (Shoulder -> Elbow -> Forearm twist -> Wrist)
  b.R_Shoulder.rotation.set(pose.rShoulderX, pose.rShoulderY, pose.rShoulderZ);
  b.R_Elbow.rotation.set(pose.rElbowX, 0, 0);
  b.R_Forearm.rotation.set(0, pose.rForearmY, 0);
  b.R_Wrist.rotation.set(pose.rWristX, 0, pose.rWristZ);

  // 10 independent fingers (or natural cascade from RigPose lFingerCurl/rFingerCurl)
  if (fingers10 && fingers10.length >= 10) {
    applyHandFingerCurls(
      b,
      true,
      fingers10[0],
      fingers10[1],
      fingers10[2],
      fingers10[3],
      fingers10[4]
    );
    applyHandFingerCurls(
      b,
      false,
      fingers10[5],
      fingers10[6],
      fingers10[7],
      fingers10[8],
      fingers10[9]
    );
  } else {
    const lc = pose.lFingerCurl;
    const rc = pose.rFingerCurl;
    applyHandFingerCurls(b, true, lc * 0.72, lc * 0.94, lc, lc * 1.04, lc * 1.08);
    applyHandFingerCurls(b, false, rc * 0.72, rc * 0.94, rc, rc * 1.04, rc * 1.08);
  }

  // Left leg (Hip -> Knee >= 0 -> Ankle -> Toe)
  b.L_Hip.rotation.set(pose.lHipX, pose.lHipY, pose.lHipZ);
  b.L_Knee.rotation.set(Math.max(0, pose.lKneeX), 0, 0);
  b.L_Ankle.rotation.set(pose.lAnkleX, 0, pose.lAnkleZ);
  b.L_Toe.rotation.set(pose.lToeX, 0, 0);

  // Right leg (Hip -> Knee >= 0 -> Ankle -> Toe)
  b.R_Hip.rotation.set(pose.rHipX, pose.rHipY, pose.rHipZ);
  b.R_Knee.rotation.set(Math.max(0, pose.rKneeX), 0, 0);
  b.R_Ankle.rotation.set(pose.rAnkleX, 0, pose.rAnkleZ);
  b.R_Toe.rotation.set(pose.rToeX, 0, 0);
}

/**
 * Analytic 5-Finger Basketball Wrap Solver (zero per-frame heap allocation):
 * Computes anatomically valid per-finger splay (rotation.z) and 2-phalanx flexion (rotation.x)
 * around a basketball of radius `ballRadius` (default 0.19m) in the specified contact mode:
 * - `'hold'`: spherical cupping around the 0.19m ball surface with opposed thumb
 * - `'shoot-load'`: wide-splayed shooting pocket resting fingertips on leather seams
 * - `'shoot-release'`: iconic index + middle finger gooseneck follow-through snap
 * - `'dribble-push'`: wide-spread flat palm pressure with slight fingertip steering hook
 * - `'rebound-grab'`: deep high-torque aerial claw wrap across all 5 fingers
 */
export function applyFiveFingerBallWrap(
  hero: HeroSkinnedRig,
  opts: FiveFingerBallWrapOpts
): void {
  const isLeft = opts.hand === 'left';
  // medialSign: +1 on Left (+X toward body), -1 on Right (-X toward body)
  const m = isLeft ? 1 : -1;
  const b = hero.bones;
  const wrist = isLeft ? b.L_Wrist : b.R_Wrist;

  // Transform ball center into Wrist local space (zero heap alloc)
  wrist.updateWorldMatrix(true, false);
  scratchInvMat.copy(wrist.matrixWorld).invert();
  scratchBallLocal.copy(opts.ballWorldPos).applyMatrix4(scratchInvMat);

  scratchPalmCenter.set(0, -0.062, -0.012);
  scratchToBall.subVectors(scratchBallLocal, scratchPalmCenter);

  const safeRadius = THREE.MathUtils.clamp(
    Number.isFinite(opts.ballRadius) && opts.ballRadius > 0.04 ? opts.ballRadius : 0.19,
    0.08,
    0.35
  );
  const ballDist = scratchToBall.length();
  // Sphere surface curvature arc per phalanx: ~0.04m / R (larger curvature for smaller balls)
  const sphereCurvature = THREE.MathUtils.clamp(0.068 / safeRadius, 0.2, 0.65);
  // Proximity factor smoothly modulates wrap tightness when palm is near the ball surface
  const distErr = Math.abs(ballDist - safeRadius);
  const contactBoost = THREE.MathUtils.clamp(1.06 - distErr * 0.45, 0.78, 1.08);
  // Slight lateral bias toward ball center in wrist X so nearer fingers cup slightly deeper
  const lateralBias = THREE.MathUtils.clamp((scratchToBall.x * m) / (safeRadius * 1.4), -0.14, 0.14);

  let thumb1X = 0;
  let thumb1Z = 0;
  let thumb2X = 0;

  let index1X = 0;
  let index1Z = 0;
  let index2X = 0;

  let middle1X = 0;
  let middle1Z = 0;
  let middle2X = 0;

  let ring1X = 0;
  let ring1Z = 0;
  let ring2X = 0;

  let pinky1X = 0;
  let pinky1Z = 0;
  let pinky2X = 0;

  if (opts.mode === 'hold') {
    // Cupped symmetrically around the 0.19m basketball surface with opposed thumb
    const arc = (0.34 + sphereCurvature * 0.68) * contactBoost;
    thumb1X = arc * 0.84 + lateralBias * 0.35;
    thumb1Z = -m * 0.42;
    thumb2X = arc * 0.76;

    index1X = arc * 0.92 + lateralBias * 0.25;
    index1Z = m * 0.20;
    index2X = arc * 1.02;

    middle1X = arc * 0.98;
    middle1Z = m * 0.03;
    middle2X = arc * 1.08;

    ring1X = arc * 1.00 - lateralBias * 0.15;
    ring1Z = -m * 0.13;
    ring2X = arc * 1.10;

    pinky1X = arc * 0.96 - lateralBias * 0.25;
    pinky1Z = -m * 0.27;
    pinky2X = arc * 1.04;
  } else if (opts.mode === 'shoot-load') {
    // Open shooting pocket: fingertips poised on seams, palm slightly lifted off ball
    const pocket = (0.20 + sphereCurvature * 0.36) * contactBoost;
    thumb1X = pocket * 0.62;
    thumb1Z = m * 0.14; // thumb splayed wide to stabilize side of ball
    thumb2X = pocket * 0.48;

    index1X = pocket * 0.65;
    index1Z = m * 0.24;
    index2X = pocket * 0.96;

    middle1X = pocket * 0.68;
    middle1Z = m * 0.04;
    middle2X = pocket * 1.00;

    ring1X = pocket * 0.72;
    ring1Z = -m * 0.14;
    ring2X = pocket * 0.98;

    pinky1X = pocket * 0.70;
    pinky1Z = -m * 0.30;
    pinky2X = pocket * 0.92;
  } else if (opts.mode === 'shoot-release') {
    // Iconic basketball goose-neck follow-through: Index & Middle snap deepest!
    const prog = THREE.MathUtils.clamp(opts.releaseProgress ?? 1.0, 0, 1);
    const smoothProg = prog * prog * (3 - 2 * prog);

    thumb1X = THREE.MathUtils.lerp(0.18, 0.24, smoothProg);
    thumb1Z = THREE.MathUtils.lerp(m * 0.12, -m * 0.14, smoothProg);
    thumb2X = THREE.MathUtils.lerp(0.14, 0.20, smoothProg);

    // Index & Middle: pronounced gooseneck snap (last fingers touching the ball for backspin)
    index1X = THREE.MathUtils.lerp(0.22, 1.04, smoothProg);
    index1Z = THREE.MathUtils.lerp(m * 0.20, m * 0.06, smoothProg);
    index2X = THREE.MathUtils.lerp(0.30, 0.96, smoothProg);

    middle1X = THREE.MathUtils.lerp(0.24, 1.08, smoothProg);
    middle1Z = 0;
    middle2X = THREE.MathUtils.lerp(0.32, 1.00, smoothProg);

    // Ring & Pinky: softer trailing follow-through drape
    ring1X = THREE.MathUtils.lerp(0.26, 0.64, smoothProg);
    ring1Z = THREE.MathUtils.lerp(-m * 0.14, -m * 0.09, smoothProg);
    ring2X = THREE.MathUtils.lerp(0.30, 0.56, smoothProg);

    pinky1X = THREE.MathUtils.lerp(0.25, 0.54, smoothProg);
    pinky1Z = THREE.MathUtils.lerp(-m * 0.26, -m * 0.16, smoothProg);
    pinky2X = THREE.MathUtils.lerp(0.28, 0.48, smoothProg);
  } else if (opts.mode === 'dribble-push') {
    // Wide-splayed flat palm pressure steering top hemisphere of the basketball
    const padHook = (0.24 + sphereCurvature * 0.34) * contactBoost;
    thumb1X = 0.14;
    thumb1Z = m * 0.22; // wide abducted thumb stabilizing bounce
    thumb2X = 0.22;

    index1X = 0.10;
    index1Z = m * 0.28;
    index2X = padHook * 0.92;

    middle1X = 0.08;
    middle1Z = m * 0.04;
    middle2X = padHook * 0.96;

    ring1X = 0.12;
    ring1Z = -m * 0.18;
    ring2X = padHook * 0.94;

    pinky1X = 0.16;
    pinky1Z = -m * 0.34;
    pinky2X = padHook * 0.90;
  } else {
    // 'rebound-grab': forceful high-torque aerial claw wrap
    const clampArc = (0.58 + sphereCurvature * 0.55) * contactBoost;
    thumb1X = clampArc * 0.95;
    thumb1Z = -m * 0.52;
    thumb2X = clampArc * 0.92;

    index1X = clampArc * 1.02;
    index1Z = m * 0.24;
    index2X = clampArc * 1.12;

    middle1X = clampArc * 1.06;
    middle1Z = m * 0.03;
    middle2X = clampArc * 1.16;

    ring1X = clampArc * 1.08;
    ring1Z = -m * 0.16;
    ring2X = clampArc * 1.18;

    pinky1X = clampArc * 1.04;
    pinky1Z = -m * 0.30;
    pinky2X = clampArc * 1.14;
  }

  // Clamp every joint cleanly within anatomical finger bounds
  const clampP1 = (v: number) => THREE.MathUtils.clamp(v, -0.35, 1.32);
  const clampP2 = (v: number) => THREE.MathUtils.clamp(v, -0.25, 1.38);
  const clampSplay = (v: number) => THREE.MathUtils.clamp(v, -0.62, 0.62);

  if (isLeft) {
    b.L_Thumb1.rotation.set(clampP1(thumb1X), 0, clampSplay(thumb1Z));
    b.L_Thumb2.rotation.set(clampP2(thumb2X), 0, 0);

    b.L_Index1.rotation.set(clampP1(index1X), 0, clampSplay(index1Z));
    b.L_Index2.rotation.set(clampP2(index2X), 0, 0);

    b.L_Middle1.rotation.set(clampP1(middle1X), 0, clampSplay(middle1Z));
    b.L_Middle2.rotation.set(clampP2(middle2X), 0, 0);

    b.L_Ring1.rotation.set(clampP1(ring1X), 0, clampSplay(ring1Z));
    b.L_Ring2.rotation.set(clampP2(ring2X), 0, 0);

    b.L_Pinky1.rotation.set(clampP1(pinky1X), 0, clampSplay(pinky1Z));
    b.L_Pinky2.rotation.set(clampP2(pinky2X), 0, 0);
  } else {
    b.R_Thumb1.rotation.set(clampP1(thumb1X), 0, clampSplay(thumb1Z));
    b.R_Thumb2.rotation.set(clampP2(thumb2X), 0, 0);

    b.R_Index1.rotation.set(clampP1(index1X), 0, clampSplay(index1Z));
    b.R_Index2.rotation.set(clampP2(index2X), 0, 0);

    b.R_Middle1.rotation.set(clampP1(middle1X), 0, clampSplay(middle1Z));
    b.R_Middle2.rotation.set(clampP2(middle2X), 0, 0);

    b.R_Ring1.rotation.set(clampP1(ring1X), 0, clampSplay(ring1Z));
    b.R_Ring2.rotation.set(clampP2(ring2X), 0, 0);

    b.R_Pinky1.rotation.set(clampP1(pinky1X), 0, clampSplay(pinky1Z));
    b.R_Pinky2.rotation.set(clampP2(pinky2X), 0, 0);
  }
}

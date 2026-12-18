import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import * as SkeletonUtils from 'three/examples/jsm/utils/SkeletonUtils.js';
import type { PlayerAppearanceDNA } from './playerAppearanceDNA';
import type { RigPose } from './rigPoseTypes';
import { FORE_ARM_LEN, THIGH_LEN, UPPER_ARM_LEN } from './proceduralAnimEngine';
import {
  NBA_ANKLE_DY,
  NBA_ANKLE_GROUND_OFFSET,
  NBA_CHEST_DY,
  NBA_CLAVICLE_DY,
  NBA_CLAVICLE_X,
  NBA_FOREARM_MID_DY,
  NBA_HEAD_DY,
  NBA_HEAD_ELLIPSOID,
  NBA_HIP_DY,
  NBA_HIP_X,
  NBA_NECK_DY,
  NBA_PALM_SOCKET_OFFSET,
  NBA_PELVIS_Y,
  NBA_SHOULDER_DX,
  NBA_SHOULDER_DY,
  NBA_SPINE_DY,
  NBA_TOE_DY,
  NBA_TOE_DZ,
  NBA_TOE_GROUND_OFFSET,
  NBA_WORLD_PIVOTS,
  NBA_WRIST_FROM_FOREARM_DY,
} from './nbaSkeletonSpec';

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
export const LOD1_ATHLETE_GLB_URL = `${ASSET_BASE}assets/models/court-athlete-lod1.glb`;

export const HERO_PELVIS_Y = NBA_PELVIS_Y;
export const HERO_SPINE_Y = NBA_SPINE_DY;
export const HERO_CHEST_Y = NBA_CHEST_DY;
export const HERO_NECK_Y = NBA_NECK_DY;
export const HERO_HEAD_Y = NBA_HEAD_DY;
export const HERO_HIP_X = NBA_HIP_X;
export const HERO_HIP_DY = NBA_HIP_DY;
export const HERO_CLAVICLE_X = NBA_CLAVICLE_X;
export const HERO_CLAVICLE_Y = NBA_CLAVICLE_DY;
export const HERO_SHOULDER_DX = NBA_SHOULDER_DX;
export const HERO_SHOULDER_DY = NBA_SHOULDER_DY;
export const HERO_FOREARM_DY = NBA_FOREARM_MID_DY;
export const HERO_WRIST_DY = NBA_WRIST_FROM_FOREARM_DY;
export const HERO_ANKLE_DY = NBA_ANKLE_DY;
export const HERO_TOE_DY = NBA_TOE_DY;
export const HERO_TOE_DZ = NBA_TOE_DZ;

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

/** 23-bone body skeleton shared by both Hero LOD0 and lightweight Court LOD1 rigs (no finger bones). */
export const LOD1_BONE_NAMES = [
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
  'R_Clavicle',
  'R_Shoulder',
  'R_Elbow',
  'R_Forearm',
  'R_Wrist',
  'L_Hip',
  'L_Knee',
  'L_Ankle',
  'L_Toe',
  'R_Hip',
  'R_Knee',
  'R_Ankle',
  'R_Toe',
] as const;

export type Lod1BoneName = (typeof LOD1_BONE_NAMES)[number];

export const HERO_MESH_NAMES = [
  'HeroBodySkin',
  'HeroJersey',
  'HeroShorts',
  'HeroHead',
  'HeroShoes',
] as const;

export type HeroExpressionMood =
  | 'neutral'
  | 'focus'
  | 'intense'
  | 'celebrate'
  | 'frustrated';

export const HERO_EXPRESSION_MOODS: readonly HeroExpressionMood[] = [
  'neutral',
  'focus',
  'intense',
  'celebrate',
  'frustrated',
] as const;

export interface HeroClothInertiaState {
  swayX: number;
  swayZ: number;
  hemLiftY: number;
  velX: number;
  velZ: number;
  velY: number;
  appliedSwayX: number;
  appliedSwayZ: number;
  appliedHemLiftY: number;
}

export interface HeroRigCreateOpts {
  teamSide?: 'home' | 'away';
  primaryColor?: THREE.Color | THREE.ColorRepresentation;
  secondaryColor?: THREE.Color | THREE.ColorRepresentation;
  skinHex?: number;
  jerseyTexture?: THREE.Texture | null;
  faceTexture?: THREE.Texture | null;
  expression?: HeroExpressionMood;
  castShadow?: boolean;
}

export interface HeroTeamUniformOpts {
  jerseyTexture?: THREE.Texture | null;
  faceTexture?: THREE.Texture | null;
  expression?: HeroExpressionMood;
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
  /** True for lightweight 23-bone Court LOD1 rigs (omits 20 finger bones; finger helpers no-op cleanly). */
  isLod1?: boolean;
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
  skinHex: number;
  expressionMood: HeroExpressionMood;
  clothInertia: HeroClothInertiaState;
  dispose(): void;
}

// Singleton asset caches (fail-soft)
let cachedHeroAssetPromise: Promise<THREE.Group | null> | null = null;
let cachedLod1AssetPromise: Promise<THREE.Group | null> | null = null;
let cachedFallbackTemplate: THREE.Group | null = null;

// Cached pure-JS procedural DataTextures for HeroShoes (white sole + contrast upper + white NBA crew sock),
// HeroShorts (waistband + vertical side stripes + hem piping), HeroHead expressive faces + catchlights,
// and shared skin/fabric micro-detail bump maps. Zero DOM dependencies — works in WebGL and Node/Vitest!
const heroShoeTexCache = new Map<string, THREE.DataTexture>();
const heroShortsTexCache = new Map<string, THREE.DataTexture>();
const heroFaceTexCache = new Map<string, THREE.DataTexture>();
let cachedSkinMicroTex: THREE.DataTexture | null = null;
let cachedFabricWeaveTex: THREE.DataTexture | null = null;
let cachedJerseyWrinkleTex: THREE.DataTexture | null = null;
let cachedShortsWrinkleTex: THREE.DataTexture | null = null;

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

  // Convert working-space linear THREE.Color -> sRGB before writing into SRGBColorSpace DataTexture
  // (avoids double-gamma darkening so HeroShorts & HeroJersey read as one cohesive NBA uniform kit!)
  const pSrgb = { r: 0, g: 0, b: 0 };
  const sSrgb = { r: 0, g: 0, b: 0 };
  primaryColor.getRGB(pSrgb, THREE.SRGBColorSpace);
  secondaryColor.getRGB(sSrgb, THREE.SRGBColorSpace);

  // Subtle 0.90x sRGB (~0.80x linear) athletic shorts depth below jersey primary
  const br = pSrgb.r * 255 * 0.90;
  const bg = pSrgb.g * 255 * 0.90;
  const bb = pSrgb.b * 255 * 0.90;
  const sr = sSrgb.r * 255;
  const sg = sSrgb.g * 255;
  const sb = sSrgb.b * 255;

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

function hash2D(x: number, y: number, seed: number): number {
  let h = (Math.imul(x, 374761393) + Math.imul(y, 668265263) + Math.imul(seed, 1442695041)) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 0xffffffff;
}

function smoothstep01(edge0: number, edge1: number, x: number): number {
  const t = Math.max(0, Math.min(1, (x - edge0) / Math.max(1e-6, edge1 - edge0)));
  return t * t * (3 - 2 * t);
}

/**
 * Shared seamless tileable athletic skin micro-pore / sheen breakup height DataTexture (64×64).
 * Cached once globally and reused across all Hero rigs with zero extra draw calls.
 */
export function getHeroSkinMicroTexture(): THREE.DataTexture {
  if (cachedSkinMicroTex) return cachedSkinMicroTex;

  const size = 64;
  const data = new Uint8Array(size * size * 4);
  const twoPi = Math.PI * 2;

  for (let py = 0; py < size; py++) {
    const ty = (py / size) * twoPi;
    for (let px = 0; px < size; px++) {
      const tx = (px / size) * twoPi;
      // Seamless periodic skin micro-grain + fine organic pore dimples
      const grain =
        Math.sin(tx * 4 + ty * 3) * 0.22 +
        Math.cos(tx * 7 - ty * 5) * 0.18 +
        Math.sin(tx * 11 + ty * 9) * 0.14;
      const poreCellX = (px % 8) / 8 - 0.5;
      const poreCellY = (py % 8) / 8 - 0.5;
      const poreJitterX = (hash2D(px >> 3, py >> 3, 17) - 0.5) * 0.35;
      const poreJitterY = (hash2D(px >> 3, py >> 3, 31) - 0.5) * 0.35;
      const poreDist = Math.hypot(poreCellX - poreJitterX, poreCellY - poreJitterY);
      const poreDip = Math.exp(-Math.pow(poreDist / 0.16, 2)) * 0.42;
      const fineNoise = (hash2D(px & 63, py & 63, 73) - 0.5) * 0.32;

      const hVal = clampByte(132 + (grain + fineNoise - poreDip) * 56);
      const idx = (py * size + px) * 4;
      data[idx] = hVal;
      data[idx + 1] = hVal;
      data[idx + 2] = hVal;
      data[idx + 3] = 255;
    }
  }

  const tex = new THREE.DataTexture(data, size, size, THREE.RGBAFormat);
  tex.colorSpace = THREE.NoColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(8, 8);
  tex.magFilter = THREE.LinearFilter;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.generateMipmaps = true;
  tex.userData.heroSharedTex = true;
  tex.needsUpdate = true;

  cachedSkinMicroTex = tex;
  return tex;
}

/**
 * Shared seamless tileable NBA athletic mesh micro-weave bump DataTexture (64×64).
 * Renders staggered breathable eyelet perforations + warp/weft knit ridges in closeup.
 */
export function getHeroFabricWeaveTexture(): THREE.DataTexture {
  if (cachedFabricWeaveTex) return cachedFabricWeaveTex;

  const size = 64;
  const data = new Uint8Array(size * size * 4);
  const twoPi = Math.PI * 2;

  for (let py = 0; py < size; py++) {
    for (let px = 0; px < size; px++) {
      // Staggered diamond mesh eyelet grid (period 8×8 with half-step staggered rows)
      const rowBlock = py >> 2;
      const fx = ((px + (rowBlock & 1) * 4) % 8) / 8 - 0.5;
      const fy = (py % 4) / 4 - 0.5;
      const holeR = Math.hypot(fx * 1.45, fy * 1.15);
      // Perforated eyelet dimple in the center, raised woven knit bridge around edges
      const eyelet = Math.exp(-Math.pow(holeR / 0.28, 2));
      const warpWeft =
        0.5 * Math.cos((px / size) * twoPi * 16) * Math.cos((py / size) * twoPi * 16) +
        0.25 * Math.sin((px / size) * twoPi * 32);

      const hVal = clampByte(154 + warpWeft * 26 - eyelet * 92);
      const idx = (py * size + px) * 4;
      data[idx] = hVal;
      data[idx + 1] = hVal;
      data[idx + 2] = hVal;
      data[idx + 3] = 255;
    }
  }

  const tex = new THREE.DataTexture(data, size, size, THREE.RGBAFormat);
  tex.colorSpace = THREE.NoColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(14, 14);
  tex.magFilter = THREE.LinearFilter;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.generateMipmaps = true;
  tex.userData.heroSharedTex = true;
  tex.needsUpdate = true;

  cachedFabricWeaveTex = tex;
  return tex;
}

/**
 * Shared zero-DOM 256×256 procedural bump DataTexture for `HeroJersey`:
 * Combines breathable NBA mesh eyelet perforations with anatomically placed
 * horizontal lower-back lumbar compression folds (u ≈ 0.75 back + rib wrap, v ∈ [0.06, 0.50])
 * and subtle shoulder-strap tension pull lines so crouching/leaning postures show crisp fabric creases.
 */
export function getHeroJerseyWrinkleTexture(): THREE.DataTexture {
  if (cachedJerseyWrinkleTex) return cachedJerseyWrinkleTex;

  const size = 256;
  const data = new Uint8Array(size * size * 4);
  const twoPi = Math.PI * 2;

  for (let py = 0; py < size; py++) {
    const v = py / (size - 1);
    for (let px = 0; px < size; px++) {
      const u = px / (size - 1);

      // 1. Breathable staggered athletic mesh eyelet perforation (high-frequency fabric grain)
      const rowBlock = py >> 1;
      const fx = ((px + (rowBlock & 1) * 2) % 4) / 4 - 0.5;
      const fy = (py % 2) / 2 - 0.5;
      const holeR = Math.hypot(fx * 1.4, fy * 1.15);
      const eyelet = Math.exp(-Math.pow(holeR / 0.30, 2));
      const weave = 0.35 * Math.cos(u * twoPi * 32) * Math.cos(v * twoPi * 32) - eyelet * 0.55;

      // 2. Horizontal lower-back lumbar compression folds (strongest on back u≈0.75, wrapping around ribs u≈0/0.5)
      let duBack = Math.abs(u - 0.75);
      if (duBack > 0.5) duBack = 1 - duBack;
      const backMask = Math.exp(-Math.pow(duBack / 0.30, 2));
      const sideRibMask =
        Math.exp(-Math.pow(Math.min(u, 1 - u) / 0.14, 2)) +
        Math.exp(-Math.pow((u - 0.5) / 0.14, 2));
      const lumbarVertMask =
        smoothstep01(0.03, 0.14, v) * (1 - smoothstep01(0.36, 0.58, v));
      // Organic wavy horizontal compression ridges (stacked 4-5 folds across lumbar arch)
      const phaseWarp = 0.35 * Math.sin(u * twoPi * 2.0 + 0.4) + 0.18 * Math.cos(u * twoPi * 4.0);
      const lumbarFoldWave =
        Math.sin((v * 11.5 + phaseWarp) * twoPi * 0.5) * 0.68 +
        Math.sin((v * 21.0 - phaseWarp * 0.8) * twoPi * 0.5) * 0.32;
      const lumbarFolds = (backMask * 1.0 + sideRibMask * 0.52) * lumbarVertMask * lumbarFoldWave;

      // 3. Subtle front/waist tuck ripples (v ∈ [0.02, 0.18])
      const waistMask = smoothstep01(0.01, 0.06, v) * (1 - smoothstep01(0.11, 0.22, v));
      const waistRipples =
        waistMask * (0.45 * Math.sin(u * twoPi * 9.0 + v * 8.0) + 0.25 * Math.cos(v * 24.0));

      // 4. Subtle diagonal upper-chest & armhole strap tension pulls (v ∈ [0.62, 0.94])
      const upperMask = smoothstep01(0.60, 0.72, v) * (1 - smoothstep01(0.88, 0.97, v));
      const distArmhole = Math.min(Math.abs(u - 0.08), Math.abs(u - 0.42), Math.abs(u - 0.58), Math.abs(u - 0.92));
      const strapPull =
        upperMask *
        Math.exp(-Math.pow(distArmhole / 0.11, 2)) *
        Math.sin((u * 14.0 + v * 9.0) * twoPi * 0.5) *
        0.42;

      const hVal = clampByte(138 + weave * 24 + (lumbarFolds * 54 + waistRipples * 24 + strapPull * 22));
      const idx = (py * size + px) * 4;
      data[idx] = hVal;
      data[idx + 1] = hVal;
      data[idx + 2] = hVal;
      data[idx + 3] = 255;
    }
  }

  const tex = new THREE.DataTexture(data, size, size, THREE.RGBAFormat);
  tex.colorSpace = THREE.NoColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.ClampToEdgeWrapping;
  tex.repeat.set(1, 1);
  tex.magFilter = THREE.LinearFilter;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.generateMipmaps = true;
  tex.userData.heroSharedTex = true;
  tex.needsUpdate = true;

  cachedJerseyWrinkleTex = tex;
  return tex;
}

/**
 * Shared zero-DOM 256×256 procedural bump DataTexture for `HeroShorts`:
 * Combines athletic shorts micro-weave with diagonal hip-crease & crotch drape folds
 * (v ∈ [0.24, 0.86]), loose lower-hem drape flutes (v ∈ [0.05, 0.36]), and ribbed waistband ridges.
 */
export function getHeroShortsWrinkleTexture(): THREE.DataTexture {
  if (cachedShortsWrinkleTex) return cachedShortsWrinkleTex;

  const size = 256;
  const data = new Uint8Array(size * size * 4);
  const twoPi = Math.PI * 2;

  for (let py = 0; py < size; py++) {
    const v = py / (size - 1);
    for (let px = 0; px < size; px++) {
      const u = px / (size - 1);

      // 1. Fine athletic basketball shorts micro-weave
      const weave =
        0.45 * Math.cos(u * twoPi * 40) * Math.cos(v * twoPi * 40) -
        0.35 * (((px & 3) === 0 && (py & 3) === 0) ? 1 : 0);

      // 2. Diagonal hip-crease & crotch drape folds radiating downward/outward
      const hipMask = smoothstep01(0.22, 0.38, v) * (1 - smoothstep01(0.76, 0.90, v));
      // Mirror diagonal slant cleanly across front (u=0.25) and back (u=0.75) centerlines
      const mirroredU = Math.abs(((u + 0.25) % 0.5) - 0.25);
      const diagCoord = mirroredU * 8.5 + (1 - v) * 4.8;
      const diagCrease =
        Math.sin(diagCoord * twoPi) * 0.64 +
        Math.sin((diagCoord * 1.85 + 0.35) * twoPi) * 0.36;
      const hipFolds = hipMask * diagCrease;

      // 3. Loose athletic leg-opening vertical drape flutes near hem (v ∈ [0.04, 0.38])
      const hemDrapeMask = smoothstep01(0.03, 0.12, v) * (1 - smoothstep01(0.26, 0.44, v));
      const drapeFlutes =
        hemDrapeMask *
        (0.62 * Math.sin(u * twoPi * 6.0 + v * 2.2) + 0.38 * Math.cos(u * twoPi * 11.0 - v * 3.0));

      // 4. Fine horizontal elastic waistband ribbing (v >= 0.88)
      const waistMask = smoothstep01(0.87, 0.91, v);
      const waistRib = waistMask * Math.sin(v * twoPi * 36.0) * 0.55;

      const hVal = clampByte(136 + weave * 20 + hipFolds * 52 + drapeFlutes * 30 + waistRib * 24);
      const idx = (py * size + px) * 4;
      data[idx] = hVal;
      data[idx + 1] = hVal;
      data[idx + 2] = hVal;
      data[idx + 3] = 255;
    }
  }

  const tex = new THREE.DataTexture(data, size, size, THREE.RGBAFormat);
  tex.colorSpace = THREE.NoColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.ClampToEdgeWrapping;
  tex.repeat.set(1, 1);
  tex.magFilter = THREE.LinearFilter;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.generateMipmaps = true;
  tex.userData.heroSharedTex = true;
  tex.needsUpdate = true;

  cachedShortsWrinkleTex = tex;
  return tex;
}

/**
 * Zero-GC dynamic fabric wrinkle flexion pass:
 * Smoothly modulates `jerseyMat.bumpScale` (`0.004 -> 0.011`) and `shortsMat.bumpScale`
 * (`0.004 -> 0.012`) as the athlete leans forward (`spinePitch`) or squats deeply (`maxHipFlex`).
 */
export function applyHeroWrinkleFlex(
  hero: HeroSkinnedRig,
  spinePitch: number,
  maxHipFlex: number
): void {
  const safeSpine = Number.isFinite(spinePitch) ? Math.abs(spinePitch) : 0;
  const safeHip = Number.isFinite(maxHipFlex) ? Math.abs(maxHipFlex) : 0;

  const spineFlex = smoothstep01(0.04, 0.52, safeSpine);
  const hipFlex = smoothstep01(0.10, 1.25, safeHip);

  const jerseyDrive = THREE.MathUtils.clamp(spineFlex * 0.78 + hipFlex * 0.22, 0, 1);
  const shortsDrive = THREE.MathUtils.clamp(hipFlex * 0.80 + spineFlex * 0.20, 0, 1);

  hero.materials.jerseyMat.bumpScale = THREE.MathUtils.clamp(
    0.004 + (0.011 - 0.004) * jerseyDrive,
    0.004,
    0.011
  );
  hero.materials.shortsMat.bumpScale = THREE.MathUtils.clamp(
    0.004 + (0.012 - 0.004) * shortsDrive,
    0.004,
    0.012
  );
}

interface HeroMoodParams {
  browTilt: number;      // negative = lowered inner brow (focused/intense), positive = raised inner
  browDrop: number;      // vertical brow shift (+ up, - down)
  furrow: number;        // glabella crease shadow strength
  lidSquint: number;     // positive = athletic determined squint, negative = wide open
  mouthCurve: number;    // positive = smile corners up, negative = tense/frown corners down
  mouthOpen: number;     // vertical mouth opening (0 = closed, >0 = parted with natural teeth glint)
  mouthHalfW: number;    // mouth half-width in u
}

const HERO_MOOD_TABLE: Record<HeroExpressionMood, HeroMoodParams> = {
  neutral: {
    browTilt: 0.0,
    browDrop: 0.0,
    furrow: 0.12,
    lidSquint: 0.0,
    mouthCurve: 0.0,
    mouthOpen: 0.0,
    mouthHalfW: 0.029,
  },
  focus: {
    browTilt: -0.010,
    browDrop: -0.007,
    furrow: 0.48,
    lidSquint: 0.18,
    mouthCurve: -0.0025,
    mouthOpen: 0.0,
    mouthHalfW: 0.027,
  },
  intense: {
    browTilt: -0.016,
    browDrop: -0.011,
    furrow: 0.74,
    lidSquint: 0.24,
    mouthCurve: -0.005,
    mouthOpen: 0.009,
    mouthHalfW: 0.032,
  },
  celebrate: {
    browTilt: 0.006,
    browDrop: 0.012,
    furrow: 0.06,
    lidSquint: -0.06,
    mouthCurve: 0.012,
    mouthOpen: 0.011,
    mouthHalfW: 0.035,
  },
  frustrated: {
    browTilt: 0.012,
    browDrop: -0.006,
    furrow: 0.66,
    lidSquint: 0.14,
    mouthCurve: -0.010,
    mouthOpen: 0.004,
    mouthHalfW: 0.030,
  },
};

/**
 * Generates (and caches) a crisp 512×256 zero-DOM RGBA DataTexture for `HeroHead`
 * mapped cleanly to `HeroHead`'s non-mirrored front-face cylindrical UV (+Z center at u = 0.25,
 * chin at v = 0.0, crown at v = 1.0, flipY = false):
 * - Warm athletic skin tonal sculpting (forehead warmth, nose bridge highlight, cheekbones,
 *   brow ridge shadow, sculpted jawline & under-chin AO, micro-pore skin variation)
 * - Crisp eyes mapped onto both sculpted eyeball domes (u = 0.25 ± 0.0462, v = 0.519):
 *   calibrated off-white sclera, dark athletic iris with limbal ring, deep pupil, and
 *   bright white arena specular catchlight dot in each eye
 * - 5 subtle athletic expression variants (`neutral | focus | intense | celebrate | frustrated`)
 */
export function getHeroFaceTexture(
  skinHex: number,
  expression: HeroExpressionMood = 'neutral'
): THREE.DataTexture {
  const safeHex = Number.isFinite(skinHex) ? (skinHex >>> 0) & 0xffffff : 0xc8916b;
  const mood: HeroExpressionMood = HERO_MOOD_TABLE[expression] ? expression : 'neutral';
  const key = `${safeHex.toString(16).padStart(6, '0')}-${mood}`;
  const cached = heroFaceTexCache.get(key);
  if (cached) return cached;

  const w = 512;
  const h = 256;
  const data = new Uint8Array(w * h * 4);

  const sr = (safeHex >> 16) & 0xff;
  const sg = (safeHex >> 8) & 0xff;
  const sb = safeHex & 0xff;

  const mp = HERO_MOOD_TABLE[mood];

  // Derived natural facial palette scaled proportionally to skin tone (works across all skin tones)
  const browR = Math.max(18, sr * 0.20);
  const browG = Math.max(15, sg * 0.16);
  const browB = Math.max(14, sb * 0.14);

  const upperLipR = Math.min(255, sr * 0.72 + 22);
  const upperLipG = Math.min(255, sg * 0.54 + 8);
  const upperLipB = Math.min(255, sb * 0.52 + 8);

  const lowerLipR = Math.min(255, sr * 0.86 + 26);
  const lowerLipG = Math.min(255, sg * 0.66 + 10);
  const lowerLipB = Math.min(255, sb * 0.64 + 10);

  const eyeCenterOffsetU = 0.0462;
  const eyeCenterV = 0.519;

  for (let py = 0; py < h; py++) {
    // DataTexture flipY = false => py=0 is v=0.0 (chin), py=h-1 is v=1.0 (crown)
    const v = py / (h - 1);

    // Base vertical arena ambient light gradient (warm crown/forehead, deeper under-chin/nape shadow)
    const underChinShade = 0.78 + 0.22 * smoothstep01(0.0, 0.22, v);
    const crownWarmth = 1.0 + 0.04 * smoothstep01(0.55, 0.88, v);
    const baseVertScale = underChinShade * crownWarmth;

    for (let px = 0; px < w; px++) {
      const u = px / (w - 1);
      const idx = (py * w + px) * 4;

      // Subtle deterministic micro-grain across all skin so no flat plastic surface
      const microGrain = 1.0 + (hash2D(px, py, safeHex & 0xffff) - 0.5) * 0.042;
      let r = sr * baseVertScale * microGrain;
      let g = sg * baseVertScale * microGrain;
      let b = sb * baseVertScale * microGrain;

      // Subtle ear-shell recess shading at lateral sides (u ≈ 0.025 and u ≈ 0.475)
      const distEar = Math.min(Math.abs(u - 0.025), Math.abs(u - 0.475));
      if (distEar < 0.032 && v > 0.40 && v < 0.60) {
        const earAO = Math.exp(-Math.pow(distEar / 0.015, 2) - Math.pow((v - 0.50) / 0.055, 2));
        const earScale = 1 - 0.14 * earAO;
        r *= earScale;
        g *= earScale;
        b *= earScale;
      }

      // Front-face tonal sculpting & anatomical features (u ∈ [0.08, 0.42], v ∈ [0.10, 0.82])
      const du = u - 0.25;
      const absDu = Math.abs(du);

      if (absDu < 0.17 && v > 0.10 && v < 0.82) {
        // 1. Forehead warm key-light highlight
        const foreheadHi = Math.exp(-Math.pow(absDu / 0.068, 2) - Math.pow((v - 0.68) / 0.075, 2));
        // 2. Nose bridge vertical specular warmth + tip highlight
        const noseBridgeHi =
          Math.exp(-Math.pow(absDu / 0.011, 2) - Math.pow((v - 0.48) / 0.075, 2)) +
          0.65 * Math.exp(-Math.pow(absDu / 0.013, 2) - Math.pow((v - 0.42) / 0.028, 2));
        // 3. Cheekbone warm athletic glow (subsurface warmth, natural across all skin tones)
        const cheekWarm = Math.exp(
          -Math.pow((absDu - 0.064) / 0.034, 2) - Math.pow((v - 0.43) / 0.058, 2)
        );
        // 4. Sculpted lower-cheek / jaw plane shadow & chin highlight
        const jawHollow = Math.exp(
          -Math.pow((absDu - 0.086) / 0.034, 2) - Math.pow((v - 0.31) / 0.075, 2)
        );
        const chinHi = Math.exp(-Math.pow(absDu / 0.026, 2) - Math.pow((v - 0.185) / 0.038, 2));
        // 5. Lateral nose-wall shadows & subtle under-nose / nostril recesses
        const noseWallSh = Math.exp(
          -Math.pow((absDu - 0.017) / 0.008, 2) - Math.pow((v - 0.455) / 0.055, 2)
        );
        const underNoseSh = Math.exp(
          -Math.pow(absDu / 0.020, 2) - Math.pow((v - 0.392) / 0.014, 2)
        );
        const nostrilSh = Math.exp(
          -Math.pow((absDu - 0.0105) / 0.0042, 2) - Math.pow((v - 0.396) / 0.008, 2)
        );
        // 6. Eye socket orbital AO shadow & brow-ridge upper highlight
        const socketAO = Math.exp(
          -Math.pow((absDu - eyeCenterOffsetU) / 0.024, 2) - Math.pow((v - 0.525) / 0.032, 2)
        );
        const browHighlight = Math.exp(
          -Math.pow((absDu - 0.044) / 0.034, 2) - Math.pow((v - 0.618) / 0.022, 2)
        );
        // 7. Glabella (between-brows) furrow shadow modulated by expression mood
        const glabellaFurrow =
          mp.furrow *
          Math.exp(-Math.pow(absDu / 0.011, 2) - Math.pow((v - (0.578 + mp.browDrop * 0.5)) / 0.022, 2));
        // 8. Mentolabial shadow right beneath lower lip
        const underLipSh = Math.exp(
          -Math.pow(absDu / 0.024, 2) - Math.pow((v - 0.252) / 0.018, 2)
        );

        const lift =
          foreheadHi * 0.09 +
          noseBridgeHi * 0.11 +
          browHighlight * 0.06 +
          chinHi * 0.07;
        const darken =
          jawHollow * 0.14 +
          noseWallSh * 0.13 +
          underNoseSh * 0.18 +
          nostrilSh * 0.34 +
          socketAO * 0.24 +
          glabellaFurrow * 0.22 +
          underLipSh * 0.16;

        const toneMul = 1.0 + lift - darken;
        r = r * toneMul + cheekWarm * (14 + sr * 0.04);
        g = g * toneMul + cheekWarm * 3;
        b = b * toneMul + cheekWarm * 1;

        // --- 9. Expressive Eyes (sclera + dark athletic iris + pupil + bright white arena catchlights) ---
        const eyeDu = absDu - eyeCenterOffsetU;
        const eyeDv = v - eyeCenterV;
        if (Math.abs(eyeDu) < 0.022 && Math.abs(eyeDv) < 0.024) {
          // Signed eye horizontal coordinate (positive toward viewer's right in both eyes for consistent catchlight)
          const signedEyeU = du < 0 ? u - (0.25 - eyeCenterOffsetU) : u - (0.25 + eyeCenterOffsetU);

          const rxU = 0.0155;
          const xNorm = eyeDu / rxU;
          if (Math.abs(xNorm) < 1.18) {
            const archProfile = Math.max(0, 1 - xNorm * xNorm);
            const ryTop = 0.0124 * (1 - mp.lidSquint * 0.26) * Math.pow(archProfile, 0.62);
            const ryBot = 0.0098 * (1 - mp.lidSquint * 0.24) * Math.pow(archProfile, 0.72);

            // Soft almond eyelid aperture mask
            const topMargin = ryTop - eyeDv;
            const botMargin = eyeDv + ryBot;
            const insideEye =
              Math.abs(xNorm) < 1.0
                ? smoothstep01(-0.0014, 0.0014, Math.min(topMargin, botMargin))
                : 0;

            if (insideEye > 0.001) {
              // Calibrated off-white sclera (prevents bloom blowout while staying crisp)
              const upperLidShadow = 0.76 + 0.24 * smoothstep01(0.0, 0.0065, topMargin);
              const cornerWarm = smoothstep01(0.68, 1.0, Math.abs(xNorm)) * 0.22;
              let er = (236 * upperLidShadow) * (1 - cornerWarm) + 205 * cornerWarm;
              let eg = (234 * upperLidShadow) * (1 - cornerWarm) + 160 * cornerWarm;
              let eb = (230 * upperLidShadow) * (1 - cornerWarm) + 152 * cornerWarm;

              // Circular iris in 3D space (aspect ratio rV / rU = 1.523)
              const rIrisU = 0.0068;
              const rIrisV = 0.0104;
              const irisNorm = Math.hypot(signedEyeU / rIrisU, (eyeDv - 0.0005) / rIrisV);

              if (irisNorm < 1.08) {
                const irisAlpha = 1 - smoothstep01(0.86, 1.06, irisNorm);
                // Rich deep chestnut/espresso athletic iris with crisp dark limbal outer ring
                const limbal = smoothstep01(0.70, 0.96, irisNorm);
                const lowerBounce = Math.max(0, -(eyeDv / rIrisV)) * 0.35 * (1 - limbal);
                let ir = (66 + lowerBounce * 42) * (1 - limbal * 0.62);
                let ig = (44 + lowerBounce * 28) * (1 - limbal * 0.65);
                let ib = (32 + lowerBounce * 18) * (1 - limbal * 0.60);

                // Jet-black pupil center
                const pupilNorm = irisNorm / 0.48;
                if (pupilNorm < 1.15) {
                  const pupilAlpha = 1 - smoothstep01(0.78, 1.12, pupilNorm);
                  ir = ir * (1 - pupilAlpha) + 10 * pupilAlpha;
                  ig = ig * (1 - pupilAlpha) + 10 * pupilAlpha;
                  ib = ib * (1 - pupilAlpha) + 14 * pupilAlpha;
                }

                er = er * (1 - irisAlpha) + ir * irisAlpha;
                eg = eg * (1 - irisAlpha) + ig * irisAlpha;
                eb = eb * (1 - irisAlpha) + ib * irisAlpha;
              }

              // Primary bright white arena specular catchlight dot (upper-left key light in BOTH eyes)
              const catch1Norm = Math.hypot(
                (signedEyeU + 0.0024) / 0.0022,
                (eyeDv - 0.0036) / 0.0033
              );
              if (catch1Norm < 1.25) {
                const c1 = 1 - smoothstep01(0.45, 1.22, catch1Norm);
                er = er * (1 - c1) + 255 * c1;
                eg = eg * (1 - c1) + 255 * c1;
                eb = eb * (1 - c1) + 255 * c1;
              }

              // Subtle secondary warm rim catchlight glint on opposite lower iris quadrant
              const catch2Norm = Math.hypot(
                (signedEyeU - 0.0028) / 0.0012,
                (eyeDv + 0.0026) / 0.0018
              );
              if (catch2Norm < 1.2) {
                const c2 = (1 - smoothstep01(0.35, 1.18, catch2Norm)) * 0.58;
                er = er * (1 - c2) + 235 * c2;
                eg = eg * (1 - c2) + 240 * c2;
                eb = eb * (1 - c2) + 248 * c2;
              }

              r = r * (1 - insideEye) + er * insideEye;
              g = g * (1 - insideEye) + eg * insideEye;
              b = b * (1 - insideEye) + eb * insideEye;
            }

            // Crisp upper lash line framing the top of the eye
            if (Math.abs(xNorm) < 1.04) {
              const distUpperLash = Math.abs(eyeDv - (ryTop + 0.0010));
              const lashAlpha =
                Math.exp(-Math.pow(distUpperLash / 0.0024, 2)) *
                (1 - smoothstep01(0.86, 1.04, Math.abs(xNorm))) *
                0.76;
              if (lashAlpha > 0.01) {
                r = r * (1 - lashAlpha) + browR * 0.65 * lashAlpha;
                g = g * (1 - lashAlpha) + browG * 0.65 * lashAlpha;
                b = b * (1 - lashAlpha) + browB * 0.65 * lashAlpha;
              }

              // Subtle eyelid crease slightly above upper lash
              const distCrease = Math.abs(eyeDv - (ryTop + 0.0068));
              const creaseAlpha =
                Math.exp(-Math.pow(distCrease / 0.0022, 2)) *
                (1 - smoothstep01(0.75, 1.02, Math.abs(xNorm))) *
                0.22;
              r *= 1 - creaseAlpha;
              g *= 1 - creaseAlpha;
              b *= 1 - creaseAlpha;
            }
          }
        }

        // --- 10. Sculpted Expressive Eyebrows (modulated cleanly by HeroExpressionMood) ---
        if (absDu > 0.018 && absDu < 0.078 && v > 0.545 && v < 0.645) {
          // tBrow: 0 at inner brow (near nose), 1 at outer temple tail
          const tBrow = (absDu - 0.022) / 0.052;
          if (tBrow > -0.12 && tBrow < 1.12) {
            const arch = Math.sin(Math.max(0, Math.min(1, tBrow)) * Math.PI) * 0.0085;
            // Mood browTilt shifts inner edge vertically vs outer edge
            const tiltOffset = mp.browTilt * (1 - 2 * Math.max(0, Math.min(1, tBrow)));
            const browCenterV = 0.590 + mp.browDrop + arch + tiltOffset;
            const browHalfH = 0.0072 * (1 - 0.42 * Math.max(0, tBrow - 0.35));
            const dvBrow = Math.abs(v - browCenterV);

            const horizFade =
              smoothstep01(-0.08, 0.14, tBrow) * (1 - smoothstep01(0.80, 1.08, tBrow));
            const vertFade = 1 - smoothstep01(browHalfH * 0.45, browHalfH * 1.25, dvBrow);
            const browAlpha = horizFade * vertFade * 0.84;

            if (browAlpha > 0.01) {
              // Subtle hair-strand micro-texture inside brow
              const hairTex = 0.90 + 0.18 * hash2D(px, py >> 1, 91);
              r = r * (1 - browAlpha) + browR * hairTex * browAlpha;
              g = g * (1 - browAlpha) + browG * hairTex * browAlpha;
              b = b * (1 - browAlpha) + browB * hairTex * browAlpha;
            }
          }
        }

        // --- 11. Athletic Lips & Mouth Expression ---
        if (absDu < mp.mouthHalfW + 0.010 && v > 0.255 && v < 0.355) {
          const mx = absDu / mp.mouthHalfW;
          if (mx < 1.12) {
            // Mouth centerline curve (smile lifts outer corners, frown drops outer corners)
            const cornerCurve = mp.mouthCurve * mx * mx;
            const mouthCenterV = 0.300 + cornerCurve;
            const widthEnv = Math.pow(Math.max(0, 1 - mx * mx), 0.55);

            // Cupid's bow dip at center of upper lip
            const cupidsDip = 0.0024 * Math.exp(-Math.pow(mx / 0.24, 2));
            const upperLipTop = mouthCenterV + mp.mouthOpen * 0.45 + 0.0105 * widthEnv - cupidsDip;
            const lowerLipBot = mouthCenterV - mp.mouthOpen * 0.55 - 0.0125 * widthEnv;
            const gapTop = mouthCenterV + mp.mouthOpen * 0.48 * widthEnv;
            const gapBot = mouthCenterV - mp.mouthOpen * 0.48 * widthEnv;

            // Lip body blend
            const inUpper =
              mx < 1.0
                ? smoothstep01(-0.002, 0.002, upperLipTop - v) *
                  smoothstep01(-0.0015, 0.0015, v - gapTop)
                : 0;
            const inLower =
              mx < 1.0
                ? smoothstep01(-0.002, 0.002, v - lowerLipBot) *
                  smoothstep01(-0.0015, 0.0015, gapBot - v)
                : 0;

            if (inUpper > 0.01) {
              const a = inUpper * 0.72;
              r = r * (1 - a) + upperLipR * a;
              g = g * (1 - a) + upperLipG * a;
              b = b * (1 - a) + upperLipB * a;
            }
            if (inLower > 0.01) {
              // Subtle lower-lip overhead sheen
              const lipSpec = Math.exp(-Math.pow(mx / 0.55, 2)) * 12;
              const a = inLower * 0.68;
              r = r * (1 - a) + (lowerLipR + lipSpec) * a;
              g = g * (1 - a) + (lowerLipG + lipSpec * 0.85) * a;
              b = b * (1 - a) + (lowerLipB + lipSpec * 0.8) * a;
            }

            // Mouth parting crease or open-mouth interior + subtle athletic teeth glint
            if (mp.mouthOpen > 0.002 && mx < 0.92) {
              const inGap =
                smoothstep01(-0.0012, 0.0012, gapTop - v) *
                smoothstep01(-0.0012, 0.0012, v - gapBot);
              if (inGap > 0.01) {
                // Dark mouth interior with natural off-white upper teeth strip
                let mr = 38;
                let mg = 18;
                let mb = 20;
                const inTeeth =
                  mx < 0.74 &&
                  v > mouthCenterV - mp.mouthOpen * 0.14 * widthEnv &&
                  v < gapTop - 0.0005;
                if (inTeeth) {
                  const teethShade = 0.88 + 0.12 * (1 - mx);
                  mr = 228 * teethShade;
                  mg = 224 * teethShade;
                  mb = 216 * teethShade;
                }
                r = r * (1 - inGap * 0.92) + mr * inGap * 0.92;
                g = g * (1 - inGap * 0.92) + mg * inGap * 0.92;
                b = b * (1 - inGap * 0.92) + mb * inGap * 0.92;
              }
            } else if (mx < 1.02) {
              // Subtle closed-lip parting seam
              const distSeam = Math.abs(v - mouthCenterV);
              const seamAlpha =
                Math.exp(-Math.pow(distSeam / 0.0020, 2)) *
                (1 - smoothstep01(0.84, 1.02, mx)) *
                0.52;
              r = r * (1 - seamAlpha) + upperLipR * 0.45 * seamAlpha;
              g = g * (1 - seamAlpha) + upperLipG * 0.42 * seamAlpha;
              b = b * (1 - seamAlpha) + upperLipB * 0.42 * seamAlpha;
            }
          }
        }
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
  tex.userData.heroFaceTex = true;
  tex.needsUpdate = true;

  heroFaceTexCache.set(key, tex);
  return tex;
}

/**
 * O(1) zero-allocation expression swap on `HeroHead`.
 * Skips all work when the requested mood & cached face texture are already active.
 */
export function applyHeroExpression(hero: HeroSkinnedRig, mood: HeroExpressionMood): void {
  const headMat = hero.materials.headMat;
  const nextTex = getHeroFaceTexture(hero.skinHex, mood);
  if (hero.expressionMood === mood && headMat.map === nextTex) {
    return;
  }
  const hadMap = Boolean(headMat.map);
  hero.expressionMood = mood;
  headMat.map = nextTex;
  headMat.color.setHex(0xffffff);
  if (!hadMap) {
    headMat.needsUpdate = true;
  }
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
 * Parse a binary LOD1 `.glb` ArrayBuffer into a Court LOD1 athlete template `THREE.Group`.
 * Marks all mesh geometries as shared immutable buffers for multi-player cloning.
 */
export async function parseLod1AthleteGlbBuffer(buffer: ArrayBuffer): Promise<THREE.Group> {
  const loader = new GLTFLoader();
  const gltf = await loader.parseAsync(buffer, '');
  return markTemplateSharedGeometries(gltf.scene);
}

/**
 * Cached singleton preloader for `public/assets/models/court-athlete-lod1.glb`
 * (fail-soft: returns `null` on network/parse error or SSR).
 */
export function preloadLod1AthleteAsset(): Promise<THREE.Group | null> {
  if (cachedLod1AssetPromise) return cachedLod1AssetPromise;
  if (typeof window === 'undefined' || typeof fetch === 'undefined') {
    return Promise.resolve(null);
  }
  const loader = new GLTFLoader();
  cachedLod1AssetPromise = new Promise<THREE.Group | null>((resolve) => {
    loader.load(
      LOD1_ATHLETE_GLB_URL,
      (gltf) => {
        resolve(markTemplateSharedGeometries(gltf.scene));
      },
      undefined,
      () => {
        cachedLod1AssetPromise = null;
        resolve(null);
      }
    );
  });
  return cachedLod1AssetPromise;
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
  const Spine = addBone('Spine', Pelvis, 0, HERO_SPINE_Y, 0);
  const Chest = addBone('Chest', Spine, 0, HERO_CHEST_Y, 0);
  const Neck = addBone('Neck', Chest, 0, HERO_NECK_Y, 0);
  const Head = addBone('Head', Neck, 0, HERO_HEAD_Y, 0);

  const headMount = new THREE.Group();
  headMount.name = 'HeadMount';
  Head.add(headMount);

  const addArm = (prefix: 'L' | 'R', sideSign: -1 | 1) => {
    const m = -sideSign;
    const Clav = addBone(`${prefix}_Clavicle`, Chest, sideSign * HERO_CLAVICLE_X, HERO_CLAVICLE_Y, 0);
    const Shld = addBone(`${prefix}_Shoulder`, Clav, sideSign * HERO_SHOULDER_DX, HERO_SHOULDER_DY, 0);
    const Elb = addBone(`${prefix}_Elbow`, Shld, 0, -UPPER_ARM_LEN, 0);
    const Fore = addBone(`${prefix}_Forearm`, Elb, 0, HERO_FOREARM_DY, 0);
    const Wrist = addBone(`${prefix}_Wrist`, Fore, 0, HERO_WRIST_DY, 0);

    const Thumb1 = addBone(`${prefix}_Thumb1`, Wrist, m * 0.032, -0.027, -0.010);
    addBone(`${prefix}_Thumb2`, Thumb1, m * 0.017, -0.027, -0.009);
    const Index1 = addBone(`${prefix}_Index1`, Wrist, m * 0.026, -0.075, -0.002);
    addBone(`${prefix}_Index2`, Index1, m * 0.003, -0.036, 0);
    const Middle1 = addBone(`${prefix}_Middle1`, Wrist, m * 0.007, -0.079, -0.002);
    addBone(`${prefix}_Middle2`, Middle1, 0, -0.041, 0);
    const Ring1 = addBone(`${prefix}_Ring1`, Wrist, -m * 0.011, -0.077, -0.002);
    addBone(`${prefix}_Ring2`, Ring1, -m * 0.002, -0.038, 0);
    const Pinky1 = addBone(`${prefix}_Pinky1`, Wrist, -m * 0.028, -0.071, -0.002);
    addBone(`${prefix}_Pinky2`, Pinky1, -m * 0.003, -0.030, 0);
  };

  addArm('L', -1);
  addArm('R', 1);

  const addLeg = (prefix: 'L' | 'R', sideSign: -1 | 1) => {
    const Hip = addBone(`${prefix}_Hip`, Pelvis, sideSign * HERO_HIP_X, HERO_HIP_DY, 0);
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

  const skinGeo = new THREE.CylinderGeometry(0.056, 0.048, 0.56, 10);
  skinGeo.translate(0, 1.44, 0);
  assignRigidSkin(skinGeo, boneIndex.Chest);

  const jerseyGeo = new THREE.CylinderGeometry(0.188, 0.146, 0.56, 16);
  jerseyGeo.rotateY(-Math.PI / 2);
  jerseyGeo.translate(0, 1.32, 0);
  assignRigidSkin(jerseyGeo, boneIndex.Chest);

  const shortsGeo = new THREE.CylinderGeometry(0.155, 0.195, 0.44, 14);
  shortsGeo.translate(0, 0.85, 0);
  assignRigidSkin(shortsGeo, boneIndex.Pelvis);

  const headGeo = new THREE.SphereGeometry(1, 14, 12);
  headGeo.scale(NBA_HEAD_ELLIPSOID.rx, NBA_HEAD_ELLIPSOID.ry, NBA_HEAD_ELLIPSOID.rz);
  headGeo.translate(0, NBA_WORLD_PIVOTS.HeadCenter[1], 0);
  assignRigidSkin(headGeo, boneIndex.Head);

  const shoesGeo = new THREE.BoxGeometry(0.30, 0.10, 0.26);
  shoesGeo.translate(0, 0.05, 0.055);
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

function instantiateSkinnedRigFromAsset(
  template: THREE.Group,
  opts: HeroRigCreateOpts,
  isLod1: boolean
): HeroSkinnedRig {
  const cloned = SkeletonUtils.clone(template);
  const root = new THREE.Group();
  root.name = isLod1 ? 'CourtLod1SkinnedRigRoot' : 'HeroSkinnedRigRoot';
  root.add(cloned);

  // Collect bones by name (43 for Hero LOD0, 23 body bones for Court LOD1) and all 5 SkinnedMeshes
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

  const requiredBones: readonly string[] = isLod1 ? LOD1_BONE_NAMES : HERO_BONE_NAMES;
  for (const boneName of requiredBones) {
    if (!boneMap[boneName as HeroBoneName]) {
      throw new Error(
        `${isLod1 ? 'Lod1SkinnedRig' : 'HeroSkinnedRig'} template missing required bone '${boneName}'`
      );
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
      `${isLod1 ? 'Lod1SkinnedRig' : 'HeroSkinnedRig'} template missing required SkinnedMesh parts (found: ${Array.from(meshMap.keys()).join(', ')})`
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
  const initialExpression: HeroExpressionMood = opts.expression ?? 'neutral';
  const isHome = (opts.teamSide ?? 'home') === 'home';

  const skinMicroTex = getHeroSkinMicroTexture();
  const jerseyWrinkleTex = getHeroJerseyWrinkleTexture();
  const shortsWrinkleTex = getHeroShortsWrinkleTexture();
  const initialFaceTex = opts.faceTexture ?? getHeroFaceTexture(skinHex, initialExpression);

  // Calibrated athletic skin sheen & micro-detail (strictly anti-overexposure: emissiveIntensity = 0)
  const skinMat = new THREE.MeshStandardMaterial({
    color: skinHex,
    roughness: 0.56,
    metalness: 0.02,
    bumpMap: skinMicroTex,
    bumpScale: 0.0025,
    envMapIntensity: 0.42,
    emissive: 0x000000,
    emissiveIntensity: 0,
  });
  const jerseyMat = new THREE.MeshStandardMaterial({
    color: opts.jerseyTexture ? 0xffffff : primaryColor.clone(),
    map: opts.jerseyTexture ?? null,
    roughness: 0.74,
    metalness: 0.02,
    bumpMap: jerseyWrinkleTex,
    bumpScale: 0.004,
    envMapIntensity: 0.34,
    emissive: opts.jerseyTexture ? primaryColor.clone() : new THREE.Color(0x000000),
    emissiveIntensity: opts.jerseyTexture ? 0.02 : 0,
  });
  const shortsTex = getHeroShortsTexture(primaryColor, secondaryColor);
  const shoeTex = getHeroShoeTexture(
    primaryColor,
    isHome ? secondaryColor : HERO_CRISP_WHITE
  );

  const shortsMat = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    map: shortsTex,
    roughness: 0.74,
    metalness: 0.02,
    bumpMap: shortsWrinkleTex,
    bumpScale: 0.004,
    envMapIntensity: 0.34,
    emissive: 0x000000,
    emissiveIntensity: 0,
  });
  const headMat = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    map: initialFaceTex,
    roughness: 0.56,
    metalness: 0.02,
    bumpMap: skinMicroTex,
    bumpScale: 0.002,
    envMapIntensity: 0.40,
    emissive: 0x000000,
    emissiveIntensity: 0,
  });
  const shoeMat = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    map: shoeTex,
    roughness: 0.44,
    metalness: 0.12,
    envMapIntensity: 0.45,
    emissive: 0x000000,
    emissiveIntensity: 0,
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
  leftPalmSocket.position.set(
    NBA_PALM_SOCKET_OFFSET.x,
    NBA_PALM_SOCKET_OFFSET.y,
    NBA_PALM_SOCKET_OFFSET.z
  );
  bones.L_Wrist.add(leftPalmSocket);

  const rightPalmSocket = new THREE.Object3D();
  rightPalmSocket.name = 'RightPalmSocket';
  rightPalmSocket.position.set(
    NBA_PALM_SOCKET_OFFSET.x,
    NBA_PALM_SOCKET_OFFSET.y,
    NBA_PALM_SOCKET_OFFSET.z
  );
  bones.R_Wrist.add(rightPalmSocket);

  const hero: HeroSkinnedRig = {
    root,
    skeleton: bodySkinMesh.skeleton,
    bones,
    isLod1,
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
    skinHex,
    expressionMood: initialExpression,
    clothInertia: {
      swayX: 0,
      swayZ: 0,
      hemLiftY: 0,
      velX: 0,
      velZ: 0,
      velY: 0,
      appliedSwayX: 0,
      appliedSwayZ: 0,
      appliedHemLiftY: 0,
    },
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
 * Instantiate an independent 43-bone `HeroSkinnedRig` (LOD0) from a loaded/cached template using
 * `SkeletonUtils.clone` so each Hero player has its own bones/skeleton/materials while sharing
 * immutable geometry buffers.
 */
export function createHeroSkinnedRigFromAsset(
  template: THREE.Group,
  opts: HeroRigCreateOpts = {}
): HeroSkinnedRig {
  return instantiateSkinnedRigFromAsset(template, opts, false);
}

/**
 * Instantiate an independent lightweight 23-bone Court LOD1 `HeroSkinnedRig` from a loaded/cached
 * `court-athlete-lod1.glb` template using `SkeletonUtils.clone` so all 10 on-court players share
 * one immutable geometry set (5 draw calls/player) while maintaining independent skeletons & materials.
 */
export function createLod1SkinnedRigFromAsset(
  template: THREE.Group,
  opts: HeroRigCreateOpts = {}
): HeroSkinnedRig {
  return instantiateSkinnedRigFromAsset(template, opts, true);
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

  hero.skinHex = opts.skinHex;
  if (opts.expression) {
    hero.expressionMood = opts.expression;
  }

  skinMat.color.setHex(opts.skinHex);
  const nextFaceTex = opts.faceTexture ?? getHeroFaceTexture(opts.skinHex, hero.expressionMood);
  const faceMapPresenceChanged = Boolean(headMat.map) !== Boolean(nextFaceTex);
  headMat.map = nextFaceTex;
  headMat.color.setHex(0xffffff);
  if (faceMapPresenceChanged) {
    headMat.needsUpdate = true;
  }

  const nextMap = opts.jerseyTexture ?? null;
  const mapPresenceChanged = Boolean(jerseyMat.map) !== Boolean(nextMap);
  jerseyMat.map = nextMap;
  if (nextMap) {
    jerseyMat.color.setHex(0xffffff);
    jerseyMat.emissive.copy(opts.primaryColor);
    jerseyMat.emissiveIntensity = 0.02;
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

  // Pure bone-length translation along -Y for wingspan (split cleanly across mid-forearm & wrist!)
  const l1 = UPPER_ARM_LEN * extraArmRatio;
  const l2 = FORE_ARM_LEN * extraArmRatio;
  hero.upperArmLen = l1;
  hero.foreArmLen = l2;
  hero.bones.L_Elbow.position.y = -l1;
  hero.bones.R_Elbow.position.y = -l1;
  hero.bones.L_Forearm.position.y = -l2 * 0.5;
  hero.bones.R_Forearm.position.y = -l2 * 0.5;
  hero.bones.L_Wrist.position.y = -l2 * 0.5;
  hero.bones.R_Wrist.position.y = -l2 * 0.5;
}

function hasHandFingerBones(bones: Record<HeroBoneName, THREE.Bone>, isLeft: boolean): boolean {
  if (isLeft) {
    return Boolean(
      bones.L_Thumb1 &&
        bones.L_Thumb2 &&
        bones.L_Index1 &&
        bones.L_Index2 &&
        bones.L_Middle1 &&
        bones.L_Middle2 &&
        bones.L_Ring1 &&
        bones.L_Ring2 &&
        bones.L_Pinky1 &&
        bones.L_Pinky2
    );
  }
  return Boolean(
    bones.R_Thumb1 &&
      bones.R_Thumb2 &&
      bones.R_Index1 &&
      bones.R_Index2 &&
      bones.R_Middle1 &&
      bones.R_Middle2 &&
      bones.R_Ring1 &&
      bones.R_Ring2 &&
      bones.R_Pinky1 &&
      bones.R_Pinky2
  );
}

/**
 * Helper to apply 5 finger curl values to one hand (zero allocations; safe no-op on 23-bone LOD1 rigs).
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
  if (!hasHandFingerBones(bones, isLeft)) return;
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

  // Pelvis (exact parity with ArticulatedRig: y = NBA_PELVIS_Y (1.035) + pelvisY)
  b.Pelvis.position.x = pose.pelvisX;
  b.Pelvis.position.y = HERO_PELVIS_Y + pose.pelvisY;
  b.Pelvis.rotation.set(pose.pelvisPitch, pose.pelvisYaw, pose.pelvisRoll);

  // Split lumbar Spine (55/45/50%) + thoracic Chest (45/55/50% + chest*)
  b.Spine.position.y = HERO_SPINE_Y;
  b.Spine.rotation.set(pose.spinePitch * 0.55, pose.spineYaw * 0.45, pose.spineRoll * 0.5);
  b.Chest.rotation.set(
    pose.spinePitch * 0.45 + pose.chestPitch,
    pose.spineYaw * 0.55 + pose.chestYaw,
    pose.spineRoll * 0.5 + pose.chestRoll
  );
  // Reset applied cloth-inertia offsets (spring velocity & state persist smoothly into next call)
  hero.clothInertia.appliedSwayX = 0;
  hero.clothInertia.appliedSwayZ = 0;
  hero.clothInertia.appliedHemLiftY = 0;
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

  // 10 independent fingers (skipped cleanly on lightweight 23-bone LOD1 rigs)
  if (!hero.isLod1) {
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
  if (hero.isLod1) return;
  const isLeft = opts.hand === 'left';
  const b = hero.bones;
  if (!hasHandFingerBones(b, isLeft)) return;
  // medialSign: +1 on Left (+X toward body), -1 on Right (-X toward body)
  const m = isLeft ? 1 : -1;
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

// Secondary cloth / torso-hem inertia bounds (strictly visual, zero foot-lock or hand-IK breakage)
const MAX_CLOTH_SWAY_RAD = 0.04;
const MAX_CLOTH_HEM_M = 0.012;
const CLOTH_SPRING_OMEGA = 13.0;
const CLOTH_SPRING_DAMP = 2.0 * 0.88 * CLOTH_SPRING_OMEGA;
const CLOTH_CHEST_COUNTER = 0.5;

/**
 * Zero-GC secondary cloth & torso-hem inertia pass:
 * Integrates a damped spring-damper driven by local horizontal accelerations (`localAx`, `localAz`)
 * and vertical velocity (`verticalVel`), then applies subtle clamped presentation offsets
 * (`<= 0.04 rad`, `<= 0.012 m`) to the Hero's `Spine` hem zone with gentle `Chest` counter-stabilization
 * so jersey/waistband follow-through looks organic without disturbing foot-lock or hand-ball IK.
 */
export function applyHeroClothInertia(
  hero: HeroSkinnedRig,
  localAx: number,
  localAz: number,
  verticalVel: number,
  dt: number
): void {
  const st = hero.clothInertia;
  const b = hero.bones;

  // Remove previously applied presentation delta so repeated calls without re-posing never accumulate
  if (st.appliedSwayX !== 0 || st.appliedSwayZ !== 0 || st.appliedHemLiftY !== 0) {
    b.Spine.rotation.z -= st.appliedSwayX;
    b.Spine.rotation.x -= st.appliedSwayZ;
    b.Chest.rotation.z += st.appliedSwayX * CLOTH_CHEST_COUNTER;
    b.Chest.rotation.x += st.appliedSwayZ * CLOTH_CHEST_COUNTER;
    b.Spine.position.y -= st.appliedHemLiftY;
    st.appliedSwayX = 0;
    st.appliedSwayZ = 0;
    st.appliedHemLiftY = 0;
  }

  const safeAx = Number.isFinite(localAx) ? localAx : 0;
  const safeAz = Number.isFinite(localAz) ? localAz : 0;
  const safeVy = Number.isFinite(verticalVel) ? verticalVel : 0;
  const safeDt = Number.isFinite(dt) && dt > 0 ? Math.min(dt, 0.05) : 0;

  if (safeDt > 0) {
    // Inertial target trails opposite to local acceleration & vertical velocity
    const targetX = THREE.MathUtils.clamp(-safeAx * 0.0042, -MAX_CLOTH_SWAY_RAD, MAX_CLOTH_SWAY_RAD);
    const targetZ = THREE.MathUtils.clamp(-safeAz * 0.0042, -MAX_CLOTH_SWAY_RAD, MAX_CLOTH_SWAY_RAD);
    const targetY = THREE.MathUtils.clamp(-safeVy * 0.0028, -MAX_CLOTH_HEM_M, MAX_CLOTH_HEM_M);

    // 2-substep semi-implicit Euler spring-damper (unconditionally stable & zero-GC)
    const h = safeDt * 0.5;
    const k = CLOTH_SPRING_OMEGA * CLOTH_SPRING_OMEGA;
    for (let s = 0; s < 2; s++) {
      st.velX += ((targetX - st.swayX) * k - st.velX * CLOTH_SPRING_DAMP) * h;
      st.swayX = THREE.MathUtils.clamp(st.swayX + st.velX * h, -MAX_CLOTH_SWAY_RAD, MAX_CLOTH_SWAY_RAD);

      st.velZ += ((targetZ - st.swayZ) * k - st.velZ * CLOTH_SPRING_DAMP) * h;
      st.swayZ = THREE.MathUtils.clamp(st.swayZ + st.velZ * h, -MAX_CLOTH_SWAY_RAD, MAX_CLOTH_SWAY_RAD);

      st.velY += ((targetY - st.hemLiftY) * k - st.velY * CLOTH_SPRING_DAMP) * h;
      st.hemLiftY = THREE.MathUtils.clamp(st.hemLiftY + st.velY * h, -MAX_CLOTH_HEM_M, MAX_CLOTH_HEM_M);
    }

    // Settle tiny floating-point residuals cleanly to exact zero when idle
    if (targetX === 0 && Math.abs(st.swayX) < 1e-6 && Math.abs(st.velX) < 1e-5) {
      st.swayX = 0;
      st.velX = 0;
    }
    if (targetZ === 0 && Math.abs(st.swayZ) < 1e-6 && Math.abs(st.velZ) < 1e-5) {
      st.swayZ = 0;
      st.velZ = 0;
    }
    if (targetY === 0 && Math.abs(st.hemLiftY) < 1e-6 && Math.abs(st.velY) < 1e-5) {
      st.hemLiftY = 0;
      st.velY = 0;
    }
  }

  // Apply bounded presentation offsets onto lumbar Spine + subtle Chest counter-rotation
  b.Spine.rotation.z += st.swayX;
  b.Spine.rotation.x += st.swayZ;
  b.Chest.rotation.z -= st.swayX * CLOTH_CHEST_COUNTER;
  b.Chest.rotation.x -= st.swayZ * CLOTH_CHEST_COUNTER;
  b.Spine.position.y += st.hemLiftY;

  st.appliedSwayX = st.swayX;
  st.appliedSwayZ = st.swayZ;
  st.appliedHemLiftY = st.hemLiftY;
}

// ---------------------------------------------------------------------------
// Zero-GC Studio / Direct Hero Grounding & Palm-Surface 2-Bone Arm IK
// ---------------------------------------------------------------------------

const heroGroundFootL = new THREE.Vector3();
const heroGroundFootR = new THREE.Vector3();
const heroGroundAnkleL = new THREE.Vector3();
const heroGroundAnkleR = new THREE.Vector3();

/**
 * Grounds a `HeroSkinnedRig` (LOD0 or LOD1) so the lowest shoe sole rests cleanly at `targetFloorY`
 * with zero floor penetration and zero floating gap (zero-GC).
 */
export function groundHeroRigToFloor(hero: HeroSkinnedRig, targetFloorY = 0): void {
  hero.root.updateMatrixWorld(true);
  hero.bones.L_Toe.getWorldPosition(heroGroundFootL);
  hero.bones.R_Toe.getWorldPosition(heroGroundFootR);
  hero.bones.L_Ankle.getWorldPosition(heroGroundAnkleL);
  hero.bones.R_Ankle.getWorldPosition(heroGroundAnkleR);

  // Shoe outsole sits 0.025m below Toe bone and 0.095m below Ankle bone at neutral 8.1-head stance (scale=1.0 -> y=0.000m!)
  const scaleY = Math.max(0.5, hero.root.scale.y);
  const toeGroundOff = NBA_TOE_GROUND_OFFSET * scaleY;
  const ankleGroundOff = NBA_ANKLE_GROUND_OFFSET * scaleY;
  const minSoleY = Math.min(
    heroGroundFootL.y - toeGroundOff,
    heroGroundFootR.y - toeGroundOff,
    heroGroundAnkleL.y - ankleGroundOff,
    heroGroundAnkleR.y - ankleGroundOff
  );
  if (!Number.isFinite(minSoleY)) return;
  const deltaY = THREE.MathUtils.clamp(targetFloorY - minSoleY, -0.42, 0.42);
  hero.root.position.y += deltaY;
  hero.root.updateMatrixWorld(true);
}

const heroIkShoulderW = new THREE.Vector3();
const heroIkElbowW = new THREE.Vector3();
const heroIkWristW = new THREE.Vector3();
const heroIkTargetSurf = new THREE.Vector3();
const heroIkLocalTarget = new THREE.Vector3();
const heroIkParentScale = new THREE.Vector3();
const heroIkInvQuat = new THREE.Quaternion();
const heroIkNormal = new THREE.Vector3();

/**
 * Analytic 2-Bone Arm IK directly targeting the basketball SURFACE (never the ball center!)
 * on `HeroSkinnedRig`'s `L/R_Shoulder` -> `L/R_Elbow` -> `L/R_Wrist` chain.
 * Ensures palms kiss the leather surface cleanly with zero hand-through-ball penetration.
 */
export function applyHeroTwoBoneArmIK(
  hero: HeroSkinnedRig,
  side: 'left' | 'right',
  ballWorldPos: THREE.Vector3,
  ballRadius: number,
  blend: number,
  mode: BallWrapMode = 'hold'
): void {
  const w = THREE.MathUtils.clamp(blend, 0, 1);
  if (w <= 0.01) return;

  const isLeft = side === 'left';
  const clavicle = isLeft ? hero.bones.L_Clavicle : hero.bones.R_Clavicle;
  const shoulder = isLeft ? hero.bones.L_Shoulder : hero.bones.R_Shoulder;
  const elbow = isLeft ? hero.bones.L_Elbow : hero.bones.R_Elbow;
  const wrist = isLeft ? hero.bones.L_Wrist : hero.bones.R_Wrist;

  hero.root.updateMatrixWorld(true);
  clavicle.updateWorldMatrix(true, false);
  shoulder.getWorldPosition(heroIkShoulderW);
  elbow.getWorldPosition(heroIkElbowW);
  wrist.getWorldPosition(heroIkWristW);

  // Measure actual world limb lengths (respects applyHeroAthleteBuild height/wingspan scaling!)
  const l1World = heroIkShoulderW.distanceTo(heroIkElbowW);
  const l2World = heroIkElbowW.distanceTo(heroIkWristW) + 0.052;
  if (l1World < 0.05 || l2World < 0.05) return;

  // Compute palm surface target on outside of sphere facing the approaching arm
  heroIkNormal.subVectors(heroIkShoulderW, ballWorldPos);
  if (mode === 'dribble-push') {
    // Dribble palm rests on top-outer crown of basketball
    heroIkNormal.y = Math.max(heroIkNormal.y, 0.85);
    heroIkNormal.x += isLeft ? -0.25 : 0.25;
  } else if (mode === 'shoot-load') {
    // Shooting hand cups back/underneath; guide hand supports lateral side
    if (isLeft) {
      heroIkNormal.set(-0.88, -0.08, -0.28);
    } else {
      heroIkNormal.set(0.22, -0.68, -0.66);
    }
  } else if (mode === 'rebound-grab' || mode === 'hold') {
    heroIkNormal.x += isLeft ? -0.62 : 0.62;
    heroIkNormal.y -= 0.14;
  }
  if (heroIkNormal.lengthSq() < 1e-6) {
    heroIkNormal.set(isLeft ? -1 : 1, 0.2, -0.2);
  }
  heroIkNormal.normalize();

  // Palm wrist offset sits outside ballRadius + palm thickness (~0.022m) so hand NEVER penetrates ball
  heroIkTargetSurf.copy(ballWorldPos).addScaledVector(heroIkNormal, ballRadius + 0.022);

  clavicle.getWorldQuaternion(heroIkInvQuat).invert();
  clavicle.getWorldScale(heroIkParentScale);
  const scaleAvg = Math.max(0.45, (heroIkParentScale.x + heroIkParentScale.y + heroIkParentScale.z) / 3);

  heroIkLocalTarget.subVectors(heroIkTargetSurf, heroIkShoulderW).applyQuaternion(heroIkInvQuat);
  const l1 = l1World / scaleAvg;
  const l2 = l2World / scaleAvg;
  heroIkLocalTarget.divideScalar(scaleAvg);

  const maxReach = (l1 + l2) * 0.985;
  const minReach = Math.abs(l1 - l2) + 0.08;
  const dist = THREE.MathUtils.clamp(heroIkLocalTarget.length(), minReach, maxReach);

  const cosElbow = THREE.MathUtils.clamp((l1 * l1 + l2 * l2 - dist * dist) / (2 * l1 * l2), -1, 1);
  const elbowBend = -(Math.PI - Math.acos(cosElbow));

  const cosShoulderOff = THREE.MathUtils.clamp(
    (l1 * l1 + dist * dist - l2 * l2) / (2 * l1 * dist),
    -1,
    1
  );
  const shoulderOff = Math.acos(cosShoulderOff);

  const horizYZ = Math.hypot(heroIkLocalTarget.z, -heroIkLocalTarget.y);
  const basePitchX = -Math.atan2(heroIkLocalTarget.z, -heroIkLocalTarget.y);
  const targetShoulderX = THREE.MathUtils.clamp(basePitchX + shoulderOff, -3.15, 1.35);
  let targetShoulderZ = THREE.MathUtils.clamp(
    Math.atan2(heroIkLocalTarget.x, Math.max(0.14, horizYZ)),
    -1.35,
    1.35
  );
  // Prevent IK from pulling upper arm through the ribcage
  if (isLeft && targetShoulderZ > -0.14) targetShoulderZ = -0.14;
  if (!isLeft && targetShoulderZ < 0.14) targetShoulderZ = 0.14;

  shoulder.rotation.x = THREE.MathUtils.lerp(shoulder.rotation.x, targetShoulderX, w);
  shoulder.rotation.y = THREE.MathUtils.lerp(shoulder.rotation.y, 0, w);
  shoulder.rotation.z = THREE.MathUtils.lerp(shoulder.rotation.z, targetShoulderZ, w);
  elbow.rotation.x = THREE.MathUtils.lerp(elbow.rotation.x, elbowBend, w);
}

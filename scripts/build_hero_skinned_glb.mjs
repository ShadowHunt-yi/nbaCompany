#!/usr/bin/env node
/**
 * Offline Procedural Continuous Hero Athlete SkinnedMesh GLB Generator (8.1-Head NBA Proportions)
 *
 * Generates `public/assets/models/hero-athlete.glb`:
 * - Real 1.98m 8.1-Head NBA athletic proportions (exact single-source parity with `nbaSkeletonSpec.ts`
 *   & `ArticulatedRig` in `proceduralAnimEngine.ts`)
 * - 43 bones (23 body bones + 20 articulated 2-phalanx finger bones + HeadMount), Y-up, facing +Z, L=-X, R=+X
 * - 5 SkinnedMesh sub-meshes sharing the 43-bone skeleton:
 *     1. HeroBodySkin  (traps/neck -> broad deltoids -> sculpted bicep/tricep -> brachioradialis -> slim wrist
 *                       -> elongated palms + 10 2-phalanx fingers + sculpted quad/hamstring/knee/calf/Achilles)
 *     2. HeroJersey    (broad V-taper sleeveless NBA basketball tank, non-mirrored cylindrical UV)
 *     3. HeroShorts    (authentic loose flared NBA basketball shorts to ~0.62m above knee, 0 deep-squat clipping)
 *     4. HeroHead      (anatomical 0.088 x 0.122 x 0.102 head + sculpted jaw/nose/brow/lips/ears/eyeballs)
 *     5. HeroShoes     (contoured NBA basketball sneakers grounded at y=0.000m + ribbed NBA crew socks)
 * - Verified via GLTFLoader round-trip in Node (weights sum to 1.0 ± 1e-3, 0 NaNs, <= 8,000 tris, < 320 KB).
 */

import fs from 'node:fs';
import path from 'node:path';
import * as THREE from 'three';
import { GLTFExporter } from 'three/examples/jsm/exporters/GLTFExporter.js';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';

// Minimal FileReader shim for Three.js GLTFExporter binary mode in Node.js
if (typeof globalThis.FileReader === 'undefined') {
  globalThis.FileReader = class NodeFileReader {
    readAsArrayBuffer(blob) {
      blob.arrayBuffer().then((ab) => {
        this.result = ab;
        if (typeof this.onloadend === 'function') this.onloadend();
      });
    }
    readAsDataURL(blob) {
      blob.arrayBuffer().then((ab) => {
        this.result = 'data:application/octet-stream;base64,' + Buffer.from(ab).toString('base64');
        if (typeof this.onloadend === 'function') this.onloadend();
      });
    }
  };
}

// ============================================================================
// Single-Source 8.1-Head 1.98m NBA Anthropometric Constants (== nbaSkeletonSpec.ts)
// ============================================================================
const PELVIS_Y = 1.035;
const HIP_X = 0.098;
const HIP_DY = -0.045; // world Hip y = 0.990
const THIGH_LEN = 0.455; // world Knee y = 0.535
const CALF_LEN = 0.440; // world Ankle y = 0.095
const ANKLE_DY = -CALF_LEN;
const TOE_DY = -0.070; // world Toe y = 0.025 (outsole at y = 0.000)
const TOE_DZ = 0.078;

const SPINE_DY = 0.090; // world Spine y = 1.125
const CHEST_DY = 0.230; // world Chest y = 1.355
const NECK_DY = 0.260; // world Neck y = 1.615
const HEAD_DY = 0.100; // world Head y = 1.715

const CLAVICLE_X = 0.042;
const CLAVICLE_DY = 0.190; // world Clavicle y = 1.545
const SHOULDER_DX = 0.150;
const SHOULDER_DY = 0.010; // world Shoulder x = ±0.192, y = 1.555
const SHOULDER_WORLD_X = CLAVICLE_X + SHOULDER_DX; // 0.192
const UPPER_ARM_LEN = 0.312; // world Elbow y = 1.243
const FOREARM_MID_DY = -0.135; // world Forearm y = 1.108
const WRIST_FROM_FOREARM_DY = -0.135; // world Wrist y = 0.973
const WRIST_WORLD_Y = PELVIS_Y + SPINE_DY + CHEST_DY + CLAVICLE_DY + SHOULDER_DY - UPPER_ARM_LEN + FOREARM_MID_DY + WRIST_FROM_FOREARM_DY; // 0.973

const HEAD_CENTER_Y = PELVIS_Y + SPINE_DY + CHEST_DY + NECK_DY + HEAD_DY + 0.132; // 1.847
const HEAD_RX = 0.088;
const HEAD_RY = 0.122;
const HEAD_RZ = 0.102;

const clamp01 = (v) => Math.max(0, Math.min(1, v));
const smoothstep = (e0, e1, x) => {
  const t = clamp01((x - e0) / Math.max(1e-6, e1 - e0));
  return t * t * (3 - 2 * t);
};
const cosineBlend = (e0, e1, x) => {
  const t = clamp01((x - e0) / Math.max(1e-6, e1 - e0));
  return 0.5 - 0.5 * Math.cos(t * Math.PI);
};

/**
 * Shared hip-to-pelvis skinning weight curve for HeroShorts upper hip/leg sleeves
 * (below y = 0.76m both shorts leg sleeves and concealed upper thigh are 100% L/R_Hip -> 0 deep-squat clipping!).
 */
const computeHipPelvisWeight = (y) => cosineBlend(0.76, 0.99, y) * 0.54;

// ============================================================================
// 43-Bone Skeleton Builder
// ============================================================================
function buildHeroSkeleton() {
  const bones = [];
  const boneIndex = {};

  function addBone(name, parent, x, y, z) {
    const b = new THREE.Bone();
    b.name = name;
    b.position.set(x, y, z);
    if (parent) parent.add(b);
    boneIndex[name] = bones.length;
    bones.push(b);
    return b;
  }

  const Pelvis = addBone('Pelvis', null, 0, PELVIS_Y, 0);
  const Spine = addBone('Spine', Pelvis, 0, SPINE_DY, 0);
  const Chest = addBone('Chest', Spine, 0, CHEST_DY, 0);
  const Neck = addBone('Neck', Chest, 0, NECK_DY, 0);
  const Head = addBone('Head', Neck, 0, HEAD_DY, 0);

  // Empty mount node on Head for hair / beard / headband / goggles DNA
  const headMount = new THREE.Group();
  headMount.name = 'HeadMount';
  Head.add(headMount);

  function addArmChain(prefix, sideSign) {
    // sideSign: -1 for Left (-X), +1 for Right (+X)
    // medialSign: +1 for Left (+X toward body), -1 for Right (-X toward body)
    const m = -sideSign;
    const Clav = addBone(`${prefix}_Clavicle`, Chest, sideSign * CLAVICLE_X, CLAVICLE_DY, 0);
    const Shld = addBone(`${prefix}_Shoulder`, Clav, sideSign * SHOULDER_DX, SHOULDER_DY, 0);
    const Elb = addBone(`${prefix}_Elbow`, Shld, 0, -UPPER_ARM_LEN, 0);
    const Fore = addBone(`${prefix}_Forearm`, Elb, 0, FOREARM_MID_DY, 0);
    const Wrist = addBone(`${prefix}_Wrist`, Fore, 0, WRIST_FROM_FOREARM_DY, 0);

    // 5 articulated 2-phalanx elongated athletic basketball fingers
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
  }

  addArmChain('L', -1);
  addArmChain('R', 1);

  function addLegChain(prefix, sideSign) {
    const Hip = addBone(`${prefix}_Hip`, Pelvis, sideSign * HIP_X, HIP_DY, 0);
    const Knee = addBone(`${prefix}_Knee`, Hip, 0, -THIGH_LEN, 0);
    const Ankle = addBone(`${prefix}_Ankle`, Knee, 0, ANKLE_DY, 0);
    addBone(`${prefix}_Toe`, Ankle, 0, TOE_DY, TOE_DZ);
  }

  addLegChain('L', -1);
  addLegChain('R', 1);

  return { rootBone: Pelvis, bones, boneIndex, headMount };
}

// ============================================================================
// Skinned Geometry Builder (Guaranteed Normalized Weights & Outward Winding)
// ============================================================================
class SkinnedGeoBuilder {
  constructor() {
    this.positions = [];
    this.uvs = [];
    this.skinIndices = [];
    this.skinWeights = [];
    this.indices = [];
  }

  addVertex(x, y, z, u, v, rawWeights) {
    if (!Number.isFinite(x) || !Number.isFinite(y) || !Number.isFinite(z)) {
      throw new Error(`Non-finite vertex position: (${x}, ${y}, ${z})`);
    }
    const idx = this.positions.length / 3;
    this.positions.push(x, y, z);
    this.uvs.push(Number.isFinite(u) ? u : 0, Number.isFinite(v) ? v : 0);

    // Accumulate duplicate bone weights, keep top 4, strictly normalize to 1.0
    const merged = new Map();
    for (const [bIdx, w] of rawWeights) {
      if (w > 1e-6) {
        merged.set(bIdx, (merged.get(bIdx) ?? 0) + w);
      }
    }
    const sorted = Array.from(merged.entries()).sort((a, b) => b[1] - a[1]).slice(0, 4);
    let sum = 0;
    for (const [, w] of sorted) sum += w;

    const si = [0, 0, 0, 0];
    const sw = [0, 0, 0, 0];
    if (sum <= 1e-6) {
      si[0] = 0;
      sw[0] = 1;
    } else {
      for (let i = 0; i < sorted.length; i++) {
        si[i] = sorted[i][0];
        sw[i] = sorted[i][1] / sum;
      }
      const finalSum = sw[0] + sw[1] + sw[2] + sw[3];
      sw[0] += 1 - finalSum;
    }
    this.skinIndices.push(si[0], si[1], si[2], si[3]);
    this.skinWeights.push(sw[0], sw[1], sw[2], sw[3]);
    return idx;
  }

  addTri(a, b, c) {
    this.indices.push(a, b, c);
  }

  addLoft(rings, opts = {}) {
    const { flipWinding = false, capStart = null, capEnd = null } = opts;
    if (rings.length < 2) return;
    const cols = rings[0].length;
    const grid = [];

    for (let r = 0; r < rings.length; r++) {
      const row = [];
      for (let c = 0; c < cols; c++) {
        const pt = rings[r][c];
        row.push(this.addVertex(pt.x, pt.y, pt.z, pt.u, pt.v, pt.weights));
      }
      grid.push(row);
    }

    for (let r = 0; r < rings.length - 1; r++) {
      for (let c = 0; c < cols - 1; c++) {
        const a = grid[r][c];
        const b = grid[r][c + 1];
        const c_ = grid[r + 1][c + 1];
        const d = grid[r + 1][c];
        if (!flipWinding) {
          this.addTri(a, b, c_);
          this.addTri(a, c_, d);
        } else {
          this.addTri(a, c_, b);
          this.addTri(a, d, c_);
        }
      }
    }

    if (capStart) {
      const center = this.addVertex(
        capStart.x,
        capStart.y,
        capStart.z,
        capStart.u ?? 0.5,
        capStart.v ?? 0,
        capStart.weights
      );
      const row = grid[0];
      for (let c = 0; c < cols - 1; c++) {
        if (!flipWinding) this.addTri(center, row[c + 1], row[c]);
        else this.addTri(center, row[c], row[c + 1]);
      }
    }

    if (capEnd) {
      const center = this.addVertex(
        capEnd.x,
        capEnd.y,
        capEnd.z,
        capEnd.u ?? 0.5,
        capEnd.v ?? 1,
        capEnd.weights
      );
      const row = grid[rings.length - 1];
      for (let c = 0; c < cols - 1; c++) {
        if (!flipWinding) this.addTri(center, row[c], row[c + 1]);
        else this.addTri(center, row[c + 1], row[c]);
      }
    }
  }

  addTubeFrames(frames, radialSegs, opts = {}) {
    const { capStart = true, capEnd = true, flipWinding = false } = opts;
    const rings = [];
    for (let f = 0; f < frames.length; f++) {
      const fr = frames[f];
      const ring = [];
      for (let c = 0; c <= radialSegs; c++) {
        const u = c / radialSegs;
        const theta = u * Math.PI * 2;
        let lx = -Math.cos(theta) * fr.rx;
        let lz = Math.sin(theta) * fr.rz;
        if (fr.shapeFn) {
          const mod = fr.shapeFn(theta, lx, lz);
          lx = mod[0];
          lz = mod[1];
        }
        const x = fr.pos[0] + fr.right[0] * lx + fr.fwd[0] * lz;
        const y = fr.pos[1] + fr.right[1] * lx + fr.fwd[1] * lz;
        const z = fr.pos[2] + fr.right[2] * lx + fr.fwd[2] * lz;
        const w = typeof fr.weights === 'function' ? fr.weights(x, y, z, theta) : fr.weights;
        ring.push({ x, y, z, u, v: fr.v, weights: w });
      }
      rings.push(ring);
    }

    const first = frames[0];
    const last = frames[frames.length - 1];
    const wStart =
      typeof first.weights === 'function'
        ? first.weights(first.pos[0], first.pos[1], first.pos[2], 0)
        : first.weights;
    const wEnd =
      typeof last.weights === 'function'
        ? last.weights(last.pos[0], last.pos[1], last.pos[2], 0)
        : last.weights;

    this.addLoft(rings, {
      flipWinding,
      capStart: capStart
        ? { x: first.pos[0], y: first.pos[1], z: first.pos[2], u: 0.5, v: first.v, weights: wStart }
        : null,
      capEnd: capEnd
        ? { x: last.pos[0], y: last.pos[1], z: last.pos[2], u: 0.5, v: last.v, weights: wEnd }
        : null,
    });
  }

  toBufferGeometry() {
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(this.positions, 3));
    geo.setAttribute('uv', new THREE.Float32BufferAttribute(this.uvs, 2));
    geo.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(this.skinIndices, 4));
    geo.setAttribute('skinWeight', new THREE.Float32BufferAttribute(this.skinWeights, 4));
    const vertCount = this.positions.length / 3;
    geo.setIndex(
      vertCount <= 65535
        ? new THREE.Uint16BufferAttribute(this.indices, 1)
        : new THREE.Uint32BufferAttribute(this.indices, 1)
    );
    geo.computeVertexNormals();
    return geo;
  }
}

// ============================================================================
// 1. HeroBodySkin: Sculpted Traps/Neck -> Broad Deltoids -> Defined Arms/Palms/10 Fingers -> Sculpted Legs
// ============================================================================
function buildHeroBodySkinGeometry(bi) {
  const b = new SkinnedGeoBuilder();

  // --- 1A. Continuous Upper Chest / Broad Athletic Trapezius / Muscular Neck Under-Shell (y = 1.38 .. 1.755) ---
  // Tucked cleanly inside jersey upper torso, rising with fuller trapezius slope up to y ~1.645m into muscular NBA neck
  const neckTorsoSpec = [
    // [y, rx, rz, zOff]
    [1.380, 0.162, 0.106, 0.002],
    [1.460, 0.172, 0.110, 0.004],
    [1.535, 0.162, 0.102, 0.003],
    [1.585, 0.138, 0.090, 0.002], // broad upper trapezius shelf
    [1.628, 0.100, 0.078, 0.002], // fuller trapezius slope into neck base
    [1.658, 0.071, 0.068, 0.003], // thick athletic neck base (sternocleidomastoid)
    [1.705, 0.067, 0.066, 0.004], // muscular mid-upper neck (Head bone y = 1.715)
    [1.755, 0.065, 0.065, 0.005], // tucked cleanly inside chin/jaw base
  ];
  const neckFrames = neckTorsoSpec.map(([y, rx, rz, zOff], idx) => ({
    pos: [0, y, zOff],
    rx,
    rz,
    right: [1, 0, 0],
    fwd: [0, 0, 1],
    v: idx / (neckTorsoSpec.length - 1),
    weights: (x, py) => {
      if (py >= 1.615) {
        const wHead = cosineBlend(1.685, 1.755, py) * 0.55;
        const wNeck = cosineBlend(1.595, 1.655, py) * (1 - wHead);
        const wChest = Math.max(0, 1 - wNeck - wHead);
        return [
          [bi.Chest, wChest],
          [bi.Neck, wNeck],
          [bi.Head, wHead],
        ];
      }
      const lat = smoothstep(0.04, 0.15, Math.abs(x)) * smoothstep(1.48, 1.59, py);
      const clavIdx = x < 0 ? bi.L_Clavicle : bi.R_Clavicle;
      return [
        [bi.Chest, 1 - lat * 0.55],
        [clavIdx, lat * 0.55],
      ];
    },
  }));
  b.addTubeFrames(neckFrames, 16, { capStart: true, capEnd: true, flipWinding: false });

  // --- 1B. Continuous Seamless Arms + Sculpted Deltoid/Bicep/Tricep/Forearm + Palms + 10 Articulated Fingers ---
  function addContinuousArm(prefix, sideSign) {
    const m = -sideSign; // medial direction (+1 on Left, -1 on Right)
    const sx = sideSign * SHOULDER_WORLD_X; // ±0.192
    const iChest = bi.Chest;
    const iClav = bi[`${prefix}_Clavicle`];
    const iShld = bi[`${prefix}_Shoulder`];
    const iElb = bi[`${prefix}_Elbow`];
    const iFore = bi[`${prefix}_Forearm`];
    const iWrist = bi[`${prefix}_Wrist`];

    // Curve continuously from inside clavicle/upper chest out over rounded athletic deltoid cap
    // (Shoulder at (±0.192, 1.555)) down through sculpted bicep/tricep -> Elbow (1.243) -> Forearm (1.108) -> Wrist (0.973) -> Palm (0.896)
    const armStations = [
      // Clavicle-to-deltoid bridge (smooth curved centerline turning from lateral to vertical -Y)
      { p: [sideSign * 0.108, 1.568, -0.003], t: [sideSign * 0.97, -0.22, 0], rx: 0.068, rz: 0.072, s: 0.00, zone: 'delt' },
      { p: [sideSign * 0.152, 1.566, -0.002], t: [sideSign * 0.86, -0.51, 0], rx: 0.068, rz: 0.070, s: 0.05, zone: 'delt' },
      { p: [sideSign * 0.184, 1.554, -0.001], t: [sideSign * 0.56, -0.83, 0], rx: 0.065, rz: 0.067, s: 0.10, zone: 'delt' },
      { p: [sideSign * 0.195, 1.525, 0.000], t: [sideSign * 0.14, -0.99, 0], rx: 0.061, rz: 0.063, s: 0.14, zone: 'delt' },
      { p: [sx, 1.482, 0.001], t: [0, -1, 0], rx: 0.056, rz: 0.059, s: 0.19, zone: 'delt' },
      // Defined bicep (+Z) & tricep horseshoe (-Z) upper arm
      { p: [sx, 1.418, 0.002], t: [0, -1, 0], rx: 0.053, rz: 0.059, s: 0.27, zone: 'bicep' },
      { p: [sx, 1.345, 0.001], t: [0, -1, 0], rx: 0.049, rz: 0.054, s: 0.35, zone: 'bicep' },
      { p: [sx, 1.284, 0.000], t: [0, -1, 0], rx: 0.044, rz: 0.047, s: 0.43, zone: 'upper' },
      // 3 closely spaced elbow rings for clean deep flexion (-2.4 rad) around Elbow y = 1.243
      { p: [sx, 1.262, -0.002], t: [0, -1, 0], rx: 0.042, rz: 0.044, s: 0.46, zone: 'elbow' },
      { p: [sx, 1.243, -0.003], t: [0, -1, 0], rx: 0.041, rz: 0.043, s: 0.49, zone: 'elbow' },
      { p: [sx, 1.220, -0.001], t: [0, -1, 0], rx: 0.044, rz: 0.045, s: 0.52, zone: 'elbow' },
      // Muscular brachioradialis upper forearm tapering cleanly to slim athletic wrist (Forearm mid y = 1.108)
      { p: [sx, 1.175, 0.001], t: [0, -1, 0], rx: 0.047, rz: 0.048, s: 0.58, zone: 'forearm' },
      { p: [sx, 1.112, 0.001], t: [0, -1, 0], rx: 0.041, rz: 0.041, s: 0.66, zone: 'forearm' },
      { p: [sx, 1.045, 0.000], t: [0, -1, 0], rx: 0.034, rz: 0.031, s: 0.74, zone: 'forearm' },
      { p: [sx, 0.996, 0.000], t: [0, -1, 0], rx: 0.030, rz: 0.024, s: 0.80, zone: 'wrist' },
      // Slim athletic wrist joint (y = 0.973)
      { p: [sx, WRIST_WORLD_Y, 0.000], t: [0, -1, 0], rx: 0.030, rz: 0.021, s: 0.84, zone: 'wrist' },
      // Elongated sculpted NBA palm (widens cleanly across metacarpals, flat palmar surface at -Z)
      { p: [sx + m * 0.003, WRIST_WORLD_Y - 0.022, -0.002], t: [0, -1, 0], rx: 0.038, rz: 0.019, s: 0.89, zone: 'palm' },
      { p: [sx + m * 0.002, WRIST_WORLD_Y - 0.048, -0.002], t: [0, -1, 0], rx: 0.041, rz: 0.017, s: 0.94, zone: 'palm' },
      { p: [sx, WRIST_WORLD_Y - 0.072, -0.002], t: [0, -1, 0], rx: 0.039, rz: 0.013, s: 0.98, zone: 'palm' },
      { p: [sx, WRIST_WORLD_Y - 0.079, -0.002], t: [0, -1, 0], rx: 0.034, rz: 0.010, s: 1.00, zone: 'palm' },
    ];

    const radialSegs = 14;
    const rings = [];
    const fwdVec = new THREE.Vector3(0, 0, 1);

    for (let i = 0; i < armStations.length; i++) {
      const st = armStations[i];
      const tang = new THREE.Vector3(st.t[0], st.t[1], st.t[2]).normalize();
      const upDir = tang.clone().negate();
      const right = new THREE.Vector3().crossVectors(upDir, fwdVec);
      if (right.lengthSq() < 1e-6) right.set(1, 0, 0);
      else right.normalize();
      const fwd = new THREE.Vector3().crossVectors(right, upDir).normalize();

      const ring = [];
      for (let c = 0; c <= radialSegs; c++) {
        const u = c / radialSegs;
        const theta = u * Math.PI * 2;
        const cosT = -Math.cos(theta); // -1..-X .. +1..+X
        const sinT = Math.sin(theta);  // +1..+Z front .. -1..-Z back
        let lx = cosT * st.rx;
        let lz = sinT * st.rz;

        // Athletic muscle relief sculpting (deltoid lateral cap, bicep/tricep contour, forearm brachioradialis)
        if (st.zone === 'delt' && cosT * sideSign > 0) {
          // Rounded lateral deltoid cap fullness
          const cap = Math.pow(cosT * sideSign, 1.4);
          lx += sideSign * 0.005 * cap;
        } else if (st.zone === 'bicep') {
          // Anterior bicep peak (+Z) & posterior tricep horseshoe ridge (-Z)
          if (sinT > 0) lz += 0.0055 * Math.pow(sinT, 1.8);
          else lz -= 0.0045 * Math.pow(-sinT, 1.5);
        } else if (st.zone === 'forearm' && st.s < 0.68) {
          // Brachioradialis outer-anterior fullness
          if (cosT * sideSign > 0) lx += sideSign * 0.003 * (cosT * sideSign);
        }

        // Subtle athletic palm cupping & thenar pad
        if (st.zone === 'palm') {
          if (lz < 0) lz *= 0.84;
          if (st.s <= 0.94 && lx * m > 0) {
            lx += m * 0.005 * smoothstep(0.87, 0.91, st.s);
            lz -= 0.0035 * smoothstep(0.87, 0.91, st.s);
          }
        }

        const x = st.p[0] + right.x * lx + fwd.x * lz;
        const y = st.p[1] + right.y * lx + fwd.y * lz;
        const z = st.p[2] + right.z * lx + fwd.z * lz;

        // Smooth multi-bone skin weights along the arm
        let weights;
        if (st.s <= 0.16) {
          const tShld = cosineBlend(0.03, 0.16, st.s);
          const tChest = (1 - cosineBlend(0.0, 0.10, st.s)) * 0.52;
          const tClav = Math.max(0, 1 - tShld - tChest);
          weights = [
            [iChest, tChest],
            [iClav, tClav],
            [iShld, tShld],
          ];
        } else if (st.s <= 0.42) {
          weights = [[iShld, 1]];
        } else if (st.s <= 0.54) {
          const tElb = cosineBlend(0.43, 0.53, st.s);
          weights = [
            [iShld, 1 - tElb],
            [iElb, tElb],
          ];
        } else if (st.s <= 0.79) {
          const tTwist = smoothstep(0.54, 0.79, st.s);
          weights = [
            [iElb, 1 - tTwist],
            [iFore, tTwist],
          ];
        } else if (st.s <= 0.87) {
          const tWrist = cosineBlend(0.79, 0.86, st.s);
          weights = [
            [iFore, 1 - tWrist],
            [iWrist, tWrist],
          ];
        } else {
          weights = [[iWrist, 1]];
        }

        ring.push({ x, y, z, u, v: st.s, weights });
      }
      rings.push(ring);
    }

    const first = armStations[0];
    const last = armStations[armStations.length - 1];
    b.addLoft(rings, {
      flipWinding: true,
      capStart: {
        x: first.p[0],
        y: first.p[1],
        z: first.p[2],
        u: 0.5,
        v: 0,
        weights: [
          [iChest, 0.52],
          [iClav, 0.48],
        ],
      },
      capEnd: {
        x: last.p[0],
        y: last.p[1],
        z: last.p[2],
        u: 0.5,
        v: 1,
        weights: [[iWrist, 1]],
      },
    });

    // --- 5 Articulated 2-Phalanx Fingers on this hand ---
    const wristX = sx;
    const wristY = WRIST_WORLD_Y;
    const wristZ = 0.0;

    function addFinger(name, p0Local, p1Local, p2Local, rBase, rMid, rTip) {
      const iF1 = bi[`${prefix}_${name}1`];
      const iF2 = bi[`${prefix}_${name}2`];

      const p0 = new THREE.Vector3(wristX + p0Local[0], wristY + p0Local[1], wristZ + p0Local[2]);
      const p1 = new THREE.Vector3(wristX + p1Local[0], wristY + p1Local[1], wristZ + p1Local[2]);
      const p2 = new THREE.Vector3(wristX + p2Local[0], wristY + p2Local[1], wristZ + p2Local[2]);

      const dir01 = p1.clone().sub(p0).normalize();
      const dir12 = p2.clone().sub(p1).normalize();
      const rootBack = p0.clone().addScaledVector(dir01, -0.007);

      const stations = [
        { pos: rootBack, dir: dir01, r: rBase * 1.12, w: [[iWrist, 0.45], [iF1, 0.55]], v: 0.0 },
        { pos: p0.clone(), dir: dir01, r: rBase, w: [[iWrist, 0.20], [iF1, 0.80]], v: 0.14 },
        { pos: p0.clone().lerp(p1, 0.48), dir: dir01, r: (rBase + rMid) * 0.5, w: [[iF1, 1.0]], v: 0.34 },
        { pos: p0.clone().lerp(p1, 0.84), dir: dir01, r: rMid * 1.03, w: [[iF1, 0.78], [iF2, 0.22]], v: 0.48 },
        { pos: p1.clone(), dir: dir01.clone().add(dir12).normalize(), r: rMid, w: [[iF1, 0.50], [iF2, 0.50]], v: 0.56 },
        { pos: p1.clone().lerp(p2, 0.18), dir: dir12, r: rMid * 0.96, w: [[iF1, 0.20], [iF2, 0.80]], v: 0.65 },
        { pos: p1.clone().lerp(p2, 0.74), dir: dir12, r: rTip * 1.04, w: [[iF2, 1.0]], v: 0.86 },
        { pos: p1.clone().lerp(p2, 0.94), dir: dir12, r: rTip * 0.66, w: [[iF2, 1.0]], v: 0.96 },
      ];

      const fSegs = 8;
      const fRings = [];
      const refZ = new THREE.Vector3(0, 0, 1);

      for (const st of stations) {
        const upDir = st.dir.clone().negate();
        const right = new THREE.Vector3().crossVectors(upDir, refZ);
        if (right.lengthSq() < 1e-6) right.set(1, 0, 0);
        else right.normalize();
        const fwd = new THREE.Vector3().crossVectors(right, upDir).normalize();

        const ring = [];
        for (let c = 0; c <= fSegs; c++) {
          const u = c / fSegs;
          const theta = u * Math.PI * 2;
          const lx = -Math.cos(theta) * st.r;
          const lz = Math.sin(theta) * st.r * 0.90;
          ring.push({
            x: st.pos.x + right.x * lx + fwd.x * lz,
            y: st.pos.y + right.y * lx + fwd.y * lz,
            z: st.pos.z + right.z * lx + fwd.z * lz,
            u,
            v: st.v,
            weights: st.w,
          });
        }
        fRings.push(ring);
      }

      const tipEnd = p2.clone().addScaledVector(dir12, rTip * 0.25);
      b.addLoft(fRings, {
        flipWinding: true,
        capStart: { x: rootBack.x, y: rootBack.y, z: rootBack.z, u: 0.5, v: 0, weights: [[iWrist, 0.5], [iF1, 0.5]] },
        capEnd: { x: tipEnd.x, y: tipEnd.y, z: tipEnd.z, u: 0.5, v: 1, weights: [[iF2, 1]] },
      });
    }

    // Exact bone-aligned elongated NBA fingers relative to Wrist (y = 0.973)
    addFinger('Thumb', [m * 0.032, -0.027, -0.010], [m * 0.049, -0.054, -0.019], [m * 0.062, -0.079, -0.027], 0.0105, 0.0092, 0.0078);
    addFinger('Index', [m * 0.026, -0.075, -0.002], [m * 0.029, -0.111, -0.002], [m * 0.031, -0.141, -0.002], 0.0078, 0.0069, 0.0058);
    addFinger('Middle', [m * 0.007, -0.079, -0.002], [m * 0.007, -0.120, -0.002], [m * 0.007, -0.152, -0.002], 0.0081, 0.0071, 0.0060);
    addFinger('Ring', [-m * 0.011, -0.077, -0.002], [-m * 0.013, -0.115, -0.002], [-m * 0.015, -0.145, -0.002], 0.0076, 0.0067, 0.0056);
    addFinger('Pinky', [-m * 0.028, -0.071, -0.002], [-m * 0.031, -0.101, -0.002], [-m * 0.034, -0.125, -0.002], 0.0068, 0.0059, 0.0050);
  }

  addContinuousArm('L', -1);
  addContinuousArm('R', 1);

  // --- 1C. Continuous Lean Sculpted Legs (Quad Sweep -> Knee -> Gastroc Calf Peak -> Crisp Achilles) ---
  function addContinuousLeg(prefix, sideSign) {
    const cx = sideSign * HIP_X;
    const iHip = bi[`${prefix}_Hip`];
    const iKnee = bi[`${prefix}_Knee`];
    const iAnkle = bi[`${prefix}_Ankle`];

    // Ordered BOTTOM-to-TOP (+Y) so flipWinding = false gives OUTWARD normals!
    // Terminates cleanly capped 11.5cm inside HeroShorts (y = 0.735 vs shorts hem y = 0.620),
    // leaving ZERO vertices in the hip-flexion crease (y ∈ (0.75, 0.99)) -> 0 deep-squat clipping!
    const legSpec = [
      // [y, rx, rz, zOff, zone]
      [0.055, 0.034, 0.039, -0.005, 'ankle'],    // tucked inside sneaker collar
      [0.095, 0.036, 0.041, -0.005, 'ankle'],    // ankle malleoli (Ankle bone y = 0.095)
      [0.155, 0.033, 0.039, -0.006, 'achilles'], // crisp narrow Achilles tendon (inside crew sock)
      [0.220, 0.039, 0.045, -0.007, 'lower'],    // top of ribbed NBA crew sock / soleus
      [0.300, 0.053, 0.060, -0.011, 'calf'],     // lower gastrocnemius expansion
      [0.365, 0.060, 0.066, -0.013, 'calf'],     // prominent gastrocnemius calf peak (-Z bulge!)
      [0.425, 0.055, 0.060, -0.008, 'calf'],     // upper calf taper
      [0.480, 0.049, 0.054, 0.000, 'belowKnee'], // clean narrow taper below knee
      [0.515, 0.052, 0.058, 0.006, 'knee'],      // lower patella
      [0.535, 0.054, 0.061, 0.008, 'knee'],      // defined knee / patella center (Knee bone y = 0.535)
      [0.568, 0.059, 0.065, 0.006, 'quad'],      // vastus medialis teardrop
      [0.618, 0.068, 0.074, 0.005, 'quad'],      // lean sculpted quad sweep emerging below shorts hem (0.620)
      [0.675, 0.071, 0.076, 0.003, 'quad'],      // mid quad tucked cleanly inside shorts (+29mm clearance)
      [0.735, 0.066, 0.070, 0.001, 'quad'],      // capped cleanly 11.5cm inside shorts leg sleeve
    ];

    const legFrames = legSpec.map(([y, rx, rz, zOff, zone], idx) => ({
      pos: [cx, y, zOff],
      rx,
      rz,
      right: [1, 0, 0],
      fwd: [0, 0, 1],
      v: idx / (legSpec.length - 1),
      shapeFn: (theta, lx, lz) => {
        const cosT = -Math.cos(theta);
        const sinT = Math.sin(theta);
        let nx = lx;
        let nz = lz;
        if (zone === 'achilles') {
          // Sharp narrow posterior Achilles tendon profile & clean anterior shin crest
          if (sinT < -0.2) {
            nx *= 0.78;
            nz -= 0.003 * (-sinT);
          }
        } else if (zone === 'calf') {
          // Sculpted gastrocnemius twin-head bulge posteriorly + clean anterior tibia shin ridge
          if (sinT < 0) nz -= 0.0045 * Math.pow(-sinT, 1.4);
          if (sinT > 0.5) nx *= 0.90;
        } else if (zone === 'knee') {
          // Subtle sculpted patella cap on front (+Z) & popliteal hollow behind (-Z)
          if (sinT > 0.4) nz += 0.003 * Math.pow(sinT, 2);
          if (sinT < -0.4) nz += 0.0025 * Math.pow(-sinT, 2);
        } else if (zone === 'quad') {
          // Lean anterior quad sweep (+Z), outer vastus lateralis sweep, subtle hamstring curve (-Z)
          if (sinT > 0) nz += 0.004 * Math.pow(sinT, 1.6);
          if (cosT * sideSign > 0) nx += sideSign * 0.003 * Math.pow(cosT * sideSign, 1.5);
        }
        return [nx, nz];
      },
      weights: () => {
        if (y <= 0.145) {
          const tKnee = cosineBlend(0.075, 0.145, y);
          return [
            [iAnkle, 1 - tKnee],
            [iKnee, tKnee],
          ];
        }
        if (y <= 0.475) return [[iKnee, 1]];
        if (y <= 0.595) {
          const tHip = cosineBlend(0.475, 0.595, y);
          return [
            [iKnee, 1 - tHip],
            [iHip, tHip],
          ];
        }
        return [[iHip, 1]];
      },
    }));

    b.addTubeFrames(legFrames, 14, { capStart: true, capEnd: true, flipWinding: false });
  }

  addContinuousLeg('L', -1);
  addContinuousLeg('R', 1);

  return b.toBufferGeometry();
}

// ============================================================================
// 2. HeroJersey: Broad V-Taper Athletic Sleeveless NBA Tank (Non-Mirrored Cylindrical UV)
// ============================================================================
function buildHeroJerseyGeometry(bi) {
  const b = new SkinnedGeoBuilder();
  const radialSegs = 28;

  // Ordered bottom (tucked waist hem y=1.035) -> top (shoulder straps/collar y=1.605)
  // Authentic NBA athletic V-taper: slim waist (rx=0.144) flaring cleanly through lats to broad chest (rx=0.192)!
  const ringsSpec = [
    // [y, rx, rz, zOff, pecLift, latCurve]
    [1.035, 0.148, 0.104, 0.000, 0.000, 0.000],
    [1.080, 0.144, 0.101, 0.001, 0.000, 0.000],
    [1.140, 0.145, 0.102, 0.002, 0.000, 0.001],
    [1.205, 0.152, 0.107, 0.004, 0.002, 0.002],
    [1.275, 0.165, 0.115, 0.005, 0.004, 0.004],
    [1.345, 0.180, 0.123, 0.007, 0.008, 0.006],
    [1.410, 0.191, 0.129, 0.009, 0.012, 0.007], // peak V-taper lats + upper chest
    [1.470, 0.190, 0.130, 0.009, 0.013, 0.007],
    [1.515, 0.178, 0.122, 0.007, 0.009, 0.005], // armhole sweep clearing deltoids
    [1.552, 0.160, 0.111, 0.005, 0.004, 0.003],
    [1.580, 0.138, 0.098, 0.003, 0.001, 0.001],
    [1.602, 0.102, 0.082, 0.002, 0.000, 0.000], // athletic collar rim
  ];

  const minY = ringsSpec[0][0];
  const maxY = ringsSpec[ringsSpec.length - 1][0];
  const rings = [];

  for (let r = 0; r < ringsSpec.length; r++) {
    const [baseY, rx, rz, zOff, pecLift, latCurve] = ringsSpec[r];
    const v = clamp01((baseY - minY) / (maxY - minY));
    const ring = [];

    for (let c = 0; c <= radialSegs; c++) {
      // Exact UV layout matching createJerseyTorsoTexture:
      // u = 0.0 (-X left rib), u = 0.25 (+Z front chest), u = 0.50 (+X right rib), u = 0.75 (-Z back)
      const u = c / radialSegs;
      const theta = u * Math.PI * 2;
      const cosT = -Math.cos(theta);
      const sinT = Math.sin(theta);

      const frontFactor = Math.max(0, sinT);
      const backFactor = Math.max(0, -sinT);
      const sideFactor = Math.abs(cosT);
      const pec = pecLift * Math.pow(frontFactor, 1.5) * (0.65 + 0.35 * Math.cos(cosT * Math.PI));
      const scap = latCurve * Math.pow(backFactor, 1.35) * (0.75 + 0.25 * Math.abs(cosT));

      // Subtle scoop neckline at top front & athletic armhole dip at sides
      let y = baseY;
      if (r >= ringsSpec.length - 3) {
        const topFactor = (r - (ringsSpec.length - 4)) / 3;
        y -= 0.028 * topFactor * Math.pow(frontFactor, 2.2);
        y -= 0.015 * topFactor * Math.pow(sideFactor, 2.0);
      }

      const x = cosT * rx;
      const z = zOff + sinT * (rz + pec + scap);

      // Smooth skin weights across Pelvis / Spine / Chest / L_Clavicle / R_Clavicle
      let weights;
      if (baseY <= 1.15) {
        const tSpine = cosineBlend(1.03, 1.15, baseY);
        weights = [
          [bi.Pelvis, 1 - tSpine],
          [bi.Spine, tSpine],
        ];
      } else if (baseY <= 1.36) {
        const tChest = cosineBlend(1.15, 1.36, baseY);
        weights = [
          [bi.Spine, 1 - tChest],
          [bi.Chest, tChest],
        ];
      } else {
        const clavBlend = smoothstep(1.46, 1.60, baseY) * smoothstep(0.04, 0.15, Math.abs(x)) * 0.40;
        if (clavBlend > 0.01) {
          const clavIdx = x < 0 ? bi.L_Clavicle : bi.R_Clavicle;
          weights = [
            [bi.Chest, 1 - clavBlend],
            [clavIdx, clavBlend],
          ];
        } else {
          weights = [[bi.Chest, 1]];
        }
      }

      ring.push({ x, y, z, u, v, weights });
    }
    rings.push(ring);
  }

  // Turned-in bottom hem & top collar lip (prevents hollow edge visibility)
  const botOuter = rings[0];
  const botInner = botOuter.map((pt) => ({
    x: pt.x * 0.92,
    y: pt.y + 0.010,
    z: pt.z * 0.92,
    u: pt.u,
    v: 0.01,
    weights: pt.weights,
  }));
  const topOuter = rings[rings.length - 1];
  const topInner = topOuter.map((pt) => ({
    x: pt.x * 0.84,
    y: pt.y - 0.010,
    z: pt.z * 0.84,
    u: pt.u,
    v: 0.98,
    weights: pt.weights,
  }));

  b.addLoft([botInner, ...rings, topInner], { flipWinding: false });

  return b.toBufferGeometry();
}

// ============================================================================
// 3. HeroShorts: Authentic Loose Flared NBA Basketball Shorts (Waist 1.080 -> Hem 0.620)
//    UV layout: v ∈ [0.88, 1.00] waistband, v ∈ [0.00, 0.14] hem trim,
//               u ≈ 0.0 / 0.5 / 1.0 continuous outer athletic side stripes!
// ============================================================================
function buildHeroShortsGeometry(bi) {
  const b = new SkinnedGeoBuilder();

  // --- 3A. Waistband & Pelvis Hip Skirt (y = 0.865 -> 1.080) ---
  const hipSegs = 24;
  const hipSpec = [
    // [y, rx, rz, crotchPinch, v]
    [0.865, 0.194, 0.136, 0.16, 0.54],
    [0.905, 0.195, 0.139, 0.09, 0.62],
    [0.945, 0.190, 0.136, 0.03, 0.71],
    [0.985, 0.178, 0.128, 0.01, 0.80],
    [1.028, 0.164, 0.118, 0.00, 0.88],
    [1.055, 0.157, 0.112, 0.00, 0.94],
    [1.080, 0.153, 0.108, 0.00, 1.00], // elastic waistband top
  ];

  const hipRings = hipSpec.map(([y, rx, rz, pinch, v]) => {
    const ring = [];
    for (let c = 0; c <= hipSegs; c++) {
      const u = c / hipSegs;
      const theta = u * Math.PI * 2;
      const cosT = -Math.cos(theta);
      const sinT = Math.sin(theta);

      const centerProximity = Math.exp(-Math.pow(cosT / 0.24, 2));
      const zScale = 1 - pinch * centerProximity;

      const x = cosT * rx;
      const z = sinT * rz * zScale;

      let weights;
      if (y >= 1.02) {
        const tSpine = smoothstep(1.02, 1.08, y) * 0.16;
        weights = [
          [bi.Pelvis, 1 - tSpine],
          [bi.Spine, tSpine],
        ];
      } else {
        const hipTarget = 1 - computeHipPelvisWeight(y);
        const hipLat = smoothstep(0.02, 0.08, Math.abs(x));
        const hipVertFade = 1 - smoothstep(0.95, 1.02, y);
        const tHip = hipTarget * hipLat * hipVertFade;
        const hipIdx = x < 0 ? bi.L_Hip : bi.R_Hip;
        weights = [
          [bi.Pelvis, 1 - tHip],
          [hipIdx, tHip],
        ];
      }
      ring.push({ x, y, z, u, v, weights });
    }
    return ring;
  });

  b.addLoft(hipRings, {
    flipWinding: false,
    capStart: { x: 0, y: 0.850, z: 0, u: 0.25, v: 0.52, weights: [[bi.Pelvis, 1]] },
    capEnd: { x: 0, y: 1.080, z: 0, u: 0.25, v: 1.0, weights: [[bi.Pelvis, 0.85], [bi.Spine, 0.15]] },
  });

  // --- 3B. Left & Right Authentic Flared Loose NBA Short Legs (y = 0.620 -> 0.985) ---
  // Extends cleanly to just above the knee (y=0.620 vs knee y=0.535) with generous loose athletic drape (+26..30mm over thigh!)
  function addShortLeg(prefix, sideSign) {
    const cx = sideSign * HIP_X;
    const iHip = bi[`${prefix}_Hip`];
    const segs = 16;
    const legSpec = [
      // [y, rx, rz, isInnerLip, v]
      [0.642, 0.080, 0.084, true, 0.04],  // inner hem return cuff (zero hollow bottom!)
      [0.620, 0.097, 0.103, false, 0.06], // flared loose athletic NBA thigh opening
      [0.665, 0.099, 0.105, false, 0.16],
      [0.725, 0.101, 0.107, false, 0.28],
      [0.790, 0.102, 0.108, false, 0.40],
      [0.860, 0.102, 0.108, false, 0.51],
      [0.925, 0.100, 0.106, false, 0.60],
      [0.985, 0.096, 0.102, false, 0.68],
    ];

    const rings = legSpec.map(([baseY, rx, rz, isInnerLip, v], rIdx) => {
      const ring = [];
      for (let c = 0; c <= segs; c++) {
        const u = c / segs;
        const theta = u * Math.PI * 2;
        const cosT = -Math.cos(theta);
        const sinT = Math.sin(theta);

        // Authentic NBA shorts outer side hem slit (upward notch on outer side)
        const isOuter = cosT * sideSign > 0.65;
        const slitLift =
          !isInnerLip && rIdx === 1 && isOuter
            ? 0.020 * Math.pow((cosT * sideSign - 0.65) / 0.35, 1.5)
            : 0;

        // Clean medial shaping on inner thigh side so L/R sleeves never cross x=0 while preserving +14mm thigh clearance
        let xOff = cosT * rx;
        if (cosT * sideSign < 0) {
          const medialFactor = smoothstep(0.62, 0.96, baseY);
          xOff *= 0.86 - 0.06 * medialFactor;
        }

        const x = cx + xOff;
        const y = baseY + slitLift;
        const z = sinT * rz;

        // Below y=0.76m: 100% L/R_Hip (exact lockstep with concealed thigh y<=0.735 -> 0 clipping!)
        const tPelv = baseY <= 0.76 ? 0 : computeHipPelvisWeight(baseY);
        const weights =
          tPelv <= 0.005
            ? [[iHip, 1]]
            : [
                [iHip, 1 - tPelv],
                [bi.Pelvis, tPelv],
              ];
        ring.push({ x, y, z, u, v, weights });
      }
      return ring;
    });

    b.addLoft(rings, { flipWinding: false });
  }

  addShortLeg('L', -1);
  addShortLeg('R', 1);

  return b.toBufferGeometry();
}

// ============================================================================
// 4. HeroHead: Anatomical 8.1-Head (0.088 x 0.122 x 0.102, center y=1.847) + Sculpted Face/Ears/Eyes
// ============================================================================
function buildHeroHeadGeometry(bi) {
  const b = new SkinnedGeoBuilder();
  const iHead = bi.Head;
  const iNeck = bi.Neck;

  const headCenterY = HEAD_CENTER_Y; // 1.847 (chin 1.725, crown 1.969)
  const latSegs = 18;
  const lonSegs = 24;
  const rings = [];

  for (let r = 0; r <= latSegs; r++) {
    const v = r / latSegs;
    const elev = (v - 0.5) * Math.PI;
    const sinE = Math.sin(elev);
    const cosE = Math.cos(elev);
    const ring = [];

    for (let c = 0; c <= lonSegs; c++) {
      // Exact cylindrical UV matching getHeroFaceTexture: u=0.25 at front nose (+Z), v=0 chin, v=1 crown
      const u = c / lonSegs;
      const theta = u * Math.PI * 2;
      const cosT = -Math.cos(theta);
      const sinT = Math.sin(theta);

      let rx = HEAD_RX;
      let ry = HEAD_RY;
      let rz = HEAD_RZ;

      // Athletic square jaw tapering cleanly toward chin
      if (sinE < -0.05) {
        const jawT = smoothstep(-0.05, -0.95, sinE);
        rx *= 1 - 0.32 * jawT;
        rz *= 1 - 0.13 * jawT;
      }
      // Subtle natural occiput curve at rear cranium
      if (sinT < 0 && sinE > -0.2) {
        rz *= 1 + 0.05 * (-sinT) * Math.max(0, cosE);
      }

      let x = cosT * cosE * rx;
      let y = headCenterY + sinE * ry;
      let z = sinT * cosE * rz;

      // Crisp anatomical facial sculpting on the front (+Z) scaled for real 24.4cm head height
      if (sinT > 0.25) {
        const azFromFront = Math.atan2(cosT, sinT);
        // 1. Brow ridge (v ≈ 0.56..0.64)
        const brow = Math.exp(-Math.pow((v - 0.60) / 0.055, 2)) * Math.exp(-Math.pow(azFromFront / 0.52, 2));
        z += 0.0075 * brow;

        // 2. Eye sockets (concave orbit recess at v ≈ 0.52, az ≈ ±0.29)
        const eyeL = Math.exp(-Math.pow((v - 0.52) / 0.045, 2)) * Math.exp(-Math.pow((azFromFront + 0.29) / 0.13, 2));
        const eyeR = Math.exp(-Math.pow((v - 0.52) / 0.045, 2)) * Math.exp(-Math.pow((azFromFront - 0.29) / 0.13, 2));
        z -= 0.0080 * (eyeL + eyeR);

        // 3. Sculpted nose bridge & tip
        const noseBridge =
          Math.exp(-Math.pow((v - 0.48) / 0.085, 2)) * Math.exp(-Math.pow(azFromFront / 0.11, 2));
        const noseTip =
          Math.exp(-Math.pow((v - 0.415) / 0.038, 2)) * Math.exp(-Math.pow(azFromFront / 0.125, 2));
        z += 0.0110 * noseBridge + 0.0120 * noseTip;

        // 4. Cheekbones (zygomatic arch)
        const cheekL = Math.exp(-Math.pow((v - 0.42) / 0.07, 2)) * Math.exp(-Math.pow((azFromFront + 0.48) / 0.22, 2));
        const cheekR = Math.exp(-Math.pow((v - 0.42) / 0.07, 2)) * Math.exp(-Math.pow((azFromFront - 0.48) / 0.22, 2));
        z += 0.0055 * (cheekL + cheekR);
        x += (cheekR - cheekL) * 0.004;

        // 5. Upper & lower lip ridge
        const lips = Math.exp(-Math.pow((v - 0.30) / 0.032, 2)) * Math.exp(-Math.pow(azFromFront / 0.22, 2));
        z += 0.0065 * lips;

        // 6. Sculpted athletic chin prominence
        const chin = Math.exp(-Math.pow((v - 0.15) / 0.06, 2)) * Math.exp(-Math.pow(azFromFront / 0.24, 2));
        z += 0.0085 * chin;
      }

      // Smooth Head / subtle Neck transition only at very bottom nape/under-chin
      const neckW = y < 1.748 ? smoothstep(1.748, 1.725, y) * 0.18 : 0;
      const weights = neckW > 0.005 ? [[iHead, 1 - neckW], [iNeck, neckW]] : [[iHead, 1]];

      ring.push({ x, y, z, u, v, weights });
    }
    rings.push(ring);
  }

  const bodyRings = rings.slice(1, rings.length - 1);
  b.addLoft(bodyRings, {
    flipWinding: false,
    capStart: { x: 0, y: headCenterY - HEAD_RY, z: 0.008, u: 0.25, v: 0, weights: [[iHead, 0.85], [iNeck, 0.15]] },
    capEnd: { x: 0, y: headCenterY + HEAD_RY, z: 0, u: 0.25, v: 1, weights: [[iHead, 1]] },
  });

  // Sculpted Left & Right Ears (mapped strictly to lateral ear skin band u ≈ 0.025 / 0.475)
  for (const sideSign of [-1, 1]) {
    const earU = sideSign < 0 ? 0.025 : 0.475;
    const earSpecs = [
      { pos: [sideSign * 0.084, headCenterY - 0.007, -0.007], rx: 0.008, rz: 0.015, v: 0.46 },
      { pos: [sideSign * 0.094, headCenterY - 0.005, -0.011], rx: 0.017, rz: 0.013, v: 0.50 },
      { pos: [sideSign * 0.100, headCenterY - 0.005, -0.015], rx: 0.013, rz: 0.009, v: 0.54 },
    ];
    const earSegs = 8;
    const earRings = earSpecs.map((fr) => {
      const ring = [];
      for (let c = 0; c <= earSegs; c++) {
        const th = (c / earSegs) * Math.PI * 2;
        const ly = -Math.cos(th) * fr.rx;
        const lz = Math.sin(th) * fr.rz;
        ring.push({
          x: fr.pos[0],
          y: fr.pos[1] + ly,
          z: fr.pos[2] + lz,
          u: earU + Math.sin(th) * 0.012,
          v: fr.v - Math.cos(th) * 0.025,
          weights: [[iHead, 1]],
        });
      }
      return ring;
    });
    const lastEar = earSpecs[earSpecs.length - 1];
    b.addLoft(earRings, {
      flipWinding: sideSign > 0,
      capStart: null,
      capEnd: {
        x: lastEar.pos[0],
        y: lastEar.pos[1],
        z: lastEar.pos[2],
        u: earU,
        v: 0.50,
        weights: [[iHead, 1]],
      },
    });
  }

  // Sculpted eyeball domes recessed inside eye sockets with exact front-face UV projection
  // Center (±0.0232, 1.8543, 0.090) projects dead-center onto getHeroFaceTexture eyes (u = 0.25 ± 0.0462, v = 0.519)!
  const projectHeadUv = (vx, vy, vz) => {
    const u = 0.25 + Math.atan2(vx / HEAD_RX, Math.max(0.01, vz / HEAD_RZ)) / (Math.PI * 2);
    const v = 0.5 + Math.asin(Math.max(-1, Math.min(1, (vy - headCenterY) / HEAD_RY))) / Math.PI;
    return [u, v];
  };

  for (const sideSign of [-1, 1]) {
    const ex = sideSign * 0.0232;
    const ey = 1.8543;
    const ez = 0.0900;
    const er = 0.0105;
    const eyeLatSegs = 6;
    const eyeLonSegs = 10;
    const eyeRings = [];
    for (let r = 1; r < eyeLatSegs; r++) {
      const elev = (r / eyeLatSegs - 0.5) * Math.PI;
      const se = Math.sin(elev);
      const ce = Math.cos(elev);
      const ring = [];
      for (let c = 0; c <= eyeLonSegs; c++) {
        const th = (c / eyeLonSegs) * Math.PI * 2;
        const vx = ex - Math.cos(th) * ce * er;
        const vy = ey + se * er;
        const vz = ez + Math.sin(th) * ce * er;
        const [uEye, vEye] = projectHeadUv(vx, vy, vz);
        ring.push({
          x: vx,
          y: vy,
          z: vz,
          u: uEye,
          v: vEye,
          weights: [[iHead, 1]],
        });
      }
      eyeRings.push(ring);
    }
    const [uBot, vBot] = projectHeadUv(ex, ey - er, ez);
    const [uTop, vTop] = projectHeadUv(ex, ey + er, ez);
    b.addLoft(eyeRings, {
      flipWinding: false,
      capStart: { x: ex, y: ey - er, z: ez, u: uBot, v: vBot, weights: [[iHead, 1]] },
      capEnd: { x: ex, y: ey + er, z: ez, u: uTop, v: vTop, weights: [[iHead, 1]] },
    });
  }

  return b.toBufferGeometry();
}

// ============================================================================
// 5. HeroShoes: Sleek Contoured NBA Basketball Sneakers (Outsole y=0.000m) + Ribbed Crew Socks
//    UV bands (zero bleed, single draw call!):
//      v ∈ [0.00, 0.08]: outsole rubber grip tread
//      v ∈ [0.08, 0.25]: crisp white sculpted cushioned midsole
//      v ∈ [0.25, 0.72]: sneaker upper (u = 0 heel -> 1 toe)
//      v ∈ [0.74, 1.00]: athletic white ribbed NBA crew sock cuff with team stripe band
// ============================================================================
function buildHeroShoesGeometry(bi) {
  const b = new SkinnedGeoBuilder();

  function addSneakerAndSock(prefix, sideSign) {
    const cx = sideSign * HIP_X;
    const iKnee = bi[`${prefix}_Knee`];
    const iAnkle = bi[`${prefix}_Ankle`];
    const iToe = bi[`${prefix}_Toe`];

    // --- 5A. Contoured Basketball Sneaker (Outsole sits cleanly at y = 0.000m, heel -0.072 -> toe +0.195) ---
    const zSlices = [
      // [z, yBottom, yTop, halfWidth, soleFlare]
      [-0.072, 0.004, 0.082, 0.040, 0.004], // heel back counter
      [-0.050, 0.000, 0.106, 0.048, 0.006], // heel cup / Achilles collar
      [-0.016, 0.000, 0.112, 0.051, 0.006], // ankle collar peak (above Ankle y=0.095)
      [0.022, 0.000, 0.096, 0.050, 0.005],  // tongue / midfoot arch
      [0.064, 0.000, 0.074, 0.053, 0.006],  // forefoot / metatarsal flex line (Toe z=+0.078)
      [0.108, 0.000, 0.056, 0.055, 0.005],  // wide toe box ball
      [0.152, 0.003, 0.042, 0.049, 0.004],  // toe taper
      [0.180, 0.008, 0.030, 0.035, 0.002],  // toe rocker tip
      [0.194, 0.014, 0.024, 0.018, 0.000],  // front bumper
    ];

    const segs = 16;
    const rings = [];

    for (let s = 0; s < zSlices.length; s++) {
      const [z, yBot, yTop, hw, flare] = zSlices[s];
      const uLen = s / (zSlices.length - 1);
      const ry = Math.max(0.004, (yTop - yBot) * 0.5);

      // Smooth Ankle -> Toe skinning across the metatarsal flex zone centered at Toe z = +0.078
      const tToe = cosineBlend(0.042, 0.108, z);
      const weights =
        tToe <= 0.005
          ? [[iAnkle, 1]]
          : tToe >= 0.995
            ? [[iToe, 1]]
            : [
                [iAnkle, 1 - tToe],
                [iToe, tToe],
              ];

      const ring = [];
      for (let c = 0; c <= segs; c++) {
        const theta = (c / segs) * Math.PI * 2;
        const cosT = -Math.cos(theta);
        const sinT = Math.sin(theta);

        let y;
        let xHalf = hw;
        if (sinT < -0.25) {
          const soleT = clamp01((-sinT - 0.25) / 0.75);
          y = yBot + (1 - soleT) * ry * 0.36;
          xHalf = hw + flare * (1 - soleT * 0.30);
        } else {
          const upNorm = (sinT + 0.25) / 1.25;
          y = yBot + ry * 0.36 + Math.pow(upNorm, 0.85) * (yTop - (yBot + ry * 0.36));
          xHalf = hw * (1 - 0.22 * Math.pow(upNorm, 1.5));
        }

        const medialCurve = cosT * sideSign < 0 && z > -0.01 && z < 0.08 ? 0.005 : 0;
        const x = cx + cosT * (xHalf - medialCurve);

        // Height-based v band (relative to ground y=0.000m):
        //   y <= 0.009         -> outsole tread (v = 0.04)
        //   y ∈ (0.009, 0.032] -> crisp white cushioned midsole (v ∈ [0.09, 0.24])
        //   y > 0.032          -> colored sneaker upper + padded collar (v ∈ [0.27, 0.71])
        let vHeight;
        if (y <= 0.009) {
          vHeight = 0.04;
        } else if (y <= 0.032) {
          const mT = clamp01((y - 0.009) / 0.023);
          vHeight = 0.09 + mT * 0.15;
        } else {
          const uT = clamp01((y - 0.032) / Math.max(0.02, yTop - 0.032));
          vHeight = 0.27 + uT * 0.44;
        }

        ring.push({ x, y, z, u: uLen, v: vHeight, weights });
      }
      rings.push(ring);
    }

    const first = zSlices[0];
    const last = zSlices[zSlices.length - 1];
    b.addLoft(rings, {
      flipWinding: true,
      capStart: { x: cx, y: (first[1] + first[2]) * 0.5, z: first[0], u: 0.0, v: 0.42, weights: [[iAnkle, 1]] },
      capEnd: { x: cx, y: (last[1] + last[2]) * 0.5, z: last[0], u: 1.0, v: 0.18, weights: [[iToe, 1]] },
    });

    // --- 5B. Athletic White Ribbed NBA Crew Sock Cuff (y = 0.092 -> 0.235) ---
    // Hugs ankle & crisp narrow Achilles with +5mm radial clearance over HeroBodySkin and identical Ankle<->Knee skinning!
    const sockSpec = [
      // [y, rx, rz, zOff, v]
      [0.092, 0.041, 0.046, -0.005, 0.75], // tucked cleanly inside sneaker collar
      [0.125, 0.040, 0.046, -0.006, 0.80], // above collar rim
      [0.165, 0.039, 0.045, -0.006, 0.86], // narrow Achilles zone
      [0.205, 0.043, 0.049, -0.007, 0.93], // athletic twin-stripe zone
      [0.232, 0.046, 0.052, -0.007, 0.98], // top elastic cuff outer rim
      [0.236, 0.043, 0.049, -0.007, 0.99], // plush rounded cuff crown
      [0.231, 0.039, 0.045, -0.007, 0.98], // inner lip tuck onto calf (zero hollow top edge!)
    ];

    const sockFrames = sockSpec.map(([y, rx, rz, zOff, v]) => ({
      pos: [cx, y, zOff],
      rx,
      rz,
      right: [1, 0, 0],
      fwd: [0, 0, 1],
      v,
      weights: () => {
        if (y <= 0.145) {
          const tKnee = cosineBlend(0.075, 0.145, y);
          return [
            [iAnkle, 1 - tKnee],
            [iKnee, tKnee],
          ];
        }
        return [[iKnee, 1]];
      },
    }));

    b.addTubeFrames(sockFrames, 14, { capStart: false, capEnd: false, flipWinding: false });
  }

  addSneakerAndSock('L', -1);
  addSneakerAndSock('R', 1);

  return b.toBufferGeometry();
}

// ============================================================================
// Assemble, Validate & Export Binary GLB
// ============================================================================
function buildHeroAthleteScene() {
  const root = new THREE.Group();
  root.name = 'HeroAthleteRoot';

  const { rootBone, bones, boneIndex } = buildHeroSkeleton();
  root.add(rootBone);

  const skeleton = new THREE.Skeleton(bones);

  const skinMat = new THREE.MeshStandardMaterial({
    name: 'HeroSkinMat',
    color: 0xc8916b,
    roughness: 0.56,
    metalness: 0.02,
  });
  const jerseyMat = new THREE.MeshStandardMaterial({
    name: 'HeroJerseyMat',
    color: 0xffffff,
    roughness: 0.74,
    metalness: 0.02,
  });
  const shortsMat = new THREE.MeshStandardMaterial({
    name: 'HeroShortsMat',
    color: 0x1d4ed8,
    roughness: 0.74,
    metalness: 0.02,
  });
  const headMat = new THREE.MeshStandardMaterial({
    name: 'HeroHeadMat',
    color: 0xc8916b,
    roughness: 0.56,
    metalness: 0.02,
  });
  const shoeMat = new THREE.MeshStandardMaterial({
    name: 'HeroShoeMat',
    color: 0xf8fafc,
    roughness: 0.42,
    metalness: 0.14,
  });

  const parts = [
    ['HeroBodySkin', buildHeroBodySkinGeometry(boneIndex), skinMat],
    ['HeroJersey', buildHeroJerseyGeometry(boneIndex), jerseyMat],
    ['HeroShorts', buildHeroShortsGeometry(boneIndex), shortsMat],
    ['HeroHead', buildHeroHeadGeometry(boneIndex), headMat],
    ['HeroShoes', buildHeroShoesGeometry(boneIndex), shoeMat],
  ];

  root.updateMatrixWorld(true);

  let totalTris = 0;
  let totalVerts = 0;
  for (const [name, geo, mat] of parts) {
    const mesh = new THREE.SkinnedMesh(geo, mat);
    mesh.name = name;
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    mesh.bind(skeleton);
    root.add(mesh);
    const tris = geo.index ? geo.index.count / 3 : geo.attributes.position.count / 3;
    totalTris += tris;
    totalVerts += geo.attributes.position.count;
    console.log(
      `  [mesh] ${name.padEnd(14)} verts=${String(geo.attributes.position.count).padStart(4)}  tris=${String(tris).padStart(4)}`
    );
  }

  return { root, bones, totalTris, totalVerts };
}

function validateLoadedScene(scene, expectedBoneCount) {
  const expectedMeshes = ['HeroBodySkin', 'HeroJersey', 'HeroShorts', 'HeroHead', 'HeroShoes'];
  const foundMeshes = new Map();
  const foundBones = new Set();
  let headMountFound = false;

  scene.traverse((obj) => {
    if (obj.isBone) foundBones.add(obj.name);
    if (obj.name === 'HeadMount') headMountFound = true;
    if (obj.isSkinnedMesh) foundMeshes.set(obj.name, obj);
  });

  if (foundBones.size !== expectedBoneCount) {
    throw new Error(`Expected ${expectedBoneCount} bones after GLTFLoader round-trip, got ${foundBones.size}`);
  }
  if (!headMountFound) {
    throw new Error('HeadMount node missing after GLTFLoader round-trip');
  }

  let totalTris = 0;
  for (const name of expectedMeshes) {
    const mesh = foundMeshes.get(name);
    if (!mesh) throw new Error(`Missing SkinnedMesh '${name}' after GLTFLoader round-trip`);
    const geo = mesh.geometry;
    const pos = geo.attributes.position;
    const norm = geo.attributes.normal;
    const uv = geo.attributes.uv;
    const si = geo.attributes.skinIndex;
    const sw = geo.attributes.skinWeight;
    const maxBone = mesh.skeleton.bones.length - 1;

    for (let i = 0; i < pos.count; i++) {
      if (
        !Number.isFinite(pos.getX(i)) ||
        !Number.isFinite(pos.getY(i)) ||
        !Number.isFinite(pos.getZ(i))
      ) {
        throw new Error(`NaN position in ${name} vertex ${i}`);
      }
      if (
        !norm ||
        !Number.isFinite(norm.getX(i)) ||
        !Number.isFinite(norm.getY(i)) ||
        !Number.isFinite(norm.getZ(i))
      ) {
        throw new Error(`NaN/missing normal in ${name} vertex ${i}`);
      }
      if (!uv || !Number.isFinite(uv.getX(i)) || !Number.isFinite(uv.getY(i))) {
        throw new Error(`NaN/missing uv in ${name} vertex ${i}`);
      }
      const wSum = sw.getX(i) + sw.getY(i) + sw.getZ(i) + sw.getW(i);
      if (!Number.isFinite(wSum) || Math.abs(wSum - 1) > 1e-3) {
        throw new Error(`Unnormalized skinWeight sum (${wSum}) in ${name} vertex ${i}`);
      }
      for (const bIdx of [si.getX(i), si.getY(i), si.getZ(i), si.getW(i)]) {
        if (bIdx < 0 || bIdx > maxBone) {
          throw new Error(`Out-of-bounds skinIndex ${bIdx} (max ${maxBone}) in ${name} vertex ${i}`);
        }
      }
    }
    totalTris += geo.index ? geo.index.count / 3 : pos.count / 3;
  }

  return { boneCount: foundBones.size, meshCount: foundMeshes.size, totalTris };
}

async function main() {
  const outPath = path.resolve(process.cwd(), 'public/assets/models/hero-athlete.glb');
  fs.mkdirSync(path.dirname(outPath), { recursive: true });

  console.log('[hero-glb] Building 8.1-head 1.98m NBA continuous Hero Athlete SkinnedMesh...');
  const { root, bones, totalTris, totalVerts } = buildHeroAthleteScene();
  console.log(`[hero-glb] Built ${bones.length} bones, ${totalVerts} vertices, ${totalTris} triangles.`);

  if (totalTris > 8000) {
    throw new Error(`Hero GLB triangle count ${totalTris} exceeds 8000 budget`);
  }

  const exporter = new GLTFExporter();
  const glbBuffer = await exporter.parseAsync(root, { binary: true, onlyVisible: true });
  const bytes = Buffer.from(glbBuffer);
  fs.writeFileSync(outPath, bytes);

  if (bytes.byteLength >= 320 * 1024) {
    throw new Error(`Hero GLB size ${bytes.byteLength} bytes exceeds 320 KB budget`);
  }

  const magic = bytes.toString('ascii', 0, 4);
  if (magic !== 'glTF') {
    throw new Error(`Invalid GLB magic header: ${magic}`);
  }

  const loader = new GLTFLoader();
  const gltf = await loader.parseAsync(
    bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength),
    ''
  );
  const stats = validateLoadedScene(gltf.scene, bones.length);

  const kb = (bytes.byteLength / 1024).toFixed(1);
  console.log(
    `[hero-glb] Exported & verified ${path.relative(process.cwd(), outPath)}: ${kb} KB (${bytes.byteLength} bytes), ${stats.boneCount} bones, ${stats.meshCount} SkinnedMeshes, ${stats.totalTris} tris.`
  );
}

main().catch((err) => {
  console.error('[hero-glb] FAILED:', err);
  process.exit(1);
});

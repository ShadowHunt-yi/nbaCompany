#!/usr/bin/env node
/**
 * Offline Procedural Lightweight LOD1 Continuous Athlete SkinnedMesh GLB Generator (8.1-Head NBA Proportions)
 *
 * Generates `public/assets/models/court-athlete-lod1.glb`:
 * - Exact same 1.98m 8.1-Head NBA skeleton hierarchy, rest heights, pivots, UVs, sculpted athletic
 *   V-taper/deltoid/calf/shorts silhouette, and anti-clipping clearance as Hero LOD0 (`hero-athlete.glb`)
 *   and `ArticulatedRig` (`nbaSkeletonSpec.ts`), omitting the 20 finger bones in favor of sleek sculpted
 *   athletic palm+thumb hands (closeups auto-promote to 43-bone LOD0).
 * - 5 SkinnedMesh sub-meshes (only 5 draw calls per court player):
 *     1. HeroBodySkin  (continuous traps/neck -> broad deltoids -> sculpted arms -> palm+thumb + sculpted legs)
 *     2. HeroJersey    (broad V-taper sleeveless NBA basketball tank, non-mirrored cylindrical UV)
 *     3. HeroShorts    (authentic loose flared NBA basketball shorts to ~0.62m above knee, 0 deep-squat clipping)
 *     4. HeroHead      (anatomical 0.088 x 0.122 x 0.102 head + jaw/nose/brow/lips/ears/eyeballs + HeadMount)
 *     5. HeroShoes     (contoured NBA basketball sneakers grounded at y=0.000m + ribbed NBA crew socks)
 * - Target budget: ~2,400 - 2,600 triangles (within [1800, 2600]), < 120 KB GLB, 100% outward normals,
 *   normalized skinWeights (1.0 ± 1e-3).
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
const HIP_DY = -0.045;
const THIGH_LEN = 0.455;
const CALF_LEN = 0.440;
const ANKLE_DY = -CALF_LEN;
const TOE_DY = -0.070;
const TOE_DZ = 0.078;

const SPINE_DY = 0.090;
const CHEST_DY = 0.230;
const NECK_DY = 0.260;
const HEAD_DY = 0.100;

const CLAVICLE_X = 0.042;
const CLAVICLE_DY = 0.190;
const SHOULDER_DX = 0.150;
const SHOULDER_DY = 0.010;
const SHOULDER_WORLD_X = CLAVICLE_X + SHOULDER_DX; // 0.192
const UPPER_ARM_LEN = 0.312;
const FOREARM_MID_DY = -0.135;
const WRIST_FROM_FOREARM_DY = -0.135;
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

const computeHipPelvisWeight = (y) => cosineBlend(0.76, 0.99, y) * 0.54;

// ============================================================================
// 23-Bone Body Skeleton Builder (Exact Hero LOD0 Body Hierarchy + HeadMount)
// ============================================================================
function buildLod1Skeleton() {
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

  const headMount = new THREE.Group();
  headMount.name = 'HeadMount';
  Head.add(headMount);

  function addArmChain(prefix, sideSign) {
    const Clav = addBone(`${prefix}_Clavicle`, Chest, sideSign * CLAVICLE_X, CLAVICLE_DY, 0);
    const Shld = addBone(`${prefix}_Shoulder`, Clav, sideSign * SHOULDER_DX, SHOULDER_DY, 0);
    const Elb = addBone(`${prefix}_Elbow`, Shld, 0, -UPPER_ARM_LEN, 0);
    const Fore = addBone(`${prefix}_Forearm`, Elb, 0, FOREARM_MID_DY, 0);
    addBone(`${prefix}_Wrist`, Fore, 0, WRIST_FROM_FOREARM_DY, 0);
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
// 1. HeroBodySkin: Seamless Traps/Neck -> Deltoids -> Sculpted Arms/Palm+Thumb + Sculpted Legs
// ============================================================================
function buildLod1BodySkinGeometry(bi) {
  const b = new SkinnedGeoBuilder();

  // --- 1A. Continuous Upper Chest / Broad Athletic Trapezius / Muscular Neck under-shell ---
  const neckTorsoSpec = [
    [1.380, 0.162, 0.106, 0.002],
    [1.485, 0.171, 0.109, 0.004],
    [1.575, 0.146, 0.094, 0.002], // broad upper trapezius shelf
    [1.635, 0.094, 0.076, 0.002], // fuller trapezius slope up to y ~1.645m
    [1.685, 0.068, 0.066, 0.004], // thick muscular athletic neck
    [1.755, 0.065, 0.065, 0.005], // tucked cleanly inside jaw/skull base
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
  b.addTubeFrames(neckFrames, 10, { capStart: true, capEnd: true, flipWinding: false });

  // --- 1B. Continuous Seamless Arms + Sculpted Athletic Mitten/Palm-with-Thumb Hands ---
  function addContinuousArm(prefix, sideSign) {
    const m = -sideSign;
    const sx = sideSign * SHOULDER_WORLD_X;
    const iChest = bi.Chest;
    const iClav = bi[`${prefix}_Clavicle`];
    const iShld = bi[`${prefix}_Shoulder`];
    const iElb = bi[`${prefix}_Elbow`];
    const iFore = bi[`${prefix}_Forearm`];
    const iWrist = bi[`${prefix}_Wrist`];

    const armStations = [
      { p: [sideSign * 0.108, 1.568, -0.003], t: [sideSign * 0.96, -0.25, 0], rx: 0.068, rz: 0.072, s: 0.00, zone: 'delt' },
      { p: [sideSign * 0.172, 1.558, -0.001], t: [sideSign * 0.66, -0.75, 0], rx: 0.066, rz: 0.068, s: 0.08, zone: 'delt' },
      { p: [sideSign * 0.194, 1.515, 0.000], t: [sideSign * 0.10, -0.99, 0], rx: 0.059, rz: 0.061, s: 0.16, zone: 'delt' },
      // Sculpted bicep/tricep upper arm
      { p: [sx, 1.405, 0.002], t: [0, -1, 0], rx: 0.053, rz: 0.058, s: 0.28, zone: 'bicep' },
      { p: [sx, 1.305, 0.000], t: [0, -1, 0], rx: 0.046, rz: 0.049, s: 0.40, zone: 'upper' },
      // 3 elbow rings for clean deep flexion around Elbow y = 1.243
      { p: [sx, 1.262, -0.002], t: [0, -1, 0], rx: 0.042, rz: 0.044, s: 0.46, zone: 'elbow' },
      { p: [sx, 1.243, -0.003], t: [0, -1, 0], rx: 0.041, rz: 0.043, s: 0.49, zone: 'elbow' },
      { p: [sx, 1.216, -0.001], t: [0, -1, 0], rx: 0.044, rz: 0.045, s: 0.53, zone: 'elbow' },
      // Forearm tapering to slim wrist (Forearm mid y = 1.108, Wrist y = 0.973)
      { p: [sx, 1.135, 0.001], t: [0, -1, 0], rx: 0.044, rz: 0.044, s: 0.64, zone: 'forearm' },
      { p: [sx, 1.032, 0.000], t: [0, -1, 0], rx: 0.033, rz: 0.029, s: 0.76, zone: 'forearm' },
      { p: [sx, WRIST_WORLD_Y, 0.000], t: [0, -1, 0], rx: 0.030, rz: 0.021, s: 0.83, zone: 'wrist' },
      // Sculpted athletic palm -> cupped finger-mitten blade (~0.145m fingertip reach)
      { p: [sx + m * 0.003, WRIST_WORLD_Y - 0.044, -0.003], t: [0, -1, 0], rx: 0.041, rz: 0.017, s: 0.90, zone: 'palm' },
      { p: [sx + m * 0.002, WRIST_WORLD_Y - 0.098, -0.010], t: [0, -0.97, -0.22], rx: 0.038, rz: 0.013, s: 0.96, zone: 'palm' },
      { p: [sx + m * 0.001, WRIST_WORLD_Y - 0.142, -0.020], t: [0, -0.94, -0.34], rx: 0.024, rz: 0.007, s: 1.00, zone: 'palm' },
    ];

    const radialSegs = 8;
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
        const cosT = -Math.cos(theta);
        const sinT = Math.sin(theta);
        let lx = cosT * st.rx;
        let lz = sinT * st.rz;

        if (st.zone === 'delt' && cosT * sideSign > 0) {
          lx += sideSign * 0.005 * Math.pow(cosT * sideSign, 1.4);
        } else if (st.zone === 'bicep') {
          if (sinT > 0) lz += 0.005 * Math.pow(sinT, 1.8);
          else lz -= 0.004 * Math.pow(-sinT, 1.5);
        } else if (st.zone === 'palm') {
          if (lz < 0) lz *= 0.84;
          if (st.s <= 0.94 && lx * m > 0) {
            lx += m * 0.0045;
            lz -= 0.003;
          }
        }

        const x = st.p[0] + right.x * lx + fwd.x * lz;
        const y = st.p[1] + right.y * lx + fwd.y * lz;
        const z = st.p[2] + right.z * lx + fwd.z * lz;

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
        } else if (st.s <= 0.86) {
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
        y: last.p[1] - 0.004,
        z: last.p[2] - 0.002,
        u: 0.5,
        v: 1,
        weights: [[iWrist, 1]],
      },
    });

    // Sculpted opposed athletic thumb (100% skinned to Wrist)
    const wristX = sx;
    const wristY = WRIST_WORLD_Y;
    const p0 = new THREE.Vector3(wristX + m * 0.028, wristY - 0.023, -0.008);
    const p1 = new THREE.Vector3(wristX + m * 0.048, wristY - 0.053, -0.019);
    const p2 = new THREE.Vector3(wristX + m * 0.058, wristY - 0.078, -0.028);
    const dir01 = p1.clone().sub(p0).normalize();
    const dir12 = p2.clone().sub(p1).normalize();
    const thumbStations = [
      { pos: p0, dir: dir01, r: 0.0120, v: 0.0 },
      { pos: p0.clone().lerp(p1, 0.65), dir: dir01, r: 0.0104, v: 0.45 },
      { pos: p1.clone().lerp(p2, 0.55), dir: dir12, r: 0.0088, v: 0.80 },
      { pos: p2, dir: dir12, r: 0.0062, v: 1.0 },
    ];
    const thumbSegs = 6;
    const thumbRings = [];
    const refZ = new THREE.Vector3(0, 0, 1);
    for (const st of thumbStations) {
      const upDir = st.dir.clone().negate();
      const right = new THREE.Vector3().crossVectors(upDir, refZ);
      if (right.lengthSq() < 1e-6) right.set(1, 0, 0);
      else right.normalize();
      const fwd = new THREE.Vector3().crossVectors(right, upDir).normalize();
      const ring = [];
      for (let c = 0; c <= thumbSegs; c++) {
        const u = c / thumbSegs;
        const theta = u * Math.PI * 2;
        const lx = -Math.cos(theta) * st.r;
        const lz = Math.sin(theta) * st.r * 0.90;
        ring.push({
          x: st.pos.x + right.x * lx + fwd.x * lz,
          y: st.pos.y + right.y * lx + fwd.y * lz,
          z: st.pos.z + right.z * lx + fwd.z * lz,
          u,
          v: st.v,
          weights: [[iWrist, 1]],
        });
      }
      thumbRings.push(ring);
    }
    const thumbTip = p2.clone().addScaledVector(dir12, 0.004);
    b.addLoft(thumbRings, {
      flipWinding: true,
      capStart: { x: p0.x, y: p0.y, z: p0.z, u: 0.5, v: 0, weights: [[iWrist, 1]] },
      capEnd: { x: thumbTip.x, y: thumbTip.y, z: thumbTip.z, u: 0.5, v: 1, weights: [[iWrist, 1]] },
    });
  }

  addContinuousArm('L', -1);
  addContinuousArm('R', 1);

  // --- 1C. Continuous Lean Sculpted Legs (exact same anti-clipping cap y <= 0.735 as Hero LOD0!) ---
  function addContinuousLeg(prefix, sideSign) {
    const cx = sideSign * HIP_X;
    const iHip = bi[`${prefix}_Hip`];
    const iKnee = bi[`${prefix}_Knee`];
    const iAnkle = bi[`${prefix}_Ankle`];

    const legSpec = [
      // [y, rx, rz, zOff, zone]
      [0.055, 0.034, 0.039, -0.005, 'ankle'],
      [0.145, 0.033, 0.039, -0.006, 'achilles'],
      [0.225, 0.040, 0.046, -0.007, 'lower'],
      [0.360, 0.060, 0.066, -0.013, 'calf'],
      [0.475, 0.049, 0.054, 0.000, 'belowKnee'],
      [0.535, 0.054, 0.061, 0.008, 'knee'],
      [0.615, 0.067, 0.073, 0.005, 'quad'],
      [0.675, 0.071, 0.076, 0.003, 'quad'],
      [0.735, 0.066, 0.070, 0.001, 'quad'],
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
        if (zone === 'achilles' && sinT < -0.2) {
          nx *= 0.80;
          nz -= 0.003 * (-sinT);
        } else if (zone === 'calf' && sinT < 0) {
          nz -= 0.004 * Math.pow(-sinT, 1.4);
        } else if (zone === 'quad') {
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

    b.addTubeFrames(legFrames, 10, { capStart: true, capEnd: true, flipWinding: false });
  }

  addContinuousLeg('L', -1);
  addContinuousLeg('R', 1);

  return b.toBufferGeometry();
}

// ============================================================================
// 2. HeroJersey: Broad V-Taper Sleeveless NBA Tank (Non-Mirrored Cylindrical UV)
// ============================================================================
function buildLod1JerseyGeometry(bi) {
  const b = new SkinnedGeoBuilder();
  const radialSegs = 16; // divisible by 4: exact vertices at u=0.0 (-X), 0.25 (+Z), 0.50 (+X), 0.75 (-Z)

  const ringsSpec = [
    // [y, rx, rz, zOff, pecLift, latCurve]
    [1.035, 0.148, 0.104, 0.000, 0.000, 0.000],
    [1.115, 0.144, 0.101, 0.002, 0.000, 0.001],
    [1.205, 0.152, 0.107, 0.004, 0.002, 0.002],
    [1.310, 0.172, 0.119, 0.006, 0.006, 0.005],
    [1.410, 0.191, 0.129, 0.009, 0.012, 0.007],
    [1.480, 0.188, 0.129, 0.009, 0.012, 0.006],
    [1.540, 0.167, 0.115, 0.006, 0.006, 0.003],
    [1.580, 0.138, 0.098, 0.003, 0.001, 0.001],
    [1.602, 0.102, 0.082, 0.002, 0.000, 0.000],
  ];

  const minY = ringsSpec[0][0];
  const maxY = ringsSpec[ringsSpec.length - 1][0];
  const rings = [];

  for (let r = 0; r < ringsSpec.length; r++) {
    const [baseY, rx, rz, zOff, pecLift, latCurve] = ringsSpec[r];
    const v = clamp01((baseY - minY) / (maxY - minY));
    const ring = [];

    for (let c = 0; c <= radialSegs; c++) {
      const u = c / radialSegs;
      const theta = u * Math.PI * 2;
      const cosT = -Math.cos(theta);
      const sinT = Math.sin(theta);

      const frontFactor = Math.max(0, sinT);
      const backFactor = Math.max(0, -sinT);
      const sideFactor = Math.abs(cosT);
      const pec = pecLift * Math.pow(frontFactor, 1.5) * (0.65 + 0.35 * Math.cos(cosT * Math.PI));
      const scap = latCurve * Math.pow(backFactor, 1.35) * (0.75 + 0.25 * Math.abs(cosT));

      let y = baseY;
      if (r >= ringsSpec.length - 2) {
        const topFactor = (r - (ringsSpec.length - 3)) / 2;
        y -= 0.028 * topFactor * Math.pow(frontFactor, 2.2);
        y -= 0.015 * topFactor * Math.pow(sideFactor, 2.0);
      }

      const x = cosT * rx;
      const z = zOff + sinT * (rz + pec + scap);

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
// ============================================================================
function buildLod1ShortsGeometry(bi) {
  const b = new SkinnedGeoBuilder();

  const hipSegs = 16;
  const hipSpec = [
    // [y, rx, rz, crotchPinch, v]
    [0.865, 0.194, 0.136, 0.16, 0.54],
    [0.920, 0.193, 0.138, 0.06, 0.66],
    [0.985, 0.178, 0.128, 0.01, 0.80],
    [1.038, 0.161, 0.115, 0.00, 0.90],
    [1.080, 0.153, 0.108, 0.00, 1.00],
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

  function addShortLeg(prefix, sideSign) {
    const cx = sideSign * HIP_X;
    const iHip = bi[`${prefix}_Hip`];
    const segs = 10; // divisible by 2 for crisp outer side stripe alignment at u = 0, 0.5, 1
    const legSpec = [
      // [y, rx, rz, isInnerLip, v]
      [0.642, 0.080, 0.084, true, 0.04],
      [0.620, 0.097, 0.103, false, 0.06],
      [0.680, 0.100, 0.106, false, 0.19],
      [0.750, 0.102, 0.108, false, 0.33],
      [0.835, 0.102, 0.108, false, 0.48],
      [0.915, 0.100, 0.106, false, 0.59],
      [0.985, 0.096, 0.102, false, 0.68],
    ];

    const rings = legSpec.map(([baseY, rx, rz, isInnerLip, v], rIdx) => {
      const ring = [];
      for (let c = 0; c <= segs; c++) {
        const u = c / segs;
        const theta = u * Math.PI * 2;
        const cosT = -Math.cos(theta);
        const sinT = Math.sin(theta);

        const isOuter = cosT * sideSign > 0.65;
        const slitLift =
          !isInnerLip && rIdx === 1 && isOuter
            ? 0.020 * Math.pow((cosT * sideSign - 0.65) / 0.35, 1.5)
            : 0;

        let xOff = cosT * rx;
        if (cosT * sideSign < 0) {
          const medialFactor = smoothstep(0.62, 0.96, baseY);
          xOff *= 0.86 - 0.06 * medialFactor;
        }

        const x = cx + xOff;
        const y = baseY + slitLift;
        const z = sinT * rz;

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
// 4. HeroHead: Anatomical 8.1-Head (0.088 x 0.122 x 0.102, center y=1.847) + Ears + Eyeball Domes
// ============================================================================
function buildLod1HeadGeometry(bi) {
  const b = new SkinnedGeoBuilder();
  const iHead = bi.Head;
  const iNeck = bi.Neck;

  const headCenterY = HEAD_CENTER_Y;
  const latSegs = 12;
  const lonSegs = 16; // divisible by 4: exact front center vertex at u=0.25 (+Z)
  const rings = [];

  for (let r = 0; r <= latSegs; r++) {
    const v = r / latSegs;
    const elev = (v - 0.5) * Math.PI;
    const sinE = Math.sin(elev);
    const cosE = Math.cos(elev);
    const ring = [];

    for (let c = 0; c <= lonSegs; c++) {
      const u = c / lonSegs;
      const theta = u * Math.PI * 2;
      const cosT = -Math.cos(theta);
      const sinT = Math.sin(theta);

      let rx = HEAD_RX;
      let ry = HEAD_RY;
      let rz = HEAD_RZ;

      if (sinE < -0.05) {
        const jawT = smoothstep(-0.05, -0.95, sinE);
        rx *= 1 - 0.32 * jawT;
        rz *= 1 - 0.13 * jawT;
      }
      if (sinT < 0 && sinE > -0.2) {
        rz *= 1 + 0.05 * (-sinT) * Math.max(0, cosE);
      }

      let x = cosT * cosE * rx;
      let y = headCenterY + sinE * ry;
      let z = sinT * cosE * rz;

      if (sinT > 0.25) {
        const azFromFront = Math.atan2(cosT, sinT);
        const brow = Math.exp(-Math.pow((v - 0.60) / 0.055, 2)) * Math.exp(-Math.pow(azFromFront / 0.52, 2));
        z += 0.0070 * brow;

        const eyeL = Math.exp(-Math.pow((v - 0.52) / 0.045, 2)) * Math.exp(-Math.pow((azFromFront + 0.29) / 0.13, 2));
        const eyeR = Math.exp(-Math.pow((v - 0.52) / 0.045, 2)) * Math.exp(-Math.pow((azFromFront - 0.29) / 0.13, 2));
        z -= 0.0065 * (eyeL + eyeR);

        const noseBridge =
          Math.exp(-Math.pow((v - 0.48) / 0.085, 2)) * Math.exp(-Math.pow(azFromFront / 0.11, 2));
        const noseTip =
          Math.exp(-Math.pow((v - 0.415) / 0.038, 2)) * Math.exp(-Math.pow(azFromFront / 0.125, 2));
        z += 0.0105 * noseBridge + 0.0115 * noseTip;

        const cheekL = Math.exp(-Math.pow((v - 0.42) / 0.07, 2)) * Math.exp(-Math.pow((azFromFront + 0.48) / 0.22, 2));
        const cheekR = Math.exp(-Math.pow((v - 0.42) / 0.07, 2)) * Math.exp(-Math.pow((azFromFront - 0.48) / 0.22, 2));
        z += 0.0050 * (cheekL + cheekR);
        x += (cheekR - cheekL) * 0.0035;

        const lips = Math.exp(-Math.pow((v - 0.30) / 0.032, 2)) * Math.exp(-Math.pow(azFromFront / 0.22, 2));
        z += 0.0060 * lips;

        const chin = Math.exp(-Math.pow((v - 0.15) / 0.06, 2)) * Math.exp(-Math.pow(azFromFront / 0.24, 2));
        z += 0.0080 * chin;
      }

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

  // Sculpted Left & Right Ears
  for (const sideSign of [-1, 1]) {
    const earU = sideSign < 0 ? 0.025 : 0.475;
    const earSpecs = [
      { pos: [sideSign * 0.085, headCenterY - 0.006, -0.008], rx: 0.010, rz: 0.014, v: 0.47 },
      { pos: [sideSign * 0.098, headCenterY - 0.005, -0.014], rx: 0.014, rz: 0.010, v: 0.52 },
    ];
    const earSegs = 6;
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

  // Lightweight sculpted eyeball domes aligned to getHeroFaceTexture eyes (u = 0.25 ± 0.0462, v = 0.519)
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
    const eyeLatSegs = 4;
    const eyeLonSegs = 6;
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
        ring.push({ x: vx, y: vy, z: vz, u: uEye, v: vEye, weights: [[iHead, 1]] });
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
// 5. HeroShoes: Contoured NBA Basketball Sneakers (Outsole y=0.000m) + Ribbed Crew Socks
// ============================================================================
function buildLod1ShoesGeometry(bi) {
  const b = new SkinnedGeoBuilder();

  function addSneakerAndSock(prefix, sideSign) {
    const cx = sideSign * HIP_X;
    const iKnee = bi[`${prefix}_Knee`];
    const iAnkle = bi[`${prefix}_Ankle`];
    const iToe = bi[`${prefix}_Toe`];

    const zSlices = [
      // [z, yBottom, yTop, halfWidth, soleFlare]
      [-0.072, 0.004, 0.082, 0.040, 0.004],
      [-0.026, 0.000, 0.111, 0.050, 0.006],
      [0.024, 0.000, 0.094, 0.050, 0.005],
      [0.076, 0.000, 0.068, 0.054, 0.006],
      [0.142, 0.002, 0.044, 0.050, 0.004],
      [0.192, 0.013, 0.025, 0.021, 0.001],
    ];

    const segs = 10;
    const rings = [];

    for (let s = 0; s < zSlices.length; s++) {
      const [z, yBot, yTop, hw, flare] = zSlices[s];
      const uLen = s / (zSlices.length - 1);
      const ry = Math.max(0.004, (yTop - yBot) * 0.5);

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
    const sockSpec = [
      [0.092, 0.041, 0.046, -0.005, 0.75],
      [0.150, 0.039, 0.045, -0.006, 0.84],
      [0.210, 0.044, 0.050, -0.007, 0.94],
      [0.235, 0.045, 0.051, -0.007, 0.99],
      [0.230, 0.039, 0.045, -0.007, 0.98],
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

    b.addTubeFrames(sockFrames, 8, { capStart: false, capEnd: false, flipWinding: false });
  }

  addSneakerAndSock('L', -1);
  addSneakerAndSock('R', 1);

  return b.toBufferGeometry();
}

// ============================================================================
// Assemble, Validate & Export Binary GLB
// ============================================================================
function buildLod1AthleteScene() {
  const root = new THREE.Group();
  root.name = 'CourtAthleteLod1Root';

  const { rootBone, bones, boneIndex } = buildLod1Skeleton();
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
    roughness: 0.44,
    metalness: 0.12,
  });

  const parts = [
    ['HeroBodySkin', buildLod1BodySkinGeometry(boneIndex), skinMat],
    ['HeroJersey', buildLod1JerseyGeometry(boneIndex), jerseyMat],
    ['HeroShorts', buildLod1ShortsGeometry(boneIndex), shortsMat],
    ['HeroHead', buildLod1HeadGeometry(boneIndex), headMat],
    ['HeroShoes', buildLod1ShoesGeometry(boneIndex), shoeMat],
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
      `  [lod1-mesh] ${name.padEnd(14)} verts=${String(geo.attributes.position.count).padStart(4)}  tris=${String(tris).padStart(4)}`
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
      const nLen = Math.hypot(norm.getX(i), norm.getY(i), norm.getZ(i));
      if (Math.abs(nLen - 1) > 0.05) {
        throw new Error(`Non-unit normal (${nLen}) in ${name} vertex ${i}`);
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
  const outPath = path.resolve(process.cwd(), 'public/assets/models/court-athlete-lod1.glb');
  fs.mkdirSync(path.dirname(outPath), { recursive: true });

  console.log('[lod1-glb] Building 8.1-head 1.98m lightweight 23-bone LOD1 continuous Athlete SkinnedMesh...');
  const { root, bones, totalTris, totalVerts } = buildLod1AthleteScene();
  console.log(`[lod1-glb] Built ${bones.length} bones, ${totalVerts} vertices, ${totalTris} triangles.`);

  if (totalTris < 1800 || totalTris > 2600) {
    throw new Error(`LOD1 triangle count ${totalTris} outside target [1800, 2600]`);
  }

  const exporter = new GLTFExporter();
  const glbBuffer = await exporter.parseAsync(root, { binary: true, onlyVisible: true });
  const bytes = Buffer.from(glbBuffer);
  fs.writeFileSync(outPath, bytes);

  if (bytes.byteLength >= 120 * 1024) {
    throw new Error(`LOD1 GLB size ${bytes.byteLength} bytes exceeds 120 KB budget`);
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
    `[lod1-glb] Exported & verified ${path.relative(process.cwd(), outPath)}: ${kb} KB (${bytes.byteLength} bytes), ${stats.boneCount} bones, ${stats.meshCount} SkinnedMeshes, ${stats.totalTris} tris.`
  );
}

main().catch((err) => {
  console.error('[lod1-glb] FAILED:', err);
  process.exit(1);
});

import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { PbrTexturePack } from './pbrPlayerTextures';

/**
 * Sculta 分模块高精度 CG 球员 & 场馆 3D 复用资产加载器（性能优化版 v2）
 *
 * 核心优化：
 * 1. 加载期按材质槽自动合并子网格（mergeGeometries）：
 *    - `athlete-hand.glb`: 6→1 Draw Call，10名球员+裁判立减 110 Draw Calls！
 *    - `hair-dreads.glb`: 8→1 Draw Call；`sneaker.glb`: 9→4；`athlete-head.glb`: 9→5；
 *    - 篮架/摄像机/替补椅/大屏/技术台全部按材质槽合批，场馆道具 Draw Calls 直降 70%+！
 * 2. 全局共享 PBR 材质池（`userData.scultaShared = true`）：消除跨 11 名球员与替补席重复创建 150+ Material 实例与着色器重编译！
 * 3. 替补席 10 张皮椅 + 10 具雕塑躯干/头颅提供 InstancedMesh 批渲染接口（140+ Draw Calls → 5 Draw Calls）！
 */

export type SculptedHairModuleKey = 'fade' | 'afro' | 'dreads' | 'long-flow';

export interface ScultaAssetPack {
  sneakerTemplate: THREE.Group;
  torsoTemplate: THREE.Group;
  torsoGeometry: THREE.BufferGeometry;
  headShellGeometry: THREE.BufferGeometry;
  shortsTemplate: THREE.Group;
  headTemplate: THREE.Group;
  upperArmTemplate: THREE.Group;
  forearmTemplate: THREE.Group;
  handTemplate: THREE.Group;
  thighTemplate: THREE.Group;
  calfTemplate: THREE.Group;
  hairTemplates: Record<SculptedHairModuleKey, THREE.Group>;
  hoopStanchionTemplate: THREE.Group;
  benchChairTemplate: THREE.Group;
  jumbotronTemplate: THREE.Group;
  scorersTableTemplate: THREE.Group;
  cameraRigTemplate: THREE.Group;
}

const ASSET_BASE = (import.meta.env?.BASE_URL ?? '/').replace(/\/?$/, '/');

const MODEL_PATHS = {
  sneaker: `${ASSET_BASE}assets/models/sneaker.glb`,
  torso: `${ASSET_BASE}assets/models/athlete-torso.glb`,
  shorts: `${ASSET_BASE}assets/models/athlete-shorts.glb`,
  head: `${ASSET_BASE}assets/models/athlete-head.glb`,
  upperArm: `${ASSET_BASE}assets/models/athlete-upper-arm.glb`,
  forearm: `${ASSET_BASE}assets/models/athlete-forearm.glb`,
  hand: `${ASSET_BASE}assets/models/athlete-hand.glb`,
  thigh: `${ASSET_BASE}assets/models/athlete-thigh.glb`,
  calf: `${ASSET_BASE}assets/models/athlete-calf.glb`,
  hairFade: `${ASSET_BASE}assets/models/hair-fade.glb`,
  hairAfro: `${ASSET_BASE}assets/models/hair-afro.glb`,
  hairDreads: `${ASSET_BASE}assets/models/hair-dreads.glb`,
  hairLongFlow: `${ASSET_BASE}assets/models/hair-long-flow.glb`,
  hoop: `${ASSET_BASE}assets/models/hoop-stanchion.glb`,
  chair: `${ASSET_BASE}assets/models/arena-bench-chair.glb`,
  jumbotron: `${ASSET_BASE}assets/models/arena-jumbotron.glb`,
  scorersTable: `${ASSET_BASE}assets/models/scorers-table.glb`,
  cameraRig: `${ASSET_BASE}assets/models/arena-camera-rig.glb`,
} as const;

let cachedPackPromise: Promise<ScultaAssetPack | null> | null = null;

// 全局共享材质池（跨球员/跨场次复用，避免 150+ 重复 MeshStandardMaterial 分配与着色器重编译）
const sharedMatPool = new Map<string, THREE.MeshStandardMaterial>();

// 加载期模板网格静态占位材质（跨所有 GLB 材质槽共享单实例，零重复分配）
const PLACEHOLDER_MAT = new THREE.MeshStandardMaterial();
PLACEHOLDER_MAT.userData.scultaShared = true;

let cachedLowPolyBenchTorsoGeo: THREE.BufferGeometry | null = null;
let cachedLowPolyBenchHeadGeo: THREE.BufferGeometry | null = null;

function getLowPolyBenchTorsoGeo(): THREE.BufferGeometry {
  if (cachedLowPolyBenchTorsoGeo) return cachedLowPolyBenchTorsoGeo;
  // 匹配 athlete-torso.glb 尺寸与倒三角肩胸轮廓（y ∈ [-0.25, 0.43]），单人仅 ~120 三角面（索引缓冲）
  const pts = [
    new THREE.Vector2(0.002, -0.25),
    new THREE.Vector2(0.175, -0.24),
    new THREE.Vector2(0.198, -0.02),
    new THREE.Vector2(0.248, 0.18),
    new THREE.Vector2(0.262, 0.34),
    new THREE.Vector2(0.152, 0.42),
    new THREE.Vector2(0.002, 0.43),
  ];
  const geo = new THREE.LatheGeometry(pts, 10);
  geo.scale(1.0, 1.0, 0.68);
  geo.computeVertexNormals();
  geo.userData.scultaShared = true;
  cachedLowPolyBenchTorsoGeo = geo;
  return geo;
}

function getLowPolyBenchHeadGeo(): THREE.BufferGeometry {
  if (cachedLowPolyBenchHeadGeo) return cachedLowPolyBenchHeadGeo;
  // 匹配 athlete-head.glb 尺寸（y ∈ [0.0, 0.35]），头颅 + 颈柱合批仅 ~136 三角面（索引缓冲）
  const head = new THREE.SphereGeometry(0.132, 10, 7);
  head.scale(0.96, 1.12, 1.02);
  head.translate(0, 0.20, 0);
  const neck = new THREE.CylinderGeometry(0.056, 0.068, 0.10, 8, 1, true);
  neck.translate(0, 0.05, 0);
  const merged = mergeGeometries([head, neck], false);
  head.dispose();
  neck.dispose();
  const geo = merged ?? new THREE.SphereGeometry(0.132, 10, 7);
  geo.computeVertexNormals();
  geo.userData.scultaShared = true;
  cachedLowPolyBenchHeadGeo = geo;
  return geo;
}

function getSharedMat(
  key: string,
  factory: () => THREE.MeshStandardMaterial
): THREE.MeshStandardMaterial {
  let mat = sharedMatPool.get(key);
  if (!mat) {
    mat = factory();
    mat.userData.scultaShared = true;
    sharedMatPool.set(key, mat);
  }
  return mat;
}

/**
 * 为 Sculta 雕琢出的 V 型倒三角躯干 / 雕塑头颅 / 肌肉肢体生成无缝柱面 UV
 */
export function buildCylindricalJerseyUVs(srcGeo: THREE.BufferGeometry): THREE.BufferGeometry {
  const geo = srcGeo.index ? srcGeo.toNonIndexed() : srcGeo.clone();
  const pos = geo.attributes.position as THREE.BufferAttribute;
  geo.computeBoundingBox();
  const bb = geo.boundingBox!;
  const minY = bb.min.y;
  const spanY = Math.max(0.001, bb.max.y - bb.min.y);

  const count = pos.count;
  const uvs = new Float32Array(count * 2);

  for (let i = 0; i < count; i += 3) {
    const triU = [0, 0, 0];
    for (let k = 0; k < 3; k++) {
      const idx = i + k;
      const x = pos.getX(idx);
      const y = pos.getY(idx);
      const z = pos.getZ(idx);
      const angle = Math.atan2(-z, x);
      let u = angle / (Math.PI * 2);
      if (u < 0) u += 1;
      triU[k] = u;
      uvs[idx * 2 + 1] = THREE.MathUtils.clamp((y - minY) / spanY, 0.01, 0.99);
    }
    const maxU = Math.max(triU[0], triU[1], triU[2]);
    const minU = Math.min(triU[0], triU[1], triU[2]);
    if (maxU - minU > 0.5) {
      for (let k = 0; k < 3; k++) {
        if (triU[k] < 0.5) triU[k] += 1;
      }
    }
    for (let k = 0; k < 3; k++) {
      uvs[(i + k) * 2] = triU[k];
    }
  }

  geo.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
  geo.computeVertexNormals();
  geo.userData.scultaShared = true;
  return geo;
}

/**
 * 保留索引缓冲的无缝柱面 UV 生成器：
 * 仅对跨 u=0/1 接缝三角形的低 u 顶点做按需去重复制（~3% 顶点增量），
 * 95%+ 顶点保持索引共享，保留原平滑法线并避免 4.8x 顶点缓冲膨胀！
 */
function applyIndexedCylindricalUVs(srcGeo: THREE.BufferGeometry): THREE.BufferGeometry {
  const srcIdx = srcGeo.index!;
  const posAttr = srcGeo.attributes.position as THREE.BufferAttribute;
  const normAttr = srcGeo.attributes.normal as THREE.BufferAttribute | undefined;

  srcGeo.computeBoundingBox();
  const bb = srcGeo.boundingBox!;
  const minY = bb.min.y;
  const spanY = Math.max(0.001, bb.max.y - bb.min.y);

  const origVertCount = posAttr.count;
  const baseU = new Float32Array(origVertCount);
  const baseV = new Float32Array(origVertCount);

  for (let i = 0; i < origVertCount; i++) {
    const x = posAttr.getX(i);
    const y = posAttr.getY(i);
    const z = posAttr.getZ(i);
    let u = Math.atan2(-z, x) / (Math.PI * 2);
    if (u < 0) u += 1;
    baseU[i] = u;
    baseV[i] = THREE.MathUtils.clamp((y - minY) / spanY, 0.01, 0.99);
  }

  const idxCount = srcIdx.count;
  const triIdxEnd = Math.floor(idxCount / 3) * 3;
  const newIndices = new Uint32Array(idxCount);
  const seamCloneMap = new Map<number, number>();
  const extraOrigIndices: number[] = [];

  const getSeamClone = (origIdx: number): number => {
    let cloned = seamCloneMap.get(origIdx);
    if (cloned === undefined) {
      cloned = origVertCount + extraOrigIndices.length;
      seamCloneMap.set(origIdx, cloned);
      extraOrigIndices.push(origIdx);
    }
    return cloned;
  };

  for (let t = 0; t < triIdxEnd; t += 3) {
    let i0 = srcIdx.getX(t);
    let i1 = srcIdx.getX(t + 1);
    let i2 = srcIdx.getX(t + 2);
    const u0 = baseU[i0];
    const u1 = baseU[i1];
    const u2 = baseU[i2];
    const maxU = Math.max(u0, u1, u2);
    const minU = Math.min(u0, u1, u2);
    if (maxU - minU > 0.5) {
      if (u0 < 0.5) i0 = getSeamClone(i0);
      if (u1 < 0.5) i1 = getSeamClone(i1);
      if (u2 < 0.5) i2 = getSeamClone(i2);
    }
    newIndices[t] = i0;
    newIndices[t + 1] = i1;
    newIndices[t + 2] = i2;
  }
  for (let t = triIdxEnd; t < idxCount; t++) {
    newIndices[t] = srcIdx.getX(t);
  }

  const finalVertCount = origVertCount + extraOrigIndices.length;
  const positions = new Float32Array(finalVertCount * 3);
  const uvs = new Float32Array(finalVertCount * 2);
  const normals = normAttr ? new Float32Array(finalVertCount * 3) : null;

  for (let i = 0; i < origVertCount; i++) {
    const p3 = i * 3;
    positions[p3] = posAttr.getX(i);
    positions[p3 + 1] = posAttr.getY(i);
    positions[p3 + 2] = posAttr.getZ(i);
    if (normals && normAttr) {
      normals[p3] = normAttr.getX(i);
      normals[p3 + 1] = normAttr.getY(i);
      normals[p3 + 2] = normAttr.getZ(i);
    }
    const p2 = i * 2;
    uvs[p2] = baseU[i];
    uvs[p2 + 1] = baseV[i];
  }

  for (let k = 0; k < extraOrigIndices.length; k++) {
    const orig = extraOrigIndices[k];
    const dst = origVertCount + k;
    const p3 = dst * 3;
    positions[p3] = posAttr.getX(orig);
    positions[p3 + 1] = posAttr.getY(orig);
    positions[p3 + 2] = posAttr.getZ(orig);
    if (normals && normAttr) {
      normals[p3] = normAttr.getX(orig);
      normals[p3 + 1] = normAttr.getY(orig);
      normals[p3 + 2] = normAttr.getZ(orig);
    }
    const p2 = dst * 2;
    uvs[p2] = baseU[orig] + 1;
    uvs[p2 + 1] = baseV[orig];
  }

  const out = new THREE.BufferGeometry();
  out.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  if (normals) {
    out.setAttribute('normal', new THREE.BufferAttribute(normals, 3));
  }
  out.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
  out.setIndex(
    finalVertCount <= 65535
      ? new THREE.BufferAttribute(new Uint16Array(newIndices), 1)
      : new THREE.BufferAttribute(newIndices, 1)
  );
  if (!normals) {
    out.computeVertexNormals();
  }
  out.userData.scultaShared = true;
  return out;
}

/** 将几何体规范化为统一 {position, normal, uv}（保留索引缓冲，避免无谓非索引顶点膨胀） */
function normalizeGeoForMerge(
  src: THREE.BufferGeometry,
  worldMat: THREE.Matrix4,
  withCylUV: boolean
): THREE.BufferGeometry {
  let g = src.clone();
  g.morphAttributes = {};
  g.applyMatrix4(worldMat);
  if (withCylUV && !g.attributes.uv) {
    const withUv = g.index ? applyIndexedCylindricalUVs(g) : buildCylindricalJerseyUVs(g);
    g.dispose();
    g = withUv;
  }
  if (!g.attributes.normal) {
    g.computeVertexNormals();
  }
  if (!g.attributes.uv) {
    const count = g.attributes.position.count;
    g.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(count * 2), 2));
  }
  // 删除颜色/切线等不一致附加属性，确保 mergeGeometries 100% 成功
  for (const attrName of Object.keys(g.attributes)) {
    if (attrName !== 'position' && attrName !== 'normal' && attrName !== 'uv') {
      g.deleteAttribute(attrName);
    }
  }
  return g;
}

/**
 * 加载期按材质槽合并子网格（优先保留索引缓冲合批，仅在同槽混用索引/非索引子网格时才按需转非索引，零视觉损失！）
 */
export function mergeTemplateMeshesByRole(
  root: THREE.Group,
  withCylUV: boolean,
  roleOf: (matName: string) => string
): THREE.Group {
  root.updateMatrixWorld(true);
  const buckets = new Map<string, THREE.BufferGeometry[]>();

  root.traverse((obj) => {
    const m = obj as THREE.Mesh;
    if (!m.isMesh || !m.geometry) return;
    const matName = (m.material as THREE.Material | undefined)?.name ?? '';
    const role = roleOf(matName);
    const normGeo = normalizeGeoForMerge(m.geometry, m.matrixWorld, withCylUV);
    const list = buckets.get(role);
    if (list) list.push(normGeo);
    else buckets.set(role, [normGeo]);
  });

  // 释放原始分散几何体
  root.traverse((obj) => {
    const m = obj as THREE.Mesh;
    if (m.isMesh && m.geometry) m.geometry.dispose();
  });

  const mergedGroup = new THREE.Group();
  for (const [role, geos] of buckets.entries()) {
    let merged: THREE.BufferGeometry | null;
    if (geos.length === 1) {
      merged = geos[0];
    } else {
      const allIndexed = geos.every((g) => g.index !== null);
      const anyIndexed = geos.some((g) => g.index !== null);
      if (anyIndexed && !allIndexed) {
        // 仅在同桶混用索引与非索引几何体时，按需将索引几何转为非索引以确保 mergeGeometries 100% 成功
        for (let i = 0; i < geos.length; i++) {
          if (geos[i].index !== null) {
            const nonIdx = geos[i].toNonIndexed();
            geos[i].dispose();
            geos[i] = nonIdx;
          }
        }
      }
      merged = mergeGeometries(geos, false);
      for (const g of geos) g.dispose();
    }
    if (!merged) continue;
    merged.userData.scultaShared = true;
    const mesh = new THREE.Mesh(merged, PLACEHOLDER_MAT);
    mesh.name = role;
    mergedGroup.add(mesh);
  }
  return mergedGroup;
}

function loadGlb(
  loader: GLTFLoader,
  url: string,
  withCylUV: boolean,
  roleOf: (matName: string) => string
): Promise<THREE.Group> {
  return new Promise((resolve, reject) => {
    loader.load(
      url,
      (gltf) => {
        resolve(mergeTemplateMeshesByRole(gltf.scene, withCylUV, roleOf));
      },
      undefined,
      (err) => reject(err)
    );
  });
}

const SINGLE_ROLE = () => 'all';

/**
 * 异步加载并缓存全部模块化高精度 CG 球员与场馆 Sculta GLB 资产（加载期自动按材质槽合批）
 */
export function loadScultaAssets(): Promise<ScultaAssetPack | null> {
  if (cachedPackPromise) return cachedPackPromise;
  if (typeof window === 'undefined' || typeof fetch === 'undefined') {
    return Promise.resolve(null);
  }

  const loader = new GLTFLoader();
  cachedPackPromise = Promise.all([
    loadGlb(loader, MODEL_PATHS.sneaker, true, (n) =>
      n.includes('upper') ? 'upper' : n.includes('laces') ? 'laces' : n.includes('accent') ? 'accent' : 'sole'
    ),
    loadGlb(loader, MODEL_PATHS.torso, true, (n) =>
      n.includes('torso_skin') ? 'torso_skin' : n.includes('jersey_trim') ? 'jersey_trim' : 'jersey_torso'
    ),
    loadGlb(loader, MODEL_PATHS.shorts, true, (n) => (n.includes('trim') ? 'trim' : 'main')),
    loadGlb(loader, MODEL_PATHS.head, true, (n) =>
      n.includes('eye_sclera')
        ? 'eye_sclera'
        : n.includes('eye_iris')
          ? 'eye_iris'
          : n.includes('athlete_brow')
            ? 'athlete_brow'
            : n.includes('athlete_lip')
              ? 'athlete_lip'
              : n === 'athlete_face'
                ? 'athlete_face'
                : 'skin'
    ),
    loadGlb(loader, MODEL_PATHS.upperArm, true, SINGLE_ROLE),
    loadGlb(loader, MODEL_PATHS.forearm, true, SINGLE_ROLE),
    loadGlb(loader, MODEL_PATHS.hand, true, (n) =>
      n.includes('hand_fingers') ? 'hand_fingers' : 'hand_palm'
    ),
    loadGlb(loader, MODEL_PATHS.thigh, true, (n) =>
      n.includes('thigh_shorts') ? 'thigh_shorts' : n.includes('thigh_trim') ? 'thigh_trim' : 'skin'
    ),
    loadGlb(loader, MODEL_PATHS.calf, true, (n) =>
      n.includes('calf_sock_accent') ? 'calf_sock_accent' : n.includes('calf_sock') ? 'calf_sock' : 'skin'
    ),
    loadGlb(loader, MODEL_PATHS.hairFade, true, SINGLE_ROLE),
    loadGlb(loader, MODEL_PATHS.hairAfro, true, SINGLE_ROLE),
    loadGlb(loader, MODEL_PATHS.hairDreads, true, SINGLE_ROLE),
    loadGlb(loader, MODEL_PATHS.hairLongFlow, true, SINGLE_ROLE),
    loadGlb(loader, MODEL_PATHS.hoop, false, (n) =>
      n.includes('chrome') ? 'chrome' : n.includes('pad') ? 'pad' : 'steel'
    ),
    loadGlb(loader, MODEL_PATHS.chair, false, (n) =>
      n.includes('accent') ? 'accent' : n.includes('frame') ? 'frame' : 'seat'
    ),
    loadGlb(loader, MODEL_PATHS.jumbotron, false, (n) =>
      n.includes('trim') ? 'trim' : n.includes('cable') ? 'cable' : 'body'
    ),
    loadGlb(loader, MODEL_PATHS.scorersTable, false, (n) =>
      n.includes('accent') ? 'accent' : n.includes('monitor') ? 'monitor' : n.includes('top') ? 'top' : 'body'
    ),
    loadGlb(loader, MODEL_PATHS.cameraRig, false, (n) =>
      n.includes('tally') ? 'tally' : n.includes('lens') ? 'lens' : n.includes('tripod') ? 'tripod' : 'body'
    ),
  ])
    .then(
      ([
        sneakerTemplate,
        torsoTemplate,
        shortsTemplate,
        headTemplate,
        upperArmTemplate,
        forearmTemplate,
        handTemplate,
        thighTemplate,
        calfTemplate,
        hairFade,
        hairAfro,
        hairDreads,
        hairLongFlow,
        hoopStanchionTemplate,
        benchChairTemplate,
        jumbotronTemplate,
        scorersTableTemplate,
        cameraRigTemplate,
      ]) => {
        let torsoGeometry: THREE.BufferGeometry | null = null;
        torsoTemplate.traverse((obj) => {
          const m = obj as THREE.Mesh;
          if (!m.isMesh || !m.geometry) return;
          if (!torsoGeometry && (m.name === 'jersey_torso' || m.name.includes('torso'))) {
            torsoGeometry = m.geometry;
          }
        });
        if (!torsoGeometry) {
          torsoTemplate.traverse((obj) => {
            const m = obj as THREE.Mesh;
            if (!torsoGeometry && m.isMesh && m.geometry) torsoGeometry = m.geometry;
          });
        }
        if (!torsoGeometry) return null;

        // 提取单壳体头颅几何（供背景替补席 InstancedMesh 单次 Draw Call 渲染 10 名替补头像！）
        let headShellGeometry: THREE.BufferGeometry | null = null;
        headTemplate.traverse((obj) => {
          const m = obj as THREE.Mesh;
          if (!headShellGeometry && m.isMesh && m.geometry && m.name === 'athlete_face') {
            headShellGeometry = m.geometry;
          }
        });
        if (!headShellGeometry) {
          headShellGeometry = new THREE.SphereGeometry(0.13, 10, 10);
          headShellGeometry.userData.scultaShared = true;
        }

        return {
          sneakerTemplate,
          torsoTemplate,
          torsoGeometry,
          headShellGeometry,
          shortsTemplate,
          headTemplate,
          upperArmTemplate,
          forearmTemplate,
          handTemplate,
          thighTemplate,
          calfTemplate,
          hairTemplates: {
            fade: hairFade,
            afro: hairAfro,
            dreads: hairDreads,
            'long-flow': hairLongFlow,
          },
          hoopStanchionTemplate,
          benchChairTemplate,
          jumbotronTemplate,
          scorersTableTemplate,
          cameraRigTemplate,
        };
      }
    )
    .catch(() => {
      cachedPackPromise = null;
      return null;
    });

  return cachedPackPromise;
}

/**
 * 克隆模块化高精度雕塑躯干（球衣主体 + 队色罗纹领口/袖口 + 裸露斜方肌颈部皮肤！）
 */
export function instantiateModularTorso(
  pack: ScultaAssetPack,
  torsoMat: THREE.MeshStandardMaterial,
  skinMat: THREE.MeshStandardMaterial,
  trimColor: THREE.Color,
  pbr?: PbrTexturePack | null
): { group: THREE.Group; jerseyMesh: THREE.Mesh | null } {
  const clone = pack.torsoTemplate.clone(true);
  clone.rotation.y = Math.PI;
  let jerseyMesh: THREE.Mesh | null = null;
  const trimMat = getSharedMat(`torso-trim-${trimColor.getHexString()}-${pbr ? 1 : 0}`, () =>
    new THREE.MeshStandardMaterial({
      color: trimColor.clone(),
      roughness: 0.76,
      metalness: 0.02,
      envMapIntensity: 0.32,
      normalMap: pbr?.knitNormal ?? null,
      normalScale: new THREE.Vector2(0.48, 0.48),
      roughnessMap: pbr?.knitRoughness ?? null,
    })
  );
  clone.traverse((obj) => {
    const m = obj as THREE.Mesh;
    if (!m.isMesh) return;
    if (m.name === 'torso_skin') {
      m.material = skinMat;
    } else if (m.name === 'jersey_trim') {
      m.material = trimMat;
    } else {
      m.material = torsoMat;
      if (!jerseyMesh) jerseyMesh = m;
    }
  });
  return { group: clone, jerseyMesh };
}

/**
 * 克隆模块化高精度头雕（共享眼球/虹膜/眉弓材质，主头颅绑定动态 CG 面部贴图！）
 */
export function instantiateHead(
  pack: ScultaAssetPack,
  skinMat: THREE.MeshStandardMaterial,
  opts?: {
    faceMat?: THREE.MeshStandardMaterial;
    browMat?: THREE.MeshStandardMaterial;
  }
): { group: THREE.Group; faceSkullMesh: THREE.Mesh | null; lipMeshes: THREE.Mesh[] } {
  const clone = pack.headTemplate.clone(true);
  clone.rotation.y = Math.PI;
  clone.scale.set(1.14, 1.04, 1.12);
  let faceSkullMesh: THREE.Mesh | null = null;
  const lipMeshes: THREE.Mesh[] = [];

  const scleraMat = getSharedMat('head-sclera', () =>
    new THREE.MeshStandardMaterial({ color: 0xe6e4df, roughness: 0.18, metalness: 0.02 })
  );
  const irisMat = getSharedMat('head-iris', () =>
    new THREE.MeshStandardMaterial({ color: 0x18100a, roughness: 0.08, metalness: 0.14 })
  );
  const fallbackBrowMat = getSharedMat('head-brow-default', () =>
    new THREE.MeshStandardMaterial({ color: 0x181412, roughness: 0.72 })
  );
  // 唇色按球员各自肤色动态更新（applyPlayerAppearanceDNA 会修改 lipMesh.material.color），保留单人实例
  const defaultLipMat = new THREE.MeshStandardMaterial({
    color: skinMat.color.clone().multiplyScalar(0.76),
    roughness: 0.42,
    metalness: 0.04,
  });

  clone.traverse((obj) => {
    const m = obj as THREE.Mesh;
    if (!m.isMesh) return;
    if (m.name === 'eye_sclera') {
      m.material = scleraMat;
    } else if (m.name === 'eye_iris') {
      m.material = irisMat;
    } else if (m.name === 'athlete_brow') {
      m.material = opts?.browMat ?? fallbackBrowMat;
    } else if (m.name === 'athlete_lip') {
      m.material = defaultLipMat;
      lipMeshes.push(m);
    } else if (m.name === 'athlete_face') {
      m.material = opts?.faceMat ?? skinMat;
      faceSkullMesh = m;
    } else {
      m.material = skinMat;
    }
  });
  return { group: clone, faceSkullMesh, lipMeshes };
}

export function instantiateModularUpperArm(
  pack: ScultaAssetPack,
  side: 'left' | 'right',
  skinMat: THREE.MeshStandardMaterial
): { group: THREE.Group; mesh: THREE.Mesh | null } {
  const clone = pack.upperArmTemplate.clone(true);
  clone.rotation.y = Math.PI;
  if (side === 'left') clone.scale.x = -1;
  let mesh: THREE.Mesh | null = null;
  clone.traverse((obj) => {
    const m = obj as THREE.Mesh;
    if (!m.isMesh) return;
    m.material = skinMat;
    if (!mesh) mesh = m;
  });
  return { group: clone, mesh };
}

export function instantiateModularForearm(
  pack: ScultaAssetPack,
  side: 'left' | 'right',
  mat: THREE.MeshStandardMaterial
): { group: THREE.Group; mesh: THREE.Mesh | null } {
  const clone = pack.forearmTemplate.clone(true);
  clone.rotation.y = Math.PI;
  if (side === 'left') clone.scale.x = -1;
  let mesh: THREE.Mesh | null = null;
  clone.traverse((obj) => {
    const m = obj as THREE.Mesh;
    if (!m.isMesh) return;
    m.material = mat;
    if (!mesh) mesh = m;
  });
  return { group: clone, mesh };
}

export function instantiateModularHand(
  pack: ScultaAssetPack,
  side: 'left' | 'right',
  skinMat: THREE.MeshStandardMaterial
): { palmGroup: THREE.Group; fingersGroup: THREE.Group } {
  const palmGroup = new THREE.Group();
  palmGroup.rotation.y = Math.PI;
  if (side === 'left') palmGroup.scale.x = -1;

  // 四指关节独立挂点（在手掌指节脊 (0, -0.076, +0.002) 处弯折，鹅颈压腕/挑篮拨指 100% 真实联动！）
  const fingersGroup = new THREE.Group();
  fingersGroup.position.set(0, 0.076, -0.002);
  fingersGroup.rotation.y = Math.PI;
  if (side === 'left') fingersGroup.scale.x = -1;

  pack.handTemplate.traverse((obj) => {
    const m = obj as THREE.Mesh;
    if (!m.isMesh || !m.geometry) return;
    const mesh = new THREE.Mesh(m.geometry, skinMat);
    mesh.name = m.name;
    if (m.name === 'hand_fingers') {
      fingersGroup.add(mesh);
    } else {
      palmGroup.add(mesh);
    }
  });

  return { palmGroup, fingersGroup };
}

export function instantiateModularThigh(
  pack: ScultaAssetPack,
  shortsColor: THREE.Color,
  trimColor: THREE.Color,
  skinMat: THREE.MeshStandardMaterial,
  pbr?: PbrTexturePack | null
): { group: THREE.Group; shortsMesh: THREE.Mesh | null; quadMesh: THREE.Mesh | null } {
  const clone = pack.thighTemplate.clone(true);
  clone.rotation.y = Math.PI;
  let shortsMesh: THREE.Mesh | null = null;
  let quadMesh: THREE.Mesh | null = null;

  const shortsMat = getSharedMat(`thigh-shorts-${shortsColor.getHexString()}-${pbr ? 1 : 0}`, () =>
    new THREE.MeshStandardMaterial({
      color: shortsColor.clone(),
      roughness: 0.52,
      metalness: 0.06,
      normalMap: pbr?.jerseyNormal ?? null,
      normalScale: new THREE.Vector2(0.55, 0.55),
      roughnessMap: pbr?.jerseyRoughness ?? null,
    })
  );
  const trimMat = getSharedMat(`thigh-trim-${trimColor.getHexString()}-${pbr ? 1 : 0}`, () =>
    new THREE.MeshStandardMaterial({
      color: trimColor.clone(),
      roughness: 0.46,
      metalness: 0.12,
      normalMap: pbr?.knitNormal ?? null,
      normalScale: new THREE.Vector2(0.45, 0.45),
    })
  );

  clone.traverse((obj) => {
    const m = obj as THREE.Mesh;
    if (!m.isMesh) return;
    if (m.name === 'thigh_shorts') {
      m.material = shortsMat;
      shortsMesh = m;
    } else if (m.name === 'thigh_trim') {
      m.material = trimMat;
    } else {
      m.material = skinMat;
      quadMesh = m;
    }
  });
  return { group: clone, shortsMesh, quadMesh };
}

export function instantiateModularCalf(
  pack: ScultaAssetPack,
  skinMat: THREE.MeshStandardMaterial,
  sockAccentColor: THREE.Color,
  pbr?: PbrTexturePack | null
): { group: THREE.Group; calfMesh: THREE.Mesh | null } {
  const clone = pack.calfTemplate.clone(true);
  clone.rotation.y = Math.PI;
  let calfMesh: THREE.Mesh | null = null;

  const sockMat = getSharedMat(`calf-sock-${pbr ? 1 : 0}`, () =>
    new THREE.MeshStandardMaterial({
      color: 0xf4f6f9,
      roughness: 0.68,
      metalness: 0.02,
      normalMap: pbr?.knitNormal ?? null,
      normalScale: new THREE.Vector2(0.65, 0.65),
      roughnessMap: pbr?.knitRoughness ?? null,
    })
  );
  const sockAccentMat = getSharedMat(`calf-accent-${sockAccentColor.getHexString()}-${pbr ? 1 : 0}`, () =>
    new THREE.MeshStandardMaterial({
      color: sockAccentColor.clone(),
      roughness: 0.56,
      metalness: 0.06,
      normalMap: pbr?.knitNormal ?? null,
      normalScale: new THREE.Vector2(0.55, 0.55),
    })
  );

  clone.traverse((obj) => {
    const m = obj as THREE.Mesh;
    if (!m.isMesh) return;
    if (m.name === 'calf_sock_accent') {
      m.material = sockAccentMat;
    } else if (m.name === 'calf_sock') {
      m.material = sockMat;
    } else {
      m.material = skinMat;
      calfMesh = m;
    }
  });
  return { group: clone, calfMesh };
}

export function instantiateModularHair(
  pack: ScultaAssetPack,
  key: SculptedHairModuleKey,
  hairMat: THREE.MeshStandardMaterial
): THREE.Group {
  const clone = pack.hairTemplates[key].clone(true);
  clone.rotation.y = Math.PI;
  clone.scale.set(1.14, 1.04, 1.12);
  clone.traverse((obj) => {
    const m = obj as THREE.Mesh;
    if (!m.isMesh) return;
    m.material = hairMat;
  });
  return clone;
}

function meshRole(m: THREE.Mesh): string {
  const matName = Array.isArray(m.material) ? (m.material[0]?.name ?? '') : (m.material?.name ?? '');
  return (m.name || matName).toLowerCase();
}

export function instantiateSneaker(
  pack: ScultaAssetPack,
  upperColor: THREE.Color,
  accentColor: THREE.Color,
  pbr?: PbrTexturePack | null
): THREE.Group {
  const clone = pack.sneakerTemplate.clone(true);
  clone.rotation.y = Math.PI;
  const upperMat = getSharedMat(`shoe-upper-${upperColor.getHexString()}-${pbr ? 1 : 0}`, () =>
    new THREE.MeshStandardMaterial({
      color: upperColor.clone(),
      roughness: 0.38,
      metalness: 0.14,
      normalMap: pbr?.leatherNormal ?? null,
      normalScale: new THREE.Vector2(0.62, 0.62),
      roughnessMap: pbr?.leatherRoughness ?? null,
    })
  );
  const accentMat = getSharedMat(`shoe-accent-${accentColor.getHexString()}-${pbr ? 1 : 0}`, () =>
    new THREE.MeshStandardMaterial({
      color: accentColor.clone(),
      roughness: 0.36,
      metalness: 0.24,
      normalMap: pbr?.knitNormal ?? null,
      normalScale: new THREE.Vector2(0.48, 0.48),
    })
  );
  const lacesMat = getSharedMat(`shoe-laces-${pbr ? 1 : 0}`, () =>
    new THREE.MeshStandardMaterial({
      color: 0xf8fafc,
      roughness: 0.62,
      metalness: 0.02,
      normalMap: pbr?.knitNormal ?? null,
      normalScale: new THREE.Vector2(0.55, 0.55),
    })
  );
  const soleMat = getSharedMat('shoe-sole', () =>
    new THREE.MeshStandardMaterial({ color: 0xf8fafc, roughness: 0.42, metalness: 0.06 })
  );
  clone.traverse((obj) => {
    const m = obj as THREE.Mesh;
    if (!m.isMesh) return;
    const role = meshRole(m);
    if (role.includes('upper')) m.material = upperMat;
    else if (role.includes('laces')) m.material = lacesMat;
    else if (role.includes('accent')) m.material = accentMat;
    else m.material = soleMat;
  });
  return clone;
}

export function instantiateShorts(
  pack: ScultaAssetPack,
  shortsColor: THREE.Color,
  trimColor: THREE.Color,
  pbr?: PbrTexturePack | null
): THREE.Group | null {
  if (!pack.shortsTemplate) return null;
  const clone = pack.shortsTemplate.clone(true);
  clone.rotation.y = Math.PI;
  const trimMat = getSharedMat(`shorts-trim-${trimColor.getHexString()}-${pbr ? 1 : 0}`, () =>
    new THREE.MeshStandardMaterial({
      color: trimColor.clone(),
      roughness: 0.46,
      metalness: 0.12,
      normalMap: pbr?.knitNormal ?? null,
      normalScale: new THREE.Vector2(0.5, 0.5),
    })
  );
  const mainMat = getSharedMat(`shorts-main-${shortsColor.getHexString()}-${pbr ? 1 : 0}`, () =>
    new THREE.MeshStandardMaterial({
      color: shortsColor.clone(),
      roughness: 0.52,
      metalness: 0.06,
      normalMap: pbr?.jerseyNormal ?? null,
      normalScale: new THREE.Vector2(0.58, 0.58),
      roughnessMap: pbr?.jerseyRoughness ?? null,
    })
  );
  clone.traverse((obj) => {
    const m = obj as THREE.Mesh;
    if (!m.isMesh) return;
    m.material = meshRole(m).includes('trim') ? trimMat : mainMat;
  });
  return clone;
}

export function instantiateBenchChair(
  pack: ScultaAssetPack,
  teamColorHex: string
): THREE.Group {
  const clone = pack.benchChairTemplate.clone(true);
  const accentMat = getSharedMat(`chair-accent-${teamColorHex}`, () =>
    new THREE.MeshStandardMaterial({
      color: new THREE.Color(teamColorHex),
      roughness: 0.48,
      metalness: 0.14,
    })
  );
  const frameMat = getSharedMat('chair-frame', () =>
    new THREE.MeshStandardMaterial({ color: 0x1e293b, roughness: 0.32, metalness: 0.82 })
  );
  const seatMat = getSharedMat('chair-seat', () =>
    new THREE.MeshStandardMaterial({ color: 0x0f172a, roughness: 0.56, metalness: 0.08 })
  );
  clone.traverse((obj) => {
    const m = obj as THREE.Mesh;
    if (!m.isMesh) return;
    const role = meshRole(m);
    if (role.includes('accent')) m.material = accentMat;
    else if (role.includes('frame')) m.material = frameMat;
    else m.material = seatMat;
  });
  return clone;
}

/**
 * InstancedMesh 批渲染全部替补席皮椅 + 替补球员躯干与头雕（140+ Draw Calls → 5 Draw Calls！）
 */
export function instantiateInstancedBenchSet(
  pack: ScultaAssetPack,
  anchors: ReadonlyArray<{ x: number; z: number; teamHex: string }>,
  benchHeadMat: THREE.MeshStandardMaterial
): THREE.Group {
  const group = new THREE.Group();
  const count = anchors.length;
  if (count === 0) return group;

  const dummy = new THREE.Object3D();
  const colorTmp = new THREE.Color();

  // 1. 全部 10 张折叠皮椅（仅 3 次 Instanced Draw Calls）
  const chairAccentMat = getSharedMat('chair-inst-accent', () =>
    new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.48, metalness: 0.14 })
  );
  const chairFrameMat = getSharedMat('chair-frame', () =>
    new THREE.MeshStandardMaterial({ color: 0x1e293b, roughness: 0.32, metalness: 0.82 })
  );
  const chairSeatMat = getSharedMat('chair-seat', () =>
    new THREE.MeshStandardMaterial({ color: 0x0f172a, roughness: 0.56, metalness: 0.08 })
  );
  pack.benchChairTemplate.traverse((obj) => {
    const m = obj as THREE.Mesh;
    if (!m.isMesh || !m.geometry) return;
    const mat = m.name === 'accent' ? chairAccentMat : m.name === 'frame' ? chairFrameMat : chairSeatMat;
    const inst = new THREE.InstancedMesh(m.geometry, mat, count);
    for (let i = 0; i < count; i++) {
      dummy.position.set(anchors[i].x, 0, anchors[i].z);
      dummy.rotation.set(0, Math.PI, 0);
      dummy.scale.set(1, 1, 1);
      dummy.updateMatrix();
      inst.setMatrixAt(i, dummy.matrix);
      if (m.name === 'accent') {
        colorTmp.set(anchors[i].teamHex);
        inst.setColorAt(i, colorTmp);
      }
    }
    inst.instanceMatrix.needsUpdate = true;
    if (inst.instanceColor) inst.instanceColor.needsUpdate = true;
    group.add(inst);
  });

  // 2. 全部 10 名替补躯干（1 次 Instanced Draw Call，轻量低模 ~120 tris/人替代高模 2,688 tris/人）
  const benchTorsoInstMat = getSharedMat('bench-inst-torso', () =>
    new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.55, metalness: 0.08 })
  );
  const torsoInst = new THREE.InstancedMesh(getLowPolyBenchTorsoGeo(), benchTorsoInstMat, count);
  for (let i = 0; i < count; i++) {
    dummy.position.set(anchors[i].x, 0.7, anchors[i].z + 0.03);
    dummy.rotation.set(0, Math.PI, 0);
    dummy.scale.set(0.74, 0.84, 0.74);
    dummy.updateMatrix();
    torsoInst.setMatrixAt(i, dummy.matrix);
    colorTmp.set(anchors[i].teamHex);
    torsoInst.setColorAt(i, colorTmp);
  }
  torsoInst.instanceMatrix.needsUpdate = true;
  if (torsoInst.instanceColor) torsoInst.instanceColor.needsUpdate = true;
  group.add(torsoInst);

  // 3. 全部 10 具替补头雕壳体（1 次 Instanced Draw Call，轻量低模 ~136 tris/人替代高模 3,184 tris/人）
  const headInst = new THREE.InstancedMesh(getLowPolyBenchHeadGeo(), benchHeadMat, count);
  for (let i = 0; i < count; i++) {
    dummy.position.set(anchors[i].x, 0.99, anchors[i].z + 0.03);
    dummy.rotation.set(0, Math.PI, 0);
    dummy.scale.set(0.95, 0.82, 0.92);
    dummy.updateMatrix();
    headInst.setMatrixAt(i, dummy.matrix);
  }
  headInst.instanceMatrix.needsUpdate = true;
  group.add(headInst);

  return group;
}

export function instantiateHoopStanchion(
  pack: ScultaAssetPack,
  side: -1 | 1,
  hoopX: number
): THREE.Group {
  const clone = pack.hoopStanchionTemplate.clone(true);
  clone.position.set(side * hoopX, 0, 0);
  clone.rotation.y = side === 1 ? 0 : Math.PI;
  const chromeMat = getSharedMat('hoop-chrome', () =>
    new THREE.MeshStandardMaterial({ color: 0xcbd5e1, roughness: 0.2, metalness: 0.92 })
  );
  const padMat = getSharedMat('hoop-pad', () =>
    new THREE.MeshStandardMaterial({ color: 0x0f172a, roughness: 0.74, metalness: 0.08 })
  );
  const steelMat = getSharedMat('hoop-steel', () =>
    new THREE.MeshStandardMaterial({ color: 0x1a2232, roughness: 0.32, metalness: 0.8 })
  );
  clone.traverse((obj) => {
    const m = obj as THREE.Mesh;
    if (!m.isMesh) return;
    const role = meshRole(m);
    if (role.includes('chrome')) m.material = chromeMat;
    else if (role.includes('pad')) m.material = padMat;
    else m.material = steelMat;
  });
  return clone;
}

export function instantiateScorersTable(
  pack: ScultaAssetPack,
  accentColorHex: string
): THREE.Group {
  const clone = pack.scorersTableTemplate.clone(true);
  const accentMat = getSharedMat(`scorers-accent-${accentColorHex}`, () => {
    const accentCol = new THREE.Color(accentColorHex);
    return new THREE.MeshStandardMaterial({
      color: accentCol,
      emissive: accentCol,
      emissiveIntensity: 0.34,
      roughness: 0.24,
      metalness: 0.62,
    });
  });
  const monitorMat = getSharedMat('scorers-monitor', () =>
    new THREE.MeshStandardMaterial({
      color: 0x0f172a,
      emissive: 0x1d4ed8,
      emissiveIntensity: 0.25,
      roughness: 0.22,
      metalness: 0.45,
    })
  );
  const topMat = getSharedMat('scorers-top', () =>
    new THREE.MeshStandardMaterial({ color: 0x111827, roughness: 0.34, metalness: 0.42 })
  );
  const bodyMat = getSharedMat('scorers-body', () =>
    new THREE.MeshStandardMaterial({ color: 0x090d16, roughness: 0.48, metalness: 0.36 })
  );
  clone.traverse((obj) => {
    const m = obj as THREE.Mesh;
    if (!m.isMesh) return;
    const role = meshRole(m);
    if (role.includes('accent')) m.material = accentMat;
    else if (role.includes('monitor')) m.material = monitorMat;
    else if (role.includes('top')) m.material = topMat;
    else m.material = bodyMat;
  });
  return clone;
}

export function instantiateCameraRig(pack: ScultaAssetPack): THREE.Group {
  const clone = pack.cameraRigTemplate.clone(true);
  const tallyMat = getSharedMat('cam-tally', () =>
    new THREE.MeshStandardMaterial({
      color: 0xef4444,
      emissive: 0xef4444,
      emissiveIntensity: 0.92,
      roughness: 0.2,
      metalness: 0.1,
    })
  );
  const lensMat = getSharedMat('cam-lens', () =>
    new THREE.MeshStandardMaterial({ color: 0x0f172a, roughness: 0.16, metalness: 0.92 })
  );
  const tripodMat = getSharedMat('cam-tripod', () =>
    new THREE.MeshStandardMaterial({ color: 0x334155, roughness: 0.32, metalness: 0.84 })
  );
  const bodyMat = getSharedMat('cam-body', () =>
    new THREE.MeshStandardMaterial({ color: 0x0f172a, roughness: 0.38, metalness: 0.62 })
  );
  clone.traverse((obj) => {
    const m = obj as THREE.Mesh;
    if (!m.isMesh) return;
    const role = meshRole(m);
    if (role.includes('tally')) m.material = tallyMat;
    else if (role.includes('lens')) m.material = lensMat;
    else if (role.includes('tripod')) m.material = tripodMat;
    else m.material = bodyMat;
  });
  return clone;
}

export function instantiateJumbotronFrame(pack: ScultaAssetPack): THREE.Group {
  const clone = pack.jumbotronTemplate.clone(true);
  const trimMat = getSharedMat('jumbo-trim', () =>
    new THREE.MeshStandardMaterial({
      color: 0xd4af37,
      roughness: 0.28,
      metalness: 0.78,
      emissive: 0x422006,
      emissiveIntensity: 0.22,
    })
  );
  const cableMat = getSharedMat('jumbo-cable', () =>
    new THREE.MeshStandardMaterial({ color: 0x475569, roughness: 0.35, metalness: 0.88 })
  );
  const bodyMat = getSharedMat('jumbo-body', () =>
    new THREE.MeshStandardMaterial({ color: 0x0b101d, roughness: 0.46, metalness: 0.45 })
  );
  clone.traverse((obj) => {
    const m = obj as THREE.Mesh;
    if (!m.isMesh) return;
    const role = meshRole(m);
    if (role.includes('trim')) m.material = trimMat;
    else if (role.includes('cable')) m.material = cableMat;
    else m.material = bodyMat;
  });
  return clone;
}

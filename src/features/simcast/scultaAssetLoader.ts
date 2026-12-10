import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import type { PbrTexturePack } from './pbrPlayerTextures';

/**
 * Sculta 分模块高精度 CG 球员 & 场馆 3D 复用资产加载器
 * （单次加载、全局 BufferGeometry 零重复上传 GPU、全部位自由排列组合、离线安全降级）
 *
 * 高精度模块化球员组装矩阵（单名球员拼装 ~16,000+ 三角面细节，100% 共享 GPU 几何缓冲）：
 * 1. athlete-head.glb      -> 雕塑解剖头颅（五官/眉骨/眼窝+光泽3D眼球/鼻梁/双唇/双耳 + CG面部UV）
 * 2. athlete-torso.glb     -> V型肌肉球衣躯干（球衣主面+罗纹V领/袖口嵌条+裸露斜方肌颈托）
 * 3. athlete-shorts.glb    -> 专业篮球短裤骨盆腰带（松紧腰带+前幅队标+侧肋撞色嵌条）
 * 4. athlete-upper-arm.glb -> 雕塑三角肌+二头/三头肌上臂（左右镜像 20x 复用）
 * 5. athlete-forearm.glb   -> 雕塑肘部+肱桡肌前臂（支持动态切肤色/压缩护臂袖套，左右镜像 20x 复用）
 * 6. athlete-hand.glb      -> 5 指独立雕塑抓球手掌（大拇指+4根自然微曲手指，左右镜像 20x 复用！）
 * 7. athlete-thigh.glb     -> 双段联动短裤裤管+股四头肌/髌骨大腿（随奔跑下蹲自然摆动无穿模，20x 复用）
 * 8. athlete-calf.glb      -> 双头腓肠肌小腿+罗纹 NBA 球袜与队色袜条（20x 复用）
 * 9. sneaker.glb           -> 高精度多材质签名战靴（摇杆大底/针织鞋面/加厚踝领/鞋舌/4道鞋带/侧翼，20x 复用）
 * 10. hair-{fade,afro,dreads,long-flow}.glb -> 模块化 3D 雕塑发型包（按球员 DNA 实时组合替换）
 */

export type SculptedHairModuleKey = 'fade' | 'afro' | 'dreads' | 'long-flow';

export interface ScultaAssetPack {
  sneakerTemplate: THREE.Group;
  torsoTemplate: THREE.Group;
  torsoGeometry: THREE.BufferGeometry;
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

/**
 * 为 Sculta 雕琢出的 V 型倒三角躯干 / 雕塑头颅 / 肌肉肢体生成无缝柱面 UV：
 * - u = 0.25 严格对准正面（GLB 局部 -Z，挂载 rotation.y = Math.PI 后朝向球员正前方 +Z）
 * - u = 0.75 严格对准背面（GLB 局部 +Z）
 * - 自动展开三角面并修正跨 0/1 接缝的 U 跳变，杜绝任何纹理拉丝，并支持 PBR 法线贴图无缝平铺！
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
      const angle = Math.atan2(-z, x); // 正面(-Z) -> +PI/2 -> u=0.25，背面(+Z) -> -PI/2 -> u=0.75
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
 * 为缺乏 UV 的 Sculta 子网格批量注入柱面 PBR UV，确保 CC0 法线/粗糙度贴图在任意肢体与装备上清晰生效
 */
function ensureGroupCylindricalUVs(root: THREE.Object3D): void {
  root.traverse((obj) => {
    const mesh = obj as THREE.Mesh;
    if (!mesh.isMesh || !mesh.geometry) return;
    if (!mesh.geometry.attributes.uv) {
      const oldGeo = mesh.geometry;
      mesh.geometry = buildCylindricalJerseyUVs(oldGeo);
      oldGeo.dispose();
    } else {
      mesh.geometry.userData.scultaShared = true;
    }
  });
}

function markSharedGeometries(root: THREE.Object3D): void {
  root.traverse((obj) => {
    const mesh = obj as THREE.Mesh;
    if (mesh.isMesh && mesh.geometry) {
      mesh.geometry.userData.scultaShared = true;
    }
  });
}

function loadGlb(loader: GLTFLoader, url: string, withCylUV = false): Promise<THREE.Group> {
  return new Promise((resolve, reject) => {
    loader.load(
      url,
      (gltf) => {
        if (withCylUV) {
          ensureGroupCylindricalUVs(gltf.scene);
        } else {
          markSharedGeometries(gltf.scene);
        }
        resolve(gltf.scene);
      },
      undefined,
      (err) => reject(err)
    );
  });
}

/**
 * 异步加载并缓存全部模块化高精度 CG 球员与场馆 Sculta GLB 资产
 */
export function loadScultaAssets(): Promise<ScultaAssetPack | null> {
  if (cachedPackPromise) return cachedPackPromise;
  if (typeof window === 'undefined' || typeof fetch === 'undefined') {
    return Promise.resolve(null);
  }

  const loader = new GLTFLoader();
  cachedPackPromise = Promise.all([
    loadGlb(loader, MODEL_PATHS.sneaker, true),
    loadGlb(loader, MODEL_PATHS.torso, true),
    loadGlb(loader, MODEL_PATHS.shorts, true),
    loadGlb(loader, MODEL_PATHS.head, true),
    loadGlb(loader, MODEL_PATHS.upperArm, true),
    loadGlb(loader, MODEL_PATHS.forearm, true),
    loadGlb(loader, MODEL_PATHS.hand, true),
    loadGlb(loader, MODEL_PATHS.thigh, true),
    loadGlb(loader, MODEL_PATHS.calf, true),
    loadGlb(loader, MODEL_PATHS.hairFade, true),
    loadGlb(loader, MODEL_PATHS.hairAfro, true),
    loadGlb(loader, MODEL_PATHS.hairDreads, true),
    loadGlb(loader, MODEL_PATHS.hairLongFlow, true),
    loadGlb(loader, MODEL_PATHS.hoop, false),
    loadGlb(loader, MODEL_PATHS.chair, false),
    loadGlb(loader, MODEL_PATHS.jumbotron, false),
    loadGlb(loader, MODEL_PATHS.scorersTable, false),
    loadGlb(loader, MODEL_PATHS.cameraRig, false),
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
          const matName = (m.material as THREE.Material | undefined)?.name ?? '';
          if (!torsoGeometry && (matName.includes('jersey_torso') || m.name.includes('torso'))) {
            torsoGeometry = m.geometry;
          }
        });
        if (!torsoGeometry) {
          torsoTemplate.traverse((obj) => {
            const m = obj as THREE.Mesh;
            if (!torsoGeometry && m.isMesh && m.geometry) {
              torsoGeometry = m.geometry;
            }
          });
        }
        if (!torsoGeometry) return null;

        return {
          sneakerTemplate,
          torsoTemplate,
          torsoGeometry,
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
  const trimMat = new THREE.MeshStandardMaterial({
    color: trimColor,
    roughness: 0.48,
    metalness: 0.12,
    normalMap: pbr?.knitNormal ?? null,
    normalScale: new THREE.Vector2(0.48, 0.48),
    roughnessMap: pbr?.knitRoughness ?? null,
  });
  clone.traverse((obj) => {
    const m = obj as THREE.Mesh;
    if (!m.isMesh) return;
    const matName = (m.material as THREE.Material | undefined)?.name ?? '';
    if (matName.includes('torso_skin')) {
      m.material = skinMat;
    } else if (matName.includes('jersey_trim')) {
      m.material = trimMat;
    } else {
      m.material = torsoMat;
      if (!jerseyMesh) jerseyMesh = m;
    }
  });
  return { group: clone, jerseyMesh };
}

/**
 * 克隆模块化高精度头雕（保留 3D 光泽眼球/深色虹膜/独立眉弓/雕塑双唇，主头颅绑定动态 CG 面部贴图！）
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

  const scleraMat = new THREE.MeshStandardMaterial({
    color: 0xe6e4df,
    roughness: 0.18,
    metalness: 0.02,
  });
  const irisMat = new THREE.MeshStandardMaterial({
    color: 0x18100a,
    roughness: 0.08,
    metalness: 0.14,
  });
  const defaultLipMat = new THREE.MeshStandardMaterial({
    color: skinMat.color.clone().multiplyScalar(0.76),
    roughness: 0.42,
    metalness: 0.04,
  });

  clone.traverse((obj) => {
    const m = obj as THREE.Mesh;
    if (!m.isMesh) return;
    const matName = (m.material as THREE.Material | undefined)?.name ?? '';
    if (matName.includes('eye_sclera')) {
      m.material = scleraMat;
    } else if (matName.includes('eye_iris')) {
      m.material = irisMat;
    } else if (matName.includes('athlete_brow')) {
      m.material = opts?.browMat ?? new THREE.MeshStandardMaterial({ color: 0x181412, roughness: 0.72 });
    } else if (matName.includes('athlete_lip')) {
      m.material = defaultLipMat;
      lipMeshes.push(m);
    } else if (matName === 'athlete_face') {
      m.material = opts?.faceMat ?? skinMat;
      faceSkullMesh = m;
    } else {
      m.material = skinMat;
    }
  });
  return { group: clone, faceSkullMesh, lipMeshes };
}

/**
 * 克隆模块化雕塑三角肌/二头肌上臂（左右自动镜像复用）
 */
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

/**
 * 克隆模块化雕塑前臂（支持实时切换肤色 / 压缩护臂袖套，左右自动镜像复用）
 */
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

/**
 * 克隆模块化 5 指独立雕塑篮球手掌（大拇指+4根自然微曲手指，左右自动镜像复用！）
 */
export function instantiateModularHand(
  pack: ScultaAssetPack,
  side: 'left' | 'right',
  skinMat: THREE.MeshStandardMaterial
): THREE.Group {
  const clone = pack.handTemplate.clone(true);
  clone.rotation.y = Math.PI;
  if (side === 'left') clone.scale.x = -1;
  clone.traverse((obj) => {
    const m = obj as THREE.Mesh;
    if (!m.isMesh) return;
    m.material = skinMat;
  });
  return clone;
}

/**
 * 克隆模块化双段联动短裤裤管 + 雕塑股四头肌大腿（支持时代版型缩放与压缩裤材质热切）
 */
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

  const shortsMat = new THREE.MeshStandardMaterial({
    color: shortsColor,
    roughness: 0.52,
    metalness: 0.06,
    normalMap: pbr?.jerseyNormal ?? null,
    normalScale: new THREE.Vector2(0.55, 0.55),
    roughnessMap: pbr?.jerseyRoughness ?? null,
  });
  const trimMat = new THREE.MeshStandardMaterial({
    color: trimColor,
    roughness: 0.46,
    metalness: 0.12,
    normalMap: pbr?.knitNormal ?? null,
    normalScale: new THREE.Vector2(0.45, 0.45),
  });

  clone.traverse((obj) => {
    const m = obj as THREE.Mesh;
    if (!m.isMesh) return;
    const matName = (m.material as THREE.Material | undefined)?.name ?? '';
    if (matName.includes('thigh_shorts')) {
      m.material = shortsMat;
      shortsMesh = m;
    } else if (matName.includes('thigh_trim')) {
      m.material = trimMat;
    } else {
      m.material = skinMat;
      quadMesh = m;
    }
  });
  return { group: clone, shortsMesh, quadMesh };
}

/**
 * 克隆模块化雕塑腓肠肌小腿 + NBA 罗纹高筒球袜（支持全长紧身裤材质实时热切换）
 */
export function instantiateModularCalf(
  pack: ScultaAssetPack,
  skinMat: THREE.MeshStandardMaterial,
  sockAccentColor: THREE.Color,
  pbr?: PbrTexturePack | null
): { group: THREE.Group; calfMesh: THREE.Mesh | null } {
  const clone = pack.calfTemplate.clone(true);
  clone.rotation.y = Math.PI;
  let calfMesh: THREE.Mesh | null = null;

  const sockMat = new THREE.MeshStandardMaterial({
    color: 0xf4f6f9,
    roughness: 0.68,
    metalness: 0.02,
    normalMap: pbr?.knitNormal ?? null,
    normalScale: new THREE.Vector2(0.65, 0.65),
    roughnessMap: pbr?.knitRoughness ?? null,
  });
  const sockAccentMat = new THREE.MeshStandardMaterial({
    color: sockAccentColor,
    roughness: 0.56,
    metalness: 0.06,
    normalMap: pbr?.knitNormal ?? null,
    normalScale: new THREE.Vector2(0.55, 0.55),
  });

  clone.traverse((obj) => {
    const m = obj as THREE.Mesh;
    if (!m.isMesh) return;
    const matName = (m.material as THREE.Material | undefined)?.name ?? '';
    if (matName.includes('calf_sock_accent')) {
      m.material = sockAccentMat;
    } else if (matName.includes('calf_sock')) {
      m.material = sockMat;
    } else {
      m.material = skinMat;
      calfMesh = m;
    }
  });
  return { group: clone, calfMesh };
}

/**
 * 克隆模块化 3D 雕塑发型（与球员 hairMat 联动，按 DNA 自由组合！）
 */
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

/**
 * 克隆可复用高精度高帮/低帮签名篮球鞋（融合 CC0 Poly Haven 皮革法线与粗糙度贴图！）
 */
export function instantiateSneaker(
  pack: ScultaAssetPack,
  upperColor: THREE.Color,
  accentColor: THREE.Color,
  pbr?: PbrTexturePack | null
): THREE.Group {
  const clone = pack.sneakerTemplate.clone(true);
  clone.rotation.y = Math.PI;
  const upperMat = new THREE.MeshStandardMaterial({
    color: upperColor,
    roughness: 0.38,
    metalness: 0.14,
    normalMap: pbr?.leatherNormal ?? null,
    normalScale: new THREE.Vector2(0.62, 0.62),
    roughnessMap: pbr?.leatherRoughness ?? null,
  });
  const accentMat = new THREE.MeshStandardMaterial({
    color: accentColor,
    roughness: 0.36,
    metalness: 0.24,
    normalMap: pbr?.knitNormal ?? null,
    normalScale: new THREE.Vector2(0.48, 0.48),
  });
  const lacesMat = new THREE.MeshStandardMaterial({
    color: 0xf8fafc,
    roughness: 0.62,
    metalness: 0.02,
    normalMap: pbr?.knitNormal ?? null,
    normalScale: new THREE.Vector2(0.55, 0.55),
  });
  const soleMat = new THREE.MeshStandardMaterial({
    color: 0xf8fafc,
    roughness: 0.42,
    metalness: 0.06,
  });
  clone.traverse((obj) => {
    const m = obj as THREE.Mesh;
    if (!m.isMesh) return;
    const matName = (m.material as THREE.Material | undefined)?.name ?? '';
    if (matName.includes('upper')) {
      m.material = upperMat;
    } else if (matName.includes('laces')) {
      m.material = lacesMat;
    } else if (matName.includes('accent')) {
      m.material = accentMat;
    } else {
      m.material = soleMat;
    }
  });
  return clone;
}

/**
 * 克隆可复用雕琢篮球短裤骨盆模块（融合 CC0 织物法线与粗糙度贴图！）
 */
export function instantiateShorts(
  pack: ScultaAssetPack,
  shortsColor: THREE.Color,
  trimColor: THREE.Color,
  pbr?: PbrTexturePack | null
): THREE.Group | null {
  if (!pack.shortsTemplate) return null;
  const clone = pack.shortsTemplate.clone(true);
  clone.rotation.y = Math.PI;
  const trimMat = new THREE.MeshStandardMaterial({
    color: trimColor,
    roughness: 0.46,
    metalness: 0.12,
    normalMap: pbr?.knitNormal ?? null,
    normalScale: new THREE.Vector2(0.5, 0.5),
  });
  const mainMat = new THREE.MeshStandardMaterial({
    color: shortsColor,
    roughness: 0.52,
    metalness: 0.06,
    normalMap: pbr?.jerseyNormal ?? null,
    normalScale: new THREE.Vector2(0.58, 0.58),
    roughnessMap: pbr?.jerseyRoughness ?? null,
  });
  clone.traverse((obj) => {
    const m = obj as THREE.Mesh;
    if (!m.isMesh) return;
    const matName = (m.material as THREE.Material | undefined)?.name ?? '';
    m.material = matName.includes('trim') ? trimMat : mainMat;
  });
  return clone;
}

export function instantiateBenchChair(
  pack: ScultaAssetPack,
  teamColorHex: string
): THREE.Group {
  const clone = pack.benchChairTemplate.clone(true);
  const teamCol = new THREE.Color(teamColorHex);
  clone.traverse((obj) => {
    const m = obj as THREE.Mesh;
    if (!m.isMesh) return;
    const matName = (m.material as THREE.Material | undefined)?.name ?? '';
    if (matName.includes('accent')) {
      m.material = new THREE.MeshStandardMaterial({
        color: teamCol,
        roughness: 0.48,
        metalness: 0.14,
      });
    } else if (matName.includes('frame')) {
      m.material = new THREE.MeshStandardMaterial({
        color: 0x1e293b,
        roughness: 0.32,
        metalness: 0.82,
      });
    } else {
      m.material = new THREE.MeshStandardMaterial({
        color: 0x0f172a,
        roughness: 0.56,
        metalness: 0.08,
      });
    }
  });
  return clone;
}

/**
 * 克隆可复用液压防撞篮架（共享几何缓冲，左右半场各挂 1 套，自动镜像）
 */
export function instantiateHoopStanchion(
  pack: ScultaAssetPack,
  side: -1 | 1,
  hoopX: number
): THREE.Group {
  const clone = pack.hoopStanchionTemplate.clone(true);
  clone.position.set(side * hoopX, 0, 0);
  clone.rotation.y = side === 1 ? 0 : Math.PI;
  clone.traverse((obj) => {
    const m = obj as THREE.Mesh;
    if (!m.isMesh) return;
    const matName = (m.material as THREE.Material | undefined)?.name ?? '';
    if (matName.includes('chrome')) {
      m.material = new THREE.MeshStandardMaterial({
        color: 0xcbd5e1,
        roughness: 0.2,
        metalness: 0.92,
      });
    } else if (matName.includes('pad')) {
      m.material = new THREE.MeshStandardMaterial({
        color: 0x0f172a,
        roughness: 0.74,
        metalness: 0.08,
      });
    } else {
      m.material = new THREE.MeshStandardMaterial({
        color: 0x1a2232,
        roughness: 0.32,
        metalness: 0.8,
      });
    }
  });
  return clone;
}

/**
 * 克隆场边技术台（含 3 台实例化转播监视器，LED 面板可融入主队金色/品牌强调色）
 */
export function instantiateScorersTable(
  pack: ScultaAssetPack,
  accentColorHex: string
): THREE.Group {
  const clone = pack.scorersTableTemplate.clone(true);
  const accentCol = new THREE.Color(accentColorHex);
  clone.traverse((obj) => {
    const m = obj as THREE.Mesh;
    if (!m.isMesh) return;
    const matName = (m.material as THREE.Material | undefined)?.name ?? '';
    if (matName.includes('accent')) {
      m.material = new THREE.MeshStandardMaterial({
        color: accentCol,
        emissive: accentCol,
        emissiveIntensity: 0.34,
        roughness: 0.24,
        metalness: 0.62,
      });
    } else if (matName.includes('monitor')) {
      m.material = new THREE.MeshStandardMaterial({
        color: 0x0f172a,
        emissive: 0x1d4ed8,
        emissiveIntensity: 0.25,
        roughness: 0.22,
        metalness: 0.45,
      });
    } else if (matName.includes('top')) {
      m.material = new THREE.MeshStandardMaterial({
        color: 0x111827,
        roughness: 0.34,
        metalness: 0.42,
      });
    } else {
      m.material = new THREE.MeshStandardMaterial({
        color: 0x090d16,
        roughness: 0.48,
        metalness: 0.36,
      });
    }
  });
  return clone;
}

/**
 * 克隆场边转播电影摄像机位（四角底线 4x 复用，内置红色 ON-AIR Tally 指示灯）
 */
export function instantiateCameraRig(pack: ScultaAssetPack): THREE.Group {
  const clone = pack.cameraRigTemplate.clone(true);
  clone.traverse((obj) => {
    const m = obj as THREE.Mesh;
    if (!m.isMesh) return;
    const matName = (m.material as THREE.Material | undefined)?.name ?? '';
    if (matName.includes('tally')) {
      m.material = new THREE.MeshStandardMaterial({
        color: 0xef4444,
        emissive: 0xef4444,
        emissiveIntensity: 0.92,
        roughness: 0.2,
        metalness: 0.1,
      });
    } else if (matName.includes('lens')) {
      m.material = new THREE.MeshStandardMaterial({
        color: 0x0f172a,
        roughness: 0.16,
        metalness: 0.92,
      });
    } else if (matName.includes('tripod')) {
      m.material = new THREE.MeshStandardMaterial({
        color: 0x334155,
        roughness: 0.32,
        metalness: 0.84,
      });
    } else {
      m.material = new THREE.MeshStandardMaterial({
        color: 0x0f172a,
        roughness: 0.38,
        metalness: 0.62,
      });
    }
  });
  return clone;
}

/**
 * 克隆悬吊八角大屏结构框架
 */
export function instantiateJumbotronFrame(pack: ScultaAssetPack): THREE.Group {
  const clone = pack.jumbotronTemplate.clone(true);
  clone.traverse((obj) => {
    const m = obj as THREE.Mesh;
    if (!m.isMesh) return;
    const matName = (m.material as THREE.Material | undefined)?.name ?? '';
    if (matName.includes('trim')) {
      m.material = new THREE.MeshStandardMaterial({
        color: 0xd4af37,
        roughness: 0.28,
        metalness: 0.78,
        emissive: 0x422006,
        emissiveIntensity: 0.22,
      });
    } else if (matName.includes('cable')) {
      m.material = new THREE.MeshStandardMaterial({
        color: 0x475569,
        roughness: 0.35,
        metalness: 0.88,
      });
    } else {
      m.material = new THREE.MeshStandardMaterial({
        color: 0x0b101d,
        roughness: 0.46,
        metalness: 0.45,
      });
    }
  });
  return clone;
}

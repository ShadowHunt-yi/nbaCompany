import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';

/**
 * Sculta 分模块 3D 复用资产加载器（单次加载、全局几何体共享缓存、离线安全降级）
 *
 * 复用矩阵（共 8 套高复用模块，总磁盘体积仅 ~148 KB，全场景共享 BufferGeometry 零重复上传 GPU）：
 * - sneaker.glb          -> 20x 复用（场上 10 名球员 × 左右脚，按主客队动态换色）
 * - athlete-torso.glb    -> 20x 复用（场上 10 名球员 + 替补席 10 名队员，自动生成无缝柱面球衣印号 UV）
 * - athlete-head.glb     -> 20x 复用（场上 10 名球员 + 替补席 10 名队员，共用球员 skinMat 实时换肤）
 * - hoop-stanchion.glb   ->  2x 复用（左右两侧液压防撞篮架镜像复用）
 * - arena-bench-chair.glb-> 10x 复用（主客队替补席各 5 张折叠皮椅，按队色换装靠背）
 * - arena-jumbotron.glb  ->  1x 复用（中央悬吊八角金边媒体大屏框架与 4 根实例化钢缆）
 * - scorers-table.glb    ->  1x 复用（场边技术台与 3 台实例化转播监视器，正面 LED 金边）
 * - arena-camera-rig.glb ->  4x 复用（四角底线转播级电影机位与红灯 Tally 指示器）
 */

export interface ScultaAssetPack {
  sneakerTemplate: THREE.Group;
  torsoGeometry: THREE.BufferGeometry;
  shortsTemplate?: THREE.Group;
  headTemplate: THREE.Group;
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
  hoop: `${ASSET_BASE}assets/models/hoop-stanchion.glb`,
  chair: `${ASSET_BASE}assets/models/arena-bench-chair.glb`,
  jumbotron: `${ASSET_BASE}assets/models/arena-jumbotron.glb`,
  scorersTable: `${ASSET_BASE}assets/models/scorers-table.glb`,
  cameraRig: `${ASSET_BASE}assets/models/arena-camera-rig.glb`,
} as const;

let cachedPackPromise: Promise<ScultaAssetPack | null> | null = null;

/**
 * 为 Sculta 雕琢出的 V 型倒三角肌肉躯干自动生成无缝柱面 UV：
 * - u = 0.25 严格对准胸前主面（GLB 局部 -Z，挂载 rotation.y = Math.PI 后朝向球员正前方 +Z）
 * - u = 0.75 严格对准背后主面（GLB 局部 +Z）
 * - u = 0.0 / 0.5 严格对准左右侧肋撞色嵌条（±X）
 * - 自动展开三角面并修正跨 0/1 接缝的 U 跳变，杜绝任何球衣纹理拉丝！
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
      const angle = Math.atan2(-z, x); // -PI..PI，胸前(-Z)为 +PI/2 -> u=0.25，背后(+Z)为 -PI/2 -> u=0.75
      let u = angle / (Math.PI * 2);
      if (u < 0) u += 1;
      triU[k] = u;
      uvs[idx * 2 + 1] = THREE.MathUtils.clamp((y - minY) / spanY, 0.01, 0.99);
    }
    // 修正跨越 u=0 / u=1 接缝的三角形，避免单条面横穿整张贴图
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

function markSharedGeometries(root: THREE.Object3D): void {
  root.traverse((obj) => {
    const mesh = obj as THREE.Mesh;
    if (mesh.isMesh && mesh.geometry) {
      mesh.geometry.userData.scultaShared = true;
    }
  });
}

function loadGlb(loader: GLTFLoader, url: string): Promise<THREE.Group> {
  return new Promise((resolve, reject) => {
    loader.load(
      url,
      (gltf) => {
        markSharedGeometries(gltf.scene);
        resolve(gltf.scene);
      },
      undefined,
      (err) => reject(err)
    );
  });
}

/**
 * 异步加载并缓存全部 8 套 Sculta 复用资产（多次进出播报室仅加载 1 次，失败静默返回 null 保持程序化降级）
 */
export function loadScultaAssets(): Promise<ScultaAssetPack | null> {
  if (cachedPackPromise) return cachedPackPromise;
  if (typeof window === 'undefined' || typeof fetch === 'undefined') {
    return Promise.resolve(null);
  }

  const loader = new GLTFLoader();
  cachedPackPromise = Promise.all([
    loadGlb(loader, MODEL_PATHS.sneaker),
    loadGlb(loader, MODEL_PATHS.torso),
    loadGlb(loader, MODEL_PATHS.shorts),
    loadGlb(loader, MODEL_PATHS.head),
    loadGlb(loader, MODEL_PATHS.hoop),
    loadGlb(loader, MODEL_PATHS.chair),
    loadGlb(loader, MODEL_PATHS.jumbotron),
    loadGlb(loader, MODEL_PATHS.scorersTable),
    loadGlb(loader, MODEL_PATHS.cameraRig),
  ])
    .then(
      ([
        sneakerTemplate,
        torsoScene,
        shortsTemplate,
        headTemplate,
        hoopStanchionTemplate,
        benchChairTemplate,
        jumbotronTemplate,
        scorersTableTemplate,
        cameraRigTemplate,
      ]) => {
        let rawTorsoGeo: THREE.BufferGeometry | null = null;
        torsoScene.traverse((obj) => {
          const m = obj as THREE.Mesh;
          if (!rawTorsoGeo && m.isMesh && m.geometry) {
            rawTorsoGeo = m.geometry;
          }
        });
        if (!rawTorsoGeo) return null;
        const torsoGeometry = buildCylindricalJerseyUVs(rawTorsoGeo);
        return {
          sneakerTemplate,
          torsoGeometry,
          shortsTemplate,
          headTemplate,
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
 * 克隆可复用高帮球鞋节点（共享同一份 GPU 几何缓冲，按球队色调实例化球鞋鞋面材质）
 */
export function instantiateSneaker(
  pack: ScultaAssetPack,
  upperColor: THREE.Color,
  accentColor: THREE.Color
): THREE.Group {
  const clone = pack.sneakerTemplate.clone(true);
  clone.rotation.y = Math.PI; // Sculta +Y 鞋头 -> glTF -Z -> 旋转 180° 对齐球员 +Z 前方
  clone.traverse((obj) => {
    const m = obj as THREE.Mesh;
    if (!m.isMesh) return;
    const matName = (m.material as THREE.Material | undefined)?.name ?? '';
    if (matName.includes('upper')) {
      m.material = new THREE.MeshStandardMaterial({
        color: upperColor,
        roughness: 0.34,
        metalness: 0.2,
      });
    } else if (matName.includes('accent')) {
      m.material = new THREE.MeshStandardMaterial({
        color: accentColor,
        roughness: 0.45,
        metalness: 0.22,
      });
    } else {
      m.material = new THREE.MeshStandardMaterial({
        color: 0xf8fafc,
        roughness: 0.42,
        metalness: 0.06,
      });
    }
  });
  return clone;
}

/**
 * 克隆可复用雕琢篮球短裤节点（共享 GPU 几何缓冲，动态染上主客队底色与侧边撞色腰带/嵌条）
 */
export function instantiateShorts(
  pack: ScultaAssetPack,
  shortsColor: THREE.Color,
  trimColor: THREE.Color
): THREE.Group | null {
  if (!pack.shortsTemplate) return null;
  const clone = pack.shortsTemplate.clone(true);
  clone.rotation.y = Math.PI;
  clone.traverse((obj) => {
    const m = obj as THREE.Mesh;
    if (!m.isMesh) return;
    const matName = (m.material as THREE.Material | undefined)?.name ?? '';
    if (matName.includes('trim')) {
      m.material = new THREE.MeshStandardMaterial({
        color: trimColor,
        roughness: 0.44,
        metalness: 0.16,
      });
    } else {
      m.material = new THREE.MeshStandardMaterial({
        color: shortsColor,
        roughness: 0.5,
        metalness: 0.1,
      });
    }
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
 * 克隆可复用雕琢头雕模块（全场 20x 复用，直接绑定球员已有 skinMat，换人换肤零额外开销）
 */
export function instantiateHead(
  pack: ScultaAssetPack,
  skinMat: THREE.MeshStandardMaterial
): THREE.Group {
  const clone = pack.headTemplate.clone(true);
  clone.rotation.y = Math.PI; // Sculta +Y 鼻梁面部 -> glTF -Z -> 旋转 180° 朝向球员正前方 +Z
  clone.scale.set(1.24, 1.06, 1.16);
  clone.traverse((obj) => {
    const m = obj as THREE.Mesh;
    if (!m.isMesh) return;
    m.material = skinMat;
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

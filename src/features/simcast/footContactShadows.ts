import * as THREE from 'three';

/** 共享脚底软接触阴影 DataTexture 边长（64×64 POT，零 DOM 依赖） */
export const FOOT_SHADOW_TEXTURE_SIZE = 64;
/** 脚底接触阴影贴地高度（m，配合 polygonOffset 彻底杜绝与地板 Z-fighting） */
export const FOOT_SHADOW_FLOOR_Y = 0.005;
/** 单只球鞋接触阴影基准宽（m，对应鞋宽方向 X） */
export const FOOT_SHADOW_WIDTH = 0.26;
/** 单只球鞋接触阴影基准长（m，对应鞋长方向 Z） */
export const FOOT_SHADOW_LENGTH = 0.42;
/** 脚掌离地达到该高度（m）时，接触阴影平滑衰减并坍缩至 scale = 0 */
export const FOOT_SHADOW_MAX_ELEVATION = 0.42;
/** 接触阴影中心最大不透明度（柔和深炭灰 Contact AO，绝不产生黑斑过暗） */
export const FOOT_SHADOW_CENTER_ALPHA = 0.62;

let cachedFootShadowTexture: THREE.DataTexture | null = null;

/**
 * 获取模块级共享缓存的 64×64 零 DOM 径向高斯软接触阴影 DataTexture：
 * - 深炭灰基底 (#0A0E16)，中心 alpha ≈ 0.62 平滑高斯羽化至边缘 0.0
 * - 零 DOM 依赖（Node / Vitest / Headless / 浏览器一致可用）
 * - 由所有 FootContactShadowPool 实例复用，dispose() 不会销毁此共享贴图
 */
export function getFootContactShadowTexture(): THREE.DataTexture {
  if (cachedFootShadowTexture) {
    return cachedFootShadowTexture;
  }

  const size = FOOT_SHADOW_TEXTURE_SIZE;
  const data = new Uint8Array(size * size * 4);
  const edgeRadius = 0.96;

  for (let y = 0; y < size; y++) {
    const ny = ((y + 0.5) / size) * 2 - 1;
    for (let x = 0; x < size; x++) {
      const nx = ((x + 0.5) / size) * 2 - 1;
      const r = Math.sqrt(nx * nx + ny * ny);
      let alpha = 0;
      if (r < edgeRadius) {
        const t = r / edgeRadius;
        const gaussian = Math.exp(-3.0 * t * t);
        const edgeSmooth = 1 - t * t;
        alpha = FOOT_SHADOW_CENTER_ALPHA * gaussian * edgeSmooth * edgeSmooth;
      }

      const idx = (y * size + x) * 4;
      data[idx] = 10;
      data[idx + 1] = 14;
      data[idx + 2] = 22;
      data[idx + 3] = Math.max(0, Math.min(255, Math.round(alpha * 255)));
    }
  }

  const tex = new THREE.DataTexture(data, size, size, THREE.RGBAFormat);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.magFilter = THREE.LinearFilter;
  tex.minFilter = THREE.LinearFilter;
  tex.wrapS = THREE.ClampToEdgeWrapping;
  tex.wrapT = THREE.ClampToEdgeWrapping;
  tex.generateMipmaps = false;
  tex.needsUpdate = true;

  cachedFootShadowTexture = tex;
  return tex;
}

export interface FootContactShadowPool {
  /** 单一 InstancedMesh（全场 20 只脚仅占 1 Draw Call！） */
  readonly mesh: THREE.InstancedMesh;
  /** 同 mesh 引用，方便直接挂载与读取 count / instanceMatrix */
  readonly instancedMesh: THREE.InstancedMesh;
  /** 池容量上限（默认 20，Studio 场景可传 2） */
  readonly maxFeet: number;
  /** 每帧开始重置活跃计数，零堆分配 */
  beginFrame(): void;
  /**
   * 写入单只球鞋的地面软接触阴影（零 GC，NaN 安全）：
   * - worldX, worldZ：球鞋脚掌中心世界 XZ 坐标（m）
   * - footElevationY：鞋底距地板高度（m）；0m 满强度，随抬脚平滑缩小并淡出，>= 0.42m 坍缩为 scale = 0
   * - yawRad：球鞋朝向偏航角（rad，沿 +Z 为 0）
   * - scaleMult：可选鞋码缩放倍率（默认 1.0）
   */
  setFootShadow(
    index: number,
    worldX: number,
    worldZ: number,
    footElevationY: number,
    yawRad: number,
    scaleMult?: number
  ): void;
  /** 提交本帧实例数量并标记 GPU 缓冲脏位（零堆分配） */
  commitFrame(): void;
  /** 释放几何体与材质（保留模块共享缓存贴图） */
  dispose(): void;
}

/**
 * 创建 1-Draw-Call 实例化脚底软接触阴影池：
 * - SimCastCourt3D（10 名球员 × 2 脚 = 20）与 StudioViewport（1 名球员 × 2 脚 = 2）均可 5 行代码挂载
 * - 全程零每帧 GC（直接写入预分配 Float32Array，无 Matrix4/Vector3/Quaternion/Color 临时对象）
 */
export function createFootContactShadowPool(maxFeet = 20): FootContactShadowPool {
  const safeMaxFeet = Math.max(1, Math.floor(Number.isFinite(maxFeet) ? maxFeet : 20));
  const texture = getFootContactShadowTexture();

  // 几何体一次性旋转平铺到 XZ 平面（法线朝 +Y），每帧仅需纯 Y 偏航矩阵即可贴地旋转
  const geometry = new THREE.PlaneGeometry(FOOT_SHADOW_WIDTH, FOOT_SHADOW_LENGTH, 1, 1);
  geometry.rotateX(-Math.PI / 2);

  const material = new THREE.MeshBasicMaterial({
    map: texture,
    transparent: true,
    depthWrite: false,
    polygonOffset: true,
    polygonOffsetFactor: -2,
    polygonOffsetUnits: -2,
    side: THREE.FrontSide,
  });

  // 使用 instanceColor.r 精确驱动单实例透明度衰减（同时保持深炭灰 RGB 不发白不发脏）
  material.customProgramCacheKey = () => 'simcast-foot-contact-shadow-v1';
  material.onBeforeCompile = (shader) => {
    shader.fragmentShader = shader.fragmentShader.replace(
      '#include <color_fragment>',
      `#if defined( USE_COLOR ) || defined( USE_COLOR_ALPHA )
        diffuseColor.a *= vColor.r;
      #endif`
    );
  };

  const instancedMesh = new THREE.InstancedMesh(geometry, material, safeMaxFeet);
  instancedMesh.name = 'footContactShadowPool';
  instancedMesh.castShadow = false;
  instancedMesh.receiveShadow = false;
  instancedMesh.frustumCulled = false;
  instancedMesh.renderOrder = 2;
  instancedMesh.count = 0;

  // 预分配并初始化 instanceColor 与零缩放 instanceMatrix（杜绝首帧惰性分配与未初始化垃圾值）
  const initColor = new THREE.Color(0, 0, 0);
  const zeroMat = new THREE.Matrix4().makeScale(0, 0, 0);
  zeroMat.elements[13] = FOOT_SHADOW_FLOOR_Y;
  for (let i = 0; i < safeMaxFeet; i++) {
    instancedMesh.setMatrixAt(i, zeroMat);
    instancedMesh.setColorAt(i, initColor);
  }
  instancedMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  instancedMesh.instanceMatrix.needsUpdate = true;
  if (instancedMesh.instanceColor) {
    instancedMesh.instanceColor.setUsage(THREE.DynamicDrawUsage);
    instancedMesh.instanceColor.needsUpdate = true;
  }

  const matArr = instancedMesh.instanceMatrix.array as Float32Array;
  const colorArr = instancedMesh.instanceColor!.array as Float32Array;
  const writtenMask = new Uint8Array(safeMaxFeet);
  let activeCount = 0;

  const clearSlot = (slot: number, worldX = 0, worldZ = 0) => {
    const mOff = slot * 16;
    matArr[mOff] = 0;
    matArr[mOff + 1] = 0;
    matArr[mOff + 2] = 0;
    matArr[mOff + 3] = 0;

    matArr[mOff + 4] = 0;
    matArr[mOff + 5] = 0;
    matArr[mOff + 6] = 0;
    matArr[mOff + 7] = 0;

    matArr[mOff + 8] = 0;
    matArr[mOff + 9] = 0;
    matArr[mOff + 10] = 0;
    matArr[mOff + 11] = 0;

    matArr[mOff + 12] = worldX;
    matArr[mOff + 13] = FOOT_SHADOW_FLOOR_Y;
    matArr[mOff + 14] = worldZ;
    matArr[mOff + 15] = 1;

    const cOff = slot * 3;
    colorArr[cOff] = 0;
    colorArr[cOff + 1] = 0;
    colorArr[cOff + 2] = 0;
  };

  return {
    mesh: instancedMesh,
    instancedMesh,
    maxFeet: safeMaxFeet,

    beginFrame() {
      writtenMask.fill(0);
      activeCount = 0;
    },

    setFootShadow(
      index: number,
      worldX: number,
      worldZ: number,
      footElevationY: number,
      yawRad: number,
      scaleMult = 1
    ) {
      if (!Number.isInteger(index) || index < 0 || index >= safeMaxFeet) {
        return;
      }

      writtenMask[index] = 1;
      if (index + 1 > activeCount) {
        activeCount = index + 1;
      }

      if (
        !Number.isFinite(worldX) ||
        !Number.isFinite(worldZ) ||
        !Number.isFinite(footElevationY) ||
        !Number.isFinite(yawRad)
      ) {
        clearSlot(index, 0, 0);
        return;
      }

      const clampedY = Math.max(0, footElevationY);
      if (clampedY >= FOOT_SHADOW_MAX_ELEVATION) {
        clearSlot(index, worldX, worldZ);
        return;
      }

      const safeScaleMult = Number.isFinite(scaleMult) && scaleMult > 0 ? scaleMult : 1;
      const groundness = 1 - clampedY / FOOT_SHADOW_MAX_ELEVATION;
      // 离地越高，接触阴影越柔和缩小（y=0 -> 1.0；y=0.25 -> ~0.56；y>=0.42 -> 0.0）
      const scale = Math.pow(groundness, 0.65) * safeScaleMult;
      // 平方衰减强度驱动单实例透明度（y=0 -> 1.0；y=0.25 -> ~0.16；y>=0.42 -> 0.0）
      const intensity = groundness * groundness;

      const cos = Math.cos(yawRad);
      const sin = Math.sin(yawRad);
      const mOff = index * 16;

      matArr[mOff] = scale * cos;
      matArr[mOff + 1] = 0;
      matArr[mOff + 2] = -scale * sin;
      matArr[mOff + 3] = 0;

      matArr[mOff + 4] = 0;
      matArr[mOff + 5] = scale;
      matArr[mOff + 6] = 0;
      matArr[mOff + 7] = 0;

      matArr[mOff + 8] = scale * sin;
      matArr[mOff + 9] = 0;
      matArr[mOff + 10] = scale * cos;
      matArr[mOff + 11] = 0;

      matArr[mOff + 12] = worldX;
      matArr[mOff + 13] = FOOT_SHADOW_FLOOR_Y;
      matArr[mOff + 14] = worldZ;
      matArr[mOff + 15] = 1;

      const cOff = index * 3;
      colorArr[cOff] = intensity;
      colorArr[cOff + 1] = intensity;
      colorArr[cOff + 2] = intensity;
    },

    commitFrame() {
      // 清零稀疏写入时未更新的空洞槽位，避免上一帧残影
      for (let i = 0; i < activeCount; i++) {
        if (writtenMask[i] === 0) {
          clearSlot(i, 0, 0);
        }
      }
      instancedMesh.count = activeCount;
      instancedMesh.instanceMatrix.needsUpdate = true;
      if (instancedMesh.instanceColor) {
        instancedMesh.instanceColor.needsUpdate = true;
      }
    },

    dispose() {
      geometry.dispose();
      material.dispose();
      // 注意：绝不销毁模块共享的 cachedFootShadowTexture，供其他池或重挂载复用
    },
  };
}

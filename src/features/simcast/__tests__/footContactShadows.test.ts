import * as THREE from 'three';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  COURT_LENGTH,
  COURT_WIDTH,
  FT_LINE_X,
  HALF_LENGTH,
  HALF_WIDTH,
} from '@/engine/courtGeometry';
import {
  createFootContactShadowPool,
  FOOT_SHADOW_CENTER_ALPHA,
  FOOT_SHADOW_FLOOR_Y,
  FOOT_SHADOW_LENGTH,
  FOOT_SHADOW_MAX_ELEVATION,
  FOOT_SHADOW_TEXTURE_SIZE,
  FOOT_SHADOW_WIDTH,
  getFootContactShadowTexture,
} from '../footContactShadows';
import { createCourtRoughnessTexture } from '../simcastTextures';

function parseGrayRgb(style: string): number | null {
  const m = /^rgb\(\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)\s*\)$/.exec(style.trim());
  if (!m) return null;
  return Number(m[1]);
}

interface ClipBox {
  x0: number;
  y0: number;
  x1: number;
  y1: number;
}

/**
 * 轻量软件光栅化 Mock Canvas2D：真实将 fillRect / strokeRect / ellipse / moveTo-lineTo 写入 512×256 灰度缓冲，
 * 用于端到端验证 createCourtRoughnessTexture 在真实世界坐标下的材质粗糙度分区对比度！
 */
function createRasterMockCanvas() {
  const state = {
    width: 0,
    height: 0,
    pixels: new Uint8Array(0),
  };

  const ensureBuffer = () => {
    const needed = state.width * state.height;
    if (state.pixels.length !== needed && needed > 0) {
      state.pixels = new Uint8Array(needed);
    }
  };

  let clipStack: Array<ClipBox | null> = [];
  let currentClip: ClipBox | null = null;
  let pathEllipses: Array<{ cx: number; cy: number; rx: number; ry: number }> = [];
  let pathSegments: Array<[number, number, number, number]> = [];
  let pathPolyMinMax: ClipBox | null = null;
  let cursorX = 0;
  let cursorY = 0;

  const setPixel = (px: number, py: number, val: number) => {
    if (px < 0 || py < 0 || px >= state.width || py >= state.height) return;
    if (
      currentClip &&
      (px < currentClip.x0 || px > currentClip.x1 || py < currentClip.y0 || py > currentClip.y1)
    ) {
      return;
    }
    state.pixels[py * state.width + px] = val;
  };

  const fillRectPixels = (x: number, y: number, w: number, h: number, val: number) => {
    ensureBuffer();
    const x0 = Math.max(0, Math.floor(x));
    const y0 = Math.max(0, Math.floor(y));
    const x1 = Math.min(state.width - 1, Math.floor(x + w - 0.001));
    const y1 = Math.min(state.height - 1, Math.floor(y + h - 0.001));
    for (let py = y0; py <= y1; py++) {
      for (let px = x0; px <= x1; px++) {
        setPixel(px, py, val);
      }
    }
  };

  const strokeSegment = (
    x0: number,
    y0: number,
    x1: number,
    y1: number,
    lineWidth: number,
    val: number
  ) => {
    ensureBuffer();
    const steps = Math.max(1, Math.ceil(Math.hypot(x1 - x0, y1 - y0) * 2));
    const half = Math.max(0.5, lineWidth * 0.5);
    for (let s = 0; s <= steps; s++) {
      const t = s / steps;
      const cx = x0 + (x1 - x0) * t;
      const cy = y0 + (y1 - y0) * t;
      fillRectPixels(cx - half, cy - half, half * 2, half * 2, val);
    }
  };

  const ctx: Record<string, unknown> = {
    fillStyle: 'rgb(0,0,0)',
    strokeStyle: 'rgb(0,0,0)',
    lineWidth: 1,
    save: () => {
      clipStack.push(currentClip ? { ...currentClip } : null);
    },
    restore: () => {
      currentClip = clipStack.pop() ?? null;
    },
    setLineDash: () => {},
    beginPath: () => {
      pathEllipses = [];
      pathSegments = [];
      pathPolyMinMax = null;
    },
    closePath: () => {},
    moveTo: (x: number, y: number) => {
      cursorX = x;
      cursorY = y;
      pathPolyMinMax = pathPolyMinMax
        ? {
            x0: Math.min(pathPolyMinMax.x0, x),
            y0: Math.min(pathPolyMinMax.y0, y),
            x1: Math.max(pathPolyMinMax.x1, x),
            y1: Math.max(pathPolyMinMax.y1, y),
          }
        : { x0: x, y0: y, x1: x, y1: y };
    },
    lineTo: (x: number, y: number) => {
      pathSegments.push([cursorX, cursorY, x, y]);
      cursorX = x;
      cursorY = y;
      pathPolyMinMax = pathPolyMinMax
        ? {
            x0: Math.min(pathPolyMinMax.x0, x),
            y0: Math.min(pathPolyMinMax.y0, y),
            x1: Math.max(pathPolyMinMax.x1, x),
            y1: Math.max(pathPolyMinMax.y1, y),
          }
        : { x0: x, y0: y, x1: x, y1: y };
    },
    ellipse: (cx: number, cy: number, rx: number, ry: number) => {
      pathEllipses.push({ cx, cy, rx, ry });
    },
    clip: () => {
      if (pathPolyMinMax) {
        currentClip = currentClip
          ? {
              x0: Math.max(currentClip.x0, pathPolyMinMax.x0),
              y0: Math.max(currentClip.y0, pathPolyMinMax.y0),
              x1: Math.min(currentClip.x1, pathPolyMinMax.x1),
              y1: Math.min(currentClip.y1, pathPolyMinMax.y1),
            }
          : { ...pathPolyMinMax };
      }
    },
    fillRect: (x: number, y: number, w: number, h: number) => {
      const val = parseGrayRgb(String(ctx.fillStyle));
      if (val !== null) fillRectPixels(x, y, w, h, val);
    },
    strokeRect: (x: number, y: number, w: number, h: number) => {
      const val = parseGrayRgb(String(ctx.strokeStyle));
      if (val === null) return;
      const lw = Number(ctx.lineWidth) || 1;
      strokeSegment(x, y, x + w, y, lw, val);
      strokeSegment(x + w, y, x + w, y + h, lw, val);
      strokeSegment(x + w, y + h, x, y + h, lw, val);
      strokeSegment(x, y + h, x, y, lw, val);
    },
    fill: () => {
      ensureBuffer();
      const val = parseGrayRgb(String(ctx.fillStyle));
      if (val === null) return;
      for (const e of pathEllipses) {
        const x0 = Math.max(0, Math.floor(e.cx - e.rx));
        const x1 = Math.min(state.width - 1, Math.ceil(e.cx + e.rx));
        const y0 = Math.max(0, Math.floor(e.cy - e.ry));
        const y1 = Math.min(state.height - 1, Math.ceil(e.cy + e.ry));
        for (let py = y0; py <= y1; py++) {
          for (let px = x0; px <= x1; px++) {
            const dx = (px + 0.5 - e.cx) / Math.max(0.001, e.rx);
            const dy = (py + 0.5 - e.cy) / Math.max(0.001, e.ry);
            if (dx * dx + dy * dy <= 1) {
              setPixel(px, py, val);
            }
          }
        }
      }
      if (pathEllipses.length === 0 && pathPolyMinMax) {
        fillRectPixels(
          pathPolyMinMax.x0,
          pathPolyMinMax.y0,
          pathPolyMinMax.x1 - pathPolyMinMax.x0,
          pathPolyMinMax.y1 - pathPolyMinMax.y0,
          val
        );
      }
    },
    stroke: () => {
      const val = parseGrayRgb(String(ctx.strokeStyle));
      if (val === null) return;
      const lw = Number(ctx.lineWidth) || 1;
      for (const [x0, y0, x1, y1] of pathSegments) {
        strokeSegment(x0, y0, x1, y1, lw, val);
      }
    },
  };

  return {
    get width() {
      return state.width;
    },
    set width(v: number) {
      state.width = v;
      ensureBuffer();
    },
    get height() {
      return state.height;
    },
    set height(v: number) {
      state.height = v;
      ensureBuffer();
    },
    get pixels() {
      return state.pixels;
    },
    getContext: (kind: string) => (kind === '2d' ? ctx : null),
  };
}

describe('FootContactShadowPool & 2K24 Court Roughness Contrast', () => {
  const origDocument = globalThis.document;

  afterEach(() => {
    (globalThis as unknown as { document: unknown }).document = origDocument;
  });

  it('creates a zero-DOM cached 64x64 radial soft-AO DataTexture with smooth gaussian falloff', () => {
    // 明确脱离 DOM 环境验证零 DOM 依赖
    (globalThis as unknown as { document: unknown }).document = undefined;

    const tex1 = getFootContactShadowTexture();
    const tex2 = getFootContactShadowTexture();
    expect(tex1).toBe(tex2);
    expect(tex1).toBeInstanceOf(THREE.DataTexture);

    const img = tex1.image as { width: number; height: number; data: Uint8Array };
    expect(img.width).toBe(FOOT_SHADOW_TEXTURE_SIZE);
    expect(img.height).toBe(FOOT_SHADOW_TEXTURE_SIZE);
    expect(img.data.length).toBe(FOOT_SHADOW_TEXTURE_SIZE * FOOT_SHADOW_TEXTURE_SIZE * 4);

    const alphaAt = (x: number, y: number) => img.data[(y * FOOT_SHADOW_TEXTURE_SIZE + x) * 4 + 3] / 255;
    const rgbAt = (x: number, y: number) => [
      img.data[(y * FOOT_SHADOW_TEXTURE_SIZE + x) * 4],
      img.data[(y * FOOT_SHADOW_TEXTURE_SIZE + x) * 4 + 1],
      img.data[(y * FOOT_SHADOW_TEXTURE_SIZE + x) * 4 + 2],
    ];

    const centerAlpha = alphaAt(32, 32);
    const midAlpha = alphaAt(48, 32);
    const outerMidAlpha = alphaAt(56, 32);
    const edgeRight = alphaAt(63, 32);
    const edgeLeft = alphaAt(0, 32);
    const edgeTop = alphaAt(32, 0);
    const edgeBottom = alphaAt(32, 63);
    const cornerAlpha = alphaAt(0, 0);

    // 中心深炭灰接近 0.62，严格单调递减至边缘 0.0
    expect(centerAlpha).toBeCloseTo(FOOT_SHADOW_CENTER_ALPHA, 1);
    expect(centerAlpha).toBeGreaterThan(0.55);
    expect(centerAlpha).toBeGreaterThan(midAlpha);
    expect(midAlpha).toBeGreaterThan(outerMidAlpha);
    expect(outerMidAlpha).toBeGreaterThan(0);
    expect(edgeRight).toBe(0);
    expect(edgeLeft).toBe(0);
    expect(edgeTop).toBe(0);
    expect(edgeBottom).toBe(0);
    expect(cornerAlpha).toBe(0);

    // 深炭灰 RGB 色调
    const [r, g, b] = rgbAt(32, 32);
    expect(r).toBeLessThan(30);
    expect(g).toBeLessThan(30);
    expect(b).toBeLessThan(36);
  });

  it('creates exactly 1 InstancedMesh for 20 feet with elevation fade, zero-scale airborne collapse, and zero NaNs', () => {
    const pool = createFootContactShadowPool(20);
    expect(pool.maxFeet).toBe(20);
    expect(pool.mesh).toBeInstanceOf(THREE.InstancedMesh);
    expect(pool.instancedMesh).toBe(pool.mesh);

    // 确认整个阴影池仅 1 个 InstancedMesh（1 Draw Call 覆盖全场 20 只鞋！）
    const instancedNodes: THREE.InstancedMesh[] = [];
    pool.mesh.traverse((obj) => {
      if (obj instanceof THREE.InstancedMesh) instancedNodes.push(obj);
    });
    expect(instancedNodes.length).toBe(1);

    // 验证材质配置（透明、关闭深度写入、polygonOffset 防 Z-fighting、片元透明度乘以 vColor.r）
    const mat = pool.mesh.material as THREE.MeshBasicMaterial;
    expect(mat.transparent).toBe(true);
    expect(mat.depthWrite).toBe(false);
    expect(mat.polygonOffset).toBe(true);
    expect(mat.polygonOffsetFactor).toBe(-2);
    expect(mat.map).toBe(getFootContactShadowTexture());

    const mockShader = {
      fragmentShader: THREE.ShaderLib.basic.fragmentShader,
      vertexShader: THREE.ShaderLib.basic.vertexShader,
      uniforms: {},
    };
    mat.onBeforeCompile(
      mockShader as unknown as THREE.WebGLProgramParametersWithUniforms,
      {} as unknown as THREE.WebGLRenderer
    );
    expect(mockShader.fragmentShader).toContain('diffuseColor.a *= vColor.r;');

    // 验证几何体尺寸匹配球鞋投影（0.26m × 0.42m 平铺于 XZ 平面）
    const posAttr = pool.mesh.geometry.getAttribute('position') as THREE.BufferAttribute;
    let minX = Infinity,
      maxX = -Infinity,
      minY = Infinity,
      maxY = -Infinity,
      minZ = Infinity,
      maxZ = -Infinity;
    for (let i = 0; i < posAttr.count; i++) {
      minX = Math.min(minX, posAttr.getX(i));
      maxX = Math.max(maxX, posAttr.getX(i));
      minY = Math.min(minY, posAttr.getY(i));
      maxY = Math.max(maxY, posAttr.getY(i));
      minZ = Math.min(minZ, posAttr.getZ(i));
      maxZ = Math.max(maxZ, posAttr.getZ(i));
    }
    expect(maxX - minX).toBeCloseTo(FOOT_SHADOW_WIDTH, 4);
    expect(maxZ - minZ).toBeCloseTo(FOOT_SHADOW_LENGTH, 4);
    expect(Math.abs(minY)).toBeLessThan(1e-5);
    expect(Math.abs(maxY)).toBeLessThan(1e-5);

    // 写入 20 只脚：接地 / 轻抬 0.25m / 腾空 0.45m / 边界 0.42m / NaN 容错 / 带偏航角与缩放倍率
    const prevMatVersion = pool.mesh.instanceMatrix.version;
    pool.beginFrame();
    pool.setFootShadow(0, 2.5, -1.2, 0.0, 0.0, 1.0); // 接地
    pool.setFootShadow(1, 2.8, -1.2, 0.25, 0.4, 1.0); // 抬脚 0.25m
    pool.setFootShadow(2, 3.1, -1.2, 0.45, 1.1, 1.0); // 高空 0.45m
    pool.setFootShadow(3, -4.0, 2.0, FOOT_SHADOW_MAX_ELEVATION, 0.0, 1.0); // 临界腾空 0.42m
    pool.setFootShadow(4, 1.0, 1.0, 0.0, Math.PI / 2, 1.25); // 接地 + 90°偏航 + 1.25×大码球鞋
    pool.setFootShadow(5, Number.NaN, 1.0, 0.0, 0.0); // NaN 容错
    for (let i = 6; i < 20; i++) {
      pool.setFootShadow(i, -10 + i, (i % 5) - 2, (i % 4) * 0.08, i * 0.3, 1.0);
    }
    // 越界索引安全忽略
    pool.setFootShadow(-1, 0, 0, 0, 0);
    pool.setFootShadow(20, 0, 0, 0, 0);
    pool.commitFrame();

    expect(pool.mesh.count).toBe(20);
    expect(pool.mesh.instanceMatrix.version).toBeGreaterThan(prevMatVersion);

    // 检查全部 20 个实例矩阵和颜色零 NaN
    const matArr = pool.mesh.instanceMatrix.array as Float32Array;
    for (let i = 0; i < matArr.length; i++) {
      expect(Number.isFinite(matArr[i])).toBe(true);
    }
    const colorArr = pool.mesh.instanceColor!.array as Float32Array;
    for (let i = 0; i < colorArr.length; i++) {
      expect(Number.isFinite(colorArr[i])).toBe(true);
    }

    const m = new THREE.Matrix4();
    const colVec = new THREE.Vector3();
    const color = new THREE.Color();
    const extractScale = (mat4: THREE.Matrix4) => ({
      x: colVec.setFromMatrixColumn(mat4, 0).length(),
      y: colVec.setFromMatrixColumn(mat4, 1).length(),
      z: colVec.setFromMatrixColumn(mat4, 2).length(),
    });
    const extractPos = (mat4: THREE.Matrix4) => ({
      x: mat4.elements[12],
      y: mat4.elements[13],
      z: mat4.elements[14],
    });

    // Slot 0: 接地（y=0）
    pool.mesh.getMatrixAt(0, m);
    const pos0 = extractPos(m);
    const scale0 = extractScale(m);
    pool.mesh.getColorAt(0, color);
    expect(pos0.x).toBeCloseTo(2.5, 4);
    expect(pos0.y).toBeCloseTo(FOOT_SHADOW_FLOOR_Y, 5);
    expect(pos0.z).toBeCloseTo(-1.2, 4);
    const groundedScale = scale0.x;
    const groundedIntensity = color.r;
    expect(groundedScale).toBeCloseTo(1.0, 4);
    expect(groundedIntensity).toBeCloseTo(1.0, 4);

    // Slot 1: 抬脚（y=0.25m） -> 尺寸更小且强度更淡
    pool.mesh.getMatrixAt(1, m);
    const scale1 = extractScale(m);
    pool.mesh.getColorAt(1, color);
    const liftedScale = scale1.x;
    const liftedIntensity = color.r;
    expect(liftedScale).toBeGreaterThan(0.1);
    expect(liftedScale).toBeLessThan(groundedScale);
    expect(liftedIntensity).toBeGreaterThan(0.05);
    expect(liftedIntensity).toBeLessThan(groundedIntensity);

    // Slot 2 (y=0.45m), Slot 3 (y=0.42m), Slot 5 (NaN): 腾空/异常 -> 干净坍缩为 0 缩放与 0 强度
    for (const slot of [2, 3, 5]) {
      pool.mesh.getMatrixAt(slot, m);
      const s = extractScale(m);
      pool.mesh.getColorAt(slot, color);
      expect(s.x).toBe(0);
      expect(s.y).toBe(0);
      expect(s.z).toBe(0);
      expect(color.r).toBe(0);
    }

    // Slot 4: 90°偏航旋转 + scaleMult = 1.25
    pool.mesh.getMatrixAt(4, m);
    const scale4 = extractScale(m);
    expect(scale4.x).toBeCloseTo(1.25, 4);
    expect(scale4.z).toBeCloseTo(1.25, 4);
    // yaw = PI/2 时局部 +Z (col 2) 应旋转至世界 +X
    expect(m.elements[8]).toBeCloseTo(1.25, 4);
    expect(Math.abs(m.elements[10])).toBeLessThan(1e-5);

    // 稀疏帧：只更新 slot 1（跳过 slot 0）时，slot 0 自动清零不留残影
    pool.beginFrame();
    pool.setFootShadow(1, 0, 0, 0, 0);
    pool.commitFrame();
    expect(pool.mesh.count).toBe(2);
    pool.mesh.getMatrixAt(0, m);
    expect(extractScale(m).x).toBe(0);

    // dispose 释放几何体和材质，但严格保留共享缓存贴图
    const sharedTex = getFootContactShadowTexture();
    const texDisposeSpy = vi.spyOn(sharedTex, 'dispose');
    const geoDisposeSpy = vi.spyOn(pool.mesh.geometry, 'dispose');
    const matDisposeSpy = vi.spyOn(mat, 'dispose');
    pool.dispose();
    expect(geoDisposeSpy).toHaveBeenCalledTimes(1);
    expect(matDisposeSpy).toHaveBeenCalledTimes(1);
    expect(texDisposeSpy).toHaveBeenCalledTimes(0);
    texDisposeSpy.mockRestore();
  });

  it('produces measurable 2K24 roughness contrast between glossy maple hardwood, matte paint lanes/apron, and semi-gloss lines', () => {
    const mockCanvases: Array<ReturnType<typeof createRasterMockCanvas>> = [];
    (globalThis as unknown as { document: unknown }).document = {
      createElement: (tag: string) => {
        if (tag === 'canvas') {
          const c = createRasterMockCanvas();
          mockCanvases.push(c);
          return c;
        }
        return {};
      },
    };

    const planeW = COURT_LENGTH + 2.6;
    const planeH = COURT_WIDTH + 2.2;
    const sampleWorld = (
      pixels: Uint8Array,
      width: number,
      height: number,
      wx: number,
      wz: number
    ) => {
      const px = Math.max(0, Math.min(width - 1, Math.floor(((wx + planeW / 2) / planeW) * width)));
      const py = Math.max(0, Math.min(height - 1, Math.floor(((wz + planeH / 2) / planeH) * height)));
      return pixels[py * width + px] / 255;
    };

    for (const pattern of ['two-tone-maple', 'parquet', 'herringbone', 'honeycomb'] as const) {
      const tex = createCourtRoughnessTexture(pattern);
      const canvas = mockCanvases[mockCanvases.length - 1];

      expect(canvas.width).toBe(512);
      expect(canvas.height).toBe(256);
      expect(tex.repeat.x).toBe(1);
      expect(tex.repeat.y).toBe(1);
      expect(tex.wrapS).toBe(THREE.ClampToEdgeWrapping);
      expect(tex.wrapT).toBe(THREE.ClampToEdgeWrapping);
      expect(tex.colorSpace).toBe(THREE.NoColorSpace);

      // 1. 采样裸硬木地板多点（翼侧 / 中场裸木）
      const woodSamples: number[] = [];
      for (const [wx, wz] of [
        [-4.5, -4.5],
        [-3.0, 4.2],
        [3.8, -4.8],
        [5.2, 4.5],
        [-6.2, -5.0],
        [6.2, 5.0],
        [-2.5, -5.5],
        [2.5, 5.5],
      ]) {
        woodSamples.push(sampleWorld(canvas.pixels, canvas.width, canvas.height, wx, wz));
      }
      const woodAvg = woodSamples.reduce((a, b) => a + b, 0) / woodSamples.length;
      const woodMin = Math.min(...woodSamples);
      const woodMax = Math.max(...woodSamples);

      // 2. 采样左右三秒区哑光油漆
      const keyCenterX = (HALF_LENGTH + FT_LINE_X) * 0.5;
      const leftKey = sampleWorld(canvas.pixels, canvas.width, canvas.height, -keyCenterX, 0.5);
      const rightKey = sampleWorld(canvas.pixels, canvas.width, canvas.height, keyCenterX, -0.5);

      // 3. 采样球场出界边围 Apron 哑光涂装
      const topApron = sampleWorld(canvas.pixels, canvas.width, canvas.height, 0, -(HALF_WIDTH + 0.6));
      const sideApron = sampleWorld(canvas.pixels, canvas.width, canvas.height, -(HALF_LENGTH + 0.8), 0);

      // 4. 采样中圈队徽哑光涂装
      const centerLogo = sampleWorld(canvas.pixels, canvas.width, canvas.height, 0, 0);

      // 5. 采样中线标线半光泽漆（避开中圈，选 wz = 5.0）
      const halfCourtLine = sampleWorld(canvas.pixels, canvas.width, canvas.height, 0, 5.0);

      // 裸硬木清漆光泽（防过曝下限 >= 0.22，保持在清漆高光区间 <= 0.40）
      expect(woodMin).toBeGreaterThanOrEqual(0.22);
      expect(woodAvg).toBeLessThanOrEqual(0.38);
      if (pattern === 'two-tone-maple') {
        expect(woodAvg).toBeGreaterThanOrEqual(0.24);
        expect(woodAvg).toBeLessThanOrEqual(0.33);
        // 板条与木纹粗糙度存在可测起伏
        expect(woodMax - woodMin).toBeGreaterThan(0.01);
      }

      // 哑光三秒区、边围 Apron、中圈队徽全部落在 0.54–0.64 区间，且显著比裸枫木更粗糙（反差 >= 0.20！）
      for (const matteSample of [leftKey, rightKey, topApron, sideApron, centerLogo]) {
        expect(matteSample).toBeGreaterThanOrEqual(0.53);
        expect(matteSample).toBeLessThanOrEqual(0.65);
        expect(matteSample - woodAvg).toBeGreaterThanOrEqual(0.2);
      }

      // 球场标线为半光泽（≈ 0.42），介于裸枫木与哑光油漆之间
      expect(halfCourtLine).toBeCloseTo(0.42, 1);
      expect(halfCourtLine).toBeGreaterThan(woodAvg);
      expect(halfCourtLine).toBeLessThan(leftKey);

      tex.dispose();
    }
  });
});

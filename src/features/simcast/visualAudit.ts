import * as THREE from 'three';
import type { SimCameraMode } from './SimCastCourt3D';
import type { SimQualityTier } from './qualityTiers';
import type { ReplayCameraCut } from './cameraDirector';

export interface PixelLuminanceMetrics {
  readonly avgLuminance: number;
  readonly overexposedPixelPct: number;
  readonly subjectContrastRatio: number;
  /** 中心球场区域平均饱和度 (0..1)，拦截整体发灰或过饱和失真 */
  readonly avgSaturation: number;
  /** 中心区域绿色通道相对红蓝均值的偏移比 G / ((R+B)/2)，精准拦截黄绿偏色/泛光污染 */
  readonly centerGreenCastRatio: number;
  /** 背景区域 RGB 通道最大偏差 (0..1)，监测背景灯光异常染色 */
  readonly bgChannelImbalance: number;
  readonly centerAvgRgb: readonly [number, number, number];
  readonly bgAvgRgb: readonly [number, number, number];
  readonly pixelGatePass: boolean;
}

export interface SimCastVisualAuditSnapshot {
  readonly timestampMs: number;
  readonly canvasCssWidth: number;
  readonly canvasCssHeight: number;
  readonly cinemaMode: boolean;
  readonly cameraMode: SimCameraMode;
  readonly replayMode: boolean;
  readonly replayCut: ReplayCameraCut | null;
  readonly qualityTier: SimQualityTier;
  readonly shadowsEnabled: boolean;
  readonly shadowMapType: 'PCFShadowMap' | 'disabled';
  readonly postFxEnabled: boolean;
  readonly bloomEnabled: boolean;
  readonly permanentFootRingsVisible: boolean;
  readonly focusScreenHeightRatio: number;
  readonly focusHeadroomRatio: number;
  readonly focusInSafeFrame: boolean;
  readonly foregroundPlayerAreaPct: number;
  readonly centerOcclusionDetected: boolean;
  readonly occlusionRatePct: number;
  readonly p95FrameTimeMs: number;
  readonly avgFrameTimeMs: number;
  readonly autoDowngradeCount: number;
  readonly drawCalls: number;
  readonly triangles: number;
  readonly pixelMetrics: PixelLuminanceMetrics | null;
  readonly heroLodActiveCount?: number;
  readonly heroLodPlayerIds?: readonly string[];
  readonly heroAssetLoaded?: boolean;
  readonly lod1AssetLoaded?: boolean;
  readonly lod1ActiveCount?: number;
}

declare global {
  interface Window {
    __SIMCAST_VISUAL_AUDIT__?: SimCastVisualAuditSnapshot;
    __SIMCAST_AUDIT_MODE__?: boolean;
    __SIMCAST_AUDIT_EXTERNAL_PIXELS__?: boolean;
  }
}

export interface InRafPixelSampleGateInput {
  auditMode: boolean;
  auditFrozen: boolean;
  externalPixels: boolean;
  needImmediateAudit: boolean;
  frameParity: number;
  documentHidden: boolean;
}

/**
 * 生产态零 gl.readPixels 阻塞门控：
 * 仅在显式视觉审计模式（window.__SIMCAST_AUDIT_MODE__ 或冻结帧）且未声明外部像素分析时，
 * 才允许在 RAF 帧末执行同步像素回读。
 */
export function shouldSampleInRafPixelMetrics(input: InRafPixelSampleGateInput): boolean {
  const explicitAuditActive = input.auditMode || input.auditFrozen;
  if (!explicitAuditActive || input.externalPixels || input.documentHidden) {
    return false;
  }
  return input.needImmediateAudit || input.frameParity % 45 === 2;
}

/**
 * 纯函数像素级画质与色彩偏移门禁审计：
 * - 亮度与曝光：avgLuminance、overexposedPixelPct
 * - 主体层次：subjectContrastRatio
 * - 色彩偏移与饱和度：centerGreenCastRatio、avgSaturation、bgChannelImbalance（拦截黄绿泛光偏色、整体发灰或异常染色）
 */
export function computePixelLuminanceMetrics(
  rgba: Uint8ClampedArray | Uint8Array,
  width: number,
  height: number
): PixelLuminanceMetrics {
  const totalPixels = Math.max(1, width * height);
  let lumaSum = 0;
  let overexposedCount = 0;
  let centerSum = 0;
  let centerSqSum = 0;
  let centerCount = 0;
  let centerR = 0;
  let centerG = 0;
  let centerB = 0;
  let centerSatSum = 0;
  let bgSum = 0;
  let bgCount = 0;
  let bgR = 0;
  let bgG = 0;
  let bgB = 0;

  const cxMin = Math.floor(width * 0.22);
  const cxMax = Math.ceil(width * 0.78);
  const cyMin = Math.floor(height * 0.2);
  const cyMax = Math.ceil(height * 0.82);

  for (let y = 0; y < height; y++) {
    const inCy = y >= cyMin && y < cyMax;
    for (let x = 0; x < width; x++) {
      const idx = (y * width + x) * 4;
      const r = rgba[idx] ?? 0;
      const g = rgba[idx + 1] ?? 0;
      const b = rgba[idx + 2] ?? 0;
      const luma = (0.2126 * r + 0.7152 * g + 0.0722 * b) / 255;
      lumaSum += luma;

      const maxCh = Math.max(r, g, b);
      const minCh = Math.min(r, g, b);
      if (maxCh >= 245 && luma >= 0.92) {
        overexposedCount += 1;
      }

      if (inCy && x >= cxMin && x < cxMax) {
        centerSum += luma;
        centerSqSum += luma * luma;
        centerR += r;
        centerG += g;
        centerB += b;
        centerSatSum += maxCh > 0 ? (maxCh - minCh) / maxCh : 0;
        centerCount += 1;
      } else {
        bgSum += luma;
        bgR += r;
        bgG += g;
        bgB += b;
        bgCount += 1;
      }
    }
  }

  const avgLuminance = lumaSum / totalPixels;
  const overexposedPixelPct = (overexposedCount / totalPixels) * 100;
  const safeCenter = Math.max(1, centerCount);
  const safeBg = Math.max(1, bgCount);
  const centerMean = centerSum / safeCenter;
  const bgMean = bgSum / safeBg;
  const centerVariance = Math.max(0, centerSqSum / safeCenter - centerMean * centerMean);
  const centerStd = Math.sqrt(centerVariance);

  const avgCenterR = centerR / safeCenter;
  const avgCenterG = centerG / safeCenter;
  const avgCenterB = centerB / safeCenter;
  const avgBgR = bgR / safeBg;
  const avgBgG = bgG / safeBg;
  const avgBgB = bgB / safeBg;

  const avgSaturation = centerSatSum / safeCenter;
  // 中心绿色偏色比：正常暖木地板 + 球衣在 ~0.85–1.18，严重黄绿偏色/绿雾会突破 > 1.28
  const centerRbAvg = Math.max(12, (avgCenterR + avgCenterB) * 0.5);
  const centerGreenCastRatio = avgCenterG / centerRbAvg;
  const bgChannelImbalance =
    (Math.max(avgBgR, avgBgG, avgBgB) - Math.min(avgBgR, avgBgG, avgBgB)) / 255;

  const separationRatio = (Math.max(centerMean, bgMean) + 0.05) / (Math.min(centerMean, bgMean) + 0.05);
  const subjectContrastRatio = separationRatio * (1 + centerStd * 1.4);

  const pixelGatePass =
    avgLuminance >= 0.08 &&
    avgLuminance <= 0.62 &&
    overexposedPixelPct <= 4.0 &&
    subjectContrastRatio >= 1.12 &&
    avgSaturation >= 0.08 &&
    avgSaturation <= 0.72 &&
    centerGreenCastRatio <= 1.28 &&
    bgChannelImbalance <= 0.28;

  return {
    avgLuminance: Number(avgLuminance.toFixed(4)),
    overexposedPixelPct: Number(overexposedPixelPct.toFixed(2)),
    subjectContrastRatio: Number(subjectContrastRatio.toFixed(3)),
    avgSaturation: Number(avgSaturation.toFixed(3)),
    centerGreenCastRatio: Number(centerGreenCastRatio.toFixed(3)),
    bgChannelImbalance: Number(bgChannelImbalance.toFixed(3)),
    centerAvgRgb: [Math.round(avgCenterR), Math.round(avgCenterG), Math.round(avgCenterB)],
    bgAvgRgb: [Math.round(avgBgR), Math.round(avgBgG), Math.round(avgBgB)],
    pixelGatePass,
  };
}

let cachedReadbackBuf: Uint8Array | null = null;
const cachedDownsample64x36 = new Uint8Array(64 * 36 * 4);

/**
 * 在当前 RAF 渲染完成后低开销下采样（64×36）读取 WebGL 画布真实像素指标：
 * 优先直接走 `gl.readPixels` 读取当前帧缓冲并跨步下采样（规避 SwiftShader 软件 WebGL 下 `drawImage(glCanvas)` 阻塞/黑帧），
 * 仅在无 WebGL 上下文时回退至 2D `drawImage`。
 */
export function sampleWebGLCanvasPixelMetrics(
  glCanvas: HTMLCanvasElement,
  scratchCanvas: HTMLCanvasElement,
  glContext?: WebGLRenderingContext | WebGL2RenderingContext | null
): PixelLuminanceMetrics | null {
  if (typeof document === 'undefined' || glCanvas.width <= 0 || glCanvas.height <= 0) {
    return null;
  }
  const sw = 64;
  const sh = 36;

  // 1. 优先直接 WebGL readPixels（与渲染同步、不依赖浏览器 2D 合成器拷贝）
  const gl = glContext ?? null;
  if (gl && gl.drawingBufferWidth > 0 && gl.drawingBufferHeight > 0) {
    try {
      const bw = gl.drawingBufferWidth;
      const bh = gl.drawingBufferHeight;
      const needed = bw * bh * 4;
      if (!cachedReadbackBuf || cachedReadbackBuf.length < needed) {
        cachedReadbackBuf = new Uint8Array(needed);
      }
      gl.readPixels(0, 0, bw, bh, gl.RGBA, gl.UNSIGNED_BYTE, cachedReadbackBuf);
      // WebGL 像素原点在左下角，按 Y 翻转跨步采样至 64×36
      for (let y = 0; y < sh; y++) {
        const srcY = Math.max(0, Math.min(bh - 1, bh - 1 - Math.floor(((y + 0.5) * bh) / sh)));
        const rowOff = srcY * bw;
        for (let x = 0; x < sw; x++) {
          const srcX = Math.max(0, Math.min(bw - 1, Math.floor(((x + 0.5) * bw) / sw)));
          const sIdx = (rowOff + srcX) * 4;
          const dIdx = (y * sw + x) * 4;
          cachedDownsample64x36[dIdx] = cachedReadbackBuf[sIdx];
          cachedDownsample64x36[dIdx + 1] = cachedReadbackBuf[sIdx + 1];
          cachedDownsample64x36[dIdx + 2] = cachedReadbackBuf[sIdx + 2];
          cachedDownsample64x36[dIdx + 3] = 255;
        }
      }
      return computePixelLuminanceMetrics(cachedDownsample64x36, sw, sh);
    } catch {
      // 回退至 2D drawImage 兜底
    }
  }

  if (scratchCanvas.width !== sw) scratchCanvas.width = sw;
  if (scratchCanvas.height !== sh) scratchCanvas.height = sh;
  const ctx = scratchCanvas.getContext('2d', { willReadFrequently: true });
  if (!ctx) return null;
  try {
    ctx.drawImage(glCanvas, 0, 0, sw, sh);
    const imgData = ctx.getImageData(0, 0, sw, sh);
    return computePixelLuminanceMetrics(imgData.data, sw, sh);
  } catch {
    return null;
  }
}

// 模块级预分配投影暂存向量（消除每帧 evaluateFocusScreenFraming / evaluateForegroundPlayerAreaPct 堆分配）
const scratchAuditFeet = new THREE.Vector3();
const scratchAuditHead = new THREE.Vector3();

export interface FocusScreenFramingResult {
  heightRatio: number;
  headroomRatio: number;
  inSafeFrame: boolean;
}

/**
 * 投影焦点球员头顶与脚底世界坐标至屏幕 NDC 空间，校验构图占比与安全框留白
 */
export function evaluateFocusScreenFraming(
  camera: THREE.PerspectiveCamera,
  focusPos: THREE.Vector3,
  focusJumpY: number,
  focusHeightMeters: number,
  out?: FocusScreenFramingResult
): FocusScreenFramingResult {
  scratchAuditFeet.set(focusPos.x, focusJumpY, focusPos.z).project(camera);
  scratchAuditHead.set(focusPos.x, focusJumpY + focusHeightMeters, focusPos.z).project(camera);

  const heightRatio = Math.max(0, Math.min(1.5, Math.abs(scratchAuditHead.y - scratchAuditFeet.y) * 0.5));
  const headroomRatio = (1 - scratchAuditHead.y) * 0.5;
  const centerXOk = Math.abs(scratchAuditHead.x) <= 0.78 && Math.abs(scratchAuditFeet.x) <= 0.78;
  const inFront =
    scratchAuditHead.z >= -1 &&
    scratchAuditHead.z <= 1 &&
    scratchAuditFeet.z >= -1 &&
    scratchAuditFeet.z <= 1;
  const inSafeFrame = inFront && centerXOk && headroomRatio >= 0.04 && scratchAuditFeet.y >= -0.96;

  const hRatio = Number(heightRatio.toFixed(3));
  const hrRatio = Number(headroomRatio.toFixed(3));
  if (out) {
    out.heightRatio = hRatio;
    out.headroomRatio = hrRatio;
    out.inSafeFrame = inSafeFrame;
    return out;
  }

  return {
    heightRatio: hRatio,
    headroomRatio: hrRatio,
    inSafeFrame,
  };
}

/**
 * 计算屏幕空间中非焦点前景球员占画面的最大估算面积百分比（监测近景旁人抢占下屏问题）
 */
export function evaluateForegroundPlayerAreaPct(
  camera: THREE.PerspectiveCamera,
  focusPos: THREE.Vector3,
  otherPlayerPositions: readonly THREE.Vector3[]
): number {
  const focusDist = camera.position.distanceTo(focusPos);
  let totalAreaPct = 0;

  for (let i = 0; i < otherPlayerPositions.length; i++) {
    const other = otherPlayerPositions[i];
    if (other.distanceToSquared(focusPos) < 0.16) continue;
    const dist = camera.position.distanceTo(other);
    if (dist >= focusDist - 0.35 || dist < 0.4) continue;

    scratchAuditHead.set(other.x, 1.98, other.z).project(camera);
    scratchAuditFeet.set(other.x, 0.0, other.z).project(camera);
    if (scratchAuditHead.z < -1 || scratchAuditHead.z > 1) continue;
    if (Math.abs(scratchAuditHead.x) > 1.05) continue;

    const topY = Math.min(1, Math.max(-1, scratchAuditHead.y));
    const botY = Math.min(1, Math.max(-1, scratchAuditFeet.y));
    const visH = Math.max(0, (topY - botY) * 0.5);
    const estW = Math.min(0.45, visH * 0.34);
    totalAreaPct += visH * estW * 100;
  }

  return Number(Math.min(100, totalAreaPct).toFixed(2));
}

export class SimCastVisualAuditTracker {
  private readonly frameTimes: number[] = [];
  private readonly sortedScratch: number[] = [];
  private totalSamples = 0;
  private occludedSamples = 0;
  private lastRawFrameMs = 16.7;
  private consecutiveSpikeCount = 0;
  private readonly maxWindow = 120;

  recordFrame(frameMs: number, occluded: boolean): void {
    const safeMs = Math.max(0.5, frameMs);
    if (safeMs > 120 && this.lastRawFrameMs < 45 && this.consecutiveSpikeCount === 0) {
      this.consecutiveSpikeCount = 1;
      this.lastRawFrameMs = safeMs;
      return;
    }

    if (safeMs > 85) {
      this.consecutiveSpikeCount += 1;
    } else {
      this.consecutiveSpikeCount = 0;
    }
    this.lastRawFrameMs = safeMs;

    const clamped = Math.min(200, safeMs);
    this.frameTimes.push(clamped);
    if (this.frameTimes.length > this.maxWindow) {
      this.frameTimes.shift();
    }
    this.totalSamples += 1;
    if (occluded) this.occludedSamples += 1;
  }

  getRecentFrameTimes(): readonly number[] {
    return this.frameTimes;
  }

  getP95FrameTimeMs(): number {
    const len = this.frameTimes.length;
    if (len === 0) return 0;
    this.sortedScratch.length = len;
    for (let i = 0; i < len; i++) {
      this.sortedScratch[i] = this.frameTimes[i];
    }
    this.sortedScratch.sort((a, b) => a - b);
    const idx = Math.min(len - 1, Math.floor(len * 0.95));
    return Number(this.sortedScratch[idx].toFixed(2));
  }

  getAvgFrameTimeMs(): number {
    if (this.frameTimes.length === 0) return 0;
    const sum = this.frameTimes.reduce((acc, v) => acc + v, 0);
    return Number((sum / this.frameTimes.length).toFixed(2));
  }

  getOcclusionRatePct(): number {
    if (this.totalSamples === 0) return 0;
    return Number(((this.occludedSamples / this.totalSamples) * 100).toFixed(2));
  }

  resetFrameWindow(): void {
    this.frameTimes.length = 0;
    this.consecutiveSpikeCount = 0;
    this.lastRawFrameMs = 16.7;
  }

  publishSnapshot(snapshot: SimCastVisualAuditSnapshot): void {
    if (typeof window !== 'undefined') {
      window.__SIMCAST_VISUAL_AUDIT__ = snapshot;
    }
  }
}

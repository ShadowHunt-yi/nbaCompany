import * as THREE from 'three';
import type { SimCameraMode } from './SimCastCourt3D';
import type { SimQualityTier } from './qualityTiers';
import type { ReplayCameraCut } from './cameraDirector';

export interface PixelLuminanceMetrics {
  readonly avgLuminance: number;
  readonly overexposedPixelPct: number;
  readonly subjectContrastRatio: number;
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
}

declare global {
  interface Window {
    __SIMCAST_VISUAL_AUDIT__?: SimCastVisualAuditSnapshot;
  }
}

/**
 * 纯函数像素级画质门禁审计（平均亮度、过曝像素占比、中心/背景主体对比度）
 * - 有效拦截高画质 Bloom 过曝、整体发白起雾、全黑渲染失败等回归问题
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
  let bgSum = 0;
  let bgCount = 0;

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
      if (maxCh >= 245 && luma >= 0.92) {
        overexposedCount += 1;
      }

      if (inCy && x >= cxMin && x < cxMax) {
        centerSum += luma;
        centerSqSum += luma * luma;
        centerCount += 1;
      } else {
        bgSum += luma;
        bgCount += 1;
      }
    }
  }

  const avgLuminance = lumaSum / totalPixels;
  const overexposedPixelPct = (overexposedCount / totalPixels) * 100;
  const centerMean = centerCount > 0 ? centerSum / centerCount : avgLuminance;
  const bgMean = bgCount > 0 ? bgSum / bgCount : avgLuminance;
  const centerVariance = Math.max(0, centerSqSum / Math.max(1, centerCount) - centerMean * centerMean);
  const centerStd = Math.sqrt(centerVariance);

  // 主体对比度综合衡量中心球场与边缘球馆明暗分离度 + 中心纹理局部反差
  const separationRatio = (Math.max(centerMean, bgMean) + 0.05) / (Math.min(centerMean, bgMean) + 0.05);
  const subjectContrastRatio = separationRatio * (1 + centerStd * 1.4);

  const pixelGatePass =
    avgLuminance >= 0.08 &&
    avgLuminance <= 0.62 &&
    overexposedPixelPct <= 4.0 &&
    subjectContrastRatio >= 1.12;

  return {
    avgLuminance: Number(avgLuminance.toFixed(4)),
    overexposedPixelPct: Number(overexposedPixelPct.toFixed(2)),
    subjectContrastRatio: Number(subjectContrastRatio.toFixed(3)),
    pixelGatePass,
  };
}

/**
 * 在当前 RAF 渲染完成后低开销下采样（64×36）读取 WebGL 画布真实像素指标
 */
export function sampleWebGLCanvasPixelMetrics(
  glCanvas: HTMLCanvasElement,
  scratchCanvas: HTMLCanvasElement
): PixelLuminanceMetrics | null {
  if (typeof document === 'undefined' || glCanvas.width <= 0 || glCanvas.height <= 0) {
    return null;
  }
  const sw = 64;
  const sh = 36;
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

/**
 * 投影焦点球员头顶与脚底世界坐标至屏幕 NDC 空间，校验构图占比与安全框留白
 */
export function evaluateFocusScreenFraming(
  camera: THREE.PerspectiveCamera,
  focusPos: THREE.Vector3,
  focusJumpY: number,
  focusHeightMeters: number
): { heightRatio: number; headroomRatio: number; inSafeFrame: boolean } {
  const feet = new THREE.Vector3(focusPos.x, focusJumpY, focusPos.z).project(camera);
  const head = new THREE.Vector3(focusPos.x, focusJumpY + focusHeightMeters, focusPos.z).project(camera);

  const heightRatio = Math.max(0, Math.min(1.5, Math.abs(head.y - feet.y) * 0.5));
  const headroomRatio = (1 - head.y) * 0.5;
  const centerXOk = Math.abs(head.x) <= 0.78 && Math.abs(feet.x) <= 0.78;
  const inFront = head.z >= -1 && head.z <= 1 && feet.z >= -1 && feet.z <= 1;
  const inSafeFrame = inFront && centerXOk && headroomRatio >= 0.04 && feet.y >= -0.96;

  return {
    heightRatio: Number(heightRatio.toFixed(3)),
    headroomRatio: Number(headroomRatio.toFixed(3)),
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

  for (const other of otherPlayerPositions) {
    if (other.distanceToSquared(focusPos) < 0.16) continue;
    const dist = camera.position.distanceTo(other);
    // 仅统计站在焦点球员前方（更靠近镜头）的非焦点球员
    if (dist >= focusDist - 0.35 || dist < 0.4) continue;

    const headNdc = new THREE.Vector3(other.x, 1.98, other.z).project(camera);
    const feetNdc = new THREE.Vector3(other.x, 0.0, other.z).project(camera);
    if (headNdc.z < -1 || headNdc.z > 1) continue;
    if (Math.abs(headNdc.x) > 1.05) continue;

    const topY = Math.min(1, Math.max(-1, headNdc.y));
    const botY = Math.min(1, Math.max(-1, feetNdc.y));
    const visH = Math.max(0, (topY - botY) * 0.5);
    const estW = Math.min(0.45, visH * 0.34);
    totalAreaPct += visH * estW * 100;
  }

  return Number(Math.min(100, totalAreaPct).toFixed(2));
}

export class SimCastVisualAuditTracker {
  private readonly frameTimes: number[] = [];
  private totalSamples = 0;
  private occludedSamples = 0;
  private lastRawFrameMs = 16.7;
  private consecutiveSpikeCount = 0;
  private readonly maxWindow = 120;

  recordFrame(frameMs: number, occluded: boolean): void {
    const safeMs = Math.max(0.5, frameMs);
    // 仅过滤孤立的单帧毛刺（如截图/GC/切标签造成的单次 > 120ms 尖峰，且上一帧流畅 < 45ms）；
    // 若连续出现高耗时帧（极端低配设备持续 < 12fps，100–200ms/帧），绝不丢弃，钳制上限 200ms 并计入样本以触发降档保护！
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
    if (this.frameTimes.length === 0) return 0;
    const sorted = [...this.frameTimes].sort((a, b) => a - b);
    const idx = Math.min(sorted.length - 1, Math.floor(sorted.length * 0.95));
    return Number(sorted[idx].toFixed(2));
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

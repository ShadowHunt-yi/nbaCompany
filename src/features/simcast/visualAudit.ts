import * as THREE from 'three';
import type { SimCameraMode } from './SimCastCourt3D';
import type { SimQualityTier } from './qualityTiers';
import type { ReplayCameraCut } from './cameraDirector';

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
  readonly postFxEnabled: boolean;
  readonly permanentFootRingsVisible: boolean;
  readonly focusScreenHeightRatio: number;
  readonly focusHeadroomRatio: number;
  readonly focusInSafeFrame: boolean;
  readonly centerOcclusionDetected: boolean;
  readonly occlusionRatePct: number;
  readonly p95FrameTimeMs: number;
  readonly avgFrameTimeMs: number;
  readonly drawCalls: number;
  readonly triangles: number;
}

declare global {
  interface Window {
    __SIMCAST_VISUAL_AUDIT__?: SimCastVisualAuditSnapshot;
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
  // NDC y ∈ [-1, 1] -> 顶部留白比例 = (1 - head.y) / 2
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

export class SimCastVisualAuditTracker {
  private readonly frameTimes: number[] = [];
  private totalSamples = 0;
  private occludedSamples = 0;
  private readonly maxWindow = 120;

  recordFrame(frameMs: number, occluded: boolean): void {
    const clamped = Math.max(0.5, Math.min(120, frameMs));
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
  }

  publishSnapshot(snapshot: SimCastVisualAuditSnapshot): void {
    if (typeof window !== 'undefined') {
      window.__SIMCAST_VISUAL_AUDIT__ = snapshot;
    }
  }
}

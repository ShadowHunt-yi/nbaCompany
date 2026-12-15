import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import {
  SIM_QUALITY_ORDER,
  SIM_QUALITY_PRESETS,
  createAutoDowngradeState,
  downgradeQualityTier,
  evaluateSustainedSlowWindow,
  stepAutoDowngradeClock,
} from '../qualityTiers';
import { enablePrimaryRigShadows } from '../lightingAndPostFx';
import {
  ARENA_OCCLUDER_BOXES,
  computeSafeFrameDistance,
  evaluateCameraDirector,
  findCameraSightlineOccluder,
  intersectSegmentAABB,
  type CameraDirectorInput,
} from '../cameraDirector';
import {
  SimCastVisualAuditTracker,
  computePixelLuminanceMetrics,
  evaluateFocusScreenFraming,
  evaluateForegroundPlayerAreaPct,
} from '../visualAudit';
import { cn } from '@/utils/cn';
import { createPersistentPlayer } from '../simcastSceneBuilders';
import {
  createSharedRigGeometries,
  disposeSharedRigGeometries,
} from '../proceduralAnimEngine';
import { HOOP_X } from '@/engine/courtGeometry';

function makeBaseDirectorInput(overrides: Partial<CameraDirectorInput> = {}): CameraDirectorInput {
  return {
    mode: 'closeup',
    replayMode: false,
    fovDeg: 36,
    aspect: 1248 / 542,
    playbackSec: 1.5,
    tNorm: 0.45,
    tReleaseSec: 2.2,
    tImpactSec: 2.8,
    tPlayEndSec: 3.0,
    offSign: 1,
    isShotPlay: true,
    isDunk: false,
    isBlock: false,
    isFreeThrow: false,
    isHighlight: false,
    isIsoDribble: false,
    focusPos: new THREE.Vector3(6.5, 0, -4.8),
    focusJumpY: 0,
    focusHeightMeters: 2.02,
    actorPos: new THREE.Vector3(6.5, 0, -4.8),
    ballPos: new THREE.Vector3(6.8, 0.95, -4.6),
    otherPlayerPositions: [],
    ...overrides,
  };
}

describe('SimCast 2.0 3-Tier Quality, Time-Based Auto-Downgrade, Color-Cast Pixel Gates, Selective Shadows & Camera Director', () => {
  it('defines 3 distinct quality tiers and downgrades a simulated 5fps device within 5 seconds of wall time', () => {
    expect(SIM_QUALITY_ORDER).toEqual(['low', 'medium', 'high']);
    expect(SIM_QUALITY_PRESETS.low.enableShadows).toBe(false);
    expect(SIM_QUALITY_PRESETS.medium.enableShadows).toBe(true);
    expect(SIM_QUALITY_PRESETS.medium.shadowMapSize).toBe(1024);
    expect(SIM_QUALITY_PRESETS.high.shadowMapSize).toBe(2048);
    expect(SIM_QUALITY_PRESETS.high.enableVignette).toBe(true);
    expect(SIM_QUALITY_PRESETS.high.maxPixelRatio).toBeGreaterThan(
      SIM_QUALITY_PRESETS.medium.maxPixelRatio
    );

    expect(downgradeQualityTier('high')).toBe('medium');
    expect(downgradeQualityTier('medium')).toBe('low');
    expect(downgradeQualityTier('low')).toBe('low');

    // 普通流畅 vs 孤立尖峰 vs 持续慢帧
    const fastFrames = Array.from({ length: 60 }, () => 12.5);
    const spikeOnlyFrames = Array.from({ length: 60 }, (_, i) => (i < 56 ? 13.0 : 32.0));
    expect(evaluateSustainedSlowWindow(fastFrames).isSlow).toBe(false);
    expect(evaluateSustainedSlowWindow(spikeOnlyFrames).isSlow).toBe(false);

    // 串联时钟测试：模拟极端 5fps（每帧 200ms），验证从启动预热 1.5s 到触发自动降档总耗时 <= 5.0 秒！
    const tracker = new SimCastVisualAuditTracker();
    const state = createAutoDowngradeState(1.5);
    let elapsedTotalSec = 0;
    let downgradedAtSec: number | null = null;
    for (let step = 0; step < 30; step++) {
      const frameMs = 200; // 5fps
      const dtSec = frameMs / 1000;
      elapsedTotalSec += dtSec;
      if (state.warmupSecRemaining <= 0) {
        tracker.recordFrame(frameMs, false);
      }
      if (stepAutoDowngradeClock(state, dtSec, tracker.getRecentFrameTimes(), 'high', 1.0)) {
        downgradedAtSec = Number(elapsedTotalSec.toFixed(2));
        break;
      }
    }
    expect(downgradedAtSec).not.toBeNull();
    expect(downgradedAtSec!).toBeGreaterThanOrEqual(2.5);
    expect(downgradedAtSec!).toBeLessThanOrEqual(5.0);

    // 手动锁定后绝不自动降档；切回自动模式后可再次响应降档
    state.autoEnabled = false;
    state.evalElapsedSec = 0;
    expect(stepAutoDowngradeClock(state, 0.5, tracker.getRecentFrameTimes(), 'high', 1.0)).toBe(false);
    expect(stepAutoDowngradeClock(state, 0.5, tracker.getRecentFrameTimes(), 'high', 1.0)).toBe(false);
    state.autoEnabled = true;
    state.consecutiveSlowWindows = 1;
    state.evalElapsedSec = 0.5;
    expect(stepAutoDowngradeClock(state, 0.5, tracker.getRecentFrameTimes(), 'high', 1.0)).toBe(true);

    expect(cn('a', false && 'b', undefined, null, 'c')).toBe('a c');
  });

  it('enforces brightness, overexposure, contrast, saturation & green color-cast pixel gates', () => {
    const w = 32;
    const h = 18;
    const makeFrame = (
      centerRgb: [number, number, number],
      bgRgb: [number, number, number],
      noiseAmp = 24
    ) => {
      const buf = new Uint8ClampedArray(w * h * 4);
      for (let y = 0; y < h; y++) {
        const inCenter = y >= 4 && y < 14;
        for (let x = 0; x < w; x++) {
          const isCenter = inCenter && x >= 7 && x < 25;
          const base = isCenter ? centerRgb : bgRgb;
          const jitter = ((x * 13 + y * 7) % 5 - 2) * (noiseAmp * 0.5);
          const idx = (y * w + x) * 4;
          buf[idx] = Math.max(0, Math.min(255, base[0] + jitter));
          buf[idx + 1] = Math.max(0, Math.min(255, base[1] + jitter));
          buf[idx + 2] = Math.max(0, Math.min(255, base[2] + jitter));
          buf[idx + 3] = 255;
        }
      }
      return buf;
    };

    // 1. 正常广播画面 -> 亮度/曝光/对比度/饱和度/色偏全部通过
    const balanced = computePixelLuminanceMetrics(
      makeFrame([155, 118, 76], [24, 28, 36], 28),
      w,
      h
    );
    expect(balanced.pixelGatePass).toBe(true);
    expect(balanced.overexposedPixelPct).toBeLessThanOrEqual(4.0);
    expect(balanced.centerGreenCastRatio).toBeLessThanOrEqual(1.28);
    expect(balanced.avgSaturation).toBeGreaterThan(0.15);

    // 2. 对抗样本：高画质过曝发白起雾 -> 必须拦截
    const overexposed = computePixelLuminanceMetrics(
      makeFrame([252, 249, 245], [190, 192, 195], 6),
      w,
      h
    );
    expect(overexposed.overexposedPixelPct).toBeGreaterThan(25);
    expect(overexposed.pixelGatePass).toBe(false);

    // 3. 对抗样本：黄绿色严重偏色/绿雾（即便平均亮度与过曝比例正常！） -> 必须被色偏门禁拦截！
    const greenTinted = computePixelLuminanceMetrics(
      makeFrame([108, 172, 68], [22, 42, 24], 20),
      w,
      h
    );
    expect(greenTinted.overexposedPixelPct).toBe(0);
    expect(greenTinted.centerGreenCastRatio).toBeGreaterThan(1.5);
    expect(greenTinted.pixelGatePass).toBe(false);

    // 4. 对抗样本：全灰失色画面（平均饱和度 < 0.08） -> 必须拦截
    const washedGrey = computePixelLuminanceMetrics(
      makeFrame([118, 120, 119], [40, 41, 40], 14),
      w,
      h
    );
    expect(washedGrey.avgSaturation).toBeLessThan(0.08);
    expect(washedGrey.pixelGatePass).toBe(false);

    // 5. 对抗样本：WebGL 黑屏 -> 必须拦截
    const black = computePixelLuminanceMetrics(makeFrame([4, 4, 4], [2, 2, 2], 0), w, h);
    expect(black.pixelGatePass).toBe(false);
  });

  it('guarantees zero static center-zone occlusion, safe-frame framing, and avoids foreground closeup blockers', () => {
    const testSpots: Array<[number, number]> = [
      [0, 0],
      [11.8, -6.4],
      [11.8, 6.4],
      [-11.8, -6.4],
      [-11.8, 6.4],
      [HOOP_X - 1.5, -5.8],
      [HOOP_X - 1.5, 5.8],
      [HOOP_X - 0.8, 0.2],
      [4.5, -6.6],
      [-4.5, -6.6],
      [4.5, 6.6],
      [-4.5, 6.6],
    ];

    const cam = new THREE.PerspectiveCamera(36, 1248 / 542, 0.1, 125);

    for (const [fx, fz] of testSpots) {
      const focusPos = new THREE.Vector3(fx, 0, fz);
      const out = evaluateCameraDirector(
        makeBaseDirectorInput({
          mode: 'closeup',
          focusPos,
          actorPos: focusPos,
          ballPos: new THREE.Vector3(fx + 0.3, 1.0, fz),
        }),
        null
      );

      expect(Math.abs(out.desiredPos.x)).toBeLessThanOrEqual(13.6);
      expect(out.desiredPos.z).toBeGreaterThanOrEqual(-7.5);
      expect(out.desiredPos.z).toBeLessThanOrEqual(9.4);

      const hit = findCameraSightlineOccluder(out.desiredPos, out.desiredLook, ARENA_OCCLUDER_BOXES);
      expect(hit).toBeNull();

      cam.position.copy(out.desiredPos);
      cam.lookAt(out.desiredLook);
      cam.updateMatrixWorld();
      const framing = evaluateFocusScreenFraming(cam, focusPos, 0, 2.02);
      expect(framing.inSafeFrame).toBe(true);
      expect(framing.heightRatio).toBeGreaterThanOrEqual(0.42);
      expect(framing.heightRatio).toBeLessThanOrEqual(0.76);
      expect(framing.headroomRatio).toBeGreaterThanOrEqual(0.04);
    }

    const focusMid = new THREE.Vector3(4.0, 0, 0.0);
    const unobstructed = evaluateCameraDirector(
      makeBaseDirectorInput({
        mode: 'closeup',
        focusPos: focusMid,
        actorPos: focusMid,
        ballPos: new THREE.Vector3(4.2, 1.0, 0.1),
        otherPlayerPositions: [],
      }),
      null
    );
    const blockerNearCam = unobstructed.desiredPos.clone().lerp(focusMid, 0.35);
    blockerNearCam.y = 0;
    const avoided = evaluateCameraDirector(
      makeBaseDirectorInput({
        mode: 'closeup',
        aspect: 1248 / 542,
        focusPos: focusMid,
        actorPos: focusMid,
        ballPos: new THREE.Vector3(4.2, 1.0, 0.1),
        otherPlayerPositions: [focusMid, blockerNearCam],
      }),
      null
    );
    expect(avoided.desiredPos.distanceTo(unobstructed.desiredPos)).toBeGreaterThan(1.2);
    cam.position.copy(avoided.desiredPos);
    cam.lookAt(avoided.desiredLook);
    cam.updateMatrixWorld();
    const fgArea = evaluateForegroundPlayerAreaPct(cam, focusMid, [focusMid, blockerNearCam]);
    expect(fgArea).toBeLessThan(12);

    const idealDist = computeSafeFrameDistance(2.02, 36, 0.58);
    expect(idealDist).toBeGreaterThan(4.8);
    expect(idealDist).toBeLessThan(6.2);
  });

  it('anticipates shots in predictive director mode and edits 3 distinct unobstructed cuts in instant replay', () => {
    const normalDir = evaluateCameraDirector(
      makeBaseDirectorInput({
        mode: 'director',
        playbackSec: 1.0,
        tReleaseSec: 2.2,
        focusPos: new THREE.Vector3(6.2, 0, 3.2),
        actorPos: new THREE.Vector3(6.2, 0, 3.2),
      }),
      null
    );
    const preReleaseDir = evaluateCameraDirector(
      makeBaseDirectorInput({
        mode: 'director',
        playbackSec: 1.85,
        tReleaseSec: 2.2,
        focusPos: new THREE.Vector3(6.2, 0, 3.2),
        actorPos: new THREE.Vector3(6.2, 0, 3.2),
      }),
      null
    );
    expect(preReleaseDir.desiredPos.distanceTo(normalDir.desiredPos)).toBeGreaterThan(3.0);
    expect(findCameraSightlineOccluder(preReleaseDir.desiredPos, preReleaseDir.desiredLook)).toBeNull();

    const cut1 = evaluateCameraDirector(
      makeBaseDirectorInput({ mode: 'broadcast', replayMode: true, tNorm: 0.2 }),
      null
    );
    expect(cut1.replayCut).toBe('baseline-closeup');
    expect(cut1.shouldSnapCut).toBe(false);

    const cut2 = evaluateCameraDirector(
      makeBaseDirectorInput({ mode: 'broadcast', replayMode: true, tNorm: 0.58 }),
      cut1.replayCut
    );
    expect(cut2.replayCut).toBe('side-slowmo');
    expect(cut2.shouldSnapCut).toBe(true);

    const cut3 = evaluateCameraDirector(
      makeBaseDirectorInput({ mode: 'broadcast', replayMode: true, tNorm: 0.88 }),
      cut2.replayCut
    );
    expect(cut3.replayCut).toBe('rim-landing');
    expect(cut3.shouldSnapCut).toBe(true);
  });

  it('restricts shadow casting to primary silhouette meshes, filters isolated spikes, and hides default foot rings', () => {
    const stanchion = ARENA_OCCLUDER_BOXES[1];
    const hitT = intersectSegmentAABB(HOOP_X + 3.5, 2.0, 0, HOOP_X - 2.0, 2.0, 0, stanchion);
    expect(hitT).not.toBeNull();

    const tracker = new SimCastVisualAuditTracker();
    for (let i = 0; i < 100; i++) {
      tracker.recordFrame(i < 95 ? 12.0 : 20.0, i < 2);
    }
    // 孤立单帧卡顿毛刺（> 120ms 且前一帧流畅）被过滤，不影响 p95
    tracker.recordFrame(180, false);
    expect(tracker.getP95FrameTimeMs()).toBe(20);

    const sharedGeos = createSharedRigGeometries();
    const player = createPersistentPlayer(sharedGeos, 'home', 0, '#007A33', '#BA9653');
    enablePrimaryRigShadows(player.rig, true);

    let shadowCasters = 0;
    let totalMeshes = 0;
    player.rig.pelvisPivot.traverse((obj) => {
      if (obj instanceof THREE.Mesh) {
        totalMeshes += 1;
        if (obj.castShadow) shadowCasters += 1;
      }
    });
    // 只允许主要剪影网格投射阴影，跳过手指、鞋带、发带、嘴唇、眼球等细节网格！
    expect(shadowCasters).toBeGreaterThan(0);
    expect(shadowCasters).toBeLessThan(totalMeshes * 0.55);

    expect(player.ringMesh.visible).toBe(false);
    expect(player.rig.skinMat.roughness).toBeGreaterThanOrEqual(0.65);
    expect(player.rig.torsoMat.roughness).toBeGreaterThanOrEqual(0.75);
    disposeSharedRigGeometries(sharedGeos);
  });
});

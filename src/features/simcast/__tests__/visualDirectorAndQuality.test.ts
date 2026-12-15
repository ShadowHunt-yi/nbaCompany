import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import {
  SIM_QUALITY_ORDER,
  SIM_QUALITY_PRESETS,
  createAutoDowngradeState,
  downgradeQualityTier,
  evaluateSustainedSlowWindow,
  shouldAutoDowngradeQuality,
} from '../qualityTiers';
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

describe('SimCast 2.0 Visual Quality Tiers, Anti-Overexposure Gates, Predictive Camera Director & Grounding Audit', () => {
  it('calibrates High/Ultra bloom safely to prevent hardwood/jersey overexposure and enforces sustained-window auto-downgrade', () => {
    expect(SIM_QUALITY_ORDER).toEqual(['low', 'medium', 'high', 'ultra']);
    expect(SIM_QUALITY_PRESETS.low.enableShadows).toBe(false);
    expect(SIM_QUALITY_PRESETS.low.enablePostFx).toBe(false);
    expect(SIM_QUALITY_PRESETS.medium.enableShadows).toBe(true);
    expect(SIM_QUALITY_PRESETS.medium.enablePmremEnv).toBe(true);

    // P0/P2 过曝与性能门禁：High/Ultra 均关闭全屏 Bloom 与无谓 EffectComposer，改用零 GPU 开销 CSS 暗角
    expect(SIM_QUALITY_PRESETS.high.enablePostFx).toBe(false);
    expect(SIM_QUALITY_PRESETS.high.enableBloom).toBe(false);
    expect(SIM_QUALITY_PRESETS.high.bloomStrength).toBe(0);
    expect(SIM_QUALITY_PRESETS.high.enableVignette).toBe(true);
    expect(SIM_QUALITY_PRESETS.ultra.enablePostFx).toBe(false);
    expect(SIM_QUALITY_PRESETS.ultra.enableBloom).toBe(false);
    expect(SIM_QUALITY_PRESETS.ultra.bloomStrength).toBe(0);
    expect(SIM_QUALITY_PRESETS.ultra.maxPixelRatio).toBeGreaterThan(
      SIM_QUALITY_PRESETS.high.maxPixelRatio
    );

    expect(downgradeQualityTier('ultra')).toBe('high');
    expect(downgradeQualityTier('high')).toBe('medium');
    expect(downgradeQualityTier('medium')).toBe('low');
    expect(downgradeQualityTier('low')).toBe('low');

    // P1 自动降档稳定性门禁：预热期间、仅单次慢窗口、或切换手动锁定时绝不误降档；必须连续 3 窗口持续偏慢才降档
    const fastFrames = Array.from({ length: 80 }, () => 12.5);
    const slowFrames = Array.from({ length: 80 }, () => 27.0);
    const spikeOnlyFrames = Array.from({ length: 80 }, (_, i) => (i < 74 ? 13.0 : 32.0));

    expect(evaluateSustainedSlowWindow(fastFrames)).toBe(false);
    // 仅有少数尖峰但中位数流畅（13ms）不应触发降档
    expect(evaluateSustainedSlowWindow(spikeOnlyFrames)).toBe(false);
    expect(evaluateSustainedSlowWindow(slowFrames)).toBe(true);

    const state = createAutoDowngradeState(120);
    // 预热期拒绝降档
    expect(shouldAutoDowngradeQuality(slowFrames, 'high', state, 3)).toBe(false);
    state.warmupFramesRemaining = 0;
    // 前 2 个慢窗口累计计数但不立即降档
    expect(shouldAutoDowngradeQuality(slowFrames, 'high', state, 3)).toBe(false);
    expect(shouldAutoDowngradeQuality(slowFrames, 'high', state, 3)).toBe(false);
    // 连续第 3 个慢窗口才触发降档
    expect(shouldAutoDowngradeQuality(slowFrames, 'high', state, 3)).toBe(true);

    // 手动锁定后绝不自动降档；切回自动模式后可再次响应降档
    state.autoEnabled = false;
    expect(shouldAutoDowngradeQuality(slowFrames, 'high', state, 1)).toBe(false);
    state.autoEnabled = true;
    expect(shouldAutoDowngradeQuality(slowFrames, 'high', state, 1)).toBe(true);

    // 极端低帧率（<12fps，连续 100–200ms 帧）不得被丢弃，必须可靠触发自动降档保护！
    const extremeTracker = new SimCastVisualAuditTracker();
    for (let i = 0; i < 24; i++) {
      extremeTracker.recordFrame(110 + (i % 5) * 20, false);
    }
    expect(extremeTracker.getRecentFrameTimes().length).toBeGreaterThanOrEqual(20);
    expect(extremeTracker.getP95FrameTimeMs()).toBeGreaterThanOrEqual(110);
    const extremeState = createAutoDowngradeState(0);
    expect(shouldAutoDowngradeQuality(extremeTracker.getRecentFrameTimes(), 'high', extremeState, 1)).toBe(
      true
    );

    // 共享 cn 工具基本校验
    expect(cn('a', false && 'b', undefined, null, 'c')).toBe('a c');
  });

  it('enforces pixel-level brightness, overexposure, and contrast gates that catch bloom whiteout and black frames', () => {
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

    // 1. 正常广播画面：暗球馆背景 + 中等亮度木地板与球员 -> 门禁通过
    const balanced = computePixelLuminanceMetrics(
      makeFrame([155, 118, 76], [24, 28, 36], 28),
      w,
      h
    );
    expect(balanced.pixelGatePass).toBe(true);
    expect(balanced.overexposedPixelPct).toBeLessThanOrEqual(4.0);
    expect(balanced.avgLuminance).toBeGreaterThan(0.12);
    expect(balanced.avgLuminance).toBeLessThan(0.58);
    expect(balanced.subjectContrastRatio).toBeGreaterThan(1.2);

    // 2. 对抗样本：模拟高画质 Bloom 过曝发白起雾 -> 必须被 pixelGatePass 精准拦截！
    const overexposed = computePixelLuminanceMetrics(
      makeFrame([252, 249, 245], [190, 192, 195], 6),
      w,
      h
    );
    expect(overexposed.overexposedPixelPct).toBeGreaterThan(25);
    expect(overexposed.pixelGatePass).toBe(false);

    // 3. 对抗样本：WebGL 黑屏渲染失败 -> 必须被拦截！
    const black = computePixelLuminanceMetrics(makeFrame([4, 4, 4], [2, 2, 2], 0), w, h);
    expect(black.avgLuminance).toBeLessThan(0.05);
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

    const cam = new THREE.PerspectiveCamera(36, 16 / 9, 0.1, 125);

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

    // 屏幕空间近景前景遮挡避让：在首选镜头走廊前方放置两名近景阻挡球员，导演应切换至无前景遮挡的清晰方位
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
    expect(findCameraSightlineOccluder(cut1.desiredPos, cut1.desiredLook)).toBeNull();

    const cut2 = evaluateCameraDirector(
      makeBaseDirectorInput({ mode: 'broadcast', replayMode: true, tNorm: 0.58 }),
      cut1.replayCut
    );
    expect(cut2.replayCut).toBe('side-slowmo');
    expect(cut2.shouldSnapCut).toBe(true);
    expect(findCameraSightlineOccluder(cut2.desiredPos, cut2.desiredLook)).toBeNull();

    const cut3 = evaluateCameraDirector(
      makeBaseDirectorInput({ mode: 'broadcast', replayMode: true, tNorm: 0.88 }),
      cut2.replayCut
    );
    expect(cut3.replayCut).toBe('rim-landing');
    expect(cut3.shouldSnapCut).toBe(true);
    expect(findCameraSightlineOccluder(cut3.desiredPos, cut3.desiredLook)).toBeNull();
  });

  it('filters >85ms stall spikes in audit tracker, detects stanchion occlusion, and hides default foot rings with matte PBR materials', () => {
    const stanchion = ARENA_OCCLUDER_BOXES[1];
    const hitT = intersectSegmentAABB(HOOP_X + 3.5, 2.0, 0, HOOP_X - 2.0, 2.0, 0, stanchion);
    expect(hitT).not.toBeNull();
    expect(hitT!).toBeGreaterThan(0);
    expect(hitT!).toBeLessThan(1);

    const tracker = new SimCastVisualAuditTracker();
    for (let i = 0; i < 100; i++) {
      tracker.recordFrame(i < 95 ? 12.0 : 20.0, i < 2);
    }
    // 截图/切后台卡顿毛刺（> 85ms）应被自动剔除，不影响 p95
    tracker.recordFrame(180, false);
    expect(tracker.getP95FrameTimeMs()).toBe(20);
    expect(tracker.getAvgFrameTimeMs()).toBeCloseTo(12.4, 1);
    expect(tracker.getOcclusionRatePct()).toBe(2);

    const sharedGeos = createSharedRigGeometries();
    const player = createPersistentPlayer(sharedGeos, 'home', 0, '#007A33', '#BA9653');
    expect(player.ringMesh.visible).toBe(false);
    expect(player.shadowMesh).toBeDefined();
    expect(player.shadowMat.transparent).toBe(true);
    // 校验皮肤与球衣已切换为自然哑光 PBR 材质（告别塑料反光与过曝）
    expect(player.rig.skinMat.roughness).toBeGreaterThanOrEqual(0.65);
    expect(player.rig.skinMat.metalness).toBeLessThanOrEqual(0.02);
    expect(player.rig.torsoMat.roughness).toBeGreaterThanOrEqual(0.75);
    expect(player.rig.torsoMat.metalness).toBeLessThanOrEqual(0.03);
    disposeSharedRigGeometries(sharedGeos);
  });
});

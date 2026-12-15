import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import {
  SIM_QUALITY_ORDER,
  SIM_QUALITY_PRESETS,
  downgradeQualityTier,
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
  evaluateFocusScreenFraming,
} from '../visualAudit';
import {
  createPersistentPlayer,
} from '../simcastSceneBuilders';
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

describe('SimCast 2.0 Visual Quality Tiers, Predictive Camera Director & Grounding Audit', () => {
  it('defines 4 progressive quality tiers and auto-downgrades when p95 exceeds budget', () => {
    expect(SIM_QUALITY_ORDER).toEqual(['low', 'medium', 'high', 'ultra']);
    expect(SIM_QUALITY_PRESETS.low.enableShadows).toBe(false);
    expect(SIM_QUALITY_PRESETS.low.enablePostFx).toBe(false);
    expect(SIM_QUALITY_PRESETS.medium.enableShadows).toBe(true);
    expect(SIM_QUALITY_PRESETS.medium.enablePmremEnv).toBe(true);
    expect(SIM_QUALITY_PRESETS.high.enablePostFx).toBe(true);
    expect(SIM_QUALITY_PRESETS.high.shadowMapSize).toBeGreaterThanOrEqual(2048);
    expect(SIM_QUALITY_PRESETS.ultra.floorClearcoat).toBeGreaterThan(
      SIM_QUALITY_PRESETS.medium.floorClearcoat
    );

    expect(downgradeQualityTier('ultra')).toBe('high');
    expect(downgradeQualityTier('high')).toBe('medium');
    expect(downgradeQualityTier('medium')).toBe('low');
    expect(downgradeQualityTier('low')).toBe('low');

    const fastFrames = Array.from({ length: 60 }, () => 12.5);
    const slowFrames = Array.from({ length: 60 }, (_, i) => (i < 50 ? 15 : 28));
    expect(shouldAutoDowngradeQuality(fastFrames, 'high')).toBe(false);
    expect(shouldAutoDowngradeQuality(slowFrames, 'high')).toBe(true);
    expect(shouldAutoDowngradeQuality(slowFrames, 'low')).toBe(false);
  });

  it('guarantees zero static center-zone occlusion and safe-frame framing across extreme sideline & corner closeups', () => {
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

      // 相机不得越出球馆无遮挡内部走廊，彻底根除左侧看台/墙体切入画面
      expect(Math.abs(out.desiredPos.x)).toBeLessThanOrEqual(13.6);
      expect(out.desiredPos.z).toBeGreaterThanOrEqual(-7.5);
      expect(out.desiredPos.z).toBeLessThanOrEqual(9.4);

      // 中心焦点区射线必须 0% 静物遮挡
      const hit = findCameraSightlineOccluder(out.desiredPos, out.desiredLook, ARENA_OCCLUDER_BOXES);
      expect(hit).toBeNull();

      // 投影焦点人物至屏幕空间，验证主体占比与头顶安全留白
      cam.position.copy(out.desiredPos);
      cam.lookAt(out.desiredLook);
      cam.updateMatrixWorld();
      const framing = evaluateFocusScreenFraming(cam, focusPos, 0, 2.02);
      expect(framing.inSafeFrame).toBe(true);
      expect(framing.heightRatio).toBeGreaterThanOrEqual(0.42);
      expect(framing.heightRatio).toBeLessThanOrEqual(0.76);
      expect(framing.headroomRatio).toBeGreaterThanOrEqual(0.04);
    }

    const idealDist = computeSafeFrameDistance(2.02, 36, 0.58);
    expect(idealDist).toBeGreaterThan(4.8);
    expect(idealDist).toBeLessThan(6.2);
  });

  it('anticipates shots in predictive director mode and edits 3 distinct unobstructed cuts in instant replay', () => {
    // 1. 预知型导演：出手前 0.35s 提前切到肩后 3/4 翼侧，与普通持球构图显著不同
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

    // 2. 多机位即时回放：底线特写 -> 侧翼慢镜 -> 篮筐落点 3 段剪辑 + 切镜瞬间触发 shouldSnapCut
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

  it('detects ray-AABB stanchion occlusion and tracks p95 frame time & occlusion rate accurately', () => {
    const stanchion = ARENA_OCCLUDER_BOXES[1]; // right stanchion
    const hitT = intersectSegmentAABB(HOOP_X + 3.5, 2.0, 0, HOOP_X - 2.0, 2.0, 0, stanchion);
    expect(hitT).not.toBeNull();
    expect(hitT!).toBeGreaterThan(0);
    expect(hitT!).toBeLessThan(1);

    const tracker = new SimCastVisualAuditTracker();
    for (let i = 0; i < 100; i++) {
      tracker.recordFrame(i < 95 ? 12.0 : 20.0, i < 2);
    }
    expect(tracker.getP95FrameTimeMs()).toBe(20);
    expect(tracker.getAvgFrameTimeMs()).toBeCloseTo(12.4, 1);
    expect(tracker.getOcclusionRatePct()).toBe(2);
  });

  it('hides permanent colored foot rings by default and exposes dynamic grounding contact shadows on players', () => {
    const sharedGeos = createSharedRigGeometries();
    const player = createPersistentPlayer(sharedGeos, 'home', 0, '#007A33', '#BA9653');
    expect(player.ringMesh.visible).toBe(false);
    expect(player.shadowMesh).toBeDefined();
    expect(player.shadowMat.transparent).toBe(true);
    disposeSharedRigGeometries(sharedGeos);
  });
});

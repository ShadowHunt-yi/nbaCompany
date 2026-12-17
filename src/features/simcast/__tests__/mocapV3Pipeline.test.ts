import { afterEach, describe, expect, it } from 'vitest';
import {
  CONTACT_BIT,
  SHARED_MOCAP_FINGER_BUF,
  SHARED_MOTION_MATCH_RESULT,
  auditPoseAnatomyBounds,
  clearMocapRegistryForTest,
  computeStgBestEntryPhase,
  createMocapSampleMeta,
  createMotionMatchingResult,
  getMocapBindingsForAction,
  getMocapClip,
  getMocapRegistryStats,
  registerMocapLibrary,
  resolveMocapClipForAction,
  resolveSignatureShotClipId,
  sampleClipFingers,
  sampleCompiledMocapClip,
  selectMotionMatchedClip,
  selectMotionMatchedClipForAction,
  type CompiledMocapClip,
  type CompiledMocapLibrary,
} from '../mocapClipRuntime';
import { createZeroPose, type BasketballAction } from '../rigPoseTypes';
import { resolvePlayerMotionPackage } from '../signatureProfiles';
import rokokoClipsJson from '../../../../public/assets/mocap/rokoko_clips.json';
import ballplayClipsJson from '../../../../public/assets/mocap/ballplay_clips.json';

const LEGACY_15_ROKOKO_IDS = [
  'rk_idle_athletic',
  'rk_idle_ready',
  'rk_step_jab',
  'rk_turn_pivot',
  'rk_jog_cycle',
  'rk_skip_burst',
  'rk_jump_vertical',
  'rk_contact_screen_01',
  'rk_contact_screen_02',
  'rk_stumble_fall',
  'rk_pass_outlet',
  'rk_pickup_throw',
  'rk_lateral_cut',
  'rk_celebrate_score',
  'rk_celebrate_jump',
] as const;

const LEGACY_20_BALLPLAY_IDS = [
  'sm_dribble_forward',
  'sm_dribble_run2',
  'sm_dribble_left',
  'sm_dribble_right',
  'sm_dribble_left_hand',
  'sm_dribble_between_legs_1',
  'sm_dribble_between_legs_2',
  'sm_dribble_behind_back',
  'sm_dribble_crossover',
  'sm_dribble_turn',
  'sm_jump_shot',
  'sm_jump_shot_high',
  'sm_set_shot',
  'sm_layup_right',
  'sm_layup_left',
  'sm_layup_turnaround',
  'sm_turn_hook',
  'sm_pass_chest',
  'sm_catch_ball',
  'sm_rebound_pickup',
] as const;

function makeSyntheticClip(
  id: string,
  opts: {
    frameCount?: number;
    loop?: boolean;
    actionTag?: string;
    velX?: number;
    velZ?: number;
    contact?: number;
    includeV2?: boolean;
    releaseT?: number;
  } = {}
): CompiledMocapClip {
  const n = opts.frameCount ?? 20;
  const vx = opts.velX ?? 0;
  const vz = opts.velZ ?? 0;
  const contact = opts.contact ?? (CONTACT_BIT.L_FOOT_FLOOR | CONTACT_BIT.R_FOOT_FLOOR);
  const poseQ1000 = new Array<number>(n * 36).fill(0);
  const contactMask = new Array<number>(n).fill(contact);
  const rootVelQ1000: number[] = [];
  const rootTrajMm: number[] = [];
  const fingerQ1000: number[] = [];

  for (let f = 0; f < n; f++) {
    rootVelQ1000.push(Math.round(vx * 1000), 0, Math.round(vz * 1000));
    rootTrajMm.push(
      Math.round(vx * 200),
      Math.round(vz * 200),
      Math.round(vx * 400),
      Math.round(vz * 400),
      Math.round(vx * 600),
      Math.round(vz * 600)
    );
    for (let j = 0; j < 10; j++) {
      fingerQ1000.push(Math.min(1000, 150 + j * 40 + f * 10));
    }
  }

  return {
    id,
    source: 'rokoko-fbx',
    actionTag: opts.actionTag ?? 'defense-slide',
    fps: 30,
    frameCount: n,
    loop: opts.loop ?? false,
    defaultMask: 'full',
    poseQ1000,
    ...(opts.includeV2 === false ? {} : { rootVelQ1000, rootTrajMm, fingerQ1000 }),
    contactMask,
    events: opts.releaseT !== undefined ? { releaseT: opts.releaseT } : {},
    stgSignature: {
      startPose6: [0, 0, 0, 0, 0, 0],
      endPose6: [0, 0, 0, 0, 0, 0],
      avgSpeedMps: Math.hypot(vx, vz),
    },
  };
}

describe('M1 MoCap v2 Compiler + 10-Finger Zero-GC + Motion Matching 2.0 Pipeline', () => {
  afterEach(() => {
    clearMocapRegistryForTest();
  });

  it('loads all expanded Rokoko (35-48) + BallPlay-M (>=20) v2 clips within 220 KB gzip budget with 0 NaNs, 0 anatomy violations, and valid v2 channels on every frame', async () => {
    const rokokoLib = rokokoClipsJson as unknown as CompiledMocapLibrary;
    const ballplayLib = ballplayClipsJson as unknown as CompiledMocapLibrary;

    expect(rokokoLib.schemaVersion).toBe(2);
    expect(ballplayLib.schemaVersion).toBe(2);

    const gzipLen = async (text: string): Promise<number> => {
      const stream = new Blob([text]).stream().pipeThrough(new CompressionStream('gzip'));
      return (await new Response(stream).arrayBuffer()).byteLength;
    };
    const rkGz = await gzipLen(JSON.stringify(rokokoLib));
    const bpGz = await gzipLen(JSON.stringify(ballplayLib));
    expect(rkGz + bpGz).toBeLessThan(220 * 1024);

    const rkAdded = registerMocapLibrary(rokokoLib);
    const bpAdded = registerMocapLibrary(ballplayLib);
    expect(rkAdded).toBeGreaterThanOrEqual(35);
    expect(rkAdded).toBeLessThanOrEqual(48);
    expect(bpAdded).toBeGreaterThanOrEqual(20);

    const stats = getMocapRegistryStats();
    expect(stats.rokokoClips).toBe(rkAdded);
    expect(stats.ballplayClips).toBe(bpAdded);
    expect(stats.totalClips).toBe(rkAdded + bpAdded);

    // 100% 向后兼容全部既有 15 条 Rokoko + 20 条 SkillMimic ID
    for (const id of LEGACY_15_ROKOKO_IDS) {
      expect(getMocapClip(id), `missing legacy Rokoko clip ${id}`).toBeDefined();
    }
    for (const id of LEGACY_20_BALLPLAY_IDS) {
      expect(getMocapClip(id), `missing legacy BallPlay-M clip ${id}`).toBeDefined();
    }

    const poseBuf = createZeroPose();
    const metaBuf = createMocapSampleMeta();
    const seenPosePayloads = new Set<string>();
    const allIds = [...Object.keys(rokokoLib.clips), ...Object.keys(ballplayLib.clips)];

    for (const id of allIds) {
      const clip = getMocapClip(id)!;
      expect(clip).toBeDefined();
      expect(clip.frameCount).toBeGreaterThanOrEqual(10);

      // 零完全重复的姿态载荷
      const payloadKey = clip.poseQ1000.join(',');
      expect(seenPosePayloads.has(payloadKey), `duplicate pose payload in ${id}`).toBe(false);
      seenPosePayloads.add(payloadKey);

      // v2 数组长度与全元素有限/范围校验
      expect(clip.rootVelQ1000?.length).toBe(clip.frameCount * 3);
      expect(clip.rootTrajMm?.length).toBe(clip.frameCount * 6);
      expect(clip.fingerQ1000?.length).toBe(clip.frameCount * 10);

      for (let i = 0; i < clip.poseQ1000.length; i++) {
        expect(Number.isFinite(clip.poseQ1000[i])).toBe(true);
      }
      for (let i = 0; i < clip.rootVelQ1000!.length; i++) {
        const v = clip.rootVelQ1000![i];
        expect(Number.isFinite(v)).toBe(true);
        expect(Math.abs(v)).toBeLessThanOrEqual(8000);
      }
      for (let i = 0; i < clip.rootTrajMm!.length; i++) {
        const d = clip.rootTrajMm![i];
        expect(Number.isFinite(d)).toBe(true);
        expect(Math.abs(d)).toBeLessThanOrEqual(6000);
      }
      for (let i = 0; i < clip.fingerQ1000!.length; i++) {
        const fVal = clip.fingerQ1000![i];
        expect(Number.isFinite(fVal)).toBe(true);
        expect(fVal).toBeGreaterThanOrEqual(0);
        expect(fVal).toBeLessThanOrEqual(1000);
      }

      // 逐帧采样 + 解剖学硬门禁 + 零肩部瞬移 + 10 指零 GC 采样
      let prevLShX: number | null = null;
      let prevRShX: number | null = null;
      for (let f = 0; f < clip.frameCount; f++) {
        const t = f / Math.max(1, clip.frameCount - 1);
        sampleCompiledMocapClip(clip, t, poseBuf, metaBuf);
        expect(metaBuf.matched).toBe(true);
        expect(auditPoseAnatomyBounds(poseBuf)).toEqual([]);

        if (prevLShX !== null && prevRShX !== null) {
          expect(Math.abs(poseBuf.lShoulderX - prevLShX)).toBeLessThanOrEqual(0.65);
          expect(Math.abs(poseBuf.rShoulderX - prevRShX)).toBeLessThanOrEqual(0.65);
        }
        prevLShX = poseBuf.lShoulderX;
        prevRShX = poseBuf.rShoulderX;

        const outRef = sampleClipFingers(clip, t, SHARED_MOCAP_FINGER_BUF);
        expect(outRef).toBe(SHARED_MOCAP_FINGER_BUF);
        for (let j = 0; j < 10; j++) {
          expect(Number.isFinite(outRef[j])).toBe(true);
          expect(outRef[j]).toBeGreaterThanOrEqual(0);
          expect(outRef[j]).toBeLessThanOrEqual(1);
        }
      }
    }
  });

  it('samples 10 independent fingers zero-GC on v2 clips and falls back gracefully on v1 clips without fingerQ1000', () => {
    registerMocapLibrary(rokokoClipsJson as unknown as CompiledMocapLibrary);
    registerMocapLibrary(ballplayClipsJson as unknown as CompiledMocapLibrary);

    const out = new Float32Array(10);
    const fistPump = getMocapClip('rk_celebrate_fistpump')!;
    const ret = sampleClipFingers(fistPump, 0.45, out);
    expect(ret).toBe(out);
    for (let i = 0; i < 10; i++) {
      expect(out[i]).toBeGreaterThanOrEqual(0);
      expect(out[i]).toBeLessThanOrEqual(1);
    }

    // NaN 相位输入防御
    sampleClipFingers(fistPump, Number.NaN, out);
    for (let i = 0; i < 10; i++) {
      expect(Number.isFinite(out[i])).toBe(true);
      expect(out[i]).toBeGreaterThanOrEqual(0);
      expect(out[i]).toBeLessThanOrEqual(1);
    }

    // v1 兼容：缺失 fingerQ1000 时根据 contactMask 与 releaseT 优雅回退
    const v1ShotNoFingers = makeSyntheticClip('v1_shot_fallback', {
      actionTag: 'shoot-jumper',
      includeV2: false,
      contact: CONTACT_BIT.L_FOOT_FLOOR | CONTACT_BIT.R_FOOT_FLOOR,
      releaseT: 0.55,
    });
    const preRel = new Float32Array(10);
    const postRel = new Float32Array(10);
    sampleClipFingers(v1ShotNoFingers, 0.2, preRel);
    sampleClipFingers(v1ShotNoFingers, 0.85, postRel);
    // 鹅颈拨指：出手后右手食指/中指弯曲明显大于出手前非持球放松状态
    expect(postRel[6]).toBeGreaterThan(preRel[6] + 0.25);
    expect(postRel[7]).toBeGreaterThan(preRel[7] + 0.25);

    const v1Hold = makeSyntheticClip('v1_hold_fallback', {
      actionTag: 'dribble-run',
      includeV2: false,
      contact: CONTACT_BIT.L_HAND_BALL | CONTACT_BIT.R_HAND_BALL,
    });
    sampleClipFingers(v1Hold, 0.5, out);
    expect(out[0]).toBeCloseTo(0.38, 2);
    expect(out[6]).toBeCloseTo(0.30, 2);
  });

  it('performs zero-GC Motion Matching 2.0 trajectory, velocity, contact, and angular-velocity scoring', () => {
    const pose = createZeroPose();
    const rightSlide = makeSyntheticClip('syn_slide_right', {
      velX: 2.8,
      velZ: 0.1,
      contact: CONTACT_BIT.L_FOOT_FLOOR | CONTACT_BIT.R_FOOT_FLOOR,
    });
    const leftSlide = makeSyntheticClip('syn_slide_left', {
      velX: -2.8,
      velZ: 0.1,
      contact: CONTACT_BIT.L_FOOT_FLOOR | CONTACT_BIT.R_FOOT_FLOOR,
    });
    const airLeap = makeSyntheticClip('syn_air_leap', {
      velX: 0.0,
      velZ: 2.6,
      contact: 0,
    });

    const out = createMotionMatchingResult();

    // 1. 轨迹/根速度方向对齐：期望向右滑步（+X）应精准命中 syn_slide_right
    const rightRes = selectMotionMatchedClip(
      [leftSlide, rightSlide, airLeap],
      {
        currentPose: pose,
        desiredVelLocalX: 2.6,
        desiredVelLocalZ: 0.0,
        desiredContactMask: CONTACT_BIT.L_FOOT_FLOOR | CONTACT_BIT.R_FOOT_FLOOR,
      },
      out
    );
    expect(rightRes).toBe(out);
    expect(rightRes.clip?.id).toBe('syn_slide_right');
    expect(rightRes.trajectoryCost).toBeLessThan(0.25);

    // 2. 期望向左滑步（-X）应精准命中 syn_slide_left
    const leftRes = selectMotionMatchedClip(
      [leftSlide, rightSlide, airLeap],
      {
        currentPose: pose,
        desiredVelLocalX: -2.6,
        desiredVelLocalZ: 0.0,
        desiredContactMask: CONTACT_BIT.L_FOOT_FLOOR | CONTACT_BIT.R_FOOT_FLOOR,
      },
      SHARED_MOTION_MATCH_RESULT
    );
    expect(leftRes).toBe(SHARED_MOTION_MATCH_RESULT);
    expect(leftRes.clip?.id).toBe('syn_slide_left');

    // 3. 腾空前冲 + 无触地接触掩码应命中 syn_air_leap
    const airRes = selectMotionMatchedClip(
      [leftSlide, rightSlide, airLeap],
      {
        currentPose: pose,
        desiredVelLocalX: 0,
        desiredVelLocalZ: 2.5,
        desiredTrajM: [0, 0.5, 0, 1.0, 0, 1.5],
        desiredContactMask: 0,
      },
      out
    );
    expect(airRes.clip?.id).toBe('syn_air_leap');
    expect(airRes.contactCost).toBe(0);

    // 4. 升级版 computeStgBestEntryPhase 兼容旧 3 参及新 v2 4 参调用
    const phaseLegacy = computeStgBestEntryPhase(pose, rightSlide, 0.3);
    const phaseV2 = computeStgBestEntryPhase(pose, rightSlide, 0.3, {
      desiredVelLocalX: 2.8,
      desiredVelLocalZ: 0.1,
      desiredContactMask: CONTACT_BIT.L_FOOT_FLOOR,
      currentAngVel: { spinePitch: 0, rShoulderX: 0 },
    });
    expect(phaseLegacy).toBeGreaterThanOrEqual(0);
    expect(phaseLegacy).toBeLessThanOrEqual(0.3);
    expect(phaseV2).toBeGreaterThanOrEqual(0);
    expect(phaseV2).toBeLessThanOrEqual(0.3);
  });

  it('wires all expanded Rokoko & BallPlay-M action bindings while preserving signature shot priority', () => {
    registerMocapLibrary(rokokoClipsJson as unknown as CompiledMocapLibrary);
    registerMocapLibrary(ballplayClipsJson as unknown as CompiledMocapLibrary);

    const expandedActions: BasketballAction[] = [
      'idle',
      'run',
      'defense-slide',
      'post-backdown',
      'post-defend',
      'rim-contact-finish',
      'stumble',
      'rebound-boxout',
      'rebound-snatch',
      'rebound-chin',
      'celebrate',
      'foul-call',
      'screen-set',
      'dribble-run',
      'dribble-hesi',
      'dribble-spin',
      'dribble-crossover',
      'dribble-stepback-escape',
      'shoot-hook',
      'block-load',
      'block-land',
    ];

    const curPose = createZeroPose();
    for (const action of expandedActions) {
      const resolved = resolveMocapClipForAction(action);
      expect(resolved, `action ${action} should resolve to a mocap clip`).not.toBeNull();
      const matched = selectMotionMatchedClipForAction(action, {
        currentPose: curPose,
        desiredVelLocalZ: 1.5,
      });
      expect(matched.clip, `Motion Matching 2.0 failed for ${action}`).not.toBeNull();
    }

    // 丰富度校验：防守滑步、庆祝、失衡、抢板均具备多切片候选库
    expect(getMocapBindingsForAction('defense-slide').length).toBeGreaterThanOrEqual(5);
    expect(getMocapBindingsForAction('celebrate').length).toBeGreaterThanOrEqual(4);
    expect(getMocapBindingsForAction('stumble').length).toBeGreaterThanOrEqual(3);
    expect(getMocapBindingsForAction('rebound-snatch').length).toBeGreaterThanOrEqual(3);
    expect(getMocapBindingsForAction('foul-call').length).toBeGreaterThanOrEqual(2);

    // 签名投篮包优先权 100% 保持完整
    const curryPkg = resolvePlayerMotionPackage('Stephen Curry', 'PG', 'curry');
    const kdPkg = resolvePlayerMotionPackage('Kevin Durant', 'PF', 'kd');
    const birdPkg = resolvePlayerMotionPackage('Larry Bird', 'SF', 'bird');
    expect(resolveSignatureShotClipId(curryPkg)).toBe('sm_jump_shot');
    expect(resolveSignatureShotClipId(kdPkg)).toBe('sm_jump_shot_high');
    expect(resolveSignatureShotClipId(birdPkg)).toBe('sm_set_shot');
  });
});

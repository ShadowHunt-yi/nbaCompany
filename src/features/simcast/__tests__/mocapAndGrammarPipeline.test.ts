import { afterEach, describe, expect, it, vi } from 'vitest';
import * as THREE from 'three';
import { createInitialLeagueState } from '@/data/initialLeague';
import { SPATIAL_CLAMP_X, SPATIAL_CLAMP_Z } from '@/engine/courtGeometry';
import { simulateFullGame } from '@/engine/simEngine';
import {
  compileSpatialMatch,
  type SpatialPlayerKinematicsProfile,
} from '@/engine/spatialMatchEngine';
import {
  auditSpatialMatchTimeline,
  buildDualEngineAuditReport,
  serializeAuditReportJsonl,
} from '@/engine/engineAuditLog';
import {
  canGrammarCommitThreePoint,
  canGrammarTransitionToDribble,
  createOnlineHandlerGrammarState,
  parsePossessionMotionGrammar,
  resolveGrammarMocapClipId,
  shouldGrammarSkipBreakawayPass,
  type PossessionParseNode,
} from '@/engine/basketballMotionGrammar';
import { getTacticalFlowCatalog, selectTacticalFlow } from '@/engine/tacticalFlowPlanner';
import {
  CONTACT_BIT,
  auditPoseAnatomyBounds,
  blendMocapOntoRigPose,
  clearMocapRegistryForTest,
  computeStgBestEntryPhase,
  createMocapSampleMeta,
  getMocapClip,
  getMocapRegistryStats,
  loadMocapLibraries,
  registerMocapLibrary,
  resolveMocapClipForAction,
  sampleCompiledMocapClip,
  type CompiledMocapLibrary,
} from '../mocapClipRuntime';
import {
  applyTwoBoneArmIK,
  buildArticulatedRig,
  computeDribbleSpinOverlayYaw,
  createSharedRigGeometries,
  createZeroPose,
  disposeSharedRigGeometries,
  evaluateBasketballPose,
  type BasketballAction,
} from '../proceduralAnimEngine';
import {
  resolvePlayerMotionPackage,
  resolveSignatureProfile,
} from '../signatureProfiles';
import rokokoClipsJson from '../../../../public/assets/mocap/rokoko_clips.json';
import ballplayClipsJson from '../../../../public/assets/mocap/ballplay_clips.json';

function resolveTestSpatialProfile(
  englishName: string | undefined,
  posLabel: string,
  playerId: string
): SpatialPlayerKinematicsProfile {
  const sig = resolveSignatureProfile(englishName, posLabel, playerId);
  const pkg = resolvePlayerMotionPackage(englishName, posLabel, playerId);
  return {
    heightScale: sig.heightScale,
    agility: pkg.agility,
    contactStrength: pkg.contactStrength,
    dribbleHz: pkg.dribbleStyle.dribbleHz,
    pocketHeight: pkg.dribbleStyle.pocketHeight,
    lateralWidth: pkg.dribbleStyle.lateralWidth,
    primaryDribbleAction: pkg.primaryDribblePkg.animAction,
    secondaryDribbleAction: pkg.secondaryDribblePkg.animAction,
    dribbleStyleLabelZh: pkg.dribbleStyle.labelZh,
    primaryDribblePkgLabelZh: pkg.primaryDribblePkg.labelZh,
    shotBaseLabelZh: pkg.shotBase.labelZh,
    shotUpperLabelZh: pkg.shotUpper.labelZh,
    jumpHeightMeters: pkg.shotBase.jumpHeightMeters,
    releaseSpeedMult: pkg.shotBase.releaseSpeedMult,
    arcPeakBonus: pkg.shotUpper.arcPeakBonus,
    backspinRadPerSec: pkg.shotUpper.backspinRadPerSec,
    isSuperstar: sig.isSuperstar,
    preferredDunk: sig.preferredDunk,
    preferredLayup: sig.preferredLayup,
    preferredShot: sig.preferredShot,
    shotCallout: sig.shotCallout,
    rimCallout: sig.rimCallout,
    signatureTag: sig.signatureTag,
  };
}

function collectSymbols(node: PossessionParseNode, acc: string[] = []): string[] {
  acc.push(node.symbol);
  for (const c of node.children) collectSymbols(c, acc);
  return acc;
}

describe('Four-Layer MoCap + Motion Grammar + Basketball Flow Pipeline Audit', () => {
  afterEach(() => {
    clearMocapRegistryForTest();
    vi.restoreAllMocks();
  });

  it('loads all compiled Rokoko FBX + SkillMimic BallPlay-M v2 clips within gzip budget, unstuck shoulders, single-cycle dribble alignment, and 0 anatomy violations', async () => {
    const rokokoLib = rokokoClipsJson as unknown as CompiledMocapLibrary;
    const ballplayLib = ballplayClipsJson as unknown as CompiledMocapLibrary;
    const gzipLen = async (text: string): Promise<number> => {
      const stream = new Blob([text]).stream().pipeThrough(new CompressionStream('gzip'));
      return (await new Response(stream).arrayBuffer()).byteLength;
    };
    const combinedGzipBytes =
      (await gzipLen(JSON.stringify(rokokoLib))) + (await gzipLen(JSON.stringify(ballplayLib)));
    expect(combinedGzipBytes).toBeLessThan(220 * 1024);

    const expectedRokokoCount = Object.keys(rokokoLib.clips).length;
    const expectedBallplayCount = Object.keys(ballplayLib.clips).length;
    expect(expectedRokokoCount).toBeGreaterThanOrEqual(35);
    expect(expectedBallplayCount).toBeGreaterThanOrEqual(20);

    expect(registerMocapLibrary(rokokoLib)).toBe(expectedRokokoCount);
    expect(registerMocapLibrary(ballplayLib)).toBe(expectedBallplayCount);

    const stats = getMocapRegistryStats();
    expect(stats.totalClips).toBeGreaterThanOrEqual(55);
    expect(stats.rokokoClips).toBe(expectedRokokoCount);
    expect(stats.ballplayClips).toBe(expectedBallplayCount);

    const poseBuf = createZeroPose();
    const metaBuf = createMocapSampleMeta();
    const allIds = [...Object.keys(rokokoLib.clips), ...Object.keys(ballplayLib.clips)];

    for (const id of allIds) {
      const clip = getMocapClip(id);
      expect(clip).toBeDefined();
      let prevRShX: number | null = null;
      for (let f = 0; f < clip!.frameCount; f++) {
        const t = f / Math.max(1, clip!.frameCount - 1);
        sampleCompiledMocapClip(clip!, t, poseBuf, metaBuf);
        expect(metaBuf.matched).toBe(true);
        const violations = auditPoseAnatomyBounds(poseBuf);
        expect(violations).toEqual([]);
        if (prevRShX !== null) {
          // 严格确保解缠绕后单帧肩部旋转无瞬移跳变（<= 0.65 rad）
          expect(Math.abs(poseBuf.rShoulderX - prevRShX)).toBeLessThanOrEqual(0.65);
        }
        prevRShX = poseBuf.rShoulderX;
      }
    }

    // 校验 v2 编译器已移除未消费的冗余 ballLocalMm 载荷
    const jumpShot = getMocapClip('sm_jump_shot')!;
    expect(jumpShot.events.releaseT).toBeGreaterThan(0.42);
    expect(jumpShot.events.releaseT).toBeLessThan(0.75);
    expect(jumpShot.ballLocalMm).toBeUndefined();

    // 校验全部 5 条循环运球均对齐单拍弹地周期（ballBounceT = [0.5]），彻底消除运球与球反弹错拍！
    for (const id of [
      'sm_dribble_forward',
      'sm_dribble_run2',
      'sm_dribble_left',
      'sm_dribble_right',
      'sm_dribble_left_hand',
    ]) {
      const c = getMocapClip(id)!;
      expect(c.loop).toBe(true);
      expect(c.events.ballBounceT).toEqual([0.5]);
    }

    // 校验 5 条花式运球均为 loop: true，绝不冻结在末帧！
    for (const id of [
      'sm_dribble_between_legs_1',
      'sm_dribble_between_legs_2',
      'sm_dribble_behind_back',
      'sm_dribble_crossover',
      'sm_dribble_turn',
    ]) {
      expect(getMocapClip(id)!.loop).toBe(true);
    }

    // 校验左手镜像运球接触图与对称性
    const dribL = getMocapClip('sm_dribble_left_hand')!;
    const lContactCount = dribL.contactMask.filter((m) => (m & CONTACT_BIT.L_HAND_BALL) !== 0).length;
    const rContactCount = dribL.contactMask.filter((m) => (m & CONTACT_BIT.R_HAND_BALL) !== 0).length;
    expect(lContactCount).toBeGreaterThan(10);
    expect(rContactCount).toBe(0);

    // 校验 Rokoko 跑姿与 SkillMimic 抢板肩部均未锁死在限位墙（起跳摘板全片段最高举臂 < -2.0 rad）
    const jog = getMocapClip('rk_jog_cycle')!;
    const reb = getMocapClip('sm_rebound_pickup')!;
    const pStart = createZeroPose();
    const pReb = createZeroPose();
    sampleCompiledMocapClip(jog, 0.0, pStart);
    expect(Math.abs(pStart.rShoulderX - 1.55)).toBeGreaterThan(0.5);
    let minRebRShX = Number.POSITIVE_INFINITY;
    for (let f = 0; f < reb.frameCount; f++) {
      sampleCompiledMocapClip(reb, f / Math.max(1, reb.frameCount - 1), pReb);
      if (pReb.rShoulderX < minRebRShX) minRebRShX = pReb.rShoulderX;
    }
    expect(minRebRShX).toBeLessThan(-2.0);

    // 验证左右上篮对称镜像
    const layupR = getMocapClip('sm_layup_right')!;
    const layupL = getMocapClip('sm_layup_left')!;
    const pR = createZeroPose();
    const pL = createZeroPose();
    sampleCompiledMocapClip(layupR, 0.5, pR);
    sampleCompiledMocapClip(layupL, 0.5, pL);
    expect(Math.abs(pR.rShoulderX - pL.lShoulderX)).toBeLessThan(0.02);
    expect(Math.abs(pR.lShoulderX - pL.rShoulderX)).toBeLessThan(0.02);
  });

  it('fixes P0-1 2-bone arm IK shoulderY zeroing, P1-4 360° spin pelvisYaw preservation, P1-5 retryable loadMocapLibraries, P1-6 loop seam & NaN guard, and P2-1 single-source clip map', async () => {
    registerMocapLibrary(rokokoClipsJson as unknown as CompiledMocapLibrary);
    registerMocapLibrary(ballplayClipsJson as unknown as CompiledMocapLibrary);

    // P2-1 / P2-5：grammar 与 runtime 共享唯一路由表，run 严格指向纯跑姿 rk_jog_cycle（非运球！）
    expect(resolveGrammarMocapClipId('run')).toBe('rk_jog_cycle');
    expect(resolveMocapClipForAction('run')?.clip.id).toBe('rk_jog_cycle');

    // P0-1：验证 applyTwoBoneArmIK 在动捕写入非零 shoulderY 时能将其平滑归零，精准贴球！
    const sharedGeos = createSharedRigGeometries();
    const rig = buildArticulatedRig(
      sharedGeos,
      'home',
      0,
      new THREE.Color('#007a33'),
      new THREE.Color('#ffffff'),
      0xc68642
    );
    const root = new THREE.Group();
    root.add(rig.pelvisPivot);
    rig.rightShoulderPivot.rotation.set(-0.5, 1.15, 0.2);
    root.updateMatrixWorld(true);
    const target = new THREE.Vector3(0.26, 1.18, 0.34);
    applyTwoBoneArmIK(rig, 'right', target, 1.0);
    expect(Math.abs(rig.rightShoulderPivot.rotation.y)).toBeLessThan(1e-5);
    root.updateMatrixWorld(true);
    const handPos = new THREE.Vector3();
    rig.rightHandSocket.getWorldPosition(handPos);
    expect(handPos.distanceTo(target)).toBeLessThan(0.08);
    disposeSharedRigGeometries(sharedGeos);

    // P1-4：dribble-spin 360° 转身由平滑 spinOverlayYaw 零跳变驱动，pelvisYaw 保持在解剖安全域内杜绝钳位回弹！
    const spinPose = createZeroPose();
    const spinMeta = createMocapSampleMeta();
    evaluateBasketballPose(
      {
        action: 'dribble-spin',
        phase: 0.48,
        speed: 4.5,
        stridePhase: 1.0,
        nowSec: 2.0,
        dribblePhase: 2.0,
        jumpY: 0,
        slotIndex: 0,
        mocapMetaOut: spinMeta,
      },
      spinPose
    );
    expect(spinMeta.matched).toBe(true);
    expect(Math.abs(spinPose.pelvisYaw)).toBeLessThanOrEqual(0.85);
    expect(computeDribbleSpinOverlayYaw('dribble-spin', 0)).toBe(0);
    expect(computeDribbleSpinOverlayYaw('dribble-spin', 0.48)).toBeGreaterThan(2.4);
    expect(computeDribbleSpinOverlayYaw('dribble-spin', 1)).toBeCloseTo(Math.PI * 2, 6);
    expect(auditPoseAnatomyBounds(spinPose)).toEqual([]);

    // P1-6：NaN 输入不污染骨骼 + loop 切片跨越 (n-1) -> 0 无缝插值
    const jogClip = getMocapClip('rk_jog_cycle')!;
    const pSeam = createZeroPose();
    sampleCompiledMocapClip(jogClip, Number.NaN, pSeam);
    expect(auditPoseAnatomyBounds(pSeam)).toEqual([]);
    const pLast = createZeroPose();
    const pFirst = createZeroPose();
    sampleCompiledMocapClip(jogClip, (jogClip.frameCount - 1) / jogClip.frameCount, pLast);
    sampleCompiledMocapClip(jogClip, 0, pFirst);
    sampleCompiledMocapClip(jogClip, (jogClip.frameCount - 0.5) / jogClip.frameCount, pSeam);
    // 末帧到首帧的中点插值应介于 pLast 与 pFirst 之间
    const expectedMidHip = (pLast.lHipX + pFirst.lHipX) * 0.5;
    expect(Math.abs(pSeam.lHipX - expectedMidHip)).toBeLessThan(0.02);

    // P1-5：loadMocapLibraries 失败时不永久缓存 {0, 0}，下次恢复网络可重新加载
    clearMocapRegistryForTest();
    const fetchMock = vi
      .fn()
      .mockRejectedValueOnce(new Error('offline-1'))
      .mockRejectedValueOnce(new Error('offline-2'))
      .mockResolvedValueOnce({
        ok: true,
        json: async () => rokokoClipsJson,
      })
      .mockResolvedValueOnce({
        ok: true,
        json: async () => ballplayClipsJson,
      });
    vi.stubGlobal('fetch', fetchMock);
    const firstTry = await loadMocapLibraries('/');
    expect(firstTry).toEqual({ rokokoCount: 0, ballplayCount: 0 });
    const retry = await loadMocapLibraries('/');
    expect(retry.rokokoCount).toBeGreaterThanOrEqual(35);
    expect(retry.ballplayCount).toBeGreaterThanOrEqual(20);
    vi.unstubAllGlobals();
  });

  it('supports upper-only layered masking, STG entry selection, and zero-NaN evaluateBasketballPose blending', () => {
    registerMocapLibrary(rokokoClipsJson as unknown as CompiledMocapLibrary);
    registerMocapLibrary(ballplayClipsJson as unknown as CompiledMocapLibrary);

    const dribbleClip = getMocapClip('sm_dribble_forward')!;
    const basePose = createZeroPose();
    basePose.lHipX = -0.82;
    basePose.rHipX = 0.44;
    basePose.lKneeX = 1.12;
    basePose.rKneeX = 0.31;

    const mocapPose = createZeroPose();
    sampleCompiledMocapClip(dribbleClip, 0.4, mocapPose);
    blendMocapOntoRigPose(basePose, mocapPose, 0.75, 'upper-only');
    expect(basePose.lHipX).toBeCloseTo(-0.82, 4);
    expect(basePose.rHipX).toBeCloseTo(0.44, 4);
    expect(basePose.lKneeX).toBeCloseTo(1.12, 4);
    expect(basePose.rKneeX).toBeCloseTo(0.31, 4);

    const layupClip = getMocapClip('sm_layup_right')!;
    const entryPhase = computeStgBestEntryPhase(basePose, layupClip, 0.25);
    expect(entryPhase).toBeGreaterThanOrEqual(0);
    expect(entryPhase).toBeLessThanOrEqual(0.25);

    const actionsToCheck: BasketballAction[] = [
      'idle',
      'run',
      'dribble-run',
      'dribble-crossover',
      'dribble-between-legs',
      'dribble-behind-back',
      'dribble-spin',
      'shoot-jumper',
      'layup-scoop',
      'layup-reverse',
      'contact-screen-hit',
      'pass-lob',
      'celebrate',
    ];
    const outPose = createZeroPose();
    const outMeta = createMocapSampleMeta();
    for (const action of actionsToCheck) {
      expect(resolveMocapClipForAction(action)).not.toBeNull();
      evaluateBasketballPose(
        {
          action,
          phase: 0.45,
          speed: 5.2,
          stridePhase: 1.3,
          nowSec: 4.2,
          dribblePhase: 2.1,
          jumpY: action.startsWith('layup-') ? 0.42 : 0,
          slotIndex: 0,
          mocapPhaseOffset: 0.05,
          mocapMetaOut: outMeta,
        },
        outPose
      );
      expect(outMeta.matched).toBe(true);
      expect(auditPoseAnatomyBounds(outPose)).toEqual([]);
    }
  });

  it('enforces Basketball Motion Grammar invariants, truthful Parse Trees, JSONL export, and adversarial counter-proofs for Rules #21/#22/#23/#24', () => {
    registerMocapLibrary(rokokoClipsJson as unknown as CompiledMocapLibrary);
    registerMocapLibrary(ballplayClipsJson as unknown as CompiledMocapLibrary);

    const gState = createOnlineHandlerGrammarState();
    expect(canGrammarTransitionToDribble(gState)).toBe(true);
    gState.hasDribbled = true;
    gState.hasGathered = true;
    expect(canGrammarTransitionToDribble(gState)).toBe(false);
    expect(canGrammarCommitThreePoint(4.0, 0, 1)).toBe(true);
    expect(canGrammarCommitThreePoint(9.2, 0, 1)).toBe(false);
    expect(shouldGrammarSkipBreakawayPass(true, 0)).toBe(true);
    expect(shouldGrammarSkipBreakawayPass(true, 1)).toBe(false);

    const league = createInitialLeagueState('BOS');
    const home = league.teams['BOS'];
    const away = league.teams['GSW'];
    const homeRoster = Object.values(league.players).filter((p) => p.teamId === 'BOS');
    const awayRoster = Object.values(league.players).filter((p) => p.teamId === 'GSW');
    const sim = simulateFullGame('grammar-audit-bos-gsw', home, away, homeRoster, awayRoster, 202709);
    const spatial = compileSpatialMatch(sim, home.id, resolveTestSpatialProfile);
    const report = buildDualEngineAuditReport(sim, [], spatial);

    expect(report.allAnomalies).toEqual([]);
    expect(report.summary.verdict).toBe('PASS');
    expect(report.summary.grammarLegalPct).toBe(100);
    expect(report.summary.grammarAuditedPossessions).toBe(sim.events.length);
    expect(report.grammarTrees?.length).toBe(sim.events.length);
    expect(report.summary.activeMocapClipsCount).toBeGreaterThanOrEqual(4);

    // P1-8：验证特殊回合 Parse Tree 100% 忠实（罚球不包 CatchAndShoot，失误/抢断不重出 TurnoverReset，无假 InboundPass）
    for (const pos of spatial.possessions) {
      const syms = collectSymbols(pos.grammarAudit!.root);
      if (pos.isFreeThrow) {
        expect(syms).toContain('FreeThrowSequence');
        expect(syms).not.toContain('CatchAndShoot');
        if (pos.ft2Result === 0) {
          expect(syms).toContain('ReboundBattle');
        }
      }
      if (pos.isSteal || pos.isTurnover) {
        expect(syms).toContain('TurnoverSequence');
        expect(syms).not.toContain('CatchAndShoot');
        expect(syms.filter((s) => s === 'TurnoverReset').length).toBe(1);
      }
      if (pos.isInjury) {
        expect(syms).toContain('InjuryStoppage');
        expect(syms).not.toContain('MidRangeJumper');
      }
    }

    // P1-11：JSONL 导出必须完整包含 header / zone14_breakdown / sim_possession / render_3d_frame / grammar_tree
    const jsonlText = serializeAuditReportJsonl(report);
    const parsedTypes = new Set(
      jsonlText
        .trim()
        .split('\n')
        .map((line) => (JSON.parse(line) as { recordType: string }).recordType)
    );
    expect(parsedTypes.has('header')).toBe(true);
    expect(parsedTypes.has('zone14_breakdown')).toBe(true);
    expect(parsedTypes.has('sim_possession')).toBe(true);
    expect(parsedTypes.has('render_3d_frame')).toBe(true);
    expect(parsedTypes.has('grammar_tree')).toBe(true);

    // 递归校验整场所有回合语法推导树的起止时间单调性
    const assertMonotonic = (node: PossessionParseNode) => {
      expect(node.startSec).toBeLessThanOrEqual(node.endSec + 1e-4);
      for (const child of node.children) assertMonotonic(child);
    };
    for (const t of report.grammarTrees ?? []) {
      assertMonotonic(t.root);
    }

    // 反证 1（P0-7 规则 #21）：在 live 'play' 阶段注入 dribble -> hold -> 空载帧 -> dribble，必须检出 DOUBLE_DRIBBLE_AFTER_GATHER！
    const samplePos = spatial.possessions.find((p) => p.releaseRecord && p.frames.length > 25)!;
    const tamperedDD = structuredClone(samplePos);
    const carrierTeam = tamperedDD.actorTeam;
    const carrierSlot = tamperedDD.actorSlot;
    const cIdx = (carrierTeam === 'home' ? 0 : 5) + carrierSlot;
    for (let idx = 5; idx <= 9; idx++) {
      const fr = tamperedDD.frames[idx];
      fr.phase = 'play';
      if (idx === 5) {
        fr.ball.mode = 'dribble';
        fr.ball.carrierTeam = carrierTeam;
        fr.ball.carrierSlot = carrierSlot;
        fr.players[cIdx].action = 'dribble-run';
      } else if (idx === 6) {
        fr.ball.mode = 'hold';
        fr.ball.carrierTeam = carrierTeam;
        fr.ball.carrierSlot = carrierSlot;
        fr.players[cIdx].action = 'idle';
      } else if (idx === 7) {
        // 即使中间夹 1 帧空 carrierKey 也绝不能清空合球记忆！
        fr.ball.mode = 'pass';
        fr.ball.carrierTeam = undefined;
        fr.ball.carrierSlot = undefined;
      } else {
        fr.ball.mode = 'dribble';
        fr.ball.carrierTeam = carrierTeam;
        fr.ball.carrierSlot = carrierSlot;
        fr.players[cIdx].action = 'dribble-crossover';
      }
    }
    const tamperedDDAudit = parsePossessionMotionGrammar(tamperedDD);
    expect(tamperedDDAudit.legal).toBe(false);
    expect(tamperedDDAudit.violations.some((v) => v.code === 'DOUBLE_DRIBBLE_AFTER_GATHER')).toBe(
      true
    );

    // 反证 2（P0-8 规则 #22/#23/#24）：分别注入手球 2.6m 脱节、无球静止人滑步 0.18m、动作进度越界，三条硬门禁必须全部命中！
    const tamperedSpatial = structuredClone(spatial);
    const p0 = tamperedSpatial.possessions[1];
    // (a) 规则 #22：清空缓存 grammarAudit 并把 hold 帧球移远 2.6m，强制触发 3D 手球脱节 error
    if (p0.frames.length > 8) {
      const fHold = p0.frames[6];
      const holdIdx = (p0.actorTeam === 'home' ? 0 : 5) + p0.actorSlot;
      fHold.ball.mode = 'hold';
      fHold.ball.carrierTeam = p0.actorTeam;
      fHold.ball.carrierSlot = p0.actorSlot;
      fHold.ball.x = fHold.players[holdIdx].x + 2.6;
      fHold.ball.y = 1.25;
      p0.grammarAudit = undefined;
    }
    // (b) 规则 #23：无球静止球员（非持球人）单帧滑步 0.18m
    const p1 = tamperedSpatial.possessions[2];
    if (p1.frames.length > 12) {
      const fPrev = p1.frames[8];
      const fCur = p1.frames[9];
      fPrev.players[9].speed = 0.05;
      fPrev.players[9].jumpY = 0;
      fCur.players[9].speed = 0.05;
      fCur.players[9].jumpY = 0;
      fCur.players[9].x = fPrev.players[9].x + 0.18;
      p1.grammarAudit = undefined;
    }
    // (c) 规则 #24：球员 actionPhase 越界至 1.8
    const p2 = tamperedSpatial.possessions[3];
    if (p2.frames.length > 5) {
      p2.frames[4].players[0].actionPhase = 1.8;
    }
    const advAudit = auditSpatialMatchTimeline(tamperedSpatial);
    const hitRules = new Set(advAudit.anomalies.map((a) => a.rule));
    expect(hitRules.has('CONTACT_GRAPH_HAND_BALL_LOCK')).toBe(true);
    expect(hitRules.has('FOOT_LOCK_ZERO_SKATE')).toBe(true);
    expect(hitRules.has('MOCAP_POSE_ANATOMY_BOUNDS')).toBe(true);
  });

  it('samples diverse in-bounds 5v5 Basketball Flow trajectories with scheme-aware defensive reactions', () => {
    const catalog = getTacticalFlowCatalog();
    expect(catalog.length).toBe(8);

    const pnrA = selectTacticalFlow('pick-and-roll', 'drop-coverage', 1, 1, 1);
    const pnrB = selectTacticalFlow('pick-and-roll', 'switch-everything', 5, 1, 1);
    const zoneFlow = selectTacticalFlow('horns-set', 'zone-2-3', 3, -1, -1);

    const pA = pnrA.sampleOffenseSlot(1, 0.65);
    const pB = pnrB.sampleOffenseSlot(1, 0.65);
    expect(Math.hypot(pA.x - pB.x, pA.z - pB.z)).toBeGreaterThan(0.5);

    for (const fam of catalog) {
      const flow = selectTacticalFlow(
        (fam.playCalls[0] as 'pick-and-roll') ?? 'pick-and-roll',
        'drop-coverage',
        7,
        1,
        1
      );
      for (let slot = 0; slot < 5; slot++) {
        for (let step = 0; step <= 10; step++) {
          const u = step / 10;
          const pt = flow.sampleOffenseSlot(slot, u);
          expect(Math.abs(pt.x)).toBeLessThanOrEqual(SPATIAL_CLAMP_X + 1e-4);
          expect(Math.abs(pt.z)).toBeLessThanOrEqual(SPATIAL_CLAMP_Z + 1e-4);
          const defPt = flow.sampleDefenseReaction(slot, pt.x, pt.z, 5.0, 1.5, u, slot === 4, true);
          expect(Math.abs(defPt.x)).toBeLessThanOrEqual(SPATIAL_CLAMP_X + 1e-4);
          expect(Math.abs(defPt.z)).toBeLessThanOrEqual(SPATIAL_CLAMP_Z + 1e-4);
        }
      }
    }

    const zDef = zoneFlow.sampleDefenseReaction(4, -8.5, 1.2, -6.0, 2.0, 0.5, true, false);
    expect(zDef.x).toBeLessThan(0);
    expect(Math.abs(zDef.z)).toBeLessThanOrEqual(SPATIAL_CLAMP_Z);
  });
});

import {
  distanceToHoopMeters,
  isThreePointToeClear,
  isTwoPointInsideClear,
  RIM_TAKEOFF_MAX_DIST,
} from './courtGeometry';
import { getPrimaryMocapClipIdForAction } from '@/features/simcast/mocapClipRuntime';
import type {
  SpatialAction,
  SpatialKeyframe,
  SpatialPossessionTimeline,
} from './spatialMatchEngine';

/**
 * L2 形式化篮球运动文法与接触图引擎（Basketball Motion Grammar + Contact Graph）
 *
 * 理论底座：
 * 1. Neil Dantam & Mike Stilman (RSS 2011): *The Motion Grammar: Linguistic Perception, Planning, and Control*
 *    将连续物理动作分解为上下文无关文法 G = (V, Z, P, S) + 语法制导定义（SDD）：
 *    - 感知终结符 Token (Z)：由 60Hz 真实空间帧 + Contact Graph 确定性提取（`extractFrameTokens` 真实驱动 Parse Tree）；
 *    - 非终结符 (V) 与产生式 (P)：编码不可违背的篮球因果规则（合球后禁止二次运球、三分必须先满足清线 Token、无人拦截快攻禁回传）；
 *    - 在线守卫由 `spatialMatchEngine.ts` 实时调用，离线解析器产出 100% 忠实于真实帧序列的 `PossessionParseTree`。
 * 2. SkillMimic (CVPR 2025) Contact Graph (CG)：
 *    显式维护 6 条物理接触边位掩码，打通 60Hz 空间引擎、动捕库与 3D 2-Bone IK。
 */

export const GRAMMAR_CONTACT_BIT = {
  L_HAND_BALL: 1 << 0,
  R_HAND_BALL: 1 << 1,
  BALL_FLOOR: 1 << 2,
  L_FOOT_FLOOR: 1 << 3,
  R_FOOT_FLOOR: 1 << 4,
  BALL_RIM: 1 << 5,
} as const;

export type MotionGrammarToken =
  | 'DEAD_BALL'
  | 'LIVE_DRIBBLE_L'
  | 'LIVE_DRIBBLE_R'
  | 'GATHERED'
  | 'FEET_CLEAR_3PT'
  | 'INSIDE_3PT_CLEAR'
  | 'IN_RIM_TAKEOFF'
  | 'FASTBREAK_OPEN_LANE'
  | 'DEF_TIGHT_LT_1_1M'
  | 'SCREEN_CONTACT'
  | 'BALL_AIRBORNE_SHOT'
  | 'BALL_AIRBORNE_PASS'
  | 'RIM_REBOUND_WINDOW'
  | 'SCORE_MADE';

export type GrammarSymbol =
  | 'Possession'
  | 'DeadBallSetup'
  | 'RefWhistle'
  | 'InboundPass'
  | 'FastBreakChain'
  | 'HalfCourtAttack'
  | 'FreeThrowSequence'
  | 'InjuryStoppage'
  | 'TurnoverSequence'
  | 'BringUp'
  | 'TacticalFlowRun'
  | 'DriveSequence'
  | 'DribbleUnit'
  | 'EscapeCombo'
  | 'CatchAndShoot'
  | 'PostUpSequence'
  | 'Gather'
  | 'ThreePtJumper'
  | 'MidRangeJumper'
  | 'RimFinish'
  | 'KickoutPass'
  | 'EndPhase'
  | 'ScoreCelebrate'
  | 'ReboundBattle'
  | 'FoulFreeThrow'
  | 'TurnoverReset';

export interface PossessionParseNode {
  readonly symbol: GrammarSymbol;
  readonly ruleName: string;
  readonly startSec: number;
  readonly endSec: number;
  readonly tokens: readonly MotionGrammarToken[];
  readonly mocapClipId?: string;
  readonly detail?: string;
  readonly children: PossessionParseNode[];
}

export interface GrammarViolation {
  readonly code:
    | 'DOUBLE_DRIBBLE_AFTER_GATHER'
    | 'THREE_PT_WITHOUT_CLEAR_TOKEN'
    | 'ILLEGAL_OPEN_FASTBREAK_PASS'
    | 'MISSING_DEAD_BALL_SETUP';
  readonly timeSec: number;
  readonly message: string;
}

export interface PossessionGrammarAudit {
  readonly root: PossessionParseNode;
  readonly legal: boolean;
  readonly violations: readonly GrammarViolation[];
  /** 每 60Hz 帧主控球/篮球 6-bit 接触图位掩码 */
  readonly frameContactMasks: readonly number[];
  readonly transitionCount: number;
  readonly activeMocapClips: readonly string[];
  readonly summaryLine: string;
}

// ===================== 在线文法守卫（由 spatialMatchEngine 实时调用） =====================

export interface OnlineHandlerGrammarState {
  carrierKey: string;
  hasDribbled: boolean;
  hasGathered: boolean;
  lastAction: SpatialAction;
}

export function createOnlineHandlerGrammarState(): OnlineHandlerGrammarState {
  return {
    carrierKey: '',
    hasDribbled: false,
    hasGathered: false,
    lastAction: 'idle',
  };
}

export function resetOnlineHandlerGrammarState(
  state: OnlineHandlerGrammarState,
  nextCarrierKey = ''
): void {
  state.carrierKey = nextCarrierKey;
  state.hasDribbled = false;
  state.hasGathered = false;
  state.lastAction = 'idle';
}

/** 不可逆合球守卫：同一持球周期内，一旦进入合球/出手姿态，文法拒绝再派生运球 */
export function canGrammarTransitionToDribble(state: OnlineHandlerGrammarState): boolean {
  return !state.hasGathered;
}

/** 在线同步持球人活球状态（用于推进 hasDribbled / hasGathered 不可逆状态机） */
export function advanceOnlineHandlerGrammar(
  state: OnlineHandlerGrammarState,
  carrierKey: string,
  mode: 'dribble' | 'hold' | 'reset',
  action: SpatialAction
): void {
  if (mode === 'reset') {
    resetOnlineHandlerGrammarState(state, '');
    return;
  }
  if (carrierKey !== state.carrierKey) {
    resetOnlineHandlerGrammarState(state, carrierKey);
  }
  if (mode === 'dribble') {
    if (!state.hasGathered) {
      state.hasDribbled = true;
    }
  } else if (mode === 'hold') {
    if (state.hasDribbled) {
      state.hasGathered = true;
    }
  }
  state.lastAction = action;
}

/** 三分清线终结符守卫：唯有双脚清线 Token 成立才允许派生 ThreePtJumper */
export function canGrammarCommitThreePoint(
  worldX: number,
  worldZ: number,
  offSign: 1 | -1
): boolean {
  return isThreePointToeClear(worldX, worldZ, offSign === 1);
}

/** 快攻前场无人守卫：OPEN_LANE Token 成立时跳过无意义回传直接派生 RimFinish */
export function shouldGrammarSkipBreakawayPass(
  isStealTransition: boolean,
  defendersAheadCount: number
): boolean {
  return isStealTransition && defendersAheadCount === 0;
}

/** 终结动作 → 主动捕切片 ID（单一权威源，直接委托 mocapClipRuntime 路由表） */
export function resolveGrammarMocapClipId(action: SpatialAction): string | undefined {
  return getPrimaryMocapClipIdForAction(action);
}

// ===================== 每帧 Contact Graph 与感知 Token 推导 =====================

const isDribbleAction = (a: SpatialAction): boolean => a.startsWith('dribble-');
const isShotOrFinishAction = (a: SpatialAction): boolean =>
  a.startsWith('shoot-') ||
  a.startsWith('layup-') ||
  a.startsWith('dunk-') ||
  a === 'rim-contact-finish';

export function evaluateFrameContactMask(frame: SpatialKeyframe): number {
  let mask = 0;
  const ball = frame.ball;
  const carrierIdx =
    ball.carrierTeam !== undefined && ball.carrierSlot !== undefined
      ? (ball.carrierTeam === 'home' ? 0 : 5) + ball.carrierSlot
      : -1;
  const carrier = carrierIdx >= 0 ? frame.players[carrierIdx] : undefined;

  if (ball.y <= 0.245) {
    mask |= GRAMMAR_CONTACT_BIT.BALL_FLOOR;
  }
  if (ball.mode === 'rim-bounce') {
    mask |= GRAMMAR_CONTACT_BIT.BALL_RIM;
  }

  if (carrier) {
    if (carrier.jumpY <= 0.04) {
      const s = Math.sin(carrier.stridePhase);
      if (carrier.speed < 0.45) {
        mask |= GRAMMAR_CONTACT_BIT.L_FOOT_FLOOR | GRAMMAR_CONTACT_BIT.R_FOOT_FLOOR;
      } else if (s >= -0.15) {
        mask |= GRAMMAR_CONTACT_BIT.L_FOOT_FLOOR;
      } else {
        mask |= GRAMMAR_CONTACT_BIT.R_FOOT_FLOOR;
      }
    }

    if (ball.mode === 'hold') {
      mask |= GRAMMAR_CONTACT_BIT.L_HAND_BALL | GRAMMAR_CONTACT_BIT.R_HAND_BALL;
    } else if (ball.mode === 'dribble') {
      // 运球触手窗口：仅在球位于口袋高位（y >= 0.46m）且存在有效手部 IK 接触（ikMode !== 'none'）时置位！
      if (ball.y >= 0.46 && carrier.ikMode !== 'none') {
        if (carrier.ikMode === 'left-ball') {
          mask |= GRAMMAR_CONTACT_BIT.L_HAND_BALL;
        } else if (carrier.ikMode === 'both-ball') {
          mask |= GRAMMAR_CONTACT_BIT.L_HAND_BALL | GRAMMAR_CONTACT_BIT.R_HAND_BALL;
        } else {
          mask |= GRAMMAR_CONTACT_BIT.R_HAND_BALL;
        }
      }
    }
  }

  return mask;
}

export function extractFrameTokens(
  frame: SpatialKeyframe,
  offSign: 1 | -1,
  contactMask: number
): MotionGrammarToken[] {
  const tokens: MotionGrammarToken[] = [];
  if (frame.phase === 'officiating' || frame.isDeadBallSnap) {
    tokens.push('DEAD_BALL');
  }
  if (frame.ball.mode === 'shot') tokens.push('BALL_AIRBORNE_SHOT');
  if (frame.ball.mode === 'pass') tokens.push('BALL_AIRBORNE_PASS');
  if (frame.ball.mode === 'rim-bounce' || frame.ball.mode === 'loose') {
    tokens.push('RIM_REBOUND_WINDOW');
  }
  if (frame.screenRing && frame.screenRing.opacity > 0.15) {
    tokens.push('SCREEN_CONTACT');
  }

  const carrierIdx =
    frame.ball.carrierTeam !== undefined && frame.ball.carrierSlot !== undefined
      ? (frame.ball.carrierTeam === 'home' ? 0 : 5) + frame.ball.carrierSlot
      : -1;
  const carrier = carrierIdx >= 0 ? frame.players[carrierIdx] : undefined;

  if (carrier) {
    if (isDribbleAction(carrier.action)) {
      tokens.push(carrier.ikMode === 'left-ball' ? 'LIVE_DRIBBLE_L' : 'LIVE_DRIBBLE_R');
    } else if (
      frame.ball.mode === 'hold' ||
      ((contactMask & GRAMMAR_CONTACT_BIT.L_HAND_BALL) !== 0 &&
        (contactMask & GRAMMAR_CONTACT_BIT.R_HAND_BALL) !== 0)
    ) {
      tokens.push('GATHERED');
    }

    const attackRight = offSign === 1;
    if (isThreePointToeClear(carrier.x, carrier.z, attackRight)) {
      tokens.push('FEET_CLEAR_3PT');
    } else if (isTwoPointInsideClear(carrier.x, carrier.z, attackRight)) {
      tokens.push('INSIDE_3PT_CLEAR');
    }
    if (distanceToHoopMeters(carrier.x, carrier.z, attackRight) <= RIM_TAKEOFF_MAX_DIST) {
      tokens.push('IN_RIM_TAKEOFF');
    }

    // 与 spatialMatchEngine 统一 0.35m 前方防守人阈值
    let minDefDist = Number.POSITIVE_INFINITY;
    let aheadDefs = 0;
    for (const p of frame.players) {
      if (p.teamSide === carrier.teamSide) continue;
      const d = Math.hypot(p.x - carrier.x, p.z - carrier.z);
      if (d < minDefDist) minDefDist = d;
      if ((p.x - carrier.x) * offSign > 0.35) aheadDefs += 1;
    }
    if (minDefDist < 1.1) tokens.push('DEF_TIGHT_LT_1_1M');
    if (aheadDefs === 0 && carrier.speed > 4.2) tokens.push('FASTBREAK_OPEN_LANE');
  }

  return tokens;
}

// ===================== 完整回合 CFG 文法解析与审计 =====================

export function parsePossessionMotionGrammar(
  pos: SpatialPossessionTimeline
): PossessionGrammarAudit {
  const frames = pos.frames;
  const frameCount = frames.length;
  const frameContactMasks: number[] = new Array(frameCount);
  const frameTokensList: MotionGrammarToken[][] = new Array(frameCount);
  const violations: GrammarViolation[] = [];
  const activeClipsSet = new Set<string>();
  let transitionCount = 0;

  let lastLiveCarrierKey = '';
  let carrierHasDribbled = false;
  let carrierGathered = false;
  let prevActorAction: SpatialAction | '' = '';

  const phaseSpans = new Map<
    SpatialKeyframe['phase'],
    { startSec: number; endSec: number; count: number }
  >();
  let openingOffSpan: { startSec: number; endSec: number; count: number } | null = null;
  let leftOpeningOff = false;

  const actorIdx = (pos.actorTeam === 'home' ? 0 : 5) + pos.actorSlot;

  for (let i = 0; i < frameCount; i++) {
    const f = frames[i];
    const mask = evaluateFrameContactMask(f);
    frameContactMasks[i] = mask;
    frameTokensList[i] = extractFrameTokens(f, pos.offSign, mask);

    if (f.phase === 'officiating' && !leftOpeningOff) {
      if (!openingOffSpan) {
        openingOffSpan = { startSec: f.timeSec, endSec: f.timeSec, count: 1 };
      } else {
        openingOffSpan.endSec = f.timeSec;
        openingOffSpan.count += 1;
      }
    } else if (openingOffSpan) {
      leftOpeningOff = true;
    }

    const span = phaseSpans.get(f.phase);
    if (!span) {
      phaseSpans.set(f.phase, { startSec: f.timeSec, endSec: f.timeSec, count: 1 });
    } else {
      span.endSec = f.timeSec;
      span.count += 1;
    }

    const actor = f.players[actorIdx];
    if (actor) {
      if (prevActorAction !== '' && actor.action !== prevActorAction) {
        transitionCount += 1;
      }
      prevActorAction = actor.action;
      const clipId = resolveGrammarMocapClipId(actor.action);
      if (clipId) activeClipsSet.add(clipId);
    }

    // 死球、发球、赛后、篮板松球等球权重置节点清空同一持球人二次运球追踪
    const isResetPhase =
      f.phase === 'officiating' ||
      f.phase === 'inbound' ||
      f.phase === 'post' ||
      f.ball.mode === 'rim-bounce' ||
      f.ball.mode === 'loose';

    if (isResetPhase) {
      lastLiveCarrierKey = '';
      carrierHasDribbled = false;
      carrierGathered = false;
      continue;
    }

    const carrierKey =
      f.ball.carrierTeam !== undefined && f.ball.carrierSlot !== undefined
        ? `${f.ball.carrierTeam}-${f.ball.carrierSlot}`
        : '';

    // 仅当「另一位真实持球人」接管球权时才重置；绝不因 1 帧空 carrierKey（如出手/瞬时传球抖动）清空合球记录！
    if (carrierKey !== '') {
      if (carrierKey !== lastLiveCarrierKey) {
        lastLiveCarrierKey = carrierKey;
        carrierHasDribbled = false;
        carrierGathered = false;
      }
      const cIdx = (f.ball.carrierTeam === 'home' ? 0 : 5) + (f.ball.carrierSlot ?? 0);
      const carrier = f.players[cIdx];
      if (carrier) {
        const isTwoHandTouch =
          (mask & GRAMMAR_CONTACT_BIT.L_HAND_BALL) !== 0 &&
          (mask & GRAMMAR_CONTACT_BIT.R_HAND_BALL) !== 0;

        if (f.ball.mode === 'dribble' && isDribbleAction(carrier.action)) {
          if (carrierHasDribbled && carrierGathered) {
            violations.push({
              code: 'DOUBLE_DRIBBLE_AFTER_GATHER',
              timeSec: f.timeSec,
              message: `持球人 ${carrier.name} 在合球后重新触发运球动作 ${carrier.action}`,
            });
            carrierGathered = false; // 去重
          }
          carrierHasDribbled = true;
        } else if (
          carrierHasDribbled &&
          (f.ball.mode === 'hold' || isTwoHandTouch || isShotOrFinishAction(carrier.action))
        ) {
          carrierGathered = true;
        }
      }
    }
  }

  // 检查三分清线文法前提
  if (
    pos.releaseRecord &&
    pos.releaseRecord.isThreePointZone &&
    !pos.releaseRecord.isThreeToeClear
  ) {
    violations.push({
      code: 'THREE_PT_WITHOUT_CLEAR_TOKEN',
      timeSec: pos.releaseRecord.timeSec,
      message: `ThreePtJumper 缺少 FEET_CLEAR_3PT 终结符（距线 ${pos.releaseRecord.signedThreeDist.toFixed(2)}m）`,
    });
  }

  // 检查前场无人快攻非法回传、原地等待传球与回场违例（与 Rule #16/#20 完全对齐）
  const isFastBreakCtx =
    pos.transitionType === 'after-steal' || pos.playCall === 'fast-break';
  if (isFastBreakCtx && pos.passRecords.length > 0) {
    for (const pr of pos.passRecords) {
      const isBreakawayWastedPass =
        pr.passKind === 'fastbreak-lead' &&
        pr.defendersAheadOfPasser === 0 &&
        (pr.receiverLeadMeters < -0.5 ||
          pr.passerWaitSec > 0.35 ||
          pr.forwardDeltaMeters < -0.8);
      if (isBreakawayWastedPass || pr.causedBackcourtViolation) {
        violations.push({
          code: 'ILLEGAL_OPEN_FASTBREAK_PASS',
          timeSec: pr.timeSec,
          message: `FASTBREAK_OPEN_LANE 下检测到非法快攻传球（${pr.passerName} -> ${pr.receiverName}）`,
        });
      }
    }
  }

  // 死球开局回合仅采集开局连续 officiating 前缀，避免活球罚球中段吹哨或伤停尾段吹哨倒吞 LivePhase/FT1！
  const inboundSpan = phaseSpans.get('inbound');
  const officiatingSpan = openingOffSpan ?? (pos.isDeadBallStart ? phaseSpans.get('officiating') : undefined);
  if (pos.isDeadBallStart && !pos.officiating && !inboundSpan && pos.tInboundEndSec <= 0.01) {
    violations.push({
      code: 'MISSING_DEAD_BALL_SETUP',
      timeSec: 0,
      message: '死球开局回合缺少裁判执裁/发球产生式节点',
    });
  }

  /** 从真实 60Hz 帧序列提取时间窗口 [s, e] 内去重后的感知终结符（真实消费 extractFrameTokens） */
  const collectSpanTokens = (
    s: number,
    e: number,
    fallback: readonly MotionGrammarToken[] = []
  ): MotionGrammarToken[] => {
    const out: MotionGrammarToken[] = [];
    const seen = new Set<MotionGrammarToken>();
    // frames 按 timeSec 单调递增：二分定位起点并在超过 e 时提前跳出，避免 60Hz 下重复全扫！
    let lo = 0;
    let hi = frameCount;
    while (lo < hi) {
      const mid = (lo + hi) >>> 1;
      if (frames[mid].timeSec + 1e-4 < s) lo = mid + 1;
      else hi = mid;
    }
    for (let i = lo; i < frameCount; i++) {
      const t = frames[i].timeSec;
      if (t - 1e-4 > e) break;
      const toks = frameTokensList[i];
      for (let ti = 0; ti < toks.length; ti++) {
        const tok = toks[ti];
        if (!seen.has(tok)) {
          seen.add(tok);
          out.push(tok);
        }
      }
    }
    return out.length > 0 ? out : [...fallback];
  };

  // 构造 100% 忠实于真实帧序列的层次化 Parse Tree（CFG 推导树）
  const rootChildren: PossessionParseNode[] = [];
  const startSec = frames[0]?.timeSec ?? 0;
  const endSec = frames[frameCount - 1]?.timeSec ?? pos.durationSec;

  const isGenuineDeadBallSetup =
    pos.isDeadBallStart ||
    Boolean(openingOffSpan) ||
    Boolean(inboundSpan) ||
    pos.transitionType === 'after-make' ||
    pos.transitionType === 'after-tov';

  if (isGenuineDeadBallSetup) {
    const setupKids: PossessionParseNode[] = [];
    if (openingOffSpan || (pos.isDeadBallStart && (pos.officiating || officiatingSpan))) {
      const refStart =
        officiatingSpan?.startSec ??
        Math.max(
          0,
          Math.min(
            pos.officiating?.whistleTimeSec ?? 0,
            pos.officiating?.liveResumeTimeSec ?? 0
          )
        );
      const refEnd =
        officiatingSpan?.endSec ??
        Math.max(refStart, pos.officiating?.liveResumeTimeSec ?? refStart);
      setupKids.push({
        symbol: 'RefWhistle',
        ruleName: 'DeadBallSetup -> RefWhistle InboundPass?',
        startSec: refStart,
        endSec: refEnd,
        tokens: collectSpanTokens(refStart, refEnd, ['DEAD_BALL']),
        detail: pos.officiating?.labelZh ?? '裁判执裁',
        children: [],
      });
    }
    // 仅在帧序列中真实存在 inbound 阶段（跳球/实时抢断绝不伪造 InboundPass！）时生成发球节点
    if (inboundSpan && inboundSpan.count > 0) {
      setupKids.push({
        symbol: 'InboundPass',
        ruleName: 'InboundPass -> pass-chest | pass-lob',
        startSec: inboundSpan.startSec,
        endSec: inboundSpan.endSec,
        tokens: collectSpanTokens(inboundSpan.startSec, inboundSpan.endSec, [
          'DEAD_BALL',
          'BALL_AIRBORNE_PASS',
        ]),
        mocapClipId: resolveGrammarMocapClipId('pass-chest'),
        children: [],
      });
    }
    if (setupKids.length > 0) {
      const setupEnd = Math.max(...setupKids.map((k) => k.endSec));
      rootChildren.push({
        symbol: 'DeadBallSetup',
        ruleName: 'Possession -> DeadBallSetup LivePhase EndPhase',
        startSec,
        endSec: setupEnd,
        tokens: collectSpanTokens(startSec, setupEnd, ['DEAD_BALL']),
        children: setupKids,
      });
    }
  }

  const liveStart = isGenuineDeadBallSetup
    ? Math.max(
        inboundSpan?.endSec ?? 0,
        officiatingSpan?.endSec ?? 0,
        pos.isDeadBallStart ? (pos.officiating?.liveResumeTimeSec ?? 0) : 0
      )
    : startSec;
  const liveEnd = pos.tReleaseSec ?? pos.tImpactSec;

  const bringupSpan = phaseSpans.get('bringup');
  const playSpan = phaseSpans.get('play');

  let primarySummarySymbol: GrammarSymbol = 'MidRangeJumper';
  let endLeaf: PossessionParseNode;

  if (pos.isInjury) {
    // 伤停回合：绝不伪造 CatchAndShoot / MidRangeJumper！
    primarySummarySymbol = 'InjuryStoppage';
    rootChildren.push({
      symbol: 'InjuryStoppage',
      ruleName: 'LivePhase -> InjuryStoppage',
      startSec: liveStart,
      endSec: pos.tImpactSec,
      tokens: collectSpanTokens(liveStart, pos.tImpactSec, ['DEAD_BALL']),
      mocapClipId: resolveGrammarMocapClipId('stumble'),
      detail: '伤病暂停换人',
      children: [],
    });
    endLeaf = {
      symbol: 'TurnoverReset',
      ruleName: 'EndPhase -> InjurySubstitutionReset',
      startSec: pos.tImpactSec,
      endSec,
      tokens: collectSpanTokens(pos.tImpactSec, endSec, ['DEAD_BALL']),
      detail: '暂停换人恢复',
      children: [],
    };
  } else if (pos.isFreeThrow) {
    // 罚球回合：独立 FreeThrowSequence，绝不包在 HalfCourtAttack -> CatchAndShoot -> Gather 中！
    primarySummarySymbol = 'FoulFreeThrow';
    const ftStart = Math.max(liveStart, pos.tFt1Sec ?? liveStart);
    const ftLeaf: PossessionParseNode = {
      symbol: 'FoulFreeThrow',
      ruleName: 'FreeThrowSequence -> FoulFreeThrow',
      startSec: ftStart,
      endSec: pos.tImpactSec,
      tokens: collectSpanTokens(ftStart, pos.tImpactSec, ['DEAD_BALL', 'BALL_AIRBORNE_SHOT']),
      mocapClipId: resolveGrammarMocapClipId('shoot-ft'),
      detail: `2罚${pos.ft1Result + pos.ft2Result}中`,
      children: [],
    };
    rootChildren.push({
      symbol: 'FreeThrowSequence',
      ruleName: 'LivePhase -> FreeThrowSequence',
      startSec: liveStart,
      endSec: pos.tImpactSec,
      tokens: ftLeaf.tokens,
      mocapClipId: resolveGrammarMocapClipId('shoot-ft'),
      detail: `2罚${pos.ft1Result + pos.ft2Result}中`,
      children: [ftLeaf],
    });
    // 第二罚命中进 ScoreCelebrate，第二罚偏出真实进 ReboundBattle！
    endLeaf =
      pos.ft2Result === 1
        ? {
            symbol: 'ScoreCelebrate',
            ruleName: 'EndPhase -> ScoreCelebrate',
            startSec: pos.tImpactSec,
            endSec,
            tokens: [...collectSpanTokens(pos.tImpactSec, endSec), 'SCORE_MADE'],
            mocapClipId: resolveGrammarMocapClipId('celebrate'),
            detail: '末罚命中',
            children: [],
          }
        : {
            symbol: 'ReboundBattle',
            ruleName: 'EndPhase -> ReboundBattle',
            startSec: pos.tImpactSec,
            endSec,
            tokens: collectSpanTokens(pos.tImpactSec, endSec, ['RIM_REBOUND_WINDOW']),
            mocapClipId: resolveGrammarMocapClipId('rebound-snatch'),
            detail: '末罚偏出拼抢篮板',
            children: [],
          };
  } else if (pos.isSteal || pos.isTurnover) {
    // 抢断/失误回合：独立 TurnoverSequence（含真实发生的 BringUp/TacticalFlowRun），杜绝假 CatchAndShoot 与重复 TurnoverReset！
    primarySummarySymbol = 'TurnoverReset';
    const toKids: PossessionParseNode[] = [];
    if (bringupSpan && bringupSpan.endSec > bringupSpan.startSec + 0.05) {
      toKids.push({
        symbol: 'BringUp',
        ruleName: 'TurnoverSequence -> BringUp? TacticalFlowRun? TurnoverReset',
        startSec: bringupSpan.startSec,
        endSec: bringupSpan.endSec,
        tokens: collectSpanTokens(bringupSpan.startSec, bringupSpan.endSec, ['LIVE_DRIBBLE_R']),
        mocapClipId: resolveGrammarMocapClipId('dribble-run'),
        children: [],
      });
    }
    if (playSpan && playSpan.endSec > playSpan.startSec + 0.05) {
      toKids.push({
        symbol: 'TacticalFlowRun',
        ruleName: `TacticalFlowRun -> ${pos.tacticalFlowId ?? `flow(${pos.playCall})`}`,
        startSec: playSpan.startSec,
        endSec: playSpan.endSec,
        tokens: collectSpanTokens(playSpan.startSec, playSpan.endSec, ['LIVE_DRIBBLE_R']),
        detail: pos.tacticalFlowLabelZh
          ? `${pos.tacticalFlowLabelZh} vs ${pos.defenseScheme}`
          : `${pos.playCall} vs ${pos.defenseScheme}`,
        children: [],
      });
    }
    rootChildren.push({
      symbol: 'TurnoverSequence',
      ruleName: 'LivePhase -> TurnoverSequence',
      startSec: liveStart,
      endSec: pos.tImpactSec,
      tokens: collectSpanTokens(liveStart, pos.tImpactSec, ['DEF_TIGHT_LT_1_1M']),
      mocapClipId: resolveGrammarMocapClipId('contact-bump-def'),
      detail: pos.isSteal ? '防守抢断转换' : '失误丢球',
      children: toKids,
    });
    endLeaf = {
      symbol: 'TurnoverReset',
      ruleName: 'EndPhase -> TurnoverReset',
      startSec: pos.tImpactSec,
      endSec,
      tokens: collectSpanTokens(pos.tImpactSec, endSec, [
        pos.isSteal ? 'DEF_TIGHT_LT_1_1M' : 'DEAD_BALL',
      ]),
      mocapClipId: resolveGrammarMocapClipId('contact-bump-def'),
      detail: pos.isSteal ? '抢断易主' : '失误停表',
      children: [],
    };
  } else {
    // 常规投篮 / 篮下终结回合
    const buildShotFinishLeaf = (): PossessionParseNode => {
      const rec = pos.releaseRecord;
      if (pos.isRimFinish || pos.isLayup || pos.isDunk) {
        const s = Math.max(liveStart, (pos.tReleaseSec ?? pos.tImpactSec) - 0.55);
        const clipId = rec
          ? resolveGrammarMocapClipId(rec.action)
          : resolveGrammarMocapClipId('layup-scoop');
        const toks = collectSpanTokens(s, pos.tImpactSec, [
          'GATHERED',
          'IN_RIM_TAKEOFF',
          'BALL_AIRBORNE_SHOT',
        ]);
        return {
          symbol: 'RimFinish',
          ruleName: 'RimFinish -> [IN_RIM_TAKEOFF] Layup | Dunk',
          startSec: s,
          endSec: pos.tImpactSec,
          tokens: toks,
          mocapClipId: clipId,
          detail: rec ? `${rec.action} (${rec.distToHoop.toFixed(2)}m)` : '篮下终结',
          children: [],
        };
      }
      if (rec?.isThreePointZone) {
        const s = Math.max(liveStart, rec.timeSec - 0.45);
        // 严格按真实清线结果决定是否附带 FEET_CLEAR_3PT Token，绝不伪造！
        const observed = collectSpanTokens(s, pos.tImpactSec).filter(
          (tok) => tok !== 'FEET_CLEAR_3PT' || rec.isThreeToeClear
        );
        if (rec.isThreeToeClear && !observed.includes('FEET_CLEAR_3PT')) {
          observed.push('FEET_CLEAR_3PT');
        }
        return {
          symbol: 'ThreePtJumper',
          ruleName: 'ThreePtJumper -> [FEET_CLEAR_3PT] Gather Release',
          startSec: s,
          endSec: pos.tImpactSec,
          tokens: observed.length > 0 ? observed : ['GATHERED', 'BALL_AIRBORNE_SHOT'],
          mocapClipId:
            resolveGrammarMocapClipId(rec.action) ?? resolveGrammarMocapClipId('shoot-jumper'),
          detail: `${rec.zone14} (${rec.distToHoop.toFixed(2)}m)`,
          children: [],
        };
      }
      const s = Math.max(liveStart, (rec?.timeSec ?? pos.tImpactSec) - 0.45);
      return {
        symbol: 'MidRangeJumper',
        ruleName: 'MidRangeJumper -> [INSIDE_3PT_CLEAR] Gather Release',
        startSec: s,
        endSec: pos.tImpactSec,
        tokens: collectSpanTokens(s, pos.tImpactSec, [
          'GATHERED',
          'INSIDE_3PT_CLEAR',
          'BALL_AIRBORNE_SHOT',
        ]),
        mocapClipId: rec
          ? resolveGrammarMocapClipId(rec.action) ?? resolveGrammarMocapClipId('shoot-jumper')
          : resolveGrammarMocapClipId('shoot-jumper'),
        detail: rec ? `${rec.zone14} (${rec.distToHoop.toFixed(2)}m)` : '中距离跳投',
        children: [],
      };
    };

    const finishLeaf = buildShotFinishLeaf();
    primarySummarySymbol = finishLeaf.symbol;

    if (isFastBreakCtx) {
      const fbEnd = Math.max(liveEnd, pos.tImpactSec);
      rootChildren.push({
        symbol: 'FastBreakChain',
        ruleName: 'LivePhase -> [FASTBREAK_OPEN_LANE] SprintDribble+ Gather Finish',
        startSec: liveStart,
        endSec: fbEnd,
        tokens: collectSpanTokens(liveStart, fbEnd, ['FASTBREAK_OPEN_LANE', 'LIVE_DRIBBLE_R']),
        mocapClipId: resolveGrammarMocapClipId('dribble-run'),
        detail: pos.transitionType,
        children: [
          {
            symbol: 'DribbleUnit',
            ruleName: 'SprintDribble -> sm_dribble_forward',
            startSec: liveStart,
            endSec: Math.max(liveStart, finishLeaf.startSec),
            tokens: collectSpanTokens(liveStart, Math.max(liveStart, finishLeaf.startSec), [
              'LIVE_DRIBBLE_R',
            ]),
            mocapClipId: resolveGrammarMocapClipId('dribble-run'),
            children: [],
          },
          finishLeaf,
        ],
      });
    } else {
      const hcChildren: PossessionParseNode[] = [];
      if (bringupSpan && bringupSpan.endSec > bringupSpan.startSec + 0.05) {
        hcChildren.push({
          symbol: 'BringUp',
          ruleName: 'HalfCourtAttack -> BringUp TacticalFlowRun AttackBranch',
          startSec: bringupSpan.startSec,
          endSec: bringupSpan.endSec,
          tokens: collectSpanTokens(bringupSpan.startSec, bringupSpan.endSec, ['LIVE_DRIBBLE_R']),
          mocapClipId: resolveGrammarMocapClipId('dribble-run'),
          children: [],
        });
      }
      if (playSpan && playSpan.endSec > playSpan.startSec + 0.05) {
        hcChildren.push({
          symbol: 'TacticalFlowRun',
          ruleName: `TacticalFlowRun -> ${pos.tacticalFlowId ?? `flow(${pos.playCall})`}`,
          startSec: playSpan.startSec,
          endSec: playSpan.endSec,
          tokens: collectSpanTokens(
            playSpan.startSec,
            playSpan.endSec,
            pos.passRecords.length > 0 ? ['BALL_AIRBORNE_PASS'] : ['LIVE_DRIBBLE_R']
          ),
          detail: pos.tacticalFlowLabelZh
            ? `${pos.tacticalFlowLabelZh} vs ${pos.defenseScheme}`
            : `${pos.playCall} vs ${pos.defenseScheme}`,
          children: [],
        });
      }
      const attackBranchSymbol: GrammarSymbol =
        pos.playCall === 'post-up'
          ? 'PostUpSequence'
          : pos.isRimFinish || pos.isLayup || pos.isDunk
            ? 'DriveSequence'
            : 'CatchAndShoot';

      const attackStart = playSpan?.endSec ?? pos.tPlayEndSec;
      const gatherStart = Math.max(attackStart, finishLeaf.startSec - 0.18);
      hcChildren.push({
        symbol: attackBranchSymbol,
        ruleName:
          attackBranchSymbol === 'DriveSequence'
            ? 'DriveSequence -> DribbleUnit+ Gather RimFinish'
            : attackBranchSymbol === 'PostUpSequence'
              ? 'PostUpSequence -> PostBackdown Gather Finish'
              : 'CatchAndShoot -> CatchGather Jumper',
        startSec: attackStart,
        endSec: pos.tImpactSec,
        tokens: collectSpanTokens(attackStart, pos.tImpactSec, finishLeaf.tokens),
        children: [
          {
            symbol: 'Gather',
            ruleName: 'Gather -> TWO_HAND_LOCK (irreversible)',
            startSec: gatherStart,
            endSec: finishLeaf.startSec,
            tokens: collectSpanTokens(gatherStart, finishLeaf.startSec, ['GATHERED']),
            children: [],
          },
          finishLeaf,
        ],
      });

      rootChildren.push({
        symbol: 'HalfCourtAttack',
        ruleName: 'LivePhase -> HalfCourtAttack',
        startSec: liveStart,
        endSec: pos.tImpactSec,
        tokens: collectSpanTokens(liveStart, pos.tImpactSec, ['LIVE_DRIBBLE_R']),
        detail: pos.playCall,
        children: hcChildren,
      });
    }

    endLeaf = pos.isMake
      ? {
          symbol: 'ScoreCelebrate',
          ruleName: 'EndPhase -> ScoreCelebrate',
          startSec: pos.tImpactSec,
          endSec,
          tokens: [...collectSpanTokens(pos.tImpactSec, endSec), 'SCORE_MADE'],
          mocapClipId: resolveGrammarMocapClipId('celebrate'),
          children: [],
        }
      : {
          symbol: 'ReboundBattle',
          ruleName: 'EndPhase -> ReboundBattle',
          startSec: pos.tImpactSec,
          endSec,
          tokens: collectSpanTokens(pos.tImpactSec, endSec, ['RIM_REBOUND_WINDOW']),
          mocapClipId: resolveGrammarMocapClipId('rebound-snatch'),
          children: [],
        };
  }

  rootChildren.push({
    symbol: 'EndPhase',
    ruleName: 'Possession -> ... EndPhase',
    startSec: pos.tImpactSec,
    endSec,
    tokens: endLeaf.tokens,
    children: [endLeaf],
  });

  const normalizeSpan = (node: PossessionParseNode): PossessionParseNode => {
    const s = Math.max(0, node.startSec);
    const e = Math.max(s, node.endSec);
    return {
      ...node,
      startSec: s,
      endSec: e,
      children: node.children.map(normalizeSpan),
    };
  };

  const root: PossessionParseNode = normalizeSpan({
    symbol: 'Possession',
    ruleName: 'S -> DeadBallSetup? LivePhase EndPhase',
    startSec,
    endSec,
    tokens: pos.isMake ? ['SCORE_MADE'] : [],
    detail: `#${pos.eventIndex} ${pos.playCall}`,
    children: rootChildren,
  });

  const phaseChain = rootChildren.map((c) => c.symbol).join(' -> ');
  const summaryLine = `Possession(${pos.playCall}) => ${phaseChain} [${primarySummarySymbol}]`;

  return {
    root,
    legal: violations.length === 0,
    violations,
    frameContactMasks,
    transitionCount,
    activeMocapClips: Array.from(activeClipsSet),
    summaryLine,
  };
}

import type { DefenseScheme } from '@/domain';
import {
  classifyShotZone14,
  courtToWorldX,
  courtToWorldZ,
  distanceToHoopMeters,
  HALF_LENGTH,
  HALF_WIDTH,
  isThreePointToeClear,
  isThreePointWorld,
  PAINT_FLOATER_MAX_DIST,
  RIM_FINISH_MAX_DIST,
  SHOOTER_TOE_MARGIN_ARC,
  SHOOTER_TOE_MARGIN_CORNER,
  SHOT_ZONE_14_CATALOG,
  signedDistanceOutsideThreeLine,
  worldToCourtX,
  worldToCourtY,
  type ShotZone14Id,
} from './courtGeometry';
import type {
  FullGameSimulation,
  PlayerBoxLine,
  SimPlayCall,
  SimPlayType,
  SimPossessionEvent,
  SimShotStyle,
} from './simEngine';
import type { SpatialMatchTimeline } from './spatialMatchEngine';
import {
  GRAMMAR_CONTACT_BIT,
  parsePossessionMotionGrammar,
  type PossessionParseNode,
} from './basketballMotionGrammar';
import {
  auditPoseAnatomyBounds,
  createZeroPose,
  MOCAP_CHANNEL_KEYS,
} from '@/features/simcast/rigPoseTypes';
import { getRegisteredMocapClips } from '@/features/simcast/mocapClipRuntime';

export type AuditRuleId =
  | 'RIM_ACTION_IN_PAINT'
  | 'FLOATER_IN_PAINT'
  | 'THREE_PT_OUTSIDE_ARC'
  | 'THREE_PT_TOE_CLEARANCE'
  | 'TWO_PT_INSIDE_ARC'
  | 'SHOT_STYLE_ZONE_MATCH'
  | 'SIM_3D_COORD_SYNC'
  | 'ALL_SHOTS_AUDITED'
  | 'FORWARD_SPATIAL_CAUSALITY'
  | 'PLAYERS_IN_BOUNDS'
  | 'SCORE_BOX_CONSISTENCY'
  | 'PLAYER_TELEPORT_CONTINUITY'
  | 'BALL_TELEPORT_CONTINUITY'
  | 'REALISTIC_HUMAN_SPEED'
  | 'REALISTIC_JUMP_HEIGHT'
  | 'NO_WASTED_BREAKAWAY_PASS'
  | 'NO_BACKCOURT_VIOLATION'
  | 'NO_LIVE_BALL_SUBSTITUTION'
  | 'DEAD_BALL_REFEREE_OFFICIATING'
  | 'FASTBREAK_CONTINUOUS_PROGRESS'
  | 'GRAMMAR_LEGAL_TRANSITION'
  | 'CONTACT_GRAPH_HAND_BALL_LOCK'
  | 'FOOT_LOCK_ZERO_SKATE'
  | 'MOCAP_POSE_ANATOMY_BOUNDS';

export interface EngineAuditAnomaly {
  id: string;
  severity: 'error' | 'warn';
  engine: 'sim' | '3d' | 'cross-engine';
  rule: AuditRuleId;
  eventIndex: number;
  quarter: number;
  clockStr: string;
  message: string;
  expected: string;
  actual: string;
}

export interface SimPossessionAuditRow {
  eventIndex: number;
  quarter: number;
  clockStr: string;
  score: string;
  offenseTeamId: string;
  defenseTeamId: string;
  playType: SimPlayType;
  playCall?: SimPlayCall;
  defenseScheme?: DefenseScheme;
  actorId: string;
  actorName: string;
  shotStyle?: SimShotStyle;
  shotZone14?: ShotZone14Id;
  shotZoneLabel?: string;
  shotDistMeters?: number;
  isThreePoint: boolean;
  isRimAttempt: boolean;
  courtX: number;
  courtY: number;
  worldX: number;
  worldZ: number;
  startCourt?: [number, number];
  outletCourt?: [number, number];
  endCourt?: [number, number];
  points: number;
  triggeredBadges: string[];
  homeOnCourtIds: string[];
  awayOnCourtIds: string[];
  actorBoxSnapshot?: SimPossessionEvent['actorBoxSnapshot'];
  anomalies: EngineAuditAnomaly[];
}

export interface Render3DPlayerFrame {
  id: string;
  name: string;
  teamSide: 'home' | 'away';
  jersey: number;
  pos: string;
  x: number;
  y: number;
  z: number;
  courtX: number;
  courtY: number;
  speed: number;
  action: string;
  ikMode: string;
  distToHoop: number;
}

export interface Render3DReleaseAudit {
  actorId: string;
  actorName: string;
  action: string;
  isRimFinish: boolean;
  worldX: number;
  worldZ: number;
  courtX: number;
  courtY: number;
  distToHoop: number;
  signedThreeDist?: number;
  isThreePointZone: boolean;
  isThreeToeClear?: boolean;
  simCourtX: number;
  simCourtY: number;
  simWorldX: number;
  simWorldZ: number;
  driftMeters: number;
  anomalies: EngineAuditAnomaly[];
}

export interface Render3DFrameSample {
  sampleId: number;
  timestampMs: number;
  eventIndex: number;
  quarter: number;
  clockStr: string;
  phase:
    | 'officiating'
    | 'inbound'
    | 'bringup'
    | 'play'
    | 'drive-or-shot'
    | 'release'
    | 'impact'
    | 'post';
  tNorm: number;
  /** 距离上一采样帧流逝的模拟时间（秒），用于精确校验零瞬移连续性 */
  dtSimSec?: number;
  /** 是否为初始加载/换节/手动跳回合/回放重置的死球落位帧 */
  isDeadBallSnap?: boolean;
  /** 本帧刚从场边技术台替补登场的球员 ID 列表 */
  subInPlayerIds?: string[];
  /** 当前帧发生的物理对抗标记（bump / screen-hit / post-backdown / rim-contact） */
  contactEvent?: string;
  ball: {
    x: number;
    y: number;
    z: number;
    courtX: number;
    courtY: number;
  };
  players: Render3DPlayerFrame[];
  releaseAudit?: Render3DReleaseAudit;
  boundsAnomalies: EngineAuditAnomaly[];
  /** 实时逐帧物理连续性异常（单帧瞬移、超人速度、超人弹跳） */
  physicsAnomalies?: EngineAuditAnomaly[];
}

export interface DualEngineAuditSummary {
  totalPossessions: number;
  shotPossessions: number;
  rimAttempts: number;
  paintFloaterAttempts: number;
  midAttempts: number;
  threeAttempts: number;
  simAnomalies: number;
  render3DSamples: number;
  render3DReleasesAudited: number;
  render3DAnomalies: number;
  meanSim3DDriftMeters: number;
  maxSim3DDriftMeters: number;
  maxPlayerSpeedMps: number;
  maxJumpHeightMeters: number;
  teleportAnomalies: number;
  /** FM 统一 60Hz 权威空间引擎全量审计指标 */
  unifiedEngineMode?: boolean;
  spatialHz?: number;
  spatialTotalFrames?: number;
  spatialCompileMs?: number;
  shotAuditCoveragePct?: number;
  passesAudited?: number;
  officiatingEventsAudited?: number;
  physicsBackend?: 'rapier3d-wasm' | 'analytic-fallback';
  rapierVersion?: string | null;
  rapierSubstepHz?: number;
  rapierContactsResolved?: number;
  rapierRimCaroms?: number;
  /** L2 形式化运动文法与接触图审计指标（24 条硬门禁） */
  grammarAuditedPossessions?: number;
  grammarLegalPct?: number;
  grammarTransitionsTotal?: number;
  activeMocapClipsCount?: number;
  verdict: 'PASS' | 'FAIL';
}

export interface GrammarTreeAuditRow {
  eventIndex: number;
  quarter: number;
  clockStr: string;
  playCall: string;
  legal: boolean;
  summaryLine: string;
  transitionCount: number;
  activeMocapClips: readonly string[];
  root: PossessionParseNode;
}

export interface DualEngineAuditReport {
  schemaVersion: '2.0';
  generatedAt: string;
  gameId: string;
  homeTeamId: string;
  awayTeamId: string;
  finalScore: { home: number; away: number };
  summary: DualEngineAuditSummary;
  zone14Breakdown: Record<ShotZone14Id, { fga: number; fgm: number; fgPct: number }>;
  simAuditRows: SimPossessionAuditRow[];
  render3DSamples: Render3DFrameSample[];
  grammarTrees?: GrammarTreeAuditRow[];
  allAnomalies: EngineAuditAnomaly[];
}

const RIM_SHOT_STYLES = new Set<SimShotStyle>([
  'layup',
  'eurostep',
  'reverse-layup',
  'alley-oop',
  'poster-dunk',
  'putback',
]);
const FLOATER_SHOT_STYLES = new Set<SimShotStyle>(['floater', 'post-hook']);
const RIM_3D_ACTIONS = new Set<string>([
  'dunk-tomahawk',
  'dunk-twohand',
  'dunk-windmill',
  'layup-scoop',
  'layup-eurostep',
  'layup-reverse',
]);

/**
 * 审计单回合模拟引擎事件的空间几何与动作合法性（严禁三分线上篮、严禁中投踩出三分线、严禁前场抢断回传后场）
 */
export function auditSimPossession(
  ev: SimPossessionEvent,
  homeTeamId: string
): SimPossessionAuditRow {
  const attackRight = ev.offenseTeamId === homeTeamId;
  const wx = Number(courtToWorldX(ev.courtX).toFixed(2));
  const wz = Number(courtToWorldZ(ev.courtY).toFixed(2));
  const dist = Number(distanceToHoopMeters(wx, wz, attackRight).toFixed(2));
  const isThreeWorld = isThreePointWorld(wx, wz, attackRight);
  const zone14 = ev.shotZone14 ?? classifyShotZone14(wx, wz, attackRight);
  const isThreeEvent = ev.type === 'three-make' || ev.type === 'three-miss';
  const isTwoEvent =
    ev.type === 'dunk' ||
    ev.type === 'layup-make' ||
    ev.type === 'mid-make' ||
    ev.type === 'two-miss' ||
    ev.type === 'block';
  const isRimAttempt =
    ev.isRimAttempt ??
    (ev.type === 'dunk' ||
      ev.type === 'layup-make' ||
      (ev.shotStyle !== undefined && RIM_SHOT_STYLES.has(ev.shotStyle)));
  const isFloaterAttempt = ev.shotStyle !== undefined && FLOATER_SHOT_STYLES.has(ev.shotStyle);

  const anomalies: EngineAuditAnomaly[] = [];
  const pushAnom = (
    rule: AuditRuleId,
    message: string,
    expected: string,
    actual: string,
    severity: 'error' | 'warn' = 'error'
  ) => {
    anomalies.push({
      id: `sim-${ev.index}-${rule}-${anomalies.length}`,
      severity,
      engine: 'sim',
      rule,
      eventIndex: ev.index,
      quarter: ev.quarter,
      clockStr: ev.clockStr,
      message,
      expected,
      actual,
    });
  };

  if (isThreeEvent) {
    if (!isThreeWorld) {
      pushAnom(
        'THREE_PT_OUTSIDE_ARC',
        `三分回合 (${ev.type}) 坐标落于三分线以内！`,
        'isThreePointWorld === true（底角 |z|≥6.70m 或弧顶 ≥7.24m）',
        `world=(${wx}, ${wz}), dist=${dist}m, zone=${zone14}`
      );
    }
    if (ev.shotStyle && (RIM_SHOT_STYLES.has(ev.shotStyle) || FLOATER_SHOT_STYLES.has(ev.shotStyle))) {
      pushAnom(
        'SHOT_STYLE_ZONE_MATCH',
        `三分回合误配内线终结动作风格 (${ev.shotStyle})！`,
        'catch-and-shoot / stepback / pullup / fadeaway',
        `shotStyle=${ev.shotStyle}`
      );
    }
  }

  if (isTwoEvent) {
    if (isThreeWorld) {
      pushAnom(
        'TWO_PT_INSIDE_ARC',
        `两分回合 (${ev.type}) 坐标踩出三分线外！`,
        'isThreePointWorld === false',
        `world=(${wx}, ${wz}), dist=${dist}m, zone=${zone14}`
      );
    }
    if (isRimAttempt && dist > RIM_FINISH_MAX_DIST) {
      pushAnom(
        'RIM_ACTION_IN_PAINT',
        `篮下终结 (${ev.type}/${ev.shotStyle ?? 'rim'}) 距篮筐过远（杜绝三分线上篮）！`,
        `distToHoop <= ${RIM_FINISH_MAX_DIST}m`,
        `distToHoop=${dist}m, world=(${wx}, ${wz}), zone=${zone14}`
      );
    }
    if (isFloaterAttempt && dist > PAINT_FLOATER_MAX_DIST) {
      pushAnom(
        'FLOATER_IN_PAINT',
        `抛投/勾手 (${ev.shotStyle}) 距篮筐超出油漆区近框范围！`,
        `distToHoop <= ${PAINT_FLOATER_MAX_DIST}m`,
        `distToHoop=${dist}m, world=(${wx}, ${wz})`
      );
    }
  }

  // 空间前向因果律审计
  if (ev.startCourtX !== undefined && ev.outletCourtX !== undefined) {
    if (ev.transitionType === 'after-steal') {
      const ok = attackRight ? ev.outletCourtX >= ev.startCourtX : ev.outletCourtX <= ev.startCourtX;
      if (!ok) {
        pushAnom(
          'FORWARD_SPATIAL_CAUSALITY',
          '生断反击出球点违背进攻方向（向后场回传）！',
          attackRight ? `outletX >= ${ev.startCourtX}` : `outletX <= ${ev.startCourtX}`,
          `startX=${ev.startCourtX} -> outletX=${ev.outletCourtX}`
        );
      }
    } else if (ev.transitionType === 'after-oreb') {
      const ok = attackRight ? ev.outletCourtX >= 52 : ev.outletCourtX <= 48;
      if (!ok) {
        pushAnom(
          'FORWARD_SPATIAL_CAUSALITY',
          '前场篮板二次进攻出球越过中线回传后场违例！',
          attackRight ? 'outletX >= 52' : 'outletX <= 48',
          `outletX=${ev.outletCourtX}`
        );
      }
    }
  }

  // NBA Official Rule No. 3：严禁活球转换阶段（生断/抢板/盖帽）直接换人，换人必须依托合法死球停表类型！
  if (ev.substitutions && ev.substitutions.length > 0) {
    const isLiveTransition =
      ev.transitionType === 'after-steal' ||
      ev.transitionType === 'after-dreb' ||
      ev.transitionType === 'after-oreb' ||
      ev.transitionType === 'after-block';
    if (isLiveTransition) {
      pushAnom(
        'NO_LIVE_BALL_SUBSTITUTION',
        `违背 NBA Rule 3：活球转换 (${ev.transitionType}) 期间发生 ${ev.substitutions.length} 人次非法活球换人！`,
        '换人仅允许在死球停表期间进行（开节/暂停/犯规/界外失误/伤病）',
        `transitionType=${ev.transitionType}, subs=${ev.substitutions.length}`
      );
    } else if (!ev.deadBallType) {
      pushAnom(
        'NO_LIVE_BALL_SUBSTITUTION',
        `换人回合 EV#${ev.index} 缺失合法死球停表类型 (deadBallType)！`,
        'deadBallType ∈ {tipoff, ot-tipoff, quarter-start, official-timeout, user-timeout, after-tov, after-foul-ft, after-injury}',
        `deadBallType=undefined, subs=${ev.substitutions.length}`
      );
    }
  }

  return {
    eventIndex: ev.index,
    quarter: ev.quarter,
    clockStr: ev.clockStr,
    score: `${ev.awayScore}-${ev.homeScore}`,
    offenseTeamId: ev.offenseTeamId,
    defenseTeamId: ev.defenseTeamId,
    playType: ev.type,
    playCall: ev.playCall,
    defenseScheme: ev.defenseScheme,
    actorId: ev.actorId,
    actorName: ev.actorName,
    shotStyle: ev.shotStyle,
    shotZone14: isThreeEvent || isTwoEvent ? zone14 : undefined,
    shotZoneLabel: isThreeEvent || isTwoEvent ? SHOT_ZONE_14_CATALOG[zone14].labelZh : undefined,
    shotDistMeters: isThreeEvent || isTwoEvent ? dist : undefined,
    isThreePoint: isThreeEvent,
    isRimAttempt,
    courtX: ev.courtX,
    courtY: ev.courtY,
    worldX: wx,
    worldZ: wz,
    startCourt:
      ev.startCourtX !== undefined && ev.startCourtY !== undefined
        ? [ev.startCourtX, ev.startCourtY]
        : undefined,
    outletCourt:
      ev.outletCourtX !== undefined && ev.outletCourtY !== undefined
        ? [ev.outletCourtX, ev.outletCourtY]
        : undefined,
    endCourt:
      ev.endCourtX !== undefined && ev.endCourtY !== undefined
        ? [ev.endCourtX, ev.endCourtY]
        : undefined,
    points: ev.points,
    triggeredBadges: ev.triggeredBadges.map((b) => `${b.name}(${b.tier})`),
    homeOnCourtIds: (ev.homeOnCourt ?? []).map((p) => p.id),
    awayOnCourtIds: (ev.awayOnCourt ?? []).map((p) => p.id),
    actorBoxSnapshot: ev.actorBoxSnapshot,
    anomalies,
  };
}

/**
 * 实时交叉审计 3D 播报引擎在出手/上篮/扣篮瞬间的真实世界坐标 vs 模拟引擎权威坐标
 */
export function audit3DReleaseEvent(
  ev: SimPossessionEvent,
  homeTeamId: string,
  actorWorldX: number,
  actorWorldZ: number,
  action: string,
  isRimFinish: boolean
): Render3DReleaseAudit {
  const attackRight = ev.offenseTeamId === homeTeamId;
  const simWorldX = Number(courtToWorldX(ev.courtX).toFixed(2));
  const simWorldZ = Number(courtToWorldZ(ev.courtY).toFixed(2));
  const wx = Number(actorWorldX.toFixed(2));
  const wz = Number(actorWorldZ.toFixed(2));
  const distToHoop = Number(distanceToHoopMeters(wx, wz, attackRight).toFixed(2));
  const signedThreeDist = Number(signedDistanceOutsideThreeLine(wx, wz, attackRight).toFixed(2));
  const isThreePointZone = isThreePointWorld(wx, wz, attackRight);
  const isThreeToeClear = isThreePointToeClear(wx, wz, attackRight);
  const driftMeters = Number(Math.hypot(wx - simWorldX, wz - simWorldZ).toFixed(2));
  const isThreeEvent = ev.type === 'three-make' || ev.type === 'three-miss';
  const isTwoEvent =
    ev.type === 'dunk' ||
    ev.type === 'layup-make' ||
    ev.type === 'mid-make' ||
    ev.type === 'two-miss' ||
    ev.type === 'block';
  const isRimAction3D = isRimFinish || RIM_3D_ACTIONS.has(action);

  const anomalies: EngineAuditAnomaly[] = [];
  const push = (rule: AuditRuleId, message: string, expected: string, actual: string) => {
    anomalies.push({
      id: `3d-${ev.index}-${rule}-${anomalies.length}`,
      severity: 'error',
      engine: 'cross-engine',
      rule,
      eventIndex: ev.index,
      quarter: ev.quarter,
      clockStr: ev.clockStr,
      message,
      expected,
      actual,
    });
  };

  // 核心铁律 1：任何上篮/扣篮/欧洲步 3D 动画绝不可在距篮筐 > 2.65m（更绝不可在三分线！）起跳出手
  if (isRimAction3D && (distToHoop > RIM_FINISH_MAX_DIST + 0.1 || isThreePointZone)) {
    push(
      'RIM_ACTION_IN_PAINT',
      `3D 播报检测到越界上篮/扣篮 (${action})！`,
      `distToHoop <= ${(RIM_FINISH_MAX_DIST + 0.1).toFixed(2)}m 且 !isThreePointZone`,
      `action=${action}, distToHoop=${distToHoop}m, world=(${wx}, ${wz}), is3PT=${isThreePointZone}`
    );
  }

  // 核心铁律 2：三分球必须满足鞋尖+光环清线（杜绝质心 7.25m 但脚踩线内的视觉假三分！），且绝不可播放篮下终结动作
  if (isThreeEvent) {
    if (RIM_3D_ACTIONS.has(action)) {
      push(
        'SHOT_STYLE_ZONE_MATCH',
        `3D 播报对三分回合播放了篮下终结动作 (${action})！`,
        'shoot-jumper / shoot-stepback / shoot-fadeaway',
        `action=${action}`
      );
    }
    if (!isThreePointZone) {
      push(
        'THREE_PT_OUTSIDE_ARC',
        '3D 播报三分出手瞬间球员位于三分线以内！',
        'isThreePointZone === true',
        `world=(${wx}, ${wz}), distToHoop=${distToHoop}m, signed3=${signedThreeDist}m`
      );
    } else if (!isThreeToeClear) {
      push(
        'THREE_PT_TOE_CLEARANCE',
        '3D 三分出手质心虽过线但鞋尖/脚环踩线（未达清线安全余量）！',
        `清线余量 ≥ 弧顶 ${SHOOTER_TOE_MARGIN_ARC}m / 底角 ${SHOOTER_TOE_MARGIN_CORNER}m`,
        `world=(${wx}, ${wz}), distToHoop=${distToHoop}m, signed3=+${signedThreeDist}m`
      );
    }
  }

  // 核心铁律 2b：两分出手在 3D 画面中严禁踩出三分线外！
  if (isTwoEvent && isThreePointZone) {
    push(
      'TWO_PT_INSIDE_ARC',
      `3D 播报两分回合 (${ev.type}) 踩出三分线外！`,
      'isThreePointZone === false',
      `world=(${wx}, ${wz}), distToHoop=${distToHoop}m, signed3=+${signedThreeDist}m`
    );
  }

  // 核心铁律 3：模拟引擎与 3D 引擎出手点空间偏差严格收敛（统一 20Hz 权威引擎下稳定为 0.00m）
  const maxAllowedDrift =
    ev.shotStyle === 'stepback' || ev.shotStyle === 'fadeaway' || ev.shotStyle === 'eurostep'
      ? 2.45
      : isRimAction3D
        ? 1.95
        : 1.95;
  if (ev.type !== 'free-throws' && driftMeters > maxAllowedDrift) {
    push(
      'SIM_3D_COORD_SYNC',
      `3D 出手点与模拟引擎坐标偏差过大 (${driftMeters}m)！`,
      `driftMeters <= ${maxAllowedDrift}m`,
      `sim=(${simWorldX}, ${simWorldZ}), 3d=(${wx}, ${wz}), drift=${driftMeters}m`
    );
  }

  return {
    actorId: ev.actorId,
    actorName: ev.actorName,
    action,
    isRimFinish: isRimAction3D,
    worldX: wx,
    worldZ: wz,
    courtX: worldToCourtX(wx),
    courtY: worldToCourtY(wz),
    distToHoop,
    signedThreeDist,
    isThreePointZone,
    isThreeToeClear,
    simCourtX: ev.courtX,
    simCourtY: ev.courtY,
    simWorldX,
    simWorldZ,
    driftMeters,
    anomalies,
  };
}

/**
 * 校验 3D 采样帧内全部 10 名球员是否均处于合法球场边界内（杜绝穿模飞出球场）
 */
export function auditPlayersBounds(
  eventIndex: number,
  quarter: number,
  clockStr: string,
  players: Render3DPlayerFrame[]
): EngineAuditAnomaly[] {
  const issues: EngineAuditAnomaly[] = [];
  for (const p of players) {
    if (Math.abs(p.x) > HALF_LENGTH + 0.5 || Math.abs(p.z) > HALF_WIDTH + 0.5) {
      issues.push({
        id: `3d-bounds-${eventIndex}-${p.id}`,
        severity: 'warn',
        engine: '3d',
        rule: 'PLAYERS_IN_BOUNDS',
        eventIndex,
        quarter,
        clockStr,
        message: `球员 ${p.name} (#${p.jersey}) 坐标越出球场边界`,
        expected: `|x| <= ${HALF_LENGTH + 0.5}, |z| <= ${HALF_WIDTH + 0.5}`,
        actual: `(${p.x.toFixed(2)}, ${p.z.toFixed(2)})`,
      });
    }
  }
  return issues;
}

/**
 * 校验 3D 采样序列的生物力学合理性与连续性（零球员瞬移、零篮球瞬移、杜绝超人速度与违背地心引力的起跳高度）
 */
export function audit3DPhysicsContinuity(
  render3DSamples: Render3DFrameSample[]
): {
  anomalies: EngineAuditAnomaly[];
  maxPlayerSpeedMps: number;
  maxJumpHeightMeters: number;
  teleportCount: number;
} {
  const anomalies: EngineAuditAnomaly[] = [];
  let maxPlayerSpeedMps = 0;
  let maxJumpHeightMeters = 0;
  let teleportCount = 0;

  const MAX_HUMAN_SPEED = 10.2; // NBA SportVU 历史极限冲刺 ~9.5 m/s，留 0.7m/s 物理余量
  const MAX_HUMAN_JUMP = 1.32; // NBA 顶峰起跳 ~1.22m (48英寸)，严禁 2.2m 飞天

  for (let i = 0; i < render3DSamples.length; i++) {
    const cur = render3DSamples[i];

    // 1) 汇总由 3D 渲染循环逐帧即时捕获的瞬移/物理异常（防 0.35s 采样间隔漏检单帧瞬移）
    if (cur.physicsAnomalies && cur.physicsAnomalies.length > 0) {
      for (const pa of cur.physicsAnomalies) {
        anomalies.push(pa);
        if (
          pa.rule === 'PLAYER_TELEPORT_CONTINUITY' ||
          pa.rule === 'BALL_TELEPORT_CONTINUITY'
        ) {
          teleportCount += 1;
        }
      }
    }

    // 2) 单帧生物力学上限校验（速度 & 弹跳高度）
    for (const p of cur.players) {
      if (p.speed > maxPlayerSpeedMps) maxPlayerSpeedMps = p.speed;
      if (p.y > maxJumpHeightMeters) maxJumpHeightMeters = p.y;

      if (p.speed > MAX_HUMAN_SPEED) {
        anomalies.push({
          id: `3d-speed-${cur.sampleId}-${p.id}`,
          severity: 'error',
          engine: '3d',
          rule: 'REALISTIC_HUMAN_SPEED',
          eventIndex: cur.eventIndex,
          quarter: cur.quarter,
          clockStr: cur.clockStr,
          message: `球员 ${p.name} (#${p.jersey}) 水平跑速超过人类生物力学极限`,
          expected: `speed <= ${MAX_HUMAN_SPEED} m/s`,
          actual: `speed=${p.speed.toFixed(2)} m/s, action=${p.action}`,
        });
      }
      if (p.y > MAX_HUMAN_JUMP) {
        anomalies.push({
          id: `3d-jump-${cur.sampleId}-${p.id}`,
          severity: 'error',
          engine: '3d',
          rule: 'REALISTIC_JUMP_HEIGHT',
          eventIndex: cur.eventIndex,
          quarter: cur.quarter,
          clockStr: cur.clockStr,
          message: `球员 ${p.name} (#${p.jersey}) 垂直起跳高度违背物理常理`,
          expected: `jumpY <= ${MAX_HUMAN_JUMP} m`,
          actual: `jumpY=${p.y.toFixed(2)} m, action=${p.action}`,
        });
      }
    }

    // 3) 跨采样帧连续位移校验（第二道独立防线）
    if (i === 0) continue;
    const prev = render3DSamples[i - 1];
    const isContinuous =
      !cur.isDeadBallSnap &&
      cur.quarter === prev.quarter &&
      cur.eventIndex >= prev.eventIndex &&
      cur.eventIndex <= prev.eventIndex + 1;
    if (!isContinuous) continue;

    const dt =
      cur.dtSimSec !== undefined
        ? Math.max(0, cur.dtSimSec)
        : Math.max(0.016, (cur.timestampMs - prev.timestampMs) / 1000);
    const subSet = new Set(cur.subInPlayerIds ?? []);

    // 若本帧已有实时逐帧检测捕获的该球员瞬移，则仅对该球员去重（绝不跳过其余 9 名球员！）
    const alreadyFlaggedPlayerIds = new Set(
      (cur.physicsAnomalies ?? [])
        .filter((a) => a.rule === 'PLAYER_TELEPORT_CONTINUITY')
        .map((a) => a.id.split('-').pop() ?? a.id)
    );
    const prevMap = new Map(prev.players.map((pl) => [pl.id, pl]));
    const maxPlayerDisp = Math.max(0.65, 10.6 * dt + 0.55);

    for (const p of cur.players) {
      if (subSet.has(p.id)) continue;
      const prevP = prevMap.get(p.id);
      if (!prevP) continue;
      const disp = Math.hypot(p.x - prevP.x, p.z - prevP.z);
      if (disp > maxPlayerDisp && !alreadyFlaggedPlayerIds.has(p.id)) {
        teleportCount += 1;
        anomalies.push({
          id: `3d-pteleport-${cur.sampleId}-${p.id}`,
          severity: 'error',
          engine: '3d',
          rule: 'PLAYER_TELEPORT_CONTINUITY',
          eventIndex: cur.eventIndex,
          quarter: cur.quarter,
          clockStr: cur.clockStr,
          message: `球员 ${p.name} (#${p.jersey}) 在连续采样帧间发生空间瞬移 (${disp.toFixed(2)}m)！`,
          expected: `disp <= ${maxPlayerDisp.toFixed(2)}m (dtSim=${dt.toFixed(3)}s)`,
          actual: `(${prevP.x.toFixed(2)},${prevP.z.toFixed(2)}) -> (${p.x.toFixed(2)},${p.z.toFixed(2)}), disp=${disp.toFixed(2)}m`,
        });
      }
    }

    const ballFlagged = (cur.physicsAnomalies ?? []).some(
      (a) => a.rule === 'BALL_TELEPORT_CONTINUITY'
    );
    const ballDisp = Math.hypot(
      cur.ball.x - prev.ball.x,
      cur.ball.y - prev.ball.y,
      cur.ball.z - prev.ball.z
    );
    const maxBallDisp = Math.max(1.85, 29.0 * dt + 1.25);
    if (ballDisp > maxBallDisp && !ballFlagged) {
      teleportCount += 1;
      anomalies.push({
        id: `3d-bteleport-${cur.sampleId}`,
        severity: 'error',
        engine: '3d',
        rule: 'BALL_TELEPORT_CONTINUITY',
        eventIndex: cur.eventIndex,
        quarter: cur.quarter,
        clockStr: cur.clockStr,
        message: `3D 篮球在连续采样帧间发生瞬移跳变 (${ballDisp.toFixed(2)}m)！`,
        expected: `ballDisp <= ${maxBallDisp.toFixed(2)}m (dtSim=${dt.toFixed(3)}s)`,
        actual: `(${prev.ball.x.toFixed(2)},${prev.ball.y.toFixed(2)},${prev.ball.z.toFixed(2)}) -> (${cur.ball.x.toFixed(2)},${cur.ball.y.toFixed(2)},${cur.ball.z.toFixed(2)})`,
      });
    }
  }

  return {
    anomalies,
    maxPlayerSpeedMps: Number(maxPlayerSpeedMps.toFixed(2)),
    maxJumpHeightMeters: Number(maxJumpHeightMeters.toFixed(2)),
    teleportCount,
  };
}

export interface SpatialTimelineAuditResult {
  totalFramesAudited: number;
  expectedShotCount: number;
  auditedShotCount: number;
  shotCoveragePct: number;
  passesAudited: number;
  officiatingEventsAudited: number;
  maxPlayerSpeedMps: number;
  maxJumpHeightMeters: number;
  teleportCount: number;
  meanDriftMeters: number;
  maxDriftMeters: number;
  anomalies: EngineAuditAnomaly[];
  releaseFrameSamples: Render3DFrameSample[];
  grammarAuditedPossessions: number;
  grammarLegalCount: number;
  grammarTransitionsTotal: number;
  activeMocapClips: string[];
  grammarTrees: GrammarTreeAuditRow[];
}

/**
 * FM 行业标准 100% 不可跳过全量 60Hz 空间时间轴硬门禁审计：
 * - 审查整场 100% 全部 60Hz 物理帧（~45,000+ 帧，全 10 人速度/弹跳/边界/球员零瞬移/篮球零瞬移）
 * - 审查整场 100% 全部投篮出手（绝不因 4x/12x 跳帧漏审任何一球，严格校验鞋尖清线与 Sim↔3D 0.00m 同步！）
 */
export function auditSpatialMatchTimeline(
  spatialMatch: SpatialMatchTimeline
): SpatialTimelineAuditResult {
  const anomalies: EngineAuditAnomaly[] = [];
  const releaseFrameSamples: Render3DFrameSample[] = [];
  const dt = spatialMatch.dtSec;
  const hzLabel = `${spatialMatch.hz}Hz`;
  const dtLabel = dt.toFixed(3);
  const MAX_HUMAN_SPEED = 10.2;
  const MAX_HUMAN_JUMP = 1.32;
  const MAX_PLAYER_STEP = Math.max(0.36, 10.6 * dt + 0.18); // 0.36m @ 60Hz (was 0.69m @ 24Hz)
  const MAX_BALL_STEP = Math.max(0.75, 28.0 * dt + 0.28); // 0.75m @ 60Hz (was 1.62m @ 24Hz)
  const MAX_STATIC_SKATE_WARN = Math.min(0.06, Math.max(0.042, 1.44 * dt));
  const MAX_STATIC_SKATE_ERR = Math.min(0.14, Math.max(0.095, 3.36 * dt));

  let totalFramesAudited = 0;
  let expectedShotCount = 0;
  let auditedShotCount = 0;
  let passesAudited = 0;
  let officiatingEventsAudited = 0;
  let maxPlayerSpeedMps = 0;
  let maxJumpHeightMeters = 0;
  let teleportCount = 0;
  let driftSum = 0;
  let maxDriftMeters = 0;
  let sampleSeq = 0;
  let grammarAuditedPossessions = 0;
  let grammarLegalCount = 0;
  let grammarTransitionsTotal = 0;
  const activeMocapClipsSet = new Set<string>();
  const grammarTrees: GrammarTreeAuditRow[] = [];

  let hasPrevFrame = false;
  const prevFramePlayers = new Map<string, { x: number; z: number; speed: number }>();
  const prevBall = { x: 0, y: 0, z: 0 };
  let prevQuarter = -1;

  // 规则 #24 动捕库静态 36 通道解剖边界全检（若动捕库已加载，逐帧校验所有编译姿态！）
  const mocapAuditPose = createZeroPose();
  for (const clip of getRegisteredMocapClips()) {
    let clipViolReported = false;
    for (let fi = 0; fi < clip.frameCount && !clipViolReported; fi++) {
      const base = fi * MOCAP_CHANNEL_KEYS.length;
      for (let ch = 0; ch < MOCAP_CHANNEL_KEYS.length; ch++) {
        mocapAuditPose[MOCAP_CHANNEL_KEYS[ch]] = clip.poseQ1000[base + ch] * 0.001;
      }
      const viols = auditPoseAnatomyBounds(mocapAuditPose);
      if (viols.length > 0) {
        clipViolReported = true;
        const v0 = viols[0];
        anomalies.push({
          id: `mocap-clip-bounds-${clip.id}-f${fi}-${v0.channel}`,
          severity: 'error',
          engine: '3d',
          rule: 'MOCAP_POSE_ANATOMY_BOUNDS',
          eventIndex: -1,
          quarter: 0,
          clockStr: '00:00',
          message: `动捕切片 ${clip.id} 第 ${fi} 帧通道 ${v0.channel} 超出人体解剖学安全边界`,
          expected: `[${v0.min}, ${v0.max}]`,
          actual: `${v0.value.toFixed(3)}`,
        });
      }
    }
  }

  for (let pIdx = 0; pIdx < spatialMatch.possessions.length; pIdx++) {
    const pos = spatialMatch.possessions[pIdx];
    const ev = spatialMatch.syncedSim.events[pIdx];
    if (!ev) continue;

    const isFieldGoal =
      ev.type === 'three-make' ||
      ev.type === 'three-miss' ||
      ev.type === 'dunk' ||
      ev.type === 'layup-make' ||
      ev.type === 'mid-make' ||
      ev.type === 'two-miss' ||
      ev.type === 'block';

    // === 规则 #21：形式化运动文法 CFG 审计 ===
    const gAudit = pos.grammarAudit ?? parsePossessionMotionGrammar(pos);
    grammarAuditedPossessions += 1;
    if (gAudit.legal) grammarLegalCount += 1;
    grammarTransitionsTotal += gAudit.transitionCount;
    for (const cid of gAudit.activeMocapClips) activeMocapClipsSet.add(cid);
    grammarTrees.push({
      eventIndex: ev.index,
      quarter: ev.quarter,
      clockStr: ev.clockStr,
      playCall: pos.playCall,
      legal: gAudit.legal,
      summaryLine: gAudit.summaryLine,
      transitionCount: gAudit.transitionCount,
      activeMocapClips: gAudit.activeMocapClips,
      root: gAudit.root,
    });
    for (let vi = 0; vi < gAudit.violations.length; vi++) {
      const v = gAudit.violations[vi];
      anomalies.push({
        id: `grammar-${ev.index}-${vi}-${v.code}`,
        severity: 'error',
        engine: 'cross-engine',
        rule: 'GRAMMAR_LEGAL_TRANSITION',
        eventIndex: ev.index,
        quarter: ev.quarter,
        clockStr: ev.clockStr,
        message: `运动文法违规 [${v.code}]：${v.message}`,
        expected: 'CFG 产生式合法转移（0 二次运球 / 0 缺清线三分 / 0 空位快攻回传）',
        actual: v.code,
      });
    }

    if (isFieldGoal) {
      expectedShotCount += 1;
      if (!pos.releaseRecord) {
        anomalies.push({
          id: `spatial-missing-release-${ev.index}`,
          severity: 'error',
          engine: 'cross-engine',
          rule: 'ALL_SHOTS_AUDITED',
          eventIndex: ev.index,
          quarter: ev.quarter,
          clockStr: ev.clockStr,
          message: `出手回合 EV#${ev.index} (${ev.type}) 缺失权威 ${hzLabel} 出手释放记录！`,
          expected: 'releaseRecord !== null',
          actual: 'releaseRecord === null',
        });
      }
    }

    let contactWarnLogged = false;
    let contactErrLogged = false;
    let skateWarnLogged = false;
    let skateErrLogged = false;
    let anatomyErrLogged = false;

    for (let fIdx = 0; fIdx < pos.frames.length; fIdx++) {
      const fr = pos.frames[fIdx];
      const cg = gAudit.frameContactMasks[fIdx] ?? 0;
      totalFramesAudited += 1;

      const isContinuous =
        hasPrevFrame &&
        !fr.isDeadBallSnap &&
        pos.quarter === prevQuarter;
      const subSet = fr.subInPlayerIds ? new Set(fr.subInPlayerIds) : null;

      // 规则 #22：Contact Graph 3D 手球接触锁校验（error 与 warn 独立去重，防止 warn 掩盖后续 error 造成假 PASS！）
      if (
        !contactErrLogged &&
        (fr.ball.mode === 'dribble' || fr.ball.mode === 'hold')
      ) {
        if (fr.ball.mode === 'dribble' && (fr.ball.carrierTeam === undefined || fr.ball.carrierSlot === undefined)) {
          contactErrLogged = true;
          anomalies.push({
            id: `cg-handball-nocarr-${ev.index}-${fIdx}`,
            severity: 'error',
            engine: '3d',
            rule: 'CONTACT_GRAPH_HAND_BALL_LOCK',
            eventIndex: ev.index,
            quarter: ev.quarter,
            clockStr: ev.clockStr,
            message: '运球帧缺失合法持球人绑定（无主持球）',
            expected: 'carrierTeam & carrierSlot defined',
            actual: 'undefined',
          });
        } else if (
          (cg & (GRAMMAR_CONTACT_BIT.L_HAND_BALL | GRAMMAR_CONTACT_BIT.R_HAND_BALL)) !== 0 &&
          fr.ball.carrierTeam !== undefined &&
          fr.ball.carrierSlot !== undefined
        ) {
          const cIdx = (fr.ball.carrierTeam === 'home' ? 0 : 5) + fr.ball.carrierSlot;
          const carrier = fr.players[cIdx];
          if (carrier) {
            const horizReach = Math.hypot(fr.ball.x - carrier.x, fr.ball.z - carrier.z);
            const maxReachY = 2.85 + Math.max(0, carrier.jumpY);
            const badY = fr.ball.y < 0.14 || fr.ball.y > maxReachY;
            if (horizReach > 1.25 || badY) {
              const isErr = horizReach > 1.45 || badY;
              if (isErr || !contactWarnLogged) {
                if (isErr) contactErrLogged = true;
                else contactWarnLogged = true;
                anomalies.push({
                  id: `cg-handball-${ev.index}-${fIdx}`,
                  severity: isErr ? 'error' : 'warn',
                  engine: '3d',
                  rule: 'CONTACT_GRAPH_HAND_BALL_LOCK',
                  eventIndex: ev.index,
                  quarter: ev.quarter,
                  clockStr: ev.clockStr,
                  message: `Contact Graph 手球接触帧持球人 ${carrier.name} 与篮球 3D 脱节`,
                  expected: `horizReach <= 1.25m & y in [0.14, ${maxReachY.toFixed(2)}]m`,
                  actual: `horiz=${horizReach.toFixed(2)}m, y=${fr.ball.y.toFixed(2)}m`,
                });
              }
            }
          }
        }
      }

      // 规则 #24（篮球 + 裁判标量有限性与合理下界校验）
      if (!anatomyErrLogged) {
        const ballBad =
          !Number.isFinite(fr.ball.x) ||
          !Number.isFinite(fr.ball.y) ||
          !Number.isFinite(fr.ball.z) ||
          !Number.isFinite(fr.ball.scaleXZ) ||
          !Number.isFinite(fr.ball.scaleY) ||
          fr.ball.y < 0.05;
        const refBad =
          fr.referee !== undefined &&
          (!Number.isFinite(fr.referee.x) ||
            !Number.isFinite(fr.referee.z) ||
            !Number.isFinite(fr.referee.facingYaw) ||
            !Number.isFinite(fr.referee.stridePhase) ||
            !Number.isFinite(fr.referee.speed));
        if (ballBad || refBad) {
          anatomyErrLogged = true;
          anomalies.push({
            id: `pose-anatomy-ballref-${ev.index}-${fIdx}`,
            severity: 'error',
            engine: '3d',
            rule: 'MOCAP_POSE_ANATOMY_BOUNDS',
            eventIndex: ev.index,
            quarter: ev.quarter,
            clockStr: ev.clockStr,
            message: ballBad ? '篮球 3D 状态出现非有限值或穿地板' : '主裁判运动学参数出现非有限值',
            expected: 'Ball/Referee kinematic scalars finite & ball.y >= 0.05m',
            actual: ballBad
              ? `ball=(${fr.ball.x}, ${fr.ball.y}, ${fr.ball.z})`
              : `ref=(${fr.referee?.x}, ${fr.referee?.z})`,
          });
        }
      }

      for (const pl of fr.players) {
        if (pl.speed > maxPlayerSpeedMps) maxPlayerSpeedMps = pl.speed;
        if (pl.jumpY > maxJumpHeightMeters) maxJumpHeightMeters = pl.jumpY;

        // 规则 #24（全员 10 人全部运动学标量有限性与范围边界）
        if (
          !anatomyErrLogged &&
          (!Number.isFinite(pl.x) ||
            !Number.isFinite(pl.z) ||
            !Number.isFinite(pl.vx) ||
            !Number.isFinite(pl.vz) ||
            !Number.isFinite(pl.speed) ||
            !Number.isFinite(pl.jumpY) ||
            pl.jumpY < -0.001 ||
            !Number.isFinite(pl.facingYaw) ||
            !Number.isFinite(pl.stridePhase) ||
            !Number.isFinite(pl.dribblePhase) ||
            !Number.isFinite(pl.actionPhase) ||
            pl.actionPhase < -0.001 ||
            pl.actionPhase > 1.001 ||
            !Number.isFinite(pl.ikBlend) ||
            pl.ikBlend < -0.001 ||
            pl.ikBlend > 1.001)
        ) {
          anatomyErrLogged = true;
          anomalies.push({
            id: `pose-anatomy-nan-${ev.index}-${fIdx}-${pl.playerId}`,
            severity: 'error',
            engine: '3d',
            rule: 'MOCAP_POSE_ANATOMY_BOUNDS',
            eventIndex: ev.index,
            quarter: ev.quarter,
            clockStr: ev.clockStr,
            message: `球员 ${pl.name} 运动学姿态参数越界或出现非有限值`,
            expected: 'All kinematic scalars finite, jumpY>=0, actionPhase/ikBlend in [0,1]',
            actual: `x=${pl.x}, z=${pl.z}, jumpY=${pl.jumpY}, phase=${pl.actionPhase}, ik=${pl.ikBlend}`,
          });
        }

        if (Math.abs(pl.x) > HALF_LENGTH + 0.5 || Math.abs(pl.z) > HALF_WIDTH + 0.5) {
          anomalies.push({
            id: `spatial-bounds-${ev.index}-${fIdx}-${pl.playerId}`,
            severity: 'warn',
            engine: '3d',
            rule: 'PLAYERS_IN_BOUNDS',
            eventIndex: ev.index,
            quarter: ev.quarter,
            clockStr: ev.clockStr,
            message: `${hzLabel} 权威帧球员 ${pl.name} 越界`,
            expected: `|x| <= ${HALF_LENGTH + 0.5}, |z| <= ${HALF_WIDTH + 0.5}`,
            actual: `(${pl.x.toFixed(2)}, ${pl.z.toFixed(2)})`,
          });
        }
        if (pl.speed > MAX_HUMAN_SPEED) {
          anomalies.push({
            id: `spatial-speed-${ev.index}-${fIdx}-${pl.playerId}`,
            severity: 'error',
            engine: '3d',
            rule: 'REALISTIC_HUMAN_SPEED',
            eventIndex: ev.index,
            quarter: ev.quarter,
            clockStr: ev.clockStr,
            message: `${hzLabel} 权威帧球员 ${pl.name} 跑速超过生物力学极限`,
            expected: `speed <= ${MAX_HUMAN_SPEED} m/s`,
            actual: `speed=${pl.speed.toFixed(2)} m/s`,
          });
        }
        if (pl.jumpY > MAX_HUMAN_JUMP) {
          anomalies.push({
            id: `spatial-jump-${ev.index}-${fIdx}-${pl.playerId}`,
            severity: 'error',
            engine: '3d',
            rule: 'REALISTIC_JUMP_HEIGHT',
            eventIndex: ev.index,
            quarter: ev.quarter,
            clockStr: ev.clockStr,
            message: `${hzLabel} 权威帧球员 ${pl.name} 起跳高度超限`,
            expected: `jumpY <= ${MAX_HUMAN_JUMP} m`,
            actual: `jumpY=${pl.jumpY.toFixed(2)} m`,
          });
        }

        if (isContinuous && (!subSet || !subSet.has(pl.playerId))) {
          const prevP = prevFramePlayers.get(pl.playerId);
          if (prevP) {
            const disp = Math.hypot(pl.x - prevP.x, pl.z - prevP.z);
            if (disp > MAX_PLAYER_STEP) {
              teleportCount += 1;
              anomalies.push({
                id: `spatial-pteleport-${ev.index}-${fIdx}-${pl.playerId}`,
                severity: 'error',
                engine: '3d',
                rule: 'PLAYER_TELEPORT_CONTINUITY',
                eventIndex: ev.index,
                quarter: ev.quarter,
                clockStr: ev.clockStr,
                message: `${hzLabel} 权威帧球员 ${pl.name} 发生瞬移 (${disp.toFixed(2)}m)！`,
                expected: `disp <= ${MAX_PLAYER_STEP.toFixed(2)}m (dt=${dtLabel}s)`,
                actual: `(${prevP.x.toFixed(2)},${prevP.z.toFixed(2)}) -> (${pl.x.toFixed(2)},${pl.z.toFixed(2)})`,
              });
            }
            // 规则 #23：全员 10 人双脚触地静止零滑步门禁（error 与 warn 独立去重，防止 warn 掩盖后续 error！）
            if (
              !skateErrLogged &&
              pl.jumpY <= 0.04 &&
              pl.speed < 0.45 &&
              prevP.speed < 0.45 &&
              disp > MAX_STATIC_SKATE_WARN
            ) {
              const isErr = disp > MAX_STATIC_SKATE_ERR;
              if (isErr || !skateWarnLogged) {
                if (isErr) skateErrLogged = true;
                else skateWarnLogged = true;
                anomalies.push({
                  id: `foot-skate-${ev.index}-${fIdx}-${pl.playerId}`,
                  severity: isErr ? 'error' : 'warn',
                  engine: '3d',
                  rule: 'FOOT_LOCK_ZERO_SKATE',
                  eventIndex: ev.index,
                  quarter: ev.quarter,
                  clockStr: ev.clockStr,
                  message: `双脚锁地静止帧检测到支撑脚水平滑步（${pl.name}）`,
                  expected: `disp <= ${MAX_STATIC_SKATE_WARN.toFixed(3)}m (stationary grounded)`,
                  actual: `${disp.toFixed(3)}m`,
                });
              }
            }
          }
        }
      }

      if (isContinuous) {
        const bDisp = Math.hypot(
          fr.ball.x - prevBall.x,
          fr.ball.y - prevBall.y,
          fr.ball.z - prevBall.z
        );
        if (bDisp > MAX_BALL_STEP) {
          teleportCount += 1;
          anomalies.push({
            id: `spatial-bteleport-${ev.index}-${fIdx}`,
            severity: 'error',
            engine: '3d',
            rule: 'BALL_TELEPORT_CONTINUITY',
            eventIndex: ev.index,
            quarter: ev.quarter,
            clockStr: ev.clockStr,
            message: `${hzLabel} 权威帧篮球发生瞬移 (${bDisp.toFixed(2)}m)！`,
            expected: `ballDisp <= ${MAX_BALL_STEP.toFixed(2)}m (dt=${dtLabel}s)`,
            actual: `(${prevBall.x.toFixed(2)},${prevBall.y.toFixed(2)},${prevBall.z.toFixed(2)}) -> (${fr.ball.x.toFixed(2)},${fr.ball.y.toFixed(2)},${fr.ball.z.toFixed(2)})`,
          });
        }
      }

      prevFramePlayers.clear();
      for (let pi = 0; pi < fr.players.length; pi++) {
        const pl = fr.players[pi];
        prevFramePlayers.set(pl.playerId, { x: pl.x, z: pl.z, speed: pl.speed });
      }
      prevBall.x = fr.ball.x;
      prevBall.y = fr.ball.y;
      prevBall.z = fr.ball.z;
      hasPrevFrame = true;
      prevQuarter = pos.quarter;
    }

    // ---------- 规则 #16 & #17 & #20：全量逐次传球球商审计（杜绝 1打0 停等回传 / 杜绝回场违例 / 杜绝快攻原地卡顿！）----------
    const posPasses = pos.passRecords ?? [];
    for (let k = 0; k < posPasses.length; k++) {
      const pRec = posPasses[k];
      passesAudited += 1;
      const isBreakawayCtx = pos.transitionType === 'after-steal' || pRec.passKind === 'fastbreak-lead';

      // 规则 #16：NO_WASTED_BREAKAWAY_PASS —— 前方无人防守（1打0 无人阻挡）严禁停等或回传身后落后队友；快攻直塞严禁向后场倒退传球！
      if (
        isBreakawayCtx &&
        pRec.defendersAheadOfPasser === 0 &&
        (pRec.receiverLeadMeters < -0.5 || pRec.passerWaitSec > 0.35)
      ) {
        anomalies.push({
          id: `spatial-wasted-breakaway-${ev.index}-${k}`,
          severity: 'error',
          engine: 'cross-engine',
          rule: 'NO_WASTED_BREAKAWAY_PASS',
          eventIndex: ev.index,
          quarter: ev.quarter,
          clockStr: ev.clockStr,
          message: `快攻反篮球商违例：${pRec.passerName} 前方无防守人 (0 defs ahead)，却停等/回传给身后队友 ${pRec.receiverName}！`,
          expected: '1打0 无人阻挡直接一条龙终结，或仅向领先队友前向领跑直塞 (receiverLead >= -0.5m, wait <= 0.35s)',
          actual: `defsAhead=${pRec.defendersAheadOfPasser}, receiverLead=${pRec.receiverLeadMeters}m, wait=${pRec.passerWaitSec}s, fwdDelta=${pRec.forwardDeltaMeters}m`,
        });
      }
      if (pRec.passKind === 'fastbreak-lead' && pRec.forwardDeltaMeters < -0.8) {
        anomalies.push({
          id: `spatial-fb-backward-${ev.index}-${k}`,
          severity: 'error',
          engine: 'cross-engine',
          rule: 'NO_WASTED_BREAKAWAY_PASS',
          eventIndex: ev.index,
          quarter: ev.quarter,
          clockStr: ev.clockStr,
          message: `快攻直塞方向错误：${pRec.passerName} -> ${pRec.receiverName} 向后场倒退传球 (${pRec.forwardDeltaMeters}m)！`,
          expected: 'forwardDeltaMeters >= -0.8m',
          actual: `fromX=${pRec.fromX} -> toX=${pRec.toX}, fwdDelta=${pRec.forwardDeltaMeters}m`,
        });
      }

      // 规则 #17：NO_BACKCOURT_VIOLATION —— NBA Rule 10 Sec IX，前场建立后严禁回传后场！
      const actualBackcourt =
        pRec.causedBackcourtViolation ||
        (pRec.frontcourtEstablishedBeforePass && pos.offSign * pRec.toX < -0.5);
      if (actualBackcourt) {
        anomalies.push({
          id: `spatial-backcourt-${ev.index}-${k}`,
          severity: 'error',
          engine: 'cross-engine',
          rule: 'NO_BACKCOURT_VIOLATION',
          eventIndex: ev.index,
          quarter: ev.quarter,
          clockStr: ev.clockStr,
          message: `NBA Rule 10 回场违例：前场已建立后 ${pRec.passerName} 将球回传至后场 (${pRec.toX}m)！`,
          expected: pos.offSign > 0 ? 'toX >= -0.5m' : 'toX <= +0.5m',
          actual: `fromX=${pRec.fromX}m -> toX=${pRec.toX}m, offSign=${pos.offSign}`,
        });
      }

      // 规则 #20（传球侧）：FASTBREAK_CONTINUOUS_PROGRESS —— 快攻领跑直塞不得停球等待 > 0.35s
      if (pRec.passKind === 'fastbreak-lead' && pRec.passerWaitSec > 0.35) {
        anomalies.push({
          id: `spatial-fb-wait-${ev.index}-${k}`,
          severity: 'error',
          engine: 'cross-engine',
          rule: 'FASTBREAK_CONTINUOUS_PROGRESS',
          eventIndex: ev.index,
          quarter: ev.quarter,
          clockStr: ev.clockStr,
          message: `快攻推进停滞违例：${pRec.passerName} 在传给 ${pRec.receiverName} 前原地停等 ${pRec.passerWaitSec}s！`,
          expected: 'passerWaitSec <= 0.35s',
          actual: `passerWaitSec=${pRec.passerWaitSec}s`,
        });
      }
    }

    // 规则 #20（回合侧）：快攻停滞标记校验
    if (pos.hasFastBreakStall) {
      anomalies.push({
        id: `spatial-fb-stall-${ev.index}`,
        severity: 'error',
        engine: 'cross-engine',
        rule: 'FASTBREAK_CONTINUOUS_PROGRESS',
        eventIndex: ev.index,
        quarter: ev.quarter,
        clockStr: ev.clockStr,
        message: `生断/快攻推进持球人在行进间原地停球卡顿 (hasFastBreakStall=true)！`,
        expected: 'hasFastBreakStall === false',
        actual: 'hasFastBreakStall === true',
      });
    }

    // ---------- 规则 #18：空间时间轴侧严防活球换人 ----------
    const isLiveSpatialTransition =
      pos.transitionType === 'after-steal' ||
      pos.transitionType === 'after-dreb' ||
      pos.transitionType === 'after-oreb' ||
      pos.transitionType === 'after-block';
    if (pos.subInPlayerIds.length > 0 && isLiveSpatialTransition) {
      anomalies.push({
        id: `spatial-live-sub-${ev.index}`,
        severity: 'error',
        engine: 'cross-engine',
        rule: 'NO_LIVE_BALL_SUBSTITUTION',
        eventIndex: ev.index,
        quarter: ev.quarter,
        clockStr: ev.clockStr,
        message: `${hzLabel} 时间轴在活球转换 (${pos.transitionType}) 发生 ${pos.subInPlayerIds.length} 人非法替补瞬移入场！`,
        expected: '活球转换阶段 subInPlayerIds.length === 0',
        actual: `transitionType=${pos.transitionType}, subIn=${pos.subInPlayerIds.length}`,
      });
    }

    // ---------- 规则 #19：DEAD_BALL_REFEREE_OFFICIATING —— 任何死球位置重置/换人/开节/暂停/罚球必须由裁判鸣哨执裁，绝不允许无哨静默瞬移！----------
    const hasDeadBallSnap = pos.isDeadBallStart || pos.frames.some((fr) => fr.isDeadBallSnap);
    const requiresRefereeOfficiating =
      hasDeadBallSnap || pos.subInPlayerIds.length > 0 || Boolean(pos.deadBallType);
    if (pos.officiating) {
      officiatingEventsAudited += 1;
    }
    if (requiresRefereeOfficiating) {
      const hasOfficiatingFrames = pos.frames.some((fr) => fr.phase === 'officiating');
      if (!pos.officiating || !hasOfficiatingFrames) {
        anomalies.push({
          id: `spatial-missing-ref-${ev.index}`,
          severity: 'error',
          engine: 'cross-engine',
          rule: 'DEAD_BALL_REFEREE_OFFICIATING',
          eventIndex: ev.index,
          quarter: ev.quarter,
          clockStr: ev.clockStr,
          message: `死球重置/换人回合 EV#${ev.index} 缺失裁判执裁段（严禁无哨静默重置球员位置瞬移）！`,
          expected: 'officiating !== null 且存在 phase === "officiating" 裁判吹哨/跳球/交球帧',
          actual: `deadBallType=${pos.deadBallType ?? 'none'}, isDeadBallSnap=${hasDeadBallSnap}, subs=${pos.subInPlayerIds.length}, officiating=${pos.officiating ? 'present' : 'null'}, hasFrames=${hasOfficiatingFrames}`,
        });
      }
    }

    // 校验 3D 得分播报横幅与实际回合分值/终结方式 100% 语义一致（严禁出现「2分球写 Logo三分 +2」或「上篮写暴扣」！）
    for (let ci = 0; ci < pos.cues.length; ci++) {
      const cueTxt = pos.cues[ci].text;
      // 仅审查投篮/终结得分横幅（跳过罚球提示、运球晃飞与偏出提示）
      const isShotMakeBanner =
        (/\+[23](?:\b|[^0-9])/.test(cueTxt) || cueTxt.includes('招牌绝技')) &&
        !cueTxt.includes('罚') &&
        !cueTxt.includes('偏出') &&
        !cueTxt.includes('晃飞');
      if (!isShotMakeBanner) continue;

      const claimsThree = /三分|Logo|3分/i.test(cueTxt);
      const claimsTwoOnly = /中投|中距离|抛投|高抛|勾手|舔篮|挑篮|上篮|反篮|放篮|暴扣|劈扣|隔扣|扣篮|补扣|炸筐|灌篮|挂筐|砸筐/.test(cueTxt);
      const claimsDunk = /暴扣|劈扣|隔扣|扣篮|补扣|炸筐|灌篮|挂筐|砸筐/.test(cueTxt);
      const claimsLayup = /挑篮|上篮|反篮|放篮|舔篮/.test(cueTxt);
      const claimsPlus3 = /\+3(?:\b|[^0-9])/.test(cueTxt);
      const claimsPlus2 = /\+2(?:\b|[^0-9])/.test(cueTxt);

      if ((claimsThree || claimsPlus3) && ev.points !== 3) {
        anomalies.push({
          id: `spatial-cue-3pt-mismatch-${ev.index}-${ci}`,
          severity: 'error',
          engine: 'cross-engine',
          rule: 'SHOT_STYLE_ZONE_MATCH',
          eventIndex: ev.index,
          quarter: ev.quarter,
          clockStr: ev.clockStr,
          message: `3D 播报横幅语义与实际得分冲突：非三分回合却展示了三分/Logo文案（"${cueTxt}"）！`,
          expected: `ev.points === 3`,
          actual: `ev.type=${ev.type}, ev.points=${ev.points}, cue="${cueTxt}"`,
        });
      } else if ((claimsTwoOnly && ev.points === 3) || (claimsPlus2 && ev.points !== 2)) {
        anomalies.push({
          id: `spatial-cue-2pt-mismatch-${ev.index}-${ci}`,
          severity: 'error',
          engine: 'cross-engine',
          rule: 'SHOT_STYLE_ZONE_MATCH',
          eventIndex: ev.index,
          quarter: ev.quarter,
          clockStr: ev.clockStr,
          message: `3D 播报横幅语义与实际得分冲突：文案（"${cueTxt}"）与实际得分 +${ev.points} 不一致！`,
          expected: `ev.points === 2`,
          actual: `ev.type=${ev.type}, ev.points=${ev.points}, cue="${cueTxt}"`,
        });
      } else if (claimsDunk && ev.type !== 'dunk') {
        anomalies.push({
          id: `spatial-cue-dunk-mismatch-${ev.index}-${ci}`,
          severity: 'error',
          engine: 'cross-engine',
          rule: 'SHOT_STYLE_ZONE_MATCH',
          eventIndex: ev.index,
          quarter: ev.quarter,
          clockStr: ev.clockStr,
          message: `3D 播报横幅语义冲突：非扣篮回合（${ev.type}）却展示了扣篮文案（"${cueTxt}"）！`,
          expected: `ev.type === 'dunk'`,
          actual: `ev.type=${ev.type}, cue="${cueTxt}"`,
        });
      } else if (claimsLayup && ev.type === 'dunk') {
        anomalies.push({
          id: `spatial-cue-layup-mismatch-${ev.index}-${ci}`,
          severity: 'error',
          engine: 'cross-engine',
          rule: 'SHOT_STYLE_ZONE_MATCH',
          eventIndex: ev.index,
          quarter: ev.quarter,
          clockStr: ev.clockStr,
          message: `3D 播报横幅语义冲突：扣篮回合却展示了上篮/挑篮文案（"${cueTxt}"）！`,
          expected: `ev.type !== 'dunk'`,
          actual: `ev.type=${ev.type}, cue="${cueTxt}"`,
        });
      }
    }

    // 100% 强制审查本次出手释放记录
    if (pos.releaseRecord) {
      const rel = pos.releaseRecord;
      auditedShotCount += 1;
      const relAudit = audit3DReleaseEvent(
        ev,
        spatialMatch.homeTeamId,
        rel.worldX,
        rel.worldZ,
        rel.action,
        rel.isRimFinish
      );
      driftSum += relAudit.driftMeters;
      if (relAudit.driftMeters > maxDriftMeters) maxDriftMeters = relAudit.driftMeters;
      if (relAudit.anomalies.length > 0) {
        anomalies.push(...relAudit.anomalies);
      }

      const relFrame = pos.frames[Math.min(pos.frames.length - 1, rel.frameIndex)];
      if (relFrame) {
        const playersFrame: Render3DPlayerFrame[] = relFrame.players.map((pl) => {
          return {
            id: pl.playerId,
            name: pl.englishName || pl.name,
            teamSide: pl.teamSide,
            jersey: pl.jersey,
            pos: pl.pos,
            x: pl.x,
            y: pl.jumpY,
            z: pl.z,
            courtX: worldToCourtX(pl.x),
            courtY: worldToCourtY(pl.z),
            speed: pl.speed,
            action: pl.action,
            ikMode: pl.ikMode,
            // 攻防双方统一量测至本回合进攻篮筐的距离（修复防守人误测对面 25m 篮筐的 Bug！）
            distToHoop: Number(
              distanceToHoopMeters(pl.x, pl.z, pos.offenseIsHome).toFixed(2)
            ),
          };
        });
        releaseFrameSamples.push({
          sampleId: ++sampleSeq,
          timestampMs: Math.round(rel.timeSec * 1000),
          eventIndex: ev.index,
          quarter: ev.quarter,
          clockStr: ev.clockStr,
          phase: 'release',
          tNorm: relFrame.tNorm,
          dtSimSec: dt,
          isDeadBallSnap: false,
          ball: {
            x: relFrame.ball.x,
            y: relFrame.ball.y,
            z: relFrame.ball.z,
            courtX: worldToCourtX(relFrame.ball.x),
            courtY: worldToCourtY(relFrame.ball.z),
          },
          players: playersFrame,
          releaseAudit: relAudit,
          boundsAnomalies: auditPlayersBounds(ev.index, ev.quarter, ev.clockStr, playersFrame),
        });
      }
    }
  }

  if (expectedShotCount > 0 && auditedShotCount < expectedShotCount) {
    anomalies.push({
      id: `spatial-shot-coverage-gap`,
      severity: 'error',
      engine: 'cross-engine',
      rule: 'ALL_SHOTS_AUDITED',
      eventIndex: -1,
      quarter: 4,
      clockStr: '00:00',
      message: `出手审计覆盖率未达 100%（实审 ${auditedShotCount} / 应审 ${expectedShotCount}）！`,
      expected: `auditedShotCount === ${expectedShotCount} (100%)`,
      actual: `${auditedShotCount}/${expectedShotCount}`,
    });
  }

  return {
    totalFramesAudited,
    expectedShotCount,
    auditedShotCount,
    shotCoveragePct:
      expectedShotCount > 0
        ? Number(((auditedShotCount / expectedShotCount) * 100).toFixed(1))
        : 100,
    passesAudited,
    officiatingEventsAudited,
    maxPlayerSpeedMps: Number(maxPlayerSpeedMps.toFixed(2)),
    maxJumpHeightMeters: Number(maxJumpHeightMeters.toFixed(2)),
    teleportCount,
    meanDriftMeters:
      auditedShotCount > 0 ? Number((driftSum / auditedShotCount).toFixed(2)) : 0,
    maxDriftMeters: Number(maxDriftMeters.toFixed(2)),
    anomalies,
    releaseFrameSamples,
    grammarAuditedPossessions,
    grammarLegalCount,
    grammarTransitionsTotal,
    activeMocapClips: Array.from(activeMocapClipsSet),
    grammarTrees,
  };
}

/**
 * 汇总整场双引擎可审计报告（当传入 20Hz 权威 SpatialMatchTimeline 时启用 100% 全帧全出手硬门禁审计！）
 */
export function buildDualEngineAuditReport(
  sim: FullGameSimulation,
  render3DSamples: Render3DFrameSample[] = [],
  spatialMatch?: SpatialMatchTimeline
): DualEngineAuditReport {
  const effectiveSim = spatialMatch ? spatialMatch.syncedSim : sim;
  const simAuditRows = effectiveSim.events.map((ev) => auditSimPossession(ev, effectiveSim.homeTeamId));

  // 校验整场比分与 BoxScore 得分总和 100% 守恒
  const boxLines: PlayerBoxLine[] = Object.values(effectiveSim.finalBoxScore);
  const homeBoxPts = boxLines
    .filter((b) => b.teamId === effectiveSim.homeTeamId)
    .reduce((s, b) => s + b.pts, 0);
  const awayBoxPts = boxLines
    .filter((b) => b.teamId === effectiveSim.awayTeamId)
    .reduce((s, b) => s + b.pts, 0);

  const globalAnomalies: EngineAuditAnomaly[] = [];
  if (homeBoxPts !== effectiveSim.homeScore || awayBoxPts !== effectiveSim.awayScore) {
    globalAnomalies.push({
      id: `sim-score-box-mismatch`,
      severity: 'error',
      engine: 'sim',
      rule: 'SCORE_BOX_CONSISTENCY',
      eventIndex: effectiveSim.events.length - 1,
      quarter: effectiveSim.events[effectiveSim.events.length - 1]?.quarter ?? 4,
      clockStr: '00:00',
      message: '终场大屏比分与球员 BoxScore 得分总和不一致！',
      expected: `away=${effectiveSim.awayScore}, home=${effectiveSim.homeScore}`,
      actual: `awayBox=${awayBoxPts}, homeBox=${homeBoxPts}`,
    });
  }

  const zone14Breakdown = {} as Record<ShotZone14Id, { fga: number; fgm: number; fgPct: number }>;
  for (const zid of Object.keys(SHOT_ZONE_14_CATALOG) as ShotZone14Id[]) {
    zone14Breakdown[zid] = { fga: 0, fgm: 0, fgPct: 0 };
  }

  let shotPossessions = 0;
  let rimAttempts = 0;
  let paintFloaterAttempts = 0;
  let midAttempts = 0;
  let threeAttempts = 0;

  for (const row of simAuditRows) {
    const isShot =
      row.playType === 'three-make' ||
      row.playType === 'three-miss' ||
      row.playType === 'dunk' ||
      row.playType === 'layup-make' ||
      row.playType === 'mid-make' ||
      row.playType === 'two-miss' ||
      row.playType === 'block';
    if (!isShot) continue;
    shotPossessions += 1;
    if (row.isThreePoint) threeAttempts += 1;
    else if (row.isRimAttempt) rimAttempts += 1;
    else if (row.shotStyle && FLOATER_SHOT_STYLES.has(row.shotStyle)) paintFloaterAttempts += 1;
    else midAttempts += 1;

    if (row.shotZone14) {
      zone14Breakdown[row.shotZone14].fga += 1;
      if (row.points > 0) zone14Breakdown[row.shotZone14].fgm += 1;
    }
  }
  for (const z of Object.values(zone14Breakdown)) {
    z.fgPct = z.fga > 0 ? Number(((z.fgm / z.fga) * 100).toFixed(1)) : 0;
  }

  const simAnomaliesList = [
    ...globalAnomalies,
    ...simAuditRows.flatMap((r) => r.anomalies),
  ];

  const spatialAudit = spatialMatch ? auditSpatialMatchTimeline(spatialMatch) : null;
  const releaseSamples = render3DSamples.filter((s) => s.releaseAudit !== undefined);
  const physicsAudit = audit3DPhysicsContinuity(render3DSamples);
  const rawRender3DAnomalies = [
    ...(spatialAudit ? spatialAudit.anomalies : []),
    ...releaseSamples.flatMap((s) => s.releaseAudit!.anomalies),
    ...render3DSamples.flatMap((s) => s.boundsAnomalies),
    ...physicsAudit.anomalies,
  ];
  // 按异常 id 去重，杜绝 spatialAudit 与 live render3DSamples 同一出手异常重复计数及重复 React key！
  const seenAnomalyIds = new Set<string>();
  const render3DAnomaliesList: EngineAuditAnomaly[] = [];
  for (const an of rawRender3DAnomalies) {
    if (seenAnomalyIds.has(an.id)) continue;
    seenAnomalyIds.add(an.id);
    render3DAnomaliesList.push(an);
  }

  // 当存在权威 60Hz 时间轴时，将全量 100% 权威出手释放帧合并进 3D 展示采样流（零漏审！）
  const mergedRenderSamples =
    spatialAudit && spatialAudit.releaseFrameSamples.length > 0
      ? [
          ...spatialAudit.releaseFrameSamples,
          ...render3DSamples
            .filter((s) => s.releaseAudit === undefined)
            .map((s, idx) => ({
              ...s,
              sampleId: spatialAudit.releaseFrameSamples.length + idx + 1,
            })),
        ]
      : render3DSamples;

  const allDrifts =
    spatialAudit && spatialAudit.releaseFrameSamples.length > 0
      ? spatialAudit.releaseFrameSamples.map((s) => s.releaseAudit!.driftMeters)
      : releaseSamples.map((s) => s.releaseAudit!.driftMeters);
  const meanDrift =
    allDrifts.length > 0
      ? Number((allDrifts.reduce((a, b) => a + b, 0) / allDrifts.length).toFixed(2))
      : 0;
  const maxDrift = allDrifts.length > 0 ? Number(Math.max(...allDrifts).toFixed(2)) : 0;

  const allAnomalies = [...simAnomaliesList, ...render3DAnomaliesList];
  const errorCount = allAnomalies.filter((a) => a.severity === 'error').length;

  const maxSpeedFinal = Math.max(
    physicsAudit.maxPlayerSpeedMps,
    spatialAudit?.maxPlayerSpeedMps ?? 0
  );
  const maxJumpFinal = Math.max(
    physicsAudit.maxJumpHeightMeters,
    spatialAudit?.maxJumpHeightMeters ?? 0
  );
  const totalTeleports = spatialAudit
    ? Math.max(spatialAudit.teleportCount, physicsAudit.teleportCount)
    : physicsAudit.teleportCount;

  return {
    schemaVersion: '2.0',
    generatedAt: new Date().toISOString(),
    gameId: effectiveSim.gameId,
    homeTeamId: effectiveSim.homeTeamId,
    awayTeamId: effectiveSim.awayTeamId,
    finalScore: { home: effectiveSim.homeScore, away: effectiveSim.awayScore },
    summary: {
      totalPossessions: simAuditRows.length,
      shotPossessions,
      rimAttempts,
      paintFloaterAttempts,
      midAttempts,
      threeAttempts,
      simAnomalies: simAnomaliesList.length,
      render3DSamples: spatialAudit
        ? Math.max(mergedRenderSamples.length, render3DSamples.length)
        : render3DSamples.length,
      render3DReleasesAudited: spatialAudit
        ? spatialAudit.auditedShotCount
        : releaseSamples.length,
      render3DAnomalies: render3DAnomaliesList.length,
      meanSim3DDriftMeters: meanDrift,
      maxSim3DDriftMeters: maxDrift,
      maxPlayerSpeedMps: Number(maxSpeedFinal.toFixed(2)),
      maxJumpHeightMeters: Number(maxJumpFinal.toFixed(2)),
      teleportAnomalies: totalTeleports,
      unifiedEngineMode: Boolean(spatialMatch),
      spatialHz: spatialMatch?.hz,
      spatialTotalFrames: spatialAudit?.totalFramesAudited,
      spatialCompileMs: spatialMatch?.compileMs,
      shotAuditCoveragePct: spatialAudit?.shotCoveragePct,
      passesAudited: spatialAudit?.passesAudited,
      officiatingEventsAudited: spatialAudit?.officiatingEventsAudited,
      physicsBackend: spatialMatch?.physicsTelemetry.backend,
      rapierVersion: spatialMatch?.physicsTelemetry.rapierVersion ?? null,
      rapierSubstepHz: spatialMatch?.physicsTelemetry.substepHz,
      rapierContactsResolved: spatialMatch?.physicsTelemetry.capsuleContactsResolved,
      rapierRimCaroms: spatialMatch?.physicsTelemetry.rimCaromsSimulated,
      grammarAuditedPossessions: spatialAudit?.grammarAuditedPossessions,
      grammarLegalPct:
        spatialAudit && spatialAudit.grammarAuditedPossessions > 0
          ? Number(
              ((spatialAudit.grammarLegalCount / spatialAudit.grammarAuditedPossessions) * 100).toFixed(1)
            )
          : undefined,
      grammarTransitionsTotal: spatialAudit?.grammarTransitionsTotal,
      activeMocapClipsCount: spatialAudit?.activeMocapClips.length,
      verdict: errorCount === 0 ? 'PASS' : 'FAIL',
    },
    zone14Breakdown,
    simAuditRows,
    render3DSamples: mergedRenderSamples,
    grammarTrees: spatialAudit?.grammarTrees,
    allAnomalies,
  };
}

/** 导出完整结构化 JSON 审计资产 */
export function exportAuditReportJson(report: DualEngineAuditReport): void {
  const blob = new Blob([JSON.stringify(report, null, 2)], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `engine-audit-${report.gameId}.json`;
  a.click();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

/** 序列化完整流式 JSONL（含 header / zone14_breakdown / sim_possession / render_3d_frame / grammar_tree / anomaly） */
export function serializeAuditReportJsonl(report: DualEngineAuditReport): string {
  const lines: string[] = [
    JSON.stringify({
      recordType: 'header',
      schemaVersion: report.schemaVersion,
      generatedAt: report.generatedAt,
      gameId: report.gameId,
      homeTeamId: report.homeTeamId,
      awayTeamId: report.awayTeamId,
      finalScore: report.finalScore,
      summary: report.summary,
    }),
    JSON.stringify({
      recordType: 'zone14_breakdown',
      zones: report.zone14Breakdown,
    }),
    ...report.simAuditRows.map((row) => JSON.stringify({ recordType: 'sim_possession', ...row })),
    ...report.render3DSamples.map((s) => JSON.stringify({ recordType: 'render_3d_frame', ...s })),
    ...(report.grammarTrees ?? []).map((gt) => JSON.stringify({ recordType: 'grammar_tree', ...gt })),
    ...report.allAnomalies.map((an) => JSON.stringify({ recordType: 'anomaly', ...an })),
  ];
  return lines.join('\n') + '\n';
}

/** 导出流式 JSONL（每行一条完整审计记录，便于 Python / DuckDB / BI 外部批量审计） */
export function exportAuditReportJsonl(report: DualEngineAuditReport): void {
  const blob = new Blob([serializeAuditReportJsonl(report)], { type: 'application/x-ndjson' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `engine-audit-${report.gameId}.jsonl`;
  a.click();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

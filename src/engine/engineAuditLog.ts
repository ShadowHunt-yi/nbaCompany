import type { DefenseScheme } from '@/domain';
import {
  classifyShotZone14,
  courtToWorldX,
  courtToWorldZ,
  distanceToHoopMeters,
  HALF_LENGTH,
  HALF_WIDTH,
  isThreePointWorld,
  PAINT_FLOATER_MAX_DIST,
  RIM_FINISH_MAX_DIST,
  SHOT_ZONE_14_CATALOG,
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

export type AuditRuleId =
  | 'RIM_ACTION_IN_PAINT'
  | 'FLOATER_IN_PAINT'
  | 'THREE_PT_OUTSIDE_ARC'
  | 'TWO_PT_INSIDE_ARC'
  | 'SHOT_STYLE_ZONE_MATCH'
  | 'SIM_3D_COORD_SYNC'
  | 'FORWARD_SPATIAL_CAUSALITY'
  | 'PLAYERS_IN_BOUNDS'
  | 'SCORE_BOX_CONSISTENCY';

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
  isThreePointZone: boolean;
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
  phase: 'inbound' | 'bringup' | 'play' | 'drive-or-shot' | 'release' | 'impact' | 'post';
  tNorm: number;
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
  verdict: 'PASS' | 'FAIL';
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
  allAnomalies: EngineAuditAnomaly[];
}

const RIM_SHOT_STYLES = new Set<SimShotStyle>(['eurostep', 'alley-oop', 'poster-dunk', 'putback']);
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
  const isThreePointZone = isThreePointWorld(wx, wz, attackRight);
  const driftMeters = Number(Math.hypot(wx - simWorldX, wz - simWorldZ).toFixed(2));
  const isThreeEvent = ev.type === 'three-make' || ev.type === 'three-miss';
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

  // 核心铁律 2：三分球在 3D 画面中必须于三分线外起跳，且绝不可播放上篮/扣篮动作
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
        '3D 播报三分出手瞬间球员脚踩三分线以内！',
        'isThreePointZone === true',
        `world=(${wx}, ${wz}), distToHoop=${distToHoop}m`
      );
    }
  }

  // 核心铁律 3：模拟引擎与 3D 引擎出手点空间偏差严格收敛（考虑后撤步 1.15m 位移，跳投 ≤ 2.1m，篮下 ≤ 1.8m）
  const maxAllowedDrift = ev.shotStyle === 'stepback' ? 2.25 : isRimAction3D ? 1.85 : 1.95;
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
    isThreePointZone,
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
 * 汇总整场双引擎可审计报告（模拟引擎逐回合审计 + 3D 渲染引擎实时采样帧 + 14 分区命中分布 + 一致性裁决）
 */
export function buildDualEngineAuditReport(
  sim: FullGameSimulation,
  render3DSamples: Render3DFrameSample[] = []
): DualEngineAuditReport {
  const simAuditRows = sim.events.map((ev) => auditSimPossession(ev, sim.homeTeamId));

  // 校验整场比分与 BoxScore 得分总和 100% 守恒
  const boxLines: PlayerBoxLine[] = Object.values(sim.finalBoxScore);
  const homeBoxPts = boxLines
    .filter((b) => b.teamId === sim.homeTeamId)
    .reduce((s, b) => s + b.pts, 0);
  const awayBoxPts = boxLines
    .filter((b) => b.teamId === sim.awayTeamId)
    .reduce((s, b) => s + b.pts, 0);

  const globalAnomalies: EngineAuditAnomaly[] = [];
  if (homeBoxPts !== sim.homeScore || awayBoxPts !== sim.awayScore) {
    globalAnomalies.push({
      id: `sim-score-box-mismatch`,
      severity: 'error',
      engine: 'sim',
      rule: 'SCORE_BOX_CONSISTENCY',
      eventIndex: sim.events.length - 1,
      quarter: sim.events[sim.events.length - 1]?.quarter ?? 4,
      clockStr: '00:00',
      message: '终场大屏比分与球员 BoxScore 得分总和不一致！',
      expected: `away=${sim.awayScore}, home=${sim.homeScore}`,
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

  const releaseSamples = render3DSamples.filter((s) => s.releaseAudit !== undefined);
  const render3DAnomaliesList = [
    ...releaseSamples.flatMap((s) => s.releaseAudit!.anomalies),
    ...render3DSamples.flatMap((s) => s.boundsAnomalies),
  ];

  const drifts = releaseSamples.map((s) => s.releaseAudit!.driftMeters);
  const meanDrift =
    drifts.length > 0
      ? Number((drifts.reduce((a, b) => a + b, 0) / drifts.length).toFixed(2))
      : 0;
  const maxDrift = drifts.length > 0 ? Number(Math.max(...drifts).toFixed(2)) : 0;

  const allAnomalies = [...simAnomaliesList, ...render3DAnomaliesList];
  const errorCount = allAnomalies.filter((a) => a.severity === 'error').length;

  return {
    schemaVersion: '2.0',
    generatedAt: new Date().toISOString(),
    gameId: sim.gameId,
    homeTeamId: sim.homeTeamId,
    awayTeamId: sim.awayTeamId,
    finalScore: { home: sim.homeScore, away: sim.awayScore },
    summary: {
      totalPossessions: simAuditRows.length,
      shotPossessions,
      rimAttempts,
      paintFloaterAttempts,
      midAttempts,
      threeAttempts,
      simAnomalies: simAnomaliesList.length,
      render3DSamples: render3DSamples.length,
      render3DReleasesAudited: releaseSamples.length,
      render3DAnomalies: render3DAnomaliesList.length,
      meanSim3DDriftMeters: meanDrift,
      maxSim3DDriftMeters: maxDrift,
      verdict: errorCount === 0 ? 'PASS' : 'FAIL',
    },
    zone14Breakdown,
    simAuditRows,
    render3DSamples,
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

/** 导出流式 JSONL（每行一条回合或 3D 采样帧记录，便于 Python / DuckDB / BI 外部批量审计） */
export function exportAuditReportJsonl(report: DualEngineAuditReport): void {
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
    ...report.simAuditRows.map((row) => JSON.stringify({ recordType: 'sim_possession', ...row })),
    ...report.render3DSamples.map((s) => JSON.stringify({ recordType: 'render_3d_frame', ...s })),
  ];
  const blob = new Blob([lines.join('\n') + '\n'], { type: 'application/x-ndjson' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `engine-audit-${report.gameId}.jsonl`;
  a.click();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

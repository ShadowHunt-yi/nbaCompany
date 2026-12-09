import React, { useMemo, useState } from 'react';
import {
  Activity,
  AlertTriangle,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Compass,
  Download,
  FileJson,
  Layers,
  RotateCcw,
  ShieldCheck,
  X,
} from 'lucide-react';
import type { Team } from '@/domain';
import { SHOT_ZONE_14_CATALOG, type ShotZone14Id } from '@/engine/courtGeometry';
import {
  exportAuditReportJson,
  exportAuditReportJsonl,
  type AuditRuleId,
  type DualEngineAuditReport,
  type Render3DFrameSample,
  type SimPossessionAuditRow,
} from '@/engine/engineAuditLog';

interface EngineAuditDrawerProps {
  open: boolean;
  onClose: () => void;
  report: DualEngineAuditReport | null;
  homeTeam: Team;
  awayTeam: Team;
  onReplayEvent?: (eventIndex: number) => void;
}

const RULE_DESCRIPTIONS: Record<AuditRuleId, string> = {
  RIM_ACTION_IN_PAINT: '上篮/扣篮/补篮动作必须发生于距篮筐 ≤ 2.55m 禁区内（杜绝三分线上篮）',
  FLOATER_IN_PAINT: '抛投/勾手终结必须发生于距篮筐 ≤ 4.35m 油漆区近框范围',
  THREE_PT_OUTSIDE_ARC: '三分出手（模拟坐标与 3D 出手帧）必须严格位于 7.24m 三分弧或底角 6.70m 线外',
  TWO_PT_INSIDE_ARC: '两分出手（中投/油漆区/篮下）必须严格位于三分线以内',
  SHOT_STYLE_ZONE_MATCH: '出手动作风格与投篮分区必须严格匹配（三分绝不触发上篮/扣篮动作）',
  SIM_3D_COORD_SYNC: '3D 渲染出手点与模拟引擎权威坐标空间偏差收敛在阈值以内',
  FORWARD_SPATIAL_CAUSALITY: '生断反击与前场板二次进攻出球方向严格前向推进，永不前场回传后场',
  PLAYERS_IN_BOUNDS: '全部 10 名场上球员在 3D 采样帧内均位于合法球场边界内',
  SCORE_BOX_CONSISTENCY: '终场大屏比分与全队球员 BoxScore 得分总和 100% 守恒',
};

const PHASE_LABELS: Record<Render3DFrameSample['phase'], string> = {
  inbound: '底线发球',
  bringup: '推进过半场',
  play: '战术跑位',
  'drive-or-shot': '突破/起跳',
  release: '出手校验帧',
  impact: '命中/撞筐',
  post: '篮板/回防',
};

const ZONE_ORDER: ShotZone14Id[] = [
  'rim',
  'paint_non_ra',
  'mid_left_short',
  'mid_left_deep',
  'mid_left_wing',
  'mid_center',
  'mid_right_wing',
  'mid_right_deep',
  'mid_right_short',
  'three_left_corner',
  'three_left_wing',
  'three_top',
  'three_right_wing',
  'three_right_corner',
];

export const EngineAuditDrawer: React.FC<EngineAuditDrawerProps> = ({
  open,
  onClose,
  report,
  homeTeam,
  awayTeam,
  onReplayEvent,
}) => {
  const [tab, setTab] = useState<'sim' | 'render3d' | 'zones14' | 'anomalies'>('sim');
  const [simFilter, setSimFilter] = useState<'all' | 'shots' | 'rim' | 'anomalies'>('shots');
  const [frameFilter, setFrameFilter] = useState<'all' | 'release'>('all');
  const [expandedSampleId, setExpandedSampleId] = useState<number | null>(null);

  const filteredSimRows = useMemo<SimPossessionAuditRow[]>(() => {
    if (!report) return [];
    const rows = report.simAuditRows;
    if (simFilter === 'all') return rows;
    if (simFilter === 'shots') return rows.filter((r) => r.shotZone14 !== undefined);
    if (simFilter === 'rim') return rows.filter((r) => r.isRimAttempt);
    return rows.filter((r) => r.anomalies.length > 0);
  }, [report, simFilter]);

  const filteredFrames = useMemo<Render3DFrameSample[]>(() => {
    if (!report) return [];
    const list =
      frameFilter === 'release'
        ? report.render3DSamples.filter((s) => s.releaseAudit !== undefined)
        : report.render3DSamples;
    return [...list].reverse();
  }, [report, frameFilter]);

  if (!open || !report) return null;

  const { summary } = report;
  const isPass = summary.verdict === 'PASS';

  const handleReplay = (eventIndex: number) => {
    if (!onReplayEvent) return;
    onClose();
    onReplayEvent(eventIndex);
  };

  return (
    <div
      className="fixed inset-0 z-[65] bg-black/80 backdrop-blur-md flex items-center justify-center p-3 lg:p-5"
      onClick={onClose}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="engine-audit-title"
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-[1160px] h-[88vh] rounded-2xl bg-[#080C15] border border-[var(--border-gold)]/50 shadow-[0_24px_90px_rgba(0,0,0,0.92)] flex flex-col overflow-hidden"
      >
        {/* 顶栏：审计结论 + 资产导出按钮 */}
        <header className="px-5 py-3.5 bg-[#0B101D] border-b border-white/10 flex flex-wrap items-center justify-between gap-3 shrink-0">
          <div className="flex items-center gap-3 min-w-0">
            <div
              className={`w-9 h-9 rounded-xl flex items-center justify-center border shrink-0 ${
                isPass
                  ? 'bg-[#064E3B]/55 border-[#34D399]/60 text-[#6EE7A8]'
                  : 'bg-[#7F1D1D]/55 border-[#F87171]/60 text-[#FCA5A5]'
              }`}
            >
              {isPass ? <ShieldCheck className="w-5 h-5" /> : <AlertTriangle className="w-5 h-5" />}
            </div>
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <h2 id="engine-audit-title" className="text-sm sm:text-base font-bold text-[var(--text-primary)]">
                  双引擎可审计日志资产中心
                </h2>
                <span
                  className={`px-2 py-0.5 rounded-full text-[10px] font-mono-code font-bold border ${
                    isPass
                      ? 'bg-[#064E3B]/60 border-[#34D399]/60 text-[#6EE7A8]'
                      : 'bg-[#7F1D1D]/60 border-[#F87171]/60 text-[#FECACA]'
                  }`}
                >
                  {isPass ? 'PASS · 0 严重异常' : `FAIL · ${report.allAnomalies.length} 条异常`}
                </span>
                <span className="px-1.5 py-0.5 rounded bg-white/[0.05] border border-white/10 text-[10px] font-mono-code text-[var(--text-muted)]">
                  Schema v{report.schemaVersion}
                </span>
              </div>
              <p className="text-[11px] text-[var(--text-muted)] truncate mt-0.5">
                {awayTeam.abbr} {report.finalScore.away} - {report.finalScore.home} {homeTeam.abbr} · 比赛 ID:{' '}
                <span className="font-mono-code text-[var(--text-secondary)]">{report.gameId}</span> · 逐时刻记录全 10 人坐标、球路、14 分区与数据守恒
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => exportAuditReportJson(report)}
              className="px-3 py-1.5 rounded-lg bg-[var(--accent-gold-soft)] hover:bg-[var(--accent-gold)]/25 border border-[var(--border-gold)]/70 text-[var(--accent-gold-hover)] text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer transition-colors"
            >
              <FileJson className="w-3.5 h-3.5" />
              导出 JSON 资产
            </button>
            <button
              type="button"
              onClick={() => exportAuditReportJsonl(report)}
              className="px-3 py-1.5 rounded-lg bg-white/[0.05] hover:bg-white/[0.1] border border-white/15 text-[var(--text-primary)] text-xs font-medium inline-flex items-center gap-1.5 cursor-pointer transition-colors"
            >
              <Download className="w-3.5 h-3.5" />
              导出 JSONL 流式日志
            </button>
            <button
              type="button"
              onClick={onClose}
              aria-label="关闭引擎审计面板"
              className="h-8 w-8 rounded-lg inline-flex items-center justify-center text-[var(--text-muted)] hover:text-[var(--text-primary)] hover:bg-white/10 cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </header>

        {/* 关键审计 KPI 概览条 */}
        <section className="px-5 py-3 bg-[#070A12] border-b border-white/10 grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2 shrink-0">
          <div className="rounded-lg bg-white/[0.03] border border-white/10 px-3 py-2">
            <div className="text-[10px] text-[var(--text-muted)]">模拟引擎审计回合</div>
            <div className="font-mono-code text-base font-bold text-[var(--text-primary)] tabular-nums">
              {summary.totalPossessions}
              <span className="text-[10px] font-normal text-[var(--text-muted)] ml-1">
                ({summary.shotPossessions} 出手)
              </span>
            </div>
          </div>
          <div className="rounded-lg bg-white/[0.03] border border-white/10 px-3 py-2">
            <div className="text-[10px] text-[var(--text-muted)]">空间出手结构</div>
            <div className="font-mono-code text-[11px] font-semibold text-[var(--accent-gold-hover)] tabular-nums mt-0.5">
              篮下 {summary.rimAttempts} · 抛 {summary.paintFloaterAttempts} · 中 {summary.midAttempts} · 三 {summary.threeAttempts}
            </div>
          </div>
          <div className="rounded-lg bg-white/[0.03] border border-white/10 px-3 py-2">
            <div className="text-[10px] text-[var(--text-muted)]">3D 实时采样帧</div>
            <div className="font-mono-code text-base font-bold text-[#38BDF8] tabular-nums">
              {summary.render3DSamples}
              <span className="text-[10px] font-normal text-[var(--text-muted)] ml-1">
                ({summary.render3DReleasesAudited} 出手帧)
              </span>
            </div>
          </div>
          <div className="rounded-lg bg-white/[0.03] border border-white/10 px-3 py-2">
            <div className="text-[10px] text-[var(--text-muted)]">Sim↔3D 空间偏差</div>
            <div className="font-mono-code text-sm font-bold text-[var(--text-primary)] tabular-nums mt-0.5">
              均值 {summary.meanSim3DDriftMeters.toFixed(2)}m
              <span className="text-[10px] font-normal text-[var(--text-muted)] ml-1">
                最大 {summary.maxSim3DDriftMeters.toFixed(2)}m
              </span>
            </div>
          </div>
          <div className="rounded-lg bg-white/[0.03] border border-white/10 px-3 py-2">
            <div className="text-[10px] text-[var(--text-muted)]">模拟引擎规则异常</div>
            <div
              className={`font-mono-code text-base font-bold tabular-nums ${
                summary.simAnomalies === 0 ? 'text-[#3FD085]' : 'text-[#F87171]'
              }`}
            >
              {summary.simAnomalies}
            </div>
          </div>
          <div className="rounded-lg bg-white/[0.03] border border-white/10 px-3 py-2">
            <div className="text-[10px] text-[var(--text-muted)]">3D / 跨引擎异常</div>
            <div
              className={`font-mono-code text-base font-bold tabular-nums ${
                summary.render3DAnomalies === 0 ? 'text-[#3FD085]' : 'text-[#F87171]'
              }`}
            >
              {summary.render3DAnomalies}
            </div>
          </div>
        </section>

        {/* 主页签导航 */}
        <div className="px-5 py-2.5 bg-[#0A0E19] border-b border-white/10 flex flex-wrap items-center justify-between gap-2 shrink-0">
          <div className="inline-flex rounded-lg p-0.5 bg-black/50 border border-white/10 text-xs">
            {[
              { id: 'sim' as const, label: `模拟引擎逐回合 (${report.simAuditRows.length})`, icon: Activity },
              { id: 'render3d' as const, label: `3D 逐时刻空间帧 (${report.render3DSamples.length})`, icon: Compass },
              { id: 'zones14' as const, label: '14 分区空间校验', icon: Layers },
              {
                id: 'anomalies' as const,
                label: `规则校验与异常 (${report.allAnomalies.length})`,
                icon: ShieldCheck,
              },
            ].map((t) => {
              const Icon = t.icon;
              return (
                <button
                  key={t.id}
                  type="button"
                  onClick={() => setTab(t.id)}
                  className={`px-3 py-1.5 rounded-md inline-flex items-center gap-1.5 cursor-pointer transition-colors ${
                    tab === t.id
                      ? 'bg-[var(--accent-gold)] text-[#080B12] font-bold'
                      : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                  }`}
                >
                  <Icon className="w-3.5 h-3.5" />
                  {t.label}
                </button>
              );
            })}
          </div>

          {tab === 'sim' && (
            <div className="inline-flex rounded-md p-0.5 bg-black/45 border border-white/10 text-[11px]">
              {[
                { id: 'shots' as const, label: '全部出手' },
                { id: 'rim' as const, label: '仅篮下终结' },
                { id: 'all' as const, label: '全部回合' },
                { id: 'anomalies' as const, label: '仅异常' },
              ].map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => setSimFilter(opt.id)}
                  className={`px-2 py-0.5 rounded cursor-pointer transition-colors ${
                    simFilter === opt.id
                      ? 'bg-white/15 text-[var(--accent-gold-hover)] font-semibold'
                      : 'text-[var(--text-muted)] hover:text-[var(--text-primary)]'
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>
          )}

          {tab === 'render3d' && (
            <div className="inline-flex rounded-md p-0.5 bg-black/45 border border-white/10 text-[11px]">
              {[
                { id: 'all' as const, label: '全部逐时刻帧' },
                { id: 'release' as const, label: `仅出手校验帧 (${summary.render3DReleasesAudited})` },
              ].map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => setFrameFilter(opt.id)}
                  className={`px-2 py-0.5 rounded cursor-pointer transition-colors ${
                    frameFilter === opt.id
                      ? 'bg-white/15 text-[#38BDF8] font-semibold'
                      : 'text-[var(--text-muted)] hover:text-[var(--text-primary)]'
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>
          )}
        </div>

        {/* 主体内容滚动区 */}
        <div className="flex-1 min-h-0 overflow-y-auto p-4">
          {tab === 'sim' && (
            <div className="rounded-xl border border-white/10 bg-[#0A0E18] overflow-x-auto">
              <table className="w-full text-left border-collapse text-[11px] tabular-nums">
                <thead>
                  <tr className="bg-black/45 text-[var(--text-muted)] border-b border-white/10">
                    <th className="py-2 px-2.5">#</th>
                    <th className="py-2 px-2">节次/比分</th>
                    <th className="py-2 px-2">执行球员</th>
                    <th className="py-2 px-2">事件 / 动作风格</th>
                    <th className="py-2 px-2">14 分区</th>
                    <th className="py-2 px-2 text-right">距篮筐</th>
                    <th className="py-2 px-2 text-right">世界坐标 (X, Z)</th>
                    <th className="py-2 px-2">累计数据快照</th>
                    <th className="py-2 px-2">状态</th>
                    {onReplayEvent && <th className="py-2 px-2 text-right">回放</th>}
                  </tr>
                </thead>
                <tbody className="divide-y divide-white/5">
                  {filteredSimRows.length === 0 ? (
                    <tr>
                      <td colSpan={10} className="py-10 text-center text-xs text-[var(--text-muted)]">
                        当前筛选条件下无记录
                      </td>
                    </tr>
                  ) : (
                    filteredSimRows.map((row) => {
                      const hasErr = row.anomalies.length > 0;
                      const qStr = row.quarter <= 4 ? `Q${row.quarter}` : `OT${row.quarter - 4}`;
                      const snap = row.actorBoxSnapshot;
                      return (
                        <tr
                          key={row.eventIndex}
                          className={
                            hasErr ? 'bg-[#7F1D1D]/20 hover:bg-[#7F1D1D]/30' : 'hover:bg-white/[0.03]'
                          }
                        >
                          <td className="py-1.5 px-2.5 font-mono-code text-[var(--text-muted)]">
                            #{row.eventIndex}
                          </td>
                          <td className="py-1.5 px-2 font-mono-code whitespace-nowrap">
                            <span className="text-[var(--accent-gold)]">{qStr}</span> {row.clockStr}{' '}
                            <span className="text-[var(--text-muted)]">({row.score})</span>
                          </td>
                          <td className="py-1.5 px-2 font-medium text-[var(--text-primary)] whitespace-nowrap">
                            {row.actorName}
                          </td>
                          <td className="py-1.5 px-2 whitespace-nowrap">
                            <span className="font-mono-code text-[10px] px-1.5 py-0.5 rounded bg-white/[0.06] text-[var(--text-primary)]">
                              {row.playType}
                            </span>
                            {row.shotStyle && (
                              <span className="ml-1 font-mono-code text-[10px] text-[#38BDF8]">
                                {row.shotStyle}
                              </span>
                            )}
                          </td>
                          <td className="py-1.5 px-2 text-[var(--text-secondary)] whitespace-nowrap">
                            {row.shotZoneLabel ?? '—'}
                          </td>
                          <td className="py-1.5 px-2 text-right font-mono-code whitespace-nowrap">
                            {row.shotDistMeters !== undefined ? (
                              <span
                                className={
                                  row.isRimAttempt
                                    ? 'text-[#FDE68A] font-bold'
                                    : row.isThreePoint
                                      ? 'text-[#38BDF8]'
                                      : 'text-[var(--text-secondary)]'
                                }
                              >
                                {row.shotDistMeters.toFixed(2)}m
                              </span>
                            ) : (
                              '—'
                            )}
                          </td>
                          <td className="py-1.5 px-2 text-right font-mono-code text-[var(--text-muted)] whitespace-nowrap">
                            ({row.worldX.toFixed(2)}, {row.worldZ.toFixed(2)})
                          </td>
                          <td className="py-1.5 px-2 font-mono-code text-[10px] text-[var(--text-secondary)] whitespace-nowrap">
                            {snap
                              ? `${snap.pts}分 ${snap.reb}板 ${snap.ast}助 · ${snap.fgm}/${snap.fga} · ${snap.pf}F`
                              : '—'}
                          </td>
                          <td className="py-1.5 px-2 whitespace-nowrap">
                            {hasErr ? (
                              <span className="px-1.5 py-0.5 rounded bg-[#7F1D1D]/70 border border-[#F87171]/60 text-[#FECACA] text-[10px] font-bold">
                                ✗ {row.anomalies[0].rule}
                              </span>
                            ) : (
                              <span className="text-[#3FD085] font-mono-code text-[10px]">✓ OK</span>
                            )}
                          </td>
                          {onReplayEvent && (
                            <td className="py-1.5 px-2 text-right">
                              <button
                                type="button"
                                onClick={() => handleReplay(row.eventIndex)}
                                className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded border border-white/15 text-[10px] text-[#38BDF8] hover:border-[#38BDF8] cursor-pointer"
                              >
                                <RotateCcw className="w-2.5 h-2.5" /> 3D
                              </button>
                            </td>
                          )}
                        </tr>
                      );
                    })
                  )}
                </tbody>
              </table>
            </div>
          )}

          {tab === 'render3d' && (
            <div className="space-y-2">
              {filteredFrames.length === 0 ? (
                <div className="rounded-xl border border-white/10 bg-[#0A0E18] p-10 text-center text-xs text-[var(--text-muted)]">
                  尚无 3D 渲染采样帧（请播放至少一个回合；WebGL 不可用模式下仅产出模拟引擎审计日志）
                </div>
              ) : (
                filteredFrames.slice(0, 120).map((sample) => {
                  const isOpen = expandedSampleId === sample.sampleId;
                  const rel = sample.releaseAudit;
                  const hasIssue =
                    sample.boundsAnomalies.length > 0 || (rel ? rel.anomalies.length > 0 : false);
                  const qStr = sample.quarter <= 4 ? `Q${sample.quarter}` : `OT${sample.quarter - 4}`;

                  return (
                    <div
                      key={sample.sampleId}
                      className={`rounded-xl border overflow-hidden ${
                        hasIssue
                          ? 'border-[#F87171]/60 bg-[#3B0D12]/35'
                          : rel
                            ? 'border-[var(--border-gold)]/55 bg-[#121623]'
                            : 'border-white/10 bg-[#0A0E18]'
                      }`}
                    >
                      <button
                        type="button"
                        onClick={() => setExpandedSampleId(isOpen ? null : sample.sampleId)}
                        className="w-full px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-2 text-left text-xs cursor-pointer hover:bg-white/[0.03]"
                      >
                        <div className="flex flex-wrap items-center gap-2 min-w-0">
                          {isOpen ? (
                            <ChevronDown className="w-3.5 h-3.5 text-[var(--accent-gold)] shrink-0" />
                          ) : (
                            <ChevronRight className="w-3.5 h-3.5 text-[var(--text-muted)] shrink-0" />
                          )}
                          <span className="font-mono-code text-[11px] text-[var(--text-muted)]">
                            Frame #{sample.sampleId}
                          </span>
                          <span className="font-mono-code text-[11px] text-[var(--accent-gold)]">
                            EV#{sample.eventIndex} · {qStr} {sample.clockStr}
                          </span>
                          <span
                            className={`px-1.5 py-0.5 rounded text-[10px] font-semibold ${
                              rel
                                ? 'bg-[var(--accent-gold-soft)] text-[var(--accent-gold-hover)] border border-[var(--border-gold)]/50'
                                : 'bg-white/[0.06] text-[var(--text-secondary)]'
                            }`}
                          >
                            {PHASE_LABELS[sample.phase]} (t={sample.tNorm.toFixed(2)})
                          </span>
                          {rel && (
                            <span className="text-[11px] text-[var(--text-primary)] truncate">
                              <strong>{rel.actorName}</strong> ·{' '}
                              <span className="font-mono-code text-[#38BDF8]">{rel.action}</span> · 距框{' '}
                              <span className="font-mono-code text-[#FDE68A]">
                                {rel.distToHoop.toFixed(2)}m
                              </span>{' '}
                              · Sim↔3D 偏差{' '}
                              <span className="font-mono-code text-[#6EE7A8]">
                                {rel.driftMeters.toFixed(2)}m
                              </span>
                            </span>
                          )}
                        </div>
                        <div className="flex items-center gap-2 font-mono-code text-[10px] text-[var(--text-muted)] shrink-0">
                          <span>
                            🏀 ({sample.ball.x.toFixed(2)}, {sample.ball.y.toFixed(2)},{' '}
                            {sample.ball.z.toFixed(2)})
                          </span>
                          <span>10 人在场</span>
                          {hasIssue ? (
                            <span className="px-1.5 py-0.5 rounded bg-[#7F1D1D]/70 text-[#FECACA] font-bold">
                              ✗ 异常
                            </span>
                          ) : (
                            <span className="text-[#3FD085]">✓ OK</span>
                          )}
                        </div>
                      </button>

                      {isOpen && (
                        <div className="px-3.5 pb-3 pt-1 border-t border-white/10 space-y-2.5 bg-black/30">
                          {rel && (
                            <div className="rounded-lg bg-white/[0.03] border border-[var(--border-gold)]/30 px-3 py-2 text-[11px] grid grid-cols-1 sm:grid-cols-3 gap-2 font-mono-code">
                              <div>
                                <span className="text-[var(--text-muted)]">模拟权威坐标：</span>
                                <span className="text-[var(--text-primary)]">
                                  ({rel.simWorldX.toFixed(2)}m, {rel.simWorldZ.toFixed(2)}m)
                                </span>
                              </div>
                              <div>
                                <span className="text-[var(--text-muted)]">3D 释放坐标：</span>
                                <span className="text-[#38BDF8]">
                                  ({rel.worldX.toFixed(2)}m, {rel.worldZ.toFixed(2)}m)
                                </span>
                              </div>
                              <div>
                                <span className="text-[var(--text-muted)]">空间同步校验：</span>
                                <span
                                  className={
                                    rel.anomalies.length === 0 ? 'text-[#3FD085]' : 'text-[#F87171]'
                                  }
                                >
                                  偏差 {rel.driftMeters.toFixed(2)}m · {rel.isThreePointZone ? '三分线外' : '三分线内'}
                                </span>
                              </div>
                            </div>
                          )}

                          <div className="overflow-x-auto">
                            <table className="w-full text-left border-collapse text-[10px] font-mono-code tabular-nums">
                              <thead>
                                <tr className="text-[var(--text-muted)] border-b border-white/10">
                                  <th className="py-1 pr-2">球队</th>
                                  <th className="py-1 pr-2">球员</th>
                                  <th className="py-1 pr-2">位</th>
                                  <th className="py-1 pr-2 text-right">世界坐标 (X, Y, Z)</th>
                                  <th className="py-1 pr-2 text-right">球场 (0-100)</th>
                                  <th className="py-1 pr-2 text-right">速度</th>
                                  <th className="py-1 pr-2 text-right">距攻框</th>
                                  <th className="py-1 pr-2">骨骼动作</th>
                                  <th className="py-1">IK</th>
                                </tr>
                              </thead>
                              <tbody className="divide-y divide-white/5">
                                {sample.players.map((pl) => (
                                  <tr key={`${sample.sampleId}-${pl.id}`}>
                                    <td className="py-1 pr-2">
                                      <span
                                        className={`px-1 rounded ${
                                          pl.teamSide === 'home'
                                            ? 'bg-[var(--accent-gold-soft)] text-[var(--accent-gold-hover)]'
                                            : 'bg-white/10 text-[var(--text-secondary)]'
                                        }`}
                                      >
                                        {pl.teamSide === 'home' ? homeTeam.abbr : awayTeam.abbr}
                                      </span>
                                    </td>
                                    <td className="py-1 pr-2 font-sans text-[var(--text-primary)]">
                                      #{pl.jersey} {pl.name}
                                    </td>
                                    <td className="py-1 pr-2 text-[var(--text-muted)]">{pl.pos}</td>
                                    <td className="py-1 pr-2 text-right text-[var(--text-secondary)]">
                                      ({pl.x.toFixed(2)}, {pl.y.toFixed(2)}, {pl.z.toFixed(2)})
                                    </td>
                                    <td className="py-1 pr-2 text-right text-[var(--text-muted)]">
                                      ({pl.courtX.toFixed(1)}, {pl.courtY.toFixed(1)})
                                    </td>
                                    <td className="py-1 pr-2 text-right text-[var(--text-secondary)]">
                                      {pl.speed.toFixed(1)} m/s
                                    </td>
                                    <td className="py-1 pr-2 text-right text-[#FDE68A]">
                                      {pl.distToHoop.toFixed(2)}m
                                    </td>
                                    <td className="py-1 pr-2 text-[#38BDF8]">{pl.action}</td>
                                    <td className="py-1 text-[var(--text-muted)]">{pl.ikMode}</td>
                                  </tr>
                                ))}
                              </tbody>
                            </table>
                          </div>
                        </div>
                      )}
                    </div>
                  );
                })
              )}
              {filteredFrames.length > 120 && (
                <div className="text-center text-[11px] text-[var(--text-muted)] py-2">
                  界面展示最近 120 帧；点击顶部「导出 JSON / JSONL」获取全部 {filteredFrames.length} 帧完整逐时刻资产
                </div>
              )}
            </div>
          )}

          {tab === 'zones14' && (
            <div className="rounded-xl border border-white/10 bg-[#0A0E18] overflow-x-auto">
              <table className="w-full text-left border-collapse text-xs tabular-nums">
                <thead>
                  <tr className="bg-black/45 text-[var(--text-muted)] border-b border-white/10">
                    <th className="py-2.5 px-3">NBA 14 标准分区</th>
                    <th className="py-2.5 px-2">分区 ID</th>
                    <th className="py-2.5 px-2">分值</th>
                    <th className="py-2.5 px-2 text-right">命中 / 出手</th>
                    <th className="py-2.5 px-2 text-right">命中率</th>
                    <th className="py-2.5 px-3 w-[220px]">出手占比分布</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-white/5">
                  {ZONE_ORDER.map((zid) => {
                    const meta = SHOT_ZONE_14_CATALOG[zid];
                    const st = report.zone14Breakdown[zid] ?? { fga: 0, fgm: 0, fgPct: 0 };
                    const share =
                      summary.shotPossessions > 0
                        ? Math.round((st.fga / summary.shotPossessions) * 100)
                        : 0;
                    return (
                      <tr key={zid} className="hover:bg-white/[0.03]">
                        <td className="py-2 px-3 font-medium text-[var(--text-primary)]">
                          {meta.labelZh}
                        </td>
                        <td className="py-2 px-2 font-mono-code text-[11px] text-[var(--text-muted)]">
                          {zid}
                        </td>
                        <td className="py-2 px-2">
                          <span
                            className={`px-1.5 py-0.5 rounded text-[10px] font-mono-code ${
                              meta.isThree
                                ? 'bg-[#0C4A6E]/60 text-[#BAE6FD]'
                                : zid === 'rim'
                                  ? 'bg-[#713F12]/60 text-[#FEF08A]'
                                  : 'bg-white/10 text-[var(--text-secondary)]'
                            }`}
                          >
                            {meta.isThree ? '3PT' : '2PT'}
                          </span>
                        </td>
                        <td className="py-2 px-2 text-right font-mono-code text-[var(--text-primary)]">
                          {st.fgm} / {st.fga}
                        </td>
                        <td className="py-2 px-2 text-right font-mono-code font-bold text-[var(--accent-gold-hover)]">
                          {st.fga > 0 ? `${st.fgPct.toFixed(1)}%` : '—'}
                        </td>
                        <td className="py-2 px-3">
                          <div className="flex items-center gap-2">
                            <div className="flex-1 h-2 rounded-full bg-white/10 overflow-hidden">
                              <div
                                className="h-full rounded-full bg-gradient-to-r from-[#D4AF37] to-[#38BDF8]"
                                style={{ width: `${Math.min(100, share * 2.5)}%` }}
                              />
                            </div>
                            <span className="font-mono-code text-[10px] text-[var(--text-muted)] w-8 text-right">
                              {share}%
                            </span>
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}

          {tab === 'anomalies' && (
            <div className="space-y-3">
              {report.allAnomalies.length === 0 ? (
                <div className="rounded-xl border border-[#34D399]/40 bg-[#064E3B]/20 p-5 space-y-3">
                  <div className="flex items-center gap-2 text-[#6EE7A8] font-bold text-sm">
                    <CheckCircle2 className="w-5 h-5" />
                    双引擎 9 项核心空间与数据守恒规则全部通过（0 异常）
                  </div>
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-2 text-[11px]">
                    {(Object.entries(RULE_DESCRIPTIONS) as Array<[AuditRuleId, string]>).map(
                      ([ruleId, desc]) => (
                        <div
                          key={ruleId}
                          className="rounded-lg bg-black/35 border border-white/10 px-3 py-2 flex items-start gap-2"
                        >
                          <span className="text-[#3FD085] font-bold shrink-0">✓</span>
                          <div>
                            <div className="font-mono-code text-[10px] text-[var(--accent-gold-hover)]">
                              {ruleId}
                            </div>
                            <div className="text-[var(--text-secondary)] mt-0.5">{desc}</div>
                          </div>
                        </div>
                      )
                    )}
                  </div>
                </div>
              ) : (
                <div className="space-y-2">
                  {report.allAnomalies.map((an) => (
                    <div
                      key={an.id}
                      className="rounded-xl border border-[#F87171]/50 bg-[#7F1D1D]/20 px-4 py-3 text-xs space-y-1"
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex items-center gap-2">
                          <span className="px-1.5 py-0.5 rounded bg-[#991B1B] text-[#FECACA] font-mono-code text-[10px] font-bold">
                            {an.rule}
                          </span>
                          <span className="font-mono-code text-[10px] text-[var(--text-muted)]">
                            [{an.engine}] EV#{an.eventIndex} · Q{an.quarter} {an.clockStr}
                          </span>
                        </div>
                        {onReplayEvent && an.eventIndex >= 0 && (
                          <button
                            type="button"
                            onClick={() => handleReplay(an.eventIndex)}
                            className="inline-flex items-center gap-1 px-2 py-0.5 rounded border border-[#38BDF8]/60 text-[#38BDF8] text-[10px] cursor-pointer hover:bg-[#0C4A6E]/50"
                          >
                            <RotateCcw className="w-3 h-3" /> 跳转 3D 复现
                          </button>
                        )}
                      </div>
                      <div className="font-medium text-[var(--text-primary)]">{an.message}</div>
                      <div className="font-mono-code text-[10px] text-[var(--text-secondary)]">
                        期望：{an.expected} · 实测：{an.actual}
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};

import React, { useEffect, useMemo, useState } from 'react';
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
  Search,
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
  type GrammarTreeAuditRow,
  type Render3DFrameSample,
  type SimPossessionAuditRow,
} from '@/engine/engineAuditLog';
import type { PossessionParseNode } from '@/engine/basketballMotionGrammar';
import { RAPIER_BALL_SUBSTEP_HZ } from '@/engine/rapierPhysicsWorld';
import { SPATIAL_HZ } from '@/engine/spatialMatchEngine';

const formatQuarter = (quarter: number): string =>
  quarter <= 4 ? `Q${quarter}` : `OT${quarter - 4}`;

/** 提升至模块顶层的递归文法推导树节点组件（唯一 sibling/token key，完整展示产生式 ruleName） */
const GrammarParseTreeNode: React.FC<{
  node: PossessionParseNode;
  depth: number;
  pathKey: string;
}> = ({ node, depth, pathKey }) => (
  <div
    style={{ marginLeft: depth * 14 }}
    className="border-l border-white/15 pl-2.5 py-1 text-[11px]"
  >
    <div className="flex flex-wrap items-center gap-1.5">
      <span className="font-mono-code font-bold text-[var(--accent-gold-hover)]">
        {node.symbol}
      </span>
      <span className="font-mono-code text-[10px] text-[var(--text-muted)]">
        [{node.startSec.toFixed(2)}s–{node.endSec.toFixed(2)}s]
      </span>
      {node.mocapClipId && (
        <span className="px-1.5 py-0.5 rounded bg-[#4C1D95]/50 border border-[#C084FC]/40 font-mono-code text-[10px] text-[#E9D5FF]">
          mocap:{node.mocapClipId}
        </span>
      )}
      {node.detail && <span className="text-[10px] text-[#7DD3FC]">{node.detail}</span>}
    </div>
    {node.ruleName && (
      <div className="font-mono-code text-[9.5px] text-[var(--text-muted)]/85 mt-0.5">
        {node.ruleName}
      </div>
    )}
    {node.tokens.length > 0 && (
      <div className="flex flex-wrap gap-1 mt-0.5">
        {node.tokens.map((tk, ti) => (
          <span
            key={`${pathKey}-tk-${ti}-${tk}`}
            className="px-1 py-0.5 rounded bg-white/[0.06] font-mono-code text-[9px] text-[var(--text-secondary)]"
          >
            {tk}
          </span>
        ))}
      </div>
    )}
    {node.children.map((child, ci) => (
      <GrammarParseTreeNode
        key={`${pathKey}-${ci}-${child.symbol}`}
        node={child}
        depth={depth + 1}
        pathKey={`${pathKey}-${ci}`}
      />
    ))}
  </div>
);

interface EngineAuditDrawerProps {
  open: boolean;
  onClose: () => void;
  report: DualEngineAuditReport | null;
  homeTeam: Team;
  awayTeam: Team;
  isFinished?: boolean;
  maxReplayableIdx?: number;
  onReplayEvent?: (eventIndex: number) => void;
}

const RULE_DESCRIPTIONS: Record<AuditRuleId, string> = {
  RIM_ACTION_IN_PAINT: '上篮/扣篮/补篮动作必须发生于距篮筐 ≤ 2.55m 禁区内（杜绝三分线上篮）',
  FLOATER_IN_PAINT: '抛投/勾手终结必须发生于距篮筐 ≤ 4.35m 油漆区近框范围',
  THREE_PT_OUTSIDE_ARC: `三分出手（权威 ${SPATIAL_HZ}Hz 物理坐标与 3D 画面）必须严格位于 7.24m 三分弧或底角 6.70m 线外`,
  THREE_PT_TOE_CLEARANCE: '三分起跳瞬间鞋尖与脚底光环必须完整清线（弧顶 ≥7.68m / 底角 ≥7.04m），根除脚踩线内假三分',
  TWO_PT_INSIDE_ARC: '两分出手（中投/油漆区/篮下）必须严格位于三分线以内',
  SHOT_STYLE_ZONE_MATCH: '出手动作风格与投篮分区必须严格匹配（三分绝不触发上篮/扣篮动作）',
  SIM_3D_COORD_SYNC: `3D 纯表现层与 ${SPATIAL_HZ}Hz 权威空间引擎出手点严格同源（Sim ↔ 3D 偏差 = 0.00m）`,
  ALL_SHOTS_AUDITED: '整场 100% 全部运动战出手强制纳入审计（零跳帧漏审，4x/12x 倍速同样全量校验）',
  FORWARD_SPATIAL_CAUSALITY: '生断反击与前场板二次进攻出球方向严格前向推进，永不前场回传后场',
  PLAYERS_IN_BOUNDS: `全部 10 名场上球员在全部 ${SPATIAL_HZ}Hz 权威帧内均位于合法球场边界内`,
  SCORE_BOX_CONSISTENCY: '终场大屏比分与全队球员 BoxScore 得分总和 100% 守恒',
  PLAYER_TELEPORT_CONTINUITY: `连续回合与逐帧运动中球员位移完全由 ${SPATIAL_HZ}Hz 速度积分驱动，严禁任何空间瞬移`,
  BALL_TELEPORT_CONTINUITY: '篮球在发球、传切、罚球1→2回传、抢断与抢板全链路保持连续物理轨迹',
  REALISTIC_HUMAN_SPEED: '所有球员水平跑速严格受 NBA 生物力学约束（≤ 10.2 m/s），杜绝闪电侠超速',
  REALISTIC_JUMP_HEIGHT: '所有起跳（扣篮/盖帽/篮板/跳投）严格遵守真实垂直起跳高度上限（≤ 1.32m）',
  NO_WASTED_BREAKAWAY_PASS: '生断 1打0 前方无人阻挡直接一条龙终结，严禁停等或回传身后落后队友；2打1 仅允许向领跑队友前向直塞',
  NO_BACKCOURT_VIOLATION: '严格遵循 NBA Rule 10 Sec IX：球与持球人建立前场控制后，严禁传球回到后场违例',
  NO_LIVE_BALL_SUBSTITUTION: '严格遵循 NBA Rule 3：严禁在活球转换（生断/抢板/盖帽）期间直接换人，换人必须依托合法死球停表',
  DEAD_BALL_REFEREE_OFFICIATING: '任何开节跳球、节间发球、暂停换人、失误与犯规罚球重置均由主裁判鸣哨并交球执裁，根除无哨静默瞬移',
  FASTBREAK_CONTINUOUS_PROGRESS: '生断/快攻持球人行进间保持连续前向推进（停等 ≤ 0.35s），杜绝快攻停步卡顿等队友',
  GRAMMAR_LEGAL_TRANSITION: 'Motion Grammars (RSS\'11) 上下文无关文法门禁：禁止合球后二次运球、缺清线 Token 投三分与空位快攻回传',
  CONTACT_GRAPH_HAND_BALL_LOCK: 'SkillMimic Contact Graph 手球接触门禁：触手帧持球人与球体 3D 保持物理可达（水平 ≤ 1.25m 且垂直合法），杜绝隔空拍球',
  FOOT_LOCK_ZERO_SKATE: '足底锁地零滑步门禁：全员 10 人双脚触地静止站姿期间支撑脚水平漂移 ≤ 0.06m/帧',
  MOCAP_POSE_ANATOMY_BOUNDS: '双源动捕与 36 通道解剖安全边界门禁：全量关节点与球员/球/裁判标量零 NaN/Infinity、膝屈 ≥ 0°、肘屈无反关节',
};

const PHASE_LABELS: Record<Render3DFrameSample['phase'], string> = {
  officiating: '裁判执裁',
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
  isFinished = true,
  maxReplayableIdx,
  onReplayEvent,
}) => {
  const [tab, setTab] = useState<'sim' | 'render3d' | 'zones14' | 'grammar' | 'anomalies'>('sim');
  const [simFilter, setSimFilter] = useState<'all' | 'shots' | 'rim' | 'anomalies'>('shots');
  const [frameFilter, setFrameFilter] = useState<'all' | 'release'>('all');
  const [grammarFilter, setGrammarFilter] = useState<'all' | 'violations'>('all');
  const [grammarQuarter, setGrammarQuarter] = useState<'all' | number>('all');
  const [grammarSearch, setGrammarSearch] = useState('');
  const [grammarVisibleCount, setGrammarVisibleCount] = useState(60);
  const [expandedSampleId, setExpandedSampleId] = useState<number | null>(null);
  const [expandedGrammarEv, setExpandedGrammarEv] = useState<number | null>(null);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, onClose]);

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

  const grammarQuarters = useMemo<number[]>(() => {
    const qs = new Set<number>();
    for (const t of report?.grammarTrees ?? []) qs.add(t.quarter);
    return Array.from(qs).sort((a, b) => a - b);
  }, [report]);

  const filteredGrammarTrees = useMemo<GrammarTreeAuditRow[]>(() => {
    const trees = report?.grammarTrees ?? [];
    const qNorm = grammarSearch.trim().toLowerCase();
    return trees.filter((t) => {
      if (grammarFilter === 'violations' && t.legal) return false;
      if (grammarQuarter !== 'all' && t.quarter !== grammarQuarter) return false;
      if (qNorm.length > 0) {
        const hay =
          `#${t.eventIndex} ${formatQuarter(t.quarter)} ${t.clockStr} ${t.playCall} ${t.summaryLine} ${t.activeMocapClips.join(' ')}`.toLowerCase();
        if (!hay.includes(qNorm)) return false;
      }
      return true;
    });
  }, [report, grammarFilter, grammarQuarter, grammarSearch]);

  if (!open || !report) return null;

  const { summary } = report;
  const isPass = summary.verdict === 'PASS';

  const canReplayIndex = (eventIndex: number): boolean =>
    isFinished || maxReplayableIdx === undefined || eventIndex <= maxReplayableIdx;

  const handleReplay = (eventIndex: number) => {
    if (!onReplayEvent || !canReplayIndex(eventIndex)) return;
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
                  {summary.unifiedEngineMode
                    ? `FM 级统一 ${summary.spatialHz ?? SPATIAL_HZ}Hz 权威引擎审计中心`
                    : '双引擎可审计日志资产中心'}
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
                {summary.unifiedEngineMode && (
                  <span className="px-1.5 py-0.5 rounded bg-[#0C4A6E]/60 border border-[#38BDF8]/50 text-[10px] font-mono-code text-[#BAE6FD]">
                    {summary.spatialHz ?? SPATIAL_HZ}Hz 唯一真相源 · {(summary.spatialTotalFrames ?? 0).toLocaleString()} 物理帧 · {summary.passesAudited ?? 0} 传球 · {summary.officiatingEventsAudited ?? 0} 执裁
                  </span>
                )}
                {summary.physicsBackend === 'rapier3d-wasm' && (
                  <span className="px-1.5 py-0.5 rounded bg-[#4C1D95]/65 border border-[#C084FC]/55 text-[10px] font-mono-code text-[#F3E8FF]">
                    ⚡ Rapier3D WASM {summary.rapierVersion ? `v${summary.rapierVersion}` : ''} · {summary.rapierSubstepHz ?? RAPIER_BALL_SUBSTEP_HZ}Hz 刚体 · {summary.rapierContactsResolved ?? 0} 对抗 · {summary.rapierRimCaroms ?? 0} 弹筐
                  </span>
                )}
                <span className="px-1.5 py-0.5 rounded bg-white/[0.05] border border-white/10 text-[10px] font-mono-code text-[var(--text-muted)]">
                  Schema v{report.schemaVersion}
                </span>
              </div>
              <p className="text-[11px] text-[var(--text-muted)] truncate mt-0.5">
                {isFinished
                  ? `${awayTeam.abbr} ${report.finalScore.away} - ${report.finalScore.home} ${homeTeam.abbr}`
                  : `${awayTeam.abbr} vs ${homeTeam.abbr}（比赛进行中 · 终场比分隐藏防剧透）`}{' '}
                · 比赛 ID:{' '}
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
            <div className="text-[10px] text-[var(--text-muted)]">
              {summary.unifiedEngineMode ? '全量出手审计覆盖率' : '3D 实时采样帧'}
            </div>
            <div className="font-mono-code text-base font-bold text-[#38BDF8] tabular-nums">
              {summary.unifiedEngineMode
                ? `${(summary.shotAuditCoveragePct ?? 100).toFixed(0)}%`
                : summary.render3DSamples}
              <span className="text-[10px] font-normal text-[var(--text-muted)] ml-1">
                ({summary.render3DReleasesAudited}/{summary.shotPossessions} 出手)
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
            <div className="text-[10px] text-[var(--text-muted)]">物理速度 / 弹跳峰值</div>
            <div className="font-mono-code text-xs font-bold text-[var(--text-primary)] tabular-nums mt-0.5">
              {summary.maxPlayerSpeedMps.toFixed(1)} m/s
              <span className="text-[10px] font-normal text-[var(--text-muted)] ml-1.5">
                跳 {summary.maxJumpHeightMeters.toFixed(2)}m · 瞬移{' '}
                <span className={summary.teleportAnomalies === 0 ? 'text-[#3FD085]' : 'text-[#F87171]'}>
                  {summary.teleportAnomalies}
                </span>
              </span>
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
          <div className="overflow-x-auto max-w-full">
            <div
              role="tablist"
              aria-label="引擎审计视图"
              className="inline-flex rounded-lg p-0.5 bg-black/50 border border-white/10 text-xs whitespace-nowrap"
            >
              {[
                { id: 'sim' as const, label: `模拟引擎逐回合 (${report.simAuditRows.length})`, icon: Activity },
                { id: 'render3d' as const, label: `3D 逐时刻空间帧 (${report.render3DSamples.length})`, icon: Compass },
                { id: 'zones14' as const, label: '14 分区空间校验', icon: Layers },
                {
                  id: 'grammar' as const,
                  label: `运动文法树 (${report.grammarTrees?.length ?? 0})`,
                  icon: ChevronRight,
                },
                {
                  id: 'anomalies' as const,
                  label: `24 条规则与异常 (${report.allAnomalies.length})`,
                  icon: ShieldCheck,
                },
              ].map((t) => {
                const Icon = t.icon;
                return (
                  <button
                    key={t.id}
                    type="button"
                    role="tab"
                    aria-selected={tab === t.id}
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
                      const qStr = formatQuarter(row.quarter);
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
                            <span className="text-[var(--text-muted)]">
                              ({canReplayIndex(row.eventIndex) ? row.score : '未播报'})
                            </span>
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
                                disabled={!canReplayIndex(row.eventIndex)}
                                title={
                                  canReplayIndex(row.eventIndex)
                                    ? '在 3D 球场慢镜复现该回合'
                                    : '该回合尚未播报，暂不可提前剧透回放'
                                }
                                onClick={() => handleReplay(row.eventIndex)}
                                className={`inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded border text-[10px] ${
                                  canReplayIndex(row.eventIndex)
                                    ? 'border-white/15 text-[#38BDF8] hover:border-[#38BDF8] cursor-pointer'
                                    : 'border-white/5 text-[var(--text-muted)]/40 cursor-not-allowed'
                                }`}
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
                    sample.boundsAnomalies.length > 0 ||
                    (sample.physicsAnomalies?.length ?? 0) > 0 ||
                    (rel ? rel.anomalies.length > 0 : false);
                  const qStr = formatQuarter(sample.quarter);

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
                        aria-expanded={isOpen}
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
                                  偏差 {rel.driftMeters.toFixed(2)}m ·{' '}
                                  {rel.isThreePointZone
                                    ? rel.isThreeToeClear
                                      ? `三分线外清线 (+${(rel.signedThreeDist ?? 0).toFixed(2)}m)`
                                      : `三分线边缘 (+${(rel.signedThreeDist ?? 0).toFixed(2)}m)`
                                    : `三分线内 (${(rel.signedThreeDist ?? 0).toFixed(2)}m)`}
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
                    统一引擎 24 项核心规则（含 NBA 规则执裁、Motion Grammars、Contact Graph、解剖边界、快攻球商、回场防线、鞋尖清线与零瞬移）全部通过（0 异常）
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
                            [{an.engine}] EV#{an.eventIndex} · {formatQuarter(an.quarter)} {an.clockStr}
                          </span>
                        </div>
                        {onReplayEvent && an.eventIndex >= 0 && (
                          <button
                            type="button"
                            disabled={!canReplayIndex(an.eventIndex)}
                            title={
                              canReplayIndex(an.eventIndex)
                                ? '跳转 3D 复现该回合'
                                : '该回合尚未播报，暂不可提前剧透回放'
                            }
                            onClick={() => handleReplay(an.eventIndex)}
                            className={`inline-flex items-center gap-1 px-2 py-0.5 rounded border text-[10px] ${
                              canReplayIndex(an.eventIndex)
                                ? 'border-[#38BDF8]/60 text-[#38BDF8] cursor-pointer hover:bg-[#0C4A6E]/50'
                                : 'border-white/10 text-[var(--text-muted)]/40 cursor-not-allowed'
                            }`}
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

          {tab === 'grammar' && (
            <div className="space-y-3">
              <div className="rounded-xl border border-[#38BDF8]/30 bg-[#0C4A6E]/15 p-4 flex flex-wrap items-center justify-between gap-3">
                <div>
                  <div className="text-xs font-bold text-[#BAE6FD]">
                    Motion Grammars (RSS&apos;11) × SkillMimic Contact Graph 回合推导树
                  </div>
                  <div className="text-[11px] text-[var(--text-secondary)] mt-0.5">
                    已审回合 {summary.grammarAuditedPossessions ?? 0} · 文法合法率{' '}
                    {(() => {
                      const audited = summary.grammarAuditedPossessions ?? 0;
                      const pct = summary.grammarLegalPct ?? 0;
                      const colorCls =
                        audited === 0
                          ? 'text-[var(--text-muted)]'
                          : pct >= 100
                            ? 'text-[#3FD085]'
                            : pct >= 95
                              ? 'text-[#FACC15]'
                              : 'text-[#F87171]';
                      return (
                        <span className={`font-mono-code font-bold ${colorCls}`}>
                          {audited === 0 ? '—' : `${pct.toFixed(1)}%`}
                        </span>
                      );
                    })()}{' '}
                    · 动作合法切换 {summary.grammarTransitionsTotal ?? 0} 次 · 激活双源动捕原语{' '}
                    <span className="font-mono-code text-[var(--accent-gold-hover)]">
                      {summary.activeMocapClipsCount ?? 0}
                    </span>{' '}
                    条
                  </div>
                </div>
                <span className="px-2 py-0.5 rounded-full text-[10px] font-mono-code bg-[#064E3B]/55 border border-[#34D399]/50 text-[#6EE7A8]">
                  CFG + 6-Edge Contact Graph
                </span>
              </div>

              {/* 筛选与搜索栏 */}
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex flex-wrap items-center gap-2">
                  <div className="inline-flex rounded-md p-0.5 bg-black/45 border border-white/10 text-[11px]">
                    {[
                      { id: 'all' as const, label: `全部 (${report.grammarTrees?.length ?? 0})` },
                      {
                        id: 'violations' as const,
                        label: `仅违规 (${(report.grammarTrees ?? []).filter((t) => !t.legal).length})`,
                      },
                    ].map((opt) => (
                      <button
                        key={opt.id}
                        type="button"
                        onClick={() => {
                          setGrammarFilter(opt.id);
                          setGrammarVisibleCount(60);
                        }}
                        className={`px-2 py-0.5 rounded cursor-pointer transition-colors ${
                          grammarFilter === opt.id
                            ? 'bg-white/15 text-[#38BDF8] font-semibold'
                            : 'text-[var(--text-muted)] hover:text-[var(--text-primary)]'
                        }`}
                      >
                        {opt.label}
                      </button>
                    ))}
                  </div>

                  {grammarQuarters.length > 0 && (
                    <div className="inline-flex rounded-md p-0.5 bg-black/45 border border-white/10 text-[11px]">
                      <button
                        type="button"
                        onClick={() => {
                          setGrammarQuarter('all');
                          setGrammarVisibleCount(60);
                        }}
                        className={`px-2 py-0.5 rounded cursor-pointer ${
                          grammarQuarter === 'all'
                            ? 'bg-white/15 text-[var(--accent-gold-hover)] font-semibold'
                            : 'text-[var(--text-muted)] hover:text-[var(--text-primary)]'
                        }`}
                      >
                        全节
                      </button>
                      {grammarQuarters.map((q) => (
                        <button
                          key={q}
                          type="button"
                          onClick={() => {
                            setGrammarQuarter(q);
                            setGrammarVisibleCount(60);
                          }}
                          className={`px-2 py-0.5 rounded cursor-pointer font-mono-code ${
                            grammarQuarter === q
                              ? 'bg-white/15 text-[var(--accent-gold-hover)] font-semibold'
                              : 'text-[var(--text-muted)] hover:text-[var(--text-primary)]'
                          }`}
                        >
                          {formatQuarter(q)}
                        </button>
                      ))}
                    </div>
                  )}
                </div>

                <div className="relative">
                  <Search className="w-3.5 h-3.5 text-[var(--text-muted)] absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                  <input
                    type="text"
                    value={grammarSearch}
                    onChange={(e) => {
                      setGrammarSearch(e.target.value);
                      setGrammarVisibleCount(60);
                    }}
                    placeholder="搜索 #回合 / 战术 / 动捕切片..."
                    className="pl-7 pr-2.5 py-1 rounded-md bg-black/50 border border-white/15 text-[11px] text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:outline-none focus:border-[#38BDF8]/70 w-56"
                  />
                </div>
              </div>

              <div className="space-y-2">
                {filteredGrammarTrees.length === 0 ? (
                  <div className="rounded-xl border border-white/10 bg-[#0A0E18] p-10 text-center text-xs text-[var(--text-muted)]">
                    {(report.grammarTrees?.length ?? 0) === 0
                      ? `暂无运动文法推导树（请先完成 ${SPATIAL_HZ}Hz 统一空间引擎编译）`
                      : '当前筛选或搜索条件下无匹配回合'}
                  </div>
                ) : (
                  filteredGrammarTrees.slice(0, grammarVisibleCount).map((tree) => {
                    const isOpen = expandedGrammarEv === tree.eventIndex;
                    return (
                      <div
                        key={tree.eventIndex}
                        className={`rounded-xl border overflow-hidden ${
                          tree.legal
                            ? 'border-white/10 bg-white/[0.02]'
                            : 'border-[#F87171]/55 bg-[#7F1D1D]/20'
                        }`}
                      >
                        <div className="px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-2 hover:bg-white/[0.03]">
                          <button
                            type="button"
                            aria-expanded={isOpen}
                            onClick={() => setExpandedGrammarEv(isOpen ? null : tree.eventIndex)}
                            className="flex-1 flex items-center gap-2 min-w-0 text-left cursor-pointer"
                          >
                            {isOpen ? (
                              <ChevronDown className="w-3.5 h-3.5 text-[var(--text-muted)] shrink-0" />
                            ) : (
                              <ChevronRight className="w-3.5 h-3.5 text-[var(--text-muted)] shrink-0" />
                            )}
                            <span className="font-mono-code text-[11px] text-[var(--text-muted)] shrink-0">
                              EV#{tree.eventIndex} {formatQuarter(tree.quarter)} {tree.clockStr}
                            </span>
                            <span className="font-mono-code text-xs text-[var(--text-primary)] truncate">
                              {tree.summaryLine}
                            </span>
                          </button>
                          <div className="flex items-center gap-2 shrink-0">
                            <span className="font-mono-code text-[10px] text-[var(--text-muted)]">
                              {tree.activeMocapClips.length} 动捕原语
                            </span>
                            <span
                              className={`px-1.5 py-0.5 rounded text-[10px] font-mono-code font-bold ${
                                tree.legal
                                  ? 'bg-[#064E3B]/60 text-[#6EE7A8]'
                                  : 'bg-[#7F1D1D]/70 text-[#FECACA]'
                              }`}
                            >
                              {tree.legal ? 'CFG LEGAL' : 'VIOLATION'}
                            </span>
                            {onReplayEvent && (
                              <button
                                type="button"
                                disabled={!canReplayIndex(tree.eventIndex)}
                                title={
                                  canReplayIndex(tree.eventIndex)
                                    ? '在 3D 球场复现该回合'
                                    : '该回合尚未播报，暂不可提前剧透回放'
                                }
                                onClick={() => handleReplay(tree.eventIndex)}
                                className={`inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded border text-[10px] ${
                                  canReplayIndex(tree.eventIndex)
                                    ? 'border-white/15 text-[#38BDF8] hover:border-[#38BDF8] cursor-pointer'
                                    : 'border-white/5 text-[var(--text-muted)]/40 cursor-not-allowed'
                                }`}
                              >
                                <RotateCcw className="w-2.5 h-2.5" /> 3D 复现
                              </button>
                            )}
                          </div>
                        </div>
                        {isOpen && (
                          <div className="px-4 pb-3 pt-1 border-t border-white/10 bg-black/30">
                            <GrammarParseTreeNode
                              node={tree.root}
                              depth={0}
                              pathKey={`ev${tree.eventIndex}-root`}
                            />
                          </div>
                        )}
                      </div>
                    );
                  })
                )}

                {filteredGrammarTrees.length > grammarVisibleCount && (
                  <div className="flex flex-wrap items-center justify-center gap-2 py-2 text-[11px] text-[var(--text-muted)]">
                    <span>
                      显示 {Math.min(grammarVisibleCount, filteredGrammarTrees.length)} /{' '}
                      {filteredGrammarTrees.length} 回合
                    </span>
                    <button
                      type="button"
                      onClick={() => setGrammarVisibleCount((c) => c + 60)}
                      className="px-2.5 py-1 rounded-md bg-white/[0.06] hover:bg-white/[0.12] border border-white/15 text-[var(--text-primary)] cursor-pointer"
                    >
                      加载更多 60 条
                    </button>
                    <button
                      type="button"
                      onClick={() => setGrammarVisibleCount(filteredGrammarTrees.length)}
                      className="px-2.5 py-1 rounded-md bg-white/[0.04] hover:bg-white/[0.1] border border-white/10 text-[#38BDF8] cursor-pointer"
                    >
                      显示全部 ({filteredGrammarTrees.length})
                    </button>
                  </div>
                )}
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};

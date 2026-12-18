import React, { useCallback, useEffect, useId, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import {
  AlertTriangle,
  ArrowLeftRight,
  CheckCircle2,
  Download,
  FastForward,
  Flame,
  LogOut,
  Maximize2,
  Minimize2,
  Pause,
  Play,
  Radio,
  RefreshCw,
  RotateCcw,
  ShieldCheck,
  SlidersHorizontal,
  Trophy,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import type { DefenseScheme, OffenseScheme, Player, Position, Team } from '@/domain';
import { soundEngine } from '@/audio/soundEngine';
import { cn } from '@/utils/cn';
import { exportPosterPng } from '@/utils/posterExport';
import {
  simulateFullGame,
  type FullGameSimulation,
  type PlayerBoxLine,
  type SimCheckpoint,
  type SimSubstitution,
} from '@/engine/simEngine';
import { getPositionFit, getSlotEligiblePlayers } from '@/engine/tacticsFit';
import { getEraRulesProfile } from '@/engine/eraRules';
import { RAPIER_BALL_SUBSTEP_HZ } from '@/engine/rapierPhysicsWorld';
import { applyPlayoffSeriesGamePlan } from '@/engine/seasonLifecycle';
import { useGameStore } from '@/store/useGameStore';
import { Button } from '@/components/primitives/Button';
import { CustomSelect } from '@/components/primitives/CustomSelect';
import { TeamLogo } from '@/components/visuals/TeamLogo';
import { PlayerAvatar } from '@/components/visuals/PlayerAvatar';
import { PlayerCardInspectorModal } from '@/components/visuals/PlayerCard2K';
import {
  buildCardDataFromPlayer,
  getPlayerCardTheme,
  type UnifiedPlayerCardData,
} from '@/components/visuals/playerCardTheme';
import { formatMoney } from '@/domain';
import { SimCastCourt3D } from './SimCastCourt3D';
import { SimCastShotChart } from './SimCastShotChart';
import { EngineAuditDrawer } from './EngineAuditDrawer';
import { loadScultaAssets } from './scultaAssetLoader';
import { loadPbrTexturePack } from './pbrPlayerTextures';
import {
  buildDualEngineAuditReport,
  type DualEngineAuditReport,
  type Render3DFrameSample,
} from '@/engine/engineAuditLog';
import {
  SPATIAL_HZ,
  type SpatialMatchTimeline,
  type SpatialPlayerKinematicsProfile,
} from '@/engine/spatialMatchEngine';
import {
  compileSpatialMatchAsync,
  isSpatialCompileAbortError,
} from '@/worker/spatialWorkerClient';
import {
  resolvePlayerMotionPackage,
  resolveSignatureProfile,
} from './signatureProfiles';

function resolveSpatialPlayerProfile(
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
    fastRelease: sig.fastRelease,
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

interface SimCastModalProps {
  gameId?: string;
  playoffSeriesId?: string;
  onFinish: (sim: FullGameSimulation) => void;
  onClose: () => void;
}

const SPEED_OPTIONS = [
  { label: '1x', title: '直播沉浸节奏（约 2–3 秒/回合）', scale: 1.0 },
  { label: '2x', title: '流畅观赛节奏（推荐）', scale: 2.0 },
  { label: '4x', title: '快节奏连续演播', scale: 4.0 },
  { label: '12x', title: '极速连续推进', scale: 12.0 },
];

const SUB_REASON_LABELS: Record<SimSubstitution['reason'], string> = {
  rotation: '常规轮换',
  'foul-trouble': '犯规保护',
  'foul-out': '6犯毕业',
  injury: '伤病替换',
  clutch: '决胜阵容',
  'quarter-start': '节间调度',
};

const SIMCAST_LAYOUT = {
  backdrop: (cinemaMode: boolean) =>
    cn(
      'fixed inset-0 z-50 bg-[#04060A]/90 backdrop-blur-xl flex items-center justify-center',
      cinemaMode ? 'p-1 sm:p-1.5' : 'p-3 lg:p-5'
    ),
  shell: (cinemaMode: boolean) =>
    cn(
      'w-full gm-elevated flex flex-col overflow-hidden border border-[var(--border-gold)]/50 transition-[max-width,height] duration-200',
      cinemaMode ? 'max-w-[1480px] h-[calc(100vh-8px)] max-h-[calc(100vh-8px)]' : 'max-w-[1180px] max-h-[94vh]'
    ),
  header: (cinemaMode: boolean) =>
    cn(
      'bg-[#090C14]/95 border-b border-[var(--border-subtle)] flex items-center justify-between gap-3 shrink-0',
      cinemaMode ? 'px-3.5 py-1.5' : 'px-5 py-3'
    ),
  score: (cinemaMode: boolean) =>
    cn(
      'font-display font-extrabold tabular-nums text-[var(--text-primary)] text-center',
      cinemaMode ? 'text-2xl w-10' : 'text-4xl w-12'
    ),
  shotClock: (sec: number) =>
    cn(
      'px-1.5 py-0.5 rounded font-display text-base font-extrabold tabular-nums leading-none border',
      sec <= 3
        ? 'bg-[#991B1B]/80 border-[#F43F5E] text-[#FECACA] animate-pulse'
        : sec <= 6
          ? 'bg-[#78350F]/60 border-[#F59E0B]/70 text-[#FDE68A]'
          : 'bg-black/60 border-white/15 text-[#F8FAFC]'
    ),
  cinemaToggleBtn: (cinemaMode: boolean) =>
    cn(
      'h-8 px-2.5 rounded-lg inline-flex items-center gap-1.5 text-[11px] font-medium border cursor-pointer transition-colors',
      cinemaMode
        ? 'bg-[var(--accent-gold)] border-[var(--accent-gold)] text-[#05070B] font-bold'
        : 'bg-white/[0.04] border-white/15 text-[var(--text-primary)] hover:bg-white/[0.09]'
    ),
  bodyGrid: (cinemaMode: boolean) =>
    cn(
      'flex-1 min-h-0',
      cinemaMode
        ? 'flex flex-col overflow-hidden'
        : 'grid grid-cols-1 lg:grid-cols-12 overflow-y-auto lg:overflow-hidden'
    ),
  courtColumn: (cinemaMode: boolean) =>
    cinemaMode
      ? 'flex-1 min-h-0 flex flex-col px-2 pt-1.5 pb-0'
      : 'lg:col-span-7 px-4 pt-4 pb-0 flex flex-col gap-3 min-h-0 lg:overflow-y-auto border-b lg:border-b-0 lg:border-r border-[var(--border-subtle)]',
  courtCard: (cinemaMode: boolean) =>
    cn(
      'rounded-xl overflow-hidden border border-[var(--border-strong)] bg-[#070A12] w-full shadow-inner flex flex-col',
      cinemaMode ? 'flex-1 min-h-0' : 'shrink-0'
    ),
  commentaryBar: (cinemaMode: boolean, inReplay: boolean, isInjury: boolean) =>
    cn(
      'flex items-center justify-between gap-2.5 border-t shrink-0',
      cinemaMode ? 'px-3 py-1.5' : 'px-3.5 py-2.5',
      inReplay
        ? 'bg-[#082F49]/65 border-[#38BDF8]/60'
        : isInjury
          ? 'bg-[#3B0D12]/92 border-[#F06060]'
          : 'bg-[#080B13] border-[var(--border-gold)]/35'
    ),
  footerControls: (cinemaMode: boolean) =>
    cn(
      'sticky bottom-0 z-20 bg-[#0B101D]/96 backdrop-blur-md border-t border-white/10 shrink-0',
      cinemaMode ? '-mx-2 px-3 py-1.5 mt-1' : '-mx-4 px-4 pt-2 pb-2.5 mt-auto space-y-1'
    ),
  auditButton: (hasAnoms: boolean) =>
    cn(
      'h-8 px-2.5 rounded-lg inline-flex items-center gap-1.5 text-[11px] font-medium border cursor-pointer transition-colors',
      !hasAnoms
        ? 'bg-[#064E3B]/35 border-[#34D399]/45 text-[#A7F3D0] hover:bg-[#064E3B]/55'
        : 'bg-[#7F1D1D]/45 border-[#F87171]/60 text-[#FECACA] hover:bg-[#7F1D1D]/65'
    ),
  muteButton: (muted: boolean) =>
    cn(
      'h-8 w-8 rounded-lg inline-flex items-center justify-center border cursor-pointer transition-colors',
      muted
        ? 'text-[var(--text-muted)] border-white/10 hover:text-[var(--text-primary)]'
        : 'text-[var(--accent-gold-hover)] border-[var(--border-gold)]/35 bg-[var(--accent-gold-soft)]/50'
    ),
  lineupChip: (isSubIn: boolean, isActor: boolean) =>
    cn(
      'rounded px-1.5 py-1 border text-[10px] leading-tight transition-colors',
      isSubIn
        ? 'bg-[#064E3B]/55 border-[#34D399]/75 text-[#ECFDF5]'
        : isActor
          ? 'bg-[var(--accent-gold-soft)] border-[var(--border-gold)]/70 text-[var(--text-primary)]'
          : 'bg-white/[0.03] border-white/10 text-[var(--text-secondary)]'
    ),
  foulCountText: (pf: number) =>
    cn(
      'text-[9px] font-mono-code font-bold shrink-0',
      pf >= 5 ? 'text-[#FCA5A5]' : pf >= 4 ? 'text-[#FDE68A]' : 'text-[var(--text-muted)]'
    ),
  tacticToggle: (active: boolean, tone: 'danger' | 'gold' = 'gold') =>
    cn(
      'rounded-md border cursor-pointer transition-colors',
      tone === 'danger'
        ? cn(
            'px-2 py-0.5 text-[10px]',
            active
              ? 'bg-[#EB5E5E]/25 border-[#EB5E5E]/65 text-[#FECACA] font-semibold'
              : 'bg-black/40 border-white/15 text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
          )
        : cn(
            'px-2.5 py-1 text-[11px]',
            active
              ? 'bg-[var(--accent-gold-soft)] border-[var(--border-gold)] text-[var(--accent-gold-hover)]'
              : 'bg-black/40 border-white/15 text-[var(--text-secondary)]'
          )
    ),
  atoPlayButton: (active: boolean) =>
    cn(
      'px-2.5 py-1 rounded-md text-[11px] border cursor-pointer transition-colors',
      active
        ? 'bg-[var(--accent-gold)] text-[#090C12] border-[var(--accent-gold)] font-bold'
        : 'bg-black/45 border-white/12 text-[var(--text-secondary)] hover:border-[var(--border-gold)]/50'
    ),
  speedButton: (active: boolean) =>
    cn(
      'h-7 px-2 rounded-md cursor-pointer font-mono-code text-[11px] transition-colors',
      active
        ? 'bg-[var(--accent-gold-soft)] text-[var(--accent-gold-hover)] font-semibold'
        : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
    ),
  quarterCell: (isCurrentQuarter: boolean) =>
    cn(
      'py-1 px-1',
      isCurrentQuarter ? 'text-[var(--text-primary)] font-semibold' : 'text-[var(--text-secondary)]'
    ),
  pillTab: (active: boolean, hoverable = false) =>
    cn(
      'px-2 py-0.5 rounded cursor-pointer transition-colors',
      active
        ? 'bg-[var(--accent-gold)] text-[#090C12] font-bold'
        : cn('text-[var(--text-muted)]', hoverable && 'hover:text-[var(--text-primary)]')
    ),
  highlightRow: (selected: boolean) =>
    cn(
      'rounded-md px-2.5 py-2 text-xs border cursor-pointer transition-colors',
      selected
        ? 'bg-[#0C4A6E]/55 border-[#38BDF8] text-[#E0F2FE]'
        : 'bg-white/[0.03] hover:bg-white/[0.07] border-white/10 text-[var(--text-primary)]'
    ),
  pbpRow: (isCurrent: boolean, isHighlight: boolean) =>
    cn(
      'rounded-md px-2.5 py-1.5 text-xs border',
      isCurrent
        ? 'bg-[var(--accent-gold-soft)] border-[var(--border-gold)] text-[var(--text-primary)]'
        : isHighlight
          ? 'bg-white/[0.04] border-white/10 text-[var(--text-primary)]'
          : 'bg-transparent border-transparent text-[var(--text-secondary)]'
    ),
  reboundBadge: (isOffensive: boolean) =>
    cn(
      'px-1 rounded font-sans font-semibold',
      isOffensive ? 'bg-[#7C2D12]/70 text-[#FED7AA]' : 'bg-[#0C4A6E]/70 text-[#BAE6FD]'
    ),
  replayMiniButton: (active: boolean) =>
    cn(
      'px-1 py-0.2 rounded border text-[9px] font-sans cursor-pointer transition-colors',
      active
        ? 'bg-[#0C4A6E] border-[#38BDF8] text-[#E0F2FE]'
        : 'border-white/10 text-[var(--text-muted)] hover:border-[#38BDF8]/60 hover:text-[#38BDF8]'
    ),
};

interface ShotClockStore {
  subscribe: (listener: () => void) => () => void;
  getSnapshot: () => number;
  set: (next: number) => void;
}

function createShotClockStore(initial = 24): ShotClockStore {
  let value = initial;
  const listeners = new Set<() => void>();
  return {
    subscribe(listener) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    getSnapshot() {
      return value;
    },
    set(next) {
      if (next === value) return;
      value = next;
      for (const listener of listeners) listener();
    },
  };
}

/**
 * 独立订阅 24 秒进攻计时器胶囊：4x/12x 高频读秒仅重绘该 1 个节点，彻底隔离 SimCastModal 全树重渲染！
 */
const ShotClockPill: React.FC<{ store: ShotClockStore }> = React.memo(({ store }) => {
  const seconds = useSyncExternalStore(store.subscribe, store.getSnapshot);
  return (
    <div
      title="24 秒 / 前场板 14 秒进攻计时器"
      className={SIMCAST_LAYOUT.shotClock(seconds)}
    >
      {seconds}
    </div>
  );
});
ShotClockPill.displayName = 'ShotClockPill';

interface MomentumPoint {
  idx: number;
  prob: number;
  quarter: number;
  clockStr: string;
  homeScore: number;
  awayScore: number;
  leadDelta: number;
}

const MOMENTUM_SVG_W = 400;
const MOMENTUM_SVG_H = 64;
const MOMENTUM_PAD_Y = 4;
const MOMENTUM_PLOT_H = MOMENTUM_SVG_H - MOMENTUM_PAD_Y * 2;
const MOMENTUM_MID_Y = MOMENTUM_SVG_H / 2;

function momentumProbToY(prob: number): number {
  const clamped = Math.max(0, Math.min(100, prob));
  return MOMENTUM_PAD_Y + ((100 - clamped) / 100) * MOMENTUM_PLOT_H;
}

function ensureReadableChartColor(color: string, fallback: string): string {
  const match = /^#([0-9a-f]{6})$/i.exec(color.trim());
  if (!match) return color || fallback;
  const hex = match[1];
  const r = parseInt(hex.slice(0, 2), 16);
  const g = parseInt(hex.slice(2, 4), 16);
  const b = parseInt(hex.slice(4, 6), 16);
  const lum = 0.2126 * r + 0.7152 * g + 0.0722 * b;
  if (lum >= 92) return color;
  const lift = 0.48;
  const nr = Math.round(r + (255 - r) * lift);
  const ng = Math.round(g + (255 - g) * lift);
  const nb = Math.round(b + (255 - b) * lift);
  return `#${nr.toString(16).padStart(2, '0')}${ng.toString(16).padStart(2, '0')}${nb.toString(16).padStart(2, '0')}`;
}

function buildMonotoneCubicPath(pts: ReadonlyArray<{ x: number; y: number }>): string {
  const n = pts.length;
  if (n === 0) return '';
  if (n === 1) return `M 0 ${pts[0].y.toFixed(2)} L ${MOMENTUM_SVG_W} ${pts[0].y.toFixed(2)}`;
  if (n === 2) {
    return `M ${pts[0].x.toFixed(2)} ${pts[0].y.toFixed(2)} L ${pts[1].x.toFixed(2)} ${pts[1].y.toFixed(2)}`;
  }

  const dx: number[] = new Array(n - 1);
  const slopes: number[] = new Array(n - 1);
  for (let i = 0; i < n - 1; i++) {
    dx[i] = Math.max(1e-4, pts[i + 1].x - pts[i].x);
    slopes[i] = (pts[i + 1].y - pts[i].y) / dx[i];
  }

  const tangents: number[] = new Array(n);
  tangents[0] = slopes[0];
  tangents[n - 1] = slopes[n - 2];
  for (let i = 1; i < n - 1; i++) {
    const s0 = slopes[i - 1];
    const s1 = slopes[i];
    if (s0 * s1 <= 0) {
      tangents[i] = 0;
    } else {
      const avg = (s0 + s1) * 0.5;
      const limit = 3 * Math.min(Math.abs(s0), Math.abs(s1));
      tangents[i] = Math.sign(avg) * Math.min(Math.abs(avg), limit);
    }
  }

  let d = `M ${pts[0].x.toFixed(2)} ${pts[0].y.toFixed(2)}`;
  for (let i = 0; i < n - 1; i++) {
    const step = dx[i] / 3;
    const cp1x = pts[i].x + step;
    const cp1y = Math.max(MOMENTUM_PAD_Y, Math.min(MOMENTUM_SVG_H - MOMENTUM_PAD_Y, pts[i].y + tangents[i] * step));
    const cp2x = pts[i + 1].x - step;
    const cp2y = Math.max(MOMENTUM_PAD_Y, Math.min(MOMENTUM_SVG_H - MOMENTUM_PAD_Y, pts[i + 1].y - tangents[i + 1] * step));
    d += ` C ${cp1x.toFixed(2)} ${cp1y.toFixed(2)}, ${cp2x.toFixed(2)} ${cp2y.toFixed(2)}, ${pts[i + 1].x.toFixed(2)} ${pts[i + 1].y.toFixed(2)}`;
  }
  return d;
}

interface MomentumAreaChartProps {
  data: ReadonlyArray<MomentumPoint>;
  homeAbbr: string;
  awayAbbr: string;
  homeColor: string;
  awayColor: string;
}

/**
 * 零依赖原生 SVG 胜率动量图（主客队配色按 50%/0 分差中轴自动分色渐变 + 悬浮十字线与分差提示）
 */
const MomentumAreaChart: React.FC<MomentumAreaChartProps> = React.memo(
  ({ data, homeAbbr, awayAbbr, homeColor, awayColor }) => {
    const uid = useId().replace(/:/g, '');
    const [hoverIdx, setHoverIdx] = useState<number | null>(null);

    const safeHomeColor = useMemo(
      () => ensureReadableChartColor(homeColor, '#E5C158'),
      [homeColor]
    );
    const safeAwayColor = useMemo(
      () => ensureReadableChartColor(awayColor, '#38BDF8'),
      [awayColor]
    );

    const { points, linePath, areaPath } = useMemo(() => {
      if (data.length === 0) {
        return { points: [] as Array<{ x: number; y: number }>, linePath: '', areaPath: '' };
      }
      if (data.length === 1) {
        const y = momentumProbToY(data[0].prob);
        return {
          points: [{ x: MOMENTUM_SVG_W, y }],
          linePath: `M 0 ${y.toFixed(2)} L ${MOMENTUM_SVG_W} ${y.toFixed(2)}`,
          areaPath: `M 0 ${MOMENTUM_MID_Y} L 0 ${y.toFixed(2)} L ${MOMENTUM_SVG_W} ${y.toFixed(2)} L ${MOMENTUM_SVG_W} ${MOMENTUM_MID_Y} Z`,
        };
      }
      const denom = data.length - 1;
      const pts = data.map((d, i) => ({
        x: (i / denom) * MOMENTUM_SVG_W,
        y: momentumProbToY(d.prob),
      }));
      const line = buildMonotoneCubicPath(pts);
      const firstX = pts[0].x.toFixed(2);
      const lastX = pts[pts.length - 1].x.toFixed(2);
      const area = `${line} L ${lastX} ${MOMENTUM_MID_Y} L ${firstX} ${MOMENTUM_MID_Y} Z`;
      return { points: pts, linePath: line, areaPath: area };
    }, [data]);

    const handleMouseMove = useCallback(
      (e: React.MouseEvent<HTMLDivElement>) => {
        if (data.length === 0) return;
        const rect = e.currentTarget.getBoundingClientRect();
        if (rect.width <= 0) return;
        const ratio = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width));
        const idx = data.length === 1 ? 0 : Math.round(ratio * (data.length - 1));
        setHoverIdx((prev) => (prev === idx ? prev : idx));
      },
      [data.length]
    );

    const handleMouseLeave = useCallback(() => {
      setHoverIdx(null);
    }, []);

    const hoveredPoint =
      hoverIdx !== null && hoverIdx < data.length ? data[hoverIdx] : null;
    const hoveredCoord =
      hoverIdx !== null && hoverIdx < points.length ? points[hoverIdx] : null;
    const hoverPctX =
      hoveredCoord !== null ? (hoveredCoord.x / MOMENTUM_SVG_W) * 100 : 0;
    const hoverPctY =
      hoveredCoord !== null ? (hoveredCoord.y / MOMENTUM_SVG_H) * 100 : 50;

    const latestProb = data.length > 0 ? Math.round(data[data.length - 1].prob) : 50;
    const fillGradId = `simcast-mom-fill-${uid}`;
    const strokeGradId = `simcast-mom-stroke-${uid}`;

    return (
      <div
        className="relative h-[64px] w-full select-none cursor-crosshair"
        onMouseMove={handleMouseMove}
        onMouseLeave={handleMouseLeave}
      >
        <svg
          viewBox={`0 0 ${MOMENTUM_SVG_W} ${MOMENTUM_SVG_H}`}
          preserveAspectRatio="none"
          width="100%"
          height="100%"
          role="img"
          aria-label={`实时胜率动量曲线：${homeAbbr} ${latestProb}%，${awayAbbr} ${100 - latestProb}%`}
          className="block w-full h-full overflow-visible"
        >
          <defs>
            <linearGradient
              id={fillGradId}
              x1="0"
              y1={MOMENTUM_PAD_Y}
              x2="0"
              y2={MOMENTUM_SVG_H - MOMENTUM_PAD_Y}
              gradientUnits="userSpaceOnUse"
            >
              <stop offset="0%" stopColor={safeHomeColor} stopOpacity={0.36} />
              <stop offset="50%" stopColor={safeHomeColor} stopOpacity={0.05} />
              <stop offset="50%" stopColor={safeAwayColor} stopOpacity={0.05} />
              <stop offset="100%" stopColor={safeAwayColor} stopOpacity={0.36} />
            </linearGradient>
            <linearGradient
              id={strokeGradId}
              x1="0"
              y1={MOMENTUM_PAD_Y}
              x2="0"
              y2={MOMENTUM_SVG_H - MOMENTUM_PAD_Y}
              gradientUnits="userSpaceOnUse"
            >
              <stop offset="0%" stopColor={safeHomeColor} />
              <stop offset="50%" stopColor={safeHomeColor} />
              <stop offset="50%" stopColor={safeAwayColor} />
              <stop offset="100%" stopColor={safeAwayColor} />
            </linearGradient>
          </defs>

          {/* 50% 胜率 / 0 分差中轴虚线 */}
          <line
            x1={0}
            y1={MOMENTUM_MID_Y}
            x2={MOMENTUM_SVG_W}
            y2={MOMENTUM_MID_Y}
            stroke="rgba(255,255,255,0.18)"
            strokeDasharray="3 3"
            strokeWidth={1}
            vectorEffect="non-scaling-stroke"
          />

          {areaPath && <path d={areaPath} fill={`url(#${fillGradId})`} />}
          {linePath && (
            <path
              d={linePath}
              fill="none"
              stroke={`url(#${strokeGradId})`}
              strokeWidth={1.75}
              strokeLinejoin="round"
              strokeLinecap="round"
              vectorEffect="non-scaling-stroke"
            />
          )}
        </svg>

        {hoveredPoint && hoveredCoord && (
          <>
            <div
              className="pointer-events-none absolute top-0 bottom-0 w-px bg-white/35"
              style={{ left: `${hoverPctX}%` }}
            />
            <div
              className="pointer-events-none absolute w-2 h-2 rounded-full border border-[#070A12] -translate-x-1/2 -translate-y-1/2"
              style={{
                left: `${hoverPctX}%`,
                top: `${hoverPctY}%`,
                backgroundColor: hoveredPoint.prob >= 50 ? safeHomeColor : safeAwayColor,
                boxShadow: `0 0 6px ${hoveredPoint.prob >= 50 ? safeHomeColor : safeAwayColor}`,
              }}
            />
            <div
              className="pointer-events-none absolute top-0.5 z-20 rounded-md bg-[#090D18]/95 border border-white/15 px-2 py-0.5 text-[10px] font-mono-code tabular-nums text-[var(--text-primary)] whitespace-nowrap shadow-lg"
              style={
                hoverPctX > 55
                  ? { right: `${Math.min(Math.max(100 - hoverPctX + 2, 2), 62)}%` }
                  : { left: `${Math.min(Math.max(hoverPctX + 2, 2), 62)}%` }
              }
            >
              <span className="text-[var(--accent-gold)] mr-1.5">
                {hoveredPoint.quarter <= 4 ? `Q${hoveredPoint.quarter}` : `OT${hoveredPoint.quarter - 4}`}{' '}
                {hoveredPoint.clockStr}
              </span>
              <span className="font-semibold">
                {hoveredPoint.leadDelta > 0
                  ? `${homeAbbr} +${hoveredPoint.leadDelta}`
                  : hoveredPoint.leadDelta < 0
                    ? `${awayAbbr} +${Math.abs(hoveredPoint.leadDelta)}`
                    : '平分'}
              </span>
              <span className="text-[var(--text-muted)] ml-1.5">
                ({hoveredPoint.awayScore}-{hoveredPoint.homeScore} · {homeAbbr} {Math.round(hoveredPoint.prob)}%)
              </span>
            </div>
          </>
        )}
      </div>
    );
  }
);
MomentumAreaChart.displayName = 'MomentumAreaChart';

interface TeamLineScoreStats {
  fgm: number;
  fga: number;
  tpm: number;
  tpa: number;
  reb: number;
  ast: number;
  stl: number;
  blk: number;
}

interface SimCastLineScoreTableProps {
  awayTeam: Team;
  homeTeam: Team;
  homeQ: number[];
  awayQ: number[];
  stats: { home: TeamLineScoreStats; away: TeamLineScoreStats };
  displayedAwayScore: number;
  displayedHomeScore: number;
  currentQuarter: number;
  isFinished: boolean;
}

const SimCastLineScoreTable: React.FC<SimCastLineScoreTableProps> = React.memo(
  ({
    awayTeam,
    homeTeam,
    homeQ,
    awayQ,
    stats,
    displayedAwayScore,
    displayedHomeScore,
    currentQuarter,
    isFinished,
  }) => (
    <div className="rounded-lg bg-[var(--bg-deep)]/90 border border-[var(--border-subtle)] px-2.5 py-2 text-[10px] font-mono-code tabular-nums">
      <table className="w-full text-right border-collapse">
        <thead>
          <tr className="text-[var(--text-muted)] border-b border-white/10">
            <th className="text-left py-0.5 font-sans font-semibold">球队分节</th>
            {homeQ.map((_, qi) => (
              <th key={qi} className="py-0.5 px-1">
                {qi < 4 ? `Q${qi + 1}` : `OT${qi - 3}`}
              </th>
            ))}
            <th className="py-0.5 px-1 text-[var(--accent-gold-hover)]">总</th>
            <th className="py-0.5 pl-1.5">投篮%</th>
            <th className="py-0.5 pl-1.5">三分</th>
            <th className="py-0.5 pl-1.5">板/助</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-white/5">
          {[
            {
              team: awayTeam,
              qs: awayQ,
              tot: displayedAwayScore,
              st: stats.away,
            },
            {
              team: homeTeam,
              qs: homeQ,
              tot: displayedHomeScore,
              st: stats.home,
            },
          ].map((r) => {
            const fgPct = r.st.fga > 0 ? Math.round((r.st.fgm / r.st.fga) * 100) : 0;
            return (
              <tr key={r.team.id}>
                <td className="text-left py-1 font-bold text-[var(--text-primary)] flex items-center gap-1.5">
                  <span
                    className="w-2 h-2 rounded-full shrink-0"
                    style={{ backgroundColor: r.team.colors.primary }}
                  />
                  <span>{r.team.abbr}</span>
                </td>
                {r.qs.map((val, qi) => (
                  <td
                    key={qi}
                    className={SIMCAST_LAYOUT.quarterCell(
                      qi === currentQuarter - 1 && !isFinished
                    )}
                  >
                    {val}
                  </td>
                ))}
                <td className="py-1 px-1 font-bold text-[var(--accent-gold-hover)]">{r.tot}</td>
                <td className="py-1 pl-1.5 text-[var(--text-primary)]">{fgPct}%</td>
                <td className="py-1 pl-1.5 text-[var(--text-secondary)]">
                  {r.st.tpm}/{r.st.tpa}
                </td>
                <td className="py-1 pl-1.5 text-[var(--text-secondary)]">
                  {r.st.reb}/{r.st.ast}
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  )
);
SimCastLineScoreTable.displayName = 'SimCastLineScoreTable';

interface SimCastBoxScorePanelProps {
  boxViewMode: 'compact' | 'full';
  awayTeam: Team;
  homeTeam: Team;
  awayTop: PlayerBoxLine[];
  homeTop: PlayerBoxLine[];
  awayBoxSorted: PlayerBoxLine[];
  homeBoxSorted: PlayerBoxLine[];
  staminaSnap: Record<string, number> | undefined;
  players: Record<string, Player>;
}

const SimCastBoxScorePanel: React.FC<SimCastBoxScorePanelProps> = React.memo(
  ({
    boxViewMode,
    awayTeam,
    homeTeam,
    awayTop,
    homeTop,
    awayBoxSorted,
    homeBoxSorted,
    staminaSnap,
    players,
  }) => {
    const getStamina = (pid: string): number => {
      if (staminaSnap && staminaSnap[pid] !== undefined) {
        return staminaSnap[pid];
      }
      const baseFatigue = players[pid]?.fatigue ?? 18;
      return Math.max(52, Math.round(100 - baseFatigue * 0.48));
    };

    if (boxViewMode === 'compact') {
      return (
        <div className="grid grid-cols-2 gap-2">
          {[
            { label: awayTeam.name, color: awayTeam.colors.primary, list: awayTop },
            { label: homeTeam.name, color: homeTeam.colors.primary, list: homeTop },
          ].map((side) => (
            <div
              key={side.label}
              className="rounded-lg bg-[var(--bg-deep)]/85 border border-[var(--border-subtle)] p-2.5"
            >
              <div className="flex items-center gap-1.5 text-[11px] font-semibold text-[var(--text-primary)] mb-1.5">
                <span className="w-2 h-2 rounded-full" style={{ backgroundColor: side.color }} />
                <span>{side.label} 核心数据</span>
              </div>
              <div className="space-y-1 text-[11px]">
                {side.list.map((p) => (
                  <div key={p.playerId} className="flex items-center justify-between gap-1 tabular-nums">
                    <span className="text-[var(--text-secondary)] truncate">{p.name}</span>
                    <span className="font-mono-code text-[var(--text-primary)] shrink-0">
                      <strong className="text-[var(--accent-gold-hover)]">{p.pts}</strong>分
                    </span>
                  </div>
                ))}
              </div>
            </div>
          ))}
        </div>
      );
    }

    return (
      <div className="rounded-lg bg-[var(--bg-deep)]/90 border border-[var(--border-subtle)] p-2 max-h-[220px] overflow-y-auto space-y-2 text-[10px]">
        {[
          { team: awayTeam, list: awayBoxSorted },
          { team: homeTeam, list: homeBoxSorted },
        ].map((grp) => (
          <div key={grp.team.id}>
            <div className="font-semibold text-[var(--accent-gold-hover)] mb-1">{grp.team.name} 全队技术统计</div>
            <table className="w-full text-right border-collapse tabular-nums">
              <thead>
                <tr className="text-[var(--text-muted)] border-b border-white/10">
                  <th className="text-left py-0.5">球员</th>
                  <th className="py-0.5">分</th>
                  <th className="py-0.5">板</th>
                  <th className="py-0.5">助</th>
                  <th className="py-0.5">投篮</th>
                  <th className="py-0.5">三分</th>
                  <th className="py-0.5">犯</th>
                  <th className="py-0.5">体能</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-white/5">
                {grp.list.map((p) => {
                  const stam = getStamina(p.playerId);
                  return (
                    <tr key={p.playerId}>
                      <td className="text-left py-0.5 text-[var(--text-primary)] truncate max-w-[90px]">{p.name}</td>
                      <td className="font-bold text-[var(--accent-gold-hover)]">{p.pts}</td>
                      <td className="text-[var(--text-secondary)]">{p.reb}</td>
                      <td className="text-[var(--text-secondary)]">{p.ast}</td>
                      <td className="text-[var(--text-secondary)]">{p.fgm}-{p.fga}</td>
                      <td className="text-[var(--text-secondary)]">{p.tpm}-{p.tpa}</td>
                      <td className={(p.pf ?? 0) >= 6 ? 'text-[#F06060] font-bold' : (p.pf ?? 0) >= 4 ? 'text-[#FDE68A]' : 'text-[var(--text-muted)]'}>
                        {(p.pf ?? 0) >= 6 ? '6犯' : (p.pf ?? 0)}
                      </td>
                      <td className={stam < 55 ? 'text-[#FCA5A5]' : 'text-[#6EE7A8]'}>
                        {stam}%
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        ))}
      </div>
    );
  }
);
SimCastBoxScorePanel.displayName = 'SimCastBoxScorePanel';

/**
 * NBA 2K SimCast Live 虚拟播报模拟室（支持常规赛 + 季后赛逐场播报 + 暂停实时重算剩余回合！）
 */
export const SimCastModal: React.FC<SimCastModalProps> = ({
  gameId,
  playoffSeriesId,
  onFinish,
  onClose,
}) => {
  const league = useGameStore((s) => s.league);
  const soundMuted = useGameStore((s) => s.soundMuted);
  const toggleSoundMute = useGameStore((s) => s.toggleSoundMute);
  const openPlayer = useGameStore((s) => s.openPlayer);
  const updateOffenseScheme = useGameStore((s) => s.updateOffenseScheme);
  const updateDefenseScheme = useGameStore((s) => s.updateDefenseScheme);
  const toggleDoubleTeamStar = useGameStore((s) => s.toggleDoubleTeamStar);
  const setStartingLineupSlot = useGameStore((s) => s.setStartingLineupSlot);

  // 解析主客队（常规赛或季后赛单场）
  const matchup = useMemo(() => {
    if (playoffSeriesId) {
      const s = league.playoffs?.series.find((x) => x.id === playoffSeriesId);
      if (!s) return null;
      const gameNo = s.higherWins + s.lowerWins + 1;
      const higherIsHome = [1, 2, 5, 7].includes(gameNo);
      const homeId = higherIsHome ? s.higherSeedId : s.lowerSeedId;
      const awayId = higherIsHome ? s.lowerSeedId : s.higherSeedId;
      return {
        id: `${s.id}-g${gameNo}`,
        homeId,
        awayId,
        badge: `季后赛 G${gameNo} · 系列赛 ${s.higherWins}-${s.lowerWins}`,
      };
    }
    const g = league.schedule.find((x) => x.id === gameId);
    if (!g) return null;
    return {
      id: g.id,
      homeId: g.homeTeamId,
      awayId: g.awayTeamId,
      date: g.date,
      badge: '2K SIMCAST LIVE',
    };
  }, [gameId, playoffSeriesId, league.playoffs, league.schedule]);

  const homeTeam = matchup ? league.teams[matchup.homeId] : undefined;
  const awayTeam = matchup ? league.teams[matchup.awayId] : undefined;

  // 共享赛前休息天数回血函数（与 runQuickSim / 按周推进口径 100% 同步，首次开赛与暂停重算共用）
  const recoverRosterForRest = useCallback(
    (
      list: Array<(typeof league.players)[string]>,
      currentDateStr: string
    ) => {
      let restDays = 0;
      if (matchup && 'date' in matchup && matchup.date) {
        const t1 = Date.parse(`${currentDateStr}T00:00:00Z`);
        const t2 = Date.parse(`${matchup.date}T00:00:00Z`);
        if (!Number.isNaN(t1) && !Number.isNaN(t2)) {
          restDays = Math.max(0, Math.floor((t2 - t1) / 86_400_000) - 1);
        }
      }
      return restDays > 0
        ? list.map((p) => ({ ...p, fatigue: Math.max(4, p.fatigue - restDays * 5) }))
        : list;
    },
    [matchup]
  );

  const [simulation, setSimulation] = useState<FullGameSimulation | null>(() => {
    if (!matchup || !homeTeam || !awayTeam) return null;
    const playoffSeries = playoffSeriesId
      ? league.playoffs?.series.find((x) => x.id === playoffSeriesId)
      : undefined;
    const homeRoster = recoverRosterForRest(
      Object.values(league.players).filter((p) => p.teamId === homeTeam.id),
      league.currentDate
    );
    const awayRoster = recoverRosterForRest(
      Object.values(league.players).filter((p) => p.teamId === awayTeam.id),
      league.currentDate
    );
    const effectiveHome =
      playoffSeries?.userGamePlan && homeTeam.id === league.userTeamId
        ? applyPlayoffSeriesGamePlan(homeTeam, homeRoster, playoffSeries.userGamePlan)
        : homeTeam;
    const effectiveAway =
      playoffSeries?.userGamePlan && awayTeam.id === league.userTeamId
        ? applyPlayoffSeriesGamePlan(awayTeam, awayRoster, playoffSeries.userGamePlan)
        : awayTeam;
    const fixedSeed =
      typeof window !== 'undefined' &&
      typeof (window as unknown as { __SIMCAST_FIXED_SEED__?: number }).__SIMCAST_FIXED_SEED__ ===
        'number'
        ? (window as unknown as { __SIMCAST_FIXED_SEED__: number }).__SIMCAST_FIXED_SEED__
        : Date.now() % 100000;
    return simulateFullGame(
      matchup.id,
      effectiveHome,
      effectiveAway,
      homeRoster,
      awayRoster,
      fixedSeed,
      undefined,
      league.seasonYear
    );
  });

  const serializeUserTactics = (t: typeof league.teams[string]['tactics']) =>
    JSON.stringify({
      offenseScheme: t.offenseScheme,
      defenseScheme: t.defenseScheme,
      offenseFocus: t.offenseFocus,
      defenseFocus: t.defenseFocus,
      startingLineup: t.startingLineup,
      stopperId: t.defensiveMatchup.stopperId,
      doubleTeamStar: t.defensiveMatchup.doubleTeamStar,
    });

  const [cursor, setCursor] = useState(0);
  // 物理命中同步游标：只有 3D 球入网/打铁/封盖/生断发生的一瞬才翻比分与揭晓解说，彻底杜绝提前剧透！
  const [revealedCursor, setRevealedCursor] = useState(-1);
  // 24 秒进攻计时器独立外置轻量 store：高频 4x/12x 读秒仅更新 ShotClockPill，绝不触发 SimCastModal 全树重渲染！
  const shotClockStoreRef = useRef<ShotClockStore | null>(null);
  if (shotClockStoreRef.current === null) {
    shotClockStoreRef.current = createShotClockStore(24);
  }
  const [playing, setPlaying] = useState(true);
  const [speedIdx, setSpeedIdx] = useState(1);
  const [timeoutOpen, setTimeoutOpen] = useState(false);
  const [timeoutsUsed, setTimeoutsUsed] = useState(0);
  const [atoPlayCall, setAtoPlayCall] = useState<
    NonNullable<SimCheckpoint['atoPlayCall']>
  >('auto');
  const [intentionalFoulEnabled, setIntentionalFoulEnabled] = useState(false);
  // 仅在开赛挂载时与每次成功应用临场调整后更新快照，绝不在二次打开暂停板时覆盖导致“未更改”误报！
  const [tacticSnapshot, setTacticSnapshot] = useState<string>(() => {
    const ut = league.teams[league.userTeamId];
    return ut ? serializeUserTactics(ut.tactics) : '';
  });
  const [boxViewMode, setBoxViewMode] = useState<'compact' | 'full'>('compact');
  const [feedTab, setFeedTab] = useState<'pbp' | 'shotchart' | 'highlights'>('pbp');
  const [replayEventIdx, setReplayEventIdx] = useState<number | null>(null);
  const [replayNonce, setReplayNonce] = useState(0);
  const [finalPossessionDone, setFinalPossessionDone] = useState(false);
  const [inspectedMvpCard, setInspectedMvpCard] = useState<UnifiedPlayerCardData | null>(null);
  const handleCloseMvpCard = useCallback(() => setInspectedMvpCard(null), []);
  const [cameraCycleSignal, setCameraCycleSignal] = useState(0);
  const [cinemaMode, setCinemaMode] = useState(false);
  const handleToggleCinemaMode = useCallback(() => {
    setCinemaMode((v) => !v);
  }, []);
  const handleAuditSeekEvent = useCallback((eventIndex: number) => {
    setReplayEventIdx(null);
    setPlaying(false);
    setCursor(Math.max(0, eventIndex));
    setRevealedCursor(Math.max(-1, eventIndex - 1));
  }, []);
  const [tacticToast, setTacticToast] = useState<string | null>(null);
  // 中途退出状态机：未终场时点击关闭或按 Esc 必须暂停并弹出二次确认，彻底杜绝静默丢弃或静默提交！
  const [exitConfirmOpen, setExitConfirmOpen] = useState(false);
  // 双引擎可审计逐时刻空间日志资产缓冲（ref 存放全量采样帧零高频重渲染，仅在异常数变化时更新顶栏徽标）
  const [auditDrawerOpen, setAuditDrawerOpen] = useState(false);
  const [auditRenderAnomalies, setAuditRenderAnomalies] = useState(0);
  const auditSamplesRef = useRef<Render3DFrameSample[]>([]);
  const wasPlayingBeforeAuditRef = useRef(false);
  const wasPlayingBeforeExitRef = useRef(false);
  const wasPlayingBeforeReplayRef = useRef(false);
  const lastFt1AudioIdxRef = useRef<number>(-1);
  const lastAnkleAudioIdxRef = useRef<number>(-1);
  // 同步防连点锁（useRef 避免 React 异步 state 批处理期间被双击重复结算季后赛）
  const committedRef = useRef(false);
  // 记录打开暂停板前的全局战术快照，若玩家未点「应用临场调整」而直接收起/继续播报，自动无损回滚避免污染全局 Store
  const preTimeoutTacticsRef = useRef<typeof league.teams[string]['tactics'] | null>(null);
  const toastTimerRef = useRef<number | null>(null);
  const lastAudioIdxRef = useRef<number>(-1);
  const lastWhistleAtRef = useRef<number>(0);
  const appliedIntentionalFoulRef = useRef<boolean>(false);
  const buzzerPlayedForSimRef = useRef<FullGameSimulation | null>(null);
  const MAX_TIMEOUTS = 3;

  const restoreUnappliedTimeoutTactics = useCallback(() => {
    const backup = preTimeoutTacticsRef.current;
    if (!backup) return;
    preTimeoutTacticsRef.current = null;
    useGameStore.setState((s) => {
      const tid = s.league.userTeamId;
      const curTeam = s.league.teams[tid];
      if (!curTeam) return s;
      return {
        league: {
          ...s.league,
          teams: {
            ...s.league.teams,
            [tid]: { ...curTeam, tactics: backup },
          },
        },
      };
    });
  }, []);

  const cancelTimeoutDraft = useCallback(() => {
    restoreUnappliedTimeoutTactics();
    setAtoPlayCall('auto');
    setIntentionalFoulEnabled(appliedIntentionalFoulRef.current);
  }, [restoreUnappliedTimeoutTactics]);

  const showToast = (msg: string, durationMs = 3500) => {
    if (toastTimerRef.current !== null) {
      window.clearTimeout(toastTimerRef.current);
    }
    setTacticToast(msg);
    toastTimerRef.current = window.setTimeout(() => {
      setTacticToast(null);
      toastTimerRef.current = null;
    }, durationMs);
  };

  useEffect(() => {
    return () => {
      restoreUnappliedTimeoutTactics();
      if (toastTimerRef.current !== null) {
        window.clearTimeout(toastTimerRef.current);
      }
    };
  }, [restoreUnappliedTimeoutTactics]);

  // 进播报室即并行按需懒加载 Sculta 18 个 GLB 资产与 6 张 PBR 贴图（Rapier3D WASM 与 60Hz 空间时间轴编译已全量卸载至后台 Web Worker，主线程零阻塞！）
  useEffect(() => {
    void loadScultaAssets();
    void loadPbrTexturePack();
  }, []);

  // FM 行业标准：在后台 Web Worker 中初始化 Rapier3D WASM 并异步编译 60Hz 权威空间时间轴（仅依赖 homeTeam.id，防止主队暂停改草稿触发全量重编与大屏剧透！）
  const homeTeamId = homeTeam?.id;
  const [spatialCompileState, setSpatialCompileState] = useState<{
    sim: FullGameSimulation;
    homeTeamId: string;
    timeline: SpatialMatchTimeline;
  } | null>(null);

  useEffect(() => {
    if (!simulation || !homeTeamId) return;
    const controller = new AbortController();
    void compileSpatialMatchAsync(simulation, homeTeamId, resolveSpatialPlayerProfile, {
      signal: controller.signal,
    })
      .then((res) => {
        if (controller.signal.aborted) return;
        setSpatialCompileState({
          sim: simulation,
          homeTeamId,
          timeline: res.timeline,
        });
      })
      .catch((err) => {
        if (controller.signal.aborted || isSpatialCompileAbortError(err)) return;
        console.error('[SimCastModal] Failed to compile spatial match timeline:', err);
      });
    return () => {
      controller.abort();
    };
  }, [simulation, homeTeamId]);

  const spatialMatch =
    spatialCompileState &&
    spatialCompileState.sim === simulation &&
    spatialCompileState.homeTeamId === homeTeamId
      ? spatialCompileState.timeline
      : null;
  const syncedSimulation = spatialMatch?.syncedSim ?? simulation;

  const totalEvents = syncedSimulation?.events.length ?? 0;
  // 等最后一攻完整播完刷网/抢板/庆祝（onPossessionComplete）或主动「跳至终场」后才进入终场定格，绝不半空截断绝杀！
  const isFinished =
    totalEvents > 0 &&
    cursor >= totalEvents - 1 &&
    revealedCursor >= totalEvents - 1 &&
    finalPossessionDone;

  // 稳定高频回调引用的同步快照 refs（避免 playing / cursor / replayEventIdx 变化使 SimCastShotChart & SimCastCourt3D 回调失稳）
  const replayEventIdxRef = useRef<number | null>(replayEventIdx);
  replayEventIdxRef.current = replayEventIdx;
  const cursorRef = useRef(cursor);
  cursorRef.current = cursor;
  const revealedCursorRef = useRef(revealedCursor);
  revealedCursorRef.current = revealedCursor;
  const playingRef = useRef(playing);
  playingRef.current = playing;
  const isFinishedRef = useRef(isFinished);
  isFinishedRef.current = isFinished;

  const handleToggleMute = useCallback(() => {
    toggleSoundMute();
  }, [toggleSoundMute]);

  const handleStartReplay = useCallback(
    (targetIdx: number) => {
      if (!syncedSimulation || syncedSimulation.events.length === 0) return;
      // 严防未应用的暂停草稿战术与 ATO/故意犯规草稿泄漏！
      cancelTimeoutDraft();
      const maxAllowed = isFinishedRef.current
        ? syncedSimulation.events.length - 1
        : Math.max(
            0,
            Math.min(
              syncedSimulation.events.length - 1,
              Math.max(cursorRef.current, revealedCursorRef.current)
            )
          );
      const clamped = Math.max(0, Math.min(maxAllowed, targetIdx));
      if (replayEventIdxRef.current === null) {
        wasPlayingBeforeReplayRef.current = playingRef.current;
      }
      setTimeoutOpen(false);
      setReplayEventIdx(clamped);
      setReplayNonce((n) => n + 1);
      setPlaying(true);
    },
    [syncedSimulation, cancelTimeoutDraft]
  );

  // 审计抽屉点击「3D 复现」原子接管：关闭抽屉并保留打开抽屉前的真实播放态，严禁被 auditDrawer 的 playing=false 误覆盖！
  const handleReplayFromAudit = useCallback(
    (targetIdx: number) => {
      if (!syncedSimulation || syncedSimulation.events.length === 0) return;
      cancelTimeoutDraft();
      const maxAllowed = isFinished
        ? syncedSimulation.events.length - 1
        : Math.max(0, Math.min(syncedSimulation.events.length - 1, revealedCursor));
      if (!isFinished && targetIdx > maxAllowed) {
        showToast('该回合尚未播报，无法提前剧透回放', 2600);
        return;
      }
      const clamped = Math.max(0, Math.min(syncedSimulation.events.length - 1, targetIdx));
      if (replayEventIdx === null) {
        wasPlayingBeforeReplayRef.current = wasPlayingBeforeAuditRef.current;
      }
      setAuditDrawerOpen(false);
      setTimeoutOpen(false);
      setReplayEventIdx(clamped);
      setReplayNonce((n) => n + 1);
      setPlaying(true);
    },
    [syncedSimulation, isFinished, revealedCursor, replayEventIdx, cancelTimeoutDraft]
  );

  const handleShotClockTick = useCallback((seconds: number) => {
    // 回放历史回合时不覆盖顶部直播进攻计时器！
    if (replayEventIdxRef.current !== null) return;
    shotClockStoreRef.current?.set(seconds);
  }, []);

  const handleExitReplay = useCallback(() => {
    if (replayEventIdx === null) return;
    setReplayEventIdx(null);
    // 终场后退出回放不再递增 replayNonce（防止把 3D 大屏比分倒退回 preScore）
    if (!isFinished) {
      setReplayNonce((n) => n + 1);
    }
    setPlaying(!isFinished && wasPlayingBeforeReplayRef.current);
  }, [replayEventIdx, isFinished]);

  // 3D 物理命中瞬间同步回调：翻比分、更新技术统计、精准同步刷网/暴扣/砸筐/大帽/生断/观众欢呼音效（含空间声像定位）！
  const handlePlayImpact = useCallback(
    (eventIndex: number) => {
      if (!syncedSimulation) return;
      const inReplay = replayEventIdx !== null;
      if (!inReplay) {
        setRevealedCursor((prev) => Math.max(prev, eventIndex));
      }
      if ((inReplay || speedIdx <= 2) && (inReplay || lastAudioIdxRef.current !== eventIndex)) {
        if (!inReplay) lastAudioIdxRef.current = eventIndex;
        const ev = syncedSimulation.events[eventIndex];
        if (ev) {
          const pan = Math.max(-0.85, Math.min(0.85, ((ev.courtX ?? 50) - 50) / 50));
          if (ev.type === 'dunk') {
            soundEngine.playRimDunk(pan);
            soundEngine.playCrowdRoar(0.95);
          } else if (ev.type === 'block') {
            soundEngine.playBlockSwat(pan);
            soundEngine.playCrowdRoar(0.8);
          } else if (ev.type === 'steal') {
            soundEngine.playStealPoke(pan);
          } else if (ev.type === 'three-make') {
            soundEngine.playSwish(pan);
            if ((ev.runPoints ?? 0) >= 8) {
              soundEngine.playMomentumOrgan();
              soundEngine.playCrowdRoar(0.92);
            } else if (ev.isHighlight || (ev.runPoints ?? 0) >= 6 || (ev.quarter >= 4 && ev.secondsRemaining <= 180)) {
              soundEngine.playCrowdRoar(0.85);
            }
          } else if (ev.type === 'mid-make' || ev.type === 'layup-make') {
            soundEngine.playSwish(pan);
            if ((ev.runPoints ?? 0) >= 8) {
              soundEngine.playMomentumOrgan();
              soundEngine.playCrowdRoar(0.75);
            } else if (ev.isHighlight) {
              soundEngine.playCrowdRoar(0.62);
            }
          } else if (ev.type === 'free-throws') {
            const ft2 = ev.ftResults ? ev.ftResults[1] : (ev.points > 0 ? 1 : 0);
            if (ft2 === 1) soundEngine.playSwish(pan);
            else soundEngine.playRimClank(pan);
          } else if (ev.type === 'three-miss' || ev.type === 'two-miss') {
            soundEngine.playRimClank(pan);
          }
        }
      }
    },
    [syncedSimulation, speedIdx, replayEventIdx]
  );

  const handleFoulWhistle = useCallback(
    (_eventIndex: number) => {
      const now = performance.now();
      // 允许同一回合内先死球开球哨、后投篮犯规哨（240ms 防抖代替按回合硬去重）
      if (replayEventIdx !== null || (speedIdx <= 2 && now - lastWhistleAtRef.current > 240)) {
        lastWhistleAtRef.current = now;
        soundEngine.playWhistle();
      }
    },
    [speedIdx, replayEventIdx]
  );

  const handleAnkleBreak = useCallback(
    (eventIndex: number) => {
      if (replayEventIdx !== null || (speedIdx <= 2 && lastAnkleAudioIdxRef.current !== eventIndex)) {
        if (replayEventIdx === null) lastAnkleAudioIdxRef.current = eventIndex;
        soundEngine.playSneakerSqueak();
      }
    },
    [speedIdx, replayEventIdx]
  );

  const handleFreeThrowShot = useCallback(
    (eventIndex: number, made: boolean) => {
      if (replayEventIdx !== null || (speedIdx <= 2 && lastFt1AudioIdxRef.current !== eventIndex)) {
        if (replayEventIdx === null) lastFt1AudioIdxRef.current = eventIndex;
        if (made) soundEngine.playSwish();
        else soundEngine.playRimClank();
      }
    },
    [speedIdx, replayEventIdx]
  );

  // 3D 回合完整收尾（含抢板/落球）后零停顿无缝衔接下一回合；若在回放态则优雅切回直播！
  const handlePossessionComplete = useCallback(
    (eventIndex: number) => {
      if (!syncedSimulation) return;
      if (replayEventIdx !== null) {
        handleExitReplay();
        return;
      }
      const maxIdx = syncedSimulation.events.length - 1;
      setRevealedCursor((prev) => Math.max(prev, eventIndex));
      if (eventIndex >= maxIdx) {
        setFinalPossessionDone(true);
        setPlaying(false);
        return;
      }
      setCursor((prev) => {
        const next = prev === eventIndex ? Math.min(maxIdx, prev + 1) : prev;
        if (next !== prev && speedIdx <= 1) {
          soundEngine.playDribbleBounce(0.065);
        }
        return next;
      });
    },
    [syncedSimulation, replayEventIdx, handleExitReplay, speedIdx]
  );

  // 自然终场蜂鸣器（等最后一攻完成入网/抢板动画后再响；回放旧回合时不干扰播放状态！）
  useEffect(() => {
    if (!syncedSimulation || !isFinished) return;
    if (playing && replayEventIdx === null) setPlaying(false);
    if (buzzerPlayedForSimRef.current !== syncedSimulation) {
      buzzerPlayedForSimRef.current = syncedSimulation;
      soundEngine.playBuzzer();
    }
  }, [isFinished, playing, syncedSimulation, replayEventIdx]);

  // 性能优化：单场仅预计算 1 次逐回合增量快照数组（含精确出场秒数），播报期间 20x 速查 liveBox 降至 O(1) 零全量重算！
  const { boxSnapshots, secPlayedSnapshots } = useMemo(() => {
    if (!syncedSimulation) {
      return {
        boxSnapshots: [] as Array<Record<string, PlayerBoxLine>>,
        secPlayedSnapshots: [] as Array<Record<string, number>>,
      };
    }
    const running: Record<string, PlayerBoxLine> = {};
    const secPlayed: Record<string, number> = {};
    for (const [pid, line] of Object.entries(syncedSimulation.finalBoxScore)) {
      running[pid] = {
        ...line,
        minutesPlayed: 0,
        pts: 0,
        reb: 0,
        ast: 0,
        stl: 0,
        blk: 0,
        fgm: 0,
        fga: 0,
        tpm: 0,
        tpa: 0,
        ftm: 0,
        fta: 0,
        pf: 0,
      };
      secPlayed[pid] = 0;
    }

    const snapshots: Array<Record<string, PlayerBoxLine>> = new Array(syncedSimulation.events.length);
    const secSnapshots: Array<Record<string, number>> = new Array(syncedSimulation.events.length);
    for (let i = 0; i < syncedSimulation.events.length; i++) {
      const ev = syncedSimulation.events[i];
      if (ev.onCourtIds && ev.elapsedSeconds) {
        for (const pid of ev.onCourtIds) {
          if (secPlayed[pid] !== undefined) secPlayed[pid] += ev.elapsedSeconds;
        }
      }
      const actor = running[ev.actorId];
      if (actor) {
        const nextActor = { ...actor, pts: actor.pts + ev.points };
        if (ev.type === 'three-make') {
          nextActor.fgm += 1;
          nextActor.fga += 1;
          nextActor.tpm += 1;
          nextActor.tpa += 1;
        } else if (ev.type === 'three-miss') {
          nextActor.fga += 1;
          nextActor.tpa += 1;
        } else if (ev.type === 'dunk' || ev.type === 'layup-make' || ev.type === 'mid-make') {
          nextActor.fgm += 1;
          nextActor.fga += 1;
        } else if (ev.type === 'two-miss' || ev.type === 'block') {
          nextActor.fga += 1;
        } else if (ev.type === 'free-throws') {
          nextActor.ftm += ev.ftMade ?? ev.points;
          nextActor.fta += ev.ftAttempted ?? 2;
        }
        running[ev.actorId] = nextActor;
      }
      if (ev.assistPlayerId && running[ev.assistPlayerId]) {
        running[ev.assistPlayerId] = {
          ...running[ev.assistPlayerId],
          ast: running[ev.assistPlayerId].ast + 1,
        };
      }
      if (ev.reboundPlayerId && running[ev.reboundPlayerId]) {
        running[ev.reboundPlayerId] = {
          ...running[ev.reboundPlayerId],
          reb: running[ev.reboundPlayerId].reb + 1,
        };
      }
      if (ev.stealPlayerId && running[ev.stealPlayerId]) {
        running[ev.stealPlayerId] = {
          ...running[ev.stealPlayerId],
          stl: running[ev.stealPlayerId].stl + 1,
        };
      }
      if (ev.blockPlayerId && running[ev.blockPlayerId]) {
        running[ev.blockPlayerId] = {
          ...running[ev.blockPlayerId],
          blk: running[ev.blockPlayerId].blk + 1,
        };
      }
      if (ev.foulPlayerId && running[ev.foulPlayerId]) {
        running[ev.foulPlayerId] = {
          ...running[ev.foulPlayerId],
          pf: (running[ev.foulPlayerId].pf ?? 0) + 1,
        };
      }

      const snap: Record<string, PlayerBoxLine> = {};
      for (const pid of Object.keys(running)) {
        const rawSec = secPlayed[pid] ?? 0;
        const mins = rawSec > 0 ? Math.max(1, Math.round(rawSec / 60)) : 0;
        snap[pid] =
          running[pid].minutesPlayed === mins
            ? running[pid]
            : { ...running[pid], minutesPlayed: mins };
      }
      snapshots[i] = snap;
      secSnapshots[i] = { ...secPlayed };
    }
    return { boxSnapshots: snapshots, secPlayedSnapshots: secSnapshots };
  }, [syncedSimulation]);

  const effectiveStatCursor = Math.min(cursor, Math.max(0, revealedCursor));
  const liveBox = useMemo(() => {
    if (!syncedSimulation || boxSnapshots.length === 0) return {};
    if (revealedCursor < 0) {
      // 首回合尚未出手命中前展示全员 0 分开局面板
      const zeroMap: Record<string, PlayerBoxLine> = {};
      for (const [pid, line] of Object.entries(syncedSimulation.finalBoxScore)) {
        zeroMap[pid] = {
          ...line,
          minutesPlayed: 0,
          pts: 0,
          reb: 0,
          ast: 0,
          stl: 0,
          blk: 0,
          fgm: 0,
          fga: 0,
          tpm: 0,
          tpa: 0,
          ftm: 0,
          fta: 0,
          pf: 0,
        };
      }
      return zeroMap;
    }
    const safeIdx = Math.max(0, Math.min(effectiveStatCursor, boxSnapshots.length - 1));
    return boxSnapshots[safeIdx] ?? {};
  }, [syncedSimulation, boxSnapshots, effectiveStatCursor, revealedCursor]);

  const { homeTop, awayTop, homeBoxSorted, awayBoxSorted } = useMemo(() => {
    if (!homeTeam || !awayTeam) {
      return {
        homeTop: [] as PlayerBoxLine[],
        awayTop: [] as PlayerBoxLine[],
        homeBoxSorted: [] as PlayerBoxLine[],
        awayBoxSorted: [] as PlayerBoxLine[],
      };
    }
    const list = Object.values(liveBox);
    const homeSorted = list
      .filter((b) => b.teamId === homeTeam.id)
      .sort((a, b) => b.pts - a.pts);
    const awaySorted = list
      .filter((b) => b.teamId === awayTeam.id)
      .sort((a, b) => b.pts - a.pts);
    return {
      homeTop: homeSorted.slice(0, 5),
      awayTop: awaySorted.slice(0, 5),
      homeBoxSorted: homeSorted,
      awayBoxSorted: awaySorted,
    };
  }, [liveBox, homeTeam, awayTeam]);

  const fullMomentumPoints = useMemo(() => {
    if (!syncedSimulation) return [] as MomentumPoint[];
    return syncedSimulation.events.map((e) => ({
      idx: e.index,
      prob: e.homeWinProb,
      quarter: e.quarter,
      clockStr: e.clockStr,
      homeScore: e.homeScore,
      awayScore: e.awayScore,
      leadDelta: e.homeScore - e.awayScore,
    }));
  }, [syncedSimulation]);

  // 严格遵守 React Rules of Hooks：所有 useMemo 必须在条件 return 之前调用！
  const safeCurrentEvent = syncedSimulation
    ? (syncedSimulation.events[cursor] ?? syncedSimulation.events[0])
    : undefined;
  const isCurrentRevealed =
    Boolean(safeCurrentEvent) &&
    (isFinished || revealedCursor >= (safeCurrentEvent?.index ?? 0));
  const feedEnd = isCurrentRevealed ? cursor : cursor - 1;

  const revealedEvents = useMemo(() => {
    if (!syncedSimulation || feedEnd < 0) return [];
    return syncedSimulation.events.slice(0, feedEnd + 1);
  }, [syncedSimulation, feedEnd]);

  const highlightEvents = useMemo(() => {
    return revealedEvents
      .filter(
        (e) =>
          e.isHighlight ||
          e.type === 'dunk' ||
          e.type === 'block' ||
          e.type === 'steal' ||
          (e.type === 'three-make' && e.quarter >= 4 && e.secondsRemaining <= 180)
      )
      .slice()
      .reverse();
  }, [revealedEvents]);

  // 实时无剧透分节得分牌（Q1-Q4 + OT）与双方团队投篮命中率/篮板/助攻统计
  const liveLineScore = useMemo(() => {
    const qCount = Math.max(4, safeCurrentEvent?.quarter ?? 4);
    const homeQ = Array.from({ length: qCount }, () => 0);
    const awayQ = Array.from({ length: qCount }, () => 0);
    const stats = {
      home: { fgm: 0, fga: 0, tpm: 0, tpa: 0, reb: 0, ast: 0, stl: 0, blk: 0 },
      away: { fgm: 0, fga: 0, tpm: 0, tpa: 0, reb: 0, ast: 0, stl: 0, blk: 0 },
    };
    if (!homeTeam) return { homeQ, awayQ, stats };
    for (const ev of revealedEvents) {
      const qi = Math.max(0, Math.min(qCount - 1, ev.quarter - 1));
      if (ev.points > 0) {
        if (ev.offenseTeamId === homeTeam.id) homeQ[qi] += ev.points;
        else awayQ[qi] += ev.points;
      }
    }
    for (const b of Object.values(liveBox)) {
      const side = b.teamId === homeTeam.id ? stats.home : stats.away;
      side.fgm += b.fgm;
      side.fga += b.fga;
      side.tpm += b.tpm;
      side.tpa += b.tpa;
      side.reb += b.reb;
      side.ast += b.ast;
      side.stl += b.stl;
      side.blk += b.blk;
    }
    return { homeQ, awayQ, stats };
  }, [revealedEvents, liveBox, homeTeam, safeCurrentEvent?.quarter]);

  const momentumData = useMemo(() => {
    if (feedEnd < 0 || fullMomentumPoints.length === 0) {
      return [] as MomentumPoint[];
    }
    const out: MomentumPoint[] = [];
    const maxI = Math.min(feedEnd, fullMomentumPoints.length - 1);
    for (let i = 0; i <= maxI; i += 3) {
      out.push(fullMomentumPoints[i]);
    }
    if (maxI >= 0 && maxI % 3 !== 0) {
      out.push(fullMomentumPoints[maxI]);
    }
    return out;
  }, [fullMomentumPoints, feedEnd]);

  const latestVisibleStaminaSnap = useMemo(() => {
    if (!syncedSimulation || feedEnd < 0) return undefined;
    for (let i = Math.min(feedEnd, syncedSimulation.events.length - 1); i >= 0; i--) {
      if (syncedSimulation.events[i]?.staminaSnapshot) {
        return syncedSimulation.events[i].staminaSnapshot;
      }
    }
    return undefined;
  }, [syncedSimulation, feedEnd]);

  const handleCompleteAndExit = useCallback(() => {
    restoreUnappliedTimeoutTactics();
    setExitConfirmOpen(false);
    if (syncedSimulation && !committedRef.current) {
      committedRef.current = true;
      onFinish(syncedSimulation);
    }
    onClose();
  }, [syncedSimulation, restoreUnappliedTimeoutTactics, onFinish, onClose]);

  const handleAbandonWithoutSaving = useCallback(() => {
    restoreUnappliedTimeoutTactics();
    setExitConfirmOpen(false);
    useGameStore.setState({
      lastNotice: '已放弃本次虚拟播报（未写入胜负战绩、技术统计与体能消耗，可随时重新开赛）',
    });
    onClose();
  }, [restoreUnappliedTimeoutTactics, onClose]);

  const handleRequestExit = useCallback(() => {
    if (isFinished) {
      handleCompleteAndExit();
      return;
    }
    if (exitConfirmOpen) return;
    wasPlayingBeforeExitRef.current = playing;
    setPlaying(false);
    setExitConfirmOpen(true);
  }, [isFinished, exitConfirmOpen, playing, handleCompleteAndExit]);

  const handleCancelExit = useCallback(() => {
    setExitConfirmOpen(false);
    if (!timeoutOpen && !auditDrawerOpen && wasPlayingBeforeExitRef.current) {
      setPlaying(true);
    }
  }, [timeoutOpen, auditDrawerOpen]);

  // 懒计算双引擎审计报告：仅当用户实际打开审计抽屉（auditDrawerOpen === true）时才构建完整报告，正常观赛零全量审计开销！
  const auditReport = useMemo<DualEngineAuditReport | null>(() => {
    if (!auditDrawerOpen || !syncedSimulation) return null;
    return buildDualEngineAuditReport(
      syncedSimulation,
      [...auditSamplesRef.current],
      spatialMatch ?? undefined
    );
  }, [auditDrawerOpen, syncedSimulation, spatialMatch]);

  // 接收 3D 渲染引擎逐时刻全 10 人空间采样帧 + 出手释放校验帧（保留全部释放帧 + 最近 600 条周期帧）
  const handleAuditSample = useCallback((sample: Render3DFrameSample) => {
    const buf = auditSamplesRef.current;
    buf.push(sample);
    if (buf.length > 900) {
      // 保留所有关键出手释放校验帧，按时间裁剪最旧的常规周期采样帧
      const trimmed: Render3DFrameSample[] = [];
      let periodicKept = 0;
      for (let i = buf.length - 1; i >= 0; i--) {
        const s = buf[i];
        if (
          s.releaseAudit !== undefined ||
          s.boundsAnomalies.length > 0 ||
          (s.physicsAnomalies?.length ?? 0) > 0
        ) {
          trimmed.push(s);
        } else if (periodicKept < 520) {
          trimmed.push(s);
          periodicKept += 1;
        }
      }
      trimmed.reverse();
      auditSamplesRef.current = trimmed;
    }
    const newAnoms =
      sample.boundsAnomalies.length +
      (sample.physicsAnomalies?.length ?? 0) +
      (sample.releaseAudit ? sample.releaseAudit.anomalies.length : 0);
    if (sample.releaseAudit !== undefined || newAnoms > 0 || buf.length % 12 === 0) {
      let renderAnoms = 0;
      for (const s of auditSamplesRef.current) {
        if (s.releaseAudit !== undefined) {
          renderAnoms += s.releaseAudit.anomalies.length;
        }
        renderAnoms += s.boundsAnomalies.length + (s.physicsAnomalies?.length ?? 0);
      }
      setAuditRenderAnomalies(renderAnoms);
    }
  }, []);

  const handleOpenAuditDrawer = useCallback(() => {
    if (!syncedSimulation) return;
    wasPlayingBeforeAuditRef.current = playing;
    setPlaying(false);
    setAuditDrawerOpen(true);
  }, [syncedSimulation, playing]);

  const handleCloseAuditDrawer = useCallback(() => {
    setAuditDrawerOpen(false);
    if (
      !exitConfirmOpen &&
      !timeoutOpen &&
      (replayEventIdx !== null || !isFinished) &&
      wasPlayingBeforeAuditRef.current
    ) {
      setPlaying(true);
    }
  }, [exitConfirmOpen, timeoutOpen, replayEventIdx, isFinished]);

  // 全局广播室快捷键：Esc 分层关闭 / Space 暂停继续 / 1-4 倍速 / C 切机位 / R 慢镜回放 / M 静音
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (target && ['INPUT', 'TEXTAREA', 'SELECT'].includes(target.tagName)) return;
      const st = useGameStore.getState();
      if (st.commandPaletteOpen || st.drawerStack.length > 0 || inspectedMvpCard) return;

      if (e.key === 'Escape') {
        e.preventDefault();
        if (auditDrawerOpen) {
          handleCloseAuditDrawer();
        } else if (replayEventIdx !== null) {
          handleExitReplay();
        } else if (exitConfirmOpen) {
          handleCancelExit();
        } else if (timeoutOpen) {
          cancelTimeoutDraft();
          setTimeoutOpen(false);
        } else if (isFinished) {
          handleCompleteAndExit();
        } else {
          handleRequestExit();
        }
        return;
      }

      if (auditDrawerOpen || exitConfirmOpen || timeoutOpen) return;

      if (e.key === ' ' && (!isFinished || replayEventIdx !== null)) {
        e.preventDefault();
        setPlaying((p) => !p);
      } else if (e.key === '1' || e.key === '2' || e.key === '3' || e.key === '4') {
        setSpeedIdx(Number(e.key) - 1);
      } else if (e.key === 'c' || e.key === 'C') {
        setCameraCycleSignal((n) => n + 1);
      } else if (e.key === 'f' || e.key === 'F') {
        setCinemaMode((v) => !v);
      } else if (e.key === 'm' || e.key === 'M') {
        handleToggleMute();
      } else if (e.key === 'r' || e.key === 'R') {
        if (replayEventIdx !== null) {
          handleExitReplay();
        } else if (feedEnd >= 0) {
          handleStartReplay(feedEnd);
        }
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [
    auditDrawerOpen,
    replayEventIdx,
    exitConfirmOpen,
    timeoutOpen,
    inspectedMvpCard,
    isFinished,
    feedEnd,
    handleCloseAuditDrawer,
    handleExitReplay,
    handleStartReplay,
    handleToggleMute,
    handleCancelExit,
    handleCompleteAndExit,
    handleRequestExit,
    cancelTimeoutDraft,
  ]);

  if (!syncedSimulation || !homeTeam || !awayTeam || !matchup || !safeCurrentEvent) return null;

  const currentEvent = safeCurrentEvent;
  const courtEvent =
    replayEventIdx !== null
      ? (syncedSimulation.events[replayEventIdx] ?? currentEvent)
      : currentEvent;
  const courtEventQuarterLabel =
    courtEvent.quarter <= 4 ? `Q${courtEvent.quarter}` : `OT${courtEvent.quarter - 4}`;
  const isCourtRevealed = replayEventIdx !== null ? true : isCurrentRevealed;
  const displayedHomeScore = isCurrentRevealed
    ? currentEvent.homeScore
    : (currentEvent.preHomeScore ?? (cursor > 0 ? syncedSimulation.events[cursor - 1].homeScore : 0));
  const displayedAwayScore = isCurrentRevealed
    ? currentEvent.awayScore
    : (currentEvent.preAwayScore ?? (cursor > 0 ? syncedSimulation.events[cursor - 1].awayScore : 0));
  const visibleFeed =
    feedEnd >= 0 ? syncedSimulation.events.slice(Math.max(0, feedEnd - 16), feedEnd + 1).reverse() : [];

  // 查找截至某个回合游标的最近体能快照（彻底消除伤病回合无快照导致重置满血或泄露终场体能的问题）
  const getLatestStaminaSnapshot = (upToIdx: number): Record<string, number> | undefined => {
    for (let i = Math.min(upToIdx, syncedSimulation.events.length - 1); i >= 0; i--) {
      if (syncedSimulation.events[i]?.staminaSnapshot) {
        return syncedSimulation.events[i].staminaSnapshot;
      }
    }
    return undefined;
  };
  const getDisplayedStamina = (pid: string): number => {
    if (latestVisibleStaminaSnap && latestVisibleStaminaSnap[pid] !== undefined) {
      return latestVisibleStaminaSnap[pid];
    }
    const baseFatigue = league.players[pid]?.fatigue ?? 18;
    return Math.max(52, Math.round(100 - baseFatigue * 0.48));
  };

  // 暂停修改战术并实时从当前已结算断点重算剩余所有回合（锁定单场手感 + 单场最多 3 次暂停 + 未改动战术且对手未起势禁止白刷种子！）
  const handleApplyLiveAdjustment = () => {
    const freshLeague = useGameStore.getState().league;
    const curUserTeam = freshLeague.teams[freshLeague.userTeamId];
    const currentSnap = curUserTeam ? serializeUserTactics(curUserTeam.tactics) : '';

    if (timeoutsUsed >= MAX_TIMEOUTS) {
      cancelTimeoutDraft();
      setTimeoutOpen(false);
      setPlaying(true);
      showToast(`⚠️ 本场临场暂停额度（${MAX_TIMEOUTS} 次）已用尽，不可继续中断重演。`, 3500);
      return;
    }

    // 锚定到最近一个已揭晓完成的回合（若在回合中途出手前叫暂停，则立刻以新战术重打当前回合，杜绝提前剧透未落地旧回合！）
    const anchorIdx = isCurrentRevealed ? cursor : cursor - 1;
    if (anchorIdx >= syncedSimulation.events.length - 1) {
      cancelTimeoutDraft();
      setTimeoutOpen(false);
      setPlaying(true);
      showToast('终场最后一攻已落定，无法再执行临场暂停重演。', 3000);
      return;
    }
    const anchorEvent = anchorIdx >= 0 ? syncedSimulation.events[anchorIdx] : undefined;

    const curMomentum = anchorEvent?.momentum ?? 0;
    const oppHotMomentum =
      (homeTeam.id === league.userTeamId && curMomentum <= -22) ||
      (awayTeam.id === league.userTeamId && curMomentum >= 22);

    const intentionalFoulChanged = intentionalFoulEnabled !== appliedIntentionalFoulRef.current;
    const hasCoachingDirective = atoPlayCall !== 'auto' || intentionalFoulChanged;
    if (
      tacticSnapshot &&
      currentSnap === tacticSnapshot &&
      !oppHotMomentum &&
      !hasCoachingDirective
    ) {
      preTimeoutTacticsRef.current = null;
      setTimeoutOpen(false);
      setPlaying(true);
      showToast('战术与场上阵容未作任何更改且对手未起势，已直接恢复播报（不消耗暂停）', 3200);
      return;
    }

    const playoffSeries = playoffSeriesId
      ? freshLeague.playoffs?.series.find((x) => x.id === playoffSeriesId)
      : undefined;
    const rawHome = freshLeague.teams[homeTeam.id];
    const rawAway = freshLeague.teams[awayTeam.id];
    const homeRoster = recoverRosterForRest(
      Object.values(freshLeague.players).filter((p) => p.teamId === rawHome.id),
      freshLeague.currentDate
    );
    const awayRoster = recoverRosterForRest(
      Object.values(freshLeague.players).filter((p) => p.teamId === rawAway.id),
      freshLeague.currentDate
    );
    const applyPlayoffPlanPreservingLiveTactics = (
      rawTeam: typeof rawHome,
      roster: typeof homeRoster
    ) => {
      if (!playoffSeries?.userGamePlan || rawTeam.id !== freshLeague.userTeamId) {
        return rawTeam;
      }
      // 保留季后赛体能/轮换倾斜，但绝不覆盖教练在本次临场暂停中刚刚修改的攻防体系与双人包夹部署！
      const planned = applyPlayoffSeriesGamePlan(rawTeam, roster, playoffSeries.userGamePlan);
      return {
        ...planned,
        tactics: {
          ...planned.tactics,
          offenseScheme: rawTeam.tactics.offenseScheme,
          defenseScheme: rawTeam.tactics.defenseScheme,
          defenseFocus: rawTeam.tactics.defenseFocus,
          startingLineup: rawTeam.tactics.startingLineup,
          defensiveMatchup: {
            ...planned.tactics.defensiveMatchup,
            doubleTeamStar: rawTeam.tactics.defensiveMatchup.doubleTeamStar,
          },
        },
      };
    };
    const curHome = applyPlayoffPlanPreservingLiveTactics(rawHome, homeRoster);
    const curAway = applyPlayoffPlanPreservingLiveTactics(rawAway, awayRoster);

    const pastEvents = anchorIdx >= 0 ? syncedSimulation.events.slice(0, anchorIdx + 1) : [];
    const qHome = [0, 0, 0, 0];
    const qAway = [0, 0, 0, 0];
    for (const ev of pastEvents) {
      while (qHome.length < ev.quarter) {
        qHome.push(0);
        qAway.push(0);
      }
      if (ev.points > 0) {
        if (ev.offenseTeamId === curHome.id) qHome[ev.quarter - 1] += ev.points;
        else qAway[ev.quarter - 1] += ev.points;
      }
    }

    const snap = anchorIdx >= 0 ? getLatestStaminaSnapshot(anchorIdx) : undefined;
    const staminaSoFar: Record<string, number> = {};
    for (const p of [...homeRoster, ...awayRoster]) {
      staminaSoFar[p.id] =
        snap?.[p.id] ?? Math.max(52, Math.round(100 - p.fatigue * 0.48));
    }

    const pastInjuredIds = Array.from(
      new Set(pastEvents.filter((ev) => ev.type === 'injury').map((ev) => ev.actorId))
    );
    const pastInjuries = syncedSimulation.newInjuries.filter((inj) =>
      pastInjuredIds.includes(inj.playerId)
    );

    const checkpointBox = anchorIdx >= 0 ? (boxSnapshots[anchorIdx] ?? {}) : {};
    const checkpointSecPlayed = anchorIdx >= 0 ? (secPlayedSnapshots[anchorIdx] ?? {}) : {};
    const checkpoint: SimCheckpoint = {
      quarter: anchorEvent?.quarter ?? 1,
      secondsRemaining: anchorEvent?.secondsRemaining ?? 720,
      homeScore: anchorEvent?.homeScore ?? 0,
      awayScore: anchorEvent?.awayScore ?? 0,
      quarterScores: { home: qHome, away: qAway },
      pastEvents,
      boxSoFar: checkpointBox,
      staminaSoFar,
      secondsPlayedSoFar: checkpointSecPlayed,
      homeNightVariance: syncedSimulation.homeNightVariance,
      awayNightVariance: syncedSimulation.awayNightVariance,
      injuredInGameIds: pastInjuredIds,
      pastInjuries,
      momentumSoFar: curMomentum,
      dampenMomentumOnTimeout: oppHotMomentum,
      atoPlayCall: atoPlayCall !== 'auto' ? atoPlayCall : undefined,
      atoTeamId: atoPlayCall !== 'auto' ? freshLeague.userTeamId : undefined,
      intentionalFoulTeamId: intentionalFoulEnabled ? freshLeague.userTeamId : undefined,
    };

    const reSimmed = simulateFullGame(
      matchup.id,
      curHome,
      curAway,
      homeRoster,
      awayRoster,
      (matchup.id.length * 997 + (anchorIdx + 1) * 73 + (anchorEvent?.homeScore ?? 0) * 13 + (timeoutsUsed + 1) * 31) % 100000,
      checkpoint,
      league.seasonYear
    );

    const nextCursor = Math.min(Math.max(0, reSimmed.events.length - 1), anchorIdx + 1);
    preTimeoutTacticsRef.current = null;
    // 裁剪暂停断点之后的旧 3D 审计采样帧，确保审计资产严格对应最新推演分支
    const keptSamples = auditSamplesRef.current.filter((s) => s.eventIndex <= anchorIdx);
    auditSamplesRef.current = keptSamples;
    let keptAnoms = 0;
    for (const s of keptSamples) {
      if (s.releaseAudit !== undefined) {
        keptAnoms += s.releaseAudit.anomalies.length;
      }
      keptAnoms += s.boundsAnomalies.length + (s.physicsAnomalies?.length ?? 0);
    }
    setAuditRenderAnomalies(keptAnoms);
    // 重置断点后的音效去重锚点，确保新分支的同索引回合完整播报刷网/暴扣/罚球音效！
    lastAudioIdxRef.current = anchorIdx;
    lastFt1AudioIdxRef.current = anchorIdx;
    lastAnkleAudioIdxRef.current = anchorIdx;
    appliedIntentionalFoulRef.current = intentionalFoulEnabled;
    setSimulation(reSimmed);
    setFinalPossessionDone(false);
    setCursor(nextCursor);
    setRevealedCursor(anchorIdx);
    shotClockStoreRef.current?.set(reSimmed.events[nextCursor]?.shotClockStart ?? 24);
    const nextUsed = timeoutsUsed + 1;
    const atoLabelMap: Record<NonNullable<SimCheckpoint['atoPlayCall']>, string> = {
      auto: '',
      'iso-star': '核心单打 ISO',
      'pnr-mismatch': '高位挡拆点名错位',
      'elevator-three': '电梯门外线三分',
      'post-seal': '低位背身要位',
    };
    const atoTag = atoPlayCall !== 'auto' ? ` · ATO「${atoLabelMap[atoPlayCall]}」` : '';
    const foulTag = intentionalFoulChanged
      ? intentionalFoulEnabled
        ? ' · 开启末节故意犯规'
        : ' · 关闭末节故意犯规'
      : '';
    setTimeoutsUsed(nextUsed);
    setTacticSnapshot(currentSnap);
    setAtoPlayCall('auto');
    setTimeoutOpen(false);
    setPlaying(true);
    soundEngine.playWhistle();
    if (atoPlayCall !== 'auto') {
      soundEngine.playMomentumOrgan();
    }
    showToast(
      oppHotMomentum
        ? `✓ 止血暂停生效（${nextUsed}/${MAX_TIMEOUTS}${atoTag}${foulTag}）！已强制打断对手 70% 攻击势头`
        : `✓ 临场部署生效（暂停 ${nextUsed}/${MAX_TIMEOUTS}${atoTag}${foulTag}）！剩余回合已实时重演`,
      4200
    );
  };

  const quarterLabel =
    currentEvent.quarter <= 4 ? `Q${currentEvent.quarter}` : `OT${currentEvent.quarter - 4}`;

  const userTeam = league.teams[league.userTeamId];
  const userInGame = homeTeam.id === league.userTeamId || awayTeam.id === league.userTeamId;
  const displayedEventForHud = isCurrentRevealed
    ? currentEvent
    : (cursor > 0 ? syncedSimulation.events[cursor - 1] : currentEvent);
  const hudUnlocked = revealedCursor >= 0;
  const displayedWinProb = hudUnlocked ? displayedEventForHud.homeWinProb : 50;
  const liveMomentum = hudUnlocked ? (displayedEventForHud.momentum ?? 0) : 0;
  const liveRunTeamId = hudUnlocked ? displayedEventForHud.runTeamId : undefined;
  const liveRunPoints = hudUnlocked ? (displayedEventForHud.runPoints ?? 0) : 0;
  const liveHomeFouls = hudUnlocked ? (displayedEventForHud.homeQuarterFouls ?? 0) : 0;
  const liveAwayFouls = hudUnlocked ? (displayedEventForHud.awayQuarterFouls ?? 0) : 0;
  const liveHomeBonus = hudUnlocked ? Boolean(displayedEventForHud.homeInBonus) : false;
  const liveAwayBonus = hudUnlocked ? Boolean(displayedEventForHud.awayInBonus) : false;
  const liveTakeovers = hudUnlocked ? (displayedEventForHud.activeTakeovers ?? []) : [];
  const canCallTimeout = !isFinished && revealedCursor < totalEvents - 1;
  const oppOnRun =
    userInGame &&
    ((homeTeam.id === league.userTeamId && liveMomentum <= -28) ||
      (awayTeam.id === league.userTeamId && liveMomentum >= 28));

  return (
    <div className={SIMCAST_LAYOUT.backdrop(cinemaMode)} data-testid="simcast-modal">
      <div className={SIMCAST_LAYOUT.shell(cinemaMode)}>
        {/* 1. ESPN / NBA 2K 直播记分牌顶栏（影院模式下自动收紧高度，让出最大 3D 视口！） */}
        <header className={SIMCAST_LAYOUT.header(cinemaMode)}>
          <div className="flex items-center gap-2 text-xs">
            <span className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded bg-[#EB5E5E]/20 border border-[#EB5E5E]/45 text-[#FCA5A5] font-semibold">
              <Radio className="w-3 h-3 animate-pulse" />
              {isFinished ? 'FINAL · 终场' : matchup.badge}
            </span>
          </div>

          <div className="flex items-center gap-4 sm:gap-6">
            <div className="flex items-center gap-2.5 text-right">
              <div>
                <div className="text-xs font-semibold text-[var(--text-primary)]">
                  {awayTeam.city}
                  {awayTeam.name}
                </div>
                {!cinemaMode && (
                  <div className="text-[10px] text-[var(--text-muted)] flex items-center justify-end gap-1.5">
                    <span>客队 · {awayTeam.wins}-{awayTeam.losses}</span>
                    <span className="font-mono-code text-[9px] text-[var(--text-secondary)]">
                      犯规 {liveAwayFouls}
                    </span>
                    {liveAwayBonus && (
                      <span className="px-1 rounded bg-[#EAB33D]/25 border border-[#EAB33D]/60 text-[#FEF08A] font-mono-code font-bold text-[9px]">
                        BONUS
                      </span>
                    )}
                  </div>
                )}
              </div>
              <TeamLogo
                abbr={awayTeam.abbr}
                name={awayTeam.name}
                primaryColor={awayTeam.colors.primary}
                size={cinemaMode ? 'sm' : 'md'}
              />
              <div className={SIMCAST_LAYOUT.score(cinemaMode)}>{displayedAwayScore}</div>
            </div>

            <div className="px-3 py-1 rounded-lg bg-[var(--bg-deep)] border border-[var(--border-gold)]/45 text-center min-w-[92px] flex items-center justify-center gap-2">
              <div>
                <div className="font-display text-xs font-bold text-[var(--accent-gold)] leading-tight">
                  {isFinished ? 'FINAL' : quarterLabel}
                </div>
                <div className="font-mono-code text-xs text-[var(--text-primary)] tabular-nums">
                  {isFinished ? '00:00' : currentEvent.clockStr}
                </div>
              </div>
              {!isFinished && shotClockStoreRef.current && (
                <ShotClockPill store={shotClockStoreRef.current} />
              )}
            </div>

            <div className="flex items-center gap-2.5 text-left">
              <div className={SIMCAST_LAYOUT.score(cinemaMode)}>{displayedHomeScore}</div>
              <TeamLogo
                abbr={homeTeam.abbr}
                name={homeTeam.name}
                primaryColor={homeTeam.colors.primary}
                size={cinemaMode ? 'sm' : 'md'}
              />
              <div>
                <div className="text-xs font-semibold text-[var(--text-primary)]">
                  {homeTeam.city}
                  {homeTeam.name}
                </div>
                {!cinemaMode && (
                  <div className="text-[10px] text-[var(--text-muted)] flex items-center gap-1.5">
                    <span>主队 · {homeTeam.wins}-{homeTeam.losses}</span>
                    <span className="font-mono-code text-[9px] text-[var(--text-secondary)]">
                      犯规 {liveHomeFouls}
                    </span>
                    {liveHomeBonus && (
                      <span className="px-1 rounded bg-[#EAB33D]/25 border border-[#EAB33D]/60 text-[#FEF08A] font-mono-code font-bold text-[9px]">
                        BONUS
                      </span>
                    )}
                  </div>
                )}
              </div>
            </div>
          </div>

          <div className="flex items-center gap-1.5">
            <button
              type="button"
              data-testid="simcast-header-cinema-btn"
              onClick={() => {
                if (timeoutOpen) {
                  cancelTimeoutDraft();
                  setTimeoutOpen(false);
                }
                handleToggleCinemaMode();
              }}
              title={cinemaMode ? '退出影院模式，恢复双栏数据台 (F)' : '进入影院模式，放大 3D 赛场舞台 (F)'}
              className={SIMCAST_LAYOUT.cinemaToggleBtn(cinemaMode)}
            >
              {cinemaMode ? <Minimize2 className="w-3.5 h-3.5" /> : <Maximize2 className="w-3.5 h-3.5" />}
              <span className="hidden md:inline">{cinemaMode ? '双栏视图' : '影院模式'}</span>
            </button>
            {(() => {
              const totalAuditAnoms = auditReport
                ? auditReport.summary.simAnomalies + auditReport.summary.render3DAnomalies
                : auditRenderAnomalies;
              return (
                <button
                  type="button"
                  onClick={handleOpenAuditDrawer}
                  title={`打开 FM 级统一 ${SPATIAL_HZ}Hz 权威引擎 100% 全出手可审计日志中心（支持导出 JSON / JSONL 资产）`}
                  className={SIMCAST_LAYOUT.auditButton(totalAuditAnoms > 0)}
                >
                  <ShieldCheck className="w-3.5 h-3.5 shrink-0" />
                  <span className="hidden md:inline">引擎审计</span>
                  <span className="font-mono-code text-[10px] tabular-nums">
                    {totalAuditAnoms === 0 ? '0异常' : `${totalAuditAnoms}异常`}
                  </span>
                </button>
              );
            })()}
            <button
              type="button"
              onClick={handleToggleMute}
              aria-label={soundMuted ? '开启赛场音效' : '静音赛场音效'}
              title={soundMuted ? '开启赛场音效 (M)' : '静音赛场音效 (M)'}
              className={SIMCAST_LAYOUT.muteButton(soundMuted)}
            >
              {soundMuted ? <VolumeX className="w-4 h-4" /> : <Volume2 className="w-4 h-4" />}
            </button>
            <button
              type="button"
              onClick={handleRequestExit}
              aria-label="关闭模拟室"
              title={isFinished ? '保存赛果并关闭模拟室' : '退出虚拟播报（选择继续、速算保存或放弃）'}
              className="h-8 px-2.5 rounded-lg inline-flex items-center gap-1 text-xs text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--surface-hover)] border border-transparent hover:border-white/10 cursor-pointer transition-colors"
            >
              <X className="w-4 h-4" />
              <span className="hidden sm:inline">{isFinished ? '保存关闭' : '退出'}</span>
            </button>
          </div>
        </header>

        {/* 2. 主体舞台：标准模式为双栏工作台；影院模式全幅展开 3D 舞台并收起右侧数据栏 */}
        <div className={SIMCAST_LAYOUT.bodyGrid(cinemaMode)}>
          <div className={SIMCAST_LAYOUT.courtColumn(cinemaMode)}>
            {!cinemaMode && (
              <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] px-1">
                <span className="text-[var(--text-secondary)] truncate">
                  战术博弈：<strong className="text-[var(--accent-gold-hover)]">{syncedSimulation.matchupSummary}</strong>
                </span>
                <div className="flex items-center gap-3 font-mono-code shrink-0 tabular-nums">
                  <span className={currentEvent.awayAvgStamina < 58 ? 'text-[#F06060]' : 'text-[#3FD085]'}>
                    {awayTeam.abbr}体能 {currentEvent.awayAvgStamina}%
                  </span>
                  <span className={currentEvent.homeAvgStamina < 58 ? 'text-[#F06060]' : 'text-[#3FD085]'}>
                    {homeTeam.abbr}体能 {currentEvent.homeAvgStamina}%
                  </span>
                </div>
              </div>
            )}

            {tacticToast && !cinemaMode && (
              <div className="rounded-lg bg-[#3FD085]/15 border border-[#3FD085]/40 px-3 py-1.5 text-xs text-[#A7F3D0]">
                {tacticToast}
              </div>
            )}

            {/* 实时 Three.js 3D 动态赛场播报监视器 + 底部独立解说条（影院模式下 flex-1 吃满全幅高度！） */}
            <div className={SIMCAST_LAYOUT.courtCard(cinemaMode)}>
              <div className={cinemaMode ? 'flex-1 min-h-0 w-full' : 'w-full'}>
                {spatialMatch ? (
                  <SimCastCourt3D
                    event={courtEvent}
                    spatialPossession={spatialMatch.possessions[courtEvent.index]}
                    homeTeam={homeTeam}
                    awayTeam={awayTeam}
                    seasonYear={league.seasonYear}
                    playing={
                      playing &&
                      !exitConfirmOpen &&
                      !auditDrawerOpen &&
                      (replayEventIdx !== null || !isFinished)
                    }
                    timeScale={replayEventIdx !== null ? 0.85 : SPEED_OPTIONS[speedIdx].scale}
                    awayGrade={syncedSimulation.awayTacticsReport.overallGrade}
                    homeGrade={syncedSimulation.homeTacticsReport.overallGrade}
                    replayMode={replayEventIdx !== null}
                    replayNonce={replayNonce}
                    onExitReplay={handleExitReplay}
                    cameraCycleSignal={cameraCycleSignal}
                    isRevealed={isCourtRevealed}
                    onPlayImpact={handlePlayImpact}
                    onFoulWhistle={handleFoulWhistle}
                    onFreeThrowShot={handleFreeThrowShot}
                    onAnkleBreak={handleAnkleBreak}
                    onPossessionComplete={handlePossessionComplete}
                    onShotClockTick={handleShotClockTick}
                    onAuditSample={handleAuditSample}
                    cinemaMode={cinemaMode}
                    onToggleCinemaMode={handleToggleCinemaMode}
                    onAuditSeekEvent={handleAuditSeekEvent}
                  />
                ) : (
                  <div
                    className={cn(
                      'relative w-full bg-[#070A12] flex flex-col items-center justify-center gap-2.5 text-xs',
                      cinemaMode
                        ? 'h-full min-h-[420px]'
                        : 'aspect-[16/9] max-h-[46vh] xl:max-h-[50vh] min-h-[240px]'
                    )}
                  >
                    <div className="flex items-center gap-2 font-mono-code tracking-wider text-[var(--accent-gold-hover)]">
                      <span className="w-2 h-2 rounded-full bg-[var(--accent-gold)] animate-pulse" />
                      <span>{`INITIALIZING RAPIER3D ${RAPIER_BALL_SUBSTEP_HZ}Hz & ${SPATIAL_HZ}Hz SPATIAL TIMELINE...`}</span>
                    </div>
                    <div className="text-[11px] text-[var(--text-muted)]">
                      正在后台线程编译刚体物理与 3D 球场资产，即将切入直播信号
                    </div>
                  </div>
                )}
              </div>

              {/* Hawkes 互激势头拔河条（影院模式下折叠，保持画面占屏率优先） */}
              {!cinemaMode && (
                <div className="px-3 py-1.5 bg-[#0A0E18] border-t border-white/10 flex flex-wrap items-center justify-between gap-2 text-[10px]">
                  <div className="flex items-center gap-2 min-w-0 flex-1">
                    <span className="font-mono-code text-[var(--text-muted)] shrink-0">
                      {awayTeam.abbr}
                    </span>
                    <div className="relative h-2 flex-1 max-w-[190px] rounded-full bg-white/10 overflow-hidden">
                      <div className="absolute left-1/2 top-0 bottom-0 w-px bg-white/30 z-10" />
                      <div
                        className="absolute top-0 bottom-0 transition-all duration-300"
                        style={{
                          left: liveMomentum >= 0 ? '50%' : `${50 + liveMomentum / 2}%`,
                          width: `${Math.abs(liveMomentum) / 2}%`,
                          backgroundColor:
                            liveMomentum >= 0 ? homeTeam.colors.primary : awayTeam.colors.primary,
                        }}
                      />
                    </div>
                    <span className="font-mono-code text-[var(--text-muted)] shrink-0">
                      {homeTeam.abbr}
                    </span>
                    {liveRunPoints >= 6 && liveRunTeamId && (
                      <span className="px-1.5 py-0.5 rounded bg-[#991B1B]/65 border border-[#F43F5E]/60 text-[#FECACA] font-bold font-mono-code shrink-0">
                        🔥 {league.teams[liveRunTeamId]?.abbr} {liveRunPoints}-0 RUN
                      </span>
                    )}
                  </div>

                  {liveTakeovers.length > 0 && (
                    <div className="flex flex-wrap items-center gap-1 shrink-0">
                      {liveTakeovers.slice(0, 2).map((tk) => (
                        <span
                          key={tk.playerId}
                          className="px-1.5 py-0.5 rounded-full bg-[#991B1B]/80 border border-[#F43F5E] text-[#FECACA] font-semibold"
                        >
                          🔥 {tk.name} · {tk.label} ({tk.remaining})
                        </span>
                      ))}
                    </div>
                  )}
                </div>
              )}

              <div
                className={SIMCAST_LAYOUT.commentaryBar(
                  cinemaMode,
                  replayEventIdx !== null,
                  isCourtRevealed && courtEvent.type === 'injury'
                )}
              >
                {(() => {
                  const featuredPlayer = league.players[courtEvent.actorId];
                  const featuredTeam = featuredPlayer ? league.teams[featuredPlayer.teamId] : undefined;
                  return featuredPlayer ? (
                    <PlayerAvatar
                      name={featuredPlayer.name}
                      englishName={featuredPlayer.englishName}
                      position={featuredPlayer.position}
                      jersey={featuredPlayer.jersey}
                      ovr={featuredPlayer.ovr}
                      accentColor={featuredTeam?.colors.primary ?? '#D4AF37'}
                      size="sm"
                    />
                  ) : null;
                })()}
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-2 text-[11px]">
                    <span className="font-mono-code text-[var(--accent-gold)]">
                      {courtEventQuarterLabel} {courtEvent.clockStr}
                    </span>
                    {replayEventIdx !== null && (
                      <span className="px-1.5 py-0.5 rounded bg-[#0C4A6E] border border-[#38BDF8]/65 text-[#E0F2FE] font-semibold">
                        ↺ 慢镜即时回放
                      </span>
                    )}
                    {!isCourtRevealed ? (
                      <span className="px-1.5 py-0.5 rounded bg-white/10 text-[var(--text-secondary)] font-medium">
                        回合演进中...
                      </span>
                    ) : (
                      <>
                        {courtEvent.points > 0 && (
                          <span className="px-1.5 py-0.5 rounded bg-[#3FD085]/20 text-[#6EE7A8] font-bold">
                            +{courtEvent.points} 分
                          </span>
                        )}
                        {courtEvent.isHighlight && (
                          <span className="px-1.5 py-0.5 rounded bg-[var(--accent-gold-soft)] text-[var(--accent-gold-hover)] font-semibold">
                            十佳球镜头
                          </span>
                        )}
                      </>
                    )}
                  </div>
                  <div className="text-xs sm:text-sm font-medium text-[var(--text-primary)] truncate mt-0.5">
                    {isCourtRevealed
                      ? courtEvent.commentary
                      : (courtEvent.liveSetupText ?? `${courtEvent.actorName} 推进进攻组织战术...`)}
                  </div>
                </div>
              </div>

              {/* 实时场上 5v5 轮换阵容条（影院模式下折叠让位给全幅 3D 舞台） */}
              {!cinemaMode && (() => {
                const activeSubs = courtEvent.substitutions ?? [];
                const justSubbedInIds = new Set(activeSubs.map((s) => s.inPlayer.id));
                const awayFive = courtEvent.awayOnCourt ?? [];
                const homeFive = courtEvent.homeOnCourt ?? [];
                const courtBox =
                  replayEventIdx !== null ? (boxSnapshots[replayEventIdx] ?? liveBox) : liveBox;
                const courtStaminaSnap =
                  replayEventIdx !== null
                    ? getLatestStaminaSnapshot(replayEventIdx)
                    : latestVisibleStaminaSnap;
                const getCourtStamina = (pid: string): number => {
                  if (courtStaminaSnap && courtStaminaSnap[pid] !== undefined) {
                    return courtStaminaSnap[pid];
                  }
                  const baseFatigue = league.players[pid]?.fatigue ?? 18;
                  return Math.max(52, Math.round(100 - baseFatigue * 0.48));
                };
                if (awayFive.length === 0 && homeFive.length === 0) return null;
                return (
                  <div className="px-3 py-2 bg-[#060911] border-t border-white/10 space-y-1.5">
                    <div className="flex flex-wrap items-center justify-between gap-1.5 text-[10px]">
                      <span className="inline-flex items-center gap-1 font-semibold text-[var(--text-secondary)]">
                        <ArrowLeftRight className="w-3 h-3 text-[var(--accent-gold)]" />
                        <span>
                          {replayEventIdx !== null ? '回放回合 5v5 阵容（体能 / 犯规）' : '实时场上 5v5 阵容（体能 / 犯规）'}
                        </span>
                      </span>
                      {activeSubs.length > 0 && (
                        <span className="px-1.5 py-0.5 rounded bg-[#4C1D95]/60 border border-[#C084FC]/50 text-[#F3E8FF] font-medium truncate max-w-[380px]">
                          🔄 刚换人：
                          {activeSubs
                            .slice(0, 2)
                            .map(
                              (s) =>
                                `${s.inPlayer.name.split('·').pop()}↑ / ${s.outPlayer.name.split('·').pop()}↓`
                            )
                            .join(' · ')}
                          {activeSubs.length > 2 ? ` 等${activeSubs.length}人` : ''}
                        </span>
                      )}
                    </div>
                    {[
                      {
                        team: awayTeam,
                        five: awayFive,
                        isOffense: courtEvent.offenseTeamId === awayTeam.id,
                      },
                      {
                        team: homeTeam,
                        five: homeFive,
                        isOffense: courtEvent.offenseTeamId === homeTeam.id,
                      },
                    ].map((row) => (
                      <div key={row.team.id} className="grid grid-cols-[44px_1fr] items-center gap-1.5">
                        <div className="flex items-center gap-1 text-[10px] font-mono-code font-bold text-[var(--text-secondary)]">
                          <span
                            className="w-2 h-2 rounded-full shrink-0"
                            style={{ backgroundColor: row.team.colors.primary }}
                          />
                          <span>{row.team.abbr}</span>
                          {row.isOffense && <span className="text-[var(--accent-gold)]">•</span>}
                        </div>
                        <div className="grid grid-cols-5 gap-1">
                          {row.five.slice(0, 5).map((p) => {
                            const stam = getCourtStamina(p.id);
                            const pf = courtBox[p.id]?.pf ?? 0;
                            const isSubIn = justSubbedInIds.has(p.id);
                            const isActor = p.id === courtEvent.actorId;
                            const shortName = p.name.split('·').pop() ?? p.name;
                            return (
                              <div
                                key={p.id}
                                title={`#${p.jersey} ${p.name}（${p.pos}）· 体能 ${stam}% · ${pf} 次犯规`}
                                className={SIMCAST_LAYOUT.lineupChip(isSubIn, isActor)}
                              >
                                <div className="flex items-center justify-between gap-0.5 truncate">
                                  <span className="truncate font-medium">
                                    <span className="font-mono-code text-[9px] text-[var(--text-muted)] mr-0.5">
                                      #{p.jersey}
                                    </span>
                                    {shortName}
                                  </span>
                                  {isSubIn ? (
                                    <span className="text-[9px] font-bold text-[#6EE7A8] shrink-0">↑</span>
                                  ) : pf >= 3 ? (
                                    <span className={SIMCAST_LAYOUT.foulCountText(pf)}>
                                      {pf}F
                                    </span>
                                  ) : (
                                    <span className="text-[8px] font-mono-code text-[var(--text-muted)] shrink-0">
                                      {p.pos}
                                    </span>
                                  )}
                                </div>
                                <div className="mt-1 h-1 w-full rounded-full bg-white/10 overflow-hidden">
                                  <div
                                    className="h-full rounded-full transition-all duration-300"
                                    style={{
                                      width: `${Math.max(8, Math.min(100, stam))}%`,
                                      backgroundColor:
                                        stam < 55 ? '#F06060' : stam < 72 ? '#F59E0B' : '#3FD085',
                                    }}
                                  />
                                </div>
                              </div>
                            );
                          })}
                        </div>
                      </div>
                    ))}
                  </div>
                );
              })()}
            </div>

            {!cinemaMode && (
              <div className="rounded-lg bg-[var(--bg-deep)]/85 border border-[var(--border-subtle)] p-2.5">
              <div className="flex items-center justify-between text-[11px] mb-1">
                <span className="text-[var(--text-secondary)]">实时胜率动量（主队 {homeTeam.name}）</span>
                <span className="font-display text-sm font-bold text-[var(--accent-gold)] tabular-nums">
                  {homeTeam.abbr} {displayedWinProb}% · {awayTeam.abbr} {100 - displayedWinProb}%
                </span>
              </div>
              <MomentumAreaChart
                data={momentumData}
                homeAbbr={homeTeam.abbr}
                awayAbbr={awayTeam.abbr}
                homeColor={homeTeam.colors.primary}
                awayColor={awayTeam.colors.primary}
              />
            </div>
            )}

            {/* 临场暂停实时改战术 + 重算剩余回合 */}
            {timeoutOpen && userInGame && !isFinished && (
              <div className="rounded-xl bg-[var(--bg-elevated)] border border-[var(--border-gold)]/60 p-3 space-y-2.5 text-xs">
                <div className="grid grid-cols-2 gap-2.5">
                  <div>
                    <div className="text-[11px] text-[var(--text-secondary)] mb-1">暂停变阵 · 进攻体系</div>
                    <CustomSelect
                      size="sm"
                      value={userTeam.tactics.offenseScheme}
                      options={[
                        { value: 'pace-and-space' as OffenseScheme, label: '空间魔球（克沉退）' },
                        { value: 'pick-and-roll' as OffenseScheme, label: '挡拆核心（球星主导）' },
                        { value: 'post-centric' as OffenseScheme, label: '内外结合（专克无限换防）' },
                        { value: 'motion' as OffenseScheme, label: '动态传切（团队传导）' },
                        { value: 'seven-seconds' as OffenseScheme, label: '七秒快打（克 2-3 联防）' },
                        { value: 'balanced' as OffenseScheme, label: '均衡体系（Balanced）' },
                      ]}
                      onChange={updateOffenseScheme}
                    />
                  </div>
                  <div>
                    <div className="text-[11px] text-[var(--text-secondary)] mb-1">暂停变阵 · 防守策略</div>
                    <CustomSelect
                      size="sm"
                      value={userTeam.tactics.defenseScheme}
                      options={[
                        { value: 'switch-everything' as DefenseScheme, label: '无限换防（拆挡拆）' },
                        { value: 'drop-coverage' as DefenseScheme, label: '沉退护框（放大盖帽）' },
                        { value: 'blitz-pnr' as DefenseScheme, label: '夹击持球核心（造失误）' },
                        {
                          value: 'zone-2-3' as DefenseScheme,
                          label: getEraRulesProfile(league.seasonYear).illegalDefenseRule
                            ? '2-3 区域联防（非法防守时代禁用）'
                            : '2-3 区域联防（省体能）',
                          disabled: getEraRulesProfile(league.seasonYear).illegalDefenseRule,
                        },
                        { value: 'pack-paint' as DefenseScheme, label: '收缩禁区（护框抢板）' },
                      ]}
                      onChange={updateDefenseScheme}
                    />
                  </div>
                </div>
                {/* 临场换人：按 NBA 位置资格过滤，仅显示本职/副位/相邻客串或极少数全能组织核心 */}
                <div className="pt-2 border-t border-white/10 space-y-1.5">
                  <div className="text-[11px] text-[var(--accent-gold-hover)] font-medium">
                    临场换人调度（按位置资格筛选，应用后立即接管剩余回合）
                  </div>
                  <div className="grid grid-cols-5 gap-1.5">
                    {(() => {
                      // 同步排除本场播报中已伤退离场与 6 犯毕业的球员，禁止在暂停板里把不可出战球员换回球场！
                      const inGameInjuredIds = new Set(
                        syncedSimulation.events
                          .slice(0, Math.max(0, feedEnd + 1))
                          .filter((ev) => ev.type === 'injury')
                          .map((ev) => ev.actorId)
                      );
                      const userRoster = Object.values(league.players)
                        .filter(
                          (p) =>
                            p.teamId === userTeam.id &&
                            (!p.injury || p.injury.playable) &&
                            !inGameInjuredIds.has(p.id) &&
                            (liveBox[p.id]?.pf ?? 0) < 6
                        )
                        .sort((a, b) => b.ovr - a.ovr);
                      return (['PG', 'SG', 'SF', 'PF', 'C'] as Position[]).map((pos) => {
                        const { players: slotEligible } = getSlotEligiblePlayers(
                          userRoster,
                          pos,
                          userTeam.tactics.startingLineup[pos]
                        );
                        return (
                          <div key={pos} className="space-y-0.5">
                            <div className="text-[10px] font-mono-code text-[var(--text-muted)]">{pos}</div>
                            <CustomSelect
                              size="sm"
                              value={userTeam.tactics.startingLineup[pos] ?? ''}
                              options={slotEligible.map((p) => {
                                const fit = getPositionFit(p, pos);
                                const liveStam = getDisplayedStamina(p.id);
                                const pf = liveBox[p.id]?.pf ?? 0;
                                return {
                                  value: p.id,
                                  label: `${p.name.split('·').pop()} (${p.position}·${p.ovr})`,
                                  sublabel: `${fit.label} · 体能${liveStam}%${pf > 0 ? ` · ${pf}犯` : ''}`,
                                };
                              })}
                              onChange={(pid) => setStartingLineupSlot(pos, pid)}
                              ariaLabel={`临场换人 ${pos}`}
                            />
                          </div>
                        );
                      });
                    })()}
                  </div>
                </div>

                {/* ATO 暂停战术画板 & 末节故意犯规指令（Phase 2） */}
                <div className="pt-2 border-t border-white/10 space-y-1.5">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="text-[11px] text-[var(--accent-gold-hover)] font-medium">
                      📋 暂停后首攻 ATO 战术画板（+3.6% 命中执行加成）
                    </span>
                    <button
                      type="button"
                      onClick={() => setIntentionalFoulEnabled((v) => !v)}
                      title="末节/加时最后 90 秒落后 1–9 分时，自动执行战术犯规送对手上罚球线博回球权！"
                      className={SIMCAST_LAYOUT.tacticToggle(intentionalFoulEnabled, 'danger')}
                    >
                      末节战术犯规：{intentionalFoulEnabled ? '已开启' : '关闭'}
                    </button>
                  </div>
                  <div className="flex flex-wrap gap-1.5">
                    {(
                      [
                        { id: 'auto', label: '常规发球' },
                        { id: 'iso-star', label: '王牌单打 ISO' },
                        { id: 'pnr-mismatch', label: '高位挡拆错位' },
                        { id: 'elevator-three', label: '电梯门三分' },
                        { id: 'post-seal', label: '低位背身强吃' },
                      ] as const
                    ).map((play) => (
                      <button
                        key={play.id}
                        type="button"
                        onClick={() => setAtoPlayCall(play.id)}
                        className={SIMCAST_LAYOUT.atoPlayButton(atoPlayCall === play.id)}
                      >
                        {play.label}
                      </button>
                    ))}
                  </div>
                </div>

                <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                  <button
                    type="button"
                    onClick={toggleDoubleTeamStar}
                    className={SIMCAST_LAYOUT.tacticToggle(
                      userTeam.tactics.defensiveMatchup.doubleTeamStar,
                      'gold'
                    )}
                  >
                    双人包夹对方超巨：{userTeam.tactics.defensiveMatchup.doubleTeamStar ? '开启' : '关闭'}
                  </button>
                  <Button
                    variant="gold"
                    size="sm"
                    disabled={timeoutsUsed >= MAX_TIMEOUTS}
                    onClick={handleApplyLiveAdjustment}
                  >
                    <RefreshCw className="w-3.5 h-3.5" />
                    <span>
                      {timeoutsUsed >= MAX_TIMEOUTS
                        ? '本场暂停额度已用完 (3/3)'
                        : `应用临场调整（剩余 ${MAX_TIMEOUTS - timeoutsUsed}/${MAX_TIMEOUTS} 次）`}
                    </span>
                  </Button>
                </div>
              </div>
            )}

            <div className={SIMCAST_LAYOUT.footerControls(cinemaMode)}>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-1.5">
                {!isFinished ? (
                  <Button
                    variant="gold"
                    size="sm"
                    data-testid="simcast-play-pause-btn"
                    onClick={() => {
                      if (!playing && timeoutOpen) {
                        cancelTimeoutDraft();
                        setTimeoutOpen(false);
                      }
                      setPlaying((p) => !p);
                    }}
                  >
                    {playing ? <Pause className="w-3.5 h-3.5" /> : <Play className="w-3.5 h-3.5 fill-current" />}
                    <span>{playing ? '暂停播报' : '继续播报'}</span>
                  </Button>
                ) : (
                  <Button variant="gold" size="sm" onClick={handleCompleteAndExit}>
                    <Trophy className="w-3.5 h-3.5" />
                    <span>保存赛果并返回</span>
                  </Button>
                )}

                {canCallTimeout && userInGame && (
                  <Button
                    variant={oppOnRun && !timeoutOpen ? 'gold' : 'secondary'}
                    size="sm"
                    disabled={!timeoutOpen && timeoutsUsed >= MAX_TIMEOUTS}
                    onClick={() => {
                      if (timeoutOpen) {
                        cancelTimeoutDraft();
                        setTimeoutOpen(false);
                      } else {
                        setCinemaMode(false);
                        setReplayEventIdx(null);
                        const freshTeam = useGameStore.getState().league.teams[league.userTeamId];
                        if (freshTeam) {
                          preTimeoutTacticsRef.current = structuredClone(freshTeam.tactics);
                        }
                        setPlaying(false);
                        setTimeoutOpen(true);
                      }
                    }}
                  >
                    <SlidersHorizontal className="w-3.5 h-3.5" />
                    <span>
                      {timeoutOpen
                        ? '收起暂停板'
                        : timeoutsUsed >= MAX_TIMEOUTS
                          ? '暂停已用尽 (0/3)'
                          : oppOnRun
                            ? `叫暂停止血·断势头 (${MAX_TIMEOUTS - timeoutsUsed}/${MAX_TIMEOUTS})`
                            : `叫暂停临场变阵 (${MAX_TIMEOUTS - timeoutsUsed}/${MAX_TIMEOUTS})`}
                    </span>
                  </Button>
                )}

                {!isFinished && !userInGame && (
                  <span className="text-[11px] px-2.5 py-1 rounded-md bg-white/[0.05] border border-white/10 text-[var(--text-muted)]">
                    观战模式（非执教球队赛事）
                  </span>
                )}
              </div>

              <div className="flex items-center gap-1.5">
                <div className="inline-flex items-center p-0.5 rounded-lg bg-[var(--bg-deep)] border border-[var(--border-subtle)] text-xs">
                  {SPEED_OPTIONS.map((opt, idx) => (
                    <button
                      key={opt.label}
                      type="button"
                      title={opt.title}
                      onClick={() => setSpeedIdx(idx)}
                      className={SIMCAST_LAYOUT.speedButton(speedIdx === idx)}
                    >
                      {opt.label}
                    </button>
                  ))}
                </div>

                {feedEnd >= 0 && (
                  <Button
                    variant={replayEventIdx !== null ? 'gold' : 'secondary'}
                    size="sm"
                    title="2K27 慢镜即时回放上一镜头（快捷键 R）"
                    onClick={() => {
                      if (replayEventIdx !== null) {
                        handleExitReplay();
                      } else {
                        handleStartReplay(feedEnd);
                      }
                    }}
                  >
                    <RotateCcw className="w-3.5 h-3.5" />
                    <span>{replayEventIdx !== null ? '返回直播' : '回放镜头'}</span>
                  </Button>
                )}

                {!isFinished && (
                  <Button
                    variant="ghost"
                    size="sm"
                    onClick={() => {
                      cancelTimeoutDraft();
                      setTimeoutOpen(false);
                      setReplayEventIdx(null);
                      const lastIdx = syncedSimulation.events.length - 1;
                      setPlaying(false);
                      setCursor(lastIdx);
                      setRevealedCursor(lastIdx);
                      setFinalPossessionDone(true);
                    }}
                  >
                    <FastForward className="w-3.5 h-3.5" />
                    <span>跳至终场</span>
                  </Button>
                )}
              </div>
            </div>
            {!cinemaMode && (
              <div className="text-[10px] text-[var(--text-muted)] px-1 flex flex-wrap items-center justify-between gap-2">
                <span>快捷键：空格暂停 · 1-4 倍速 · C 切机位 · F 影院模式 · R 即时回放 · M 静音</span>
                <span>点击右侧播报流 / 投篮热区点均可 3D 慢镜回放</span>
              </div>
            )}
            </div>
          </div>

          {!cinemaMode && (
          <div className="lg:col-span-5 p-4 flex flex-col gap-3 min-h-0 overflow-y-auto">
            {isFinished && (() => {
              const mvpPlayer = league.players[syncedSimulation.mvp.playerId];
              const mvpTeam = mvpPlayer ? league.teams[mvpPlayer.teamId] : undefined;
              const mvpTheme = mvpPlayer ? getPlayerCardTheme(mvpPlayer.ovr) : null;
              const mvpCard = mvpPlayer
                ? buildCardDataFromPlayer(
                    mvpPlayer,
                    mvpTeam,
                    league.capRules.seasonLabel,
                    `${formatMoney(mvpPlayer.contract.currentSalary)} / ${mvpPlayer.contract.yearsRemaining}年`
                  )
                : null;
              return (
                <div className="rounded-xl bg-[var(--accent-gold-soft)] border border-[var(--border-gold)] p-3 flex items-center justify-between gap-3">
                  <div className="flex items-center gap-2.5 min-w-0">
                    {mvpPlayer && (
                      <PlayerAvatar
                        name={mvpPlayer.name}
                        englishName={mvpPlayer.englishName}
                        position={mvpPlayer.position}
                        jersey={mvpPlayer.jersey}
                        ovr={mvpPlayer.ovr}
                        accentColor={mvpTeam?.colors.primary ?? '#D4AF37'}
                        size="md"
                      />
                    )}
                    <div className="min-w-0">
                      <div className="flex items-center gap-1.5 text-[10px] font-mono-code uppercase tracking-wider text-[var(--accent-gold-hover)]">
                        <span>GAME MVP · 全场最佳</span>
                        {mvpTheme && (
                          <span
                            className="px-1.5 py-0.2 rounded text-[9px] font-bold"
                            style={{ background: `${mvpTheme.borderHex}2A`, color: mvpTheme.accentHex }}
                          >
                            {mvpTheme.labelZh} {mvpPlayer?.ovr}
                          </span>
                        )}
                      </div>
                      <button
                        type="button"
                        onClick={() => mvpPlayer && openPlayer(mvpPlayer.id)}
                        className="font-display text-xl font-bold text-[var(--text-primary)] hover:text-[var(--accent-gold-hover)] cursor-pointer truncate block text-left"
                      >
                        {syncedSimulation.mvp.name}
                      </button>
                      <div className="text-xs text-[var(--text-secondary)] tabular-nums">
                        {syncedSimulation.mvp.pts} 分 · {syncedSimulation.mvp.reb} 篮板 · {syncedSimulation.mvp.ast} 助攻（
                        {syncedSimulation.mvp.fgm}/{syncedSimulation.mvp.fga} 投篮）
                      </div>
                    </div>
                  </div>
                  {mvpCard ? (
                    <button
                      type="button"
                      onClick={() => setInspectedMvpCard(mvpCard)}
                      className="px-2.5 py-1.5 rounded-lg bg-[var(--accent-gold)] hover:bg-[var(--accent-gold-hover)] text-[#05070B] text-[11px] font-bold shrink-0 cursor-pointer transition-colors"
                    >
                      ✦ 典藏 MVP 卡
                    </button>
                  ) : (
                    <Trophy className="w-8 h-8 text-[var(--accent-gold)] shrink-0" />
                  )}
                </div>
              );
            })()}

            {/* ESPN / NBA 2K 分节记分牌 + 实时团队命中率/篮板/助攻对比 */}
            <SimCastLineScoreTable
              awayTeam={awayTeam}
              homeTeam={homeTeam}
              homeQ={liveLineScore.homeQ}
              awayQ={liveLineScore.awayQ}
              stats={liveLineScore.stats}
              displayedAwayScore={displayedAwayScore}
              displayedHomeScore={displayedHomeScore}
              currentQuarter={currentEvent.quarter}
              isFinished={isFinished}
            />

            <div className="flex items-center justify-between text-[11px]">
              <span className="font-semibold text-[var(--text-secondary)]">实时球员技术统计</span>
              <div className="inline-flex rounded-md p-0.5 bg-black/45 border border-white/10">
                <button
                  type="button"
                  onClick={() => setBoxViewMode('compact')}
                  className={SIMCAST_LAYOUT.pillTab(boxViewMode === 'compact')}
                >
                  核心对比
                </button>
                <button
                  type="button"
                  onClick={() => setBoxViewMode('full')}
                  className={SIMCAST_LAYOUT.pillTab(boxViewMode === 'full')}
                >
                  完整 10 人 Box Score
                </button>
              </div>
            </div>

            <SimCastBoxScorePanel
              boxViewMode={boxViewMode}
              awayTeam={awayTeam}
              homeTeam={homeTeam}
              awayTop={awayTop}
              homeTop={homeTop}
              awayBoxSorted={awayBoxSorted}
              homeBoxSorted={homeBoxSorted}
              staminaSnap={latestVisibleStaminaSnap}
              players={league.players}
            />

            <div className="flex-1 min-h-[210px] rounded-lg bg-[var(--bg-deep)]/75 border border-[var(--border-subtle)] p-3 flex flex-col overflow-hidden">
              <div className="text-[11px] font-semibold text-[var(--text-secondary)] mb-2 flex flex-wrap items-center justify-between gap-1.5">
                <div className="inline-flex rounded-md p-0.5 bg-black/45 border border-white/10 text-[10px]">
                  {[
                    { id: 'pbp' as const, label: '实时播报' },
                    { id: 'shotchart' as const, label: '投篮热区图' },
                    { id: 'highlights' as const, label: `十佳球 (${highlightEvents.length})` },
                  ].map((tab) => (
                    <button
                      key={tab.id}
                      type="button"
                      onClick={() => setFeedTab(tab.id)}
                      className={SIMCAST_LAYOUT.pillTab(feedTab === tab.id, true)}
                    >
                      {tab.label}
                    </button>
                  ))}
                </div>
                <span className="font-mono-code text-[10px] text-[var(--text-muted)] flex items-center gap-2">
                  <span>回合 {cursor + 1} / {totalEvents}</span>
                  {isFinished && (
                    <button
                      type="button"
                      onClick={() =>
                        exportPosterPng({
                          kicker: `${matchup.badge} · FINAL BOX SCORE`,
                          title: `${awayTeam.name} ${syncedSimulation.awayScore} : ${syncedSimulation.homeScore} ${homeTeam.name}`,
                          subtitle: `全场 MVP：${syncedSimulation.mvp.name}（${syncedSimulation.mvp.pts}分 ${syncedSimulation.mvp.reb}板 ${syncedSimulation.mvp.ast}助）`,
                          accentHex: homeTeam.colors.primary,
                          highlights: [
                            { label: `${awayTeam.city}${awayTeam.name}`, value: `${syncedSimulation.awayScore} 分` },
                            { label: `${homeTeam.city}${homeTeam.name}`, value: `${syncedSimulation.homeScore} 分` },
                            { label: 'MVP 高效表现', value: `${syncedSimulation.mvp.pts}/${syncedSimulation.mvp.reb}/${syncedSimulation.mvp.ast}` },
                          ],
                          footerNote: `DYNASTY GM · ${league.capRules.seasonLabel} · ${league.currentDate}`,
                          filename: `dynasty-${league.seasonYear}-simcast-${awayTeam.abbr}-vs-${homeTeam.abbr}.png`,
                        })
                      }
                      className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-[var(--accent-gold-soft)] border border-[var(--border-gold)] text-[var(--accent-gold-hover)] cursor-pointer hover:bg-[var(--accent-gold)]/25"
                    >
                      <Download className="w-3 h-3" /> 导出战报海报
                    </button>
                  )}
                </span>
              </div>

              {feedTab === 'shotchart' ? (
                <div className="flex-1 overflow-y-auto pr-0.5">
                  <SimCastShotChart
                    events={revealedEvents}
                    homeTeam={homeTeam}
                    awayTeam={awayTeam}
                    activeReplayIdx={replayEventIdx}
                    onReplayShot={handleStartReplay}
                  />
                </div>
              ) : feedTab === 'highlights' ? (
                <div className="flex-1 overflow-y-auto space-y-1.5 pr-1">
                  {highlightEvents.length === 0 ? (
                    <div className="h-full flex items-center justify-center text-xs text-[var(--text-muted)] py-8">
                      本场十佳球镜头正在酝酿中（隔扣 / 血帽 / 生断 / 关键三分将自动收录）
                    </div>
                  ) : (
                    highlightEvents.map((ev) => (
                      <div
                        key={`hl-${ev.index}`}
                        onClick={() => handleStartReplay(ev.index)}
                        className={SIMCAST_LAYOUT.highlightRow(replayEventIdx === ev.index)}
                      >
                        <div className="flex items-center justify-between gap-2 text-[10px] font-mono-code mb-0.5">
                          <span className="inline-flex items-center gap-1 text-[var(--accent-gold-hover)]">
                            <Flame className="w-3 h-3 text-[#F97316]" />
                            {ev.quarter <= 4 ? `Q${ev.quarter}` : `OT${ev.quarter - 4}`} · {ev.clockStr}
                          </span>
                          <span className="inline-flex items-center gap-1 text-[#38BDF8]">
                            <RotateCcw className="w-3 h-3" /> 3D 慢镜回放
                          </span>
                        </div>
                        <div className="leading-snug">{ev.commentary}</div>
                      </div>
                    ))
                  )}
                </div>
              ) : (
              <div className="flex-1 overflow-y-auto space-y-1.5 pr-1">
                {/* 若当前演进中回合刚发生死球换人（早于投篮揭晓），立刻置顶提示换人调度 */}
                {!isCurrentRevealed && currentEvent.substitutions && currentEvent.substitutions.length > 0 && (
                  <div className="rounded-md px-2.5 py-1.5 text-[11px] border bg-[#4C1D95]/30 border-[#C084FC]/45 text-[#F3E8FF]">
                    <div className="flex items-center justify-between text-[10px] font-mono-code text-[#D8B4FE] mb-0.5">
                      <span>
                        🔄 死球换人调度 · {quarterLabel} {currentEvent.clockStr}
                      </span>
                      <span>{SUB_REASON_LABELS[currentEvent.substitutions[0].reason]}</span>
                    </div>
                    <div className="space-y-0.5">
                      {currentEvent.substitutions.map((sub, sIdx) => {
                        const tAbbr = league.teams[sub.teamId]?.abbr ?? '';
                        return (
                          <div key={`live-sub-${currentEvent.index}-${sIdx}`} className="leading-snug">
                            <span className="font-mono-code text-[10px] text-[#C084FC] mr-1">[{tAbbr}]</span>
                            <span className="text-[#6EE7A8] font-medium">
                              #{sub.inPlayer.jersey} {sub.inPlayer.name} ↑
                            </span>
                            <span className="text-white/45 mx-1">替换</span>
                            <span className="text-[#FCA5A5]">
                              #{sub.outPlayer.jersey} {sub.outPlayer.name} ↓
                            </span>
                          </div>
                        );
                      })}
                    </div>
                  </div>
                )}

                {visibleFeed.map((ev) => (
                  <div
                    key={ev.index}
                    className={SIMCAST_LAYOUT.pbpRow(ev.index === cursor, Boolean(ev.isHighlight))}
                  >
                    {ev.substitutions && ev.substitutions.length > 0 && (
                      <div className="mb-1.5 pb-1 border-b border-white/10 text-[10px] text-[#E9D5FF] space-y-0.5">
                        {ev.substitutions.map((sub, sIdx) => {
                          const tAbbr = league.teams[sub.teamId]?.abbr ?? '';
                          return (
                            <div
                              key={`sub-${ev.index}-${sIdx}`}
                              className="flex items-center justify-between gap-1.5"
                            >
                              <span className="truncate">
                                🔄 <span className="font-mono-code text-[#C084FC]">[{tAbbr}]</span>{' '}
                                <span className="text-[#6EE7A8]">
                                  {sub.inPlayer.name.split('·').pop()}↑
                                </span>{' '}
                                换下{' '}
                                <span className="text-[#FCA5A5]">
                                  {sub.outPlayer.name.split('·').pop()}↓
                                </span>
                              </span>
                              <span className="px-1 py-0.2 rounded bg-[#4C1D95]/55 text-[#D8B4FE] text-[9px] shrink-0">
                                {SUB_REASON_LABELS[sub.reason]}
                              </span>
                            </div>
                          );
                        })}
                      </div>
                    )}
                    <div className="flex items-center justify-between gap-1.5 text-[10px] font-mono-code text-[var(--text-muted)] mb-0.5">
                      <span className="flex items-center gap-1.5 flex-wrap">
                        <span>
                          {ev.quarter <= 4 ? `Q${ev.quarter}` : `OT${ev.quarter - 4}`} · {ev.clockStr}
                        </span>
                        {ev.type === 'free-throws' && (
                          <span className="px-1 rounded bg-[#7F1D1D]/70 text-[#FECACA] font-sans font-semibold">
                            🚨 犯规·{ev.ftMade ?? ev.points}/{ev.ftAttempted ?? 2}罚
                          </span>
                        )}
                        {(ev.type === 'three-miss' || ev.type === 'two-miss' || (ev.type === 'free-throws' && ev.reboundType)) &&
                          ev.reboundType && (
                            <span
                              className={SIMCAST_LAYOUT.reboundBadge(
                                ev.reboundType === 'offensive'
                              )}
                            >
                              {ev.reboundType === 'offensive' ? '🔥 前场板' : '🛡️ 篮板'}
                            </span>
                          )}
                        {ev.type === 'block' && (
                          <span className="px-1 rounded bg-[#7F1D1D]/70 text-[#FECACA] font-sans font-semibold">
                            🚫 盖帽
                          </span>
                        )}
                        {ev.type === 'steal' && (
                          <span className="px-1 rounded bg-[#0C4A6E]/70 text-[#BAE6FD] font-sans font-semibold">
                            ⚡ 抢断
                          </span>
                        )}
                        {ev.type === 'dunk' && (
                          <span className="px-1 rounded bg-[#713F12]/70 text-[#FEF08A] font-sans font-semibold">
                            💥 暴扣
                          </span>
                        )}
                      </span>
                      <span className="text-[var(--text-secondary)] shrink-0 inline-flex items-center gap-1.5">
                        <span>
                          {awayTeam.abbr} {ev.awayScore} - {ev.homeScore} {homeTeam.abbr}
                        </span>
                        <button
                          type="button"
                          title="在 3D 球场慢镜回放此回合"
                          onClick={() => handleStartReplay(ev.index)}
                          className={SIMCAST_LAYOUT.replayMiniButton(replayEventIdx === ev.index)}
                        >
                          ↺ 回放
                        </button>
                      </span>
                    </div>
                    <div className="leading-snug">{ev.commentary}</div>
                  </div>
                ))}
              </div>
              )}
            </div>
          </div>
          )}
        </div>
      </div>

      {/* 中途退出状态机二次确认弹窗（z-[60]，高于播报主弹窗 z-50、低于抽屉 z-70 与命令面板 z-75） */}
      {exitConfirmOpen && !isFinished && (
        <div
          className="fixed inset-0 z-[60] bg-black/75 backdrop-blur-sm flex items-center justify-center p-4"
          onClick={handleCancelExit}
        >
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby="simcast-exit-title"
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-[460px] rounded-2xl bg-[#0B0F1A] border border-[var(--border-gold)]/55 shadow-[0_24px_80px_rgba(0,0,0,0.85)] p-5 space-y-4"
          >
            <div className="flex items-start gap-3">
              <div className="w-10 h-10 rounded-xl bg-[#F59E0B]/15 border border-[#F59E0B]/40 flex items-center justify-center shrink-0 text-[#FDE68A]">
                <AlertTriangle className="w-5 h-5" />
              </div>
              <div className="min-w-0 flex-1">
                <h3 id="simcast-exit-title" className="text-base font-bold text-[var(--text-primary)]">
                  比赛尚未结束 · 请选择退出方式
                </h3>
                <p className="text-xs text-[var(--text-secondary)] mt-1 leading-relaxed">
                  播报已自动暂停。为避免误触丢失进度或未知自动结算，请明确选择如何处理当前比赛：
                </p>
              </div>
            </div>

            <div className="rounded-xl bg-black/45 border border-white/10 px-3.5 py-2.5 flex items-center justify-between gap-2 text-xs">
              <span className="font-mono-code text-[var(--accent-gold-hover)]">
                {quarterLabel} {currentEvent.clockStr} · 回合 {cursor + 1}/{totalEvents}
              </span>
              <span className="font-display text-sm font-bold text-[var(--text-primary)] tabular-nums">
                {awayTeam.abbr} {displayedAwayScore} : {displayedHomeScore} {homeTeam.abbr}
              </span>
            </div>

            <div className="space-y-2">
              <button
                type="button"
                onClick={handleCancelExit}
                className="w-full text-left rounded-xl px-3.5 py-2.5 bg-[var(--accent-gold-soft)] hover:bg-[var(--accent-gold)]/25 border border-[var(--border-gold)]/75 transition-colors cursor-pointer flex items-center gap-3"
              >
                <Play className="w-4 h-4 text-[var(--accent-gold-hover)] fill-current shrink-0" />
                <div className="min-w-0 flex-1">
                  <div className="text-xs font-bold text-[var(--accent-gold-hover)]">继续观看直播播报</div>
                  <div className="text-[11px] text-[var(--text-secondary)]">
                    关闭提示并回到当前进度，不改变比赛状态
                  </div>
                </div>
              </button>

              <button
                type="button"
                onClick={handleCompleteAndExit}
                className="w-full text-left rounded-xl px-3.5 py-2.5 bg-[#064E3B]/35 hover:bg-[#064E3B]/55 border border-[#34D399]/45 transition-colors cursor-pointer flex items-center gap-3"
              >
                <CheckCircle2 className="w-4 h-4 text-[#6EE7A8] shrink-0" />
                <div className="min-w-0 flex-1">
                  <div className="text-xs font-bold text-[#A7F3D0]">直接模拟完剩余比赛并保存赛果</div>
                  <div className="text-[11px] text-[var(--text-secondary)]">
                    立即速算剩余回合，将终场比分、球员数据与体能消耗正式写入赛季战绩
                  </div>
                </div>
              </button>

              <button
                type="button"
                onClick={handleAbandonWithoutSaving}
                className="w-full text-left rounded-xl px-3.5 py-2.5 bg-[#7F1D1D]/25 hover:bg-[#7F1D1D]/45 border border-[#F87171]/40 transition-colors cursor-pointer flex items-center gap-3"
              >
                <LogOut className="w-4 h-4 text-[#FCA5A5] shrink-0" />
                <div className="min-w-0 flex-1">
                  <div className="text-xs font-bold text-[#FECACA]">放弃本次播报（不保存战绩）</div>
                  <div className="text-[11px] text-[var(--text-secondary)]">
                    直接退出且不写入本场胜负、技术统计与伤病，本场比赛可随时重新开赛
                  </div>
                </div>
              </button>
            </div>
          </div>
        </div>
      )}
      <EngineAuditDrawer
        open={auditDrawerOpen}
        onClose={handleCloseAuditDrawer}
        report={auditReport}
        homeTeam={homeTeam}
        awayTeam={awayTeam}
        isFinished={isFinished}
        maxReplayableIdx={isFinished ? totalEvents - 1 : feedEnd}
        onReplayEvent={handleReplayFromAudit}
      />
      <PlayerCardInspectorModal
        data={inspectedMvpCard}
        onClose={handleCloseMvpCard}
      />
    </div>
  );
};

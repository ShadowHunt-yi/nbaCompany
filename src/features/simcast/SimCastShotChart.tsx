import React, { useMemo, useState } from 'react';
import { RotateCcw } from 'lucide-react';
import type { Team } from '@/domain';
import {
  CORNER_BREAK_X,
  CORNER_THREE_Z,
  COURT_LENGTH,
  COURT_WIDTH,
  FT_CIRCLE_RADIUS,
  FT_LINE_X,
  HALF_LENGTH,
  HALF_WIDTH,
  HOOP_X,
  PAINT_HALF_WIDTH,
  RESTRICTED_AREA_RADIUS,
  THREE_ARC_RADIUS,
} from '@/engine/courtGeometry';
import type { SimPossessionEvent } from '@/engine/simEngine';

// 基于 courtGeometry.ts 精确同构投影至全尺寸 2D 投篮热区 SVG（等比缩放 sx === sy，保证三分弧与底角三分线 100% 物理对齐）
const SVG_COURT_X0 = 2;
const SVG_COURT_W = 96;
const SVG_SCALE = SVG_COURT_W / COURT_LENGTH; // 96 / 28.6
const SVG_COURT_H = COURT_WIDTH * SVG_SCALE; // ~51.02
const SVG_VIEW_H = 55;
const SVG_COURT_Y0 = (SVG_VIEW_H - SVG_COURT_H) / 2;
const SVG_MID_Y = SVG_VIEW_H / 2;
const toSvgX = (courtX: number) => SVG_COURT_X0 + (courtX / 100) * SVG_COURT_W;
const toSvgY = (courtY: number) => SVG_COURT_Y0 + (courtY / 100) * SVG_COURT_H;
const worldToSvgX = (wx: number) => SVG_COURT_X0 + ((wx + HALF_LENGTH) / COURT_LENGTH) * SVG_COURT_W;
const worldToSvgY = (wz: number) => SVG_COURT_Y0 + ((wz + HALF_WIDTH) / COURT_WIDTH) * SVG_COURT_H;

const LEFT_HOOP_X = worldToSvgX(-HOOP_X);
const RIGHT_HOOP_X = worldToSvgX(HOOP_X);
const PAINT_W = (HALF_LENGTH - FT_LINE_X) * SVG_SCALE;
const PAINT_H = PAINT_HALF_WIDTH * 2 * SVG_SCALE;
const PAINT_Y = SVG_MID_Y - PAINT_H / 2;
const FT_R = FT_CIRCLE_RADIUS * SVG_SCALE;
const RA_R = RESTRICTED_AREA_RADIUS * SVG_SCALE;
const THREE_R = THREE_ARC_RADIUS * SVG_SCALE;
const CORNER_TOP_Y = worldToSvgY(-CORNER_THREE_Z);
const CORNER_BOT_Y = worldToSvgY(CORNER_THREE_Z);
const LEFT_CORNER_BREAK_X = worldToSvgX(-CORNER_BREAK_X);
const RIGHT_CORNER_BREAK_X = worldToSvgX(CORNER_BREAK_X);

export interface ShotChartDot {
  eventIndex: number;
  teamId: string;
  isHome: boolean;
  /** 0..100 球场横向坐标（客队攻左侧，主队攻右侧） */
  x: number;
  /** 0..100 球场纵向坐标 */
  y: number;
  made: boolean;
  isThree: boolean;
  isDunk: boolean;
  isBlock: boolean;
  isHighlight: boolean;
  actorName: string;
  quarter: number;
  clockStr: string;
  commentary: string;
}

export interface TeamShotSummary {
  fgm: number;
  fga: number;
  tpm: number;
  tpa: number;
  dunks: number;
}

export function extractShotChartData(
  events: ReadonlyArray<SimPossessionEvent>,
  homeTeamId: string
): {
  shots: ShotChartDot[];
  home: TeamShotSummary;
  away: TeamShotSummary;
} {
  const shots: ShotChartDot[] = [];
  const home: TeamShotSummary = { fgm: 0, fga: 0, tpm: 0, tpa: 0, dunks: 0 };
  const away: TeamShotSummary = { fgm: 0, fga: 0, tpm: 0, tpa: 0, dunks: 0 };

  for (const ev of events) {
    const isShot =
      ev.type === 'three-make' ||
      ev.type === 'three-miss' ||
      ev.type === 'dunk' ||
      ev.type === 'layup-make' ||
      ev.type === 'mid-make' ||
      ev.type === 'two-miss' ||
      ev.type === 'block';
    if (!isShot) continue;

    const isHome = ev.offenseTeamId === homeTeamId;
    const made =
      ev.type === 'three-make' ||
      ev.type === 'dunk' ||
      ev.type === 'layup-make' ||
      ev.type === 'mid-make';
    const isThree = ev.type === 'three-make' || ev.type === 'three-miss';
    const isDunk = ev.type === 'dunk';
    const isBlock = ev.type === 'block';
    const bucket = isHome ? home : away;
    bucket.fga += 1;
    if (made) bucket.fgm += 1;
    if (isThree) {
      bucket.tpa += 1;
      if (made) bucket.tpm += 1;
    }
    if (isDunk) bucket.dunks += 1;

    shots.push({
      eventIndex: ev.index,
      teamId: ev.offenseTeamId,
      isHome,
      x: Math.max(1.5, Math.min(98.5, ev.courtX)),
      y: Math.max(1.5, Math.min(98.5, ev.courtY)),
      made,
      isThree,
      isDunk,
      isBlock,
      isHighlight: Boolean(ev.isHighlight),
      actorName: ev.actorName,
      quarter: ev.quarter,
      clockStr: ev.clockStr,
      commentary: ev.commentary,
    });
  }

  return { shots, home, away };
}

interface SimCastShotChartProps {
  events: ReadonlyArray<SimPossessionEvent>;
  homeTeam: Team;
  awayTeam: Team;
  activeReplayIdx: number | null;
  onReplayShot: (eventIndex: number) => void;
}

export const SimCastShotChart: React.FC<SimCastShotChartProps> = React.memo(
  ({ events, homeTeam, awayTeam, activeReplayIdx, onReplayShot }) => {
  const [filter, setFilter] = useState<'all' | 'away' | 'home'>('all');
  const [hovered, setHovered] = useState<ShotChartDot | null>(null);

  const { shots, home, away } = useMemo(
    () => extractShotChartData(events, homeTeam.id),
    [events, homeTeam.id]
  );

  const visibleShots = useMemo(() => {
    if (filter === 'all') return shots;
    return shots.filter((s) => (filter === 'home' ? s.isHome : !s.isHome));
  }, [shots, filter]);

  const pct = (m: number, a: number) => (a > 0 ? `${Math.round((m / a) * 100)}%` : '0%');

  return (
    <div className="flex flex-col gap-2 h-full">
      <div className="flex flex-wrap items-center justify-between gap-1.5 text-[10px]">
        <div className="inline-flex rounded-md p-0.5 bg-black/45 border border-white/10">
          {[
            { id: 'all' as const, label: `全场 (${shots.length})` },
            { id: 'away' as const, label: `${awayTeam.abbr} (${away.fgm}/${away.fga})` },
            { id: 'home' as const, label: `${homeTeam.abbr} (${home.fgm}/${home.fga})` },
          ].map((opt) => (
            <button
              key={opt.id}
              type="button"
              onClick={() => setFilter(opt.id)}
              className={`px-2 py-0.5 rounded cursor-pointer transition-colors ${
                filter === opt.id
                  ? 'bg-[var(--accent-gold)] text-[#090C12] font-bold'
                  : 'text-[var(--text-muted)] hover:text-[var(--text-primary)]'
              }`}
            >
              {opt.label}
            </button>
          ))}
        </div>
        <div className="flex items-center gap-2 text-[9px] text-[var(--text-muted)]">
          <span className="inline-flex items-center gap-1">
            <span className="w-2 h-2 rounded-full bg-[#3FD085]" /> 命中
          </span>
          <span className="inline-flex items-center gap-1">
            <span className="w-2 h-2 rounded-full bg-[#FACC15]" /> 暴扣/高光
          </span>
          <span className="inline-flex items-center gap-1">
            <span className="text-[#F87171] font-bold">×</span> 偏出/被帽
          </span>
        </div>
      </div>

      {/* 完整 NBA 全场投篮热区 SVG（严格同构 courtGeometry.ts，点击任意投篮点即刻触发 3D 慢镜回放！） */}
      <div className="relative rounded-lg overflow-hidden border border-[var(--border-gold)]/30 bg-[#070B13]">
        <svg viewBox={`0 0 100 ${SVG_VIEW_H}`} className="w-full h-auto block select-none">
          {/* 地板底纹 */}
          <rect x="0" y="0" width="100" height={SVG_VIEW_H} fill="#0B101B" />
          <rect
            x={SVG_COURT_X0}
            y={SVG_COURT_Y0}
            width={SVG_COURT_W}
            height={SVG_COURT_H}
            fill="none"
            stroke="rgba(229,193,88,0.45)"
            strokeWidth="0.45"
          />
          {/* 中线与中圈 */}
          <line
            x1="50"
            y1={SVG_COURT_Y0}
            x2="50"
            y2={SVG_COURT_Y0 + SVG_COURT_H}
            stroke="rgba(229,193,88,0.35)"
            strokeWidth="0.35"
          />
          <circle
            cx="50"
            cy={SVG_MID_Y}
            r={FT_R}
            fill="rgba(212,175,55,0.06)"
            stroke="rgba(229,193,88,0.45)"
            strokeWidth="0.35"
          />
          <text
            x="50"
            y={SVG_MID_Y + 1.3}
            textAnchor="middle"
            fontSize="3.6"
            fontWeight="800"
            fill="rgba(229,193,88,0.42)"
            fontFamily="system-ui, sans-serif"
          >
            {homeTeam.abbr}
          </text>

          {/* 左侧客队进攻半场：油漆区 + 合理冲撞区 + 罚球圈 + 精准 7.24m 三分线 + 篮筐 */}
          <rect
            x={SVG_COURT_X0}
            y={PAINT_Y}
            width={PAINT_W}
            height={PAINT_H}
            fill={`${awayTeam.colors.primary}26`}
            stroke="rgba(248,250,252,0.35)"
            strokeWidth="0.35"
          />
          <circle
            cx={SVG_COURT_X0 + PAINT_W}
            cy={SVG_MID_Y}
            r={FT_R}
            fill="none"
            stroke="rgba(248,250,252,0.22)"
            strokeWidth="0.3"
          />
          <path
            d={`M ${LEFT_HOOP_X} ${SVG_MID_Y - RA_R} A ${RA_R} ${RA_R} 0 0 1 ${LEFT_HOOP_X} ${SVG_MID_Y + RA_R}`}
            fill="none"
            stroke="rgba(248,250,252,0.26)"
            strokeWidth="0.3"
          />
          <path
            d={`M ${SVG_COURT_X0} ${CORNER_TOP_Y} L ${LEFT_CORNER_BREAK_X} ${CORNER_TOP_Y} A ${THREE_R} ${THREE_R} 0 0 1 ${LEFT_CORNER_BREAK_X} ${CORNER_BOT_Y} L ${SVG_COURT_X0} ${CORNER_BOT_Y}`}
            fill="none"
            stroke="rgba(248,250,252,0.42)"
            strokeWidth="0.4"
          />
          <circle cx={LEFT_HOOP_X} cy={SVG_MID_Y} r="1.05" fill="none" stroke="#F97316" strokeWidth="0.48" />

          {/* 右侧主队进攻半场：油漆区 + 合理冲撞区 + 罚球圈 + 精准 7.24m 三分线 + 篮筐 */}
          <rect
            x={SVG_COURT_X0 + SVG_COURT_W - PAINT_W}
            y={PAINT_Y}
            width={PAINT_W}
            height={PAINT_H}
            fill={`${homeTeam.colors.primary}26`}
            stroke="rgba(248,250,252,0.35)"
            strokeWidth="0.35"
          />
          <circle
            cx={SVG_COURT_X0 + SVG_COURT_W - PAINT_W}
            cy={SVG_MID_Y}
            r={FT_R}
            fill="none"
            stroke="rgba(248,250,252,0.22)"
            strokeWidth="0.3"
          />
          <path
            d={`M ${RIGHT_HOOP_X} ${SVG_MID_Y - RA_R} A ${RA_R} ${RA_R} 0 0 0 ${RIGHT_HOOP_X} ${SVG_MID_Y + RA_R}`}
            fill="none"
            stroke="rgba(248,250,252,0.26)"
            strokeWidth="0.3"
          />
          <path
            d={`M ${SVG_COURT_X0 + SVG_COURT_W} ${CORNER_TOP_Y} L ${RIGHT_CORNER_BREAK_X} ${CORNER_TOP_Y} A ${THREE_R} ${THREE_R} 0 0 0 ${RIGHT_CORNER_BREAK_X} ${CORNER_BOT_Y} L ${SVG_COURT_X0 + SVG_COURT_W} ${CORNER_BOT_Y}`}
            fill="none"
            stroke="rgba(248,250,252,0.42)"
            strokeWidth="0.4"
          />
          <circle cx={RIGHT_HOOP_X} cy={SVG_MID_Y} r="1.05" fill="none" stroke="#F97316" strokeWidth="0.48" />

          {/* 方向小标 */}
          <text x="10.5" y="4.3" textAnchor="middle" fontSize="2.2" fill="rgba(203,213,225,0.55)">
            ← {awayTeam.abbr} 攻框
          </text>
          <text x="89.5" y="4.3" textAnchor="middle" fontSize="2.2" fill="rgba(203,213,225,0.55)">
            {homeTeam.abbr} 攻框 →
          </text>

          {/* 逐个已揭晓投篮点（点击触发 3D 即时回放） */}
          {visibleShots.map((dot) => {
            const cx = toSvgX(dot.x);
            const cy = toSvgY(dot.y);
            const isSelected = activeReplayIdx === dot.eventIndex;
            const isHov = hovered?.eventIndex === dot.eventIndex;
            const radius = isSelected || isHov ? 1.75 : dot.isDunk ? 1.4 : 1.15;

            return (
              <g
                key={dot.eventIndex}
                className="cursor-pointer"
                onMouseEnter={() => setHovered(dot)}
                onMouseLeave={() => setHovered((prev) => (prev?.eventIndex === dot.eventIndex ? null : prev))}
                onClick={() => onReplayShot(dot.eventIndex)}
              >
                {isSelected && (
                  <circle
                    cx={cx}
                    cy={cy}
                    r="2.9"
                    fill="none"
                    stroke="#38BDF8"
                    strokeWidth="0.55"
                  />
                )}
                {dot.made ? (
                  <circle
                    cx={cx}
                    cy={cy}
                    r={radius}
                    fill={dot.isDunk || dot.isHighlight ? '#FACC15' : '#3FD085'}
                    fillOpacity={isHov || isSelected ? 1 : 0.88}
                    stroke="#070A12"
                    strokeWidth="0.35"
                  />
                ) : (
                  <g
                    stroke={dot.isBlock ? '#FB923C' : '#F87171'}
                    strokeWidth={isHov || isSelected ? '0.65' : '0.45'}
                    strokeLinecap="round"
                    opacity={isHov || isSelected ? 1 : 0.78}
                  >
                    <line x1={cx - 1.05} y1={cy - 1.05} x2={cx + 1.05} y2={cy + 1.05} />
                    <line x1={cx + 1.05} y1={cy - 1.05} x2={cx - 1.05} y2={cy + 1.05} />
                  </g>
                )}
              </g>
            );
          })}
        </svg>
      </div>

      {/* 双方投篮效率微条 */}
      <div className="grid grid-cols-2 gap-1.5 text-[10px] font-mono-code tabular-nums">
        <div className="rounded px-2 py-1 bg-white/[0.03] border border-white/10 flex items-center justify-between">
          <span className="text-[var(--text-secondary)]">{awayTeam.abbr}</span>
          <span className="text-[var(--text-primary)]">
            FG {pct(away.fgm, away.fga)} · 3P {away.tpm}/{away.tpa} · 扣 {away.dunks}
          </span>
        </div>
        <div className="rounded px-2 py-1 bg-white/[0.03] border border-white/10 flex items-center justify-between">
          <span className="text-[var(--text-secondary)]">{homeTeam.abbr}</span>
          <span className="text-[var(--text-primary)]">
            FG {pct(home.fgm, home.fga)} · 3P {home.tpm}/{home.tpa} · 扣 {home.dunks}
          </span>
        </div>
      </div>

      {/* 悬浮详情或操作引导 */}
      <div className="rounded-md px-2.5 py-1.5 bg-black/45 border border-white/10 text-[11px] flex items-center justify-between gap-2 min-h-[34px]">
        {hovered ? (
          <>
            <span className="truncate text-[var(--text-primary)]">
              <span className="font-mono-code text-[10px] text-[var(--accent-gold)] mr-1.5">
                {hovered.quarter <= 4 ? `Q${hovered.quarter}` : `OT${hovered.quarter - 4}`} {hovered.clockStr}
              </span>
              {hovered.commentary}
            </span>
            <span className="inline-flex items-center gap-1 text-[10px] text-[#38BDF8] shrink-0">
              <RotateCcw className="w-3 h-3" /> 点击回放
            </span>
          </>
        ) : (
          <span className="text-[10px] text-[var(--text-muted)]">
            提示：悬停任意投篮点查看详情，点击即可在 3D 球场慢镜回放该回合镜头
          </span>
        )}
      </div>
    </div>
  );
  }
);

SimCastShotChart.displayName = 'SimCastShotChart';

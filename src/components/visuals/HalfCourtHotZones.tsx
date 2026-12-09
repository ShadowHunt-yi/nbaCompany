import React, { useMemo, useState } from 'react';
import type { HotZoneTemp, Player } from '@/domain';
import {
  buildPlayer14ZoneProfile,
  type ShotZone14Id,
  type Zone14PlayerSplit,
} from '@/engine/courtGeometry';
import { TeamLogo } from '@/components/visuals/TeamLogo';

interface HalfCourtHotZonesProps {
  player: Pick<Player, 'id' | 'ratings' | 'hotZones' | 'stats'>;
  teamAbbr?: string;
  teamName?: string;
  teamPrimaryHex?: string;
  /** 精简模式用于 2K27 球员卡背面（不渲染交互详情条与大号标注） */
  compact?: boolean;
}

/**
 * NBA 14 分区标准半场投篮热区图（严格对标专业篮球数据平台与 NBA 2K 热区几何）
 *
 * 坐标系：viewBox="0 0 360 318"（真实 NBA 半场 50ft × 44.2ft 等比例）
 * - 顶边 y = 0 为底线（Baseline），宽 W = 360 (1 ft = 7.2 px)
 * - 篮筐中心 (cx = 180, cy = 38)（距底线 5.25 ft）
 * - 油漆区 Paint: x ∈ [122, 238] (16 ft = 115.2px), y ∈ [0, 136] (19 ft = 136.8px)
 * - 罚球圈圆心 (180, 136), 半径 r = 43.2 (6 ft)
 * - 合理冲撞区圆弧圆心 (180, 38), 半径 r = 29 (4 ft)
 * - 底角三分直线 x = 22 与 x = 338（距中心 22 ft = 158.4 px），延伸至 y = 100
 * - 三分圆弧圆心 (180, 38), 半径 R = 170 (23.75 ft)：与 x=22/338 精确交于 y = 38 + sqrt(170^2 - 158^2) = 100.7
 */
const CX = 180;
const CY = 38;
const R3 = 158;
const CORNER_L = 38;
const CORNER_R = 322;
const CORNER_Y = 107.3; // 38 + sqrt(158^2 - 142^2) ≈ 107.28
const INNER_R = 110; // 中距离内环/短底线分界弧（x=70 与 x=290）

function polar(cx: number, cy: number, r: number, degFromDown: number): [number, number] {
  // 0° = 正下方 (180, cy + r)；负角度偏左，正角度偏右
  const rad = (degFromDown * Math.PI) / 180;
  return [Number((cx + Math.sin(rad) * r).toFixed(1)), Number((cy + Math.cos(rad) * r).toFixed(1))];
}

// 预计算全部 14 分区精确无缝 SVG 路径（零缝隙、严丝合缝贴合三分弧、底角直线与油漆区！）
const ZONE_PATHS: Record<ShotZone14Id, { d: string; labelX: number; labelY: number }> = (() => {
  const [lcx, lcy] = [CORNER_L, CORNER_Y];
  const [rcx, rcy] = [CORNER_R, CORNER_Y];
  const [lWing3X, lWing3Y] = polar(CX, CY, R3, -24);
  const [rWing3X, rWing3Y] = polar(CX, CY, R3, 24);
  const [lMid3X, lMid3Y] = polar(CX, CY, R3, -50);
  const [rMid3X, rMid3Y] = polar(CX, CY, R3, 50);

  // 内环（短中投 / 肘区外缘）与三分弧同心圆交点
  const [lShortInX, lShortInY] = polar(CX, CY, INNER_R, -50);
  const [rShortInX, rShortInY] = polar(CX, CY, INNER_R, 50);

  // 罚球线/油漆区关键锚点
  const paintL = 122;
  const paintR = 238;
  const paintB = 136;
  const raBottom = 96; // 篮下冲撞区与油漆区近框水平分界

  // 半场底边 y = 318 上的 3pt 径向延伸交点
  const extendToBottom = (deg: number): [number, number] => {
    const rad = (deg * Math.PI) / 180;
    const t = (318 - CY) / Math.cos(rad);
    return [Number((CX + Math.sin(rad) * t).toFixed(1)), 318];
  };
  const [botLWX, botLWY] = extendToBottom(-24);
  const [botRWX, botRWY] = extendToBottom(24);

  return {
    // 1. 左底角三分（加宽底角通道以便清晰横排显示命中率，1:1 复刻图二观感）
    three_left_corner: {
      d: `M 0 0 L ${CORNER_L} 0 L ${lcx} ${lcy} L 0 ${lcy} Z`,
      labelX: 19,
      labelY: 50,
    },
    // 2. 右底角三分
    three_right_corner: {
      d: `M ${CORNER_R} 0 L 360 0 L 360 ${rcy} L ${rcx} ${rcy} Z`,
      labelX: 341,
      labelY: 50,
    },
    // 3. 左翼 45° 三分
    three_left_wing: {
      d: `M 0 ${lcy} L ${lcx} ${lcy} A ${R3} ${R3} 0 0 0 ${lWing3X} ${lWing3Y} L ${botLWX} ${botLWY} L 0 318 Z`,
      labelX: 54,
      labelY: 244,
    },
    // 4. 弧顶正中三分
    three_top: {
      d: `M ${lWing3X} ${lWing3Y} A ${R3} ${R3} 0 0 0 ${rWing3X} ${rWing3Y} L ${botRWX} ${botRWY} L ${botLWX} ${botLWY} Z`,
      labelX: 180,
      labelY: 238,
    },
    // 5. 右翼 45° 三分
    three_right_wing: {
      d: `M ${rWing3X} ${rWing3Y} A ${R3} ${R3} 0 0 0 ${rcx} ${rcy} L 360 ${rcy} L 360 318 L ${botRWX} ${botRWY} Z`,
      labelX: 306,
      labelY: 244,
    },
    // 6. 左底线近中投（油漆区左侧上方）
    mid_left_short: {
      d: `M 70 0 L ${paintL} 0 L ${paintL} 112 L ${lShortInX} ${lShortInY} A ${INNER_R} ${INNER_R} 0 0 1 70 38 Z`,
      labelX: 96,
      labelY: 50,
    },
    // 7. 左底线长两分（底角三分线与短中投之间）
    mid_left_deep: {
      d: `M ${CORNER_L} 0 L 70 0 L 70 38 A ${INNER_R} ${INNER_R} 0 0 0 ${lShortInX} ${lShortInY} L ${lMid3X} ${lMid3Y} A ${R3} ${R3} 0 0 1 ${lcx} ${lcy} Z`,
      labelX: 66,
      labelY: 112,
    },
    // 8. 右底线近中投
    mid_right_short: {
      d: `M ${paintR} 0 L 290 0 L 290 38 A ${INNER_R} ${INNER_R} 0 0 1 ${rShortInX} ${rShortInY} L ${paintR} 112 Z`,
      labelX: 264,
      labelY: 50,
    },
    // 9. 右底线长两分
    mid_right_deep: {
      d: `M 290 0 L ${CORNER_R} 0 L ${rcx} ${rcy} A ${R3} ${R3} 0 0 1 ${rMid3X} ${rMid3Y} L ${rShortInX} ${rShortInY} A ${INNER_R} ${INNER_R} 0 0 0 290 38 Z`,
      labelX: 294,
      labelY: 112,
    },
    // 10. 左肘区 45° 中投
    mid_left_wing: {
      d: `M ${lMid3X} ${lMid3Y} L ${lShortInX} ${lShortInY} L ${paintL} 112 L ${paintL} ${paintB} L 146 ${paintB} L ${lWing3X} ${lWing3Y} A ${R3} ${R3} 0 0 1 ${lMid3X} ${lMid3Y} Z`,
      labelX: 104,
      labelY: 158,
    },
    // 11. 罚球线弧顶中投
    mid_center: {
      d: `M 146 ${paintB} L 214 ${paintB} L ${rWing3X} ${rWing3Y} A ${R3} ${R3} 0 0 1 ${lWing3X} ${lWing3Y} Z`,
      labelX: 180,
      labelY: 175,
    },
    // 12. 右肘区 45° 中投
    mid_right_wing: {
      d: `M 214 ${paintB} L ${paintR} ${paintB} L ${paintR} 112 L ${rShortInX} ${rShortInY} L ${rMid3X} ${rMid3Y} A ${R3} ${R3} 0 0 1 ${rWing3X} ${rWing3Y} Z`,
      labelX: 256,
      labelY: 158,
    },
    // 13. 合理冲撞区（篮下）
    rim: {
      d: `M ${paintL} 0 L ${paintR} 0 L ${paintR} ${raBottom} L ${paintL} ${raBottom} Z`,
      labelX: 180,
      labelY: 50,
    },
    // 14. 油漆区近框（非冲撞区）
    paint_non_ra: {
      d: `M ${paintL} ${raBottom} L ${paintR} ${raBottom} L ${paintR} ${paintB} L ${paintL} ${paintB} Z`,
      labelX: 180,
      labelY: 120,
    },
  };
})();

function getZoneFillStyle(temp: HotZoneTemp): { fill: string; textColor: string; badgeCls: string; label: string } {
  if (temp === 'hot') {
    return {
      fill: 'rgba(220, 62, 62, 0.56)',
      textColor: '#FFF5F5',
      badgeCls: 'bg-[#EF4444]/20 border-[#F87171]/60 text-[#FECACA]',
      label: '热区 +2.0%~2.2%',
    };
  }
  if (temp === 'cold') {
    return {
      fill: 'rgba(68, 125, 214, 0.44)',
      textColor: '#DBEAFE',
      badgeCls: 'bg-[#3B82F6]/20 border-[#60A5FA]/60 text-[#BFDBFE]',
      label: '冷区 -2.4%',
    };
  }
  return {
    fill: 'rgba(202, 169, 102, 0.34)',
    textColor: '#F3EFE4',
    badgeCls: 'bg-[#D4AF37]/15 border-[#D4AF37]/45 text-[#FDE68A]',
    label: '常态 0%',
  };
}

export const HalfCourtHotZones: React.FC<HalfCourtHotZonesProps> = React.memo(
  ({ player, teamAbbr, teamName, teamPrimaryHex = '#D4AF37', compact = false }) => {
    const splits = useMemo(() => buildPlayer14ZoneProfile(player), [player]);
    const [hoveredId, setHoveredId] = useState<ShotZone14Id | null>(null);
    const activeZone: Zone14PlayerSplit | null = hoveredId ? splits[hoveredId] : null;
    const uid = `hcz-${player.id.replace(/[^a-zA-Z0-9]/g, '')}-${compact ? 'c' : 'f'}`;

    const hotCount = Object.values(splits).filter((z) => z.temp === 'hot').length;
    const coldCount = Object.values(splits).filter((z) => z.temp === 'cold').length;

    return (
      <div className={compact ? 'w-full' : 'space-y-2'}>
        {!compact && (
          <div className="flex flex-wrap items-center justify-between gap-1 text-[11px]">
            <div className="flex items-center gap-2">
              <span className="inline-flex items-center gap-1 text-[#FCA5A5]">
                <span className="w-2.5 h-2.5 rounded-sm bg-[#DC3E3E]/80 border border-[#FCA5A5]/60" />
                热区 ({hotCount})
              </span>
              <span className="inline-flex items-center gap-1 text-[#FDE68A]">
                <span className="w-2.5 h-2.5 rounded-sm bg-[#CAA966]/55 border border-[#FDE68A]/45" />
                常态
              </span>
              <span className="inline-flex items-center gap-1 text-[#93C5FD]">
                <span className="w-2.5 h-2.5 rounded-sm bg-[#447DD6]/70 border border-[#93C5FD]/60" />
                冷区 ({coldCount})
              </span>
            </div>
            <span className="text-[10px] font-mono-code text-[var(--text-muted)]">
              NBA 14 标准分区 · 悬停查看
            </span>
          </div>
        )}

        <div className="relative rounded-xl overflow-hidden border border-white/15 bg-[#121621] shadow-[inset_0_0_24px_rgba(0,0,0,0.65)]">
          <svg
            viewBox="0 0 360 318"
            className="w-full h-auto block select-none"
            role="img"
            aria-label="NBA 14 分区半场投篮热区图"
          >
            <defs>
              {/* 细腻纵向枫木球场木纹底图（对标真实转播热区质感） */}
              <pattern id={`${uid}-wood`} width="18" height="48" patternUnits="userSpaceOnUse">
                <rect width="18" height="48" fill="#1C212E" />
                <rect x="0" y="0" width="8.5" height="48" fill="#232938" />
                <line x1="9" y1="0" x2="9" y2="48" stroke="#0F131C" strokeWidth="0.6" strokeOpacity="0.65" />
                <line x1="18" y1="0" x2="18" y2="48" stroke="#0F131C" strokeWidth="0.6" strokeOpacity="0.65" />
                <line x1="0" y1="24" x2="9" y2="24" stroke="#0F131C" strokeWidth="0.5" strokeOpacity="0.45" />
                <line x1="9" y1="10" x2="18" y2="10" stroke="#0F131C" strokeWidth="0.5" strokeOpacity="0.45" />
              </pattern>
            </defs>

            {/* 地板木纹底层 */}
            <rect x="0" y="0" width="360" height="318" fill={`url(#${uid}-wood)`} />

            {/* 14 个无接缝标准投篮分区色块 */}
            {(Object.keys(ZONE_PATHS) as ShotZone14Id[]).map((zid) => {
              const geom = ZONE_PATHS[zid];
              const split = splits[zid];
              const st = getZoneFillStyle(split.temp);
              const isHovered = hoveredId === zid;
              return (
                <g
                  key={zid}
                  onMouseEnter={() => !compact && setHoveredId(zid)}
                  onMouseLeave={() => !compact && setHoveredId((cur) => (cur === zid ? null : cur))}
                  className={compact ? undefined : 'cursor-pointer transition-opacity'}
                >
                  <path
                    d={geom.d}
                    fill={st.fill}
                    stroke={isHovered ? '#FDE047' : 'rgba(248, 250, 252, 0.72)'}
                    strokeWidth={isHovered ? 2.4 : 1.35}
                    fillOpacity={isHovered ? 0.92 : 0.78}
                  />
                </g>
              );
            })}

            {/* ===== 标准 NBA 白色半场球场标线（叠加在 14 色块之上，视觉锐利如实景转播） ===== */}
            <g fill="none" stroke="rgba(248, 250, 252, 0.92)" pointerEvents="none">
              {/* 边线与底线 */}
              <rect x="1" y="1" width="358" height="316" strokeWidth="2.2" />

              {/* 油漆区外框与内道双线 */}
              <rect x="122" y="0" width="116" height="136" strokeWidth="2.2" />
              <line x1="136" y1="0" x2="136" y2="136" strokeWidth="1.4" strokeOpacity="0.85" />
              <line x1="224" y1="0" x2="224" y2="136" strokeWidth="1.4" strokeOpacity="0.85" />

              {/* 罚球圈（下半实线 + 上半虚线） */}
              <path d="M 136.8 136 A 43.2 43.2 0 0 0 223.2 136" strokeWidth="2.0" />
              <path
                d="M 136.8 136 A 43.2 43.2 0 0 1 223.2 136"
                strokeWidth="1.6"
                strokeDasharray="5 4"
                strokeOpacity="0.72"
              />

              {/* 合理冲撞区弧线 + 篮板 + 篮筐 */}
              <path d="M 151 38 A 29 29 0 0 0 209 38" strokeWidth="1.9" />
              <line x1="158" y1="24" x2="202" y2="24" strokeWidth="2.6" />
              <circle cx={CX} cy={CY} r="7.2" stroke="#F97316" strokeWidth="2.3" />

              {/* 标准三分线（双底角直线 + 23.75ft 弧线） */}
              <path
                d={`M ${CORNER_L} 0 L ${CORNER_L} ${CORNER_Y} A ${R3} ${R3} 0 0 0 ${CORNER_R} ${CORNER_Y} L ${CORNER_R} 0`}
                strokeWidth="2.6"
              />

              {/* 底部中圈半圆（对标图二底部球队 Logo 徽章位） */}
              <path d="M 136 318 A 44 44 0 0 1 224 318" strokeWidth="2.4" fill="#0E131F" fillOpacity="0.72" />
            </g>

            {/* 14 分区实时命中率百分比数字（全区清晰横排展示，1:1 复刻图二专业视觉） */}
            {!compact &&
              (Object.keys(ZONE_PATHS) as ShotZone14Id[]).map((zid) => {
                const geom = ZONE_PATHS[zid];
                const split = splits[zid];
                const isCorner = zid === 'three_left_corner' || zid === 'three_right_corner';
                return (
                  <text
                    key={`lbl-${zid}`}
                    x={geom.labelX}
                    y={geom.labelY}
                    textAnchor="middle"
                    dominantBaseline="central"
                    fill="#FFFFFF"
                    fontSize={isCorner ? 11 : 13.5}
                    fontWeight="800"
                    fontFamily="'Barlow Condensed', 'Inter', system-ui, sans-serif"
                    pointerEvents="none"
                    style={{ textShadow: '0 1px 4px rgba(0,0,0,0.92)' }}
                  >
                    {split.fgPct.toFixed(1)}%
                  </text>
                );
              })}

            {/* 精简版（球员卡背面）显示简洁区域命中率 */}
            {compact &&
              (['rim', 'mid_center', 'three_left_wing', 'three_top', 'three_right_wing'] as ShotZone14Id[]).map(
                (zid) => {
                  const geom = ZONE_PATHS[zid];
                  const split = splits[zid];
                  return (
                    <text
                      key={`clbl-${zid}`}
                      x={geom.labelX}
                      y={geom.labelY}
                      textAnchor="middle"
                      dominantBaseline="central"
                      fill="#FFFFFF"
                      fontSize="14"
                      fontWeight="800"
                      fontFamily="'Barlow Condensed', system-ui, sans-serif"
                      pointerEvents="none"
                      style={{ textShadow: '0 1px 4px rgba(0,0,0,0.92)' }}
                    >
                      {split.fgPct.toFixed(0)}%
                    </text>
                  );
                }
              )}
          </svg>

          {/* 底部中圈嵌入真实球队矢量 Logo（1:1 复刻图二底部球队徽章视觉质感） */}
          {teamAbbr && !compact && (
            <div className="pointer-events-none absolute left-1/2 -translate-x-1/2 bottom-1">
              <TeamLogo
                abbr={teamAbbr}
                name={teamName}
                primaryColor={teamPrimaryHex}
                size="sm"
              />
            </div>
          )}
        </div>

        {/* 悬停分区精确数据浮条 */}
        {!compact && (
          <div className="rounded-lg bg-black/50 border border-white/10 px-2.5 py-1.5 flex items-center justify-between gap-2 text-[11px] min-h-[30px]">
            {activeZone ? (
              <>
                <span className="font-semibold text-[var(--text-primary)] truncate">
                  {activeZone.labelZh}
                </span>
                <div className="flex items-center gap-2 shrink-0">
                  <span className="font-display text-sm font-bold text-[var(--accent-gold-hover)] tabular-nums">
                    {activeZone.fgPct.toFixed(1)}%
                  </span>
                  <span
                    className={`text-[10px] px-1.5 py-0.5 rounded border font-mono-code ${
                      getZoneFillStyle(activeZone.temp).badgeCls
                    }`}
                  >
                    {activeZone.engineModPct > 0
                      ? `热区 +${activeZone.engineModPct.toFixed(1)}%`
                      : activeZone.engineModPct < 0
                        ? `冷区 ${activeZone.engineModPct.toFixed(1)}%`
                        : '常态 0%'}
                  </span>
                </div>
              </>
            ) : (
              <span className="text-[var(--text-muted)]">
                将鼠标悬停于半场 14 个投篮分区，查看精准命中率与引擎实时修正幅度
              </span>
            )}
          </div>
        )}
      </div>
    );
  }
);

HalfCourtHotZones.displayName = 'HalfCourtHotZones';

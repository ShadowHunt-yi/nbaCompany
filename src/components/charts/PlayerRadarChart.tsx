import React, { useMemo } from 'react';
import type { PlayerRatings } from '@/domain';

interface PlayerRadarChartProps {
  ratings: PlayerRatings;
  accentColor?: string;
  height?: number;
}

const VIEW_W = 280;
const VIEW_H = 216;
const CX = VIEW_W / 2;
const CY = VIEW_H / 2;
const RADIUS = 68;
const DOMAIN_MIN = 40;
const DOMAIN_MAX = 100;
const GRID_LEVELS = [0.25, 0.5, 0.75, 1];

// 6 axes clockwise starting from 12 o'clock (-90°)
const AXIS_ANGLES = Array.from({ length: 6 }, (_, i) => (-Math.PI / 2) + (i * Math.PI) / 3);
const AXIS_VECTORS = AXIS_ANGLES.map((rad) => ({
  cos: Math.cos(rad),
  sin: Math.sin(rad),
}));

const GRID_RING_POINTS = GRID_LEVELS.map((level) =>
  AXIS_VECTORS.map(
    ({ cos, sin }) => `${(CX + cos * RADIUS * level).toFixed(2)},${(CY + sin * RADIUS * level).toFixed(2)}`
  ).join(' ')
);

const AXIS_SPOKES = AXIS_VECTORS.map(({ cos, sin }) => ({
  x2: Number((CX + cos * RADIUS).toFixed(2)),
  y2: Number((CY + sin * RADIUS).toFixed(2)),
}));

const LABEL_POSITIONS: ReadonlyArray<{
  x: number;
  y: number;
  anchor: 'start' | 'middle' | 'end';
}> = [
  { x: CX, y: CY - RADIUS - 17, anchor: 'middle' },
  { x: CX + AXIS_VECTORS[1].cos * RADIUS + 10, y: CY + AXIS_VECTORS[1].sin * RADIUS - 3, anchor: 'start' },
  { x: CX + AXIS_VECTORS[2].cos * RADIUS + 10, y: CY + AXIS_VECTORS[2].sin * RADIUS + 5, anchor: 'start' },
  { x: CX, y: CY + RADIUS + 19, anchor: 'middle' },
  { x: CX + AXIS_VECTORS[4].cos * RADIUS - 10, y: CY + AXIS_VECTORS[4].sin * RADIUS + 5, anchor: 'end' },
  { x: CX + AXIS_VECTORS[5].cos * RADIUS - 10, y: CY + AXIS_VECTORS[5].sin * RADIUS - 3, anchor: 'end' },
];

function normalizeRating(value: number): number {
  const clamped = Math.max(DOMAIN_MIN, Math.min(DOMAIN_MAX, value));
  return (clamped - DOMAIN_MIN) / (DOMAIN_MAX - DOMAIN_MIN);
}

export const PlayerRadarChart: React.FC<PlayerRadarChartProps> = React.memo(
  ({ ratings, accentColor = 'var(--accent-gold)', height = 205 }) => {
    const { axes, polygonPoints, vertices, ariaLabel } = useMemo(() => {
      const items = [
        { axis: '终结', value: Math.round(ratings.finishing) },
        { axis: '投射', value: Math.round(ratings.shooting) },
        { axis: '组织', value: Math.round(ratings.playmaking) },
        { axis: '防守', value: Math.round(ratings.defense) },
        { axis: '篮板', value: Math.round(ratings.rebounding) },
        { axis: '体能', value: Math.round(ratings.athleticism) },
      ];

      const pts = items.map((item, idx) => {
        const r = RADIUS * normalizeRating(item.value);
        const { cos, sin } = AXIS_VECTORS[idx];
        return {
          x: Number((CX + cos * r).toFixed(2)),
          y: Number((CY + sin * r).toFixed(2)),
        };
      });

      return {
        axes: items,
        polygonPoints: pts.map((p) => `${p.x},${p.y}`).join(' '),
        vertices: pts,
        ariaLabel: `六维能力雷达图：${items.map((i) => `${i.axis} ${i.value}`).join('，')}`,
      };
    }, [
      ratings.finishing,
      ratings.shooting,
      ratings.playmaking,
      ratings.defense,
      ratings.rebounding,
      ratings.athleticism,
    ]);

    return (
      <div style={{ width: '100%', height }}>
        <svg
          viewBox={`0 0 ${VIEW_W} ${VIEW_H}`}
          width="100%"
          height="100%"
          preserveAspectRatio="xMidYMid meet"
          role="img"
          aria-label={ariaLabel}
          className="block select-none overflow-visible"
        >
          <title>{ariaLabel}</title>

          {/* 六边形同心网格环（对应 55 / 70 / 85 / 100 能力档位） */}
          {GRID_RING_POINTS.map((points, idx) => (
            <polygon
              key={GRID_LEVELS[idx]}
              points={points}
              fill="none"
              stroke={idx === GRID_RING_POINTS.length - 1 ? 'rgba(255,255,255,0.16)' : 'rgba(255,255,255,0.09)'}
              strokeWidth={idx === GRID_RING_POINTS.length - 1 ? 1.1 : 0.9}
            />
          ))}

          {/* 六条辐射轴线 */}
          {AXIS_SPOKES.map((spoke, idx) => (
            <line
              key={idx}
              x1={CX}
              y1={CY}
              x2={spoke.x2}
              y2={spoke.y2}
              stroke="rgba(255,255,255,0.08)"
              strokeWidth={0.9}
            />
          ))}

          {/* 能力多边形填充与描边 */}
          <polygon
            points={polygonPoints}
            fill={accentColor}
            fillOpacity={0.22}
            stroke={accentColor}
            strokeWidth={1.75}
            strokeLinejoin="round"
          />

          {/* 顶点圆点 */}
          {vertices.map((pt, idx) => (
            <circle
              key={axes[idx].axis}
              cx={pt.x}
              cy={pt.y}
              r={2.5}
              fill={accentColor}
              stroke="#090C14"
              strokeWidth={1}
            />
          ))}

          {/* 六维属性名称与数值 */}
          {axes.map((item, idx) => {
            const pos = LABEL_POSITIONS[idx];
            return (
              <text
                key={item.axis}
                x={pos.x}
                y={pos.y}
                textAnchor={pos.anchor}
                dominantBaseline="central"
                fontSize={11}
                fontWeight={500}
                fill="#A2ACC0"
              >
                {item.axis}{' '}
                <tspan fill="#F1F5F9" fontWeight={700}>
                  {item.value}
                </tspan>
              </text>
            );
          })}
        </svg>
      </div>
    );
  }
);

PlayerRadarChart.displayName = 'PlayerRadarChart';

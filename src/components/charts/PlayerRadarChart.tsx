import React, { useMemo } from 'react';
import {
  PolarAngleAxis,
  PolarGrid,
  PolarRadiusAxis,
  Radar,
  RadarChart,
  ResponsiveContainer,
} from 'recharts';
import type { PlayerRatings } from '@/domain';

interface PlayerRadarChartProps {
  ratings: PlayerRatings;
  accentColor?: string;
  height?: number;
}

export const PlayerRadarChart: React.FC<PlayerRadarChartProps> = ({
  ratings,
  accentColor = 'var(--accent-gold)',
  height = 205,
}) => {
  const data = useMemo(
    () => [
      { axis: '终结', value: ratings.finishing },
      { axis: '投射', value: ratings.shooting },
      { axis: '组织', value: ratings.playmaking },
      { axis: '防守', value: ratings.defense },
      { axis: '篮板', value: ratings.rebounding },
      { axis: '体能', value: ratings.athleticism },
    ],
    [
      ratings.finishing,
      ratings.shooting,
      ratings.playmaking,
      ratings.defense,
      ratings.rebounding,
      ratings.athleticism,
    ]
  );

  return (
    <div style={{ width: '100%', height }}>
      <ResponsiveContainer width="100%" height="100%">
        <RadarChart data={data} outerRadius="72%">
          <PolarGrid stroke="rgba(255,255,255,0.1)" />
          <PolarAngleAxis
            dataKey="axis"
            tick={{ fill: '#A2ACC0', fontSize: 11, fontWeight: 500 }}
          />
          <PolarRadiusAxis
            domain={[40, 100]}
            tick={false}
            axisLine={false}
          />
          <Radar
            dataKey="value"
            stroke={accentColor}
            strokeWidth={1.75}
            fill={accentColor}
            fillOpacity={0.22}
            isAnimationActive={false}
          />
        </RadarChart>
      </ResponsiveContainer>
    </div>
  );
};

import React, { useId } from 'react';
import type { BadgeCategory, BadgeTier } from '@/domain';
import { resolveCanonicalBadgeId } from '@/data/cbaConstants';

interface BadgeEmblem2KProps {
  badgeId: string;
  tier: BadgeTier;
  category: BadgeCategory;
  size?: 'xs' | 'sm' | 'md' | 'lg';
  className?: string;
}

interface TierVisual {
  outerGrad: [string, string, string];
  innerGrad: [string, string];
  rimStroke: string;
  glyphColor: string;
  accentGlow: string;
  ribbonBg: string;
  ribbonText: string;
  stars: number;
}

const TIER_VISUAL: Record<BadgeTier, TierVisual> = {
  bronze: {
    outerGrad: ['#E0A370', '#A4622D', '#5C3114'],
    innerGrad: ['#2A180D', '#160D08'],
    rimStroke: '#F0BE8C',
    glyphColor: '#F3C99E',
    accentGlow: 'rgba(180, 108, 48, 0.35)',
    ribbonBg: '#7C431D',
    ribbonText: '#FDE4C8',
    stars: 0,
  },
  silver: {
    outerGrad: ['#F8FAFC', '#94A3B8', '#475569'],
    innerGrad: ['#1E2634', '#0F141D'],
    rimStroke: '#E2E8F0',
    glyphColor: '#F1F5F9',
    accentGlow: 'rgba(203, 213, 225, 0.34)',
    ribbonBg: '#475569',
    ribbonText: '#F8FAFC',
    stars: 0,
  },
  gold: {
    outerGrad: ['#FEF08A', '#EAB308', '#854D0E'],
    innerGrad: ['#271E08', '#141005'],
    rimStroke: '#FDE047',
    glyphColor: '#FEF08A',
    accentGlow: 'rgba(234, 179, 8, 0.45)',
    ribbonBg: '#A16207',
    ribbonText: '#FEF9C3',
    stars: 1,
  },
  hof: {
    outerGrad: ['#F5D0FE', '#9333EA', '#4C1D95'],
    innerGrad: ['#23113B', '#11091F'],
    rimStroke: '#E879F9',
    glyphColor: '#F5D0FE',
    accentGlow: 'rgba(168, 85, 247, 0.55)',
    ribbonBg: '#6B21A8',
    ribbonText: '#FAE8FF',
    stars: 2,
  },
  legend: {
    outerGrad: ['#FEF08A', '#FB7185', '#B91C1C'],
    innerGrad: ['#350C14', '#18060A'],
    rimStroke: '#FDA4AF',
    glyphColor: '#FFF1F2',
    accentGlow: 'rgba(244, 63, 94, 0.68)',
    ribbonBg: '#BE123C',
    ribbonText: '#FFE4E6',
    stars: 3,
  },
};

const CAT_UNDERGLOW: Record<BadgeCategory, string> = {
  finishing: '#3B82F6',
  shooting: '#22C55E',
  playmaking: '#F59E0B',
  defense: '#EF4444',
  rebounding: '#A855F7',
};

const SIZE_PX: Record<'xs' | 'sm' | 'md' | 'lg', number> = {
  xs: 26,
  sm: 36,
  md: 48,
  lg: 64,
};

/**
 * 针对 NBA 2K26/2K27 官方 40 枚徽章逐一定制的辨识度矢量图腾路径（viewBox 0 0 64 72，核心图标绘制于 cx=32 cy=34 r=13）
 */
function renderBadgeGlyph(rawId: string, color: string): React.ReactNode {
  const id = resolveCanonicalBadgeId(rawId);
  switch (id) {
    // ===== FINISHING (11) =====
    case 'posterizer':
      return (
        <g stroke={color} strokeWidth="2.3" strokeLinecap="round" strokeLinejoin="round" fill="none">
          <path d="M21 26h22" />
          <path d="M25 26l2 10h10l2-10" />
          <circle cx="32" cy="21" r="4.2" fill={color} stroke="none" />
          <path d="M24 43l8-5 8 5" />
        </g>
      );
    case 'slasher':
      return (
        <g stroke={color} strokeWidth="2.3" strokeLinecap="round" strokeLinejoin="round" fill="none">
          <path d="M21 42L38 22" />
          <path d="M31 22h7v7" />
          <path d="M22 30l6 4-4 7" />
          <circle cx="40" cy="39" r="3" fill={color} stroke="none" />
        </g>
      );
    case 'aerial_wizard':
      return (
        <g stroke={color} strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" fill="none">
          <path d="M19 37c4-9 11-14 19-14" strokeDasharray="3 2.5" />
          <circle cx="41" cy="24" r="3.6" fill={color} stroke="none" />
          <path d="M26 43l6-10 6 5" />
          <path d="M20 26l4 2-2 4" />
        </g>
      );
    case 'float_game':
      return (
        <g stroke={color} strokeWidth="2.2" strokeLinecap="round" fill="none">
          <path d="M20 42C24 22 38 20 44 33" />
          <circle cx="33" cy="23" r="3.4" fill={color} stroke="none" />
          <path d="M39 36h6" />
        </g>
      );
    case 'hook_specialist':
      return (
        <g stroke={color} strokeWidth="2.4" strokeLinecap="round" fill="none">
          <path d="M25 43V29a7 7 0 0 1 14 0v2" />
          <circle cx="39" cy="34" r="3.2" fill={color} stroke="none" />
        </g>
      );
    case 'layup_mixmaster':
      return (
        <g stroke={color} strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" fill="none">
          <path d="M22 43l7-7-5-6 9-9" />
          <path d="M28 21h5v5" />
          <circle cx="41" cy="37" r="3.2" fill={color} stroke="none" />
        </g>
      );
    case 'paint_prodigy':
      return (
        <g stroke={color} strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" fill="none">
          <rect x="22" y="23" width="20" height="20" rx="2" />
          <path d="M27 23v11a5 5 0 0 0 10 0V23" />
          <circle cx="32" cy="30" r="2.6" fill={color} stroke="none" />
        </g>
      );
    case 'post_fade_phenom':
      return (
        <g stroke={color} strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" fill="none">
          <path d="M36 43c-2-7-6-12-12-16" />
          <circle cx="24" cy="23" r="3.2" fill={color} stroke="none" />
          <path d="M29 22c6-2 11 0 14 5" strokeDasharray="2.5 2.5" />
          <path d="M39 27h5v-5" />
        </g>
      );
    case 'post_powerhouse':
      return (
        <g stroke={color} strokeWidth="2.3" strokeLinecap="round" strokeLinejoin="round" fill="none">
          <path d="M22 42l5-16h10l5 16" />
          <path d="M25 32h14" />
          <circle cx="32" cy="21" r="3.4" fill={color} stroke="none" />
        </g>
      );
    case 'post_up_poet':
      return (
        <g stroke={color} strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" fill="none">
          <path d="M22 39c3-8 17-8 20 0" />
          <path d="M26 30c3-7 9-7 12 0" />
          <circle cx="32" cy="22" r="2.8" fill={color} stroke="none" />
          <path d="M39 35l4 4-4 3" />
        </g>
      );
    case 'rise_up':
      return (
        <g stroke={color} strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" fill="none">
          <path d="M32 44V21" />
          <path d="M24 29l8-9 8 9" />
          <path d="M25 37l7-6 7 6" />
        </g>
      );

    // ===== SHOOTING (5) =====
    case 'deadeye':
      return (
        <g stroke={color} strokeWidth="2.1" strokeLinecap="round" fill="none">
          <circle cx="32" cy="33" r="10.5" />
          <circle cx="32" cy="33" r="4.5" />
          <circle cx="32" cy="33" r="1.8" fill={color} stroke="none" />
          <path d="M32 19v5M32 42v5M18 33h5M41 33h5" />
        </g>
      );
    case 'limitless_range':
      return (
        <g stroke={color} strokeWidth="2.1" strokeLinecap="round" fill="none">
          <path d="M20 40a15 15 0 0 1 24 0" />
          <path d="M24 42a10 10 0 0 1 16 0" opacity="0.7" />
          <circle cx="32" cy="22" r="3.6" fill={color} stroke="none" />
          <path d="M27 25l-4 4M37 25l4 4" />
        </g>
      );
    case 'mini_marksman':
      return (
        <g stroke={color} strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" fill="none">
          <path d="M21 43V32" />
          <path d="M34 43V23" />
          <path d="M21 31c4-7 11-10 21-9" strokeDasharray="2.5 2.5" />
          <circle cx="42" cy="23" r="3" fill={color} stroke="none" />
        </g>
      );
    case 'set_shot':
      return (
        <g stroke={color} strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" fill="none">
          <path d="M20 42h24" />
          <path d="M25 42l7-14 7 14" />
          <circle cx="32" cy="22" r="3.6" fill={color} stroke="none" />
        </g>
      );
    case 'shifty_shooter':
      return (
        <g stroke={color} strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" fill="none">
          <path d="M21 42l8-6-5-6 12-8" />
          <path d="M22 25h6M19 31h5" opacity="0.75" />
          <circle cx="39" cy="22" r="3.4" fill={color} stroke="none" />
        </g>
      );

    // ===== PLAYMAKING (9) =====
    case 'ankle_assassin':
      return (
        <g stroke={color} strokeWidth="2.3" strokeLinecap="round" strokeLinejoin="round" fill="none">
          <path d="M35 19l-10 13h8l-6 13 14-15h-8l2-11z" fill={color} fillOpacity="0.18" />
        </g>
      );
    case 'bail_out':
      return (
        <g stroke={color} strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" fill="none">
          <path d="M22 39c0-10 8-16 19-16" />
          <path d="M36 19l5 4-5 4" />
          <circle cx="22" cy="40" r="3" fill={color} stroke="none" />
        </g>
      );
    case 'break_starter':
      return (
        <g stroke={color} strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" fill="none">
          <path d="M19 41C26 24 36 22 44 26" />
          <path d="M39 22l5 4-5 4" />
          <rect x="19" y="39" width="7" height="4" rx="1" fill={color} stroke="none" />
        </g>
      );
    case 'floor_general':
      return (
        <g stroke={color} strokeWidth="2.1" strokeLinecap="round" strokeLinejoin="round" fill="none">
          <circle cx="32" cy="33" r="11" />
          <path d="M27 33h10M32 27v12" />
          <circle cx="32" cy="33" r="3.4" fill={color} stroke="none" />
        </g>
      );
    case 'handles_for_days':
      return (
        <g stroke={color} strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" fill="none">
          <path d="M22 33a10 10 0 1 1 3 7" />
          <path d="M21 38l4 2 1-5" />
          <circle cx="32" cy="33" r="3.5" fill={color} stroke="none" />
        </g>
      );
    case 'lightning_launch':
      return (
        <g stroke={color} strokeWidth="2.3" strokeLinecap="round" strokeLinejoin="round" fill="none">
          <path d="M20 40h10M18 33h12M21 26h8" opacity="0.7" />
          <path d="M34 21l9 12-9 12" />
        </g>
      );
    case 'strong_handle':
      return (
        <g stroke={color} strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" fill="none">
          <circle cx="32" cy="33" r="9.5" />
          <path d="M26 30h12M26 36h12" />
          <path d="M22 25l3 3M42 25l-3 3" />
        </g>
      );
    case 'unpluckable':
      return (
        <g stroke={color} strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" fill="none">
          <rect x="24" y="31" width="16" height="12" rx="3" />
          <path d="M27 31v-4a5 5 0 0 1 10 0v4" />
          <circle cx="32" cy="37" r="1.8" fill={color} stroke="none" />
        </g>
      );
    case 'versatile_visionary':
      return (
        <g stroke={color} strokeWidth="2.1" strokeLinecap="round" strokeLinejoin="round" fill="none">
          <path d="M18 33s6-9 14-9 14 9 14 9-6 9-14 9-14-9-14-9z" />
          <circle cx="32" cy="33" r="4" fill={color} stroke="none" />
        </g>
      );

    // ===== DEFENSE (10) =====
    case 'three_and_d':
      return (
        <g stroke={color} strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" fill="none">
          <path d="M21 42l8-14 4 6 9-12" />
          <path d="M37 22h5v5" />
          <path d="M20 26l6 4" opacity="0.7" />
        </g>
      );
    case 'glove':
      return (
        <g stroke={color} strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" fill="none">
          <path d="M24 35v-9a2 2 0 0 1 4 0v5" />
          <path d="M28 31v-9a2 2 0 0 1 4 0v9" />
          <path d="M32 31v-8a2 2 0 0 1 4 0v8" />
          <path d="M36 31v-6a2 2 0 0 1 4 0v10c0 5-3.5 8-8 8s-8-3-8-8z" />
        </g>
      );
    case 'high_flying_denier':
      return (
        <g stroke={color} strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" fill="none">
          <path d="M21 38l11-16 11 16" />
          <path d="M26 29h12" />
          <path d="M23 21l18 18" opacity="0.85" />
        </g>
      );
    case 'immovable_enforcer':
      return (
        <g stroke={color} strokeWidth="2.3" strokeLinecap="round" strokeLinejoin="round" fill="none">
          <path d="M21 24l11-4 11 4v10c0 6-5 9-11 11-6-2-11-5-11-11V24z" />
          <path d="M32 25v14M26 32h12" />
        </g>
      );
    case 'interceptor':
      return (
        <g stroke={color} strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" fill="none">
          <path d="M19 33h26" strokeDasharray="3 3" opacity="0.65" />
          <path d="M32 21v24" />
          <path d="M26 27l6-6 6 6" />
          <circle cx="32" cy="33" r="3" fill={color} stroke="none" />
        </g>
      );
    case 'off_ball_pest':
      return (
        <g stroke={color} strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" fill="none">
          <circle cx="26" cy="27" r="4" />
          <circle cx="38" cy="39" r="4" />
          <path d="M29 30l6 6" />
          <path d="M23 39l6-3M35 27l6-3" opacity="0.7" />
        </g>
      );
    case 'lockdown':
      return (
        <g stroke={color} strokeWidth="2.3" strokeLinecap="round" strokeLinejoin="round" fill="none">
          <path d="M22 25l8 8-8 8" />
          <path d="M42 25l-8 8 8 8" />
          <circle cx="32" cy="33" r="3" fill={color} stroke="none" />
        </g>
      );
    case 'rim_protector':
      return (
        <g stroke={color} strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" fill="none">
          <path d="M20 25h24" />
          <path d="M24 25l3 10h10l3-10" />
          <path d="M24 41l16-14" />
          <path d="M24 27l16 14" />
        </g>
      );
    case 'pick_dodger':
      return (
        <g stroke={color} strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" fill="none">
          <rect x="29" y="29" width="6" height="12" rx="1.5" fill={color} fillOpacity="0.28" />
          <path d="M20 39c0-11 6-17 12-17s12 6 12 17" />
          <path d="M40 35l4 4 3-4" />
        </g>
      );
    case 'post_lockdown':
      return (
        <g stroke={color} strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" fill="none">
          <path d="M21 42V24h22v18" />
          <path d="M27 33h10" />
          <path d="M32 28v10" />
        </g>
      );

    // ===== REBOUNDING & GENERAL (5) =====
    case 'glass_cleaner':
      return (
        <g stroke={color} strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" fill="none">
          <rect x="20" y="23" width="24" height="18" rx="2.5" />
          <rect x="27" y="29" width="10" height="8" rx="1" />
          <path d="M26 44h12" />
        </g>
      );
    case 'rebound_chaser':
      return (
        <g stroke={color} strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" fill="none">
          <circle cx="32" cy="33" r="9.5" strokeDasharray="4 2.5" />
          <circle cx="32" cy="33" r="4" fill={color} stroke="none" />
          <path d="M32 19v5M46 33h-5M18 33h5M32 47v-5" />
        </g>
      );
    case 'brick_wall':
      return (
        <g stroke={color} strokeWidth="2.1" strokeLinecap="round" strokeLinejoin="round" fill="none">
          <rect x="20" y="24" width="24" height="18" rx="1.5" />
          <path d="M20 30h24M20 36h24M28 24v6M36 30v6M28 36v6" />
        </g>
      );
    case 'pogo_stick':
      return (
        <g stroke={color} strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" fill="none">
          <path d="M26 24l6-5 6 5" />
          <path d="M26 28l12 3-12 4 12 4-12 4" />
        </g>
      );
    case 'slippery_off_ball':
    default:
      return (
        <g stroke={color} strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" fill="none">
          <path d="M21 42c6-4 4-10 11-12s7-8 11-10" />
          <path d="M38 19l5 1-1 5" />
          <circle cx="22" cy="41" r="2.6" fill={color} stroke="none" />
        </g>
      );
  }
}

/**
 * 正统 NBA 2K26 / 2K27 金属多边形盾徽组件
 * - 五阶梯真实金属材质：铜牌 / 银牌 / 金牌 / 名人堂 HOF 紫晶 / 传奇 Legend 赤焰金
 * - 40 枚官方徽章各具独立矢量图腾，彻底告别平庸文字圆点列表
 */
export const BadgeEmblem2K: React.FC<BadgeEmblem2KProps> = React.memo(
  ({ badgeId, tier, category, size = 'md', className = '' }) => {
    const px = SIZE_PX[size];
    const vis = TIER_VISUAL[tier];
    const catColor = CAT_UNDERGLOW[category] ?? '#D4AF37';
    const rawId = useId();
    const uid = `b2k-${rawId.replace(/[^a-zA-Z0-9_-]/g, '')}`;

    return (
      <div
        className={`relative inline-flex items-center justify-center shrink-0 select-none ${className}`}
        style={{
          width: px,
          height: Math.round(px * 1.12),
          filter:
            tier === 'legend' || tier === 'hof'
              ? `drop-shadow(0 0 ${size === 'lg' ? 10 : 6}px ${vis.accentGlow})`
              : `drop-shadow(0 2px 4px rgba(0,0,0,0.65))`,
        }}
      >
        <svg
          viewBox="0 0 64 72"
          width={px}
          height={Math.round(px * 1.12)}
          className="overflow-visible"
          aria-hidden="true"
        >
          <defs>
            <linearGradient id={`${uid}-outer`} x1="0%" y1="0%" x2="100%" y2="100%">
              <stop offset="0%" stopColor={vis.outerGrad[0]} />
              <stop offset="50%" stopColor={vis.outerGrad[1]} />
              <stop offset="100%" stopColor={vis.outerGrad[2]} />
            </linearGradient>
            <linearGradient id={`${uid}-inner`} x1="15%" y1="0%" x2="85%" y2="100%">
              <stop offset="0%" stopColor={vis.innerGrad[0]} />
              <stop offset="100%" stopColor={vis.innerGrad[1]} />
            </linearGradient>
            <radialGradient id={`${uid}-glow`} cx="50%" cy="38%" r="54%">
              <stop offset="0%" stopColor={catColor} stopOpacity={tier === 'legend' ? 0.45 : 0.32} />
              <stop offset="100%" stopColor={catColor} stopOpacity="0" />
            </radialGradient>
          </defs>

          {/* 2K 标志性六角盾牌金属外框 */}
          <path
            d="M32 3 L58 14 V41 C58 54.5 46.5 64 32 69 C17.5 64 6 54.5 6 41 V14 Z"
            fill={`url(#${uid}-outer)`}
            stroke={vis.rimStroke}
            strokeWidth="1.6"
          />

          {/* 内部深色金属盾面 */}
          <path
            d="M32 7.5 L53.5 16.8 V40.5 C53.5 51.5 44 59.5 32 64 C20 59.5 10.5 51.5 10.5 40.5 V16.8 Z"
            fill={`url(#${uid}-inner)`}
          />

          {/* 分类氛围底光 */}
          <path
            d="M32 7.5 L53.5 16.8 V40.5 C53.5 51.5 44 59.5 32 64 C20 59.5 10.5 51.5 10.5 40.5 V16.8 Z"
            fill={`url(#${uid}-glow)`}
          />

          {/* 顶面高光倒角 */}
          <path
            d="M32 8.2 L52 17 L32 23 L12 17 Z"
            fill="#FFFFFF"
            fillOpacity={tier === 'legend' || tier === 'hof' ? 0.2 : 0.12}
          />

          {/* 徽章专属矢量图腾 */}
          {renderBadgeGlyph(badgeId, vis.glyphColor)}

          {/* 底部阶梯星冠（金牌 1 星 · HOF 2 星 · Legend 3 星） */}
          {vis.stars > 0 && (
            <g fill={vis.outerGrad[0]}>
              {vis.stars === 1 && <circle cx="32" cy="56" r="2.3" />}
              {vis.stars === 2 && (
                <>
                  <circle cx="27.5" cy="56" r="2.2" />
                  <circle cx="36.5" cy="56" r="2.2" />
                </>
              )}
              {vis.stars === 3 && (
                <>
                  <circle cx="24" cy="55.5" r="2.0" />
                  <circle cx="32" cy="57.2" r="2.5" />
                  <circle cx="40" cy="55.5" r="2.0" />
                </>
              )}
            </g>
          )}
        </svg>
      </div>
    );
  }
);

BadgeEmblem2K.displayName = 'BadgeEmblem2K';

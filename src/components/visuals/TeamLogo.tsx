import React, { useState } from 'react';
import { getTeamLogoUrl } from '@/data/playerMedia';

export type TeamLogoSize = 'xs' | 'sm' | 'md' | 'lg' | 'xl';

interface TeamLogoProps {
  abbr: string;
  name?: string;
  primaryColor?: string;
  size?: TeamLogoSize;
  className?: string;
}

const SIZE_CLASSES: Record<TeamLogoSize, { box: string; text: string }> = {
  xs: { box: 'w-4 h-4', text: 'text-[8px]' },
  sm: { box: 'w-6 h-6', text: 'text-[9px]' },
  md: { box: 'w-8 h-8', text: 'text-[10px]' },
  lg: { box: 'w-11 h-11', text: 'text-xs' },
  xl: { box: 'w-14 h-14', text: 'text-sm' },
};

/**
 * 球队官方矢量队徽组件（读取 public/assets/teams/{ABBR}.svg，零 JS 内联体积，懒加载 + 自动优雅降级徽章）
 */
export const TeamLogo: React.FC<TeamLogoProps> = React.memo(
  ({ abbr, name, primaryColor = '#D4AF37', size = 'sm', className = '' }) => {
    const [failedUrl, setFailedUrl] = useState<string | null>(null);
    const url = getTeamLogoUrl(abbr);
    const sz = SIZE_CLASSES[size];

    if (!url || failedUrl === url) {
      return (
        <span
          aria-label={name ?? abbr}
          className={`${sz.box} ${sz.text} inline-flex items-center justify-center rounded-md font-display font-extrabold tracking-tight text-white shrink-0 select-none border border-white/15 ${className}`}
          style={{
            background: `linear-gradient(135deg, ${primaryColor}CC 0%, rgba(10,14,22,0.92) 100%)`,
          }}
        >
          {abbr.slice(0, 3)}
        </span>
      );
    }

    return (
      <img
        src={url}
        alt={name ?? abbr}
        draggable={false}
        loading="lazy"
        decoding="async"
        onError={() => setFailedUrl(url)}
        className={`${sz.box} object-contain shrink-0 select-none drop-shadow-[0_1px_4px_rgba(0,0,0,0.55)] ${className}`}
      />
    );
  }
);

TeamLogo.displayName = 'TeamLogo';

import React, { useEffect, useState } from 'react';
import { ensureAllHistoryPortraitIndex, getPlayerPortraitUrl } from '@/data/playerMedia';

export type PlayerAvatarSize = 'xs' | 'sm' | 'md' | 'lg' | 'xl';

interface PlayerAvatarProps {
  name: string;
  englishName?: string;
  position?: string;
  jersey?: number;
  ovr?: number;
  accentColor?: string;
  size?: PlayerAvatarSize;
  className?: string;
  allowCdnFallback?: boolean;
}

const SIZE_META: Record<PlayerAvatarSize, { box: string; jersey: string; pos: string }> = {
  xs: { box: 'w-7 h-7 rounded-lg', jersey: 'text-[10px]', pos: 'text-[8px]' },
  sm: { box: 'w-9 h-9 rounded-lg', jersey: 'text-xs', pos: 'text-[8px]' },
  md: { box: 'w-11 h-11 rounded-xl', jersey: 'text-sm', pos: 'text-[9px]' },
  lg: { box: 'w-16 h-16 rounded-2xl', jersey: 'text-lg', pos: 'text-[10px]' },
  xl: { box: 'w-20 h-20 rounded-2xl', jersey: 'text-xl', pos: 'text-[11px]' },
};

function getOvrRingClass(ovr?: number): string {
  if (!ovr) return 'border-white/15';
  if (ovr >= 94) return 'border-[#F43F5E]/70 shadow-[0_0_12px_rgba(244,63,94,0.28)]';
  if (ovr >= 88) return 'border-[var(--accent-gold)]/70 shadow-[0_0_10px_rgba(212,175,55,0.24)]';
  if (ovr >= 82) return 'border-[#C084FC]/55';
  return 'border-white/15';
}

/**
 * 球员真实透明大头照头像组件
 * - 优先命中本地 public/assets/players/（零外网依赖、按需懒加载、异步解码不阻塞主线程）
 * - 历史名宿支持 NBA 官方 CDN 回退；无图或离线时无缝渲染 2K 球衣背号微章，永不出现裂图
 */
export const PlayerAvatar: React.FC<PlayerAvatarProps> = React.memo(
  ({
    name,
    englishName,
    position,
    jersey,
    ovr,
    accentColor = '#D4AF37',
    size = 'sm',
    className = '',
    allowCdnFallback = true,
  }) => {
    const [indexRevision, setIndexRevision] = useState(0);
    const url = getPlayerPortraitUrl(englishName, allowCdnFallback);
    const [failed, setFailed] = useState(false);

    useEffect(() => {
      setFailed(false);
    }, [url]);

    // 若非本地球员（如 1984/1991/2002 历史年代球员）暂无同步命中，按需懒加载 5,198 人全历史索引补图
    useEffect(() => {
      if (!url && englishName && allowCdnFallback && indexRevision === 0) {
        let active = true;
        void ensureAllHistoryPortraitIndex().then(() => {
          if (active) setIndexRevision(1);
        });
        return () => {
          active = false;
        };
      }
      return undefined;
    }, [url, englishName, allowCdnFallback, indexRevision]);

    const sz = SIZE_META[size];
    const ring = getOvrRingClass(ovr);
    const isPhotoJpg = Boolean(url && /\.jpe?g(\?|$)/i.test(url));

    return (
      <div
        title={name}
        className={`${sz.box} ${ring} relative overflow-hidden border shrink-0 select-none flex items-end justify-center ${className}`}
        style={{
          background: `radial-gradient(circle at 50% 24%, ${accentColor}38 0%, rgba(12,16,26,0.96) 78%)`,
        }}
      >
        {url && !failed ? (
          <>
            <img
              src={url}
              alt={name}
              crossOrigin={url.startsWith('http') ? 'anonymous' : undefined}
              draggable={false}
              loading="lazy"
              decoding="async"
              onError={() => setFailed(true)}
              className={
                isPhotoJpg
                  ? 'w-full h-full object-cover object-top'
                  : 'w-full h-full object-contain object-bottom pt-0.5 scale-[1.02]'
              }
            />
            <div className="pointer-events-none absolute inset-x-0 bottom-0 h-1/4 bg-gradient-to-t from-[#080B13]/85 to-transparent" />
          </>
        ) : (
          <div className="w-full h-full flex flex-col items-center justify-center leading-none">
            <span className={`${sz.jersey} font-display font-extrabold text-[var(--text-primary)] tabular-nums`}>
              {jersey !== undefined ? `#${jersey}` : name.slice(0, 1)}
            </span>
            {position && (
              <span
                className={`${sz.pos} font-mono-code font-bold mt-0.5`}
                style={{ color: accentColor }}
              >
                {position}
              </span>
            )}
          </div>
        )}
      </div>
    );
  }
);

PlayerAvatar.displayName = 'PlayerAvatar';

import React, { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  Award,
  Crown,
  Download,
  Flame,
  Maximize2,
  RotateCw,
  Shield,
  Sparkles,
  Star,
  X,
} from 'lucide-react';
import type { BadgeTier } from '@/domain';
import { ensureAllHistoryPortraitIndex, getPlayerPortraitUrl } from '@/data/playerMedia';
import { cn } from '@/utils/cn';

interface SignatureTagSummary {
  readonly isSuperstar: boolean;
  readonly signatureTag?: string;
}

type ResolveSignatureFn = (
  englishName: string | undefined,
  position: string,
  fallbackId?: string
) => SignatureTagSummary;

const FALLBACK_SIGNATURE: SignatureTagSummary = { isSuperstar: false };
let cachedResolveSignature: ResolveSignatureFn | null = null;
let signatureLoadPromise: Promise<ResolveSignatureFn | null> | null = null;

function ensureSignatureResolver(): Promise<ResolveSignatureFn | null> {
  if (cachedResolveSignature) return Promise.resolve(cachedResolveSignature);
  if (!signatureLoadPromise) {
    signatureLoadPromise = import('@/features/simcast/signatureProfiles')
      .then((mod) => {
        cachedResolveSignature = mod.resolveSignatureProfile;
        return cachedResolveSignature;
      })
      .catch(() => null);
  }
  return signatureLoadPromise;
}
import { TeamLogo } from './TeamLogo';
import { HalfCourtHotZones } from './HalfCourtHotZones';
import {
  getPlayerCardTheme,
  getRatingValueColor,
  type UnifiedPlayerCardData,
} from './playerCardTheme';

interface PlayerCard2KProps {
  data: UnifiedPlayerCardData;
  variant?: 'showcase' | 'grid';
  /** 是否开启鼠标 3D 倾角与全息反光跟随 */
  interactiveTilt?: boolean;
  /** 仅 showcase 生效：外部受控翻转状态 */
  flipped?: boolean;
  onToggleFlip?: () => void;
  onClick?: () => void;
  className?: string;
}

const BADGE_CHIP_CLS: Record<BadgeTier, string> = {
  legend: 'bg-[#DC2626]/30 border-[#FB7185]/75 text-[#FFE4E6]',
  hof: 'bg-[#7C3AED]/30 border-[#C084FC]/70 text-[#F3E8FF]',
  gold: 'bg-[#CA8A04]/25 border-[#FACC15]/60 text-[#FEF08A]',
  silver: 'bg-slate-400/20 border-slate-300/45 text-slate-100',
  bronze: 'bg-[#B45309]/25 border-[#F59E0B]/45 text-[#FDE68A]',
};

/**
 * NBA 2K27 MyTEAM × Panini Prizm 典藏全息球员卡
 * - 支持 7 阶宝石稀有度（暗物质/银河蛋白石/粉钻/蓝钻/紫晶/红宝石/鎏金）
 * - 支持零 React 重渲染的 60fps 鼠标 3D 倾角 + 动态镜面全息折射
 * - showcase 模式支持正反面 3D 立体翻转（正面典藏英雄卡 / 背面球探热区与徽章档案卡）
 */
export const PlayerCard2K: React.FC<PlayerCard2KProps> = React.memo(
  ({
    data,
    variant = 'showcase',
    interactiveTilt = true,
    flipped = false,
    onToggleFlip,
    onClick,
    className = '',
  }) => {
    const tiltRef = useRef<HTMLDivElement>(null);
    const glareRef = useRef<HTMLDivElement>(null);
    const [historyIdxTick, setHistoryIdxTick] = useState(0);
    const portraitUrl = useMemo(
      () => getPlayerPortraitUrl(data.englishName, true),
      // eslint-disable-next-line react-hooks/exhaustive-deps
      [data.englishName, historyIdxTick]
    );
    const isPhotoPortrait = Boolean(portraitUrl && /\.jpe?g(\?|$)/i.test(portraitUrl));
    const [imgFailed, setImgFailed] = useState(false);

    useEffect(() => {
      setImgFailed(false);
    }, [portraitUrl]);

    useEffect(() => {
      if (portraitUrl || !data.englishName) return;
      let cancelled = false;
      void ensureAllHistoryPortraitIndex().then(() => {
        if (!cancelled) setHistoryIdxTick((v) => v + 1);
      });
      return () => {
        cancelled = true;
      };
    }, [portraitUrl, data.englishName]);

    const [sigResolver, setSigResolver] = useState<ResolveSignatureFn | null>(
      () => cachedResolveSignature
    );

    useEffect(() => {
      if (sigResolver) return;
      let cancelled = false;
      void ensureSignatureResolver().then((fn) => {
        if (!cancelled && fn) {
          setSigResolver(() => fn);
        }
      });
      return () => {
        cancelled = true;
      };
    }, [sigResolver]);

    const theme = useMemo(() => getPlayerCardTheme(data.ovr), [data.ovr]);
    const sig = useMemo(
      () =>
        sigResolver
          ? sigResolver(data.englishName, data.position, data.id)
          : FALLBACK_SIGNATURE,
      [sigResolver, data.englishName, data.position, data.id]
    );

    const handleMouseMove = (e: React.MouseEvent<HTMLDivElement>) => {
      if (!interactiveTilt || !tiltRef.current) return;
      const rect = tiltRef.current.getBoundingClientRect();
      const px = (e.clientX - rect.left) / Math.max(1, rect.width);
      const py = (e.clientY - rect.top) / Math.max(1, rect.height);
      const maxDeg = variant === 'grid' ? 8 : 11;
      const ry = (px - 0.5) * maxDeg * 2;
      const rx = -(py - 0.5) * maxDeg * 2;
      tiltRef.current.style.transform = `rotateX(${rx.toFixed(2)}deg) rotateY(${ry.toFixed(2)}deg) scale3d(1.018, 1.018, 1.018)`;
      if (glareRef.current) {
        glareRef.current.style.opacity = '1';
        glareRef.current.style.background = `radial-gradient(circle at ${(px * 100).toFixed(1)}% ${(py * 100).toFixed(1)}%, rgba(255,255,255,0.34) 0%, rgba(255,255,255,0.06) 36%, transparent 72%)`;
      }
    };

    const handleMouseLeave = () => {
      if (!tiltRef.current) return;
      tiltRef.current.style.transform = 'rotateX(0deg) rotateY(0deg) scale3d(1, 1, 1)';
      if (glareRef.current) {
        glareRef.current.style.opacity = '0';
      }
    };

    const ratingList = [
      { label: '终结', val: data.ratings.finishing },
      { label: '投射', val: data.ratings.shooting },
      { label: '组织', val: data.ratings.playmaking },
      { label: '防守', val: data.ratings.defense },
      { label: '篮板', val: data.ratings.rebounding },
      { label: '运动', val: data.ratings.athleticism },
    ];

      // ===================== 紧凑卡墙形态（Grid Gallery Card） =====================
    if (variant === 'grid') {
      return (
        <div
          className={cn('card2k-perspective select-none', className)}
          onMouseMove={handleMouseMove}
          onMouseLeave={handleMouseLeave}
        >
          {/* 外层不设 clip-path，以 drop-shadow 完整呈现 7 阶宝石光环（彻底修复 clip-path 裁掉 box-shadow！） */}
          <div
            ref={tiltRef}
            role={onClick ? 'button' : undefined}
            tabIndex={onClick ? 0 : undefined}
            onClick={onClick}
            onKeyDown={
              onClick
                ? (e) => {
                    if (e.key === 'Enter' || e.key === ' ') {
                      e.preventDefault();
                      onClick();
                    }
                  }
                : undefined
            }
            className={cn('card2k-tilt relative group', onClick && 'cursor-pointer')}
            style={{
              filter: `drop-shadow(0 12px 22px rgba(0,0,0,0.62)) drop-shadow(0 0 14px ${theme.glowRgba})`,
            }}
          >
            <div
              className="card2k-chamfer-sm p-[1.5px]"
              style={{ background: theme.frameGradient }}
            >
              <div
                className="card2k-chamfer-sm relative overflow-hidden flex flex-col justify-between h-[314px] bg-[#080B13]"
                style={{ background: theme.surfaceGradient }}
              >
              {/* 球队环境光 + Prizm 棱镜纹理 */}
              <div
                className="pointer-events-none absolute inset-0 opacity-75"
                style={{
                  background: `radial-gradient(circle at 60% 34%, ${data.teamPrimaryHex}50 0%, transparent 62%)`,
                }}
              />
              {theme.hasPrismaticFoil && (
                <div
                  className="pointer-events-none absolute inset-0 opacity-40 card2k-prism-sweep mix-blend-screen"
                  style={{ backgroundImage: theme.foilGradient }}
                />
              )}
              <div
                ref={glareRef}
                className="pointer-events-none absolute inset-0 opacity-0 transition-opacity duration-200 mix-blend-overlay z-30"
              />

              {/* 背景巨型水印背号 */}
              <div className="pointer-events-none absolute right-2 top-8 font-display text-[88px] font-black leading-none text-white/[0.06] tracking-tighter select-none">
                {data.jersey !== undefined ? `#${data.jersey}` : data.teamAbbr}
              </div>

              {/* 顶部：左上 OVR 宝石盾 + 右上徽章/荣誉 */}
              <div className="relative z-10 px-2.5 pt-2.5 flex items-start justify-between gap-1">
                <div
                  className="rounded-lg px-2 py-1 border backdrop-blur-md text-center min-w-[54px]"
                  style={{
                    background: 'rgba(6, 9, 16, 0.82)',
                    borderColor: `${theme.borderHex}99`,
                  }}
                >
                  <div
                    className="text-[8px] font-bold tracking-wider uppercase leading-none"
                    style={{ color: theme.accentHex }}
                  >
                    {theme.labelZh}
                  </div>
                  <div className="font-display text-3xl font-black text-white leading-none tabular-nums mt-0.5">
                    {data.ovr}
                  </div>
                  <div
                    className="text-[10px] font-mono-code font-bold leading-none mt-0.5"
                    style={{ color: theme.borderHex }}
                  >
                    {data.position}
                  </div>
                </div>

                <div className="flex flex-col items-end gap-1">
                  <div className="flex items-center gap-1">
                    {data.eraVersionTag && (
                      <span className="text-[8px] px-1.5 py-0.5 rounded bg-black/70 border border-white/25 text-slate-100 font-mono-code font-bold">
                        {data.eraVersionTag}
                      </span>
                    )}
                    {data.isNBA75 && (
                      <span className="text-[8px] px-1.5 py-0.5 rounded bg-[var(--accent-gold-soft)] border border-[var(--border-gold)] text-[var(--accent-gold-hover)] font-bold">
                        75大
                      </span>
                    )}
                    <TeamLogo
                      abbr={data.teamAbbr}
                      name={data.teamName}
                      primaryColor={data.teamPrimaryHex}
                      size="xs"
                    />
                  </div>
                  <div className="flex items-center gap-1 text-[9px] font-mono-code">
                    {data.badgeCounts.legend > 0 && (
                      <span className="px-1 rounded bg-[#DC2626]/40 border border-[#FB7185]/65 text-[#FFE4E6] font-bold">
                        🔥{data.badgeCounts.legend}
                      </span>
                    )}
                    {data.badgeCounts.hof > 0 && (
                      <span className="px-1 rounded bg-[#7C3AED]/40 border border-[#C084FC]/65 text-[#F3E8FF] font-bold">
                        ✦{data.badgeCounts.hof}
                      </span>
                    )}
                  </div>
                  {data.injuredLabel && (
                    <span className="text-[8px] px-1 rounded bg-[#991B1B]/75 border border-[#F87171]/60 text-[#FEE2E2]">
                      {data.injuredLabel}
                    </span>
                  )}
                </div>
              </div>

              {/* 中央真实大头照舞台（独立绝对定位层，顶部留足净空绝不截断头顶与发型！） */}
              <div className="pointer-events-none absolute inset-x-0 top-2.5 bottom-[114px] z-[6] flex items-end justify-center overflow-hidden">
                {portraitUrl && !imgFailed ? (
                  isPhotoPortrait ? (
                    <div className="w-[144px] h-[164px] rounded-t-full overflow-hidden border border-white/15 shadow-[0_10px_22px_rgba(0,0,0,0.85)]">
                      <img
                        src={portraitUrl}
                        alt={data.name}
                        loading="lazy"
                        decoding="async"
                        draggable={false}
                        onError={() => setImgFailed(true)}
                        className="w-full h-full object-cover object-top group-hover:scale-[1.03] transition-transform duration-300"
                        crossOrigin={portraitUrl.startsWith('http') ? 'anonymous' : undefined}
                      />
                    </div>
                  ) : (
                    <img
                      src={portraitUrl}
                      alt={data.name}
                      loading="lazy"
                      decoding="async"
                      draggable={false}
                      onError={() => setImgFailed(true)}
                      className="max-h-full max-w-[92%] h-[168px] w-auto object-contain object-bottom drop-shadow-[0_10px_18px_rgba(0,0,0,0.85)] group-hover:scale-[1.03] transition-transform duration-300"
                      crossOrigin={portraitUrl.startsWith('http') ? 'anonymous' : undefined}
                    />
                  )
                ) : (
                  <div className="h-[130px] flex items-center justify-center font-display text-5xl font-black text-white/20">
                    {data.jersey !== undefined ? `#${data.jersey}` : data.teamAbbr}
                  </div>
                )}
                <div className="absolute inset-x-0 bottom-0 h-14 bg-gradient-to-t from-[#070A12] via-[#070A12]/80 to-transparent" />
              </div>

              {/* 占位弹性区保持顶部盾牌与底部铭牌自然分层 */}
              <div className="flex-1 pointer-events-none" />

              {/* 底部铭牌与核心数据条 */}
              <div className="relative z-20 px-2.5 pb-2.5 pt-1 bg-gradient-to-t from-[#06080F] via-[#070A12]/96 to-transparent">
                <div
                  className="h-[1.5px] w-full mb-1.5 opacity-80"
                  style={{ background: theme.frameGradient }}
                />
                <div className="text-center">
                  <div className="font-display text-lg font-extrabold text-white leading-tight truncate">
                    {data.name}
                  </div>
                  <div className="text-[9px] text-[var(--text-secondary)] truncate mt-0.5">
                    {sig.isSuperstar && sig.signatureTag
                      ? `★ ${sig.signatureTag}`
                      : data.archetype}
                  </div>
                </div>

                {/* 场均三项微条 */}
                <div className="mt-2 grid grid-cols-3 gap-1 text-center rounded-md bg-white/[0.04] border border-white/10 py-1 font-mono-code tabular-nums">
                  <div>
                    <div className="text-[8px] text-[var(--text-muted)]">得分</div>
                    <div className="text-[11px] font-bold text-white">{data.ppg}</div>
                  </div>
                  <div className="border-x border-white/10">
                    <div className="text-[8px] text-[var(--text-muted)]">篮板</div>
                    <div className="text-[11px] font-bold text-[var(--text-primary)]">{data.rpg}</div>
                  </div>
                  <div>
                    <div className="text-[8px] text-[var(--text-muted)]">助攻</div>
                    <div className="text-[11px] font-bold text-[var(--text-primary)]">{data.apg}</div>
                  </div>
                </div>

                <div className="mt-1.5 flex items-center justify-between text-[9px] font-mono-code text-[var(--text-muted)]">
                  <span className="truncate">
                    {data.salaryText ?? (data.rings > 0 ? `💍 ${data.rings}冠` : data.teamAbbr)}
                  </span>
                  <span style={{ color: theme.accentHex }}>
                    {data.pot ? `POT ${data.pot}` : `${data.allStars}★`}
                  </span>
                </div>
              </div>
            </div>
            </div>
          </div>
        </div>
      );
    }

    // ===================== 典藏赏析翻转形态（Showcase Card） =====================
    return (
      <div
        className={cn('card2k-perspective w-full max-w-[348px] mx-auto select-none', className)}
        onMouseMove={handleMouseMove}
        onMouseLeave={handleMouseLeave}
      >
        <div
          ref={tiltRef}
          className="card2k-tilt relative w-full aspect-[348/486]"
          style={{
            filter: `drop-shadow(0 18px 34px rgba(0,0,0,0.75)) drop-shadow(0 0 22px ${theme.glowRgba})`,
          }}
        >
          <div className={cn('card2k-flip-inner', flipped && 'is-flipped')}>
            {/* ========== 正面：典藏全息英雄卡面 ========== */}
            <div
              className="card2k-face card2k-chamfer p-[2px]"
              style={{ background: theme.frameGradient }}
            >
              <div
                className="card2k-chamfer relative w-full h-full overflow-hidden flex flex-col justify-between bg-[#070A12]"
                style={{ background: theme.surfaceGradient }}
              >
                {/* 球队主题光晕 + 斜向 Prizm 金属条纹 + 全息扫光 */}
                <div
                  className="pointer-events-none absolute inset-0"
                  style={{
                    background: `radial-gradient(circle at 56% 32%, ${data.teamPrimaryHex}58 0%, transparent 62%)`,
                  }}
                />
                <div
                  className="pointer-events-none absolute inset-0 opacity-[0.07]"
                  style={{
                    backgroundImage:
                      'repeating-linear-gradient(125deg, #ffffff 0px, #ffffff 10px, transparent 10px, transparent 36px)',
                  }}
                />
                {theme.hasPrismaticFoil && (
                  <div
                    className="pointer-events-none absolute inset-0 opacity-45 card2k-prism-sweep mix-blend-screen"
                    style={{ backgroundImage: theme.foilGradient }}
                  />
                )}
                <div
                  ref={glareRef}
                  className="pointer-events-none absolute inset-0 opacity-0 transition-opacity duration-200 mix-blend-overlay z-30"
                />

                {/* 巨型水印背号 */}
                <div className="pointer-events-none absolute right-3 top-12 font-display text-[118px] font-black leading-none text-white/[0.06] tracking-tighter">
                  {data.jersey !== undefined ? `#${data.jersey}` : data.teamAbbr}
                </div>

                {/* 顶部信息区 */}
                <div className="relative z-10 px-3.5 pt-3.5 flex items-start justify-between gap-2">
                  {/* 左上 2K 宝石 OVR 盾牌 */}
                  <div
                    className="rounded-xl px-2.5 py-2 border backdrop-blur-md text-center min-w-[74px]"
                    style={{
                      background: 'rgba(6, 9, 16, 0.85)',
                      borderColor: `${theme.borderHex}BB`,
                      boxShadow: `inset 0 1px 0 rgba(255,255,255,0.18), 0 6px 18px rgba(0,0,0,0.45)`,
                    }}
                  >
                    <div
                      className="text-[9px] font-extrabold tracking-widest uppercase leading-none"
                      style={{ color: theme.accentHex }}
                    >
                      {theme.labelZh}
                    </div>
                    <div className="font-display text-[44px] font-black text-white leading-[0.95] tabular-nums mt-1">
                      {data.ovr}
                    </div>
                    <div
                      className="text-xs font-display font-bold tracking-wider leading-none mt-1"
                      style={{ color: theme.borderHex }}
                    >
                      {data.secondaryPosition ? `${data.position}/${data.secondaryPosition}` : data.position}
                    </div>
                    <div className="mt-1.5 pt-1 border-t border-white/15 flex items-center justify-center gap-1">
                      <TeamLogo
                        abbr={data.teamAbbr}
                        name={data.teamName}
                        primaryColor={data.teamPrimaryHex}
                        size="xs"
                      />
                      {data.jersey !== undefined && (
                        <span className="font-mono-code text-[10px] font-bold text-slate-200">
                          #{data.jersey}
                        </span>
                      )}
                    </div>
                  </div>

                  {/* 右上版本标签 + 2K27 徽章宝石柱 */}
                  <div className="flex flex-col items-end gap-1.5">
                    <div className="text-right">
                      <div
                        className="text-[9px] font-mono-code font-bold tracking-wider uppercase"
                        style={{ color: theme.accentHex }}
                      >
                        {data.editionTag}
                      </div>
                      <div className="text-[9px] font-mono-code text-slate-400">
                        {data.serialCode}
                      </div>
                    </div>

                    <div className="flex flex-col items-end gap-1">
                      {data.badgeCounts.legend > 0 && (
                        <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-[#DC2626]/38 border border-[#FB7185]/75 text-[10px] font-mono-code font-bold text-[#FFE4E6]">
                          <Flame className="w-2.5 h-2.5" /> 传奇 {data.badgeCounts.legend}
                        </span>
                      )}
                      {data.badgeCounts.hof > 0 && (
                        <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-[#7C3AED]/38 border border-[#C084FC]/70 text-[10px] font-mono-code font-bold text-[#F3E8FF]">
                          <Sparkles className="w-2.5 h-2.5" /> HOF {data.badgeCounts.hof}
                        </span>
                      )}
                      {data.badgeCounts.gold > 0 && (
                        <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-[#CA8A04]/32 border border-[#FACC15]/60 text-[10px] font-mono-code font-bold text-[#FEF08A]">
                          <Star className="w-2.5 h-2.5" /> 金牌 {data.badgeCounts.gold}
                        </span>
                      )}
                      {data.isNBA75 && (
                        <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-[var(--accent-gold-soft)] border border-[var(--border-gold)] text-[10px] font-bold text-[var(--accent-gold-hover)]">
                          <Crown className="w-2.5 h-2.5" /> NBA 75 大
                        </span>
                      )}
                      {data.dynamicDuoName && (
                        <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-[#0C4A6E]/65 border border-[#38BDF8]/65 text-[9px] font-semibold text-[#E0F2FE]">
                          DUO · {data.dynamicDuoName}
                        </span>
                      )}
                    </div>
                  </div>
                </div>

                {/* 中央英雄肖像区（绝对定位层：顶部净空独立于右上徽章数量，彻底杜绝头顶被裁切！） */}
                <div className="pointer-events-none absolute inset-x-0 top-3 bottom-[168px] z-[6] flex items-end justify-center overflow-hidden">
                  {portraitUrl && !imgFailed ? (
                    isPhotoPortrait ? (
                      <div className="w-[206px] h-[228px] rounded-t-full overflow-hidden border border-white/15 shadow-[0_14px_26px_rgba(0,0,0,0.92)]">
                        <img
                          src={portraitUrl}
                          alt={data.name}
                          decoding="async"
                          draggable={false}
                          onError={() => setImgFailed(true)}
                          className="w-full h-full object-cover object-top"
                          crossOrigin={portraitUrl.startsWith('http') ? 'anonymous' : undefined}
                        />
                      </div>
                    ) : (
                      <img
                        src={portraitUrl}
                        alt={data.name}
                        decoding="async"
                        draggable={false}
                        onError={() => setImgFailed(true)}
                        className="max-h-[92%] max-w-[92%] h-[232px] w-auto object-contain object-bottom translate-x-1 drop-shadow-[0_14px_24px_rgba(0,0,0,0.92)]"
                        crossOrigin={portraitUrl.startsWith('http') ? 'anonymous' : undefined}
                      />
                    )
                  ) : (
                    <div className="h-[200px] flex items-center justify-center font-display text-7xl font-black text-white/15">
                      {data.jersey !== undefined ? `#${data.jersey}` : data.teamAbbr}
                    </div>
                  )}
                  <div className="absolute inset-x-0 bottom-0 h-20 bg-gradient-to-t from-[#060810] via-[#060810]/85 to-transparent" />
                </div>

                {/* 占位弹性区保持顶部 OVR 盾牌与底部六维铭牌自然分层 */}
                <div className="flex-1 pointer-events-none" />

                {/* 底部铭牌 + 招牌绝技 + 六维矩阵 + 场均数据 */}
                <div className="relative z-20 px-3.5 pb-3 pt-1 bg-gradient-to-t from-[#05070D] via-[#060810]/98 to-transparent">
                  <div
                    className="h-[2px] w-full mb-2"
                    style={{ background: theme.frameGradient }}
                  />

                  <div className="text-center">
                    <div className="font-display text-[26px] font-black text-white leading-none tracking-wide truncate">
                      {data.name}
                    </div>
                    <div className="text-[10px] font-mono-code tracking-widest uppercase text-slate-400 truncate mt-0.5">
                      {data.englishName}
                    </div>
                    <div className="mt-1 flex items-center justify-center flex-wrap gap-1.5">
                      <span
                        className="text-[10px] px-2 py-0.5 rounded-full border font-medium"
                        style={{
                          background: 'rgba(255,255,255,0.06)',
                          borderColor: `${theme.borderHex}66`,
                          color: theme.accentHex,
                        }}
                      >
                        {data.archetype}
                      </span>
                      {sig.isSuperstar && sig.signatureTag && (
                        <span className="text-[10px] px-2 py-0.5 rounded-full bg-[var(--accent-gold-soft)] border border-[var(--border-gold)] text-[var(--accent-gold-hover)] font-semibold">
                          ★ {sig.signatureTag}
                        </span>
                      )}
                    </div>
                  </div>

                  {/* 6 维能力矩阵 */}
                  <div className="mt-2.5 grid grid-cols-6 gap-1 text-center">
                    {ratingList.map((item) => (
                      <div
                        key={item.label}
                        className="rounded-md bg-white/[0.04] border border-white/10 py-1"
                      >
                        <div className="text-[8px] text-slate-400 leading-none">{item.label}</div>
                        <div
                          className="font-display text-base font-extrabold leading-tight tabular-nums mt-0.5"
                          style={{ color: getRatingValueColor(item.val) }}
                        >
                          {item.val}
                        </div>
                      </div>
                    ))}
                  </div>

                  {/* 赛季三项与底部互动条 */}
                  <div className="mt-2 pt-1.5 border-t border-white/10 flex items-center justify-between text-[10px] font-mono-code tabular-nums">
                    <span className="text-slate-200 font-semibold">
                      {data.ppg}分 · {data.rpg}板 · {data.apg}助
                    </span>
                    {onToggleFlip && (
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          onToggleFlip();
                        }}
                        className="inline-flex items-center gap-1 text-[10px] hover:underline cursor-pointer"
                        style={{ color: theme.accentHex }}
                      >
                        <RotateCw className="w-3 h-3" /> 翻看卡背
                      </button>
                    )}
                  </div>
                </div>
              </div>
            </div>

            {/* ========== 背面：NBA 2K27 球探档案、热区与荣誉背卡 ========== */}
            <div
              className="card2k-face card2k-face-back card2k-chamfer p-[2px]"
              style={{ background: theme.frameGradient }}
            >
              <div
                className="card2k-chamfer relative w-full h-full overflow-hidden flex flex-col justify-between p-3.5 bg-[#070A12]"
                style={{ background: theme.surfaceGradient }}
              >
                {/* 背卡头部 */}
                <div className="flex items-center justify-between gap-2 pb-2 border-b border-white/12">
                  <div className="min-w-0">
                    <div
                      className="text-[9px] font-mono-code font-bold uppercase tracking-widest"
                      style={{ color: theme.accentHex }}
                    >
                      {theme.labelEn} · SCOUTING BACK
                    </div>
                    <div className="font-display text-xl font-black text-white truncate">
                      {data.name}
                    </div>
                  </div>
                  <div className="text-right shrink-0">
                    <div className="font-display text-2xl font-black text-white leading-none tabular-nums">
                      {data.ovr}
                    </div>
                    <div className="text-[9px] font-mono-code text-slate-400">
                      {data.pot ? `POT ${data.pot}` : 'PEAK'}
                    </div>
                  </div>
                </div>

                {/* 体测与基本档案 */}
                <div className="grid grid-cols-3 gap-1.5 text-center text-[10px] my-2">
                  <div className="rounded-md bg-black/45 border border-white/10 py-1.5 px-1">
                    <div className="text-[8px] text-slate-400">球队 / 位置</div>
                    <div className="font-mono-code font-bold text-white truncate">
                      {data.teamAbbr} · {data.position}
                    </div>
                  </div>
                  <div className="rounded-md bg-black/45 border border-white/10 py-1.5 px-1">
                    <div className="text-[8px] text-slate-400">身高 / 体重</div>
                    <div className="font-mono-code font-bold text-white truncate">
                      {data.height ?? '—'} {data.weightKg ? `/ ${data.weightKg}kg` : ''}
                    </div>
                  </div>
                  <div className="rounded-md bg-black/45 border border-white/10 py-1.5 px-1">
                    <div className="text-[8px] text-slate-400">{data.age ? '年龄 / 合同' : '荣誉'}</div>
                    <div className="font-mono-code font-bold text-[var(--accent-gold-hover)] truncate">
                      {data.age
                        ? data.salaryText
                          ? `${data.age}岁 · ${data.salaryText.split(/[·/]/)[0].trim()}`
                          : `${data.age}岁`
                        : `${data.rings}冠`}
                    </div>
                  </div>
                </div>

                {/* 14 分区标准 NBA 半场热区图（若存在） */}
                {data.hotZones ? (
                  <div className="rounded-lg bg-black/50 border border-white/10 p-2">
                    <div className="flex items-center justify-between text-[9px] mb-1">
                      <span className="font-semibold text-slate-200">2K27 14 分区投篮热区</span>
                      <span className="text-slate-400">红热 / 金稳 / 蓝冷</span>
                    </div>
                    <div className="max-w-[148px] mx-auto">
                      <HalfCourtHotZones
                        compact
                        player={{
                          id: data.id,
                          ratings: data.ratings,
                          hotZones: data.hotZones,
                          stats: {
                            gp: 1,
                            mpg: 32,
                            ppg: data.ppg,
                            rpg: data.rpg,
                            apg: data.apg,
                            spg: 1,
                            bpg: 0.5,
                            fgPct: data.fgPct ?? 47,
                            tpPct: data.tpPct ?? 36,
                            ftPct: 80,
                          },
                        }}
                      />
                    </div>
                  </div>
                ) : (
                  <div className="rounded-lg bg-black/50 border border-white/10 p-2.5 text-[11px] text-slate-300 leading-relaxed">
                    <div className="text-[9px] font-semibold text-[var(--accent-gold-hover)] mb-1 inline-flex items-center gap-1">
                      <Award className="w-3 h-3" /> 殿堂履历与生涯荣誉
                    </div>
                    <p className="m-0 line-clamp-3">{data.bioLine}</p>
                  </div>
                )}

                {/* 核心激活徽章 */}
                <div className="my-2">
                  <div className="text-[9px] font-semibold text-slate-300 mb-1 flex items-center justify-between">
                    <span className="inline-flex items-center gap-1">
                      <Shield className="w-3 h-3 text-[var(--accent-gold)]" /> 核心招牌徽章（共 {data.totalBadges} 枚）
                    </span>
                    {data.fgPct !== undefined && (
                      <span className="font-mono-code text-slate-400">
                        FG {data.fgPct}% · 3P {data.tpPct ?? 0}%
                      </span>
                    )}
                  </div>
                  <div className="flex flex-wrap gap-1">
                    {data.topBadges.length > 0 ? (
                      data.topBadges.map((b) => (
                        <span
                          key={b.id}
                          className={cn(
                            'text-[9px] px-1.5 py-0.5 rounded border font-medium',
                            BADGE_CHIP_CLS[b.tier]
                          )}
                        >
                          {b.tier === 'legend' ? '🔥 ' : b.tier === 'hof' ? '✦ ' : ''}
                          {b.name}
                        </span>
                      ))
                    ) : (
                      <span className="text-[10px] text-slate-400">常规轮换球员（随比赛历练觉醒徽章）</span>
                    )}
                  </div>
                </div>

                {/* 荣誉摘要 + 翻转回正面 */}
                <div className="pt-2 border-t border-white/12 flex items-center justify-between text-[10px] font-mono-code">
                  <span className="text-slate-300 truncate">
                    💍 {data.rings}冠 · ⭐ {data.allStars}全明星 · {data.allNbaOrMvpsLabel}
                  </span>
                  {onToggleFlip && (
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        onToggleFlip();
                      }}
                      className="inline-flex items-center gap-1 shrink-0 hover:underline cursor-pointer"
                      style={{ color: theme.accentHex }}
                    >
                      <RotateCw className="w-3 h-3" /> 翻回正面
                    </button>
                  )}
                </div>
              </div>
            </div>
          </div>
        </div>
      </div>
    );
  }
);

PlayerCard2K.displayName = 'PlayerCard2K';

/**
 * 典藏球员卡全屏放大赏析弹窗（Portal --z-inspector (85)，支持 3D 倾角、正反面翻转、一键导出 760×1060 高清 PNG）
 */
export const PlayerCardInspectorModal: React.FC<{
  data: UnifiedPlayerCardData | null;
  onClose: () => void;
}> = ({ data, onClose }) => {
  const [flipped, setFlipped] = useState(false);
  const [exportState, setExportState] = useState<'idle' | 'working' | 'done' | 'error'>('idle');
  const onCloseRef = useRef(onClose);
  const exportTimerRef = useRef<number | null>(null);
  const mountedRef = useRef(true);

  useEffect(() => {
    onCloseRef.current = onClose;
  }, [onClose]);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      if (exportTimerRef.current !== null) {
        window.clearTimeout(exportTimerRef.current);
        exportTimerRef.current = null;
      }
    };
  }, []);

  useEffect(() => {
    setFlipped(false);
    setExportState('idle');
  }, [data?.id]);

  const isOpen = Boolean(data);

  // 捕获阶段优先拦截 Escape 与 F，防止底层 RightContextDrawer / CommandPalette 抢先响应导致抽屉被连带误关！
  useEffect(() => {
    if (!isOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopImmediatePropagation();
        onCloseRef.current();
        return;
      }
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        e.stopImmediatePropagation();
        return;
      }
      const target = e.target as HTMLElement | null;
      if (target && ['INPUT', 'TEXTAREA', 'SELECT'].includes(target.tagName)) return;
      if (e.key === 'f' || e.key === 'F') {
        e.preventDefault();
        setFlipped((v) => !v);
      }
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [isOpen]);

  if (!data || typeof document === 'undefined') return null;

  const scheduleResetExportState = () => {
    if (exportTimerRef.current !== null) {
      window.clearTimeout(exportTimerRef.current);
    }
    exportTimerRef.current = window.setTimeout(() => {
      exportTimerRef.current = null;
      if (mountedRef.current) setExportState('idle');
    }, 2400);
  };

  const handleExport = async () => {
    setExportState('working');
    try {
      const { exportPlayerCardPng } = await import('@/utils/playerCardExport');
      const ok = await exportPlayerCardPng(data);
      if (!mountedRef.current) return;
      setExportState(ok ? 'done' : 'error');
      scheduleResetExportState();
    } catch {
      if (!mountedRef.current) return;
      setExportState('error');
      scheduleResetExportState();
    }
  };

  return createPortal(
    <div
      data-modal-layer="inspector"
      className="fixed inset-0 z-[var(--z-inspector)] bg-[#04060B]/88 backdrop-blur-xl flex items-center justify-center p-4"
      onClick={onClose}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label={`${data.name} 典藏球员卡赏析`}
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-[430px] flex flex-col items-center gap-4 animate-fade-up"
      >
        <div className="w-full flex items-center justify-between text-xs text-[var(--text-secondary)] px-1">
          <span className="font-mono-code text-[var(--accent-gold-hover)]">
            NBA 2K27 COLLECTOR CARD · {data.serialCode}
          </span>
          <button
            type="button"
            onClick={onClose}
            aria-label="关闭球员卡赏析"
            className="w-8 h-8 rounded-lg inline-flex items-center justify-center bg-white/[0.06] hover:bg-white/[0.12] border border-white/15 text-[var(--text-primary)] cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <PlayerCard2K
          data={data}
          variant="showcase"
          flipped={flipped}
          onToggleFlip={() => setFlipped((v) => !v)}
          className="max-w-[368px]"
        />

        <div className="flex flex-wrap items-center justify-center gap-2">
          <button
            type="button"
            onClick={() => setFlipped((v) => !v)}
            className="h-9 px-3.5 rounded-lg bg-white/[0.07] hover:bg-white/[0.14] border border-white/15 text-xs font-medium text-[var(--text-primary)] inline-flex items-center gap-1.5 cursor-pointer transition-colors"
          >
            <RotateCw className="w-3.5 h-3.5 text-[var(--accent-gold)]" />
            <span>{flipped ? '翻回典藏正面 (F)' : '翻转查看球探卡背 (F)'}</span>
          </button>
          <button
            type="button"
            disabled={exportState === 'working'}
            onClick={() => void handleExport()}
            className="h-9 px-4 rounded-lg bg-[var(--accent-gold)] hover:bg-[var(--accent-gold-hover)] text-xs font-bold text-[#05070B] inline-flex items-center gap-1.5 cursor-pointer transition-colors disabled:opacity-60"
          >
            <Download className="w-3.5 h-3.5" />
            <span>
              {exportState === 'working'
                ? '正在渲染高清卡...'
                : exportState === 'done'
                  ? '✓ 已保存 760×1060 PNG'
                  : exportState === 'error'
                    ? '导出失败，请重试'
                    : '导出 760×1060 典藏卡 PNG'}
            </span>
          </button>
        </div>
        <div className="text-[10px] text-[var(--text-muted)]">
          移动鼠标体验 3D 金属倾角与全息棱镜折光 · 按 F 键翻转卡背 · Esc 关闭
        </div>
      </div>
    </div>,
    document.body
  );
};

/**
 * 抽屉内嵌快捷典藏卡展示容器（带一键翻转、放大赏析与高清 PNG 下载工具条）
 */
export const PlayerCardShowcaseWidget: React.FC<{
  data: UnifiedPlayerCardData;
}> = ({ data }) => {
  const [flipped, setFlipped] = useState(false);
  const [inspectorOpen, setInspectorOpen] = useState(false);
  const [exportState, setExportState] = useState<'idle' | 'working' | 'done' | 'error'>('idle');
  const exportTimerRef = useRef<number | null>(null);
  const mountedRef = useRef(true);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      if (exportTimerRef.current !== null) {
        window.clearTimeout(exportTimerRef.current);
        exportTimerRef.current = null;
      }
    };
  }, []);

  useEffect(() => {
    setFlipped(false);
    setExportState('idle');
  }, [data.id]);

  const scheduleResetExportState = () => {
    if (exportTimerRef.current !== null) {
      window.clearTimeout(exportTimerRef.current);
    }
    exportTimerRef.current = window.setTimeout(() => {
      exportTimerRef.current = null;
      if (mountedRef.current) setExportState('idle');
    }, 2200);
  };

  return (
    <div className="space-y-2">
      <PlayerCard2K
        data={data}
        variant="showcase"
        flipped={flipped}
        onToggleFlip={() => setFlipped((v) => !v)}
      />
      <div className="grid grid-cols-3 gap-1.5 text-[11px]">
        <button
          type="button"
          onClick={() => setFlipped((v) => !v)}
          className="h-8 rounded-lg bg-white/[0.05] hover:bg-white/[0.10] border border-white/12 text-[var(--text-primary)] inline-flex items-center justify-center gap-1 cursor-pointer transition-colors"
        >
          <RotateCw className="w-3 h-3 text-[var(--accent-gold)]" />
          <span>{flipped ? '看正面' : '看卡背'}</span>
        </button>
        <button
          type="button"
          onClick={() => setInspectorOpen(true)}
          className="h-8 rounded-lg bg-white/[0.05] hover:bg-white/[0.10] border border-white/12 text-[var(--text-primary)] inline-flex items-center justify-center gap-1 cursor-pointer transition-colors"
        >
          <Maximize2 className="w-3 h-3 text-[#38BDF8]" />
          <span>放大赏析</span>
        </button>
        <button
          type="button"
          disabled={exportState === 'working'}
          onClick={async () => {
            setExportState('working');
            try {
              const { exportPlayerCardPng } = await import('@/utils/playerCardExport');
              const ok = await exportPlayerCardPng(data);
              if (!mountedRef.current) return;
              setExportState(ok ? 'done' : 'error');
              scheduleResetExportState();
            } catch {
              if (!mountedRef.current) return;
              setExportState('error');
              scheduleResetExportState();
            }
          }}
          className="h-8 rounded-lg bg-[var(--accent-gold-soft)] hover:bg-[var(--accent-gold)]/25 border border-[var(--border-gold)]/70 text-[var(--accent-gold-hover)] font-medium inline-flex items-center justify-center gap-1 cursor-pointer transition-colors disabled:opacity-60"
        >
          <Download className="w-3 h-3" />
          <span>
            {exportState === 'working'
              ? '导出中'
              : exportState === 'done'
                ? '✓ 已保存'
                : exportState === 'error'
                  ? '失败重试'
                  : '存高清卡'}
          </span>
        </button>
      </div>
      <PlayerCardInspectorModal
        data={inspectorOpen ? data : null}
        onClose={() => setInspectorOpen(false)}
      />
    </div>
  );
};

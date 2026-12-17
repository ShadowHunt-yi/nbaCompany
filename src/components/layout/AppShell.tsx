import React from 'react';
import {
  ArrowLeftRight,
  BookOpen,
  CalendarDays,
  Compass,
  HardDrive,
  LayoutDashboard,
  Newspaper,
  Radio,
  Search,
  SlidersHorizontal,
  Trophy,
  Users,
  Volume2,
  VolumeX,
  X,
  Zap,
} from 'lucide-react';
import { formatMoney, getCapTier, getCapTierLabel, getTeamPayroll } from '@/domain';
import { useGameStore, type RouteId } from '@/store/useGameStore';
import { Button } from '@/components/primitives/Button';
import { ModeSwitcher } from '@/components/primitives/ModeSwitcher';
import { Term } from '@/components/glossary/Term';
import { TeamLogo } from '@/components/visuals/TeamLogo';
import { cn } from '@/utils/cn';

interface NavItem {
  id: RouteId;
  label: string;
  icon: React.FC<{ className?: string }>;
}

const NAV_ITEMS: NavItem[] = [
  { id: 'overview', label: '总览', icon: LayoutDashboard },
  { id: 'roster', label: '阵容', icon: Users },
  { id: 'trade', label: '交易', icon: ArrowLeftRight },
  { id: 'draft', label: '选秀', icon: Trophy },
  { id: 'tactics', label: '战术', icon: SlidersHorizontal },
  { id: 'schedule', label: '赛程', icon: CalendarDays },
  { id: 'glossary', label: '术语表', icon: BookOpen },
];

let rapierPrefetchedFromShell = false;
const prefetchRapierOnIntent = () => {
  if (rapierPrefetchedFromShell) return;
  rapierPrefetchedFromShell = true;
  void import('@/engine/rapierPhysicsWorld').then((m) => m.ensureRapierReady());
};

/**
 * 次世代 NBA 2K27 游戏 HUD 壳层（告别老气后台侧边栏）
 * - 顶部全宽透玻璃电视转播态 HUD（球队徽章 + 战绩 + 薪资红线 + 双模式切换器 + 阶段自适应主 CTA）
 * - 左侧 76px 悬浮发光游戏 Dock（保留全部 7 项导航，为 1280×720 交易页释放 108px 额外横向视野）
 */
export const AppShell: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const scenarioLabel = useGameStore((s) => s.league.scenarioMeta?.label);
  const seasonYear = useGameStore((s) => s.league.seasonYear);
  const currentDate = useGameStore((s) => s.league.currentDate);
  const phase = useGameStore((s) => s.league.phase);
  const userTeamId = useGameStore((s) => s.league.userTeamId);
  const userTeamAbbr = useGameStore((s) => s.league.teams[s.league.userTeamId]?.abbr ?? '');
  const userTeamCity = useGameStore((s) => s.league.teams[s.league.userTeamId]?.city ?? '');
  const userTeamName = useGameStore((s) => s.league.teams[s.league.userTeamId]?.name ?? '');
  const userTeamPrimaryColor = useGameStore(
    (s) => s.league.teams[s.league.userTeamId]?.colors.primary ?? '#D4AF37'
  );
  const userTeamSoftTint = useGameStore(
    (s) => s.league.teams[s.league.userTeamId]?.colors.softTint ?? 'rgba(212,175,55,0.12)'
  );
  const userTeamWins = useGameStore((s) => s.league.teams[s.league.userTeamId]?.wins ?? 0);
  const userTeamLosses = useGameStore((s) => s.league.teams[s.league.userTeamId]?.losses ?? 0);
  const userTeamGmTrust = useGameStore((s) => s.league.teams[s.league.userTeamId]?.gmTrust ?? 50);
  const userTeamChemistry = useGameStore(
    (s) => s.league.teams[s.league.userTeamId]?.chemistry ?? 75
  );
  const payroll = useGameStore((s) => getTeamPayroll(s.league.userTeamId, s.league));
  const capTier = useGameStore((s) =>
    getCapTier(getTeamPayroll(s.league.userTeamId, s.league), s.league.capRules)
  );
  const hasUpcomingRegular = useGameStore(
    (s) =>
      s.league.phase === 'REGULAR_SEASON' &&
      s.league.schedule.some((g) => g.status === 'upcoming')
  );
  const nextPlayoffSeriesId = useGameStore((s) => {
    if (s.league.phase !== 'PLAYOFFS' || !s.league.playoffs || s.league.playoffs.championId) {
      return null;
    }
    const curRound = s.league.playoffs.currentRound;
    const unfinished = s.league.playoffs.series.filter(
      (sr) => sr.round === curRound && !sr.winnerId
    );
    const userSeries = unfinished.find(
      (sr) => sr.higherSeedId === s.league.userTeamId || sr.lowerSeedId === s.league.userTeamId
    );
    return (userSeries ?? unfinished[0])?.id ?? null;
  });
  const nextPlayoffGameNo = useGameStore((s) => {
    if (s.league.phase !== 'PLAYOFFS' || !s.league.playoffs || s.league.playoffs.championId) {
      return 0;
    }
    const curRound = s.league.playoffs.currentRound;
    const unfinished = s.league.playoffs.series.filter(
      (sr) => sr.round === curRound && !sr.winnerId
    );
    const target =
      unfinished.find(
        (sr) => sr.higherSeedId === s.league.userTeamId || sr.lowerSeedId === s.league.userTeamId
      ) ?? unfinished[0];
    return target ? target.higherWins + target.lowerWins + 1 : 0;
  });
  const newsCount = useGameStore((s) => s.league.leagueNews.length);
  const latestNewsHeadline = useGameStore((s) => s.league.leagueNews[0]?.headline ?? '');

  const mode = useGameStore((s) => s.mode);
  const activeRoute = useGameStore((s) => s.activeRoute);
  const lastNotice = useGameStore((s) => s.lastNotice);
  const simProgress = useGameStore((s) => s.simProgress);
  const soundMuted = useGameStore((s) => s.soundMuted);
  const lastSavedAt = useGameStore((s) => s.lastSavedAt);

  const setRoute = useGameStore((s) => s.setRoute);
  const setMode = useGameStore((s) => s.setMode);
  const openTeam = useGameStore((s) => s.openTeam);
  const reopenOnboarding = useGameStore((s) => s.reopenOnboarding);
  const clearNotice = useGameStore((s) => s.clearNotice);
  const launchSimCast = useGameStore((s) => s.launchSimCast);
  const runQuickSim = useGameStore((s) => s.runQuickSim);
  const launchPlayoffSimCast = useGameStore((s) => s.launchPlayoffSimCast);
  const quickSimPlayoffGame = useGameStore((s) => s.quickSimPlayoffGame);
  const setSaveModalOpen = useGameStore((s) => s.setSaveModalOpen);
  const setCommandPaletteOpen = useGameStore((s) => s.setCommandPaletteOpen);
  const toggleSoundMute = useGameStore((s) => s.toggleSoundMute);

  const capTierInfo = getCapTierLabel(capTier);
  const canSimRegularGame = phase === 'REGULAR_SEASON' && !simProgress && hasUpcomingRegular;

  const handleOpenAllNews = () => {
    try {
      window.sessionStorage.setItem('nba_gm_schedule_tab', 'news-allstar');
    } catch {
      // ignore storage quota / privacy errors
    }
    setRoute('schedule');
    window.dispatchEvent(new CustomEvent('nba-gm:schedule-tab', { detail: 'news-allstar' }));
  };

  return (
    <div className="relative z-[var(--z-content)] h-screen w-screen overflow-hidden flex flex-col text-[var(--text-primary)]">
      {/* 顶部转播态 HUD Bar */}
      <header className="relative h-14 shrink-0 bg-[#070A12]/80 backdrop-blur-xl border-b border-white/10 px-3 flex items-center justify-between gap-2 z-[var(--z-sticky)]">
        {/* 顶部球队主题色 + 香槟金流光光带 */}
        <div
          className="absolute top-0 left-0 right-0 h-[2.5px] pointer-events-none"
          style={{
            background:
              'linear-gradient(90deg, var(--accent-team) 0%, var(--accent-gold) 45%, rgba(212,175,55,0.08) 100%)',
          }}
        />

        {/* 左侧：返回 3D 开场大厅 + 球队切换器 + 战绩 */}
        <div className="flex items-center gap-2 min-w-0">
          <button
            type="button"
            onClick={reopenOnboarding}
            title="返回 3D 序幕：切换时代年份、随机 NBA 宇宙或重选球队"
            className="h-8 px-2.5 rounded-lg bg-white/[0.04] hover:bg-white/[0.09] border border-white/10 hover:border-[var(--border-gold)] flex items-center gap-1.5 text-xs text-[var(--accent-gold-hover)] cursor-pointer transition-all shrink-0"
          >
            <Compass className="w-3.5 h-3.5" />
            <span className="font-display font-bold tracking-wider hidden xl:inline">
              {scenarioLabel ? scenarioLabel.slice(0, 12) : `DYNASTY ${String(seasonYear).slice(-2)}`}
            </span>
          </button>

          {/* 当前执教豪门身份铭牌（锁定当前存档所属球队，杜绝顶栏自由切队白送球星/绕过解雇后门！） */}
          <button
            type="button"
            onClick={() => openTeam(userTeamId)}
            title="点击查看本队队史档案与实时战力（如需执教其他球队请返回主菜单开启新王朝）"
            className="h-8 px-2.5 rounded-lg bg-black/50 hover:bg-white/[0.08] border border-white/12 flex items-center gap-2 text-xs cursor-pointer transition-colors shrink-0"
          >
            <TeamLogo
              abbr={userTeamAbbr}
              name={`${userTeamCity}${userTeamName}`}
              primaryColor={userTeamPrimaryColor}
              size="sm"
            />
            <span className="font-display font-bold text-sm text-[var(--text-primary)] whitespace-nowrap">
              {userTeamCity}
              {userTeamName}
            </span>
          </button>

          <div className="hidden md:flex items-center gap-1.5 text-xs shrink-0">
            <span className="px-2 py-1 rounded-md bg-black/45 border border-white/10 font-display text-sm font-bold tabular-nums text-[var(--text-primary)]">
              {userTeamWins}胜 - {userTeamLosses}负
            </span>
            <span className="hidden xl:inline-flex px-2 py-1 rounded-md bg-black/45 border border-white/10 text-[11px] font-mono-code text-[var(--text-secondary)] tabular-nums">
              {currentDate}
            </span>
          </div>
        </div>

        {/* 右侧：薪资状态 + 双模式切换 + 双比赛模拟按钮 */}
        <div className="flex items-center gap-2 shrink-0">
          <div className="hidden lg:flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-black/45 border border-white/10 text-xs">
            <span className="font-display font-bold text-sm tabular-nums text-[var(--text-primary)]">
              {formatMoney(payroll)}
            </span>
            <span className="text-white/20">|</span>
            <span className="text-[var(--accent-gold-hover)] font-medium text-[11px]">
              <Term id={capTierInfo.glossaryId}>{capTierInfo.label}</Term>
            </span>
          </div>

          <ModeSwitcher mode={mode} onChange={setMode} />

          <button
            type="button"
            onClick={toggleSoundMute}
            title={soundMuted ? '已静音（点击开启 Web Audio 赛场音效）' : '赛场音效已开启（点击静音）'}
            className="h-7 w-7 rounded-lg bg-white/[0.04] hover:bg-white/[0.09] border border-white/12 text-xs text-[var(--text-secondary)] hover:text-[var(--accent-gold-hover)] inline-flex items-center justify-center cursor-pointer transition-colors shrink-0"
          >
            {soundMuted ? <VolumeX className="w-3.5 h-3.5" /> : <Volume2 className="w-3.5 h-3.5" />}
          </button>

          <button
            type="button"
            onClick={() => setCommandPaletteOpen(true)}
            title="全局速查（术语、现役球员、传奇名宿、球队）快捷键 Cmd/Ctrl + K"
            className="h-7 px-2 rounded-lg bg-white/[0.04] hover:bg-white/[0.09] border border-white/12 text-xs text-[var(--text-secondary)] hover:text-[var(--accent-gold-hover)] inline-flex items-center gap-1 cursor-pointer transition-colors shrink-0"
          >
            <Search className="w-3.5 h-3.5" />
            <span className="hidden xl:inline font-mono-code text-[11px]">⌘K</span>
          </button>

          <button
            type="button"
            onClick={() => setSaveModalOpen(true)}
            title={
              lastSavedAt
                ? `存档管理（最近自动保存：${lastSavedAt} · IndexedDB 多槽位 + JSON 导入导出）`
                : '存档管理（IndexedDB 本地多槽位 + JSON 导入导出）'
            }
            className="h-7 px-2.5 rounded-lg bg-[var(--accent-gold-soft)]/55 hover:bg-[var(--accent-gold-soft)] border border-[var(--border-gold)]/55 text-xs text-[var(--accent-gold-hover)] inline-flex items-center gap-1.5 cursor-pointer transition-colors shrink-0"
          >
            <HardDrive className="w-3.5 h-3.5" />
            <span className="font-medium">存档</span>
            {lastSavedAt && (
              <span
                className="w-1.5 h-1.5 rounded-full bg-[#3FD085]"
                title={`已自动保存于 ${lastSavedAt}`}
              />
            )}
          </button>

          <div className="flex items-center gap-1.5 shrink-0">
            {phase === 'PLAYOFFS' ? (
              nextPlayoffSeriesId ? (
                <>
                  <Button
                    variant="gold"
                    size="sm"
                    data-testid="launch-simcast-btn"
                    disabled={Boolean(simProgress)}
                    onMouseEnter={prefetchRapierOnIntent}
                    onFocus={prefetchRapierOnIntent}
                    onClick={() => launchPlayoffSimCast(nextPlayoffSeriesId)}
                    title={`启动季后赛 G${nextPlayoffGameNo} 2K 虚拟播报`}
                    className="rounded-lg shadow-[0_0_20px_rgba(212,175,55,0.22)]"
                  >
                    <Radio className="w-3.5 h-3.5" />
                    <span>季后赛播报 G{nextPlayoffGameNo}</span>
                  </Button>
                  <Button
                    variant="secondary"
                    size="sm"
                    disabled={Boolean(simProgress)}
                    onClick={() => quickSimPlayoffGame(nextPlayoffSeriesId)}
                    className="rounded-lg bg-white/[0.06]"
                    title={`直接模拟季后赛 G${nextPlayoffGameNo}`}
                  >
                    <Zap className="w-3.5 h-3.5 text-[var(--accent-gold)]" />
                    <span className="hidden sm:inline">直模 G{nextPlayoffGameNo}</span>
                  </Button>
                </>
              ) : (
                <Button
                  variant="gold"
                  size="sm"
                  data-testid="launch-simcast-btn"
                  onClick={() => setRoute('schedule')}
                  title="查看季后赛对阵树与赛果"
                  className="rounded-lg shadow-[0_0_20px_rgba(212,175,55,0.22)]"
                >
                  <Trophy className="w-3.5 h-3.5" />
                  <span>季后赛对阵</span>
                </Button>
              )
            ) : phase === 'NBA_DRAFT' ? (
              <Button
                variant="gold"
                size="sm"
                data-testid="launch-simcast-btn"
                onClick={() => setRoute('draft')}
                title="前往 60 顺位选秀大会与休赛期运营中心"
                className="rounded-lg shadow-[0_0_20px_rgba(212,175,55,0.22)]"
              >
                <Trophy className="w-3.5 h-3.5" />
                <span>进入选秀大厅</span>
              </Button>
            ) : phase !== 'REGULAR_SEASON' ? (
              <Button
                variant="gold"
                size="sm"
                data-testid="launch-simcast-btn"
                onClick={() =>
                  setRoute(phase === 'PLAY_IN' || phase === 'SEASON_REVIEW' ? 'schedule' : 'draft')
                }
                title="前往当前阶段运营中心"
                className="rounded-lg shadow-[0_0_20px_rgba(212,175,55,0.22)]"
              >
                <Trophy className="w-3.5 h-3.5" />
                <span>
                  {phase === 'PLAY_IN' || phase === 'SEASON_REVIEW' ? '前往赛程中心' : '前往休赛期'}
                </span>
              </Button>
            ) : (
              <>
                <Button
                  variant="gold"
                  size="sm"
                  data-testid="launch-simcast-btn"
                  disabled={!canSimRegularGame}
                  onMouseEnter={prefetchRapierOnIntent}
                  onFocus={prefetchRapierOnIntent}
                  onClick={() => launchSimCast()}
                  title={canSimRegularGame ? '启动下一场 2K 虚拟播报' : '常规赛赛程已收官'}
                  className="rounded-lg shadow-[0_0_20px_rgba(212,175,55,0.22)]"
                >
                  <Radio className="w-3.5 h-3.5" />
                  <span>2K 虚拟播报</span>
                </Button>
                <Button
                  variant="secondary"
                  size="sm"
                  disabled={!canSimRegularGame}
                  onClick={() => runQuickSim()}
                  className="rounded-lg bg-white/[0.06]"
                  title={canSimRegularGame ? '直接模拟下一场比赛' : '常规赛赛程已收官'}
                >
                  <Zap className="w-3.5 h-3.5 text-[var(--accent-gold)]" />
                  <span className="hidden sm:inline">直接模拟</span>
                </Button>
              </>
            )}
          </div>
        </div>
      </header>

      {/* 下部主体：左侧悬浮游戏 Dock + 透玻璃主内容区 */}
      <div className="flex-1 min-h-0 flex overflow-hidden relative">
        {/* 左侧极简游戏 HUD Dock（76px 宽，彻底告别臃肿后台侧边栏） */}
        <nav
          aria-label="主导航"
          className="w-[74px] shrink-0 bg-[#070A12]/72 backdrop-blur-xl border-r border-white/10 py-3 px-1.5 flex flex-col items-center justify-between"
        >
          <div className="w-full space-y-1.5">
            {NAV_ITEMS.map((item) => {
              const Icon = item.icon;
              const active = activeRoute === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => setRoute(item.id)}
                  className={cn(
                    'relative w-full py-2 rounded-xl flex flex-col items-center justify-center gap-1 transition-all duration-150 cursor-pointer',
                    active
                      ? 'text-[var(--text-primary)]'
                      : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-white/[0.05]'
                  )}
                  style={
                    active
                      ? {
                          background: `linear-gradient(180deg, ${userTeamSoftTint} 0%, rgba(212,175,55,0.12) 100%)`,
                          boxShadow: `inset 0 0 0 1px ${userTeamPrimaryColor}66`,
                        }
                      : undefined
                  }
                >
                  {active && (
                    <span
                      className="absolute left-0 top-2.5 bottom-2.5 w-[3px] rounded-r-full"
                      style={{ backgroundColor: 'var(--accent-gold)' }}
                    />
                  )}
                  <Icon
                    className={cn(
                      'w-4 h-4',
                      active ? 'text-[var(--accent-gold)]' : 'text-[var(--text-secondary)]'
                    )}
                  />
                  <span className="text-[10px] font-medium leading-none">{item.label}</span>
                </button>
              );
            })}
          </div>

          {/* 底部迷你状态圆点：GM信任 & 化学反应 */}
          <div className="w-full pt-2 border-t border-white/8 flex flex-col items-center gap-1.5 text-[10px] font-display tabular-nums">
            <div className="text-center" title="GM 信任">
              <div className="text-[9px] text-[var(--text-muted)]">信任</div>
              <div className="text-sm font-bold text-[var(--accent-gold)] leading-tight">
                {userTeamGmTrust}
              </div>
            </div>
            <div className="text-center" title="球队化学反应">
              <div className="text-[9px] text-[var(--text-muted)]">化学</div>
              <div className="text-sm font-bold text-[var(--status-success)] leading-tight">
                {userTeamChemistry}
              </div>
            </div>
          </div>
        </nav>

        {/* 主内容画布（严格禁止横向滚动） */}
        <main className="flex-1 min-w-0 overflow-y-auto overflow-x-hidden">
          {simProgress && (
            <div className="mx-4 mt-3 px-4 py-2.5 rounded-xl bg-[#0D1322]/95 backdrop-blur-md border border-[var(--border-gold)]/70 shadow-lg space-y-1.5">
              <div className="flex items-center justify-between text-xs">
                <span className="text-[var(--accent-gold-hover)] font-medium">
                  {simProgress.label}
                </span>
                <span className="font-mono-code text-[var(--text-primary)] tabular-nums">
                  {simProgress.pct}%
                </span>
              </div>
              <div className="h-1.5 rounded-full bg-white/10 overflow-hidden">
                <div
                  className="h-full rounded-full transition-all duration-200"
                  style={{
                    width: `${simProgress.pct}%`,
                    background:
                      'linear-gradient(90deg, var(--accent-team) 0%, var(--accent-gold) 100%)',
                  }}
                />
              </div>
            </div>
          )}

          {newsCount > 0 && (
            <div className="mx-4 mt-2.5 px-3 py-1.5 rounded-lg bg-[#0A0F1B]/80 border border-white/10 flex items-center justify-between gap-2 text-[11px] text-[var(--text-secondary)]">
              <div className="flex items-center gap-2 min-w-0">
                <Newspaper className="w-3.5 h-3.5 text-[var(--accent-gold)] shrink-0" />
                <span className="font-mono-code text-[10px] text-[var(--accent-gold)] shrink-0">
                  联盟快讯
                </span>
                <span className="text-[var(--text-primary)] font-medium truncate">
                  {latestNewsHeadline}
                </span>
              </div>
              <button
                type="button"
                onClick={handleOpenAllNews}
                className="text-[10px] text-[var(--accent-gold-hover)] hover:underline shrink-0 cursor-pointer"
              >
                全部新闻 ({newsCount}) →
              </button>
            </div>
          )}

          {lastNotice && (
            <div className="mx-4 mt-3 px-3.5 py-2 rounded-xl bg-[#0F1420]/90 backdrop-blur-md border border-[var(--border-gold)]/55 flex items-center justify-between gap-3 text-xs text-[var(--text-primary)] shadow-lg">
              <span>{lastNotice}</span>
              <button
                type="button"
                onClick={clearNotice}
                aria-label="关闭通知"
                className="text-[var(--text-secondary)] hover:text-[var(--text-primary)] cursor-pointer"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
          )}

          <div className="p-4 lg:p-5 max-w-[1440px] mx-auto">{children}</div>
        </main>
      </div>
    </div>
  );
};

import React, { useEffect, useMemo, useState } from 'react';
import {
  Award,
  BarChart3,
  BookOpen,
  CalendarDays,
  FastForward,
  Flame,
  Newspaper,
  Radio,
  Sparkles,
  Trophy,
  X,
  Zap,
} from 'lucide-react';
import { computeTrueShootingPct } from '@/domain';
import { getEraRulesProfile } from '@/engine/eraRules';
import { daysBetweenDates } from '@/engine/livingLeague';
import { useGameStore } from '@/store/useGameStore';
import { Button } from '@/components/primitives/Button';
import { Term } from '@/components/glossary/Term';
import { TeamLogo } from '@/components/visuals/TeamLogo';
import { PlayerAvatar } from '@/components/visuals/PlayerAvatar';
import { AlmanacSection } from '@/components/visuals/AlmanacSection';

const ROUND_LABELS: Record<1 | 2 | 3 | 4, string> = {
  1: '季后赛首轮 (Bo7)',
  2: '分区半决赛 (Bo7)',
  3: '分区决赛 (Bo7)',
  4: 'NBA 总决赛 (Bo7)',
};

type ScheduleViewTab = 'schedule' | 'leaders' | 'news-allstar' | 'almanac';
type LeaderMetric = 'ppg' | 'rpg' | 'apg' | 'spg' | 'bpg' | 'ts';

const NEWS_CATEGORY_META: Record<string, { label: string; cls: string }> = {
  'ai-trade': { label: '交易', cls: 'bg-[#5896F7]/18 text-[#93C5FD] border-[#5896F7]/35' },
  trade: { label: '交易', cls: 'bg-[#5896F7]/18 text-[#93C5FD] border-[#5896F7]/35' },
  injury: { label: '伤病', cls: 'bg-[#EB5E5E]/18 text-[#FCA5A5] border-[#EB5E5E]/35' },
  'free-agency': { label: '签约', cls: 'bg-[#3FD085]/18 text-[#6EE7A8] border-[#3FD085]/35' },
  buyout: { label: '买断', cls: 'bg-[#3FD085]/18 text-[#6EE7A8] border-[#3FD085]/35' },
  'all-star': { label: '全明星', cls: 'bg-[var(--accent-gold-soft)] text-[var(--accent-gold-hover)] border-[var(--border-gold)]/60' },
  record: { label: '里程碑', cls: 'bg-[var(--accent-gold-soft)] text-[var(--accent-gold-hover)] border-[var(--border-gold)]/60' },
  milestone: { label: '里程碑', cls: 'bg-[var(--accent-gold-soft)] text-[var(--accent-gold-hover)] border-[var(--border-gold)]/60' },
  draft: { label: '选秀', cls: 'bg-[#8B5CF6]/20 text-[#DDD6FE] border-[#A78BFA]/45' },
  playoffs: { label: '季后赛', cls: 'bg-[#E0A938]/20 text-[#FDE68A] border-[#E0A938]/45' },
  retirement: { label: '退役', cls: 'bg-white/10 text-[var(--text-primary)] border-white/20' },
};

function getNewsCategoryBadge(category: string): { label: string; cls: string } {
  return (
    NEWS_CATEGORY_META[category] ?? {
      label: '联盟动态',
      cls: 'bg-[var(--accent-gold-soft)] text-[var(--accent-gold-hover)] border-[var(--border-gold)]/50',
    }
  );
}

const VALID_SCHEDULE_TABS: ReadonlySet<string> = new Set([
  'schedule',
  'leaders',
  'news-allstar',
  'almanac',
]);

let rapierPrefetchedFromSchedule = false;
const prefetchRapierOnIntent = () => {
  if (rapierPrefetchedFromSchedule) return;
  rapierPrefetchedFromSchedule = true;
  void import('@/engine/rapierPhysicsWorld').then((m) => m.ensureRapierReady());
};

function consumeInitialScheduleTab(): ScheduleViewTab {
  try {
    const raw = window.sessionStorage.getItem('nba_gm_schedule_tab');
    if (raw) {
      window.sessionStorage.removeItem('nba_gm_schedule_tab');
      if (VALID_SCHEDULE_TABS.has(raw)) {
        return raw as ScheduleViewTab;
      }
    }
  } catch {
    // ignore storage errors
  }
  return 'schedule';
}

export const SchedulePage: React.FC = () => {
  const league = useGameStore((s) => s.league);
  const launchSimCast = useGameStore((s) => s.launchSimCast);
  const runQuickSim = useGameStore((s) => s.runQuickSim);
  const launchPlayoffSimCast = useGameStore((s) => s.launchPlayoffSimCast);
  const quickSimPlayoffGame = useGameStore((s) => s.quickSimPlayoffGame);
  const setPlayoffSeriesGamePlan = useGameStore((s) => s.setPlayoffSeriesGamePlan);
  const advanceDays = useGameStore((s) => s.advanceDays);
  const simToTradeDeadline = useGameStore((s) => s.simToTradeDeadline);
  const simToAllStar = useGameStore((s) => s.simToAllStar);
  const triggerAiTradePulse = useGameStore((s) => s.triggerAiTradePulse);
  const advanceToPlayoffs = useGameStore((s) => s.advanceToPlayoffs);
  const advancePlayoffRound = useGameStore((s) => s.advancePlayoffRound);
  const setRoute = useGameStore((s) => s.setRoute);
  const openTeam = useGameStore((s) => s.openTeam);
  const openPlayer = useGameStore((s) => s.openPlayer);
  const clearWeekRecap = useGameStore((s) => s.clearWeekRecap);
  const simProgress = useGameStore((s) => s.simProgress);
  const isBusy = Boolean(simProgress);
  const hasUpcomingRegular = league.schedule.some((g) => g.status === 'upcoming');
  const nextUpcomingGameId = useMemo(
    () => league.schedule.find((g) => g.status === 'upcoming')?.id ?? null,
    [league.schedule]
  );

  const [viewTab, setViewTab] = useState<ScheduleViewTab>(consumeInitialScheduleTab);
  const [leaderMetric, setLeaderMetric] = useState<LeaderMetric>('ppg');
  const [schedFilter, setSchedFilter] = useState<'upcoming' | 'final' | 'all'>('upcoming');
  const [schedLimit, setSchedLimit] = useState(14);
  const [confirmAdvancePlayoffs, setConfirmAdvancePlayoffs] = useState(false);
  const [confirmSimToGameId, setConfirmSimToGameId] = useState<string | null>(null);

  // 监听顶栏 LEAGUE WIRE「全部新闻 →」深链事件，即使当前已在赛程页也能直达新闻页签
  useEffect(() => {
    const onTabSwitch = (e: Event) => {
      const targetTab = (e as CustomEvent<string>).detail;
      if (typeof targetTab === 'string' && VALID_SCHEDULE_TABS.has(targetTab)) {
        setViewTab(targetTab as ScheduleViewTab);
        try {
          window.sessionStorage.removeItem('nba_gm_schedule_tab');
        } catch {
          // ignore
        }
      }
    };
    window.addEventListener('nba-gm:schedule-tab', onTabSwitch);
    return () => window.removeEventListener('nba-gm:schedule-tab', onTabSwitch);
  }, []);

  useEffect(() => {
    if (!confirmAdvancePlayoffs) return;
    const timer = window.setTimeout(() => setConfirmAdvancePlayoffs(false), 3000);
    return () => window.clearTimeout(timer);
  }, [confirmAdvancePlayoffs]);

  useEffect(() => {
    if (!confirmSimToGameId) return;
    const timer = window.setTimeout(() => setConfirmSimToGameId(null), 3000);
    return () => window.clearTimeout(timer);
  }, [confirmSimToGameId]);

  const sortByWinPct = (a: (typeof league.teams)[string], b: (typeof league.teams)[string]) => {
    const pctA = a.wins / Math.max(1, a.wins + a.losses);
    const pctB = b.wins / Math.max(1, b.wins + b.losses);
    return pctB - pctA || b.wins - a.wins || a.losses - b.losses;
  };

  const eastTeams = useMemo(() => {
    if (viewTab !== 'schedule') return [];
    return Object.values(league.teams)
      .filter((t) => t.conference === 'East')
      .sort(sortByWinPct);
  }, [viewTab, league.teams]);

  const westTeams = useMemo(() => {
    if (viewTab !== 'schedule') return [];
    return Object.values(league.teams)
      .filter((t) => t.conference === 'West')
      .sort(sortByWinPct);
  }, [viewTab, league.teams]);

  const filteredSchedule = useMemo(() => {
    if (viewTab !== 'schedule') return [];
    const list = league.schedule.filter((g) => {
      if (schedFilter === 'upcoming') return g.status === 'upcoming';
      if (schedFilter === 'final') return g.status === 'final';
      return true;
    });
    return schedFilter === 'final' ? [...list].reverse() : list;
  }, [viewTab, league.schedule, schedFilter]);

  const leagueLeaders = useMemo(() => {
    if (viewTab !== 'leaders') return [];
    const all = Object.values(league.players);
    const scoreOf = (p: (typeof all)[number]) => {
      if (leaderMetric === 'ts') {
        return computeTrueShootingPct(p.stats);
      }
      return p.stats[leaderMetric];
    };
    return [...all]
      .filter((p) => p.stats.gp > 0 || all.every((x) => x.stats.gp === 0))
      .sort((a, b) => scoreOf(b) - scoreOf(a) || b.ovr - a.ovr)
      .slice(0, 20)
      .map((p) => ({ player: p, value: scoreOf(p) }));
  }, [viewTab, league.players, leaderMetric]);

  return (
    <div className="space-y-4">
      {/* 顶部子视图切换 */}
      <section className="gm-panel p-3.5 flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2">
          <CalendarDays className="w-5 h-5 text-[var(--accent-gold)]" />
          <div>
            <h1 className="font-display text-xl font-bold text-[var(--text-primary)] leading-tight">
              {league.capRules.seasonLabel} 赛季 82 场日历、季后赛与联盟中心
            </h1>
            <p className="text-[11px] text-[var(--text-secondary)] m-0">
              当前日期：{league.currentDate} · <Term id="trade-deadline">交易截止日</Term>：
              {league.tradeDeadlineDate} · 全明星周末：{league.seasonYear}-02-15
            </p>
          </div>
        </div>

        <div className="inline-flex flex-wrap rounded-xl p-1 bg-black/45 border border-white/10">
          {(
            [
              { id: 'schedule', label: '赛程与季后赛', icon: Trophy },
              { id: 'leaders', label: '联盟数据榜', icon: BarChart3 },
              {
                id: 'news-allstar',
                label: `新闻 & 全明星 (${league.leagueNews.length})`,
                icon: Newspaper,
              },
              { id: 'almanac', label: '联盟年鉴 & 历史总榜', icon: BookOpen },
            ] as const
          ).map((t) => {
            const Icon = t.icon;
            const active = viewTab === t.id;
            return (
              <button
                key={t.id}
                type="button"
                onClick={() => setViewTab(t.id)}
                className={`px-3 py-1.5 rounded-lg text-xs font-medium inline-flex items-center gap-1.5 cursor-pointer transition-all ${
                  active
                    ? 'bg-[var(--accent-gold)] text-[#090C12] font-bold'
                    : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                }`}
              >
                <Icon className="w-3.5 h-3.5" />
                <span>{t.label}</span>
              </button>
            );
          })}
        </div>
      </section>

      {/* ==================== TAB 4: 联盟年鉴 & 历史总榜 ==================== */}
      {viewTab === 'almanac' && <AlmanacSection />}

      {/* ==================== TAB 2: 联盟数据榜 ==================== */}
      {viewTab === 'leaders' && (
        <section className="gm-panel p-4 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="font-display text-lg font-bold text-[var(--text-primary)]">
              NBA 实时赛季统计排行榜（点击球员查看 2K27 档案卡）
            </h2>
            <div className="flex flex-wrap gap-1.5">
              {(
                [
                  { id: 'ppg', label: '得分 PPG' },
                  { id: 'rpg', label: '篮板 RPG' },
                  { id: 'apg', label: '助攻 APG' },
                  { id: 'spg', label: '抢断 SPG' },
                  { id: 'bpg', label: '盖帽 BPG' },
                  { id: 'ts', label: '真实命中率 TS%' },
                ] as const
              ).map((m) => (
                <button
                  key={m.id}
                  type="button"
                  onClick={() => setLeaderMetric(m.id)}
                  className={`px-2.5 py-1 rounded-lg text-xs border cursor-pointer transition-colors ${
                    leaderMetric === m.id
                      ? 'bg-[var(--accent-gold-soft)] border-[var(--border-gold)] text-[var(--accent-gold-hover)] font-semibold'
                      : 'bg-black/35 border-white/10 text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                  }`}
                >
                  {m.label}
                </button>
              ))}
            </div>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="border-b border-white/10 text-[var(--text-muted)]">
                  <th className="py-2 px-2.5 w-10">#</th>
                  <th className="py-2 px-2">球员</th>
                  <th className="py-2 px-2">球队</th>
                  <th className="py-2 px-2 text-right">场次</th>
                  <th className="py-2 px-2 text-right">场均分</th>
                  <th className="py-2 px-2 text-right">篮板</th>
                  <th className="py-2 px-2 text-right">助攻</th>
                  <th className="py-2 px-2 text-right">投篮%</th>
                  <th className="py-2 px-2.5 text-right text-[var(--accent-gold)]">焦点指标</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-white/[0.06]">
                {leagueLeaders.map(({ player, value }, idx) => {
                  const tm = league.teams[player.teamId];
                  const isUserTeam = player.teamId === league.userTeamId;
                  return (
                    <tr
                      key={player.id}
                      tabIndex={0}
                      onClick={() => openPlayer(player.id)}
                      onKeyDown={(e) => {
                        if (e.target !== e.currentTarget) return;
                        if (e.key === 'Enter' || e.key === ' ') {
                          e.preventDefault();
                          openPlayer(player.id);
                        }
                      }}
                      className={`hover:bg-[var(--surface-hover)] focus:outline-none focus-visible:bg-[var(--surface-hover)] focus-visible:ring-1 focus-visible:ring-inset focus-visible:ring-[var(--accent-gold)] cursor-pointer transition-colors ${
                        isUserTeam ? 'bg-[var(--accent-team-soft)]/50' : ''
                      }`}
                    >
                      <td className="py-2 px-2.5 font-display font-bold text-[var(--text-muted)] tabular-nums">
                        {idx + 1}
                      </td>
                      <td className="py-2 px-2">
                        <div className="flex items-center gap-2">
                          <PlayerAvatar
                            name={player.name}
                            englishName={player.englishName}
                            position={player.position}
                            jersey={player.jersey}
                            ovr={player.ovr}
                            accentColor={tm?.colors.primary ?? '#D4AF37'}
                            size="xs"
                          />
                          <div>
                            <div className="font-semibold text-[var(--text-primary)]">{player.name}</div>
                            <div className="text-[10px] text-[var(--text-muted)]">
                              {player.position} · OVR {player.ovr}
                            </div>
                          </div>
                        </div>
                      </td>
                      <td className="py-2 px-2 text-[var(--text-secondary)]">
                        <span className="inline-flex items-center gap-1.5">
                          {tm && (
                            <TeamLogo
                              abbr={tm.abbr}
                              name={tm.name}
                              primaryColor={tm.colors.primary}
                              size="xs"
                            />
                          )}
                          {tm?.name}
                        </span>
                      </td>
                      <td className="py-2 px-2 text-right tabular-nums text-[var(--text-secondary)]">
                        {player.stats.gp}
                      </td>
                      <td className="py-2 px-2 text-right tabular-nums text-[var(--text-primary)]">
                        {player.stats.ppg.toFixed(1)}
                      </td>
                      <td className="py-2 px-2 text-right tabular-nums text-[var(--text-secondary)]">
                        {player.stats.rpg.toFixed(1)}
                      </td>
                      <td className="py-2 px-2 text-right tabular-nums text-[var(--text-secondary)]">
                        {player.stats.apg.toFixed(1)}
                      </td>
                      <td className="py-2 px-2 text-right tabular-nums text-[var(--text-secondary)]">
                        {player.stats.fgPct.toFixed(1)}%
                      </td>
                      <td className="py-2 px-2.5 text-right font-display text-base font-bold text-[var(--accent-gold-hover)] tabular-nums">
                        {leaderMetric === 'ts' ? `${value.toFixed(1)}%` : value.toFixed(1)}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </section>
      )}

      {/* ==================== TAB 3: 活联盟新闻 + 全明星 24 人 + All-NBA ==================== */}
      {viewTab === 'news-allstar' && (
        <div className="space-y-4">
          <section className="gm-panel p-4 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <Newspaper className="w-4 h-4 text-[var(--accent-gold)]" />
                <h2 className="font-display text-lg font-bold text-[var(--text-primary)]">
                  NBA 联盟实时动态（AI 互交易 / 买断 / 破纪录 / 名人堂退役）
                </h2>
              </div>
              {league.phase === 'REGULAR_SEASON' && league.currentDate <= league.tradeDeadlineDate && (
                <Button variant="secondary" size="sm" disabled={isBusy} onClick={triggerAiTradePulse}>
                  <Sparkles className="w-3.5 h-3.5 text-[var(--accent-gold)]" />
                  <span>触发 AI 联盟交易日动态</span>
                </Button>
              )}
            </div>

            <div className="space-y-2 max-h-[340px] overflow-y-auto pr-1">
              {league.leagueNews.map((n) => {
                const badge = getNewsCategoryBadge(n.category);
                return (
                  <div
                    key={n.id}
                    className="rounded-xl bg-black/45 border border-white/10 px-3.5 py-2.5 space-y-1"
                  >
                    <div className="flex items-center justify-between gap-2 text-[10px]">
                      <span className={`px-1.5 py-0.5 rounded border font-semibold ${badge.cls}`}>
                        {badge.label}
                      </span>
                      <span className="text-[var(--text-muted)] font-mono-code">{n.date}</span>
                    </div>
                    <div className="text-sm font-semibold text-[var(--text-primary)]">{n.headline}</div>
                    <div className="text-xs text-[var(--text-secondary)]">{n.detail}</div>
                  </div>
                );
              })}
            </div>
          </section>

          {/* 全明星 24 人名单 */}
          <section className="gm-panel p-4 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="font-display text-lg font-bold text-[var(--accent-gold-hover)]">
                全明星正赛 24 人东西部名单（All-Star Weekend）
              </h2>
              {!league.allStarRosters && league.phase === 'REGULAR_SEASON' && (
                <Button variant="gold" size="sm" disabled={isBusy} onClick={simToAllStar}>
                  <span>快进至全明星周末揭晓名单</span>
                </Button>
              )}
            </div>
            {league.allStarRosters ? (
              <div className="grid grid-cols-1 md:grid-cols-2 gap-3 text-xs">
                {[
                  { title: '西部全明星 (12人)', list: league.allStarRosters.west },
                  { title: '东部全明星 (12人)', list: league.allStarRosters.east },
                ].map((side) => (
                  <div
                    key={side.title}
                    className="rounded-xl bg-black/45 border border-white/10 p-3 space-y-1.5"
                  >
                    <div className="font-display text-sm font-bold text-[var(--accent-gold)]">
                      {side.title}
                    </div>
                    {side.list.map((p, idx) => (
                      <button
                        key={p.playerId}
                        type="button"
                        onClick={() => openPlayer(p.playerId)}
                        className="w-full flex items-center justify-between py-1 px-2 rounded hover:bg-white/[0.06] cursor-pointer text-left"
                      >
                        <span className="text-[var(--text-primary)]">
                          <span className="text-[var(--text-muted)] mr-2">{idx + 1}.</span>
                          {p.name}（{league.teams[p.teamId]?.name}）
                        </span>
                        <span className="font-mono-code text-[var(--accent-gold-hover)]">
                          OVR {p.ovr} · {p.ppg}分
                        </span>
                      </button>
                    ))}
                  </div>
                ))}
              </div>
            ) : (
              <div className="text-xs text-[var(--text-muted)]">
                推进常规赛至 {league.seasonYear}-02-15 全明星周末自动揭晓东西部 24 人名单。
              </div>
            )}
          </section>

          {/* All-NBA 最佳一阵 / 二阵 / 三阵 */}
          {league.allNbaTeams && (
            <section className="gm-panel p-4 space-y-3">
              <h2 className="font-display text-lg font-bold text-[var(--text-primary)]">
                赛季最佳阵容（All-NBA First / Second / Third Team）
              </h2>
              <div className="grid grid-cols-1 md:grid-cols-3 gap-3 text-xs">
                {[
                  { label: '最佳一阵 (1st Team)', list: league.allNbaTeams.firstTeam },
                  { label: '最佳二阵 (2nd Team)', list: league.allNbaTeams.secondTeam },
                  { label: '最佳三阵 (3rd Team)', list: league.allNbaTeams.thirdTeam },
                ].map((tier) => (
                  <div
                    key={tier.label}
                    className="rounded-xl bg-black/45 border border-[var(--border-gold)]/35 p-3 space-y-1.5"
                  >
                    <div className="font-display text-sm font-bold text-[var(--accent-gold)]">
                      {tier.label}
                    </div>
                    {tier.list.map((p) => (
                      <button
                        key={p.playerId}
                        type="button"
                        onClick={() => openPlayer(p.playerId)}
                        className="w-full flex items-center justify-between py-1 px-1.5 rounded hover:bg-white/[0.06] cursor-pointer text-left"
                      >
                        <span className="text-[var(--text-primary)] font-medium">
                          {p.name} ({league.teams[p.teamId]?.abbr})
                        </span>
                        <span className="text-[10px] text-[var(--text-secondary)]">{p.summary}</span>
                      </button>
                    ))}
                  </div>
                ))}
              </div>
            </section>
          )}
        </div>
      )}

      {/* ==================== TAB 1: 赛程与季后赛 ==================== */}
      {viewTab === 'schedule' && (
        <>
          {/* 模拟 1 周 / 阶段快进战报汇总卡 */}
          {league.lastWeekRecap && (
            <section className="gm-panel p-4 border-[#60A5FA]/50 space-y-2">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2 text-sm font-bold text-[var(--text-primary)]">
                  <Sparkles className="w-4 h-4 text-[#60A5FA]" />
                  <span>
                    阶段模拟战报（{league.lastWeekRecap.dateRange}）· 共 {league.lastWeekRecap.gamesPlayed} 场：
                    <span className="text-[#6EE7A8] ml-1">{league.lastWeekRecap.wins} 胜</span> -{' '}
                    <span className="text-[#FCA5A5]">{league.lastWeekRecap.losses} 负</span>
                  </span>
                </div>
                <button
                  type="button"
                  onClick={clearWeekRecap}
                  aria-label="关闭阶段战报"
                  className="text-[var(--text-muted)] hover:text-[var(--text-primary)] cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
              <div className="grid grid-cols-1 md:grid-cols-2 gap-1.5 text-[11px]">
                {league.lastWeekRecap.highlights.map((h, i) => (
                  <div key={i} className="rounded bg-black/40 border border-white/8 px-2.5 py-1 text-[var(--text-secondary)]">
                    • {h}
                  </div>
                ))}
              </div>
              {league.lastWeekRecap.injuries.length > 0 && (
                <div className="text-[11px] text-[#FCA5A5]">
                  ⚠️ 本阶段伤病：{league.lastWeekRecap.injuries.join('；')}
                </div>
              )}
              {league.lastWeekRecap.aiTrades.length > 0 && (
                <div className="text-[11px] text-[var(--accent-gold-hover)]">
                  📢 联盟突发交易：{league.lastWeekRecap.aiTrades.join('；')}
                </div>
              )}
            </section>
          )}

          {league.latestAwards && (
            <section className="gm-panel p-4 border-[var(--border-gold)]/55 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <Award className="w-5 h-5 text-[var(--accent-gold)]" />
                  <h2 className="font-display text-xl font-bold text-[var(--accent-gold-hover)]">
                    {league.latestAwards.seasonYear - 1}–
                    {String(league.latestAwards.seasonYear).slice(-2)} 赛季官方奖项
                  </h2>
                </div>
                {league.phase === 'PLAYOFFS' && league.playoffs && !league.playoffs.championId && (
                  <Button variant="gold" size="sm" disabled={isBusy} onClick={() => void advancePlayoffRound()}>
                    <FastForward className="w-3.5 h-3.5" />
                    <span>一键模拟{ROUND_LABELS[league.playoffs.currentRound]}</span>
                  </Button>
                )}
                {league.phase === 'NBA_DRAFT' && (
                  <Button variant="gold" size="sm" onClick={() => setRoute('draft')}>
                    <Trophy className="w-3.5 h-3.5" />
                    <span>进入 60 顺位选秀大会与休赛期 →</span>
                  </Button>
                )}
              </div>

              <div className="grid grid-cols-1 md:grid-cols-3 gap-2.5 text-xs">
                {[
                  { tag: '常规赛 MVP', item: league.latestAwards.mvp },
                  { tag: '最佳防守球员 DPOY', item: league.latestAwards.dpoy },
                  { tag: '最佳第六人', item: league.latestAwards.sixthMan },
                ].map((a) => {
                  const winner = league.players[a.item.playerId];
                  const winnerTeam = league.teams[a.item.teamId];
                  return (
                    <button
                      key={a.tag}
                      type="button"
                      disabled={!winner}
                      onClick={() => winner && openPlayer(winner.id)}
                      className={`rounded-xl bg-black/45 border border-white/10 p-3 text-left flex items-center gap-3 transition-colors ${
                        winner ? 'hover:border-[var(--border-gold)] cursor-pointer' : 'cursor-default'
                      }`}
                    >
                      <PlayerAvatar
                        name={a.item.name}
                        englishName={winner?.englishName}
                        position={winner?.position}
                        jersey={winner?.jersey}
                        ovr={winner?.ovr}
                        accentColor={winnerTeam?.colors.primary ?? '#D4AF37'}
                        size="sm"
                      />
                      <div className="min-w-0 flex-1">
                        <div className="text-[10px] font-mono-code text-[var(--accent-gold)] uppercase">
                          {a.tag}
                        </div>
                        <div className="font-semibold text-sm text-[var(--text-primary)] mt-0.5 truncate">
                          {a.item.name}（{winnerTeam?.name}）
                        </div>
                        <div className="text-[11px] text-[var(--text-secondary)] mt-0.5 truncate">
                          {a.item.summary}
                        </div>
                      </div>
                    </button>
                  );
                })}
              </div>
            </section>
          )}

          {league.playInResults.length > 0 && (
            <section className="gm-panel p-4 space-y-2.5">
              <div className="flex items-center gap-2">
                <Flame className="w-4 h-4 text-[var(--accent-gold)]" />
                <h2 className="font-display text-base font-bold text-[var(--text-primary)]">
                  东西部 NBA 附加赛（Play-In Tournament · 第 7–10 名单败抢票）赛果
                </h2>
              </div>
              <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5 text-xs">
                {league.playInResults.map((pi) => {
                  const s7 = league.teams[pi.seed7TeamId];
                  const s8 = league.teams[pi.seed8TeamId];
                  return (
                    <div
                      key={pi.conference}
                      className="rounded-xl bg-black/45 border border-white/10 px-3.5 py-2.5 space-y-1.5"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-[11px] font-mono-code text-[var(--accent-gold)] font-bold">
                          {pi.conference === 'West' ? '西部附加赛突围' : '东部附加赛突围'}
                        </span>
                        <div className="flex items-center gap-2 text-[11px]">
                          <span className="px-2 py-0.5 rounded bg-[var(--accent-gold-soft)] text-[var(--accent-gold-hover)] font-semibold">
                            #7 {s7?.name}
                          </span>
                          <span className="px-2 py-0.5 rounded bg-white/10 text-[var(--text-primary)] font-semibold">
                            #8 {s8?.name}
                          </span>
                        </div>
                      </div>
                      <div className="text-[11px] text-[var(--text-secondary)] leading-relaxed">
                        {pi.summary}
                      </div>
                    </div>
                  );
                })}
              </div>
            </section>
          )}

          {league.playoffs && (
            <section className="gm-panel p-4 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <Trophy className="w-5 h-5 text-[var(--accent-gold)]" />
                  <h2 className="font-display text-xl font-bold text-[var(--text-primary)]">
                    NBA 季后赛对阵树（{ROUND_LABELS[league.playoffs.currentRound]}）
                  </h2>
                </div>
                {league.playoffs.championId && (
                  <span className="px-3 py-1 rounded-full bg-[var(--accent-gold-soft)] border border-[var(--border-gold)] text-xs font-bold text-[var(--accent-gold-hover)]">
                    🏆 总冠军：{league.teams[league.playoffs.championId]?.city}
                    {league.teams[league.playoffs.championId]?.name}（FMVP：
                    {league.playoffs.finalsMvpName}）
                  </span>
                )}
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-3">
                {([1, 2, 3, 4] as const).map((round) => {
                  const list = league.playoffs!.series.filter((s) => s.round === round);
                  if (list.length === 0) return null;
                  return (
                    <div key={round} className="space-y-2">
                      <div className="text-xs font-semibold text-[var(--accent-gold)] font-mono-code">
                        {ROUND_LABELS[round]}
                      </div>
                      {list.map((s) => {
                        const hi = league.teams[s.higherSeedId];
                        const lo = league.teams[s.lowerSeedId];
                        const involvesUser =
                          s.higherSeedId === league.userTeamId ||
                          s.lowerSeedId === league.userTeamId;
                        const canPlaySingleGame =
                          !s.winnerId && round === league.playoffs!.currentRound;
                        const nextGameNum = s.higherWins + s.lowerWins + 1;

                        return (
                          <div
                            key={s.id}
                            className={`rounded-xl p-2.5 border text-xs space-y-1.5 ${
                              involvesUser
                                ? 'bg-[var(--accent-gold-soft)]/45 border-[var(--border-gold)]'
                                : 'bg-black/45 border-white/10'
                            }`}
                          >
                            <div className="text-[10px] text-[var(--text-muted)] flex justify-between">
                              <span>
                                {s.conference === 'Finals'
                                  ? 'NBA 总决赛'
                                  : s.conference === 'West'
                                    ? '西部'
                                    : '东部'}
                              </span>
                              <span>{s.winnerId ? '已晋级' : `G${nextGameNum} 待战`}</span>
                            </div>
                            <div className="flex items-center justify-between">
                              <span
                                className={
                                  s.winnerId === hi?.id
                                    ? 'font-bold text-[var(--accent-gold-hover)]'
                                    : 'text-[var(--text-primary)]'
                                }
                              >
                                #{s.higherSeedRank} {hi?.name}
                              </span>
                              <span className="font-display text-base font-bold tabular-nums">
                                {s.higherWins}
                              </span>
                            </div>
                            <div className="flex items-center justify-between">
                              <span
                                className={
                                  s.winnerId === lo?.id
                                    ? 'font-bold text-[var(--accent-gold-hover)]'
                                    : 'text-[var(--text-primary)]'
                                }
                              >
                                #{s.lowerSeedRank} {lo?.name}
                              </span>
                              <span className="font-display text-base font-bold tabular-nums">
                                {s.lowerWins}
                              </span>
                            </div>

                            {s.gameLogs && s.gameLogs.length > 0 && (
                              <div className="pt-1 border-t border-white/8 space-y-0.5 text-[10px]">
                                {s.gameLogs.map((gl) => (
                                  <div
                                    key={gl.gameNo}
                                    className="flex items-center justify-between text-[var(--text-muted)] tabular-nums"
                                    title={`G${gl.gameNo} MVP: ${gl.mvpName} (${gl.mvpLine})`}
                                  >
                                    <span>
                                      G{gl.gameNo}: {league.teams[gl.awayTeamId]?.abbr} {gl.awayScore}-{gl.homeScore}{' '}
                                      {league.teams[gl.homeTeamId]?.abbr}
                                    </span>
                                    <span className="truncate max-w-[85px] text-[var(--accent-gold-hover)]">
                                      {gl.mvpName.split('·').pop()}
                                    </span>
                                  </div>
                                ))}
                              </div>
                            )}

                            {canPlaySingleGame && involvesUser && (
                              <div className="pt-1.5 border-t border-[var(--border-gold)]/35 space-y-1.5 text-[10px]">
                                <div className="font-semibold text-[var(--accent-gold-hover)]">
                                  ♟️ 系列赛 G{nextGameNum} 针对性棋局布置
                                </div>
                                {s.aiCounterNote && (
                                  <div className="rounded-lg bg-[#EB5E5E]/12 border border-[#EB5E5E]/35 px-2 py-1 text-[10px] leading-relaxed text-[#FCA5A5]">
                                    {s.aiCounterNote}
                                  </div>
                                )}
                                <div className="space-y-1">
                                  <div className="flex flex-wrap items-center gap-1">
                                    <span className="text-[var(--text-muted)] mr-0.5">轮换:</span>
                                    {(
                                      [
                                        { id: 'normal-9', label: '9人常规' },
                                        { id: 'tight-8', label: '8人精简' },
                                        { id: 'star-7', label: '7人死操' },
                                      ] as const
                                    ).map((opt) => {
                                      const cur = s.userGamePlan?.rotationTightness ?? 'normal-9';
                                      return (
                                        <button
                                          key={opt.id}
                                          type="button"
                                          onClick={() =>
                                            setPlayoffSeriesGamePlan(s.id, {
                                              rotationTightness: opt.id,
                                            })
                                          }
                                          className={`px-1.5 py-0.5 rounded border cursor-pointer ${
                                            cur === opt.id
                                              ? 'bg-[var(--accent-gold)] text-[#090C12] border-[var(--accent-gold)] font-bold'
                                              : 'bg-black/45 border-white/10 text-[var(--text-secondary)]'
                                          }`}
                                        >
                                          {opt.label}
                                        </button>
                                      );
                                    })}
                                  </div>
                                  <div className="flex flex-wrap items-center gap-1">
                                    <span className="text-[var(--text-muted)] mr-0.5">防守:</span>
                                    {(
                                      [
                                        { id: 'standard', label: '常规' },
                                        { id: 'box-and-one', label: 'Box-1夹击' },
                                        { id: 'switch-hunt', label: '换防追打' },
                                        { id: 'pack-paint', label: '收缩筑墙' },
                                      ] as const
                                    ).map((opt) => {
                                      const cur = s.userGamePlan?.defensiveAdjustment ?? 'standard';
                                      return (
                                        <button
                                          key={opt.id}
                                          type="button"
                                          onClick={() =>
                                            setPlayoffSeriesGamePlan(s.id, {
                                              defensiveAdjustment: opt.id,
                                            })
                                          }
                                          className={`px-1.5 py-0.5 rounded border cursor-pointer ${
                                            cur === opt.id
                                              ? 'bg-[var(--accent-gold)] text-[#090C12] border-[var(--accent-gold)] font-bold'
                                              : 'bg-black/45 border-white/10 text-[var(--text-secondary)]'
                                          }`}
                                        >
                                          {opt.label}
                                        </button>
                                      );
                                    })}
                                  </div>
                                  <div className="flex flex-wrap items-center gap-1">
                                    <span className="text-[var(--text-muted)] mr-0.5">节奏:</span>
                                    {(
                                      [
                                        { id: 'normal', label: '常规' },
                                        { id: 'grind-slow', label: '半场降速' },
                                        { id: 'push-tempo', label: '提速跑轰' },
                                      ] as const
                                    ).map((opt) => {
                                      const cur = s.userGamePlan?.paceAdjustment ?? 'normal';
                                      return (
                                        <button
                                          key={opt.id}
                                          type="button"
                                          onClick={() =>
                                            setPlayoffSeriesGamePlan(s.id, {
                                              paceAdjustment: opt.id,
                                            })
                                          }
                                          className={`px-1.5 py-0.5 rounded border cursor-pointer ${
                                            cur === opt.id
                                              ? 'bg-[var(--accent-gold)] text-[#090C12] border-[var(--accent-gold)] font-bold'
                                              : 'bg-black/45 border-white/10 text-[var(--text-secondary)]'
                                          }`}
                                        >
                                          {opt.label}
                                        </button>
                                      );
                                    })}
                                  </div>
                                </div>
                              </div>
                            )}

                            {canPlaySingleGame && (
                              <div className="pt-1.5 border-t border-white/10 flex items-center gap-1.5">
                                <Button
                                  variant={involvesUser ? 'gold' : 'secondary'}
                                  size="sm"
                                  disabled={isBusy}
                                  onMouseEnter={prefetchRapierOnIntent}
                                  onFocus={prefetchRapierOnIntent}
                                  onClick={() => launchPlayoffSimCast(s.id)}
                                  className="flex-1 text-[11px] h-7 px-2"
                                >
                                  <Radio className="w-3 h-3" />
                                  <span>播报 G{nextGameNum}</span>
                                </Button>
                                <Button
                                  variant="secondary"
                                  size="sm"
                                  disabled={isBusy}
                                  onClick={() => quickSimPlayoffGame(s.id)}
                                  className="h-7 px-2 text-[11px]"
                                  title="直接模拟本场季后赛"
                                >
                                  <Zap className="w-3 h-3 text-[var(--accent-gold)]" />
                                  <span>直模</span>
                                </Button>
                              </div>
                            )}
                          </div>
                        );
                      })}
                    </div>
                  );
                })}
              </div>
            </section>
          )}

          {/* 常规赛 82 场多档推进控制栏 */}
          <section className="gm-panel p-4 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <h2 className="font-display text-lg font-bold text-[var(--text-primary)]">
                  完整 82 场赛程日历（含 B2B 背靠背）
                </h2>
                <div className="inline-flex rounded-lg p-0.5 bg-black/45 border border-white/10 text-[11px]">
                  {(
                    [
                      { id: 'upcoming', label: '待打' },
                      { id: 'final', label: '已完赛' },
                      { id: 'all', label: '全部' },
                    ] as const
                  ).map((f) => (
                    <button
                      key={f.id}
                      type="button"
                      onClick={() => {
                        setSchedFilter(f.id);
                        setSchedLimit(14);
                      }}
                      className={`px-2 py-0.5 rounded cursor-pointer ${
                        schedFilter === f.id
                          ? 'bg-[var(--bg-elevated)] text-[var(--accent-gold-hover)] font-semibold'
                          : 'text-[var(--text-muted)]'
                      }`}
                    >
                      {f.label}
                    </button>
                  ))}
                </div>
              </div>

              {league.phase === 'REGULAR_SEASON' && (
                <div className="flex flex-wrap items-center gap-1.5">
                  <Button
                    variant="gold"
                    size="sm"
                    disabled={isBusy || !hasUpcomingRegular}
                    onMouseEnter={prefetchRapierOnIntent}
                    onFocus={prefetchRapierOnIntent}
                    onClick={() => launchSimCast()}
                  >
                    <Radio className="w-3.5 h-3.5" />
                    <span>2K 播报</span>
                  </Button>
                  <Button
                    variant="secondary"
                    size="sm"
                    disabled={isBusy || !hasUpcomingRegular}
                    onClick={() => runQuickSim()}
                  >
                    <Zap className="w-3.5 h-3.5 text-[var(--accent-gold)]" />
                    <span>直模 1 场</span>
                  </Button>
                  <Button
                    variant="secondary"
                    size="sm"
                    disabled={isBusy || !hasUpcomingRegular}
                    onClick={() => advanceDays(7)}
                  >
                    <FastForward className="w-3.5 h-3.5 text-[#60A5FA]" />
                    <span>模拟 1 周</span>
                  </Button>
                  {league.currentDate < league.tradeDeadlineDate && hasUpcomingRegular && (
                    <Button
                      variant="secondary"
                      size="sm"
                      disabled={isBusy}
                      onClick={simToTradeDeadline}
                    >
                      <span>跳至交易截止日</span>
                    </Button>
                  )}
                  {!league.allStarRosters && hasUpcomingRegular && (
                    <Button
                      variant="secondary"
                      size="sm"
                      disabled={isBusy}
                      onClick={simToAllStar}
                    >
                      <span>跳至全明星</span>
                    </Button>
                  )}
                  <Button
                    variant={confirmAdvancePlayoffs ? 'danger' : 'secondary'}
                    size="sm"
                    disabled={isBusy}
                    title={
                      confirmAdvancePlayoffs
                        ? '再次点击将直接模拟剩余全部常规赛并进入季后赛（3 秒后自动取消）'
                        : '一键模拟剩余全部常规赛直通季后赛'
                    }
                    onClick={() => {
                      if (!confirmAdvancePlayoffs) {
                        setConfirmAdvancePlayoffs(true);
                        return;
                      }
                      setConfirmAdvancePlayoffs(false);
                      void advanceToPlayoffs();
                    }}
                  >
                    <Trophy
                      className={`w-3.5 h-3.5 ${
                        confirmAdvancePlayoffs ? 'text-[#FCA5A5]' : 'text-[#3FD085]'
                      }`}
                    />
                    <span>{confirmAdvancePlayoffs ? '确认直通季后赛?' : '直通季后赛'}</span>
                  </Button>
                </div>
              )}
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5">
              {filteredSchedule.slice(0, schedLimit).map((g) => {
                const away = league.teams[g.awayTeamId];
                const home = league.teams[g.homeTeamId];
                return (
                  <div
                    key={g.id}
                    className={`rounded-xl border px-3.5 py-2.5 flex items-center justify-between gap-2 text-xs ${
                      g.status === 'upcoming'
                        ? 'bg-black/45 border-white/10'
                        : 'bg-black/25 border-white/5 opacity-80'
                    }`}
                  >
                    <div className="min-w-0">
                      <div className="text-[11px] text-[var(--text-muted)] tabular-nums flex items-center gap-1.5 truncate">
                        <span>{g.date}</span>
                        {g.isBackToBack && (
                          <span className="px-1 py-0.2 rounded bg-[#EB5E5E]/20 text-[#FCA5A5] font-mono-code text-[9px] shrink-0">
                            B2B 背靠背
                          </span>
                        )}
                        <span className="truncate">· {g.note}</span>
                      </div>
                      <div className="font-semibold text-sm text-[var(--text-primary)] mt-0.5">
                        {away?.name} @ {home?.name}
                      </div>
                    </div>
                    <div className="text-right shrink-0">
                      {g.status === 'final' ? (
                        <span className="font-display text-lg font-bold tabular-nums text-[var(--accent-gold)]">
                          {g.awayScore} – {g.homeScore}
                        </span>
                      ) : (
                        <div className="flex items-center gap-1.5">
                          {(() => {
                            const isNextChrono = g.id === nextUpcomingGameId;
                            const blocked = isBusy || league.phase !== 'REGULAR_SEASON' || !isNextChrono;
                            const diffDays = daysBetweenDates(league.currentDate, g.date);
                            const canSimToDay =
                              !isNextChrono &&
                              league.phase === 'REGULAR_SEASON' &&
                              diffDays > 0;
                            const isConfirmingSimTo = confirmSimToGameId === g.id;
                            const tip = !isNextChrono
                              ? '请按时间顺序先完成前序赛程，或点击「模拟至此日」快速推进'
                              : undefined;
                            return (
                              <>
                                {canSimToDay ? (
                                  <Button
                                    variant={isConfirmingSimTo ? 'danger' : 'secondary'}
                                    size="sm"
                                    disabled={isBusy}
                                    title={
                                      isConfirmingSimTo
                                        ? `再次点击将推进 ${diffDays} 天并模拟至 ${g.date}（3 秒后自动取消）`
                                        : `推进 ${diffDays} 天，模拟截至 ${g.date} 的全部前序与当日赛程`
                                    }
                                    onClick={() => {
                                      if (diffDays > 7 && !isConfirmingSimTo) {
                                        setConfirmSimToGameId(g.id);
                                        return;
                                      }
                                      setConfirmSimToGameId(null);
                                      advanceDays(diffDays);
                                    }}
                                  >
                                    <FastForward
                                      className={`w-3 h-3 ${
                                        isConfirmingSimTo ? 'text-[#FCA5A5]' : 'text-[#60A5FA]'
                                      }`}
                                    />
                                    <span>
                                      {isConfirmingSimTo
                                        ? `确认模拟 ${diffDays} 天?`
                                        : `模拟至此日 (+${diffDays}天)`}
                                    </span>
                                  </Button>
                                ) : (
                                  <>
                                    <Button
                                      variant={isNextChrono ? 'gold' : 'secondary'}
                                      size="sm"
                                      disabled={blocked}
                                      title={tip}
                                      onMouseEnter={prefetchRapierOnIntent}
                                      onFocus={prefetchRapierOnIntent}
                                      onClick={() => launchSimCast(g.id)}
                                    >
                                      <Radio className="w-3 h-3" />
                                      <span>播报</span>
                                    </Button>
                                    <Button
                                      variant="secondary"
                                      size="sm"
                                      disabled={blocked}
                                      title={tip}
                                      onClick={() => runQuickSim(g.id)}
                                    >
                                      <Zap className="w-3 h-3 text-[var(--accent-gold)]" />
                                      <span>直模</span>
                                    </Button>
                                  </>
                                )}
                              </>
                            );
                          })()}
                        </div>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>

            {filteredSchedule.length > schedLimit && (
              <div className="text-center pt-1">
                <Button
                  variant="ghost"
                  size="sm"
                  onClick={() => setSchedLimit((n) => n + 16)}
                >
                  展开更多赛程（剩余 {filteredSchedule.length - schedLimit} 场）
                </Button>
              </div>
            )}
          </section>

          {/* 东西部实时战绩榜 */}
          {(() => {
            const playInOn = getEraRulesProfile(league.seasonYear).playInEnabled;
            const cutLabel = playInOn
              ? '1–6直通 · 7–10附加赛'
              : '前 8 名直通季后赛（本年代无附加赛）';
            return (
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            {[
              { title: `西部联盟实时排名（${cutLabel}）`, list: westTeams },
              { title: `东部联盟实时排名（${cutLabel}）`, list: eastTeams },
            ].map((conf) => (
              <section key={conf.title} className="gm-panel overflow-hidden">
                <div className="px-4 py-2.5 bg-white/[0.04] border-b border-white/10 font-display text-base font-bold text-[var(--text-primary)]">
                  {conf.title}
                </div>
                <table className="w-full text-left border-collapse text-xs">
                  <thead>
                    <tr className="border-b border-white/8 text-[var(--text-muted)]">
                      <th className="py-2 px-3 font-medium w-8">#</th>
                      <th className="py-2 px-2 font-medium">球队</th>
                      <th className="py-2 px-2 font-medium text-right">胜</th>
                      <th className="py-2 px-2 font-medium text-right">负</th>
                      <th className="py-2 px-3 font-medium text-right">胜率</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-white/[0.05]">
                    {conf.list.map((t, idx) => {
                      const pct = ((t.wins / Math.max(1, t.wins + t.losses)) * 100).toFixed(1);
                      const isUser = t.id === league.userTeamId;
                      const cutBorder = playInOn
                        ? `${idx === 5 ? 'border-b-2 border-[#3FD085]/45' : ''} ${idx === 9 ? 'border-b-2 border-[var(--border-gold)]/55' : ''}`
                        : idx === 7
                          ? 'border-b-2 border-[#3FD085]/55'
                          : '';
                      return (
                        <tr
                          key={t.id}
                          tabIndex={0}
                          onClick={() => openTeam(t.id)}
                          onKeyDown={(e) => {
                            if (e.target !== e.currentTarget) return;
                            if (e.key === 'Enter' || e.key === ' ') {
                              e.preventDefault();
                              openTeam(t.id);
                            }
                          }}
                          className={`hover:bg-[var(--surface-hover)] focus:outline-none focus-visible:bg-[var(--surface-hover)] focus-visible:ring-1 focus-visible:ring-inset focus-visible:ring-[var(--accent-gold)] cursor-pointer transition-colors ${
                            isUser ? 'bg-[var(--accent-team-soft)]' : ''
                          } ${cutBorder}`}
                        >
                          <td className="py-2 px-3 tabular-nums text-[var(--text-muted)]">
                            {idx + 1}
                          </td>
                          <td className="py-2 px-2 font-medium text-[var(--text-primary)] flex items-center gap-2">
                            <TeamLogo
                              abbr={t.abbr}
                              name={`${t.city}${t.name}`}
                              primaryColor={t.colors.primary}
                              size="xs"
                            />
                            <span>
                              {t.city}
                              {t.name}
                            </span>
                          </td>
                          <td className="py-2 px-2 text-right tabular-nums text-[var(--text-primary)]">
                            {t.wins}
                          </td>
                          <td className="py-2 px-2 text-right tabular-nums text-[var(--text-secondary)]">
                            {t.losses}
                          </td>
                          <td className="py-2 px-3 text-right tabular-nums text-[var(--accent-gold-hover)]">
                            {pct}%
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </section>
            ))}
          </div>
            );
          })()}
        </>
      )}
    </div>
  );
};

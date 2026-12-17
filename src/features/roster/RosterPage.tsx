import React, { useEffect, useMemo, useState } from 'react';
import {
  ArrowDown,
  ArrowUp,
  ArrowUpDown,
  Award,
  Crown,
  Database,
  Dumbbell,
  FileSignature,
  LayoutGrid,
  List,
  Search,
  Sparkles,
  Trash2,
  Users,
} from 'lucide-react';
import {
  evaluatePlayerValue,
  formatMoney,
  type HistoricalEra,
  type Position,
} from '@/domain';
import { HISTORICAL_ERA_LABELS, HISTORICAL_PLAYERS } from '@/data/historicalPlayers';
import type { OfficialNbaIndexEntry } from '@/data/liveHydrator';
import { getSuggestedExtensionSalary } from '@/engine/livingLeague';
import {
  TRAINING_FOCUS_CATALOG,
  TRAINING_FOCUS_LIST,
} from '@/engine/playerDevelopment';
import { useGameStore } from '@/store/useGameStore';
import { CustomSelect } from '@/components/primitives/CustomSelect';
import { Term } from '@/components/glossary/Term';
import { PlayerAvatar } from '@/components/visuals/PlayerAvatar';
import { PlayerCard2K, PlayerCardInspectorModal } from '@/components/visuals/PlayerCard2K';
import {
  buildCardDataFromLegend,
  buildCardDataFromPlayer,
  CARD_GEM_ORDER,
  CARD_GEM_THEMES,
  getPlayerCardGemTier,
  type CardGemTierId,
  type UnifiedPlayerCardData,
} from '@/components/visuals/playerCardTheme';

const ERA_LIST: HistoricalEra[] = [
  '1950s-pioneers',
  '1960s-dynasty',
  '1970s-merger',
  '1980s-showtime',
  '1990s-golden',
  '2000s-iso',
  '2010s-pace',
  '2020s-modern',
];

type RosterSortKey = 'ovr' | 'pot' | 'age' | 'salary' | 'ppg';
const ROSTER_POS_OPTIONS: readonly ('ALL' | Position)[] = ['ALL', 'PG', 'SG', 'SF', 'PF', 'C'];

export const RosterPage: React.FC = () => {
  const league = useGameStore((s) => s.league);
  const openPlayer = useGameStore((s) => s.openPlayer);
  const openLegend = useGameStore((s) => s.openLegend);
  const extendPlayer = useGameStore((s) => s.extendPlayer);
  const waivePlayer = useGameStore((s) => s.waivePlayer);
  const setPlayerTrainingFocus = useGameStore((s) => s.setPlayerTrainingFocus);
  const togglePlayerGLeague = useGameStore((s) => s.togglePlayerGLeague);
  const retirePlayerJersey = useGameStore((s) => s.retirePlayerJersey);

  const [tab, setTab] = useState<'active' | 'legends' | 'official-index' | 'hof-records'>('active');
  const [devLabOpen, setDevLabOpen] = useState(true);
  const [activeViewMode, setActiveViewMode] = useState<'cards' | 'table'>('cards');
  const [legendViewMode, setLegendViewMode] = useState<'cards' | 'list'>('cards');
  const [gemFilter, setGemFilter] = useState<CardGemTierId | 'all'>('all');
  const [rosterPosFilter, setRosterPosFilter] = useState<'ALL' | Position>('ALL');
  const [rosterSortKey, setRosterSortKey] = useState<RosterSortKey>('ovr');
  const [rosterSortDir, setRosterSortDir] = useState<'desc' | 'asc'>('desc');
  const [selectedTeamId, setSelectedTeamId] = useState<string>(league.userTeamId);
  const [inspectedCard, setInspectedCard] = useState<UnifiedPlayerCardData | null>(null);
  const [legendSearch, setLegendSearch] = useState('');
  const [legendEra, setLegendEra] = useState<HistoricalEra | 'all'>('all');
  const [legendPos, setLegendPos] = useState<Position | 'all'>('all');
  const [onlyNba75, setOnlyNba75] = useState(false);
  const [legendPageSize, setLegendPageSize] = useState(24);

  const [indexQuery, setIndexQuery] = useState('');
  const [indexStatus, setIndexStatus] = useState<'all' | 'active' | 'retired'>('all');
  const [indexPageSize, setIndexPageSize] = useState(60);
  const [officialNbaIndex, setOfficialNbaIndex] = useState<OfficialNbaIndexEntry[]>([]);
  const [indexLoading, setIndexLoading] = useState(false);
  const [confirmWaiveId, setConfirmWaiveId] = useState<string | null>(null);

  useEffect(() => {
    setSelectedTeamId(league.userTeamId);
  }, [league.userTeamId]);

  useEffect(() => {
    if (!confirmWaiveId) return;
    const timer = window.setTimeout(() => setConfirmWaiveId(null), 3000);
    return () => window.clearTimeout(timer);
  }, [confirmWaiveId]);

  // 按需懒加载 5,198 名官方全历史 NBA 球员索引，降低首屏 bundle 体积
  useEffect(() => {
    if (tab !== 'official-index' || officialNbaIndex.length > 0) return;
    let active = true;
    setIndexLoading(true);
    import('@/data/generated/nba_all_players_index.json')
      .then((mod) => {
        if (active) {
          setOfficialNbaIndex(mod.default as OfficialNbaIndexEntry[]);
          setIndexLoading(false);
        }
      })
      .catch(() => {
        if (active) setIndexLoading(false);
      });
    return () => {
      active = false;
    };
  }, [tab, officialNbaIndex.length]);

  const userTeam = league.teams[league.userTeamId];
  const effectiveTeamId = league.teams[selectedTeamId] ? selectedTeamId : league.userTeamId;
  const team = league.teams[effectiveTeamId] ?? userTeam;
  const isViewingUserTeam = team.id === league.userTeamId;

  const teamSelectOptions = useMemo(() => {
    if (tab !== 'active') return [];
    const allTeams = Object.values(league.teams).sort((a, b) => {
      if (a.id === league.userTeamId) return -1;
      if (b.id === league.userTeamId) return 1;
      return b.wins - a.wins || a.losses - b.losses || a.name.localeCompare(b.name, 'zh-CN');
    });
    return allTeams.map((t) => ({
      value: t.id,
      label: t.id === league.userTeamId ? `★ ${t.city}${t.name}（本队）` : `${t.city}${t.name}`,
      sublabel: `${t.wins}-${t.losses}`,
      accentColor: t.colors.primary,
    }));
  }, [tab, league.teams, league.userTeamId]);

  const roster = useMemo(() => {
    if (tab !== 'active') return [];
    return Object.values(league.players)
      .filter((p) => p.teamId === team.id)
      .sort((a, b) => b.ovr - a.ovr);
  }, [tab, league.players, team.id]);

  // 若交易/裁员或切换球队后所选宝石分档已无球员，自动回退为全队视图，避免空白筛选态
  const effectiveGemFilter: CardGemTierId | 'all' = useMemo(() => {
    if (gemFilter === 'all') return 'all';
    return roster.some((p) => getPlayerCardGemTier(p.ovr) === gemFilter) ? gemFilter : 'all';
  }, [gemFilter, roster]);

  const handleSortToggle = (key: RosterSortKey) => {
    if (rosterSortKey === key) {
      setRosterSortDir((d) => (d === 'desc' ? 'asc' : 'desc'));
    } else {
      setRosterSortKey(key);
      setRosterSortDir(key === 'age' ? 'asc' : 'desc');
    }
  };

  const filteredRoster = useMemo(() => {
    if (tab !== 'active') return [];
    const filtered = roster.filter((p) => {
      if (effectiveGemFilter !== 'all' && getPlayerCardGemTier(p.ovr) !== effectiveGemFilter) {
        return false;
      }
      if (rosterPosFilter !== 'ALL' && p.position !== rosterPosFilter) {
        return false;
      }
      return true;
    });
    const dir = rosterSortDir === 'asc' ? 1 : -1;
    return [...filtered].sort((a, b) => {
      let diff = 0;
      switch (rosterSortKey) {
        case 'ovr':
          diff = a.ovr - b.ovr;
          break;
        case 'pot':
          diff = a.pot - b.pot;
          break;
        case 'age':
          diff = a.age - b.age;
          break;
        case 'salary':
          diff = a.contract.currentSalary - b.contract.currentSalary;
          break;
        case 'ppg':
          diff = a.stats.ppg - b.stats.ppg;
          break;
      }
      return diff !== 0 ? diff * dir : b.ovr - a.ovr;
    });
  }, [tab, roster, effectiveGemFilter, rosterPosFilter, rosterSortKey, rosterSortDir]);

  const rosterCardEntries = useMemo(() => {
    if (tab !== 'active' || activeViewMode !== 'cards') return [];
    return filteredRoster.map((p) => ({
      player: p,
      cardData: buildCardDataFromPlayer(
        p,
        team,
        league.capRules.seasonLabel,
        `${formatMoney(p.contract.currentSalary)} · ${p.contract.yearsRemaining}年`
      ),
    }));
  }, [tab, activeViewMode, filteredRoster, team, league.capRules.seasonLabel]);

  const filteredLegends = useMemo(() => {
    if (tab !== 'legends') return [];
    const q = legendSearch.trim().toLowerCase();
    return HISTORICAL_PLAYERS.filter((lg) => {
      if (legendEra !== 'all' && lg.era !== legendEra) return false;
      if (legendPos !== 'all' && lg.position !== legendPos) return false;
      if (onlyNba75 && !lg.isNBA75) return false;
      if (!q) return true;
      return (
        lg.name.toLowerCase().includes(q) ||
        lg.englishName.toLowerCase().includes(q) ||
        lg.accoladesSummary.toLowerCase().includes(q) ||
        lg.teamsPlayed.some((t) => t.toLowerCase().includes(q))
      );
    });
  }, [tab, legendSearch, legendEra, legendPos, onlyNba75]);

  // 筛选条件变动时重置传奇卡墙分页，防止一次性挂载 106 张全息动画卡片
  useEffect(() => {
    setLegendPageSize(24);
  }, [legendSearch, legendEra, legendPos, onlyNba75]);

  const legendCardEntries = useMemo(() => {
    if (tab !== 'legends' || legendViewMode !== 'cards') return [];
    return filteredLegends.slice(0, legendPageSize).map((lg) => ({
      legend: lg,
      cardData: buildCardDataFromLegend(lg),
    }));
  }, [tab, legendViewMode, filteredLegends, legendPageSize]);

  // 英文名 -> 详档（现役球员 / 百大名宿）快速索引（仅在官方全历史页签激活时构建）
  const detailLookup = useMemo(() => {
    const legendByEng = new Map<string, string>();
    const activeByEng = new Map<string, string>();
    if (tab !== 'official-index') {
      return { legendByEng, activeByEng };
    }
    for (const lg of HISTORICAL_PLAYERS) {
      legendByEng.set(lg.englishName.toLowerCase(), lg.id);
    }
    for (const p of Object.values(league.players)) {
      activeByEng.set(p.englishName.toLowerCase(), p.id);
    }
    return { legendByEng, activeByEng };
  }, [tab, league.players]);

  const filteredOfficialIndex = useMemo(() => {
    if (tab !== 'official-index') return [];
    const q = indexQuery.trim().toLowerCase();
    return officialNbaIndex.filter((item) => {
      if (indexStatus === 'active' && !item.isActive) return false;
      if (indexStatus === 'retired' && item.isActive) return false;
      if (!q) return true;
      return (
        item.fullName.toLowerCase().includes(q) || String(item.id).includes(q)
      );
    });
  }, [tab, officialNbaIndex, indexQuery, indexStatus]);

  const renderSortIcon = (key: RosterSortKey) => {
    if (rosterSortKey !== key) {
      return <ArrowUpDown className="w-3 h-3 opacity-45 shrink-0" />;
    }
    return rosterSortDir === 'desc' ? (
      <ArrowDown className="w-3 h-3 text-[var(--accent-gold)] shrink-0" />
    ) : (
      <ArrowUp className="w-3 h-3 text-[var(--accent-gold)] shrink-0" />
    );
  };

  return (
    <div className="space-y-4">
      {/* 顶部页签切换 */}
      <section className="gm-panel p-4 flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="font-display text-2xl font-bold text-[var(--text-primary)]">
            {tab === 'active'
              ? `${team.city}${team.name} · ${league.capRules.seasonLabel} 现役大名单（${roster.length} 人）`
              : tab === 'legends'
                ? `NBA 历史传奇名宿详档（${HISTORICAL_PLAYERS.length} 人 · 含完整 NBA 75 大）`
                : tab === 'hof-records'
                  ? `本档退役名人堂（${league.hallOfFame.length} 人）与联盟纪录簿`
                  : `nba_api 官方 NBA 全历史球员总库（${(officialNbaIndex.length || 5198).toLocaleString()} 人）`}
          </h1>
          <p className="text-xs text-[var(--text-secondary)] mt-0.5 m-0">
            {tab === 'active'
              ? activeViewMode === 'cards'
                ? '点击任意典藏卡在右侧展开六维雷达、徽章热区与合同详档，或点击「3D赏析/导出」高清收藏。'
                : '点击任意球员行在右侧上下文面板查看六维雷达图、合同条款与客观交易价值。'
              : tab === 'legends'
                ? '横跨 1950s–2020s 八大纪元，完整收录 NBA 75 周年官方 76 大巨星与殿堂传奇。'
                : tab === 'hof-records'
                  ? '归档本王朝所有退役名人堂传奇球衣号码、生涯场均履历以及单场/单季联盟历史纪录。'
                  : '数据直接由 scripts/sync_nba_data.py 从 nba_api 官方静态库同步，覆盖 1946 年至今全部 NBA 注册球员。'}
          </p>
        </div>

        <div className="inline-flex flex-wrap items-center p-0.5 rounded-xl bg-black/50 border border-white/12 text-xs">
          <button
            type="button"
            onClick={() => setTab('active')}
            className={`inline-flex items-center gap-1.5 h-8 px-3 rounded-lg cursor-pointer transition-colors ${
              tab === 'active'
                ? 'bg-[var(--bg-elevated)] text-[var(--text-primary)] font-semibold'
                : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
            }`}
          >
            <Users className="w-3.5 h-3.5 text-[var(--accent-team)]" />
            <span>本队现役</span>
          </button>
          <button
            type="button"
            onClick={() => setTab('legends')}
            className={`inline-flex items-center gap-1.5 h-8 px-3 rounded-lg cursor-pointer transition-colors ${
              tab === 'legends'
                ? 'bg-[var(--accent-gold-soft)] text-[var(--accent-gold-hover)] font-semibold border border-[var(--border-gold)]'
                : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
            }`}
          >
            <Award className="w-3.5 h-3.5 text-[var(--accent-gold)]" />
            <span>传奇名宿 ({HISTORICAL_PLAYERS.length})</span>
          </button>
          <button
            type="button"
            onClick={() => setTab('hof-records')}
            className={`inline-flex items-center gap-1.5 h-8 px-3 rounded-lg cursor-pointer transition-colors ${
              tab === 'hof-records'
                ? 'bg-[#8B5CF6]/20 text-[#DDD6FE] font-semibold border border-[#A78BFA]/45'
                : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
            }`}
          >
            <Crown className="w-3.5 h-3.5 text-[#C4B5FD]" />
            <span>本档名人堂 & 纪录</span>
          </button>
          <button
            type="button"
            onClick={() => setTab('official-index')}
            className={`inline-flex items-center gap-1.5 h-8 px-3 rounded-lg cursor-pointer transition-colors ${
              tab === 'official-index'
                ? 'bg-[#5C9CFF]/18 text-[#93C0FF] font-semibold border border-[#5C9CFF]/40'
                : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
            }`}
          >
            <Database className="w-3.5 h-3.5 text-[#5C9CFF]" />
            <span>官方全历史 ({officialNbaIndex.length || 5198})</span>
          </button>
        </div>
      </section>

      {/* ==================== TAB 1: 联盟 30 队现役大名单（支持 2K27 典藏卡墙 / 精简数据表双视图） ==================== */}
      {tab === 'active' && (
        <div className="space-y-3">
          <section className="gm-panel p-3 space-y-2.5">
            {/* 第一行：30 队球探切换 + 位置筛选 + 视图切换 */}
            <div className="flex flex-wrap items-center justify-between gap-2.5">
              <div className="flex flex-wrap items-center gap-2">
                <CustomSelect
                  size="sm"
                  value={effectiveTeamId}
                  options={teamSelectOptions}
                  onChange={(tid) => {
                    setSelectedTeamId(tid);
                    setGemFilter('all');
                    setConfirmWaiveId(null);
                  }}
                  ariaLabel="切换查看联盟 30 支球队阵容"
                  className="w-56"
                />
                {!isViewingUserTeam && (
                  <button
                    type="button"
                    onClick={() => {
                      setSelectedTeamId(league.userTeamId);
                      setGemFilter('all');
                    }}
                    className="h-8 px-2.5 rounded-lg bg-[var(--accent-gold-soft)] border border-[var(--border-gold)]/70 text-[11px] font-medium text-[var(--accent-gold-hover)] hover:bg-[var(--accent-gold)]/25 cursor-pointer transition-colors"
                  >
                    返回本队 ({userTeam.abbr})
                  </button>
                )}

                <div
                  role="group"
                  aria-label="按位置筛选球员"
                  className="inline-flex items-center p-0.5 rounded-lg bg-black/50 border border-white/12 text-[11px]"
                >
                  {ROSTER_POS_OPTIONS.map((pos) => (
                    <button
                      key={pos}
                      type="button"
                      onClick={() => setRosterPosFilter(pos)}
                      className={`h-7 px-2 rounded-md cursor-pointer transition-colors ${
                        rosterPosFilter === pos
                          ? 'bg-[var(--bg-elevated)] text-[var(--accent-gold-hover)] font-semibold'
                          : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                      }`}
                    >
                      {pos}
                    </button>
                  ))}
                </div>
              </div>

              <div className="inline-flex items-center p-0.5 rounded-lg bg-black/50 border border-white/12 text-xs">
                <button
                  type="button"
                  onClick={() => setActiveViewMode('cards')}
                  className={`inline-flex items-center gap-1.5 h-7 px-2.5 rounded-md cursor-pointer transition-colors ${
                    activeViewMode === 'cards'
                      ? 'bg-[var(--accent-gold)] text-[#05070B] font-bold'
                      : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                  }`}
                >
                  <LayoutGrid className="w-3.5 h-3.5" />
                  <span>2K 球员卡墙</span>
                </button>
                <button
                  type="button"
                  onClick={() => setActiveViewMode('table')}
                  className={`inline-flex items-center gap-1.5 h-7 px-2.5 rounded-md cursor-pointer transition-colors ${
                    activeViewMode === 'table'
                      ? 'bg-[var(--accent-gold)] text-[#05070B] font-bold'
                      : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                  }`}
                >
                  <List className="w-3.5 h-3.5" />
                  <span>合同与数据表</span>
                </button>
              </div>
            </div>

            {/* 第二行：宝石分档筛选 + 排序快捷状态 */}
            <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-white/[0.07]">
              <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
                <span className="inline-flex items-center gap-1 text-[var(--text-secondary)] mr-1">
                  <Sparkles className="w-3.5 h-3.5 text-[var(--accent-gold)]" />
                  <span>宝石筛选：</span>
                </span>
                <button
                  type="button"
                  onClick={() => setGemFilter('all')}
                  className={`px-2 py-1 rounded-md border cursor-pointer transition-colors ${
                    effectiveGemFilter === 'all'
                      ? 'bg-[var(--accent-gold-soft)] border-[var(--border-gold)] text-[var(--accent-gold-hover)] font-semibold'
                      : 'bg-black/35 border-white/10 text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                  }`}
                >
                  全队 ({roster.length})
                </button>
                {CARD_GEM_ORDER.map((gid) => {
                  const cnt = roster.filter((p) => getPlayerCardGemTier(p.ovr) === gid).length;
                  if (cnt === 0) return null;
                  const th = CARD_GEM_THEMES[gid];
                  return (
                    <button
                      key={gid}
                      type="button"
                      onClick={() => setGemFilter(gid)}
                      className={`px-2 py-1 rounded-md border cursor-pointer transition-colors ${
                        effectiveGemFilter === gid
                          ? 'font-semibold text-white'
                          : 'bg-black/35 border-white/10 text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                      }`}
                      style={
                        effectiveGemFilter === gid
                          ? {
                              background: `${th.borderHex}2E`,
                              borderColor: th.borderHex,
                              color: th.accentHex,
                            }
                          : undefined
                      }
                    >
                      {th.labelZh} ({cnt})
                    </button>
                  );
                })}
              </div>

              <div className="flex items-center gap-2 text-[11px] text-[var(--text-muted)]">
                {!isViewingUserTeam && (
                  <span className="px-2 py-0.5 rounded bg-[#5C9CFF]/15 border border-[#5C9CFF]/40 text-[#93C5FD]">
                    球探视察模式（只读）
                  </span>
                )}
                <span>
                  显示 <strong className="text-[var(--text-primary)] tabular-nums">{filteredRoster.length}</strong> / {roster.length} 人
                </span>
              </div>
            </div>
          </section>

          {/* 青年才俊定向养成 & G-League 发展联盟实验室（仅本队可操作） */}
          {isViewingUserTeam && (() => {
            const youngCore = roster.filter((p) => p.age <= 28 || p.inGLeague);
            if (youngCore.length === 0) return null;
            return (
              <section className="gm-panel p-3.5 space-y-2.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <Dumbbell className="w-4 h-4 text-[var(--accent-gold)]" />
                    <div>
                      <div className="text-xs font-bold text-[var(--text-primary)]">
                        休赛期专项养成与 G-League 发展联盟培养（主帅培养评级 {team.coach.developmentGrade}）
                      </div>
                      <div className="text-[10px] text-[var(--text-muted)]">
                        为 28 岁及以下年轻球员指定休赛期特训方向（定向提升属性并解锁 2K27 徽章）；24 岁及以下新秀可下放 G 联盟获得保底 28 分钟练级经验。
                      </div>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => setDevLabOpen((v) => !v)}
                    className="px-2.5 py-1 rounded-lg bg-white/[0.05] hover:bg-white/[0.1] border border-white/10 text-[11px] text-[var(--text-secondary)] cursor-pointer"
                  >
                    {devLabOpen ? `收起养成面板 (${youngCore.length}人)` : `展开专项养成 (${youngCore.length}人)`}
                  </button>
                </div>

                {devLabOpen && (
                  <div className="grid grid-cols-1 xl:grid-cols-2 gap-2.5 pt-1">
                    {youngCore.map((p) => {
                      const focus = p.trainingFocus ?? 'balanced';
                      const canGLeague = p.age <= 24 || Boolean(p.inGLeague);
                      return (
                        <div
                          key={`dev-${p.id}`}
                          className="rounded-xl bg-black/45 border border-white/10 p-2.5 flex flex-col gap-2"
                        >
                          <div className="flex items-center justify-between gap-2">
                            <button
                              type="button"
                              onClick={() => openPlayer(p.id)}
                              className="flex items-center gap-2 text-left min-w-0 cursor-pointer hover:text-[var(--accent-gold-hover)]"
                            >
                              <span className="font-semibold text-xs text-[var(--text-primary)] truncate">
                                {p.name}
                              </span>
                              <span className="text-[10px] font-mono-code text-[var(--text-muted)] shrink-0">
                                {p.position} · {p.age}岁 · OVR {p.ovr}/POT {p.pot}
                              </span>
                            </button>
                            {canGLeague && (
                              <button
                                type="button"
                                onClick={() => togglePlayerGLeague(p.id)}
                                title={
                                  p.inGLeague
                                    ? '点击立即从 G-League 召回 NBA 一线队'
                                    : '下放发展联盟保底 28+ 分钟出场经验，加速休赛期成长'
                                }
                                className={`px-2 py-0.5 rounded-md text-[10px] font-medium border cursor-pointer shrink-0 transition-colors ${
                                  p.inGLeague
                                    ? 'bg-[#3FD085]/20 border-[#3FD085]/55 text-[#6EE7A8] font-semibold'
                                    : 'bg-white/[0.04] border-white/12 text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                                }`}
                              >
                                {p.inGLeague ? '✓ G-League 练级中' : '下放 G-League'}
                              </button>
                            )}
                          </div>
                          <div className="flex flex-wrap gap-1">
                            {TRAINING_FOCUS_LIST.map((fid) => {
                              const meta = TRAINING_FOCUS_CATALOG[fid];
                              const active = focus === fid;
                              return (
                                <button
                                  key={fid}
                                  type="button"
                                  title={meta.desc}
                                  onClick={() => setPlayerTrainingFocus(p.id, fid)}
                                  className={`px-2 py-0.5 rounded-md text-[10px] border cursor-pointer transition-colors ${
                                    active
                                      ? 'bg-[var(--accent-gold)] text-[#090C12] border-[var(--accent-gold)] font-bold'
                                      : 'bg-black/40 border-white/10 text-[var(--text-secondary)] hover:border-[var(--border-gold)]/50'
                                  }`}
                                >
                                  {meta.shortLabel}
                                </button>
                              );
                            })}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </section>
            );
          })()}

          {filteredRoster.length === 0 ? (
            <section className="gm-panel p-8 text-center space-y-2">
              <div className="text-sm font-semibold text-[var(--text-primary)]">
                当前筛选条件下暂无符合条件的球员
              </div>
              <p className="text-xs text-[var(--text-muted)] m-0">
                可重置位置或宝石筛选以查看 {team.city}{team.name} 完整大名单。
              </p>
              <button
                type="button"
                onClick={() => {
                  setRosterPosFilter('ALL');
                  setGemFilter('all');
                }}
                className="mt-1 px-3 py-1.5 rounded-lg bg-white/[0.06] hover:bg-white/[0.11] border border-white/15 text-xs text-[var(--accent-gold-hover)] cursor-pointer"
              >
                重置筛选
              </button>
            </section>
          ) : activeViewMode === 'cards' ? (
            <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5 gap-3.5">
              {rosterCardEntries.map(({ player: p, cardData }) => (
                <div key={p.id} className="flex flex-col gap-1.5">
                  <PlayerCard2K
                    data={cardData}
                    variant="grid"
                    onClick={() => openPlayer(p.id)}
                  />
                  <div className="flex items-center justify-between gap-1 px-0.5 text-[10px]">
                    <button
                      type="button"
                      onClick={() => setInspectedCard(cardData)}
                      className="text-[var(--accent-gold-hover)] hover:underline cursor-pointer"
                    >
                      ✦ 3D赏析/导出
                    </button>
                    <button
                      type="button"
                      onClick={() => openPlayer(p.id)}
                      className="text-[var(--text-secondary)] hover:text-[var(--text-primary)] cursor-pointer"
                    >
                      详档 →
                    </button>
                  </div>
                </div>
              ))}
            </div>
          ) : (
        <section className="gm-panel overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="bg-white/[0.04] border-b border-white/10 text-[var(--text-secondary)]">
                  <th className="py-2.5 px-3 font-medium">球员</th>
                  <th className="py-2.5 px-2 font-medium">位置</th>
                  <th
                    className="py-2.5 px-2 font-medium text-right"
                    aria-sort={
                      rosterSortKey === 'age'
                        ? rosterSortDir === 'asc'
                          ? 'ascending'
                          : 'descending'
                        : 'none'
                    }
                  >
                    <button
                      type="button"
                      onClick={() => handleSortToggle('age')}
                      className="inline-flex items-center gap-1 hover:text-[var(--text-primary)] cursor-pointer"
                    >
                      <span>年龄</span>
                      {renderSortIcon('age')}
                    </button>
                  </th>
                  <th
                    className="py-2.5 px-2 font-medium text-right"
                    aria-sort={
                      rosterSortKey === 'ovr'
                        ? rosterSortDir === 'asc'
                          ? 'ascending'
                          : 'descending'
                        : 'none'
                    }
                  >
                    <button
                      type="button"
                      onClick={() => handleSortToggle('ovr')}
                      className="inline-flex items-center gap-1 hover:text-[var(--text-primary)] cursor-pointer"
                    >
                      <span>OVR</span>
                      {renderSortIcon('ovr')}
                    </button>
                  </th>
                  <th
                    className="py-2.5 px-2 font-medium text-right"
                    aria-sort={
                      rosterSortKey === 'pot'
                        ? rosterSortDir === 'asc'
                          ? 'ascending'
                          : 'descending'
                        : 'none'
                    }
                  >
                    <button
                      type="button"
                      onClick={() => handleSortToggle('pot')}
                      className="inline-flex items-center gap-1 hover:text-[var(--text-primary)] cursor-pointer"
                    >
                      <Term id="player-potential">潜力</Term>
                      {renderSortIcon('pot')}
                    </button>
                  </th>
                  <th
                    className="py-2.5 px-2 font-medium text-right"
                    aria-sort={
                      rosterSortKey === 'ppg'
                        ? rosterSortDir === 'asc'
                          ? 'ascending'
                          : 'descending'
                        : 'none'
                    }
                  >
                    <button
                      type="button"
                      onClick={() => handleSortToggle('ppg')}
                      className="inline-flex items-center gap-1 hover:text-[var(--text-primary)] cursor-pointer"
                      title="按场均得分排序"
                    >
                      <span>场均数据</span>
                      {renderSortIcon('ppg')}
                    </button>
                  </th>
                  <th
                    className="py-2.5 px-2 font-medium text-right"
                    aria-sort={
                      rosterSortKey === 'salary'
                        ? rosterSortDir === 'asc'
                          ? 'ascending'
                          : 'descending'
                        : 'none'
                    }
                  >
                    <button
                      type="button"
                      onClick={() => handleSortToggle('salary')}
                      className="inline-flex items-center gap-1 hover:text-[var(--text-primary)] cursor-pointer"
                    >
                      <span>本季薪资</span>
                      {renderSortIcon('salary')}
                    </button>
                  </th>
                  <th className="py-2.5 px-2 font-medium">
                    <Term id="bird-rights">鸟权</Term> / 条款
                  </th>
                  <th className="py-2.5 px-2 font-medium text-right">
                    <Term id="morale">士气</Term>
                  </th>
                  <th className="py-2.5 px-3 font-medium text-right">TradeValue</th>
                  {isViewingUserTeam && (
                    <th className="py-2.5 px-2.5 font-medium text-right">合同操作</th>
                  )}
                </tr>
              </thead>
              <tbody className="divide-y divide-white/[0.06]">
                {filteredRoster.map((p) => {
                  const tv = evaluatePlayerValue(p, league.capRules.salaryCap);
                  const birdId =
                    p.contract.birdRights === 'full'
                      ? 'bird-rights'
                      : p.contract.birdRights === 'early'
                        ? 'early-bird-rights'
                        : 'non-bird-rights';
                  const birdText =
                    p.contract.birdRights === 'full'
                      ? '全鸟权'
                      : p.contract.birdRights === 'early'
                        ? '早鸟权'
                        : p.contract.birdRights === 'non'
                          ? '非鸟权'
                          : '无';

                  return (
                    <tr
                      key={p.id}
                      tabIndex={0}
                      onClick={() => openPlayer(p.id)}
                      onKeyDown={(e) => {
                        if (e.target !== e.currentTarget) return;
                        if (e.key === 'Enter' || e.key === ' ') {
                          e.preventDefault();
                          openPlayer(p.id);
                        }
                      }}
                      className="hover:bg-[var(--surface-hover)] focus:outline-none focus-visible:bg-[var(--surface-hover)] focus-visible:ring-1 focus-visible:ring-inset focus-visible:ring-[var(--accent-gold)] transition-colors cursor-pointer"
                    >
                      <td className="py-2.5 px-3">
                        <div className="flex items-center gap-2.5">
                          <PlayerAvatar
                            name={p.name}
                            englishName={p.englishName}
                            position={p.position}
                            jersey={p.jersey}
                            ovr={p.ovr}
                            accentColor={team.colors.primary}
                            size="sm"
                          />
                          <div className="min-w-0">
                            <div className="flex items-center gap-1.5 font-semibold text-[var(--text-primary)]">
                              <span className="truncate">{p.name}</span>
                              <span className="text-[10px] text-[var(--text-muted)] font-normal shrink-0">
                                #{p.jersey}
                              </span>
                              {p.injury && (
                                <span
                                  className={`text-[9px] px-1 rounded shrink-0 ${
                                    p.injury.playable
                                      ? 'bg-[#EAB33D]/20 text-[#FDE68A]'
                                      : 'bg-[#F06060]/25 text-[#FCA5A5]'
                                  }`}
                                >
                                  {p.injury.playable ? '带伤' : `伤停${p.injury.gamesRemaining}场`}
                                </span>
                              )}
                            </div>
                            <div className="text-[10px] text-[var(--text-muted)] flex items-center gap-2">
                              <span>{p.archetype}</span>
                              <span className="text-[var(--accent-gold-hover)]">
                                {(() => {
                                  const legCnt = p.traits.filter((t) => t.tier === 'legend').length;
                                  const hofCnt = p.traits.filter((t) => t.tier === 'hof').length;
                                  if (legCnt > 0) return `🔥${legCnt}传奇·${p.traits.length}徽章`;
                                  if (hofCnt > 0) return `✦${hofCnt}HOF·${p.traits.length}徽章`;
                                  return `${p.traits.length}徽章`;
                                })()}
                              </span>
                              <span className={100 - p.fatigue < 55 ? 'text-[#F06060]' : 'text-[#3FD085]'}>
                                体能{100 - p.fatigue}%
                              </span>
                            </div>
                          </div>
                        </div>
                      </td>
                      <td className="py-2.5 px-2 font-mono-code text-[var(--text-secondary)]">
                        {p.position}
                      </td>
                      <td className="py-2.5 px-2 text-right tabular-nums text-[var(--text-secondary)]">
                        {p.age}
                      </td>
                      <td className="py-2.5 px-2 text-right font-display text-base font-bold text-[var(--accent-gold)] tabular-nums">
                        {p.ovr}
                      </td>
                      <td className="py-2.5 px-2 text-right font-display text-sm text-[var(--text-primary)] tabular-nums">
                        {p.pot}
                      </td>
                      <td className="py-2.5 px-2 text-right tabular-nums text-[var(--text-secondary)]">
                        {p.stats.ppg} / {p.stats.rpg} / {p.stats.apg}
                      </td>
                      <td className="py-2.5 px-2 text-right font-mono-code tabular-nums text-[var(--text-primary)]">
                        {formatMoney(p.contract.currentSalary)}
                        <span className="text-[10px] text-[var(--text-muted)] ml-1">
                          ({p.contract.yearsRemaining}年)
                        </span>
                      </td>
                      <td className="py-2.5 px-2" onClick={(e) => e.stopPropagation()}>
                        <div className="flex flex-wrap items-center gap-1">
                          {p.contract.birdRights !== 'none' && (
                            <span className="text-[11px] text-[var(--text-secondary)]">
                              <Term id={birdId}>{birdText}</Term>
                            </span>
                          )}
                          {p.contract.noTradeClause && (
                            <span className="text-[10px] px-1 rounded bg-[#EB5E5E]/20 text-[#FCA5A5]">
                              <Term id="no-trade-clause">NTC</Term>
                            </span>
                          )}
                          {p.contract.tradeKickerPct ? (
                            <span className="text-[10px] px-1 rounded bg-[var(--accent-gold-soft)] text-[var(--accent-gold-hover)]">
                              <Term id="trade-kicker">+{p.contract.tradeKickerPct}%</Term>
                            </span>
                          ) : null}
                          {p.contract.isRFA && (
                            <span className="text-[10px] px-1 rounded bg-[#5896F7]/15 text-[#8AB4FA]">
                              <Term id="restricted-free-agent">RFA</Term>
                            </span>
                          )}
                        </div>
                      </td>
                      <td className="py-2.5 px-2 text-right tabular-nums text-[var(--status-success)]">
                        {p.morale}
                      </td>
                      <td className="py-2.5 px-3 text-right font-display text-base font-bold text-[var(--text-primary)] tabular-nums">
                        {tv}
                      </td>
                      {isViewingUserTeam && (
                      <td
                        className="py-2.5 px-2.5 text-right whitespace-nowrap"
                        onClick={(e) => e.stopPropagation()}
                      >
                        <div className="inline-flex items-center gap-1">
                          {p.contract.yearsRemaining <= 3 && (() => {
                            const addYears = Math.min(3, Math.max(1, 5 - p.contract.yearsRemaining));
                            return (
                              <button
                                type="button"
                                disabled={
                                  Boolean(p.contract.signedRecently) ||
                                  league.phase === 'PLAY_IN' ||
                                  league.phase === 'PLAYOFFS' ||
                                  league.phase === 'MORATORIUM' ||
                                  league.phase === 'SEASON_REVIEW'
                                }
                                title={
                                  p.contract.signedRecently
                                    ? '该球员正处于新签约/续约冷冻期内，暂不可重复续约'
                                    : `按年代市场公允价提前续约 ${addYears} 年（${formatMoney(
                                        getSuggestedExtensionSalary(p, league.capRules)
                                      )}/年）`
                                }
                                onClick={() =>
                                  extendPlayer(
                                    p.id,
                                    addYears,
                                    getSuggestedExtensionSalary(p, league.capRules)
                                  )
                                }
                                className="px-1.5 py-0.5 rounded bg-[var(--accent-gold-soft)] border border-[var(--border-gold)]/60 text-[10px] text-[var(--accent-gold-hover)] hover:bg-[var(--accent-gold)]/25 disabled:opacity-40 disabled:cursor-not-allowed inline-flex items-center gap-0.5 cursor-pointer"
                              >
                                <FileSignature className="w-2.5 h-2.5" />{' '}
                                {p.contract.signedRecently ? '冷冻期' : `续约+${addYears}年`}
                              </button>
                            );
                          })()}
                          {(() => {
                            const waiveDisabled =
                              roster.length <= 8 ||
                              league.phase === 'PLAY_IN' ||
                              league.phase === 'PLAYOFFS' ||
                              league.phase === 'MORATORIUM' ||
                              league.phase === 'SEASON_REVIEW';
                            const isConfirmingWaive = confirmWaiveId === p.id;
                            const isOffseasonWaive =
                              league.phase === 'NBA_DRAFT' ||
                              league.phase === 'FREE_AGENCY' ||
                              league.phase === 'DRAFT_LOTTERY' ||
                              league.phase === 'OPTIONS_AND_QO';
                            const unplayedAnnual =
                              isOffseasonWaive &&
                              !p.contract.signedRecently &&
                              p.contract.yearsRemaining > 1
                                ? p.contract.annualSalaries.slice(1)
                                : p.contract.annualSalaries;
                            const effectiveRemYears = Math.max(1, unplayedAnnual.length);
                            const totalGuarantee = unplayedAnnual.reduce((s, v) => s + v, 0);
                            const stretchYears =
                              effectiveRemYears <= 1
                                ? 1
                                : Math.min(5, Math.max(3, effectiveRemYears * 2 - 1));
                            const annualDead = Math.round(totalGuarantee / stretchYears);

                            return (
                              <button
                                type="button"
                                disabled={waiveDisabled}
                                title={
                                  roster.length <= 8
                                    ? '球队已达 8 人联盟最低名单下限，不可继续裁员'
                                    : isConfirmingWaive
                                      ? `总剩余保障 ${formatMoney(totalGuarantee)}，将按延伸条款分 ${stretchYears} 季每年计入 ${formatMoney(annualDead)} 死钱（再次点击执行，3 秒后自动取消）`
                                      : `裁员延伸条款（剩余保障 ${formatMoney(totalGuarantee)}，约 ${formatMoney(annualDead)}/年 × ${stretchYears} 季死钱）`
                                }
                                onClick={() => {
                                  if (!isConfirmingWaive) {
                                    setConfirmWaiveId(p.id);
                                    return;
                                  }
                                  setConfirmWaiveId(null);
                                  waivePlayer(p.id);
                                }}
                                className={`px-1.5 py-0.5 rounded border text-[10px] disabled:opacity-40 disabled:cursor-not-allowed inline-flex items-center gap-0.5 cursor-pointer transition-colors ${
                                  isConfirmingWaive
                                    ? 'bg-[#EB5E5E] border-[#FCA5A5] text-white font-semibold'
                                    : 'bg-[#EB5E5E]/12 border-[#EB5E5E]/35 text-[#FCA5A5] hover:bg-[#EB5E5E]/25'
                                }`}
                              >
                                <Trash2 className="w-2.5 h-2.5" />
                                {isConfirmingWaive
                                  ? `确认裁员? 死钱${formatMoney(annualDead)}×${stretchYears}年`
                                  : '裁员'}
                              </button>
                            );
                          })()}
                        </div>
                      </td>
                      )}
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </section>
          )}
        </div>
      )}

      {/* ==================== TAB 4: 本档名人堂（退役球衣）& 联盟纪录簿 ==================== */}
      {tab === 'hof-records' && (
        <div className="space-y-4">
          <section className="gm-panel p-4 space-y-3">
            <h2 className="font-display text-lg font-bold text-[var(--accent-gold-hover)]">
              本档王朝历史纪录簿（实时随每场比赛刷新）
            </h2>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 text-xs">
              {[
                { label: '单场最高得分纪录', val: `${league.records.singleGamePts.value} 分`, who: `${league.records.singleGamePts.playerName} (${league.teams[league.records.singleGamePts.teamId]?.name ?? ''})`, date: league.records.singleGamePts.date },
                { label: '单场最高篮板纪录', val: `${league.records.singleGameReb.value} 板`, who: `${league.records.singleGameReb.playerName} (${league.teams[league.records.singleGameReb.teamId]?.name ?? ''})`, date: league.records.singleGameReb.date },
                { label: '单场最高助攻纪录', val: `${league.records.singleGameAst.value} 助`, who: `${league.records.singleGameAst.playerName} (${league.teams[league.records.singleGameAst.teamId]?.name ?? ''})`, date: league.records.singleGameAst.date },
                { label: '单季场均得分王纪录', val: `${league.records.seasonPpg.value} 分`, who: `${league.records.seasonPpg.playerName} (${league.teams[league.records.seasonPpg.teamId]?.name ?? ''})`, date: league.records.seasonPpg.seasonLabel },
              ].map((rec) => (
                <div
                  key={rec.label}
                  className="rounded-xl bg-black/45 border border-[var(--border-gold)]/40 p-3.5 space-y-1"
                >
                  <div className="text-[10px] text-[var(--text-muted)]">{rec.label}</div>
                  <div className="font-display text-3xl font-extrabold text-[var(--accent-gold)] tabular-nums">
                    {rec.val}
                  </div>
                  <div className="font-semibold text-[var(--text-primary)]">{rec.who}</div>
                  <div className="text-[10px] font-mono-code text-[var(--text-muted)]">{rec.date}</div>
                </div>
              ))}
            </div>
          </section>

          <section className="gm-panel p-4 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="font-display text-lg font-bold text-[var(--text-primary)]">
                本档退役名人堂与高挂球衣殿堂（Hall of Fame）
              </h2>
              <span className="text-[11px] text-[var(--text-muted)]">
                本队已退役球衣：{(userTeam.retiredJerseys ?? []).length} 件（实时悬吊于主场 3D 球馆穹顶）
              </span>
            </div>
            {(userTeam.retiredJerseys ?? []).length > 0 && (
              <div className="flex flex-wrap gap-2 pb-1">
                {(userTeam.retiredJerseys ?? []).map((rj) => (
                  <span
                    key={`${rj.jersey}-${rj.playerName}`}
                    className="px-2.5 py-1 rounded-lg bg-[var(--accent-gold-soft)]/50 border border-[var(--border-gold)] text-xs font-semibold text-[var(--accent-gold-hover)]"
                  >
                    🏛️ #{rj.jersey} {rj.playerName}（{rj.year}）
                  </span>
                ))}
              </div>
            )}
            {league.hallOfFame.length === 0 ? (
              <div className="rounded-xl bg-black/40 border border-white/10 p-6 text-center text-xs text-[var(--text-muted)]">
                本档暂未有老将退役入选名人堂。随着跨赛季推进，37–40 岁功勋球星退役后将自动入选此殿堂并高挂退役球衣，也可前往「赛程 → 联盟年鉴」提前为功勋核心举办球衣退役仪式！
              </div>
            ) : (
              <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3 text-xs">
                {league.hallOfFame.map((h) => {
                  const isOwnTeam = h.primaryTeamId === userTeam.id;
                  const alreadyRetired = (userTeam.retiredJerseys ?? []).some(
                    (r) => r.jersey === h.jerseyRetired
                  );
                  return (
                    <div
                      key={h.id}
                      className="rounded-xl bg-[var(--accent-gold-soft)]/30 border border-[var(--border-gold)] p-3.5 space-y-1.5"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-semibold text-sm text-[var(--text-primary)]">
                          {h.name} · #{h.jerseyRetired} 球衣退役
                        </span>
                        <span className="font-display text-lg font-bold text-[var(--accent-gold)]">
                          巅峰 {h.peakOvr}
                        </span>
                      </div>
                      <div className="text-[11px] text-[var(--text-secondary)]">
                        {h.retiredYear} 年退役 · {league.teams[h.primaryTeamId]?.name ?? h.primaryTeamId} ·{' '}
                        {h.rings} 冠 · {h.allStars} 全明星 · {h.allNba} 最佳阵
                      </div>
                      <div className="flex items-center justify-between gap-2">
                        <div className="font-mono-code text-[11px] text-[var(--accent-gold-hover)]">
                          生涯场均：{h.careerPpg}分 / {h.careerRpg}板 / {h.careerApg}助（{h.seasonsPlayed}季）
                        </div>
                        {isOwnTeam && !alreadyRetired && (
                          <button
                            type="button"
                            onClick={() =>
                              retirePlayerJersey(h.jerseyRetired, h.name, h.englishName)
                            }
                            className="px-2 py-0.5 rounded bg-[var(--accent-gold)] text-[#090C12] text-[10px] font-bold cursor-pointer shrink-0"
                          >
                            挂上球馆穹顶
                          </button>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </section>
        </div>
      )}

      {/* ==================== TAB 2: NBA 历史百大传奇详档 ==================== */}
      {tab === 'legends' && (
        <div className="space-y-3">
          <section className="gm-panel p-3.5 space-y-2.5">
            <div className="flex flex-wrap items-center gap-2.5">
              <div className="relative flex-1 min-w-[220px]">
                <Search className="w-4 h-4 text-[var(--text-muted)] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  type="text"
                  value={legendSearch}
                  onChange={(e) => setLegendSearch(e.target.value)}
                  placeholder="搜索传奇球星姓名、英文名、荣誉或队标（如 乔丹 / Jordan / LAL / 11 冠）..."
                  className="w-full h-9 pl-9 pr-3 rounded-lg bg-black/45 border border-white/15 text-xs text-[var(--text-primary)] placeholder:text-[var(--text-muted)]"
                />
              </div>

              <button
                type="button"
                onClick={() => setOnlyNba75((v) => !v)}
                className={`h-9 px-3 rounded-lg text-xs font-medium border cursor-pointer transition-colors ${
                  onlyNba75
                    ? 'bg-[var(--accent-gold-soft)] border-[var(--border-gold)] text-[var(--accent-gold-hover)]'
                    : 'bg-black/45 border-white/15 text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                }`}
              >
                仅看 NBA 75 大球星 (76人)
              </button>

              <div className="inline-flex items-center p-0.5 rounded-lg bg-black/45 border border-white/10 text-xs">
                {(['all', 'PG', 'SG', 'SF', 'PF', 'C'] as const).map((pos) => (
                  <button
                    key={pos}
                    type="button"
                    onClick={() => setLegendPos(pos)}
                    className={`h-8 px-2 rounded-md cursor-pointer transition-colors ${
                      legendPos === pos
                        ? 'bg-[var(--bg-elevated)] text-[var(--accent-gold-hover)] font-semibold'
                        : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                    }`}
                  >
                    {pos === 'all' ? '全位置' : pos}
                  </button>
                ))}
              </div>
              <div className="inline-flex items-center p-0.5 rounded-lg bg-black/45 border border-white/10 text-xs">
                <button
                  type="button"
                  onClick={() => setLegendViewMode('cards')}
                  className={`inline-flex items-center gap-1 h-8 px-2.5 rounded-md cursor-pointer transition-colors ${
                    legendViewMode === 'cards'
                      ? 'bg-[var(--accent-gold)] text-[#05070B] font-bold'
                      : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                  }`}
                >
                  <LayoutGrid className="w-3.5 h-3.5" />
                  <span>典藏卡墙</span>
                </button>
                <button
                  type="button"
                  onClick={() => setLegendViewMode('list')}
                  className={`inline-flex items-center gap-1 h-8 px-2.5 rounded-md cursor-pointer transition-colors ${
                    legendViewMode === 'list'
                      ? 'bg-[var(--accent-gold)] text-[#05070B] font-bold'
                      : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                  }`}
                >
                  <List className="w-3.5 h-3.5" />
                  <span>名录</span>
                </button>
              </div>
            </div>

            <div className="flex flex-wrap gap-1.5">
              <button
                type="button"
                onClick={() => setLegendEra('all')}
                className={`px-2.5 py-1 rounded text-xs border cursor-pointer transition-colors ${
                  legendEra === 'all'
                    ? 'bg-[var(--accent-gold-soft)] border-[var(--border-gold)] text-[var(--accent-gold-hover)]'
                    : 'bg-black/40 border-white/10 text-[var(--text-secondary)]'
                }`}
              >
                全部年代 ({HISTORICAL_PLAYERS.length})
              </button>
              {ERA_LIST.map((era) => (
                <button
                  key={era}
                  type="button"
                  onClick={() => setLegendEra(era)}
                  className={`px-2.5 py-1 rounded text-xs border cursor-pointer transition-colors ${
                    legendEra === era
                      ? 'bg-[var(--accent-gold-soft)] border-[var(--border-gold)] text-[var(--accent-gold-hover)]'
                      : 'bg-black/40 border-white/10 text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                  }`}
                >
                  {HISTORICAL_ERA_LABELS[era]}
                </button>
              ))}
            </div>
          </section>

          {filteredLegends.length === 0 ? (
            <div className="gm-panel p-8 text-center space-y-2">
              <div className="text-sm font-semibold text-[var(--text-primary)]">
                未找到符合条件的传奇名宿
              </div>
              <p className="text-xs text-[var(--text-muted)] m-0">
                请尝试清空关键词，或切换年代、位置与 NBA 75 大筛选条件。
              </p>
              <button
                type="button"
                onClick={() => {
                  setLegendSearch('');
                  setLegendEra('all');
                  setLegendPos('all');
                  setOnlyNba75(false);
                }}
                className="mt-1 px-3 py-1.5 rounded-lg bg-white/[0.06] hover:bg-white/[0.11] border border-white/15 text-xs text-[var(--accent-gold-hover)] cursor-pointer"
              >
                重置全部筛选
              </button>
            </div>
          ) : legendViewMode === 'cards' ? (
            <>
              <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5 gap-3.5">
                {legendCardEntries.map(({ legend: lg, cardData: lgCard }) => (
                  <div key={lg.id} className="flex flex-col gap-1.5">
                    <PlayerCard2K
                      data={lgCard}
                      variant="grid"
                      onClick={() => openLegend(lg.id)}
                    />
                    <div className="flex items-center justify-between gap-1 px-0.5 text-[10px]">
                      <button
                        type="button"
                        onClick={() => setInspectedCard(lgCard)}
                        className="text-[var(--accent-gold-hover)] hover:underline cursor-pointer"
                      >
                        ✦ 3D赏析/导出
                      </button>
                      <button
                        type="button"
                        onClick={() => openLegend(lg.id)}
                        className="text-[var(--text-secondary)] hover:text-[var(--text-primary)] cursor-pointer"
                      >
                        名宿详档 →
                      </button>
                    </div>
                  </div>
                ))}
              </div>
              {filteredLegends.length > legendPageSize && (
                <div className="text-center pt-2">
                  <button
                    type="button"
                    onClick={() => setLegendPageSize((s) => s + 24)}
                    className="px-4 py-2 rounded-lg bg-white/[0.06] hover:bg-white/[0.11] border border-white/15 text-xs text-[var(--text-primary)] cursor-pointer"
                  >
                    加载更多传奇卡（剩余 {filteredLegends.length - legendPageSize} 张）
                  </button>
                </div>
              )}
            </>
          ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3">
            {filteredLegends.map((lg) => (
              <button
                key={lg.id}
                type="button"
                onClick={() => openLegend(lg.id)}
                className="gm-panel p-3.5 text-left hover:border-[var(--border-gold)] hover:bg-white/[0.06] transition-all cursor-pointer flex flex-col justify-between gap-2"
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="flex items-center gap-2.5 min-w-0">
                    <PlayerAvatar
                      name={lg.name}
                      englishName={lg.englishName}
                      position={lg.position}
                      ovr={lg.peakOvr}
                      accentColor="#D4AF37"
                      size="sm"
                    />
                    <div className="min-w-0">
                      <div className="flex items-center gap-1.5">
                        <span className="font-semibold text-sm text-[var(--text-primary)] truncate">
                          {lg.name}
                        </span>
                        {lg.isNBA75 && (
                          <span className="text-[10px] px-1.5 py-0.5 rounded bg-[var(--accent-gold-soft)] text-[var(--accent-gold-hover)] border border-[var(--border-gold)] shrink-0">
                            75大
                          </span>
                        )}
                      </div>
                      <div className="text-[11px] text-[var(--text-muted)] truncate">
                        {lg.englishName} · {lg.position} · {lg.activeYears}
                      </div>
                    </div>
                  </div>
                  <div className="text-right shrink-0">
                    <div className="font-display text-xl font-bold text-[var(--accent-gold)] leading-none tabular-nums">
                      {lg.peakOvr}
                    </div>
                    <div className="text-[9px] text-[var(--text-muted)]">PEAK</div>
                  </div>
                </div>

                <div className="text-[11px] text-[var(--text-secondary)] line-clamp-1">
                  {lg.accoladesSummary}
                </div>

                <div className="flex items-center justify-between pt-1.5 border-t border-white/8 text-[11px] tabular-nums text-[var(--text-secondary)]">
                  <span>
                    {lg.careerPpg}分 · {lg.careerRpg}板 · {lg.careerApg}助
                  </span>
                  <span className="text-[var(--accent-gold-hover)] font-medium">
                    {lg.championships} 冠 · {lg.mvps} MVP
                  </span>
                </div>
              </button>
            ))}
          </div>
          )}
        </div>
      )}

      {/* ==================== TAB 3: nba_api 官方全历史 5,198 人名录 ==================== */}
      {tab === 'official-index' && (
        <div className="space-y-3">
          <section className="gm-panel p-3.5 flex flex-wrap items-center gap-2.5">
            <div className="relative flex-1 min-w-[240px]">
              <Search className="w-4 h-4 text-[var(--text-muted)] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="text"
                value={indexQuery}
                onChange={(e) => {
                  setIndexQuery(e.target.value);
                  setIndexPageSize(60);
                }}
                placeholder="检索 1946 至今 5,198 名 NBA 官方注册球员（英文名或官方 NBA Person ID）..."
                className="w-full h-9 pl-9 pr-3 rounded-lg bg-black/45 border border-white/15 text-xs text-[var(--text-primary)] placeholder:text-[var(--text-muted)]"
              />
            </div>

            <div className="inline-flex items-center p-0.5 rounded-lg bg-black/45 border border-white/10 text-xs">
              {(
                [
                  { id: 'all', label: `全部 (${officialNbaIndex.length || 5198})` },
                  { id: 'active', label: '现役注册' },
                  { id: 'retired', label: '历史退役' },
                ] as const
              ).map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => setIndexStatus(opt.id)}
                  className={`h-8 px-2.5 rounded-md cursor-pointer transition-colors ${
                    indexStatus === opt.id
                      ? 'bg-[var(--bg-elevated)] text-[var(--accent-gold-hover)] font-semibold'
                      : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>
          </section>

          <div className="text-xs text-[var(--text-muted)] px-1 flex items-center justify-between">
            <span>
              {indexLoading
                ? '正在按需加载 5,198 名官方全历史 NBA 球员索引...'
                : `匹配 ${filteredOfficialIndex.length.toLocaleString()} 名 NBA 官方球员（带金色标记条目可直接点击展开六维雷达详档）`}
            </span>
            <span className="font-mono-code text-[11px]">SOURCE: nba_api static db (lazy)</span>
          </div>

          {!indexLoading && filteredOfficialIndex.length === 0 ? (
            <div className="gm-panel p-8 text-center space-y-2">
              <div className="text-sm font-semibold text-[var(--text-primary)]">
                未匹配到官方历史球员
              </div>
              <p className="text-xs text-[var(--text-muted)] m-0">
                请检查英文拼写或 NBA Person ID，或切换现役 / 历史状态筛选。
              </p>
            </div>
          ) : (
          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-2">
            {filteredOfficialIndex.slice(0, indexPageSize).map((item) => {
              const key = item.fullName.toLowerCase();
              const activePlayerId = detailLookup.activeByEng.get(key);
              const legendId = detailLookup.legendByEng.get(key);
              const hasRichCard = Boolean(activePlayerId || legendId);

              return (
                <button
                  key={item.id}
                  type="button"
                  disabled={!hasRichCard}
                  onClick={() => {
                    if (activePlayerId) openPlayer(activePlayerId);
                    else if (legendId) openLegend(legendId);
                  }}
                  className={`rounded-xl px-3 py-2 text-left border transition-all text-xs flex items-center justify-between gap-2 ${
                    hasRichCard
                      ? 'bg-[#121622]/85 border-[var(--border-gold)]/45 hover:border-[var(--accent-gold)] cursor-pointer'
                      : 'bg-black/35 border-white/8 cursor-default'
                  }`}
                >
                  <div className="min-w-0">
                    <div className="font-medium text-[var(--text-primary)] truncate">
                      {item.fullName}
                    </div>
                    <div className="text-[10px] font-mono-code text-[var(--text-muted)]">
                      ID #{item.id}
                    </div>
                  </div>
                  <div className="flex flex-col items-end gap-0.5 shrink-0">
                    <span
                      className={`text-[10px] px-1.5 py-0.5 rounded ${
                        item.isActive
                          ? 'bg-[#3FD085]/15 text-[#6EE7A8]'
                          : 'bg-white/6 text-[var(--text-muted)]'
                      }`}
                    >
                      {item.isActive ? '现役' : '历史'}
                    </span>
                    {hasRichCard && (
                      <span className="text-[9px] text-[var(--accent-gold-hover)]">详档 →</span>
                    )}
                  </div>
                </button>
              );
            })}
          </div>
          )}

          {filteredOfficialIndex.length > indexPageSize && (
            <div className="text-center pt-2">
              <button
                type="button"
                onClick={() => setIndexPageSize((s) => s + 80)}
                className="px-4 py-2 rounded-lg bg-white/[0.06] hover:bg-white/[0.11] border border-white/15 text-xs text-[var(--text-primary)] cursor-pointer"
              >
                加载更多（剩余 {(filteredOfficialIndex.length - indexPageSize).toLocaleString()} 名）
              </button>
            </div>
          )}
        </div>
      )}

      <PlayerCardInspectorModal
        data={inspectedCard}
        onClose={() => setInspectedCard(null)}
      />
    </div>
  );
};

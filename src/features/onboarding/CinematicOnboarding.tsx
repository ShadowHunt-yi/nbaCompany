import React, { useEffect, useMemo, useState } from 'react';
import {
  ArrowLeft,
  ArrowRight,
  BookOpen,
  CalendarClock,
  Check,
  Dices,
  FileSignature,
  FolderOpen,
  HardDrive,
  Radio,
  Scale,
  Shuffle,
  Sparkles,
  Trophy,
  Upload,
  UserCheck,
  Zap,
} from 'lucide-react';
import {
  formatMoney,
  getCapTier,
  getCapTierLabel,
  getTeamPayroll,
  type GameMode,
  type TeamDirection,
} from '@/domain';
import { createInitialLeagueState } from '@/data/initialLeague';
import {
  buildHistoricalCapRules,
  createEraLeagueState,
  createRandomNbaUniverse,
  ERA_PRESETS,
  resolveRandomEraStartYear,
} from '@/engine/eraGenerator';
import { getEraRulesProfile } from '@/engine/eraRules';
import { ensureStarEraTimelineLoaded } from '@/data/eraComparison';
import {
  ensureEraSnapshotLoaded,
  ensureHistoricalDraftClassesLoaded,
} from '@/data/eraSnapshotLoader';
import { createLegendsFantasyLeague } from '@/engine/legendsFantasy';
import { useGameStore, type NewDynastyConfig } from '@/store/useGameStore';
import { injectTeamTheme } from '@/design/themeInjector';
import { Button } from '@/components/primitives/Button';
import { CustomSlider } from '@/components/primitives/CustomSlider';
import { TeamLogo } from '@/components/visuals/TeamLogo';
import { PlayerAvatar } from '@/components/visuals/PlayerAvatar';
import { Term } from '@/components/glossary/Term';
import { listSaveSlots, type SaveSlotMeta } from '@/storage/saveRepository';
import type { SceneStage } from '@/components/three/ArenaWebGPUBackdrop';

export type OnboardingStage = Exclude<SceneStage, 'hud-ambient'>;

interface CinematicOnboardingProps {
  stage: OnboardingStage;
  onStageChange: (stage: OnboardingStage) => void;
  onPreviewAccentChange: (hex: string) => void;
}

const FEATURED_TEAM_IDS = [
  'LAL', 'BOS', 'PHI', 'MIA', 'OKC', 'DEN',
  'GSW', 'DAL', 'SAS', 'NYK', 'MIL', 'CLE',
];

const DIRECTION_BADGE: Record<TeamDirection, { label: string; color: string }> = {
  contender: { label: '争冠窗口期 · 难度高', color: 'text-[var(--accent-gold-hover)] border-[var(--border-gold)] bg-[var(--accent-gold-soft)]/50' },
  playoff: { label: '季后赛劲旅 · 均衡', color: 'text-[#93C5FD] border-[#5C9CFF]/45 bg-[#5C9CFF]/15' },
  retool: { label: '阵容重塑 · 弹性大', color: 'text-[#6EE7A8] border-[#3FD085]/45 bg-[#3FD085]/15' },
  rebuild: { label: '选秀重建 · 长线养成', color: 'text-[#DDD6FE] border-[#8B5CF6]/45 bg-[#8B5CF6]/15' },
};

const NEUTRAL_GOLD_THEME = {
  primary: '#D4AF37',
  secondary: '#F5E1A4',
  softTint: 'rgba(212, 175, 55, 0.16)',
};

export const CinematicOnboarding: React.FC<CinematicOnboardingProps> = ({
  stage,
  onStageChange,
  onPreviewAccentChange,
}) => {
  const currentMode = useGameStore((s) => s.mode);
  const loadSaveSlot = useGameStore((s) => s.loadSaveSlot);
  const startNewDynasty = useGameStore((s) => s.startNewDynasty);
  const saveModalOpen = useGameStore((s) => s.saveModalOpen);
  const setSaveModalOpen = useGameStore((s) => s.setSaveModalOpen);

  // 本地存档探测状态（决定主菜单呈现「首次冷启动新建引导」或「回归续档」）
  const [saves, setSaves] = useState<SaveSlotMeta[]>([]);
  const [checkingSaves, setCheckingSaves] = useState(true);

  // 纯本地向导草稿状态（在最终签署合同建档前，绝不污染任何现有存档或全局 Store！）
  const [universe, setUniverse] = useState<NewDynastyConfig['universe']>('modern');
  const [eraYear, setEraYear] = useState<number>(1991);
  const [debouncedEraYear, setDebouncedEraYear] = useState<number>(1991);
  const [randomSeed, setRandomSeed] = useState<number>(() => Math.floor(10000 + Math.random() * 89000));
  const [selectedTeamId, setSelectedTeamId] = useState<string>('BOS');
  const [selectedMode, setSelectedMode] = useState<GameMode>(currentMode);
  const [confFilter, setConfFilter] = useState<'featured' | 'West' | 'East'>('featured');
  const [gmName, setGmName] = useState<string>('首席总经理');
  const [saveName, setSaveName] = useState<string>('');
  const [saveNameTouched, setSaveNameTouched] = useState(false);
  const [creating, setCreating] = useState(false);
  const [loadingSave, setLoadingSave] = useState(false);
  const [loadSaveError, setLoadSaveError] = useState<string | null>(null);
  const [timelineReadyTick, setTimelineReadyTick] = useState(0);

  // 防抖历史时代滑块更新（150ms），避免拖动过程中每帧触发快照预加载与时代规则重算
  useEffect(() => {
    if (debouncedEraYear === eraYear) return;
    const timer = window.setTimeout(() => setDebouncedEraYear(eraYear), 150);
    return () => window.clearTimeout(timer);
  }, [eraYear, debouncedEraYear]);

  // 当用户浏览历史时代或随机年份盲盒模式时，按需精准预加载目标单年数据包 + 172 球星时间轴 + 45 届历史选秀池！
  useEffect(() => {
    if (universe !== 'era' && universe !== 'random-year') return;
    let active = true;
    const targetYear =
      universe === 'random-year' ? resolveRandomEraStartYear(randomSeed) : debouncedEraYear;
    void Promise.all([
      ensureEraSnapshotLoaded(targetYear),
      ensureStarEraTimelineLoaded(),
      ensureHistoricalDraftClassesLoaded(),
    ]).then(() => {
      if (active) setTimelineReadyTick((v) => v + 1);
    });
    return () => {
      active = false;
    };
  }, [universe, debouncedEraYear, randomSeed]);

  // 冷启动及每次关闭存档管理弹窗时，实时同步 IndexedDB 本地存档列表（删除存档后不再显示失效的「继续上次王朝」）
  useEffect(() => {
    if (saveModalOpen) return;
    let active = true;
    listSaveSlots()
      .then((list) => {
        if (active) {
          setSaves(list);
          setCheckingSaves(false);
        }
      })
      .catch(() => {
        if (active) setCheckingSaves(false);
      });
    return () => {
      active = false;
    };
  }, [saveModalOpen]);

  // 主菜单与选宇宙阶段保持中性冠军金 3D 球馆灯光；进入选队阶段后随所选球队实时切换聚光灯色
  useEffect(() => {
    if (stage === 'curtain' || stage === 'select-universe') {
      injectTeamTheme(NEUTRAL_GOLD_THEME);
      onPreviewAccentChange('#D4AF37');
    }
  }, [stage, onPreviewAccentChange]);

  // 仅在进入 Step 2/3 时按宇宙设定缓存预览联盟（普通模式切换 30 队毫秒零重建；传奇幻想蛇形选秀随用户选定球队实时生成精准状元顺位阵容！）
  const needsPreview = stage === 'select-team' || stage === 'briefing';
  const fantasyPreviewTeam = universe === 'fantasy-legends' ? selectedTeamId : 'BOS';
  const previewLeague = useMemo(() => {
    if (!needsPreview) {
      return null;
    }
    if (universe === 'era') {
      return createEraLeagueState(eraYear, 'BOS');
    }
    if (universe === 'random-year') {
      return createRandomNbaUniverse('BOS', 'random-year', randomSeed);
    }
    if (universe === 'parallel-chaos') {
      return createRandomNbaUniverse('BOS', 'parallel-chaos', randomSeed);
    }
    if (universe === 'fantasy-legends') {
      return createLegendsFantasyLeague(fantasyPreviewTeam);
    }
    return createInitialLeagueState('BOS');
  }, [needsPreview, universe, eraYear, randomSeed, fantasyPreviewTeam, timelineReadyTick]);

  const selectedTeam = previewLeague?.teams[selectedTeamId] ?? previewLeague?.teams.BOS ?? null;

  // 进入选队或切换球队时实时同步 3D 球馆主题光效
  useEffect(() => {
    if ((stage === 'select-team' || stage === 'briefing') && selectedTeam) {
      injectTeamTheme(selectedTeam.colors);
      onPreviewAccentChange(selectedTeam.colors.primary);
    }
  }, [stage, selectedTeam, onPreviewAccentChange]);

  // 自动填充直观的默认存档名（用户手动修改后不再覆盖）
  useEffect(() => {
    if (!saveNameTouched && selectedTeam && previewLeague) {
      setSaveName(`${selectedTeam.city}${selectedTeam.name} · ${previewLeague.capRules.seasonLabel} 王朝`);
    }
  }, [selectedTeam, previewLeague, saveNameTouched]);

  const filteredTeams = useMemo(() => {
    if (!previewLeague) return [];
    if (confFilter === 'featured') {
      return FEATURED_TEAM_IDS.map((id) => previewLeague.teams[id]).filter(Boolean);
    }
    return Object.values(previewLeague.teams).filter((t) => t.conference === confFilter);
  }, [confFilter, previewLeague]);

  const selectedRoster = useMemo(() => {
    if (!previewLeague || !selectedTeam) return [];
    return Object.values(previewLeague.players)
      .filter((p) => p.teamId === selectedTeam.id)
      .sort((a, b) => b.ovr - a.ovr);
  }, [previewLeague, selectedTeam]);

  const selectedPayroll = useMemo(
    () => (previewLeague && selectedTeam ? getTeamPayroll(selectedTeam.id, previewLeague) : 0),
    [previewLeague, selectedTeam]
  );
  const selectedCapTier = previewLeague
    ? getCapTierLabel(getCapTier(selectedPayroll, previewLeague.capRules))
    : null;

  const latestSave = saves[0] ?? null;
  const stageOrder: OnboardingStage[] = ['curtain', 'select-universe', 'select-team', 'briefing'];
  const currentStageIdx = stageOrder.indexOf(stage);

  const previewEraCap = useMemo(() => buildHistoricalCapRules(debouncedEraYear), [debouncedEraYear]);
  const previewEraRules = useMemo(() => getEraRulesProfile(debouncedEraYear + 1), [debouncedEraYear]);
  const activeEraPreset = useMemo(
    () => ERA_PRESETS.find((e) => e.startYear === debouncedEraYear) ?? null,
    [debouncedEraYear]
  );

  const universeSummaryLabel = useMemo(() => {
    if (universe === 'modern') return '2026–27 现代真实联盟';
    if (universe === 'era') {
      const preset = ERA_PRESETS.find((e) => e.startYear === eraYear);
      return preset ? `${preset.seasonLabel} ${preset.title}` : `${eraYear}–${String(eraYear + 1).slice(-2)} 历史时空穿越`;
    }
    if (universe === 'random-year') return `随机历史年份盲盒（种子 #${randomSeed}）`;
    if (universe === 'parallel-chaos') return `平行宇宙大洗牌（种子 #${randomSeed}）`;
    return '106 名宿传奇混战梦幻选秀';
  }, [universe, eraYear, randomSeed]);

  const handleResumeLatestSave = async () => {
    if (!latestSave || loadingSave) return;
    setLoadingSave(true);
    setLoadSaveError(null);
    try {
      const ok = await loadSaveSlot(latestSave.slotId);
      if (!ok) {
        setLoadSaveError('读取上次王朝存档失败：档位数据可能已损坏，请从存档库选择其他档位或开启新王朝。');
      }
    } catch {
      setLoadSaveError('读取本地 IndexedDB 存档出错，请稍后重试或从存档库导入备份。');
    } finally {
      setLoadingSave(false);
    }
  };

  const handleConfirmNewDynasty = async () => {
    if (creating) return;
    setCreating(true);
    try {
      await startNewDynasty({
        universe,
        startYear: universe === 'era' ? eraYear : undefined,
        seed: universe === 'random-year' || universe === 'parallel-chaos' ? randomSeed : undefined,
        teamId: selectedTeamId,
        mode: selectedMode,
        gmName,
        saveName,
      });
      onStageChange('curtain');
    } finally {
      setCreating(false);
    }
  };

  return (
    <div className="relative z-10 h-screen w-screen overflow-hidden flex flex-col justify-between">
      {/* 顶部极简奢华导航眉（AAA 建档进度条：仅允许回退已走过的步骤，杜绝跳步漏选） */}
      <header className="px-6 lg:px-12 pt-5 pb-3 flex items-center justify-between gap-4 shrink-0">
        <div className="flex items-center gap-3">
          <div className="w-8 h-8 rounded-full border border-[var(--border-gold)] bg-[var(--accent-gold-soft)] flex items-center justify-center">
            <span className="font-display text-sm font-extrabold text-[var(--accent-gold)]">27</span>
          </div>
          <div className="leading-none">
            <div className="font-display text-base font-bold tracking-[0.22em] text-[var(--text-primary)]">
              DYNASTY · 2027
            </div>
            <div className="text-[10px] font-mono-code tracking-[0.18em] text-[var(--text-muted)] mt-1">
              NBA GENERAL MANAGER SIMULATION
            </div>
          </div>
        </div>

        {/* 4 步 AAA 向导进度指示器 */}
        <div className="hidden md:flex items-center gap-5 text-[11px] font-mono-code tracking-wider">
          {(
            [
              { id: 'curtain', num: '00', label: '主菜单' },
              { id: 'select-universe', num: '01', label: '选择宇宙' },
              { id: 'select-team', num: '02', label: '执掌豪门' },
              { id: 'briefing', num: '03', label: '签约建档' },
            ] as const
          ).map((step, idx) => {
            const active = stage === step.id;
            const reachable = idx <= currentStageIdx;
            return (
              <button
                key={step.id}
                type="button"
                disabled={!reachable}
                onClick={() => reachable && onStageChange(step.id)}
                className={`flex items-center gap-2 transition-colors ${
                  active
                    ? 'text-[var(--accent-gold-hover)] cursor-default'
                    : reachable
                      ? 'text-[var(--text-secondary)] hover:text-[var(--text-primary)] cursor-pointer'
                      : 'text-white/25 cursor-not-allowed'
                }`}
              >
                <span>{step.num}</span>
                <span
                  className={`h-[1px] transition-all ${
                    active
                      ? 'w-6 bg-[var(--accent-gold)]'
                      : reachable
                        ? 'w-3 bg-white/35'
                        : 'w-2.5 bg-white/10'
                  }`}
                />
                <span>{step.label}</span>
              </button>
            );
          })}
        </div>

        <button
          type="button"
          onClick={() => setSaveModalOpen(true)}
          className="h-8 px-3 rounded-lg bg-[var(--accent-gold-soft)]/50 hover:bg-[var(--accent-gold-soft)] border border-[var(--border-gold)]/55 text-xs font-medium text-[var(--accent-gold-hover)] inline-flex items-center gap-1.5 transition-colors cursor-pointer"
        >
          {saves.length > 0 ? (
            <>
              <FolderOpen className="w-3.5 h-3.5" />
              <span>存档库 ({saves.length})</span>
            </>
          ) : (
            <>
              <Upload className="w-3.5 h-3.5" />
              <span>导入 .JSON 存档</span>
            </>
          )}
        </button>
      </header>

      {/* ==================== STAGE 0: AAA 电影式主菜单 ==================== */}
      {stage === 'curtain' && (
        <div className="flex-1 px-6 lg:px-14 flex flex-col justify-center max-w-4xl animate-fade-up">
          <div className="inline-flex items-center gap-2.5 text-[11px] font-mono-code tracking-[0.22em] uppercase text-[var(--accent-gold)] mb-5">
            <span className="w-8 h-[1px] bg-[var(--accent-gold)]" />
            <span>
              {checkingSaves
                ? '正在检索本地王朝档案...'
                : latestSave
                  ? `WELCOME BACK · 检测到 ${saves.length} 个本地王朝存档`
                  : 'NEW DYNASTY · 首次启动 · 请按引导创建你的专属王朝'}
            </span>
          </div>

          <h1 className="font-editorial text-5xl sm:text-6xl lg:text-7xl font-semibold leading-[1.06] text-[var(--text-primary)] m-0">
            掌舵三十支豪门
            <br />
            <span className="text-[var(--accent-gold)] italic font-medium">
              缔造不朽王朝
            </span>
          </h1>

          <p className="mt-6 text-sm sm:text-base leading-7 text-[var(--text-secondary)] max-w-xl">
            纯客户端次世代 NBA 总经理模拟器。完整内置{' '}
            <strong className="text-[var(--text-primary)]">1980–2027 全时代穿越</strong>、
            <strong className="text-[var(--text-primary)]">2K 虚拟战术播报</strong>、
            <strong className="text-[var(--text-primary)]">真实 CBA 劳资协议</strong> 与{' '}
            <strong className="text-[var(--text-primary)]">两轮 60 顺位选秀大会</strong>。
          </p>

          <div className="mt-9 flex flex-wrap items-center gap-3.5">
            {latestSave ? (
              <>
                <Button
                  variant="gold"
                  size="lg"
                  disabled={loadingSave}
                  onClick={() => void handleResumeLatestSave()}
                  className="h-12 px-7 text-sm tracking-wide rounded-full shadow-[0_0_32px_rgba(212,175,55,0.34)]"
                >
                  <HardDrive className="w-4 h-4" />
                  <span>
                    {loadingSave
                      ? '正在载入王朝档案...'
                      : `继续上次王朝 · ${latestSave.teamLabel} (${latestSave.seasonLabel} · ${latestSave.record})`}
                  </span>
                </Button>

                <Button
                  variant="secondary"
                  size="lg"
                  data-testid="onboarding-start-new"
                  onClick={() => onStageChange('select-universe')}
                  className="h-12 px-6 text-sm rounded-full bg-white/[0.06] backdrop-blur-md border border-[var(--border-gold)]/55"
                >
                  <FileSignature className="w-4 h-4 text-[var(--accent-gold)]" />
                  <span>开启全新王朝</span>
                  <ArrowRight className="w-4 h-4" />
                </Button>

                <Button
                  variant="secondary"
                  size="lg"
                  onClick={() => setSaveModalOpen(true)}
                  className="h-12 px-5 text-sm rounded-full bg-white/[0.04] backdrop-blur-md border border-white/15"
                >
                  <FolderOpen className="w-4 h-4 text-[var(--text-secondary)]" />
                  <span>读取存档 ({saves.length})</span>
                </Button>
              </>
            ) : (
              <>
                <Button
                  variant="gold"
                  size="lg"
                  data-testid="onboarding-start-new"
                  onClick={() => onStageChange('select-universe')}
                  className="h-12 px-8 text-sm tracking-wide rounded-full shadow-[0_0_32px_rgba(212,175,55,0.34)]"
                >
                  <FileSignature className="w-4 h-4" />
                  <span>开启全新王朝</span>
                  <ArrowRight className="w-4 h-4" />
                </Button>

                <Button
                  variant="secondary"
                  size="lg"
                  onClick={() => setSaveModalOpen(true)}
                  className="h-12 px-6 text-sm rounded-full bg-white/[0.05] backdrop-blur-md border border-white/15"
                >
                  <Upload className="w-4 h-4 text-[var(--accent-gold)]" />
                  <span>导入 .JSON 王朝存档</span>
                </Button>
              </>
            )}
          </div>

          {loadSaveError && (
            <div className="mt-3 max-w-xl rounded-xl bg-[#EB5E5E]/12 border border-[#EB5E5E]/40 px-3.5 py-2 text-xs text-[#FCA5A5]">
              {loadSaveError}
            </div>
          )}

          <div className="mt-12 pt-6 border-t border-white/10 grid grid-cols-3 gap-6 max-w-xl">
            <div>
              <div className="font-display text-2xl font-bold text-[var(--text-primary)]">1980–2027</div>
              <div className="text-[11px] text-[var(--text-muted)] mt-0.5">现代 / 历史时代 / 平行宇宙</div>
            </div>
            <div>
              <div className="font-display text-2xl font-bold text-[var(--accent-gold)]">30 队守恒</div>
              <div className="text-[11px] text-[var(--text-muted)] mt-0.5">全联盟真实交手 + 60 顺位选秀</div>
            </div>
            <div>
              <div className="font-display text-2xl font-bold text-[var(--text-primary)]">本地持久化</div>
              <div className="text-[11px] text-[var(--text-muted)] mt-0.5">IndexedDB 多槽位 + JSON 备份</div>
            </div>
          </div>
        </div>
      )}

      {/* ==================== STAGE 1: STEP 01 选择时代与玩法宇宙 ==================== */}
      {stage === 'select-universe' && (
        <div className="flex-1 min-h-0 px-6 lg:px-12 py-3 flex flex-col justify-between max-w-6xl mx-auto w-full gap-4 overflow-y-auto animate-fade-up">
          <div>
            <div className="text-[11px] font-mono-code tracking-[0.2em] text-[var(--accent-gold)] uppercase">
              STEP 01 · SELECT UNIVERSE & ERA
            </div>
            <h2 className="font-editorial text-3xl sm:text-4xl font-semibold text-[var(--text-primary)] mt-1 m-0">
              第一步：选择你的 NBA 时代与宇宙
            </h2>
            <p className="text-xs text-[var(--text-secondary)] mt-1 m-0">
              先确立王朝所处的年代、工资帽规则与球员池，下一步再挑选你想执教的豪门球队。
            </p>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5">
            {/* 1. 2026-27 现代真实联盟 */}
            <div
              role="button"
              tabIndex={0}
              onClick={() => setUniverse('modern')}
              onKeyDown={(e) => {
                if (e.target !== e.currentTarget) return;
                if (e.key === 'Enter' || e.key === ' ') {
                  e.preventDefault();
                  setUniverse('modern');
                }
              }}
              className={`rounded-2xl p-5 text-left transition-all cursor-pointer backdrop-blur-xl border ${
                universe === 'modern'
                  ? 'bg-[#181512]/90 border-[var(--accent-gold)] shadow-[0_0_28px_rgba(212,175,55,0.22)]'
                  : 'bg-[#0B0F18]/78 border-white/10 hover:border-white/25'
              }`}
            >
              <div className="flex items-center justify-between mb-2">
                <span className="inline-flex items-center gap-2 text-base font-bold text-[var(--accent-gold-hover)]">
                  <Trophy className="w-5 h-5 text-[var(--accent-gold)]" />
                  2026–27 现代真实联盟
                </span>
                <span className="text-[10px] px-2 py-0.5 rounded-full bg-[var(--accent-gold)] text-[#090C12] font-bold">
                  推荐标准体验
                </span>
              </div>
              <p className="text-xs leading-6 text-[var(--text-secondary)] m-0">
                完整收录 2026–27 赛季 30 支球队 360 名真实球员与最新交易格局（东契奇入主湖人、乔治加盟凯尔特人、字母哥联手热火），严格对照 $164.96M 工资帽与两道土豪线。
              </p>
              <div
                className="mt-3 pt-2.5 border-t border-white/10 flex flex-wrap items-center justify-between gap-2"
                onClick={(e) => e.stopPropagation()}
              >
                <span className="text-[10px] text-[var(--text-muted)]">
                  偏爱「零幻想·100% 真实赛季 0–0 开局」？
                </span>
                <button
                  type="button"
                  onClick={() => {
                    setUniverse('era');
                    setEraYear(2024);
                    setDebouncedEraYear(2024);
                  }}
                  className={`px-2.5 py-1 rounded-lg text-[11px] border cursor-pointer transition-colors ${
                    universe === 'era' && eraYear === 2024
                      ? 'bg-[#3FD085] text-[#05070B] border-[#3FD085] font-bold'
                      : 'bg-white/[0.06] border-[#3FD085]/45 text-[#6EE7A8] hover:bg-[#3FD085]/20'
                  }`}
                >
                  切至 2024–25 实况纯净 0–0 开局
                </button>
              </div>
            </div>

            {/* 2. 历史经典时代 / 1980-2026 任意年份 */}
            <div
              role="button"
              tabIndex={0}
              onClick={() => setUniverse('era')}
              onKeyDown={(e) => {
                if (e.target !== e.currentTarget) return;
                if (e.key === 'Enter' || e.key === ' ') {
                  e.preventDefault();
                  setUniverse('era');
                }
              }}
              className={`rounded-2xl p-5 text-left transition-all cursor-pointer backdrop-blur-xl border space-y-3 ${
                universe === 'era'
                  ? 'bg-[#141724]/92 border-[var(--accent-gold)] shadow-[0_0_28px_rgba(212,175,55,0.22)]'
                  : 'bg-[#0B0F18]/78 border-white/10 hover:border-white/25'
              }`}
            >
              <div className="flex items-center justify-between">
                <span className="inline-flex items-center gap-2 text-base font-bold text-[var(--text-primary)]">
                  <CalendarClock className="w-5 h-5 text-[var(--accent-gold)]" />
                  历史时代穿越（1980–2026 任意年份）
                </span>
                {universe === 'era' && (
                  <span className="w-5 h-5 rounded-full bg-[var(--accent-gold)] text-[#05070B] flex items-center justify-center">
                    <Check className="w-3.5 h-3.5 stroke-[3]" />
                  </span>
                )}
              </div>

              <div className="flex flex-wrap gap-1.5" onClick={(e) => e.stopPropagation()}>
                {ERA_PRESETS.map((era) => (
                  <button
                    key={era.startYear}
                    type="button"
                    onClick={() => {
                      setUniverse('era');
                      setEraYear(era.startYear);
                      setDebouncedEraYear(era.startYear);
                    }}
                    className={`px-2 py-1 rounded-md text-[11px] border cursor-pointer transition-colors ${
                      universe === 'era' && eraYear === era.startYear
                        ? 'bg-[var(--accent-gold)] text-[#090C12] border-[var(--accent-gold)] font-bold'
                        : 'bg-black/45 border-white/12 text-[var(--text-secondary)] hover:border-[var(--border-gold)]'
                    }`}
                  >
                    {era.seasonLabel} {era.title.split('·')[0].trim()}
                  </button>
                ))}
              </div>

              <div className="flex items-center gap-3 pt-1" onClick={(e) => e.stopPropagation()}>
                <span className="text-[11px] text-[var(--text-muted)] shrink-0 font-mono-code">
                  自选 {eraYear}–{String(eraYear + 1).slice(-2)}（帽 {formatMoney(previewEraCap.salaryCap)}）
                </span>
                <div className="flex-1">
                  <CustomSlider
                    value={eraYear}
                    min={1980}
                    max={2026}
                    step={1}
                    onChange={(y) => {
                      setUniverse('era');
                      setEraYear(y);
                    }}
                    ariaLabel="选择穿越的历史年份"
                  />
                </div>
              </div>

              {/* 时代规则与真实数据来源预览条（对标 NBA 2K MyNBA Eras） */}
              <div className="rounded-xl bg-black/45 border border-white/10 p-2.5 space-y-1.5">
                <div className="flex flex-wrap items-center justify-between gap-1.5 text-[10px]">
                  <span className="font-semibold text-[var(--accent-gold-hover)]">
                    {previewEraRules.eraNameZh} · {previewEraRules.seasonLabel} 时代规则
                  </span>
                  <span className="font-mono-code text-[var(--text-muted)]">
                    FiveThirtyEight + BBGM 真实历年基线（1980–2025 · 45 届真实选秀）
                  </span>
                </div>
                <div className="flex flex-wrap gap-1">
                  {previewEraRules.ruleChips.map((chip) => (
                    <span
                      key={chip.label}
                      title={chip.detail}
                      className={`px-1.5 py-0.5 rounded text-[9px] font-mono-code border ${
                        chip.tone === 'red'
                          ? 'bg-[#EB5E5E]/15 border-[#EB5E5E]/40 text-[#FCA5A5]'
                          : chip.tone === 'green'
                            ? 'bg-[#3FD085]/15 border-[#3FD085]/40 text-[#6EE7A8]'
                            : chip.tone === 'blue'
                              ? 'bg-[#5896F7]/15 border-[#5896F7]/40 text-[#93C5FD]'
                              : 'bg-[var(--accent-gold-soft)]/50 border-[var(--border-gold)]/50 text-[var(--accent-gold-hover)]'
                      }`}
                    >
                      {chip.label}
                    </span>
                  ))}
                </div>
                <p className="text-[10px] leading-relaxed text-[var(--text-secondary)] m-0">
                  {activeEraPreset?.tagline ?? previewEraRules.summary}
                </p>
              </div>
            </div>

            {/* 3. 随机 NBA 宇宙 */}
            <div
              role="button"
              tabIndex={0}
              onClick={() => {
                if (universe !== 'random-year' && universe !== 'parallel-chaos') {
                  setUniverse('parallel-chaos');
                }
              }}
              onKeyDown={(e) => {
                if (e.target !== e.currentTarget) return;
                if (e.key === 'Enter' || e.key === ' ') {
                  e.preventDefault();
                  if (universe !== 'random-year' && universe !== 'parallel-chaos') {
                    setUniverse('parallel-chaos');
                  }
                }
              }}
              className={`rounded-2xl p-5 text-left transition-all cursor-pointer backdrop-blur-xl border space-y-3 ${
                universe === 'random-year' || universe === 'parallel-chaos'
                  ? 'bg-[#0F1A2A]/92 border-[#5C9CFF] shadow-[0_0_28px_rgba(92,156,255,0.2)]'
                  : 'bg-[#0B0F18]/78 border-white/10 hover:border-white/25'
              }`}
            >
              <div className="flex items-center justify-between">
                <span className="inline-flex items-center gap-2 text-base font-bold text-[#BFDBFE]">
                  <Shuffle className="w-5 h-5 text-[#5C9CFF]" />
                  随机 NBA 宇宙（可复现种子）
                </span>
                <span className="font-mono-code text-[11px] text-[#93C5FD]">SEED #{randomSeed}</span>
              </div>
              <p className="text-xs leading-5 text-[var(--text-secondary)] m-0">
                抽取随机历史年份盲盒，或将全联盟 30 队格局与巨星彻底洗牌重开，体验完全不可预测的平行 NBA！
              </p>
              <div className="flex flex-wrap items-center gap-2" onClick={(e) => e.stopPropagation()}>
                <button
                  type="button"
                  onClick={() => setUniverse('random-year')}
                  className={`px-2.5 py-1 rounded-lg text-[11px] border cursor-pointer ${
                    universe === 'random-year'
                      ? 'bg-[#3FD085] text-[#05070B] border-[#3FD085] font-bold'
                      : 'bg-black/45 border-white/12 text-[var(--text-secondary)]'
                  }`}
                >
                  <Dices className="w-3 h-3 inline mr-1" />
                  随机历史年份盲盒
                </button>
                <button
                  type="button"
                  onClick={() => setUniverse('parallel-chaos')}
                  className={`px-2.5 py-1 rounded-lg text-[11px] border cursor-pointer ${
                    universe === 'parallel-chaos'
                      ? 'bg-[#5C9CFF] text-[#05070B] border-[#5C9CFF] font-bold'
                      : 'bg-black/45 border-white/12 text-[var(--text-secondary)]'
                  }`}
                >
                  <Shuffle className="w-3 h-3 inline mr-1" />
                  全随机平行宇宙
                </button>
                <button
                  type="button"
                  onClick={() => setRandomSeed(Math.floor(10000 + Math.random() * 89000))}
                  className="px-2.5 py-1 rounded-lg text-[11px] bg-white/[0.06] hover:bg-white/[0.12] border border-white/15 text-[var(--text-primary)] cursor-pointer"
                >
                  重摇种子
                </button>
              </div>
            </div>

            {/* 4. 106 名宿传奇混战梦幻选秀 */}
            <button
              type="button"
              onClick={() => setUniverse('fantasy-legends')}
              className={`rounded-2xl p-5 text-left transition-all cursor-pointer backdrop-blur-xl border ${
                universe === 'fantasy-legends'
                  ? 'bg-[#19122B]/92 border-[#A78BFA] shadow-[0_0_28px_rgba(167,139,250,0.22)]'
                  : 'bg-[#0B0F18]/78 border-white/10 hover:border-white/25'
              }`}
            >
              <div className="flex items-center justify-between mb-2">
                <span className="inline-flex items-center gap-2 text-base font-bold text-[#DDD6FE]">
                  <Sparkles className="w-5 h-5 text-[#A78BFA]" />
                  106 名宿传奇混战（梦幻选秀）
                </span>
                {universe === 'fantasy-legends' && (
                  <span className="w-5 h-5 rounded-full bg-[#A78BFA] text-[#05070B] flex items-center justify-center">
                    <Check className="w-3.5 h-3.5 stroke-[3]" />
                  </span>
                )}
              </div>
              <p className="text-xs leading-6 text-[var(--text-secondary)] m-0">
                乔丹、科比、奥尼尔、邓肯、魔术师、大鸟等完整 NBA 75 大历史巅峰名宿与当代现役超巨通过 30 队蛇形梦幻选秀重新洗牌，开启史上最强跨时空乱斗！
              </p>
            </button>
          </div>

          <div className="gm-panel px-4 py-3 flex flex-wrap items-center justify-between gap-3">
            <Button variant="ghost" size="sm" onClick={() => onStageChange('curtain')}>
              <ArrowLeft className="w-3.5 h-3.5" /> 返回主菜单
            </Button>
            <div className="text-xs text-[var(--text-secondary)]">
              已选宇宙：<strong className="text-[var(--accent-gold-hover)]">{universeSummaryLabel}</strong>
            </div>
            <Button
              variant="gold"
              size="md"
              data-testid="onboarding-next-team"
              onClick={() => onStageChange('select-team')}
              className="rounded-full px-7"
            >
              <span>下一步：选择执教豪门</span>
              <ArrowRight className="w-4 h-4" />
            </Button>
          </div>
        </div>
      )}

      {/* ==================== STAGE 2: STEP 02 执掌三十支豪门 ==================== */}
      {stage === 'select-team' && previewLeague && selectedTeam && selectedCapTier && (
        <div className="flex-1 min-h-0 px-6 lg:px-12 py-3 grid grid-cols-1 lg:grid-cols-12 gap-5 overflow-y-auto lg:overflow-hidden animate-fade-up">
          {/* 左侧 7 列：30 队矩阵 */}
          <div className="lg:col-span-7 flex flex-col min-h-0">
            <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
              <div>
                <div className="text-[11px] font-mono-code tracking-[0.18em] text-[var(--accent-gold)] uppercase">
                  STEP 02 · CHOOSE YOUR FRANCHISE
                </div>
                <h2 className="font-editorial text-2xl sm:text-3xl font-semibold text-[var(--text-primary)] mt-0.5 m-0">
                  第二步：选择执教球队 · {universeSummaryLabel}
                </h2>
              </div>

              <div className="inline-flex items-center p-0.5 rounded-full bg-black/50 border border-white/12 text-xs backdrop-blur-md">
                {(
                  [
                    { id: 'featured', label: '热门豪门 (12)' },
                    { id: 'West', label: '西部 (15)' },
                    { id: 'East', label: '东部 (15)' },
                  ] as const
                ).map((item) => (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => setConfFilter(item.id)}
                    className={`h-7 px-3 rounded-full cursor-pointer transition-colors ${
                      confFilter === item.id
                        ? 'bg-[var(--accent-gold)] text-[#05070B] font-semibold'
                        : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                    }`}
                  >
                    {item.label}
                  </button>
                ))}
              </div>
            </div>

            <div className="flex-1 min-h-0 overflow-y-auto pr-1 grid grid-cols-2 sm:grid-cols-3 gap-2.5 content-start">
              {filteredTeams.map((team) => {
                const isSelected = team.id === selectedTeam.id;
                return (
                  <button
                    key={team.id}
                    type="button"
                    onClick={() => setSelectedTeamId(team.id)}
                    className={`rounded-xl p-3 text-left transition-all cursor-pointer border backdrop-blur-md ${
                      isSelected
                        ? 'bg-[#121724]/92 shadow-[0_0_24px_rgba(212,175,55,0.2)]'
                        : 'bg-[#0B0F18]/72 border-white/10 hover:border-white/25 hover:bg-[#101624]/85'
                    }`}
                    style={
                      isSelected
                        ? {
                            borderColor: team.colors.primary,
                            boxShadow: `0 0 22px ${team.colors.softTint}`,
                          }
                        : undefined
                    }
                  >
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-1.5">
                        <TeamLogo
                          abbr={team.abbr}
                          name={`${team.city}${team.name}`}
                          primaryColor={team.colors.primary}
                          size="sm"
                        />
                        <span
                          className="text-[11px] font-mono-code font-bold px-1.5 py-0.5 rounded border"
                          style={{
                            backgroundColor: team.colors.softTint,
                            borderColor: team.colors.primary,
                            color: 'var(--text-primary)',
                          }}
                        >
                          {team.abbr}
                        </span>
                      </div>
                      <span className="text-[11px] font-mono-code text-[var(--accent-gold-hover)]">
                        {team.wins}胜-{team.losses}负
                      </span>
                    </div>
                    <div className="font-display text-base font-bold text-[var(--text-primary)] mt-2 truncate">
                      {team.city}
                      {team.name}
                    </div>
                    <div className="flex items-center justify-between text-[10px] text-[var(--text-muted)] mt-1">
                      <span>{team.championships} 冠</span>
                      <span>{DIRECTION_BADGE[team.direction].label.split('·')[0].trim()}</span>
                    </div>
                  </button>
                );
              })}
            </div>
          </div>

          {/* 右侧 5 列：所选球队实时档案卡 */}
          <div className="lg:col-span-5 flex flex-col justify-between gm-panel p-5 overflow-y-auto">
            <div className="space-y-4">
              <div className="flex items-start justify-between gap-3">
                <div className="flex items-start gap-3">
                  <TeamLogo
                    abbr={selectedTeam.abbr}
                    name={`${selectedTeam.city}${selectedTeam.name}`}
                    primaryColor={selectedTeam.colors.primary}
                    size="xl"
                  />
                  <div>
                    <div className="flex items-center gap-2 text-xs text-[var(--text-secondary)]">
                      <span>
                        {selectedTeam.conference === 'East' ? '东部' : '西部'} · {selectedTeam.arena}
                      </span>
                    </div>
                    <h3 className="font-display text-3xl font-bold text-[var(--text-primary)] mt-1">
                      {selectedTeam.city}
                      {selectedTeam.name}
                    </h3>
                    <div className="flex flex-wrap items-center gap-2 mt-1">
                      <span className="text-xs text-[var(--accent-gold-hover)]">
                        {selectedTeam.englishName} · 队史 {selectedTeam.championships} 冠
                      </span>
                      <span
                        className={`text-[10px] px-2 py-0.5 rounded-full border font-medium ${DIRECTION_BADGE[selectedTeam.direction].color}`}
                      >
                        {DIRECTION_BADGE[selectedTeam.direction].label}
                      </span>
                    </div>
                  </div>
                </div>
                <div className="text-right shrink-0">
                  <div className="font-display text-2xl font-bold text-[var(--accent-gold)] tabular-nums">
                    {selectedTeam.wins}-{selectedTeam.losses}
                  </div>
                  <div className="text-[10px] text-[var(--text-muted)]">
                    {previewLeague.capRules.seasonLabel} 战绩
                  </div>
                </div>
              </div>

              <p className="text-xs leading-6 text-[var(--text-secondary)] m-0">
                {selectedTeam.franchiseSummary}
              </p>

              <div>
                <div className="text-[11px] font-semibold text-[var(--text-muted)] uppercase tracking-wider mb-2">
                  {previewLeague.capRules.seasonLabel} 核心四人组（实时预览）
                </div>
                <div className="grid grid-cols-2 gap-2">
                  {selectedRoster.slice(0, 4).map((p) => (
                    <div
                      key={p.id}
                      className="rounded-lg bg-[#06090F]/80 border border-white/10 px-2.5 py-2 flex items-center justify-between gap-2"
                    >
                      <div className="flex items-center gap-2 min-w-0">
                        <PlayerAvatar
                          name={p.name}
                          englishName={p.englishName}
                          position={p.position}
                          jersey={p.jersey}
                          ovr={p.ovr}
                          accentColor={selectedTeam.colors.primary}
                          size="xs"
                        />
                        <div className="min-w-0">
                          <div className="text-xs font-semibold text-[var(--text-primary)] truncate">
                            {p.name}
                          </div>
                          <div className="text-[10px] text-[var(--text-muted)] truncate">
                            {p.position} · {formatMoney(p.contract.currentSalary)}
                          </div>
                        </div>
                      </div>
                      <span className="font-display text-lg font-bold text-[var(--accent-gold)] tabular-nums shrink-0">
                        {p.ovr}
                      </span>
                    </div>
                  ))}
                </div>
              </div>

              <div className="rounded-lg bg-[#06090F]/80 border border-white/10 p-3 flex items-center justify-between text-xs">
                <div>
                  <div className="text-[var(--text-muted)] text-[11px]">
                    总薪资 / 工资帽 {formatMoney(previewLeague.capRules.salaryCap)}
                  </div>
                  <div className="font-display text-lg font-bold text-[var(--text-primary)] tabular-nums">
                    {formatMoney(selectedPayroll)}
                  </div>
                </div>
                <span className="px-2.5 py-1 rounded-md bg-[var(--accent-gold-soft)] border border-[var(--border-gold)] text-[var(--accent-gold-hover)] font-medium">
                  <Term id={selectedCapTier.glossaryId}>{selectedCapTier.label}</Term>
                </span>
              </div>
            </div>

            <div className="pt-4 mt-4 border-t border-white/10 flex items-center justify-between gap-3">
              <Button variant="ghost" size="sm" onClick={() => onStageChange('select-universe')}>
                <ArrowLeft className="w-3.5 h-3.5" /> 重选宇宙
              </Button>
              <Button
                variant="gold"
                size="md"
                data-testid="onboarding-next-briefing"
                onClick={() => onStageChange('briefing')}
                className="rounded-full px-6"
              >
                <span>执教{selectedTeam.name} · 下一步</span>
                <ArrowRight className="w-4 h-4" />
              </Button>
            </div>
          </div>
        </div>
      )}

      {/* ==================== STAGE 3: STEP 03 总经理签约、规则抉择与创建独立存档 ==================== */}
      {stage === 'briefing' && previewLeague && selectedTeam && (
        <div className="flex-1 min-h-0 px-6 lg:px-12 py-3 flex flex-col max-w-5xl mx-auto w-full overflow-y-auto animate-fade-up">
          <div className="my-auto w-full space-y-4">
          <div className="text-center">
            <div className="text-[11px] font-mono-code tracking-[0.2em] text-[var(--accent-gold)] uppercase">
              STEP 03 · GM CONTRACT, CBA RULES & SAVE SLOT
            </div>
            <h2 className="font-editorial text-3xl sm:text-4xl font-semibold text-[var(--text-primary)] mt-1 m-0">
              第三步：签署总经理合同并创建王朝存档
            </h2>
            <p className="text-xs text-[var(--text-secondary)] mt-1 m-0">
              即将入主 <strong className="text-[var(--text-primary)]">{selectedTeam.city}{selectedTeam.name}</strong> · {universeSummaryLabel}（规则模式在局内仍可随时无损切换）
            </p>
          </div>

          {/* 总经理姓名 & 专属存档位命名 */}
          <div className="gm-panel p-4 grid grid-cols-1 md:grid-cols-2 gap-3.5">
            <div className="space-y-1.5">
              <label
                htmlFor="onboarding-gm-name"
                className="text-xs font-semibold text-[var(--accent-gold-hover)] flex items-center gap-1.5"
              >
                <UserCheck className="w-3.5 h-3.5" />
                <span>总经理姓名（将出现在老板备忘与联盟头条）</span>
              </label>
              <input
                id="onboarding-gm-name"
                type="text"
                value={gmName}
                onChange={(e) => setGmName(e.target.value)}
                maxLength={24}
                placeholder="输入你的总经理称呼..."
                className="w-full h-9 px-3 rounded-lg bg-[#06090F]/85 border border-white/15 focus:border-[var(--accent-gold)] outline-none text-xs text-[var(--text-primary)]"
              />
            </div>

            <div className="space-y-1.5">
              <label
                htmlFor="onboarding-save-name"
                className="text-xs font-semibold text-[var(--accent-gold-hover)] flex items-center gap-1.5"
              >
                <HardDrive className="w-3.5 h-3.5" />
                <span>独立存档槽位名称（签约后自动写入本地 IndexedDB）</span>
              </label>
              <input
                id="onboarding-save-name"
                type="text"
                value={saveName}
                onChange={(e) => {
                  setSaveNameTouched(true);
                  setSaveName(e.target.value);
                }}
                maxLength={48}
                placeholder="为本次王朝存档命名..."
                className="w-full h-9 px-3 rounded-lg bg-[#06090F]/85 border border-white/15 focus:border-[var(--accent-gold)] outline-none text-xs text-[var(--text-primary)]"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4" role="radiogroup" aria-label="选择游戏规则模式">
            {/* 专业模式卡片（使用 div[role=radio] 避免在原生 button 内嵌套可交互 Term 触发器） */}
            <div
              role="radio"
              aria-checked={selectedMode === 'pro'}
              tabIndex={0}
              onClick={() => setSelectedMode('pro')}
              onKeyDown={(e) => {
                if (e.target !== e.currentTarget) return;
                if (e.key === 'Enter' || e.key === ' ') {
                  e.preventDefault();
                  setSelectedMode('pro');
                }
              }}
              className={`rounded-2xl p-4 text-left transition-all cursor-pointer backdrop-blur-xl border ${
                selectedMode === 'pro'
                  ? 'bg-[#181512]/90 border-[var(--accent-gold)] shadow-[0_0_28px_rgba(212,175,55,0.22)]'
                  : 'bg-[#0B0F18]/75 border-white/10 hover:border-white/25'
              }`}
            >
              <div className="flex items-center justify-between mb-2">
                <span className="inline-flex items-center gap-2 text-base font-bold text-[var(--accent-gold-hover)]">
                  <Scale className="w-5 h-5 text-[var(--accent-gold)]" />
                  专业模式 · 联盟 CBA 合规（推荐）
                </span>
                {selectedMode === 'pro' && (
                  <span className="w-5 h-5 rounded-full bg-[var(--accent-gold)] text-[#05070B] flex items-center justify-center">
                    <Check className="w-3.5 h-3.5 stroke-[3]" />
                  </span>
                )}
              </div>
              <p className="text-xs leading-5 text-[var(--text-secondary)] mb-2">
                完整还原 NBA 劳资协议：实时校验 <Term id="salary-matching">薪资配平</Term>、
                <Term id="second-apron">第二土豪线</Term>、<Term id="no-trade-clause">交易否决权</Term> 与{' '}
                <Term id="stepien-rule">Stepien 规则</Term>。
              </p>
              <div className="text-[11px] text-[var(--accent-gold-hover)]">
                • 最多支持 4 队大交易、保护顺延、互换权、TPE 与冷冻期校验
              </div>
            </div>

            {/* 简易模式卡片 */}
            <div
              role="radio"
              aria-checked={selectedMode === 'simple'}
              tabIndex={0}
              onClick={() => setSelectedMode('simple')}
              onKeyDown={(e) => {
                if (e.target !== e.currentTarget) return;
                if (e.key === 'Enter' || e.key === ' ') {
                  e.preventDefault();
                  setSelectedMode('simple');
                }
              }}
              className={`rounded-2xl p-4 text-left transition-all cursor-pointer backdrop-blur-xl border ${
                selectedMode === 'simple'
                  ? 'bg-[#101829]/90 border-[#5C9CFF] shadow-[0_0_28px_rgba(92,156,255,0.2)]'
                  : 'bg-[#0B0F18]/75 border-white/10 hover:border-white/25'
              }`}
            >
              <div className="flex items-center justify-between mb-2">
                <span className="inline-flex items-center gap-2 text-base font-bold text-[var(--text-primary)]">
                  <Sparkles className="w-5 h-5 text-[#5C9CFF]" />
                  简易模式 · 自由交易
                </span>
                {selectedMode === 'simple' && (
                  <span className="w-5 h-5 rounded-full bg-[#5C9CFF] text-[#05070B] flex items-center justify-center">
                    <Check className="w-3.5 h-3.5 stroke-[3]" />
                  </span>
                )}
              </div>
              <p className="text-xs leading-5 text-[var(--text-secondary)] mb-2">
                自动豁免复杂的 NBA 劳资协议红线与配平限制，AI 仅按客观 TradeValue 估值——专注球星搭档、战术实验与冠军拼图。
              </p>
              <div className="text-[11px] text-[#8AB4FA]">
                • 与专业模式共享 100% 相同的比赛引擎与 30 队数据统计
              </div>
            </div>
          </div>

          {/* 总经理首日 3 步快速职责简报 */}
          <div className="gm-panel p-3.5 grid grid-cols-1 md:grid-cols-3 gap-3 text-xs">
            <div className="flex items-start gap-2.5">
              <div className="w-7 h-7 rounded-lg bg-[var(--accent-gold-soft)] border border-[var(--border-gold)] flex items-center justify-center shrink-0">
                <Radio className="w-3.5 h-3.5 text-[var(--accent-gold)]" />
              </div>
              <div>
                <div className="font-semibold text-[var(--text-primary)]">① 双模式比赛模拟</div>
                <p className="text-[11px] text-[var(--text-secondary)] mt-0.5 m-0">
                  支持 <strong>2K 虚拟战术播报</strong>（动画球场 + 叫暂停换防包夹）与 <strong>直接模拟</strong>。
                </p>
              </div>
            </div>
            <div className="flex items-start gap-2.5">
              <div className="w-7 h-7 rounded-lg bg-white/[0.06] border border-white/12 flex items-center justify-center shrink-0">
                <BookOpen className="w-3.5 h-3.5 text-[var(--accent-gold)]" />
              </div>
              <div>
                <div className="font-semibold text-[var(--text-primary)]">② 随时点查专业术语</div>
                <p className="text-[11px] text-[var(--text-secondary)] mt-0.5 m-0">
                  带虚线下划线的名词（如 <Term id="luxury-tax">奢侈税线</Term>）悬停速览、点击展开公式。
                </p>
              </div>
            </div>
            <div className="flex items-start gap-2.5">
              <div className="w-7 h-7 rounded-lg bg-white/[0.06] border border-white/12 flex items-center justify-center shrink-0">
                <Trophy className="w-3.5 h-3.5 text-[var(--accent-gold)]" />
              </div>
              <div>
                <div className="font-semibold text-[var(--text-primary)]">
                  ③ {previewLeague.capRules.seasonLabel} 实时冲冠
                </div>
                <p className="text-[11px] text-[var(--text-secondary)] mt-0.5 m-0">
                  平衡老板考核、球探点数与薪资健康，带领 {selectedTeam.name} 冲击奥布莱恩奖杯。
                </p>
              </div>
            </div>
          </div>

          <div className="flex items-center justify-between">
            <Button variant="ghost" size="sm" onClick={() => onStageChange('select-team')}>
              <ArrowLeft className="w-3.5 h-3.5" /> 返回重选球队
            </Button>
            <Button
              variant="gold"
              size="lg"
              data-testid="onboarding-launch-dynasty"
              disabled={creating}
              onClick={() => void handleConfirmNewDynasty()}
              className="h-11 px-8 rounded-full shadow-[0_0_32px_rgba(212,175,55,0.34)]"
            >
              <Zap className="w-4 h-4 fill-current" />
              <span>
                {creating
                  ? '正在生成王朝档案...'
                  : `签署合同 · 入主${selectedTeam.city}${selectedTeam.name}并创建存档`}
              </span>
            </Button>
          </div>
          </div>
        </div>
      )}

      {/* 底部 Bienville 风格脚线 */}
      <footer className="px-6 lg:px-12 py-3 border-t border-white/8 flex items-center justify-between gap-4 text-[11px] text-[var(--text-muted)] shrink-0">
        <div className="truncate">
          <span className="text-[var(--accent-gold)] font-semibold mr-2">DYNASTY ENGINE</span>
          30 队守恒常规赛 · 两轮 60 顺位选秀大会 · 真实 CBA 劳资协议 · WebGPU 3D 球馆 · 本地多槽位存档
        </div>
        <div className="font-mono-code shrink-0 hidden sm:block">
          PURE CLIENT · INDEXEDDB + WORKER
        </div>
      </footer>
    </div>
  );
};

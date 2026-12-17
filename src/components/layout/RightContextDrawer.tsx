import React, { useEffect, useState } from 'react';
import {
  Activity,
  ArrowLeft,
  Award,
  BookOpen,
  Building2,
  HeartPulse,
  Scale,
  Sparkles,
  User,
  X,
} from 'lucide-react';
import {
  evaluatePlayerValue,
  formatMoney,
  getCapTier,
  getCapTierLabel,
  getGlossaryEntry,
  getTeamPayroll,
  GLOSSARY_CATEGORY_META,
  type BadgeCategory,
  type BadgeTier,
  type OffenseScheme,
} from '@/domain';
import {
  BADGE_CATEGORY_LABELS,
  BADGE_TIER_LABELS,
  getBadgeEffectiveText,
  resolveCanonicalBadgeId,
  TRAIT_CATALOG,
} from '@/data/cbaConstants';
import { OFFENSE_SCHEME_LABELS } from '@/engine/tacticsFit';
import { HISTORICAL_PLAYERS } from '@/data/historicalPlayers';
import { useGameStore, type DrawerView } from '@/store/useGameStore';
import { Term } from '@/components/glossary/Term';
import { PlayerRadarChart } from '@/components/charts/PlayerRadarChart';
import { PlayerAvatar } from '@/components/visuals/PlayerAvatar';
import { BadgeEmblem2K } from '@/components/visuals/BadgeEmblem2K';
import { CrossEraComparePanel } from '@/components/visuals/CrossEraComparePanel';
import { HalfCourtHotZones } from '@/components/visuals/HalfCourtHotZones';
import { PlayerCardShowcaseWidget } from '@/components/visuals/PlayerCard2K';
import {
  buildCardDataFromLegend,
  buildCardDataFromPlayer,
} from '@/components/visuals/playerCardTheme';
import { TeamLogo } from '@/components/visuals/TeamLogo';
import type { PlayerBioMeta } from '@/data/playerBioMeta';
import { cn } from '@/utils/cn';

function getViewLabel(view: DrawerView, state: ReturnType<typeof useGameStore.getState>): string {
  switch (view.type) {
    case 'glossary':
      return getGlossaryEntry(view.termId)?.term ?? '术语释义';
    case 'player':
      return state.league.players[view.playerId]?.name ?? '球员详情';
    case 'legend':
      return HISTORICAL_PLAYERS.find((l) => l.id === view.legendId)?.name ?? '名宿档案';
    case 'team':
      return state.league.teams[view.teamId]?.name ?? '球队概况';
  }
}

export const RightContextDrawer: React.FC = () => {
  const drawerStack = useGameStore((s) => s.drawerStack);
  const popDrawer = useGameStore((s) => s.popDrawer);
  const closeDrawer = useGameStore((s) => s.closeDrawer);
  const openTerm = useGameStore((s) => s.openTerm);
  const openPlayer = useGameStore((s) => s.openPlayer);
  const mode = useGameStore((s) => s.mode);
  const hasCompletedOnboarding = useGameStore((s) => s.hasCompletedOnboarding);
  const anyModalOpen = useGameStore(
    (s) =>
      Boolean(s.activeSimCastGameId) ||
      Boolean(s.activePlayoffSimCastSeriesId) ||
      Boolean(s.quickSimResult) ||
      s.saveModalOpen
  );

  const current = drawerStack[drawerStack.length - 1];
  const previous = drawerStack.length > 1 ? drawerStack[drawerStack.length - 2] : null;

  useEffect(() => {
    if (!current) return;
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        // 命令面板优先响应 Escape，避免一次按键同时关闭速查面板与底层抽屉；关闭抽屉时阻止穿透到底层弹窗
        if (useGameStore.getState().commandPaletteOpen) return;
        e.preventDefault();
        e.stopImmediatePropagation();
        closeDrawer();
      }
    };
    window.addEventListener('keydown', handleKey);
    return () => window.removeEventListener('keydown', handleKey);
  }, [current, closeDrawer]);

  if (!current) return null;

  const prevLabel = previous ? getViewLabel(previous, useGameStore.getState()) : null;

  return (
    <aside
      aria-label="上下文详情面板"
      className={cn(
        'fixed right-0 bottom-0 w-[392px] max-w-[94vw] z-[var(--z-drawer)] bg-[#0D111A]/95 backdrop-blur-2xl border-l border-white/15 shadow-[-20px_0_48px_rgba(0,0,0,0.72)] flex flex-col',
        hasCompletedOnboarding && !anyModalOpen ? 'top-14' : 'top-0'
      )}
    >
      {/* 顶部返回与关闭栏 */}
      <div className="h-12 px-4 border-b border-white/10 flex items-center justify-between gap-2 shrink-0 bg-white/[0.03]">
        <div className="flex items-center gap-2 min-w-0">
          {previous ? (
            <button
              type="button"
              onClick={popDrawer}
              className="inline-flex items-center gap-1.5 px-2 py-1 rounded-md text-xs font-medium text-[var(--accent-gold-hover)] hover:bg-[var(--accent-gold-soft)] transition-colors cursor-pointer truncate"
            >
              <ArrowLeft className="w-3.5 h-3.5 shrink-0" />
              <span className="truncate">返回：{prevLabel}</span>
            </button>
          ) : (
            <span className="inline-flex items-center gap-1.5 text-xs font-medium text-[var(--text-secondary)]">
              {current.type === 'glossary' && <BookOpen className="w-3.5 h-3.5 text-[var(--accent-gold)]" />}
              {current.type === 'player' && <User className="w-3.5 h-3.5 text-[var(--accent-team)]" />}
              {current.type === 'legend' && <Award className="w-3.5 h-3.5 text-[var(--accent-gold)]" />}
              {current.type === 'team' && <Building2 className="w-3.5 h-3.5 text-[var(--accent-team)]" />}
              <span>
                {current.type === 'glossary'
                  ? '术语释义面板'
                  : current.type === 'player'
                    ? 'NBA 2K27 球员档案卡'
                    : current.type === 'legend'
                      ? 'NBA 历史名宿档案'
                      : '球队概况'}
              </span>
            </span>
          )}
        </div>

        <div className="flex items-center gap-1.5 shrink-0">
          {drawerStack.length > 1 && (
            <span className="text-[10px] font-mono-code px-1.5 py-0.5 rounded bg-black/50 text-[var(--text-muted)] border border-white/10">
              {drawerStack.length} 层
            </span>
          )}
          <button
            type="button"
            aria-label="关闭上下文面板"
            onClick={closeDrawer}
            className="w-7 h-7 rounded-md inline-flex items-center justify-center text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--surface-hover)] cursor-pointer transition-colors"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      </div>

      {/* 面板正文 */}
      <div className="flex-1 overflow-y-auto p-4 space-y-4">
        {current.type === 'glossary' && (
          <GlossaryPanelContent termId={current.termId} currentMode={mode} onSelectTerm={openTerm} />
        )}

        {current.type === 'player' && (
          <PlayerPanelContent
            key={current.playerId}
            playerId={current.playerId}
            onSelectTeammate={openPlayer}
            onMissing={popDrawer}
          />
        )}

        {current.type === 'legend' && (
          <LegendPanelContent key={current.legendId} legendId={current.legendId} />
        )}

        {current.type === 'team' && (
          <TeamPanelContent teamId={current.teamId} onSelectPlayer={openPlayer} />
        )}
      </div>
    </aside>
  );
};

/* ================= 1. 术语释义视图 ================= */
const GlossaryPanelContent: React.FC<{
  termId: string;
  currentMode: 'simple' | 'pro';
  onSelectTerm: (id: string) => void;
}> = React.memo(({ termId, currentMode, onSelectTerm }) => {
  const entry = getGlossaryEntry(termId);
  if (!entry) {
    return <p className="text-sm text-[var(--text-secondary)]">未找到对应术语词条：{termId}</p>;
  }

  const catMeta = GLOSSARY_CATEGORY_META[entry.category];

  return (
    <div className="space-y-4">
      <div>
        <div className="flex flex-wrap items-center gap-2 mb-2">
          <span className="text-[11px] px-2 py-0.5 rounded bg-white/[0.06] border border-white/10 text-[var(--text-secondary)]">
            {catMeta.label}
          </span>
          <span
            className={cn(
              'inline-flex items-center gap-1 text-[11px] px-2 py-0.5 rounded font-medium border',
              entry.appliesTo === 'pro-only'
                ? 'bg-[var(--accent-gold-soft)] text-[var(--accent-gold-hover)] border-[var(--border-gold)]'
                : 'bg-[#5896F7]/12 text-[#8AB4FA] border-[#5896F7]/30'
            )}
          >
            {entry.appliesTo === 'pro-only' ? (
              <>
                <Scale className="w-3 h-3" /> 仅专业模式生效
              </>
            ) : (
              <>
                <Sparkles className="w-3 h-3" /> 双模式通用
              </>
            )}
          </span>
        </div>

        <h2 className="font-display text-2xl font-bold text-[var(--text-primary)] leading-tight">
          {entry.term}
        </h2>
        {entry.aliases.length > 0 && (
          <p className="mt-1 text-xs text-[var(--text-muted)]">
            别名 / 英文：{entry.aliases.join(' · ')}
          </p>
        )}
      </div>

      {entry.appliesTo === 'pro-only' && currentMode === 'simple' && (
        <div className="rounded-lg bg-[#5896F7]/10 border border-[#5896F7]/30 p-3 text-xs text-[#A5C6FF] leading-relaxed">
          你当前处于<strong>简易模式</strong>：本规则在交易中已由系统自动豁免。随时可在顶部栏切换至专业模式体验真实约束。
        </div>
      )}

      <div className="rounded-lg bg-black/45 border border-white/10 p-3.5">
        <div className="text-[11px] font-semibold uppercase tracking-wider text-[var(--accent-gold)] mb-1.5">
          本游戏口径与释义
        </div>
        <p className="text-[13px] leading-6 text-[var(--text-primary)] m-0">{entry.longDef}</p>
      </div>

      {entry.formula && (
        <div className="rounded-lg bg-[var(--accent-gold-soft)]/60 border border-[var(--border-gold)] p-3">
          <div className="text-[11px] font-semibold text-[var(--accent-gold-hover)] mb-1">
            计算公式 / 关键阈值
          </div>
          <div className="font-mono-code text-xs text-[var(--text-primary)] leading-relaxed">
            {entry.formula}
          </div>
        </div>
      )}

      {entry.related.length > 0 && (
        <div>
          <div className="text-xs font-semibold text-[var(--text-secondary)] mb-2">关联术语</div>
          <div className="flex flex-wrap gap-1.5">
            {entry.related.map((relId) => {
              const rel = getGlossaryEntry(relId);
              if (!rel) return null;
              return (
                <button
                  key={rel.id}
                  type="button"
                  onClick={() => onSelectTerm(rel.id)}
                  className="px-2.5 py-1 rounded-md text-xs bg-white/[0.05] border border-white/15 text-[var(--text-primary)] hover:border-[var(--border-gold)] hover:text-[var(--accent-gold-hover)] transition-colors cursor-pointer"
                >
                  {rel.term} →
                </button>
              );
            })}
          </div>
        </div>
      )}

      {entry.nbaRef && (
        <div className="pt-3 border-t border-white/10 text-[11px] text-[var(--text-muted)]">
          <span className="font-semibold text-[var(--text-secondary)]">真实 CBA 依据：</span>
          {entry.nbaRef}
        </div>
      )}
    </div>
  );
});

/* ================= 2. NBA 2K27 富立体球员档案卡 ================= */
const BADGE_TIER_STYLE: Record<BadgeTier, { label: string; badgeCls: string }> = {
  legend: {
    label: 'LEGEND 传奇',
    badgeCls:
      'bg-gradient-to-r from-[#DC2626]/35 via-[#EA580C]/35 to-[#FACC15]/30 border-[#FB7185]/80 text-[#FFE4E6] shadow-[0_0_12px_rgba(239,68,68,0.28)]',
  },
  hof: {
    label: 'HOF 名人堂',
    badgeCls:
      'bg-gradient-to-r from-[#8B5CF6]/30 to-[#D4AF37]/30 border-[#C084FC]/70 text-[#E9D5FF]',
  },
  gold: {
    label: '金牌',
    badgeCls: 'bg-[#D4AF37]/20 border-[#D4AF37]/60 text-[#F3D77A]',
  },
  silver: {
    label: '银牌',
    badgeCls: 'bg-slate-300/15 border-slate-300/45 text-slate-200',
  },
  bronze: {
    label: '铜牌',
    badgeCls: 'bg-[#CD7F32]/20 border-[#CD7F32]/50 text-[#E5B07E]',
  },
};

const TIER_LADDER_ORDER: BadgeTier[] = ['bronze', 'silver', 'gold', 'hof', 'legend'];

const PlayerPanelContent: React.FC<{
  playerId: string;
  onSelectTeammate: (id: string) => void;
  onMissing: () => void;
}> = ({ playerId, onSelectTeammate, onMissing }) => {
  const league = useGameStore((s) => s.league);
  const [subTab, setSubTab] = useState<'overview' | 'badges' | 'fit' | 'era'>('overview');
  const [badgeCatFilter, setBadgeCatFilter] = useState<'all' | BadgeCategory>('all');
  const [selectedBadgeId, setSelectedBadgeId] = useState<string | null>(null);
  const [bioMeta, setBioMeta] = useState<PlayerBioMeta | null>(null);
  const player = league.players[playerId];

  // 若当前抽屉展示的球员刚被裁员/退役/离队删除，自动安全回退抽屉栈，杜绝空白失效面板
  useEffect(() => {
    if (!player) {
      onMissing();
    }
  }, [player, onMissing]);

  useEffect(() => {
    let active = true;
    setBioMeta(null);
    if (!player?.englishName) return;
    import('@/data/playerBioMeta')
      .then((mod) => {
        if (active) setBioMeta(mod.getPlayerBioMeta(player.englishName));
      })
      .catch(() => {
        // ignore optional bio load error
      });
    return () => {
      active = false;
    };
  }, [player?.englishName]);

  if (!player) return <p className="text-sm text-[var(--text-secondary)]">未找到球员信息</p>;

  const team = league.teams[player.teamId];
  const tradeValue = evaluatePlayerValue(player, league.capRules.salaryCap);
  const duoTeammate = player.dynamicDuoWith ? league.players[player.dynamicDuoWith] : undefined;
  const energyPct = Math.max(8, 100 - player.fatigue);

  const birdTermId =
    player.contract.birdRights === 'full'
      ? 'bird-rights'
      : player.contract.birdRights === 'early'
        ? 'early-bird-rights'
        : 'non-bird-rights';
  const birdLabel =
    player.contract.birdRights === 'full'
      ? '全鸟权'
      : player.contract.birdRights === 'early'
        ? '早鸟权'
        : player.contract.birdRights === 'non'
          ? '非鸟权'
          : '无鸟权';

  const cardData = buildCardDataFromPlayer(
    player,
    team,
    league.capRules.seasonLabel,
    `${formatMoney(player.contract.currentSalary)} / ${player.contract.yearsRemaining}年`
  );

  return (
    <div className="space-y-3.5">
      {/* NBA 2K27 MyTEAM 典藏全息球员卡（支持 3D 鼠标倾角、正反面翻转、放大赏析与高清 PNG 导出） */}
      <PlayerCardShowcaseWidget data={cardData} />

      {/* 真实体测与选秀履历胶囊（按需懒加载自 2K27 / 官方公开体测数据库） */}
      {bioMeta && (
        <div className="rounded-xl bg-black/40 border border-white/10 px-3 py-2.5 grid grid-cols-2 gap-x-3 gap-y-1.5 text-[11px]">
          {bioMeta.wingspan && (
            <div className="truncate">
              <span className="text-[var(--text-muted)]">臂展：</span>
              <span className="text-[var(--text-primary)] font-mono-code">{bioMeta.wingspan}</span>
            </div>
          )}
          {bioMeta.college && (
            <div className="truncate">
              <span className="text-[var(--text-muted)]">出身：</span>
              <span className="text-[var(--text-primary)]">{bioMeta.college}</span>
            </div>
          )}
          {bioMeta.draft && (
            <div className="col-span-2 truncate">
              <span className="text-[var(--text-muted)]">选秀顺位：</span>
              <span className="text-[var(--accent-gold-hover)]">{bioMeta.draft}</span>
            </div>
          )}
          {bioMeta.build2k && (
            <div className="col-span-2 truncate">
              <span className="text-[var(--text-muted)]">2K27 模板：</span>
              <span className="text-[var(--text-secondary)] font-mono-code">{bioMeta.build2k}</span>
            </div>
          )}
        </div>
      )}

      {/* 历史年代真实统计基线 & 开源数据来源标签 */}
      {player.historicalBaseline && (
        <div className="rounded-xl bg-[var(--accent-gold-soft)]/28 border border-[var(--border-gold)]/55 px-3 py-2 space-y-1 text-[11px]">
          <div className="flex items-center justify-between gap-2">
            <span className="font-mono-code font-bold text-[var(--accent-gold-hover)]">
              {player.historicalBaseline.seasonLabel} {player.historicalBaseline.teamAbbr} 时代版 ·{' '}
              {player.historicalBaseline.age}岁
            </span>
            <span className="text-[9px] font-mono-code text-[var(--text-muted)] truncate">
              {player.historicalBaseline.dataSource}
            </span>
          </div>
          <div className="font-mono-code text-[10px] text-[var(--text-secondary)] tabular-nums">
            历史真实基线：{player.historicalBaseline.ppg}分 / {player.historicalBaseline.rpg}板 /{' '}
            {player.historicalBaseline.apg}助 · TS {player.historicalBaseline.tsPct}% · 3P{' '}
            {player.historicalBaseline.threePct}% · WAR {player.historicalBaseline.raptorWar}
          </div>
        </div>
      )}

      {/* 医疗伤病 + 实时体能状态条 */}
      <div className="rounded-xl bg-black/45 border border-white/10 p-3 space-y-2 text-xs">
        <div className="flex items-center justify-between gap-2">
          <span className="inline-flex items-center gap-1.5 font-medium">
            <HeartPulse
              className={cn(
                'w-3.5 h-3.5',
                player.injury
                  ? player.injury.playable
                    ? 'text-[#EAB33D]'
                    : 'text-[#F06060]'
                  : 'text-[#3FD085]'
              )}
            />
            {player.injury ? (
              <span className={player.injury.playable ? 'text-[#FDE68A]' : 'text-[#FCA5A5]'}>
                {player.injury.type}（余 {player.injury.gamesRemaining} 场
                {player.injury.playable ? ` · 带伤 -${player.injury.ovrPenalty} OVR` : ' · 伤停'}）
              </span>
            ) : (
              <span className="text-[#6EE7A8]">健康状态良好</span>
            )}
          </span>
          <span className="text-[10px] font-mono-code text-[var(--text-muted)]">
            耐操 {player.durability}
          </span>
        </div>

        <div>
          <div className="flex items-center justify-between text-[11px] mb-1">
            <span className="text-[var(--text-secondary)] inline-flex items-center gap-1">
              <Activity className="w-3 h-3 text-[var(--accent-gold)]" />
              体能储备（疲劳值 {player.fatigue}%）
            </span>
            <span
              className={cn(
                'font-mono-code font-semibold',
                energyPct >= 70
                  ? 'text-[#3FD085]'
                  : energyPct >= 45
                    ? 'text-[#EAB33D]'
                    : 'text-[#F06060]'
              )}
            >
              {energyPct}%
            </span>
          </div>
          <div className="h-1.5 rounded-full bg-white/10 overflow-hidden">
            <div
              className="h-full rounded-full transition-all"
              style={{
                width: `${energyPct}%`,
                backgroundColor:
                  energyPct >= 70 ? '#3FD085' : energyPct >= 45 ? '#EAB33D' : '#F06060',
              }}
            />
          </div>
        </div>
      </div>

      {/* 4 页签切换：概览 | 2K 徽章 | 体系合同 | 年代对比 */}
      <div className="grid grid-cols-4 p-0.5 rounded-lg bg-black/50 border border-white/10 text-[11px]">
        {(
          [
            { id: 'overview', label: '概览雷达' },
            { id: 'badges', label: `徽章(${player.traits.length})` },
            { id: 'fit', label: '体系合同' },
            { id: 'era', label: '年代对比' },
          ] as const
        ).map((tab) => (
          <button
            key={tab.id}
            type="button"
            onClick={() => setSubTab(tab.id)}
            className={cn(
              'h-8 rounded-md cursor-pointer transition-colors px-1 truncate',
              subTab === tab.id
                ? 'bg-[var(--accent-gold-soft)] text-[var(--accent-gold-hover)] font-semibold border border-[var(--border-gold)]/50'
                : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
            )}
          >
            {tab.label}
          </button>
        ))}
      </div>

      {/* ===== 子页签 1：概览与六维雷达 ===== */}
      {subTab === 'overview' && (
        <div className="space-y-3.5">
          <div className="grid grid-cols-2 gap-2">
            <div className="rounded-lg bg-black/45 border border-white/10 p-2.5">
              <div className="text-[11px] text-[var(--text-secondary)]">客观交易价值</div>
              <div className="font-display text-xl font-bold text-[var(--accent-gold-hover)] tabular-nums mt-0.5">
                {tradeValue} <span className="text-xs font-normal text-[var(--text-muted)]">/ 1000</span>
              </div>
            </div>
            <div className="rounded-lg bg-black/45 border border-white/10 p-2.5">
              <div className="text-[11px] text-[var(--text-secondary)]">
                当前 <Term id="morale">士气</Term>
              </div>
              <div className="font-display text-xl font-bold text-[var(--status-success)] tabular-nums mt-0.5">
                {player.morale} <span className="text-xs font-normal text-[var(--text-muted)]">/ 100</span>
              </div>
            </div>
          </div>

          <div className="rounded-xl bg-black/40 border border-white/10 p-3">
            <div className="text-xs font-semibold text-[var(--text-secondary)] mb-1">六维能力雷达</div>
            <PlayerRadarChart
              ratings={player.ratings}
              accentColor={team?.colors.primary ?? '#D4AF37'}
              height={190}
            />
          </div>

          <div className="grid grid-cols-5 gap-1.5 text-center">
            {[
              { k: '得分', v: player.stats.ppg },
              { k: '篮板', v: player.stats.rpg },
              { k: '助攻', v: player.stats.apg },
              { k: '命中%', v: `${player.stats.fgPct}%` },
              { k: '三分%', v: `${player.stats.tpPct}%` },
            ].map((item) => (
              <div key={item.k} className="rounded-md bg-black/45 border border-white/10 py-1.5">
                <div className="text-[10px] text-[var(--text-muted)]">{item.k}</div>
                <div className="font-display text-base font-semibold tabular-nums text-[var(--text-primary)]">
                  {item.v}
                </div>
              </div>
            ))}
          </div>

          {duoTeammate && (
            <div className="rounded-lg bg-[var(--accent-gold-soft)]/50 border border-[var(--border-gold)] p-3 text-xs">
              <div className="font-semibold text-[var(--accent-gold-hover)] mb-1">
                <Term id="dynamic-duo">Dynamic Duo</Term> · {player.dynamicDuoName}
              </div>
              <p className="text-[var(--text-secondary)] m-0">
                与{' '}
                <button
                  type="button"
                  onClick={() => onSelectTeammate(duoTeammate.id)}
                  className="text-[var(--text-primary)] underline decoration-dashed hover:text-[var(--accent-gold-hover)] cursor-pointer"
                >
                  {duoTeammate.name}
                </button>{' '}
                同场激活双向核心加成与 +1.0% 团队进攻效率。
              </p>
            </div>
          )}

          <p className="text-xs leading-relaxed text-[var(--text-secondary)] m-0">{player.bio}</p>

          {/* 生涯荣誉与跨赛季数据归档 */}
          <div className="rounded-xl bg-black/45 border border-white/10 p-3 space-y-2 text-xs">
            <div className="flex items-center justify-between">
              <span className="font-semibold text-[var(--accent-gold-hover)]">生涯荣誉与归档</span>
              <span className="font-mono-code text-[10px] text-[var(--text-secondary)]">
                💍 {player.rings ?? 0} 冠 · ⭐ {player.allStarAppearances ?? 0} 全明星 · 🏆{' '}
                {player.allNbaSelections ?? 0} 最佳阵
              </span>
            </div>
            {player.careerHistory && player.careerHistory.length > 0 ? (
              <div className="space-y-1">
                {player.careerHistory.map((h) => (
                  <div
                    key={`${h.seasonLabel}-${h.teamId}`}
                    className="flex items-center justify-between text-[11px] font-mono-code tabular-nums py-0.5 border-t border-white/5"
                  >
                    <span className="text-[var(--text-muted)]">
                      {h.seasonLabel} ({h.teamId} · {h.age}岁)
                    </span>
                    <span className="text-[var(--text-primary)]">
                      OVR {h.ovr} · {h.ppg}/{h.rpg}/{h.apg}
                    </span>
                  </div>
                ))}
              </div>
            ) : (
              <div className="text-[11px] text-[var(--text-muted)]">
                当前为本档首赛季，跨赛季结算后将自动归档逐年生涯履历。
              </div>
            )}
          </div>
        </div>
      )}

      {/* ===== 子页签 2：NBA 2K27 官方 40 徽章盾徽墙 + 14 分区标准半场热区图 + 倾向条 ===== */}
      {subTab === 'badges' && (
        <div className="space-y-3.5">
          {/* NBA 2K27 正统五阶梯金属盾徽体系 */}
          <div className="space-y-2.5">
            <div className="flex items-center justify-between gap-2 text-xs">
              <span className="font-semibold text-[var(--text-primary)] truncate">
                <Term id="player-traits">NBA 2K27 官方徽章</Term>（{player.traits.length} 枚）
              </span>
              <span className="text-[10px] text-[var(--text-muted)] shrink-0">
                40 官方徽章 · 五阶梯
              </span>
            </div>

            {/* 2K27 五阶梯计数条 */}
            {player.traits.length > 0 && (
              <div className="grid grid-cols-5 gap-1 text-center text-[10px] font-mono-code">
                {(
                  [
                    { tier: 'legend' as BadgeTier, label: '传奇', cls: 'text-[#FDA4AF] border-[#FB7185]/45 bg-[#DC2626]/18' },
                    { tier: 'hof' as BadgeTier, label: 'HOF', cls: 'text-[#E9D5FF] border-[#C084FC]/45 bg-[#7C3AED]/18' },
                    { tier: 'gold' as BadgeTier, label: '金牌', cls: 'text-[#F3D77A] border-[#D4AF37]/45 bg-[#D4AF37]/14' },
                    { tier: 'silver' as BadgeTier, label: '银牌', cls: 'text-slate-200 border-slate-300/35 bg-slate-300/12' },
                    { tier: 'bronze' as BadgeTier, label: '铜牌', cls: 'text-[#E5B07E] border-[#CD7F32]/40 bg-[#CD7F32]/14' },
                  ] as const
                ).map((item) => {
                  const cnt = player.traits.filter((t) => t.tier === item.tier).length;
                  return (
                    <div key={item.tier} className={cn('rounded-md border py-1', item.cls)}>
                      <div className="font-bold text-xs tabular-nums">{cnt}</div>
                      <div className="text-[9px] opacity-85">{item.label}</div>
                    </div>
                  );
                })}
              </div>
            )}

            {/* 官方五大分类筛选胶囊（终结 / 投射 / 组织 / 防守 / 篮板与全能） */}
            {player.traits.length > 0 && (
              <div className="flex flex-wrap gap-1 text-[10px]">
                {(
                  [
                    { id: 'all' as const, label: `全部 (${player.traits.length})` },
                    { id: 'finishing' as const, label: `终结 (${player.traits.filter((t) => t.category === 'finishing').length})` },
                    { id: 'shooting' as const, label: `投射 (${player.traits.filter((t) => t.category === 'shooting').length})` },
                    { id: 'playmaking' as const, label: `组织 (${player.traits.filter((t) => t.category === 'playmaking').length})` },
                    { id: 'defense' as const, label: `防守 (${player.traits.filter((t) => t.category === 'defense').length})` },
                    { id: 'rebounding' as const, label: `篮板/全能 (${player.traits.filter((t) => t.category === 'rebounding').length})` },
                  ] as const
                ).map((cat) => (
                  <button
                    key={cat.id}
                    type="button"
                    onClick={() => {
                      setBadgeCatFilter(cat.id);
                      setSelectedBadgeId(null);
                    }}
                    className={cn(
                      'px-2 py-0.5 rounded-md border cursor-pointer transition-colors',
                      badgeCatFilter === cat.id
                        ? 'bg-[var(--accent-gold-soft)] border-[var(--border-gold)] text-[var(--accent-gold-hover)] font-semibold'
                        : 'bg-black/35 border-white/10 text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                    )}
                  >
                    {cat.label}
                  </button>
                ))}
              </div>
            )}

            {player.traits.length > 0 ? (
              (() => {
                const visibleBadges = player.traits.filter(
                  (b) => badgeCatFilter === 'all' || b.category === badgeCatFilter
                );
                const activeBadge =
                  visibleBadges.find((b) => b.id === selectedBadgeId) ?? visibleBadges[0] ?? null;

                if (visibleBadges.length === 0) {
                  return (
                    <div className="rounded-lg bg-black/35 border border-white/8 p-4 text-center text-xs text-[var(--text-muted)]">
                      该分类下暂未解锁徽章，可通过老将导师制或赛季成长觉醒。
                    </div>
                  );
                }

                const canonicalActive = activeBadge
                  ? TRAIT_CATALOG[resolveCanonicalBadgeId(activeBadge.id)]
                  : undefined;

                return (
                  <div className="space-y-2.5">
                    {/* NBA 2K 金属六角盾徽矩阵墙（点选任意盾徽展开五阶梯数值详情） */}
                    <div className="grid grid-cols-3 gap-1.5">
                      {visibleBadges.map((badge) => {
                        const isSel = activeBadge?.id === badge.id;
                        const catInfo = BADGE_CATEGORY_LABELS[badge.category] ?? BADGE_CATEGORY_LABELS.defense;
                        return (
                          <button
                            key={badge.id}
                            type="button"
                            onClick={() => setSelectedBadgeId(badge.id)}
                            className={cn(
                              'rounded-xl px-1.5 py-2 border flex flex-col items-center text-center gap-1 transition-all cursor-pointer',
                              isSel
                                ? 'bg-white/[0.08] border-[var(--accent-gold)] shadow-[0_0_14px_rgba(212,175,55,0.2)]'
                                : 'bg-black/45 border-white/10 hover:border-white/25 hover:bg-white/[0.04]'
                            )}
                          >
                            <BadgeEmblem2K
                              badgeId={badge.id}
                              tier={badge.tier}
                              category={badge.category}
                              size="md"
                            />
                            <div className="text-[11px] font-semibold text-[var(--text-primary)] leading-tight truncate w-full">
                              {badge.name}
                            </div>
                            <div
                              className="text-[9px] font-mono-code truncate w-full"
                              style={{ color: catInfo.color }}
                            >
                              {BADGE_TIER_LABELS[badge.tier].short} · {catInfo.zh}
                            </div>
                          </button>
                        );
                      })}
                    </div>

                    {/* 选中徽章的 NBA 2K 五阶梯详细档案卡 */}
                    {activeBadge && (
                      <div className="rounded-xl bg-black/55 border border-[var(--border-gold)]/45 p-3 space-y-2">
                        <div className="flex items-start gap-2.5">
                          <BadgeEmblem2K
                            badgeId={activeBadge.id}
                            tier={activeBadge.tier}
                            category={activeBadge.category}
                            size="lg"
                          />
                          <div className="min-w-0 flex-1 space-y-1">
                            <div className="flex items-center justify-between gap-1.5">
                              <span className="text-sm font-bold text-[var(--text-primary)] truncate">
                                {activeBadge.name}
                              </span>
                              <span
                                className={cn(
                                  'text-[10px] px-1.5 py-0.5 rounded border font-semibold shrink-0',
                                  BADGE_TIER_STYLE[activeBadge.tier].badgeCls
                                )}
                              >
                                {BADGE_TIER_STYLE[activeBadge.tier].label}
                              </span>
                            </div>
                            <div className="text-[10px] font-mono-code text-[var(--text-muted)]">
                              {activeBadge.englishName} ·{' '}
                              {(BADGE_CATEGORY_LABELS[activeBadge.category] ?? BADGE_CATEGORY_LABELS.defense).en}
                            </div>
                            <p className="text-[11px] text-[var(--text-secondary)] leading-snug m-0">
                              {activeBadge.summary}
                            </p>
                          </div>
                        </div>

                        {/* 五阶梯进度阶梯条（高亮当前所处阶梯） */}
                        <div className="grid grid-cols-5 gap-1 pt-0.5">
                          {TIER_LADDER_ORDER.map((t, idx) => {
                            const curIdx = TIER_LADDER_ORDER.indexOf(activeBadge.tier);
                            const reached = idx <= curIdx;
                            const isCur = idx === curIdx;
                            return (
                              <div
                                key={t}
                                className={cn(
                                  'rounded px-1 py-0.5 text-center text-[9px] font-mono-code border',
                                  isCur
                                    ? cn(BADGE_TIER_STYLE[t].badgeCls, 'font-bold')
                                    : reached
                                      ? 'bg-white/10 border-white/20 text-[var(--text-primary)]'
                                      : 'bg-black/35 border-white/8 text-[var(--text-muted)] opacity-55'
                                )}
                              >
                                {BADGE_TIER_LABELS[t].short}
                              </div>
                            );
                          })}
                        </div>

                        {/* 当前阶梯真实引擎数值效果（严格随铜/银/金/HOF/传奇倍率动态变化） */}
                        <div className="text-[11px] font-mono-code text-[var(--accent-gold-hover)] bg-white/[0.04] border border-white/8 rounded-lg px-2.5 py-1.5 leading-relaxed">
                          当前阶梯实效：{getBadgeEffectiveText(activeBadge)}
                        </div>
                        {(activeBadge.unlockRequirement ?? canonicalActive?.unlockRequirement) && (
                          <div className="text-[10px] text-[var(--text-muted)] font-mono-code">
                            2K 解锁门槛：{activeBadge.unlockRequirement ?? canonicalActive?.unlockRequirement}
                          </div>
                        )}
                      </div>
                    )}
                  </div>
                );
              })()
            ) : (
              <div className="rounded-lg bg-black/35 border border-white/8 p-4 text-center text-xs text-[var(--text-muted)]">
                该轮换球员暂无标志性徽章，随比赛历练与潜力兑现可觉醒。
              </div>
            )}
          </div>

          {/* 14 分区标准 NBA 半场投篮热区图（严格对标真实 NBA 半场几何与实时命中率） */}
          <div className="rounded-xl bg-black/45 border border-white/10 p-3 space-y-2">
            <div className="flex items-center justify-between gap-2 text-xs">
              <span className="font-semibold text-[var(--text-primary)]">
                进攻投篮热区（14 分区标准半场）
              </span>
              <span className="text-[10px] text-[var(--text-muted)] shrink-0">
                红热 +2.0%–2.2% · 蓝冷 -2.4%
              </span>
            </div>
            <HalfCourtHotZones
              player={player}
              teamAbbr={team?.abbr}
              teamName={team?.name}
              teamPrimaryHex={team?.colors.primary}
            />
          </div>

          {/* 进攻倾向条 */}
          <div className="rounded-xl bg-black/45 border border-white/10 p-3 space-y-2 text-xs">
            <div className="font-semibold text-[var(--text-primary)]">比赛决策倾向（Tendencies）</div>
            {[
              { label: '突破攻框倾向', val: player.tendencies.drivePct },
              { label: '外线三分倾向', val: player.tendencies.threePtPct },
              { label: '传导组织倾向', val: player.tendencies.passPct },
              { label: '造杀伤罚球倾向', val: player.tendencies.drawFoulPct },
            ].map((t) => (
              <div key={t.label}>
                <div className="flex justify-between text-[11px] mb-0.5">
                  <span className="text-[var(--text-secondary)]">{t.label}</span>
                  <span className="font-mono-code text-[var(--text-primary)]">{t.val}</span>
                </div>
                <div className="h-1.5 rounded-full bg-white/10 overflow-hidden">
                  <div
                    className="h-full rounded-full bg-[var(--accent-gold)]"
                    style={{ width: `${t.val}%` }}
                  />
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* ===== 子页签 3：战术体系熟练度 + CBA 合同明细 ===== */}
      {subTab === 'fit' && (
        <div className="space-y-3.5">
          <div className="rounded-xl bg-black/45 border border-white/10 p-3 space-y-2 text-xs">
            <div className="flex items-center justify-between">
              <span className="font-semibold text-[var(--text-primary)]">各进攻体系熟练度（System Fit）</span>
              <span className="text-[10px] text-[var(--accent-gold-hover)]">高亮为当前球队体系</span>
            </div>
            {(Object.keys(OFFENSE_SCHEME_LABELS) as OffenseScheme[]).map((scheme) => {
              const score = player.systemProficiency?.[scheme] ?? 78;
              const isCurrent = team?.tactics.offenseScheme === scheme;
              return (
                <div
                  key={scheme}
                  className={cn(
                    'rounded-lg px-2 py-1.5',
                    isCurrent && 'bg-[var(--accent-gold-soft)] border border-[var(--border-gold)]/50'
                  )}
                >
                  <div className="flex justify-between text-[11px] mb-0.5">
                    <span className={isCurrent ? 'text-[var(--accent-gold-hover)] font-semibold' : 'text-[var(--text-secondary)]'}>
                      {OFFENSE_SCHEME_LABELS[scheme]}
                    </span>
                    <span className="font-mono-code font-semibold text-[var(--text-primary)]">
                      {score}
                    </span>
                  </div>
                  <div className="h-1.5 rounded-full bg-white/10 overflow-hidden">
                    <div
                      className="h-full rounded-full"
                      style={{
                        width: `${score}%`,
                        backgroundColor:
                          score >= 88 ? '#3FD085' : score >= 78 ? '#D4AF37' : '#EAB33D',
                      }}
                    />
                  </div>
                </div>
              );
            })}
          </div>

          <div className="rounded-xl bg-black/45 border border-white/10 p-3 space-y-2 text-xs">
            <div className="font-semibold text-[var(--text-primary)]">合同与劳资条款</div>
            <div className="flex items-center justify-between text-[var(--text-secondary)]">
              <span>本季年薪 / 剩余年限</span>
              <span className="font-mono-code text-[var(--text-primary)] tabular-nums">
                {formatMoney(player.contract.currentSalary)} · {player.contract.yearsRemaining} 年
              </span>
            </div>
            <div className="flex items-center justify-between text-[var(--text-secondary)]">
              <span>续约权利</span>
              <span className="text-[var(--text-primary)]">
                {player.contract.birdRights === 'none' ? (
                  '新秀/无鸟权'
                ) : (
                  <Term id={birdTermId}>{birdLabel}</Term>
                )}
              </span>
            </div>
            <div className="flex flex-wrap gap-1.5 pt-1">
              {player.contract.noTradeClause && (
                <span className="px-2 py-0.5 rounded bg-[#EB5E5E]/15 border border-[#EB5E5E]/40 text-[#F69494]">
                  <Term id="no-trade-clause">交易否决权 NTC</Term>
                </span>
              )}
              {player.contract.tradeKickerPct ? (
                <span className="px-2 py-0.5 rounded bg-[var(--accent-gold-soft)] border border-[var(--border-gold)] text-[var(--accent-gold-hover)]">
                  <Term id="trade-kicker">交易保证金 {player.contract.tradeKickerPct}%</Term>
                </span>
              ) : null}
              {player.contract.isOneYearBirdConsent && (
                <span className="px-2 py-0.5 rounded bg-[#E0A938]/15 border border-[#E0A938]/40 text-[#F3CA73]">
                  <Term id="one-year-bird-consent">一年伯德条款限制</Term>
                </span>
              )}
              {player.contract.isRFA && (
                <span className="px-2 py-0.5 rounded bg-[#5896F7]/15 border border-[#5896F7]/35 text-[#8AB4FA]">
                  期满 <Term id="restricted-free-agent">RFA</Term>（可开 <Term id="qualifying-offer">QO</Term>）
                </span>
              )}
            </div>
          </div>
        </div>
      )}
      {/* ===== 子页签 4：跨年代版本对比（如 10热火 / 15骑士 / 18湖人 / 26费城 詹姆斯） ===== */}
      {subTab === 'era' && (
        <CrossEraComparePanel
          englishName={player.englishName}
          playerNameZh={player.name}
          currentPlayer={player}
          currentSeasonYear={league.seasonYear}
        />
      )}
    </div>
  );
};
const LegendPanelContent: React.FC<{ legendId: string }> = React.memo(({ legendId }) => {
  const legend = HISTORICAL_PLAYERS.find((l) => l.id === legendId);
  if (!legend) return <p className="text-sm text-[var(--text-secondary)]">未找到名宿档案</p>;
  const legendCardData = buildCardDataFromLegend(legend);

  return (
    <div className="space-y-4">
      <PlayerCardShowcaseWidget data={legendCardData} />

      <div className="grid grid-cols-4 gap-1.5 text-center">
        {[
          { k: '总冠军', v: legend.championships },
          { k: 'MVP', v: legend.mvps },
          { k: 'FMVP', v: legend.fmvps },
          { k: '全明星', v: legend.allStars },
        ].map((item) => (
          <div key={item.k} className="rounded-md bg-black/45 border border-white/10 py-2">
            <div className="text-[10px] text-[var(--text-muted)]">{item.k}</div>
            <div className="font-display text-lg font-bold text-[var(--accent-gold-hover)] tabular-nums">
              {item.v}
            </div>
          </div>
        ))}
      </div>

      <div className="grid grid-cols-3 gap-2 text-center">
        {[
          { k: '生涯场均得分', v: legend.careerPpg.toFixed(1) },
          { k: '生涯场均篮板', v: legend.careerRpg.toFixed(1) },
          { k: '生涯场均助攻', v: legend.careerApg.toFixed(1) },
        ].map((s) => (
          <div key={s.k} className="rounded-md bg-black/45 border border-white/10 py-2">
            <div className="text-[10px] text-[var(--text-muted)]">{s.k}</div>
            <div className="font-display text-lg font-semibold text-[var(--text-primary)] tabular-nums">
              {s.v}
            </div>
          </div>
        ))}
      </div>

      <div className="rounded-xl bg-black/40 border border-white/10 p-3">
        <div className="text-xs font-semibold text-[var(--text-secondary)] mb-1">巅峰六维能力雷达</div>
        <PlayerRadarChart ratings={legend.ratings} accentColor="#D4AF37" height={195} />
      </div>

      <div className="rounded-lg bg-[var(--accent-gold-soft)]/50 border border-[var(--border-gold)] p-3 text-xs">
        <div className="font-semibold text-[var(--accent-gold-hover)] mb-1">荣誉里程碑</div>
        <div className="text-[var(--text-primary)]">{legend.accoladesSummary}</div>
      </div>

      <div>
        <div className="text-xs font-semibold text-[var(--text-secondary)] mb-1.5">
          标志性 <Term id="player-traits">球员特质</Term>
        </div>
        <div className="flex flex-wrap gap-1.5">
          {legend.signatureTraits.map((t) => (
            <span
              key={t}
              className="px-2 py-0.5 rounded bg-white/[0.06] border border-white/15 text-xs text-[var(--text-primary)]"
            >
              {t}
            </span>
          ))}
        </div>
      </div>

      <p className="text-xs leading-6 text-[var(--text-secondary)] m-0">{legend.scoutingBio}</p>

      {/* 名宿跨年代赛季版本对比（1979–2019 真实单季档案） */}
      <CrossEraComparePanel
        englishName={legend.englishName}
        playerNameZh={legend.name}
      />

      <div className="text-[11px] text-[var(--text-muted)] pt-2 border-t border-white/10">
        效力球队：{legend.teamsPlayed.join(' → ')}
      </div>
    </div>
  );
});

/* ================= 4. 球队概况视图 ================= */
const TeamPanelContent: React.FC<{
  teamId: string;
  onSelectPlayer: (id: string) => void;
}> = ({ teamId, onSelectPlayer }) => {
  const league = useGameStore((s) => s.league);
  const team = league.teams[teamId];
  if (!team) return null;
  const payroll = getTeamPayroll(teamId, league);
  const tier = getCapTier(payroll, league.capRules);
  const tierInfo = getCapTierLabel(tier);
  const roster = Object.values(league.players)
    .filter((p) => p.teamId === teamId)
    .sort((a, b) => b.ovr - a.ovr);

  return (
    <div className="space-y-4">
      <div className="flex items-start gap-3">
        <TeamLogo
          abbr={team.abbr}
          name={`${team.city}${team.name}`}
          primaryColor={team.colors.primary}
          size="lg"
        />
        <div className="min-w-0">
          <div className="flex items-center gap-2 text-xs text-[var(--text-secondary)]">
            <span>
              {team.conference === 'East' ? '东部' : '西部'} · {team.arena}
            </span>
          </div>
          <h2 className="font-display text-2xl font-bold text-[var(--text-primary)] mt-0.5">
            {team.city}
            {team.name}
          </h2>
          <p className="text-xs text-[var(--text-muted)]">
            主帅：{team.coach.name}（{team.coach.specialtyLabel}） · 队史 {team.championships} 冠
          </p>
        </div>
      </div>

      <div className="grid grid-cols-2 gap-2 text-xs">
        <div className="rounded-lg bg-black/45 border border-white/10 p-2.5">
          <div className="text-[var(--text-muted)]">当前战绩</div>
          <div className="font-display text-xl font-bold tabular-nums text-[var(--text-primary)]">
            {team.wins} 胜 - {team.losses} 负
          </div>
        </div>
        <div className="rounded-lg bg-black/45 border border-white/10 p-2.5">
          <div className="text-[var(--text-muted)]">总薪资状态</div>
          <div className="font-display text-lg font-bold tabular-nums text-[var(--accent-gold-hover)]">
            {formatMoney(payroll)}
          </div>
          <div className="text-[11px] text-[var(--text-secondary)]">
            <Term id={tierInfo.glossaryId}>{tierInfo.label}</Term>
          </div>
        </div>
      </div>

      <p className="text-xs leading-6 text-[var(--text-secondary)] m-0">{team.franchiseSummary}</p>

      <div>
        <div className="text-xs font-semibold text-[var(--text-secondary)] mb-2">核心轮换阵容</div>
        <div className="space-y-1.5">
          {roster.slice(0, 6).map((p) => (
            <button
              key={p.id}
              type="button"
              onClick={() => onSelectPlayer(p.id)}
              className="w-full flex items-center justify-between rounded-md bg-black/45 border border-white/10 px-2.5 py-2 text-xs hover:border-[var(--border-gold)] transition-colors cursor-pointer"
            >
              <span className="flex items-center gap-2 font-medium text-[var(--text-primary)] min-w-0">
                <PlayerAvatar
                  name={p.name}
                  englishName={p.englishName}
                  position={p.position}
                  jersey={p.jersey}
                  ovr={p.ovr}
                  accentColor={team.colors.primary}
                  size="xs"
                />
                <span className="truncate">
                  {p.name}{' '}
                  <span className="text-[var(--text-muted)] font-normal">({p.position})</span>
                </span>
              </span>
              <span className="flex items-center gap-2 tabular-nums">
                <span className="text-[var(--text-secondary)]">
                  {formatMoney(p.contract.currentSalary)}
                </span>
                <span className="font-display font-bold text-[var(--accent-gold)] text-sm">
                  {p.ovr}
                </span>
              </span>
            </button>
          ))}
        </div>
      </div>
    </div>
  );
};

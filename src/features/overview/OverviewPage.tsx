import React, { useEffect, useMemo, useState } from 'react';
import {
  ArrowRight,
  Award,
  ChevronDown,
  ChevronUp,
  Flame,
  Mail,
  Radio,
  Receipt,
  ShieldCheck,
  Sparkles,
  Target,
  Trophy,
  Zap,
} from 'lucide-react';
import { evaluatePlayerValue, formatMoney, getTeamPayroll, type Position } from '@/domain';
import { HISTORICAL_PLAYERS, HISTORICAL_PLAYERS_BY_TEAM } from '@/data/historicalPlayers';
import { getEraRulesProfile } from '@/engine/eraRules';
import { useGameStore } from '@/store/useGameStore';
import { SalaryCapBar } from '@/components/charts/SalaryCapBar';
import { Term } from '@/components/glossary/Term';
import { Button } from '@/components/primitives/Button';
import { TeamLogo } from '@/components/visuals/TeamLogo';
import { PlayerAvatar } from '@/components/visuals/PlayerAvatar';
import { PlayerCard2K, PlayerCardInspectorModal } from '@/components/visuals/PlayerCard2K';
import {
  buildCardDataFromPlayer,
  type UnifiedPlayerCardData,
} from '@/components/visuals/playerCardTheme';

const DIRECTION_LABEL: Record<string, string> = {
  contender: '争冠窗口期',
  playoff: '季后赛竞争',
  retool: '阵容重塑期',
  rebuild: '年轻重建期',
};

let rapierPrefetchedFromOverview = false;
const prefetchRapierOnIntent = () => {
  if (rapierPrefetchedFromOverview) return;
  rapierPrefetchedFromOverview = true;
  void import('@/engine/rapierPhysicsWorld').then((m) => m.ensureRapierReady());
};

/**
 * 次世代 2K27 总经理中枢首页（告别传统后台卡片堆砌）
 * - 顶部电影感赛事海报舞台（球队光环 + 下一场焦点对决 + 双模拟模式直启入口）
 * - 核心球员球衣盾牌卡片 + 薪资帽四档红线（全部标注 <Term>）+ 队史名宿长廊
 */
export const OverviewPage: React.FC = () => {
  const league = useGameStore((s) => s.league);
  const openPlayer = useGameStore((s) => s.openPlayer);
  const openLegend = useGameStore((s) => s.openLegend);
  const acceptJobOffer = useGameStore((s) => s.acceptJobOffer);
  const openTeam = useGameStore((s) => s.openTeam);
  const setRoute = useGameStore((s) => s.setRoute);
  const launchSimCast = useGameStore((s) => s.launchSimCast);
  const runQuickSim = useGameStore((s) => s.runQuickSim);
  const resolveInboxAction = useGameStore((s) => s.resolveInboxAction);
  const advanceToPlayoffs = useGameStore((s) => s.advanceToPlayoffs);
  const simProgress = useGameStore((s) => s.simProgress);

  const [ledgerOpen, setLedgerOpen] = useState(false);
  const [inboxExpanded, setInboxExpanded] = useState(false);
  const [inspectedCard, setInspectedCard] = useState<UnifiedPlayerCardData | null>(null);
  const [confirmPlayoffsSim, setConfirmPlayoffsSim] = useState(false);

  useEffect(() => {
    if (!confirmPlayoffsSim) return;
    const timer = window.setTimeout(() => setConfirmPlayoffsSim(false), 3000);
    return () => window.clearTimeout(timer);
  }, [confirmPlayoffsSim]);

  const team = league.teams[league.userTeamId];
  const eraRules = useMemo(() => getEraRulesProfile(league.seasonYear), [league.seasonYear]);
  const payroll = useMemo(() => getTeamPayroll(team.id, league), [league, team.id]);

  const roster = useMemo(
    () =>
      Object.values(league.players)
        .filter((p) => p.teamId === team.id)
        .sort((a, b) => b.ovr - a.ovr),
    [league.players, team.id]
  );

  // 真实解析球队 tactics.startingLineup（PG/SG/SF/PF/C），缺失槽位时按 OVR 补齐，绝不误用 roster.slice(0,5)
  const startingFive = useMemo(() => {
    const slots: Position[] = ['PG', 'SG', 'SF', 'PF', 'C'];
    const lineup = team.tactics.startingLineup;
    const picked: Array<{ slot: Position; player: (typeof roster)[number] }> = [];
    const usedIds = new Set<string>();
    for (const slot of slots) {
      const pid = lineup?.[slot];
      const found = pid ? league.players[pid] : undefined;
      if (found && found.teamId === team.id && !usedIds.has(found.id)) {
        picked.push({ slot, player: found });
        usedIds.add(found.id);
      }
    }
    const missingSlots = slots.filter((sl) => !picked.some((x) => x.slot === sl));
    const fallbackPool = roster.filter((p) => !usedIds.has(p.id));
    for (let i = 0; i < missingSlots.length && i < fallbackPool.length; i++) {
      picked.push({ slot: missingSlots[i], player: fallbackPool[i] });
    }
    const orderIdx = (s: Position) => slots.indexOf(s);
    return picked.sort((a, b) => orderIdx(a.slot) - orderIdx(b.slot));
  }, [team.tactics.startingLineup, team.id, league.players, roster]);

  const starterCardEntries = useMemo(
    () =>
      startingFive.map(({ slot, player }) => ({
        slot,
        player,
        tv: evaluatePlayerValue(player, league.capRules.salaryCap),
        cardData: buildCardDataFromPlayer(
          player,
          team,
          league.capRules.seasonLabel,
          `${formatMoney(player.contract.currentSalary)} · ${player.contract.yearsRemaining}年`
        ),
      })),
    [startingFive, team, league.capRules.salaryCap, league.capRules.seasonLabel]
  );

  const dynamicDuoPair = useMemo(() => {
    const first = roster.find(
      (p) => p.dynamicDuoWith && league.players[p.dynamicDuoWith]?.teamId === team.id
    );
    if (!first || !first.dynamicDuoWith) return null;
    return { a: first, b: league.players[first.dynamicDuoWith] };
  }, [roster, league.players, team.id]);

  const franchiseLegends = useMemo(
    () => (HISTORICAL_PLAYERS_BY_TEAM[team.id] ?? []).slice(0, 7),
    [team.id]
  );

  const nextGame =
    league.phase === 'REGULAR_SEASON'
      ? league.schedule.find((g) => g.status === 'upcoming')
      : undefined;
  const opponentTeam = nextGame
    ? league.teams[nextGame.homeTeamId === team.id ? nextGame.awayTeamId : nextGame.homeTeamId]
    : undefined;
  const oppStar = useMemo(() => {
    if (!opponentTeam) return undefined;
    return Object.values(league.players)
      .filter((p) => p.teamId === opponentTeam.id)
      .sort((a, b) => b.ovr - a.ovr)[0];
  }, [opponentTeam, league.players]);

  // 未来 5 赛季薪资账本与累进奢侈税测算（严格计入 Cap Hold 与每季延伸死钱 deadCapSchedule，与上方 SalaryCapBar 口径 100% 一致！）
  const multiYearLedger = useMemo(() => {
    const startYear = league.seasonYear - 1; // 如 2026 对应 2026-27
    const years = Array.from({ length: 5 }, (_, idx) => {
      const y = startYear + idx;
      const growth = Math.pow(1.07, idx);
      const cap = Math.round(league.capRules.salaryCap * growth);
      const taxLine = Math.round(league.capRules.luxuryTax * growth);
      const activeSal = roster.reduce(
        (sum, p) => sum + (p.contract.annualSalaries[idx] ?? 0),
        0
      );
      const capHoldAndDead =
        (idx === 0 ? team.capHoldsTotal : 0) +
        (team.deadCapSchedule?.[idx] ?? (idx === 0 ? (team.deadCapTotal ?? 0) : 0));
      const committed = activeSal + capHoldAndDead;
      const overTax = Math.max(0, committed - taxLine);
      // NBA 累进奢侈税阶梯估算（按当季工资帽等比例缩放档位宽度，适配 1984–2036 所有时代！）
      let taxBill = 0;
      if (overTax > 0) {
        const bracketStep = Math.max(250_000, Math.round(cap * (5_000_000 / 164_961_000)));
        const b1 = Math.min(overTax, bracketStep);
        const b2 = Math.min(Math.max(0, overTax - bracketStep), bracketStep);
        const b3 = Math.min(Math.max(0, overTax - bracketStep * 2), bracketStep);
        const b4 = Math.max(0, overTax - bracketStep * 3);
        taxBill = Math.round(b1 * 1.5 + b2 * 1.75 + b3 * 2.5 + b4 * 3.25);
      }
      return {
        idx,
        label: `${y}–${String(y + 1).slice(-2)}`,
        cap,
        taxLine,
        capHoldAndDead,
        committed,
        taxBill,
      };
    });
    return years;
  }, [league.seasonYear, league.capRules, roster, team.capHoldsTotal, team.deadCapTotal, team.deadCapSchedule]);

  return (
    <div className="space-y-4">
      {/* 0. 董事会解雇与东山再起邀约横幅（当 GM 信任跌破 15 正式下课时触发！） */}
      {league.gmFired && (
        <section className="gm-panel p-5 border-[#EB5E5E]/70 bg-[#EB5E5E]/10 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="font-display text-xl font-bold text-[#FCA5A5]">
                💥 董事会正式解雇通知 · {team.city}{team.name} 已终止你的总经理合同
              </h2>
              <p className="text-xs text-[var(--text-secondary)] mt-0.5 m-0">
                你的 GM 信任度跌至 {team.gmTrust}（触及解雇红线）。以下 3 支求贤若渴的球队向你发出邀约，请选择新东家东山再起：
              </p>
            </div>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
            {(league.jobOffers ?? []).map((tid) => {
              const offerTeam = league.teams[tid];
              if (!offerTeam) return null;
              return (
                <button
                  key={tid}
                  type="button"
                  onClick={() => acceptJobOffer(tid)}
                  className="rounded-xl px-4 py-3 bg-black/55 border border-white/15 hover:border-[var(--accent-gold)] text-left cursor-pointer transition-colors"
                >
                  <div className="font-display text-base font-bold text-[var(--text-primary)]">
                    接手 {offerTeam.city}{offerTeam.name}
                  </div>
                  <div className="text-[11px] text-[var(--text-secondary)] mt-0.5">
                    上季战绩 {offerTeam.wins}胜-{offerTeam.losses}负 · 初始信任 65
                  </div>
                </button>
              );
            })}
          </div>
        </section>
      )}

      {/* 1. 电影感赛事主舞台（Hero Matchday Stage） */}
      <section className="relative rounded-2xl overflow-hidden border border-white/12 bg-[#0B0F1A]/85 backdrop-blur-xl shadow-[0_24px_60px_rgba(0,0,0,0.55)]">
        {/* 球队动态聚光灯背光 */}
        <div
          className="absolute inset-0 pointer-events-none"
          style={{
            background: `radial-gradient(ellipse at 14% 20%, ${team.colors.softTint} 0%, transparent 55%), radial-gradient(ellipse at 86% 80%, rgba(212,175,55,0.14) 0%, transparent 52%)`,
          }}
        />
        <div className="relative p-5 lg:p-6 grid grid-cols-1 lg:grid-cols-12 gap-5 items-center">
          {/* 左侧 7 列：球队王朝名片 */}
          <div className="lg:col-span-7 space-y-3">
            <div className="flex flex-wrap items-center gap-2 text-[11px] font-mono-code tracking-wider uppercase text-[var(--accent-gold-hover)]">
              <span
                className="px-2 py-0.5 rounded-full font-bold border"
                style={{
                  backgroundColor: team.colors.softTint,
                  borderColor: team.colors.primary,
                  color: 'var(--text-primary)',
                }}
              >
                {team.abbr} · {league.capRules.seasonLabel}
              </span>
              <span>{team.arena}</span>
              <span>·</span>
              <span>{DIRECTION_LABEL[team.direction]}</span>
            </div>

            <div className="flex items-center gap-3.5 flex-wrap">
              <TeamLogo
                abbr={team.abbr}
                name={`${team.city}${team.name}`}
                primaryColor={team.colors.primary}
                size="xl"
              />
              <div className="flex items-baseline gap-3 flex-wrap">
                <h1 className="font-editorial text-4xl lg:text-5xl font-semibold text-[var(--text-primary)] m-0 leading-none">
                  {team.city}
                  {team.name}
                </h1>
                <span className="font-display text-2xl font-bold text-[var(--accent-gold)] tabular-nums">
                  {team.wins}W – {team.losses}L
                </span>
              </div>
            </div>

            <p className="text-xs sm:text-sm leading-relaxed text-[var(--text-secondary)] max-w-2xl m-0">
              {team.franchiseSummary}
            </p>

            {/* 当前年代规则引擎徽标条（NBA 2K MyNBA Eras 规则实时生效可视化） */}
            <div className="flex flex-wrap items-center gap-1.5 pt-0.5">
              <span
                title={eraRules.summary}
                className="px-2 py-0.5 rounded-md text-[10px] font-mono-code font-bold bg-black/55 border border-[var(--border-gold)]/55 text-[var(--accent-gold-hover)]"
              >
                时代规则 · {eraRules.eraNameZh}
              </span>
              {eraRules.ruleChips.map((chip) => (
                <span
                  key={chip.label}
                  title={chip.detail}
                  className={`px-2 py-0.5 rounded-md text-[10px] font-mono-code border ${
                    chip.tone === 'red'
                      ? 'bg-[#EB5E5E]/14 border-[#EB5E5E]/35 text-[#FCA5A5]'
                      : chip.tone === 'green'
                        ? 'bg-[#3FD085]/14 border-[#3FD085]/35 text-[#6EE7A8]'
                        : chip.tone === 'blue'
                          ? 'bg-[#5896F7]/14 border-[#5896F7]/35 text-[#93C5FD]'
                          : 'bg-[var(--accent-gold-soft)]/45 border-[var(--border-gold)]/45 text-[var(--accent-gold-hover)]'
                  }`}
                >
                  {chip.label}
                </span>
              ))}
            </div>

            {/* 悬浮胶囊 KPI 标尺 */}
            <div className="flex flex-wrap items-center gap-2.5 pt-1">
              <div className="px-3 py-1.5 rounded-xl bg-black/45 border border-white/10 flex items-center gap-2 text-xs">
                <Flame className="w-3.5 h-3.5 text-[var(--status-success)]" />
                <span className="text-[var(--text-secondary)]">
                  <Term id="team-chemistry">化学反应</Term>
                </span>
                <strong className="font-display text-base text-[var(--status-success)] tabular-nums">
                  {team.chemistry}
                </strong>
              </div>
              <div className="px-3 py-1.5 rounded-xl bg-black/45 border border-white/10 flex items-center gap-2 text-xs">
                <ShieldCheck className="w-3.5 h-3.5 text-[var(--accent-gold)]" />
                <span className="text-[var(--text-secondary)]">
                  <Term id="gm-trust">GM 信任</Term>
                </span>
                <strong className="font-display text-base text-[var(--accent-gold)] tabular-nums">
                  {team.gmTrust}
                </strong>
              </div>
              <button
                type="button"
                onClick={() => openTeam(team.id)}
                className="px-3 py-1.5 rounded-xl bg-white/[0.04] hover:bg-white/[0.09] border border-white/10 text-xs text-[var(--text-primary)] cursor-pointer transition-colors"
              >
                查看队史 {team.championships} 冠档案 →
              </button>
              <button
                type="button"
                onClick={() => setRoute('trade')}
                className="px-3 py-1.5 rounded-xl bg-[var(--accent-gold-soft)] hover:bg-[var(--accent-gold)]/25 border border-[var(--border-gold)] text-xs text-[var(--accent-gold-hover)] font-medium cursor-pointer transition-colors"
              >
                交易中心 <ArrowRight className="w-3 h-3 inline ml-0.5" />
              </button>
            </div>
          </div>

          {/* 右侧 5 列：下一场焦点对决海报卡片（双模拟模式直启） */}
          <div className="lg:col-span-5">
            {nextGame && opponentTeam ? (
              <div className="rounded-2xl bg-[#070A12]/88 border border-[var(--border-gold)]/45 p-4 space-y-3 shadow-[0_12px_36px_rgba(0,0,0,0.5)]">
                <div className="flex items-center justify-between text-[11px]">
                  <span className="font-mono-code text-[var(--accent-gold)] uppercase tracking-wider">
                    NEXT MATCHUP · {nextGame.date}
                  </span>
                  <span className="text-[var(--text-muted)]">{nextGame.note}</span>
                </div>

                {/* 球星对位海报 */}
                <div className="grid grid-cols-11 items-center gap-2 py-1">
                  <div className="col-span-5 flex items-center gap-2.5 text-left min-w-0">
                    {roster[0] && (
                      <button
                        type="button"
                        onClick={() => openPlayer(roster[0].id)}
                        className="shrink-0 cursor-pointer rounded-xl hover:scale-[1.03] transition-transform"
                        title={`查看 ${roster[0].name} 详档`}
                      >
                        <PlayerAvatar
                          name={roster[0].name}
                          englishName={roster[0].englishName}
                          position={roster[0].position}
                          jersey={roster[0].jersey}
                          ovr={roster[0].ovr}
                          accentColor={team.colors.primary}
                          size="md"
                        />
                      </button>
                    )}
                    <div className="min-w-0">
                      <button
                        type="button"
                        onClick={() => openTeam(team.id)}
                        className="flex items-center gap-1 text-[11px] text-[var(--text-muted)] hover:text-[var(--text-primary)] cursor-pointer transition-colors"
                      >
                        <TeamLogo abbr={team.abbr} primaryColor={team.colors.primary} size="xs" />
                        <span className="truncate">{team.name} ({team.wins}-{team.losses})</span>
                      </button>
                      {roster[0] ? (
                        <button
                          type="button"
                          onClick={() => openPlayer(roster[0].id)}
                          className="block max-w-full font-semibold text-sm text-[var(--text-primary)] hover:text-[var(--accent-gold-hover)] truncate cursor-pointer transition-colors"
                        >
                          {roster[0].name}
                        </button>
                      ) : null}
                      <div className="font-display text-2xl font-extrabold text-[var(--accent-gold)] leading-none mt-0.5">
                        OVR {roster[0]?.ovr}
                      </div>
                    </div>
                  </div>
                  <div className="col-span-1 text-center font-editorial italic text-lg text-[var(--accent-gold)]">
                    VS
                  </div>
                  <div className="col-span-5 flex items-center justify-end gap-2.5 text-right min-w-0">
                    <div className="min-w-0">
                      <button
                        type="button"
                        onClick={() => openTeam(opponentTeam.id)}
                        className="flex items-center justify-end gap-1 w-full text-[11px] text-[var(--text-muted)] hover:text-[var(--text-primary)] cursor-pointer transition-colors"
                      >
                        <span className="truncate">{opponentTeam.name} ({opponentTeam.wins}-{opponentTeam.losses})</span>
                        <TeamLogo abbr={opponentTeam.abbr} primaryColor={opponentTeam.colors.primary} size="xs" />
                      </button>
                      {oppStar ? (
                        <button
                          type="button"
                          onClick={() => openPlayer(oppStar.id)}
                          className="block ml-auto max-w-full font-semibold text-sm text-[var(--text-primary)] hover:text-[var(--accent-gold-hover)] truncate cursor-pointer transition-colors"
                        >
                          {oppStar.name}
                        </button>
                      ) : null}
                      <div className="font-display text-2xl font-extrabold text-[var(--text-secondary)] leading-none mt-0.5">
                        OVR {oppStar?.ovr}
                      </div>
                    </div>
                    {oppStar && (
                      <button
                        type="button"
                        onClick={() => openPlayer(oppStar.id)}
                        className="shrink-0 cursor-pointer rounded-xl hover:scale-[1.03] transition-transform"
                        title={`查看 ${oppStar.name} 详档`}
                      >
                        <PlayerAvatar
                          name={oppStar.name}
                          englishName={oppStar.englishName}
                          position={oppStar.position}
                          jersey={oppStar.jersey}
                          ovr={oppStar.ovr}
                          accentColor={opponentTeam.colors.primary}
                          size="md"
                        />
                      </button>
                    )}
                  </div>
                </div>

                {/* 双比赛模拟模式按钮 + 赛程快进操作栏 */}
                <div className="space-y-2 pt-1">
                  <div className="grid grid-cols-2 gap-2">
                    <Button
                      variant="gold"
                      size="md"
                      disabled={Boolean(simProgress)}
                      onMouseEnter={prefetchRapierOnIntent}
                      onFocus={prefetchRapierOnIntent}
                      onClick={() => launchSimCast(nextGame.id)}
                      className="rounded-xl w-full"
                    >
                      <Radio className="w-4 h-4" />
                      <span>2K 虚拟播报</span>
                    </Button>
                    <Button
                      variant="secondary"
                      size="md"
                      disabled={Boolean(simProgress)}
                      onClick={() => runQuickSim(nextGame.id)}
                      className="rounded-xl w-full"
                    >
                      <Zap className="w-4 h-4 text-[var(--accent-gold)]" />
                      <span>直接模拟本场</span>
                    </Button>
                  </div>
                  <div className="flex items-center justify-between gap-2 pt-1.5 border-t border-white/8">
                    <Button
                      variant="ghost"
                      size="sm"
                      onClick={() => setRoute('schedule')}
                      className="text-[11px] px-2"
                    >
                      查看完整赛程 →
                    </Button>
                    <Button
                      variant={confirmPlayoffsSim ? 'danger' : 'secondary'}
                      size="sm"
                      disabled={Boolean(simProgress)}
                      title={
                        confirmPlayoffsSim
                          ? '再次点击将直接模拟剩余全部常规赛并进入季后赛（3 秒后自动取消）'
                          : '一键模拟剩余全部常规赛并直接进入附加赛/季后赛'
                      }
                      onClick={() => {
                        if (!confirmPlayoffsSim) {
                          setConfirmPlayoffsSim(true);
                          return;
                        }
                        setConfirmPlayoffsSim(false);
                        void advanceToPlayoffs();
                      }}
                    >
                      <Trophy
                        className={`w-3.5 h-3.5 ${
                          confirmPlayoffsSim ? 'text-[#FCA5A5]' : 'text-[var(--accent-gold)]'
                        }`}
                      />
                      <span>
                        {confirmPlayoffsSim ? '确认模拟至季后赛?' : '模拟常规赛至季后赛'}
                      </span>
                    </Button>
                  </div>
                </div>
              </div>
            ) : (
              <div className="rounded-2xl bg-[#070A12]/80 border border-[var(--border-gold)]/40 p-5 text-center space-y-2.5">
                <div className="text-xs text-[var(--text-secondary)]">
                  {league.phase === 'PLAYOFFS'
                    ? '季后赛激战正酣！前往赛程页指挥系列赛！'
                    : league.phase === 'NBA_DRAFT'
                      ? '总决赛落幕！前往选秀大厅摘下建队新星开启下赛季！'
                      : '本阶段焦点赛程已模拟完毕，可一键快进至季后赛！'}
                </div>
                {league.phase === 'REGULAR_SEASON' ? (
                  <Button
                    variant={confirmPlayoffsSim ? 'danger' : 'gold'}
                    size="sm"
                    disabled={Boolean(simProgress)}
                    title={
                      confirmPlayoffsSim
                        ? '再次点击确认进入季后赛（3 秒后自动取消）'
                        : '一键模拟剩余赛程并进入季后赛'
                    }
                    onClick={() => {
                      if (!confirmPlayoffsSim) {
                        setConfirmPlayoffsSim(true);
                        return;
                      }
                      setConfirmPlayoffsSim(false);
                      void advanceToPlayoffs();
                    }}
                  >
                    <Trophy className="w-3.5 h-3.5" />
                    <span>{confirmPlayoffsSim ? '确认进入季后赛?' : '一键模拟至季后赛'}</span>
                  </Button>
                ) : (
                  <Button
                    variant="gold"
                    size="sm"
                    onClick={() => setRoute(league.phase === 'NBA_DRAFT' ? 'draft' : 'schedule')}
                  >
                    {league.phase === 'NBA_DRAFT' ? '前往选秀大会 →' : '查看季后赛对阵 →'}
                  </Button>
                )}
              </div>
            )}
          </div>
        </div>
      </section>

      {/* 2. 首发五虎游戏球星卡（Trading Card 风格） */}
      <section className="space-y-2.5">
        <div className="flex items-center justify-between px-1">
          <div className="flex items-center gap-2">
            <Sparkles className="w-4 h-4 text-[var(--accent-gold)]" />
            <h2 className="font-display text-xl font-bold text-[var(--text-primary)]">
              {league.capRules.seasonLabel} 首发核心与 <Term id="dynamic-duo">Dynamic Duo</Term>
            </h2>
            {dynamicDuoPair && (
              <span className="text-[11px] px-2 py-0.5 rounded-full bg-[var(--accent-gold-soft)] border border-[var(--border-gold)] text-[var(--accent-gold-hover)]">
                已激活：{dynamicDuoPair.a.dynamicDuoName}
              </span>
            )}
          </div>
          <Button variant="ghost" size="sm" onClick={() => setRoute('roster')}>
            完整 {roster.length} 人名单与 {HISTORICAL_PLAYERS.length} 名宿库 →
          </Button>
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-3.5">
          {starterCardEntries.map(({ slot, player, tv, cardData }) => {
            const isDuo =
              dynamicDuoPair &&
              (player.id === dynamicDuoPair.a.id || player.id === dynamicDuoPair.b.id);
            return (
              <div key={player.id} className="flex flex-col gap-1.5">
                <div className="flex items-center justify-between px-1 text-[10px] font-mono-code">
                  <span className="px-1.5 py-0.5 rounded bg-white/[0.06] border border-white/10 text-[var(--text-secondary)]">
                    首发 {slot}
                  </span>
                  <div className="flex items-center gap-1">
                    {isDuo && (
                      <span className="px-1.5 py-0.5 rounded bg-[var(--accent-gold-soft)] border border-[var(--border-gold)]/70 text-[var(--accent-gold-hover)]">
                        DUO
                      </span>
                    )}
                    {player.injury && (
                      <span
                        className={`px-1.5 py-0.5 rounded ${
                          player.injury.playable
                            ? 'bg-[#EAB33D]/20 text-[#FDE68A]'
                            : 'bg-[#F06060]/25 text-[#FCA5A5]'
                        }`}
                      >
                        {player.injury.playable ? '带伤' : `伤停${player.injury.gamesRemaining}场`}
                      </span>
                    )}
                  </div>
                </div>
                <PlayerCard2K
                  data={cardData}
                  variant="grid"
                  onClick={() => openPlayer(player.id)}
                />
                <div className="flex items-center justify-between gap-1 px-1 text-[10px]">
                  <button
                    type="button"
                    onClick={() => setInspectedCard(cardData)}
                    className="text-[var(--accent-gold-hover)] hover:underline cursor-pointer"
                  >
                    ✦ 3D赏析
                  </button>
                  <span className="font-mono-code text-[var(--text-muted)] tabular-nums">
                    TV {tv}
                  </span>
                </div>
              </div>
            );
          })}
        </div>
      </section>

      {/* 2.5 老板赛季考核目标与帅位安全度（GM 信任硬奖惩闭环） */}
      {league.ownerGoals && league.ownerGoals.length > 0 && (
        <section className="gm-panel p-4 space-y-2.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Target className="w-4 h-4 text-[var(--accent-gold)]" />
              <h2 className="font-display text-lg font-bold text-[var(--text-primary)]">
                老板本季硬指标考核（决定 <Term id="gm-trust">GM 信任</Term> 与帅位安全）
              </h2>
            </div>
            <span
              className={`text-xs px-2.5 py-0.5 rounded-full border font-semibold ${
                team.gmTrust < 35
                  ? 'bg-[#EB5E5E]/20 border-[#EB5E5E]/60 text-[#FCA5A5]'
                  : team.gmTrust >= 75
                    ? 'bg-[#3FD085]/15 border-[#3FD085]/45 text-[#6EE7A8]'
                    : 'bg-[var(--accent-gold-soft)] border-[var(--border-gold)] text-[var(--accent-gold-hover)]'
              }`}
            >
              {team.gmTrust < 35
                ? `🚨 帅位告急 (${team.gmTrust}/100)`
                : team.gmTrust >= 75
                  ? `✓ 老板高度信任 (${team.gmTrust}/100)`
                  : `观察考核期 (${team.gmTrust}/100)`}
            </span>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-2.5 text-xs">
            {league.ownerGoals.map((g) => {
              const liveProgress =
                g.type === 'wins'
                  ? `当前 ${team.wins} / ${g.targetValue} 胜`
                  : g.type === 'under-tax'
                    ? `当前 ${formatMoney(payroll)} / 红线 ${formatMoney(g.targetValue)}`
                    : g.status === 'achieved'
                      ? '已达成'
                      : g.status === 'failed'
                        ? '未达成'
                        : '赛季结算判定';
              return (
                <div
                  key={g.id}
                  className={`rounded-xl p-3 border space-y-1 ${
                    g.status === 'achieved'
                      ? 'bg-[#3FD085]/10 border-[#3FD085]/40'
                      : g.status === 'failed'
                        ? 'bg-[#EB5E5E]/10 border-[#EB5E5E]/40'
                        : 'bg-black/40 border-white/10'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-semibold text-[var(--text-primary)]">{g.title}</span>
                    <span
                      className={`text-[10px] font-mono-code ${
                        g.status === 'achieved'
                          ? 'text-[#6EE7A8]'
                          : g.status === 'failed'
                            ? 'text-[#FCA5A5]'
                            : 'text-[var(--accent-gold-hover)]'
                      }`}
                    >
                      +{g.rewardTrust} / -{g.penaltyTrust}
                    </span>
                  </div>
                  <p className="text-[11px] text-[var(--text-secondary)] m-0 leading-relaxed">
                    {g.description}
                  </p>
                  <div className="text-[10px] font-mono-code text-[var(--accent-gold)] pt-0.5">
                    {liveProgress}
                  </div>
                </div>
              );
            })}
          </div>
        </section>
      )}

      {/* 3. 总经理收件箱（更衣室对话 / 队医预警 / AI 交易主动询价） */}
      <section className="gm-panel p-4 space-y-3">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2">
            <Mail className="w-4 h-4 text-[var(--accent-gold)]" />
            <h2 className="font-display text-lg font-bold text-[var(--text-primary)]">
              总经理收件箱（GM Inbox）
            </h2>
            <span className="text-[10px] px-2 py-0.5 rounded-full bg-[var(--accent-gold-soft)] border border-[var(--border-gold)] text-[var(--accent-gold-hover)] font-mono-code">
              {league.inbox.filter((m) => !m.resolved).length} 条待决
            </span>
          </div>
          <div className="flex items-center gap-2">
            {league.inbox.length > 3 && (
              <Button
                variant="ghost"
                size="sm"
                onClick={() => setInboxExpanded((v) => !v)}
              >
                {inboxExpanded ? '收起邮件' : `查看全部 (${league.inbox.length})`}
              </Button>
            )}
          </div>
        </div>

        {league.inbox.length === 0 ? (
          <div className="rounded-xl bg-black/35 border border-white/10 p-5 text-center text-xs text-[var(--text-muted)]">
            当前暂无待办邮件与突发更衣室事务，随着赛程推进将收到队医报告、AI 交易询价与老板备忘。
          </div>
        ) : (
        <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
          {(() => {
            const orderedInbox = [
              ...league.inbox.filter((m) => !m.resolved),
              ...league.inbox.filter((m) => m.resolved),
            ];
            return (inboxExpanded ? orderedInbox : orderedInbox.slice(0, 3)).map((msg) => (
            <div
              key={msg.id}
              className={`rounded-xl p-3.5 border flex flex-col justify-between gap-2.5 ${
                msg.resolved
                  ? 'bg-black/25 border-white/8 opacity-75'
                  : 'bg-black/45 border-[var(--border-gold)]/45'
              }`}
            >
              <div>
                <div className="flex items-center justify-between gap-1 text-[10px] mb-1">
                  <span className="px-1.5 py-0.5 rounded bg-white/8 text-[var(--accent-gold-hover)] font-medium">
                    {msg.category === 'medical'
                      ? '队医预警'
                      : msg.category === 'trade-offer'
                        ? 'AI 交易询价'
                        : msg.category === 'morale'
                          ? '更衣室沟通'
                          : msg.category === 'mentorship'
                            ? '导师突破'
                            : '老板备忘'}
                  </span>
                  <span className="text-[var(--text-muted)] font-mono-code">{msg.date}</span>
                </div>
                <div className="text-xs font-semibold text-[var(--text-primary)] leading-snug">
                  {msg.title}
                </div>
                <p className="text-[11px] text-[var(--text-secondary)] leading-relaxed mt-1 m-0">
                  {msg.body}
                </p>
              </div>

              {!msg.resolved && msg.actions && msg.actions.length > 0 ? (
                <div className="flex flex-wrap gap-1.5 pt-1">
                  {msg.actions.map((act) => (
                    <Button
                      key={act.id}
                      variant={act.variant}
                      size="sm"
                      onClick={() => resolveInboxAction(msg.id, act.id)}
                    >
                      {act.label}
                    </Button>
                  ))}
                </div>
              ) : (
                <div className="text-[10px] text-[#6EE7A8]">✓ 已处理</div>
              )}
            </div>
          ));
          })()}
        </div>
        )}
      </section>

      {/* 4. 薪资帽四档红线监控 + 5 年薪资与奢侈税账本 */}
      <section className="gm-panel p-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="font-display text-lg font-bold text-[var(--text-primary)]">
              {league.capRules.seasonLabel} 薪资帽红线与特例池
            </h2>
            <p className="text-xs text-[var(--text-secondary)] m-0">
              每一档红线与特例均内置 <Term id="salary-cap">术语释义</Term>，悬停 300ms 速览、点击右侧深读
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-3 text-xs text-[var(--text-secondary)]">
            <span>
              <Term id="cap-hold">Cap Hold</Term>：{formatMoney(team.capHoldsTotal)}
            </span>
            <span>
              <Term id="full-mle">全额中产</Term>：{formatMoney(team.exceptions.fullMleRemaining)}
            </span>
            <span>
              <Term id="taxpayer-mle">迷你中产</Term>：{formatMoney(team.exceptions.taxpayerMleRemaining)}
            </span>
            <span>
              <Term id="traded-player-exception">TPE</Term>：
              {team.exceptions.tpes.length > 0
                ? `${team.exceptions.tpes.length} 笔 (${formatMoney(
                    team.exceptions.tpes.reduce((s, t) => s + t.amount, 0)
                  )})`
                : '无'}
            </span>
            <Button
              variant="secondary"
              size="sm"
              onClick={() => setLedgerOpen((v) => !v)}
            >
              <Receipt className="w-3.5 h-3.5 text-[var(--accent-gold)]" />
              <span>{ledgerOpen ? '收起 5 年薪资账本' : '5 年薪资与奢侈税账本'}</span>
              {ledgerOpen ? (
                <ChevronUp className="w-3.5 h-3.5" />
              ) : (
                <ChevronDown className="w-3.5 h-3.5" />
              )}
            </Button>
          </div>
        </div>
        <SalaryCapBar
          payroll={payroll}
          capRules={league.capRules}
          hardCapped={team.hardCappedAtFirstApron}
        />

        {ledgerOpen && (
          <div className="pt-3 border-t border-white/10 space-y-2.5">
            <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
              <span className="font-semibold text-[var(--accent-gold-hover)]">
                未来 5 赛季保障薪资账本与累进 <Term id="luxury-tax">奢侈税</Term> 账单预测（按每年 7% 工资帽涨幅测算）
              </span>
              <span className="text-[11px] text-[var(--text-muted)]">
                PO=球员选项 · TO=球队选项 · FA=合同到期
              </span>
            </div>

            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="border-b border-white/10 text-[var(--text-muted)]">
                    <th className="py-1.5 px-2 font-medium">球员</th>
                    {multiYearLedger.map((y) => (
                      <th key={y.label} className="py-1.5 px-2 text-right font-mono-code">
                        {y.label}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody className="divide-y divide-white/[0.05]">
                  {roster.map((p) => (
                    <tr
                      key={p.id}
                      onClick={() => openPlayer(p.id)}
                      className="hover:bg-[var(--surface-hover)] cursor-pointer transition-colors"
                    >
                      <td className="py-1.5 px-2 font-medium text-[var(--text-primary)] whitespace-nowrap">
                        {p.name}{' '}
                        <span className="text-[10px] text-[var(--text-muted)]">
                          {p.position} · {p.ovr}
                        </span>
                      </td>
                      {multiYearLedger.map((y) => {
                        const sal = p.contract.annualSalaries[y.idx];
                        const isLast = y.idx === p.contract.annualSalaries.length - 1;
                        return (
                          <td
                            key={y.label}
                            className="py-1.5 px-2 text-right font-mono-code tabular-nums whitespace-nowrap"
                          >
                            {sal ? (
                              <span
                                className={
                                  isLast && p.contract.playerOption
                                    ? 'text-[#60A5FA]'
                                    : isLast && p.contract.teamOption
                                      ? 'text-[#6EE7A8]'
                                      : 'text-[var(--text-primary)]'
                                }
                              >
                                {formatMoney(sal)}
                                {isLast && p.contract.playerOption && ' PO'}
                                {isLast && p.contract.teamOption && ' TO'}
                              </span>
                            ) : (
                              <span className="text-[10px] text-[var(--text-muted)]">
                                {y.idx === p.contract.annualSalaries.length
                                  ? p.contract.isRFA
                                    ? 'RFA'
                                    : 'UFA'
                                  : '—'}
                              </span>
                            )}
                          </td>
                        );
                      })}
                    </tr>
                  ))}
                </tbody>
                <tfoot>
                  {multiYearLedger.some((y) => y.capHoldAndDead > 0) && (
                    <tr className="border-t border-white/10 text-[11px] text-[#FDE68A]">
                      <td className="py-1.5 px-2">Cap Hold / 裁员延伸死钱</td>
                      {multiYearLedger.map((y) => (
                        <td key={y.label} className="py-1.5 px-2 text-right font-mono-code tabular-nums">
                          {y.capHoldAndDead > 0 ? formatMoney(y.capHoldAndDead) : '$0'}
                        </td>
                      ))}
                    </tr>
                  )}
                  <tr className="border-t border-white/15 bg-white/[0.03] font-semibold">
                    <td className="py-2 px-2 text-[var(--text-primary)]">合计保障薪资</td>
                    {multiYearLedger.map((y) => (
                      <td
                        key={y.label}
                        className={`py-2 px-2 text-right font-mono-code tabular-nums ${
                          y.committed > y.taxLine
                            ? 'text-[#FCA5A5]'
                            : y.committed > y.cap
                              ? 'text-[var(--accent-gold-hover)]'
                              : 'text-[#6EE7A8]'
                        }`}
                      >
                        {formatMoney(y.committed)}
                      </td>
                    ))}
                  </tr>
                  <tr className="border-t border-white/8 text-[11px] text-[var(--text-muted)]">
                    <td className="py-1.5 px-2">预测奢侈税线</td>
                    {multiYearLedger.map((y) => (
                      <td key={y.label} className="py-1.5 px-2 text-right font-mono-code tabular-nums">
                        {formatMoney(y.taxLine)}
                      </td>
                    ))}
                  </tr>
                  <tr className="border-t border-white/8 bg-[#EB5E5E]/[0.06] text-[11px]">
                    <td className="py-1.5 px-2 text-[#FCA5A5] font-medium">预估奢侈税账单</td>
                    {multiYearLedger.map((y) => (
                      <td
                        key={y.label}
                        className={`py-1.5 px-2 text-right font-mono-code tabular-nums font-semibold ${
                          y.taxBill > 0 ? 'text-[#F69494]' : 'text-[#6EE7A8]'
                        }`}
                      >
                        {y.taxBill > 0 ? formatMoney(y.taxBill) : '$0 (免税)'}
                      </td>
                    ))}
                  </tr>
                </tfoot>
              </table>
            </div>
          </div>
        )}
      </section>

      {/* 4. 队史传奇殿堂长廊 */}
      {franchiseLegends.length > 0 && (
        <section className="gm-panel p-4 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <Award className="w-4 h-4 text-[var(--accent-gold)]" />
            <span className="font-display text-base font-bold text-[var(--text-primary)]">
              {team.name}队史名人堂传奇
            </span>
          </div>
          <div className="flex flex-wrap items-center gap-1.5">
            {franchiseLegends.map((lg) => (
              <button
                key={lg.id}
                type="button"
                onClick={() => openLegend(lg.id)}
                className="px-2.5 py-1 rounded-full bg-black/40 border border-white/10 hover:border-[var(--border-gold)] text-xs text-[var(--text-primary)] flex items-center gap-1.5 transition-colors cursor-pointer"
              >
                <span>{lg.name}</span>
                <span className="font-display text-xs font-bold text-[var(--accent-gold)]">
                  {lg.peakOvr}
                </span>
              </button>
            ))}
          </div>
        </section>
      )}
      <PlayerCardInspectorModal
        data={inspectedCard}
        onClose={() => setInspectedCard(null)}
      />
    </div>
  );
};

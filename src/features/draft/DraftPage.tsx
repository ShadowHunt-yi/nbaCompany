import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeftRight,
  Binoculars,
  CheckCircle2,
  Dices,
  FastForward,
  FileSignature,
  Flame,
  Gavel,
  ShieldAlert,
  ShieldCheck,
  Sparkles,
  Trophy,
  UserPlus,
} from 'lucide-react';
import {
  evaluatePickValue,
  formatMoney,
  getCapTier,
  getCapTierLabel,
  getTeamPayroll,
  type Position,
} from '@/domain';
import {
  evaluateFreeAgentSigning,
  getVetMinSalary,
  SIGNING_METHOD_META,
  type SigningMethod,
} from '@/engine/freeAgency';
import { getSuggestedExtensionSalary } from '@/engine/livingLeague';
import { getEraRulesProfile } from '@/engine/eraRules';
import { TeamLogo } from '@/components/visuals/TeamLogo';
import { PlayerAvatar } from '@/components/visuals/PlayerAvatar';
import { PlayerCard2K, PlayerCardInspectorModal } from '@/components/visuals/PlayerCard2K';
import {
  buildCardDataFromPlayer,
  type UnifiedPlayerCardData,
} from '@/components/visuals/playerCardTheme';
import { useGameStore } from '@/store/useGameStore';
import { Button } from '@/components/primitives/Button';
import { CustomSelect } from '@/components/primitives/CustomSelect';
import { Term } from '@/components/glossary/Term';

type DraftHubTab = 'draft' | 'lottery' | 'free-agency' | 'contracts';

const SIGNING_METHODS: SigningMethod[] = [
  'cap-space',
  'bird-rights',
  'full-mle',
  'taxpayer-mle',
  'room-mle',
  'bae',
  'vet-min',
];

const FA_POS_OPTIONS: readonly ('ALL' | Position)[] = ['ALL', 'PG', 'SG', 'SF', 'PF', 'C'];
const FA_MIN_OVR_OPTIONS = [
  { value: '0', label: 'OVR 不限' },
  { value: '75', label: 'OVR ≥ 75' },
  { value: '80', label: 'OVR ≥ 80' },
  { value: '85', label: 'OVR ≥ 85' },
  { value: '90', label: 'OVR ≥ 90' },
];
const FA_MAX_AGE_OPTIONS = [
  { value: '99', label: '年龄不限' },
  { value: '24', label: '≤ 24 岁（新星）' },
  { value: '27', label: '≤ 27 岁（黄金期）' },
  { value: '30', label: '≤ 30 岁' },
  { value: '34', label: '≤ 34 岁' },
];

export const DraftPage: React.FC = () => {
  const league = useGameStore((s) => s.league);
  const scoutProspect = useGameStore((s) => s.scoutProspect);
  const draftRookieAndStartNextSeason = useGameStore((s) => s.draftRookieAndStartNextSeason);
  const signFreeAgentCandidate = useGameStore((s) => s.signFreeAgentCandidate);
  const advanceFreeAgencyDay = useGameStore((s) => s.advanceFreeAgencyDay);
  const renounceTeamCapHolds = useGameStore((s) => s.renounceTeamCapHolds);
  const triggerDraftLottery = useGameStore((s) => s.triggerDraftLottery);
  const openLiveDraftRoom = useGameStore((s) => s.openLiveDraftRoom);
  const draftRoomSimNext = useGameStore((s) => s.draftRoomSimNext);
  const draftRoomSimToUser = useGameStore((s) => s.draftRoomSimToUser);
  const draftRoomUserPick = useGameStore((s) => s.draftRoomUserPick);
  const draftRoomTradePick = useGameStore((s) => s.draftRoomTradePick);
  const signBuyoutPlayer = useGameStore((s) => s.signBuyoutPlayer);
  const resolveOption = useGameStore((s) => s.resolveOption);
  const extendPlayer = useGameStore((s) => s.extendPlayer);
  const openTeam = useGameStore((s) => s.openTeam);
  const openPlayer = useGameStore((s) => s.openPlayer);

  const [activeTab, setActiveTab] = useState<DraftHubTab>('draft');
  const [selectedMethodByFa, setSelectedMethodByFa] = useState<Record<string, SigningMethod>>({});
  const [justDrafted, setJustDrafted] = useState<{
    playerId: string;
    pickNumber: number;
    cardData: UnifiedPlayerCardData;
  } | null>(null);
  const [inspectedCard, setInspectedCard] = useState<UnifiedPlayerCardData | null>(null);
  const [confirmActionKey, setConfirmActionKey] = useState<string | null>(null);
  const [faPosFilter, setFaPosFilter] = useState<'ALL' | Position>('ALL');
  const [faMinOvr, setFaMinOvr] = useState<number>(0);
  const [faMaxAge, setFaMaxAge] = useState<number>(99);
  const activePickRowRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!confirmActionKey) return;
    const timer = window.setTimeout(() => setConfirmActionKey(null), 3000);
    return () => window.clearTimeout(timer);
  }, [confirmActionKey]);

  const team = league.teams[league.userTeamId];
  const payroll = useMemo(() => getTeamPayroll(team.id, league), [team.id, league]);
  const capTier = getCapTier(payroll, league.capRules);
  const capTierInfo = getCapTierLabel(capTier);
  const capSpace = Math.max(0, league.capRules.salaryCap - payroll);

  const teamPicks = useMemo(
    () =>
      league.picks
        .filter((p) => p.ownerTeamId === team.id)
        .sort((a, b) => a.year - b.year || a.round - b.round),
    [league.picks, team.id]
  );

  const years = useMemo(
    () => Array.from({ length: 7 }, (_, i) => league.seasonYear + i),
    [league.seasonYear]
  );

  const eligibleForExtension = useMemo(
    () =>
      Object.values(league.players)
        .filter((p) => p.teamId === team.id && p.contract.yearsRemaining <= 3)
        .sort((a, b) => b.ovr - a.ovr),
    [league.players, team.id]
  );

  const getDefaultMethodForCandidate = (
    candidate: (typeof league.freeAgents)[number]
  ): SigningMethod => {
    if (selectedMethodByFa[candidate.id]) return selectedMethodByFa[candidate.id];
    const isResigningOwn = Boolean(
      candidate.sourcePlayerId && league.players[candidate.sourcePlayerId]?.teamId === team.id
    );
    const existingOldSalary =
      isResigningOwn && candidate.sourcePlayerId
        ? league.players[candidate.sourcePlayerId].contract.currentSalary
        : 0;
    const effPayroll = Math.max(0, payroll - existingOldSalary);
    const effCapSpace = Math.max(0, league.capRules.salaryCap - effPayroll);
    const hasDoubleApron = getEraRulesProfile(league.seasonYear).doubleApronCba;

    if (candidate.isRFA && candidate.formerTeamId === team.id) return 'bird-rights';
    if (effCapSpace >= candidate.askingSalary) return 'cap-space';
    if (candidate.formerTeamId === team.id) return 'bird-rights';
    if (candidate.askingSalary <= Math.round(league.capRules.salaryCap * 0.042)) return 'vet-min';
    if (
      candidate.askingSalary <= team.exceptions.fullMleRemaining &&
      (!hasDoubleApron || effPayroll + candidate.askingSalary <= league.capRules.firstApron)
    ) {
      return 'full-mle';
    }
    if (
      candidate.askingSalary <= team.exceptions.taxpayerMleRemaining &&
      (!hasDoubleApron || capTier !== 'second-apron')
    ) {
      return 'taxpayer-mle';
    }
    if (
      candidate.askingSalary <= league.capRules.bae &&
      team.exceptions.baeAvailable &&
      (!hasDoubleApron || effPayroll + candidate.askingSalary <= league.capRules.firstApron)
    ) {
      return 'bae';
    }
    return 'vet-min';
  };

  const draftRoom = league.draftRoom;
  const currentPickTeamId =
    draftRoom && !draftRoom.completed
      ? draftRoom.orderTeamIds[draftRoom.currentPickIndex]
      : null;
  const isUserOnClock = currentPickTeamId === league.userTeamId;

  // 选秀顺位推进时，自动将当前 ON CLOCK 行平滑滚动入视口
  useEffect(() => {
    if (activeTab !== 'draft' || !draftRoom || draftRoom.completed) return;
    const rafId = requestAnimationFrame(() => {
      activePickRowRef.current?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    });
    return () => cancelAnimationFrame(rafId);
  }, [activeTab, draftRoom?.currentPickIndex, draftRoom?.completed]);

  const hasActiveFaFilters = faPosFilter !== 'ALL' || faMinOvr > 0 || faMaxAge < 99;
  const filteredFreeAgents = useMemo(() => {
    if (activeTab !== 'free-agency') return [];
    return league.freeAgents.filter((fa) => {
      if (faPosFilter !== 'ALL' && fa.position !== faPosFilter) return false;
      if (fa.ovr < faMinOvr) return false;
      if (fa.age > faMaxAge) return false;
      return true;
    });
  }, [activeTab, league.freeAgents, faPosFilter, faMinOvr, faMaxAge]);

  return (
    <div className="space-y-4">
      {/* 顶部四页签切换栏 */}
      <section className="gm-panel p-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h1 className="font-display text-2xl font-bold text-[var(--text-primary)]">
              选秀大会与休赛期运营中心
            </h1>
            <p className="text-xs text-[var(--text-secondary)] mt-0.5 m-0">
              60 顺位两轮选秀现场叫号与选秀夜交易、14 队乐透抽签、自由市场竞价/买断与{' '}
              <Term id="moratorium">Moratorium 冻结期</Term> 合同选项决策。
            </p>
          </div>

          <div className="inline-flex flex-wrap rounded-xl p-1 bg-black/45 border border-white/10">
            {(
              [
                { id: 'draft', label: '60顺位选秀现场', icon: Gavel },
                { id: 'lottery', label: '14队乐透', icon: Dices },
                {
                  id: 'free-agency',
                  label: `自由市场 & 买断 (${league.freeAgents.length + league.buyoutPool.length})`,
                  icon: UserPlus,
                },
                {
                  id: 'contracts',
                  label: `选项 & 续约 (${league.pendingOptions.filter((o) => !o.resolved).length})`,
                  icon: FileSignature,
                },
              ] as const
            ).map((tab) => {
              const Icon = tab.icon;
              const active = activeTab === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setActiveTab(tab.id)}
                  className={`px-3 py-1.5 rounded-lg text-xs font-medium inline-flex items-center gap-1.5 transition-all cursor-pointer ${
                    active
                      ? 'bg-[var(--accent-gold)] text-[#0A0D14] font-bold shadow'
                      : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                  }`}
                >
                  <Icon className="w-3.5 h-3.5" />
                  <span>{tab.label}</span>
                </button>
              );
            })}
          </div>
        </div>
      </section>

      {/* ==================== TAB 1: 30 顺位选秀大会现场 + 球探资产 ==================== */}
      {activeTab === 'draft' && (
        <>
          {/* 30 顺位首轮选秀大会直播室 */}
          <section className="gm-panel p-4 border-[var(--border-gold)]/55 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <Gavel className="w-5 h-5 text-[var(--accent-gold)]" />
                <div>
                  <h2 className="font-display text-lg font-bold text-[var(--accent-gold-hover)]">
                    {league.seasonYear} 届 NBA 两轮 60 顺位选秀大会现场（Live Draft Room）
                  </h2>
                  <p className="text-[11px] text-[var(--text-secondary)] m-0">
                    完整覆盖首轮（#1–#30）与次轮（#31–#60），真实兑现保护顺延与首轮互换权，支持选秀夜向上/向下跳签！
                  </p>
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                {league.phase !== 'NBA_DRAFT' ? (
                  <span className="text-xs px-3 py-1.5 rounded-lg bg-black/45 border border-white/10 text-[var(--text-muted)]">
                    总决赛落幕进入休赛期后自动开放 60 顺位两轮选秀大会
                  </span>
                ) : !draftRoom ? (
                  <Button variant="gold" size="sm" onClick={openLiveDraftRoom}>
                    <Gavel className="w-3.5 h-3.5" />
                    <span>开启 60 顺位选秀现场</span>
                  </Button>
                ) : !draftRoom.completed ? (
                  <>
                    <Button
                      variant="secondary"
                      size="sm"
                      disabled={isUserOnClock}
                      onClick={draftRoomSimNext}
                    >
                      <span>叫号下一顺位 (#{draftRoom.currentPickIndex + 1})</span>
                    </Button>
                    <Button
                      variant="gold"
                      size="sm"
                      disabled={isUserOnClock}
                      onClick={draftRoomSimToUser}
                    >
                      <FastForward className="w-3.5 h-3.5" />
                      <span>模拟至本队顺位</span>
                    </Button>
                  </>
                ) : (
                  <Button
                    variant="gold"
                    size="sm"
                    onClick={() => draftRookieAndStartNextSeason()}
                  >
                    <Trophy className="w-3.5 h-3.5" />
                    <span>完成休赛期并开启 {league.seasonYear}–{String(league.seasonYear + 1).slice(-2)} 新赛季 →</span>
                  </Button>
                )}
              </div>
            </div>

            {draftRoom && draftRoom.protectionAlerts && draftRoom.protectionAlerts.length > 0 && (
              <div className="rounded-lg bg-[var(--accent-gold-soft)]/35 border border-[var(--border-gold)]/60 p-2.5 space-y-1 text-[11px] text-[var(--accent-gold-hover)]">
                {draftRoom.protectionAlerts.map((alert, idx) => (
                  <div key={idx}>{alert}</div>
                ))}
              </div>
            )}

            {draftRoom && (
              <div className="grid grid-cols-1 lg:grid-cols-12 gap-3">
                {/* 左侧 5 列：30 顺位队列 + 选秀夜交易签位 */}
                <div className="lg:col-span-5 rounded-xl bg-black/45 border border-white/10 p-3 space-y-2 max-h-[340px] overflow-y-auto">
                  <div className="text-xs font-semibold text-[var(--accent-gold)] flex justify-between">
                    <span>两轮 60 顺位顺序（可点击他队顺位向上/向下交易）</span>
                    <span className="font-mono-code">
                      {Math.min(draftRoom.orderTeamIds.length, draftRoom.currentPickIndex)} / {draftRoom.orderTeamIds.length}
                    </span>
                  </div>
                  <div className="space-y-1">
                    {draftRoom.orderTeamIds.map((tid, idx) => {
                      const t = league.teams[tid];
                      const isCurrent = !draftRoom.completed && idx === draftRoom.currentPickIndex;
                      const isDone = idx < draftRoom.currentPickIndex;
                      const pickedLog = draftRoom.draftedLog.find((l) => l.pickNumber === idx + 1);
                      const isUserSlot = tid === league.userTeamId;
                      return (
                        <div
                          key={`${idx}-${tid}`}
                          ref={isCurrent ? activePickRowRef : undefined}
                          className={`rounded-lg px-2.5 py-1.5 text-xs flex items-center justify-between gap-2 border ${
                            isCurrent
                              ? 'bg-[var(--accent-gold-soft)] border-[var(--accent-gold)]'
                              : isUserSlot
                                ? 'bg-[var(--accent-team-soft)]/70 border-[var(--accent-team)]/50'
                                : 'bg-white/[0.02] border-white/5'
                          } ${isDone ? 'opacity-70' : ''}`}
                        >
                          <div className="flex items-center gap-2 min-w-0">
                            <span className="font-display font-bold w-6 text-[var(--accent-gold-hover)]">
                              #{idx + 1}
                            </span>
                            <span className="font-medium text-[var(--text-primary)] truncate">
                              {t?.name}
                              {isCurrent && (
                                <span className="ml-1.5 text-[10px] px-1.5 py-0.2 rounded bg-[var(--accent-gold)] text-[#090C12] font-bold">
                                  ON CLOCK
                                </span>
                              )}
                            </span>
                          </div>
                          {pickedLog ? (
                            <span className="text-[11px] text-[#6EE7A8] truncate">
                              {pickedLog.prospectName} ({pickedLog.ovr})
                            </span>
                          ) : !isUserSlot ? (() => {
                            const tradeKey = `trade-pick:${idx}`;
                            const isConfirming = confirmActionKey === tradeKey;
                            return (
                              <button
                                type="button"
                                onClick={() => {
                                  if (!isConfirming) {
                                    setConfirmActionKey(tradeKey);
                                    return;
                                  }
                                  setConfirmActionKey(null);
                                  draftRoomTradePick(idx);
                                }}
                                title={
                                  isConfirming
                                    ? `再次点击确认发起第 #${idx + 1} 顺位选秀夜交易（3 秒后自动取消）`
                                    : `向 ${t?.name ?? ''} 发起选秀夜向上/向下跳签交易`
                                }
                                className={`text-[10px] px-2 py-0.5 rounded border inline-flex items-center gap-1 cursor-pointer shrink-0 transition-colors ${
                                  isConfirming
                                    ? 'bg-[#EB5E5E] border-[#FCA5A5] text-white font-semibold'
                                    : 'bg-white/[0.07] hover:bg-[var(--accent-gold-soft)] border-white/15 hover:border-[var(--border-gold)] text-[var(--text-secondary)] hover:text-[var(--accent-gold-hover)]'
                                }`}
                              >
                                <ArrowLeftRight className="w-2.5 h-2.5" />
                                {isConfirming ? `确认交易 #${idx + 1}?` : '交易签位'}
                              </button>
                            );
                          })() : (
                            <span className="text-[10px] text-[var(--accent-gold-hover)]">本队签位</span>
                          )}
                        </div>
                      );
                    })}
                  </div>
                </div>

                {/* 右侧 7 列：待选新秀池（轮到本队时可直接点击选中） */}
                <div className="lg:col-span-7 rounded-xl bg-black/45 border border-white/10 p-3 flex flex-col gap-2 max-h-[340px]">
                  <div className="flex items-center justify-between text-xs shrink-0">
                    <span className="font-semibold text-[var(--text-primary)]">
                      {isUserOnClock
                        ? `🔥 轮到 ${team.name} 第 #${draftRoom.currentPickIndex + 1} 顺位（${draftRoom.currentPickIndex < 30 ? '首轮' : '次轮'}）选人！请挑中你的新星：`
                        : draftRoom.completed
                          ? '两轮 60 顺位选秀完毕！点击右上角开启新赛季'
                          : `待选新秀榜（当前由 ${league.teams[currentPickTeamId ?? '']?.name ?? ''} 选人中）`}
                    </span>
                    <span className="text-[10px] text-[var(--text-muted)] shrink-0">
                      余 {draftRoom.availableProspects.length} 人（支持滚动查看次轮淘金黑马）
                    </span>
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 flex-1 min-h-0 overflow-y-auto pr-1">
                    {draftRoom.availableProspects.map((pr) => (
                      <div
                        key={pr.id}
                        className="rounded-lg bg-[var(--bg-deep)]/90 border border-white/10 p-2.5 flex items-center justify-between gap-2 text-xs"
                      >
                        <div className="flex items-center gap-2 min-w-0">
                          <PlayerAvatar
                            englishName={pr.englishName}
                            name={pr.name}
                            size="sm"
                            accentColor="#D4AF37"
                          />
                          <div className="min-w-0">
                            <div className="font-semibold text-[var(--text-primary)] truncate">
                              #{pr.projectedPick} {pr.name}{' '}
                              <span className="text-[10px] text-[var(--text-muted)]">
                                {pr.position} · {pr.age}岁
                              </span>
                            </div>
                            <div className="text-[10px] text-[var(--text-secondary)] truncate">
                              OVR {pr.ovrRange[0]}–{pr.ovrRange[1]} · 潜力 {pr.potRange[0]}–{pr.potRange[1]}
                            </div>
                          </div>
                        </div>
                        {isUserOnClock && (
                          <Button
                            variant="gold"
                            size="sm"
                            onClick={() => {
                              const pickNo = draftRoom.currentPickIndex + 1;
                              const prevIds = new Set(Object.keys(useGameStore.getState().league.players));
                              draftRoomUserPick(pr.id);
                              const nextState = useGameStore.getState().league;
                              const created = Object.values(nextState.players).find(
                                (pl) =>
                                  !prevIds.has(pl.id) &&
                                  pl.teamId === team.id &&
                                  (pl.englishName === pr.englishName || pl.name === pr.name)
                              );
                              if (created) {
                                const curTeam = nextState.teams[team.id];
                                setJustDrafted({
                                  playerId: created.id,
                                  pickNumber: pickNo,
                                  cardData: buildCardDataFromPlayer(
                                    created,
                                    curTeam,
                                    `${nextState.seasonYear} ROOKIE #${pickNo}`,
                                    `${formatMoney(created.contract.currentSalary)} · ${created.contract.yearsRemaining}年新秀约`
                                  ),
                                });
                              }
                            }}
                          >
                            选中
                          </Button>
                        )}
                      </div>
                    ))}
                  </div>
                </div>
              </div>
            )}

            {/* 选秀夜新秀典藏卡即时开箱庆祝横幅 */}
            {justDrafted && (
              <div className="rounded-2xl bg-gradient-to-r from-[var(--accent-gold-soft)]/50 via-[#0E1320]/90 to-black/70 border border-[var(--border-gold)]/75 p-4 flex flex-col sm:flex-row items-center gap-4">
                <div className="w-[168px] shrink-0">
                  <PlayerCard2K
                    data={justDrafted.cardData}
                    variant="grid"
                    onClick={() => setInspectedCard(justDrafted.cardData)}
                  />
                </div>
                <div className="flex-1 min-w-0 space-y-2 text-center sm:text-left">
                  <div className="text-[11px] font-mono-code uppercase tracking-wider text-[var(--accent-gold-hover)]">
                    DRAFT NIGHT ROOKIE REVEAL · 第 #{justDrafted.pickNumber} 顺位选中
                  </div>
                  <h3 className="font-display text-2xl font-extrabold text-[var(--text-primary)] m-0">
                    欢迎 {justDrafted.cardData.name} 加盟{team.city}{team.name}！
                  </h3>
                  <p className="text-xs text-[var(--text-secondary)] m-0">
                    真实即战力 OVR {justDrafted.cardData.ovr} · 位置 {justDrafted.cardData.position} · 已自动签下首轮/次轮新秀标准合约并录入大名单。
                  </p>
                  <div className="flex flex-wrap items-center justify-center sm:justify-start gap-2 pt-1">
                    <Button
                      variant="gold"
                      size="sm"
                      onClick={() => setInspectedCard(justDrafted.cardData)}
                    >
                      <Sparkles className="w-3.5 h-3.5" />
                      <span>3D 赏析 & 导出新秀卡</span>
                    </Button>
                    <Button
                      variant="secondary"
                      size="sm"
                      onClick={() => openPlayer(justDrafted.playerId)}
                    >
                      <span>查看新秀详档 →</span>
                    </Button>
                    <Button
                      variant="ghost"
                      size="sm"
                      onClick={() => setJustDrafted(null)}
                    >
                      收起
                    </Button>
                  </div>
                </div>
              </div>
            )}
          </section>

          {/* 未来 7 年选秀权资产 */}
          <section className="gm-panel p-4">
            <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
              <div className="text-xs text-[var(--text-secondary)]">
                专业模式交易自动校验 <Term id="stepien-rule">Stepien 规则</Term>、
                <Term id="pick-protection">选秀权保护</Term> 与{' '}
                <Term id="pick-swap">选秀权互换</Term>。
              </div>
              <span className="inline-flex items-center gap-1.5 text-xs px-2.5 py-1 rounded-md bg-[var(--bg-deep)] border border-[var(--border-subtle)] text-[var(--status-success)]">
                <ShieldCheck className="w-3.5 h-3.5" /> 未来 7 年首轮滑窗资产监控
              </span>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-7 gap-2">
              {years.map((year) => {
                const firsts = teamPicks.filter((p) => p.year === year && p.round === 1);
                const seconds = teamPicks.filter((p) => p.year === year && p.round === 2);
                return (
                  <div
                    key={year}
                    className="rounded-lg bg-[var(--bg-deep)] border border-[var(--border-subtle)] p-2.5 space-y-1.5"
                  >
                    <div className="font-display text-base font-bold text-[var(--accent-gold)]">
                      {year} 年
                    </div>
                    <div className="text-[11px]">
                      <span className="text-[var(--text-muted)]">首轮：</span>
                      {firsts.length > 0 ? (
                        <span className="text-[var(--text-primary)] font-medium">
                          {firsts.map((p) => p.originalTeamId).join(', ')}
                        </span>
                      ) : (
                        <span className="text-[#F69494]">无首轮</span>
                      )}
                    </div>
                    <div className="text-[11px]">
                      <span className="text-[var(--text-muted)]">次轮：</span>
                      <span className="text-[var(--text-secondary)]">
                        {seconds.length > 0 ? `${seconds.length} 枚` : '无'}
                      </span>
                    </div>
                    {firsts[0] && (
                      <div className="text-[10px] text-[var(--accent-gold-hover)] font-mono-code">
                        估值 {evaluatePickValue(firsts[0], league.seasonYear)}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          </section>

          {/* 乐透新秀深度球探报告 */}
          <section className="gm-panel p-4">
            <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
              <div className="flex items-center gap-2">
                <Trophy className="w-4 h-4 text-[var(--accent-gold)]" />
                <h2 className="font-display text-lg font-bold text-[var(--text-primary)]">
                  {league.seasonYear} 届顶级乐透新秀深度球探报告
                </h2>
              </div>
              <span className="text-xs text-[var(--text-muted)] flex items-center gap-2">
                <span className="px-2 py-0.5 rounded-full bg-[var(--accent-gold-soft)] border border-[var(--border-gold)]/50 text-[var(--accent-gold-hover)] font-mono-code font-bold">
                  剩余球探点数：{league.scoutingPoints ?? 12} / 12
                </span>
                <span>
                  考察逼近隐藏真实值（揭示水货与捡漏）
                </span>
              </span>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
              {league.prospects.map((pr) => (
                <div
                  key={pr.id}
                  className="rounded-lg bg-[var(--bg-deep)]/75 border border-[var(--border-subtle)] p-3.5 space-y-2.5"
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="flex items-center gap-2.5 min-w-0">
                      <PlayerAvatar
                        englishName={pr.englishName}
                        name={pr.name}
                        size="md"
                        accentColor="#D4AF37"
                      />
                      <div className="min-w-0">
                        <div className="flex items-center gap-2 flex-wrap">
                          <span className="font-display text-sm font-bold px-1.5 py-0.5 rounded bg-[var(--accent-gold-soft)] text-[var(--accent-gold-hover)]">
                            预测 #{pr.projectedPick}
                          </span>
                          <span className="font-semibold text-sm text-[var(--text-primary)]">
                            {pr.name}
                          </span>
                          <span className="text-xs text-[var(--text-muted)]">
                            {pr.position} · {pr.age}岁
                          </span>
                        </div>
                        <div className="text-[11px] text-[var(--text-secondary)] mt-0.5 truncate">
                          {pr.englishName} · {pr.schoolOrTeam} · {pr.height} · 模板：{pr.comparison}
                        </div>
                      </div>
                    </div>
                    <div className="flex items-center gap-1.5 shrink-0">
                      {league.phase === 'NBA_DRAFT' &&
                        !league.draftRoom &&
                        teamPicks.some(
                          (pk) => pk.year === league.seasonYear && pk.round === 1
                        ) && (() => {
                          const quickDraftKey = `quick-draft:${pr.id}`;
                          const isConfirming = confirmActionKey === quickDraftKey;
                          return (
                            <Button
                              variant={isConfirming ? 'danger' : 'gold'}
                              size="sm"
                              title={
                                isConfirming
                                  ? `再次点击将直接选中 ${pr.name} 并跳过其余选秀开启新赛季（3 秒后自动取消）`
                                  : `快捷选中 ${pr.name} 并开启下赛季`
                              }
                              onClick={() => {
                                if (!isConfirming) {
                                  setConfirmActionKey(quickDraftKey);
                                  return;
                                }
                                setConfirmActionKey(null);
                                draftRookieAndStartNextSeason(pr.id);
                              }}
                            >
                              <span>{isConfirming ? '确认选中开下季?' : '快捷选中开下季'}</span>
                            </Button>
                          );
                        })()}
                      <Button
                        variant="secondary"
                        size="sm"
                        disabled={pr.scoutedPct >= 100 || (league.scoutingPoints ?? 12) <= 0}
                        onClick={() => scoutProspect(pr.id)}
                      >
                        <Binoculars className="w-3.5 h-3.5" />
                        <span>
                          {pr.scoutedPct >= 100
                            ? '考察完成'
                            : (league.scoutingPoints ?? 12) <= 0
                              ? '点数耗尽'
                              : '深度考察'}
                        </span>
                      </Button>
                    </div>
                  </div>

                  <div className="grid grid-cols-3 gap-2 text-xs">
                    <div className="rounded bg-[var(--bg-panel)] border border-[var(--border-subtle)] px-2.5 py-1.5">
                      <div className="text-[10px] text-[var(--text-muted)]">即战力预测</div>
                      <div className="font-display text-base font-bold text-[var(--text-primary)] tabular-nums">
                        {pr.ovrRange[0] === pr.ovrRange[1]
                          ? pr.ovrRange[0]
                          : `${pr.ovrRange[0]}–${pr.ovrRange[1]}`}
                      </div>
                    </div>
                    <div className="rounded bg-[var(--bg-panel)] border border-[var(--border-subtle)] px-2.5 py-1.5">
                      <div className="text-[10px] text-[var(--text-muted)]">
                        <Term id="player-potential">潜力预测</Term>
                      </div>
                      <div className="font-display text-base font-bold text-[var(--accent-gold)] tabular-nums">
                        {pr.potRange[0] === pr.potRange[1]
                          ? pr.potRange[0]
                          : `${pr.potRange[0]}–${pr.potRange[1]}`}
                      </div>
                    </div>
                    <div className="rounded bg-[var(--bg-panel)] border border-[var(--border-subtle)] px-2.5 py-1.5">
                      <div className="text-[10px] text-[var(--text-muted)]">球探完整度</div>
                      <div className="font-display text-base font-bold text-[var(--status-success)] tabular-nums">
                        {pr.scoutedPct}%
                      </div>
                    </div>
                  </div>
                </div>
              ))}
            </div>
          </section>
        </>
      )}

      {/* ==================== TAB 2: NBA 14 队乐透抽签 ==================== */}
      {activeTab === 'lottery' && (
        <section className="gm-panel p-4 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="font-display text-xl font-bold text-[var(--text-primary)] flex items-center gap-2">
                <Dices className="w-5 h-5 text-[var(--accent-gold)]" />
                <span>NBA 14 队乐透抽签仪（前 4 顺位加权抽签）</span>
              </h2>
              <p className="text-xs text-[var(--text-secondary)] mt-0.5 m-0">
                按当前联盟战绩倒数 14 支球队分配状元概率（倒数前三各 14.0%），抽出前 4 顺位后余下顺位按战绩排布。
              </p>
            </div>
            <Button
              variant="gold"
              size="sm"
              disabled={
                (league.phase !== 'NBA_DRAFT' && league.phase !== 'DRAFT_LOTTERY') ||
                Boolean(league.lotteryCompleted)
              }
              onClick={triggerDraftLottery}
            >
              <Dices className="w-4 h-4" />
              <span>
                {league.lotteryCompleted
                  ? '本季乐透已锁定'
                  : league.phase === 'NBA_DRAFT' || league.phase === 'DRAFT_LOTTERY'
                    ? '运行 14 队乐透抽签'
                    : '休赛期选秀阶段开放'}
              </span>
            </Button>
          </div>

          {league.lotteryResults.length === 0 ? (
            <div className="rounded-xl bg-black/40 border border-white/10 p-8 text-center space-y-2">
              <div className="text-sm text-[var(--text-primary)] font-medium">
                尚未进行本赛季乐透抽签
              </div>
              <div className="text-xs text-[var(--text-muted)]">
                点击右上角「运行 14 队乐透抽签」或推进赛季至总决赛结束自动开奖。
              </div>
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5">
              {league.lotteryResults.map((entry) => {
                const t = league.teams[entry.teamId];
                const isUser = entry.teamId === league.userTeamId;
                return (
                  <div
                    key={entry.pick}
                    onClick={() => openTeam(entry.teamId)}
                    className={`rounded-xl px-3.5 py-2.5 border flex items-center justify-between gap-2 cursor-pointer transition-colors ${
                      entry.pick === 1
                        ? 'bg-[var(--accent-gold-soft)]/55 border-[var(--border-gold)]'
                        : isUser
                          ? 'bg-[var(--accent-team-soft)] border-[var(--accent-team)]/60'
                          : 'bg-black/40 border-white/10 hover:bg-white/[0.04]'
                    }`}
                  >
                    <div className="flex items-center gap-3 min-w-0">
                      <span
                        className={`font-display text-lg font-bold w-8 text-center tabular-nums ${
                          entry.pick <= 4
                            ? 'text-[var(--accent-gold-hover)]'
                            : 'text-[var(--text-secondary)]'
                        }`}
                      >
                        #{entry.pick}
                      </span>
                      {t && (
                        <TeamLogo
                          abbr={t.abbr}
                          name={`${t.city}${t.name}`}
                          primaryColor={t.colors.primary}
                          size="sm"
                        />
                      )}
                      <div className="min-w-0">
                        <div className="text-sm font-semibold text-[var(--text-primary)] truncate">
                          {t?.city}
                          {t?.name}
                          {entry.pick === 1 && (
                            <span className="ml-2 text-[10px] px-1.5 py-0.5 rounded bg-[var(--accent-gold)] text-[#090C12] font-bold">
                              状元签
                            </span>
                          )}
                        </div>
                        <div className="text-[11px] text-[var(--text-muted)] tabular-nums">
                          战绩 {t?.wins}胜-{t?.losses}负 · 原状元概率 {entry.oddsPct.toFixed(1)}%
                        </div>
                      </div>
                    </div>

                    <div className="text-right shrink-0">
                      {entry.movedUp > 0 ? (
                        <span className="inline-flex items-center gap-0.5 text-xs font-bold text-[#6EE7A8] px-2 py-0.5 rounded bg-[#3FB97A]/15 border border-[#3FB97A]/30">
                          <Flame className="w-3 h-3" /> +{entry.movedUp} 逆袭
                        </span>
                      ) : entry.movedUp < 0 ? (
                        <span className="text-xs text-[#FCA5A5] font-mono-code">
                          {entry.movedUp}
                        </span>
                      ) : (
                        <span className="text-xs text-[var(--text-muted)]">持平</span>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </section>
      )}

      {/* ==================== TAB 3: 自由市场多队竞价 + 赛季中买断捡漏 ==================== */}
      {activeTab === 'free-agency' && (
        <div className="space-y-4">
          <section className="gm-panel p-4 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <Sparkles className="w-4 h-4 text-[var(--accent-gold)]" />
                <h2 className="font-display text-lg font-bold text-[var(--text-primary)]">
                  {team.city}
                  {team.name} 自由市场特例与空间总览
                </h2>
                <span className="text-[11px] px-2 py-0.5 rounded-full bg-black/45 border border-white/10 text-[var(--accent-gold-hover)]">
                  <Term id={capTierInfo.glossaryId}>{capTierInfo.label}</Term>
                </span>
                {team.hardCappedAtFirstApron && (
                  <span className="text-[11px] px-2 py-0.5 rounded-full bg-[#EB5E5E]/20 border border-[#EB5E5E]/50 text-[#FCA5A5] inline-flex items-center gap-1">
                    <ShieldAlert className="w-3 h-3" />
                    <Term id="hard-cap">第一土豪线硬帽激活</Term>
                  </span>
                )}
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <Button
                  variant="secondary"
                  size="sm"
                  disabled={
                    league.freeAgents.length === 0 ||
                    (league.phase !== 'NBA_DRAFT' &&
                      league.phase !== 'OPTIONS_AND_QO' &&
                      league.phase !== 'FREE_AGENCY')
                  }
                  onClick={advanceFreeAgencyDay}
                >
                  <FastForward className="w-3.5 h-3.5 text-[var(--accent-gold)]" />
                  <span>
                    {league.phase === 'NBA_DRAFT' ||
                    league.phase === 'OPTIONS_AND_QO' ||
                    league.phase === 'FREE_AGENCY'
                      ? '推进自由市场 1 天（AI 竞价抢人）'
                      : '休赛期开放 AI 竞价'}
                  </span>
                </Button>
                {(() => {
                  const isOffseasonNow =
                    league.phase === 'NBA_DRAFT' ||
                    league.phase === 'OPTIONS_AND_QO' ||
                    league.phase === 'FREE_AGENCY' ||
                    league.phase === 'DRAFT_LOTTERY';
                  const expiringSalary = isOffseasonNow
                    ? Object.values(league.players)
                        .filter(
                          (pl) =>
                            pl.teamId === team.id &&
                            pl.contract.yearsRemaining <= 1 &&
                            !pl.contract.isRFA &&
                            !pl.contract.signedRecently
                        )
                        .reduce((s, pl) => s + pl.contract.currentSalary, 0)
                    : 0;
                  const releasableTotal = team.capHoldsTotal + expiringSalary;
                  if (releasableTotal <= 0) return null;
                  const renounceKey = 'renounce-cap-holds';
                  const isConfirmingRenounce = confirmActionKey === renounceKey;
                  return (
                    <Button
                      variant={isConfirmingRenounce ? 'danger' : 'secondary'}
                      size="sm"
                      onClick={() => {
                        if (!isConfirmingRenounce) {
                          setConfirmActionKey(renounceKey);
                          return;
                        }
                        setConfirmActionKey(null);
                        renounceTeamCapHolds();
                      }}
                      title={
                        isConfirmingRenounce
                          ? '再次点击将永久放弃占帽额与对应球员鸟权以释放裸薪资空间（不可撤销，3 秒后自动取消）'
                          : '放弃全部待签球员占帽额与到期鸟权以释放裸薪资空间（将同步失去对应球员鸟权）'
                      }
                    >
                      <span>
                        {isConfirmingRenounce
                          ? `确认放弃 ${formatMoney(releasableTotal)} 占帽?`
                          : `放弃 ${formatMoney(releasableTotal)} 占帽/到期空间`}
                      </span>
                    </Button>
                  );
                })()}
              </div>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2.5 text-xs">
              <div className="rounded-lg bg-black/45 border border-white/10 p-2.5">
                <div className="text-[10px] text-[var(--text-muted)]">
                  <Term id="cap-space">裸薪资空间</Term>
                </div>
                <div className="font-display text-lg font-bold text-[#6EE7A8] tabular-nums mt-0.5">
                  {formatMoney(capSpace)}
                </div>
              </div>
              <div className="rounded-lg bg-black/45 border border-white/10 p-2.5">
                <div className="text-[10px] text-[var(--text-muted)]">
                  <Term id="cap-hold">Cap Hold / 延伸死钱</Term>
                </div>
                <div className="font-display text-lg font-bold text-[var(--text-primary)] tabular-nums mt-0.5">
                  {formatMoney(team.capHoldsTotal)}
                  {(team.deadCapTotal ?? 0) > 0 && (
                    <span className="block text-[10px] font-mono-code text-[#FCA5A5]">
                      不可清死钱 {formatMoney(team.deadCapTotal ?? 0)}
                    </span>
                  )}
                </div>
              </div>
              <div className="rounded-lg bg-black/45 border border-white/10 p-2.5">
                <div className="text-[10px] text-[var(--text-muted)]">
                  <Term id="full-mle">全额中产</Term>
                </div>
                <div className="font-display text-lg font-bold text-[var(--accent-gold)] tabular-nums mt-0.5">
                  {formatMoney(team.exceptions.fullMleRemaining)}
                </div>
              </div>
              <div className="rounded-lg bg-black/45 border border-white/10 p-2.5">
                <div className="text-[10px] text-[var(--text-muted)]">
                  <Term id="taxpayer-mle">迷你中产</Term>
                </div>
                <div className="font-display text-lg font-bold text-[var(--accent-gold-hover)] tabular-nums mt-0.5">
                  {capTier === 'second-apron'
                    ? '禁用'
                    : formatMoney(team.exceptions.taxpayerMleRemaining)}
                </div>
              </div>
              <div className="rounded-lg bg-black/45 border border-white/10 p-2.5">
                <div className="text-[10px] text-[var(--text-muted)]">
                  <Term id="room-mle">空间中产</Term>
                </div>
                <div className="font-display text-lg font-bold text-[var(--text-primary)] tabular-nums mt-0.5">
                  {formatMoney(team.exceptions.roomMleRemaining)}
                </div>
              </div>
              <div className="rounded-lg bg-black/45 border border-white/10 p-2.5">
                <div className="text-[10px] text-[var(--text-muted)]">
                  <Term id="bi-annual-exception">双年特例</Term>
                </div>
                <div className="font-display text-lg font-bold text-[var(--text-primary)] tabular-nums mt-0.5">
                  {team.exceptions.baeAvailable ? formatMoney(league.capRules.bae) : '不可用'}
                </div>
              </div>
            </div>
          </section>

          {/* 赛季中老将买断捡漏市场 */}
          {league.buyoutPool.length > 0 && (
            <section className="gm-panel p-4 border-[#3FD085]/40 space-y-2.5">
              <div className="flex items-center justify-between">
                <h2 className="font-display text-base font-bold text-[#6EE7A8]">
                  赛季中买断捡漏市场（Buyout Market · 老将底薪 {formatMoney(getVetMinSalary(league.capRules))} 即签即用）
                </h2>
                <span className="text-xs text-[var(--text-muted)]">
                  适合季后赛冲刺期补充老将经验与外线深度
                </span>
              </div>
              <div className="grid grid-cols-1 md:grid-cols-3 gap-2.5 text-xs">
                {league.buyoutPool.map((b) => (
                  <div
                    key={b.id}
                    className="rounded-xl bg-black/45 border border-white/10 p-3 flex items-center justify-between gap-2"
                  >
                    <div className="flex items-center gap-2.5 min-w-0">
                      <PlayerAvatar
                        englishName={b.englishName}
                        name={b.name}
                        size="sm"
                        accentColor="#3FD085"
                      />
                      <div className="min-w-0">
                        <div className="font-semibold text-sm text-[var(--text-primary)] truncate">
                          {b.name}{' '}
                          <span className="text-[var(--accent-gold)] font-display">OVR {b.ovr}</span>
                        </div>
                        <div className="text-[11px] text-[var(--text-secondary)] truncate">
                          {b.position} · {b.age}岁 · {b.archetype}
                        </div>
                      </div>
                    </div>
                    <Button
                      variant="gold"
                      size="sm"
                      disabled={
                        b.waivedByTeamId === league.userTeamId ||
                        league.phase === 'PLAY_IN' ||
                        league.phase === 'PLAYOFFS' ||
                        league.phase === 'SEASON_REVIEW' ||
                        league.phase === 'MORATORIUM'
                      }
                      onClick={() => signBuyoutPlayer(b.id)}
                    >
                      {b.waivedByTeamId === league.userTeamId
                        ? '本队刚裁(禁签回)'
                        : league.phase === 'PLAYOFFS' || league.phase === 'PLAY_IN'
                          ? '季后赛封窗'
                          : '底薪签下'}
                    </Button>
                  </div>
                ))}
              </div>
            </section>
          )}

          {/* 自由球员池 */}
          <section className="gm-panel p-4 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="text-sm font-semibold text-[var(--text-primary)]">
                自由球员竞价市场（<Term id="bird-rights">鸟权</Term> /{' '}
                <Term id="restricted-free-agent">RFA 报价匹配</Term> / 各类中产特例）
              </div>
              <span className="text-xs text-[var(--text-muted)]">
                球员会综合考量报价、本队战绩争冠前景与化学反应；犹豫太久会被 AI 抢签！
              </span>
            </div>

            {league.freeAgents.length > 0 && (
              <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-white/[0.08]">
                <div className="flex flex-wrap items-center gap-2">
                  <div
                    role="group"
                    aria-label="按位置筛选自由球员"
                    className="inline-flex items-center p-0.5 rounded-lg bg-black/50 border border-white/12 text-[11px]"
                  >
                    {FA_POS_OPTIONS.map((pos) => (
                      <button
                        key={pos}
                        type="button"
                        onClick={() => setFaPosFilter(pos)}
                        className={`h-7 px-2 rounded-md cursor-pointer transition-colors ${
                          faPosFilter === pos
                            ? 'bg-[var(--bg-elevated)] text-[var(--accent-gold-hover)] font-semibold'
                            : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                        }`}
                      >
                        {pos}
                      </button>
                    ))}
                  </div>

                  <CustomSelect
                    size="sm"
                    value={String(faMinOvr)}
                    options={FA_MIN_OVR_OPTIONS}
                    onChange={(v) => setFaMinOvr(Number(v))}
                    ariaLabel="自由球员最低 OVR 筛选"
                    className="w-32"
                  />

                  <CustomSelect
                    size="sm"
                    value={String(faMaxAge)}
                    options={FA_MAX_AGE_OPTIONS}
                    onChange={(v) => setFaMaxAge(Number(v))}
                    ariaLabel="自由球员最高年龄筛选"
                    className="w-40"
                  />

                  {hasActiveFaFilters && (
                    <button
                      type="button"
                      onClick={() => {
                        setFaPosFilter('ALL');
                        setFaMinOvr(0);
                        setFaMaxAge(99);
                      }}
                      className="h-8 px-2.5 rounded-lg bg-white/[0.06] hover:bg-white/[0.11] border border-white/15 text-[11px] text-[var(--accent-gold-hover)] cursor-pointer transition-colors"
                    >
                      重置筛选
                    </button>
                  )}
                </div>

                <span className="text-[11px] text-[var(--text-muted)] tabular-nums">
                  显示 <strong className="text-[var(--text-primary)]">{filteredFreeAgents.length}</strong> / {league.freeAgents.length} 人
                </span>
              </div>
            )}

            {league.freeAgents.length === 0 ? (
              <div className="rounded-xl bg-black/40 border border-white/10 p-6 text-center text-xs text-[var(--text-muted)]">
                本届自由球员市场已全部签约完毕。
              </div>
            ) : filteredFreeAgents.length === 0 ? (
              <div className="rounded-xl bg-black/40 border border-white/10 p-6 text-center space-y-2">
                <div className="text-xs font-semibold text-[var(--text-primary)]">
                  当前筛选条件下暂无符合条件的自由球员
                </div>
                <button
                  type="button"
                  onClick={() => {
                    setFaPosFilter('ALL');
                    setFaMinOvr(0);
                    setFaMaxAge(99);
                  }}
                  className="px-3 py-1 rounded-lg bg-white/[0.06] hover:bg-white/[0.11] border border-white/15 text-xs text-[var(--accent-gold-hover)] cursor-pointer"
                >
                  清除筛选条件
                </button>
              </div>
            ) : (
              <div className="grid grid-cols-1 lg:grid-cols-2 gap-3">
                {filteredFreeAgents.map((fa) => {
                  const chosenMethod = getDefaultMethodForCandidate(fa);
                  const evalResult = evaluateFreeAgentSigning(league, fa, chosenMethod);
                  const methodOptions = SIGNING_METHODS.map((m) => ({
                    value: m,
                    label: SIGNING_METHOD_META[m].label,
                  }));
                  const isOwnRfa = fa.isRFA && fa.formerTeamId === team.id;

                  return (
                    <div
                      key={fa.id}
                      className={`rounded-xl p-3.5 border space-y-2.5 ${
                        isOwnRfa
                          ? 'bg-[var(--accent-gold-soft)]/35 border-[var(--border-gold)]'
                          : 'bg-black/40 border-white/10'
                      }`}
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div className="flex items-center gap-2.5 min-w-0">
                          <PlayerAvatar
                            englishName={fa.englishName}
                            name={fa.name}
                            size="md"
                            accentColor={isOwnRfa ? '#D4AF37' : team.colors.primary}
                          />
                          <div className="min-w-0">
                            <div className="flex flex-wrap items-center gap-2">
                              <span className="font-display text-lg font-bold text-[var(--accent-gold)] tabular-nums">
                                {fa.ovr}
                              </span>
                              <span className="font-semibold text-sm text-[var(--text-primary)]">
                                {fa.name}
                              </span>
                              <span className="text-xs text-[var(--text-muted)]">
                                {fa.position} · {fa.age}岁 · 潜力 {fa.pot}
                              </span>
                              {isOwnRfa && (
                                <span className="text-[10px] px-1.5 py-0.5 rounded bg-[var(--accent-gold)] text-[#090C12] font-bold">
                                  本队 RFA · 已开 <Term id="qualifying-offer">QO</Term>
                                </span>
                              )}
                            </div>
                            <div className="text-[11px] text-[var(--text-secondary)] mt-0.5 truncate">
                              {fa.englishName} · {fa.archetype}
                            </div>
                          </div>
                        </div>

                        <div className="text-right shrink-0">
                          <div className="font-display text-base font-bold text-[var(--text-primary)] tabular-nums">
                            {formatMoney(fa.askingSalary)}/年
                          </div>
                          <div className="text-[10px] text-[var(--text-muted)]">
                            期望 {fa.yearsDesired} 年
                          </div>
                        </div>
                      </div>

                      <div className="flex flex-wrap items-center gap-2 pt-1">
                        <CustomSelect
                          value={chosenMethod}
                          options={methodOptions}
                          onChange={(val) =>
                            setSelectedMethodByFa((prev) => ({
                              ...prev,
                              [fa.id]: val as SigningMethod,
                            }))
                          }
                          size="sm"
                          ariaLabel={`为 ${fa.name} 选择签约特例`}
                          className="flex-1 min-w-[180px]"
                        />
                        <Button
                          variant={evalResult.ok ? 'gold' : 'secondary'}
                          size="sm"
                          disabled={!evalResult.ok}
                          onClick={() => signFreeAgentCandidate(fa.id, chosenMethod)}
                        >
                          <UserPlus className="w-3.5 h-3.5" />
                          <span>{isOwnRfa ? '匹配报价留队' : '提交报价签约'}</span>
                        </Button>
                      </div>

                      <div
                        className={`text-[11px] flex items-center gap-1.5 ${
                          evalResult.ok ? 'text-[#6EE7A8]' : 'text-[#FCA5A5]'
                        }`}
                      >
                        {evalResult.ok ? (
                          <>
                            <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
                            <span>
                              合规可签：{formatMoney(evalResult.effectiveSalary)}/年
                              {evalResult.triggersHardCap ? '（将激活第一土豪线硬帽）' : ''}
                            </span>
                          </>
                        ) : (
                          <>
                            <ShieldAlert className="w-3.5 h-3.5 shrink-0" />
                            <span>{evalResult.reason}</span>
                          </>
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

      {/* ==================== TAB 4: 休赛期 PO/TO 选项决策 + 赛季中提前续约 ==================== */}
      {activeTab === 'contracts' && (
        <div className="space-y-4">
          <section className="gm-panel p-4 space-y-3">
            <div>
              <h2 className="font-display text-lg font-bold text-[var(--accent-gold-hover)]">
                休赛期球队选项 / 球员选项决策（TO & PO）
              </h2>
              <p className="text-xs text-[var(--text-secondary)] m-0">
                决定是否执行新秀/老将的球队选项（TO），或应对核心球星跳出球员选项（PO）试水自由市场。
              </p>
            </div>

            {league.pendingOptions.length === 0 ? (
              <div className="rounded-xl bg-black/40 border border-white/10 p-5 text-xs text-[var(--text-muted)] text-center">
                当前不在休赛期选项窗口（总决赛落幕进入休赛期后将自动生成本队待决 PO/TO 清单）。
              </div>
            ) : (
              <div className="grid grid-cols-1 md:grid-cols-2 gap-3 text-xs">
                {league.pendingOptions.map((opt) => (
                  <div
                    key={opt.playerId}
                    className="rounded-xl bg-black/45 border border-white/10 p-3.5 flex items-center justify-between gap-3"
                  >
                    <div className="flex items-center gap-2.5 min-w-0">
                      {league.players[opt.playerId] && (
                        <PlayerAvatar
                          englishName={league.players[opt.playerId].englishName}
                          name={opt.playerName}
                          size="sm"
                          accentColor={team.colors.primary}
                        />
                      )}
                      <div className="min-w-0">
                        <div className="flex items-center gap-2 flex-wrap">
                          {league.players[opt.playerId] ? (
                            <button
                              type="button"
                              onClick={() => openPlayer(opt.playerId)}
                              className="font-semibold text-sm text-[var(--text-primary)] hover:text-[var(--accent-gold-hover)] cursor-pointer transition-colors"
                            >
                              {opt.playerName}
                            </button>
                          ) : (
                            <span className="font-semibold text-sm text-[var(--text-primary)]">
                              {opt.playerName}
                            </span>
                          )}
                          <span className="text-[10px] px-1.5 py-0.5 rounded bg-[var(--accent-gold-soft)] text-[var(--accent-gold-hover)] font-mono-code">
                            {opt.optionType === 'team' ? '球队选项 TO' : '球员选项 PO'}
                          </span>
                        </div>
                        <div className="text-[11px] text-[var(--text-secondary)] mt-0.5">
                          OVR {opt.ovr} · {opt.age}岁 · 下季选项年薪 {formatMoney(opt.salary)}
                        </div>
                      </div>
                    </div>

                    {opt.resolved ? (
                      <span className="text-xs text-[#6EE7A8] font-medium">
                        {opt.decision === 'exercised' ? '✓ 已执行留队' : '✓ 已放弃/跳出'}
                      </span>
                    ) : (
                      <div className="flex items-center gap-1.5 shrink-0">
                        <Button
                          variant="gold"
                          size="sm"
                          onClick={() => resolveOption(opt.playerId, 'exercised')}
                        >
                          执行选项
                        </Button>
                        <Button
                          variant="secondary"
                          size="sm"
                          onClick={() => resolveOption(opt.playerId, 'declined')}
                        >
                          拒绝/释放空间
                        </Button>
                      </div>
                    )}
                  </div>
                ))}
              </div>
            )}
          </section>

          <section className="gm-panel p-4 space-y-3">
            <div>
              <h2 className="font-display text-lg font-bold text-[var(--text-primary)]">
                赛季中提前续约谈判（Contract Extensions · 剩余 ≤ 3 年合同球员）
              </h2>
              <p className="text-xs text-[var(--text-secondary)] m-0">
                提前锁定核心长约可防止其成为自由球员流失，并立即提升球员士气 +10（合同留队满 3 年晋升完整鸟权）。
              </p>
            </div>

            {eligibleForExtension.length === 0 ? (
              <div className="rounded-xl bg-black/40 border border-white/10 p-5 text-xs text-[var(--text-muted)] text-center">
                当前阵容暂无剩余年限 ≤ 3 年的可提前续约球员。
              </div>
            ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5 text-xs">
              {eligibleForExtension.map((p) => {
                const suggestedSal = getSuggestedExtensionSalary(p, league.capRules);
                const actualAdded = Math.min(3, Math.max(1, 5 - p.contract.yearsRemaining));
                return (
                  <div
                    key={p.id}
                    className="rounded-xl bg-black/45 border border-white/10 p-3 flex items-center justify-between gap-2"
                  >
                    <div className="flex items-center gap-2.5 min-w-0">
                      <PlayerAvatar
                        englishName={p.englishName}
                        name={p.name}
                        size="sm"
                        accentColor={team.colors.primary}
                      />
                      <div className="min-w-0">
                        <button
                          type="button"
                          onClick={() => openPlayer(p.id)}
                          className="font-semibold text-sm text-[var(--text-primary)] hover:text-[var(--accent-gold-hover)] truncate block max-w-full cursor-pointer transition-colors"
                        >
                          {p.name}{' '}
                          <span className="text-[var(--accent-gold)] font-display">OVR {p.ovr}</span>
                        </button>
                        <div className="text-[11px] text-[var(--text-secondary)]">
                          {p.age}岁 · 现薪 {formatMoney(p.contract.currentSalary)}（余{' '}
                          {p.contract.yearsRemaining} 年）
                        </div>
                      </div>
                    </div>
                    <Button
                      variant="secondary"
                      size="sm"
                      disabled={
                        Boolean(p.contract.signedRecently) ||
                        league.phase === 'PLAY_IN' ||
                        league.phase === 'PLAYOFFS' ||
                        league.phase === 'MORATORIUM' ||
                        league.phase === 'SEASON_REVIEW'
                      }
                      onClick={() => extendPlayer(p.id, actualAdded, suggestedSal)}
                    >
                      <FileSignature className="w-3.5 h-3.5 text-[var(--accent-gold)]" />
                      <span>
                        {p.contract.signedRecently
                          ? '已签冷冻期'
                          : `+${actualAdded}年 ${formatMoney(suggestedSal)}/年`}
                      </span>
                    </Button>
                  </div>
                );
              })}
            </div>
            )}
          </section>
        </div>
      )}

      <PlayerCardInspectorModal
        data={inspectedCard}
        onClose={() => setInspectedCard(null)}
      />
    </div>
  );
};

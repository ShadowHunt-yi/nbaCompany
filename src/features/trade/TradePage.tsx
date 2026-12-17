import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowLeftRight,
  CheckCircle2,
  Clock,
  Download,
  Lock,
  Plus,
  RotateCcw,
  Scale,
  Search,
  ShieldAlert,
  Sparkles,
  Tag,
  Trash2,
  Wand2,
} from 'lucide-react';
import { exportPosterPng } from '@/utils/posterExport';
import {
  evaluatePickValue,
  evaluatePlayerValue,
  findMakeItWorkPackages,
  findTradeOffers,
  formatMoney,
  getCapTierLabel,
  getGlossaryEntry,
  getPlayerStockTrend,
  getTeamGmPersonality,
  GM_PERSONALITY_META,
  isPlayerUntouchable,
  validateTrade,
  type PickProtection,
  type Player,
} from '@/domain';
import { useGameStore } from '@/store/useGameStore';
import { Button } from '@/components/primitives/Button';
import { CustomSelect } from '@/components/primitives/CustomSelect';
import { CustomSlider } from '@/components/primitives/CustomSlider';
import { Term } from '@/components/glossary/Term';
import { TeamLogo } from '@/components/visuals/TeamLogo';
import { PlayerAvatar } from '@/components/visuals/PlayerAvatar';

const PROTECTION_OPTIONS: { value: PickProtection; label: string }[] = [
  { value: 'unprotected', label: '无保护' },
  { value: 'top-3', label: '前3保护' },
  { value: 'top-5', label: '前5保护' },
  { value: 'top-10', label: '前10保护' },
  { value: 'lottery', label: '乐透保护' },
];

export const TradePage: React.FC = () => {
  const league = useGameStore((s) => s.league);
  const mode = useGameStore((s) => s.mode);
  const tradeDraft = useGameStore((s) => s.tradeDraft);
  const tradeHistory = useGameStore((s) => s.tradeHistory);

  const setTradePartnerTeam = useGameStore((s) => s.setTradePartnerTeam);
  const addTradeTeamSlot = useGameStore((s) => s.addTradeTeamSlot);
  const removeTradeTeamSlot = useGameStore((s) => s.removeTradeTeamSlot);
  const togglePlayerInTrade = useGameStore((s) => s.togglePlayerInTrade);
  const togglePickInTrade = useGameStore((s) => s.togglePickInTrade);
  const setPickProtectionInTrade = useGameStore((s) => s.setPickProtectionInTrade);
  const togglePickSwapInTrade = useGameStore((s) => s.togglePickSwapInTrade);
  const setPlayerDestination = useGameStore((s) => s.setPlayerDestination);
  const setPickDestination = useGameStore((s) => s.setPickDestination);
  const setTeamCashOut = useGameStore((s) => s.setTeamCashOut);
  const setCashDestination = useGameStore((s) => s.setCashDestination);
  const setTeamTpeUsed = useGameStore((s) => s.setTeamTpeUsed);
  const resetTradeDraft = useGameStore((s) => s.resetTradeDraft);
  const loadProposalIntoDraft = useGameStore((s) => s.loadProposalIntoDraft);
  const commitCurrentTrade = useGameStore((s) => s.commitCurrentTrade);
  const togglePlayerTradeBlock = useGameStore((s) => s.togglePlayerTradeBlock);
  const openPlayer = useGameStore((s) => s.openPlayer);

  const [finderOpen, setFinderOpen] = useState(false);
  const [finderPlayerId, setFinderPlayerId] = useState('');
  const [makeItWorkOpen, setMakeItWorkOpen] = useState(false);
  const [miwFallbackTargetId, setMiwFallbackTargetId] = useState('');

  const userRoster = useMemo(
    () =>
      Object.values(league.players)
        .filter((p) => p.teamId === league.userTeamId)
        .sort((a, b) => b.ovr - a.ovr),
    [league.players, league.userTeamId]
  );

  const userDraftSlot = useMemo(
    () => tradeDraft.teams.find((t) => t.teamId === league.userTeamId),
    [tradeDraft.teams, league.userTeamId]
  );
  const hasDraftPackage = Boolean(
    userDraftSlot && (userDraftSlot.playersOut.length > 0 || userDraftSlot.picksOut.length > 0)
  );

  const effectiveFinderId =
    finderPlayerId && userRoster.some((p) => p.id === finderPlayerId)
      ? finderPlayerId
      : userRoster[1]?.id || userRoster[0]?.id || '';

  // 关键修复：若用户已在下方交易机勾选了多名球员/选秀权，Trade Finder 自动按「完整筹码包」向全联盟 29 队寻价！
  const activeFinderPackage = useMemo(() => {
    if (hasDraftPackage && userDraftSlot) {
      return {
        teamId: league.userTeamId,
        playerIds: userDraftSlot.playersOut,
        picks: userDraftSlot.picksOut,
        cashOut: mode === 'pro' ? userDraftSlot.cashOut : 0,
      };
    }
    return effectiveFinderId
      ? { teamId: league.userTeamId, playerIds: [effectiveFinderId], picks: [], cashOut: 0 }
      : null;
  }, [hasDraftPackage, userDraftSlot, league.userTeamId, mode, effectiveFinderId]);

  const activePackageTotalValue = useMemo(() => {
    if (!activeFinderPackage) return 0;
    const pVal = activeFinderPackage.playerIds.reduce(
      (s, id) =>
        s +
        (league.players[id]
          ? evaluatePlayerValue(league.players[id], league.capRules.salaryCap)
          : 0),
      0
    );
    const pkVal = activeFinderPackage.picks.reduce(
      (s, pk) => s + evaluatePickValue(pk, league.seasonYear),
      0
    );
    return pVal + pkVal;
  }, [activeFinderPackage, league.players, league.seasonYear, league.capRules.salaryCap]);

  const finderOffers = useMemo(
    () => (finderOpen && activeFinderPackage ? findTradeOffers(activeFinderPackage, league, mode) : []),
    [finderOpen, activeFinderPackage, league, mode]
  );

  // BBGM 风格「还差什么能成交？」反向求购：优先读取第 2 支交易球队已勾选的目标球员/选秀权，未勾选时允许快选对方任意球员
  const primaryPartnerSlot = tradeDraft.teams[1];
  const primaryPartnerTeam = primaryPartnerSlot ? league.teams[primaryPartnerSlot.teamId] : undefined;
  const primaryPartnerRoster = useMemo(
    () =>
      primaryPartnerSlot
        ? Object.values(league.players)
            .filter((p) => p.teamId === primaryPartnerSlot.teamId)
            .sort((a, b) => b.ovr - a.ovr)
        : [],
    [league.players, primaryPartnerSlot]
  );
  const hasPartnerTargets = Boolean(
    primaryPartnerSlot &&
      (primaryPartnerSlot.playersOut.length > 0 || primaryPartnerSlot.picksOut.length > 0)
  );
  const effectiveMiwTargetPlayerId =
    miwFallbackTargetId && primaryPartnerRoster.some((p) => p.id === miwFallbackTargetId)
      ? miwFallbackTargetId
      : primaryPartnerRoster[0]?.id ?? '';

  const makeItWorkOptions = useMemo(() => {
    if (!makeItWorkOpen || !primaryPartnerSlot) return [];
    const targetPlayerIds = hasPartnerTargets
      ? primaryPartnerSlot.playersOut
      : effectiveMiwTargetPlayerId
        ? [effectiveMiwTargetPlayerId]
        : [];
    const targetPicks = hasPartnerTargets ? primaryPartnerSlot.picksOut : [];
    if (targetPlayerIds.length === 0 && targetPicks.length === 0) return [];
    return findMakeItWorkPackages(
      primaryPartnerSlot.teamId,
      targetPlayerIds,
      targetPicks,
      league,
      mode
    );
  }, [
    makeItWorkOpen,
    primaryPartnerSlot,
    hasPartnerTargets,
    effectiveMiwTargetPlayerId,
    league,
    mode,
  ]);

  const tradeBlockPlayers = useMemo(
    () => userRoster.filter((p) => p.onTradeBlock),
    [userRoster]
  );

  const validation = useMemo(
    () => validateTrade(tradeDraft, league, mode),
    [tradeDraft, league, mode]
  );

  const usedTeamIds = new Set(tradeDraft.teams.map((t) => t.teamId));
  const blockingViolations = validation.violations.filter((v) => v.severity === 'blocking');
  const warningViolations = validation.violations.filter((v) => v.severity === 'warning');

  const anyPartnerCooling = useMemo(
    () =>
      mode === 'pro' &&
      tradeDraft.teams.some((t, idx) => {
        if (idx === 0) return false;
        const tm = league.teams[t.teamId];
        return Boolean(tm?.tradeCooldownUntil && league.currentDate < tm.tradeCooldownUntil);
      }),
    [mode, tradeDraft.teams, league.teams, league.currentDate]
  );

  const canSubmit = validation.valid && validation.allAiAccepted;
  const canProbeOffer =
    mode === 'pro' && validation.valid && !validation.allAiAccepted && !anyPartnerCooling;
  const submitDisabledReason = useMemo(() => {
    if (canSubmit) return undefined;
    if (blockingViolations.length > 0) {
      return `存在 ${blockingViolations.length} 项违规阻断：${blockingViolations[0].message}`;
    }
    if (!validation.valid) {
      return '请至少选择双方的交易筹码（球员或选秀权）';
    }
    if (!validation.allAiAccepted) {
      const rejectTeam = validation.teamSummaries.find(
        (s) => s.teamId !== league.userTeamId && !s.aiAccepted
      );
      return rejectTeam
        ? `对方球队暂不同意：${rejectTeam.aiFeedback}`
        : '尚有参与交易的 AI 球队未同意本报价';
    }
    return undefined;
  }, [canSubmit, blockingViolations, validation.valid, validation.allAiAccepted, validation.teamSummaries, league.userTeamId]);

  // 缓存各队球员列表、选秀权列表与球队下拉选项，避免拖动现金滑块时每帧重排全联盟 360 名球员
  const playersByTeamId = useMemo(() => {
    const map: Record<string, Player[]> = {};
    for (const p of Object.values(league.players)) {
      (map[p.teamId] ??= []).push(p);
    }
    for (const list of Object.values(map)) {
      list.sort((a, b) => b.ovr - a.ovr);
    }
    return map;
  }, [league.players]);

  const picksByTeamId = useMemo(() => {
    const map: Record<string, typeof league.picks> = {};
    for (const pk of league.picks) {
      (map[pk.ownerTeamId] ??= []).push(pk);
    }
    for (const list of Object.values(map)) {
      list.sort((a, b) => a.year - b.year || a.round - b.round);
    }
    return map;
  }, [league.picks]);

  const sortedTeamsForPartner = useMemo(
    () =>
      Object.values(league.teams).sort(
        (a, b) => b.wins - a.wins || a.losses - b.losses
      ),
    [league.teams]
  );

  // 按参与交易的球队组合缓存每个槽位的目标下家选项数组，避免现金滑块拖动时击穿 TradePlayerRow 的 React.memo
  const slotTeamIdsKey = tradeDraft.teams.map((t) => t.teamId).join(',');
  const otherTeamOptionsByTeamId = useMemo(() => {
    const ids = slotTeamIdsKey ? slotTeamIdsKey.split(',') : [];
    const map: Record<string, { id: string; name: string }[]> = {};
    for (const tid of ids) {
      map[tid] = ids
        .filter((otherId) => otherId !== tid)
        .map((otherId) => league.teams[otherId])
        .filter(Boolean)
        .map((t) => ({ id: t.id, name: t.name }));
    }
    return map;
  }, [slotTeamIdsKey, league.teams]);

  const userSummary = useMemo(
    () => validation.teamSummaries.find((s) => s.teamId === league.userTeamId),
    [validation.teamSummaries, league.userTeamId]
  );

  // 实时汇总用户球队「送出 vs 得到」资产数量，供底部粘性对比提交栏展示
  const stickyPackageCounts = useMemo(() => {
    const outPlayers = userDraftSlot?.playersOut.length ?? 0;
    const outPicks = userDraftSlot?.picksOut.length ?? 0;
    let inPlayers = 0;
    let inPicks = 0;
    const allIds = tradeDraft.teams.map((t) => t.teamId);

    for (const slot of tradeDraft.teams) {
      if (slot.teamId === league.userTeamId) continue;
      const otherIds = allIds.filter((id) => id !== slot.teamId);
      const fallbackDest = otherIds[0];
      for (const pid of slot.playersOut) {
        const dest = slot.playerDestinations?.[pid];
        const resolved = dest && otherIds.includes(dest) ? dest : fallbackDest;
        if (resolved === league.userTeamId) inPlayers += 1;
      }
      for (const pk of slot.picksOut) {
        const dest = slot.pickDestinations?.[pk.id];
        const resolved = dest && otherIds.includes(dest) ? dest : fallbackDest;
        if (resolved === league.userTeamId) inPicks += 1;
      }
    }

    const totalAssetsSelected = tradeDraft.teams.reduce(
      (sum, t) =>
        sum + t.playersOut.length + t.picksOut.length + (mode === 'pro' && t.cashOut > 0 ? 1 : 0),
      0
    );

    return { outPlayers, outPicks, inPlayers, inPicks, totalAssetsSelected };
  }, [tradeDraft.teams, league.userTeamId, userDraftSlot, mode]);

  return (
    <div className="space-y-4 min-w-0">
      {/* 顶部模式横幅与操作工具栏 */}
      <section className="gm-panel p-3.5 flex flex-wrap items-center justify-between gap-3">
        <div className="min-w-0 flex-1">
          {mode === 'simple' ? (
            <div className="flex items-center gap-2.5">
              <span className="w-7 h-7 rounded-lg bg-[#5896F7]/15 border border-[#5896F7]/35 flex items-center justify-center shrink-0">
                <Sparkles className="w-4 h-4 text-[#8AB4FA]" />
              </span>
              <div className="min-w-0">
                <div className="text-sm font-semibold text-[var(--text-primary)]">
                  自由交易模式：系统自动配平薪资，你只需判断球员价值
                </div>
                <div className="text-xs text-[var(--text-secondary)]">
                  支持单换单或单换多（可附加选秀权）；双模式共享完全一致的客观 TradeValue 估值体系。
                </div>
              </div>
            </div>
          ) : (
            <div className="flex items-center gap-2.5">
              <span className="w-7 h-7 rounded-lg bg-[var(--accent-gold-soft)] border border-[var(--border-gold)] flex items-center justify-center shrink-0">
                <Scale className="w-4 h-4 text-[var(--accent-gold)]" />
              </span>
              <div className="min-w-0">
                <div className="text-sm font-semibold text-[var(--accent-gold-hover)]">
                  专业模式（联盟 CBA 合规校验）：最多支持 4 队交易 · 实时校验{' '}
                  <Term id="salary-matching">薪资配平</Term>、<Term id="first-apron">土豪线</Term>、
                  <Term id="no-trade-clause">合同条款</Term>与{' '}
                  <Term id="stepien-rule">Stepien 规则</Term>
                </div>
                <div className="text-xs text-[var(--text-secondary)]">
                  所有违规条目均附带可点击术语词条，点击即可在右侧面板查阅本游戏精确计算公式。
                </div>
              </div>
            </div>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <Button
            variant={finderOpen ? 'gold' : 'secondary'}
            size="sm"
            onClick={() => {
              setFinderOpen((o) => !o);
              setMakeItWorkOpen(false);
            }}
          >
            <Search className="w-3.5 h-3.5" />
            <span>AI 寻找报价</span>
          </Button>
          <Button
            variant={makeItWorkOpen ? 'gold' : 'secondary'}
            size="sm"
            onClick={() => {
              setMakeItWorkOpen((o) => !o);
              setFinderOpen(false);
            }}
            title="选定对方心仪球员后，自动反推选秀权流 / 新星流 / 即战力流 3 套合法成交方案"
          >
            <Wand2 className="w-3.5 h-3.5" />
            <span>还差什么能成交？</span>
          </Button>
          {mode === 'pro' && tradeDraft.teams.length < 4 && (
            <Button variant="secondary" size="sm" onClick={addTradeTeamSlot}>
              <Plus className="w-3.5 h-3.5" />
              <span>添加参与球队 ({tradeDraft.teams.length}/4)</span>
            </Button>
          )}
          <Button variant="ghost" size="sm" onClick={resetTradeDraft}>
            <RotateCcw className="w-3.5 h-3.5" />
            <span>重置筹码</span>
          </Button>
          <Button
            variant={canSubmit ? 'gold' : 'secondary'}
            size="sm"
            disabled={!canSubmit && !canProbeOffer}
            title={
              canProbeOffer
                ? '方案符合 CBA 但对方暂未同意：点击将正式递交试探报价（低价压价会消耗对方耐心，归零触发 14 天冷静期）'
                : submitDisabledReason
            }
            onClick={commitCurrentTrade}
          >
            <ArrowLeftRight className="w-3.5 h-3.5" />
            <span>{canProbeOffer ? '试探提交报价' : '提交交易'}</span>
          </Button>
        </div>
      </section>

      {/* BBGM 风格反向求购求解器（Make-It-Work） */}
      {makeItWorkOpen && primaryPartnerTeam && (
        <section className="gm-panel p-4 border-[#3FB97A]/45 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <div className="text-sm font-semibold text-[#6EE7A8] flex items-center gap-1.5">
                <Wand2 className="w-4 h-4" />
                <span>
                  反向求购求解器（Make-It-Work · 对阵 {primaryPartnerTeam.city}
                  {primaryPartnerTeam.name}）
                </span>
              </div>
              <div className="text-xs text-[var(--text-secondary)]">
                {hasPartnerTargets
                  ? `正针对你在右侧已勾选的 ${primaryPartnerSlot.playersOut.length} 名目标球员 + ${primaryPartnerSlot.picksOut.length} 枚选秀权，反推本队合法成交组合`
                  : `在右侧勾选对方心仪球员/选秀权，或从下方快选目标球员，一键生成 3 种流派报价`}
              </div>
            </div>
            {!hasPartnerTargets && primaryPartnerRoster.length > 0 && (
              <CustomSelect
                size="sm"
                value={effectiveMiwTargetPlayerId}
                options={primaryPartnerRoster.map((p) => ({
                  value: p.id,
                  label: `求购 ${p.name} (OVR ${p.ovr} · TV ${evaluatePlayerValue(p, league.capRules.salaryCap)}${isPlayerUntouchable(p) ? ' · 非卖品' : ''})`,
                }))}
                onChange={setMiwFallbackTargetId}
                className="w-72"
              />
            )}
          </div>

          {makeItWorkOptions.length === 0 ? (
            <div className="rounded-lg bg-black/40 border border-white/8 p-4 text-xs text-[var(--text-muted)] text-center">
              当前阵容与选秀权池暂无可直接满足 {primaryPartnerTeam.name} 胃口与 CBA 配平的方案（若目标为「非卖品」或触发 NTC / 冷静期，需付出同档基石或切换目标）。
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-3 gap-2.5">
              {makeItWorkOptions.map((opt) => (
                <div
                  key={opt.id}
                  className="rounded-xl bg-black/45 border border-[#3FB97A]/30 p-3 flex flex-col justify-between gap-2.5 text-xs"
                >
                  <div>
                    <div className="flex items-center justify-between gap-2">
                      <span className="px-2 py-0.5 rounded bg-[#3FB97A]/15 text-[#6EE7A8] font-semibold text-[11px]">
                        {opt.strategyLabel}
                      </span>
                      <span className="font-display text-sm font-bold text-[var(--accent-gold)] tabular-nums">
                        付出 {opt.outgoingValue} ⇄ 得到 {opt.incomingValue}
                      </span>
                    </div>
                    <div className="text-[11px] text-[var(--text-primary)] mt-2 leading-relaxed">
                      本方送出：{opt.summary}
                    </div>
                  </div>
                  <Button
                    variant="secondary"
                    size="sm"
                    onClick={() => {
                      loadProposalIntoDraft(opt.proposal);
                      setMakeItWorkOpen(false);
                    }}
                  >
                    一键载入此方案 →
                  </Button>
                </div>
              ))}
            </div>
          )}
        </section>
      )}

      {/* NBA 2K Trade Finder 报价雷达面板 */}
      {finderOpen && (
        <section className="gm-panel p-4 border-[var(--border-gold)]/55 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <div className="text-sm font-semibold text-[var(--accent-gold-hover)]">
                NBA 2K 交易查找器（Trade Finder · 实时扫描 29 支球队）
              </div>
              <div className="text-xs text-[var(--text-secondary)]">
                {hasDraftPackage
                  ? `正按你在下方勾选的完整筹码包（${activeFinderPackage?.playerIds.length ?? 0} 名球员${
                      (activeFinderPackage?.picks.length ?? 0) > 0
                        ? ` + ${activeFinderPackage?.picks.length} 枚选秀权`
                        : ''
                    } · 总价值 TV ${activePackageTotalValue}）向全联盟 29 队寻价`
                  : `在下方勾选任意多名球员/选秀权可打包寻价，或从右侧快选单名球员兜售`}
              </div>
            </div>
            {!hasDraftPackage ? (
              <CustomSelect
                size="sm"
                value={effectiveFinderId}
                options={userRoster.map((p) => ({
                  value: p.id,
                  label: `兜售 ${p.name} (OVR ${p.ovr} · TV ${evaluatePlayerValue(p, league.capRules.salaryCap)})`,
                }))}
                onChange={setFinderPlayerId}
                className="w-64"
              />
            ) : (
              <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
                {activeFinderPackage?.playerIds.map((pid) => {
                  const pl = league.players[pid];
                  if (!pl) return null;
                  return (
                    <span
                      key={pid}
                      className="px-2 py-0.5 rounded-md bg-[var(--accent-gold-soft)] border border-[var(--border-gold)]/60 text-[var(--accent-gold-hover)] font-medium"
                    >
                      {pl.name} (TV {evaluatePlayerValue(pl, league.capRules.salaryCap)})
                    </span>
                  );
                })}
                {activeFinderPackage?.picks.map((pk) => (
                  <span
                    key={pk.id}
                    className="px-2 py-0.5 rounded-md bg-white/[0.06] border border-white/15 text-[var(--text-primary)] font-mono-code"
                  >
                    {pk.year} {pk.round === 1 ? '首轮' : '次轮'} (TV {evaluatePickValue(pk, league.seasonYear)})
                  </span>
                ))}
              </div>
            )}
          </div>

          {tradeBlockPlayers.length > 0 && !hasDraftPackage && (
            <div className="flex flex-wrap items-center gap-1.5 text-[11px] pt-1 border-t border-white/8">
              <span className="text-[var(--text-muted)] inline-flex items-center gap-1">
                <Tag className="w-3 h-3 text-[var(--accent-gold)]" /> 交易货架快选：
              </span>
              {tradeBlockPlayers.map((p) => (
                <button
                  key={p.id}
                  type="button"
                  onClick={() => setFinderPlayerId(p.id)}
                  className={`px-2 py-0.5 rounded border cursor-pointer transition-colors ${
                    effectiveFinderId === p.id
                      ? 'bg-[var(--accent-gold)] text-[#0B0D11] border-[var(--accent-gold)] font-semibold'
                      : 'bg-white/[0.04] text-[var(--text-primary)] border-white/15 hover:border-[var(--border-gold)]'
                  }`}
                >
                  {p.name} (OVR {p.ovr})
                </button>
              ))}
            </div>
          )}

          {finderOffers.length === 0 ? (
            <div className="rounded-lg bg-black/40 border border-white/8 p-4 text-xs text-[var(--text-muted)] text-center">
              暂无满足当前模式规则的直接报价（若筹码包内含 NTC、新签约冷冻期球员或薪资总额过高，可调整下方勾选筹码或切至简易模式对比）。
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-2.5">
              {finderOffers.map((offer) => (
                <div
                  key={offer.id}
                  className="rounded-xl bg-black/45 border border-white/12 p-3 flex flex-col justify-between gap-2.5 text-xs"
                >
                  <div>
                    <div className="flex items-center justify-between gap-1">
                      <span className="font-semibold text-[var(--text-primary)]">
                        {offer.partnerTeamName}
                      </span>
                      <span className="font-display text-sm font-bold text-[var(--accent-gold)] tabular-nums">
                        送出 {offer.outgoingValue} ⇄ 回报 {offer.incomingValue}
                      </span>
                    </div>
                    <div className="text-[11px] text-[var(--accent-gold-hover)] mt-1">
                      {offer.pitch}
                    </div>
                    <div className="text-[11px] text-[var(--text-secondary)] mt-1">
                      {offer.partnerPlayers
                        .map((p) => `${p.name}(${p.ovr}, ${formatMoney(p.contract.currentSalary)})`)
                        .join(' + ')}
                      {offer.partnerPicks.length > 0 &&
                        ` + ${offer.partnerPicks.map((pk) => `${pk.year}${pk.round === 1 ? '首轮' : '次轮'}`).join('、')}`}
                    </div>
                  </div>
                  <Button
                    variant="secondary"
                    size="sm"
                    onClick={() => {
                      loadProposalIntoDraft(offer.proposal);
                      setFinderOpen(false);
                    }}
                  >
                    一键载入交易机 →
                  </Button>
                </div>
              ))}
            </div>
          )}
        </section>
      )}

      {/* 简易模式全局硬规则阻断提示（交易截止日/季后赛封窗、8-18人名单边界等） */}
      {mode === 'simple' && blockingViolations.length > 0 && (
        <section
          aria-label="交易规则阻断提示"
          className="rounded-lg border p-3.5 bg-[#EB5E5E]/10 border-[#EB5E5E]/40"
        >
          <div className="flex items-center gap-2 text-xs font-semibold text-[#F69494]">
            <ShieldAlert className="w-4 h-4 text-[#EB5E5E]" />
            <span>发现 {blockingViolations.length} 项联盟硬性阻断条件（无法提交交易）</span>
          </div>
          <ul className="mt-2 space-y-1.5 list-none p-0 m-0">
            {blockingViolations.map((v, idx) => {
              const glossary = getGlossaryEntry(v.ruleId);
              return (
                <li
                  key={`simple-${v.ruleId}-${idx}`}
                  className="rounded-md bg-[#0B0D11]/70 border border-[#EB5E5E]/35 px-3 py-2 text-xs flex flex-wrap items-center gap-2"
                >
                  <span className="px-1.5 py-0.5 rounded bg-[#EB5E5E]/20 text-[#FCA5A5] font-semibold shrink-0">
                    <Term id={v.ruleId}>{glossary?.term ?? v.ruleId}</Term>
                  </span>
                  <span className="text-[#FEE2E2] leading-relaxed">{v.message}</span>
                </li>
              );
            })}
          </ul>
        </section>
      )}

      {/* 专业模式专属：实时 CBA 违规与合规诊断区 */}
      {mode === 'pro' && (
        <section
          aria-label="CBA 合规诊断"
          className={`rounded-lg border p-3.5 ${
            blockingViolations.length > 0
              ? 'bg-[#EB5E5E]/10 border-[#EB5E5E]/40'
              : validation.valid
                ? 'bg-[#3FB97A]/10 border-[#3FB97A]/35'
                : 'bg-[var(--bg-panel)] border-[var(--border-subtle)]'
          }`}
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2 text-xs font-semibold">
              {blockingViolations.length > 0 ? (
                <>
                  <ShieldAlert className="w-4 h-4 text-[#EB5E5E]" />
                  <span className="text-[#F69494]">
                    发现 {blockingViolations.length} 项 CBA 阻断违规（点击术语标签查看精确公式）
                  </span>
                  <button
                    type="button"
                    onClick={() => {
                      setMakeItWorkOpen(true);
                      setFinderOpen(false);
                    }}
                    className="ml-1 px-2 py-0.5 rounded-md bg-[#3FB97A]/18 hover:bg-[#3FB97A]/30 border border-[#3FB97A]/45 text-[11px] font-medium text-[#6EE7A8] cursor-pointer transition-colors"
                  >
                    🪄 打开反向求解器自动配平
                  </button>
                </>
              ) : validation.valid ? (
                <>
                  <CheckCircle2 className="w-4 h-4 text-[var(--status-success)]" />
                  <span className="text-[var(--status-success)]">
                    CBA 合规校验通过：满足薪资配平、土豪线、合同条款与 Stepien 规则
                  </span>
                </>
              ) : (
                <>
                  <Scale className="w-4 h-4 text-[var(--accent-gold)]" />
                  <span className="text-[var(--text-secondary)]">
                    请在下方各球队栏勾选要送出的球员、选秀权、现金或{' '}
                    <Term id="traded-player-exception">交易特例（TPE）</Term>
                  </span>
                </>
              )}
            </div>
            <div className="flex flex-wrap items-center gap-2 text-[11px] text-[var(--text-muted)]">
              <span
                className={`px-1.5 py-0.5 rounded font-mono-code text-[10px] border ${
                  league.seasonYear >= 2024
                    ? 'bg-[#EB5E5E]/12 border-[#EB5E5E]/35 text-[#FCA5A5]'
                    : 'bg-[#3FD085]/12 border-[#3FD085]/35 text-[#6EE7A8]'
                }`}
              >
                {league.seasonYear >= 2024 ? '2023+ 双土豪线 CBA' : '经典年代 CBA（无双土豪线）'}
              </span>
              <span>
                <Term id="trade-deadline">交易截止日</Term>：{league.tradeDeadlineDate}
              </span>
            </div>
          </div>

          {(blockingViolations.length > 0 || warningViolations.length > 0) && (
            <ul className="mt-2.5 space-y-1.5 list-none p-0 m-0">
              {blockingViolations.map((v, idx) => {
                const glossary = getGlossaryEntry(v.ruleId);
                return (
                  <li
                    key={`${v.ruleId}-${idx}`}
                    className="rounded-md bg-[#0B0D11]/70 border border-[#EB5E5E]/35 px-3 py-2 text-xs flex flex-wrap items-center gap-2"
                  >
                    <span className="px-1.5 py-0.5 rounded bg-[#EB5E5E]/20 text-[#FCA5A5] font-semibold shrink-0">
                      <Term id={v.ruleId}>{glossary?.term ?? v.ruleId}</Term>
                    </span>
                    <span className="text-[#FEE2E2] leading-relaxed">{v.message}</span>
                  </li>
                );
              })}
              {warningViolations.map((v, idx) => {
                const glossary = getGlossaryEntry(v.ruleId);
                return (
                  <li
                    key={`warn-${v.ruleId}-${idx}`}
                    className="rounded-md bg-[#0B0D11]/70 border border-[#E0A938]/35 px-3 py-2 text-xs flex flex-wrap items-center gap-2"
                  >
                    <AlertTriangle className="w-3.5 h-3.5 text-[#E0A938] shrink-0" />
                    <span className="px-1.5 py-0.5 rounded bg-[#E0A938]/20 text-[#FDE68A] font-semibold shrink-0">
                      <Term id={v.ruleId}>{glossary?.term ?? v.ruleId}</Term>
                    </span>
                    <span className="text-[var(--text-primary)] leading-relaxed">{v.message}</span>
                  </li>
                );
              })}
            </ul>
          )}
        </section>
      )}

      {/* 球队交易构建网格：始终保持 2 列排版（3–4 队自动 2×2 排列），确保 1280×720 绝对无横向滚动条 */}
      <section className="grid grid-cols-1 md:grid-cols-2 gap-4 min-w-0">
        {tradeDraft.teams.map((slot, slotIdx) => {
          const team = league.teams[slot.teamId];
          const summary = validation.teamSummaries.find((s) => s.teamId === slot.teamId);
          if (!team || !summary) return null;

          const isUser = slotIdx === 0;
          const teamPlayers = playersByTeamId[team.id] ?? [];
          const teamPicks = picksByTeamId[team.id] ?? [];

          const otherTeams = tradeDraft.teams
            .filter((ot) => ot.teamId !== team.id)
            .map((ot) => league.teams[ot.teamId])
            .filter(Boolean);

          const partnerOptions = sortedTeamsForPartner.map((t) => ({
            value: t.id,
            label: `${t.city}${t.name}`,
            sublabel: `${t.wins}-${t.losses}`,
            accentColor: t.colors.primary,
            disabled: usedTeamIds.has(t.id) && t.id !== team.id,
          }));

          const postTierInfo = getCapTierLabel(summary.postTradeTier);
          const maxTeamTpe = team.exceptions.tpes
            .filter((t) => t.expiresYear >= league.seasonYear)
            .reduce((m, t) => Math.max(m, t.amount), 0);
          const gmPersKey = getTeamGmPersonality(team);
          const gmPersMeta = GM_PERSONALITY_META[gmPersKey];
          const teamPatience = team.tradePatience ?? 100;
          const isCoolingDown = Boolean(
            mode === 'pro' &&
              team.tradeCooldownUntil &&
              league.currentDate < team.tradeCooldownUntil
          );

          return (
            <div
              key={`${team.id}-${slotIdx}`}
              className="gm-panel flex flex-col min-w-0 overflow-hidden"
            >
              {/* 球队顶头与主题色标 */}
              <div
                className="px-3.5 py-2.5 border-b border-[var(--border-subtle)] flex items-center justify-between gap-2"
                style={{
                  background: `linear-gradient(90deg, ${team.colors.softTint} 0%, rgba(19,23,32,0.4) 75%)`,
                }}
              >
                <div className="flex items-center gap-2 min-w-0 flex-1">
                  <TeamLogo
                    abbr={team.abbr}
                    name={`${team.city}${team.name}`}
                    primaryColor={team.colors.primary}
                    size="sm"
                  />
                  {isUser ? (
                    <div className="min-w-0">
                      <span className="font-display text-base font-bold text-[var(--text-primary)]">
                        {team.city}
                        {team.name}
                      </span>
                      <span className="ml-1.5 text-[11px] px-1.5 py-0.5 rounded bg-[var(--accent-gold-soft)] text-[var(--accent-gold-hover)]">
                        你的球队
                      </span>
                    </div>
                  ) : (
                    <CustomSelect
                      value={team.id}
                      options={partnerOptions}
                      onChange={(val) => setTradePartnerTeam(slotIdx, val)}
                      size="sm"
                      ariaLabel={`选择第 ${slotIdx + 1} 支交易球队`}
                      className="w-44"
                    />
                  )}
                </div>

                <div className="flex flex-wrap items-center justify-end gap-1.5 shrink-0">
                  {!isUser && (
                    <span
                      title={gmPersMeta.desc}
                      className="text-[10px] px-1.5 py-0.5 rounded bg-white/[0.06] text-[var(--text-secondary)] border border-white/12"
                    >
                      {gmPersMeta.label}
                    </span>
                  )}
                  {!isUser && mode === 'pro' && (
                    isCoolingDown ? (
                      <span
                        title={`谈判已中止，冷静期至 ${team.tradeCooldownUntil}`}
                        className="text-[10px] px-1.5 py-0.5 rounded bg-[#EB5E5E]/20 text-[#FCA5A5] border border-[#EB5E5E]/40 inline-flex items-center gap-1"
                      >
                        <Clock className="w-3 h-3" /> 冷静期
                      </span>
                    ) : (
                      <span
                        title="对方总经理当前谈判耐心（连续提交过低报价会消耗耐心，归零触发 14 天冷静期）"
                        className={`text-[10px] px-1.5 py-0.5 rounded border tabular-nums ${
                          teamPatience >= 70
                            ? 'bg-white/[0.04] text-[var(--text-muted)] border-white/10'
                            : teamPatience >= 35
                              ? 'bg-[#E0A938]/15 text-[#FDE68A] border-[#E0A938]/35'
                              : 'bg-[#EB5E5E]/15 text-[#FCA5A5] border-[#EB5E5E]/35'
                        }`}
                      >
                        耐心 {teamPatience}
                      </span>
                    )
                  )}
                  {!isUser && (
                    <span
                      className={`text-[11px] px-2 py-0.5 rounded font-medium border ${
                        summary.aiAccepted
                          ? 'bg-[#3FB97A]/15 text-[#6EE7A8] border-[#3FB97A]/35'
                          : 'bg-white/5 text-[var(--text-secondary)] border-[var(--border-subtle)]'
                      }`}
                    >
                      AI 意愿 {summary.aiScore}%
                    </span>
                  )}
                  {slotIdx >= 2 && (
                    <button
                      type="button"
                      aria-label="移除该交易球队"
                      onClick={() => removeTradeTeamSlot(slotIdx)}
                      className="w-7 h-7 rounded-md inline-flex items-center justify-center text-[var(--text-muted)] hover:text-[#EB5E5E] hover:bg-[#EB5E5E]/10 cursor-pointer"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  )}
                </div>
              </div>

              {/* 价值汇总（双模式完全一致） + 专业模式合规信息栏 */}
              <div className="px-3.5 py-2.5 bg-[var(--bg-deep)]/65 border-b border-[var(--border-subtle)] space-y-2 text-xs">
                {/* 客观资产价值对比（双模式共享） */}
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[var(--text-secondary)]">
                    客观资产价值：送出{' '}
                    <strong className="text-[var(--text-primary)] tabular-nums">
                      {summary.outgoingValue}
                    </strong>{' '}
                    → 接收{' '}
                    <strong className="text-[var(--accent-gold-hover)] tabular-nums">
                      {summary.incomingValue}
                    </strong>
                  </span>
                  <span
                    className={`font-display text-sm font-bold tabular-nums ${
                      summary.valueDelta >= 0
                        ? 'text-[var(--status-success)]'
                        : 'text-[#F69494]'
                    }`}
                  >
                    {summary.valueDelta >= 0 ? `+${summary.valueDelta}` : summary.valueDelta}
                  </span>
                </div>

                {/* 交易 × 模拟引擎双向耦合：实时 What-If 预计赛季胜场变化 + 战术体系评级变动 */}
                {summary.expectedWinDelta !== undefined && (
                  <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] pt-1 border-t border-white/[0.06]">
                    <div className="flex items-center gap-1.5">
                      <span className="text-[var(--text-muted)]">模拟预测胜场 Δ：</span>
                      <span
                        className={`font-mono-code font-bold tabular-nums px-1.5 py-0.5 rounded ${
                          summary.expectedWinDelta > 0.3
                            ? 'bg-[#3FB97A]/15 text-[#6EE7A8]'
                            : summary.expectedWinDelta < -0.3
                              ? 'bg-[#EB5E5E]/15 text-[#FCA5A5]'
                              : 'bg-white/[0.05] text-[var(--text-secondary)]'
                        }`}
                      >
                        {summary.expectedWinDelta > 0
                          ? `+${summary.expectedWinDelta.toFixed(1)}`
                          : summary.expectedWinDelta.toFixed(1)}{' '}
                        胜
                      </span>
                    </div>
                    {summary.preTacticsGrade && summary.postTacticsGrade && (
                      <span className="text-[10px] text-[var(--text-secondary)] tabular-nums">
                        体系评级{' '}
                        <strong className="text-[var(--text-primary)]">{summary.preTacticsGrade}</strong>
                        {' → '}
                        <strong className="text-[var(--accent-gold-hover)]">{summary.postTacticsGrade}</strong>
                      </span>
                    )}
                  </div>
                )}
                {summary.usageCongestionWarning && (
                  <div className="rounded bg-[#EB5E5E]/12 border border-[#EB5E5E]/35 px-2 py-1 text-[10px] text-[#FCA5A5]">
                    ⚠ {summary.usageCongestionWarning}
                  </div>
                )}

                {/* 仅专业模式：实时薪资配平、土豪线档位与现金/TPE 控件 */}
                {mode === 'pro' && (
                  <div className="pt-2 border-t border-[var(--border-subtle)] space-y-2">
                    <div className="flex flex-wrap items-center justify-between gap-2 text-[11px]">
                      <span className="text-[var(--text-secondary)] tabular-nums">
                        送出薪资 <strong className="text-[var(--text-primary)]">{formatMoney(summary.outgoingSalary)}</strong> ·
                        接收 <strong className="text-[var(--text-primary)]">{formatMoney(summary.incomingMatchingSalary)}</strong>
                      </span>
                      <span className="px-1.5 py-0.5 rounded bg-[var(--bg-elevated)] border border-[var(--border-subtle)] text-[var(--accent-gold-hover)]">
                        交易后：<Term id={postTierInfo.glossaryId}>{postTierInfo.label}</Term>
                      </span>
                    </div>

                    <div className="grid grid-cols-2 gap-2.5 pt-1">
                      <div className="rounded-md bg-[var(--bg-panel)] border border-[var(--border-subtle)] px-2.5 py-1.5">
                        <TeamCashSlider
                          teamId={team.id}
                          teamName={team.name}
                          cashOut={slot.cashOut}
                          maxCash={Math.max(0, team.cashAvailable)}
                          step={Math.max(
                            50_000,
                            Math.round(league.capRules.maxCashPerSeason / 15 / 10_000) * 10_000
                          )}
                          onCommit={setTeamCashOut}
                        />
                        {tradeDraft.teams.length >= 3 && slot.cashOut > 0 && (() => {
                          const otherSlots = tradeDraft.teams.filter((ot) => ot.teamId !== team.id);
                          const effectiveDest =
                            slot.cashDestination && otherSlots.some((ot) => ot.teamId === slot.cashDestination)
                              ? slot.cashDestination
                              : otherSlots[0]?.teamId ?? '';
                          return (
                            <div className="mt-1.5 flex items-center justify-between gap-1.5">
                              <span className="text-[10px] text-[var(--text-muted)] shrink-0">现金接收方</span>
                              <div className="w-[120px]">
                                <CustomSelect
                                  value={effectiveDest}
                                  onChange={(destId) => setCashDestination(team.id, destId)}
                                  size="sm"
                                  ariaLabel={`${team.name}现金接收方`}
                                  options={otherSlots.map((ot) => ({
                                    value: ot.teamId,
                                    label: `→ ${league.teams[ot.teamId]?.name ?? ot.teamId}`,
                                  }))}
                                />
                              </div>
                            </div>
                          );
                        })()}
                      </div>

                      <div className="rounded-md bg-[var(--bg-panel)] border border-[var(--border-subtle)] px-2.5 py-1.5 flex flex-col justify-between">
                        <div className="flex items-center justify-between text-[11px]">
                          <span className="text-[var(--text-secondary)]">
                            <Term id="traded-player-exception">TPE 额度</Term>
                          </span>
                          <span className="font-mono-code text-[var(--text-muted)] tabular-nums">
                            可用 {formatMoney(maxTeamTpe)}
                          </span>
                        </div>
                        <div className="flex items-center justify-between mt-1">
                          <span className="text-[11px] text-[var(--text-primary)] tabular-nums">
                            {slot.tpeUsed ? `已启用 ${formatMoney(slot.tpeUsed)}` : '未使用'}
                          </span>
                          {maxTeamTpe > 0 && (
                            <button
                              type="button"
                              onClick={() =>
                                setTeamTpeUsed(team.id, slot.tpeUsed ? 0 : maxTeamTpe)
                              }
                              className="text-[11px] px-1.5 py-0.5 rounded bg-[var(--accent-gold-soft)] text-[var(--accent-gold-hover)] border border-[var(--border-gold)] cursor-pointer"
                            >
                              {slot.tpeUsed ? '关闭' : '启用'}
                            </button>
                          )}
                        </div>
                      </div>
                    </div>
                  </div>
                )}

                {!isUser && (
                  <div className="space-y-1">
                    <div
                      className="text-[11px] text-[var(--text-secondary)] line-clamp-2 leading-relaxed"
                      title={summary.aiFeedback}
                    >
                      对方态度：{summary.aiFeedback}
                      {mode === 'pro' &&
                        summary.effectiveIncomingValue !== undefined &&
                        summary.incomingValue > 0 &&
                        summary.effectiveIncomingValue !== summary.incomingValue && (
                          <span className="ml-1.5 text-[10px] text-[var(--text-muted)] tabular-nums">
                            （防洗劫折算有效分 {summary.effectiveIncomingValue}）
                          </span>
                        )}
                    </div>
                    {summary.counterOfferHint && (
                      <div className="rounded bg-[#E0A938]/12 border border-[#E0A938]/35 px-2 py-1 text-[11px] text-[#FDE68A] leading-snug">
                        💡 反提案提示：{summary.counterOfferHint}
                      </div>
                    )}
                  </div>
                )}
              </div>

              {/* 球员列表（双模式共用同一套球员卡片与 TradeValue 展示） */}
              <div className="p-3 space-y-1.5 max-h-[300px] overflow-y-auto">
                <div className="text-[11px] font-semibold text-[var(--text-muted)] uppercase tracking-wider mb-1">
                  可交易球员（勾选加入筹码 · 点击姓名看档案）
                </div>
                {teamPlayers.map((player) => {
                  const selected = slot.playersOut.includes(player.id);
                  const rawDest = slot.playerDestinations?.[player.id];
                  const validDest =
                    rawDest && otherTeams.some((ot) => ot.id === rawDest)
                      ? rawDest
                      : otherTeams[0]?.id ?? '';
                  return (
                    <TradePlayerRow
                      key={player.id}
                      teamId={team.id}
                      isUserTeam={isUser}
                      player={player}
                      teamColor={team.colors.primary}
                      salaryCap={league.capRules.salaryCap}
                      selected={selected}
                      showDestination={mode === 'pro' && tradeDraft.teams.length > 2 && selected}
                      destinationId={validDest}
                      otherTeams={otherTeamOptionsByTeamId[team.id] ?? []}
                      onToggle={togglePlayerInTrade}
                      onToggleTradeBlock={togglePlayerTradeBlock}
                      onInspect={openPlayer}
                      onChangeDest={setPlayerDestination}
                    />
                  );
                })}
              </div>

              {/* 选秀权资产区 */}
              <div className="px-3 pb-3 pt-2 border-t border-[var(--border-subtle)] bg-[var(--bg-deep)]/40">
                <div className="flex items-center justify-between text-[11px] text-[var(--text-muted)] mb-1.5">
                  <span>
                    可交易选秀权（{teamPicks.length} 枚）
                  </span>
                  {mode === 'pro' && (
                    <span>
                      支持 <Term id="pick-protection">保护条款</Term> 与{' '}
                      <Term id="pick-swap">互换权</Term>
                    </span>
                  )}
                </div>
                <div className="flex flex-wrap gap-1.5 max-h-28 overflow-y-auto">
                  {teamPicks.map((pick) => {
                    const selectedPick = slot.picksOut.find((p) => p.id === pick.id);
                    const isSelected = Boolean(selectedPick);
                    const val = evaluatePickValue(selectedPick ?? pick, league.seasonYear);
                    return (
                      <div
                        key={pick.id}
                        className={`rounded-md border px-2 py-1 text-[11px] flex items-center gap-1.5 transition-colors ${
                          isSelected
                            ? 'bg-[var(--accent-gold-soft)] border-[var(--border-gold)] text-[var(--text-primary)]'
                            : 'bg-[var(--bg-panel)] border-[var(--border-subtle)] text-[var(--text-secondary)] hover:border-[var(--border-strong)]'
                        }`}
                      >
                        <button
                          type="button"
                          onClick={() => togglePickInTrade(team.id, pick)}
                          className="inline-flex items-center gap-1 cursor-pointer"
                        >
                          <span className="font-mono-code font-semibold">
                            {pick.year} {pick.round === 1 ? '首轮' : '次轮'}
                          </span>
                          <span className="text-[10px] text-[var(--text-muted)]">
                            ({pick.originalTeamId})
                          </span>
                          <span className="font-display text-xs text-[var(--accent-gold)]">
                            {val}
                          </span>
                        </button>

                        {mode === 'pro' && isSelected && pick.round === 1 && selectedPick && (
                          <div className="flex items-center gap-1 pl-1 border-l border-[var(--border-gold)]/50">
                            <button
                              type="button"
                              onClick={() => togglePickSwapInTrade(team.id, pick.id)}
                              className={`px-1 py-0.5 rounded text-[10px] cursor-pointer ${
                                selectedPick.isSwap
                                  ? 'bg-[var(--accent-gold)] text-[#0B0D11] font-semibold'
                                  : 'bg-[var(--bg-deep)] text-[var(--text-secondary)]'
                              }`}
                            >
                              {selectedPick.isSwap ? '互换' : '直给'}
                            </button>
                            {!selectedPick.isSwap && (
                              <button
                                type="button"
                                onClick={() => {
                                  const order: PickProtection[] = [
                                    'unprotected',
                                    'top-3',
                                    'top-5',
                                    'top-10',
                                    'lottery',
                                  ];
                                  const next =
                                    order[(order.indexOf(selectedPick.protection) + 1) % order.length];
                                  setPickProtectionInTrade(team.id, pick.id, next);
                                }}
                                className="px-1 py-0.5 rounded bg-[var(--bg-deep)] text-[10px] text-[var(--accent-gold-hover)] cursor-pointer"
                                title="点击循环切换选秀权保护范围"
                              >
                                {PROTECTION_OPTIONS.find((o) => o.value === selectedPick.protection)?.label}
                              </button>
                            )}
                          </div>
                        )}

                        {mode === 'pro' && isSelected && otherTeams.length > 1 && (
                          <div className="flex items-center gap-0.5 pl-1 border-l border-white/15">
                            {otherTeams.map((ot) => {
                              const rawPickDest = slot.pickDestinations?.[pick.id];
                              const effectivePickDest =
                                rawPickDest && otherTeams.some((t) => t.id === rawPickDest)
                                  ? rawPickDest
                                  : otherTeams[0]?.id;
                              const activeDest = effectivePickDest === ot.id;
                              return (
                                <button
                                  key={ot.id}
                                  type="button"
                                  onClick={() => setPickDestination(team.id, pick.id, ot.id)}
                                  className={`px-1 py-0.5 rounded text-[9px] cursor-pointer ${
                                    activeDest
                                      ? 'bg-[var(--accent-gold)] text-[#090C12] font-bold'
                                      : 'bg-[var(--bg-deep)] text-[var(--text-muted)]'
                                  }`}
                                  title={`将该选秀权送往 ${ot.name}`}
                                >
                                  →{ot.abbr}
                                </button>
                              );
                            })}
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              </div>
            </div>
          );
        })}
      </section>

      {/* 底部粘性交易包裹对比与快捷提交栏（长阵容滚动时无需反复滚回顶部） */}
      <section
        aria-label="交易包裹实时对比与提交栏"
        className={`sticky bottom-2 z-30 rounded-xl px-4 py-3 backdrop-blur-xl border shadow-[0_-10px_32px_rgba(0,0,0,0.65)] flex flex-wrap items-center justify-between gap-3 transition-colors ${
          blockingViolations.length > 0
            ? 'bg-[#160D11]/95 border-[#EB5E5E]/55'
            : canSubmit
              ? 'bg-[#0C1914]/95 border-[#3FB97A]/55'
              : 'bg-[#0B0F1A]/95 border-[var(--border-gold)]/45'
        }`}
      >
        <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5 text-xs min-w-0">
          <div className="flex items-center gap-2">
            <span className="text-[10px] font-mono-code uppercase px-1.5 py-0.5 rounded bg-white/[0.06] text-[var(--text-muted)]">
              送出
            </span>
            <span className="font-semibold text-[var(--text-primary)] tabular-nums">
              {stickyPackageCounts.outPlayers} 球员
              {stickyPackageCounts.outPicks > 0 ? ` + ${stickyPackageCounts.outPicks} 签` : ''}
            </span>
            <span className="font-mono-code text-[var(--text-secondary)] tabular-nums">
              {formatMoney(userSummary?.outgoingSalary ?? 0)}
            </span>
          </div>

          <ArrowLeftRight className="w-3.5 h-3.5 text-[var(--accent-gold)] shrink-0" />

          <div className="flex items-center gap-2">
            <span className="text-[10px] font-mono-code uppercase px-1.5 py-0.5 rounded bg-[var(--accent-gold-soft)] text-[var(--accent-gold-hover)]">
              得到
            </span>
            <span className="font-semibold text-[var(--accent-gold-hover)] tabular-nums">
              {stickyPackageCounts.inPlayers} 球员
              {stickyPackageCounts.inPicks > 0 ? ` + ${stickyPackageCounts.inPicks} 签` : ''}
            </span>
            <span className="font-mono-code text-[var(--text-secondary)] tabular-nums">
              {formatMoney(userSummary?.incomingMatchingSalary ?? 0)}
            </span>
          </div>

          <span
            title={blockingViolations[0]?.message ?? submitDisabledReason}
            className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-medium border ${
              stickyPackageCounts.totalAssetsSelected === 0
                ? 'bg-white/[0.05] border-white/12 text-[var(--text-muted)]'
                : blockingViolations.length > 0
                  ? 'bg-[#EB5E5E]/20 border-[#EB5E5E]/50 text-[#FCA5A5]'
                  : canSubmit
                    ? 'bg-[#3FB97A]/20 border-[#3FB97A]/50 text-[#6EE7A8]'
                    : validation.valid
                      ? 'bg-[#E0A938]/18 border-[#E0A938]/45 text-[#FDE68A]'
                      : 'bg-white/[0.06] border-white/12 text-[var(--text-secondary)]'
            }`}
          >
            {stickyPackageCounts.totalAssetsSelected === 0 ? (
              '请在上方勾选双方筹码'
            ) : blockingViolations.length > 0 ? (
              <>
                <ShieldAlert className="w-3 h-3 shrink-0" />
                <span>{blockingViolations.length} 项合规阻断</span>
              </>
            ) : canSubmit ? (
              <>
                <CheckCircle2 className="w-3 h-3 shrink-0" />
                <span>{mode === 'pro' ? '薪资配平合规 · AI 同意成交' : '自由交易就绪 · AI 同意'}</span>
              </>
            ) : validation.valid ? (
              <span>{mode === 'pro' ? '薪资合规 · 待对方同意' : '待对方同意'}</span>
            ) : (
              <span>请补齐交易双方筹码</span>
            )}
          </span>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <Button
            variant="ghost"
            size="sm"
            disabled={stickyPackageCounts.totalAssetsSelected === 0}
            onClick={resetTradeDraft}
          >
            <RotateCcw className="w-3.5 h-3.5" />
            <span>清空</span>
          </Button>
          <Button
            variant={canSubmit ? 'gold' : 'secondary'}
            size="sm"
            disabled={!canSubmit && !canProbeOffer}
            title={
              canProbeOffer
                ? '方案符合 CBA 但对方暂未同意：点击将正式递交试探报价（低价压价会消耗对方耐心，归零触发 14 天冷静期）'
                : submitDisabledReason
            }
            onClick={commitCurrentTrade}
          >
            <ArrowLeftRight className="w-3.5 h-3.5" />
            <span>{canProbeOffer ? '试探提交报价' : '提交交易'}</span>
          </Button>
        </div>
      </section>

      {/* 已完成交易日志 */}
      {tradeHistory.length > 0 && (
        <section className="gm-panel p-3.5">
          <div className="text-xs font-semibold text-[var(--text-secondary)] mb-2">
            本档交易记录
          </div>
          <div className="space-y-1.5">
            {tradeHistory.map((item) => (
              <div
                key={item.id}
                className="flex items-center justify-between text-xs rounded-md bg-[var(--bg-deep)] border border-[var(--border-subtle)] px-3 py-1.5"
              >
                <span className="text-[var(--text-primary)]">{item.summary}</span>
                <div className="flex items-center gap-2 shrink-0 ml-2">
                  <span className="text-[11px] text-[var(--text-muted)]">
                    {item.date} · {item.mode === 'pro' ? '专业模式' : '简易模式'}
                  </span>
                  <button
                    type="button"
                    onClick={() =>
                      exportPosterPng({
                        kicker: `BLOCKBUSTER TRADE · ${item.mode === 'pro' ? 'NBA CBA COMPLIANT' : 'FREE TRADE'}`,
                        title: '联盟重磅官宣大交易',
                        subtitle: item.summary,
                        accentHex: league.teams[league.userTeamId]?.colors.primary ?? '#D4AF37',
                        highlights: [
                          { label: '交易日期', value: item.date },
                          { label: '规则模式', value: item.mode === 'pro' ? '专业 CBA 合规' : '简易自由交易' },
                          { label: '执掌球队', value: league.teams[league.userTeamId]?.name ?? '' },
                        ],
                        footerNote: `DYNASTY GM · ${league.capRules.seasonLabel}`,
                        filename: `dynasty-${league.seasonYear}-trade-${item.date}.png`,
                      })
                    }
                    className="inline-flex items-center gap-1 text-[10px] px-2 py-0.5 rounded bg-[var(--accent-gold-soft)] border border-[var(--border-gold)] text-[var(--accent-gold-hover)] cursor-pointer hover:bg-[var(--accent-gold)]/25"
                  >
                    <Download className="w-3 h-3" /> 海报
                  </button>
                </div>
              </div>
            ))}
          </div>
        </section>
      )}
    </div>
  );
};

/* ================= 现金滑块（本地草稿态，松手提交防每帧全库重算） ================= */
const TeamCashSlider: React.FC<{
  teamId: string;
  teamName: string;
  cashOut: number;
  maxCash: number;
  step: number;
  onCommit: (teamId: string, cash: number) => void;
}> = React.memo(({ teamId, teamName, cashOut, maxCash, step, onCommit }) => {
  const [draftCash, setDraftCash] = useState<number | null>(null);
  const displayCash = draftCash !== null ? draftCash : cashOut;

  return (
    <>
      <div className="flex items-center justify-between text-[11px] mb-1">
        <span className="text-[var(--text-secondary)]">送出现金</span>
        <span className="font-mono-code text-[var(--text-primary)] tabular-nums">
          {formatMoney(displayCash)}
        </span>
      </div>
      <CustomSlider
        value={cashOut}
        min={0}
        max={maxCash}
        step={step}
        onChange={setDraftCash}
        onChangeCommit={(v) => {
          setDraftCash(null);
          onCommit(teamId, v);
        }}
        ariaLabel={`${teamName}送出现金`}
        ariaValueText={(v) => formatMoney(v)}
      />
    </>
  );
});

TeamCashSlider.displayName = 'TeamCashSlider';

/* ================= 双模式共用球员筹码卡片 ================= */
const TradePlayerRow: React.FC<{
  teamId: string;
  isUserTeam: boolean;
  player: Player;
  teamColor: string;
  salaryCap: number;
  selected: boolean;
  showDestination: boolean;
  destinationId: string;
  otherTeams: { id: string; name: string }[];
  onToggle: (teamId: string, playerId: string) => void;
  onToggleTradeBlock: (playerId: string) => void;
  onInspect: (playerId: string) => void;
  onChangeDest: (teamId: string, playerId: string, destId: string) => void;
}> = React.memo(({
  teamId,
  isUserTeam,
  player,
  teamColor,
  salaryCap,
  selected,
  showDestination,
  destinationId,
  otherTeams,
  onToggle,
  onToggleTradeBlock,
  onInspect,
  onChangeDest,
}) => {
  const tradeVal = evaluatePlayerValue(player, salaryCap);
  const untouchable = isPlayerUntouchable(player);
  const isOutInjured = Boolean(player.injury && !player.injury.playable);
  const stockTrend = getPlayerStockTrend(player);

  return (
    <div
      onClick={() => onToggle(teamId, player.id)}
      className={`rounded-lg border px-2.5 py-2 flex items-center justify-between gap-2 transition-colors cursor-pointer ${
        selected
          ? 'bg-[var(--accent-gold-soft)] border-[var(--border-gold)]'
          : 'bg-[var(--bg-deep)]/65 border-[var(--border-subtle)] hover:border-[var(--border-strong)]'
      }`}
    >
      <div className="flex items-center gap-2 min-w-0 flex-1">
        {/* 自定义复选按钮（禁止默认 HTML checkbox） */}
        <button
          type="button"
          role="checkbox"
          aria-checked={selected}
          aria-label={`选择交易 ${player.name}`}
          onClick={(e) => {
            e.stopPropagation();
            onToggle(teamId, player.id);
          }}
          className={`w-4 h-4 rounded flex items-center justify-center border shrink-0 cursor-pointer transition-colors ${
            selected
              ? 'bg-[var(--accent-gold)] border-[var(--accent-gold)] text-[#0B0D11]'
              : 'bg-[var(--bg-panel)] border-[var(--border-strong)] hover:border-[var(--border-gold)]'
          }`}
        >
          {selected && <span className="text-[10px] font-bold leading-none">✓</span>}
        </button>

        <PlayerAvatar
          name={player.name}
          englishName={player.englishName}
          position={player.position}
          jersey={player.jersey}
          ovr={player.ovr}
          accentColor={teamColor}
          size="xs"
        />

        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-1.5 min-w-0">
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                onInspect(player.id);
              }}
              className="text-xs font-semibold text-[var(--text-primary)] hover:text-[var(--accent-gold-hover)] truncate cursor-pointer"
            >
              {player.name}
            </button>
            <span className="text-[10px] text-[var(--text-muted)] shrink-0">
              {player.position} · {player.age}岁
            </span>
            {player.contract.noTradeClause && (
              <span
                onClick={(e) => e.stopPropagation()}
                className="text-[10px] px-1 rounded bg-[#EB5E5E]/20 text-[#FCA5A5] shrink-0"
              >
                <Term id="no-trade-clause">NTC</Term>
              </span>
            )}
            {player.contract.tradeKickerPct ? (
              <span
                onClick={(e) => e.stopPropagation()}
                className="text-[10px] px-1 rounded bg-[var(--accent-gold-soft)] text-[var(--accent-gold-hover)] shrink-0"
              >
                <Term id="trade-kicker">+{player.contract.tradeKickerPct}%</Term>
              </span>
            ) : null}
            {player.contract.isOneYearBirdConsent && (
              <span
                onClick={(e) => e.stopPropagation()}
                className="text-[10px] px-1 rounded bg-[#E0A938]/20 text-[#FDE68A] shrink-0"
              >
                <Term id="one-year-bird-consent">1Y鸟</Term>
              </span>
            )}
            {untouchable && !isUserTeam && (
              <span
                title="建队非卖品：25岁及以下高潜基石或94+超巨，非同档基石互换极难松口"
                className="text-[10px] px-1 rounded bg-purple-500/20 text-purple-300 border border-purple-400/30 inline-flex items-center gap-0.5 shrink-0"
              >
                <Lock className="w-2.5 h-2.5" /> 非卖品
              </span>
            )}
            {isOutInjured && player.injury && (
              <span
                title={`当前伤停 ${player.injury.gamesRemaining} 场，交易价值已实时折价`}
                className="text-[10px] px-1 rounded bg-[#EB5E5E]/20 text-[#FCA5A5] shrink-0"
              >
                伤停{player.injury.gamesRemaining}场
              </span>
            )}
            {stockTrend.status === 'hot' && (
              <span
                title={stockTrend.label}
                className="text-[10px] px-1 rounded bg-[#3FB97A]/20 text-[#6EE7A8] shrink-0"
              >
                🔥飙升
              </span>
            )}
            {stockTrend.status === 'cold' && (
              <span
                title={stockTrend.label}
                className="text-[10px] px-1 rounded bg-[#5896F7]/20 text-[#93C5FD] shrink-0"
              >
                ❄️低迷
              </span>
            )}
            {player.integrationGamesLeft && player.integrationGamesLeft > 0 ? (
              <span
                title={`季中交易磨合期剩余 ${player.integrationGamesLeft} 场`}
                className="text-[10px] px-1 rounded bg-[#E0A938]/15 text-[#FDE68A] shrink-0"
              >
                磨合{player.integrationGamesLeft}场
              </span>
            ) : null}
            {isUserTeam && (
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  onToggleTradeBlock(player.id);
                }}
                title={player.onTradeBlock ? '点击撤下交易货架' : '点击摆上交易货架（Trade Block）'}
                className={`text-[10px] px-1.5 py-0.5 rounded border shrink-0 cursor-pointer transition-colors ${
                  player.onTradeBlock
                    ? 'bg-[var(--accent-gold)]/20 text-[var(--accent-gold-hover)] border-[var(--border-gold)] font-semibold'
                    : 'bg-white/[0.03] text-[var(--text-muted)] border-white/10 hover:text-[var(--text-primary)]'
                }`}
              >
                {player.onTradeBlock ? '货架中' : '挂货架'}
              </button>
            )}
          </div>

          {showDestination && otherTeams.length > 1 && (
            <div
              onClick={(e) => e.stopPropagation()}
              className="mt-1 flex items-center gap-1 text-[10px] text-[var(--text-secondary)]"
            >
              <span>送往：</span>
              {otherTeams.map((ot) => (
                <button
                  key={ot.id}
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    onChangeDest(teamId, player.id, ot.id);
                  }}
                  className={`px-1.5 py-0.5 rounded cursor-pointer ${
                    destinationId === ot.id
                      ? 'bg-[var(--accent-gold)] text-[#0B0D11] font-semibold'
                      : 'bg-[var(--bg-panel)] text-[var(--text-secondary)]'
                  }`}
                >
                  {ot.name}
                </button>
              ))}
            </div>
          )}
        </div>
      </div>

      {/* 薪资 + OVR + 客观 TradeValue（双模式完全一致） */}
      <div className="flex items-center gap-2.5 shrink-0 tabular-nums text-right">
        <div>
          <div className="font-mono-code text-[11px] text-[var(--text-primary)]">
            {formatMoney(player.contract.currentSalary)}
          </div>
          <div className="text-[10px] text-[var(--text-muted)]">
            {player.contract.yearsRemaining}年
          </div>
        </div>
        <div className="w-8 text-center">
          <div className="font-display text-sm font-bold text-[var(--text-primary)] leading-none">
            {player.ovr}
          </div>
          <div className="text-[9px] text-[var(--text-muted)]">OVR</div>
        </div>
        <div className="w-10 rounded bg-[var(--bg-elevated)] border border-[var(--border-subtle)] py-0.5 text-center">
          <div className="font-display text-sm font-bold text-[var(--accent-gold)] leading-none">
            {tradeVal}
          </div>
          <div className="text-[9px] text-[var(--text-muted)]">价值</div>
        </div>
      </div>
    </div>
  );
});

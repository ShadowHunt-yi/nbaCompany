import type { CapTier, DraftPick, GameMode, LeagueState, Player, Position } from './types';
import {
  evaluatePickValue,
  evaluatePlayerValue,
  formatMoney,
  getCapTier,
  getTeamPayroll,
} from './tradeValue';

export interface TradeTeamAssets {
  teamId: string;
  playersOut: string[];
  picksOut: DraftPick[];
  cashOut: number;
  tpeUsed?: number;
  /** 3–4 队交易时的定向去向映射（2 队交易自动指向对方） */
  playerDestinations?: Record<string, string>;
  pickDestinations?: Record<string, string>;
  /** 3–4 队交易时的现金定向去向 */
  cashDestination?: string;
}

export interface TradeProposal {
  teams: TradeTeamAssets[];
}

export interface TradeViolation {
  /** 必须对应 GlossaryEntry.id，用于在 UI 中点击直达术语释义 */
  ruleId: string;
  message: string;
  severity: 'blocking' | 'warning';
  teamId?: string;
}

export interface TeamTradeSummary {
  teamId: string;
  outgoingSalary: number;
  incomingSalary: number;
  incomingMatchingSalary: number; // 专业模式含交易保证金上浮
  currentPayroll: number;
  postTradePayroll: number;
  preTradeTier: CapTier;
  postTradeTier: CapTier;
  maxAllowedIncoming: number;
  outgoingValue: number;
  incomingValue: number;
  valueDelta: number;
  outgoingPlayers: Player[];
  incomingPlayers: Player[];
  outgoingPicks: DraftPick[];
  incomingPicks: DraftPick[];
  cashOut: number;
  cashIn: number;
  tpeCreated: number;
  tpeUsed: number;
  aiAccepted: boolean;
  aiScore: number; // 0-100 接受度
  aiFeedback: string;
}

export interface TradeValidation {
  valid: boolean;
  violations: TradeViolation[];
  teamSummaries: TeamTradeSummary[];
  allAiAccepted: boolean;
}

const MATCHING_CUSHION = 100_000;
const MODERN_CAP_BASELINE = 164_961_000;
const STANDARD_MATCHING_RATIO = 1.25;
const MAX_SALARY_CAP_RATIO = 0.35; // 顶薪上限保护

function getScaledMatchingCushion(salaryCap: number): number {
  const scale = Math.max(0.02, salaryCap / MODERN_CAP_BASELINE);
  return Math.max(10_000, Math.round(MATCHING_CUSHION * scale));
}

/**
 * 校验第二土豪线「严禁聚合多份合同配平」铁律：
 * 每份接收合同必须能完整落入某单一送出合同的剩余额度内（支持 1 换多拆分，但严禁把两份送出合同拼接吃进 1 份接收合同）。
 */
function canMatchWithoutAggregation(outgoingSals: number[], incomingSals: number[]): boolean {
  if (incomingSals.length === 0) return true;
  if (outgoingSals.length === 0) return false;
  const inSorted = [...incomingSals].sort((a, b) => b - a);
  const buckets = [...outgoingSals].sort((a, b) => b - a);
  if (inSorted[0] > buckets[0]) return false;

  let nodes = 0;
  const MAX_NODES = 4000;
  const dfs = (idx: number, minBucket: number): boolean => {
    if (idx >= inSorted.length) return true;
    if (++nodes > MAX_NODES) return false;
    const need = inSorted[idx];
    const nextIsSame = idx + 1 < inSorted.length && inSorted[idx + 1] === need;
    const tried = new Set<number>();
    for (let b = minBucket; b < buckets.length; b++) {
      const rem = buckets[b];
      if (rem < need || tried.has(rem)) continue;
      tried.add(rem);
      buckets[b] = rem - need;
      if (dfs(idx + 1, nextIsSame ? b : 0)) return true;
      buckets[b] = rem;
    }
    return false;
  };
  return dfs(0, 0);
}

function resolvePlayerDestination(
  teamAsset: TradeTeamAssets,
  playerId: string,
  allTeamIds: string[]
): string {
  const explicit = teamAsset.playerDestinations?.[playerId];
  if (explicit && explicit !== teamAsset.teamId && allTeamIds.includes(explicit)) {
    return explicit;
  }
  const fallback = allTeamIds.find((id) => id !== teamAsset.teamId);
  return fallback ?? teamAsset.teamId;
}

function resolvePickDestination(
  teamAsset: TradeTeamAssets,
  pickId: string,
  allTeamIds: string[]
): string {
  const explicit = teamAsset.pickDestinations?.[pickId];
  if (explicit && explicit !== teamAsset.teamId && allTeamIds.includes(explicit)) {
    return explicit;
  }
  const fallback = allTeamIds.find((id) => id !== teamAsset.teamId);
  return fallback ?? teamAsset.teamId;
}

function resolveCashDestination(teamAsset: TradeTeamAssets, allTeamIds: string[]): string {
  const explicit = teamAsset.cashDestination;
  if (explicit && explicit !== teamAsset.teamId && allTeamIds.includes(explicit)) {
    return explicit;
  }
  const fallback = allTeamIds.find((id) => id !== teamAsset.teamId);
  return fallback ?? teamAsset.teamId;
}

/**
 * 将轮换时间归一化回严格 240 分钟（修复交易/签约/裁员后轮换总分钟失衡）
 */
export function normalizeRotationMinutes(
  roster: Player[],
  rawMinutes: Record<string, number>,
  startingLineup?: Record<Position, string>
): Record<string, number> {
  const sorted = [...roster].sort((a, b) => b.ovr - a.ovr);
  const healthy = sorted.filter((p) => !p.injury || p.injury.playable);
  const active = healthy.length >= 5 ? healthy : sorted;
  const activeIds = new Set(active.map((p) => p.id));
  const starterIds = new Set<string>(
    startingLineup ? Object.values(startingLineup).filter(Boolean) : []
  );
  const defaultMins = [36, 34, 32, 30, 28, 24, 20, 18, 12, 6, 0, 0];

  const out: Record<string, number> = {};
  let sum = 0;
  sorted.forEach((p, idx) => {
    if (!activeIds.has(p.id)) {
      out[p.id] = 0;
      return;
    }
    const rawVal =
      rawMinutes[p.id] !== undefined
        ? Math.max(0, Math.min(44, Math.round(rawMinutes[p.id])))
        : (defaultMins[idx] ?? 0);
    // 首发五虎健康在阵时保底 ≥ 18 分钟，避免因 OVR 排名靠后被归零轮换！
    const base = starterIds.has(p.id) ? Math.max(18, rawVal) : rawVal;
    out[p.id] = base;
    sum += base;
  });

  if (active.length === 0) return out;
  if (sum === 0) {
    active.forEach((p, idx) => {
      out[p.id] = defaultMins[idx] ?? 0;
    });
    sum = Object.values(out).reduce((s, v) => s + v, 0);
  }

  let diff = 240 - sum;
  const maxPerPlayer = active.length <= 5 ? 48 : 42;
  if (diff !== 0) {
    const scale = 240 / Math.max(1, sum);
    sum = 0;
    for (const p of active) {
      const scaled = Math.max(0, Math.min(maxPerPlayer, Math.round(out[p.id] * scale)));
      out[p.id] = scaled;
      sum += scaled;
    }
    diff = 240 - sum;
    let guard = 0;
    while (diff !== 0 && guard < 200) {
      guard++;
      const step = diff > 0 ? 1 : -1;
      for (const p of active) {
        if (diff === 0) break;
        const nextVal = out[p.id] + step;
        if (nextVal >= 0 && nextVal <= maxPerPlayer) {
          out[p.id] = nextVal;
          diff -= step;
        }
      }
    }
  }
  return out;
}

function getEffectiveIncomingSalary(player: Player, salaryCap: number, mode: GameMode): number {
  const base = player.contract.currentSalary;
  if (mode === 'simple' || !player.contract.tradeKickerPct) {
    return base;
  }
  const remainingTotal = player.contract.annualSalaries.reduce((sum, s) => sum + s, 0);
  const kickerTotal = remainingTotal * (player.contract.tradeKickerPct / 100);
  const kickerAnnual = kickerTotal / Math.max(1, player.contract.yearsRemaining);
  const maxAllowed = salaryCap * MAX_SALARY_CAP_RATIO;
  // 防止超级顶薪球员因顶薪上限封顶而被错误降薪
  return Math.max(base, Math.min(maxAllowed, Math.round(base + kickerAnnual)));
}

/**
 * 校验 Stepien 规则：交易完成后未来 7 年任意相邻两年不可同时没有任何首轮签
 */
function checkStepienRule(
  teamId: string,
  outgoingPicks: DraftPick[],
  incomingPicks: DraftPick[],
  league: LeagueState
): { ok: boolean; violatedYears?: [number, number] } {
  const outgoingIds = new Set(
    outgoingPicks.filter((p) => p.round === 1 && !p.isSwap).map((p) => p.id)
  );
  const remainingFirsts = league.picks.filter(
    (p) => p.ownerTeamId === teamId && p.round === 1 && !outgoingIds.has(p.id)
  );
  const gainedFirsts = incomingPicks.filter((p) => p.round === 1 && !p.isSwap);
  const yearsOwned = new Set<number>([
    ...remainingFirsts.map((p) => p.year),
    ...gainedFirsts.map((p) => p.year),
  ]);

  // 休赛期/选秀已完成时，本届当年签位已消费，Stepien 规则从 seasonYear + 1 开始校验未来连续两季！
  const isPostDraftOffseason =
    league.phase === 'OPTIONS_AND_QO' ||
    league.phase === 'FREE_AGENCY' ||
    league.phase === 'MORATORIUM' ||
    Boolean(league.draftRoom?.completed) ||
    (league.phase === 'NBA_DRAFT' &&
      Boolean(league.draftRoom) &&
      !league.picks.some((p) => p.year === league.seasonYear && p.round === 1 && p.ownerTeamId === teamId));
  const startYear = isPostDraftOffseason ? league.seasonYear + 1 : league.seasonYear;
  const endYear = league.seasonYear + 6;
  for (let y = startYear; y < endYear; y++) {
    if (!yearsOwned.has(y) && !yearsOwned.has(y + 1)) {
      return { ok: false, violatedYears: [y, y + 1] };
    }
  }
  return { ok: true };
}

/**
 * 统一交易校验入口
 * - simple 模式：自动视为 CBA 合法，不产生 CBA 违规；AI 仅看客观资产价值（阈值较宽松）
 * - pro 模式：完整执行 NBA CBA 6 管道规则，并输出关联 GlossaryEntry.id 的违规项
 */
export function validateTrade(
  proposal: TradeProposal,
  league: LeagueState,
  mode: GameMode
): TradeValidation {
  const activeTeams = proposal.teams.filter((t) => Boolean(league.teams[t.teamId]));
  const teamIds = activeTeams.map((t) => t.teamId);
  const violations: TradeViolation[] = [];

  // 0. 参与球队合法性硬拦截：必须至少 2 支且不可出现重复 teamId（防单队空转/自己跟自己洗资产）
  if (activeTeams.length < 2) {
    violations.push({
      ruleId: 'salary-matching',
      severity: 'blocking',
      message: '交易至少需要 2 支有效球队参与，严禁单队内部空转。',
    });
  } else if (new Set(teamIds).size !== teamIds.length) {
    violations.push({
      ruleId: 'salary-matching',
      severity: 'blocking',
      message: '交易方案包含重复球队 ID，已拦截非法自交易。',
    });
  }

  // 构建每队送出/接收明细
  const incomingPlayersMap: Record<string, Player[]> = {};
  const outgoingPlayersMap: Record<string, Player[]> = {};
  const incomingPicksMap: Record<string, DraftPick[]> = {};
  const outgoingPicksMap: Record<string, DraftPick[]> = {};
  const cashInMap: Record<string, number> = {};

  for (const tid of teamIds) {
    incomingPlayersMap[tid] = [];
    outgoingPlayersMap[tid] = [];
    incomingPicksMap[tid] = [];
    outgoingPicksMap[tid] = [];
    cashInMap[tid] = 0;
  }

  const seenPlayerIds = new Set<string>();
  const seenPickIds = new Set<string>();

  for (const teamAsset of activeTeams) {
    for (const pid of teamAsset.playersOut) {
      const p = league.players[pid];
      if (!p) {
        violations.push({
          ruleId: 'salary-cap',
          teamId: teamAsset.teamId,
          severity: 'blocking',
          message: `交易筹码包含不存在的球员 ID（${pid}）。`,
        });
        continue;
      }
      if (p.teamId !== teamAsset.teamId) {
        violations.push({
          ruleId: 'salary-cap',
          teamId: teamAsset.teamId,
          severity: 'blocking',
          message: `${p.name} 并不属于 ${league.teams[teamAsset.teamId]?.name ?? teamAsset.teamId}，禁止跨队非法提交他人球员。`,
        });
        continue;
      }
      if (seenPlayerIds.has(pid)) {
        violations.push({
          ruleId: 'salary-cap',
          teamId: teamAsset.teamId,
          severity: 'blocking',
          message: `${p.name} 在本次交易中被重复提交，已拦截非法复制筹码。`,
        });
        continue;
      }
      seenPlayerIds.add(pid);
      outgoingPlayersMap[teamAsset.teamId].push(p);
      const dest = resolvePlayerDestination(teamAsset, pid, teamIds);
      if (incomingPlayersMap[dest]) {
        incomingPlayersMap[dest].push(p);
      }
    }

    for (const pick of teamAsset.picksOut) {
      const realPick = league.picks.find((pk) => pk.id === pick.id);
      if (!realPick || realPick.ownerTeamId !== teamAsset.teamId) {
        violations.push({
          ruleId: 'stepien-rule',
          teamId: teamAsset.teamId,
          severity: 'blocking',
          message: `选秀权 ${pick.year} ${pick.round === 1 ? '首轮' : '次轮'} 不归属 ${league.teams[teamAsset.teamId]?.name ?? teamAsset.teamId}，禁止非法交易。`,
        });
        continue;
      }
      if (
        league.draftRoom &&
        !league.draftRoom.completed &&
        realPick.year === league.draftRoom.seasonYear
      ) {
        const slotIdx = league.draftRoom.orderPickIds?.indexOf(realPick.id) ?? -1;
        if (slotIdx >= 0 && slotIdx < league.draftRoom.currentPickIndex) {
          violations.push({
            ruleId: 'stepien-rule',
            teamId: teamAsset.teamId,
            severity: 'blocking',
            message: `选秀权 ${pick.year} ${pick.round === 1 ? '首轮' : '次轮'} 已在本届选秀大会中使用完毕，严禁重复交易！`,
          });
          continue;
        }
      }
      if (seenPickIds.has(pick.id)) {
        violations.push({
          ruleId: 'stepien-rule',
          teamId: teamAsset.teamId,
          severity: 'blocking',
          message: `选秀权 ${pick.year} 在本次交易中被重复提交。`,
        });
        continue;
      }
      seenPickIds.add(pick.id);
      // 始终以 league.picks 权威对象 realPick 为准，保留本次提案是否新设互换权 isSwap（第三方已有 swapWithTeamId 由 evaluatePickValue 自动按 0.55× 折价，不影响直给交易与 Stepien 校验！）
      const normalizedPick: DraftPick = {
        ...realPick,
        protection: pick.protection ?? realPick.protection,
        isSwap: Boolean(pick.isSwap),
      };
      outgoingPicksMap[teamAsset.teamId].push(normalizedPick);
      const dest = resolvePickDestination(teamAsset, pick.id, teamIds);
      if (incomingPicksMap[dest]) {
        incomingPicksMap[dest].push(normalizedPick);
      }
    }

    if (mode === 'pro' && Number.isFinite(teamAsset.cashOut) && teamAsset.cashOut > 0) {
      const dest = resolveCashDestination(teamAsset, teamIds);
      if (dest && dest !== teamAsset.teamId) {
        cashInMap[dest] = (cashInMap[dest] ?? 0) + teamAsset.cashOut;
      }
    }
  }

  const hasAnyAsset = activeTeams.some(
    (t) =>
      outgoingPlayersMap[t.teamId].length > 0 ||
      outgoingPicksMap[t.teamId].length > 0 ||
      (mode === 'pro' && t.cashOut > 0)
  );

  // 全局交易窗口期硬性校验（简易模式与专业模式共享，严禁总决赛抢七前/截止日后交易！）
  if (hasAnyAsset) {
    if (
      league.phase === 'PLAY_IN' ||
      league.phase === 'PLAYOFFS' ||
      league.phase === 'SEASON_REVIEW'
    ) {
      violations.push({
        ruleId: 'trade-deadline',
        severity: 'blocking',
        message: `当前处于季后赛/赛季结算阶段，联盟交易窗口已关闭，严禁执行交易。`,
      });
    } else if (
      league.phase === 'REGULAR_SEASON' &&
      league.currentDate > league.tradeDeadlineDate
    ) {
      violations.push({
        ruleId: 'trade-deadline',
        severity: 'blocking',
        message: `当前日期（${league.currentDate}）已过本季交易截止日（${league.tradeDeadlineDate}），常规赛交易窗口已关闭（休赛期选秀后重新开放）。`,
      });
    } else if (league.phase === 'MORATORIUM') {
      violations.push({
        ruleId: 'moratorium',
        severity: 'blocking',
        message: `当前处于 Moratorium 冻结期，官方禁止正式交割交易，需待冻结期结束后执行。`,
      });
    }
  }

  const teamSummaries: TeamTradeSummary[] = activeTeams.map((teamAsset) => {
    const team = league.teams[teamAsset.teamId];
    const outgoingPlayers = outgoingPlayersMap[teamAsset.teamId];
    const incomingPlayers = incomingPlayersMap[teamAsset.teamId];
    const outgoingPicks = outgoingPicksMap[teamAsset.teamId];
    const incomingPicks = incomingPicksMap[teamAsset.teamId];

    const outgoingSalary = outgoingPlayers.reduce((sum, p) => sum + p.contract.currentSalary, 0);
    const incomingSalary = incomingPlayers.reduce((sum, p) => sum + p.contract.currentSalary, 0);
    const incomingMatchingSalary = incomingPlayers.reduce(
      (sum, p) => sum + getEffectiveIncomingSalary(p, league.capRules.salaryCap, mode),
      0
    );

    const currentPayroll = getTeamPayroll(team.id, league);
    const postTradePayroll = currentPayroll - outgoingSalary + incomingMatchingSalary;
    const preTradeTier = getCapTier(currentPayroll, league.capRules);
    const postTradeTier = getCapTier(postTradePayroll, league.capRules);

    const rawCashOut = teamAsset.cashOut ?? 0;
    const rawTpeUsed = teamAsset.tpeUsed ?? 0;
    const safeCashOut = Number.isFinite(rawCashOut) ? Math.max(0, rawCashOut) : 0;
    const tpeUsed = mode === 'pro' && Number.isFinite(rawTpeUsed) ? Math.max(0, rawTpeUsed) : 0;
    const scaledCushion = getScaledMatchingCushion(league.capRules.salaryCap);
    // CBA 铁律：只有交易前后均处于帽上（不可既跌破工资帽拿到裸空间，又同时白嫖 TPE！）才可生成 TPE
    const tpeCreated =
      mode === 'pro' &&
      preTradeTier !== 'under-cap' &&
      postTradeTier !== 'under-cap' &&
      outgoingSalary > incomingMatchingSalary
        ? outgoingSalary - incomingMatchingSalary
        : 0;

    // 计算该队专业模式下允许的最大接收薪资（与阻断判定口径 100% 对齐）
    let maxAllowedIncoming: number;
    const apronConstrained =
      preTradeTier === 'first-apron' ||
      preTradeTier === 'second-apron' ||
      postTradeTier === 'first-apron' ||
      postTradeTier === 'second-apron';
    if (postTradePayroll <= league.capRules.salaryCap) {
      maxAllowedIncoming = Math.max(0, league.capRules.salaryCap - (currentPayroll - outgoingSalary));
    } else if (apronConstrained) {
      maxAllowedIncoming = outgoingSalary;
    } else if (outgoingPlayers.length > 0) {
      // CBA 铁律：TPE 不可与送出球员薪资叠加配平
      maxAllowedIncoming = Math.round(outgoingSalary * STANDARD_MATCHING_RATIO + scaledCushion);
    } else if (tpeUsed > 0) {
      maxAllowedIncoming = tpeUsed + scaledCushion;
    } else {
      maxAllowedIncoming = Math.max(0, league.capRules.salaryCap - currentPayroll);
    }

    // 客观资产估值（双模式对球员与选秀权严格一致！专业模式中现金计入小额补偿估值）
    const cashValOut =
      mode === 'pro' && safeCashOut > 0
        ? Math.round((safeCashOut / Math.max(1, league.capRules.salaryCap)) * 180)
        : 0;
    const cashValIn =
      mode === 'pro' && (cashInMap[team.id] ?? 0) > 0
        ? Math.round(((cashInMap[team.id] ?? 0) / Math.max(1, league.capRules.salaryCap)) * 180)
        : 0;
    const outgoingValue =
      outgoingPlayers.reduce((sum, p) => sum + evaluatePlayerValue(p, league.capRules.salaryCap), 0) +
      outgoingPicks.reduce((sum, pk) => sum + evaluatePickValue(pk, league.seasonYear), 0) +
      cashValOut;
    const incomingValue =
      incomingPlayers.reduce((sum, p) => sum + evaluatePlayerValue(p, league.capRules.salaryCap), 0) +
      incomingPicks.reduce((sum, pk) => sum + evaluatePickValue(pk, league.seasonYear), 0) +
      cashValIn;
    const valueDelta = incomingValue - outgoingValue;

    // 全局双模式共享：大名单人数硬边界（8–18 人，彻底封堵简易模式 1 换 5 撑爆名单或裁穿 8 人！）
    if (hasAnyAsset) {
      const currentRosterCount = Object.values(league.players).filter((p) => p.teamId === team.id).length;
      const postRosterCount = currentRosterCount - outgoingPlayers.length + incomingPlayers.length;
      if (postRosterCount < 8) {
        violations.push({
          ruleId: 'salary-cap',
          teamId: team.id,
          severity: 'blocking',
          message: `交易后 ${team.name} 阵容仅剩 ${postRosterCount} 人，低于联盟 8 人最低参赛下限。`,
        });
      } else if (postRosterCount > 18) {
        violations.push({
          ruleId: 'salary-cap',
          teamId: team.id,
          severity: 'blocking',
          message: `交易后 ${team.name} 阵容将达 ${postRosterCount} 人，超出联盟 18 人名单上限。`,
        });
      }
    }

    // 仅在专业模式下执行完整 CBA 规则校验
    if (mode === 'pro' && hasAnyAsset) {
      // 1. 硬帽红线校验
      if (team.hardCappedAtFirstApron && postTradePayroll > league.capRules.firstApron) {
        violations.push({
          ruleId: 'hard-cap',
          teamId: team.id,
          severity: 'blocking',
          message: `${team.name}已触发第一土豪线硬帽，交易后总薪资 ${formatMoney(postTradePayroll)} 超出硬帽 ${formatMoney(postTradePayroll - league.capRules.firstApron)}。`,
        });
      }

      // 3. 薪资配平 & 土豪线档位校验
      const isOverCapAfter = postTradePayroll > league.capRules.salaryCap;
      if (isOverCapAfter && incomingMatchingSalary > 0) {
        if (preTradeTier === 'second-apron' || postTradeTier === 'second-apron') {
          if (incomingMatchingSalary > outgoingSalary) {
            violations.push({
              ruleId: 'second-apron',
              teamId: team.id,
              severity: 'blocking',
              message: `${team.name}处于第二土豪线以上，接收薪资（${formatMoney(incomingMatchingSalary)}）不可超过送出薪资（${formatMoney(outgoingSalary)}）。`,
            });
          }
          // 禁止聚合多人薪资配平（同时拦住 2换1 与 2换2 拼接如 $20M+$5M 换 $15M+$10M）
          const outgoingSals = outgoingPlayers.map((p) => p.contract.currentSalary);
          const incomingSals = incomingPlayers.map((p) =>
            getEffectiveIncomingSalary(p, league.capRules.salaryCap, mode)
          );
          if (
            outgoingPlayers.length > 1 &&
            !canMatchWithoutAggregation(outgoingSals, incomingSals)
          ) {
            violations.push({
              ruleId: 'second-apron',
              teamId: team.id,
              severity: 'blocking',
              message: `${team.name}超第二土豪线，严禁聚合多名球员薪资配平接收合同。`,
            });
          }
        } else if (preTradeTier === 'first-apron' || postTradeTier === 'first-apron') {
          if (incomingMatchingSalary > outgoingSalary) {
            violations.push({
              ruleId: 'first-apron',
              teamId: team.id,
              severity: 'blocking',
              message: `${team.name}触发第一土豪线，配平收紧为 100%：接收 ${formatMoney(incomingMatchingSalary)} 超出送出 ${formatMoney(outgoingSalary)} 差额 ${formatMoney(incomingMatchingSalary - outgoingSalary)}。`,
            });
          }
        } else {
          // 常规帽上 125% + 时代缩放缓冲配平（若使用 TPE 须单独吸收，严禁与送出球员薪资叠加）
          const allowed =
            outgoingPlayers.length > 0
              ? Math.round(outgoingSalary * STANDARD_MATCHING_RATIO + scaledCushion)
              : tpeUsed > 0
                ? tpeUsed + scaledCushion
                : Math.max(0, league.capRules.salaryCap - currentPayroll);
          if (incomingMatchingSalary > allowed) {
            const shortfall = incomingMatchingSalary - allowed;
            violations.push({
              ruleId: 'salary-matching',
              teamId: team.id,
              severity: 'blocking',
              message: `${team.name}未满足薪资配平（125% + ${formatMoney(scaledCushion)}）：接收 ${formatMoney(incomingMatchingSalary)}，上限 ${formatMoney(allowed)}，还需再送出或消化 ${formatMoney(shortfall)}。`,
            });
          }
        }
      }

      // 3.5 现金与 TPE 数值合法性（拦截 NaN / Infinity / 负数）、第二土豪线现金禁令与多队“空手参与”校验
      if (!Number.isFinite(rawCashOut) || rawCashOut < 0) {
        violations.push({
          ruleId: 'salary-cap',
          teamId: team.id,
          severity: 'blocking',
          message: `${team.name}交易现金金额非法（须为非负有限数值）。`,
        });
      }
      if (!Number.isFinite(rawTpeUsed) || rawTpeUsed < 0) {
        violations.push({
          ruleId: 'traded-player-exception',
          teamId: team.id,
          severity: 'blocking',
          message: `${team.name}交易特例（TPE）金额非法（须为非负有限数值）。`,
        });
      }
      if (
        safeCashOut > 0 &&
        (preTradeTier === 'second-apron' || postTradeTier === 'second-apron')
      ) {
        violations.push({
          ruleId: 'second-apron',
          teamId: team.id,
          severity: 'blocking',
          message: `${team.name}处于第二土豪线以上，任何交易均严禁送出现金（已填 ${formatMoney(safeCashOut)}）。`,
        });
      }
      if (safeCashOut > team.cashAvailable) {
        violations.push({
          ruleId: 'salary-cap',
          teamId: team.id,
          severity: 'blocking',
          message: `${team.name}本季剩余可用交易现金仅 ${formatMoney(team.cashAvailable)}，无法送出 ${formatMoney(safeCashOut)}。`,
        });
      }
      if (
        activeTeams.length >= 3 &&
        outgoingPlayers.length === 0 &&
        incomingPlayers.length === 0 &&
        outgoingPicks.length === 0 &&
        incomingPicks.length === 0 &&
        safeCashOut === 0 &&
        (cashInMap[team.id] ?? 0) === 0
      ) {
        violations.push({
          ruleId: 'salary-matching',
          teamId: team.id,
          severity: 'blocking',
          message: `${team.name}在多队交易中既未送出也未接收任何资产，须移除该队或添加筹码。`,
        });
      }

      // 4. 交易特例 (TPE) 可用性、有效期（>= 当季年）与不可合并铁律校验
      if (tpeUsed > 0) {
        const validTpes = team.exceptions.tpes.filter((t) => t.expiresYear >= league.seasonYear);
        const availableTpe = validTpes.reduce((max, t) => Math.max(max, t.amount), 0);
        if (outgoingPlayers.length > 0) {
          violations.push({
            ruleId: 'traded-player-exception',
            teamId: team.id,
            severity: 'blocking',
            message: `${team.name}违反 NBA CBA 铁律：交易特例（TPE）不可与送出球员薪资合并叠加配平，仅可单独吸收目标合同。`,
          });
        } else if (tpeUsed > availableTpe) {
          violations.push({
            ruleId: 'traded-player-exception',
            teamId: team.id,
            severity: 'blocking',
            message: `${team.name}尝试使用 ${formatMoney(tpeUsed)} 交易特例，但当前未过期最大可用 TPE 仅为 ${formatMoney(availableTpe)}。`,
          });
        } else if (preTradeTier === 'first-apron' || preTradeTier === 'second-apron') {
          violations.push({
            ruleId: 'traded-player-exception',
            teamId: team.id,
            severity: 'blocking',
            message: `${team.name}处于第一土豪线以上，无法动用往季留存的交易特例（TPE）。`,
          });
        }
      }

      // 5. 合同条款校验（NTC / 新签约冷冻期 / 交易保证金 / 一年伯德限制）
      for (const player of outgoingPlayers) {
        const destTeamId = resolvePlayerDestination(teamAsset, player.id, teamIds);
        const destTeam = league.teams[destTeamId];

        if (player.contract.signedRecently) {
          violations.push({
            ruleId: 'moratorium',
            teamId: team.id,
            severity: 'blocking',
            message: `${player.name}刚通过自由市场/买断市场签约，正处于新签约交易冷冻期（满 30 天或跨季后方可交易）。`,
          });
        }

        if (player.contract.noTradeClause) {
          const agrees = destTeam?.direction === 'contender' && player.morale < 92;
          if (!agrees) {
            violations.push({
              ruleId: 'no-trade-clause',
              teamId: team.id,
              severity: 'blocking',
              message: `${player.name}拥有交易否决权（NTC），已拒绝前往${destTeam?.name ?? '目标球队'}（需争冠级下家方可说服放行）。`,
            });
          }
        }

        if (player.contract.isOneYearBirdConsent) {
          violations.push({
            ruleId: 'one-year-bird-consent',
            teamId: team.id,
            severity: 'blocking',
            message: `${player.name}受一年伯德条款限制（交易将损失鸟权），默认否决本次交易。`,
          });
        }

        if (player.contract.tradeKickerPct && player.contract.tradeKickerPct > 0) {
          const boosted = getEffectiveIncomingSalary(player, league.capRules.salaryCap, 'pro');
          const delta = boosted - player.contract.currentSalary;
          if (delta > 0) {
            violations.push({
              ruleId: 'trade-kicker',
              teamId: destTeamId,
              severity: 'warning',
              message: `${player.name}触发 ${player.contract.tradeKickerPct}% 交易保证金，接收方${destTeam?.name ?? ''}本季配平薪资额外上浮 +${formatMoney(delta)}。`,
            });
          }
        }
      }

      // 6. Stepien 规则（仅专业模式）
      if (outgoingPicks.some((p) => p.round === 1 && !p.isSwap)) {
        const stepien = checkStepienRule(team.id, outgoingPicks, incomingPicks, league);
        if (!stepien.ok && stepien.violatedYears) {
          violations.push({
            ruleId: 'stepien-rule',
            teamId: team.id,
            severity: 'blocking',
            message: `${team.name}违反 Stepien 规则：交易后 ${stepien.violatedYears[0]} 与 ${stepien.violatedYears[1]} 连续两年无任何首轮签（可改用选秀权互换规避）。`,
          });
        }
      }
    }

    // 物理规则（双模式通用）：互换权合法性校验（仅首轮、不可覆盖已有第三方互换权、不可对已锁定顺位的当年选秀权设置空头互换权）
    for (const pk of outgoingPicks) {
      if (pk.isSwap) {
        const origPick = league.picks.find((p) => p.id === pk.id);
        if (pk.round !== 1) {
          violations.push({
            ruleId: 'pick-swap',
            teamId: team.id,
            severity: 'blocking',
            message: `${pk.year} 次轮签不支持设置首轮互换权（Pick Swap）。`,
          });
        } else if (origPick?.swapWithTeamId) {
          violations.push({
            ruleId: 'pick-swap',
            teamId: team.id,
            severity: 'blocking',
            message: `${pk.year} 首轮签已绑定给 ${league.teams[origPick.swapWithTeamId]?.name ?? origPick.swapWithTeamId} 的互换权，不可重复出让互换权。`,
          });
        } else if (
          league.draftRoom &&
          !league.draftRoom.completed &&
          pk.year === league.draftRoom.seasonYear
        ) {
          violations.push({
            ruleId: 'pick-swap',
            teamId: team.id,
            severity: 'blocking',
            message: `${pk.year} 年选秀顺位已在乐透与选秀室锁定，当年首轮签仅支持直接交易所有权，不可再附加互换权。`,
          });
        }
      }
    }

    // 计算 AI 接受度（用户球队固定 accepted）
    const isUser = team.id === league.userTeamId;
    let aiAccepted = true;
    let aiScore = 100;
    let aiFeedback = '你的球队方案';

    if (!isUser) {
      if (outgoingValue === 0 && incomingValue === 0) {
        aiAccepted = false;
        aiScore = 50;
        aiFeedback = '请先添加筹码';
      } else if (outgoingValue === 0 && incomingValue > 0) {
        aiAccepted = true;
        aiScore = 100;
        aiFeedback = '白送资产，对方立刻同意';
      } else {
        const ratio = incomingValue / Math.max(1, outgoingValue);
        if (mode === 'simple') {
          // 简易模式：只看客观球员/选秀权价值，阈值宽松（0.92 即接受）
          aiScore = Math.round(Math.max(0, Math.min(100, (ratio / 1.05) * 100)));
          aiAccepted = ratio >= 0.92;
          aiFeedback = aiAccepted
            ? '价值对等，对方总经理愿意推进'
            : `筹码略显不足（还差约 ${Math.round(outgoingValue * 0.92 - incomingValue)} 价值分）`;
        } else {
          // 专业模式：价值 + 位置冗余 0.85 折 + 建队方向匹配 + 薪资压力 + 更严门槛
          const outIdSet = new Set(outgoingPlayers.map((p) => p.id));
          const remainingRoster = Object.values(league.players).filter(
            (p) => p.teamId === team.id && !outIdSet.has(p.id)
          );
          let redundantNames: string[] = [];
          const adjustedIncomingPlayerVal = incomingPlayers.reduce((sum, p) => {
            const baseVal = evaluatePlayerValue(p, league.capRules.salaryCap);
            // 仅当本队同位置已有实力不逊于来援（ovr >= 84 且 r.ovr >= p.ovr - 2）的核心时，才认定为位置冗余打 85 折；
            // 绝不把 97 OVR 超巨升级 84 OVR 同位置主力误杀成冗余！
            const hasEliteSamePos = remainingRoster.some(
              (r) => r.position === p.position && r.ovr >= 84 && r.ovr >= p.ovr - 2
            );
            if (hasEliteSamePos && p.ovr >= 78) {
              redundantNames.push(`${p.name}(${p.position})`);
              return sum + baseVal * 0.85;
            }
            return sum + baseVal;
          }, 0);
          const effectiveIncomingVal =
            adjustedIncomingPlayerVal +
            incomingPicks.reduce((sum, pk) => sum + evaluatePickValue(pk, league.seasonYear), 0) +
            cashValIn;
          const effRatio = effectiveIncomingVal / Math.max(1, outgoingValue);

          let modifier = 1.02;
          const reasons: string[] = [];
          if (redundantNames.length > 0) {
            reasons.push(`同位置已有核心，对 ${redundantNames[0]} 按 85 折估值`);
          }
          // 重建队看重年轻潜力与首轮签
          if (team.direction === 'rebuild') {
            const avgInAge =
              incomingPlayers.length > 0
                ? incomingPlayers.reduce((s, p) => s + p.age, 0) / incomingPlayers.length
                : 22;
            if (avgInAge > 29 && incomingPicks.length === 0) {
              modifier += 0.1;
              reasons.push('重建队不愿吞入纯老将无选秀权方案');
            }
            if (incomingPicks.some((p) => p.round === 1)) modifier -= 0.04;
          }
          // 争冠队看重即战力，不愿降级核心换纯远期签
          if (team.direction === 'contender') {
            const maxOutOvr = outgoingPlayers.reduce((m, p) => Math.max(m, p.ovr), 0);
            const maxInOvr = incomingPlayers.reduce((m, p) => Math.max(m, p.ovr), 0);
            if (maxOutOvr >= 86 && maxInOvr < maxOutOvr - 4) {
              modifier += 0.12;
              reasons.push('争冠队拒绝核心战力降级');
            }
          }
          // 越过第二土豪线惩罚
          if (postTradeTier === 'second-apron' && preTradeTier !== 'second-apron') {
            modifier += 0.08;
            reasons.push('触发第二土豪线惩罚');
          }
          const requiredRatio = modifier;
          aiScore = Math.round(Math.max(0, Math.min(100, (effRatio / requiredRatio) * 85)));
          const teamBlocked = violations.some(
            (v) => v.severity === 'blocking' && (!v.teamId || v.teamId === team.id)
          );
          aiAccepted = !teamBlocked && effRatio >= requiredRatio;
          if (teamBlocked) {
            aiFeedback = '方案触犯 CBA 合规红线，无法提交';
          } else if (aiAccepted) {
            aiFeedback = `契合${team.name}建队方向与薪资规划，对方同意成交`;
          } else {
            const gap = Math.round(outgoingValue * requiredRatio - effectiveIncomingVal);
            aiFeedback = `对方要价更严（还差约 ${gap} 价值分${reasons.length > 0 ? ` · ${reasons[0]}` : ''}）`;
          }
        }
      }
    }

    return {
      teamId: team.id,
      outgoingSalary,
      incomingSalary,
      incomingMatchingSalary,
      currentPayroll,
      postTradePayroll,
      preTradeTier,
      postTradeTier,
      maxAllowedIncoming,
      outgoingValue,
      incomingValue,
      valueDelta,
      outgoingPlayers,
      incomingPlayers,
      outgoingPicks,
      incomingPicks,
      cashOut: mode === 'pro' ? safeCashOut : 0,
      cashIn: cashInMap[team.id] ?? 0,
      tpeCreated,
      tpeUsed,
      aiAccepted,
      aiScore,
      aiFeedback,
    };
  });

  const hasBlocking = violations.some((v) => v.severity === 'blocking');
  const allAiAccepted =
    hasAnyAsset &&
    teamSummaries.filter((s) => s.teamId !== league.userTeamId).every((s) => s.aiAccepted);

  return {
    valid: hasAnyAsset && !hasBlocking,
    violations,
    teamSummaries,
    allAiAccepted,
  };
}

/**
 * 执行一笔合法交易并返回新的 LeagueState
 */
export function executeTrade(
  proposal: TradeProposal,
  league: LeagueState,
  mode: GameMode
): LeagueState {
  const activeTeams = proposal.teams.filter((t) => Boolean(league.teams[t.teamId]));
  const teamIds = activeTeams.map((t) => t.teamId);

  const nextPlayers = { ...league.players };
  const nextTeams = { ...league.teams };
  let nextPicks = [...league.picks];
  let nextDraftRoom =
    league.draftRoom && !league.draftRoom.completed
      ? { ...league.draftRoom, orderTeamIds: [...league.draftRoom.orderTeamIds] }
      : league.draftRoom;

  const tradedCountByTeam: Record<string, number> = {};

  for (const teamAsset of activeTeams) {
    tradedCountByTeam[teamAsset.teamId] =
      (tradedCountByTeam[teamAsset.teamId] ?? 0) + teamAsset.playersOut.length;

    for (const pid of teamAsset.playersOut) {
      const player = nextPlayers[pid];
      if (!player) continue;
      const destTeamId = resolvePlayerDestination(teamAsset, pid, teamIds);
      const nextSalary = getEffectiveIncomingSalary(player, league.capRules.salaryCap, mode);
      const kickerDelta = Math.max(0, nextSalary - player.contract.currentSalary);
      const maxCapAllowed = league.capRules.salaryCap * MAX_SALARY_CAP_RATIO;
      const nextAnnual = player.contract.annualSalaries.map((sal) =>
        kickerDelta > 0 ? Math.max(sal, Math.min(maxCapAllowed, sal + kickerDelta)) : sal
      );
      if (nextAnnual.length > 0) nextAnnual[0] = nextSalary;
      // 球员离队时解除原队双核羁绊（双向清空，防止跨队 Ghost Duo）
      if (player.dynamicDuoWith && nextPlayers[player.dynamicDuoWith]) {
        const partner = nextPlayers[player.dynamicDuoWith];
        if (partner.teamId !== destTeamId) {
          nextPlayers[partner.id] = {
            ...partner,
            dynamicDuoWith: undefined,
            dynamicDuoName: undefined,
          };
        }
      }
      nextPlayers[pid] = {
        ...player,
        teamId: destTeamId,
        dynamicDuoWith:
          player.dynamicDuoWith && nextPlayers[player.dynamicDuoWith]?.teamId === destTeamId
            ? player.dynamicDuoWith
            : undefined,
        dynamicDuoName:
          player.dynamicDuoWith && nextPlayers[player.dynamicDuoWith]?.teamId === destTeamId
            ? player.dynamicDuoName
            : undefined,
        contract: {
          ...player.contract,
          currentSalary: nextSalary,
          annualSalaries: nextAnnual,
          // 仅在专业模式实际结算交易保证金后才消耗，杜绝简易模式白洗保证金！
          tradeKickerPct: mode === 'pro' ? 0 : player.contract.tradeKickerPct,
        },
      };
    }

    for (const pick of teamAsset.picksOut) {
      const destTeamId = resolvePickDestination(teamAsset, pick.id, teamIds);
      nextPicks = nextPicks.map((p) => {
        if (p.id !== pick.id) return p;
        // 真实互换权：保留原持有方 ownerTeamId（真正符合 Stepien 规则！），仅授予对方 swapWithTeamId 互换权
        if (pick.isSwap && p.round === 1) {
          return {
            ...p,
            isSwap: true,
            swapWithTeamId: destTeamId,
          };
        }
        // 关键修复：若该签此前已绑定第三方互换权，普通转手时保留第三方互换权；但若直接转手给互换权持有方自身，则自动解除自互换负担！
        const hasExistingSwap = Boolean(p.isSwap && p.swapWithTeamId && p.swapWithTeamId !== destTeamId);
        return {
          ...p,
          ownerTeamId: destTeamId,
          protection: pick.protection,
          isSwap: hasExistingSwap ? p.isSwap : false,
          swapWithTeamId: hasExistingSwap ? p.swapWithTeamId : undefined,
        };
      });

      // 双向同步选秀大会顺位表：若选秀室尚未结束且交易了本届非互换签，同步更新 draftRoom.orderTeamIds！
      if (nextDraftRoom && !nextDraftRoom.completed && !pick.isSwap && pick.year === nextDraftRoom.seasonYear) {
        let slotIdx = nextDraftRoom.orderPickIds?.indexOf(pick.id) ?? -1;
        if (slotIdx < 0) {
          const rangeStart = pick.round === 1 ? 0 : 30;
          const rangeEnd = pick.round === 1 ? 30 : nextDraftRoom.orderTeamIds.length;
          for (let k = Math.max(rangeStart, nextDraftRoom.currentPickIndex); k < rangeEnd; k++) {
            if (
              (nextDraftRoom.orderOriginalTeamIds && nextDraftRoom.orderOriginalTeamIds[k] === pick.originalTeamId) ||
              (!nextDraftRoom.orderOriginalTeamIds && nextDraftRoom.orderTeamIds[k] === teamAsset.teamId)
            ) {
              slotIdx = k;
              break;
            }
          }
        }
        if (slotIdx >= nextDraftRoom.currentPickIndex && slotIdx < nextDraftRoom.orderTeamIds.length) {
          nextDraftRoom.orderTeamIds[slotIdx] = destTeamId;
        }
      }
    }
  }

  // 交易引发的短期化学反应波动（双模式一致）+ 专业模式 TPE 结算与现金扣减
  const validation = validateTrade(proposal, league, mode);
  for (const tid of teamIds) {
    const team = nextTeams[tid];
    const summary = validation.teamSummaries.find((s) => s.teamId === tid);
    const moved = tradedCountByTeam[tid] ?? 0;
    if (!team) continue;

    const drop = moved >= 3 ? 12 : moved * 3;
    let nextTpes = [...team.exceptions.tpes];
    let nextCash = team.cashAvailable;

    if (mode === 'pro' && summary) {
      if (summary.cashOut > 0) {
        nextCash = Math.max(0, nextCash - summary.cashOut);
      }
      // 消耗已使用的未过期 TPE（按时代工资帽缩放最小保留门槛）
      const capScale = Math.max(0.02, league.capRules.salaryCap / MODERN_CAP_BASELINE);
      const minTpeKeep = Math.max(25_000, Math.round(500_000 * capScale));
      const minTpeCreate = Math.max(50_000, Math.round(1_000_000 * capScale));
      if (summary.tpeUsed > 0 && nextTpes.length > 0) {
        const idx = nextTpes.findIndex(
          (t) => t.expiresYear >= league.seasonYear && t.amount >= summary.tpeUsed
        );
        if (idx >= 0) {
          const rem = nextTpes[idx].amount - summary.tpeUsed;
          if (rem >= minTpeKeep) {
            nextTpes[idx] = { ...nextTpes[idx], amount: rem };
          } else {
            nextTpes.splice(idx, 1);
          }
        }
      }
      // 净送出薪资差额达时代阈值时自动生成 1 年期新交易特例 (TPE)
      if (summary.tpeCreated >= minTpeCreate) {
        nextTpes.push({
          id: `tpe-${tid.toLowerCase()}-${Date.now()}-${Math.floor(Math.random() * 999)}`,
          amount: summary.tpeCreated,
          expiresYear: league.seasonYear + 1,
          sourceNote: `${league.currentDate} 不等额交易产生 TPE`,
        });
      }
    }

    // 交易后自动修复涉事球队的首发五虎、240分钟轮换、锁防指派与老将导师制（彻底杜绝离队残留 ID）
    const rosterAfter = Object.values(nextPlayers)
      .filter((p) => p.teamId === tid)
      .sort((a, b) => b.ovr - a.ovr);
    const rosterIdSet = new Set(rosterAfter.map((p) => p.id));

    const positions: Position[] = ['PG', 'SG', 'SF', 'PF', 'C'];
    const repairedLineup: Record<Position, string> = { ...team.tactics.startingLineup };
    const usedStarters = new Set<string>();
    for (const pos of positions) {
      const existingId = repairedLineup[pos];
      if (existingId && rosterIdSet.has(existingId) && !usedStarters.has(existingId)) {
        usedStarters.add(existingId);
      } else {
        repairedLineup[pos] = '';
      }
    }
    const healthyPool = rosterAfter.filter((p) => !p.injury || p.injury.playable);
    const fallbackPool = healthyPool.length >= 5 ? healthyPool : rosterAfter;
    for (const pos of positions) {
      if (repairedLineup[pos]) continue;
      const replacement =
        fallbackPool.find((p) => !usedStarters.has(p.id) && p.position === pos) ??
        fallbackPool.find((p) => !usedStarters.has(p.id) && p.secondaryPosition === pos) ??
        fallbackPool.find((p) => !usedStarters.has(p.id));
      if (replacement) {
        repairedLineup[pos] = replacement.id;
        usedStarters.add(replacement.id);
      }
    }

    const repairedRotation = normalizeRotationMinutes(
      rosterAfter,
      team.tactics.rotationMinutes,
      repairedLineup
    );

    const repairedStopper =
      team.tactics.defensiveMatchup.stopperId &&
      rosterIdSet.has(team.tactics.defensiveMatchup.stopperId)
        ? team.tactics.defensiveMatchup.stopperId
        : null;

    const repairedMentorships = team.mentorships.filter(
      (m) => rosterIdSet.has(m.mentorId) && rosterIdSet.has(m.menteeId)
    );

    nextTeams[tid] = {
      ...team,
      chemistry: moved > 0 ? Math.max(25, team.chemistry - drop) : team.chemistry,
      cashAvailable: nextCash,
      exceptions: {
        ...team.exceptions,
        tpes: nextTpes,
      },
      mentorships: repairedMentorships,
      tactics: {
        ...team.tactics,
        startingLineup: repairedLineup,
        rotationMinutes: repairedRotation,
        defensiveMatchup: {
          ...team.tactics.defensiveMatchup,
          stopperId: repairedStopper,
        },
      },
    };
  }

  return {
    ...league,
    players: nextPlayers,
    teams: nextTeams,
    picks: nextPicks,
    draftRoom: nextDraftRoom,
  };
}

export interface TradeFinderOffer {
  id: string;
  partnerTeamId: string;
  partnerTeamName: string;
  proposal: TradeProposal;
  partnerPlayers: Player[];
  partnerPicks: DraftPick[];
  incomingValue: number;
  outgoingValue: number;
  pitch: string;
}

export interface TradeFinderPackage {
  teamId?: string;
  playerIds: string[];
  picks?: DraftPick[];
  cashOut?: number;
}

/**
 * NBA 2K 交易查找器（Trade Finder）
 * 支持单人或任意「多人 + 选秀权 + 现金」组合筹码包：扫描全部 29 支 AI 球队，
 * 生成符合当前模式（简易/专业 CBA）且 AI 已同意的 1换1 / 多换1超巨 / 2换2 / 球员+选秀权报价！
 */
export function findTradeOffers(
  target: string | TradeFinderPackage,
  league: LeagueState,
  mode: GameMode
): TradeFinderOffer[] {
  const pkg: TradeFinderPackage =
    typeof target === 'string'
      ? { playerIds: [target], picks: [], cashOut: 0 }
      : {
          teamId: target.teamId,
          playerIds: target.playerIds,
          picks: target.picks ?? [],
          cashOut: target.cashOut ?? 0,
        };

  const userPlayers = pkg.playerIds
    .map((id) => league.players[id])
    .filter((p): p is Player => Boolean(p));
  const userPicks = pkg.picks ?? [];
  const userCash = mode === 'pro' ? Math.max(0, pkg.cashOut ?? 0) : 0;

  if (userPlayers.length === 0 && userPicks.length === 0) return [];

  const userTeamId = pkg.teamId ?? userPlayers[0]?.teamId ?? userPicks[0]?.ownerTeamId ?? league.userTeamId;
  const eraCap = league.capRules.salaryCap;
  const userVal =
    userPlayers.reduce((s, p) => s + evaluatePlayerValue(p, eraCap), 0) +
    userPicks.reduce((s, pk) => s + evaluatePickValue(pk, league.seasonYear), 0) +
    (mode === 'pro' && userCash > 0
      ? Math.round((userCash / Math.max(1, eraCap)) * 180)
      : 0);
  const userSalary = userPlayers.reduce((s, p) => s + p.contract.currentSalary, 0);

  const offers: TradeFinderOffer[] = [];

  for (const team of Object.values(league.teams)) {
    if (team.id === userTeamId) continue;

    const partnerRoster = Object.values(league.players).filter(
      (p) => p.teamId === team.id && !p.contract.noTradeClause && !p.contract.signedRecently
    );
    const byValProximity = [...partnerRoster].sort(
      (a, b) =>
        Math.abs(evaluatePlayerValue(a, eraCap) - userVal) -
        Math.abs(evaluatePlayerValue(b, eraCap) - userVal)
    );
    const byValDesc = [...partnerRoster].sort(
      (a, b) => evaluatePlayerValue(b, eraCap) - evaluatePlayerValue(a, eraCap)
    );
    const bySalDesc = [...partnerRoster].sort(
      (a, b) => b.contract.currentSalary - a.contract.currentSalary
    );

    const partnerPicks = league.picks
      .filter((pk) => pk.ownerTeamId === team.id && pk.year >= league.seasonYear)
      .sort((a, b) => a.round - b.round || a.year - b.year);

    const candidates: Array<{ players: Player[]; picks: DraftPick[]; pitch: string }> = [];
    const seenKey = new Set<string>();
    const addCandidate = (players: Player[], picks: DraftPick[], pitch: string) => {
      const key = `${players
        .map((p) => p.id)
        .sort()
        .join(',')}|${picks
        .map((pk) => pk.id)
        .sort()
        .join(',')}`;
      if (seenKey.has(key)) return;
      seenKey.add(key);
      candidates.push({ players, picks, pitch });
    };

    // 方案 A：核心单星直换（支持用户多换一冲击超巨！）+ 附带 1 枚选秀权
    const topSingles = [
      ...byValProximity.slice(0, 4),
      ...byValDesc.slice(0, 2),
    ];
    for (const p1 of topSingles) {
      addCandidate([p1], [], userPlayers.length >= 2 ? `多换一冲击核心：${p1.name}` : `核心直换：${p1.name}`);
      if (partnerPicks[0]) {
        addCandidate(
          [p1],
          [partnerPicks[0]],
          `核心 + ${partnerPicks[0].year}${partnerPicks[0].round === 1 ? '首轮' : '次轮'}选秀权`
        );
      }
      if (partnerPicks.length >= 2) {
        addCandidate(
          [p1],
          [partnerPicks[0], partnerPicks[1]],
          `即战力 + 双选秀权补价`
        );
      }
    }

    // 方案 B：双人打包（同时覆盖按价值匹配组合 & 按高薪配平组合，完美应对 2换2 / 打包高价值筹码！）
    if (partnerRoster.length >= 2) {
      // B1: 按价值组合逼近 userVal
      const valPool = byValDesc.slice(0, 6);
      for (let i = 0; i < valPool.length; i++) {
        for (let j = i + 1; j < valPool.length; j++) {
          const pA = valPool[i];
          const pB = valPool[j];
          const pairVal = evaluatePlayerValue(pA, eraCap) + evaluatePlayerValue(pB, eraCap);
          if (pairVal >= userVal * 0.65 && pairVal <= userVal * 1.4) {
            addCandidate([pA, pB], [], `双核心打包：${pA.name} + ${pB.name}`);
            if (partnerPicks[0] && pairVal < userVal * 1.05) {
              addCandidate(
                [pA, pB],
                [partnerPicks[0]],
                `双人 + ${partnerPicks[0].year}${partnerPicks[0].round === 1 ? '首轮' : '次轮'}签`
              );
            }
          }
        }
      }
      // B2: 按薪资配平组合（适合专业模式大合同组合）
      for (let i = 0; i < Math.min(4, bySalDesc.length - 1); i++) {
        const pA = bySalDesc[i];
        const pB = bySalDesc[i + 1];
        addCandidate([pA, pB], [], `双轮换配平：${pA.name} + ${pB.name}`);
        if (partnerPicks[0]) {
          addCandidate(
            [pA, pB],
            [partnerPicks[0]],
            `重磅梭哈：${pA.name} + ${pB.name} + ${partnerPicks[0].year}选秀权`
          );
        }
      }
    }

    // 方案 C：当用户打包总价值高或总薪资高（按时代工资帽等比缩放）时，支持对方出 3 人轮换大包配平
    if (partnerRoster.length >= 3 && (userPlayers.length >= 2 || userSalary >= eraCap * 0.21 || userVal >= 360)) {
      const top3Sal = bySalDesc.slice(0, 3);
      addCandidate(top3Sal, [], `三人主力大包：${top3Sal.map((p) => p.name).join(' + ')}`);
      const top3Val = byValDesc.slice(1, 4);
      if (top3Val.length === 3) {
        addCandidate(top3Val, [], `深度三人打包：${top3Val.map((p) => p.name).join(' + ')}`);
      }
    }

    let bestForTeam: TradeFinderOffer | null = null;
    for (const cand of candidates) {
      const proposal: TradeProposal = {
        teams: [
          {
            teamId: userTeamId,
            playersOut: userPlayers.map((p) => p.id),
            picksOut: userPicks,
            cashOut: userCash,
            tpeUsed: 0,
            playerDestinations: {},
            pickDestinations: {},
          },
          {
            teamId: team.id,
            playersOut: cand.players.map((p) => p.id),
            picksOut: cand.picks,
            cashOut: 0,
            tpeUsed: 0,
            playerDestinations: {},
            pickDestinations: {},
          },
        ],
      };

      const check = validateTrade(proposal, league, mode);
      if (!check.valid || !check.allAiAccepted) continue;

      const userSummary = check.teamSummaries.find((s) => s.teamId === userTeamId);
      if (!userSummary) continue;
      // 过滤掉明显过于亏本的垃圾报价（至少回本 72%，与 validateTrade 同口径）
      if (userSummary.incomingValue < userSummary.outgoingValue * 0.72) continue;

      if (!bestForTeam || userSummary.incomingValue > bestForTeam.incomingValue) {
        bestForTeam = {
          id: `offer-${team.id}-${cand.players.map((p) => p.id).join('-')}-${cand.picks.map((pk) => pk.id).join('-')}`,
          partnerTeamId: team.id,
          partnerTeamName: `${team.city}${team.name}`,
          proposal,
          partnerPlayers: cand.players,
          partnerPicks: cand.picks,
          incomingValue: userSummary.incomingValue,
          outgoingValue: userSummary.outgoingValue,
          pitch: cand.pitch,
        };
      }
    }

    if (bestForTeam) offers.push(bestForTeam);
  }

  return offers.sort((a, b) => b.incomingValue - a.incomingValue).slice(0, 6);
}

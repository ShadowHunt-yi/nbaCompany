import type { CapTier, DraftPick, GameMode, LeagueState, Player, Position, Team } from './types';
import {
  evaluatePickValue,
  evaluatePlayerValue,
  formatMoney,
  getCapTier,
  getTeamGmPersonality,
  getTeamPayroll,
  GM_PERSONALITY_META,
  isPlayerUntouchable,
} from './tradeValue';
import { evaluateTeamPower } from '@/engine/tacticsFit';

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
  /** 专业模式防洗劫凹函数折算后的有效筹码价值（保留 incomingValue 为原始透明加总） */
  effectiveIncomingValue?: number;
  /** 当报价接近但未过线时的具体加价反提案提示 */
  counterOfferHint?: string;
  /** 本方涉事的建队非卖品名单 */
  untouchablePlayers?: string[];
  /** 球队 AI 总经理性格标签 */
  gmPersonalityLabel?: string;
  /** 交易×模拟耦合：What-If 预计本赛季胜场净变化（正值提升战力，负值削弱/错配） */
  expectedWinDelta?: number;
  /** 交易前战术体系总评（S ~ D） */
  preTacticsGrade?: string;
  /** 交易后战术体系总评（S ~ D） */
  postTacticsGrade?: string;
  /** 若交易后引发球权拥堵加剧则输出提示 */
  usageCongestionWarning?: string;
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
const AGGREGATION_HOLD_DAYS = 60; // NBA CBA 交易后 60 天聚合锁定期

function getScaledMatchingCushion(salaryCap: number): number {
  const scale = Math.max(0.02, salaryCap / MODERN_CAP_BASELINE);
  return Math.max(10_000, Math.round(MATCHING_CUSHION * scale));
}

/**
 * 2023 NBA CBA 帽上球队三档阶梯薪资配平上限（按年代工资帽等比缩放，适配 1980–2035 全时代）：
 * - 第一档（送出 ≤ $7.25M）：200% + $250K
 * - 第二档（$7.25M < 送出 ≤ $29.0M）：送出薪资 + $7.5M
 * - 第三档（送出 > $29.0M）：125% + $250K
 */
export function getOverCapMaxIncoming(
  outgoingSalary: number,
  salaryCap = MODERN_CAP_BASELINE
): { maxIncoming: number; tierLabel: string } {
  if (outgoingSalary <= 0) return { maxIncoming: 0, tierLabel: '无送出薪资' };
  const capScale = Math.max(0.02, salaryCap / MODERN_CAP_BASELINE);
  const tier1Limit = Math.round(7_250_000 * capScale);
  const tier2Limit = Math.round(29_000_000 * capScale);
  const tier2Flat = Math.round(7_500_000 * capScale);
  const tierCushion = Math.max(25_000, Math.round(250_000 * capScale));

  if (outgoingSalary <= tier1Limit) {
    return {
      maxIncoming: Math.round(outgoingSalary * 2.0 + tierCushion),
      tierLabel: `第一档 200% + ${formatMoney(tierCushion)}`,
    };
  }
  if (outgoingSalary <= tier2Limit) {
    return {
      maxIncoming: Math.round(outgoingSalary + tier2Flat),
      tierLabel: `第二档 +${formatMoney(tier2Flat)}`,
    };
  }
  return {
    maxIncoming: Math.round(outgoingSalary * STANDARD_MATCHING_RATIO + tierCushion),
    tierLabel: `第三档 125% + ${formatMoney(tierCushion)}`,
  };
}

/** 计算两个 YYYY-MM-DD 日期之间的自然日差（dateB - dateA） */
export function daysBetweenIsoDates(dateA: string, dateB: string): number {
  const pa = Date.parse(`${dateA}T00:00:00Z`);
  const pb = Date.parse(`${dateB}T00:00:00Z`);
  if (!Number.isFinite(pa) || !Number.isFinite(pb)) return 999;
  return Math.floor((pb - pa) / 86_400_000);
}

/** 生成距今 +days 天的 YYYY-MM-DD 日期字符串 */
export function addDaysIsoDate(baseDate: string, days: number): string {
  const ts = Date.parse(`${baseDate}T00:00:00Z`);
  if (!Number.isFinite(ts)) return baseDate;
  const d = new Date(ts + days * 86_400_000);
  return d.toISOString().slice(0, 10);
}

/** 凹函数资产汇聚折现（防 N 换 1 垃圾拼盘洗劫；负价值溢价毒药合同全额 100% 扣减，绝不折现淡化！） */
function computeConcaveAssetSum(values: number[], decay = 0.84): number {
  if (values.length === 0) return 0;
  const positives = values.filter((v) => v >= 0).sort((a, b) => b - a);
  const negatives = values.filter((v) => v < 0);
  let total = 0;
  for (let i = 0; i < positives.length; i++) {
    total += positives[i] * Math.pow(decay, i);
  }
  for (const neg of negatives) {
    total += neg;
  }
  return total;
}

/** 构造交易后假设球队对象（自动将新援排入最优首发五虎与 240 分钟轮换，用于 What-If evaluateTeamPower 精确评估） */
function buildHypotheticalTeamForEval(team: Team, postRoster: Player[]): Team {
  const sorted = [...postRoster].sort((a, b) => b.ovr - a.ovr);
  const healthy = sorted.filter((p) => !p.injury || p.injury.playable);
  const pool = healthy.length >= 5 ? healthy : sorted;
  const rosterIds = new Set(postRoster.map((p) => p.id));
  const positions: Position[] = ['PG', 'SG', 'SF', 'PF', 'C'];
  const nextLineup: Record<Position, string> = { ...team.tactics.startingLineup };
  const used = new Set<string>();

  // 优先保留未离队的核心首发，若新援在同位置明显更强则自动顶上首发
  for (const pos of positions) {
    const curId = nextLineup[pos];
    const curPlayer = curId && rosterIds.has(curId) ? postRoster.find((p) => p.id === curId) : undefined;
    const bestAtPos =
      pool.find((p) => !used.has(p.id) && p.position === pos) ??
      pool.find((p) => !used.has(p.id) && p.secondaryPosition === pos);
    if (curPlayer && (!curPlayer.injury || curPlayer.injury.playable) && (!bestAtPos || curPlayer.ovr >= bestAtPos.ovr - 2)) {
      nextLineup[pos] = curPlayer.id;
      used.add(curPlayer.id);
    } else if (bestAtPos) {
      nextLineup[pos] = bestAtPos.id;
      used.add(bestAtPos.id);
    } else {
      nextLineup[pos] = '';
    }
  }
  for (const pos of positions) {
    if (nextLineup[pos]) continue;
    const fallback = pool.find((p) => !used.has(p.id));
    if (fallback) {
      nextLineup[pos] = fallback.id;
      used.add(fallback.id);
    }
  }

  return {
    ...team,
    tactics: {
      ...team.tactics,
      startingLineup: nextLineup,
    },
  };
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
      // 始终以 league.picks 权威对象 realPick 为准；仅原属队（originalTeamId === 送出方）可设定/修改保护条款，第三方转手严禁篡改原保护！
      if (
        realPick.originalTeamId !== teamAsset.teamId &&
        pick.protection &&
        pick.protection !== realPick.protection
      ) {
        violations.push({
          ruleId: 'stepien-rule',
          teamId: teamAsset.teamId,
          severity: 'blocking',
          message: `${realPick.year} 年原属 ${league.teams[realPick.originalTeamId]?.name ?? realPick.originalTeamId} 的第三方选秀权保护条款不可由转手方修改，须保留既有保护。`,
        });
      }
      const normalizedPick: DraftPick = {
        ...realPick,
        protection:
          realPick.originalTeamId === teamAsset.teamId
            ? (pick.protection ?? realPick.protection)
            : realPick.protection,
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

  const activeTeamIdSet = new Set(teamIds);
  const rosterByActiveTeam: Record<string, Player[]> = {};
  for (const tid of teamIds) rosterByActiveTeam[tid] = [];
  for (const p of Object.values(league.players)) {
    if (activeTeamIdSet.has(p.teamId)) {
      rosterByActiveTeam[p.teamId].push(p);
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

    // 计算该队专业模式下允许的最大接收薪资（2023–24 起启用双土豪线约束；历史经典年代按传统帽上配平规则执行）
    const hasDoubleApronCba = league.seasonYear >= 2024;
    let maxAllowedIncoming: number;
    const apronConstrained =
      hasDoubleApronCba &&
      (preTradeTier === 'first-apron' ||
        preTradeTier === 'second-apron' ||
        postTradeTier === 'first-apron' ||
        postTradeTier === 'second-apron');
    const overCapMatch = getOverCapMaxIncoming(outgoingSalary, league.capRules.salaryCap);
    if (postTradePayroll <= league.capRules.salaryCap) {
      maxAllowedIncoming = Math.max(0, league.capRules.salaryCap - (currentPayroll - outgoingSalary));
    } else if (apronConstrained) {
      maxAllowedIncoming = outgoingSalary;
    } else if (outgoingPlayers.length > 0) {
      // CBA 铁律：TPE 不可与送出球员薪资叠加配平；帽上采用 2023 CBA 三档阶梯配平
      maxAllowedIncoming = overCapMatch.maxIncoming;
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
    const currentTeamRoster = rosterByActiveTeam[team.id] ?? [];
    if (hasAnyAsset) {
      const currentRosterCount = currentTeamRoster.length;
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
      // 1. 硬帽红线校验（第一土豪线硬帽 + 2023+ 第二土豪线硬帽）
      if (team.hardCappedAtFirstApron && postTradePayroll > league.capRules.firstApron) {
        violations.push({
          ruleId: 'hard-cap',
          teamId: team.id,
          severity: 'blocking',
          message: `${team.name}已触发第一土豪线硬帽，交易后总薪资 ${formatMoney(postTradePayroll)} 超出硬帽 ${formatMoney(postTradePayroll - league.capRules.firstApron)}。`,
        });
      }
      if (hasDoubleApronCba && team.hardCappedAtSecondApron && postTradePayroll > league.capRules.secondApron) {
        violations.push({
          ruleId: 'hard-cap',
          teamId: team.id,
          severity: 'blocking',
          message: `${team.name}已触发第二土豪线硬帽，交易后总薪资 ${formatMoney(postTradePayroll)} 超出硬帽 ${formatMoney(postTradePayroll - league.capRules.secondApron)}。`,
        });
      }

      // 3. 薪资配平 & 土豪线档位校验（2023–24 及以后启用第一/第二土豪线；历史年代仅按传统帽上配平校验）
      const isOverCapAfter = postTradePayroll > league.capRules.salaryCap;
      if (isOverCapAfter && incomingMatchingSalary > 0) {
        if (hasDoubleApronCba && (preTradeTier === 'second-apron' || postTradeTier === 'second-apron')) {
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
        } else if (hasDoubleApronCba && (preTradeTier === 'first-apron' || postTradeTier === 'first-apron')) {
          if (incomingMatchingSalary > outgoingSalary) {
            violations.push({
              ruleId: 'first-apron',
              teamId: team.id,
              severity: 'blocking',
              message: `${team.name}触发第一土豪线，配平收紧为 100%：接收 ${formatMoney(incomingMatchingSalary)} 超出送出 ${formatMoney(outgoingSalary)} 差额 ${formatMoney(incomingMatchingSalary - outgoingSalary)}。`,
            });
          }
        } else {
          // 2023 NBA CBA 帽上三档阶梯配平（若使用 TPE 须单独吸收，严禁与送出球员薪资叠加）
          const allowed =
            outgoingPlayers.length > 0
              ? overCapMatch.maxIncoming
              : tpeUsed > 0
                ? tpeUsed + scaledCushion
                : Math.max(0, league.capRules.salaryCap - currentPayroll);
          if (incomingMatchingSalary > allowed) {
            const shortfall = incomingMatchingSalary - allowed;
            violations.push({
              ruleId: 'salary-matching',
              teamId: team.id,
              severity: 'blocking',
              message: `${team.name}未满足 2023 CBA 薪资配平（${outgoingPlayers.length > 0 ? overCapMatch.tierLabel : 'TPE/空间吸收'}）：接收 ${formatMoney(incomingMatchingSalary)}，上限 ${formatMoney(allowed)}，还需再送出或消化 ${formatMoney(shortfall)}。`,
            });
          }
        }
      }

      // 3.2 交易后 60 天聚合锁定期（NBA CBA：通过交易获得的球员 60 天内可单独再交易，但严禁与其他球员打包聚合配平）
      if (outgoingPlayers.length > 1) {
        for (const p of outgoingPlayers) {
          if (p.contract.acquiredViaTradeDate) {
            const elapsed = daysBetweenIsoDates(p.contract.acquiredViaTradeDate, league.currentDate);
            if (elapsed >= 0 && elapsed < AGGREGATION_HOLD_DAYS) {
              violations.push({
                ruleId: 'salary-matching',
                teamId: team.id,
                severity: 'blocking',
                message: `${p.name}于 ${p.contract.acquiredViaTradeDate} 通过交易加盟（距今 ${elapsed} 天 < 60 天聚合锁定期），可单独再次交易，但严禁与其他球员薪资打包聚合！`,
              });
            }
          }
        }
      }

      // 3.3 第二土豪线 7 年后自有首轮签冻结规则（CBA 2023：仅 2023–24 及以后启用）
      if (hasDoubleApronCba && preTradeTier === 'second-apron') {
        for (const pk of outgoingPicks) {
          if (
            pk.round === 1 &&
            !pk.isSwap &&
            pk.originalTeamId === team.id &&
            pk.year >= league.seasonYear + 6
          ) {
            violations.push({
              ruleId: 'second-apron',
              teamId: team.id,
              severity: 'blocking',
              message: `${team.name}处于第二土豪线以上，依据 2023 CBA 规定其 ${pk.year} 年远期自有首轮签已被冻结，严禁交易。`,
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
        hasDoubleApronCba &&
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
        } else if (
          hasDoubleApronCba &&
          (preTradeTier === 'first-apron' ||
            preTradeTier === 'second-apron' ||
            postTradePayroll > league.capRules.firstApron)
        ) {
          violations.push({
            ruleId: 'traded-player-exception',
            teamId: team.id,
            severity: 'blocking',
            message:
              preTradeTier === 'first-apron' || preTradeTier === 'second-apron'
                ? `${team.name}处于第一土豪线以上，无法动用往季留存的交易特例（TPE）。`
                : `${team.name}动用交易特例（TPE）吸收薪资将触发第一土豪线硬帽，交易后总薪资 ${formatMoney(postTradePayroll)} 不可超出第一土豪线（${formatMoney(league.capRules.firstApron)}）。`,
          });
        }
      }

      // 5. 合同条款校验（NTC / 新签约冷冻期 / 交易保证金 / 一年伯德限制）
      for (const player of outgoingPlayers) {
        const destTeamId = resolvePlayerDestination(teamAsset, player.id, teamIds);
        const destTeam = league.teams[destTeamId];

        const isStillFrozen =
          Boolean(player.contract.signedRecently) &&
          (!player.contract.signedDate ||
            daysBetweenIsoDates(player.contract.signedDate, league.currentDate) < 30);
        if (isStillFrozen) {
          violations.push({
            ruleId: 'moratorium',
            teamId: team.id,
            severity: 'blocking',
            message: `${player.name}刚通过自由市场/买断市场签约，正处于新签约交易冷冻期（满 30 天或跨季后方可交易）。`,
          });
        }

        if (player.contract.noTradeClause) {
          // 非争冠队球星无论士气高低均愿放弃否决权加盟争冠豪强；仅在本就效力争冠队且士气极高（>= 92）时才因留恋现状而否决
          const agrees =
            destTeam?.direction === 'contender' &&
            (team.direction !== 'contender' || player.morale < 92);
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

    // 物理规则（双模式通用）：互换权合法性校验（仅首轮、不可覆盖已有第三方互换权、不可对已锁定顺位设置空头互换权、接收方当年必须持有至少 1 枚首轮签！）
    for (const pk of outgoingPicks) {
      if (pk.isSwap) {
        const origPick = league.picks.find((p) => p.id === pk.id);
        const destTeamId = resolvePickDestination(teamAsset, pk.id, teamIds);
        const destOutgoingIds = new Set(
          (outgoingPicksMap[destTeamId] ?? []).filter((op) => !op.isSwap).map((op) => op.id)
        );
        const destIncomingNonSwapFirst = (incomingPicksMap[destTeamId] ?? []).some(
          (ip) => ip.year === pk.year && ip.round === 1 && !ip.isSwap && ip.id !== pk.id
        );
        const destKeepsOwnFirst = league.picks.some(
          (p) =>
            p.year === pk.year &&
            p.round === 1 &&
            p.ownerTeamId === destTeamId &&
            p.id !== pk.id &&
            !destOutgoingIds.has(p.id)
        );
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
        } else if (!destKeepsOwnFirst && !destIncomingNonSwapFirst) {
          violations.push({
            ruleId: 'pick-swap',
            teamId: team.id,
            severity: 'blocking',
            message: `${league.teams[destTeamId]?.name ?? destTeamId} 在 ${pk.year} 年未持有任何首轮签，无法建立可执行的幽灵首轮互换权！`,
          });
        }
      }
    }

    // 交易 × 模拟双向耦合：对每支涉及球员流动的球队运行 What-If evaluateTeamPower（< 0.03ms）
    let expectedWinDelta: number | undefined;
    let preTacticsGrade: string | undefined;
    let postTacticsGrade: string | undefined;
    let usageCongestionWarning: string | undefined;

    if (outgoingPlayers.length > 0 || incomingPlayers.length > 0) {
      const outIdSetAll = new Set(outgoingPlayers.map((p) => p.id));
      const curRoster = currentTeamRoster;
      const postRoster = [
        ...curRoster.filter((p) => !outIdSetAll.has(p.id)),
        ...incomingPlayers,
      ];
      const prePower = evaluateTeamPower(team, curRoster);
      const postTeamHyp = buildHypotheticalTeamForEval(team, postRoster);
      const postPower = evaluateTeamPower(postTeamHyp, postRoster);
      expectedWinDelta = Number((postPower.expectedWins - prePower.expectedWins).toFixed(1));
      preTacticsGrade = prePower.tactics.overallGrade;
      postTacticsGrade = postPower.tactics.overallGrade;
      if (postPower.usageCongestionPenalty > prePower.usageCongestionPenalty + 0.006) {
        usageCongestionWarning = `首发球权需求飙升至 ${Math.round(postPower.usageSum * 100)}%，触发球权拥堵惩罚 (-${(postPower.usageCongestionPenalty * 100).toFixed(1)}%)`;
      }
    }

    // 计算 AI 接受度（用户球队固定 accepted）
    const isUser = team.id === league.userTeamId;
    const gmPersonality = getTeamGmPersonality(team);
    const gmPersonalityLabel = GM_PERSONALITY_META[gmPersonality].label;
    const untouchables = outgoingPlayers.filter((p) => isPlayerUntouchable(p));
    const untouchablePlayers = untouchables.map((p) => p.name);
    let aiAccepted = true;
    let aiScore = 100;
    let aiFeedback = '你的球队方案';
    let effectiveIncomingValue = incomingValue;
    let counterOfferHint: string | undefined;

    if (!isUser) {
      const inCooldown =
        mode === 'pro' &&
        Boolean(team.tradeCooldownUntil && league.currentDate < team.tradeCooldownUntil);

      if (outgoingPlayers.length === 0 && outgoingPicks.length === 0 && cashValOut === 0 && incomingPlayers.length === 0 && incomingPicks.length === 0 && cashValIn === 0) {
        aiAccepted = false;
        aiScore = 50;
        aiFeedback = '请先添加筹码';
      } else if (inCooldown) {
        aiAccepted = false;
        aiScore = 0;
        aiFeedback = `${team.name}总经理因前期低价压价已中断谈判，冷静期至 ${team.tradeCooldownUntil} 恢复沟通`;
      } else if (outgoingPlayers.length === 0 && outgoingPicks.length === 0 && cashValOut === 0) {
        const hasNegativeDump = incomingPlayers.some(
          (p) => evaluatePlayerValue(p, league.capRules.salaryCap) < 0
        );
        if (incomingValue > 0 && (!hasNegativeDump || incomingValue >= 35)) {
          aiAccepted = true;
          aiScore = 100;
          aiFeedback = hasNegativeDump ? '补偿筹码足以抵消溢价合同，对方同意接盘' : '白送资产，对方立刻同意';
        } else {
          aiAccepted = false;
          aiScore = 0;
          effectiveIncomingValue = Math.min(0, incomingValue);
          aiFeedback = '对方拒绝无偿吃下负价值溢价大合同，请附加选秀权或年轻资产作为补偿';
        }
      } else {
        const maxOutOvr = outgoingPlayers.reduce((m, p) => Math.max(m, p.ovr), 0);
        const maxInOvr = incomingPlayers.reduce((m, p) => Math.max(m, p.ovr), 0);

        if (mode === 'simple') {
          // 简易模式：客观价值为主，仅对极端「3+杂鱼拼盘强抢 90+ 超巨」启用轻度递减保护
          const totalInAssets = incomingPlayers.length + incomingPicks.length;
          let evalIn = incomingValue;
          if (totalInAssets >= 3 && maxOutOvr >= 90 && maxInOvr < 84) {
            const rawAssets = [
              ...incomingPlayers.map((p) => evaluatePlayerValue(p, league.capRules.salaryCap)),
              ...incomingPicks.map((pk) => evaluatePickValue(pk, league.seasonYear)),
            ];
            evalIn = Math.round(computeConcaveAssetSum(rawAssets, 0.9));
            effectiveIncomingValue = evalIn;
          }
          const ratio = evalIn / Math.max(1, outgoingValue);
          aiScore = Math.round(Math.max(0, Math.min(100, (ratio / 1.05) * 100)));
          aiAccepted = ratio >= 0.92;
          aiFeedback = aiAccepted
            ? '价值对等，对方总经理愿意推进'
            : `筹码略显不足（还差约 ${Math.round(outgoingValue * 0.92 - evalIn)} 价值分）`;
        } else {
          // 专业模式：防 N 换 1 凹函数递减 + 净名额税 + 巨星整合溢价 + 非卖品锁 + 伤病拒盘 + GM性格 + 反提案建议
          const outIdSet = new Set(outgoingPlayers.map((p) => p.id));
          const remainingRoster = currentTeamRoster.filter((p) => !outIdSet.has(p.id));
          const redundantNames: string[] = [];
          const injuredRejectNames: string[] = [];

          const weightedIncomingAssets: number[] = [];
          for (const p of incomingPlayers) {
            let val = evaluatePlayerValue(p, league.capRules.salaryCap);
            if (val < 0) {
              // 负资产毒药合同严禁乘以 <1 折价变轻；争冠/赢在当下球队更厌恶吃进长期毒药合同
              if (team.direction === 'contender' || gmPersonality === 'win-now') {
                val *= 1.15;
              }
              weightedIncomingAssets.push(val);
              continue;
            }
            // 同位置冗余 0.85 折（绝不误杀 97 OVR 超巨升级 84 OVR 同位置主力）
            const hasEliteSamePos = remainingRoster.some(
              (r) => r.position === p.position && r.ovr >= 84 && r.ovr >= p.ovr - 2
            );
            if (hasEliteSamePos && p.ovr >= 78) {
              redundantNames.push(`${p.name}(${p.position})`);
              val *= 0.85;
            }
            // 争冠队拒绝高价接盘长期伤停球星
            if (
              (team.direction === 'contender' || gmPersonality === 'win-now') &&
              p.injury &&
              !p.injury.playable &&
              p.injury.gamesRemaining >= 5
            ) {
              injuredRejectNames.push(`${p.name}(伤停${p.injury.gamesRemaining}场)`);
              val *= 0.85;
            }
            // GM 性格资产偏好加权
            if (gmPersonality === 'win-now') {
              if (p.ovr >= 84 && (!p.injury || p.injury.playable)) val *= 1.07;
              else if (p.age <= 22 && p.ovr < 78) val *= 0.9;
            } else if (gmPersonality === 'asset-hoarder') {
              if (p.age <= 23 && p.pot >= 83) val *= 1.1;
              else if (p.age >= 31) val *= 0.86;
            } else if (gmPersonality === 'star-hunter') {
              if (p.ovr >= 88) val *= 1.1;
              else if (p.ovr < 80) val *= 0.92;
            }
            weightedIncomingAssets.push(val);
          }

          for (const pk of incomingPicks) {
            let pkVal = evaluatePickValue(pk, league.seasonYear);
            // 若互换权目标顺位比接收方自己的首轮还差，互换权几乎无实际行权价值，严防强队白嫖 #30 互换权！
            if (pk.isSwap && pk.round === 1) {
              const ownFirsts = league.picks.filter(
                (p) => p.year === pk.year && p.round === 1 && p.ownerTeamId === team.id && p.id !== pk.id
              );
              const bestOwnSlot = ownFirsts.reduce((minS, p) => Math.min(minS, p.projectedSlot), 31);
              if (bestOwnSlot <= pk.projectedSlot) {
                pkVal *= 0.15;
              }
            }
            if (gmPersonality === 'asset-hoarder') {
              pkVal *= pk.round === 1 ? 1.12 : 1.05;
            } else if (gmPersonality === 'win-now') {
              pkVal *= pk.year >= league.seasonYear + 2 ? 0.88 : 0.95;
            } else if (gmPersonality === 'star-hunter') {
              pkVal *= 0.96;
            }
            weightedIncomingAssets.push(pkVal);
          }

          const rawOutgoingAssets = [
            ...outgoingPlayers.map((p) => evaluatePlayerValue(p, league.capRules.salaryCap)),
            ...outgoingPicks.map((pk) => evaluatePickValue(pk, league.seasonYear)),
          ];

          // 凹函数汇聚：对等 2 换 2 / 3 换 3 保持公平，但 N 换 1 垃圾拼盘触发陡峭递减 + 净名额税（每多吃 1 名球员扣 55 TV）
          const netPlayerSlotDelta = Math.max(0, incomingPlayers.length - outgoingPlayers.length);
          const slotTax = netPlayerSlotDelta * 55;
          const concaveIn = computeConcaveAssetSum(weightedIncomingAssets, 0.85) + cashValIn - slotTax;
          const concaveOut = Math.max(1, computeConcaveAssetSum(rawOutgoingAssets, 0.85) + cashValOut);
          const effectiveIncomingVal = Math.max(0, Math.round(concaveIn));
          effectiveIncomingValue = effectiveIncomingVal;
          const effRatio = effectiveIncomingVal / concaveOut;

          let modifier = 1.02;
          const reasons: string[] = [];
          if (netPlayerSlotDelta >= 2) {
            reasons.push(`多换少名额挤压税 -${slotTax} 分`);
          }
          if (redundantNames.length > 0) {
            reasons.push(`同位置已有核心，对 ${redundantNames[0]} 按 85 折估值`);
          }
          if (injuredRejectNames.length > 0) {
            reasons.push(`争冠窗口拒绝接盘长期伤号 ${injuredRejectNames[0]}`);
          }

          // 1. 建队非卖品保护锁（如年轻基石 / 94+ 门面超巨，除非换回同档基石否则极难松口）
          if (untouchables.length > 0) {
            const topUntouchable = [...untouchables].sort((a, b) => b.ovr - a.ovr)[0];
            const hasComparableCornerstone = incomingPlayers.some(
              (p) => p.ovr >= topUntouchable.ovr - 2 || (p.age <= 24 && p.pot >= 91)
            );
            if (!hasComparableCornerstone) {
              modifier += 0.42;
              reasons.unshift(`${topUntouchable.name}属建队非卖品，缺同档基石不考虑出让`);
            }
          }

          // 2. 巨星整合溢价（防止 3 换 1 轮换凑单洗劫 90+ 超巨；重建队若收到 ≥2 枚首轮签适度松动）
          if (maxOutOvr >= 90 && maxInOvr < 87) {
            const inFirstCount = incomingPicks.filter((pk) => pk.round === 1).length;
            const starTax =
              team.direction === 'rebuild' && inFirstCount >= 2 ? 0.14 : 0.26;
            modifier += starTax;
            reasons.push('出让 90+ 超级巨星需支付巨星整合溢价');
          }

          // 3. 重建队方向偏好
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
          // 4. 争冠队方向偏好
          if (team.direction === 'contender') {
            if (maxOutOvr >= 86 && maxInOvr < maxOutOvr - 4) {
              modifier += 0.12;
              reasons.push('争冠队拒绝核心战力降级');
            }
          }
          // 5. 越过第二土豪线惩罚（仅 2023–24 及以后双土豪线 CBA 生效）
          if (hasDoubleApronCba && postTradeTier === 'second-apron' && preTradeTier !== 'second-apron') {
            modifier += 0.08;
            reasons.push('触发第二土豪线惩罚');
          }
          // 6. 耐心值偏低时对方心理防线小幅抬升
          const patience = team.tradePatience ?? 100;
          if (patience < 60) {
            modifier += 0.05;
            reasons.push(`对方谈判耐心偏低(${patience}/100)`);
          }
          // 7. 交易 × 模拟引擎 What-If 战术胜场耦合（空间/护框/错位/球权拥堵直接影响 AI 门槛！）
          if (expectedWinDelta !== undefined) {
            const fitWeight =
              team.direction === 'contender' ? 0.02 : team.direction === 'playoff' ? 0.013 : 0.004;
            const tacticsMod = Math.max(-0.1, Math.min(0.14, -expectedWinDelta * fitWeight));
            modifier += tacticsMod;
            if (usageCongestionWarning) {
              reasons.push('新援与现有持球核球权拥堵');
            } else if (expectedWinDelta <= -2.2 && team.direction !== 'rebuild') {
              reasons.push(`战术错配预计削弱 ${Math.abs(expectedWinDelta).toFixed(1)} 胜`);
            }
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
            aiFeedback = `契合${team.name}（${gmPersonalityLabel}）建队规划，对方同意成交`;
          } else {
            const gap = Math.max(1, Math.round(concaveOut * requiredRatio - effectiveIncomingVal));
            aiFeedback = `对方要价更严（还差约 ${gap} 有效价值分${reasons.length > 0 ? ` · ${reasons[0]}` : ''}）`;
            if (effRatio >= requiredRatio * 0.78) {
              if (gap <= 70) {
                counterOfferHint = `非常接近成交！再补 1 枚次轮签或小额现金（约 +${gap} 价值分）即可拍板。`;
              } else if (gap <= 165) {
                counterOfferHint =
                  gmPersonality === 'asset-hoarder'
                    ? `对方偏好选秀权：再补 1 枚受保护首轮签或 22 岁以下新星（约 +${gap} 分）大概率同意。`
                    : `距离成交仅差一步：建议追加 1 枚首轮签或升级一名轮换即战力（约 +${gap} 分）。`;
              } else {
                counterOfferHint = `仍差约 ${gap} 有效分：可补强高顺位首轮签/84+ 主力，或点击「还差什么能成交？」自动配包。`;
              }
            }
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
      effectiveIncomingValue,
      counterOfferHint,
      untouchablePlayers: untouchablePlayers.length > 0 ? untouchablePlayers : undefined,
      gmPersonalityLabel,
      expectedWinDelta,
      preTacticsGrade,
      postTacticsGrade,
      usageCongestionWarning,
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

  // 预计算本笔交易中所有流动球员的新东家，保证「双核同时被打包交易至同一新东家」时完整保留 Dynamic Duo！
  const plannedTeamByPid = new Map<string, string>();
  for (const teamAsset of activeTeams) {
    for (const pid of teamAsset.playersOut) {
      plannedTeamByPid.set(pid, resolvePlayerDestination(teamAsset, pid, teamIds));
    }
  }

  for (const teamAsset of activeTeams) {
    tradedCountByTeam[teamAsset.teamId] =
      (tradedCountByTeam[teamAsset.teamId] ?? 0) + teamAsset.playersOut.length;

    for (const pid of teamAsset.playersOut) {
      const player = nextPlayers[pid];
      if (!player) continue;
      const destTeamId = plannedTeamByPid.get(pid) ?? resolvePlayerDestination(teamAsset, pid, teamIds);
      const nextSalary = getEffectiveIncomingSalary(player, league.capRules.salaryCap, mode);
      const kickerDelta = Math.max(0, nextSalary - player.contract.currentSalary);
      const maxCapAllowed = league.capRules.salaryCap * MAX_SALARY_CAP_RATIO;
      const nextAnnual = player.contract.annualSalaries.map((sal) =>
        kickerDelta > 0 ? Math.max(sal, Math.min(maxCapAllowed, sal + kickerDelta)) : sal
      );
      if (nextAnnual.length > 0) nextAnnual[0] = nextSalary;
      const partnerDestTeamId = player.dynamicDuoWith
        ? (plannedTeamByPid.get(player.dynamicDuoWith) ?? nextPlayers[player.dynamicDuoWith]?.teamId)
        : undefined;
      const keepDuoWithPartner = Boolean(player.dynamicDuoWith && partnerDestTeamId === destTeamId);
      // 仅当双核被拆散至不同球队时解除原队双核羁绊（双向清空，防止跨队 Ghost Duo）
      if (player.dynamicDuoWith && nextPlayers[player.dynamicDuoWith] && !keepDuoWithPartner) {
        const partner = nextPlayers[player.dynamicDuoWith];
        nextPlayers[partner.id] = {
          ...partner,
          dynamicDuoWith: undefined,
          dynamicDuoName: undefined,
        };
      }
      nextPlayers[pid] = {
        ...player,
        teamId: destTeamId,
        onTradeBlock: false,
        inGLeague: false,
        // 季中交易新援磨合期：前 10 场体系熟练度由 86% 线性回升至 100%
        integrationGamesLeft: 10,
        dynamicDuoWith: keepDuoWithPartner ? player.dynamicDuoWith : undefined,
        dynamicDuoName: keepDuoWithPartner ? player.dynamicDuoName : undefined,
        contract: {
          ...player.contract,
          currentSalary: nextSalary,
          annualSalaries: nextAnnual,
          // 仅在专业模式实际结算交易保证金后才消耗，杜绝简易模式白洗保证金！
          tradeKickerPct: mode === 'pro' ? 0 : player.contract.tradeKickerPct,
          // 记录交易加盟日期以落实 NBA CBA 60 天聚合锁定期
          acquiredViaTradeDate: league.currentDate,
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
        // 关键修复：仅原属队（originalTeamId === 送出方）可设定/调整保护条款，严禁第三方二道贩子私自剥离原保护！
        const hasExistingSwap = Boolean(p.isSwap && p.swapWithTeamId && p.swapWithTeamId !== destTeamId);
        const nextProtection =
          p.originalTeamId === teamAsset.teamId ? (pick.protection ?? p.protection) : p.protection;
        return {
          ...p,
          ownerTeamId: destTeamId,
          protection: nextProtection,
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
    let triggeredFirstApronHardCapByTpe = false;

    if (mode === 'pro' && summary) {
      if (summary.cashOut > 0) {
        nextCash = Math.max(0, nextCash - summary.cashOut);
      }
      // 消耗已使用的未过期 TPE（按时代工资帽缩放最小保留门槛），2023+ 双土豪线 CBA 下实际消耗 TPE 触发第一土豪线硬帽
      const capScale = Math.max(0.02, league.capRules.salaryCap / MODERN_CAP_BASELINE);
      const minTpeKeep = Math.max(25_000, Math.round(500_000 * capScale));
      const minTpeCreate = Math.max(50_000, Math.round(1_000_000 * capScale));
      if (summary.tpeUsed > 0 && nextTpes.length > 0) {
        const actualTpeConsumed =
          summary.incomingMatchingSalary > 0
            ? Math.min(summary.tpeUsed, summary.incomingMatchingSalary)
            : summary.tpeUsed;
        const idx = nextTpes.findIndex(
          (t) => t.expiresYear >= league.seasonYear && t.amount >= actualTpeConsumed
        );
        if (idx >= 0 && actualTpeConsumed > 0) {
          if (league.seasonYear >= 2024) {
            triggeredFirstApronHardCapByTpe = true;
          }
          const rem = nextTpes[idx].amount - actualTpeConsumed;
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

    // 交易跨帽后同步更新中产/双年/空间特例，彻底杜绝「先降薪至帽下再叠加白嫖全额中产+双年」或「帽下升帽上永久失去中产」！
    const postPayrollForExc =
      rosterAfter.reduce((s, p) => s + p.contract.currentSalary, 0) +
      (team.capHoldsTotal ?? 0) +
      (team.deadCapTotal ?? 0);
    const postTierForExc = getCapTier(postPayrollForExc, league.capRules);
    const hasDoubleApronForExc = league.seasonYear >= 2024;
    const prevExc = team.exceptions;
    const spentAnyOverCapMle =
      (prevExc.fullMleRemaining > 0 && prevExc.fullMleRemaining < league.capRules.fullMle) ||
      (prevExc.taxpayerMleRemaining > 0 && prevExc.taxpayerMleRemaining < league.capRules.taxpayerMle);
    const spentRoomMle =
      prevExc.roomMleRemaining > 0 && prevExc.roomMleRemaining < league.capRules.roomMle;
    const syncedExceptions = { ...prevExc, tpes: nextTpes };
    if (postTierForExc === 'under-cap') {
      syncedExceptions.fullMleRemaining = 0;
      syncedExceptions.taxpayerMleRemaining = 0;
      syncedExceptions.baeAvailable = false;
      if (!spentAnyOverCapMle && syncedExceptions.roomMleRemaining === 0) {
        syncedExceptions.roomMleRemaining = league.capRules.roomMle;
      }
    } else if (hasDoubleApronForExc && postTierForExc === 'second-apron') {
      syncedExceptions.fullMleRemaining = 0;
      syncedExceptions.taxpayerMleRemaining = 0;
      syncedExceptions.roomMleRemaining = 0;
      syncedExceptions.baeAvailable = false;
    } else if (hasDoubleApronForExc && postTierForExc === 'first-apron') {
      syncedExceptions.fullMleRemaining = 0;
      syncedExceptions.roomMleRemaining = 0;
      syncedExceptions.baeAvailable = false;
      if (!spentRoomMle && !spentAnyOverCapMle && syncedExceptions.taxpayerMleRemaining === 0) {
        syncedExceptions.taxpayerMleRemaining = league.capRules.taxpayerMle;
      }
    } else {
      syncedExceptions.roomMleRemaining = 0;
      if (!spentRoomMle && !spentAnyOverCapMle && syncedExceptions.fullMleRemaining === 0) {
        syncedExceptions.fullMleRemaining = league.capRules.fullMle;
      }
      if (!spentRoomMle && prevExc.roomMleRemaining > 0) {
        syncedExceptions.baeAvailable = true;
      }
    }

    nextTeams[tid] = {
      ...team,
      hardCappedAtFirstApron: team.hardCappedAtFirstApron || triggeredFirstApronHardCapByTpe,
      chemistry: moved > 0 ? Math.max(25, team.chemistry - drop) : team.chemistry,
      tradePatience: tid !== league.userTeamId ? Math.min(100, (team.tradePatience ?? 100) + 15) : team.tradePatience,
      cashAvailable: nextCash,
      exceptions: syncedExceptions,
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

  // 交易成交后立即基于最新 30 队「战绩 + TeamPower 预期胜率」重算未锁定选秀权 projectedSlot，彻底封堵「先抽星再按旧顺位偷首轮」跨交易套利！
  const playersByTeamAfter: Record<string, Player[]> = {};
  for (const p of Object.values(nextPlayers)) {
    (playersByTeamAfter[p.teamId] ??= []).push(p);
  }
  const teamCompositeRankList = Object.values(nextTeams)
    .map((tm) => {
      const roster = playersByTeamAfter[tm.id] ?? [];
      const power = evaluateTeamPower(tm, roster);
      const gp = tm.wins + tm.losses;
      const actualPct = gp > 0 ? tm.wins / gp : power.expectedWinPct;
      const seasonProgress = Math.min(1, gp / 82);
      // 赛季初更看重 TeamPower，赛季末更多锁定实际战绩（防抽星后仍维持虚高顺位）
      const blendedWinPct =
        actualPct * (seasonProgress * 0.6) + power.expectedWinPct * (1 - seasonProgress * 0.6);
      return { teamId: tm.id, score: blendedWinPct };
    })
    .sort((a, b) => a.score - b.score || a.teamId.localeCompare(b.teamId));

  const projectedRankByTeam = new Map<string, number>();
  teamCompositeRankList.forEach((entry, idx) => {
    projectedRankByTeam.set(entry.teamId, idx + 1); // 1 = 联盟最差（状元热门）, 30 = 联盟最强
  });

  const lockedDraftYear =
    nextDraftRoom && !nextDraftRoom.completed ? nextDraftRoom.seasonYear : -1;
  nextPicks = nextPicks.map((pk) => {
    if (pk.year < league.seasonYear || pk.year === lockedDraftYear) return pk;
    const rank = projectedRankByTeam.get(pk.originalTeamId);
    if (!rank) return pk;
    // 远期选秀权向联盟中游（15 顺位）温和均值回归，近期高度锚定当前实力排名
    const yearsOut = Math.max(0, pk.year - league.seasonYear);
    const meanRevert = Math.min(0.45, yearsOut * 0.12);
    const blendedRank = Math.max(
      1,
      Math.min(30, Math.round(rank * (1 - meanRevert) + 15.5 * meanRevert))
    );
    const newSlot = pk.round === 1 ? blendedRank : 30 + blendedRank;
    return pk.projectedSlot === newSlot ? pk : { ...pk, projectedSlot: newSlot };
  });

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

export interface MakeItWorkOption {
  id: string;
  strategy: 'picks' | 'youth' | 'win-now';
  strategyLabel: string;
  userPlayers: Player[];
  userPicks: DraftPick[];
  cashOut: number;
  outgoingValue: number;
  incomingValue: number;
  proposal: TradeProposal;
  summary: string;
}

/**
 * BBGM 风格反向求购求解器（"还差什么能成交？" / Make-It-Work）：
 * 当用户圈定对方球队心仪的球员/选秀权后，自动从己方阵容与选秀权池中反推最多 3 套不同建队流派的
 * 100% 合法且对方 AI 立刻同意的报价方案（选秀权流 / 潜力新星流 / 即战力互换流）。
 */
export function findMakeItWorkPackages(
  partnerTeamId: string,
  targetPlayerIds: string[],
  targetPicks: DraftPick[],
  league: LeagueState,
  mode: GameMode,
  userTeamId = league.userTeamId
): MakeItWorkOption[] {
  const partner = league.teams[partnerTeamId];
  const userTeam = league.teams[userTeamId];
  if (!partner || !userTeam || partnerTeamId === userTeamId) return [];

  const targetPlayers = targetPlayerIds
    .map((id) => league.players[id])
    .filter((p): p is Player => Boolean(p && p.teamId === partnerTeamId));
  const validTargetPicks = targetPicks.filter((pk) =>
    league.picks.some((r) => r.id === pk.id && r.ownerTeamId === partnerTeamId)
  );
  if (targetPlayers.length === 0 && validTargetPicks.length === 0) return [];

  const eraCap = league.capRules.salaryCap;
  const targetSal = targetPlayers.reduce((s, p) => s + p.contract.currentSalary, 0);
  const targetVal =
    targetPlayers.reduce((s, p) => s + evaluatePlayerValue(p, eraCap), 0) +
    validTargetPicks.reduce((s, pk) => s + evaluatePickValue(pk, league.seasonYear), 0);

  const userRoster = Object.values(league.players).filter(
    (p) =>
      p.teamId === userTeamId &&
      !p.contract.signedRecently &&
      !p.contract.isOneYearBirdConsent &&
      (!p.contract.noTradeClause ||
        (partner.direction === 'contender' && (userTeam.direction !== 'contender' || p.morale < 92)))
  );
  const userPicks = league.picks
    .filter((pk) => pk.ownerTeamId === userTeamId && pk.year >= league.seasonYear)
    .sort((a, b) => evaluatePickValue(b, league.seasonYear) - evaluatePickValue(a, league.seasonYear));

  // 按不同流派排序己方筹码池
  const bySalProximity = [...userRoster].sort(
    (a, b) =>
      Math.abs(a.contract.currentSalary - targetSal) -
      Math.abs(b.contract.currentSalary - targetSal)
  );
  const byYouth = [...userRoster].sort(
    (a, b) =>
      (b.age <= 24 ? 120 : 0) + b.pot * 2 + b.ovr - ((a.age <= 24 ? 120 : 0) + a.pot * 2 + a.ovr)
  );
  const byOvrDesc = [...userRoster].sort((a, b) => b.ovr - a.ovr);
  const byValDesc = [...userRoster].sort(
    (a, b) => evaluatePlayerValue(b, eraCap) - evaluatePlayerValue(a, eraCap)
  );

  // 收集满足 Stepien 规则的安全选秀权前缀组合（0 / 1 / 2 / 3 枚）
  const pickBundles: DraftPick[][] = [[]];
  for (let i = 0; i < Math.min(5, userPicks.length); i++) {
    pickBundles.push([userPicks[i]]);
  }
  for (let i = 0; i < Math.min(4, userPicks.length); i++) {
    for (let j = i + 1; j < Math.min(6, userPicks.length); j++) {
      // 尽量避免同两年连续首轮硬碰 Stepien
      if (
        userPicks[i].round === 1 &&
        userPicks[j].round === 1 &&
        Math.abs(userPicks[i].year - userPicks[j].year) <= 1
      ) {
        continue;
      }
      pickBundles.push([userPicks[i], userPicks[j]]);
    }
  }
  if (userPicks.length >= 3) {
    const safe3: DraftPick[] = [];
    for (const pk of userPicks) {
      if (safe3.length >= 3) break;
      const clashesFirst =
        pk.round === 1 &&
        safe3.some((s) => s.round === 1 && Math.abs(s.year - pk.year) <= 1);
      if (!clashesFirst) safe3.push(pk);
    }
    if (safe3.length === 3) pickBundles.push(safe3);
  }

  const bestByStrategy: Partial<Record<'picks' | 'youth' | 'win-now', MakeItWorkOption>> = {};
  const globalSeen = new Set<string>();

  const testCandidate = (
    strategy: 'picks' | 'youth' | 'win-now',
    strategyLabel: string,
    players: Player[],
    picks: DraftPick[]
  ) => {
    const sig = `${players
      .map((p) => p.id)
      .sort()
      .join(',')}|${picks
      .map((pk) => pk.id)
      .sort()
      .join(',')}`;
    if (globalSeen.has(sig)) return;

    const proposal: TradeProposal = {
      teams: [
        {
          teamId: userTeamId,
          playersOut: players.map((p) => p.id),
          picksOut: picks,
          cashOut: 0,
          tpeUsed: 0,
          playerDestinations: {},
          pickDestinations: {},
        },
        {
          teamId: partnerTeamId,
          playersOut: targetPlayers.map((p) => p.id),
          picksOut: validTargetPicks,
          cashOut: 0,
          tpeUsed: 0,
          playerDestinations: {},
          pickDestinations: {},
        },
      ],
    };

    const check = validateTrade(proposal, league, mode);
    if (!check.valid || !check.allAiAccepted) return;

    const userSummary = check.teamSummaries.find((s) => s.teamId === userTeamId);
    if (!userSummary) return;

    const currentBest = bestByStrategy[strategy];
    // 同一流派内优先挑选让用户付出总价值最低（最划算）的合法成交包
    if (!currentBest || userSummary.outgoingValue < currentBest.outgoingValue) {
      globalSeen.add(sig);
      const playerNames = players.map((p) => p.name).join(' + ');
      const pickNames = picks
        .map((pk) => `${pk.year}${pk.round === 1 ? '首轮' : '次轮'}`)
        .join(' + ');
      const parts = [playerNames, pickNames].filter(Boolean);
      bestByStrategy[strategy] = {
        id: `miw-${strategy}-${sig}`,
        strategy,
        strategyLabel,
        userPlayers: players,
        userPicks: picks,
        cashOut: 0,
        outgoingValue: userSummary.outgoingValue,
        incomingValue: userSummary.incomingValue,
        proposal,
        summary: parts.join(' + '),
      };
    }
  };

  // 流派 1：选秀权流（低价值/匹配薪资的球员 + 选秀权补齐价值）
  const salMatchers: Player[][] = [];
  if (targetSal <= eraCap * 0.08) salMatchers.push([]);
  for (const p of bySalProximity.slice(0, 5)) {
    salMatchers.push([p]);
  }
  for (let i = 0; i < Math.min(4, bySalProximity.length); i++) {
    for (let j = i + 1; j < Math.min(6, bySalProximity.length); j++) {
      const pairSal =
        bySalProximity[i].contract.currentSalary + bySalProximity[j].contract.currentSalary;
      if (pairSal >= targetSal * 0.65 && pairSal <= Math.max(targetSal * 1.45, eraCap * 0.35)) {
        salMatchers.push([bySalProximity[i], bySalProximity[j]]);
      }
    }
  }
  for (const ps of salMatchers.slice(0, 12)) {
    for (const pks of pickBundles) {
      if (ps.length === 0 && pks.length === 0) continue;
      if (pks.length > 0) {
        testCandidate('picks', '选秀权主导流', ps, pks);
      }
    }
  }

  // 流派 2：潜力新星流（24岁以下高潜核心 + 配平薪资/少量选秀权）
  const youthCore = byYouth.slice(0, 4);
  for (const yp of youthCore) {
    for (const pks of pickBundles.slice(0, 8)) {
      testCandidate('youth', '年轻新星流', [yp], pks);
    }
    for (const filler of bySalProximity.slice(0, 4)) {
      if (filler.id === yp.id) continue;
      for (const pks of pickBundles.slice(0, 5)) {
        testCandidate('youth', '年轻新星流', [yp, filler], pks);
      }
    }
  }

  // 流派 3：即战力互换流（高 OVR 核心单换或双星互换，尽量少贴选秀权）
  const starPool = [...byOvrDesc.slice(0, 5), ...byValDesc.slice(0, 3)];
  const uniqueStars = starPool.filter((p, idx, arr) => arr.findIndex((x) => x.id === p.id) === idx);
  for (const star of uniqueStars) {
    for (const pks of pickBundles.slice(0, 6)) {
      testCandidate('win-now', '即战力互换流', [star], pks);
    }
    if (targetVal >= 380 || targetPlayers.length >= 2) {
      for (const second of bySalProximity.slice(0, 4)) {
        if (second.id === star.id) continue;
        for (const pks of pickBundles.slice(0, 4)) {
          testCandidate('win-now', '即战力互换流', [star, second], pks);
        }
      }
    }
  }

  const ordered: MakeItWorkOption[] = [];
  const seenSummaries = new Set<string>();
  for (const key of ['picks', 'youth', 'win-now'] as const) {
    const opt = bestByStrategy[key];
    if (opt && !seenSummaries.has(opt.summary)) {
      seenSummaries.add(opt.summary);
      ordered.push(opt);
    }
  }
  return ordered;
}

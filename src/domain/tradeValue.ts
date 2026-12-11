import type {
  CapTier,
  DraftPick,
  GmPersonality,
  LeagueCapRules,
  LeagueState,
  PickProtection,
  Player,
  Team,
} from './types';

const MODERN_CAP_BASELINE = 164_961_000;

export const GM_PERSONALITY_META: Record<
  GmPersonality,
  { label: string; desc: string }
> = {
  'win-now': {
    label: '梭哈争冠型',
    desc: '高度看重即战力球星与老将拼图，愿意高价溢价换取当下战力，轻视远期首轮签',
  },
  'asset-hoarder': {
    label: '囤签重建型',
    desc: '痴迷首轮签与 23 岁以下高潜力新星，对老将和大合同极其警惕',
  },
  'star-hunter': {
    label: '追星豪门型',
    desc: '执着于整合顶级巨星，拒绝用当家超巨换取零碎轮换，愿为 88+ 全明星加价',
  },
  balanced: {
    label: '稳健均衡型',
    desc: '严格评估薪资性价比、阵容位置平衡与长期可持续竞争力',
  },
};

/**
 * 确定性分配球队 AI 总经理性格原型（优先读取 team.gmPersonality，否则结合方向与队史特征稳定推导）
 */
export function getTeamGmPersonality(team: Team): GmPersonality {
  if (team.gmPersonality) return team.gmPersonality;
  if (team.direction === 'rebuild') return 'asset-hoarder';
  let hash = 0;
  for (let i = 0; i < team.id.length; i++) {
    hash = (hash * 31 + team.id.charCodeAt(i)) | 0;
  }
  const mod = Math.abs(hash) % 3;
  if (team.direction === 'contender') {
    return mod === 0 ? 'win-now' : mod === 1 ? 'star-hunter' : 'win-now';
  }
  return mod === 0 ? 'star-hunter' : mod === 1 ? 'balanced' : 'asset-hoarder';
}

/**
 * 判断球员是否属于球队「建队非卖品（Untouchable）」：
 * - 25 岁及以下且 OVR ≥ 88 或 POT ≥ 91 的年轻基石（如文班亚马、弗拉格、班凯罗、爱德华兹）
 * - 或 OVR ≥ 94 的现役联盟门面超巨
 * - 若球员被手动摆上交易货架（onTradeBlock），自动解除非卖品锁
 */
export function isPlayerUntouchable(player: Player): boolean {
  if (player.onTradeBlock) return false;
  if (player.ovr >= 94) return true;
  if (player.age <= 25 && (player.ovr >= 88 || player.pot >= 91)) return true;
  return false;
}

/**
 * 球员当前伤病实时折价系数（0.65 - 1.0，彻底封堵「赛季报销球星按满血卖给 AI」漏洞！）
 */
export function getInjuryValuationMultiplier(player: Player): number {
  const inj = player.injury;
  if (!inj) return 1.0;
  if (!inj.playable) {
    if (inj.gamesRemaining >= 40) return 0.65;
    if (inj.gamesRemaining >= 15) return 0.78;
    if (inj.gamesRemaining >= 5) return 0.89;
    return 0.95;
  }
  return Math.max(0.92, 1 - Math.min(0.08, inj.ovrPenalty * 0.015));
}

/**
 * 赛场实战表现走势（Stock Mod：0.88–1.12，gp >= 12 生效）：
 * 将模拟引擎产出的真实 TS% / PPG 反哺回交易估值，实现「趁高抛售 / 低谷抄底」动态市场！
 */
export function getPlayerStockTrend(player: Player): {
  mult: number;
  status: 'hot' | 'cold' | 'neutral';
  label: string;
} {
  if (player.stats.gp < 12) {
    return { mult: 1.0, status: 'neutral', label: '样本积累中' };
  }
  const ts = computeTrueShootingPct(player.stats);
  const expectedTs = 52 + (player.ovr - 75) * 0.45;
  const tsDelta = (ts - expectedTs) * 0.011;
  const expectedPpg = Math.max(4, (player.ovr - 66) * 0.85);
  const ppgDelta = Math.max(-0.04, Math.min(0.05, (player.stats.ppg - expectedPpg) * 0.0045));
  const mult = Number(Math.max(0.88, Math.min(1.12, 1 + tsDelta + ppgDelta)).toFixed(3));
  if (mult >= 1.045) {
    return { mult, status: 'hot', label: `身价飙升 +${Math.round((mult - 1) * 100)}%` };
  }
  if (mult <= 0.955) {
    return { mult, status: 'cold', label: `状态低迷 ${Math.round((mult - 1) * 100)}%` };
  }
  return { mult, status: 'neutral', label: '身价平稳' };
}

/**
 * 球员客观交易价值评估（0 - 1000）
 * 严格遵循单一口径：不接收 mode 参数，简易模式与专业模式共享完全一致的客观估值算法。
 * 可选传入当前年代工资帽 salaryCap，自动按年代货币比例缩放合同性价比（1984 / 2027 / 2035 均精准客观）。
 */
export function evaluatePlayerValue(player: Player, salaryCap = MODERN_CAP_BASELINE): number {
  // 1. 非线性即战力分：确保超巨 > 多名中产轮换之和
  const normalizedOvr = Math.max(0, (player.ovr - 58) / 41); // 58 -> 0, 99 -> 1
  const onCourtScore = Math.pow(normalizedOvr, 2.45) * 680;

  // 2. 潜力与年龄折现
  const upside = Math.max(0, player.pot - player.ovr);
  const ageFactor =
    player.age <= 22
      ? 1.35
      : player.age <= 25
        ? 1.15
        : player.age <= 29
          ? 1.0
          : player.age <= 32
            ? 0.82
            : player.age <= 35
              ? 0.62
              : 0.45;
  const upsideScore = upside * (player.age <= 24 ? 11.5 : player.age <= 27 ? 6.5 : 1.5);

  // 3. 合同性价比溢价/折价（校准超巨合理顶薪曲线至 OVR 93-95 ≈ $50M-$58M，避免真超巨拿顶薪被误倒扣！）
  const capScale = Math.max(0.01, salaryCap / MODERN_CAP_BASELINE);
  const fairSalaryM = Math.max(2.5, Math.pow(Math.max(0, (player.ovr - 64) / 31), 2.05) * 58);
  const normalizedActualSalaryM = (player.contract.currentSalary / capScale) / 1_000_000;
  const annualSurplusM = fairSalaryM - normalizedActualSalaryM;
  const yearsWeight = Math.min(4, Math.max(1, player.contract.yearsRemaining));
  let contractAdjustment = Math.max(
    -240,
    Math.min(115, annualSurplusM * 3.4 * (0.7 + yearsWeight * 0.12))
  );
  // 到期合同精细化：到期大烂合同具有清空间价值（折减负溢价），到期高薪球星带有短期租赁风险
  if (player.contract.yearsRemaining <= 1) {
    if (contractAdjustment < -20) {
      contractAdjustment = Math.round(contractAdjustment * 0.58);
    } else if (player.ovr >= 84 && player.age >= 26) {
      contractAdjustment -= 12;
    }
  }

  // 4. NBA 2K27 五阶徽章加成（按阶位降序递减叠加，并随高龄下滑同步衰减，避免 35+ 退化老将凭历史徽章掩盖顶薪毒药合同！）
  const badgeWeights = player.traits
    .map((t) => {
      if (t.tier === 'legend') return 28;
      if (t.tier === 'hof') return 20;
      if (t.tier === 'gold') return 13;
      if (t.tier === 'silver') return 7;
      return 3;
    })
    .sort((a, b) => b - a);
  const badgeAgeScale = Math.min(1.0, ageFactor + 0.12);
  const traitBonus = Math.min(
    145,
    badgeWeights.reduce((acc, w, idx) => acc + w * Math.pow(0.86, idx), 0) * badgeAgeScale
  );

  // 5. 伤病实时折价 + 赛场实战走势（Stock Mod ±12%）：杜绝满血甩卖伤号并打通「场上爆发 → 身价上涨」闭环！
  const injuryMult = getInjuryValuationMultiplier(player);
  const stockMult = getPlayerStockTrend(player).mult;

  const raw =
    (onCourtScore * ageFactor + upsideScore + contractAdjustment + traitBonus) *
    injuryMult *
    stockMult;
  // 允许深度溢价垃圾合同呈现真实负交易价值（下限 -220），彻底封堵「白送 5000万毒药合同给空间队还能获 100 分同意」的漏洞！
  return Math.round(Math.max(-220, Math.min(1000, raw)));
}

const PROTECTION_CUTOFF: Record<PickProtection, number> = {
  unprotected: 0,
  'top-3': 3,
  'top-5': 5,
  'top-10': 10,
  lottery: 14,
};

/**
 * 动态估算首轮选秀权落入保护区的触发概率（基于预测顺位与保护线的平滑 Logistic 分布）
 */
export function estimatePickProtectionProbability(
  projectedSlot: number,
  protection: PickProtection
): number {
  const cutoff = PROTECTION_CUTOFF[protection];
  if (cutoff <= 0) return 0;
  const clampedSlot = Math.max(1, Math.min(30, projectedSlot));
  // 顺位远在保护区外（如第 26 顺位 vs 前 3 保护）概率趋近 0；顺位深在保护区内（如第 3 顺位 vs 乐透保护）概率趋近 0.96
  const z = (cutoff + 0.5 - clampedSlot) / 2.8;
  const p = 1 / (1 + Math.exp(-z));
  return Number(Math.max(0.01, Math.min(0.98, p)).toFixed(3));
}

/**
 * 选秀权客观价值评估（15 - 520）：
 * 采用「动态概率期望模型」：EV = (1 - p) × 当年直接兑现值 + p × 顺延次年/转次轮期望值，
 * 精准区分「强队 28 顺位前 3 保护（几乎无折价）」与「鱼腩 3 顺位乐透保护（大概率触发顺延）」！
 */
export function evaluatePickValue(pick: DraftPick, currentYear = 2027): number {
  const slot = Math.max(1, Math.min(60, pick.projectedSlot));
  const yearsOut = Math.max(0, pick.year - currentYear);
  const yearDiscount = Math.pow(0.95, yearsOut);
  const swapFactor = pick.isSwap || Boolean(pick.swapWithTeamId) ? 0.55 : 1;

  if (pick.round === 2) {
    const base2 = 68 - (slot - 31) * 1.4;
    return Math.round(Math.max(15, base2 * yearDiscount * swapFactor));
  }

  // 首轮基础曲线：第1顺位 ~525，第5顺位 ~409，第14顺位 ~243，第30顺位 ~105
  const baseFirst = (s: number) => 490 * Math.pow(0.935, Math.max(1, Math.min(30, s)) - 1) + 35;
  const currentBase = baseFirst(slot);

  let expectedBase = currentBase;
  if (pick.protection !== 'unprotected') {
    const pTriggered = estimatePickProtectionProbability(slot, pick.protection);
    // 触发保护后：按 draftRoom 顺延机制转为次年更宽/无保护首轮（带时间贴现与小幅回归均值）或保底双次轮
    const cutoff = PROTECTION_CUTOFF[pick.protection];
    const deferredSlot = Math.min(28, Math.max(cutoff + 2, Math.round(slot * 0.72 + 15 * 0.28)));
    const deferredVal =
      pick.protection === 'lottery'
        ? Math.min(baseFirst(deferredSlot) * 0.84, 150) // 乐透保护若连年未兑现常转次轮，期望偏保守
        : baseFirst(deferredSlot) * 0.88;
    expectedBase = (1 - pTriggered) * currentBase + pTriggered * deferredVal;
  }

  return Math.round(Math.max(15, expectedBase * yearDiscount * swapFactor));
}

export function getTeamPayroll(teamId: string, league: LeagueState): number {
  let total = 0;
  for (const player of Object.values(league.players)) {
    if (player.teamId === teamId) {
      total += player.contract.currentSalary;
    }
  }
  const team = league.teams[teamId];
  return total + (team?.capHoldsTotal ?? 0) + (team?.deadCapTotal ?? 0);
}

/**
 * 真实命中率 TS% = PTS / (2 * (FGA + 0.44 * FTA))
 * 当具备真实累计数据时严格按 NBA 标准公式计算；若尚无累计出手，基于场均统计回退估算。
 */
export function computeTrueShootingPct(stats: Player['stats']): number {
  if (stats.totalFga !== undefined && stats.totalFga > 0 && stats.totalPts !== undefined) {
    const fta = stats.totalFta ?? 0;
    const denom = 2 * (stats.totalFga + 0.44 * fta);
    if (denom > 0) {
      return Number(Math.min(100, (stats.totalPts / denom) * 100).toFixed(1));
    }
  }
  if (stats.gp <= 0 || stats.ppg <= 0) return 0;
  const estFga = Math.max(1, (stats.ppg * 0.78) / Math.max(0.32, stats.fgPct / 100));
  const estFta = stats.ppg * 0.24;
  return Number(Math.min(82, (stats.ppg / (2 * (estFga + 0.44 * estFta))) * 100).toFixed(1));
}

export function getCapTier(totalSalary: number, capRules: LeagueCapRules): CapTier {
  if (totalSalary >= capRules.secondApron) return 'second-apron';
  if (totalSalary >= capRules.firstApron) return 'first-apron';
  if (totalSalary >= capRules.luxuryTax) return 'luxury-tax';
  if (totalSalary >= capRules.salaryCap) return 'over-cap';
  return 'under-cap';
}

export function getCapTierLabel(tier: CapTier): { label: string; glossaryId: string } {
  switch (tier) {
    case 'second-apron':
      return { label: '超第二土豪线', glossaryId: 'second-apron' };
    case 'first-apron':
      return { label: '超第一土豪线', glossaryId: 'first-apron' };
    case 'luxury-tax':
      return { label: '奢侈税区间', glossaryId: 'luxury-tax' };
    case 'over-cap':
      return { label: '帽上空间', glossaryId: 'salary-cap' };
    case 'under-cap':
      return { label: '帽下有空间', glossaryId: 'cap-space' };
  }
}

export function formatMoney(amount: number): string {
  const sign = amount < 0 ? '-' : '';
  const abs = Math.abs(amount);
  if (abs >= 1_000_000) {
    return `${sign}$${(abs / 1_000_000).toFixed(2)}M`;
  }
  if (abs >= 1_000) {
    return `${sign}$${Math.round(abs / 1_000)}K`;
  }
  return `${sign}$${Math.round(abs)}`;
}

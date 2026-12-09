import type { CapTier, DraftPick, LeagueCapRules, LeagueState, PickProtection, Player } from './types';

const MODERN_CAP_BASELINE = 164_961_000;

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

  // 3. 合同性价比溢价/折价（按当年工资帽归一化回现代基准，确保 1984 历史模式与 2035+ 长期王朝合同溢价不失真）
  const capScale = Math.max(0.01, salaryCap / MODERN_CAP_BASELINE);
  const fairSalaryM = Math.max(2.5, Math.pow(Math.max(0, (player.ovr - 66) / 33), 2.1) * 58);
  const normalizedActualSalaryM = (player.contract.currentSalary / capScale) / 1_000_000;
  const annualSurplusM = fairSalaryM - normalizedActualSalaryM;
  const yearsWeight = Math.min(4, Math.max(1, player.contract.yearsRemaining));
  const contractAdjustment = Math.max(-130, Math.min(110, annualSurplusM * 3.2 * (0.7 + yearsWeight * 0.12)));

  // 4. 特质与健康/核心加成（完整覆盖 Legend / HOF / Gold / Silver / Bronze 五级 2K27 徽章）
  const traitBonus = player.traits.reduce((acc, t) => {
    if (t.tier === 'legend') return acc + 34;
    if (t.tier === 'hof') return acc + 26;
    if (t.tier === 'gold') return acc + 18;
    if (t.tier === 'silver') return acc + 10;
    return acc + 5;
  }, 0);

  const raw = onCourtScore * ageFactor + upsideScore + contractAdjustment + traitBonus;
  return Math.round(Math.max(15, Math.min(1000, raw)));
}

const PROTECTION_MULTIPLIER: Record<PickProtection, number> = {
  unprotected: 1.0,
  'top-3': 0.92,
  'top-5': 0.86,
  'top-10': 0.75,
  lottery: 0.66,
};

/**
 * 选秀权客观价值评估（15 - 520）
 */
export function evaluatePickValue(pick: DraftPick, currentYear = 2027): number {
  const slot = Math.max(1, Math.min(60, pick.projectedSlot));
  let base: number;
  if (pick.round === 1) {
    // 第1顺位 ~480，第5顺位 ~320，第14顺位 ~175，第30顺位 ~95
    base = 490 * Math.pow(0.935, slot - 1) + 35;
  } else {
    // 次轮签 25 - 68
    base = 68 - (slot - 31) * 1.4;
  }

  const yearsOut = Math.max(0, pick.year - currentYear);
  const yearDiscount = Math.pow(0.95, yearsOut);
  const protectionFactor = pick.round === 1 ? PROTECTION_MULTIPLIER[pick.protection] : 1;
  const swapFactor = pick.isSwap || Boolean(pick.swapWithTeamId) ? 0.55 : 1;

  return Math.round(Math.max(15, base * yearDiscount * protectionFactor * swapFactor));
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
  // 兼容旧存档无累计字段时的真实 NBA TS% 近似（反推 FGA/FTA 而非错误线性加权）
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

import type {
  DefenseFocus,
  DefenseScheme,
  OffenseFocus,
  OffenseScheme,
  Player,
  Position,
  Team,
} from '@/domain/types';

export const POSITION_ORDER: Position[] = ['PG', 'SG', 'SF', 'PF', 'C'];

const POS_INDEX: Record<Position, number> = {
  PG: 0,
  SG: 1,
  SF: 2,
  PF: 3,
  C: 4,
};

export interface SlotFitReport {
  slot: Position;
  player: Player | null;
  fitScore: number; // 62 - 100
  fitLabel: '完美契合' | '副位置适配' | '全能组织' | '五小中锋' | '全能摇摆' | '轻微错位' | '严重错位' | '空缺';
  injuryWarning?: string;
}

export interface LineupTacticsReport {
  starters: SlotFitReport[];
  systemProficiencyAvg: number; // 0-99
  spacingScore: number;         // 0-100 空间拉开指数
  rimDefenseScore: number;      // 0-100 护框尺寸指数
  playmakingScore: number;      // 0-100 组织梳理指数
  coachOffenseMatch: boolean;
  coachDefenseMatch: boolean;
  overallGrade: 'S' | 'A+' | 'A' | 'B+' | 'B' | 'C' | 'D';
  /** 直接馈入模拟引擎的真实攻防修正 */
  offenseEffMod: number;        // 如 +0.032 / -0.025
  defenseEffMod: number;        // 如 +0.028 / -0.020
  spacingRimBonus: number;      // 空间拉开对突破终结的增益或拥堵惩罚
  avgStarterFatigue: number;
  /** 首发五人隐式球权需求总和（>1.15 触发球权拥堵惩罚） */
  usageSum?: number;
  /** 球权拥堵效率折损（0 ~ 0.06） */
  usageCongestionPenalty?: number;
  /** 季中交易新援磨合期效率折损（0 ~ 0.03） */
  integrationPenalty?: number;
  insights: { type: 'bonus' | 'warning'; text: string }[];
}

export interface TeamPowerReport {
  tactics: LineupTacticsReport;
  weightedOvr: number;
  powerRating: number;
  netRating: number;
  expectedWinPct: number;
  expectedWins: number;
  usageSum: number;
  usageCongestionPenalty: number;
  integrationPenalty: number;
  needTags: string[];
}

/**
 * 计算单名球员的隐式球权需求（0.11–0.37）：
 * 持球组织与高频突破推高球权需求，无球接投射程降低球权占用，防止首发堆砌 3 名球霸无副作用！
 */
export function calcUsageNeed(player: Player): number {
  const pm = player.ratings.playmaking;
  const drive = player.tendencies?.drivePct ?? 35;
  const offballShoot = player.ratings.shooting;
  const raw =
    0.16 +
    ((pm - 70) / 100) * 0.24 +
    ((drive - 32) / 100) * 0.14 -
    Math.max(0, offballShoot - 80) * 0.0018;
  const starBoost = player.ovr >= 88 ? (player.ovr - 87) * 0.009 : 0;
  return Number(Math.max(0.11, Math.min(0.37, raw + starBoost)).toFixed(3));
}

export interface MatchupCounterEffect {
  threeMod: number;
  rimMod: number;
  midMod: number;
  tovMod: number;
  orbMod: number;
  /** 进攻方体能消耗倍率（如七秒快打推转换仅消耗进攻方） */
  offStaminaDrainMod: number;
  /** 防守方体能消耗倍率（如全场紧逼 / 夹击持球人仅消耗防守方） */
  defStaminaDrainMod: number;
  /** 兼容展示字段：取攻防双方体能消耗倍率最大值 */
  staminaDrainMod: number;
  summary: string;
}

/**
 * 判断球员是否符合出任某首发位置的 NBA 位置资格：
 * 1. 本职位置 / 副位置 / 相邻 1 格客串：始终允许；
 * 2. 跨 2 格及以上：仅极少数真正全能型球员解锁（如控锋/组织中锋打 PG 需 playmaking >= 86 或 floor_general；死亡五小 SF 打 C 需篮板+防守均 >= 80；全能摇摆人需 OVR>=86 且组织/防守俱佳）；
 * 3. 纯传统中锋绝不允许正常出任 PG，纯矮个控卫绝不允许正常出任 C！
 */
export function canPlayerPlaySlot(player: Player, slot: Position): boolean {
  if (player.position === slot || player.secondaryPosition === slot) return true;
  const dist = Math.abs(POS_INDEX[player.position] - POS_INDEX[slot]);
  if (dist === 1) return true;
  if (slot === 'PG') {
    const hasFloorGeneral = player.traits.some((t) => t.id === 'floor_general');
    return player.ratings.playmaking >= 86 || (hasFloorGeneral && player.ratings.playmaking >= 80);
  }
  if (slot === 'C') {
    return (
      player.position === 'SF' &&
      player.ratings.rebounding >= 80 &&
      player.ratings.defense >= 80
    );
  }
  if (dist === 2) {
    return (
      player.ovr >= 86 &&
      player.ratings.playmaking >= 80 &&
      player.ratings.defense >= 78
    );
  }
  return false;
}

export function getPositionFit(
  player: Player,
  slot: Position
): { score: number; label: SlotFitReport['fitLabel'] } {
  if (player.position === slot) return { score: 100, label: '完美契合' };
  if (player.secondaryPosition === slot) return { score: 96, label: '副位置适配' };
  const dist = Math.abs(POS_INDEX[player.position] - POS_INDEX[slot]);
  if (dist === 1) return { score: 89, label: '轻微错位' };
  if (canPlayerPlaySlot(player, slot)) {
    if (slot === 'PG') return { score: 90, label: '全能组织' };
    if (slot === 'C') return { score: 88, label: '五小中锋' };
    return { score: 86, label: '全能摇摆' };
  }
  return { score: 62, label: '严重错位' };
}

/**
 * 为指定位置筛选合格候选球员（按位置契合度优先，再按 OVR 排序）；
 * 仅当因严重伤病导致该位置连 1 名健康合格人选都没有时，才降级放开全队紧急客串！
 */
export function getSlotEligiblePlayers(
  roster: Player[],
  slot: Position,
  currentAssignedId?: string | null
): { players: Player[]; isEmergencyFallback: boolean } {
  const nbaActive = roster.filter((p) => !p.inGLeague);
  const workingRoster = nbaActive.length >= 5 ? nbaActive : roster;
  const eligible = workingRoster.filter((p) => canPlayerPlaySlot(p, slot));
  const healthyEligible = eligible.filter((p) => !p.injury || p.injury.playable);
  const isEmergencyFallback = healthyEligible.length === 0;
  const baseList = isEmergencyFallback ? [...workingRoster] : [...eligible];

  // 若当前已在该槽位的球员因旧存档/特殊状态不在列表内，保留其显示避免下拉空白
  if (currentAssignedId && !baseList.some((p) => p.id === currentAssignedId)) {
    const cur = roster.find((p) => p.id === currentAssignedId);
    if (cur) baseList.push(cur);
  }

  baseList.sort((a, b) => {
    const fitDiff = getPositionFit(b, slot).score - getPositionFit(a, slot).score;
    if (Math.abs(fitDiff) >= 6) return fitDiff;
    return b.ovr - a.ovr;
  });

  return { players: baseList, isEmergencyFallback };
}

/**
 * 2K27 逻辑：综合评估主教练理念 × 攻防体系 × 首发站位适配 × 场上空间 × 护框尺寸 × 伤病与疲劳
 */
export function evaluateLineupTactics(
  team: Team,
  roster: Player[],
  skipInsights = false
): LineupTacticsReport {
  const byId = new Map<string, Player>();
  for (let i = 0; i < roster.length; i++) {
    byId.set(roster[i].id, roster[i]);
  }
  let healthyPool: Player[] | null = null;
  let fullSortedPool: Player[] | null = null;
  const getHealthyPool = () => {
    if (!healthyPool) {
      const nbaHealthy = roster.filter((p) => !p.inGLeague && (!p.injury || p.injury.playable));
      healthyPool = (
        nbaHealthy.length >= 5 ? nbaHealthy : roster.filter((p) => !p.injury || p.injury.playable)
      ).sort((a, b) => b.ovr - a.ovr);
    }
    return healthyPool;
  };
  const getFullSortedPool = () => {
    if (!fullSortedPool) {
      fullSortedPool = [...roster].sort((a, b) => Number(Boolean(a.inGLeague)) - Number(Boolean(b.inGLeague)) || b.ovr - a.ovr);
    }
    return fullSortedPool;
  };

  // 先预锁定全部健康且未下放 G-League 的既定首发，防止前面某单一位置伤停时顺序抢走后面健康的既定首发（多米诺错位！）
  const usedIds = new Set<string>();
  const reservedHealthyBySlot: Partial<Record<Position, Player>> = {};
  for (const slot of POSITION_ORDER) {
    const assignedId = team.tactics.startingLineup?.[slot];
    const p = assignedId ? byId.get(assignedId) ?? null : null;
    if (p && !p.inGLeague && !usedIds.has(p.id) && (!p.injury || p.injury.playable)) {
      reservedHealthyBySlot[slot] = p;
      usedIds.add(p.id);
    }
  }

  const starters: SlotFitReport[] = POSITION_ORDER.map((slot) => {
    const assignedId = team.tactics.startingLineup?.[slot];
    const rawAssigned = assignedId ? byId.get(assignedId) ?? null : null;
    let player: Player | null = reservedHealthyBySlot[slot] ?? null;
    let injuryWarning: string | undefined;

    if (!player && rawAssigned && rawAssigned.injury && !rawAssigned.injury.playable) {
      if (!skipInsights) {
        injuryWarning = `${rawAssigned.name} 因「${rawAssigned.injury.type}」伤停（余 ${rawAssigned.injury.gamesRemaining} 场），已自动由替补顶上`;
      }
    }

    if (!player) {
      const hp = getHealthyPool();
      player =
        hp.find(
          (p) => !usedIds.has(p.id) && (p.position === slot || p.secondaryPosition === slot)
        ) ??
        hp.find((p) => !usedIds.has(p.id) && canPlayerPlaySlot(p, slot)) ??
        hp.find((p) => !usedIds.has(p.id)) ??
        getFullSortedPool().find((p) => !usedIds.has(p.id)) ??
        null;
    }

    if (player) {
      usedIds.add(player.id);
      if (!skipInsights && player.injury && player.injury.playable) {
        injuryWarning = `${player.name} 带伤出战（${player.injury.type}，能力 -${player.injury.ovrPenalty}）`;
      }
      const fit = getPositionFit(player, slot);
      return { slot, player, fitScore: fit.score, fitLabel: fit.label, injuryWarning };
    }

    return { slot, player: null, fitScore: 0, fitLabel: '空缺', injuryWarning };
  });

  const activeStarters = starters.map((s) => s.player).filter((p): p is Player => Boolean(p));
  const count = Math.max(1, activeStarters.length);

  // 1. 体系熟练度均值
  const scheme = team.tactics.offenseScheme;
  const systemProficiencyAvg = Math.round(
    activeStarters.reduce((sum, p) => sum + (p.systemProficiency?.[scheme] ?? 78), 0) / count
  );

  // 2. 空间拉开指数（统计首发具备外线威胁的球员数量与徽章）
  let shooters = 0;
  let spacingRaw = 0;
  for (const p of activeStarters) {
    const hasShootBadge = p.traits.some((t) =>
      ['limitless_range', 'deadeye', 'set_shot', 'three_and_d'].includes(t.id)
    );
    if (p.ratings.shooting >= 81 || hasShootBadge) shooters += 1;
    spacingRaw +=
      p.ratings.shooting * 0.9 +
      (p.traits.some((t) => t.id === 'limitless_range') ? 14 : hasShootBadge ? 6 : 0);
  }
  const spacingScore = Math.max(30, Math.min(99, Math.round(spacingRaw / count)));

  // 3. 护框与篮板尺寸指数
  const rimAnchor = activeStarters.reduce((best, p) => {
    const score =
      p.ratings.defense * 0.55 +
      p.ratings.rebounding * 0.45 +
      (p.traits.some((t) => t.id === 'rim_protector') ? 14 : 0) +
      (p.position === 'C' ? 8 : p.position === 'PF' ? 4 : -6);
    return Math.max(best, score);
  }, 55);
  const rimDefenseScore = Math.max(35, Math.min(99, Math.round(rimAnchor)));

  // 4. 组织梳理指数
  const topPlaymaker = activeStarters.reduce(
    (best, p) =>
      Math.max(
        best,
        p.ratings.playmaking + (p.traits.some((t) => t.id === 'floor_general') ? 8 : 0)
      ),
    60
  );
  const playmakingScore = Math.max(40, Math.min(99, Math.round(topPlaymaker)));

  // 5. 站位错位惩罚
  const avgFit = starters.reduce((s, x) => s + x.fitScore, 0) / 5;
  const outOfPosPenalty = avgFit < 94 ? ((94 - avgFit) / 100) * 0.16 : 0;

  // 6. 教练 × 战术契合
  const coachOffenseMatch = team.coach.preferredOffense === team.tactics.offenseScheme;
  const coachDefenseMatch = team.coach.preferredDefense === team.tactics.defenseScheme;

  let offenseEffMod = ((systemProficiencyAvg - 80) / 100) * 0.11 - outOfPosPenalty;
  let defenseEffMod = ((rimDefenseScore - 80) / 100) * 0.06 - outOfPosPenalty * 0.7;
  let spacingRimBonus = 0;

  if (coachOffenseMatch) offenseEffMod += team.coach.synergyBonus;
  if (coachDefenseMatch) defenseEffMod += team.coach.synergyBonus * 0.9;

  const insights: { type: 'bonus' | 'warning'; text: string }[] = [];

  if (!skipInsights) {
    if (coachOffenseMatch) {
      insights.push({
        type: 'bonus',
        text: `主帅 ${team.coach.name} 精通当前进攻体系，全队战术执行效率 +${(team.coach.synergyBonus * 100).toFixed(1)}%`,
      });
    } else {
      insights.push({
        type: 'warning',
        text: `当前进攻体系与主帅 ${team.coach.name} 擅长的「${OFFENSE_SCHEME_LABELS[team.coach.preferredOffense]}」存在偏差，未激活教练加成`,
      });
    }
  }

  if (scheme === 'pace-and-space') {
    if (shooters >= 4) {
      spacingRimBonus = 0.032;
      if (!skipInsights) {
        insights.push({
          type: 'bonus',
          text: `首发拥有 ${shooters} 名顶级空间点，五外拉满突破走廊（篮下终结与三分效率双加成）`,
        });
      }
    } else if (shooters <= 2) {
      spacingRimBonus = -0.035;
      if (!skipInsights) {
        insights.push({
          type: 'warning',
          text: `首发仅 ${shooters} 名可靠射手，强打「空间魔球」引发禁区空间拥堵（终结效率 -3.5%）`,
        });
      }
    }
  } else if (scheme === 'post-centric') {
    const hasPostAnchor = activeStarters.some(
      (p) => p.position === 'C' || p.position === 'PF' || p.traits.some((t) => t.id === 'post_powerhouse')
    );
    if (hasPostAnchor && rimDefenseScore >= 84) {
      spacingRimBonus = 0.028;
      if (!skipInsights) {
        insights.push({
          type: 'bonus',
          text: '内线低位支柱成型，内外结合体系大幅强化禁区杀伤与前场篮板',
        });
      }
    }
  } else if (scheme === 'pick-and-roll' && playmakingScore >= 88) {
    spacingRimBonus = 0.025;
    if (!skipInsights) {
      insights.push({
        type: 'bonus',
        text: '顶级持球大核坐镇，挡拆发起阅读与空接顺下效率显著放大',
      });
    }
  }

  if (team.tactics.defenseScheme === 'switch-everything') {
    const lockdownCount = activeStarters.filter(
      (p) => p.ratings.defense >= 82 || p.traits.some((t) => t.id === 'lockdown')
    ).length;
    if (lockdownCount >= 3) {
      defenseEffMod += 0.02;
      if (!skipInsights) {
        insights.push({
          type: 'bonus',
          text: `首发具备 ${lockdownCount} 名强硬换防侧翼，「无限换防」压制对手挡拆威力拉满`,
        });
      }
    } else {
      defenseEffMod -= 0.018;
      if (!skipInsights) {
        insights.push({
          type: 'warning',
          text: '首发单防短板偏多，启用「无限换防」易被对手点名错位单打',
        });
      }
    }
  }

  if (!skipInsights) {
    const severeMismatch = starters.filter((s) => s.fitLabel === '严重错位');
    if (severeMismatch.length > 0) {
      insights.push({
        type: 'warning',
        text: `${severeMismatch.map((s) => `${s.player?.name}(打${s.slot})`).join('、')} 出现严重位置错位，攻防效率大幅折损`,
      });
    }
  }

  const avgStarterFatigue = Math.round(
    activeStarters.reduce((s, p) => s + p.fatigue, 0) / count
  );
  if (!skipInsights && avgStarterFatigue >= 55) {
    insights.push({
      type: 'warning',
      text: `首发平均累积疲劳高达 ${avgStarterFatigue}%，建议降低节奏或调高替补轮换分钟以防伤病爆发`,
    });
  }

  // 7. 球权拥堵检测（Usage Congestion：防止首发无脑堆砌 3 个高球权单打核！）
  const usageSum = Number(
    activeStarters.reduce((s, p) => s + calcUsageNeed(p), 0).toFixed(3)
  );
  const usageCongestionPenalty =
    usageSum > 1.15 ? Number(Math.min(0.055, (usageSum - 1.15) * 0.14).toFixed(4)) : 0;
  if (usageCongestionPenalty > 0) {
    offenseEffMod -= usageCongestionPenalty;
    if (!skipInsights) {
      insights.push({
        type: 'warning',
        text: `首发球权需求总和达 ${(usageSum * 100).toFixed(0)}%（超 115% 临界线），持球核心球权拥堵致进攻效率 -${(usageCongestionPenalty * 100).toFixed(1)}%`,
      });
    }
  }

  // 8. 季中交易新援磨合期曲线（前 10 场体系熟练度由 86% 线性爬坡回 100%）
  const integratingStarters = activeStarters.filter((p) => (p.integrationGamesLeft ?? 0) > 0);
  const integrationPenalty =
    integratingStarters.length > 0
      ? Number(
          Math.min(
            0.03,
            (integratingStarters.reduce((s, p) => s + (p.integrationGamesLeft ?? 0) / 10, 0) /
              count) *
              0.026
          ).toFixed(4)
        )
      : 0;
  if (integrationPenalty > 0) {
    offenseEffMod -= integrationPenalty;
    defenseEffMod -= integrationPenalty * 0.6;
    if (!skipInsights) {
      insights.push({
        type: 'warning',
        text: `${integratingStarters.map((p) => `${p.name}(余${p.integrationGamesLeft}场)`).join('、')} 处于交易磨合期，战术默契正逐步爬坡`,
      });
    }
  }

  // 计算体系总评等级
  const composite =
    systemProficiencyAvg * 0.36 +
    avgFit * 0.24 +
    spacingScore * 0.16 +
    rimDefenseScore * 0.14 +
    (coachOffenseMatch ? 6 : 0) +
    (coachDefenseMatch ? 4 : 0) -
    usageCongestionPenalty * 180;

  const overallGrade: LineupTacticsReport['overallGrade'] =
    composite >= 94
      ? 'S'
      : composite >= 90
        ? 'A+'
        : composite >= 86
          ? 'A'
          : composite >= 82
            ? 'B+'
            : composite >= 77
              ? 'B'
              : composite >= 71
                ? 'C'
                : 'D';

  return {
    starters,
    systemProficiencyAvg,
    spacingScore,
    rimDefenseScore,
    playmakingScore,
    coachOffenseMatch,
    coachDefenseMatch,
    overallGrade,
    offenseEffMod,
    defenseEffMod,
    spacingRimBonus,
    avgStarterFatigue,
    usageSum,
    usageCongestionPenalty,
    integrationPenalty,
    insights,
  };
}

/**
 * 交易系统 × 比赛模拟引擎共享单一事实来源（Single Source of Truth · < 0.03ms）：
 * 统一服务于 simulateFastLeagueGame、validateTrade (What-If ΔWins) 与动态选秀顺位重排！
 */
export function evaluateTeamPower(team: Team, roster: Player[]): TeamPowerReport {
  const tactics = evaluateLineupTactics(team, roster, true);
  const starterIdSet = new Set<string>();
  for (let i = 0; i < tactics.starters.length; i++) {
    const sp = tactics.starters[i].player;
    if (sp) starterIdSet.add(sp.id);
  }
  const getEffPlanMin = (p: Player): number => {
    const raw = team.tactics.rotationMinutes[p.id];
    if (raw !== undefined && raw > 0) return raw;
    return starterIdSet.has(p.id) ? 34 : 0;
  };
  const activeHealthy = roster.filter((p) => !p.inGLeague && (!p.injury || p.injury.playable));
  const healthy =
    activeHealthy.length >= 5
      ? activeHealthy
      : roster.filter((p) => !p.injury || p.injury.playable);
  const pool = (healthy.length >= 5 ? healthy : roster)
    .slice()
    .sort((a, b) => getEffPlanMin(b) - getEffPlanMin(a) || b.ovr - a.ovr)
    .slice(0, 9);

  const fallbackMins = [35, 34, 32, 30, 29, 24, 20, 18, 18];
  let weightedSum = 0;
  let totalMin = 0;
  pool.forEach((p, idx) => {
    const planMin = getEffPlanMin(p);
    const min = planMin > 0 ? Math.min(44, planMin) : fallbackMins[idx] ?? 12;
    const effOvr = p.ovr - (p.injury?.ovrPenalty ?? 0);
    weightedSum += effOvr * min;
    totalMin += min;
  });
  const weightedOvr = totalMin > 0 ? weightedSum / totalMin : 72;

  const tacticsDelta =
    tactics.offenseEffMod + tactics.defenseEffMod + tactics.spacingRimBonus;
  // 与 simulateFullGame 保持同一攻防权重尺度，彻底告别快模拟绕过 tacticsFit 只认裸 OVR 的割裂！
  const powerRating = Number(
    (weightedOvr + (team.chemistry - 75) * 0.08 + tacticsDelta * 82).toFixed(2)
  );
  // 真实 NBA 战绩校准：均值 ~82.0 → 41胜，争冠强队 ~88 → 57胜，超级银河战舰 ~95 → 71胜（上限 74 胜不提前饱和）
  const netRating = Number(((powerRating - 82.0) * 1.05).toFixed(1));
  const expectedWinPct = Number(
    Math.max(0.12, Math.min(0.905, 1 / (1 + Math.exp(-netRating / 7.5)))).toFixed(3)
  );
  const expectedWins = Number((expectedWinPct * 82).toFixed(1));

  const needTags: string[] = [];
  if (tactics.spacingScore < 76) needTags.push('缺外线空间射手');
  if (tactics.rimDefenseScore < 80) needTags.push('缺内线护框支柱');
  if (tactics.playmakingScore < 80) needTags.push('缺核心组织控卫');
  if ((tactics.usageCongestionPenalty ?? 0) > 0) needTags.push('球权拥堵');

  return {
    tactics,
    weightedOvr: Number(weightedOvr.toFixed(2)),
    powerRating,
    netRating,
    expectedWinPct,
    expectedWins,
    usageSum: tactics.usageSum ?? 0.9,
    usageCongestionPenalty: tactics.usageCongestionPenalty ?? 0,
    integrationPenalty: tactics.integrationPenalty ?? 0,
    needTags,
  };
}

interface MatchupMatrixCell {
  threeMod?: number;
  rimMod?: number;
  midMod?: number;
  tovMod?: number;
  orbMod?: number;
  offDrainAdd?: number;
  defDrainAdd?: number;
  summary: string;
}

/**
 * 完整 6 进攻体系 × 5 防守体系（30 组对抗）精细克制矩阵：
 * 每组对抗均具备独特的攻防空间/效率/失误/前场板博弈与独立的攻防体能消耗归属（零友军误伤）。
 */
const MATCHUP_COUNTER_MATRIX: Record<OffenseScheme, Record<DefenseScheme, MatchupMatrixCell>> = {
  'pace-and-space': {
    'drop-coverage': {
      threeMod: 0.04,
      rimMod: -0.012,
      summary: '空间魔球精准克制沉退护框，外线获得大量空位三分良机！',
    },
    'pack-paint': {
      threeMod: 0.042,
      rimMod: -0.02,
      midMod: 0.01,
      summary: '五外空间撕裂收缩禁区，外线雨点般三分惩罚沉缩防线！',
    },
    'switch-everything': {
      threeMod: -0.022,
      rimMod: 0.014,
      tovMod: 0.008,
      defDrainAdd: 0.06,
      summary: '无限换防有效掐断无球三分空间，但外线错位仍有突破窗口。',
    },
    'blitz-pnr': {
      threeMod: 0.028,
      tovMod: 0.026,
      defDrainAdd: 0.14,
      summary: '夹击持球人推高失误，但五外射手群在弱侧底角频频惩罚轮转！',
    },
    'zone-2-3': {
      threeMod: 0.032,
      rimMod: -0.018,
      orbMod: 0.012,
      summary: '空间魔球四十五度与底角多点开花，持续拉扯 2-3 联防外围。',
    },
  },
  motion: {
    'drop-coverage': {
      midMod: 0.025,
      threeMod: 0.018,
      rimMod: -0.008,
      offDrainAdd: 0.04,
      summary: '动态传切借掩护中距离与借位三分多点开花，令沉退中锋疲于奔命。',
    },
    'pack-paint': {
      threeMod: 0.032,
      midMod: 0.022,
      rimMod: -0.015,
      offDrainAdd: 0.04,
      summary: '动态传切不断撕扯收缩防线，创造大量空切与接球投篮机会。',
    },
    'switch-everything': {
      tovMod: 0.016,
      threeMod: -0.015,
      midMod: -0.012,
      offDrainAdd: 0.05,
      defDrainAdd: 0.06,
      summary: '无限换防化解无球交叉掩护，传切线路遭到贴身切断。',
    },
    'blitz-pnr': {
      threeMod: 0.024,
      rimMod: 0.018,
      tovMod: 0.022,
      offDrainAdd: 0.04,
      defDrainAdd: 0.14,
      summary: '动态传球迅速化解夹击，空切顺下与弱侧接球三分双线开花。',
    },
    'zone-2-3': {
      midMod: 0.028,
      threeMod: 0.016,
      tovMod: -0.008,
      offDrainAdd: 0.04,
      summary: '高低位策应与底线溜底精准拆解 2-3 联防肋部空当。',
    },
  },
  'pick-and-roll': {
    'drop-coverage': {
      midMod: 0.03,
      threeMod: 0.016,
      rimMod: -0.012,
      summary: '挡拆持球手借掩护惩罚沉退护框，急停中投与持球三分火力全开！',
    },
    'pack-paint': {
      threeMod: 0.028,
      midMod: 0.026,
      rimMod: -0.014,
      summary: '收缩禁区封锁顺下吃饼路线，但挡拆持球手与外弹射手获得大量空位中远投！',
    },
    'switch-everything': {
      threeMod: -0.025,
      rimMod: -0.025,
      tovMod: 0.015,
      defDrainAdd: 0.06,
      summary: '无限换防拆解挡拆配合，迫使持球人陷入高难度单打。',
    },
    'blitz-pnr': {
      tovMod: 0.032,
      threeMod: 0.026,
      rimMod: -0.01,
      defDrainAdd: 0.15,
      summary: '夹击挡拆持球人大幅推高失误，但四打三短顺下外弹三分隐患放大。',
    },
    'zone-2-3': {
      threeMod: 0.014,
      midMod: 0.018,
      rimMod: -0.014,
      tovMod: 0.006,
      summary: '2-3 联防压缩挡拆突破通道，但罚球线短顺下策应仍具威胁。',
    },
  },
  'post-centric': {
    'drop-coverage': {
      rimMod: -0.022,
      midMod: 0.014,
      orbMod: 0.018,
      summary: '沉退护框大中锋严防禁区背身，内线强攻效率受限但二次篮板拼抢激烈。',
    },
    'pack-paint': {
      rimMod: -0.034,
      tovMod: 0.018,
      threeMod: 0.022,
      summary: '收缩禁区层层包夹低位单打，迫使内线核心分球寻找外线支援。',
    },
    'switch-everything': {
      rimMod: 0.045,
      orbMod: 0.032,
      defDrainAdd: 0.05,
      summary: '内外结合专打无限换防错位！内线强吃小个子并狂摘前场篮板。',
    },
    'blitz-pnr': {
      rimMod: 0.025,
      orbMod: 0.02,
      tovMod: 0.018,
      defDrainAdd: 0.13,
      summary: '过度外扩夹击令禁区兵力空虚，低位背身强吃与冲抢前场板占优。',
    },
    'zone-2-3': {
      rimMod: -0.018,
      midMod: 0.026,
      orbMod: 0.024,
      summary: '2-3 联防限制低位硬凿，但罚球线高位策应与前场篮板持续施压。',
    },
  },
  'seven-seconds': {
    'drop-coverage': {
      rimMod: 0.028,
      threeMod: 0.022,
      offDrainAdd: 0.12,
      summary: '七秒快打拖垮沉退大中锋回防速度，早攻追身三分与转换冲击频频得手！',
    },
    'pack-paint': {
      threeMod: 0.026,
      rimMod: -0.016,
      offDrainAdd: 0.11,
      summary: '收缩禁区拖慢篮下终结，但快攻追身三分仍有充足出手空间。',
    },
    'switch-everything': {
      rimMod: 0.012,
      tovMod: 0.014,
      offDrainAdd: 0.13,
      defDrainAdd: 0.08,
      summary: '高速转换与无限换防上演窒息体能拉锯，双方转换与贴防消耗陡增。',
    },
    'blitz-pnr': {
      rimMod: 0.024,
      threeMod: 0.02,
      tovMod: 0.026,
      offDrainAdd: 0.12,
      defDrainAdd: 0.16,
      summary: '高速推进直面夹击施压，失误与快攻反击齐飞，攻防体能双线燃烧！',
    },
    'zone-2-3': {
      rimMod: 0.035,
      orbMod: 0.015,
      offDrainAdd: 0.18,
      summary: '七秒快打推起疯狂转换，在 2-3 联防落位前屡屡打穿禁区。',
    },
  },
  balanced: {
    'drop-coverage': {
      midMod: 0.012,
      rimMod: -0.008,
      summary: '均衡进攻稳健应对沉退护框，以中距离与有序传导耐心寻找机会。',
    },
    'pack-paint': {
      threeMod: 0.018,
      rimMod: -0.018,
      summary: '均衡体系面对收缩禁区主动调增外线出手，以投射拉开篮下空间。',
    },
    'switch-everything': {
      rimMod: -0.01,
      midMod: 0.01,
      tovMod: 0.008,
      defDrainAdd: 0.05,
      summary: '无限换防增加均衡体系单打比重，双方阵地战进入细节博弈。',
    },
    'blitz-pnr': {
      tovMod: 0.024,
      threeMod: 0.022,
      defDrainAdd: 0.14,
      summary: '夹击持球人制造失误压力，均衡体系依托多点传导惩戒弱侧空位。',
    },
    'zone-2-3': {
      midMod: 0.016,
      threeMod: 0.014,
      rimMod: -0.012,
      summary: '均衡体系通过弧顶与底角轮转试探 2-3 联防，中远投效率小幅占优。',
    },
  },
};

/**
 * NBA 2K27 攻防体系与专注策略克制矩阵（完整 6×5 = 30 组对抗）
 */
export function evaluateMatchupCounter(offTeam: Team, defTeam: Team): MatchupCounterEffect {
  const off = offTeam.tactics.offenseScheme;
  const def = defTeam.tactics.defenseScheme;
  const offFocus: OffenseFocus = offTeam.tactics.offenseFocus ?? 'balanced';
  const defFocus: DefenseFocus = defTeam.tactics.defenseFocus ?? 'balanced';

  const cell = MATCHUP_COUNTER_MATRIX[off]?.[def];
  let threeMod = cell?.threeMod ?? 0;
  let rimMod = cell?.rimMod ?? 0;
  let midMod = cell?.midMod ?? 0;
  let tovMod = cell?.tovMod ?? 0;
  let orbMod = cell?.orbMod ?? 0;
  let offStaminaDrainMod = 1.0 + (cell?.offDrainAdd ?? 0);
  let defStaminaDrainMod = 1.0 + (cell?.defDrainAdd ?? 0);
  const summary = cell?.summary ?? '双方攻防体系势均力敌，胜负取决于球星临场徽章发挥。';

  // 进攻/防守专注微调
  if (offFocus === 'shoot-threes') {
    threeMod += 0.015;
    rimMod -= 0.015;
  } else if (offFocus === 'attack-paint') {
    rimMod += 0.02;
    threeMod -= 0.015;
  }

  if (defFocus === 'run-off-three') {
    threeMod -= 0.03;
    rimMod += 0.022;
  } else if (defFocus === 'protect-paint') {
    rimMod -= 0.03;
    threeMod += 0.02;
  } else if (defFocus === 'full-court-press') {
    tovMod += 0.024;
    defStaminaDrainMod += 0.22; // 全场紧逼高强度施压仅消耗防守方体能
  }

  const offDrain = Number(offStaminaDrainMod.toFixed(3));
  const defDrain = Number(defStaminaDrainMod.toFixed(3));
  const staminaDrainMod = Math.max(offDrain, defDrain);

  return {
    threeMod,
    rimMod,
    midMod,
    tovMod,
    orbMod,
    offStaminaDrainMod: offDrain,
    defStaminaDrainMod: defDrain,
    staminaDrainMod,
    summary,
  };
}

export const OFFENSE_SCHEME_LABELS: Record<OffenseScheme, string> = {
  'pace-and-space': '空间魔球（Pace & Space）',
  motion: '动态传切（Motion）',
  'pick-and-roll': '挡拆核心（Pick & Roll）',
  'seven-seconds': '七秒快打（Seven Seconds）',
  'post-centric': '内外结合（Post-Centric）',
  balanced: '均衡体系（Balanced）',
};

export const DEFENSE_SCHEME_LABELS: Record<DefenseScheme, string> = {
  'switch-everything': '无限换防（Switch Everything）',
  'drop-coverage': '沉退护框（Drop Coverage）',
  'blitz-pnr': '夹击持球人（Blitz PnR）',
  'zone-2-3': '2-3 区域联防（Zone 2-3）',
  'pack-paint': '收缩禁区（Pack the Paint）',
};

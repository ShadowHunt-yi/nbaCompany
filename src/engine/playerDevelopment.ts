import type { CoachGrade, Player, PlayerRatings, TrainingFocus } from '@/domain';
import { createBadge, resolveCanonicalBadgeId, TRAIT_CATALOG } from '@/data/cbaConstants';

export interface TrainingFocusMeta {
  id: TrainingFocus;
  label: string;
  shortLabel: string;
  targetStat: keyof PlayerRatings | null;
  targetBadgeId: string | null;
  desc: string;
}

export const TRAINING_FOCUS_CATALOG: Record<TrainingFocus, TrainingFocusMeta> = {
  balanced: {
    id: 'balanced',
    label: '全能均衡发展',
    shortLabel: '均衡',
    targetStat: null,
    targetBadgeId: null,
    desc: '六维按年龄与潜力曲线均衡提升，稳步夯实综合战力。',
  },
  shooting: {
    id: 'shooting',
    label: '外线投射特训',
    shortLabel: '练投射',
    targetStat: 'shooting',
    targetBadgeId: 'set_shot',
    desc: '重点打磨三分与中投稳定性，投射达 84+ 有概率觉醒「定点射手」徽章。',
  },
  finishing: {
    id: 'finishing',
    label: '禁区终结打磨',
    shortLabel: '练终结',
    targetStat: 'finishing',
    targetBadgeId: 'slasher',
    desc: '强化对抗上篮、抛投及篮下终结，终结达 85+ 有概率觉醒「突破终结者」徽章。',
  },
  playmaking: {
    id: 'playmaking',
    label: '持球组织进阶',
    shortLabel: '练组织',
    targetStat: 'playmaking',
    targetBadgeId: 'pnr_maestro',
    desc: '提升挡拆视野与控球护球能力，组织达 84+ 有概率觉醒「挡拆大师」徽章。',
  },
  defense: {
    id: 'defense',
    label: '外线/护框防守特训',
    shortLabel: '练防守',
    targetStat: 'defense',
    targetBadgeId: 'lockdown',
    desc: '打磨横移单防与协防护框意识，防守达 85+ 有概率觉醒「外线大闸 / 护框巨塔」。',
  },
  rebounding: {
    id: 'rebounding',
    label: '篮板卡位强化',
    shortLabel: '练篮板',
    targetStat: 'rebounding',
    targetBadgeId: 'glass_cleaner',
    desc: '增强冲抢前场板与卡位嗅觉，篮板达 85+ 有概率觉醒「篮板痴汉」徽章。',
  },
  athleticism: {
    id: 'athleticism',
    label: '核心力量与爆发特训',
    shortLabel: '练爆发',
    targetStat: 'athleticism',
    targetBadgeId: 'posterizer',
    desc: '提升起跳爆发、速度与体能上限，打造顶级身体天赋怪兽。',
  },
};

export const TRAINING_FOCUS_LIST: TrainingFocus[] = [
  'balanced',
  'shooting',
  'finishing',
  'playmaking',
  'defense',
  'rebounding',
  'athleticism',
];

const DEV_GRADE_MULT: Record<CoachGrade, number> = {
  'A+': 1.35,
  A: 1.25,
  'A-': 1.15,
  'B+': 1.05,
  B: 0.98,
  'B-': 0.9,
  'C+': 0.82,
};

export interface PlayerOffseasonDevelopmentResult {
  nextRatings: PlayerRatings;
  nextOvr: number;
  unlockedBadgeName?: string;
  nextTraits: Player['traits'];
  summaryNote?: string;
}

/**
 * 计算单名球员休赛期真实定向养成结果：
 * 结合年龄曲线、潜力空间 (POT - OVR)、主帅培养评级、实际出场时间（或 G 联盟 30 分钟保底）与玩家指派的专项训练方向！
 */
export function computeDirectedOffseasonDevelopment(
  player: Player,
  nextAge: number,
  coachDevGrade: CoachGrade,
  baseOvrDelta: number,
  rand: () => number
): PlayerOffseasonDevelopmentResult {
  const focus = player.trainingFocus ?? 'balanced';
  const focusMeta = TRAINING_FOCUS_CATALOG[focus];
  const devMult = DEV_GRADE_MULT[coachDevGrade] ?? 1.0;

  // 上场时间与 G 联盟经验系数：坐穿板凳且未下放 G 联盟的新秀成长减半；下放 G 联盟保底按 28 分钟高强度练级！
  const effectiveMpg = player.inGLeague ? Math.max(28, player.stats.mpg) : player.stats.mpg;
  const playTimeMult =
    nextAge <= 26
      ? effectiveMpg >= 24
        ? 1.18
        : effectiveMpg >= 14
          ? 1.0
          : 0.68
      : 1.0;

  let ovrDelta = baseOvrDelta;
  if (ovrDelta > 0) {
    ovrDelta = Math.max(1, Math.min(7, Math.round(ovrDelta * devMult * playTimeMult)));
  } else if (nextAge <= 24 && player.pot > player.ovr && player.inGLeague) {
    ovrDelta = Math.max(1, Math.min(4, Math.round((player.pot - player.ovr) * 0.25 * devMult)));
  }

  let nextOvr = Math.max(64, Math.min(player.pot, player.ovr + ovrDelta));
  const actualOvrChange = nextOvr - player.ovr;

  const clampR = (n: number) => Math.max(44, Math.min(99, Math.round(n)));
  const nextRatings: PlayerRatings = {
    finishing: clampR(player.ratings.finishing + actualOvrChange),
    shooting: clampR(player.ratings.shooting + actualOvrChange),
    playmaking: clampR(player.ratings.playmaking + actualOvrChange),
    defense: clampR(player.ratings.defense + actualOvrChange),
    rebounding: clampR(player.ratings.rebounding + actualOvrChange),
    athleticism: clampR(
      player.ratings.athleticism + (nextAge >= 33 ? Math.min(-1, actualOvrChange - 1) : actualOvrChange)
    ),
  };

  let nextTraits = [...player.traits];
  let unlockedBadgeName: string | undefined;
  let summaryNote: string | undefined;

  // 定向专项训练加成（<= 29 岁皆可打磨单项技术，年轻球员收益最大！）
  if (focusMeta.targetStat && nextAge <= 29) {
    const bonusGain =
      nextAge <= 23
        ? Math.round((2 + rand() * 3) * devMult)
        : nextAge <= 26
          ? Math.round((1.5 + rand() * 2.2) * devMult)
          : Math.round((1 + rand() * 1.3) * devMult);
    const statKey = focusMeta.targetStat;
    const prevVal = nextRatings[statKey];
    nextRatings[statKey] = clampR(prevVal + bonusGain);

    // 温和重校准 OVR：专项特训取得实质增幅时，向 OVR 同步反馈（最高 +1，严格不超 POT/99）
    const actualBonusGain = nextRatings[statKey] - prevVal;
    const avgRatingsAfterFocus =
      (nextRatings.finishing +
        nextRatings.shooting +
        nextRatings.playmaking +
        nextRatings.defense +
        nextRatings.rebounding +
        nextRatings.athleticism) /
      6;
    if (
      actualBonusGain > 0 &&
      nextOvr < player.pot &&
      (actualBonusGain >= 3 || avgRatingsAfterFocus >= nextOvr + 2.5)
    ) {
      nextOvr = Math.min(player.pot, 99, nextOvr + 1);
    }

    // 遏制属性与 OVR 极端脱节：专项训练单项属性最高允许领先 OVR +14（防止低 OVR 球员无限单练出现 70 OVR + 99 投射的畸变）
    const maxFocusedDivergenceCap = Math.min(99, nextOvr + 14);
    if (nextRatings[statKey] > maxFocusedDivergenceCap) {
      nextRatings[statKey] = maxFocusedDivergenceCap;
    }

    // 若定向训练把对应能力练破门槛（>= 84）且尚未拥有该规范徽章，概率觉醒新徽章（严格走 canonical ID 去重防重名徽章！）
    const rawBadgeId =
      focus === 'defense' && (player.position === 'C' || player.position === 'PF')
        ? 'rim_protector'
        : focusMeta.targetBadgeId;
    const badgeId = rawBadgeId ? resolveCanonicalBadgeId(rawBadgeId) : null;
    if (
      badgeId &&
      nextRatings[statKey] >= 84 &&
      nextTraits.length < 28 &&
      !nextTraits.some((t) => resolveCanonicalBadgeId(t.id) === badgeId) &&
      rand() < 0.45 * devMult
    ) {
      const created = createBadge(badgeId, nextOvr >= 88 ? 'gold' : 'silver');
      if (created) {
        nextTraits = [...nextTraits, created];
        unlockedBadgeName = TRAIT_CATALOG[badgeId]?.name ?? created.name;
      }
    }

    if (nextRatings[statKey] > player.ratings[statKey]) {
      summaryNote = `${player.name} 通过「${focusMeta.label}」${player.inGLeague ? '（发展联盟高强度实战）' : ''}，${focusMeta.shortLabel.replace('练', '')} +${nextRatings[statKey] - player.ratings[statKey]}${unlockedBadgeName ? `，并新觉醒【${unlockedBadgeName}】徽章！` : ''}`;
    }
  } else if (player.inGLeague && actualOvrChange >= 2) {
    summaryNote = `${player.name} 在发展联盟大杀四方，休赛期能力飞升至 OVR ${nextOvr} (+${actualOvrChange})！`;
  }

  return {
    nextRatings,
    nextOvr,
    unlockedBadgeName,
    nextTraits,
    summaryNote,
  };
}

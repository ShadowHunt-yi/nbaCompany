import {
  formatMoney,
  getCapTier,
  getTeamPayroll,
  normalizeRotationMinutes,
  type FreeAgentCandidate,
  type LeagueCapRules,
  type LeagueState,
  type LotteryEntry,
  type Player,
  type Position,
  type Team,
} from '@/domain';
import { createBadge } from '@/data/cbaConstants';
import { getEraRulesProfile } from './eraRules';

export type SigningMethod =
  | 'cap-space'
  | 'bird-rights'
  | 'full-mle'
  | 'taxpayer-mle'
  | 'room-mle'
  | 'bae'
  | 'vet-min';

export const SIGNING_METHOD_META: Record<
  SigningMethod,
  { label: string; glossaryId: string; maxYears: number }
> = {
  'cap-space': { label: '帽下裸空间签约', glossaryId: 'cap-space', maxYears: 4 },
  'bird-rights': { label: '鸟权帽上续约 / 匹配 RFA', glossaryId: 'bird-rights', maxYears: 5 },
  'full-mle': { label: '全额中产特例 (Full MLE)', glossaryId: 'full-mle', maxYears: 4 },
  'taxpayer-mle': { label: '迷你中产特例 (Mini MLE)', glossaryId: 'taxpayer-mle', maxYears: 2 },
  'room-mle': { label: '空间中产特例 (Room MLE)', glossaryId: 'room-mle', maxYears: 2 },
  bae: { label: '双年特例 (BAE)', glossaryId: 'bi-annual-exception', maxYears: 2 },
  'vet-min': { label: '老将底薪特例（按年代工资帽缩放）', glossaryId: 'salary-cap', maxYears: 2 },
};

const MODERN_CAP_BASELINE = 164_961_000;

/**
 * 通用工具：当球队因自由市场离队/裁员/退役失去球员时，自动修复首发五虎、轮换分钟、锁防指派与导师关系，彻底杜绝悬空 ID！
 */
export function repairTeamRosterReferences(
  team: Team,
  allPlayers: Record<string, Player>
): Team {
  const roster = Object.values(allPlayers)
    .filter((p) => p.teamId === team.id)
    .sort((a, b) => b.ovr - a.ovr);
  const rosterSet = new Set(roster.map((p) => p.id));
  const positions: Position[] = ['PG', 'SG', 'SF', 'PF', 'C'];

  const nextLineup = { ...team.tactics.startingLineup };
  const used = new Set<string>();
  for (const pos of positions) {
    const id = nextLineup[pos];
    if (id && rosterSet.has(id) && !used.has(id)) {
      used.add(id);
    } else {
      nextLineup[pos] = '';
    }
  }
  const pool = roster.filter((p) => !p.injury || p.injury.playable);
  const fallback = pool.length >= 5 ? pool : roster;
  for (const pos of positions) {
    if (nextLineup[pos]) continue;
    const rep =
      fallback.find((p) => !used.has(p.id) && p.position === pos) ??
      fallback.find((p) => !used.has(p.id) && p.secondaryPosition === pos) ??
      fallback.find((p) => !used.has(p.id));
    if (rep) {
      nextLineup[pos] = rep.id;
      used.add(rep.id);
    }
  }

  const nextRot = normalizeRotationMinutes(roster, team.tactics.rotationMinutes, nextLineup);

  return {
    ...team,
    mentorships: team.mentorships.filter(
      (m) => rosterSet.has(m.mentorId) && rosterSet.has(m.menteeId)
    ),
    tactics: {
      ...team.tactics,
      startingLineup: nextLineup,
      rotationMinutes: nextRot,
      defensiveMatchup: {
        ...team.tactics.defensiveMatchup,
        stopperId:
          team.tactics.defensiveMatchup.stopperId &&
          rosterSet.has(team.tactics.defensiveMatchup.stopperId)
            ? team.tactics.defensiveMatchup.stopperId
            : null,
      },
    },
  };
}

/**
 * 动态老将底薪（严格按当年工资帽比例缩放，1984 年约 $120K，2026 年 $3.30M）
 */
export function getVetMinSalary(capRules: LeagueCapRules): number {
  return Math.max(120_000, Math.round((capRules.salaryCap * 0.02) / 10_000) * 10_000);
}

const OFFSEASON_FA_PHASES = new Set<LeagueState['phase']>([
  'NBA_DRAFT',
  'OPTIONS_AND_QO',
  'FREE_AGENCY',
  'MORATORIUM',
]);

/**
 * 历史年代（< 2026）复古自由球员老将池模板：绝不让 2026 年现役球员穿越到 1984/1991/1996！
 */
function buildHistoricalUnsignedVeterans(
  seasonYear: number,
  capRules: LeagueCapRules,
  scaleSal: (modernAmount: number) => number
): Array<Omit<FreeAgentCandidate, 'id'>> {
  const vetMin = getVetMinSalary(capRules);
  const eraPools: Array<Omit<FreeAgentCandidate, 'id'>> = [
    {
      name: '达内尔·希尔曼', englishName: 'Darnell Hillman', position: 'PF', age: 31, ovr: 77, pot: 77,
      archetype: '硬汉篮板蓝领大前', askingSalary: scaleSal(7_500_000), yearsDesired: 2, isRFA: false,
      ratings: { finishing: 80, shooting: 64, playmaking: 66, defense: 81, rebounding: 84, athleticism: 79 },
      traitIds: ['glass_cleaner', 'rim_protector'],
    },
    {
      name: '克里斯·福特', englishName: 'Chris Ford', position: 'SG', age: 32, ovr: 78, pot: 78,
      archetype: '古典外线冷血射手', askingSalary: scaleSal(8_200_000), yearsDesired: 2, isRFA: false,
      ratings: { finishing: 74, shooting: 86, playmaking: 75, defense: 76, rebounding: 65, athleticism: 74 },
      traitIds: ['set_shot', 'deadeye'],
    },
    {
      name: '约翰·卢卡斯二世', englishName: 'John Lucas II', position: 'PG', age: 31, ovr: 79, pot: 79,
      archetype: '传统半场节拍控卫', askingSalary: scaleSal(9_400_000), yearsDesired: 2, isRFA: false,
      ratings: { finishing: 75, shooting: 79, playmaking: 87, defense: 75, rebounding: 60, athleticism: 78 },
      traitIds: ['floor_general', 'unpluckable'],
    },
    {
      name: '詹姆斯·唐纳森', englishName: 'James Donaldson', position: 'C', age: 30, ovr: 78, pot: 78,
      archetype: '传统高大护框铁塔', askingSalary: scaleSal(8_800_000), yearsDesired: 2, isRFA: false,
      ratings: { finishing: 81, shooting: 52, playmaking: 58, defense: 84, rebounding: 87, athleticism: 71 },
      traitIds: ['rim_protector', 'glass_cleaner'],
    },
    {
      name: '埃迪·约翰逊', englishName: 'Eddie Johnson', position: 'SF', age: 33, ovr: 77, pot: 77,
      archetype: '经典板凳微波炉得分手', askingSalary: vetMin, yearsDesired: 1, isRFA: false,
      ratings: { finishing: 78, shooting: 84, playmaking: 70, defense: 72, rebounding: 70, athleticism: 75 },
      traitIds: ['set_shot', 'clutch'],
    },
  ];
  // 跨多赛季动态轮换复古无合同老将姓名，杜绝跨季克隆
  const decadeTag = Math.floor(seasonYear / 10) * 10;
  const suffixNames = [
    { name: `马库斯·霍华德 (${decadeTag}s 老将)`, englishName: `Marcus Howard ${seasonYear}`, position: 'PG' as Position },
    { name: `特伦斯·布莱克 (${decadeTag}s 老将)`, englishName: `Terrence Blake ${seasonYear}`, position: 'SF' as Position },
    { name: `雷吉·卡特 (${decadeTag}s 老将)`, englishName: `Reggie Carter ${seasonYear}`, position: 'C' as Position },
  ];
  const dynamicExtra: Array<Omit<FreeAgentCandidate, 'id'>> = suffixNames.map((s, idx) => ({
    name: s.name,
    englishName: s.englishName,
    position: s.position,
    age: 30 + idx,
    ovr: 75 + (idx % 2),
    pot: 75 + (idx % 2),
    archetype: '经验丰富无合同自由老将',
    askingSalary: vetMin,
    yearsDesired: 1,
    isRFA: false,
    ratings: { finishing: 76, shooting: 76, playmaking: 74, defense: 77, rebounding: 75, athleticism: 74 },
    traitIds: ['locker_leader'],
  }));
  return [...eraPools, ...dynamicExtra];
}

/**
 * 生成自由球员市场池：
 * 1. 仅在休赛期（NBA_DRAFT / OPTIONS_AND_QO / FREE_AGENCY / MORATORIUM）吸纳全联盟真实合同到期（yearsRemaining <= 1）的球星，
 *    常规赛绝不把其他球队正在打合同年的主力核心放进自由市场供免费挖角！
 * 2. 补充自由老将池严格对全联盟现役名单 + 名人堂双维度去重，杜绝跨赛季克隆人，且 1984/1991/1996 历史穿越模式使用时代专属老将池！
 */
export function generateFreeAgentPool(league: LeagueState): FreeAgentCandidate[] {
  const userId = league.userTeamId;
  const isOffseason = OFFSEASON_FA_PHASES.has(league.phase);
  const capScale = league.capRules.salaryCap / MODERN_CAP_BASELINE;
  const scaleSal = (modernAmount: number) =>
    Math.max(getVetMinSalary(league.capRules), Math.round((modernAmount * capScale) / 10_000) * 10_000);

  // 1. 仅休赛期吸收联盟真实合同到期球星（保留 sourcePlayerId 原身指针，杜绝签约失忆克隆！）
  const expiringStars: FreeAgentCandidate[] = isOffseason
    ? Object.values(league.players)
        .filter((p) => p.contract.yearsRemaining <= 1 && p.ovr >= 75 && p.age <= 37)
        .sort((a, b) => b.ovr - a.ovr)
        .slice(0, 12)
        .map((p) => {
          const fairShare = Math.min(0.32, Math.max(0.04, 0.05 + ((p.ovr - 74) / 25) * 0.27));
          const ask = Math.max(
            getVetMinSalary(league.capRules),
            Math.round((league.capRules.salaryCap * fairShare) / 10_000) * 10_000
          );
          return {
            id: `fa-exp-${league.seasonYear}-${p.id}`,
            sourcePlayerId: p.id,
            name: p.name,
            englishName: p.englishName,
            position: p.position,
            age: p.age,
            ovr: p.ovr,
            pot: p.pot,
            archetype: `合同到期试水 · ${p.archetype}`,
            askingSalary: ask,
            yearsDesired: p.age >= 33 ? 2 : 4,
            isRFA: Boolean(p.contract.isRFA),
            // 受限制自由球员（RFA）无论鸟权状态，原母队始终保有优先匹配权！
            formerTeamId: p.contract.isRFA || p.contract.birdRights !== 'none' ? p.teamId : undefined,
            offerSheetFromTeamId:
              p.contract.isRFA && p.teamId === userId
                ? userId === 'BKN'
                  ? 'UTA'
                  : 'BKN'
                : undefined,
            ratings: { ...p.ratings },
            traitIds: p.traits.map((t) => t.id),
          };
        })
    : [];

  // 全局去重集合：覆盖当前所有现役球员 + 已入选名人堂的退役球员 + 本轮到期名单，彻底消灭跨赛季克隆人！
  const occupiedNames = new Set<string>([
    ...expiringStars.map((e) => e.name),
    ...Object.values(league.players).map((p) => p.name),
    ...(league.hallOfFame ?? []).map((h) => h.name),
  ]);
  const occupiedEnglishNames = new Set<string>([
    ...expiringStars.map((e) => e.englishName.toLowerCase()),
    ...Object.values(league.players).map((p) => p.englishName.toLowerCase()),
    ...(league.hallOfFame ?? []).map((h) => h.englishName.toLowerCase()),
  ]);

  const modernTemplates: Array<Omit<FreeAgentCandidate, 'id'>> = [
    {
      name: '迈尔斯·布里奇斯', englishName: 'Miles Bridges', position: 'PF', age: 29, ovr: 83, pot: 83,
      archetype: '强力冲击型锋线', askingSalary: scaleSal(24_500_000), yearsDesired: 4, isRFA: false,
      ratings: { finishing: 87, shooting: 81, playmaking: 75, defense: 78, rebounding: 82, athleticism: 88 },
      traitIds: ['slasher', 'posterizer'],
    },
    {
      name: '马利克·比斯利', englishName: 'Malik Beasley', position: 'SG', age: 30, ovr: 81, pot: 81,
      archetype: '冷血接球三分高炮台', askingSalary: scaleSal(13_200_000), yearsDesired: 3, isRFA: false,
      ratings: { finishing: 75, shooting: 90, playmaking: 70, defense: 74, rebounding: 65, athleticism: 80 },
      traitIds: ['set_shot', 'deadeye'],
    },
    {
      name: '克林特·卡佩拉', englishName: 'Clint Capela', position: 'C', age: 32, ovr: 80, pot: 80,
      archetype: '吃饼护框老将中锋', askingSalary: scaleSal(11_500_000), yearsDesired: 2, isRFA: false,
      ratings: { finishing: 85, shooting: 54, playmaking: 62, defense: 84, rebounding: 90, athleticism: 78 },
      traitIds: ['rim_protector', 'glass_cleaner', 'aerial_wizard'],
    },
    {
      name: '加里·佩顿二世', englishName: 'Gary Payton II', position: 'SG', age: 34, ovr: 79, pot: 79,
      archetype: '外线死亡缠绕铁闸', askingSalary: scaleSal(5_400_000), yearsDesired: 2, isRFA: false,
      ratings: { finishing: 83, shooting: 75, playmaking: 72, defense: 91, rebounding: 74, athleticism: 86 },
      traitIds: ['lockdown', 'aerial_wizard'],
    },
    {
      name: '泰厄斯·琼斯', englishName: 'Tyus Jones', position: 'PG', age: 30, ovr: 80, pot: 80,
      archetype: '零失误传统指挥官', askingSalary: scaleSal(8_200_000), yearsDesired: 2, isRFA: false,
      ratings: { finishing: 76, shooting: 83, playmaking: 88, defense: 75, rebounding: 62, athleticism: 77 },
      traitIds: ['floor_general', 'unpluckable'],
    },
    {
      name: '尼古拉斯·巴图姆', englishName: 'Nicolas Batum', position: 'PF', age: 36, ovr: 76, pot: 76,
      archetype: '冠军级高球商 3D 老将', askingSalary: getVetMinSalary(league.capRules), yearsDesired: 1, isRFA: false,
      ratings: { finishing: 71, shooting: 83, playmaking: 80, defense: 82, rebounding: 75, athleticism: 68 },
      traitIds: ['three_and_d', 'locker_leader'],
    },
    {
      name: '小拉里·南斯', englishName: 'Larry Nance Jr.', position: 'C', age: 34, ovr: 77, pot: 77,
      archetype: '小球换防五号位', askingSalary: scaleSal(4_800_000), yearsDesired: 2, isRFA: false,
      ratings: { finishing: 81, shooting: 76, playmaking: 74, defense: 81, rebounding: 82, athleticism: 79 },
      traitIds: ['glass_cleaner', 'three_and_d'],
    },
  ];

  // 2026+ 现代王朝使用现代自由老将池；1984/1991/1996 等历史穿越模式使用时代专属自由老将池，杜绝时空穿越！
  const baseTemplates =
    league.seasonYear < 2026
      ? buildHistoricalUnsignedVeterans(league.seasonYear, league.capRules, scaleSal)
      : modernTemplates;

  // 仅在休赛期且本队尚无真实 RFA 到期球员时，补充 1 名本队受限制自由球员报价匹配事件
  const hasUserRfa = expiringStars.some((e) => e.isRFA && e.formerTeamId === userId);
  const rfaTemplate: Array<Omit<FreeAgentCandidate, 'id'>> =
    isOffseason && !hasUserRfa
      ? [
          {
            name: '本队潜力新星（RFA 报价匹配）',
            englishName: `Homegrown RFA Wing ${league.seasonYear}`,
            position: 'SF' as Position,
            age: 23,
            ovr: 82,
            pot: 88,
            archetype: '3D 全能锋线新星',
            askingSalary: scaleSal(14_800_000),
            yearsDesired: 4,
            isRFA: true,
            formerTeamId: userId,
            offerSheetFromTeamId: userId === 'BKN' ? 'UTA' : 'BKN',
            ratings: { finishing: 81, shooting: 83, playmaking: 76, defense: 84, rebounding: 77, athleticism: 86 },
            traitIds: ['three_and_d', 'lockdown'],
          },
        ]
      : [];

  const supplemental = [...baseTemplates, ...rfaTemplate]
    .filter(
      (t) =>
        !occupiedNames.has(t.name) &&
        !occupiedEnglishNames.has(t.englishName.toLowerCase())
    )
    .map((t, i) => ({
      ...t,
      id: `fa-${league.seasonYear}-${i + 1}`,
    }));

  return [...expiringStars, ...supplemental];
}

export function evaluateFreeAgentSigning(
  league: LeagueState,
  candidate: FreeAgentCandidate,
  method: SigningMethod,
  customOfferSalary?: number
): {
  ok: boolean;
  reason?: string;
  triggersHardCap?: boolean;
  triggersSecondApronHardCap?: boolean;
  effectiveSalary: number;
} {
  const team = league.teams[league.userTeamId];
  const eraRules = getEraRulesProfile(league.seasonYear);
  const offerAsk =
    customOfferSalary !== undefined && Number.isFinite(customOfferSalary)
      ? Math.max(candidate.askingSalary, Math.round(customOfferSalary))
      : candidate.askingSalary;
  // 1. 阶段封窗拦截（季后赛/附加赛/冻结期严禁去自由市场签人空降打总决赛！）
  if (
    league.phase === 'PLAY_IN' ||
    league.phase === 'PLAYOFFS' ||
    league.phase === 'SEASON_REVIEW' ||
    league.phase === 'MORATORIUM'
  ) {
    return {
      ok: false,
      reason: `当前处于季后赛/冻结期，自由市场签约窗口已关闭，严禁空降签人。`,
      effectiveSalary: candidate.askingSalary,
    };
  }
  // 1b. 常规赛期间严禁从自由市场挖角其他球队仍在打合同年的现役球员（兼容旧存档残留！）
  if (
    league.phase === 'REGULAR_SEASON' &&
    candidate.sourcePlayerId &&
    league.players[candidate.sourcePlayerId] &&
    league.players[candidate.sourcePlayerId].teamId !== team.id
  ) {
    return {
      ok: false,
      reason: `常规赛期间严禁挖角其他球队正在效力的合同年球员，请待休赛期自由市场开启后再报价！`,
      effectiveSalary: candidate.askingSalary,
    };
  }

  // 2. 大名单 18 人硬上限校验
  const currentRosterCount = Object.values(league.players).filter((p) => p.teamId === team.id).length;
  const isResigningExisting = Boolean(
    candidate.sourcePlayerId && league.players[candidate.sourcePlayerId]?.teamId === team.id
  );
  if (!isResigningExisting && currentRosterCount >= 18) {
    return {
      ok: false,
      reason: `球队大名单已满 18 人联盟上限，请先裁员或交易释放名额后再签约。`,
      effectiveSalary: candidate.askingSalary,
    };
  }

  // 2.5 他队受限制自由球员（RFA）母队匹配权评估：
  // 正常报价母队默认匹配留人；但若报价构成显著溢价毒药合同（>= 1.25x 市场公允价）、
  // 或匹配将触发母队硬帽/突破第二土豪线/迫使重建队缴奢侈税，则原母队放弃匹配允许报价方签下！
  if (
    candidate.isRFA &&
    candidate.formerTeamId &&
    candidate.formerTeamId !== team.id &&
    candidate.ovr >= 82
  ) {
    const formerTeam = league.teams[candidate.formerTeamId];
    if (formerTeam) {
      const formerPayroll = getTeamPayroll(formerTeam.id, league);
      const formerExistingSal =
        candidate.sourcePlayerId && league.players[candidate.sourcePlayerId]?.teamId === formerTeam.id
          ? league.players[candidate.sourcePlayerId].contract.currentSalary
          : 0;
      const formerPostMatchPayroll = formerPayroll - formerExistingSal + offerAsk;
      const fairShare = Math.min(0.32, Math.max(0.04, 0.05 + ((candidate.ovr - 74) / 25) * 0.27));
      const fairMarketSalary = Math.max(
        getVetMinSalary(league.capRules),
        Math.round((league.capRules.salaryCap * fairShare) / 10_000) * 10_000
      );
      const hardCappedOut =
        (formerTeam.hardCappedAtFirstApron && formerPostMatchPayroll > league.capRules.firstApron) ||
        (eraRules.doubleApronCba &&
          Boolean(formerTeam.hardCappedAtSecondApron) &&
          formerPostMatchPayroll > league.capRules.secondApron);
      const overpayThreshold = candidate.ovr >= 90 ? 1.35 : 1.25;
      const exceedsOverpayAppetite =
        method !== 'vet-min' && offerAsk >= fairMarketSalary * overpayThreshold;
      const breachesApronOrTaxAppetite =
        method !== 'vet-min' &&
        ((eraRules.doubleApronCba &&
          formerPostMatchPayroll > league.capRules.secondApron &&
          (candidate.ovr < 88 || offerAsk >= fairMarketSalary * 1.15)) ||
          ((formerTeam.direction === 'rebuild' || formerTeam.direction === 'retool') &&
            formerPostMatchPayroll > league.capRules.luxuryTax &&
            offerAsk >= fairMarketSalary * 1.1));
      const formerDeclinesToMatch =
        hardCappedOut || exceedsOverpayAppetite || breachesApronOrTaxAppetite;
      if (!formerDeclinesToMatch) {
        return {
          ok: false,
          reason: `${candidate.name} 为 ${formerTeam.city}${formerTeam.name} 的核心受限制自由球员（RFA），对方已行使优先匹配权留人（需开出 ≥1.25× 市场溢价报价单或迫使其越线才可能放人）！`,
          effectiveSalary: offerAsk,
        };
      }
    }
  }

  // 2.6 原母队 8 人最低参赛名单保护（不可挖穿对方 8 人底线）
  if (
    candidate.sourcePlayerId &&
    league.players[candidate.sourcePlayerId] &&
    league.players[candidate.sourcePlayerId].teamId !== team.id
  ) {
    const origTid = league.players[candidate.sourcePlayerId].teamId;
    const origCount = Object.values(league.players).filter((p) => p.teamId === origTid).length;
    if (origCount <= 8) {
      return {
        ok: false,
        reason: `原母队 ${league.teams[origTid]?.name ?? origTid} 名单已处于 8 人联盟下限，暂时无法强行挖角该球员。`,
        effectiveSalary: candidate.askingSalary,
      };
    }
  }

  // 3. 续约本队已有到期球员时，先剔除其旧合同占用的薪资，彻底杜绝「旧合同 + 新合同」薪资双重计算（Double Counting）！
  const rawPayroll = getTeamPayroll(team.id, league);
  const existingPlayerOldSalary = isResigningExisting
    ? league.players[candidate.sourcePlayerId!].contract.currentSalary
    : 0;
  const payroll = Math.max(0, rawPayroll - existingPlayerOldSalary);
  const tier = getCapTier(payroll, league.capRules);
  const ask = offerAsk;

  const vetMin = getVetMinSalary(league.capRules);
  const vetMinMaxAsk = Math.round(league.capRules.salaryCap * 0.042);

  if (method === 'vet-min') {
    if (ask > vetMinMaxAsk) {
      return {
        ok: false,
        reason: `${candidate.name} 要价 ${formatMoney(ask)}，拒绝接受老将底薪（仅要价 ≤ ${formatMoney(vetMinMaxAsk)} 的老将愿意接受底薪）。`,
        effectiveSalary: vetMin,
      };
    }
    if (team.hardCappedAtFirstApron && payroll + vetMin > league.capRules.firstApron) {
      return {
        ok: false,
        reason: `球队已被第一土豪线硬帽锁死，连老将底薪也无法塞入。`,
        effectiveSalary: vetMin,
      };
    }
    if (eraRules.doubleApronCba && team.hardCappedAtSecondApron && payroll + vetMin > league.capRules.secondApron) {
      return {
        ok: false,
        reason: `球队已被第二土豪线硬帽锁死，签约老将底薪将突破第二土豪线！`,
        effectiveSalary: vetMin,
      };
    }
    return { ok: true, effectiveSalary: vetMin };
  }

  if (method === 'cap-space') {
    const capSpace = Math.max(0, league.capRules.salaryCap - payroll);
    if (capSpace < ask) {
      return {
        ok: false,
        reason: `可用裸薪资空间仅 ${formatMoney(capSpace)}，不足以覆盖 ${formatMoney(ask)}（可尝试放弃 Cap Hold 或改用特例）。`,
        effectiveSalary: ask,
      };
    }
    return { ok: true, effectiveSalary: ask };
  }

  if (method === 'bird-rights') {
    if (candidate.formerTeamId !== team.id) {
      return {
        ok: false,
        reason: `该球员并非本队旧将/RFA，本队不持有其鸟权或匹配权。`,
        effectiveSalary: ask,
      };
    }
    if (eraRules.doubleApronCba && team.hardCappedAtFirstApron && payroll + ask > league.capRules.firstApron) {
      return {
        ok: false,
        reason: `球队触发第一土豪线硬帽，帽上续约将突破硬帽线。`,
        effectiveSalary: ask,
      };
    }
    if (eraRules.doubleApronCba && team.hardCappedAtSecondApron && payroll + ask > league.capRules.secondApron) {
      return {
        ok: false,
        reason: `球队触发第二土豪线硬帽，帽上续约将突破第二土豪线硬帽！`,
        effectiveSalary: ask,
      };
    }
    return { ok: true, effectiveSalary: ask };
  }

  if (method === 'full-mle') {
    if (team.exceptions.fullMleRemaining < ask) {
      return {
        ok: false,
        reason: `全额中产余额仅 ${formatMoney(team.exceptions.fullMleRemaining)}，不足以签下要价 ${formatMoney(ask)} 的球员。`,
        effectiveSalary: ask,
      };
    }
    if (eraRules.doubleApronCba && payroll + ask > league.capRules.firstApron) {
      return {
        ok: false,
        reason: `动用全额中产将激活第一土豪线硬帽，签约后总薪资 ${formatMoney(payroll + ask)} 超出第一土豪线！`,
        effectiveSalary: ask,
      };
    }
    const cumulativeFullMleUsed =
      league.capRules.fullMle - Math.max(0, team.exceptions.fullMleRemaining - ask);
    return {
      ok: true,
      triggersHardCap: eraRules.doubleApronCba && cumulativeFullMleUsed > league.capRules.taxpayerMle,
      effectiveSalary: ask,
    };
  }

  if (method === 'taxpayer-mle') {
    if (eraRules.doubleApronCba && team.hardCappedAtFirstApron && payroll + ask > league.capRules.firstApron) {
      return {
        ok: false,
        reason: `球队已被第一土豪线硬帽锁死，动用迷你中产后总薪资将突破第一土豪线！`,
        effectiveSalary: ask,
      };
    }
    if (eraRules.doubleApronCba && (tier === 'second-apron' || payroll + ask > league.capRules.secondApron)) {
      return {
        ok: false,
        reason: `超过第二土豪线禁用迷你中产特例！`,
        effectiveSalary: ask,
      };
    }
    if (team.exceptions.taxpayerMleRemaining < ask) {
      return {
        ok: false,
        reason: `迷你中产余额仅 ${formatMoney(team.exceptions.taxpayerMleRemaining)}，无法覆盖要价 ${formatMoney(ask)}。`,
        effectiveSalary: ask,
      };
    }
    return {
      ok: true,
      triggersSecondApronHardCap: eraRules.doubleApronCba,
      effectiveSalary: ask,
    };
  }

  if (method === 'room-mle') {
    if (eraRules.doubleApronCba && team.hardCappedAtFirstApron && payroll + ask > league.capRules.firstApron) {
      return {
        ok: false,
        reason: `球队处于第一土豪线硬帽下，使用空间中产将突破硬帽线。`,
        effectiveSalary: ask,
      };
    }
    if (eraRules.doubleApronCba && team.hardCappedAtSecondApron && payroll + ask > league.capRules.secondApron) {
      return {
        ok: false,
        reason: `球队处于第二土豪线硬帽下，使用空间中产将突破第二土豪线。`,
        effectiveSalary: ask,
      };
    }
    if (
      (eraRules.doubleApronCba && (tier === 'first-apron' || tier === 'second-apron' || payroll + ask > league.capRules.firstApron)) ||
      payroll + ask > league.capRules.salaryCap + league.capRules.roomMle
    ) {
      return {
        ok: false,
        reason: `空间中产仅限帽下球队在动用薪资空间后使用，签约后总薪资不可超过「工资帽 + 空间中产」上限！`,
        effectiveSalary: ask,
      };
    }
    if (team.exceptions.roomMleRemaining < ask) {
      return {
        ok: false,
        reason: `空间中产余额为 ${formatMoney(team.exceptions.roomMleRemaining)}（仅帽下球队拥有）。`,
        effectiveSalary: ask,
      };
    }
    return { ok: true, effectiveSalary: ask };
  }

  if (method === 'bae') {
    if (!team.exceptions.baeAvailable) {
      return { ok: false, reason: `双年特例本赛季不可用（已使用或处于硬帽受限态）。`, effectiveSalary: ask };
    }
    if (ask > league.capRules.bae) {
      return {
        ok: false,
        reason: `双年特例上限为 ${formatMoney(league.capRules.bae)}，低于球员要价 ${formatMoney(ask)}。`,
        effectiveSalary: ask,
      };
    }
    if (eraRules.doubleApronCba && payroll + ask > league.capRules.firstApron) {
      return {
        ok: false,
        reason: `使用双年特例将触发第一土豪线硬帽，签约后将超线。`,
        effectiveSalary: ask,
      };
    }
    return { ok: true, triggersHardCap: eraRules.doubleApronCba, effectiveSalary: ask };
  }

  return { ok: false, reason: '未知签约方式', effectiveSalary: ask };
}

export function executeFreeAgentSigning(
  league: LeagueState,
  candidateId: string,
  method: SigningMethod,
  customOfferSalary?: number
): { ok: boolean; league: LeagueState; message: string } {
  const candidate = league.freeAgents.find((f) => f.id === candidateId);
  if (!candidate) return { ok: false, league, message: '未找到该自由球员' };

  const check = evaluateFreeAgentSigning(league, candidate, method, customOfferSalary);
  if (!check.ok) {
    return { ok: false, league, message: check.reason ?? '签约不符合 CBA 规则' };
  }

  const team = league.teams[league.userTeamId];
  const years = Math.min(candidate.yearsDesired, SIGNING_METHOD_META[method].maxYears);
  const salary = check.effectiveSalary;

  const nextPlayers = { ...league.players };
  let formerTeamIdToRepair: string | null = null;
  const sourcePid =
    candidate.sourcePlayerId ??
    (candidate.id.startsWith('fa-exp-') ? candidate.id.replace(/^fa-exp-\d+-/, '') : undefined);
  const existingOrig = (sourcePid ? nextPlayers[sourcePid] : undefined) ?? candidate.archivedProfile;

  let signedPlayer: Player;
  let signedPlayerId: string;
  if (existingOrig) {
    // 完整保留原球员的全部生涯归档、戒指、全明星、最佳阵容与选秀身份；若转投他队则同步解除原队双核羁绊！
    if (nextPlayers[existingOrig.id] && existingOrig.teamId !== team.id) {
      formerTeamIdToRepair = existingOrig.teamId;
      if (existingOrig.dynamicDuoWith && nextPlayers[existingOrig.dynamicDuoWith]) {
        const partner = nextPlayers[existingOrig.dynamicDuoWith];
        if (partner.teamId !== team.id) {
          nextPlayers[partner.id] = {
            ...partner,
            dynamicDuoWith: undefined,
            dynamicDuoName: undefined,
          };
        }
      }
    }
    const keepDuo = Boolean(
      existingOrig.dynamicDuoWith && nextPlayers[existingOrig.dynamicDuoWith]?.teamId === team.id
    );
    signedPlayer = {
      ...existingOrig,
      teamId: team.id,
      onTradeBlock: false,
      inGLeague: false,
      dynamicDuoWith: keepDuo ? existingOrig.dynamicDuoWith : undefined,
      dynamicDuoName: keepDuo ? existingOrig.dynamicDuoName : undefined,
      morale: Math.min(100, Math.max(82, existingOrig.morale + 8)),
      fatigue: Math.min(existingOrig.fatigue, 8),
      contract: {
        currentSalary: salary,
        yearsRemaining: years,
        annualSalaries: Array.from({ length: years }, (_, i) =>
          Math.round(salary * Math.pow(1.05, i))
        ),
        birdRights:
          method === 'bird-rights'
            ? 'full'
            : existingOrig && existingOrig.teamId === team.id
              ? existingOrig.contract.birdRights
              : 'none',
        signedRecently: true,
        signedDate: league.currentDate,
      },
    };
    signedPlayerId = existingOrig.id;
    nextPlayers[existingOrig.id] = signedPlayer;
  } else {
    const usedTeamJerseys = new Set([
      ...Object.values(nextPlayers)
        .filter((p) => p.teamId === team.id)
        .map((p) => p.jersey),
      ...(team.retiredJerseys ?? []).map((r) => r.jersey),
    ]);
    let faJersey = 18 + Math.floor(Math.random() * 60);
    let jerseyGuard = 0;
    while (usedTeamJerseys.has(faJersey) && jerseyGuard < 99) {
      faJersey = (faJersey + 1) % 99;
      jerseyGuard++;
    }
    signedPlayer = {
      id: `signed-${candidate.id}`,
      name: candidate.name,
      englishName: candidate.englishName,
      teamId: team.id,
      age: candidate.age,
      position: candidate.position,
      archetype: candidate.archetype,
      height: candidate.position === 'C' ? '2.11m' : candidate.position === 'PF' ? '2.04m' : '1.96m',
      weightKg: candidate.position === 'C' ? 113 : 96,
      jersey: faJersey,
      ovr: candidate.ovr,
      pot: candidate.pot,
      durability: 86,
      ratings: candidate.ratings,
      traits: candidate.traitIds
        .map((id) => createBadge(id))
        .filter((b): b is NonNullable<typeof b> => Boolean(b)),
      hotZones: {
        rim: candidate.ratings.finishing >= 83 ? 'hot' : 'neutral',
        midRange: candidate.ratings.shooting >= 84 ? 'hot' : 'neutral',
        leftCorner: candidate.ratings.shooting >= 82 ? 'hot' : 'neutral',
        rightCorner: candidate.ratings.shooting >= 82 ? 'hot' : 'neutral',
        topArc: candidate.ratings.shooting >= 85 ? 'hot' : 'neutral',
      },
      tendencies: { drivePct: 62, threePtPct: 60, passPct: 55, drawFoulPct: 55 },
      systemProficiency: {
        'pace-and-space': 84,
        motion: 82,
        'pick-and-roll': 82,
        'post-centric': 78,
        'seven-seconds': 81,
        balanced: 84,
      },
      morale: 86,
      fatigue: 6,
      injury: null,
      role: candidate.ovr >= 82 ? 'starter' : 'rotation',
      contract: {
        currentSalary: salary,
        yearsRemaining: years,
        annualSalaries: Array.from({ length: years }, (_, i) =>
          Math.round(salary * Math.pow(1.05, i))
        ),
        birdRights: method === 'bird-rights' ? 'full' : 'none',
        signedRecently: true,
        signedDate: league.currentDate,
      },
      stats: {
        gp: 0,
        mpg: 0,
        ppg: 0,
        rpg: 0,
        apg: 0,
        spg: 0,
        bpg: 0,
        fgPct: 0,
        tpPct: 0,
        ftPct: 0,
      },
      bio: `通过【${SIGNING_METHOD_META[method].label}】加盟 ${team.city}${team.name} 的自由市场新援。`,
    };
    signedPlayerId = signedPlayer.id;
    nextPlayers[signedPlayer.id] = signedPlayer;
  }

  // NBA CBA 铁律：使用裸薪资空间签人须放弃全额中产/迷你中产/双年特例（仅保留空间中产）；三类中产严格互斥！
  const nextExceptions = { ...team.exceptions };
  if (method === 'cap-space') {
    nextExceptions.fullMleRemaining = 0;
    nextExceptions.taxpayerMleRemaining = 0;
    nextExceptions.baeAvailable = false;
  } else if (method === 'full-mle') {
    nextExceptions.fullMleRemaining = Math.max(0, nextExceptions.fullMleRemaining - salary);
    nextExceptions.taxpayerMleRemaining = 0;
    nextExceptions.roomMleRemaining = 0;
  } else if (method === 'taxpayer-mle') {
    nextExceptions.taxpayerMleRemaining = Math.max(0, nextExceptions.taxpayerMleRemaining - salary);
    nextExceptions.fullMleRemaining = 0;
    nextExceptions.roomMleRemaining = 0;
  } else if (method === 'room-mle') {
    nextExceptions.roomMleRemaining = Math.max(0, nextExceptions.roomMleRemaining - salary);
    nextExceptions.fullMleRemaining = 0;
    nextExceptions.taxpayerMleRemaining = 0;
    nextExceptions.baeAvailable = false;
  } else if (method === 'bae') {
    nextExceptions.baeAvailable = false;
  }

  const nextTeams = {
    ...league.teams,
    [team.id]: {
      ...team,
      hardCappedAtFirstApron: team.hardCappedAtFirstApron || Boolean(check.triggersHardCap),
      hardCappedAtSecondApron:
        Boolean(team.hardCappedAtSecondApron) || Boolean(check.triggersSecondApronHardCap),
      exceptions: nextExceptions,
    },
  };

  if (formerTeamIdToRepair && nextTeams[formerTeamIdToRepair]) {
    nextTeams[formerTeamIdToRepair] = repairTeamRosterReferences(
      nextTeams[formerTeamIdToRepair],
      nextPlayers
    );
  }
  nextTeams[team.id] = repairTeamRosterReferences(nextTeams[team.id], nextPlayers);

  const hardCapNote = check.triggersHardCap
    ? '（已触发第一土豪线硬帽）'
    : check.triggersSecondApronHardCap
      ? '（已触发第二土豪线硬帽）'
      : '';

  return {
    ok: true,
    league: {
      ...league,
      players: nextPlayers,
      teams: nextTeams,
      freeAgents: league.freeAgents.filter((f) => f.id !== candidateId),
      pendingOptions: league.pendingOptions.filter(
        (o) => o.playerId !== signedPlayerId && o.playerId !== sourcePid
      ),
    },
    message: `签约达成！通过「${SIGNING_METHOD_META[method].label}」以 ${years} 年 ${formatMoney(salary)}/年签下 ${candidate.name}${hardCapNote}！`,
  };
}

/**
 * NBA 14 队乐透抽签概率模拟器（倒数前三各 14.0% 状元签概率）
 */
export function runDraftLottery(league: LeagueState): LotteryEntry[] {
  const odds = [14.0, 14.0, 14.0, 12.5, 10.5, 9.0, 7.5, 6.0, 4.5, 3.0, 2.0, 1.5, 1.0, 0.5];
  // 严格按 NBA 规则：仅未打进季后赛的 14 支球队参与乐透抽签（彻底杜绝季后赛球队抽状元、分区强队无缘乐透！）
  const playoffTeamIds = new Set<string>();
  if (league.playoffs && league.playoffs.series.length > 0) {
    for (const s of league.playoffs.series) {
      playoffTeamIds.add(s.higherSeedId);
      playoffTeamIds.add(s.lowerSeedId);
    }
  }
  const nonPlayoffTeams = Object.values(league.teams).filter((t) => !playoffTeamIds.has(t.id));
  const eligiblePool =
    nonPlayoffTeams.length >= 14 ? nonPlayoffTeams : Object.values(league.teams);
  const sortedWorst = [...eligiblePool]
    .sort((a, b) => a.wins - b.wins || b.losses - a.losses)
    .slice(0, 14);

  const pool = sortedWorst.map((team, idx) => ({
    teamId: team.id,
    origRank: idx + 1,
    oddsPct: odds[idx] ?? 0.5,
  }));

  // 抽出前 4 顺位（确定性结合当前年份的加权抽奖）
  const drawn: typeof pool = [];
  const remaining = [...pool];
  let seed = ((league.seasonYear * 7919 + sortedWorst[0].wins * 31) % 9973) || 1337;
  const nextRand = () => {
    seed = (seed * 16807) % 2147483647;
    return (seed - 1) / 2147483646;
  };

  for (let slot = 1; slot <= 4 && remaining.length > 0; slot++) {
    const total = remaining.reduce((s, x) => s + x.oddsPct, 0);
    let r = nextRand() * total;
    let pickIdx = remaining.length - 1;
    for (let i = 0; i < remaining.length; i++) {
      r -= remaining[i].oddsPct;
      if (r <= 0) {
        pickIdx = i;
        break;
      }
    }
    drawn.push(remaining.splice(pickIdx, 1)[0]);
  }

  const finalOrder = [...drawn, ...remaining];
  return finalOrder.map((entry, i) => ({
    pick: i + 1,
    teamId: entry.teamId,
    oddsPct: entry.oddsPct,
    movedUp: entry.origRank - (i + 1),
  }));
}

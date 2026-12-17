import {
  executeTrade,
  formatMoney,
  getCapTier,
  getTeamPayroll,
  isPlayerUntouchable,
  validateTrade,
  type AllNbaRoster,
  type AllStarRosters,
  type BadgeTier,
  type BuyoutCandidate,
  type ContractOptionItem,
  type FreeAgentCandidate,
  type GameMode,
  type LeagueNewsItem,
  type LeagueRecords,
  type LeagueState,
  type OwnerGoal,
  type Player,
  type ScheduledGame,
  type SimWeekRecap,
  type Team,
  type TradeProposal,
} from '@/domain';
import { createBadge, resolveCanonicalBadgeId } from '@/data/cbaConstants';
import { getEraRulesProfile } from './eraRules';
import {
  accumulateBoxScoreToSeasonStatsMutable,
  simulateFastLeagueGame,
  simulateFullGame,
  type FullGameSimulation,
} from './simEngine';
import {
  evaluateFreeAgentSigning,
  executeFreeAgentSigning,
  getVetMinSalary,
  repairTeamRosterReferences,
  SIGNING_METHOD_META,
  type SigningMethod,
} from './freeAgency';
import {
  accumulateAllTimeCareerStats,
  accumulateBoxScoreToAllTimeLedgerMutable,
  buildInitialAllTimeCareerStats,
} from './allTimeRecords';

export function daysBetweenDates(d1: string, d2: string): number {
  const t1 = Date.parse(`${d1}T00:00:00Z`);
  const t2 = Date.parse(`${d2}T00:00:00Z`);
  if (Number.isNaN(t1) || Number.isNaN(t2)) return 0;
  return Math.floor((t2 - t1) / 86_400_000);
}

/**
 * 全联盟 30 队严格守恒真实对打推进器：
 * 把所有尚未达到目标场次的非用户球队两两真实配对交手，每场严格产出 1 胜 + 1 负与完整球员 Box Score！
 * 保证全联盟总胜场 === 总负场，且所有 29 支 AI 队球员拥有真实场均数据与投篮命中明细。
 */
export function simulateConservingAiMatchups(
  teams: Record<string, Team>,
  players: Record<string, Player>,
  excludeTeamId: string | null,
  targetGamesPerTeam: number,
  seedBase: number,
  seasonYear = 2027,
  allTimeCareerStats?: Record<string, import('@/domain').AllTimePlayerLedgerEntry>,
  onProgress?: (completedGames: number, estimatedTotalGames: number) => void
): {
  teams: Record<string, Team>;
  players: Record<string, Player>;
  allTimeCareerStats?: Record<string, import('@/domain').AllTimePlayerLedgerEntry>;
  pointDiffByTeam: Record<string, number>;
} {
  const nextTeams = { ...teams };
  const nextPlayers = { ...players };
  const pointDiffByTeam: Record<string, number> = {};
  let nextLedgerMutable: Record<string, import('@/domain').AllTimePlayerLedgerEntry> | undefined;
  if (allTimeCareerStats) {
    const base =
      Object.keys(allTimeCareerStats).length > 0
        ? allTimeCareerStats
        : buildInitialAllTimeCareerStats(players, seasonYear);
    nextLedgerMutable = {};
    for (const [k, v] of Object.entries(base)) {
      nextLedgerMutable[k] = { ...v };
    }
  }

  // 按队分组花名册以加速热循环
  const rosterByTeam = new Map<string, Player[]>();
  for (const p of Object.values(nextPlayers)) {
    const arr = rosterByTeam.get(p.teamId) ?? [];
    arr.push(p);
    rosterByTeam.set(p.teamId, arr);
  }

  let estimatedTotalGames = 0;
  if (onProgress) {
    let deficitSum = 0;
    for (const t of Object.values(nextTeams)) {
      if (t.id !== excludeTeamId) {
        deficitSum += Math.max(0, targetGamesPerTeam - (t.wins + t.losses));
      }
    }
    estimatedTotalGames = Math.floor(deficitSum / 2);
  }

  let gameSeed = seedBase;
  let guard = 0;
  while (guard < 2200) {
    guard++;
    const needers = Object.values(nextTeams)
      .filter((t) => t.id !== excludeTeamId && t.wins + t.losses < targetGamesPerTeam)
      .sort((a, b) => a.wins + a.losses - (b.wins + b.losses));
    if (needers.length < 2) break;

    const home = needers[0];
    // 轮换挑选对手避免老是同一对交手
    const opponentIdx = 1 + (gameSeed % (needers.length - 1));
    const away = needers[opponentIdx];

    const hRoster = rosterByTeam.get(home.id) ?? [];
    const aRoster = rosterByTeam.get(away.id) ?? [];
    const sim = simulateFastLeagueGame(home, away, hRoster, aRoster, gameSeed * 73 + 17, seasonYear);
    gameSeed++;

    const homeWon = sim.homeScore > sim.awayScore;
    pointDiffByTeam[home.id] = (pointDiffByTeam[home.id] ?? 0) + (sim.homeScore - sim.awayScore);
    pointDiffByTeam[away.id] = (pointDiffByTeam[away.id] ?? 0) + (sim.awayScore - sim.homeScore);
    nextTeams[home.id] = {
      ...home,
      wins: home.wins + (homeWon ? 1 : 0),
      losses: home.losses + (homeWon ? 0 : 1),
    };
    nextTeams[away.id] = {
      ...away,
      wins: away.wins + (homeWon ? 0 : 1),
      losses: away.losses + (homeWon ? 1 : 0),
    };

    accumulateBoxScoreToSeasonStatsMutable(nextPlayers, sim.finalBoxScore, false, seasonYear);
    if (nextLedgerMutable) {
      accumulateBoxScoreToAllTimeLedgerMutable(nextLedgerMutable, nextPlayers, sim.finalBoxScore);
    }
    // AI 球队打完比赛后：递减现有伤病直至痊愈 + 同步轻量级体能与新发伤病
    const newInjMap = new Map(sim.newInjuries.map((item) => [item.playerId, item.injury]));
    for (const p of [...hRoster, ...aRoster]) {
      const latest = nextPlayers[p.id];
      if (!latest) continue;
      let nextInjury = latest.injury;
      if (nextInjury) {
        const left = nextInjury.gamesRemaining - 1;
        nextInjury = left <= 0 ? null : { ...nextInjury, gamesRemaining: left };
      } else {
        const freshInj = newInjMap.get(p.id);
        if (freshInj) nextInjury = freshInj;
      }
      const nextFatigue = sim.fatigueUpdates[p.id] ?? latest.fatigue;
      if (nextInjury !== latest.injury || nextFatigue !== latest.fatigue) {
        nextPlayers[p.id] = {
          ...latest,
          injury: nextInjury,
          fatigue: nextFatigue,
        };
      }
    }
    // 同步更新缓存引用以便伤病/体能/数据最新
    rosterByTeam.set(
      home.id,
      hRoster.map((p) => nextPlayers[p.id] ?? p)
    );
    rosterByTeam.set(
      away.id,
      aRoster.map((p) => nextPlayers[p.id] ?? p)
    );
    if (onProgress && guard % 30 === 0) {
      onProgress(guard, estimatedTotalGames);
    }
  }
  if (onProgress && estimatedTotalGames > 0) {
    onProgress(estimatedTotalGames, estimatedTotalGames);
  }

  return { teams: nextTeams, players: nextPlayers, allTimeCareerStats: nextLedgerMutable, pointDiffByTeam };
}

export const DEFAULT_LEAGUE_RECORDS: LeagueRecords = {
  singleGamePts: { playerName: '卢卡·东契奇', teamId: 'LAL', value: 58, date: '2026-11-18' },
  singleGameReb: { playerName: '维克托·文班亚马', teamId: 'SAS', value: 23, date: '2026-11-24' },
  singleGameAst: { playerName: '泰瑞斯·哈利伯顿', teamId: 'IND', value: 20, date: '2026-11-12' },
  seasonPpg: { playerName: '谢伊·吉尔杰斯-亚历山大', teamId: 'OKC', value: 33.4, seasonLabel: '2025–26' },
};

/**
 * 构建完整 82 场常规赛日历（含真实背靠背 B2B 标注、圣诞大战、交易截止日与全明星前哨）
 */
export function buildFull82Schedule(
  userTeamId: string,
  allTeamIds: string[],
  startYear = 2026,
  alreadyPlayed = 24,
  minStartDateStr?: string
): ScheduledGame[] {
  const opponents = allTeamIds.filter((id) => id !== userTeamId);
  const games: ScheduledGame[] = [];
  // 起始日期：新赛季为 10 月 22 日；若常规赛中途切队，严格不早于 currentDate + 1 天，绝不日期倒流！
  let baseDate =
    alreadyPlayed > 0
      ? new Date(Date.UTC(startYear, 11, 8)) // Dec 8
      : new Date(Date.UTC(startYear, 9, 22)); // Oct 22

  if (minStartDateStr) {
    const minD = new Date(`${minStartDateStr}T00:00:00Z`);
    if (!Number.isNaN(minD.getTime()) && minD.getTime() >= baseDate.getTime()) {
      baseDate = new Date(minD.getTime() + 86_400_000);
    }
  }

  const remainingGames = Math.max(0, 82 - alreadyPlayed);
  if (remainingGames === 0) return [];
  const seasonEndDate = new Date(Date.UTC(startYear + 1, 3, 15)); // Apr 15
  const rawSpanToEnd = Math.max(
    0,
    Math.floor((seasonEndDate.getTime() - baseDate.getTime()) / 86_400_000)
  );
  const availableSpan = Math.max(1, rawSpanToEnd);
  const stepDays = availableSpan / remainingGames;

  let prevDayOffset = -10;
  for (let i = 0; i < remainingGames; i++) {
    // 构造自然间隔并刻意植入约 16% 的背靠背 (B2B) 赛程；季中压缩赛程时自动缩短间隔并收束至 4 月 15 日前，防止卡死按天推进！
    const rawOffset = Math.round(i * stepDays);
    const isB2B = i > 0 && i % 6 === 0 && rawOffset > prevDayOffset;
    const minStep = stepDays < 2 ? 1 : 2;
    let dayOffset = isB2B ? prevDayOffset + 1 : Math.max(prevDayOffset + minStep, rawOffset);
    // 确保末段剩余场次仍全部落在 4 月 15 日常规赛收官截止日之前
    const maxAllowedOffset = Math.max(0, rawSpanToEnd - (remainingGames - 1 - i));
    if (rawSpanToEnd >= remainingGames - 1) {
      dayOffset = Math.min(dayOffset, maxAllowedOffset);
      if (i > 0 && dayOffset <= prevDayOffset) {
        dayOffset = Math.min(rawSpanToEnd, prevDayOffset + 1);
      }
    } else {
      dayOffset = Math.min(rawSpanToEnd, Math.max(0, rawOffset));
    }
    prevDayOffset = dayOffset;

    const d = new Date(baseDate.getTime() + dayOffset * 86_400_000);
    const yyyy = d.getUTCFullYear();
    const mm = String(d.getUTCMonth() + 1).padStart(2, '0');
    const dd = String(d.getUTCDate()).padStart(2, '0');
    const dateStr = `${yyyy}-${mm}-${dd}`;

    const opp = opponents[(i * 7 + userTeamId.charCodeAt(0)) % opponents.length];
    const isHome = i % 2 === 0;
    let note = isB2B ? '背靠背第二夜 (B2B · 体能严峻)' : '常规赛';
    if (mm === '12' && dd === '25') note = '圣诞大战 · 全美黄金档';
    else if (mm === '02' && Number(dd) >= 3 && Number(dd) <= 6) note = '交易截止日前哨焦点战';
    else if (mm === '02' && Number(dd) >= 12 && Number(dd) <= 16) note = '全明星前收官战';
    else if (i === remainingGames - 1) note = '常规赛 82 场收官战';

    games.push({
      id: `g82-${startYear}-${userTeamId}-${i + 1}`,
      date: dateStr,
      homeTeamId: isHome ? userTeamId : opp,
      awayTeamId: isHome ? opp : userTeamId,
      status: 'upcoming',
      note,
      isBackToBack: isB2B,
    });
  }
  return games;
}

/**
 * 更新单场单季历史纪录簿（单场最高分/篮板/助攻）
 */
export function updateRecordsFromSim(
  records: LeagueRecords,
  sim: FullGameSimulation,
  date: string
): { records: LeagueRecords; brokenNews: LeagueNewsItem[] } {
  const next = structuredClone(records);
  const brokenNews: LeagueNewsItem[] = [];

  for (const line of Object.values(sim.finalBoxScore)) {
    if (line.pts > next.singleGamePts.value) {
      next.singleGamePts = { playerName: line.name, teamId: line.teamId, value: line.pts, date };
      brokenNews.push({
        id: `news-rec-pts-${Date.now()}-${line.playerId}`,
        date,
        category: 'record',
        headline: `史诗纪录！${line.name} 狂轰 ${line.pts} 分刷新本档单场得分纪录！`,
        detail: `${line.name} 全场轰下 ${line.pts} 分 ${line.reb} 篮板 ${line.ast} 助攻，改写王朝纪录簿！`,
      });
    }
    if (line.reb > next.singleGameReb.value) {
      next.singleGameReb = { playerName: line.name, teamId: line.teamId, value: line.reb, date };
    }
    if (line.ast > next.singleGameAst.value) {
      next.singleGameAst = { playerName: line.name, teamId: line.teamId, value: line.ast, date };
    }
  }
  return { records: next, brokenNews };
}

/**
 * 活联盟 AI 生态：29 支 AI 球队在交易截止日前自动撮合并完成真实合规交易！
 */
export function simulateAiLeagueTrades(
  league: LeagueState,
  mode: GameMode,
  maxDeals = 2
): { league: LeagueState; news: LeagueNewsItem[] } {
  let state = league;
  const news: LeagueNewsItem[] = [];
  const aiTeams = Object.values(state.teams).filter((t) => t.id !== state.userTeamId);
  const contenders = aiTeams.filter((t) => t.direction === 'contender' || t.direction === 'playoff');
  const rebuilders = aiTeams.filter((t) => t.direction === 'rebuild' || t.direction === 'retool');

  let completed = 0;
  const usedTeamIds = new Set<string>();
  const dateSalt = state.currentDate.charCodeAt(state.currentDate.length - 1) || 0;
  for (let i = 0; i < contenders.length && completed < maxDeals; i++) {
    const buyer = contenders[(i + dateSalt) % contenders.length];
    if (!buyer || usedTeamIds.has(buyer.id)) continue;

    const buyerFirst = state.picks.find(
      (pk) => pk.ownerTeamId === buyer.id && pk.year >= state.seasonYear && pk.round === 1
    );
    const buyerSecond = state.picks.find(
      (pk) => pk.ownerTeamId === buyer.id && pk.year >= state.seasonYear && pk.round === 2
    );

    let executedDeal = false;
    const sellerProbeCount = Math.min(rebuilders.length, 6);
    for (let sIdx = 0; sIdx < sellerProbeCount && !executedDeal; sIdx++) {
      const seller = rebuilders[(i * 3 + sIdx + state.seasonYear) % rebuilders.length];
      if (!seller || seller.id === buyer.id || usedTeamIds.has(seller.id)) continue;

      // 卖家严格筛选 25+ 岁非 NTC 非非卖品即战力老将（严禁重建队把 21 岁建队基石白送给争冠队！）
      const sellerTargets = Object.values(state.players)
        .filter(
          (p) =>
            p.teamId === seller.id &&
            p.age >= 25 &&
            !p.contract.noTradeClause &&
            !isPlayerUntouchable(p) &&
            p.ovr >= 78 &&
            p.ovr <= 88
        )
        .sort((a, b) => b.ovr - a.ovr)
        .slice(0, 3);

      for (const target of sellerTargets) {
        if (executedDeal) break;
        const buyerEligible = Object.values(state.players).filter(
          (p) =>
            p.teamId === buyer.id &&
            !p.contract.noTradeClause &&
            !isPlayerUntouchable(p) &&
            p.ovr < target.ovr
        );
        const singleCandidates = [...buyerEligible]
          .sort(
            (a, b) =>
              Math.abs(a.contract.currentSalary - target.contract.currentSalary) -
              Math.abs(b.contract.currentSalary - target.contract.currentSalary)
          )
          .slice(0, 3)
          .map((p) => [p]);

        // 构造 2 换 1 配平组合（用两份中小合同或年轻资产+配平合同打包换取即战力主力，仍严格走 validateTrade 校验！）
        const pairPool = [...buyerEligible]
          .sort((a, b) => b.contract.currentSalary - a.contract.currentSalary)
          .slice(0, 8);
        const rawPairs: Array<{ pair: Player[]; salGap: number }> = [];
        for (let aIdx = 0; aIdx < pairPool.length; aIdx++) {
          for (let bIdx = aIdx + 1; bIdx < pairPool.length; bIdx++) {
            const pA = pairPool[aIdx];
            const pB = pairPool[bIdx];
            const combinedSal = pA.contract.currentSalary + pB.contract.currentSalary;
            if (
              combinedSal >= target.contract.currentSalary * 0.72 &&
              combinedSal <= target.contract.currentSalary * 1.32
            ) {
              rawPairs.push({
                pair: [pA, pB],
                salGap: Math.abs(combinedSal - target.contract.currentSalary),
              });
            }
          }
        }
        const pairCandidates = rawPairs
          .sort((a, b) => a.salGap - b.salGap)
          .slice(0, 3)
          .map((x) => x.pair);

        // 对高阶即战力目标或奇偶轮次优先交错尝试 2-for-1 + 选秀权报价，丰富联盟真实交易形态
        const preferTwoForOne = target.ovr >= 81 || (i + sIdx) % 2 === 1;
        const playerPackages: Player[][] = [];
        const maxLen = Math.max(singleCandidates.length, pairCandidates.length);
        for (let k = 0; k < maxLen; k++) {
          if (preferTwoForOne) {
            if (pairCandidates[k]) playerPackages.push(pairCandidates[k]);
            if (singleCandidates[k]) playerPackages.push(singleCandidates[k]);
          } else {
            if (singleCandidates[k]) playerPackages.push(singleCandidates[k]);
            if (pairCandidates[k]) playerPackages.push(pairCandidates[k]);
          }
        }

        for (const playersOut of playerPackages) {
          if (executedDeal) break;
          const pickPackages = [
            buyerSecond ? [buyerSecond] : [],
            buyerFirst ? [buyerFirst] : [],
            buyerFirst && buyerSecond ? [buyerFirst, buyerSecond] : [],
            [],
          ];
          for (const picksOut of pickPackages) {
            const proposal: TradeProposal = {
              teams: [
                {
                  teamId: buyer.id,
                  playersOut: playersOut.map((p) => p.id),
                  picksOut,
                  cashOut: 0,
                },
                {
                  teamId: seller.id,
                  playersOut: [target.id],
                  picksOut: [],
                  cashOut: 0,
                },
              ],
            };
            const check = validateTrade(proposal, state, mode);
            if (!check.valid || !check.allAiAccepted) continue;
            const sellerSum = check.teamSummaries.find((s) => s.teamId === seller.id);
            const buyerSum = check.teamSummaries.find((s) => s.teamId === buyer.id);
            if (
              !sellerSum ||
              !buyerSum ||
              sellerSum.incomingValue < sellerSum.outgoingValue * 0.78 ||
              buyerSum.incomingValue < buyerSum.outgoingValue * 0.75
            ) {
              continue;
            }

            state = executeTrade(proposal, state, mode);
            completed++;
            usedTeamIds.add(buyer.id);
            usedTeamIds.add(seller.id);
            executedDeal = true;

            const outNames = playersOut.map((p) => p.name).join(' + ');
            const pickText =
              picksOut.length > 0
                ? ` + ${picksOut.map((pk) => `${pk.year}${pk.round === 1 ? '首轮' : '次轮'}签`).join(' + ')}`
                : '';
            const headline = `Shams 突发重磅：${buyer.name} 交易得到 ${target.name}（OVR ${target.ovr}）！`;
            const detail = `${buyer.city}${buyer.name} 送出 ${outNames}${pickText}，从 ${seller.city}${seller.name} 换回 ${target.name}，全力冲击季后赛！`;

            news.push({
              id: `news-aitrade-${Date.now()}-${completed}`,
              date: state.currentDate,
              category: 'ai-trade',
              headline,
              detail,
            });
            break;
          }
        }
      }
    }
  }

  if (news.length > 0) {
    state = {
      ...state,
      leagueNews: [...news, ...state.leagueNews].slice(0, 40),
      inbox: [
        {
          id: `inbox-aitrade-${Date.now()}`,
          date: state.currentDate,
          category: 'trade-offer' as const,
          title: news[0].headline,
          body: news[0].detail,
          read: false,
          resolved: true,
        },
        ...state.inbox,
      ].slice(0, 14),
    };
  }

  return { league: state, news };
}

/**
 * 评选本赛季 NBA 全明星 24 人东西部阵容，并更新球员全明星入选次数
 */
export function selectAllStarRosters(league: LeagueState): {
  rosters: AllStarRosters;
  players: Record<string, Player>;
  news: LeagueNewsItem;
} {
  const pickConf = (conf: 'East' | 'West') => {
    const confPlayers = Object.values(league.players).filter(
      (p) => league.teams[p.teamId]?.conference === conf
    );
    const activePlayers = confPlayers.filter((p) => p.stats.gp > 0);
    const pool = activePlayers.length >= 12 ? activePlayers : confPlayers;
    return pool
      .sort((a, b) => b.ovr * 1.3 + b.stats.ppg - (a.ovr * 1.3 + a.stats.ppg))
      .slice(0, 12);
  };

  const eastPlayers = pickConf('East');
  const westPlayers = pickConf('West');

  const nextPlayers = { ...league.players };
  for (const p of [...eastPlayers, ...westPlayers]) {
    nextPlayers[p.id] = {
      ...p,
      allStarAppearances: (p.allStarAppearances ?? 0) + 1,
    };
  }

  const rosters: AllStarRosters = {
    seasonLabel: league.capRules.seasonLabel,
    east: eastPlayers.map((p) => ({
      playerId: p.id,
      name: p.name,
      teamId: p.teamId,
      ovr: p.ovr,
      ppg: p.stats.ppg,
    })),
    west: westPlayers.map((p) => ({
      playerId: p.id,
      name: p.name,
      teamId: p.teamId,
      ovr: p.ovr,
      ppg: p.stats.ppg,
    })),
  };

  const news: LeagueNewsItem = {
    id: `news-allstar-${league.seasonYear}`,
    date: `${league.seasonYear}-02-15`,
    category: 'all-star',
    headline: `${league.capRules.seasonLabel} 全明星正赛 24 人名单揭晓！`,
    detail: `西部票王 ${westPlayers[0]?.name} 携手东部票王 ${eastPlayers[0]?.name} 领衔全明星周末！`,
  };

  return { rosters, players: nextPlayers, news };
}

const TIER_UPGRADE: Record<BadgeTier, BadgeTier> = {
  bronze: 'silver',
  silver: 'gold',
  gold: 'hof',
  hof: 'legend',
  legend: 'legend',
};

/**
 * 推进球队老将导师带教进度；满 100 时新星直接习得或升级对应 2K 徽章！
 */
export function advanceMentorships(
  team: Team,
  players: Record<string, Player>,
  deltaProgress: number
): { team: Team; players: Record<string, Player>; breakthroughs: string[] } {
  const nextPlayers = { ...players };
  const breakthroughs: string[] = [];

  const nextMentorships = team.mentorships.map((m) => {
    const mentor = nextPlayers[m.mentorId];
    const mentee = nextPlayers[m.menteeId];
    if (!mentor || !mentee || mentor.teamId !== team.id || mentee.teamId !== team.id) return m;
    // 校验导师确实持有目标徽章（规范 ID 比对），且学员若已满级 Legend 则不再重复循环弹假喜报！
    const targetCanon = resolveCanonicalBadgeId(m.targetBadgeId);
    if (!mentor.traits.some((t) => resolveCanonicalBadgeId(t.id) === targetCanon)) return m;
    const existingPre = mentee.traits.find((t) => resolveCanonicalBadgeId(t.id) === targetCanon);
    if (existingPre?.tier === 'legend') {
      return { ...m, progress: 100 };
    }

    const nextProgress = m.progress + deltaProgress;
    if (nextProgress >= 100) {
      if (existingPre) {
        const upgradedTier = TIER_UPGRADE[existingPre.tier];
        nextPlayers[mentee.id] = {
          ...mentee,
          traits: mentee.traits.map((t) =>
            resolveCanonicalBadgeId(t.id) === targetCanon ? { ...t, tier: upgradedTier } : t
          ),
        };
        breakthroughs.push(`${mentor.name} 指导成功！${mentee.name} 的「${existingPre.name}」徽章晋升为 ${upgradedTier.toUpperCase()}！`);
        return { ...m, progress: upgradedTier === 'legend' ? 100 : 0 };
      } else if (mentee.traits.length >= 28) {
        // 学员已达 2K27 28 枚徽章上限：优先升级一枚未满级现有徽章，避免吞掉新徽章并无限重播假喜报！
        const upgradeTarget = mentee.traits.find((t) => t.tier !== 'legend');
        if (upgradeTarget) {
          const upgradedTier = TIER_UPGRADE[upgradeTarget.tier];
          nextPlayers[mentee.id] = {
            ...mentee,
            traits: mentee.traits.map((t) =>
              t.id === upgradeTarget.id ? { ...t, tier: upgradedTier } : t
            ),
          };
          breakthroughs.push(`${mentor.name} 倾囊相授！${mentee.name} 徽章栏已满，顺势将「${upgradeTarget.name}」晋升至 ${upgradedTier.toUpperCase()}！`);
          return { ...m, progress: 0 };
        }
        return { ...m, progress: 100 };
      } else {
        const fresh = createBadge(targetCanon, 'bronze');
        if (fresh) {
          nextPlayers[mentee.id] = {
            ...mentee,
            traits: [...mentee.traits, fresh],
          };
          breakthroughs.push(`${mentor.name} 倾囊相授！${mentee.name} 习得全新徽章「${fresh.name}」！`);
        }
        return { ...m, progress: 0 };
      }
    }
    return { ...m, progress: nextProgress };
  });

  return {
    team: { ...team, mentorships: nextMentorships },
    players: nextPlayers,
    breakthroughs,
  };
}

/**
 * 评选赛季 All-NBA 最佳阵容（一阵 / 二阵 / 三阵）并写入球员履历
 * 严格执行最低出场数门槛（NBA 65 场折算 ≥ 45 场），杜绝赛季报销/未出场球员靠 OVR 入选最佳阵容！
 */
export function selectAllNbaTeams(league: LeagueState): {
  allNba: AllNbaRoster;
  players: Record<string, Player>;
} {
  const allPlayers = Object.values(league.players);
  const qualified = allPlayers.filter((p) => p.stats.gp >= 45);
  const eligible = qualified.length >= 15 ? qualified : allPlayers.filter((p) => p.stats.gp >= 1);
  const pool = eligible.length >= 15 ? eligible : allPlayers;

  const ranked = [...pool].sort((a, b) => {
    const tA = league.teams[a.teamId];
    const tB = league.teams[b.teamId];
    const wA = tA ? tA.wins / Math.max(1, tA.wins + tA.losses) : 0.5;
    const wB = tB ? tB.wins / Math.max(1, tB.wins + tB.losses) : 0.5;
    const sA = a.ovr * 1.4 + a.stats.ppg + a.stats.apg + a.stats.rpg * 0.7 + wA * 18;
    const sB = b.ovr * 1.4 + b.stats.ppg + b.stats.apg + b.stats.rpg * 0.7 + wB * 18;
    return sB - sA;
  });

  const toItem = (p: Player) => ({
    playerId: p.id,
    name: p.name,
    teamId: p.teamId,
    position: p.position,
    ovr: p.ovr,
    summary: `${p.stats.ppg}分 ${p.stats.rpg}板 ${p.stats.apg}助`,
  });

  const first = ranked.slice(0, 5);
  const second = ranked.slice(5, 10);
  const third = ranked.slice(10, 15);

  const nextPlayers = { ...league.players };
  for (const p of [...first, ...second, ...third]) {
    nextPlayers[p.id] = {
      ...p,
      allNbaSelections: (p.allNbaSelections ?? 0) + 1,
    };
  }

  return {
    allNba: {
      firstTeam: first.map(toItem),
      secondTeam: second.map(toItem),
      thirdTeam: third.map(toItem),
    },
    players: nextPlayers,
  };
}

/**
 * 推进常规赛 N 天（或快进至交易截止日 / 全明星周末），逐场模拟用户赛程 + 同步 29 队战绩 + 触发 AI 互交易 & 买断市场！
 */
export function advanceLeagueByTargetDate(
  league: LeagueState,
  targetDateStr: string,
  mode: GameMode,
  onProgress?: (pct: number, label: string) => void
): { league: LeagueState; gamesSimulated: number; summary: string } {
  if (league.phase !== 'REGULAR_SEASON') {
    return { league, gamesSimulated: 0, summary: '当前不在常规赛阶段。' };
  }

  const totalUpcomingLeft = league.schedule.filter((g) => g.status === 'upcoming').length;
  const userT = league.teams[league.userTeamId];
  if (totalUpcomingLeft === 0 || (userT && userT.wins + userT.losses >= 82)) {
    return {
      league,
      gamesSimulated: 0,
      summary: '常规赛 82 场已全部收官！请点击「直通季后赛」进入附加赛与季后赛！',
    };
  }

  // 常规赛推进日期严格封顶于次年 4 月 16 日，绝不溢出到 6–7 月
  const regularSeasonCapDate = `${league.seasonYear}-04-16`;
  const effectiveTargetDate =
    targetDateStr > regularSeasonCapDate ? regularSeasonCapDate : targetDateStr;

  let state = league;
  let gamesSimulated = 0;
  let userWins = 0;
  let userLosses = 0;

  const upcomingInRange = state.schedule.filter(
    (g) => g.status === 'upcoming' && g.date <= effectiveTargetDate
  );

  if (onProgress) {
    onProgress(
      8,
      upcomingInRange.length > 0
        ? `准备推进至 ${effectiveTargetDate}（共 ${upcomingInRange.length} 场主队赛程）...`
        : `正在推进赛程日期至 ${effectiveTargetDate}...`
    );
  }

  let nextPlayers = { ...state.players };
  const nextTeams = { ...state.teams };
  let nextRecords = state.records;
  let nextAllTimeLedger =
    state.allTimeCareerStats && Object.keys(state.allTimeCareerStats).length > 0
      ? state.allTimeCareerStats
      : buildInitialAllTimeCareerStats(state.players, state.seasonYear);
  const addedNews: LeagueNewsItem[] = [];
  const simulatedGameMap = new Map<string, ScheduledGame>();
  const startDate = state.currentDate;
  const weekHighlights: string[] = [];
  const weekInjuries: string[] = [];
  const mentorshipBreakthroughs: string[] = [];
  let prevGameDate = state.currentDate;

  for (const g of upcomingInRange) {
    const home = nextTeams[g.homeTeamId];
    const away = nextTeams[g.awayTeamId];
    if (!home || !away) continue;

    // 赛程间隔休整日体能恢复：两场比赛之间每间隔 1 个完整休息日，两队球员自然恢复 5 点体能（下限 4%），杜绝按周推进主力必锁死 90% 疲劳！
    const restDays = Math.max(0, daysBetweenDates(prevGameDate, g.date) - 1);
    if (restDays > 0) {
      const recovery = restDays * 5;
      for (const [pid, player] of Object.entries(nextPlayers)) {
        if (player.teamId !== home.id && player.teamId !== away.id) continue;
        if (player.fatigue > 4) {
          nextPlayers[pid] = {
            ...player,
            fatigue: Math.max(4, player.fatigue - recovery),
          };
        }
      }
    }
    prevGameDate = g.date;

    // 若已满 82 场不再超额累加战绩
    const homeRoster = Object.values(nextPlayers).filter((p) => p.teamId === home.id);
    const awayRoster = Object.values(nextPlayers).filter((p) => p.teamId === away.id);

    const sim = simulateFullGame(
      g.id,
      home,
      away,
      homeRoster,
      awayRoster,
      (state.seasonYear * 997 + gamesSimulated * 131 + g.id.length * 17) % 100000,
      undefined,
      state.seasonYear,
      { skipEvents: true }
    );

    const homeWon = sim.homeScore > sim.awayScore;
    if (home.wins + home.losses < 82 && away.wins + away.losses < 82) {
      nextTeams[home.id] = {
        ...home,
        wins: home.wins + (homeWon ? 1 : 0),
        losses: home.losses + (homeWon ? 0 : 1),
      };
      nextTeams[away.id] = {
        ...away,
        wins: away.wins + (homeWon ? 0 : 1),
        losses: away.losses + (homeWon ? 1 : 0),
      };
    }

    const userWon =
      (g.homeTeamId === state.userTeamId && homeWon) ||
      (g.awayTeamId === state.userTeamId && !homeWon);
    if (userWon) userWins++;
    else userLosses++;

    accumulateBoxScoreToSeasonStatsMutable(nextPlayers, sim.finalBoxScore);
    const newInjuryMap = new Map(sim.newInjuries.map((item) => [item.playerId, item.injury]));
    // 1) 将本场新伤病真正落地到球员对象；2) 递减主客两队现有伤病剩余场次直至康复；3) 写入疲劳
    for (const [pid, player] of Object.entries(nextPlayers)) {
      if (player.teamId !== home.id && player.teamId !== away.id) continue;
      let nextInjury = player.injury;
      if (newInjuryMap.has(pid)) {
        nextInjury = newInjuryMap.get(pid) ?? null;
      } else if (nextInjury) {
        const left = nextInjury.gamesRemaining - 1;
        nextInjury = left <= 0 ? null : { ...nextInjury, gamesRemaining: left };
      }
      const b2bExtra = g.isBackToBack ? 5 : 0;
      const nextFatigue =
        sim.fatigueUpdates[pid] !== undefined
          ? Math.min(95, sim.fatigueUpdates[pid] + b2bExtra)
          : Math.max(4, player.fatigue - 8);
      if (nextInjury !== player.injury || nextFatigue !== player.fatigue) {
        nextPlayers[pid] = { ...player, fatigue: nextFatigue, injury: nextInjury };
      }
    }
    const recCheck = updateRecordsFromSim(nextRecords, sim, g.date);
    nextRecords = recCheck.records;
    addedNews.push(...recCheck.brokenNews);
    const allTimeCheck = accumulateAllTimeCareerStats(
      { players: nextPlayers, seasonYear: state.seasonYear, allTimeCareerStats: nextAllTimeLedger },
      sim,
      g.date
    );
    nextAllTimeLedger = allTimeCheck.nextLedger;
    addedNews.push(...allTimeCheck.milestoneNews);

    weekHighlights.push(
      `${g.date} ${away.name} ${sim.awayScore}-${sim.homeScore} ${home.name}（MVP ${sim.mvp.name} ${sim.mvp.pts}分）`
    );
    for (const inj of sim.newInjuries) {
      if (inj.teamId === state.userTeamId) {
        weekInjuries.push(`${inj.playerName} 遭遇${inj.injury.type}（休战 ${inj.injury.gamesRemaining} 场）`);
      }
    }

    if (g.homeTeamId === state.userTeamId || g.awayTeamId === state.userTeamId) {
      const userMent = advanceMentorships(nextTeams[state.userTeamId], nextPlayers, 5);
      nextTeams[state.userTeamId] = userMent.team;
      nextPlayers = userMent.players;
      mentorshipBreakthroughs.push(...userMent.breakthroughs);
    }

    simulatedGameMap.set(g.id, {
      ...g,
      status: 'final',
      homeScore: sim.homeScore,
      awayScore: sim.awayScore,
      note: `MVP: ${sim.mvp.name} (${sim.mvp.pts}分${sim.mvp.reb}板${sim.mvp.ast}助)`,
    });
    gamesSimulated++;
    if (onProgress && upcomingInRange.length > 0) {
      const pct = Math.min(65, 10 + Math.round((gamesSimulated / upcomingInRange.length) * 55));
      onProgress(pct, `正在推进常规赛（${gamesSimulated}/${upcomingInRange.length} 场 · ${g.date}）...`);
    }
  }

  // 同步其他 29 支 AI 球队在相同日期跨度内真实两两对打（全联盟总胜负严格守恒 + 真实 AI Box Score！）
  let syncedTeams = nextTeams;
  if (gamesSimulated > 0) {
    const userTeam = syncedTeams[state.userTeamId];
    const targetGp = Math.min(82, userTeam.wins + userTeam.losses);
    onProgress?.(68, '正在同步全联盟 29 支 AI 球队战绩与数据...');
    const aiSync = simulateConservingAiMatchups(
      syncedTeams,
      nextPlayers,
      state.userTeamId,
      targetGp,
      state.seasonYear * 1009 + targetGp * 37,
      state.seasonYear,
      nextAllTimeLedger,
      onProgress
        ? (done, total) => {
            const ratio = total > 0 ? Math.min(1, done / total) : 1;
            const pct = 70 + Math.round(ratio * 22);
            onProgress(pct, `正在同步全联盟 AI 对阵（${Math.min(done, total)}/${total} 场）...`);
          }
        : undefined
    );
    syncedTeams = aiSync.teams;
    nextPlayers = aiSync.players;
    if (aiSync.allTimeCareerStats) {
      nextAllTimeLedger = aiSync.allTimeCareerStats;
    }
  }
  onProgress?.(95, '正在结算全明星、AI 交易与买断市场...');

  const nextSchedule = state.schedule.map((g) => simulatedGameMap.get(g.id) ?? g);
  const newDate = effectiveTargetDate > state.currentDate ? effectiveTargetDate : state.currentDate;

  // 解冻签约满 30 天的新签约自由球员
  for (const [pid, pl] of Object.entries(nextPlayers)) {
    if (pl.contract.signedRecently && pl.contract.signedDate) {
      if (daysBetweenDates(pl.contract.signedDate, newDate) >= 30) {
        nextPlayers[pid] = {
          ...pl,
          contract: { ...pl.contract, signedRecently: false },
        };
      }
    }
  }

  const nextInbox =
    mentorshipBreakthroughs.length > 0
      ? [
          {
            id: `inbox-ment-${Date.now()}`,
            date: newDate,
            category: 'mentorship' as const,
            title: `导师传承突破！${mentorshipBreakthroughs[0].slice(0, 26)}`,
            body: mentorshipBreakthroughs.join('；'),
            read: false,
            resolved: true,
          },
          ...state.inbox,
        ].slice(0, 14)
      : state.inbox;

  state = {
    ...state,
    currentDate: newDate,
    teams: syncedTeams,
    players: nextPlayers,
    schedule: nextSchedule,
    records: nextRecords,
    allTimeCareerStats: nextAllTimeLedger,
    inbox: nextInbox,
    leagueNews: [...addedNews, ...state.leagueNews].slice(0, 40),
  };

  // 跨过全明星日期（2月15日）自动评选全明星 24 人
  const allStarDate = `${state.seasonYear}-02-15`;
  if (!state.allStarRosters && newDate >= allStarDate) {
    const asg = selectAllStarRosters(state);
    state = {
      ...state,
      allStarRosters: asg.rosters,
      players: asg.players,
      leagueNews: [asg.news, ...state.leagueNews].slice(0, 40),
    };
  }

  // 在交易截止日前（或推进 ≥ 3 场时），让 AI 联盟发生 1 笔真实大交易并补充买断市场老将
  const aiTradeHeadlines: string[] = [];
  if (gamesSimulated >= 2 && newDate <= state.tradeDeadlineDate) {
    const aiRes = simulateAiLeagueTrades(state, mode, 1);
    state = aiRes.league;
    aiTradeHeadlines.push(...aiRes.news.map((n) => n.headline));
  }

  // 交易截止日后自动开放赛季中买断市场（Buyout Market：每季严格仅生成一次，绝不签空后无限重生克隆！）
  if (newDate >= state.tradeDeadlineDate && !state.buyoutMarketOpened) {
    const buyouts = generateDefaultBuyoutPool(state);
    state = {
      ...state,
      buyoutMarketOpened: true,
      buyoutPool: buyouts.length > 0 ? [...state.buyoutPool, ...buyouts] : state.buyoutPool,
      leagueNews:
        buyouts.length > 0
          ? [
              {
                id: `news-buyout-${state.seasonYear}`,
                date: newDate,
                category: 'buyout' as const,
                headline: `买断市场开启！${buyouts.map((b) => b.name).join('、')} 达成买断成为自由身`,
                detail: '季后赛冲刺期老将买断池已开放，可在「选秀/自由市场」以底薪签下争冠拼图！',
              },
              ...state.leagueNews,
            ].slice(0, 40)
          : state.leagueNews,
    };
  }

  const lastWeekRecap: SimWeekRecap | null =
    gamesSimulated > 0
      ? {
          dateRange: `${startDate} → ${newDate}`,
          gamesPlayed: gamesSimulated,
          wins: userWins,
          losses: userLosses,
          highlights: weekHighlights.slice(0, 4),
          injuries: weekInjuries.slice(0, 3),
          aiTrades: aiTradeHeadlines,
        }
      : state.lastWeekRecap;

  // 随赛程推进自然恢复各 AI 球队的交易谈判耐心，并在冷静期满后自动解除锁止
  const elapsedCalDays = Math.max(0, daysBetweenDates(startDate, newDate));
  if (elapsedCalDays > 0) {
    const patienceRecover = elapsedCalDays * 4;
    let teamsChanged = false;
    const recoveredTeams = { ...state.teams };
    for (const [tid, tm] of Object.entries(recoveredTeams)) {
      const curPat = tm.tradePatience ?? 100;
      const cooldownExpired = Boolean(tm.tradeCooldownUntil && newDate >= tm.tradeCooldownUntil);
      if (curPat < 100 || cooldownExpired) {
        recoveredTeams[tid] = {
          ...tm,
          tradePatience: cooldownExpired ? Math.max(60, Math.min(100, curPat + patienceRecover)) : Math.min(100, curPat + patienceRecover),
          tradeCooldownUntil: cooldownExpired ? undefined : tm.tradeCooldownUntil,
        };
        teamsChanged = true;
      }
    }
    if (teamsChanged) {
      state = { ...state, teams: recoveredTeams };
    }
  }

  state = { ...state, lastWeekRecap };

  return {
    league: state,
    gamesSimulated,
    summary:
      gamesSimulated > 0
        ? `推进至 ${newDate}：模拟 ${gamesSimulated} 场（本队 ${userWins}胜-${userLosses}负）`
        : `日期推进至 ${newDate}（区间内无主队赛程）`,
  };
}

export function generateDefaultBuyoutPool(leagueOrYear: LeagueState | number): BuyoutCandidate[] {
  const isLeague = typeof leagueOrYear !== 'number';
  const seasonYear = isLeague ? leagueOrYear.seasonYear : leagueOrYear;
  const occupiedNames = new Set<string>(
    isLeague
      ? [
          ...Object.values(leagueOrYear.players).map((p) => p.name),
          ...Object.values(leagueOrYear.players).map((p) => p.englishName.toLowerCase()),
          ...(leagueOrYear.hallOfFame ?? []).map((h) => h.name),
          ...(leagueOrYear.hallOfFame ?? []).map((h) => h.englishName.toLowerCase()),
          ...(leagueOrYear.buyoutPool ?? []).map((b) => b.englishName.toLowerCase()),
        ]
      : []
  );

  // 历史年代（< 2026）使用复古老将买断池，绝不让 2026 现代球员（米尔斯/乐福/克雷格）穿越到 1984/1991！
  const rawPool: BuyoutCandidate[] =
    seasonYear < 2026
      ? [
          {
            id: `buyout-${seasonYear}-1`,
            name: '迈克尔·布鲁克斯',
            englishName: `Michael Brooks ${seasonYear}`,
            position: 'PF',
            age: 34,
            ovr: 76,
            pot: 76,
            archetype: '硬朗中投篮板蓝领',
            waivedByTeamId: 'UTA',
            ratings: { finishing: 77, shooting: 79, playmaking: 70, defense: 77, rebounding: 82, athleticism: 73 },
            traitIds: ['glass_cleaner', 'locker_leader'],
          },
          {
            id: `buyout-${seasonYear}-2`,
            name: '布莱恩·泰勒',
            englishName: `Brian Taylor ${seasonYear}`,
            position: 'PG',
            age: 35,
            ovr: 76,
            pot: 76,
            archetype: '经典防守型老将控卫',
            waivedByTeamId: 'CHA',
            ratings: { finishing: 73, shooting: 82, playmaking: 81, defense: 80, rebounding: 58, athleticism: 72 },
            traitIds: ['lockdown', 'floor_general'],
          },
          {
            id: `buyout-${seasonYear}-3`,
            name: '肯·诺曼',
            englishName: `Ken Norman ${seasonYear}`,
            position: 'SF',
            age: 34,
            ovr: 76,
            pot: 76,
            archetype: '强硬季后赛轮换侧翼',
            waivedByTeamId: 'WAS',
            ratings: { finishing: 78, shooting: 78, playmaking: 71, defense: 78, rebounding: 77, athleticism: 75 },
            traitIds: ['three_and_d'],
          },
        ]
      : [
          {
            id: `buyout-${seasonYear}-1`,
            name: '帕蒂·米尔斯',
            englishName: 'Patty Mills',
            position: 'PG',
            age: 37,
            ovr: 76,
            pot: 76,
            archetype: '冠军经验替补冷血射手',
            waivedByTeamId: 'UTA',
            ratings: { finishing: 72, shooting: 88, playmaking: 78, defense: 71, rebounding: 56, athleticism: 70 },
            traitIds: ['set_shot', 'clutch'],
          },
          {
            id: `buyout-${seasonYear}-2`,
            name: '凯文·乐福',
            englishName: 'Kevin Love',
            position: 'PF',
            age: 37,
            ovr: 77,
            pot: 77,
            archetype: '空间四号位长传篮板手',
            waivedByTeamId: 'CHA',
            ratings: { finishing: 74, shooting: 85, playmaking: 78, defense: 70, rebounding: 86, athleticism: 63 },
            traitIds: ['glass_cleaner', 'set_shot', 'locker_leader'],
          },
          {
            id: `buyout-${seasonYear}-3`,
            name: '托里·克雷格',
            englishName: 'Torrey Craig',
            position: 'SF',
            age: 35,
            ovr: 76,
            pot: 76,
            archetype: '强硬 3D 季后赛侧翼拼图',
            waivedByTeamId: 'WAS',
            ratings: { finishing: 75, shooting: 79, playmaking: 68, defense: 83, rebounding: 78, athleticism: 75 },
            traitIds: ['three_and_d', 'lockdown'],
          },
        ];

  return rawPool.filter(
    (b) => !occupiedNames.has(b.name) && !occupiedNames.has(b.englishName.toLowerCase())
  );
}

/**
 * 自由市场多队竞价评估 + AI 休赛期抢人推进（覆盖全部签约方式：cap-space / full-mle / taxpayer-mle / room-mle / bae / vet-min）
 */
export function evaluateFreeAgentCompetition(
  league: LeagueState,
  candidate: FreeAgentCandidate,
  method: SigningMethod,
  customOfferSalary?: number
): { accepted: boolean; reason: string; competitorName?: string } {
  const cba = evaluateFreeAgentSigning(league, candidate, method, customOfferSalary);
  if (!cba.ok) {
    return { accepted: false, reason: cba.reason ?? '不符合 CBA 签约规则' };
  }
  if (candidate.isRFA && candidate.formerTeamId === league.userTeamId && method === 'bird-rights') {
    return { accepted: true, reason: '本队行使受限制自由球员匹配权，球员必须留队！' };
  }

  const team = league.teams[league.userTeamId];
  const gamesPlayed = team.wins + team.losses;
  const directionBaseWinPct: Record<Team['direction'], number> = {
    contender: 0.68,
    playoff: 0.54,
    retool: 0.42,
    rebuild: 0.25,
  };
  const winPct = gamesPlayed > 0 ? team.wins / gamesPlayed : directionBaseWinPct[team.direction] ?? 0.5;

  // 市场公允身价对比：防止利用压价或低额特例在球队契合度极差时强行低价抄底球星
  const fairShare = Math.min(0.32, Math.max(0.04, 0.05 + ((candidate.ovr - 74) / 25) * 0.27));
  const fairMarketSalary = Math.max(
    getVetMinSalary(league.capRules),
    Math.round((league.capRules.salaryCap * fairShare) / 10_000) * 10_000
  );
  const askRatio = cba.effectiveSalary / Math.max(1, candidate.askingSalary);
  const marketRatio = cba.effectiveSalary / Math.max(1, fairMarketSalary);
  const effectiveSalaryRatio = Math.min(askRatio, Math.max(askRatio * 0.9, marketRatio));

  // 阵容位置契合度与争冠方向契合度
  const teamRoster = Object.values(league.players).filter(
    (p) => p.teamId === team.id && p.id !== candidate.sourcePlayerId
  );
  const betterAtPos = teamRoster.filter(
    (p) => p.position === candidate.position && p.ovr >= candidate.ovr
  ).length;
  const roleFitMod = betterAtPos >= 2 ? -12 : betterAtPos === 0 ? 6 : 0;
  const directionFitMod =
    candidate.age >= 31 && candidate.ovr >= 78 && team.direction === 'rebuild'
      ? -10
      : team.direction === 'contender'
        ? 6
        : 0;

  // 吸引力评分 = 薪资诚意 + 争冠前景 + 球队化学反应 + 位置空间 + 建队方向契合
  const appeal =
    Math.min(1.35, effectiveSalaryRatio) * 55 +
    winPct * 24 +
    (team.chemistry / 100) * 15 +
    roleFitMod +
    directionFitMod;
  const threshold = candidate.ovr >= 82 ? 72 : 62;

  const isLowballOffer = marketRatio < 0.72 || askRatio < 0.85;
  const shouldEvaluateRejection =
    method !== 'bird-rights' && (candidate.ovr >= 78 || isLowballOffer);

  if (shouldEvaluateRejection && appeal < threshold) {
    const rival = Object.values(league.teams)
      .filter((t) => t.id !== league.userTeamId && t.direction === 'contender')
      .sort((a, b) => b.wins - a.wins)[0];
    const reasonDetail = isLowballOffer
      ? `当前报价远低于其市场公允身价（约 ${formatMoney(fairMarketSalary)}），`
      : betterAtPos >= 2
        ? `队内 ${candidate.position} 位置竞争过于拥挤且`
        : '';
    return {
      accepted: false,
      competitorName: rival?.name,
      reason: `${candidate.name} ${reasonDetail}更倾向加盟争冠更具优势或出场定位更清晰的球队（${rival?.name ?? '争冠对手'} 正在竞价），建议提高报价或改善球队契合度。`,
    };
  }
  return { accepted: true, reason: '报价与争冠前景打动球员团队，同意签约！' };
}

/**
 * 推进休赛期自由市场一天：AI 球队严格按真实薪资空间/中产特例/硬帽 + 位置需求竞价签约（绝不越线硬塞、绝不失忆克隆！）
 */
export function advanceAiFreeAgencyDay(league: LeagueState): {
  league: LeagueState;
  signedCount: number;
  summary: string;
} {
  // 严格限制仅在休赛期自由市场窗口运行，严禁常规赛/季后赛/冻结期让 AI 免费挖走现役球员！
  if (
    league.phase !== 'NBA_DRAFT' &&
    league.phase !== 'OPTIONS_AND_QO' &&
    league.phase !== 'FREE_AGENCY'
  ) {
    return {
      league,
      signedCount: 0,
      summary: '当前处于非休赛期阶段，自由市场 AI 竞价窗口未开放（请于休赛期推进自由市场）。',
    };
  }
  if (league.freeAgents.length === 0) {
    return { league, signedCount: 0, summary: '当前自由球员池已无待签球员。' };
  }
  const unresolvedOptionIds = new Set(
    league.pendingOptions.filter((o) => !o.resolved).map((o) => o.playerId)
  );
  const nonRfaPool = league.freeAgents.filter(
    (f) => !f.isRFA && !(f.sourcePlayerId && unresolvedOptionIds.has(f.sourcePlayerId))
  );
  if (nonRfaPool.length === 0) {
    return { league, signedCount: 0, summary: '仅剩本队 RFA 或待决合同选项球员，请先在选秀/选项区处理。' };
  }

  let nextPlayers = { ...league.players };
  const nextTeams = { ...league.teams };
  let remainingFa = [...league.freeAgents];
  const resolvedOptionPlayerIds = new Set<string>();
  const clearDuoOnLeave = (pid: string, newTeamId: string | null) => {
    const p = nextPlayers[pid];
    if (!p?.dynamicDuoWith) return;
    const partner = nextPlayers[p.dynamicDuoWith];
    if (partner && partner.teamId !== newTeamId) {
      nextPlayers[partner.id] = {
        ...partner,
        dynamicDuoWith: undefined,
        dynamicDuoName: undefined,
      };
    }
  };
  const addedNews: LeagueNewsItem[] = [];
  const vetMin = getVetMinSalary(league.capRules);
  const vetMinMaxAsk = Math.round(league.capRules.salaryCap * 0.042);

  type AiSignMethod = 'cap-space' | 'bird-rights' | 'full-mle' | 'taxpayer-mle' | 'room-mle' | 'bae' | 'vet-min';
  const findEligibleAiBidder = (
    fa: FreeAgentCandidate
  ): { team: Team; method: AiSignMethod; salary: number; waivePlayerId?: string } | null => {
    const tempLeague = { ...league, teams: nextTeams, players: nextPlayers };
    const candidates: Array<{
      team: Team;
      method: AiSignMethod;
      salary: number;
      needScore: number;
      waivePlayerId?: string;
    }> = [];

    for (const t of Object.values(nextTeams)) {
      if (t.id === league.userTeamId) continue;
      const roster = Object.values(nextPlayers).filter((p) => p.teamId === t.id);
      const isResigningOwn =
        Boolean(fa.sourcePlayerId && nextPlayers[fa.sourcePlayerId]?.teamId === t.id);

      // 满编 18 人球队仅当新援明显强于队尾非应届新秀 (+4 OVR) 时才允许腾位裁员签约，并精确计入裁员净薪资变化（扣除被裁年薪 + 加上新增年死钱）
      let waivePlayerId: string | undefined;
      let waivePayrollDelta = 0;
      if (!isResigningOwn && roster.length >= 18) {
        const worstBench = roster
          .filter((p) => !p.id.startsWith(`rookie-${league.seasonYear}-`))
          .sort((a, b) => a.ovr - b.ovr)[0];
        if (!worstBench || fa.ovr < worstBench.ovr + 4) continue;
        waivePlayerId = worstBench.id;
        const totalGuarantee = worstBench.contract.annualSalaries.reduce((s, v) => s + v, 0);
        const annualDead = Math.round(totalGuarantee / Math.max(1, worstBench.contract.yearsRemaining));
        waivePayrollDelta = annualDead - worstBench.contract.currentSalary;
      }

      const rawPayroll = getTeamPayroll(t.id, tempLeague);
      const existingSelfSalary = isResigningOwn && fa.sourcePlayerId
        ? nextPlayers[fa.sourcePlayerId].contract.currentSalary
        : 0;
      const payroll = Math.max(0, rawPayroll - existingSelfSalary + waivePayrollDelta);
      const tier = getCapTier(payroll, league.capRules);
      const capSpace = Math.max(0, league.capRules.salaryCap - payroll);

      let method: AiSignMethod | null = null;
      let salary = fa.askingSalary;

      const eraDoubleApron = getEraRulesProfile(league.seasonYear).doubleApronCba;
      // 1. 母队伯德权续约（允许帽上续回本队到期核心，遵守现代硬帽约束）
      const canUseBird =
        fa.formerTeamId === t.id &&
        fa.ovr >= 78 &&
        (!eraDoubleApron || !t.hardCappedAtFirstApron || payroll + fa.askingSalary <= league.capRules.firstApron) &&
        (!eraDoubleApron || payroll + fa.askingSalary <= league.capRules.secondApron * 1.15);

      if (capSpace >= fa.askingSalary) {
        method = 'cap-space';
      } else if (canUseBird) {
        method = 'bird-rights';
      } else if (
        fa.askingSalary <= t.exceptions.fullMleRemaining &&
        (!eraDoubleApron || payroll + fa.askingSalary <= league.capRules.firstApron)
      ) {
        method = 'full-mle';
      } else if (
        (!eraDoubleApron || (tier !== 'first-apron' && tier !== 'second-apron')) &&
        fa.askingSalary <= t.exceptions.roomMleRemaining &&
        payroll + fa.askingSalary <= league.capRules.salaryCap + league.capRules.roomMle &&
        (!eraDoubleApron || payroll + fa.askingSalary <= league.capRules.firstApron)
      ) {
        method = 'room-mle';
      } else if (
        (!eraDoubleApron || tier !== 'second-apron') &&
        (!eraDoubleApron || !t.hardCappedAtFirstApron || payroll + fa.askingSalary <= league.capRules.firstApron) &&
        fa.askingSalary <= t.exceptions.taxpayerMleRemaining &&
        (!eraDoubleApron || payroll + fa.askingSalary <= league.capRules.secondApron)
      ) {
        method = 'taxpayer-mle';
      } else if (
        t.exceptions.baeAvailable &&
        fa.askingSalary <= league.capRules.bae &&
        (!eraDoubleApron || payroll + fa.askingSalary <= league.capRules.firstApron)
      ) {
        method = 'bae';
      } else if (
        fa.askingSalary <= vetMinMaxAsk &&
        (!eraDoubleApron || !t.hardCappedAtFirstApron || payroll + vetMin <= league.capRules.firstApron)
      ) {
        method = 'vet-min';
        salary = vetMin;
      }

      if (!method) continue;

      const bestAtPos = roster
        .filter((p) => p.position === fa.position)
        .reduce((m, p) => Math.max(m, p.ovr), 0);
      const posNeed = Math.max(0, fa.ovr - bestAtPos) * 2.5 + (bestAtPos < 80 ? 12 : 0);
      const homeLoyalty = fa.formerTeamId === t.id ? 10 : 0;
      const directionBonus =
        t.direction === 'contender' && fa.ovr >= 78
          ? 14
          : t.direction === 'rebuild' && fa.age <= 26
            ? 12
            : 4;
      candidates.push({
        team: t,
        method,
        salary,
        needScore: posNeed + directionBonus + homeLoyalty + t.wins * 0.15 - (waivePlayerId ? 8 : 0),
        waivePlayerId,
      });
    }

    candidates.sort((a, b) => b.needScore - a.needScore);
    return candidates[0] ?? null;
  };

  // 遍历所有待签非 RFA 球员，直到当天成功达成 2 笔签约（杜绝前 2 名顶薪球星无人能签直接卡死全场！）
  for (let i = 0; i < nonRfaPool.length && addedNews.length < 2; i++) {
    const fa = nonRfaPool[i];
    const bid = findEligibleAiBidder(fa);
    if (!bid) continue;

    let dest = nextTeams[bid.team.id];
    const maxYearsForMethod = SIGNING_METHOD_META[bid.method].maxYears;
    const contractYears = Math.max(1, Math.min(fa.yearsDesired, maxYearsForMethod));
    const sourcePid =
      fa.sourcePlayerId ??
      (fa.id.startsWith('fa-exp-') ? fa.id.replace(/^fa-exp-\d+-/, '') : undefined);
    const existingOrig = (sourcePid ? nextPlayers[sourcePid] : undefined) ?? fa.archivedProfile;
    let formerTid: string | null = null;

    if (existingOrig) {
      if (nextPlayers[existingOrig.id] && existingOrig.teamId !== dest.id) {
        // 保护原母队 8 人参赛底线，避免 AI 挖角把某队挖穿至 < 8 人
        const formerCount = Object.values(nextPlayers).filter(
          (p) => p.teamId === existingOrig.teamId
        ).length;
        if (formerCount <= 8) continue;
        formerTid = existingOrig.teamId;
      }
      // 若需腾出满编 18 人名单，先真实裁掉队尾球员并计入死钱
      if (bid.waivePlayerId && nextPlayers[bid.waivePlayerId]) {
        const waived = nextPlayers[bid.waivePlayerId];
        clearDuoOnLeave(waived.id, null);
        resolvedOptionPlayerIds.add(waived.id);
        delete nextPlayers[bid.waivePlayerId];
        remainingFa = remainingFa.filter((f) => f.sourcePlayerId !== waived.id);
        const totalGuarantee = waived.contract.annualSalaries.reduce((s, v) => s + v, 0);
        const annualDead = Math.round(totalGuarantee / Math.max(1, waived.contract.yearsRemaining));
        const sched = [...(dest.deadCapSchedule ?? [])];
        for (let k = 0; k < Math.max(1, waived.contract.yearsRemaining); k++) {
          sched[k] = (sched[k] ?? 0) + annualDead;
        }
        dest = { ...dest, deadCapTotal: (dest.deadCapTotal ?? 0) + annualDead, deadCapSchedule: sched };
      }
      if (existingOrig.teamId !== dest.id) {
        clearDuoOnLeave(existingOrig.id, dest.id);
      }
      resolvedOptionPlayerIds.add(existingOrig.id);
      nextPlayers[existingOrig.id] = {
        ...existingOrig,
        teamId: dest.id,
        dynamicDuoWith:
          existingOrig.dynamicDuoWith && nextPlayers[existingOrig.dynamicDuoWith]?.teamId === dest.id
            ? existingOrig.dynamicDuoWith
            : undefined,
        dynamicDuoName:
          existingOrig.dynamicDuoWith && nextPlayers[existingOrig.dynamicDuoWith]?.teamId === dest.id
            ? existingOrig.dynamicDuoName
            : undefined,
        morale: Math.min(100, Math.max(82, existingOrig.morale + 5)),
        contract: {
          currentSalary: bid.salary,
          yearsRemaining: contractYears,
          annualSalaries: Array.from({ length: contractYears }, (_, k) =>
            Math.round(bid.salary * Math.pow(1.05, k))
          ),
          birdRights: dest.id === fa.formerTeamId ? 'full' : 'none',
          signedRecently: true,
          signedDate: league.currentDate,
          playerOption: false,
          teamOption: false,
          isRFA: false,
          noTradeClause: false,
          isOneYearBirdConsent: false,
          tradeKickerPct: 0,
        },
      };
    } else {
      if (bid.waivePlayerId && nextPlayers[bid.waivePlayerId]) {
        const waived = nextPlayers[bid.waivePlayerId];
        clearDuoOnLeave(waived.id, null);
        resolvedOptionPlayerIds.add(waived.id);
        delete nextPlayers[bid.waivePlayerId];
        remainingFa = remainingFa.filter((f) => f.sourcePlayerId !== waived.id);
        const totalGuarantee = waived.contract.annualSalaries.reduce((s, v) => s + v, 0);
        const annualDead = Math.round(totalGuarantee / Math.max(1, waived.contract.yearsRemaining));
        const sched = [...(dest.deadCapSchedule ?? [])];
        for (let k = 0; k < Math.max(1, waived.contract.yearsRemaining); k++) {
          sched[k] = (sched[k] ?? 0) + annualDead;
        }
        dest = { ...dest, deadCapTotal: (dest.deadCapTotal ?? 0) + annualDead, deadCapSchedule: sched };
      }
      const signedId = `ai-fa-${league.seasonYear}-${fa.id}`;
      const usedDestJerseys = new Set([
        ...Object.values(nextPlayers)
          .filter((p) => p.teamId === dest.id)
          .map((p) => p.jersey),
        ...(dest.retiredJerseys ?? []).map((r) => r.jersey),
      ]);
      let aiJersey = 20 + ((i * 7 + fa.age) % 50);
      while (usedDestJerseys.has(aiJersey)) aiJersey = (aiJersey + 1) % 99;
      nextPlayers[signedId] = {
        id: signedId,
        name: fa.name,
        englishName: fa.englishName,
        teamId: dest.id,
        age: fa.age,
        position: fa.position,
        archetype: fa.archetype,
        height: fa.position === 'C' ? '2.10m' : '1.98m',
        weightKg: fa.position === 'C' ? 112 : 97,
        jersey: aiJersey,
        ovr: fa.ovr,
        pot: fa.pot,
        durability: 85,
        ratings: fa.ratings,
        traits: fa.traitIds
          .map((id) => createBadge(id))
          .filter((b): b is NonNullable<typeof b> => Boolean(b)),
        hotZones: { rim: 'neutral', midRange: 'neutral', leftCorner: 'hot', rightCorner: 'hot', topArc: 'neutral' },
        tendencies: { drivePct: 60, threePtPct: 60, passPct: 55, drawFoulPct: 55 },
        systemProficiency: {
          'pace-and-space': 83,
          motion: 82,
          'pick-and-roll': 82,
          'post-centric': 78,
          'seven-seconds': 80,
          balanced: 83,
        },
        morale: 85,
        fatigue: 5,
        injury: null,
        role: fa.ovr >= 81 ? 'starter' : 'rotation',
        contract: {
          currentSalary: bid.salary,
          yearsRemaining: contractYears,
          annualSalaries: Array.from({ length: contractYears }, (_, k) =>
            Math.round(bid.salary * Math.pow(1.05, k))
          ),
          birdRights: 'none',
          signedRecently: true,
          signedDate: league.currentDate,
        },
        stats: { gp: 0, mpg: 0, ppg: 0, rpg: 0, apg: 0, spg: 0, bpg: 0, fgPct: 0, tpPct: 0, ftPct: 0 },
        bio: `自由市场被 ${dest.city}${dest.name} 抢先签下的强援。`,
      };
    }

    // 真实扣减 AI 球队使用的中产/双年特例与累计硬帽状态（仅 2023-24 及以后年代触发第一土豪线硬帽）
    const nextExc = { ...dest.exceptions };
    const eraHasDoubleApron = getEraRulesProfile(league.seasonYear).doubleApronCba;
    let nextHardCap = dest.hardCappedAtFirstApron;
    if (bid.method === 'full-mle') {
      nextExc.fullMleRemaining = Math.max(0, nextExc.fullMleRemaining - bid.salary);
      nextExc.taxpayerMleRemaining = 0;
      nextExc.roomMleRemaining = 0;
      const cumulativeFullUsed = league.capRules.fullMle - nextExc.fullMleRemaining;
      if (eraHasDoubleApron && cumulativeFullUsed > league.capRules.taxpayerMle) nextHardCap = true;
    } else if (bid.method === 'taxpayer-mle') {
      nextExc.taxpayerMleRemaining = Math.max(0, nextExc.taxpayerMleRemaining - bid.salary);
      nextExc.fullMleRemaining = 0;
      nextExc.roomMleRemaining = 0;
    } else if (bid.method === 'room-mle') {
      nextExc.roomMleRemaining = Math.max(0, nextExc.roomMleRemaining - bid.salary);
      nextExc.fullMleRemaining = 0;
      nextExc.taxpayerMleRemaining = 0;
      nextExc.baeAvailable = false;
    } else if (bid.method === 'bae') {
      nextExc.baeAvailable = false;
      if (eraHasDoubleApron) nextHardCap = true;
    }

    nextTeams[dest.id] = repairTeamRosterReferences(
      { ...dest, hardCappedAtFirstApron: nextHardCap, exceptions: nextExc },
      nextPlayers
    );
    if (formerTid && nextTeams[formerTid]) {
      nextTeams[formerTid] = repairTeamRosterReferences(nextTeams[formerTid], nextPlayers);
    }

    remainingFa = remainingFa.filter((f) => f.id !== fa.id);
    addedNews.push({
      id: `news-aifa-${Date.now()}-${i}`,
      date: league.currentDate,
      category: 'free-agency',
      headline: `官宣截胡！${dest.city}${dest.name} 签下 ${fa.name}（${contractYears}年 ${formatMoney(bid.salary)}/年）`,
      detail: `${dest.name} 依据薪资空间与位置短板正式报价签下 ${fa.name}！`,
    });
  }

  return {
    league: {
      ...league,
      teams: nextTeams,
      players: nextPlayers,
      freeAgents: remainingFa,
      pendingOptions:
        resolvedOptionPlayerIds.size > 0
          ? league.pendingOptions.filter((o) => !resolvedOptionPlayerIds.has(o.playerId))
          : league.pendingOptions,
      leagueNews: [...addedNews, ...league.leagueNews].slice(0, 40),
    },
    signedCount: addedNews.length,
    summary:
      addedNews.length > 0
        ? addedNews.map((n) => n.headline).join('；')
        : '联盟各 AI 球队受限于薪资帽与土豪线，本日暂未达成新的自由市场签约。',
  };
}

/**
 * 计算按当前年代工资帽缩放的球员公允提前续约年薪（让新秀超巨和 1984/1991 历史年代均可合理续约！）
 */
export function getSuggestedExtensionSalary(player: Player, capRules: LeagueState['capRules']): number {
  const capScale = capRules.salaryCap / 164_961_000;
  const fairModernM = Math.max(4, Math.pow(Math.max(0, (player.ovr - 66) / 33), 2.1) * 56);
  const fairEra = fairModernM * 1_000_000 * capScale;
  const vetMin = getVetMinSalary(capRules);
  const target = Math.max(vetMin, Math.max(player.contract.currentSalary * 1.05, fairEra * 0.92));
  const maxAllowed = Math.round(capRules.salaryCap * 0.35);
  // 向下取整至万位，严防四舍五入反超 35% 顶薪上限（如 $57,736,350 进位成 $57,740,000 导致顶薪超巨无法续约！）
  const capped = Math.min(maxAllowed, target);
  const rounded = Math.floor(capped / 10_000) * 10_000;
  return Math.max(vetMin, Math.min(maxAllowed, rounded));
}

/**
 * 赛季中提前续约（Contract Extension）
 */
export function extendPlayerContract(
  league: LeagueState,
  playerId: string,
  addedYears: number,
  annualSalary: number
): { ok: boolean; league: LeagueState; message: string } {
  if (
    league.phase === 'PLAY_IN' ||
    league.phase === 'PLAYOFFS' ||
    league.phase === 'SEASON_REVIEW' ||
    league.phase === 'MORATORIUM'
  ) {
    return { ok: false, league, message: '季后赛/冻结期严禁签署提前续约合同，请待窗口开放后操作。' };
  }
  if (!Number.isInteger(addedYears) || addedYears < 1 || addedYears > 4) {
    return { ok: false, league, message: '提前续约年限须为 1–4 年整数。' };
  }
  if (!Number.isFinite(annualSalary) || annualSalary <= 0) {
    return { ok: false, league, message: '续约年薪必须为有效正数金额。' };
  }
  const player = league.players[playerId];
  if (!player || player.teamId !== league.userTeamId) {
    return { ok: false, league, message: '只能与本队在籍球员提前续约。' };
  }
  if (player.contract.signedRecently) {
    return {
      ok: false,
      league,
      message: `${player.name} 近期已签署/续约新合同，处于 CBA 续约与交易冷冻期内，不可连续重复续约！`,
    };
  }
  if (player.contract.yearsRemaining >= 4) {
    return { ok: false, league, message: `${player.name} 当前剩余合同已 ≥ 4 年，暂不满足提前续约窗口。` };
  }
  const maxAllowed = Math.round(league.capRules.salaryCap * 0.35);
  if (annualSalary > maxAllowed) {
    return {
      ok: false,
      league,
      message: `续约报价 ${formatMoney(annualSalary)} 超出 CBA 35% 超级顶薪上限（${formatMoney(maxAllowed)}）。`,
    };
  }
  const capScale = league.capRules.salaryCap / 164_961_000;
  const fairModernM = Math.max(4, Math.pow(Math.max(0, (player.ovr - 66) / 33), 2.1) * 56);
  const minAsk = Math.max(
    getVetMinSalary(league.capRules),
    Math.round((fairModernM * 0.85 * 1_000_000 * capScale) / 10_000) * 10_000
  );
  if (annualSalary < minAsk) {
    return {
      ok: false,
      league,
      message: `${player.name} 经纪人拒绝报价：期望续约年薪至少 ${formatMoney(minAsk)}。`,
    };
  }

  const nextYears = Math.min(5, player.contract.yearsRemaining + addedYears);
  const actualAdded = Math.max(1, nextYears - player.contract.yearsRemaining);
  const baseAnnual =
    player.contract.annualSalaries.length >= player.contract.yearsRemaining
      ? player.contract.annualSalaries.slice(0, player.contract.yearsRemaining)
      : Array.from({ length: player.contract.yearsRemaining }, (_, idx) =>
          player.contract.annualSalaries[idx] ?? player.contract.currentSalary
        );
  const nextAnnual = [
    ...baseAnnual,
    ...Array.from({ length: actualAdded }, (_, i) =>
      Math.min(maxAllowed, Math.round(annualSalary * Math.pow(1.08, i)))
    ),
  ].slice(0, 5);

  return {
    ok: true,
    league: {
      ...league,
      players: {
        ...league.players,
        [playerId]: {
          ...player,
          morale: Math.min(100, player.morale + 10),
          contract: {
            ...player.contract,
            yearsRemaining: nextYears,
            annualSalaries: nextAnnual,
            // 保留原有鸟权等级（满 3 年才自然晋升完整鸟权，不让刚签 31 天的球员借续约瞬间洗出鸟权）
            birdRights:
              player.contract.birdRights === 'full' || player.contract.yearsRemaining >= 3
                ? 'full'
                : player.contract.birdRights,
            // 多年续约后清除旧约遗留的一年伯德否决权/RFA/PO/TO 标记
            isOneYearBirdConsent: false,
            isRFA: false,
            teamOption: false,
            playerOption: false,
            signedRecently: true,
            signedDate: league.currentDate,
            isExtension: true,
          },
        },
      },
      // 续约后同步从自由市场池与待决选项中移除该球员，防止 AI 抢走刚续约的核心！
      freeAgents: league.freeAgents.filter((f) => f.sourcePlayerId !== playerId),
      pendingOptions: league.pendingOptions.filter((o) => o.playerId !== playerId),
      leagueNews: [
        {
          id: `news-ext-${Date.now()}`,
          date: league.currentDate,
          category: 'free-agency' as const,
          headline: `官方续约！${league.teams[league.userTeamId].name} 与 ${player.name} 达成 ${actualAdded} 年提前续约`,
          detail: `新约均薪 ${formatMoney(annualSalary)}，核心长期留队，${player.name} 士气大涨 +10！`,
        },
        ...league.leagueNews,
      ].slice(0, 40),
    },
    message: `续约达成！${player.name} 同意提前续约 ${actualAdded} 年（均薪 ${formatMoney(annualSalary)}），士气 +10！`,
  };
}

/**
 * 裁员买断（Waive & Stretch）+ 买断市场底薪捡漏
 */
export function waivePlayerWithStretch(
  league: LeagueState,
  playerId: string
): { ok: boolean; league: LeagueState; message: string } {
  if (
    league.phase === 'PLAY_IN' ||
    league.phase === 'PLAYOFFS' ||
    league.phase === 'SEASON_REVIEW' ||
    league.phase === 'MORATORIUM'
  ) {
    return { ok: false, league, message: '季后赛/冻结期不可裁员或将球员投入买断市场。' };
  }
  const player = league.players[playerId];
  if (!player || player.teamId !== league.userTeamId) {
    return { ok: false, league, message: '未找到可裁掉的本队球员。' };
  }
  const teamRoster = Object.values(league.players).filter((p) => p.teamId === league.userTeamId);
  if (teamRoster.length <= 8) {
    return { ok: false, league, message: '大名单人数已降至 8 人联盟下限，不可继续裁员。' };
  }

  const nextPlayers = { ...league.players };
  delete nextPlayers[playerId];
  // 清理队友身上指向被裁球员的 dynamicDuoWith 悬空引用
  for (const pid of Object.keys(nextPlayers)) {
    if (nextPlayers[pid].dynamicDuoWith === playerId) {
      nextPlayers[pid] = {
        ...nextPlayers[pid],
        dynamicDuoWith: undefined,
        dynamicDuoName: undefined,
      };
    }
  }
  const team = league.teams[league.userTeamId];
  const isOffseasonWaive =
    league.phase === 'NBA_DRAFT' ||
    league.phase === 'FREE_AGENCY' ||
    league.phase === 'DRAFT_LOTTERY' ||
    league.phase === 'OPTIONS_AND_QO';
  // 休赛期裁员仅结算尚未履行的未来年限保障薪资（排除刚打完的上季 annualSalaries[0]），常规赛则结算完整剩余保障
  const unplayedAnnual =
    isOffseasonWaive && !player.contract.signedRecently && player.contract.yearsRemaining > 1
      ? player.contract.annualSalaries.slice(1)
      : player.contract.annualSalaries;
  const effectiveRemYears = Math.max(1, unplayedAnnual.length);
  const totalRemainingGuarantee = unplayedAnnual.reduce((s, v) => s + v, 0);
  // NBA 延伸条款：到期 1 年合同不可拉长至 3 季逃避当年薪资，仅多年合同按 2*years-1（上限 5 季）分摊死钱！
  const stretchYears =
    effectiveRemYears <= 1
      ? 1
      : Math.min(5, Math.max(3, effectiveRemYears * 2 - 1));
  const annualDeadMoney = Math.round(totalRemainingGuarantee / stretchYears);

  const buyoutEntry: BuyoutCandidate = {
    id: `waived-${player.id}-${Date.now()}`,
    name: player.name,
    englishName: player.englishName,
    position: player.position,
    age: player.age,
    ovr: player.ovr,
    pot: player.pot,
    archetype: player.archetype,
    waivedByTeamId: team.id,
    ratings: player.ratings,
    traitIds: player.traits.map((t) => t.id),
  };

  const prevSched = [...(team.deadCapSchedule ?? [])];
  for (let i = 0; i < stretchYears; i++) {
    prevSched[i] = (prevSched[i] ?? 0) + annualDeadMoney;
  }

  const updatedTeam = repairTeamRosterReferences(
    {
      ...team,
      deadCapTotal: (team.deadCapTotal ?? 0) + annualDeadMoney,
      deadCapSchedule: prevSched,
    },
    nextPlayers
  );

  return {
    ok: true,
    league: {
      ...league,
      players: nextPlayers,
      teams: {
        ...league.teams,
        [team.id]: updatedTeam,
      },
      // 同步从自由市场与待决选项清理被裁球员，杜绝同一球员同时存在于买断池与自由市场被双签克隆！
      freeAgents: league.freeAgents.filter((f) => f.sourcePlayerId !== playerId),
      pendingOptions: league.pendingOptions.filter((o) => o.playerId !== playerId),
      buyoutPool: [buyoutEntry, ...league.buyoutPool],
    },
    message: `已使用延伸条款裁掉 ${player.name}（未来 ${stretchYears} 季每年计入 ${formatMoney(annualDeadMoney)} 不可放弃死钱），释放大名单席位。`,
  };
}

export function signBuyoutCandidate(
  league: LeagueState,
  candidateId: string
): { ok: boolean; league: LeagueState; message: string } {
  const cand = league.buyoutPool.find((b) => b.id === candidateId);
  if (!cand) return { ok: false, league, message: '该买断老将已被签走。' };
  // NBA CBA 铁律：严禁球队在本赛季内用底薪签回自己刚刚裁掉/买断的球员！
  if (cand.waivedByTeamId === league.userTeamId) {
    return {
      ok: false,
      league,
      message: `CBA 反洗合同规则拦截：本赛季禁止签回本队刚裁掉/买断的球员 ${cand.name}！`,
    };
  }

  const vetMin = getVetMinSalary(league.capRules);
  const tempFa: FreeAgentCandidate = {
    id: cand.id,
    name: cand.name,
    englishName: cand.englishName,
    position: cand.position,
    age: cand.age,
    ovr: cand.ovr,
    pot: cand.pot,
    archetype: cand.archetype,
    askingSalary: vetMin,
    yearsDesired: 1,
    isRFA: false,
    ratings: cand.ratings,
    traitIds: cand.traitIds,
  };
  const withTemp = { ...league, freeAgents: [tempFa, ...league.freeAgents] };
  const res = executeFreeAgentSigning(withTemp, cand.id, 'vet-min');
  if (!res.ok) return { ok: false, league, message: res.message };

  return {
    ok: true,
    league: {
      ...res.league,
      buyoutPool: league.buyoutPool.filter((b) => b.id !== candidateId),
      leagueNews: [
        {
          id: `news-buyout-sign-${Date.now()}`,
          date: league.currentDate,
          category: 'buyout' as const,
          headline: `买断捡漏！${league.teams[league.userTeamId].name} 老将底薪签下 ${cand.name}`,
          detail: `${cand.name} 加盟助力季后赛轮换深度！`,
        },
        ...league.leagueNews,
      ].slice(0, 40),
    },
    message: `买断市场捡漏成功！老将底薪（${formatMoney(vetMin)}）签下 ${cand.name}！`,
  };
}

/**
 * 休赛期 PO / TO 合同选项清单生成与决策执行
 * 严格只纳入真实带有 teamOption 或 playerOption 的合同，绝不强行给长约全保障顶薪球星伪造假球员选项！
 */
export function buildOffseasonOptions(league: LeagueState): ContractOptionItem[] {
  const userPlayers = Object.values(league.players).filter((p) => p.teamId === league.userTeamId);
  const items: ContractOptionItem[] = [];
  for (const p of userPlayers) {
    if (!p.contract.teamOption && !p.contract.playerOption) continue;
    // 严格要求处于合同最后 1–2 年选项窗口且非刚选中的本届新秀（绝不允许新秀第 1 年零死钱直接撕毁 4 年合同！）
    if (p.contract.yearsRemaining > 2 || p.draftYear === league.seasonYear) continue;
    const optionYearSalary =
      p.contract.yearsRemaining >= 2 && p.contract.annualSalaries[1]
        ? p.contract.annualSalaries[1]
        : p.contract.currentSalary;
    items.push({
      playerId: p.id,
      playerName: p.name,
      teamId: p.teamId,
      optionType: p.contract.playerOption ? 'player' : 'team',
      salary: optionYearSalary,
      ovr: p.ovr,
      age: p.age,
      resolved: false,
    });
  }
  return items.slice(0, 6);
}

export function resolvePendingOption(
  league: LeagueState,
  playerId: string,
  decision: 'exercised' | 'declined'
): { league: LeagueState; message: string } {
  const item = league.pendingOptions.find((o) => o.playerId === playerId && !o.resolved);
  const player = league.players[playerId];
  if (!item || !player) return { league, message: '该合同选项已处理。' };
  if (item.teamId !== league.userTeamId || player.teamId !== league.userTeamId) {
    return { league, message: '该合同选项不属于当前执教球队。' };
  }

  const team = league.teams[league.userTeamId];
  const rosterCount = Object.values(league.players).filter((p) => p.teamId === team.id).length;

  // 关键防洗合同规则：球员选项（PO）由球员自主决策，球队无权强行拒绝高薪老将的球员选项！
  let finalDecision: 'exercised' | 'declined' = decision;
  let poAutoNotice = '';
  if (item.optionType === 'player') {
    const fairMarket = getSuggestedExtensionSalary(player, league.capRules);
    const playerWantsToOptIn = item.salary >= fairMarket * 0.88 || player.age >= 33;
    if (decision === 'declined' && playerWantsToOptIn) {
      finalDecision = 'exercised';
      poAutoNotice = `（球员选项由球员本人掌控：${player.name} 认为 ${formatMoney(item.salary)} 高于/贴近市场身价，强行选择执行留队，球队无权单方面解约！）`;
    } else if (decision === 'exercised' && !playerWantsToOptIn && player.ovr >= 86 && player.age <= 31) {
      finalDecision = 'declined';
      poAutoNotice = `（${player.name} 决定跳出球员选项试水自由市场寻求更大顶薪！）`;
    }
  }

  // 8 人名单下限保护
  if (finalDecision === 'declined' && rosterCount <= 8) {
    return {
      league,
      message: `大名单人数已处于 8 人联盟下限，无法放弃 ${player.name} 的合同选项。`,
    };
  }

  let nextPlayers = { ...league.players };
  let nextFreeAgents = [...league.freeAgents];
  let message = '';

  if (finalDecision === 'exercised') {
    const nextOptYears = Math.max(2, player.contract.yearsRemaining);
    const paddedAnnual = Array.from({ length: nextOptYears }, (_, idx) =>
      player.contract.annualSalaries[idx] ?? Math.round(item.salary * Math.pow(1.05, idx))
    );
    nextPlayers[playerId] = {
      ...player,
      morale: Math.min(100, player.morale + 5),
      contract: {
        ...player.contract,
        yearsRemaining: nextOptYears,
        annualSalaries: paddedAnnual,
        teamOption: false,
        playerOption: false,
      },
    };
    // 执行合同选项留队后，必须立即移出自由市场池，严防 AI 次日直接免费挖走已执行选项的球员！
    nextFreeAgents = nextFreeAgents.filter((f) => f.sourcePlayerId !== player.id);
    message = `已执行 ${player.name} 合同选项（${formatMoney(item.salary)}），下赛季继续留队！${poAutoNotice}`;
  } else {
    // 拒绝球队选项 / 球员跳出合同 -> 先剔除既有重复条目再以 archivedProfile 入池，彻底杜绝自由市场同一球员双条目！
    delete nextPlayers[playerId];
    nextFreeAgents = [
      {
        id: `opt-fa-${player.id}-${Date.now()}`,
        sourcePlayerId: player.id,
        archivedProfile: player,
        name: player.name,
        englishName: player.englishName,
        position: player.position,
        age: player.age,
        ovr: player.ovr,
        pot: player.pot,
        archetype: player.archetype,
        askingSalary: Math.round(player.contract.currentSalary * 1.05),
        yearsDesired: 3,
        isRFA: Boolean(player.contract.isRFA),
        formerTeamId: player.teamId,
        ratings: player.ratings,
        traitIds: player.traits.map((t) => t.id),
      },
      ...nextFreeAgents.filter((f) => f.sourcePlayerId !== player.id),
    ];
    message = `${player.name} 选项未执行/已跳出合同，释放 ${formatMoney(item.salary)} 空间并进入自由市场！${poAutoNotice}`;
  }

  const repairedTeam = repairTeamRosterReferences(team, nextPlayers);

  return {
    league: {
      ...league,
      players: nextPlayers,
      freeAgents: nextFreeAgents,
      teams: {
        ...league.teams,
        [team.id]: repairedTeam,
      },
      pendingOptions: league.pendingOptions.map((o) =>
        o.playerId === playerId ? { ...o, resolved: true, decision: finalDecision } : o
      ),
    },
    message,
  };
}

/**
 * 依据球队建队方向与薪资结构，生成 3 个可量化老板赛季考核目标（真实联动 GM 信任奖惩与帅位风险！）
 */
export function generateOwnerGoals(league: LeagueState): OwnerGoal[] {
  const team = league.teams[league.userTeamId];
  if (!team) return [];
  const y = league.seasonYear;
  const hasDoubleApron = getEraRulesProfile(y).doubleApronCba;

  if (team.direction === 'contender') {
    return [
      {
        id: `goal-${y}-wins`,
        title: '常规赛豪取 50+ 胜',
        description: '作为争冠热门，老板要求常规赛至少拿下 50 胜锁定上半区主场优势。',
        type: 'wins',
        targetValue: 50,
        rewardTrust: 8,
        penaltyTrust: 10,
        status: 'active',
      },
      {
        id: `goal-${y}-conf`,
        title: '打进分区决赛',
        description: '季后赛至少连过两轮闯入东西部决赛，证明争冠窗口期成色。',
        type: 'conf-finals',
        targetValue: 3,
        rewardTrust: 14,
        penaltyTrust: 12,
        status: 'active',
      },
      hasDoubleApron
        ? {
            id: `goal-${y}-tax`,
            title: '严控薪资不破第二土豪线',
            description: `总薪资控制在 ${formatMoney(league.capRules.secondApron)} 以下，避免丧失交易与选秀权灵活性。`,
            type: 'under-tax',
            targetValue: league.capRules.secondApron,
            rewardTrust: 6,
            penaltyTrust: 6,
            status: 'active',
          }
        : {
            id: `goal-${y}-tax`,
            title: '严控总薪资避免高额奢侈税',
            description: `总薪资控制在奢侈税线 ${formatMoney(league.capRules.luxuryTax)} 的 115% 以内，保持健康财务结构。`,
            type: 'under-tax',
            targetValue: Math.round(league.capRules.luxuryTax * 1.15),
            rewardTrust: 6,
            penaltyTrust: 6,
            status: 'active',
          },
    ];
  }

  if (team.direction === 'playoff') {
    return [
      {
        id: `goal-${y}-wins`,
        title: '常规赛突破 44 胜',
        description: '保持稳定胜率，稳居分区季后赛竞争序列。',
        type: 'wins',
        targetValue: 44,
        rewardTrust: 8,
        penaltyTrust: 8,
        status: 'active',
      },
      {
        id: `goal-${y}-po`,
        title: '锁定季后赛正赛席位',
        description: '无论直通或通过附加赛突围，必须站上季后赛首轮舞台。',
        type: 'playoffs',
        targetValue: 1,
        rewardTrust: 10,
        penaltyTrust: 10,
        status: 'active',
      },
      hasDoubleApron
        ? {
            id: `goal-${y}-tax`,
            title: '控制总薪资不触第一土豪线',
            description: `将团队总薪资维持在 ${formatMoney(league.capRules.firstApron)} 以下保持操作空间。`,
            type: 'under-tax',
            targetValue: league.capRules.firstApron,
            rewardTrust: 6,
            penaltyTrust: 6,
            status: 'active',
          }
        : {
            id: `goal-${y}-tax`,
            title: '控制总薪资在奢侈税红线以内',
            description: `将团队总薪资维持在奢侈税线 ${formatMoney(league.capRules.luxuryTax)} 以下保持灵活空间。`,
            type: 'under-tax',
            targetValue: league.capRules.luxuryTax,
            rewardTrust: 6,
            penaltyTrust: 6,
            status: 'active',
          },
    ];
  }

  return [
    {
      id: `goal-${y}-wins`,
      title: '年轻阵容拿下 32+ 胜',
      description: '重建/重塑期允许交学费，但需展现明显进步拿到至少 32 场胜利。',
      type: 'wins',
      targetValue: 32,
      rewardTrust: 8,
      penaltyTrust: 6,
      status: 'active',
    },
    {
      id: `goal-${y}-tax`,
      title: '避开奢侈税红线',
      description: `总薪资严格低于奢侈税线 ${formatMoney(league.capRules.luxuryTax)}，蓄力未来选秀与薪资空间。`,
      type: 'under-tax',
      targetValue: league.capRules.luxuryTax,
      rewardTrust: 10,
      penaltyTrust: 10,
      status: 'active',
    },
    {
      id: `goal-${y}-po`,
      title: '冲击季后赛（加分目标）',
      description: '若能带队黑马闯入季后赛，将获得老板巨额信任嘉奖。',
      type: 'playoffs',
      targetValue: 1,
      rewardTrust: 15,
      penaltyTrust: 0,
      status: 'active',
    },
  ];
}

/**
 * 在常规赛收官或季后赛结束时结算老板考核目标，真实增减 GM 信任并在跌破警戒线时发出「帅位告急警告」！
 */
export function evaluateOwnerGoals(
  league: LeagueState,
  stage: 'regular-end' | 'playoffs-end'
): LeagueState {
  const team = league.teams[league.userTeamId];
  if (!team || !league.ownerGoals || league.ownerGoals.length === 0) return league;

  const payroll = getTeamPayroll(team.id, league);
  const inPlayoffs = Boolean(
    league.playoffs?.series.some(
      (s) => s.higherSeedId === team.id || s.lowerSeedId === team.id
    )
  );
  const reachedConfFinals = Boolean(
    league.playoffs?.series.some(
      (s) => s.round >= 3 && (s.higherSeedId === team.id || s.lowerSeedId === team.id)
    )
  );
  const isChamp = league.playoffs?.championId === team.id;

  let trustDelta = 0;
  const notes: string[] = [];

  const nextGoals = league.ownerGoals.map((g) => {
    if (g.status !== 'active') return g;
    if (stage === 'regular-end') {
      if (g.type === 'wins') {
        const ok = team.wins >= g.targetValue;
        trustDelta += ok ? g.rewardTrust : -g.penaltyTrust;
        notes.push(`${ok ? '✓ 达标' : '✗ 未达标'}「${g.title}」（实际 ${team.wins} 胜）`);
        return { ...g, status: ok ? ('achieved' as const) : ('failed' as const) };
      }
      if (g.type === 'under-tax') {
        const ok = payroll <= g.targetValue;
        trustDelta += ok ? g.rewardTrust : -g.penaltyTrust;
        notes.push(`${ok ? '✓ 达标' : '✗ 超线'}「${g.title}」（当前 ${formatMoney(payroll)}）`);
        return { ...g, status: ok ? ('achieved' as const) : ('failed' as const) };
      }
      if (g.type === 'playoffs') {
        const ok = inPlayoffs;
        trustDelta += ok ? g.rewardTrust : -g.penaltyTrust;
        notes.push(`${ok ? '✓ 达标' : '✗ 未进'}「${g.title}」`);
        return { ...g, status: ok ? ('achieved' as const) : ('failed' as const) };
      }
      return g;
    }

    // playoffs-end 结算季后赛深度目标
    if (g.type === 'conf-finals') {
      const ok = reachedConfFinals;
      trustDelta += ok ? g.rewardTrust : -g.penaltyTrust;
      notes.push(`${ok ? '✓ 达标' : '✗ 折戟'}「${g.title}」`);
      return { ...g, status: ok ? ('achieved' as const) : ('failed' as const) };
    }
    if (g.type === 'champion') {
      const ok = isChamp;
      trustDelta += ok ? g.rewardTrust : -g.penaltyTrust;
      notes.push(`${ok ? '✓ 夺冠' : '✗ 未夺冠'}「${g.title}」`);
      return { ...g, status: ok ? ('achieved' as const) : ('failed' as const) };
    }
    return g;
  });

  // 奢侈税真实经营痛感：高额奢侈税却未能兑现战绩，老板直接扣减信任度（第二土豪线惩罚仅限 2023–24 及以后年代）
  if (stage === 'playoffs-end') {
    const hasDoubleApron = getEraRulesProfile(league.seasonYear).doubleApronCba;
    if (hasDoubleApron && payroll >= league.capRules.secondApron && !reachedConfFinals) {
      trustDelta -= 8;
      notes.push(`✗ 奢侈税重压：突破第二土豪线却无缘分区决赛（老板耐心 -8）`);
    } else if (payroll >= league.capRules.luxuryTax && !inPlayoffs) {
      trustDelta -= 6;
      notes.push(`✗ 财政失控：缴纳奢侈税却无缘季后赛（老板耐心 -6）`);
    }
  }

  // 允许 GM 信任真实跌至 0，不再锁定 10 永不下课！
  const nextTrust = Math.max(0, Math.min(100, team.gmTrust + trustDelta));
  const isFired = stage === 'playoffs-end' && nextTrust <= 15;
  const jobOffers = isFired
    ? Object.values(league.teams)
        .filter((t) => t.id !== team.id)
        .sort((a, b) => a.wins - b.wins)
        .slice(0, 3)
        .map((t) => t.id)
    : league.jobOffers;

  const nextInbox = [...league.inbox];
  if (notes.length > 0 || isFired) {
    nextInbox.unshift({
      id: `inbox-owner-eval-${stage}-${league.seasonYear}`,
      date: league.currentDate,
      category: 'owner',
      title: isFired
        ? `💥 董事会决议：你已被 ${team.city}${team.name} 正式解雇！（GM 信任跌至 ${nextTrust}）`
        : nextTrust < 35
          ? `🚨 帅位危机警告！老板对你高度不满（GM 信任跌至 ${nextTrust}）`
          : `老板阶段考核结算（GM 信任 ${trustDelta >= 0 ? `+${trustDelta}` : trustDelta} → ${nextTrust}）`,
      body: isFired
        ? `${notes.join('；')}。董事会已失去耐心并解除你的总经理职务！不过联盟仍有 3 支求贤若渴的球队向你发来执教邀约，可在总览页选择新东家东山再起！`
        : `${notes.join('；')}。${
            nextTrust < 35
              ? '管理层已下达最后通牒：若下赛季信任度跌破 15，董事会将正式解雇你！'
              : '继续保持清晰的建队方向与薪资纪律！'
          }`,
      read: false,
      resolved: true,
    });
  }

  return {
    ...league,
    gmFired: isFired ? true : league.gmFired,
    jobOffers,
    teams: {
      ...league.teams,
      [team.id]: { ...team, gmTrust: nextTrust },
    },
    ownerGoals: nextGoals,
    inbox: nextInbox.slice(0, 14),
  };
}

/**
 * 辅助：评估客观价值以便选秀夜交易换算
 */
export function estimateDraftPickSlotValue(pickNumber: number): number {
  if (pickNumber > 30) {
    return Math.max(15, Math.round(68 - (pickNumber - 31) * 1.4));
  }
  return Math.round(490 * Math.pow(0.935, Math.max(0, pickNumber - 1)) + 35);
}

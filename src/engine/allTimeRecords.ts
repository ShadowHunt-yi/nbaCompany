import type {
  AllTimePlayerLedgerEntry,
  LeagueNewsItem,
  LeagueState,
  Player,
} from '@/domain';
import type { FullGameSimulation, PlayerBoxLine } from './simEngine';

export type AllTimeMetric = 'pts' | 'reb' | 'ast' | 'tpm' | 'blk';

export interface AllTimeMetricMeta {
  id: AllTimeMetric;
  label: string;
  unit: string;
}

export const ALL_TIME_METRICS: AllTimeMetricMeta[] = [
  { id: 'pts', label: '历史总得分', unit: '分' },
  { id: 'reb', label: '历史总篮板', unit: '板' },
  { id: 'ast', label: '历史总助攻', unit: '助' },
  { id: 'tpm', label: '历史三分命中', unit: '记' },
  { id: 'blk', label: '历史总盖帽', unit: '帽' },
];

interface HistoricalAllTimeSeed {
  key: string;
  name: string;
  englishName: string;
  teamId: string;
  peakSeasonYear: number; // 该球星基本完成大部分生涯累计的年份（用于历史时代过滤未登场的未来球星）
  pts: number;
  reb: number;
  ast: number;
  tpm: number;
  blk: number;
}

/**
 * 真实 NBA 常规赛历史总榜基线（截至 2025 休赛期口径）
 * 按时代年份自动隐藏“尚未登陆 NBA 的未来球星”，确保 1984/1991 复古年代不会出现 2020s 穿越榜首！
 */
const HISTORICAL_ALL_TIME_SEEDS: HistoricalAllTimeSeed[] = [
  { key: 'legend-kareem', name: '卡里姆·阿卜杜尔-贾巴尔', englishName: 'Kareem Abdul-Jabbar', teamId: 'LAL', peakSeasonYear: 1989, pts: 38387, reb: 17440, ast: 5660, tpm: 1, blk: 3189 },
  { key: 'legend-wilt', name: '威尔特·张伯伦', englishName: 'Wilt Chamberlain', teamId: 'LAL', peakSeasonYear: 1973, pts: 31419, reb: 23924, ast: 4643, tpm: 0, blk: 0 },
  { key: 'legend-russell', name: '比尔·拉塞尔', englishName: 'Bill Russell', teamId: 'BOS', peakSeasonYear: 1969, pts: 14522, reb: 21620, ast: 4100, tpm: 0, blk: 0 },
  { key: 'legend-oscar', name: '奥斯卡·罗伯特森', englishName: 'Oscar Robertson', teamId: 'SAC', peakSeasonYear: 1974, pts: 26710, reb: 7804, ast: 9887, tpm: 0, blk: 0 },
  { key: 'legend-moses', name: '摩西·马龙', englishName: 'Moses Malone', teamId: 'PHI', peakSeasonYear: 1995, pts: 27409, reb: 16212, ast: 1796, tpm: 8, blk: 1733 },
  { key: 'legend-magic', name: '魔术师·约翰逊', englishName: 'Magic Johnson', teamId: 'LAL', peakSeasonYear: 1991, pts: 17707, reb: 6559, ast: 10141, tpm: 325, blk: 374 },
  { key: 'legend-bird', name: '拉里·伯德', englishName: 'Larry Bird', teamId: 'BOS', peakSeasonYear: 1992, pts: 21791, reb: 8974, ast: 5695, tpm: 649, blk: 755 },
  { key: 'legend-mj', name: '迈克尔·乔丹', englishName: 'Michael Jordan', teamId: 'CHI', peakSeasonYear: 2003, pts: 32292, reb: 6672, ast: 5633, tpm: 581, blk: 893 },
  { key: 'legend-hakeem', name: '哈基姆·奥拉朱旺', englishName: 'Hakeem Olajuwon', teamId: 'HOU', peakSeasonYear: 2002, pts: 26946, reb: 13748, ast: 3058, tpm: 25, blk: 3830 },
  { key: 'legend-malone', name: '卡尔·马龙', englishName: 'Karl Malone', teamId: 'UTA', peakSeasonYear: 2004, pts: 36928, reb: 14968, ast: 5248, tpm: 85, blk: 1145 },
  { key: 'legend-stockton', name: '约翰·斯托克顿', englishName: 'John Stockton', teamId: 'UTA', peakSeasonYear: 2003, pts: 19711, reb: 4051, ast: 15806, tpm: 845, blk: 315 },
  { key: 'legend-reggie', name: '雷吉·米勒', englishName: 'Reggie Miller', teamId: 'IND', peakSeasonYear: 2005, pts: 25279, reb: 4182, ast: 4141, tpm: 2560, blk: 299 },
  { key: 'legend-mutombo', name: '迪肯贝·穆托姆博', englishName: 'Dikembe Mutombo', teamId: 'DEN', peakSeasonYear: 2009, pts: 11729, reb: 12359, ast: 1240, tpm: 0, blk: 3289 },
  { key: 'legend-shaq', name: '沙奎尔·奥尼尔', englishName: "Shaquille O'Neal", teamId: 'LAL', peakSeasonYear: 2011, pts: 28596, reb: 13099, ast: 3026, tpm: 1, blk: 2732 },
  { key: 'legend-kidd', name: '杰森·基德', englishName: 'Jason Kidd', teamId: 'BKN', peakSeasonYear: 2013, pts: 17529, reb: 8725, ast: 12091, tpm: 1988, blk: 450 },
  { key: 'legend-nash', name: '史蒂夫·纳什', englishName: 'Steve Nash', teamId: 'PHX', peakSeasonYear: 2014, pts: 17387, reb: 3642, ast: 10335, tpm: 1685, blk: 102 },
  { key: 'legend-rayallen', name: '雷·阿伦', englishName: 'Ray Allen', teamId: 'BOS', peakSeasonYear: 2014, pts: 24505, reb: 5272, ast: 4361, tpm: 2973, blk: 244 },
  { key: 'legend-kobe', name: '科比·布莱恩特', englishName: 'Kobe Bryant', teamId: 'LAL', peakSeasonYear: 2016, pts: 33643, reb: 7047, ast: 6306, tpm: 1827, blk: 640 },
  { key: 'legend-duncan', name: '蒂姆·邓肯', englishName: 'Tim Duncan', teamId: 'SAS', peakSeasonYear: 2016, pts: 26496, reb: 15091, ast: 4225, tpm: 30, blk: 3020 },
  { key: 'legend-kg', name: '凯文·加内特', englishName: 'Kevin Garnett', teamId: 'MIN', peakSeasonYear: 2016, pts: 26071, reb: 14662, ast: 5445, tpm: 174, blk: 2037 },
  { key: 'legend-dirk', name: '德克·诺维茨基', englishName: 'Dirk Nowitzki', teamId: 'DAL', peakSeasonYear: 2019, pts: 31560, reb: 11489, ast: 3651, tpm: 1982, blk: 1281 },
  { key: 'legend-dwight', name: '德怀特·霍华德', englishName: 'Dwight Howard', teamId: 'ORL', peakSeasonYear: 2022, pts: 19485, reb: 14627, ast: 1673, tpm: 22, blk: 2228 },
  { key: 'legend-carmelo', name: '卡梅隆·安东尼', englishName: 'Carmelo Anthony', teamId: 'NYK', peakSeasonYear: 2022, pts: 28289, reb: 7808, ast: 3422, tpm: 1731, blk: 644 },
];

/** 现役超巨截至 2025-26 的精确累计起点，避免现役 GOAT 从零起步 */
const MODERN_ACTIVE_OVERRIDES: Record<
  string,
  { pts: number; reb: number; ast: number; tpm: number; blk: number }
> = {
  'lebron james': { pts: 42184, reb: 11731, ast: 11584, tpm: 2559, blk: 1150 },
  'kevin durant': { pts: 30571, reb: 7822, ast: 4845, tpm: 2191, blk: 1272 },
  'stephen curry': { pts: 25386, reb: 4778, ast: 6540, tpm: 4058, blk: 260 },
  'james harden': { pts: 27687, reb: 6456, ast: 8316, tpm: 3175, blk: 656 },
  'chris paul': { pts: 23011, reb: 6006, ast: 12499, tpm: 1855, blk: 210 },
  'russell westbrook': { pts: 26205, reb: 8686, ast: 9925, tpm: 1367, blk: 416 },
  'damian lillard': { pts: 22598, reb: 3826, ast: 6069, tpm: 2804, blk: 280 },
  'klay thompson': { pts: 16546, reb: 3050, ast: 2010, tpm: 2697, blk: 468 },
  'giannis antetokounmpo': { pts: 20538, reb: 8530, ast: 4288, tpm: 542, blk: 1064 },
  'nikola jokic': { pts: 16210, reb: 8149, ast: 5383, tpm: 816, blk: 536 },
  'anthony davis': { pts: 18978, reb: 8420, ast: 2034, tpm: 358, blk: 1815 },
  'rudy gobert': { pts: 10420, reb: 9740, ast: 1120, tpm: 0, blk: 1742 },
  'brook lopez': { pts: 17650, reb: 5620, ast: 1580, tpm: 1085, blk: 2060 },
  'luka doncic': { pts: 12878, reb: 3890, ast: 3710, tpm: 1390, blk: 205 },
  'jayson tatum': { pts: 13784, reb: 4320, ast: 2245, tpm: 1545, blk: 410 },
  'devin booker': { pts: 16452, reb: 2740, ast: 3560, tpm: 1424, blk: 215 },
  'shai gilgeous-alexander': { pts: 11320, reb: 2240, ast: 2380, tpm: 625, blk: 390 },
  'anthony edwards': { pts: 9097, reb: 2030, ast: 1620, tpm: 1109, blk: 245 },
  'victor wembanyama': { pts: 2622, reb: 1265, ast: 446, tpm: 270, blk: 430 },
};

function normKey(name: string): string {
  return name.trim().toLowerCase().replace(/[^a-z0-9\s-]/g, '');
}

/** 估算任意球员在建档开季前的历史累计基础（区分现代精调与历史年代按年龄反推） */
function estimatePreSeasonCareerBase(
  player: Player,
  seasonYear: number
): { pts: number; reb: number; ast: number; tpm: number; blk: number } {
  if (seasonYear >= 2025) {
    const exact = MODERN_ACTIVE_OVERRIDES[normKey(player.englishName)];
    if (exact) return { ...exact };
  }
  const seasonsPrior = Math.max(0, player.age - 20);
  if (seasonsPrior === 0) {
    return { pts: 0, reb: 0, ast: 0, tpm: 0, blk: 0 };
  }
  const baseGames = Math.round(seasonsPrior * (player.ovr >= 85 ? 71 : 60));
  const ppgBase = player.stats.ppg > 1 ? player.stats.ppg : Math.max(4, (player.ovr - 62) * 0.72);
  const rpgBase = player.stats.rpg > 0.5 ? player.stats.rpg : Math.max(1.5, player.ratings.rebounding * 0.1);
  const apgBase = player.stats.apg > 0.5 ? player.stats.apg : Math.max(0.8, player.ratings.playmaking * 0.085);
  const tpgBase =
    seasonYear < 1995
      ? Math.max(0, (player.ratings.shooting - 78) * 0.05)
      : Math.max(0, (player.ratings.shooting - 68) * 0.11);
  const bpgBase =
    player.position === 'C' || player.position === 'PF'
      ? Math.max(0.2, (player.ratings.defense - 60) * 0.048)
      : Math.max(0.1, (player.ratings.defense - 68) * 0.02);

  // 老将前几年成长期折损系数 0.84
  const ramp = seasonsPrior <= 2 ? 0.78 : 0.86;
  return {
    pts: Math.round(baseGames * ppgBase * ramp),
    reb: Math.round(baseGames * rpgBase * ramp),
    ast: Math.round(baseGames * apgBase * ramp),
    tpm: Math.round(baseGames * tpgBase * ramp),
    blk: Math.round(baseGames * bpgBase * ramp),
  };
}

/**
 * 构建当前时代初始全联盟历史总榜账本（自动过滤未出道的未来球星，并无缝融合本档现役球星！）
 */
export function buildInitialAllTimeCareerStats(
  players: Record<string, Player>,
  seasonYear: number
): Record<string, AllTimePlayerLedgerEntry> {
  const ledger: Record<string, AllTimePlayerLedgerEntry> = {};
  const activeByNorm = new Set<string>();

  for (const p of Object.values(players)) {
    activeByNorm.add(normKey(p.englishName));
    const base = estimatePreSeasonCareerBase(p, seasonYear);
    ledger[p.id] = {
      playerId: p.id,
      name: p.name,
      englishName: p.englishName,
      teamId: p.teamId,
      pts: base.pts,
      reb: base.reb,
      ast: base.ast,
      tpm: base.tpm,
      blk: base.blk,
      active: true,
    };
  }

  // 注入在该时代之前已活跃/退役的真实历史丰碑（不与现役名单重名冲突）
  for (const seed of HISTORICAL_ALL_TIME_SEEDS) {
    if (activeByNorm.has(normKey(seed.englishName))) continue;
    // 若该名宿巅峰晚于当前赛季 4 年以上，则在此历史年代尚未创造该纪录
    if (seed.peakSeasonYear > seasonYear + 2) continue;
    ledger[seed.key] = {
      playerId: seed.key,
      name: seed.name,
      englishName: seed.englishName,
      teamId: seed.teamId,
      pts: seed.pts,
      reb: seed.reb,
      ast: seed.ast,
      tpm: seed.tpm,
      blk: seed.blk,
      active: false,
    };
  }

  return ledger;
}

const MILESTONE_THRESHOLDS: Record<AllTimeMetric, number[]> = {
  pts: [20000, 25000, 30000, 35000, 40000, 45000],
  reb: [10000, 12000, 15000, 18000, 20000],
  ast: [8000, 10000, 12000, 15000],
  tpm: [2000, 2500, 3000, 3500, 4000, 4500],
  blk: [1500, 2000, 2500, 3000, 3500],
};

/**
 * 逐场将常规赛真实 Box Score 累加进历史总榜账本，并在跨越万分里程碑或登顶历史第一时自动生成重大新闻！
 */
export function accumulateAllTimeCareerStats(
  league: Pick<LeagueState, 'players' | 'seasonYear' | 'allTimeCareerStats'>,
  sim: Pick<FullGameSimulation, 'finalBoxScore'>,
  dateStr: string
): {
  nextLedger: Record<string, AllTimePlayerLedgerEntry>;
  milestoneNews: LeagueNewsItem[];
} {
  const baseLedger =
    league.allTimeCareerStats && Object.keys(league.allTimeCareerStats).length > 0
      ? league.allTimeCareerStats
      : buildInitialAllTimeCareerStats(league.players, league.seasonYear);

  const nextLedger: Record<string, AllTimePlayerLedgerEntry> = { ...baseLedger };
  const milestoneNews: LeagueNewsItem[] = [];

  // 记录赛前各项历史第一分数，用于判定是否诞生新历史第一！
  const prevTop: Record<AllTimeMetric, { id: string; value: number }> = {
    pts: { id: '', value: 0 },
    reb: { id: '', value: 0 },
    ast: { id: '', value: 0 },
    tpm: { id: '', value: 0 },
    blk: { id: '', value: 0 },
  };
  for (const entry of Object.values(nextLedger)) {
    for (const m of ALL_TIME_METRICS) {
      if (entry[m.id] > prevTop[m.id].value) {
        prevTop[m.id] = { id: entry.playerId, value: entry[m.id] };
      }
    }
  }

  for (const box of Object.values(sim.finalBoxScore)) {
    const p = league.players[box.playerId];
    const existing = nextLedger[box.playerId];
    const prev: AllTimePlayerLedgerEntry = existing ?? {
      playerId: box.playerId,
      name: p?.name ?? box.name,
      englishName: p?.englishName ?? box.name,
      teamId: box.teamId,
      pts: 0,
      reb: 0,
      ast: 0,
      tpm: 0,
      blk: 0,
      active: true,
    };
    const updated: AllTimePlayerLedgerEntry = {
      ...prev,
      name: p?.name ?? prev.name,
      teamId: box.teamId,
      active: true,
      pts: prev.pts + box.pts,
      reb: prev.reb + box.reb,
      ast: prev.ast + box.ast,
      tpm: prev.tpm + box.tpm,
      blk: prev.blk + box.blk,
    };
    nextLedger[box.playerId] = updated;

    // 仅针对明星/历史级别跨越生成里程碑快讯，避免信息噪音
    for (const meta of ALL_TIME_METRICS) {
      const m = meta.id;
      const beforeVal = prev[m];
      const afterVal = updated[m];
      if (afterVal === beforeVal) continue;

      // 1. 登顶 NBA 历史第一！
      if (
        prevTop[m].value > 0 &&
        prevTop[m].id !== box.playerId &&
        beforeVal <= prevTop[m].value &&
        afterVal > prevTop[m].value
      ) {
        prevTop[m] = { id: box.playerId, value: afterVal };
        milestoneNews.push({
          id: `news-alltime-no1-${m}-${box.playerId}-${afterVal}`,
          date: dateStr,
          category: 'record',
          headline: `👑 见证历史！${updated.name} 正式登顶 NBA ${meta.label}历史第一（${afterVal.toLocaleString()} ${meta.unit}）！`,
          detail: `在今日对阵中，${updated.name} 凭单场 ${box[m]} ${meta.unit}的精彩演出，正式加冕联盟新任${meta.label}之王！`,
        });
        continue;
      }

      // 2. 跨越历史级整数大关
      for (const threshold of MILESTONE_THRESHOLDS[m]) {
        if (beforeVal < threshold && afterVal >= threshold) {
          milestoneNews.push({
            id: `news-milestone-${m}-${threshold}-${box.playerId}`,
            date: dateStr,
            category: 'record',
            headline: `🏅 里程碑达成！${updated.name} 生涯突破 ${threshold.toLocaleString()} ${meta.unit}（${meta.label}）`,
            detail: `${updated.name} 常规赛生涯累计已达 ${afterVal.toLocaleString()} ${meta.unit}，正式铭刻入 NBA 联盟年鉴史册！`,
          });
        }
      }
    }
  }

  return { nextLedger, milestoneNews };
}

/**
 * 高性能就地批累加单场 BoxScore 至已克隆的生涯历史总榜（供全联盟 AI 互赛 / 直通季后赛千场同步使用，零漏记且零对象爆炸）
 */
export function accumulateBoxScoreToAllTimeLedgerMutable(
  ledgerMutable: Record<string, AllTimePlayerLedgerEntry>,
  players: Record<string, Player>,
  finalBoxScore: Record<string, PlayerBoxLine>
): void {
  for (const box of Object.values(finalBoxScore)) {
    if (box.minutesPlayed <= 0 && box.pts === 0 && box.reb === 0 && box.ast === 0) continue;
    const p = players[box.playerId];
    const prev = ledgerMutable[box.playerId];
    if (prev) {
      prev.name = p?.name ?? prev.name;
      prev.teamId = box.teamId;
      prev.active = true;
      prev.pts += box.pts;
      prev.reb += box.reb;
      prev.ast += box.ast;
      prev.tpm += box.tpm;
      prev.blk += box.blk;
    } else {
      ledgerMutable[box.playerId] = {
        playerId: box.playerId,
        name: p?.name ?? box.name,
        englishName: p?.englishName ?? box.name,
        teamId: box.teamId,
        pts: box.pts,
        reb: box.reb,
        ast: box.ast,
        tpm: box.tpm,
        blk: box.blk,
        active: true,
      };
    }
  }
}

/**
 * 批量累加多场常规赛（用于按周/直通季后赛等 AI 同步结算后，保持历史总榜不漏记）
 */
export function syncRetiredStatusToAllTimeLedger(
  ledger: Record<string, AllTimePlayerLedgerEntry> | undefined,
  activePlayers: Record<string, Player>,
  seasonYear: number
): Record<string, AllTimePlayerLedgerEntry> {
  const base =
    ledger && Object.keys(ledger).length > 0
      ? { ...ledger }
      : buildInitialAllTimeCareerStats(activePlayers, seasonYear);

  for (const [id, entry] of Object.entries(base)) {
    const active = activePlayers[id];
    if (active) {
      base[id] = {
        ...entry,
        name: active.name,
        teamId: active.teamId,
        active: true,
      };
    } else if (entry.active) {
      base[id] = { ...entry, active: false };
    }
  }

  for (const p of Object.values(activePlayers)) {
    if (!base[p.id]) {
      base[p.id] = {
        playerId: p.id,
        name: p.name,
        englishName: p.englishName,
        teamId: p.teamId,
        pts: Math.round(p.stats.totalPts ?? p.stats.gp * p.stats.ppg),
        reb: Math.round(p.stats.gp * p.stats.rpg),
        ast: Math.round(p.stats.gp * p.stats.apg),
        tpm: Math.round(p.stats.totalTpm ?? 0),
        blk: Math.round(p.stats.gp * p.stats.bpg),
        active: true,
      };
    }
  }
  return base;
}

export function getAllTimeLeaderboard(
  league: LeagueState,
  metric: AllTimeMetric,
  limit = 15
): Array<AllTimePlayerLedgerEntry & { rank: number; value: number; isUserTeam: boolean }> {
  const ledger =
    league.allTimeCareerStats && Object.keys(league.allTimeCareerStats).length > 0
      ? league.allTimeCareerStats
      : buildInitialAllTimeCareerStats(league.players, league.seasonYear);

  return Object.values(ledger)
    .filter((e) => e[metric] > 0)
    .sort((a, b) => b[metric] - a[metric] || b.pts - a.pts)
    .slice(0, limit)
    .map((entry, idx) => ({
      ...entry,
      rank: idx + 1,
      value: entry[metric],
      isUserTeam: entry.active && entry.teamId === league.userTeamId,
    }));
}

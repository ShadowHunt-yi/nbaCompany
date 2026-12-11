import type { LeagueState, Player, PlayerRatings, Position } from '@/domain';
import { repairTeamRosterReferences } from '@/engine/freeAgency';

export interface OfficialNbaIndexEntry {
  id: number;
  fullName: string;
  isActive: boolean;
}

export interface LiveSnapshotPlayer {
  nbaPersonId?: number;
  espnId?: number;
  englishName: string;
  teamId: string;
  age?: number;
  position?: Position;
  jersey?: number;
  height?: string;
  weightKg?: number;
  salary?: number;
  ovr?: number;
  pot?: number;
  ratings?: PlayerRatings;
  stats?: Player['stats'];
}

export interface LiveNbaSnapshot {
  meta: {
    source: string;
    season: string;
    syncedAt: string;
    playerCount: number;
    teamStandingsCount: number;
    historicalCatalogCount?: number;
  };
  standings: Record<string, { wins: number; losses: number }>;
  players: LiveSnapshotPlayer[];
}

/**
 * 将 scripts/sync_nba_data.py 拉取的官方快照无损合并至当前 LeagueState：
 * - 更新 30 支球队的官方实时胜负战绩
 * - 匹配英文名自动更新球员最新所属球队、年龄、球衣、身高体重、真实场均数据与 OVR/六维属性
 * - 完整保留中文常用名、CBA 合同条款（NTC / 交易保证金 / 鸟权）与 Dynamic Duo
 */
export function hydrateLeagueWithSnapshot(
  base: LeagueState,
  snapshot: LiveNbaSnapshot
): LeagueState {
  const nextTeams = { ...base.teams };
  for (const [abbr, rec] of Object.entries(snapshot.standings)) {
    if (nextTeams[abbr] && (rec.wins > 0 || rec.losses > 0)) {
      nextTeams[abbr] = {
        ...nextTeams[abbr],
        wins: rec.wins,
        losses: rec.losses,
      };
    }
  }

  const playersByEngName = new Map<string, string>();
  for (const p of Object.values(base.players)) {
    playersByEngName.set(p.englishName.trim().toLowerCase(), p.id);
  }

  const nextPlayers = { ...base.players };
  const changedTeamIds = new Set<string>();
  for (const live of snapshot.players) {
    const key = live.englishName.trim().toLowerCase();
    const existingId = playersByEngName.get(key);
    if (!existingId) continue;
    const prev = nextPlayers[existingId];
    if (!prev) continue;

    const nextTeamId = nextTeams[live.teamId] ? live.teamId : prev.teamId;
    if (nextTeamId !== prev.teamId) {
      changedTeamIds.add(prev.teamId);
      changedTeamIds.add(nextTeamId);
    }

    nextPlayers[existingId] = {
      ...prev,
      teamId: nextTeamId,
      age: live.age ?? prev.age,
      position: live.position ?? prev.position,
      jersey: live.jersey ?? prev.jersey,
      height: live.height ?? prev.height,
      weightKg: live.weightKg ?? prev.weightKg,
      ovr: live.ovr ?? prev.ovr,
      pot: live.pot ?? prev.pot,
      ratings: live.ratings ?? prev.ratings,
      stats: live.stats ?? prev.stats,
      contract: live.salary && live.salary > 0
        ? {
            ...prev.contract,
            currentSalary: live.salary,
            annualSalaries: prev.contract.annualSalaries.map((s, idx) =>
              idx === 0 ? live.salary! : s
            ),
          }
        : prev.contract,
    };
  }

  // 清理实时同步换队后产生的跨队 Ghost Dynamic Duo 引用
  for (const pid of Object.keys(nextPlayers)) {
    const p = nextPlayers[pid];
    if (p.dynamicDuoWith) {
      const partner = nextPlayers[p.dynamicDuoWith];
      if (!partner || partner.teamId !== p.teamId) {
        nextPlayers[pid] = { ...p, dynamicDuoWith: undefined, dynamicDuoName: undefined };
      }
    }
  }

  for (const tid of changedTeamIds) {
    if (nextTeams[tid]) {
      const repaired = repairTeamRosterReferences(nextTeams[tid], nextPlayers);
      const teamPayroll =
        Object.values(nextPlayers)
          .filter((p) => p.teamId === tid)
          .reduce((s, p) => s + p.contract.currentSalary, 0) +
        (repaired.capHoldsTotal ?? 0) +
        (repaired.deadCapTotal ?? 0);
      const isUnderCap = teamPayroll < base.capRules.salaryCap;
      const isOverFirst = base.seasonYear >= 2024 && teamPayroll >= base.capRules.firstApron;
      const isOverSecond = base.seasonYear >= 2024 && teamPayroll >= base.capRules.secondApron;
      nextTeams[tid] = {
        ...repaired,
        exceptions: {
          ...repaired.exceptions,
          fullMleRemaining: !isUnderCap && !isOverFirst ? base.capRules.fullMle : 0,
          taxpayerMleRemaining: isOverFirst && !isOverSecond ? base.capRules.taxpayerMle : 0,
          roomMleRemaining: isUnderCap ? base.capRules.roomMle : 0,
          baeAvailable: !isUnderCap && !isOverFirst,
        },
      };
    }
  }

  return {
    ...base,
    teams: nextTeams,
    players: nextPlayers,
  };
}

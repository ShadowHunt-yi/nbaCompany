import { computeTrueShootingPct, type Player, type PlayerRatings, type Position } from '@/domain';

/**
 * 紧凑历史星辰单季快照元组（由 scripts/build_era_snapshots.py 基于 FiveThirtyEight CC-BY 4.0 生成）
 * [startYear, teamId, pos, age, ovr, [fin,sht,ply,def,reb,ath], [gp,mpg,ppg,rpg,apg,tsPct,threePct,usgPct,raptorWar]]
 */
export type StarEraTuple = [
  number,
  string,
  Position,
  number,
  number,
  [number, number, number, number, number, number],
  [number, number, number, number, number, number, number, number, number]
];

export interface StarEraSnapshot {
  key: string;
  startYear: number;
  seasonLabel: string;
  teamId: string;
  pos: Position;
  age: number;
  ovr: number;
  ratings: PlayerRatings;
  stats: {
    gp: number;
    mpg: number;
    ppg: number;
    rpg: number;
    apg: number;
    tsPct: number;
    threePct: number;
    usgPct: number;
    raptorWar: number;
  };
  isModernCurrent?: boolean;
  dataSource: string;
}

interface StarEraTimelineJson {
  meta: {
    source: string;
    license: string;
    coverage: string;
  };
  stars: Record<string, StarEraTuple[]>;
}

let timelineCache: Record<string, StarEraTuple[]> | null = null;
let timelinePromise: Promise<Record<string, StarEraTuple[]>> | null = null;

/**
 * 按需懒加载全历史 146 位标志球星逐年档案（1979–80 至 2018–19，首屏 0 字节预载）
 */
export async function ensureStarEraTimelineLoaded(): Promise<Record<string, StarEraTuple[]>> {
  if (timelineCache) return timelineCache;
  if (!timelinePromise) {
    timelinePromise = import('./generated/starEraTimeline.json')
      .then((mod) => {
        const data = (mod.default ?? mod) as unknown as StarEraTimelineJson;
        timelineCache = data.stars ?? {};
        timelinePromise = null;
        return timelineCache;
      })
      .catch(() => {
        timelinePromise = null;
        return {};
      });
  }
  return timelinePromise;
}

/** 同步读取已缓存的逐年档案（未加载时返回 null，不阻塞首屏渲染） */
export function getCachedStarEraTimeline(): Record<string, StarEraTuple[]> | null {
  return timelineCache;
}

function normalizeLookupName(raw: string): string {
  return raw
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[\u2018\u2019'`]/g, "'")
    .trim()
    .toLowerCase();
}

export function tupleToStarEraSnapshot(t: StarEraTuple): StarEraSnapshot {
  const [startYear, teamId, pos, age, ovr, r6, st] = t;
  return {
    key: `${startYear}-${teamId}`,
    startYear,
    seasonLabel: `${startYear}–${String(startYear + 1).slice(-2)}`,
    teamId,
    pos,
    age,
    ovr,
    ratings: {
      finishing: r6[0],
      shooting: r6[1],
      playmaking: r6[2],
      defense: r6[3],
      rebounding: r6[4],
      athleticism: r6[5],
    },
    stats: {
      gp: st[0],
      mpg: st[1],
      ppg: st[2],
      rpg: st[3],
      apg: st[4],
      tsPct: st[5],
      threePct: st[6],
      usgPct: st[7],
      raptorWar: st[8],
    },
    dataSource: 'FiveThirtyEight CC-BY 4.0',
  };
}

/**
 * 获取某位球星在所有可用历史赛季 + 当前执教/现代版本中的跨年代快照列表（按年份升序）。
 * 若传入 currentPlayer，自动将其当前档中的版本（例如 2026–27 41岁费城詹姆斯 或 2015–16 31岁骑士詹姆斯）并入时间轴！
 */
export async function getPlayerCrossEraSnapshots(
  englishName: string,
  currentPlayer?: Player | null,
  currentSeasonYear = 2027
): Promise<StarEraSnapshot[]> {
  const stars = await ensureStarEraTimelineLoaded();
  const target = normalizeLookupName(englishName);

  let matchedTuples: StarEraTuple[] | undefined = stars[englishName];
  if (!matchedTuples) {
    for (const [k, v] of Object.entries(stars)) {
      if (normalizeLookupName(k) === target) {
        matchedTuples = v;
        break;
      }
    }
  }

  const mapByYear = new Map<number, StarEraSnapshot>();
  if (matchedTuples) {
    for (const t of matchedTuples) {
      mapByYear.set(t[0], tupleToStarEraSnapshot(t));
    }
  }

  // 若当前存档内该球员处于 2020+ 现代赛季（或未被 CSV 覆盖的年份），并入当前版本供直接与 2010/2015/2018 对比！
  if (currentPlayer) {
    const curStartYear = currentPlayer.historicalBaseline
      ? Number(currentPlayer.historicalBaseline.seasonLabel.slice(0, 4)) || currentSeasonYear - 1
      : currentSeasonYear - 1;
    if (!mapByYear.has(curStartYear)) {
      const st = currentPlayer.stats;
      const hb = currentPlayer.historicalBaseline;
      const computedTs =
        st.gp > 0
          ? Number(computeTrueShootingPct(st).toFixed(1))
          : Number(Math.max(46, Math.min(68, 49 + (currentPlayer.ratings.shooting - 70) * 0.28 + (currentPlayer.ratings.finishing - 70) * 0.16)).toFixed(1));
      const computedUsg =
        st.gp > 0 && st.mpg > 0
          ? Number(
              Math.max(
                12,
                Math.min(38, ((st.ppg + st.apg * 0.72) / Math.max(12, st.mpg)) * 28.5)
              ).toFixed(1)
            )
          : Number(
              Math.max(
                13,
                Math.min(36, 15 + Math.max(0, currentPlayer.ovr - 72) * 0.68)
              ).toFixed(1)
            );
      mapByYear.set(curStartYear, {
        key: `${curStartYear}-${currentPlayer.teamId}-cur`,
        startYear: curStartYear,
        seasonLabel: hb?.seasonLabel ?? `${curStartYear}–${String(curStartYear + 1).slice(-2)}`,
        teamId: hb?.teamAbbr ?? currentPlayer.teamId,
        pos: currentPlayer.position,
        age: currentPlayer.age,
        ovr: currentPlayer.ovr,
        ratings: { ...currentPlayer.ratings },
        stats: {
          gp: hb?.gp ?? st.gp,
          mpg: hb?.mpg ?? st.mpg,
          ppg: hb?.ppg ?? st.ppg,
          rpg: hb?.rpg ?? st.rpg,
          apg: hb?.apg ?? st.apg,
          tsPct: hb?.tsPct ?? computedTs,
          threePct: hb?.threePct ?? st.tpPct,
          usgPct: hb?.usgPct ?? computedUsg,
          raptorWar: hb?.raptorWar ?? 0,
        },
        isModernCurrent: curStartYear >= 2025,
        dataSource: hb?.dataSource ?? '2026–27 现役动态评估',
      });
    }
  }

  return Array.from(mapByYear.values()).sort((a, b) => a.startYear - b.startYear);
}

/**
 * 为跨年代对比面板挑选最具代表性的精选版本（最多 6 个锚点，如 03新秀 / 10热火 / 15骑士 / 18湖人 / 26费城），
 * 同时保留完整历年列表供深度浏览。
 */
export function pickHeadlineEraSnapshots(all: StarEraSnapshot[]): StarEraSnapshot[] {
  if (all.length <= 6) return all;
  const preferredYears = new Set([1984, 1987, 1991, 1996, 2002, 2003, 2008, 2010, 2012, 2015, 2018, 2026]);
  const picked = new Map<number, StarEraSnapshot>();

  // 1. 必选首季（新秀期）、峰值 OVR 季、末季（含现役版）
  picked.set(all[0].startYear, all[0]);
  const peak = [...all].sort((a, b) => b.ovr - a.ovr || b.stats.raptorWar - a.stats.raptorWar)[0];
  picked.set(peak.startYear, peak);
  picked.set(all[all.length - 1].startYear, all[all.length - 1]);

  // 2. 优先补齐经典年代锚点（1984/1991/1996/2002/2010/2015/2018/2026）与转会首年
  for (const s of all) {
    if (picked.size >= 6) break;
    if (preferredYears.has(s.startYear)) {
      picked.set(s.startYear, s);
    }
  }
  for (let i = 1; i < all.length && picked.size < 6; i++) {
    if (all[i].teamId !== all[i - 1].teamId) {
      picked.set(all[i].startYear, all[i]);
    }
  }
  return Array.from(picked.values()).sort((a, b) => a.startYear - b.startYear);
}

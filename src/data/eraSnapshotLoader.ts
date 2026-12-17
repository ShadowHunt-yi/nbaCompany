import type { Position } from '@/domain';

export type EraSnapshotTuple = [
  string, // englishName
  string, // zhName
  string, // teamId
  Position, // pos
  number, // age
  number, // ovr
  number, // pot
  [number, number, number, number, number, number], // [fin, sht, ply, def, reb, ath]
  [number, number, number, number, number, number, number, number, number, number, number] // [gp, mpg, ppg, rpg, apg, tsPct, threePct, usgPct, threePar, ftar, war]
];

export interface EraSnapshotPayload {
  startYear: number;
  source: string;
  players: EraSnapshotTuple[];
}

/** 紧凑历史新秀元组：[englishName, zhName, pos, age, rookieOvr, peakPot] */
export type HistoricalDraftTuple = [string, string, Position, number, number, number];

export const PRESET_ERA_YEARS = [1984, 1991, 1996, 2002, 2010, 2015, 2018, 2020, 2023, 2024] as const;

const eraCache = new Map<number, EraSnapshotPayload>();
const eraInFlight = new Map<number, Promise<EraSnapshotPayload | null>>();

let draftClassesCache: Record<string, HistoricalDraftTuple[]> | null = null;
let draftClassesPromise: Promise<Record<string, HistoricalDraftTuple[]>> | null = null;

export function getCachedEraSnapshot(startYear: number): EraSnapshotPayload | null {
  return eraCache.get(startYear) ?? null;
}

export function setEraSnapshotCache(startYear: number, payload: EraSnapshotPayload): void {
  eraCache.set(startYear, payload);
}

export function getCachedHistoricalDraftClass(draftYear: number): HistoricalDraftTuple[] | null {
  if (!draftClassesCache) return null;
  return draftClassesCache[String(draftYear)] ?? null;
}

export function setHistoricalDraftClassesCache(classes: Record<string, HistoricalDraftTuple[]>): void {
  draftClassesCache = classes;
}

async function importEraChunk(startYear: number): Promise<EraSnapshotPayload | null> {
  switch (startYear) {
    case 1984:
      return ((await import('./generated/eras/era-1984.json')).default ?? null) as unknown as EraSnapshotPayload | null;
    case 1991:
      return ((await import('./generated/eras/era-1991.json')).default ?? null) as unknown as EraSnapshotPayload | null;
    case 1996:
      return ((await import('./generated/eras/era-1996.json')).default ?? null) as unknown as EraSnapshotPayload | null;
    case 2002:
      return ((await import('./generated/eras/era-2002.json')).default ?? null) as unknown as EraSnapshotPayload | null;
    case 2010:
      return ((await import('./generated/eras/era-2010.json')).default ?? null) as unknown as EraSnapshotPayload | null;
    case 2015:
      return ((await import('./generated/eras/era-2015.json')).default ?? null) as unknown as EraSnapshotPayload | null;
    case 2018:
      return ((await import('./generated/eras/era-2018.json')).default ?? null) as unknown as EraSnapshotPayload | null;
    case 2020:
      return ((await import('./generated/eras/era-2020.json')).default ?? null) as unknown as EraSnapshotPayload | null;
    case 2023:
      return ((await import('./generated/eras/era-2023.json')).default ?? null) as unknown as EraSnapshotPayload | null;
    case 2024:
      return ((await import('./generated/eras/era-2024.json')).default ?? null) as unknown as EraSnapshotPayload | null;
    default:
      return null;
  }
}

/**
 * 按需动态懒加载单个经典年代真实快照（每个年代仅 ~14 KB gzip，首屏 0 字节预载！）
 */
export async function ensureEraSnapshotLoaded(startYear: number): Promise<EraSnapshotPayload | null> {
  if (eraCache.has(startYear)) return eraCache.get(startYear)!;
  const inflight = eraInFlight.get(startYear);
  if (inflight) return inflight;
  const p = importEraChunk(startYear)
    .then((payload) => {
      eraInFlight.delete(startYear);
      if (payload) eraCache.set(startYear, payload);
      return payload;
    })
    .catch(() => {
      eraInFlight.delete(startYear);
      return null;
    });
  eraInFlight.set(startYear, p);
  return p;
}

/**
 * 按需动态懒加载 1980–2024 共 45 届真实历史新秀选秀池（仅 34 KB，首屏 0 字节预载！）
 */
export async function ensureHistoricalDraftClassesLoaded(): Promise<Record<string, HistoricalDraftTuple[]>> {
  if (draftClassesCache) return draftClassesCache;
  if (!draftClassesPromise) {
    draftClassesPromise = import('./generated/historicalDraftClasses.json')
      .then((mod) => {
        const data = (mod.default ?? mod) as unknown as { classes?: Record<string, HistoricalDraftTuple[]> };
        draftClassesCache = data.classes ?? {};
        draftClassesPromise = null;
        return draftClassesCache;
      })
      .catch(() => {
        draftClassesPromise = null;
        return {};
      });
  }
  return draftClassesPromise;
}

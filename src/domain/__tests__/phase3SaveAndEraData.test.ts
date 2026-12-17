import { describe, expect, it, vi } from 'vitest';
import * as initialLeagueModule from '@/data/initialLeague';
import { normalizePlayerDedupKey, resolveHistoricalZhName } from '@/data/historicalZhNames';
import type { EraSnapshotTuple } from '@/data/eraSnapshotLoader';
import era1984Raw from '@/data/generated/eras/era-1984.json';
import era1991Raw from '@/data/generated/eras/era-1991.json';
import era1996Raw from '@/data/generated/eras/era-1996.json';
import era2002Raw from '@/data/generated/eras/era-2002.json';
import era2010Raw from '@/data/generated/eras/era-2010.json';
import era2015Raw from '@/data/generated/eras/era-2015.json';
import era2018Raw from '@/data/generated/eras/era-2018.json';
import era2020Raw from '@/data/generated/eras/era-2020.json';
import era2023Raw from '@/data/generated/eras/era-2023.json';
import era2024Raw from '@/data/generated/eras/era-2024.json';
import {
  createEmptyTeamsShell,
  createEraLeagueState,
  deduplicateEraSnapshotTuples,
} from '@/engine/eraGenerator';
import {
  MAX_INBOX_ENTRIES,
  MAX_LEAGUE_NEWS_ENTRIES,
  MAX_TRADE_HISTORY_ENTRIES,
  migrateSavePayload,
  parseSavePayload,
  serializeSavePayload,
  validateSavePayload,
  type SavePayload,
} from '@/storage/saveRepository';

const CLASSIC_ERA_YEARS = [1984, 1991, 1996, 2002, 2010, 2015, 2018, 2020, 2023, 2024] as const;

interface RawEraFile {
  startYear: number;
  source: string;
  players: EraSnapshotTuple[];
}

const RAW_ERA_FILES: Record<(typeof CLASSIC_ERA_YEARS)[number], RawEraFile> = {
  1984: era1984Raw as RawEraFile,
  1991: era1991Raw as RawEraFile,
  1996: era1996Raw as RawEraFile,
  2002: era2002Raw as RawEraFile,
  2010: era2010Raw as RawEraFile,
  2015: era2015Raw as RawEraFile,
  2018: era2018Raw as RawEraFile,
  2020: era2020Raw as RawEraFile,
  2023: era2023Raw as RawEraFile,
  2024: era2024Raw as RawEraFile,
};

function loadRawEraFile(year: (typeof CLASSIC_ERA_YEARS)[number]): RawEraFile {
  return RAW_ERA_FILES[year];
}

describe('Phase 3 Audit Fixes: Save Schema Governance, Historical Startup Shell & Era Data Integrity', () => {
  it('1. era-2020.json and all 10 historical era snapshots have 0 case/alias duplicate players', () => {
    for (const yr of CLASSIC_ERA_YEARS) {
      const data = loadRawEraFile(yr);
      expect(data.players.length).toBeGreaterThanOrEqual(290);

      const seenGlobal = new Map<string, string>();
      const seenByTeam = new Map<string, Set<string>>();

      for (const tuple of data.players) {
        const [eng, , teamId] = tuple;
        const dedupKey = normalizePlayerDedupKey(eng);

        expect(
          seenGlobal.has(dedupKey),
          `era-${yr}.json has duplicate normalized player "${eng}" colliding with "${seenGlobal.get(dedupKey)}"`
        ).toBe(false);
        seenGlobal.set(dedupKey, eng);

        const teamSet = seenByTeam.get(teamId) ?? new Set<string>();
        expect(
          teamSet.has(dedupKey),
          `era-${yr}.json team ${teamId} has duplicate player "${eng}"`
        ).toBe(false);
        teamSet.add(dedupKey);
        seenByTeam.set(teamId, teamSet);
      }
    }

    // Explicitly verify previously duplicated era-2020.json players retain their complete canonical entries
    const era2020 = loadRawEraFile(2020);
    const aytonEntries = era2020.players.filter(
      (p) => normalizePlayerDedupKey(p[0]) === 'deandre ayton'
    );
    expect(aytonEntries.length).toBe(1);
    expect(aytonEntries[0][1]).toBe('德安德烈·艾顿');
    expect(aytonEntries[0][2]).toBe('PHX');

    const claxtonEntries = era2020.players.filter(
      (p) => normalizePlayerDedupKey(p[0]) === 'nic claxton'
    );
    expect(claxtonEntries.length).toBe(1);
    expect(claxtonEntries[0][1]).toBe('尼克·克拉克斯顿');
    expect(claxtonEntries[0][2]).toBe('BKN');

    const bambaEntries = era2020.players.filter(
      (p) => normalizePlayerDedupKey(p[0]) === 'mo bamba'
    );
    expect(bambaEntries.length).toBe(1);
    expect(bambaEntries[0][2]).toBe('ORL');

    const kmjEntries = era2020.players.filter(
      (p) => normalizePlayerDedupKey(p[0]) === 'kj martin'
    );
    expect(kmjEntries.length).toBe(1);
    expect(kmjEntries[0][2]).toBe('HOU');
  });

  it('2. deduplicateEraSnapshotTuples eliminates case & alias variants while preferring entries with Chinese names', () => {
    const baseStats: EraSnapshotTuple[8] = [69, 30.7, 14.4, 10.5, 1.4, 65.3, 20.0, 18.2, 2.0, 24.0, 6.2];
    const baseR6: EraSnapshotTuple[7] = [88, 70, 62, 82, 86, 84];

    const dirtyTuples: EraSnapshotTuple[] = [
      ['DeAndre Ayton', '', 'PHX', 'C', 22, 84, 90, baseR6, baseStats],
      ['Deandre Ayton', '德安德烈·艾顿', 'PHX', 'C', 22, 84, 90, baseR6, baseStats],
      ['Nicolas Claxton', '', 'BKN', 'C', 22, 74, 82, baseR6, baseStats],
      ['Nic Claxton', '尼克·克拉克斯顿', 'BKN', 'C', 22, 74, 82, baseR6, baseStats],
      ['Mohamed Bamba', '', 'ORL', 'C', 23, 75, 81, baseR6, baseStats],
      ['Mo Bamba', '穆罕默德·班巴', 'ORL', 'C', 23, 75, 81, baseR6, baseStats],
      ['Kenyon Martin Jr.', '', 'HOU', 'PF', 20, 74, 82, baseR6, baseStats],
      ['KJ Martin', '小肯扬·马丁', 'HOU', 'PF', 20, 74, 82, baseR6, baseStats],
      // Father vs son must NOT be collapsed into one person
      ['Gary Payton', '加里·佩顿', 'OKC', 'PG', 28, 93, 93, baseR6, baseStats],
      ['Gary Payton II', '小加里·佩顿', 'GSW', 'SG', 30, 76, 76, baseR6, baseStats],
    ];

    const cleaned = deduplicateEraSnapshotTuples(dirtyTuples);
    expect(cleaned.length).toBe(6);
    expect(cleaned.find((t) => normalizePlayerDedupKey(t[0]) === 'deandre ayton')?.[1]).toBe('德安德烈·艾顿');
    expect(cleaned.find((t) => normalizePlayerDedupKey(t[0]) === 'nic claxton')?.[1]).toBe('尼克·克拉克斯顿');
    expect(cleaned.find((t) => normalizePlayerDedupKey(t[0]) === 'mo bamba')?.[1]).toBe('穆罕默德·班巴');
    expect(cleaned.find((t) => normalizePlayerDedupKey(t[0]) === 'kj martin')?.[1]).toBe('小肯扬·马丁');
    expect(cleaned.some((t) => t[0] === 'Gary Payton')).toBe(true);
    expect(cleaned.some((t) => t[0] === 'Gary Payton II')).toBe(true);
  });

  it('3. historical Chinese-name enrichment measurably reduces missing zhName across all 10 eras without collisions', () => {
    let rawMissingTotal = 0;
    let enrichedMissingTotal = 0;
    let highOvrMissingAfter = 0;

    for (const yr of CLASSIC_ERA_YEARS) {
      const data = loadRawEraFile(yr);
      for (const tuple of data.players) {
        const [eng, zhRaw, , , , ovr] = tuple;
        if (!zhRaw) {
          rawMissingTotal += 1;
          const resolved = resolveHistoricalZhName(eng, zhRaw);
          if (!resolved) {
            enrichedMissingTotal += 1;
            if (ovr >= 78) highOvrMissingAfter += 1;
          }
        }
      }
    }

    // Must recover at least 400 missing Chinese names across the 10 eras and achieve 100% coverage for OVR >= 78!
    const recoveredCount = rawMissingTotal - enrichedMissingTotal;
    expect(recoveredCount).toBeGreaterThanOrEqual(400);
    expect(highOvrMissingAfter).toBe(0);

    // Spot-check notable cross-era All-Stars/starters & alias resolutions
    expect(resolveHistoricalZhName('R.J. Barrett', '')).toBe('RJ·巴雷特');
    expect(resolveHistoricalZhName('Kevin Martin', '')).toBe('凯文·马丁');
    expect(resolveHistoricalZhName('Josh Smith', '')).toBe('约什·史密斯');
    expect(resolveHistoricalZhName('Danny Granger', '')).toBe('丹尼·格兰杰');
    expect(resolveHistoricalZhName('Enes Freedom', '')).toBe('埃内斯·坎特');
    expect(resolveHistoricalZhName('Otto Porter Jr.', '')).toBe('奥托·波特');
    expect(resolveHistoricalZhName('Mo Bamba', '')).toBe('穆罕默德·班巴');
    expect(resolveHistoricalZhName('KJ Martin', '')).toBe('小肯扬·马丁');
    expect(resolveHistoricalZhName('Sam Hauser', '')).toBe('萨姆·豪瑟');

    // Hydrating era 2020 & 2024 produces localized display names with 0 duplicates on any team
    const era2020 = createEraLeagueState(2020, 'PHX');
    const barrett20 = Object.values(era2020.players).find((p) => p.englishName === 'R.J. Barrett');
    expect(barrett20?.name).toBe('RJ·巴雷特');
    const bamba20 = Object.values(era2020.players).find((p) => p.englishName === 'Mo Bamba');
    expect(bamba20?.name).toBe('穆罕默德·班巴');
    expect(new Set(Object.values(era2020.players).map((p) => p.name)).size).toBe(360);
  });

  it('4. migrateSavePayload clamps corrupted numerical fields, backfills missing arrays, caps long-dynasty history, and rejects future versions', () => {
    const baseLeague = initialLeagueModule.createInitialLeagueState('LAL');
    const samplePlayerId = Object.keys(baseLeague.players)[0];
    const samplePlayer = baseLeague.players[samplePlayerId];

    // Construct a corrupted + bloated 30-season dynasty payload
    const hugeTradeHistory = Array.from({ length: 720 }, (_, i) => ({
      id: `tr-${i}`,
      date: `2045-02-${String((i % 28) + 1).padStart(2, '0')}`,
      mode: 'pro' as const,
      summary: `交易记录 #${i}`,
    }));
    const hugeLeagueNews = Array.from({ length: 650 }, (_, i) => ({
      id: `news-${i}`,
      date: '2045-03-01',
      category: 'ai-trade' as const,
      headline: `联盟动态 #${i}`,
      detail: '长周期王朝测试新闻',
    }));
    const hugeInbox = Array.from({ length: 280 }, (_, i) => ({
      id: `msg-${i}`,
      date: '2045-03-01',
      category: 'owner' as const,
      title: `邮件 #${i}`,
      body: '内容',
      read: true,
      resolved: true,
    }));

    const corruptedRaw = {
      version: 1,
      mode: 'pro',
      tradeHistory: hugeTradeHistory,
      league: {
        ...baseLeague,
        leagueNews: hugeLeagueNews,
        inbox: hugeInbox,
        // Intentionally omit optional arrays to verify defensive backfill
        playInResults: undefined,
        lotteryResults: undefined,
        freeAgents: undefined,
        hallOfFame: undefined,
        pendingOptions: undefined,
        buyoutPool: undefined,
        ownerGoals: undefined,
        dynastyHistory: undefined,
        scoutingPoints: 999,
        teams: {
          ...baseLeague.teams,
          LAL: {
            ...baseLeague.teams.LAL,
            wins: 120,
            losses: -5,
            chemistry: 180,
            gmTrust: -40,
            tactics: {
              ...baseLeague.teams.LAL.tactics,
              rotationMinutes: { [samplePlayerId]: 99 },
            },
          },
        },
        players: {
          ...baseLeague.players,
          [samplePlayerId]: {
            ...samplePlayer,
            age: 99,
            ovr: 150,
            pot: 12, // lower than clamped ovr -> must lift to >= ovr
            morale: -25,
            fatigue: 240,
            durability: 5,
            ratings: {
              finishing: 140,
              shooting: -10,
              playmaking: Number.NaN,
              defense: 105,
              rebounding: 0,
              athleticism: 999,
            },
            contract: {
              ...samplePlayer.contract,
              currentSalary: -5_000_000,
              yearsRemaining: 18,
              annualSalaries: [-100, 999_999_999],
            },
          },
        },
      },
    };

    const migrated = migrateSavePayload(corruptedRaw);

    // Numerical bounds clamped cleanly
    const fixedPlayer = migrated.league.players[samplePlayerId];
    expect(fixedPlayer.age).toBe(46);
    expect(fixedPlayer.ovr).toBe(99);
    expect(fixedPlayer.pot).toBe(99);
    expect(fixedPlayer.morale).toBe(0);
    expect(fixedPlayer.fatigue).toBe(100);
    expect(fixedPlayer.durability).toBe(30);
    expect(fixedPlayer.ratings.finishing).toBe(99);
    expect(fixedPlayer.ratings.shooting).toBe(25);
    expect(fixedPlayer.ratings.playmaking).toBe(65);
    expect(fixedPlayer.ratings.defense).toBe(99);
    expect(fixedPlayer.ratings.rebounding).toBe(25);
    expect(fixedPlayer.ratings.athleticism).toBe(99);
    expect(fixedPlayer.contract.currentSalary).toBe(0);
    expect(fixedPlayer.contract.yearsRemaining).toBe(7);
    expect(fixedPlayer.contract.annualSalaries).toEqual([0, 250_000_000]);

    // Team bounds clamped
    expect(migrated.league.teams.LAL.wins).toBe(82);
    expect(migrated.league.teams.LAL.losses).toBe(0);
    expect(migrated.league.teams.LAL.chemistry).toBe(100);
    expect(migrated.league.teams.LAL.gmTrust).toBe(0);
    expect(migrated.league.teams.LAL.tactics.rotationMinutes[samplePlayerId]).toBe(48);

    // Optional arrays/fields backfilled
    expect(migrated.league.playInResults).toEqual([]);
    expect(migrated.league.lotteryResults).toEqual([]);
    expect(migrated.league.freeAgents).toEqual([]);
    expect(migrated.league.hallOfFame).toEqual([]);
    expect(migrated.league.pendingOptions).toEqual([]);
    expect(migrated.league.buyoutPool).toEqual([]);
    expect(migrated.league.ownerGoals).toEqual([]);
    expect(migrated.league.dynastyHistory).toEqual([]);
    expect(migrated.league.scoutingPoints).toBe(99);

    // Long-dynasty history arrays strictly capped preserving newest items (index 0)
    expect(migrated.tradeHistory.length).toBe(MAX_TRADE_HISTORY_ENTRIES);
    expect(migrated.tradeHistory[0].id).toBe('tr-0');
    expect(migrated.league.leagueNews.length).toBe(MAX_LEAGUE_NEWS_ENTRIES);
    expect(migrated.league.leagueNews[0].id).toBe('news-0');
    expect(migrated.league.inbox.length).toBe(MAX_INBOX_ENTRIES);
    expect(migrated.league.inbox[0].id).toBe('msg-0');

    // serializeSavePayload also enforces history caps on save-side
    const serialized = serializeSavePayload({
      version: 1,
      mode: 'pro',
      league: { ...baseLeague, leagueNews: hugeLeagueNews },
      tradeHistory: hugeTradeHistory,
    } as SavePayload);
    const roundTripped = parseSavePayload(serialized);
    expect(roundTripped.tradeHistory.length).toBe(MAX_TRADE_HISTORY_ENTRIES);
    expect(roundTripped.league.leagueNews.length).toBe(MAX_LEAGUE_NEWS_ENTRIES);

    // Reject unsupported future schema versions (v2 / v99) & invalid versions (v0 / missing)
    expect(() => validateSavePayload({ ...migrated, version: 99 })).toThrow(/版本不受支持/);
    expect(() => migrateSavePayload({ ...migrated, version: 99 })).toThrow(/版本不受支持/);
    expect(() => validateSavePayload({ ...migrated, version: 2 })).toThrow(/版本不受支持/);
    expect(() => migrateSavePayload({ ...migrated, version: 0 })).toThrow(/版本号无效/);
    expect(() => migrateSavePayload({ ...migrated, version: undefined })).toThrow(/版本号无效/);
  });

  it('5. createEraLeagueState uses createEmptyTeamsShell() cleanly without constructing unused modern 2026-27 players', () => {
    const shell = createEmptyTeamsShell();
    expect(Object.keys(shell).length).toBe(30);
    for (const t of Object.values(shell)) {
      expect(t.wins).toBe(0);
      expect(t.losses).toBe(0);
      expect(t.capHoldsTotal).toBe(0);
      expect(t.deadCapTotal).toBe(0);
      expect(t.mentorships).toEqual([]);
      expect(Object.keys(t.tactics.rotationMinutes).length).toBe(0);
    }

    const initSpy = vi.spyOn(initialLeagueModule, 'createInitialLeagueState');
    try {
      const era1996 = createEraLeagueState(1996, 'CHI');
      const era2020 = createEraLeagueState(2020, 'PHX');

      // Historical startup must NEVER invoke createInitialLeagueState()!
      expect(initSpy).toHaveBeenCalledTimes(0);

      for (const league of [era1996, era2020]) {
        expect(Object.keys(league.teams).length).toBe(30);
        expect(Object.keys(league.players).length).toBe(360);
        expect(league.schedule.length).toBe(82);
        expect(league.picks.length).toBe(30 * 7 * 2);
        expect(league.prospects.length).toBeGreaterThanOrEqual(10);
        expect(league.freeAgents.length).toBeGreaterThan(0);
        expect(league.ownerGoals.length).toBeGreaterThan(0);
        expect(league.inbox.length).toBeGreaterThan(0);
        expect(league.scoutingPoints).toBe(12);
        // Zero modern 2026-27 players leaked into historical rosters
        expect(
          Object.values(league.players).some((p) => p.englishName === 'Cooper Flagg')
        ).toBe(false);
      }

      // Calling 2026 modern era still delegates to createInitialLeagueState()
      const modern2026 = createEraLeagueState(2026, 'LAL');
      expect(initSpy).toHaveBeenCalledTimes(1);
      expect(modern2026.scenarioMeta?.kind).toBe('modern');
    } finally {
      initSpy.mockRestore();
    }
  });
});

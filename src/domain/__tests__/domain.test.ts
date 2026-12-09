import { describe, expect, it } from 'vitest';
import {
  evaluatePlayerValue,
  executeTrade,
  findTradeOffers,
  getGlossaryEntry,
  GLOSSARY_ENTRIES,
  searchGlossary,
  validateTrade,
  type TradeProposal,
} from '@/domain';
import { createInitialLeagueState } from '@/data/initialLeague';
import { HISTORICAL_PLAYERS } from '@/data/historicalPlayers';
import { TEAM_LIST } from '@/data/teams';
import {
  accumulateBoxScoreToSeasonStats,
  simulateFullGame,
} from '@/engine/simEngine';
import { evaluateLineupTactics, evaluateMatchupCounter } from '@/engine/tacticsFit';
import {
  advanceMentorships,
  draftAndStartNextSeason,
  recordSinglePlayoffGame,
  simRegularSeasonToPlayoffs,
  simulatePlayoffRound,
} from '@/engine/seasonLifecycle';
import {
  evaluateFreeAgentSigning,
  executeFreeAgentSigning,
  generateFreeAgentPool,
  runDraftLottery,
} from '@/engine/freeAgency';
import { parseSavePayload, serializeSavePayload } from '@/storage/saveRepository';
import { hydrateLeagueWithSnapshot, type OfficialNbaIndexEntry } from '@/data/liveHydrator';
import officialNbaIndexRaw from '@/data/generated/nba_all_players_index.json';

describe('Glossary System Integrity', () => {
  it('contains at least 30 required terms with valid kebab-case ids and shortDef <= 40 chars', () => {
    expect(GLOSSARY_ENTRIES.length).toBeGreaterThanOrEqual(30);

    const requiredIds = [
      'salary-cap',
      'luxury-tax',
      'first-apron',
      'second-apron',
      'salary-matching',
      'cap-space',
      'bird-rights',
      'early-bird-rights',
      'non-bird-rights',
      'full-mle',
      'taxpayer-mle',
      'room-mle',
      'bi-annual-exception',
      'traded-player-exception',
      'restricted-free-agent',
      'qualifying-offer',
      'cap-hold',
      'no-trade-clause',
      'trade-kicker',
      'pick-protection',
      'pick-swap',
      'stepien-rule',
      'trade-deadline',
      'moratorium',
      'gm-trust',
      'team-chemistry',
      'player-potential',
      'player-traits',
      'dynamic-duo',
      'morale',
    ];

    for (const id of requiredIds) {
      expect(getGlossaryEntry(id), `Missing glossary entry: ${id}`).toBeDefined();
    }

    const seen = new Set<string>();
    for (const entry of GLOSSARY_ENTRIES) {
      expect(entry.id).toMatch(/^[a-z0-9-]+$/);
      expect(seen.has(entry.id)).toBe(false);
      seen.add(entry.id);
      expect(entry.shortDef.length, `shortDef too long for ${entry.id}`).toBeLessThanOrEqual(40);
      for (const rel of entry.related) {
        expect(getGlossaryEntry(rel), `Broken related link ${entry.id} -> ${rel}`).toBeDefined();
      }
    }
  });

  it('supports searching by Chinese term and English alias', () => {
    expect(searchGlossary('Luxury Tax').some((e) => e.id === 'luxury-tax')).toBe(true);
    expect(searchGlossary('Stepien').some((e) => e.id === 'stepien-rule')).toBe(true);
    expect(searchGlossary('鸟权').length).toBeGreaterThanOrEqual(3);
  });
});

describe('Objective TradeValue & Dual-Mode Trade Engine (2026-27 Rosters)', () => {
  const league = createInitialLeagueState('LAL');

  it('evaluatePlayerValue is objective (single parameter, superstar > bench)', () => {
    expect(evaluatePlayerValue.length).toBe(1);
    const luka = league.players['luka-doncic'];
    const laravia = league.players['jake-laravia'];
    expect(evaluatePlayerValue(luka)).toBeGreaterThan(evaluatePlayerValue(laravia));
  });

  it('simple mode ignores CBA rules while pro mode blocks illegal salary/NTC/Stepien trades with valid glossary ruleIds', () => {
    // 2026-27 真实场景：76人用詹姆斯（持 NTC）换湖人底薪，同时湖人再送出 2028 首轮触发 Stepien（2027 首轮已归爵士）
    const lalBench = Object.values(league.players).find(
      (p) => p.teamId === 'LAL' && p.contract.currentSalary < 10_000_000
    )!;
    const lal2028First = league.picks.find(
      (p) => p.ownerTeamId === 'LAL' && p.year === 2028 && p.round === 1
    )!;

    const proposal: TradeProposal = {
      teams: [
        { teamId: 'LAL', playersOut: [lalBench.id], picksOut: [lal2028First], cashOut: 0 },
        { teamId: 'PHI', playersOut: ['lebron-james'], picksOut: [], cashOut: 0 },
      ],
    };

    const simpleResult = validateTrade(proposal, league, 'simple');
    expect(simpleResult.valid).toBe(true);
    expect(simpleResult.violations).toHaveLength(0);

    const proResult = validateTrade(proposal, league, 'pro');
    expect(proResult.valid).toBe(false);
    expect(proResult.violations.length).toBeGreaterThan(0);
    expect(proResult.violations.some((v) => v.ruleId === 'stepien-rule')).toBe(true);

    for (const v of proResult.violations) {
      expect(getGlossaryEntry(v.ruleId), `Invalid violation ruleId: ${v.ruleId}`).toBeDefined();
    }
  });
});

describe('2026-27 NBA Rosters, 106 Legends & Possession Sim Engine', () => {
  it('reflects real 2026-27 roster moves, 30 teams, 360 players, and all 76 NBA 75th legends', () => {
    const league = createInitialLeagueState('LAL');
    expect(TEAM_LIST).toHaveLength(30);
    expect(Object.keys(league.players)).toHaveLength(360);
    expect(HISTORICAL_PLAYERS.length).toBeGreaterThanOrEqual(100);
    expect(HISTORICAL_PLAYERS.filter((p) => p.isNBA75)).toHaveLength(76);

    // 2026–27 最新流转断言
    expect(league.players['luka-doncic'].teamId).toBe('LAL');
    expect(league.players['walker-kessler'].teamId).toBe('LAL');
    expect(league.players['lebron-james'].teamId).toBe('PHI');
    expect(league.players['jaylen-brown'].teamId).toBe('PHI');
    expect(league.players['paul-george'].teamId).toBe('BOS');
    expect(league.players['giannis'].teamId).toBe('MIA');
    expect(league.players['anthony-davis'].teamId).toBe('WAS');
    expect(league.players['cooper-flagg'].teamId).toBe('DAL');
    expect(league.players['kristaps-porzingis'].teamId).toBe('GSW');
  });

  it('simulates a complete possession-by-possession NBA game with box score, play-by-play and MVP', () => {
    const league = createInitialLeagueState('LAL');
    const home = league.teams.LAL;
    const away = league.teams.PHI;
    const homeRoster = Object.values(league.players).filter((p) => p.teamId === 'LAL');
    const awayRoster = Object.values(league.players).filter((p) => p.teamId === 'PHI');

    const sim = simulateFullGame('test-g1', home, away, homeRoster, awayRoster, 202627);
    expect(sim.homeScore).not.toBe(sim.awayScore);
    expect(sim.homeScore).toBeGreaterThan(70);
    expect(sim.awayScore).toBeGreaterThan(70);
    expect(sim.events.length).toBeGreaterThan(120);
    expect(sim.mvp.pts).toBeGreaterThan(10);
    expect(sim.quarterScores.home.length).toBeGreaterThanOrEqual(4);
    expect(sim.events.some((e) => e.triggeredBadges.length > 0)).toBe(true);
    expect(Object.keys(sim.fatigueUpdates).length).toBeGreaterThan(10);
  });

  it('evaluates 2K27 coach synergy, positional mismatches, tactical counters and player badges', () => {
    const league = createInitialLeagueState('BOS');
    const bos = league.teams.BOS;
    const bosRoster = Object.values(league.players).filter((p) => p.teamId === 'BOS');

    const fit = evaluateLineupTactics(bos, bosRoster);
    expect(fit.coachOffenseMatch).toBe(true);
    expect(fit.spacingScore).toBeGreaterThan(70);
    expect(fit.starters).toHaveLength(5);

    // 验证战术克制矩阵：空间魔球克制沉退护框
    const counter = evaluateMatchupCounter(league.teams.BOS, league.teams.LAL);
    expect(counter.threeMod).toBeGreaterThan(0);

    // 验证超巨拥有 HOF/Gold 等多枚 2K27 徽章与热区
    const luka = league.players['luka-doncic'];
    expect(luka.traits.length).toBeGreaterThanOrEqual(4);
    expect(luka.traits.some((b) => b.tier === 'hof')).toBe(true);
    expect(luka.hotZones.topArc).toBe('hot');
  });

  it('loads 5,000+ official NBA players from nba_api static catalog and hydrates live snapshots cleanly', () => {
    const index = officialNbaIndexRaw as OfficialNbaIndexEntry[];
    expect(index.length).toBeGreaterThan(5000);
    expect(index.some((p) => p.fullName === 'Michael Jordan')).toBe(true);
    expect(index.some((p) => p.fullName === 'LeBron James')).toBe(true);

    const base = createInitialLeagueState('LAL');
    const hydrated = hydrateLeagueWithSnapshot(base, {
      meta: {
        source: 'nba_api',
        season: '2026-27',
        syncedAt: '2026-12-07T00:00:00Z',
        playerCount: 1,
        teamStandingsCount: 1,
      },
      standings: { LAL: { wins: 25, losses: 5 } },
      players: [
        {
          englishName: 'Luka Doncic',
          teamId: 'LAL',
          ovr: 98,
          age: 27,
        },
      ],
    });

    expect(hydrated.teams.LAL.wins).toBe(25);
    expect(hydrated.players['luka-doncic'].ovr).toBe(98);
    expect(hydrated.players['luka-doncic'].name).toBe('卢卡·东契奇');
  });

  it('completes a full multi-season Dynasty loop (82-game reg season -> 4-round Playoffs -> Draft -> Next Season + Save JSON)', () => {
    let state = createInitialLeagueState('LAL');

    // 1. 推进导师制满 100 触发徽章突破
    const mentResult = advanceMentorships(state.teams.LAL, state.players, 80);
    expect(mentResult.breakthroughs.length).toBeGreaterThan(0);

    // 2. 常规赛收官进入季后赛
    state = simRegularSeasonToPlayoffs(state);
    expect(state.phase).toBe('PLAYOFFS');
    expect(state.teams.LAL.wins + state.teams.LAL.losses).toBe(82);
    expect(state.latestAwards?.mvp.name).toBeTruthy();
    expect(state.playoffs?.series).toHaveLength(8);

    // 3. 连续模拟 4 轮季后赛决出总冠军
    for (let r = 1; r <= 4; r++) {
      state = simulatePlayoffRound(state, 202700 + r * 100).league;
    }
    expect(state.phase).toBe('NBA_DRAFT');
    expect(state.playoffs?.championId).toBeTruthy();
    expect(state.dynastyHistory).toHaveLength(1);

    // 4. 自动补完 60 顺位选秀大会并进入 2027-28 新赛季（全联盟新秀真实入盟，且无首轮签的球队不会凭空抢走状元！）
    const prevCap = state.capRules.salaryCap;
    const pickedProspect = state.prospects[0];
    state = draftAndStartNextSeason(state, pickedProspect.id);
    expect(state.seasonYear).toBe(2028);
    expect(state.phase).toBe('REGULAR_SEASON');
    expect(state.capRules.salaryCap).toBeGreaterThan(prevCap);
    expect(
      Object.values(state.players).some((p) => p.name === pickedProspect.name)
    ).toBe(true);
    expect(
      Object.values(state.players).filter((p) => p.draftYear === 2027).length
    ).toBeGreaterThanOrEqual(50);

    // 5. 存档 JSON 序列化与反序列化校验
    const json = serializeSavePayload({ version: 1, mode: 'pro', league: state, tradeHistory: [] });
    const parsed = parseSavePayload(json);
    expect(parsed.league.seasonYear).toBe(2028);
  });

  it('generates TPE & deducts cash in executeTrade, and Trade Finder produces compliant AI offers', () => {
    const base = createInitialLeagueState('LAL');
    // 选一笔交易前后均处于帽上的高薪换低薪方案（BOS 总薪资远超工资帽，送出 ~$15M 换回底薪后仍处帽上，合法生成 TPE！）
    const bosMid = Object.values(base.players)
      .filter((p) => p.teamId === 'BOS' && !p.contract.noTradeClause && p.contract.currentSalary >= 8_000_000 && p.contract.currentSalary <= 22_000_000)
      .sort((a, b) => b.contract.currentSalary - a.contract.currentSalary)[0];
    const bknLow = Object.values(base.players)
      .filter((p) => p.teamId === 'BKN')
      .sort((a, b) => a.contract.currentSalary - b.contract.currentSalary)[0];

    const proposal: TradeProposal = {
      teams: [
        { teamId: 'BOS', playersOut: [bosMid.id], picksOut: [], cashOut: 1_500_000 },
        { teamId: 'BKN', playersOut: [bknLow.id], picksOut: [], cashOut: 0 },
      ],
    };
    const after = executeTrade(proposal, base, 'pro');
    expect(after.teams.BOS.cashAvailable).toBe(base.teams.BOS.cashAvailable - 1_500_000);
    // 帽上球队送出高薪换回低薪且交易后仍处帽上，在专业模式自动生成 >= $1M 的 TPE
    expect(after.teams.BOS.exceptions.tpes.length).toBeGreaterThan(
      base.teams.BOS.exceptions.tpes.length
    );

    const offers = findTradeOffers(bosMid.id, base, 'simple');
    expect(offers.length).toBeGreaterThan(0);
    expect(offers[0].proposal.teams).toHaveLength(2);
  });

  it('supports Free Agency CBA exceptions, Hard Cap trigger, RFA matching & 14-team Draft Lottery', () => {
    const raw = createInitialLeagueState('LAL');
    const state = {
      ...raw,
      phase: 'FREE_AGENCY' as const,
      freeAgents: generateFreeAgentPool({ ...raw, phase: 'FREE_AGENCY' }),
    };
    expect(state.freeAgents.length).toBeGreaterThanOrEqual(8);

    // 1. 本队 RFA 鸟权匹配
    const rfa = state.freeAgents.find((f) => f.isRFA && f.formerTeamId === 'LAL')!;
    expect(rfa).toBeDefined();
    const rfaSigned = executeFreeAgentSigning(state, rfa.id, 'bird-rights');
    expect(rfaSigned.ok).toBe(true);
    expect(
      Object.values(rfaSigned.league.players).some((p) => p.teamId === 'LAL' && p.name === rfa.name)
    ).toBe(true);

    // 2. 老将底薪拒签高要价球星，但可签低要价老将
    const starFa = state.freeAgents.find((f) => f.askingSalary > 10_000_000)!;
    expect(evaluateFreeAgentSigning(state, starFa, 'vet-min').ok).toBe(false);
    const vetFa = state.freeAgents.find((f) => f.askingSalary <= 3_500_000)!;
    expect(evaluateFreeAgentSigning(state, vetFa, 'vet-min').ok).toBe(true);

    // 3. 14 队乐透抽签产出 1–14 完整无重复顺位
    const lottery = runDraftLottery(state);
    expect(lottery).toHaveLength(14);
    expect(new Set(lottery.map((x) => x.teamId)).size).toBe(14);
    expect(lottery[0].pick).toBe(1);
  });

  it('supports SimCast mid-game Checkpoint re-simulation, Box Score accumulation, Play-In & single-game Playoffs', () => {
    const base = createInitialLeagueState('LAL');
    const home = base.teams.LAL;
    const away = base.teams.BOS;
    const homeRoster = Object.values(base.players).filter((p) => p.teamId === 'LAL');
    const awayRoster = Object.values(base.players).filter((p) => p.teamId === 'BOS');

    const firstHalfSim = simulateFullGame('cp-test', home, away, homeRoster, awayRoster, 202799);
    const midIdx = Math.floor(firstHalfSim.events.length / 2);
    const midEv = firstHalfSim.events[midIdx];

    // 从中场暂停断点重算下半场
    const resumed = simulateFullGame('cp-test', home, away, homeRoster, awayRoster, 998877, {
      quarter: midEv.quarter,
      secondsRemaining: 420,
      homeScore: midEv.homeScore,
      awayScore: midEv.awayScore,
      quarterScores: { home: [28, 26, 0, 0], away: [25, 24, 0, 0] },
      pastEvents: firstHalfSim.events.slice(0, midIdx + 1),
      boxSoFar: {},
      staminaSoFar: {},
    });
    expect(resumed.events.length).toBeGreaterThan(midIdx + 20);
    expect(resumed.homeScore).not.toBe(resumed.awayScore);

    // 累加 Box Score 到赛季统计
    const beforeGp = base.players['luka-doncic'].stats.gp;
    const updatedPlayers = accumulateBoxScoreToSeasonStats(base.players, resumed);
    expect(updatedPlayers['luka-doncic'].stats.gp).toBe(beforeGp + 1);

    // 附加赛 (东西部各 1 份总结) + 季后赛单场推进
    const playoffState = simRegularSeasonToPlayoffs(base);
    expect(playoffState.playInResults).toHaveLength(2);
    const firstSeries = playoffState.playoffs!.series[0];
    const sHome = playoffState.teams[firstSeries.higherSeedId];
    const sAway = playoffState.teams[firstSeries.lowerSeedId];
    const poGame = simulateFullGame(
      `po-${firstSeries.id}-g1`,
      sHome,
      sAway,
      Object.values(playoffState.players).filter((p) => p.teamId === sHome.id),
      Object.values(playoffState.players).filter((p) => p.teamId === sAway.id),
      555111
    );
    const afterOneGame = recordSinglePlayoffGame(playoffState, firstSeries.id, poGame);
    const updatedSeries = afterOneGame.playoffs!.series.find((s) => s.id === firstSeries.id)!;
    expect(updatedSeries.higherWins + updatedSeries.lowerWins).toBe(1);
  });
});

import { create } from 'zustand';
import {
  type DefenseFocus,
  type DefenseScheme,
  type DraftPick,
  type GameMode,
  type LeagueState,
  type OffenseFocus,
  type OffenseScheme,
  type PickProtection,
  type Player,
  type PlayoffSeriesGamePlan,
  type Position,
  type TeamCoach,
  type TeamStaff,
  type TradeProposal,
  type TradeTeamAssets,
  type TrainingFocus,
  addDaysIsoDate,
  executeTrade,
  formatMoney,
  normalizeRotationMinutes,
  validateTrade,
} from '@/domain';
import { buildInboxForTeam, buildScheduleForTeam, createInitialLeagueState } from '@/data/initialLeague';
import { resolveCanonicalBadgeId } from '@/data/cbaConstants';
import { migratePlayerTraitsTo2K27 } from '@/data/playerBadges2K27';
import {
  getCoachHiringCost,
  getSeasonStaffBudget,
  getStaffHiringCost,
} from '@/data/staffMarket';
import { canPlayerPlaySlot } from '@/engine/tacticsFit';
import {
  accumulateBoxScoreToSeasonStats,
  simulateFullGame,
  type FullGameSimulation,
} from '@/engine/simEngine';
import {
  advanceMentorships,
  applyPlayoffSeriesGamePlan,
  draftAndStartNextSeason,
  recordSinglePlayoffGame,
} from '@/engine/seasonLifecycle';
import {
  accumulateAllTimeCareerStats,
  buildInitialAllTimeCareerStats,
} from '@/engine/allTimeRecords';
import { TRAINING_FOCUS_CATALOG } from '@/engine/playerDevelopment';
import {
  executeFreeAgentSigning,
  repairTeamRosterReferences,
  runDraftLottery,
  type SigningMethod,
} from '@/engine/freeAgency';
import {
  advanceAiFreeAgencyDay,
  advanceLeagueByTargetDate,
  buildOffseasonOptions,
  daysBetweenDates,
  DEFAULT_LEAGUE_RECORDS,
  evaluateFreeAgentCompetition,
  extendPlayerContract,
  generateDefaultBuyoutPool,
  generateOwnerGoals,
  resolvePendingOption,
  selectAllStarRosters,
  signBuyoutCandidate,
  simulateAiLeagueTrades,
  simulateConservingAiMatchups,
  updateRecordsFromSim,
  waivePlayerWithStretch,
} from '@/engine/livingLeague';
import {
  createDraftRoomWithPicks,
  executeDraftRoomPick,
  simDraftRoomUntilUserPick,
  tradeDraftNightPick,
} from '@/engine/draftRoom';
import { createLegendsFantasyLeague } from '@/engine/legendsFantasy';
import {
  createEraLeagueState,
  createRandomNbaUniverse,
  resolveRandomEraStartYear,
} from '@/engine/eraGenerator';
import { getEraRulesProfile } from '@/engine/eraRules';
import { ensureStarEraTimelineLoaded } from '@/data/eraComparison';
import {
  ensureEraSnapshotLoaded,
  ensureHistoricalDraftClassesLoaded,
} from '@/data/eraSnapshotLoader';
import { soundEngine } from '@/audio/soundEngine';
import {
  resetSimWorker,
  runAdvanceToDateInWorker,
  runPlayoffRoundInWorker,
  runSimToPlayoffsInWorker,
} from '@/worker/workerClient';
import { HISTORICAL_PLAYERS } from '@/data/historicalPlayers';
import {
  AUTOSAVE_SLOT_ID,
  cancelScheduledAutoSave,
  loadFromSlot,
  saveToSlot,
  scheduleDebouncedAutoSave,
  validateSavePayload,
  type SavePayload,
} from '@/storage/saveRepository';
import { injectTeamTheme } from '@/design/themeInjector';

export type RouteId =
  | 'overview'
  | 'roster'
  | 'trade'
  | 'draft'
  | 'tactics'
  | 'schedule'
  | 'glossary';

export type DrawerView =
  | { type: 'glossary'; termId: string }
  | { type: 'player'; playerId: string }
  | { type: 'legend'; legendId: string }
  | { type: 'team'; teamId: string };

export interface TradeLogEntry {
  id: string;
  date: string;
  mode: GameMode;
  summary: string;
}

const URL_BASE_PREFIX = (import.meta.env?.BASE_URL ?? '/').replace(/\/+$/, '');

export function parseRouteFromPathname(pathname: string): RouteId {
  let clean = pathname;
  if (URL_BASE_PREFIX && clean.toLowerCase().startsWith(URL_BASE_PREFIX.toLowerCase())) {
    clean = clean.slice(URL_BASE_PREFIX.length);
  }
  const seg = clean.replace(/^\/+|\/+$/g, '').toLowerCase();
  const valid: RouteId[] = ['overview', 'roster', 'trade', 'draft', 'tactics', 'schedule', 'glossary'];
  if (valid.includes(seg as RouteId)) return seg as RouteId;
  return 'overview';
}

function getInitialRouteFromUrl(): RouteId {
  if (typeof window === 'undefined') return 'overview';
  return parseRouteFromPathname(window.location.pathname);
}

function syncUrlForRoute(route: RouteId) {
  if (typeof window === 'undefined') return;
  const targetPath =
    route === 'overview'
      ? `${URL_BASE_PREFIX || ''}/`
      : `${URL_BASE_PREFIX}/${route}`;
  if (window.location.pathname !== targetPath) {
    try {
      window.history.pushState(null, '', targetPath);
    } catch {
      // ignore in restricted history environments
    }
  }
}

/**
 * 清洗 tradeDraft 中已离队/被裁/被交易/已消耗的幽灵球员与选秀权，杜绝交易机被不可见筹码永久锁死！
 */
function sanitizeTradeDraft(draft: TradeProposal, league: LeagueState): TradeProposal {
  const pickMap = new Map(league.picks.map((pk) => [pk.id, pk]));
  return {
    teams: draft.teams
      .filter((slot) => Boolean(league.teams[slot.teamId]))
      .map((slot) => {
        const team = league.teams[slot.teamId];
        const validPlayersOut = slot.playersOut.filter(
          (pid) => league.players[pid]?.teamId === slot.teamId
        );
        const validPlayerSet = new Set(validPlayersOut);
        const validPicksOut: DraftPick[] = [];
        for (const pk of slot.picksOut) {
          const real = pickMap.get(pk.id);
          if (!real || real.ownerTeamId !== slot.teamId || real.year < league.seasonYear) {
            continue;
          }
          validPicksOut.push({
            ...real,
            protection: pk.protection ?? real.protection,
            isSwap: Boolean(pk.isSwap),
          });
        }
        const validPickSet = new Set(validPicksOut.map((pk) => pk.id));

        const nextPlayerDest: Record<string, string> = {};
        for (const [pid, dest] of Object.entries(slot.playerDestinations ?? {})) {
          if (validPlayerSet.has(pid) && league.teams[dest]) nextPlayerDest[pid] = dest;
        }
        const nextPickDest: Record<string, string> = {};
        for (const [pkId, dest] of Object.entries(slot.pickDestinations ?? {})) {
          if (validPickSet.has(pkId) && league.teams[dest]) nextPickDest[pkId] = dest;
        }
        const maxValidTpe = (team?.exceptions.tpes ?? [])
          .filter((t) => t.expiresYear >= league.seasonYear)
          .reduce((m, t) => Math.max(m, t.amount), 0);

        return {
          ...slot,
          playersOut: validPlayersOut,
          picksOut: validPicksOut,
          playerDestinations: nextPlayerDest,
          pickDestinations: nextPickDest,
          cashOut: Math.min(Math.max(0, slot.cashOut || 0), team?.cashAvailable ?? 0),
          tpeUsed: Math.min(Math.max(0, slot.tpeUsed || 0), maxValidTpe),
        };
      }),
  };
}

function dateDiffDays(a?: string, b?: string): number {
  if (!a || !b) return 999;
  const t1 = Date.parse(`${a}T00:00:00Z`);
  const t2 = Date.parse(`${b}T00:00:00Z`);
  if (Number.isNaN(t1) || Number.isNaN(t2)) return 999;
  return Math.floor((t2 - t1) / 86_400_000);
}

export { getCoachHiringCost, getStaffHiringCost };

const RESET_TRANSIENT_STATE = {
  drawerStack: [] as DrawerView[],
  activeSimCastGameId: null as string | null,
  activePlayoffSimCastSeriesId: null as string | null,
  quickSimResult: null as FullGameSimulation | null,
  simProgress: null as { pct: number; label: string } | null,
  saveModalOpen: false,
  commandPaletteOpen: false,
  sandboxMode: false,
};

function normalizeLoadedLeague(raw: LeagueState): LeagueState {
  const fixedTeams: LeagueState['teams'] = {};
  const seasonStaffBudget = getSeasonStaffBudget(raw.capRules);
  for (const [tid, t] of Object.entries(raw.teams)) {
    fixedTeams[tid] = {
      ...t,
      deadCapTotal: t.deadCapTotal ?? 0,
      deadCapSchedule: t.deadCapSchedule ?? [],
      staffBudget: t.staffBudget ?? seasonStaffBudget,
      mentorships: (t.mentorships ?? []).map((m) => ({
        ...m,
        targetBadgeId: resolveCanonicalBadgeId(m.targetBadgeId),
      })),
      championshipYears: t.championshipYears ?? [],
      retiredLegendNames: t.retiredLegendNames ?? [],
      retiredJerseys: t.retiredJerseys ?? [],
      exceptions: {
        ...t.exceptions,
        tpes: t.exceptions?.tpes ?? [],
      },
    };
  }
  const fixedPlayers: LeagueState['players'] = {};
  for (const [pid, p] of Object.entries(raw.players)) {
    fixedPlayers[pid] = {
      ...p,
      traits: migratePlayerTraitsTo2K27(p),
    };
  }
  const normalized: LeagueState = {
    ...raw,
    phase: raw.phase ?? 'REGULAR_SEASON',
    tradeDeadlineDate: raw.tradeDeadlineDate ?? `${raw.seasonYear}-02-05`,
    teams: fixedTeams,
    players: fixedPlayers,
    scoutingPoints: raw.scoutingPoints ?? 12,
    lotteryCompleted: raw.lotteryCompleted ?? false,
    gmFired: raw.gmFired ?? false,
    playInResults: raw.playInResults ?? [],
    playoffs: raw.playoffs ?? null,
    lotteryResults: raw.lotteryResults ?? [],
    freeAgents: raw.freeAgents ?? [],
    latestAwards: raw.latestAwards ?? null,
    inbox: raw.inbox ?? [],
    leagueNews: raw.leagueNews ?? [],
    hallOfFame: raw.hallOfFame ?? [],
    records: raw.records ?? structuredClone(DEFAULT_LEAGUE_RECORDS),
    allTimeCareerStats:
      raw.allTimeCareerStats && Object.keys(raw.allTimeCareerStats).length > 0
        ? raw.allTimeCareerStats
        : buildInitialAllTimeCareerStats(fixedPlayers, raw.seasonYear),
    allStarRosters: raw.allStarRosters ?? null,
    allNbaTeams: raw.allNbaTeams ?? null,
    draftRoom: raw.draftRoom ?? null,
    pendingOptions: raw.pendingOptions ?? [],
    buyoutPool: raw.buyoutPool ?? [],
    buyoutMarketOpened: raw.buyoutMarketOpened ?? false,
    ownerGoals: raw.ownerGoals ?? [],
    lastWeekRecap: raw.lastWeekRecap ?? null,
    dynastyHistory: raw.dynastyHistory ?? [],
  };
  if (normalized.ownerGoals.length === 0) {
    normalized.ownerGoals = generateOwnerGoals(normalized);
  }
  return normalized;
}

function createEmptyTeamAssets(teamId: string): TradeTeamAssets {
  return {
    teamId,
    playersOut: [],
    picksOut: [],
    cashOut: 0,
    tpeUsed: 0,
    playerDestinations: {},
    pickDestinations: {},
  };
}

function createDefaultProposal(
  userTeamId: string,
  teamsMap?: Record<string, unknown>
): TradeProposal {
  const preferred = userTeamId === 'PHI' ? 'MIA' : 'PHI';
  const partner =
    teamsMap && !teamsMap[preferred]
      ? Object.keys(teamsMap).find((id) => id !== userTeamId) ?? preferred
      : preferred;
  return {
    teams: [createEmptyTeamAssets(userTeamId), createEmptyTeamAssets(partner)],
  };
}

export interface NewDynastyConfig {
  universe: 'modern' | 'era' | 'random-year' | 'parallel-chaos' | 'fantasy-legends';
  startYear?: number;
  seed?: number;
  teamId: string;
  mode: GameMode;
  gmName: string;
  saveName: string;
}

interface GameStoreState {
  league: LeagueState;
  mode: GameMode;
  activeRoute: RouteId;
  hasCompletedOnboarding: boolean;
  drawerStack: DrawerView[];
  tradeDraft: TradeProposal;
  tradeHistory: TradeLogEntry[];
  lastNotice: string | null;

  // Dual Game Simulation & Save Modals
  activeSimCastGameId: string | null;
  activePlayoffSimCastSeriesId: string | null;
  quickSimResult: FullGameSimulation | null;
  saveModalOpen: boolean;
  commandPaletteOpen: boolean;
  simProgress: { pct: number; label: string } | null;
  sessionEpoch: number;
  soundMuted: boolean;
  sandboxMode: boolean;
  lastSavedAt: string | null;

  // Onboarding & Navigation
  startNewDynasty: (config: NewDynastyConfig) => Promise<void>;
  enterFranchise: (teamId: string, mode: GameMode) => void;
  startLegendsFantasyMode: (teamId: string, mode: GameMode) => void;
  switchEraScenario: (startYear: number, teamId?: string) => Promise<void>;
  rollRandomNbaUniverse: (
    variant: 'random-year' | 'parallel-chaos',
    teamId?: string,
    seed?: number
  ) => Promise<void>;
  toggleSoundMute: () => void;
  setSandboxMode: (enabled: boolean) => void;
  reopenOnboarding: () => void;
  setRoute: (route: RouteId) => void;
  setMode: (mode: GameMode) => void;
  selectUserTeam: (teamId: string) => void;
  acceptJobOffer: (newTeamId: string) => void;
  clearNotice: () => void;
  clearWeekRecap: () => void;
  setSaveModalOpen: (open: boolean) => void;
  setCommandPaletteOpen: (open: boolean) => void;
  saveManualSlot: (slotId: string, name: string) => Promise<void>;
  loadSaveSlot: (slotId: string) => Promise<boolean>;
  importSavePayload: (payload: SavePayload) => void;
  triggerAutoSave: (immediate?: boolean) => void;

  // Unified Right Context Drawer Stack
  openTerm: (termId: string) => void;
  openPlayer: (playerId: string) => void;
  openLegend: (legendId: string) => void;
  openTeam: (teamId: string) => void;
  popDrawer: () => void;
  closeDrawer: () => void;

  // Trade Builder Actions
  setTradePartnerTeam: (slotIndex: number, teamId: string) => void;
  addTradeTeamSlot: () => void;
  removeTradeTeamSlot: (slotIndex: number) => void;
  togglePlayerInTrade: (teamId: string, playerId: string) => void;
  togglePickInTrade: (teamId: string, pick: DraftPick) => void;
  setPickProtectionInTrade: (teamId: string, pickId: string, protection: PickProtection) => void;
  togglePickSwapInTrade: (teamId: string, pickId: string) => void;
  setPlayerDestination: (fromTeamId: string, playerId: string, toTeamId: string) => void;
  setPickDestination: (fromTeamId: string, pickId: string, toTeamId: string) => void;
  setTeamCashOut: (teamId: string, cash: number) => void;
  setCashDestination: (fromTeamId: string, toTeamId: string) => void;
  setTeamTpeUsed: (teamId: string, tpe: number) => void;
  resetTradeDraft: () => void;
  loadProposalIntoDraft: (proposal: TradeProposal) => void;
  commitCurrentTrade: () => void;
  togglePlayerTradeBlock: (playerId: string) => void;

  // Tactics / Staff / Free Agency / Scouting / Dual Simulation
  updateOffenseScheme: (scheme: OffenseScheme) => void;
  updateDefenseScheme: (scheme: DefenseScheme) => void;
  updateOffenseFocus: (focus: OffenseFocus) => void;
  updateDefenseFocus: (focus: DefenseFocus) => void;
  setStartingLineupSlot: (slot: Position, playerId: string) => void;
  setDefensiveStopper: (stopperId: string | null) => void;
  toggleDoubleTeamStar: () => void;
  hireCoach: (coach: TeamCoach) => void;
  hireDoctor: (doc: TeamStaff['headDoctor']) => void;
  hireScout: (scout: TeamStaff['headScout']) => void;
  assignMentorship: (mentorId: string, menteeId: string, targetBadgeId: string) => void;
  removeMentorship: (id: string) => void;
  setPlayerTrainingFocus: (playerId: string, focus: TrainingFocus) => void;
  togglePlayerGLeague: (playerId: string) => void;
  setPlayoffSeriesGamePlan: (
    seriesId: string,
    patch: Partial<PlayoffSeriesGamePlan>
  ) => void;
  retirePlayerJersey: (
    jersey: number,
    playerName: string,
    englishName?: string
  ) => void;
  resolveInboxAction: (messageId: string, actionId: string) => void;
  updateTeamPace: (pace: number) => void;
  updateRotationMinute: (playerId: string, minutes: number) => void;
  setRotationMinutesBatch: (updates: Record<string, number>) => void;
  restTeamLoadManagement: () => void;
  scoutProspect: (prospectId: string) => void;
  signFreeAgentCandidate: (candidateId: string, method: SigningMethod) => void;
  advanceFreeAgencyDay: () => void;
  renounceTeamCapHolds: () => void;
  triggerDraftLottery: () => void;
  openLiveDraftRoom: () => void;
  draftRoomSimNext: () => void;
  draftRoomSimToUser: () => void;
  draftRoomUserPick: (prospectId: string) => void;
  draftRoomTradePick: (targetPickIndex: number) => void;
  advanceDays: (days: number) => void;
  simToTradeDeadline: () => void;
  simToAllStar: () => void;
  triggerAiTradePulse: () => void;
  extendPlayer: (playerId: string, addedYears: number, annualSalary: number) => void;
  waivePlayer: (playerId: string) => void;
  signBuyoutPlayer: (candidateId: string) => void;
  resolveOption: (playerId: string, decision: 'exercised' | 'declined') => void;
  advanceToPlayoffs: () => Promise<void>;
  advancePlayoffRound: () => Promise<void>;
  launchPlayoffSimCast: (seriesId: string) => void;
  quickSimPlayoffGame: (seriesId: string) => void;
  commitPlayoffSimResult: (seriesId: string, sim: FullGameSimulation) => void;
  draftRookieAndStartNextSeason: (prospectId?: string) => void;
  launchSimCast: (gameId?: string) => void;
  closeSimCast: () => void;
  runQuickSim: (gameId?: string) => void;
  closeQuickSim: () => void;
  applySimulationResult: (sim: FullGameSimulation) => void;
}

const initialRoute = getInitialRouteFromUrl();
const initialLeague = createInitialLeagueState('LAL');
// 冷启动处于主菜单引导态时，保持中性冠军金主题（避免尚未选队就强行染成湖人紫）
injectTeamTheme({
  primary: '#D4AF37',
  secondary: '#F5E1A4',
  softTint: 'rgba(212, 175, 55, 0.16)',
});

export const useGameStore = create<GameStoreState>((set, get) => ({
  league: initialLeague,
  mode: 'pro',
  activeRoute: initialRoute,
  // 严格 AAA 冷启动：无活动会话时一律从头呈现电影级开场主菜单与建档引导（绝不静默跳过直接塞入湖人档）
  hasCompletedOnboarding: false,
  drawerStack: [],
  tradeDraft: createDefaultProposal(initialLeague.userTeamId),
  tradeHistory: [],
  lastNotice: null,
  activeSimCastGameId: null,
  activePlayoffSimCastSeriesId: null,
  quickSimResult: null,
  saveModalOpen: false,
  commandPaletteOpen: false,
  simProgress: null,
  sessionEpoch: 0,
  soundMuted: false,
  sandboxMode: false,
  lastSavedAt: null,

  setSaveModalOpen: (open) => set({ saveModalOpen: open }),
  setCommandPaletteOpen: (open) => set({ commandPaletteOpen: open }),
  setSandboxMode: (enabled) =>
    set({
      sandboxMode: enabled,
      lastNotice: enabled
        ? '已开启沙盒/上帝模式：允许跨队自由切换执教。'
        : '已关闭沙盒模式：回归标准王朝单队执教约束。',
    }),
  toggleSoundMute: () =>
    set((state) => {
      const next = !state.soundMuted;
      soundEngine.setMuted(next);
      return { soundMuted: next };
    }),

  triggerAutoSave: (immediate = false) => {
    const saveEpoch = get().sessionEpoch;
    scheduleDebouncedAutoSave(
      AUTOSAVE_SLOT_ID,
      () => {
        const current = get();
        // 仅持久化仍属于当前王朝代际的最新状态，跨档切换后自动丢弃旧代际快照
        if (current.sessionEpoch !== saveEpoch) return null;
        return {
          version: 1,
          mode: current.mode,
          league: current.league,
          tradeHistory: current.tradeHistory,
        };
      },
      immediate ? 0 : 700,
      {
        name: '自动存档（最新进度）',
        isAutoSave: true,
        onSaved: () => {
          if (get().sessionEpoch === saveEpoch) {
            const nowStr = new Date().toLocaleTimeString('zh-CN', { hour12: false });
            set({ lastSavedAt: nowStr });
          }
        },
        onError: () => {
          // 隐私模式或存储配额不足时安全吞掉未捕获拒绝，不误报已保存时间
        },
      }
    );
  },

  saveManualSlot: async (slotId, name) => {
    const state = get();
    const payload: SavePayload = {
      version: 1,
      mode: state.mode,
      league: state.league,
      tradeHistory: state.tradeHistory,
    };
    try {
      await saveToSlot(slotId, name, payload, false);
      const nowStr = new Date().toLocaleTimeString('zh-CN', { hour12: false });
      set({
        lastSavedAt: nowStr,
        lastNotice: `王朝存档「${name}」已写入本地 IndexedDB！`,
      });
    } catch (err) {
      set({
        lastNotice: `❌ 写入存档失败（可能是浏览器存储配额已满或隐私模式）：${err instanceof Error ? err.message : '请重试'}`,
      });
    }
  },

  loadSaveSlot: async (slotId) => {
    try {
      const rawPayload = await loadFromSlot(slotId);
      if (!rawPayload) {
        set({ lastNotice: '❌ 存档数据不完整或已损坏，无法读取。' });
        return false;
      }
      const payload = validateSavePayload(rawPayload);
      const normalized = normalizeLoadedLeague(payload.league);
      const team = normalized.teams[normalized.userTeamId];
      if (!team || !team.tactics) {
        set({ lastNotice: '❌ 存档执教球队信息丢失，已阻止加载以防界面异常。' });
        return false;
      }
      if (normalized.seasonYear <= 2026) {
        void Promise.all([
          ensureHistoricalDraftClassesLoaded(),
          ensureStarEraTimelineLoaded(),
        ]);
      }
      injectTeamTheme(team.colors);
      cancelScheduledAutoSave(AUTOSAVE_SLOT_ID);
      resetSimWorker();
      syncUrlForRoute('overview');
      set((s) => ({
        ...RESET_TRANSIENT_STATE,
        sessionEpoch: s.sessionEpoch + 1,
        league: normalized,
        mode: payload.mode === 'simple' || payload.mode === 'pro' ? payload.mode : 'pro',
        tradeHistory: Array.isArray(payload.tradeHistory) ? payload.tradeHistory : [],
        tradeDraft: createDefaultProposal(normalized.userTeamId, normalized.teams),
        hasCompletedOnboarding: true,
        activeRoute: 'overview',
        lastNotice: `已成功读取王朝存档：${team.city}${team.name}（${normalized.capRules.seasonLabel} 赛季）`,
      }));
      return true;
    } catch (err) {
      set({
        lastNotice: `❌ 读取存档失败：${err instanceof Error ? err.message : '存档损坏'}`,
      });
      return false;
    }
  },

  importSavePayload: (rawPayload) => {
    let payload: SavePayload;
    try {
      payload = validateSavePayload(rawPayload);
    } catch (err) {
      set({
        lastNotice: `❌ 导入存档校验失败：${err instanceof Error ? err.message : '格式损坏'}`,
      });
      return;
    }
    const normalized = normalizeLoadedLeague(payload.league);
    if (normalized.seasonYear <= 2026) {
      void Promise.all([
        ensureHistoricalDraftClassesLoaded(),
        ensureStarEraTimelineLoaded(),
      ]);
    }
    const team = normalized.teams[normalized.userTeamId];
    if (team) injectTeamTheme(team.colors);
    cancelScheduledAutoSave(AUTOSAVE_SLOT_ID);
    resetSimWorker();
    syncUrlForRoute('overview');
    set((s) => ({
      ...RESET_TRANSIENT_STATE,
      sessionEpoch: s.sessionEpoch + 1,
      league: normalized,
      mode: payload.mode,
      tradeHistory: Array.isArray(payload.tradeHistory) ? payload.tradeHistory : [],
      tradeDraft: createDefaultProposal(normalized.userTeamId, normalized.teams),
      hasCompletedOnboarding: true,
      activeRoute: 'overview',
      lastNotice: `已导入外部 JSON 存档：${team?.city ?? ''}${team?.name ?? ''}`,
    }));
    get().triggerAutoSave();
  },

  startNewDynasty: async (config) => {
    const cleanGm = config.gmName.trim() || '总经理';
    let freshLeague: LeagueState;
    if (config.universe === 'era') {
      const targetStartYear = config.startYear ?? 1991;
      await Promise.all([
        ensureEraSnapshotLoaded(targetStartYear),
        ensureStarEraTimelineLoaded(),
        ensureHistoricalDraftClassesLoaded(),
      ]);
      freshLeague = createEraLeagueState(targetStartYear, config.teamId);
    } else if (config.universe === 'random-year') {
      const targetSeed = config.seed ?? Math.floor(1000 + Math.random() * 89999);
      const targetYear = resolveRandomEraStartYear(targetSeed);
      await Promise.all([
        ensureEraSnapshotLoaded(targetYear),
        ensureStarEraTimelineLoaded(),
        ensureHistoricalDraftClassesLoaded(),
      ]);
      freshLeague = createRandomNbaUniverse(config.teamId, 'random-year', targetSeed);
    } else if (config.universe === 'parallel-chaos') {
      freshLeague = createRandomNbaUniverse(config.teamId, 'parallel-chaos', config.seed);
    } else if (config.universe === 'fantasy-legends') {
      const fantasy = createLegendsFantasyLeague(config.teamId);
      freshLeague = {
        ...fantasy,
        scenarioMeta: {
          kind: 'fantasy-legends',
          label: '106 名宿传奇混战',
          startYear: 2026,
          description: '106 位巅峰历史名宿与现役球星通过 30 队蛇形选秀重组联盟。',
        },
      };
    } else {
      freshLeague = createInitialLeagueState(config.teamId);
    }

    const target = freshLeague.teams[config.teamId] ?? freshLeague.teams.LAL;
    const cleanSaveName =
      config.saveName.trim() ||
      `${target.city}${target.name} · ${freshLeague.capRules.seasonLabel} 王朝`;

    freshLeague = {
      ...freshLeague,
      userTeamId: target.id,
      gmName: cleanGm,
      saveSlotName: cleanSaveName,
      inbox: buildInboxForTeam(
        freshLeague.teams,
        freshLeague.players,
        target.id,
        freshLeague.capRules.seasonLabel,
        freshLeague.currentDate,
        cleanGm
      ),
    };
    freshLeague.ownerGoals = generateOwnerGoals(freshLeague);

    injectTeamTheme(target.colors);
    soundEngine.playDraftChime();
    cancelScheduledAutoSave(AUTOSAVE_SLOT_ID);
    resetSimWorker();
    syncUrlForRoute('overview');

    const nowStr = new Date().toLocaleTimeString('zh-CN', { hour12: false });
    set((s) => ({
      ...RESET_TRANSIENT_STATE,
      sessionEpoch: s.sessionEpoch + 1,
      hasCompletedOnboarding: true,
      mode: config.mode,
      activeRoute: 'overview',
      league: freshLeague,
      tradeHistory: [],
      tradeDraft: createDefaultProposal(target.id, freshLeague.teams),
      lastSavedAt: nowStr,
      lastNotice: `合同签署成功！欢迎 ${cleanGm} 执掌 ${target.city}${target.name}（已创建独立存档「${cleanSaveName}」并开启自动存档）`,
    }));

    const payload: SavePayload = {
      version: 1,
      mode: config.mode,
      league: freshLeague,
      tradeHistory: [],
    };
    try {
      await saveToSlot(`slot-${Date.now()}`, cleanSaveName, payload, false);
      await saveToSlot(AUTOSAVE_SLOT_ID, '自动存档（最新进度）', payload, true);
    } catch {
      // 隐私模式或测试环境无 IndexedDB 时静默降级
    }
  },

  enterFranchise: (teamId, mode) => {
    // 始终基于目标球队全新构建，彻底杜绝残留默认湖人状态！
    const freshLeague = createInitialLeagueState(teamId);
    const target = freshLeague.teams[teamId] ?? freshLeague.teams.LAL;
    injectTeamTheme(target.colors);
    cancelScheduledAutoSave(AUTOSAVE_SLOT_ID);
    resetSimWorker();
    syncUrlForRoute('overview');
    set((s) => ({
      ...RESET_TRANSIENT_STATE,
      sessionEpoch: s.sessionEpoch + 1,
      hasCompletedOnboarding: true,
      mode,
      activeRoute: 'overview',
      league: freshLeague,
      tradeHistory: [],
      tradeDraft: createDefaultProposal(target.id, freshLeague.teams),
      lastNotice: `欢迎入主 ${target.city}${target.name}（${mode === 'pro' ? '专业 CBA 合规模式' : '简易自由交易模式'} · 已开启自动存档）`,
    }));
    get().triggerAutoSave();
  },

  startLegendsFantasyMode: (teamId, mode) => {
    const fantasyLeague = createLegendsFantasyLeague(teamId);
    const target = fantasyLeague.teams[teamId] ?? fantasyLeague.teams.LAL;
    injectTeamTheme(target.colors);
    soundEngine.playDraftChime();
    cancelScheduledAutoSave(AUTOSAVE_SLOT_ID);
    resetSimWorker();
    syncUrlForRoute('overview');
    const legendCount = HISTORICAL_PLAYERS.length;
    set((s) => ({
      ...RESET_TRANSIENT_STATE,
      sessionEpoch: s.sessionEpoch + 1,
      hasCompletedOnboarding: true,
      mode,
      activeRoute: 'overview',
      league: {
        ...fantasyLeague,
        scenarioMeta: {
          kind: 'fantasy-legends',
          label: `${legendCount} 名宿传奇混战`,
          startYear: 2026,
          description: `${legendCount} 位巅峰历史名宿与现役球星通过 30 队蛇形选秀重组联盟。`,
        },
      },
      tradeHistory: [],
      tradeDraft: createDefaultProposal(target.id, fantasyLeague.teams),
      lastNotice: `🏆 传奇混战梦幻选秀完成！${legendCount} 位 NBA 历史巅峰名宿已与现役球星重排 30 支豪门，你正式执掌 ${target.city}${target.name}！`,
    }));
    get().triggerAutoSave();
  },

  switchEraScenario: async (startYear, teamId) => {
    const chosenTeamId = teamId ?? get().league.userTeamId;
    await Promise.all([
      ensureEraSnapshotLoaded(startYear),
      ensureStarEraTimelineLoaded(),
      ensureHistoricalDraftClassesLoaded(),
    ]);
    const eraLeague = createEraLeagueState(startYear, chosenTeamId);
    const target = eraLeague.teams[chosenTeamId] ?? eraLeague.teams.LAL;
    injectTeamTheme(target.colors);
    soundEngine.playDraftChime();
    cancelScheduledAutoSave(AUTOSAVE_SLOT_ID);
    resetSimWorker();
    syncUrlForRoute('overview');
    set((s) => ({
      ...RESET_TRANSIENT_STATE,
      sessionEpoch: s.sessionEpoch + 1,
      activeRoute: 'overview',
      league: eraLeague,
      tradeHistory: [],
      tradeDraft: createDefaultProposal(target.id, eraLeague.teams),
      lastNotice: `时空穿越完成！已加载 ${eraLeague.scenarioMeta?.label ?? eraLeague.capRules.seasonLabel}（工资帽 $${(
        eraLeague.capRules.salaryCap / 1_000_000
      ).toFixed(2)}M）`,
    }));
    get().triggerAutoSave();
  },

  rollRandomNbaUniverse: async (variant, teamId, seed) => {
    const chosenTeamId = teamId ?? get().league.userTeamId;
    const actualSeed = seed ?? Math.floor(1000 + Math.random() * 89999);
    if (variant === 'random-year') {
      const targetYear = resolveRandomEraStartYear(actualSeed);
      await Promise.all([
        ensureEraSnapshotLoaded(targetYear),
        ensureStarEraTimelineLoaded(),
        ensureHistoricalDraftClassesLoaded(),
      ]);
    }
    const randLeague = createRandomNbaUniverse(chosenTeamId, variant, actualSeed);
    const target = randLeague.teams[chosenTeamId] ?? randLeague.teams.LAL;
    injectTeamTheme(target.colors);
    soundEngine.playDraftChime();
    cancelScheduledAutoSave(AUTOSAVE_SLOT_ID);
    resetSimWorker();
    syncUrlForRoute('overview');
    set((s) => ({
      ...RESET_TRANSIENT_STATE,
      sessionEpoch: s.sessionEpoch + 1,
      activeRoute: 'overview',
      league: randLeague,
      tradeHistory: [],
      tradeDraft: createDefaultProposal(target.id, randLeague.teams),
      lastNotice: `🎲 ${randLeague.scenarioMeta?.label ?? '随机 NBA 宇宙'} 已生成！30 队格局已焕然一新！`,
    }));
    get().triggerAutoSave();
  },

  reopenOnboarding: () => {
    resetSimWorker();
    set((s) => ({
      ...RESET_TRANSIENT_STATE,
      sessionEpoch: s.sessionEpoch + 1,
      hasCompletedOnboarding: false,
    }));
  },

  setRoute: (route) => {
    syncUrlForRoute(route);
    set({ activeRoute: route });
  },

  setMode: (mode) => {
    set((state) => {
      let nextDraft = state.tradeDraft;
      let notice =
        mode === 'simple'
          ? '已切换至【简易模式】：系统自动配平薪资并豁免 CBA 限制，存档完整保留。'
          : `已切换至【专业模式】：完整 ${state.league.capRules.seasonLabel} CBA 交易合规校验已实时生效，存档完整保留。`;

      if (mode === 'simple') {
        const hadMulti = state.tradeDraft.teams.length > 2;
        const pickMap = new Map(state.league.picks.map((pk) => [pk.id, pk]));
        nextDraft = {
          teams: state.tradeDraft.teams.slice(0, 2).map((t) => ({
            ...t,
            cashOut: 0,
            tpeUsed: 0,
            picksOut: t.picksOut.map((pk) => ({
              ...pk,
              isSwap: false,
              protection: pickMap.get(pk.id)?.protection ?? 'unprotected',
            })),
            playerDestinations: {},
            pickDestinations: {},
          })),
        };
        if (hadMulti) {
          notice = '已切换至【简易模式】：已保留前两队筹码并重置多队/现金/互换/保护选项。';
        }
      }

      return { mode, tradeDraft: nextDraft, lastNotice: notice };
    });
  },

  selectUserTeam: (teamId) => {
    const state = get();
    if (state.simProgress) return;
    if (state.league.gmFired) {
      set({
        lastNotice: '❌ 你已被董事会解雇，无法自由切队！请从总览页的 3 支求贤邀约球队中选择东山再起。',
      });
      return;
    }
    if (!state.sandboxMode && teamId !== state.league.userTeamId) {
      set({
        lastNotice: '🔒 标准王朝存档禁止中途自由切换执教球队（防止跨队白嫖核心或干扰对手轮换）。如需自由实验请显式开启沙盒模式或开新档！',
      });
      return;
    }
    const target = state.league.teams[teamId];
    if (!target) return;
    injectTeamTheme(target.colors);
    // 严格遵守阶段状态机：仅在 REGULAR_SEASON 才重建常规赛赛程，季后赛/选秀期绝不倒灌常规赛！
    const nextSchedule =
      state.league.phase === 'REGULAR_SEASON'
        ? buildScheduleForTeam(
            teamId,
            state.league.seasonYear - 1,
            target.wins + target.losses,
            state.league.currentDate
          )
        : state.league.schedule;
    // 切队生成的欢迎备忘直接标记 resolved，防止反复切队点击 ack-owner 刷 GM Trust！
    const rebuiltInbox = buildInboxForTeam(
      state.league.teams,
      state.league.players,
      teamId,
      state.league.capRules.seasonLabel,
      state.league.currentDate,
      state.league.gmName
    ).map((m) => (m.category === 'owner' ? { ...m, resolved: true, actions: undefined } : m));

    const nextLeague: LeagueState = {
      ...state.league,
      userTeamId: teamId,
      schedule: nextSchedule,
      inbox: rebuiltInbox,
      freeAgents: state.league.freeAgents.map((fa) =>
        fa.englishName.startsWith('Homegrown RFA Wing')
          ? {
              ...fa,
              formerTeamId: teamId,
              offerSheetFromTeamId: teamId === 'BKN' ? 'UTA' : 'BKN',
            }
          : fa
      ),
    };
    nextLeague.ownerGoals = generateOwnerGoals(nextLeague);
    if (nextLeague.phase === 'NBA_DRAFT' || nextLeague.phase === 'OPTIONS_AND_QO' || nextLeague.phase === 'FREE_AGENCY') {
      nextLeague.pendingOptions = buildOffseasonOptions(nextLeague);
    } else {
      nextLeague.pendingOptions = [];
    }
    set((s) => ({
      sessionEpoch: s.sessionEpoch + 1,
      league: nextLeague,
      tradeDraft: createDefaultProposal(teamId, nextLeague.teams),
      activeSimCastGameId: null,
      activePlayoffSimCastSeriesId: null,
      quickSimResult: null,
      lastNotice: `已切换执教球队：${target.city}${target.name}（主题光效、收件箱、赛程与老板目标已全部同步）`,
    }));
    get().triggerAutoSave();
  },

  clearNotice: () => set({ lastNotice: null }),
  clearWeekRecap: () =>
    set((state) => ({ league: { ...state.league, lastWeekRecap: null } })),

  // === Unified Right Context Drawer Stack ===
  openTerm: (termId) =>
    set((state) => {
      const top = state.drawerStack[state.drawerStack.length - 1];
      if (top?.type === 'glossary' && top.termId === termId) return state;
      return { drawerStack: [...state.drawerStack, { type: 'glossary', termId }] };
    }),

  openPlayer: (playerId) =>
    set((state) => {
      const top = state.drawerStack[state.drawerStack.length - 1];
      if (top?.type === 'player' && top.playerId === playerId) return state;
      return { drawerStack: [...state.drawerStack, { type: 'player', playerId }] };
    }),

  openLegend: (legendId) =>
    set((state) => {
      const top = state.drawerStack[state.drawerStack.length - 1];
      if (top?.type === 'legend' && top.legendId === legendId) return state;
      return { drawerStack: [...state.drawerStack, { type: 'legend', legendId }] };
    }),

  openTeam: (teamId) =>
    set((state) => {
      const top = state.drawerStack[state.drawerStack.length - 1];
      if (top?.type === 'team' && top.teamId === teamId) return state;
      return { drawerStack: [...state.drawerStack, { type: 'team', teamId }] };
    }),

  popDrawer: () =>
    set((state) => ({
      drawerStack: state.drawerStack.slice(0, -1),
    })),

  closeDrawer: () => set({ drawerStack: [] }),

  // === Trade Draft ===
  setTradePartnerTeam: (slotIndex, teamId) =>
    set((state) => {
      if (slotIndex === 0) return state;
      if (state.tradeDraft.teams.some((t, idx) => idx !== slotIndex && t.teamId === teamId)) {
        return state;
      }
      const oldTeamId = state.tradeDraft.teams[slotIndex]?.teamId;
      const nextTeams = state.tradeDraft.teams.map((t, idx) => {
        if (idx === slotIndex) return createEmptyTeamAssets(teamId);
        // 清理其余球队指向被替换旧球队 ID 的失效目的地映射，防止 3–4 队 UI 高亮错乱
        const cleanP = { ...(t.playerDestinations ?? {}) };
        const cleanPk = { ...(t.pickDestinations ?? {}) };
        for (const [k, v] of Object.entries(cleanP)) {
          if (v === oldTeamId) cleanP[k] = teamId;
        }
        for (const [k, v] of Object.entries(cleanPk)) {
          if (v === oldTeamId) cleanPk[k] = teamId;
        }
        return {
          ...t,
          playerDestinations: cleanP,
          pickDestinations: cleanPk,
          cashDestination: t.cashDestination === oldTeamId ? teamId : t.cashDestination,
        };
      });
      return { tradeDraft: { teams: nextTeams } };
    }),

  addTradeTeamSlot: () =>
    set((state) => {
      if (state.mode !== 'pro' || state.tradeDraft.teams.length >= 4) return state;
      const used = new Set(state.tradeDraft.teams.map((t) => t.teamId));
      const candidate = Object.keys(state.league.teams).find((id) => !used.has(id));
      if (!candidate) return state;
      return {
        tradeDraft: {
          teams: [...state.tradeDraft.teams, createEmptyTeamAssets(candidate)],
        },
      };
    }),

  removeTradeTeamSlot: (slotIndex) =>
    set((state) => {
      if (slotIndex < 2 || state.tradeDraft.teams.length <= 2) return state;
      const removedId = state.tradeDraft.teams[slotIndex]?.teamId;
      const nextTeams = state.tradeDraft.teams
        .filter((_, idx) => idx !== slotIndex)
        .map((t) => {
          const cleanP = { ...(t.playerDestinations ?? {}) };
          const cleanPk = { ...(t.pickDestinations ?? {}) };
          for (const [k, v] of Object.entries(cleanP)) {
            if (v === removedId) delete cleanP[k];
          }
          for (const [k, v] of Object.entries(cleanPk)) {
            if (v === removedId) delete cleanPk[k];
          }
          return {
            ...t,
            playerDestinations: cleanP,
            pickDestinations: cleanPk,
            cashDestination: t.cashDestination === removedId ? undefined : t.cashDestination,
          };
        });
      return { tradeDraft: { teams: nextTeams } };
    }),

  togglePlayerInTrade: (teamId, playerId) =>
    set((state) => {
      const nextTeams = state.tradeDraft.teams.map((t) => {
        if (t.teamId !== teamId) return t;
        const exists = t.playersOut.includes(playerId);
        const playersOut = exists
          ? t.playersOut.filter((id) => id !== playerId)
          : [...t.playersOut, playerId];
        const nextDest = { ...(t.playerDestinations ?? {}) };
        if (exists) {
          delete nextDest[playerId];
        } else {
          const other = state.tradeDraft.teams.find((ot) => ot.teamId !== teamId);
          if (other) nextDest[playerId] = other.teamId;
        }
        return { ...t, playersOut, playerDestinations: nextDest };
      });
      return { tradeDraft: { teams: nextTeams } };
    }),

  togglePickInTrade: (teamId, pick) =>
    set((state) => {
      const nextTeams = state.tradeDraft.teams.map((t) => {
        if (t.teamId !== teamId) return t;
        const exists = t.picksOut.some((p) => p.id === pick.id);
        const picksOut = exists
          ? t.picksOut.filter((p) => p.id !== pick.id)
          : [...t.picksOut, { ...pick, isSwap: false }];
        const nextDest = { ...(t.pickDestinations ?? {}) };
        if (exists) {
          delete nextDest[pick.id];
        } else {
          const other = state.tradeDraft.teams.find((ot) => ot.teamId !== teamId);
          if (other) nextDest[pick.id] = other.teamId;
        }
        return { ...t, picksOut, pickDestinations: nextDest };
      });
      return { tradeDraft: { teams: nextTeams } };
    }),

  setPickProtectionInTrade: (teamId, pickId, protection) =>
    set((state) => ({
      tradeDraft: {
        teams: state.tradeDraft.teams.map((t) =>
          t.teamId !== teamId
            ? t
            : {
                ...t,
                picksOut: t.picksOut.map((p) => (p.id === pickId ? { ...p, protection } : p)),
              }
        ),
      },
    })),

  togglePickSwapInTrade: (teamId, pickId) =>
    set((state) => ({
      tradeDraft: {
        teams: state.tradeDraft.teams.map((t) =>
          t.teamId !== teamId
            ? t
            : {
                ...t,
                picksOut: t.picksOut.map((p) => (p.id === pickId ? { ...p, isSwap: !p.isSwap } : p)),
              }
        ),
      },
    })),

  setPlayerDestination: (fromTeamId, playerId, toTeamId) =>
    set((state) => ({
      tradeDraft: {
        teams: state.tradeDraft.teams.map((t) =>
          t.teamId !== fromTeamId
            ? t
            : {
                ...t,
                playerDestinations: { ...(t.playerDestinations ?? {}), [playerId]: toTeamId },
              }
        ),
      },
    })),

  setPickDestination: (fromTeamId, pickId, toTeamId) =>
    set((state) => ({
      tradeDraft: {
        teams: state.tradeDraft.teams.map((t) =>
          t.teamId !== fromTeamId
            ? t
            : {
                ...t,
                pickDestinations: { ...(t.pickDestinations ?? {}), [pickId]: toTeamId },
              }
        ),
      },
    })),

  setTeamCashOut: (teamId, cash) =>
    set((state) => {
      if (!Number.isFinite(cash)) return state;
      return {
        tradeDraft: {
          teams: state.tradeDraft.teams.map((t) =>
            t.teamId !== teamId ? t : { ...t, cashOut: Math.max(0, cash) }
          ),
        },
      };
    }),

  setCashDestination: (fromTeamId, toTeamId) =>
    set((state) => ({
      tradeDraft: {
        teams: state.tradeDraft.teams.map((t) =>
          t.teamId !== fromTeamId ? t : { ...t, cashDestination: toTeamId }
        ),
      },
    })),

  setTeamTpeUsed: (teamId, tpe) =>
    set((state) => {
      if (!Number.isFinite(tpe)) return state;
      return {
        tradeDraft: {
          teams: state.tradeDraft.teams.map((t) =>
            t.teamId !== teamId ? t : { ...t, tpeUsed: Math.max(0, tpe) }
          ),
        },
      };
    }),

  resetTradeDraft: () =>
    set((state) => ({
      tradeDraft: {
        teams: state.tradeDraft.teams.map((t) => createEmptyTeamAssets(t.teamId)),
      },
    })),

  loadProposalIntoDraft: (proposal) => {
    syncUrlForRoute('trade');
    set({
      tradeDraft: proposal,
      activeRoute: 'trade',
      lastNotice: '已载入 AI 推荐交易方案至交易机，可直接评估或微调筹码！',
    });
  },

  commitCurrentTrade: () => {
    const cur = get();
    if (cur.simProgress) return;
    if (cur.league.gmFired) {
      set({ lastNotice: '❌ 你已被球队董事会解雇，请前往存档管理重启王朝或载入旧存档。' });
      return;
    }
    // 落盘前强制二次 validateTrade 兜底，杜绝任何绕过按钮/截止日/CBA 的非法交易落盘！
    const check = validateTrade(cur.tradeDraft, cur.league, cur.mode);
    if (!check.valid) {
      const firstBlock = check.violations.find((v) => v.severity === 'blocking');
      set({
        lastNotice: `❌ 交易被 CBA 规则驳回：${firstBlock?.message ?? '请先满足合规条件与资产配置'}`,
      });
      return;
    }
    if (!check.allAiAccepted) {
      if (cur.mode === 'pro') {
        const rejectingSummaries = check.teamSummaries.filter(
          (s) => s.teamId !== cur.league.userTeamId && !s.aiAccepted
        );
        const nextTeams = { ...cur.league.teams };
        const messages: string[] = [];
        let mutated = false;
        for (const rs of rejectingSummaries) {
          const tm = nextTeams[rs.teamId];
          if (!tm) continue;
          const alreadyCooling = Boolean(
            tm.tradeCooldownUntil && cur.league.currentDate < tm.tradeCooldownUntil
          );
          if (alreadyCooling) {
            messages.push(`${tm.name}处于谈判冷静期（至 ${tm.tradeCooldownUntil}）`);
            continue;
          }
          const loss = rs.aiScore < 55 ? 35 : rs.aiScore < 72 ? 20 : 12;
          const nextPatience = Math.max(0, (tm.tradePatience ?? 100) - loss);
          const cooldownUntil =
            nextPatience <= 0 ? addDaysIsoDate(cur.league.currentDate, 14) : tm.tradeCooldownUntil;
          nextTeams[rs.teamId] = {
            ...tm,
            tradePatience: nextPatience,
            tradeCooldownUntil: cooldownUntil,
          };
          mutated = true;
          if (nextPatience <= 0 && cooldownUntil) {
            messages.push(
              `${tm.name}总经理对过低报价失去耐心，已挂断电话并进入 14 天谈判冷静期（至 ${cooldownUntil}）！`
            );
          } else {
            messages.push(
              `${tm.name}婉拒报价（耐心 -${loss} → ${nextPatience}/100）${rs.counterOfferHint ? ` · ${rs.counterOfferHint}` : ''}`
            );
          }
        }
        set({
          league: mutated ? { ...cur.league, teams: nextTeams } : cur.league,
          lastNotice: `❌ ${messages.join('；') || '对方球队尚未同意本次报价。'}`,
        });
        if (mutated) get().triggerAutoSave();
      } else {
        set({ lastNotice: '❌ 对方球队尚未同意本次报价，无法执行交易。' });
      }
      return;
    }

    set((state) => {
      const nextLeague = executeTrade(state.tradeDraft, state.league, state.mode);
      const involvedNames = state.tradeDraft.teams
        .map((t) => state.league.teams[t.teamId]?.name ?? t.teamId)
        .join(' × ');
      const movedPlayers = state.tradeDraft.teams
        .flatMap((t) => t.playersOut.map((pid) => state.league.players[pid]?.name))
        .filter(Boolean)
        .join('、');

      const log: TradeLogEntry = {
        id: `trade-${Date.now()}`,
        date: state.league.currentDate,
        mode: state.mode,
        summary: `${involvedNames} 完成交易（涉及 ${movedPlayers || '选秀权资产'}）`,
      };

      return {
        league: nextLeague,
        tradeDraft: {
          teams: state.tradeDraft.teams.map((t) => createEmptyTeamAssets(t.teamId)),
        },
        tradeHistory: [log, ...state.tradeHistory],
        lastNotice: `交易已正式落盘（TPE与现金已结算）！${log.summary}`,
      };
    });
    soundEngine.playDealSigned();
    get().triggerAutoSave();
  },

  togglePlayerTradeBlock: (playerId) => {
    const cur = get();
    const player = cur.league.players[playerId];
    if (!player || player.teamId !== cur.league.userTeamId) return;
    const nextOnBlock = !player.onTradeBlock;
    set((state) => ({
      league: {
        ...state.league,
        players: {
          ...state.league.players,
          [playerId]: {
            ...player,
            onTradeBlock: nextOnBlock,
          },
        },
      },
      lastNotice: nextOnBlock
        ? `已将 ${player.name} 摆上交易货架（Trade Block），可直接使用「AI 寻找报价」询价。`
        : `已将 ${player.name} 从交易货架撤下。`,
    }));
    get().triggerAutoSave();
  },

  // === Tactics & Scouting ===
  updateOffenseScheme: (scheme) => {
    let changed = false;
    set((state) => {
      if (state.simProgress) return state;
      changed = true;
      const tid = state.league.userTeamId;
      const team = state.league.teams[tid];
      return {
        league: {
          ...state.league,
          teams: {
            ...state.league.teams,
            [tid]: { ...team, tactics: { ...team.tactics, offenseScheme: scheme } },
          },
        },
      };
    });
    if (changed) get().triggerAutoSave();
  },

  updateDefenseScheme: (scheme) => {
    let changed = false;
    set((state) => {
      if (state.simProgress) return state;
      const eraRules = getEraRulesProfile(state.league.seasonYear);
      if (scheme === 'zone-2-3' && eraRules.illegalDefenseRule) {
        return {
          lastNotice: `当前处于 ${eraRules.seasonLabel} 非法防守时代（2001–02 前联防未合法化），禁止切换 2-3 区域联防！`,
        };
      }
      changed = true;
      const tid = state.league.userTeamId;
      const team = state.league.teams[tid];
      return {
        league: {
          ...state.league,
          teams: {
            ...state.league.teams,
            [tid]: { ...team, tactics: { ...team.tactics, defenseScheme: scheme } },
          },
        },
      };
    });
    if (changed) get().triggerAutoSave();
  },

  updateOffenseFocus: (focus) => {
    let changed = false;
    set((state) => {
      if (state.simProgress) return state;
      changed = true;
      const tid = state.league.userTeamId;
      const team = state.league.teams[tid];
      return {
        league: {
          ...state.league,
          teams: {
            ...state.league.teams,
            [tid]: { ...team, tactics: { ...team.tactics, offenseFocus: focus } },
          },
        },
      };
    });
    if (changed) get().triggerAutoSave();
  },

  updateDefenseFocus: (focus) => {
    let changed = false;
    set((state) => {
      if (state.simProgress) return state;
      changed = true;
      const tid = state.league.userTeamId;
      const team = state.league.teams[tid];
      return {
        league: {
          ...state.league,
          teams: {
            ...state.league.teams,
            [tid]: { ...team, tactics: { ...team.tactics, defenseFocus: focus } },
          },
        },
      };
    });
    if (changed) get().triggerAutoSave();
  },

  setStartingLineupSlot: (slot, playerId) => {
    let changed = false;
    set((state) => {
      if (state.simProgress) return state;
      const tid = state.league.userTeamId;
      const team = state.league.teams[tid];
      const targetPlayer = state.league.players[playerId];
      if (!targetPlayer || targetPlayer.teamId !== tid) {
        return { lastNotice: '❌ 只能将本队在籍球员排入首发阵容。' };
      }
      const roster = Object.values(state.league.players).filter((p) => p.teamId === tid);
      const hasHealthyEligible = roster.some(
        (p) => !p.inGLeague && (!p.injury || p.injury.playable) && canPlayerPlaySlot(p, slot)
      );
      if (hasHealthyEligible && !canPlayerPlaySlot(targetPlayer, slot)) {
        return {
          lastNotice: `❌ ${targetPlayer.name}（${targetPlayer.position}）不具备出任首发 ${slot} 的位置资格（仅本职/副位/相邻客串或极少数全能组织核心可跨位出任）。`,
        };
      }
      const nextLineup = { ...team.tactics.startingLineup };
      const prevInSlot = nextLineup[slot];
      const prevPlayer = state.league.players[prevInSlot];
      let swapNotice: string | null = null;
      // 若该球员此前被下放 G-League，排入首发时自动召回一队！
      const recalledFromGLeague = Boolean(targetPlayer.inGLeague);
      if (recalledFromGLeague) {
        swapNotice = `已自动从 G-League 召回 ${targetPlayer.name} 并排入首发 ${slot}！`;
      }
      // 若该球员已在其他首发位置，校验被挤出者是否具备该原位资格（杜绝约基奇打 PG 把纯 PG 默里直接塞进中锋 C！）
      for (const pos of ['PG', 'SG', 'SF', 'PF', 'C'] as Position[]) {
        if (pos !== slot && nextLineup[pos] === playerId) {
          const posHasEligible = roster.some(
            (p) =>
              p.id !== playerId &&
              !p.inGLeague &&
              (!p.injury || p.injury.playable) &&
              canPlayerPlaySlot(p, pos)
          );
          if (prevPlayer && (!posHasEligible || canPlayerPlaySlot(prevPlayer, pos))) {
            nextLineup[pos] = prevInSlot;
          } else {
            // 被替换者不具备原位资格：从替补席自动提拔最合适的健康合规球员顶替原位，原首发回替补！
            const usedElsewhere = new Set(
              (['PG', 'SG', 'SF', 'PF', 'C'] as Position[])
                .filter((k) => k !== pos && k !== slot)
                .map((k) => nextLineup[k])
            );
            usedElsewhere.add(playerId);
            const benchReplacement = roster
              .filter(
                (p) =>
                  !usedElsewhere.has(p.id) &&
                  !p.inGLeague &&
                  (!p.injury || p.injury.playable) &&
                  canPlayerPlaySlot(p, pos)
              )
              .sort((a, b) => b.ovr - a.ovr)[0];
            if (benchReplacement) {
              nextLineup[pos] = benchReplacement.id;
              swapNotice = `已将 ${targetPlayer.name} 调至首发 ${slot}；因 ${prevPlayer?.name ?? '原首发'} 不具备 ${pos} 位置资格，已由 ${benchReplacement.name} 顶替首发 ${pos}。`;
            } else {
              return {
                lastNotice: `❌ 无法对调：${prevPlayer?.name ?? '原首发'}（${prevPlayer?.position ?? ''}）不具备首发 ${pos} 位置资格，且替补席暂无可顶替 ${pos} 的健康球员。`,
              };
            }
          }
        }
      }
      nextLineup[slot] = playerId;
      changed = true;
      const nextPlayers = recalledFromGLeague
        ? { ...state.league.players, [playerId]: { ...targetPlayer, inGLeague: false } }
        : state.league.players;
      const needsMinBump = Object.values(nextLineup).some(
        (id) => (team.tactics.rotationMinutes[id] ?? 0) < 18
      );
      const nextRotationMinutes = needsMinBump
        ? normalizeRotationMinutes(roster, team.tactics.rotationMinutes, nextLineup)
        : team.tactics.rotationMinutes;
      return {
        league: {
          ...state.league,
          players: nextPlayers,
          teams: {
            ...state.league.teams,
            [tid]: {
              ...team,
              tactics: {
                ...team.tactics,
                startingLineup: nextLineup,
                rotationMinutes: nextRotationMinutes,
              },
            },
          },
        },
        ...(swapNotice ? { lastNotice: swapNotice } : {}),
      };
    });
    if (changed) get().triggerAutoSave();
  },

  setDefensiveStopper: (stopperId) => {
    let changed = false;
    set((state) => {
      if (state.simProgress) return state;
      const tid = state.league.userTeamId;
      const team = state.league.teams[tid];
      if (stopperId !== null) {
        const p = state.league.players[stopperId];
        if (!p || p.teamId !== tid) return state;
      }
      changed = true;
      return {
        league: {
          ...state.league,
          teams: {
            ...state.league.teams,
            [tid]: {
              ...team,
              tactics: {
                ...team.tactics,
                defensiveMatchup: { ...team.tactics.defensiveMatchup, stopperId },
              },
            },
          },
        },
      };
    });
    if (changed) get().triggerAutoSave();
  },

  toggleDoubleTeamStar: () => {
    let changed = false;
    set((state) => {
      if (state.simProgress) return state;
      changed = true;
      const tid = state.league.userTeamId;
      const team = state.league.teams[tid];
      return {
        league: {
          ...state.league,
          teams: {
            ...state.league.teams,
            [tid]: {
              ...team,
              tactics: {
                ...team.tactics,
                defensiveMatchup: {
                  ...team.tactics.defensiveMatchup,
                  doubleTeamStar: !team.tactics.defensiveMatchup.doubleTeamStar,
                },
              },
            },
          },
        },
      };
    });
    if (changed) get().triggerAutoSave();
  },

  hireCoach: (coach) => {
    const state = get();
    if (state.simProgress) return;
    const tid = state.league.userTeamId;
    const team = state.league.teams[tid];
    const budget = team.staffBudget ?? getSeasonStaffBudget(state.league.capRules);
    const cost = getCoachHiringCost(coach, state.league.capRules);
    if (team.coach.name === coach.name) {
      set({ lastNotice: `${coach.name} 已是本队现任主教练。` });
      return;
    }
    if (budget < cost) {
      set({
        lastNotice: `❌ 职员运营预算不足！聘任 ${coach.name} 需支付解约金与薪资 ${formatMoney(cost)}，当前剩余预算仅 ${formatMoney(budget)}。`,
      });
      return;
    }
    set({
      league: {
        ...state.league,
        teams: {
          ...state.league.teams,
          [tid]: {
            ...team,
            coach,
            staffBudget: budget - cost,
            chemistry: Math.max(30, team.chemistry - 5),
          },
        },
      },
      lastNotice: `已支付 ${formatMoney(cost)} 聘任新任主教练 ${coach.name}（更衣室换帅磨合，化学反应 -5，剩余职员预算 ${formatMoney(budget - cost)}）！`,
    });
    get().triggerAutoSave();
  },

  hireDoctor: (doc) => {
    const state = get();
    if (state.simProgress) return;
    const tid = state.league.userTeamId;
    const team = state.league.teams[tid];
    const budget = team.staffBudget ?? getSeasonStaffBudget(state.league.capRules);
    const cost = getStaffHiringCost(doc.grade, state.league.capRules);
    if (team.staff.headDoctor.name === doc.name) {
      set({ lastNotice: `${doc.name} 已在队内任职。` });
      return;
    }
    if (budget < cost) {
      set({
        lastNotice: `❌ 职员预算不足！聘任 ${doc.name} 需要 ${formatMoney(cost)}，当前剩余 ${formatMoney(budget)}。`,
      });
      return;
    }
    set({
      league: {
        ...state.league,
        teams: {
          ...state.league.teams,
          [tid]: {
            ...team,
            staffBudget: budget - cost,
            staff: { ...team.staff, headDoctor: doc },
          },
        },
      },
      lastNotice: `已支付 ${formatMoney(cost)} 升级医疗团队：${doc.name}（伤病预防 -${Math.round(doc.injuryReduction * 100)}%，剩余预算 ${formatMoney(budget - cost)}）！`,
    });
    get().triggerAutoSave();
  },

  hireScout: (scout) => {
    const state = get();
    if (state.simProgress) return;
    const tid = state.league.userTeamId;
    const team = state.league.teams[tid];
    const budget = team.staffBudget ?? getSeasonStaffBudget(state.league.capRules);
    const cost = getStaffHiringCost(scout.grade, state.league.capRules);
    if (team.staff.headScout.name === scout.name) {
      set({ lastNotice: `${scout.name} 已在队内任职。` });
      return;
    }
    if (budget < cost) {
      set({
        lastNotice: `❌ 职员预算不足！聘任 ${scout.name} 需要 ${formatMoney(cost)}，当前剩余 ${formatMoney(budget)}。`,
      });
      return;
    }
    set({
      league: {
        ...state.league,
        teams: {
          ...state.league.teams,
          [tid]: {
            ...team,
            staffBudget: budget - cost,
            staff: { ...team.staff, headScout: scout },
          },
        },
      },
      lastNotice: `已支付 ${formatMoney(cost)} 升级球探部门：${scout.name}（单次考察效率 +${scout.scoutBoost}%，剩余预算 ${formatMoney(budget - cost)}）！`,
    });
    get().triggerAutoSave();
  },

  assignMentorship: (mentorId, menteeId, targetBadgeId) => {
    let changed = false;
    set((state) => {
      if (state.simProgress) return state;
      if (!mentorId || !menteeId || mentorId === menteeId || !targetBadgeId) return state;
      const tid = state.league.userTeamId;
      const team = state.league.teams[tid];
      const mentor = state.league.players[mentorId];
      const mentee = state.league.players[menteeId];
      if (!mentor || !mentee || mentor.teamId !== tid || mentee.teamId !== tid) {
        return { lastNotice: '❌ 导师与学员必须均为本队在籍球员。' };
      }
      if (mentor.age < 26 && mentor.age < mentee.age + 3) {
        return {
          lastNotice: `❌ ${mentor.name}（${mentor.age}岁）尚不满足资深导师资格（需 ≥ 26 岁或比学员大至少 3 岁）。`,
        };
      }
      if (mentor.age <= mentee.age) {
        return {
          lastNotice: `❌ 导师年龄（${mentor.age}岁）必须大于学员年龄（${mentee.age}岁）。`,
        };
      }
      const targetCanon = resolveCanonicalBadgeId(targetBadgeId);
      if (!mentor.traits.some((t) => resolveCanonicalBadgeId(t.id) === targetCanon)) {
        return {
          lastNotice: `❌ ${mentor.name} 本身并未持有该项 2K 徽章，无法传授给 ${mentee.name}！`,
        };
      }
      if (mentee.traits.some((t) => resolveCanonicalBadgeId(t.id) === targetCanon && t.tier === 'legend')) {
        return {
          lastNotice: `✓ ${mentee.name} 的该项徽章已达传奇（LEGEND）满级，无需继续带教。`,
        };
      }
      const prevSameMentee = team.mentorships.find((m) => m.menteeId === menteeId);
      const others = team.mentorships.filter((m) => m.menteeId !== menteeId);
      if (!prevSameMentee && others.length >= 3) {
        return {
          lastNotice: '❌ 老将导师制最多同时建立 3 组带教配对，请先移除 1 组后再新增。',
        };
      }
      const preservedProgress =
        prevSameMentee && resolveCanonicalBadgeId(prevSameMentee.targetBadgeId) === targetCanon
          ? prevSameMentee.progress
          : 10;
      changed = true;
      return {
        league: {
          ...state.league,
          teams: {
            ...state.league.teams,
            [tid]: {
              ...team,
              mentorships: [
                ...others,
                {
                  id: prevSameMentee?.id ?? `ment-${Date.now()}`,
                  mentorId,
                  menteeId,
                  targetBadgeId: targetCanon,
                  progress: preservedProgress,
                },
              ],
            },
          },
        },
        lastNotice: `已建立导师带教：${mentor.name} → ${mentee.name}（随比赛推进稳步提升徽章等级）！`,
      };
    });
    if (changed) get().triggerAutoSave();
  },

  removeMentorship: (id) => {
    let changed = false;
    set((state) => {
      if (state.simProgress) return state;
      changed = true;
      const tid = state.league.userTeamId;
      const team = state.league.teams[tid];
      return {
        league: {
          ...state.league,
          teams: {
            ...state.league.teams,
            [tid]: {
              ...team,
              mentorships: team.mentorships.filter((m) => m.id !== id),
            },
          },
        },
      };
    });
    if (changed) get().triggerAutoSave();
  },

  resolveInboxAction: (messageId, actionId) => {
    const state = get();
    if (state.simProgress) return;
    const msg = state.league.inbox.find((m) => m.id === messageId);
    // 严禁对已处理邮件或不存在该按钮的邮件重复刷 GM 信任/化学反应/士气/体能！
    if (!msg || msg.resolved) return;
    if (!msg.actions?.some((a) => a.id === actionId)) return;

    const tid = state.league.userTeamId;
    const team = state.league.teams[tid];
    let nextTeams = { ...state.league.teams };
    let nextPlayers = { ...state.league.players };
    let nextDraft = state.tradeDraft;
    let nextRoute = state.activeRoute;
    let notice = '已处理总经理收件箱事务。';

    if (actionId === 'ack-owner') {
      nextTeams[tid] = { ...team, gmTrust: Math.min(100, team.gmTrust + 2) };
      notice = '已回复老板备忘录：GM 信任 +2！';
    } else if (actionId === 'open-trade-offer' && msg.suggestedTrade) {
      const { partnerTeamId, userPlayerIds, partnerPlayerIds } = msg.suggestedTrade;
      const validUserIds = userPlayerIds.filter((pid) => nextPlayers[pid]?.teamId === tid);
      const validPartnerIds = partnerPlayerIds.filter(
        (pid) => nextPlayers[pid]?.teamId === partnerTeamId
      );
      if (state.league.teams[partnerTeamId]) {
        nextDraft = {
          teams: [
            {
              teamId: tid,
              playersOut: validUserIds,
              picksOut: [],
              cashOut: 0,
              tpeUsed: 0,
              playerDestinations: {},
              pickDestinations: {},
            },
            {
              teamId: partnerTeamId,
              playersOut: validPartnerIds,
              picksOut: [],
              cashOut: 0,
              tpeUsed: 0,
              playerDestinations: {},
              pickDestinations: {},
            },
          ],
        };
        nextRoute = 'trade';
        notice = `已将 ${state.league.teams[partnerTeamId]?.name ?? ''} 报价草案载入交易中心！`;
      }
    } else if (
      actionId === 'promise-minutes' &&
      msg.relatedPlayerId &&
      nextPlayers[msg.relatedPlayerId]?.teamId === tid
    ) {
      const target = nextPlayers[msg.relatedPlayerId];
      nextPlayers[msg.relatedPlayerId] = { ...target, morale: Math.min(100, target.morale + 10) };
      notice = `已承诺增加 ${target.name} 出场戏份，其士气飙升 +10！`;
    } else if (actionId === 'team-first') {
      nextTeams[tid] = { ...team, chemistry: Math.min(100, team.chemistry + 3) };
      if (msg.relatedPlayerId && nextPlayers[msg.relatedPlayerId]?.teamId === tid) {
        const target = nextPlayers[msg.relatedPlayerId];
        nextPlayers[msg.relatedPlayerId] = { ...target, morale: Math.max(30, target.morale - 6) };
      }
      notice = '你强调了团队至上纪律：球队化学反应 +3。';
    } else if (
      actionId === 'rest-star' &&
      msg.relatedPlayerId &&
      nextPlayers[msg.relatedPlayerId]?.teamId === tid
    ) {
      const target = nextPlayers[msg.relatedPlayerId];
      nextPlayers[msg.relatedPlayerId] = { ...target, fatigue: Math.max(4, target.fatigue - 22) };
      notice = `已批准队医建议：${target.name} 减负恢复，疲劳值 -22%！`;
    }

    syncUrlForRoute(nextRoute);
    set({
      league: {
        ...state.league,
        teams: nextTeams,
        players: nextPlayers,
        inbox: state.league.inbox.map((m) =>
          m.id === messageId ? { ...m, read: true, resolved: true } : m
        ),
      },
      tradeDraft: nextDraft,
      activeRoute: nextRoute,
      lastNotice: notice,
    });
    get().triggerAutoSave();
  },

  signFreeAgentCandidate: (candidateId, method) => {
    if (get().simProgress) return;
    const league = get().league;
    if (league.gmFired) {
      set({ lastNotice: '❌ 你已被球队董事会解雇，无法继续执行自由市场签约操作。' });
      return;
    }
    const candidate = league.freeAgents.find((f) => f.id === candidateId);
    if (!candidate) return;
    const comp = evaluateFreeAgentCompetition(league, candidate, method);
    if (!comp.accepted) {
      set({ lastNotice: `❌ 报价遭拒：${comp.reason}` });
      return;
    }
    const res = executeFreeAgentSigning(league, candidateId, method);
    if (!res.ok) {
      set({ lastNotice: `❌ 签约被 CBA 规则驳回：${res.message}` });
      return;
    }
    soundEngine.playDealSigned();
    set((s) => ({
      league: res.league,
      tradeDraft: sanitizeTradeDraft(s.tradeDraft, res.league),
      lastNotice: res.message,
    }));
    get().triggerAutoSave();
  },

  advanceFreeAgencyDay: () => {
    if (get().simProgress) return;
    if (get().league.gmFired) {
      set({ lastNotice: '❌ 你已被球队董事会解雇，请载入旧档或重启王朝。' });
      return;
    }
    const res = advanceAiFreeAgencyDay(get().league);
    set((s) => ({
      league: res.league,
      tradeDraft: sanitizeTradeDraft(s.tradeDraft, res.league),
      lastNotice: res.summary,
    }));
    get().triggerAutoSave();
  },

  renounceTeamCapHolds: () => {
    if (get().simProgress) return;
    set((state) => {
      const tid = state.league.userTeamId;
      const team = state.league.teams[tid];
      const isOffseason =
        state.league.phase === 'NBA_DRAFT' ||
        state.league.phase === 'FREE_AGENCY' ||
        state.league.phase === 'DRAFT_LOTTERY' ||
        state.league.phase === 'OPTIONS_AND_QO';

      const expiringNonRfa = Object.values(state.league.players).filter(
        (pl) =>
          pl.teamId === tid &&
          pl.contract.yearsRemaining <= 1 &&
          !pl.contract.isRFA &&
          !pl.contract.signedRecently
      );

      if (team.capHoldsTotal <= 0 && (!isOffseason || expiringNonRfa.length === 0)) {
        return { lastNotice: '当前已无待放弃的自由球员 Cap Hold 或到期占位（注：裁员延伸死钱不可放弃）。' };
      }

      // NBA CBA 铁律：放弃 Cap Hold 腾出裸空间的同时，必须同步放弃本队到期球员的鸟权（Bird Rights）与旧将优先续约权！
      // 休赛期内同步将已到期非 RFA 球员移出占帽花名册并转入自由市场无鸟权候选（保留 archivedProfile 供重新裸空间签约），真正释放薪资空间！
      const nextPlayers = { ...state.league.players };
      let nextFreeAgents = state.league.freeAgents.map((fa) =>
        fa.formerTeamId === tid && !fa.isRFA ? { ...fa, formerTeamId: undefined } : fa
      );
      let releasedExpiredSalary = 0;

      if (isOffseason) {
        const currentTeamCount = Object.values(nextPlayers).filter((p) => p.teamId === tid).length;
        let remainingCount = currentTeamCount;
        for (const pl of expiringNonRfa) {
          if (remainingCount <= 5) {
            nextPlayers[pl.id] = {
              ...pl,
              contract: { ...pl.contract, birdRights: 'none', capHold: 0 },
            };
            continue;
          }
          releasedExpiredSalary += pl.contract.currentSalary;
          remainingCount -= 1;
          delete nextPlayers[pl.id];
          const existingFaIdx = nextFreeAgents.findIndex((f) => f.sourcePlayerId === pl.id);
          if (existingFaIdx >= 0) {
            nextFreeAgents[existingFaIdx] = {
              ...nextFreeAgents[existingFaIdx],
              formerTeamId: undefined,
              archivedProfile: {
                ...pl,
                contract: { ...pl.contract, birdRights: 'none', capHold: 0 },
              },
            };
          } else {
            nextFreeAgents = [
              {
                id: `renounce-fa-${pl.id}-${state.league.seasonYear}`,
                sourcePlayerId: pl.id,
                archivedProfile: {
                  ...pl,
                  contract: { ...pl.contract, birdRights: 'none', capHold: 0 },
                },
                name: pl.name,
                englishName: pl.englishName,
                position: pl.position,
                age: pl.age,
                ovr: pl.ovr,
                pot: pl.pot,
                archetype: pl.archetype,
                askingSalary: Math.max(
                  Math.max(50_000, Math.round(state.league.capRules.salaryCap * 0.015)),
                  Math.round(pl.contract.currentSalary * 0.92)
                ),
                yearsDesired: pl.age >= 33 ? 2 : 3,
                isRFA: false,
                formerTeamId: undefined,
                ratings: pl.ratings,
                traitIds: pl.traits.map((t) => t.id),
              },
              ...nextFreeAgents,
            ];
          }
        }
      } else {
        for (const pl of expiringNonRfa) {
          nextPlayers[pl.id] = {
            ...pl,
            contract: { ...pl.contract, birdRights: 'none', capHold: 0 },
          };
        }
      }

      const totalReleased = team.capHoldsTotal + releasedExpiredSalary;
      const postPayroll =
        Object.values(nextPlayers)
          .filter((p) => p.teamId === tid)
          .reduce((s, p) => s + p.contract.currentSalary, 0) + (team.deadCapTotal ?? 0);
      const nowUnderCap = postPayroll < state.league.capRules.salaryCap;
      const nextExceptions = nowUnderCap
        ? {
            ...team.exceptions,
            fullMleRemaining: 0,
            taxpayerMleRemaining: 0,
            baeAvailable: false,
            roomMleRemaining:
              team.exceptions.roomMleRemaining > 0
                ? team.exceptions.roomMleRemaining
                : state.league.capRules.roomMle,
          }
        : team.exceptions;

      const updatedTeam = repairTeamRosterReferences(
        {
          ...team,
          capHoldsTotal: 0,
          exceptions: nextExceptions,
        },
        nextPlayers
      );

      const nextLeague: LeagueState = {
        ...state.league,
        players: nextPlayers,
        freeAgents: nextFreeAgents,
        teams: {
          ...state.league.teams,
          [tid]: updatedTeam,
        },
      };

      return {
        league: nextLeague,
        tradeDraft: sanitizeTradeDraft(state.tradeDraft, nextLeague),
        lastNotice: `已放弃全部自由球员 Cap Hold 与到期鸟权占位，共释放 $${(totalReleased / 1_000_000).toFixed(2)}M 薪资空间（延伸死钱保留）！`,
      };
    });
    get().triggerAutoSave();
  },

  triggerDraftLottery: () => {
    if (get().simProgress) return;
    const cur = get().league;
    if (cur.phase !== 'NBA_DRAFT' && cur.phase !== 'DRAFT_LOTTERY') {
      set({ lastNotice: '❌ 乐透抽签仅在总决赛落幕进入休赛期选秀阶段后开放！' });
      return;
    }
    if (cur.lotteryCompleted || Boolean(cur.draftRoom)) {
      set({ lastNotice: '❌ 本赛季乐透抽签已完成并锁定选秀顺位，不可重复重抽！' });
      return;
    }
    const results = runDraftLottery(cur);
    const withLottery: LeagueState = {
      ...cur,
      lotteryResults: results,
      lotteryCompleted: true,
    };
    const roomBundle = createDraftRoomWithPicks(withLottery);
    const top1 = cur.teams[results[0]?.teamId];
    soundEngine.playDraftChime();
    set({
      league: {
        ...withLottery,
        draftRoom: roomBundle.draftRoom,
        picks: roomBundle.nextPicks,
      },
      lastNotice: `乐透抽签揭晓并已同步锁定 60 顺位选秀室！${top1?.city ?? ''}${top1?.name ?? ''} 喜获状元签！`,
    });
    get().triggerAutoSave();
  },

  openLiveDraftRoom: () => {
    const state = get();
    if (state.simProgress) return;
    const league = state.league;
    if (league.phase !== 'NBA_DRAFT') {
      set({ lastNotice: '选秀大会将在总决赛落幕进入休赛期后正式开启！' });
      return;
    }
    if (league.draftRoom) {
      soundEngine.playDraftChime();
      set({ lastNotice: `${league.seasonYear} 届 NBA 两轮 60 顺位选秀大会现场已就绪！` });
      return;
    }
    // 若尚未运行乐透抽签，开启选秀室前先自动完成 14 队乐透抽签，避免乐透页签永久锁死为空！
    const leagueWithLottery: LeagueState =
      !league.lotteryCompleted || league.lotteryResults.length === 0
        ? {
            ...league,
            lotteryResults: runDraftLottery(league),
            lotteryCompleted: true,
          }
        : league;
    const roomBundle = createDraftRoomWithPicks(leagueWithLottery);
    soundEngine.playDraftChime();
    set({
      league: {
        ...leagueWithLottery,
        draftRoom: roomBundle.draftRoom,
        picks: roomBundle.nextPicks,
        lotteryCompleted: true,
      },
      lastNotice: `${league.seasonYear} 届乐透签位已锁定，NBA 两轮 60 顺位选秀大会现场已就绪！`,
    });
    get().triggerAutoSave();
  },

  draftRoomSimNext: () => {
    const state = get();
    if (state.simProgress || state.league.phase !== 'NBA_DRAFT' || !state.league.draftRoom) return;
    const res = executeDraftRoomPick(state.league);
    if (res.logEntry) {
      soundEngine.playDraftChime();
      const tm = res.league.teams[res.logEntry.teamId];
      set({
        league: res.league,
        tradeDraft: sanitizeTradeDraft(state.tradeDraft, res.league),
        lastNotice: `第 #${res.logEntry.pickNumber} 顺位：${tm?.name ?? ''} 选中 ${res.logEntry.prospectName}（OVR ${res.logEntry.ovr} / 潜力 ${res.logEntry.pot}）`,
      });
      get().triggerAutoSave();
    }
  },

  draftRoomSimToUser: () => {
    const state = get();
    if (state.simProgress || state.league.phase !== 'NBA_DRAFT' || !state.league.draftRoom) {
      set({ lastNotice: '请先开启选秀大会现场后再模拟顺位。' });
      return;
    }
    const next = simDraftRoomUntilUserPick(state.league);
    soundEngine.playDraftChime();
    const room = next.draftRoom;
    const curPickNo = (room?.currentPickIndex ?? 0) + 1;
    set({
      league: next,
      tradeDraft: sanitizeTradeDraft(state.tradeDraft, next),
      lastNotice: room?.completed
        ? '两轮 60 顺位选秀已全部落幕！可点击「开启新赛季」正式步入下季。'
        : `轮到你的球队做决定了！当前为第 #${curPickNo} 顺位（On The Clock）！`,
    });
    get().triggerAutoSave();
  },

  draftRoomUserPick: (prospectId) => {
    const state = get();
    if (state.simProgress) return;
    if (state.league.gmFired) {
      set({ lastNotice: '❌ 你已被球队董事会解雇，无法继续操作选秀大会。' });
      return;
    }
    const room = state.league.draftRoom;
    if (state.league.phase !== 'NBA_DRAFT' || !room || room.completed) {
      set({ lastNotice: '当前不在选秀大会进行阶段。' });
      return;
    }
    const onClockTeam = room.orderTeamIds[room.currentPickIndex];
    if (onClockTeam !== state.league.userTeamId) {
      set({
        lastNotice: `❌ 当前为 ${state.league.teams[onClockTeam]?.name ?? onClockTeam} 选秀顺位，不能替 AI 球队代选！`,
      });
      return;
    }
    const res = executeDraftRoomPick(state.league, prospectId);
    if (res.logEntry) {
      soundEngine.playDraftChime();
      set({
        league: res.league,
        tradeDraft: sanitizeTradeDraft(state.tradeDraft, res.league),
        lastNotice: `🎉 你在第 #${res.logEntry.pickNumber} 顺位亲手摘下 ${res.logEntry.prospectName}（OVR ${res.logEntry.ovr} / 潜力 ${res.logEntry.pot}）！`,
      });
      get().triggerAutoSave();
    }
  },

  draftRoomTradePick: (targetPickIndex) => {
    const state = get();
    if (state.simProgress || state.league.phase !== 'NBA_DRAFT' || !state.league.draftRoom) return;
    if (state.league.gmFired) {
      set({ lastNotice: '❌ 你已被球队董事会解雇，无法继续交易选秀顺位。' });
      return;
    }
    const res = tradeDraftNightPick(state.league, targetPickIndex);
    if (res.ok) soundEngine.playDealSigned();
    set({
      league: res.league,
      tradeDraft: sanitizeTradeDraft(state.tradeDraft, res.league),
      lastNotice: res.message,
    });
    if (res.ok) get().triggerAutoSave();
  },

  advanceDays: (days) => {
    const state = get();
    if (state.simProgress) return;
    if (state.league.gmFired) {
      set({ lastNotice: '❌ 你已被球队董事会解雇，无法继续推进赛程。' });
      return;
    }
    if (!Number.isFinite(days) || days <= 0 || state.league.phase !== 'REGULAR_SEASON') return;
    const d = new Date(`${state.league.currentDate}T00:00:00Z`);
    d.setUTCDate(d.getUTCDate() + Math.round(days));
    const target = `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}-${String(
      d.getUTCDate()
    ).padStart(2, '0')}`;
    const res = advanceLeagueByTargetDate(state.league, target, state.mode);
    set({
      league: res.league,
      tradeDraft: sanitizeTradeDraft(state.tradeDraft, res.league),
      lastNotice: res.summary,
    });
    get().triggerAutoSave();
  },

  simToTradeDeadline: () => {
    const state = get();
    if (state.simProgress) return;
    if (state.league.gmFired) {
      set({ lastNotice: '❌ 你已被球队董事会解雇，无法继续推进赛程。' });
      return;
    }
    if (state.league.phase !== 'REGULAR_SEASON') {
      set({ lastNotice: '仅常规赛阶段可快进至交易截止日。' });
      return;
    }
    if (state.league.currentDate >= state.league.tradeDeadlineDate) {
      set({ lastNotice: `本赛季交易截止日（${state.league.tradeDeadlineDate}）已过。` });
      return;
    }
    if (typeof Worker === 'undefined') {
      const res = advanceLeagueByTargetDate(state.league, state.league.tradeDeadlineDate, state.mode);
      set({
        league: res.league,
        tradeDraft: sanitizeTradeDraft(state.tradeDraft, res.league),
        lastNotice: `已快进至交易截止日：${res.summary}`,
      });
      get().triggerAutoSave();
      return;
    }
    const epoch = state.sessionEpoch;
    set({ simProgress: { pct: 5, label: '正在启动 Web Worker 快进至交易截止日...' } });
    void runAdvanceToDateInWorker(
      state.league,
      state.league.tradeDeadlineDate,
      state.mode,
      (pct, label) => {
        if (get().sessionEpoch === epoch) set({ simProgress: { pct, label } });
      }
    )
      .then((res) => {
        if (get().sessionEpoch !== epoch) return;
        set((s) => ({
          league: res.league,
          tradeDraft: sanitizeTradeDraft(s.tradeDraft, res.league),
          simProgress: null,
          lastNotice: `已快进至交易截止日：${res.summary}`,
        }));
        get().triggerAutoSave();
      })
      .catch((err) => {
        if (get().sessionEpoch !== epoch) return;
        set({
          simProgress: null,
          lastNotice: `快进至交易截止日中断：${err instanceof Error ? err.message : '请重试'}`,
        });
      });
  },

  simToAllStar: () => {
    const state = get();
    if (state.simProgress) return;
    if (state.league.gmFired) {
      set({ lastNotice: '❌ 你已被球队董事会解雇，无法继续推进赛程。' });
      return;
    }
    if (state.league.phase !== 'REGULAR_SEASON') {
      set({ lastNotice: '仅常规赛阶段可快进至全明星周末。' });
      return;
    }
    const allStarDate = `${state.league.seasonYear}-02-15`;
    if (state.league.currentDate >= allStarDate) {
      set({ lastNotice: `本赛季全明星周末（${allStarDate}）已过。` });
      return;
    }
    if (typeof Worker === 'undefined') {
      const res = advanceLeagueByTargetDate(state.league, allStarDate, state.mode);
      set({
        league: res.league,
        tradeDraft: sanitizeTradeDraft(state.tradeDraft, res.league),
        lastNotice: `已快进至全明星周末：${res.summary}`,
      });
      get().triggerAutoSave();
      return;
    }
    const epoch = state.sessionEpoch;
    set({ simProgress: { pct: 5, label: '正在启动 Web Worker 快进至全明星周末...' } });
    void runAdvanceToDateInWorker(
      state.league,
      allStarDate,
      state.mode,
      (pct, label) => {
        if (get().sessionEpoch === epoch) set({ simProgress: { pct, label } });
      }
    )
      .then((res) => {
        if (get().sessionEpoch !== epoch) return;
        set((s) => ({
          league: res.league,
          tradeDraft: sanitizeTradeDraft(s.tradeDraft, res.league),
          simProgress: null,
          lastNotice: `已快进至全明星周末：${res.summary}`,
        }));
        get().triggerAutoSave();
      })
      .catch((err) => {
        if (get().sessionEpoch !== epoch) return;
        set({
          simProgress: null,
          lastNotice: `快进至全明星周末中断：${err instanceof Error ? err.message : '请重试'}`,
        });
      });
  },

  triggerAiTradePulse: () => {
    const state = get();
    if (state.simProgress) return;
    if (
      state.league.phase !== 'REGULAR_SEASON' ||
      state.league.currentDate > state.league.tradeDeadlineDate
    ) {
      set({
        lastNotice: `交易窗口已关闭（本季交易截止日：${state.league.tradeDeadlineDate}），无法触发常规赛 AI 交易。`,
      });
      return;
    }
    const res = simulateAiLeagueTrades(state.league, state.mode, 2);
    if (res.news.length > 0) soundEngine.playDealSigned();
    set({
      league: res.league,
      tradeDraft: sanitizeTradeDraft(state.tradeDraft, res.league),
      lastNotice:
        res.news.length > 0
          ? res.news.map((n) => n.headline).join(' | ')
          : '联盟各队目前处于观望状态，暂无新的 AI 交易达成。',
    });
    get().triggerAutoSave();
  },

  extendPlayer: (playerId, addedYears, annualSalary) => {
    if (get().simProgress) return;
    if (get().league.gmFired) {
      set({ lastNotice: '❌ 你已被球队董事会解雇，无法继续执行球员续约。' });
      return;
    }
    const res = extendPlayerContract(get().league, playerId, addedYears, annualSalary);
    if (res.ok) soundEngine.playDealSigned();
    set({ league: res.league, lastNotice: res.message });
    if (res.ok) get().triggerAutoSave();
  },

  waivePlayer: (playerId) => {
    const state = get();
    if (state.simProgress) return;
    if (state.league.gmFired) {
      set({ lastNotice: '❌ 你已被球队董事会解雇，无法继续执行裁员操作。' });
      return;
    }
    const res = waivePlayerWithStretch(state.league, playerId);
    set({
      league: res.league,
      tradeDraft: sanitizeTradeDraft(state.tradeDraft, res.league),
      lastNotice: res.message,
    });
    if (res.ok) get().triggerAutoSave();
  },

  signBuyoutPlayer: (candidateId) => {
    const state = get();
    if (state.simProgress) return;
    if (state.league.gmFired) {
      set({ lastNotice: '❌ 你已被球队董事会解雇，无法继续执行买断签约。' });
      return;
    }
    const res = signBuyoutCandidate(state.league, candidateId);
    if (res.ok) soundEngine.playDealSigned();
    set({
      league: res.league,
      tradeDraft: sanitizeTradeDraft(state.tradeDraft, res.league),
      lastNotice: res.message,
    });
    if (res.ok) get().triggerAutoSave();
  },

  resolveOption: (playerId, decision) => {
    const state = get();
    if (state.simProgress) return;
    const res = resolvePendingOption(state.league, playerId, decision);
    soundEngine.playDealSigned();
    set({
      league: res.league,
      tradeDraft: sanitizeTradeDraft(state.tradeDraft, res.league),
      lastNotice: res.message,
    });
    get().triggerAutoSave();
  },

  advanceToPlayoffs: async () => {
    const state = get();
    if (state.simProgress) return;
    if (state.league.phase !== 'REGULAR_SEASON') {
      set({ lastNotice: '仅常规赛阶段可直通季后赛。' });
      return;
    }
    const epoch = state.sessionEpoch;
    set({ simProgress: { pct: 15, label: '正在启动 Web Worker 模拟引擎...' } });
    try {
      const nextLeague = await runSimToPlayoffsInWorker(state.league, (pct, label) => {
        if (get().sessionEpoch === epoch) set({ simProgress: { pct, label } });
      });
      // 若 Worker 后台模拟期间用户已读档/建新档，立即丢弃过期结果，绝不覆盖新存档！
      if (get().sessionEpoch !== epoch) return;
      syncUrlForRoute('schedule');
      set((s) => ({
        league: nextLeague,
        tradeDraft: sanitizeTradeDraft(s.tradeDraft, nextLeague),
        simProgress: null,
        activeRoute: 'schedule',
        lastNotice: `常规赛 82 场与东西部附加赛已全部落幕！MVP：${nextLeague.latestAwards?.mvp.name}，季后赛对阵树已生成！`,
      }));
      get().triggerAutoSave();
    } catch (err) {
      if (get().sessionEpoch !== epoch) return;
      set({
        simProgress: null,
        lastNotice: `常规赛推进中断：${err instanceof Error ? err.message : '请重试'}`,
      });
    }
  },

  advancePlayoffRound: async () => {
    const state = get();
    if (state.simProgress) return;
    if (
      state.league.phase !== 'PLAYOFFS' ||
      !state.league.playoffs ||
      Boolean(state.league.playoffs.championId)
    ) {
      set({ lastNotice: '当前不在季后赛进行阶段，或本季总冠军已诞生。' });
      return;
    }
    const epoch = state.sessionEpoch;
    set({ simProgress: { pct: 20, label: '正在后台模拟本轮七场四胜制季后赛...' } });
    try {
      const { league: nextLeague, lastUserSim } = await runPlayoffRoundInWorker(
        state.league,
        Date.now() % 100000,
        (pct, label) => {
          if (get().sessionEpoch === epoch) set({ simProgress: { pct, label } });
        }
      );
      if (get().sessionEpoch !== epoch) return;
      const champId = nextLeague.playoffs?.championId;
      const champName = champId
        ? `${nextLeague.teams[champId].city}${nextLeague.teams[champId].name}`
        : null;

      set((s) => ({
        league: nextLeague,
        tradeDraft: sanitizeTradeDraft(s.tradeDraft, nextLeague),
        simProgress: null,
        quickSimResult: lastUserSim,
        lastNotice: champName
          ? `🏆 ${nextLeague.capRules.seasonLabel} 总冠军诞生：${champName}（FMVP：${nextLeague.playoffs?.finalsMvpName}）！乐透抽签与自由市场已开启！`
          : `季后赛第 ${state.league.playoffs?.currentRound ?? 1} 轮战罢，晋级对阵已更新！`,
      }));
      get().triggerAutoSave();
    } catch (err) {
      if (get().sessionEpoch !== epoch) return;
      set({
        simProgress: null,
        lastNotice: `季后赛模拟中断：${err instanceof Error ? err.message : '请重试'}`,
      });
    }
  },

  launchPlayoffSimCast: (seriesId) => {
    const state = get();
    if (state.simProgress || state.league.phase !== 'PLAYOFFS') return;
    const s = state.league.playoffs?.series.find((x) => x.id === seriesId);
    if (!s || s.winnerId) return;
    set({ activePlayoffSimCastSeriesId: seriesId, activeSimCastGameId: null, quickSimResult: null });
  },

  quickSimPlayoffGame: (seriesId) => {
    const state = get();
    if (state.simProgress || state.league.phase !== 'PLAYOFFS') return;
    const s = state.league.playoffs?.series.find((x) => x.id === seriesId);
    if (!s || s.winnerId) return;
    const gameNo = s.higherWins + s.lowerWins + 1;
    const higherIsHome = [1, 2, 5, 7].includes(gameNo);
    const homeId = higherIsHome ? s.higherSeedId : s.lowerSeedId;
    const awayId = higherIsHome ? s.lowerSeedId : s.higherSeedId;
    const home = state.league.teams[homeId];
    const away = state.league.teams[awayId];
    const homeRoster = Object.values(state.league.players).filter((p) => p.teamId === homeId);
    const awayRoster = Object.values(state.league.players).filter((p) => p.teamId === awayId);
    const userIsHome = homeId === state.league.userTeamId;
    const userIsAway = awayId === state.league.userTeamId;
    const effectiveHome =
      userIsHome && s.userGamePlan
        ? applyPlayoffSeriesGamePlan(home, homeRoster, s.userGamePlan)
        : home;
    const effectiveAway =
      userIsAway && s.userGamePlan
        ? applyPlayoffSeriesGamePlan(away, awayRoster, s.userGamePlan)
        : away;
    const sim = simulateFullGame(
      `${s.id}-g${gameNo}`,
      effectiveHome,
      effectiveAway,
      homeRoster,
      awayRoster,
      (Date.now() + gameNo * 97) % 100000,
      undefined,
      state.league.seasonYear
    );
    get().commitPlayoffSimResult(seriesId, sim);
    set({ quickSimResult: sim });
  },

  setPlayerTrainingFocus: (playerId, focus) => {
    let changed = false;
    set((state) => {
      const p = state.league.players[playerId];
      if (!p || p.teamId !== state.league.userTeamId) return state;
      changed = true;
      const meta = TRAINING_FOCUS_CATALOG[focus];
      return {
        league: {
          ...state.league,
          players: {
            ...state.league.players,
            [playerId]: { ...p, trainingFocus: focus },
          },
        },
        lastNotice: `已为 ${p.name} 设定休赛期专项养成方向：「${meta.label}」（${meta.desc}）`,
      };
    });
    if (changed) get().triggerAutoSave();
  },

  togglePlayerGLeague: (playerId) => {
    let changed = false;
    set((state) => {
      const p = state.league.players[playerId];
      if (!p || p.teamId !== state.league.userTeamId) return state;
      if (!p.inGLeague && p.age > 24) {
        return {
          lastNotice: `❌ ${p.name} 已满 ${p.age} 岁，仅 24 岁及以下年轻新秀可下放发展联盟（G-League）带薪练级。`,
        };
      }
      const tid = state.league.userTeamId;
      const team = state.league.teams[tid];
      const nextVal = !p.inGLeague;
      if (nextVal) {
        const activeCount = Object.values(state.league.players).filter(
          (pl) => pl.teamId === tid && !pl.inGLeague && pl.id !== playerId
        ).length;
        if (activeCount < 5) {
          return {
            lastNotice: '❌ 一队激活名单不得少于 5 人，无法再下放球员至 G-League。',
          };
        }
      }
      changed = true;
      const nextPlayers = {
        ...state.league.players,
        [playerId]: { ...p, inGLeague: nextVal },
      };
      // 若被下放球员原在首发名单或占用了 NBA 轮换分钟，自动移出首发并重配健康轮换！
      let nextTeam = team;
      if (nextVal && team) {
        const nextLineup = { ...team.tactics.startingLineup };
        const nextRot = { ...team.tactics.rotationMinutes, [playerId]: 0 };
        const activePool = Object.values(nextPlayers)
          .filter((pl) => pl.teamId === tid && !pl.inGLeague && (!pl.injury || pl.injury.playable))
          .sort((a, b) => b.ovr - a.ovr);
        const usedIds = new Set(Object.values(nextLineup).filter((id) => id !== playerId));
        for (const pos of ['PG', 'SG', 'SF', 'PF', 'C'] as Position[]) {
          if (nextLineup[pos] === playerId) {
            const rep =
              activePool.find((pl) => !usedIds.has(pl.id) && canPlayerPlaySlot(pl, pos)) ??
              activePool.find((pl) => !usedIds.has(pl.id));
            if (rep) {
              nextLineup[pos] = rep.id;
              usedIds.add(rep.id);
            }
          }
        }
        nextTeam = {
          ...team,
          tactics: {
            ...team.tactics,
            startingLineup: nextLineup,
            rotationMinutes: nextRot,
          },
        };
      }
      return {
        league: {
          ...state.league,
          players: nextPlayers,
          teams: nextTeam ? { ...state.league.teams, [tid]: nextTeam } : state.league.teams,
        },
        lastNotice: nextVal
          ? `已将 ${p.name} 下放至 G-League 发展联盟（已自动移出一队激活轮换）：保证场均 28+ 分钟实战球权，大幅加速休赛期 OVR 与徽章成长！`
          : `已从 G-League 召回 ${p.name} 重返一队大名单！`,
      };
    });
    if (changed) get().triggerAutoSave();
  },

  setPlayoffSeriesGamePlan: (seriesId, patch) => {
    let changed = false;
    set((state) => {
      const po = state.league.playoffs;
      if (!po) return state;
      const target = po.series.find((x) => x.id === seriesId);
      if (!target || target.winnerId) return state;
      const prevPlan: PlayoffSeriesGamePlan = target.userGamePlan ?? {
        rotationTightness: 'normal-9',
        defensiveAdjustment: 'standard',
        paceAdjustment: 'normal',
      };
      const nextPlan: PlayoffSeriesGamePlan = { ...prevPlan, ...patch };
      changed = true;
      return {
        league: {
          ...state.league,
          playoffs: {
            ...po,
            series: po.series.map((s) =>
              s.id === seriesId ? { ...s, userGamePlan: nextPlan } : s
            ),
          },
        },
        lastNotice: `季后赛系列赛棋局已更新：轮换 ${
          nextPlan.rotationTightness === 'star-7'
            ? '7人死操核心'
            : nextPlan.rotationTightness === 'tight-8'
              ? '8人精简'
              : '9人标准'
        } · 防守 ${
          nextPlan.defensiveAdjustment === 'box-and-one'
            ? 'Box-and-1 夹击'
            : nextPlan.defensiveAdjustment === 'switch-hunt'
              ? '无限换防追打'
              : nextPlan.defensiveAdjustment === 'pack-paint'
                ? '收缩筑墙'
                : '常规'
        } · 节奏 ${
          nextPlan.paceAdjustment === 'grind-slow'
            ? '半场降速磨阵地'
            : nextPlan.paceAdjustment === 'push-tempo'
              ? '提速跑轰拖垮对手'
              : '常规'
        }`,
      };
    });
    if (changed) get().triggerAutoSave();
  },

  retirePlayerJersey: (jersey, playerName, englishName) => {
    let retired = false;
    set((state) => {
      const tid = state.league.userTeamId;
      const team = state.league.teams[tid];
      if (!team) return state;
      const existing = team.retiredJerseys ?? [];
      if (existing.some((r) => r.jersey === jersey)) {
        return { lastNotice: `#${jersey} 号球衣已在本队球馆穹顶退役悬挂，无需重复举办仪式。` };
      }
      retired = true;
      const nextRecord = {
        jersey,
        playerName,
        englishName,
        year: state.league.seasonYear,
      };
      soundEngine.playDraftChime();
      return {
        league: {
          ...state.league,
          teams: {
            ...state.league.teams,
            [tid]: {
              ...team,
              retiredJerseys: [...existing, nextRecord],
              retiredLegendNames: team.retiredLegendNames.includes(playerName)
                ? team.retiredLegendNames
                : [...team.retiredLegendNames, playerName],
            },
          },
          leagueNews: [
            {
              id: `news-jersey-retire-${tid}-${jersey}-${Date.now()}`,
              date: state.league.currentDate,
              category: 'retirement' as const,
              headline: `🏛️ 球衣退役仪式！${team.city}${team.name} 正式将 ${playerName} 的 #${jersey} 号球衣高挂穹顶！`,
              detail: `#${jersey} 号已永久封存不再分配给未来新秀，并将在主场 3D SimCast 球馆穹顶横梁永久展示！`,
            },
            ...state.league.leagueNews,
          ].slice(0, 40),
        },
        lastNotice: `🏛️ 球衣退役仪式完成！${playerName} 的 #${jersey} 号球衣已永久封存并高挂主场 3D 球馆穹顶！`,
      };
    });
    if (retired) get().triggerAutoSave();
  },

  commitPlayoffSimResult: (seriesId, sim) => {
    if (get().simProgress) return;
    const nextLeague = recordSinglePlayoffGame(get().league, seriesId, sim);
    const s = nextLeague.playoffs?.series.find((x) => x.id === seriesId);
    set((prev) => ({
      league: nextLeague,
      tradeDraft: sanitizeTradeDraft(prev.tradeDraft, nextLeague),
      activePlayoffSimCastSeriesId: null,
      lastNotice: `季后赛战报：${nextLeague.teams[sim.awayTeamId]?.name} ${sim.awayScore} - ${sim.homeScore} ${nextLeague.teams[sim.homeTeamId]?.name}（系列赛 ${s?.higherWins ?? 0}–${s?.lowerWins ?? 0}）`,
    }));
    get().triggerAutoSave();
  },

  draftRookieAndStartNextSeason: (prospectId) => {
    if (get().simProgress) return;
    const cur = get().league;
    if (cur.gmFired) {
      set({ lastNotice: '❌ 你已被球队董事会解雇，无法开启下赛季（请在存档管理重新开局或读档）。' });
      return;
    }
    if (cur.phase !== 'NBA_DRAFT') {
      set({ lastNotice: '需完成本季常规赛与季后赛进入休赛期后，方可开启下一赛季。' });
      return;
    }
    const nextLeague = draftAndStartNextSeason(cur, prospectId);
    soundEngine.playDraftChime();
    syncUrlForRoute('overview');
    set({
      league: nextLeague,
      tradeDraft: createDefaultProposal(nextLeague.userTeamId, nextLeague.teams),
      drawerStack: [],
      activeRoute: 'overview',
      lastNotice: `🎉 休赛期完成，全联盟生涯归档与天赋成长结算完毕！欢迎进入 ${nextLeague.capRules.seasonLabel} 新赛季！`,
    });
    get().triggerAutoSave();
  },

  restTeamLoadManagement: () => {
    let rested = false;
    set((state) => {
      if (state.simProgress) return state;
      const tid = state.league.userTeamId;
      const team = state.league.teams[tid];
      const elapsed = dateDiffDays(team.lastRestDate, state.league.currentDate);
      if (team.lastRestDate && elapsed < 7) {
        const wait = 7 - Math.max(0, elapsed);
        return {
          lastNotice: `❌ 理疗减负冷却中：距上次全队负荷管理仅过 ${Math.max(0, elapsed)} 天，需推进赛程 ${wait} 天后方可再次执行！`,
        };
      }
      rested = true;
      const doctorBonus = team?.staff?.headDoctor?.recoveryBonus ?? 4;
      const nextPlayers = { ...state.league.players };
      for (const [pid, p] of Object.entries(nextPlayers)) {
        if (p.teamId !== tid) continue;
        nextPlayers[pid] = {
          ...p,
          fatigue: Math.max(4, p.fatigue - (14 + doctorBonus)),
        };
      }
      return {
        league: {
          ...state.league,
          players: nextPlayers,
          teams: {
            ...state.league.teams,
            [tid]: { ...team, lastRestDate: state.league.currentDate },
          },
        },
        lastNotice: `首席队医主导理疗恢复：全队疲劳值下降 -${14 + doctorBonus}%（进入 7 天理疗冷却）！`,
      };
    });
    if (rested) get().triggerAutoSave();
  },

  acceptJobOffer: (newTeamId) => {
    const state = get();
    if (state.simProgress) return;
    if (!state.league.gmFired || !state.league.jobOffers?.includes(newTeamId)) {
      set({ lastNotice: '❌ 仅在被董事会解雇后，方可从求贤邀约名单中接受新东家聘书！' });
      return;
    }
    const targetTeam = state.league.teams[newTeamId];
    if (!targetTeam) return;
    injectTeamTheme(targetTeam.colors);
    resetSimWorker();
    syncUrlForRoute('overview');
    const updatedLeague: LeagueState = {
      ...state.league,
      userTeamId: newTeamId,
      gmFired: false,
      jobOffers: undefined,
      teams: {
        ...state.league.teams,
        [newTeamId]: { ...targetTeam, gmTrust: 65 },
      },
      freeAgents: state.league.freeAgents.map((fa) =>
        fa.englishName.startsWith('Homegrown RFA Wing')
          ? {
              ...fa,
              formerTeamId: newTeamId,
              offerSheetFromTeamId: newTeamId === 'BKN' ? 'UTA' : 'BKN',
            }
          : fa
      ),
      inbox: buildInboxForTeam(
        state.league.teams,
        state.league.players,
        newTeamId,
        state.league.capRules.seasonLabel,
        state.league.currentDate,
        state.league.gmName
      ),
      schedule:
        state.league.phase === 'REGULAR_SEASON'
          ? buildScheduleForTeam(
              newTeamId,
              state.league.seasonYear - 1,
              targetTeam.wins + targetTeam.losses,
              state.league.currentDate
            )
          : state.league.schedule,
    };
    updatedLeague.ownerGoals = generateOwnerGoals(updatedLeague);
    if (
      updatedLeague.phase === 'NBA_DRAFT' ||
      updatedLeague.phase === 'OPTIONS_AND_QO' ||
      updatedLeague.phase === 'FREE_AGENCY'
    ) {
      updatedLeague.pendingOptions = buildOffseasonOptions(updatedLeague);
    } else {
      updatedLeague.pendingOptions = [];
    }
    set((s) => ({
      ...RESET_TRANSIENT_STATE,
      sessionEpoch: s.sessionEpoch + 1,
      league: updatedLeague,
      tradeDraft: createDefaultProposal(newTeamId, updatedLeague.teams),
      activeRoute: 'overview',
      lastNotice: `东山再起！你已正式履新 ${targetTeam.city}${targetTeam.name} 总经理（新东家初始信任 65）！`,
    }));
    get().triggerAutoSave();
  },

  updateTeamPace: (pace) => {
    let changed = false;
    set((state) => {
      if (state.simProgress || !Number.isFinite(pace)) return state;
      changed = true;
      const clamped = Math.max(30, Math.min(95, Math.round(pace)));
      const tid = state.league.userTeamId;
      const team = state.league.teams[tid];
      return {
        league: {
          ...state.league,
          teams: {
            ...state.league.teams,
            [tid]: { ...team, tactics: { ...team.tactics, pace: clamped } },
          },
        },
      };
    });
    if (changed) get().triggerAutoSave();
  },

  updateRotationMinute: (playerId, minutes) => {
    let changed = false;
    set((state) => {
      if (state.simProgress || !Number.isFinite(minutes)) return state;
      const tid = state.league.userTeamId;
      const p = state.league.players[playerId];
      if (!p || p.teamId !== tid) return state;
      changed = true;
      const clamped = Math.max(0, Math.min(48, Math.round(minutes)));
      const team = state.league.teams[tid];
      return {
        league: {
          ...state.league,
          teams: {
            ...state.league.teams,
            [tid]: {
              ...team,
              tactics: {
                ...team.tactics,
                rotationMinutes: { ...team.tactics.rotationMinutes, [playerId]: clamped },
              },
            },
          },
        },
      };
    });
    if (changed) get().triggerAutoSave();
  },

  setRotationMinutesBatch: (updates) => {
    let changed = false;
    set((state) => {
      if (state.simProgress || !updates) return state;
      const entries = Object.entries(updates);
      if (entries.length === 0) return state;
      const tid = state.league.userTeamId;
      const team = state.league.teams[tid];
      if (!team) return state;
      const nextRotationMinutes = { ...team.tactics.rotationMinutes };
      for (const [playerId, minutes] of entries) {
        if (!Number.isFinite(minutes)) continue;
        const p = state.league.players[playerId];
        if (!p || p.teamId !== tid) continue;
        const clamped = Math.max(0, Math.min(48, Math.round(minutes)));
        if (nextRotationMinutes[playerId] !== clamped) {
          nextRotationMinutes[playerId] = clamped;
          changed = true;
        }
      }
      if (!changed) return state;
      return {
        league: {
          ...state.league,
          teams: {
            ...state.league.teams,
            [tid]: {
              ...team,
              tactics: {
                ...team.tactics,
                rotationMinutes: nextRotationMinutes,
              },
            },
          },
        },
      };
    });
    if (changed) get().triggerAutoSave();
  },

  scoutProspect: (prospectId) => {
    let scouted = false;
    set((state) => {
      if (state.simProgress) return state;
      const remainingPts = state.league.scoutingPoints ?? 12;
      if (remainingPts <= 0) {
        return {
          lastNotice: '❌ 本赛季球探考察点数已耗尽（每赛季 12 点），下赛季将自动补充！',
        };
      }
      const target =
        state.league.prospects.find((p) => p.id === prospectId) ??
        state.league.draftRoom?.availableProspects.find((p) => p.id === prospectId);
      if (!target || target.scoutedPct >= 100) {
        return { lastNotice: '该新秀已完成 100% 深度球探考察。' };
      }
      scouted = true;
      const boost = state.league.teams[state.league.userTeamId]?.staff?.headScout?.scoutBoost ?? 20;
      const nextPts = remainingPts - 1;
      const applyScout = (p: (typeof state.league.prospects)[number]) => {
        if (p.id !== prospectId || p.scoutedPct >= 100) return p;
        const nextPct = Math.min(100, p.scoutedPct + boost);
        // 严格向隐藏真实值 trueOvr / truePot 收敛（真正揭开水货/捡漏面纱！）
        const realOvr = p.trueOvr ?? Math.round((p.ovrRange[0] + p.ovrRange[1]) / 2);
        const realPot = p.truePot ?? Math.round((p.potRange[0] + p.potRange[1]) / 2);
        const ovrMargin = nextPct >= 100 ? 0 : nextPct >= 80 ? 1 : 2;
        const potMargin = nextPct >= 100 ? 0 : nextPct >= 80 ? 1 : 3;
        return {
          ...p,
          scoutedPct: nextPct,
          ovrRange: [Math.max(55, realOvr - ovrMargin), Math.min(99, realOvr + ovrMargin)] as [number, number],
          potRange: [Math.max(60, realPot - potMargin), Math.min(99, realPot + potMargin)] as [number, number],
        };
      };
      return {
        league: {
          ...state.league,
          scoutingPoints: nextPts,
          prospects: state.league.prospects.map(applyScout),
          // 同步刷新已开启选秀室的新秀读数，避免花点数后选秀现场读数不同步！
          draftRoom: state.league.draftRoom
            ? {
                ...state.league.draftRoom,
                availableProspects: state.league.draftRoom.availableProspects.map(applyScout),
              }
            : null,
        },
        lastNotice: `消耗 1 点球探预算（剩余 ${nextPts} 点）：${target.name} 真实球探报告已同步更新（进度 +${boost}%）！`,
      };
    });
    if (scouted) get().triggerAutoSave();
  },

  // === 双模式比赛模拟：2K SimCast 虚拟播报 + 直接模拟 ===
  launchSimCast: (gameId) => {
    const state = get();
    if (state.simProgress) return;
    if (state.league.gmFired) {
      set({ lastNotice: '❌ 你已被球队董事会解雇，请载入旧档或重启王朝。' });
      return;
    }
    if (state.league.phase !== 'REGULAR_SEASON') {
      set({ lastNotice: '当前并非常规赛阶段，无法启动常规赛播报（请前往「季后赛」页面进行季后赛对决）。' });
      return;
    }
    const nextUpcoming = state.league.schedule.find((g) => g.status === 'upcoming');
    if (!nextUpcoming) {
      set({ lastNotice: '常规赛赛程已全部模拟完毕，请点击「直通季后赛」进入附加赛与季后赛。' });
      return;
    }
    if (gameId && gameId !== nextUpcoming.id) {
      set({ lastNotice: '请按赛程时间顺序先完成下一场常规赛，禁止跳日模拟未来场次！' });
      return;
    }
    set({ activeSimCastGameId: nextUpcoming.id, quickSimResult: null });
  },

  closeSimCast: () => set({ activeSimCastGameId: null, activePlayoffSimCastSeriesId: null }),

  runQuickSim: (gameId) => {
    const state = get();
    if (state.simProgress) return;
    if (state.league.gmFired) {
      set({ lastNotice: '❌ 你已被球队董事会解雇，请载入旧档或重启王朝。', quickSimResult: null });
      return;
    }
    if (state.league.phase !== 'REGULAR_SEASON') {
      set({
        lastNotice: '当前并非常规赛阶段，无法继续模拟常规赛（请前往季后赛或休赛期推进）。',
        quickSimResult: null,
      });
      return;
    }
    const nextUpcoming = state.league.schedule.find((g) => g.status === 'upcoming');
    if (!nextUpcoming) {
      set({ lastNotice: '常规赛赛程已全部模拟完毕。', quickSimResult: null });
      return;
    }
    if (gameId && gameId !== nextUpcoming.id) {
      set({
        lastNotice: '请按赛程时间顺序先完成下一场常规赛，禁止跳日模拟未来场次！',
        quickSimResult: null,
      });
      return;
    }
    const target = nextUpcoming;
    const home = state.league.teams[target.homeTeamId];
    const away = state.league.teams[target.awayTeamId];
    if (!home || !away) return;

    const restDays = Math.max(0, dateDiffDays(state.league.currentDate, target.date) - 1);
    const recoverFatigue = (roster: Player[]) =>
      restDays > 0
        ? roster.map((p) => ({ ...p, fatigue: Math.max(4, p.fatigue - restDays * 5) }))
        : roster;
    const homeRoster = recoverFatigue(
      Object.values(state.league.players).filter((p) => p.teamId === home.id)
    );
    const awayRoster = recoverFatigue(
      Object.values(state.league.players).filter((p) => p.teamId === away.id)
    );
    const sim = simulateFullGame(
      target.id,
      home,
      away,
      homeRoster,
      awayRoster,
      (Date.now() + target.id.length * 997) % 100000,
      undefined,
      state.league.seasonYear
    );

    get().applySimulationResult(sim);
    set({ quickSimResult: sim, activeSimCastGameId: null });
  },

  closeQuickSim: () => set({ quickSimResult: null }),

  applySimulationResult: (sim) => {
    set((state) => {
      if (state.league.phase !== 'REGULAR_SEASON') {
        return { lastNotice: '当前并非常规赛阶段，不可写入常规赛赛果。' };
      }
      const home = state.league.teams[sim.homeTeamId];
      const away = state.league.teams[sim.awayTeamId];
      if (!home || !away) return state;

      const game = state.league.schedule.find((g) => g.id === sim.gameId);
      // 严防同一场比赛被重复提交结算（双倍胜负/双倍数据/双倍康复）！
      if (!game || game.status !== 'upcoming') return state;
      const homeWon = sim.homeScore > sim.awayScore;

      const nextSchedule = state.league.schedule.map((g) =>
        g.id === sim.gameId
          ? {
              ...g,
              status: 'final' as const,
              homeScore: sim.homeScore,
              awayScore: sim.awayScore,
              note: `MVP: ${sim.mvp.name} (${sim.mvp.pts}分${sim.mvp.reb}板${sim.mvp.ast}助)`,
            }
          : g
      );

      let nextTeams = { ...state.league.teams };
      // 严格原子双边封顶 82 场，杜绝出现单边记胜/记负破坏全联盟 W === L 守恒！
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

      // 赛后累计真实单场 Box Score 到赛季场均统计 + 休息日体能恢复 + 背靠背疲劳加成（与按周推进口径 100% 统一！）
      const restDays = Math.max(0, dateDiffDays(state.league.currentDate, game.date) - 1);
      const b2bExtra = game.isBackToBack ? 5 : 0;
      const newInjuryMap = new Map(sim.newInjuries.map((item) => [item.playerId, item.injury]));
      let nextPlayers = accumulateBoxScoreToSeasonStats(state.league.players, sim);
      for (const [pid, player] of Object.entries(nextPlayers)) {
        if (player.teamId !== home.id && player.teamId !== away.id) {
          if (restDays > 0 && player.fatigue > 4) {
            nextPlayers[pid] = {
              ...player,
              fatigue: Math.max(4, player.fatigue - restDays * 5),
            };
          }
          continue;
        }
        let nextInjury = player.injury;
        if (newInjuryMap.has(pid)) {
          nextInjury = newInjuryMap.get(pid) ?? null;
        } else if (nextInjury) {
          const left = nextInjury.gamesRemaining - 1;
          nextInjury = left <= 0 ? null : { ...nextInjury, gamesRemaining: left };
        }
        const preRecovered = Math.max(4, player.fatigue - restDays * 5);
        const nextFatigue =
          sim.fatigueUpdates[pid] !== undefined
            ? Math.min(98, Math.max(4, sim.fatigueUpdates[pid] + b2bExtra))
            : Math.max(4, preRecovered - 6);

        if (nextInjury !== player.injury || nextFatigue !== player.fatigue) {
          nextPlayers[pid] = { ...player, fatigue: nextFatigue, injury: nextInjury };
        }
      }

      // 同步推进其余 29 支 AI 球队场次（全联盟胜负守恒 + AI 球员真实数据 + 历史生涯榜累加 + AI 伤病自然恢复！）
      const userTeamNow = nextTeams[state.league.userTeamId];
      const targetGp = Math.min(82, userTeamNow.wins + userTeamNow.losses);
      const aiSync = simulateConservingAiMatchups(
        nextTeams,
        nextPlayers,
        state.league.userTeamId,
        targetGp,
        state.league.seasonYear * 1009 + targetGp * 53,
        state.league.seasonYear,
        state.league.allTimeCareerStats
      );
      nextTeams = aiSync.teams;
      nextPlayers = aiSync.players;
      const ledgerAfterAi = aiSync.allTimeCareerStats ?? state.league.allTimeCareerStats;

      // 单调日期推进：严禁因乱序模拟赛程导致 currentDate 倒流并重开已关闭的交易截止日！
      const newDate =
        game.date > state.league.currentDate ? game.date : state.league.currentDate;

      // 解冻签约满 30 天的新签约/续约球员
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

      // 同步推进老将导师制带教进度（单场 +5，约 20 场晋升一档，贴合真实 NBA 赛季养成节奏）
      const userMent = advanceMentorships(nextTeams[state.league.userTeamId], nextPlayers, 5);
      nextTeams[state.league.userTeamId] = userMent.team;
      nextPlayers = userMent.players;

      const nextInbox = [...state.league.inbox];
      if (userMent.breakthroughs.length > 0) {
        nextInbox.unshift({
          id: `inbox-ment-${Date.now()}`,
          date: newDate,
          category: 'mentorship',
          title: '老将导师制徽章突破！',
          body: userMent.breakthroughs.join(' '),
          read: false,
          resolved: true,
        });
      }

      // 若用户头号核心赛后疲劳超过 52%，首席队医自动向收件箱发来负荷管理预警
      const tiredStar = Object.values(nextPlayers)
        .filter((p) => p.teamId === state.league.userTeamId && p.fatigue >= 52)
        .sort((a, b) => b.ovr - a.ovr)[0];
      if (tiredStar && !nextInbox.some((m) => m.category === 'medical' && !m.resolved)) {
        nextInbox.unshift({
          id: `inbox-med-${Date.now()}`,
          date: newDate,
          category: 'medical',
          title: `医疗组负荷预警：${tiredStar.name} 疲劳达 ${tiredStar.fatigue}%`,
          body: `首席队医 ${nextTeams[state.league.userTeamId].staff.headDoctor.name} 报告：${tiredStar.name} 连续高负荷出战，软组织拉伤风险显著攀升，建议立刻安排理疗轮休。`,
          read: false,
          resolved: false,
          relatedPlayerId: tiredStar.id,
          actions: [
            { id: 'rest-star', label: '批准队医理疗（疲劳 -22%）', variant: 'gold' },
            { id: 'ignore-med', label: '暂不轮休', variant: 'secondary' },
          ],
        });
      }

      const injuryNote =
        sim.newInjuries.length > 0
          ? ` · ⚠️ 伤病：${sim.newInjuries[0].playerName}（${sim.newInjuries[0].injury.type}）`
          : '';

      const recUpdate = updateRecordsFromSim(state.league.records, sim, newDate);
      const allTimeUpdate = accumulateAllTimeCareerStats(
        {
          players: nextPlayers,
          seasonYear: state.league.seasonYear,
          allTimeCareerStats: ledgerAfterAi,
        },
        sim,
        newDate
      );
      let nextNews = [
        ...allTimeUpdate.milestoneNews,
        ...recUpdate.brokenNews,
        ...state.league.leagueNews,
      ];
      let nextAllStar = state.league.allStarRosters;
      let nextBuyout = state.league.buyoutPool;

      // 单场推进跨过全明星日期（2月15日）同步触发全明星 24 人评选
      const allStarDate = `${state.league.seasonYear}-02-15`;
      if (!nextAllStar && newDate >= allStarDate) {
        const asg = selectAllStarRosters({
          ...state.league,
          currentDate: newDate,
          teams: nextTeams,
          players: nextPlayers,
        });
        nextAllStar = asg.rosters;
        nextPlayers = asg.players;
        nextNews = [asg.news, ...nextNews];
      }

      // 单场推进跨过交易截止日同步开放买断市场（每季限生成一次 + 按年代去重）
      let nextBuyoutOpened = Boolean(state.league.buyoutMarketOpened);
      if (newDate >= state.league.tradeDeadlineDate && !nextBuyoutOpened) {
        nextBuyoutOpened = true;
        const freshBuyouts = generateDefaultBuyoutPool({
          ...state.league,
          players: nextPlayers,
          buyoutPool: nextBuyout,
        });
        nextBuyout = [...nextBuyout, ...freshBuyouts];
        if (freshBuyouts.length > 0) {
          nextNews = [
            {
              id: `news-buyout-${state.league.seasonYear}`,
              date: newDate,
              category: 'buyout' as const,
              headline: `买断市场开启！${freshBuyouts.map((b) => b.name).join('、')} 达成买断成为自由身`,
              detail: '季后赛冲刺期老将买断池已开放，可在「选秀/自由市场」以底薪签下争冠拼图！',
            },
            ...nextNews,
          ];
        }
      }

      // 单场推进同步自然恢复全联盟 AI 交易耐心（+2/场）
      for (const tid of Object.keys(nextTeams)) {
        if (tid !== state.league.userTeamId && (nextTeams[tid].tradePatience ?? 100) < 100) {
          nextTeams[tid] = {
            ...nextTeams[tid],
            tradePatience: Math.min(100, (nextTeams[tid].tradePatience ?? 100) + 2),
          };
        }
      }

      let nextPicksAfterGame = state.league.picks;
      // 逐场手打同样保持活联盟生态：交易截止日前每打 10 场自动撮合 1 笔 AI 队间合规交易！
      if (targetGp > 0 && targetGp % 10 === 0 && newDate <= state.league.tradeDeadlineDate) {
        const aiTradeRes = simulateAiLeagueTrades(
          {
            ...state.league,
            currentDate: newDate,
            teams: nextTeams,
            players: nextPlayers,
            picks: nextPicksAfterGame,
          },
          state.mode,
          1
        );
        if (aiTradeRes.news.length > 0) {
          nextTeams = aiTradeRes.league.teams;
          nextPlayers = aiTradeRes.league.players;
          nextPicksAfterGame = aiTradeRes.league.picks;
          nextNews = [...aiTradeRes.news, ...nextNews];
        }
      }

      const nextLeague: LeagueState = {
        ...state.league,
        currentDate: newDate,
        schedule: nextSchedule,
        teams: nextTeams,
        players: nextPlayers,
        picks: nextPicksAfterGame,
        records: recUpdate.records,
        allTimeCareerStats: allTimeUpdate.nextLedger,
        allStarRosters: nextAllStar,
        buyoutPool: nextBuyout,
        buyoutMarketOpened: nextBuyoutOpened,
        leagueNews: nextNews.slice(0, 40),
        inbox: nextInbox.slice(0, 14),
      };

      return {
        league: nextLeague,
        tradeDraft: sanitizeTradeDraft(state.tradeDraft, nextLeague),
        lastNotice: `赛果已入档：${away.name} ${sim.awayScore} - ${sim.homeScore} ${home.name}（MVP：${sim.mvp.name}）${injuryNote}`,
      };
    });
    get().triggerAutoSave();
  },
}));

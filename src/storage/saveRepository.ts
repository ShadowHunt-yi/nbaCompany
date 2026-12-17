import { openDB, type IDBPDatabase } from 'idb';
import type { GameMode, LeagueState, Player, Team } from '@/domain';

export const AUTOSAVE_SLOT_ID = 'autosave';
export const MIN_SUPPORTED_SAVE_VERSION = 1 as const;
export const SUPPORTED_SAVE_VERSION = 1 as const;

/** 长周期王朝存档历史数组上限，防止 30+ 赛季后 IndexedDB / 导出 JSON 无限膨胀 */
export const MAX_TRADE_HISTORY_ENTRIES = 500;
export const MAX_LEAGUE_NEWS_ENTRIES = 400;
export const MAX_INBOX_ENTRIES = 200;

const MAX_SALARY_USD = 250_000_000;

export interface DebouncedAutoSaveOptions {
  name?: string;
  isAutoSave?: boolean;
  onSaved?: (meta: SaveSlotMeta | null) => void;
  onError?: (err: unknown) => void;
  /** 仅供测试注入自定义持久化 writer，默认写入 IndexedDB saveToSlot */
  writer?: (
    slotId: string,
    name: string,
    payload: SavePayload,
    isAutoSave: boolean
  ) => Promise<SaveSlotMeta | null>;
}

interface AutoSaveSlotController {
  timer: ReturnType<typeof setTimeout> | null;
  inFlight: Promise<void> | null;
  pending: boolean;
  generation: number;
  latestName: string;
  latestIsAutoSave: boolean;
  latestGetPayload: (() => SavePayload | null) | null;
  latestOnSaved?: (meta: SaveSlotMeta | null) => void;
  latestOnError?: (err: unknown) => void;
  latestWriter: (
    slotId: string,
    name: string,
    payload: SavePayload,
    isAutoSave: boolean
  ) => Promise<SaveSlotMeta | null>;
}

const autoSaveControllers = new Map<string, AutoSaveSlotController>();

function kickAutoSave(slotId: string, ctrl: AutoSaveSlotController): void {
  ctrl.pending = true;
  if (ctrl.inFlight) return;
  const runLoop = async (): Promise<void> => {
    try {
      while (ctrl.pending) {
        ctrl.pending = false;
        const runGen = ctrl.generation;
        const getPayload = ctrl.latestGetPayload;
        const name = ctrl.latestName;
        const isAutoSave = ctrl.latestIsAutoSave;
        const onSaved = ctrl.latestOnSaved;
        const onError = ctrl.latestOnError;
        const writer = ctrl.latestWriter;
        if (!getPayload) continue;
        const payload = getPayload();
        if (!payload) continue;
        try {
          const meta = await writer(slotId, name, payload, isAutoSave);
          if (ctrl.generation === runGen) {
            onSaved?.(meta);
          }
        } catch (err) {
          if (ctrl.generation === runGen) {
            onError?.(err);
          }
        }
      }
    } finally {
      ctrl.inFlight = null;
      if (ctrl.pending && ctrl.timer === null) {
        kickAutoSave(slotId, ctrl);
      }
    }
  };
  ctrl.inFlight = runLoop();
}

/**
 * 防抖 + 单飞串行自动存档调度器：
 * 1) delayMs 内连续触发仅保留最后一次，跳过中间脏快照序列化；
 * 2) 同一 slotId 永远只允许 1 笔在途 IndexedDB 写入，写完后若期间有更新则再落盘最新快照，杜绝乱序覆盖；
 * 3) 支持通过 cancelScheduledAutoSave 在读档/新开档时立刻取消旧代际挂起写入。
 */
export function scheduleDebouncedAutoSave(
  slotId: string,
  getPayload: () => SavePayload | null,
  delayMs = 700,
  options?: DebouncedAutoSaveOptions
): void {
  let ctrl = autoSaveControllers.get(slotId);
  if (!ctrl) {
    ctrl = {
      timer: null,
      inFlight: null,
      pending: false,
      generation: 0,
      latestName: '自动存档（最新进度）',
      latestIsAutoSave: true,
      latestGetPayload: null,
      latestWriter: saveToSlot,
    };
    autoSaveControllers.set(slotId, ctrl);
  }
  ctrl.generation += 1;
  ctrl.latestGetPayload = getPayload;
  ctrl.latestName = options?.name ?? '自动存档（最新进度）';
  ctrl.latestIsAutoSave = options?.isAutoSave ?? true;
  ctrl.latestOnSaved = options?.onSaved;
  ctrl.latestOnError = options?.onError;
  ctrl.latestWriter = options?.writer ?? saveToSlot;
  // 重新防抖时清空旧 pending 标志，避免在途写完后提前于新防抖窗口重复落盘
  ctrl.pending = false;
  if (ctrl.timer !== null) {
    clearTimeout(ctrl.timer);
    ctrl.timer = null;
  }
  const wait = Math.max(0, delayMs);
  ctrl.timer = setTimeout(() => {
    ctrl!.timer = null;
    kickAutoSave(slotId, ctrl!);
  }, wait);
}

/** 取消某槽位尚未落盘的防抖自动存档（如切换读档 / 新建王朝时防止旧会话串写） */
export function cancelScheduledAutoSave(slotId: string): void {
  const ctrl = autoSaveControllers.get(slotId);
  if (!ctrl) return;
  ctrl.generation += 1;
  if (ctrl.timer !== null) {
    clearTimeout(ctrl.timer);
    ctrl.timer = null;
  }
  ctrl.pending = false;
  ctrl.latestGetPayload = null;
  ctrl.latestOnSaved = undefined;
  ctrl.latestOnError = undefined;
}

/** 立即冲刷某槽位的防抖自动存档并等待在途串行队列落盘完成 */
export async function flushScheduledAutoSave(slotId: string): Promise<void> {
  const ctrl = autoSaveControllers.get(slotId);
  if (!ctrl) return;
  if (ctrl.timer !== null) {
    clearTimeout(ctrl.timer);
    ctrl.timer = null;
    kickAutoSave(slotId, ctrl);
  }
  while (ctrl.inFlight) {
    await ctrl.inFlight;
  }
}

export interface SaveSlotMeta {
  slotId: string;
  name: string;
  teamId: string;
  teamLabel: string;
  seasonLabel: string;
  currentDate: string;
  record: string;
  mode: GameMode;
  isAutoSave: boolean;
  updatedAt: string;
}

export interface SavePayload {
  version: 1;
  mode: GameMode;
  league: LeagueState;
  tradeHistory: Array<{ id: string; date: string; mode: GameMode; summary: string }>;
}

const DB_NAME = 'nba_dynasty_2027_db';
const DB_VERSION = 1;

let dbPromise: Promise<IDBPDatabase> | null = null;

function isIndexedDbAvailable(): boolean {
  return typeof indexedDB !== 'undefined';
}

function getDb(): Promise<IDBPDatabase> {
  if (!dbPromise) {
    dbPromise = openDB(DB_NAME, DB_VERSION, {
      upgrade(db) {
        if (!db.objectStoreNames.contains('save_slots')) {
          db.createObjectStore('save_slots', { keyPath: 'slotId' });
        }
        if (!db.objectStoreNames.contains('save_blobs')) {
          db.createObjectStore('save_blobs', { keyPath: 'slotId' });
        }
      },
    }).catch((err) => {
      // 若首次打开失败（临时锁/隐私模式），立即清除缓存 Promise，避免永久卡在 Rejected 状态！
      dbPromise = null;
      throw err;
    });
  }
  return dbPromise;
}

export async function saveToSlot(
  slotId: string,
  name: string,
  payload: SavePayload,
  isAutoSave = false
): Promise<SaveSlotMeta | null> {
  if (!isIndexedDbAvailable()) return null;
  const boundedPayload = normalizeSavePayloadBounds(payload);
  const team = boundedPayload.league.teams[boundedPayload.league.userTeamId];
  const meta: SaveSlotMeta = {
    slotId,
    name,
    teamId: boundedPayload.league.userTeamId,
    teamLabel: team ? `${team.city}${team.name}` : boundedPayload.league.userTeamId,
    seasonLabel: boundedPayload.league.capRules.seasonLabel,
    currentDate: boundedPayload.league.currentDate,
    record: team ? `${team.wins}-${team.losses}` : '0-0',
    mode: boundedPayload.mode,
    isAutoSave,
    updatedAt: new Date().toISOString(),
  };

  const db = await getDb();
  const tx = db.transaction(['save_slots', 'save_blobs'], 'readwrite');
  await tx.objectStore('save_slots').put(meta);
  await tx.objectStore('save_blobs').put({ slotId, payload: boundedPayload });
  await tx.done;
  return meta;
}

export async function loadFromSlot(slotId: string): Promise<SavePayload | null> {
  if (!isIndexedDbAvailable()) return null;
  const db = await getDb();
  const record = await db.get('save_blobs', slotId);
  if (!record?.payload) return null;
  return migrateSavePayload(record.payload);
}

export async function listSaveSlots(): Promise<SaveSlotMeta[]> {
  if (!isIndexedDbAvailable()) return [];
  const db = await getDb();
  const slots: SaveSlotMeta[] = await db.getAll('save_slots');
  return slots.sort((a, b) => {
    if (a.isAutoSave !== b.isAutoSave) return a.isAutoSave ? -1 : 1;
    return b.updatedAt.localeCompare(a.updatedAt);
  });
}

export async function deleteSaveSlot(slotId: string): Promise<void> {
  if (!isIndexedDbAvailable()) return;
  const db = await getDb();
  const tx = db.transaction(['save_slots', 'save_blobs'], 'readwrite');
  await tx.objectStore('save_slots').delete(slotId);
  await tx.objectStore('save_blobs').delete(slotId);
  await tx.done;
}

export function serializeSavePayload(payload: SavePayload): string {
  return JSON.stringify(normalizeSavePayloadBounds(payload));
}

const VALID_LEAGUE_PHASES = new Set<LeagueState['phase']>([
  'PRESEASON',
  'REGULAR_SEASON',
  'PLAY_IN',
  'PLAYOFFS',
  'SEASON_REVIEW',
  'DRAFT_LOTTERY',
  'NBA_DRAFT',
  'OPTIONS_AND_QO',
  'FREE_AGENCY',
  'MORATORIUM',
]);

/**
 * 面向未来 Schema 演进的渐进迁移注册表（vN -> vN+1）。
 * 当前最新为 v1，新增 v2 时只需把 SUPPORTED_SAVE_VERSION 升至 2 并在此登记 `1: (obj) => ...`。
 */
type SaveVersionMigrator = (obj: Record<string, unknown>) => Record<string, unknown>;
const SAVE_VERSION_MIGRATORS: Record<number, SaveVersionMigrator> = {};

function clampInt(val: unknown, min: number, max: number, fallback: number): number {
  if (typeof val !== 'number' || !Number.isFinite(val)) return fallback;
  return Math.max(min, Math.min(max, Math.round(val)));
}

function clampFinite(val: unknown, min: number, max: number, fallback: number): number {
  if (typeof val !== 'number' || !Number.isFinite(val)) return fallback;
  return Math.max(min, Math.min(max, val));
}

function normalizePlayerBounds(pl: Player): Player {
  const age = clampInt(pl.age, 18, 46, 25);
  const ovr = clampInt(pl.ovr, 40, 99, 75);
  const pot = clampInt(pl.pot, ovr, 99, ovr);
  const durability = clampInt(pl.durability, 30, 99, 82);
  const morale = clampInt(pl.morale, 0, 100, 78);
  const fatigue = clampInt(pl.fatigue, 0, 100, 8);
  const jersey = clampInt(pl.jersey, 0, 99, 0);

  const r = pl.ratings;
  const ratings: Player['ratings'] = {
    finishing: clampInt(r?.finishing, 25, 99, 65),
    shooting: clampInt(r?.shooting, 25, 99, 65),
    playmaking: clampInt(r?.playmaking, 25, 99, 65),
    defense: clampInt(r?.defense, 25, 99, 65),
    rebounding: clampInt(r?.rebounding, 25, 99, 65),
    athleticism: clampInt(r?.athleticism, 25, 99, 65),
  };

  const c = pl.contract;
  const currentSalary = clampInt(c?.currentSalary, 0, MAX_SALARY_USD, 0);
  const yearsRemaining = clampInt(c?.yearsRemaining, 0, 7, 1);
  const annualSalaries = Array.isArray(c?.annualSalaries)
    ? c.annualSalaries.map((s) => clampInt(s, 0, MAX_SALARY_USD, currentSalary))
    : [currentSalary];
  const contract: Player['contract'] = {
    ...c,
    currentSalary,
    yearsRemaining,
    annualSalaries: annualSalaries.length > 0 ? annualSalaries : [currentSalary],
    ...(c?.tradeKickerPct !== undefined
      ? { tradeKickerPct: clampFinite(c.tradeKickerPct, 0, 15, 0) }
      : {}),
  };

  const tendencies = pl.tendencies
    ? {
        drivePct: clampInt(pl.tendencies.drivePct, 0, 100, 50),
        threePtPct: clampInt(pl.tendencies.threePtPct, 0, 100, 50),
        passPct: clampInt(pl.tendencies.passPct, 0, 100, 50),
        drawFoulPct: clampInt(pl.tendencies.drawFoulPct, 0, 100, 50),
      }
    : pl.tendencies;

  return {
    ...pl,
    age,
    ovr,
    pot,
    durability,
    morale,
    fatigue,
    jersey,
    ratings,
    tendencies,
    traits: Array.isArray(pl.traits) ? pl.traits : [],
    contract,
  };
}

function normalizeTeamBounds(team: Team): Team {
  const rawRot = team.tactics?.rotationMinutes;
  const rotationMinutes: Record<string, number> = {};
  if (rawRot && typeof rawRot === 'object' && !Array.isArray(rawRot)) {
    for (const [pid, mins] of Object.entries(rawRot)) {
      rotationMinutes[pid] = clampInt(mins, 0, 48, 0);
    }
  }

  return {
    ...team,
    wins: clampInt(team.wins, 0, 82, 0),
    losses: clampInt(team.losses, 0, 82, 0),
    chemistry: clampInt(team.chemistry, 0, 100, 75),
    gmTrust: clampInt(team.gmTrust, 0, 100, 75),
    cashAvailable: clampInt(team.cashAvailable, 0, 100_000_000, 0),
    capHoldsTotal: clampInt(team.capHoldsTotal, 0, 500_000_000, 0),
    deadCapTotal: clampInt(team.deadCapTotal, 0, 500_000_000, 0),
    deadCapSchedule: Array.isArray(team.deadCapSchedule) ? team.deadCapSchedule : [],
    mentorships: Array.isArray(team.mentorships) ? team.mentorships : [],
    retiredLegendNames: Array.isArray(team.retiredLegendNames) ? team.retiredLegendNames : [],
    championshipYears: Array.isArray(team.championshipYears) ? team.championshipYears : [],
    exceptions: {
      ...team.exceptions,
      fullMleRemaining: clampInt(team.exceptions?.fullMleRemaining, 0, 100_000_000, 0),
      taxpayerMleRemaining: clampInt(team.exceptions?.taxpayerMleRemaining, 0, 100_000_000, 0),
      roomMleRemaining: clampInt(team.exceptions?.roomMleRemaining, 0, 100_000_000, 0),
      tpes: Array.isArray(team.exceptions?.tpes) ? team.exceptions.tpes : [],
    },
    tactics: {
      ...team.tactics,
      pace: clampInt(team.tactics?.pace, 0, 100, 65),
      rotationMinutes,
    },
  };
}

/**
 * 对存档执行数值越界收敛、缺失可选数组/字段回填，以及长王朝历史数组裁剪：
 * - `tradeHistory <= 500`、`leagueNews <= 400`、`inbox <= 200`（均保留最新记录，避免 30 季长档撑爆 IndexedDB）
 * - 纯函数返回新对象，不修改入参引用。
 */
function normalizeSavePayloadBounds(payload: SavePayload): SavePayload {
  const lg = payload.league;
  const normalizedPlayers: Record<string, Player> = {};
  for (const [pid, pl] of Object.entries(lg.players)) {
    normalizedPlayers[pid] = normalizePlayerBounds(pl);
  }

  const normalizedTeams: Record<string, Team> = {};
  for (const [tid, t] of Object.entries(lg.teams)) {
    normalizedTeams[tid] = normalizeTeamBounds(t);
  }

  const rawNews = Array.isArray(lg.leagueNews) ? lg.leagueNews : [];
  const rawInbox = Array.isArray(lg.inbox) ? lg.inbox : [];
  const rawTradeHistory = Array.isArray(payload.tradeHistory) ? payload.tradeHistory : [];

  const normalizedLeague: LeagueState = {
    ...lg,
    teams: normalizedTeams,
    players: normalizedPlayers,
    playInResults: Array.isArray(lg.playInResults) ? lg.playInResults : [],
    playoffs: lg.playoffs ?? null,
    lotteryResults: Array.isArray(lg.lotteryResults) ? lg.lotteryResults : [],
    freeAgents: Array.isArray(lg.freeAgents) ? lg.freeAgents : [],
    latestAwards: lg.latestAwards ?? null,
    inbox:
      rawInbox.length > MAX_INBOX_ENTRIES ? rawInbox.slice(0, MAX_INBOX_ENTRIES) : rawInbox,
    leagueNews:
      rawNews.length > MAX_LEAGUE_NEWS_ENTRIES
        ? rawNews.slice(0, MAX_LEAGUE_NEWS_ENTRIES)
        : rawNews,
    hallOfFame: Array.isArray(lg.hallOfFame) ? lg.hallOfFame : [],
    allStarRosters: lg.allStarRosters ?? null,
    allNbaTeams: lg.allNbaTeams ?? null,
    draftRoom: lg.draftRoom ?? null,
    pendingOptions: Array.isArray(lg.pendingOptions) ? lg.pendingOptions : [],
    buyoutPool: Array.isArray(lg.buyoutPool) ? lg.buyoutPool : [],
    ownerGoals: Array.isArray(lg.ownerGoals) ? lg.ownerGoals : [],
    lastWeekRecap: lg.lastWeekRecap ?? null,
    dynastyHistory: Array.isArray(lg.dynastyHistory) ? lg.dynastyHistory : [],
    scoutingPoints: clampInt(lg.scoutingPoints, 0, 99, 12),
    lotteryCompleted: Boolean(lg.lotteryCompleted),
    gmFired: Boolean(lg.gmFired),
  };

  return {
    ...payload,
    version: SUPPORTED_SAVE_VERSION,
    league: normalizedLeague,
    tradeHistory:
      rawTradeHistory.length > MAX_TRADE_HISTORY_ENTRIES
        ? rawTradeHistory.slice(0, MAX_TRADE_HISTORY_ENTRIES)
        : rawTradeHistory,
  };
}

/**
 * 存档 Schema 迁移与防御性规范化入口：
 * 1) 校验版本号（拒绝未知高版本与非法版本）；
 * 2) 若未来存在低版本存档，按 SAVE_VERSION_MIGRATORS 逐步迁移至 SUPPORTED_SAVE_VERSION；
 * 3) 校验核心联盟/球队/球员/工资帽结构完整性；
 * 4) 回填缺失可选字段、收敛损坏的数值越界，并裁剪超长历史数组（tradeHistory <= 500, leagueNews <= 400）。
 */
export function migrateSavePayload(raw: unknown): SavePayload {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    throw new Error('无效的王朝存档文件格式');
  }
  let working: Record<string, unknown> = { ...(raw as Record<string, unknown>) };
  const rawVersion = working.version;

  if (
    typeof rawVersion === 'number' &&
    Number.isFinite(rawVersion) &&
    rawVersion > SUPPORTED_SAVE_VERSION
  ) {
    throw new Error(
      `存档版本不受支持（v${rawVersion}，当前仅支持 v${SUPPORTED_SAVE_VERSION}，请升级应用后重试）`
    );
  }
  if (
    typeof rawVersion !== 'number' ||
    !Number.isInteger(rawVersion) ||
    rawVersion < MIN_SUPPORTED_SAVE_VERSION
  ) {
    throw new Error(
      `存档版本号无效或缺失（version: ${String(rawVersion)}，仅支持 v${SUPPORTED_SAVE_VERSION}）`
    );
  }

  let currentVersion = rawVersion;
  while (currentVersion < SUPPORTED_SAVE_VERSION) {
    const migrator = SAVE_VERSION_MIGRATORS[currentVersion];
    if (!migrator) {
      throw new Error(
        `存档版本 v${currentVersion} 缺少向 v${SUPPORTED_SAVE_VERSION} 迁移的处理器`
      );
    }
    working = migrator(working);
    currentVersion += 1;
    working.version = currentVersion;
  }

  const obj = working as Partial<SavePayload>;
  if (obj.mode !== 'simple' && obj.mode !== 'pro') {
    throw new Error('存档缺少有效的交易规则模式（simple / pro）');
  }
  const lg = obj.league as Partial<LeagueState> | undefined;
  if (
    !lg ||
    typeof lg !== 'object' ||
    !lg.teams ||
    Array.isArray(lg.teams) ||
    !lg.players ||
    Array.isArray(lg.players)
  ) {
    throw new Error('存档缺少有效的核心联盟对象（teams / players）');
  }
  const teamValues = Object.values(lg.teams);
  if (teamValues.length < 2) {
    throw new Error('存档球队数量异常（至少需要 2 支球队）');
  }
  for (const t of teamValues) {
    if (!t || typeof t !== 'object' || !t.id || !t.tactics || !t.colors || !t.exceptions) {
      throw new Error(`存档球队结构损坏（${String(t?.id ?? 'unknown')}）`);
    }
  }
  if (!lg.userTeamId || !lg.teams[lg.userTeamId]) {
    throw new Error(`存档执教球队 ID（${String(lg.userTeamId)}）在联盟名单中不存在`);
  }
  const playerValues = Object.values(lg.players);
  if (playerValues.length === 0) {
    throw new Error('存档球员池为空，无法加载');
  }
  for (const pl of playerValues) {
    if (
      !pl ||
      typeof pl !== 'object' ||
      !pl.id ||
      !pl.ratings ||
      !pl.contract ||
      typeof pl.contract.currentSalary !== 'number' ||
      !Number.isFinite(pl.contract.currentSalary)
    ) {
      throw new Error(`存档球员属性或合同结构损坏（${String(pl?.id ?? 'unknown')}）`);
    }
  }
  const cr = lg.capRules;
  if (
    !cr ||
    typeof cr.salaryCap !== 'number' ||
    !Number.isFinite(cr.salaryCap) ||
    cr.salaryCap <= 0 ||
    typeof cr.luxuryTax !== 'number' ||
    !Number.isFinite(cr.luxuryTax) ||
    typeof cr.firstApron !== 'number' ||
    !Number.isFinite(cr.firstApron) ||
    typeof cr.secondApron !== 'number' ||
    !Number.isFinite(cr.secondApron) ||
    typeof cr.fullMle !== 'number' ||
    !Number.isFinite(cr.fullMle) ||
    typeof cr.seasonLabel !== 'string'
  ) {
    throw new Error('存档缺少合法的工资帽规则（capRules）');
  }
  if (
    !lg.phase ||
    typeof lg.phase !== 'string' ||
    !VALID_LEAGUE_PHASES.has(lg.phase as LeagueState['phase'])
  ) {
    throw new Error(`存档赛季阶段标识无效（phase: ${String(lg.phase)}）`);
  }
  if (!Array.isArray(lg.schedule) || !Array.isArray(lg.picks) || !Array.isArray(lg.prospects)) {
    throw new Error('存档赛程、选秀权或新秀池结构损坏');
  }
  if (
    typeof lg.currentDate !== 'string' ||
    typeof lg.seasonYear !== 'number' ||
    !Number.isFinite(lg.seasonYear)
  ) {
    throw new Error('存档日期或赛季年份字段无效');
  }
  if (lg.inbox !== undefined && !Array.isArray(lg.inbox)) {
    throw new Error('存档收件箱（inbox）结构异常');
  }
  if (lg.leagueNews !== undefined && !Array.isArray(lg.leagueNews)) {
    throw new Error('存档联盟新闻（leagueNews）结构异常');
  }
  if (lg.records !== undefined && (typeof lg.records !== 'object' || lg.records === null)) {
    throw new Error('存档纪录簿（records）结构异常');
  }
  if (obj.tradeHistory !== undefined && !Array.isArray(obj.tradeHistory)) {
    throw new Error('存档交易记录（tradeHistory）结构异常');
  }

  return normalizeSavePayloadBounds({
    ...(obj as SavePayload),
    version: SUPPORTED_SAVE_VERSION,
    tradeHistory: Array.isArray(obj.tradeHistory) ? obj.tradeHistory : [],
  });
}

export function validateSavePayload(parsed: unknown): SavePayload {
  return migrateSavePayload(parsed);
}

export function parseSavePayload(raw: string): SavePayload {
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    throw new Error('JSON 语法损坏，无法解析存档文件');
  }
  return migrateSavePayload(parsed);
}

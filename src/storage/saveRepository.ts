import { openDB, type IDBPDatabase } from 'idb';
import type { GameMode, LeagueState } from '@/domain';

export const AUTOSAVE_SLOT_ID = 'autosave';
export const SUPPORTED_SAVE_VERSION = 1 as const;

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
  const team = payload.league.teams[payload.league.userTeamId];
  const meta: SaveSlotMeta = {
    slotId,
    name,
    teamId: payload.league.userTeamId,
    teamLabel: team ? `${team.city}${team.name}` : payload.league.userTeamId,
    seasonLabel: payload.league.capRules.seasonLabel,
    currentDate: payload.league.currentDate,
    record: team ? `${team.wins}-${team.losses}` : '0-0',
    mode: payload.mode,
    isAutoSave,
    updatedAt: new Date().toISOString(),
  };

  const db = await getDb();
  const tx = db.transaction(['save_slots', 'save_blobs'], 'readwrite');
  await tx.objectStore('save_slots').put(meta);
  await tx.objectStore('save_blobs').put({ slotId, payload });
  await tx.done;
  return meta;
}

export async function loadFromSlot(slotId: string): Promise<SavePayload | null> {
  if (!isIndexedDbAvailable()) return null;
  const db = await getDb();
  const record = await db.get('save_blobs', slotId);
  return record?.payload ?? null;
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
  return JSON.stringify(payload);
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

export function validateSavePayload(parsed: unknown): SavePayload {
  const obj = parsed as Partial<SavePayload> | null;
  if (!obj || typeof obj !== 'object') {
    throw new Error('无效的王朝存档文件格式');
  }
  if (obj.version !== SUPPORTED_SAVE_VERSION) {
    if (
      typeof obj.version === 'number' &&
      Number.isFinite(obj.version) &&
      obj.version > SUPPORTED_SAVE_VERSION
    ) {
      throw new Error(
        `存档版本不受支持（v${obj.version}，当前仅支持 v${SUPPORTED_SAVE_VERSION}，请升级应用后重试）`
      );
    }
    throw new Error(
      `存档版本号无效或缺失（version: ${String(obj.version)}，仅支持 v${SUPPORTED_SAVE_VERSION}）`
    );
  }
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
  if (!lg.phase || typeof lg.phase !== 'string' || !VALID_LEAGUE_PHASES.has(lg.phase as LeagueState['phase'])) {
    throw new Error(`存档赛季阶段标识无效（phase: ${String(lg.phase)}）`);
  }
  if (!Array.isArray(lg.schedule) || !Array.isArray(lg.picks) || !Array.isArray(lg.prospects)) {
    throw new Error('存档赛程、选秀权或新秀池结构损坏');
  }
  if (typeof lg.currentDate !== 'string' || typeof lg.seasonYear !== 'number' || !Number.isFinite(lg.seasonYear)) {
    throw new Error('存档日期或赛季年份字段无效');
  }
  if (lg.inbox !== undefined && !Array.isArray(lg.inbox)) {
    throw new Error('存档收件箱（inbox）结构异常');
  }
  if (lg.records !== undefined && (typeof lg.records !== 'object' || lg.records === null)) {
    throw new Error('存档纪录簿（records）结构异常');
  }
  if (obj.tradeHistory !== undefined && !Array.isArray(obj.tradeHistory)) {
    throw new Error('存档交易记录（tradeHistory）结构异常');
  }
  return {
    ...(obj as SavePayload),
    version: SUPPORTED_SAVE_VERSION,
    tradeHistory: Array.isArray(obj.tradeHistory) ? obj.tradeHistory : [],
  };
}

export function parseSavePayload(raw: string): SavePayload {
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    throw new Error('JSON 语法损坏，无法解析存档文件');
  }
  return validateSavePayload(parsed);
}

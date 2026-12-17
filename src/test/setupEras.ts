import { beforeAll, expect } from 'vitest';
import {
  ensureEraSnapshotLoaded,
  ensureHistoricalDraftClassesLoaded,
  PRESET_ERA_YEARS,
  setEraSnapshotCache,
  setHistoricalDraftClassesCache,
  type EraSnapshotPayload,
  type HistoricalDraftTuple,
} from '@/data/eraSnapshotLoader';

interface WorkerEraPreloadCache {
  eras: Map<number, EraSnapshotPayload>;
  draftClasses: Record<string, HistoricalDraftTuple[]>;
}

const WORKER_ERA_CACHE_KEY = '__nbaGmWorkerEraPreloadCache__';

let erasInitialized = false;
let erasInitPromise: Promise<void> | null = null;

function getWorkerCache(): WorkerEraPreloadCache | undefined {
  return (globalThis as Record<string, unknown>)[WORKER_ERA_CACHE_KEY] as
    | WorkerEraPreloadCache
    | undefined;
}

function setWorkerCache(cache: WorkerEraPreloadCache): void {
  (globalThis as Record<string, unknown>)[WORKER_ERA_CACHE_KEY] = cache;
}

/**
 * 进程级幂等预热历史年代分包与 45 届历史选秀池：
 * - 同一 Vitest Worker 进程内仅动态加载与反序列化磁盘 JSON 一次，缓存在 globalThis 中；
 * - 即使 Vitest 开启模块隔离，同进程后续测试文件仅需 O(1) 同步回填内存缓存，避免重复解析 417KB 年代分包。
 */
async function preloadErasOnce(): Promise<void> {
  if (erasInitialized) return;

  const existing = getWorkerCache();
  if (existing) {
    for (const [year, payload] of existing.eras) {
      setEraSnapshotCache(year, payload);
    }
    setHistoricalDraftClassesCache(existing.draftClasses);
    erasInitialized = true;
    return;
  }

  if (!erasInitPromise) {
    erasInitPromise = (async () => {
      const [draftClasses, ...eraPayloads] = await Promise.all([
        ensureHistoricalDraftClassesLoaded(),
        ...PRESET_ERA_YEARS.map((y) => ensureEraSnapshotLoaded(y)),
      ]);
      const eras = new Map<number, EraSnapshotPayload>();
      PRESET_ERA_YEARS.forEach((year, idx) => {
        const payload = eraPayloads[idx];
        if (payload) eras.set(year, payload);
      });
      setWorkerCache({ eras, draftClasses });
      erasInitialized = true;
    })().finally(() => {
      erasInitPromise = null;
    });
  }

  await erasInitPromise;
}

beforeAll(async (suite) => {
  // 纯 3D / SimCast 测试不读取历史年代快照，跳过 417KB 年代分包预热
  const filepath = suite?.file?.filepath ?? expect.getState().testPath ?? '';
  if (/[\\/]features[\\/]simcast[\\/]/.test(filepath)) {
    return;
  }
  await preloadErasOnce();
});

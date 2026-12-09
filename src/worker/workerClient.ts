import type { LeagueState } from '@/domain';
import {
  simRegularSeasonToPlayoffs,
  simulatePlayoffRound,
} from '@/engine/seasonLifecycle';
import type { FullGameSimulation } from '@/engine/simEngine';
import type { WorkerRequest, WorkerResponse } from './simulation.worker';

let workerInstance: Worker | null = null;
const pendingCancelCallbacks = new Map<string, () => void>();
const pendingFallbackCallbacks = new Map<string, () => void>();

/**
 * 强行终止当前后台模拟 Worker 并立即取消挂起请求（用于读档、重置会话等场景，绝不在主线程同步重跑已废弃存档的模拟！）。
 */
export function resetSimWorker() {
  if (workerInstance) {
    try {
      workerInstance.terminate();
    } catch {
      // ignore
    }
    workerInstance = null;
  }
  const cancels = Array.from(pendingCancelCallbacks.values());
  pendingCancelCallbacks.clear();
  pendingFallbackCallbacks.clear();
  for (const cb of cancels) {
    cb();
  }
}

/**
 * Worker 异常或超时时终止实例，并让挂起请求平滑降级至主线程同步执行，绝不卡死 simProgress。
 */
function failAndFallbackWorker() {
  if (workerInstance) {
    try {
      workerInstance.terminate();
    } catch {
      // ignore
    }
    workerInstance = null;
  }
  const fallbacks = Array.from(pendingFallbackCallbacks.values());
  pendingCancelCallbacks.clear();
  pendingFallbackCallbacks.clear();
  for (const cb of fallbacks) {
    cb();
  }
}

function getWorker(): Worker | null {
  if (typeof Worker === 'undefined') return null;
  if (!workerInstance) {
    try {
      workerInstance = new Worker(new URL('./simulation.worker.ts', import.meta.url), {
        type: 'module',
      });
    } catch {
      return null;
    }
  }
  return workerInstance;
}

export async function runSimToPlayoffsInWorker(
  league: LeagueState,
  onProgress?: (pct: number, label: string) => void
): Promise<LeagueState> {
  const worker = getWorker();
  if (!worker) {
    return simRegularSeasonToPlayoffs(league);
  }
  const id = `req-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
  return new Promise<LeagueState>((resolve, reject) => {
    let settled = false;

    const cleanup = () => {
      globalThis.clearTimeout(timeoutId);
      pendingCancelCallbacks.delete(id);
      pendingFallbackCallbacks.delete(id);
      worker.removeEventListener('message', handle);
      worker.removeEventListener('error', handleError);
      worker.removeEventListener('messageerror', handleError);
    };

    const cancelRequest = () => {
      if (settled) return;
      settled = true;
      cleanup();
      reject(new Error('模拟已取消'));
    };

    const fallbackMainThread = () => {
      if (settled) return;
      settled = true;
      cleanup();
      try {
        resolve(simRegularSeasonToPlayoffs(league));
      } catch (err) {
        reject(err instanceof Error ? err : new Error('模拟引擎降级失败'));
      }
    };

    const timeoutId = globalThis.setTimeout(() => {
      if (settled) return;
      failAndFallbackWorker();
      fallbackMainThread();
    }, 30_000);

    const handleError = () => {
      if (settled) return;
      failAndFallbackWorker();
      fallbackMainThread();
    };
    const handle = (ev: MessageEvent<WorkerResponse>) => {
      if (settled) return;
      const msg = ev.data;
      if (!msg || typeof msg !== 'object' || msg.id !== id) return;
      if (msg.type === 'PROGRESS') {
        onProgress?.(msg.pct, msg.label);
      } else if (msg.type === 'SIM_TO_PLAYOFFS_DONE') {
        settled = true;
        cleanup();
        resolve(msg.league);
      } else if (msg.type === 'ERROR') {
        settled = true;
        cleanup();
        reject(new Error(msg.error));
      }
    };

    pendingCancelCallbacks.set(id, cancelRequest);
    pendingFallbackCallbacks.set(id, fallbackMainThread);
    worker.addEventListener('message', handle);
    worker.addEventListener('error', handleError);
    worker.addEventListener('messageerror', handleError);
    try {
      worker.postMessage({ id, type: 'SIM_TO_PLAYOFFS', league } satisfies WorkerRequest);
    } catch {
      fallbackMainThread();
    }
  });
}

export async function runPlayoffRoundInWorker(
  league: LeagueState,
  seedBase: number,
  onProgress?: (pct: number, label: string) => void
): Promise<{ league: LeagueState; lastUserSim: FullGameSimulation | null }> {
  const worker = getWorker();
  if (!worker) {
    return simulatePlayoffRound(league, seedBase);
  }
  const id = `req-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
  return new Promise((resolve, reject) => {
    let settled = false;

    const cleanup = () => {
      globalThis.clearTimeout(timeoutId);
      pendingCancelCallbacks.delete(id);
      pendingFallbackCallbacks.delete(id);
      worker.removeEventListener('message', handle);
      worker.removeEventListener('error', handleError);
      worker.removeEventListener('messageerror', handleError);
    };

    const cancelRequest = () => {
      if (settled) return;
      settled = true;
      cleanup();
      reject(new Error('模拟已取消'));
    };

    const fallbackMainThread = () => {
      if (settled) return;
      settled = true;
      cleanup();
      try {
        resolve(simulatePlayoffRound(league, seedBase));
      } catch (err) {
        reject(err instanceof Error ? err : new Error('季后赛模拟降级失败'));
      }
    };

    const timeoutId = globalThis.setTimeout(() => {
      if (settled) return;
      failAndFallbackWorker();
      fallbackMainThread();
    }, 30_000);

    const handleError = () => {
      if (settled) return;
      failAndFallbackWorker();
      fallbackMainThread();
    };
    const handle = (ev: MessageEvent<WorkerResponse>) => {
      if (settled) return;
      const msg = ev.data;
      if (!msg || typeof msg !== 'object' || msg.id !== id) return;
      if (msg.type === 'PROGRESS') {
        onProgress?.(msg.pct, msg.label);
      } else if (msg.type === 'SIM_PLAYOFF_ROUND_DONE') {
        settled = true;
        cleanup();
        resolve({ league: msg.league, lastUserSim: msg.lastUserSim });
      } else if (msg.type === 'ERROR') {
        settled = true;
        cleanup();
        reject(new Error(msg.error));
      }
    };

    pendingCancelCallbacks.set(id, cancelRequest);
    pendingFallbackCallbacks.set(id, fallbackMainThread);
    worker.addEventListener('message', handle);
    worker.addEventListener('error', handleError);
    worker.addEventListener('messageerror', handleError);
    try {
      worker.postMessage({
        id,
        type: 'SIM_PLAYOFF_ROUND',
        league,
        seedBase,
      } satisfies WorkerRequest);
    } catch {
      fallbackMainThread();
    }
  });
}

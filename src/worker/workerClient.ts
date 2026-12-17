import type { GameMode, LeagueState } from '@/domain';
import type { FullGameSimulation } from '@/engine/simEngine';
import type { WorkerRequest, WorkerResponse } from './simulation.worker';

let workerInstance: Worker | null = null;
const pendingCancelCallbacks = new Map<string, () => void>();
const pendingFailCallbacks = new Map<string, (err: Error) => void>();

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
  pendingFailCallbacks.clear();
  for (const cb of cancels) {
    cb();
  }
}

/**
 * Worker 异常或超时时立即终止卡死实例并以明确错误拒绝挂起请求，绝不在主线程同步重跑导致页面冻结。
 */
function terminateWorkerWithError(message: string) {
  if (workerInstance) {
    try {
      workerInstance.terminate();
    } catch {
      // ignore
    }
    workerInstance = null;
  }
  const failCallbacks = Array.from(pendingFailCallbacks.values());
  pendingCancelCallbacks.clear();
  pendingFailCallbacks.clear();
  const err = new Error(message);
  for (const cb of failCallbacks) {
    cb(err);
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

function dispatchWorkerRequest<T>(
  worker: Worker,
  req: WorkerRequest,
  matchDone: (msg: WorkerResponse) => { matched: true; value: T } | { matched: false },
  onProgress?: (pct: number, label: string) => void
): Promise<T> {
  const { id } = req;
  return new Promise<T>((resolve, reject) => {
    let settled = false;

    const cleanup = () => {
      globalThis.clearTimeout(timeoutId);
      pendingCancelCallbacks.delete(id);
      pendingFailCallbacks.delete(id);
      worker.removeEventListener('message', handle);
      worker.removeEventListener('error', handleError);
      worker.removeEventListener('messageerror', handleError);
    };

    const failRequest = (err: Error) => {
      if (settled) return;
      settled = true;
      cleanup();
      reject(err);
    };

    const cancelRequest = () => failRequest(new Error('模拟已取消'));

    const timeoutId = globalThis.setTimeout(() => {
      if (settled) return;
      terminateWorkerWithError('后台模拟引擎响应超时，已安全中止以避免主线程卡死，请重试');
    }, 30_000);

    const handleError = () => {
      if (settled) return;
      terminateWorkerWithError('后台模拟引擎运行异常，已安全中止，请重试');
    };

    const handle = (ev: MessageEvent<WorkerResponse>) => {
      if (settled) return;
      const msg = ev.data;
      if (!msg || typeof msg !== 'object' || msg.id !== id) return;
      if (msg.type === 'PROGRESS') {
        onProgress?.(msg.pct, msg.label);
      } else if (msg.type === 'ERROR') {
        failRequest(new Error(msg.error));
      } else {
        const res = matchDone(msg);
        if (res.matched) {
          settled = true;
          cleanup();
          resolve(res.value);
        }
      }
    };

    pendingCancelCallbacks.set(id, cancelRequest);
    pendingFailCallbacks.set(id, failRequest);
    worker.addEventListener('message', handle);
    worker.addEventListener('error', handleError);
    worker.addEventListener('messageerror', handleError);
    try {
      worker.postMessage(req);
    } catch (err) {
      failRequest(err instanceof Error ? err : new Error('后台模拟引擎通信失败，请重试'));
    }
  });
}

export async function runSimToPlayoffsInWorker(
  league: LeagueState,
  onProgress?: (pct: number, label: string) => void
): Promise<LeagueState> {
  const worker = getWorker();
  if (!worker) {
    const { simRegularSeasonToPlayoffs } = await import('@/engine/seasonLifecycle');
    return simRegularSeasonToPlayoffs(league);
  }
  const id = `req-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
  return dispatchWorkerRequest<LeagueState>(
    worker,
    { id, type: 'SIM_TO_PLAYOFFS', league },
    (msg) =>
      msg.type === 'SIM_TO_PLAYOFFS_DONE'
        ? { matched: true, value: msg.league }
        : { matched: false },
    onProgress
  );
}

export async function runPlayoffRoundInWorker(
  league: LeagueState,
  seedBase: number,
  onProgress?: (pct: number, label: string) => void
): Promise<{ league: LeagueState; lastUserSim: FullGameSimulation | null }> {
  const worker = getWorker();
  if (!worker) {
    const { simulatePlayoffRound } = await import('@/engine/seasonLifecycle');
    return simulatePlayoffRound(league, seedBase);
  }
  const id = `req-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
  return dispatchWorkerRequest<{ league: LeagueState; lastUserSim: FullGameSimulation | null }>(
    worker,
    { id, type: 'SIM_PLAYOFF_ROUND', league, seedBase },
    (msg) =>
      msg.type === 'SIM_PLAYOFF_ROUND_DONE'
        ? { matched: true, value: { league: msg.league, lastUserSim: msg.lastUserSim } }
        : { matched: false },
    onProgress
  );
}

export async function runAdvanceToDateInWorker(
  league: LeagueState,
  targetDateStr: string,
  mode: GameMode,
  onProgress?: (pct: number, label: string) => void
): Promise<{ league: LeagueState; gamesSimulated: number; summary: string }> {
  const worker = getWorker();
  if (!worker) {
    const { advanceLeagueByTargetDate } = await import('@/engine/livingLeague');
    return advanceLeagueByTargetDate(league, targetDateStr, mode, onProgress);
  }
  const id = `req-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
  return dispatchWorkerRequest<{ league: LeagueState; gamesSimulated: number; summary: string }>(
    worker,
    { id, type: 'ADVANCE_TO_DATE', league, targetDateStr, mode },
    (msg) =>
      msg.type === 'ADVANCE_TO_DATE_DONE'
        ? {
            matched: true,
            value: {
              league: msg.league,
              gamesSimulated: msg.gamesSimulated,
              summary: msg.summary,
            },
          }
        : { matched: false },
    onProgress
  );
}

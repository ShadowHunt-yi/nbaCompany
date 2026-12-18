import type { FullGameSimulation } from '@/engine/simEngine';
import type {
  CompileSpatialMatchOptions,
  SpatialMatchTimeline,
  SpatialPlayerKinematicsProfile,
  SpatialProfileResolver,
} from '@/engine/spatialMatchEngine';
import type {
  CompileSpatialMatchWorkerRequest,
  SpatialWorkerResponse,
} from './spatialCompile.worker';

export interface CompileSpatialMatchAsyncOptions {
  /** Optional AbortSignal to cancel an in-flight compilation on unmount or game switch. */
  signal?: AbortSignal;
  /** Optional options forwarded to `compileSpatialMatch`. */
  compileOptions?: CompileSpatialMatchOptions;
  /** Maximum time to wait for a worker response before falling back to main thread (default 15s). */
  timeoutMs?: number;
  /** Maximum time to wait for Rapier3D WASM init before analytic fallback (default 4.5s). */
  rapierTimeoutMs?: number;
}

export interface CompileSpatialMatchAsyncResult {
  timeline: SpatialMatchTimeline;
  elapsedMs: number;
  mode: 'worker' | 'main-thread';
  rapierActive: boolean;
}

const DEFAULT_WORKER_TIMEOUT_MS = 15_000;
const DEFAULT_RAPIER_TIMEOUT_MS = 4_500;
const DEFAULT_SLOT_POS_LABELS = ['PG', 'SG', 'SF', 'PF', 'C'] as const;

let workerInstance: Worker | null = null;
let requestCounter = 0;

const pendingCancels = new Map<string, (reason?: string) => void>();

function nowMs(): number {
  return typeof performance !== 'undefined' && typeof performance.now === 'function'
    ? performance.now()
    : Date.now();
}

function createAbortError(message = 'Spatial compilation aborted'): Error {
  const err = new Error(message);
  err.name = 'AbortError';
  return err;
}

export function isSpatialCompileAbortError(err: unknown): boolean {
  return (
    err instanceof Error &&
    (err.name === 'AbortError' || err.message === 'Spatial compilation aborted')
  );
}

/**
 * Pre-resolve the small (~20-35 entries) kinematics profile map on the main thread
 * (`< 0.1ms`) so `spatialCompile.worker.ts` has zero `three` / `motionPackages` dependency.
 */
export function buildSerializedSpatialProfiles(
  simulation: FullGameSimulation,
  resolveProfile?: SpatialProfileResolver
): Record<string, SpatialPlayerKinematicsProfile> | undefined {
  if (!resolveProfile) return undefined;
  const profiles: Record<string, SpatialPlayerKinematicsProfile> = {};

  for (const side of ['home', 'away'] as const) {
    for (let slot = 0; slot < 5; slot++) {
      const slotId = `${side}-slot-${slot}`;
      profiles[slotId] = resolveProfile(undefined, DEFAULT_SLOT_POS_LABELS[slot], slotId);
    }
  }

  for (let i = 0; i < simulation.events.length; i++) {
    const ev = simulation.events[i];
    if (ev.homeOnCourt) {
      for (let j = 0; j < ev.homeOnCourt.length; j++) {
        const p = ev.homeOnCourt[j];
        if (!profiles[p.id]) {
          profiles[p.id] = resolveProfile(p.englishName, p.pos, p.id);
        }
      }
    }
    if (ev.awayOnCourt) {
      for (let j = 0; j < ev.awayOnCourt.length; j++) {
        const p = ev.awayOnCourt[j];
        if (!profiles[p.id]) {
          profiles[p.id] = resolveProfile(p.englishName, p.pos, p.id);
        }
      }
    }
  }

  return profiles;
}

function disposeWorkerInstance(): void {
  if (workerInstance) {
    try {
      workerInstance.terminate();
    } catch {
      // ignore
    }
    workerInstance = null;
  }
}

/**
 * Terminate the singleton spatial compile Web Worker and abort all pending requests.
 * Useful for explicit cleanup and unit test isolation.
 */
export function terminateSpatialWorker(): void {
  disposeWorkerInstance();
  const cancels = Array.from(pendingCancels.values());
  pendingCancels.clear();
  for (const cancel of cancels) {
    cancel('Spatial worker terminated');
  }
}

function getSpatialWorker(): Worker | null {
  if (typeof Worker === 'undefined') return null;
  if (!workerInstance) {
    try {
      workerInstance = new Worker(new URL('./spatialCompile.worker.ts', import.meta.url), {
        type: 'module',
      });
    } catch {
      return null;
    }
  }
  return workerInstance;
}

async function ensureRapierReadyMainThreadWithTimeout(
  ensureRapierReady: () => Promise<unknown>,
  getRapierSync: () => unknown,
  timeoutMs: number,
  signal?: AbortSignal
): Promise<void> {
  if (getRapierSync()) return;
  if (signal?.aborted) {
    throw createAbortError();
  }
  await new Promise<void>((resolve, reject) => {
    let settled = false;
    const cleanup = () => {
      globalThis.clearTimeout(timerId);
      signal?.removeEventListener('abort', onAbort);
    };
    const finish = () => {
      if (settled) return;
      settled = true;
      cleanup();
      resolve();
    };
    const onAbort = () => {
      if (settled) return;
      settled = true;
      cleanup();
      reject(createAbortError());
    };
    const timerId = globalThis.setTimeout(finish, Math.max(0, timeoutMs));
    signal?.addEventListener('abort', onAbort, { once: true });
    void ensureRapierReady()
      .then(() => finish())
      .catch(() => finish());
  });
}

async function compileOnMainThread(
  simulation: FullGameSimulation,
  homeTeamId: string,
  resolveProfile?: SpatialProfileResolver,
  options?: CompileSpatialMatchAsyncOptions
): Promise<CompileSpatialMatchAsyncResult> {
  const signal = options?.signal;
  if (signal?.aborted) {
    throw createAbortError();
  }

  const t0 = nowMs();
  const [{ ensureRapierReady, getRapierSync }, { compileSpatialMatch }] = await Promise.all([
    import('@/engine/rapierPhysicsWorld'),
    import('@/engine/spatialMatchEngine'),
  ]);

  if (signal?.aborted) {
    throw createAbortError();
  }

  const rapierTimeoutMs = options?.rapierTimeoutMs ?? DEFAULT_RAPIER_TIMEOUT_MS;
  await ensureRapierReadyMainThreadWithTimeout(
    ensureRapierReady,
    getRapierSync,
    rapierTimeoutMs,
    signal
  );

  if (signal?.aborted) {
    throw createAbortError();
  }

  const timeline = compileSpatialMatch(
    simulation,
    homeTeamId,
    resolveProfile,
    options?.compileOptions
  );

  if (signal?.aborted) {
    throw createAbortError();
  }

  const elapsedMs = Math.max(0, nowMs() - t0);
  return {
    timeline,
    elapsedMs,
    mode: 'main-thread',
    rapierActive: timeline.physicsTelemetry.backend === 'rapier3d-wasm',
  };
}

function dispatchToWorker(
  worker: Worker,
  req: CompileSpatialMatchWorkerRequest,
  timeoutMs: number,
  signal?: AbortSignal
): Promise<CompileSpatialMatchAsyncResult> {
  const { requestId } = req;

  return new Promise<CompileSpatialMatchAsyncResult>((resolve, reject) => {
    let settled = false;

    const cleanup = () => {
      globalThis.clearTimeout(timeoutId);
      pendingCancels.delete(requestId);
      worker.removeEventListener('message', handleMessage);
      worker.removeEventListener('error', handleWorkerError);
      worker.removeEventListener('messageerror', handleWorkerError);
      signal?.removeEventListener('abort', handleAbort);
    };

    const cancel = (reason?: string) => {
      if (settled) return;
      settled = true;
      cleanup();
      reject(createAbortError(reason));
    };

    const failForFallback = (err: Error) => {
      if (settled) return;
      settled = true;
      cleanup();
      reject(err);
    };

    const handleAbort = () => {
      cancel('Spatial compilation aborted');
    };

    const handleWorkerError = () => {
      if (workerInstance === worker) {
        disposeWorkerInstance();
      }
      failForFallback(new Error('Spatial compile worker runtime error'));
    };

    const handleMessage = (ev: MessageEvent<SpatialWorkerResponse>) => {
      if (settled) return;
      const msg = ev.data;
      if (!msg || typeof msg !== 'object' || msg.requestId !== requestId) return;

      if (msg.type === 'COMPILE_SPATIAL_MATCH_RESULT') {
        settled = true;
        cleanup();
        resolve({
          timeline: msg.timeline,
          elapsedMs: msg.elapsedMs,
          mode: 'worker',
          rapierActive: msg.rapierActive,
        });
      } else if (msg.type === 'COMPILE_SPATIAL_MATCH_ERROR') {
        failForFallback(new Error(msg.error || 'Spatial compile worker error'));
      }
    };

    const timeoutId = globalThis.setTimeout(() => {
      if (workerInstance === worker) {
        disposeWorkerInstance();
      }
      failForFallback(new Error('Spatial compile worker timed out'));
    }, Math.max(1, timeoutMs));

    pendingCancels.set(requestId, cancel);
    worker.addEventListener('message', handleMessage);
    worker.addEventListener('error', handleWorkerError);
    worker.addEventListener('messageerror', handleWorkerError);
    signal?.addEventListener('abort', handleAbort, { once: true });

    try {
      worker.postMessage(req);
    } catch (err) {
      if (workerInstance === worker) {
        disposeWorkerInstance();
      }
      failForFallback(err instanceof Error ? err : new Error(String(err)));
    }
  });
}

/**
 * Compile a 60Hz `SpatialMatchTimeline` asynchronously off the main thread in a dedicated
 * Web Worker (with Rapier3D WASM initialized inside the worker).
 *
 * Gracefully falls back to main-thread `ensureRapierReady()` + `compileSpatialMatch()` in
 * environments without `Worker` (Node/Vitest/jsdom) or if the worker errors/times out.
 */
export async function compileSpatialMatchAsync(
  simulation: FullGameSimulation,
  homeTeamId: string = simulation.homeTeamId,
  resolveProfile?: SpatialProfileResolver,
  options?: CompileSpatialMatchAsyncOptions
): Promise<CompileSpatialMatchAsyncResult> {
  const signal = options?.signal;
  if (signal?.aborted) {
    throw createAbortError();
  }

  // Cancel any superseded in-flight request so obsolete results never overwrite newer state.
  if (pendingCancels.size > 0) {
    const staleCancels = Array.from(pendingCancels.values());
    pendingCancels.clear();
    for (const cancel of staleCancels) {
      cancel('Spatial compilation superseded by newer request');
    }
  }

  const worker = getSpatialWorker();
  if (!worker) {
    return compileOnMainThread(simulation, homeTeamId, resolveProfile, options);
  }

  const requestId = `spatial-${++requestCounter}-${Date.now()}`;
  const profilesByPlayerId = buildSerializedSpatialProfiles(simulation, resolveProfile);
  const req: CompileSpatialMatchWorkerRequest = {
    type: 'COMPILE_SPATIAL_MATCH',
    requestId,
    simulation,
    homeTeamId,
    profilesByPlayerId,
    compileOptions: options?.compileOptions,
    rapierTimeoutMs: options?.rapierTimeoutMs ?? DEFAULT_RAPIER_TIMEOUT_MS,
  };

  try {
    return await dispatchToWorker(
      worker,
      req,
      options?.timeoutMs ?? DEFAULT_WORKER_TIMEOUT_MS,
      signal
    );
  } catch (err) {
    if (signal?.aborted || isSpatialCompileAbortError(err)) {
      throw err;
    }
    return compileOnMainThread(simulation, homeTeamId, resolveProfile, options);
  }
}

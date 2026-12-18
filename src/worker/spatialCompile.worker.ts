import type { FullGameSimulation } from '@/engine/simEngine';
import { ensureRapierReady, getRapierSync } from '@/engine/rapierPhysicsWorld';
import {
  compileSpatialMatch,
  defaultSpatialProfileResolver,
  type CompileSpatialMatchOptions,
  type SpatialMatchTimeline,
  type SpatialPlayerKinematicsProfile,
  type SpatialProfileResolver,
} from '@/engine/spatialMatchEngine';

export const DEFAULT_WORKER_RAPIER_TIMEOUT_MS = 4_500;

export interface CompileSpatialMatchWorkerRequest {
  type: 'COMPILE_SPATIAL_MATCH';
  requestId: string;
  simulation: FullGameSimulation;
  homeTeamId: string;
  /**
   * Main-thread pre-resolved player profiles keyed by `playerId` (and initial slot ids
   * `home-slot-0..4` / `away-slot-0..4`). Keeps `three` / `motionPackages` completely out
   * of the Web Worker bundle!
   */
  profilesByPlayerId?: Record<string, SpatialPlayerKinematicsProfile>;
  compileOptions?: CompileSpatialMatchOptions;
  rapierTimeoutMs?: number;
}

export type SpatialWorkerRequest = CompileSpatialMatchWorkerRequest;

export type SpatialWorkerResponse =
  | {
      type: 'COMPILE_SPATIAL_MATCH_RESULT';
      requestId: string;
      timeline: SpatialMatchTimeline;
      elapsedMs: number;
      rapierActive: boolean;
    }
  | {
      type: 'COMPILE_SPATIAL_MATCH_ERROR';
      requestId: string;
      error: string;
    };

function nowMs(): number {
  return typeof performance !== 'undefined' && typeof performance.now === 'function'
    ? performance.now()
    : Date.now();
}

async function ensureRapierReadyWithTimeout(timeoutMs: number): Promise<boolean> {
  if (getRapierSync()) return true;
  if (timeoutMs <= 0) {
    const mod = await ensureRapierReady();
    return Boolean(mod);
  }
  return new Promise<boolean>((resolve) => {
    let settled = false;
    const finish = (active: boolean) => {
      if (settled) return;
      settled = true;
      globalThis.clearTimeout(timerId);
      resolve(active);
    };
    const timerId = globalThis.setTimeout(() => {
      finish(Boolean(getRapierSync()));
    }, timeoutMs);
    void ensureRapierReady()
      .then((mod) => finish(Boolean(mod ?? getRapierSync())))
      .catch(() => finish(Boolean(getRapierSync())));
  });
}

self.onmessage = async (event: MessageEvent<SpatialWorkerRequest>) => {
  const req = event.data;
  if (!req || req.type !== 'COMPILE_SPATIAL_MATCH') return;

  const t0 = nowMs();
  try {
    const rapierTimeoutMs =
      typeof req.rapierTimeoutMs === 'number' && req.rapierTimeoutMs >= 0
        ? req.rapierTimeoutMs
        : DEFAULT_WORKER_RAPIER_TIMEOUT_MS;
    await ensureRapierReadyWithTimeout(rapierTimeoutMs);

    const profiles = req.profilesByPlayerId;
    const profileResolver: SpatialProfileResolver = profiles
      ? (englishName, posLabel, playerId) =>
          profiles[playerId] ?? defaultSpatialProfileResolver(englishName, posLabel, playerId)
      : defaultSpatialProfileResolver;

    const timeline = compileSpatialMatch(
      req.simulation,
      req.homeTeamId,
      profileResolver,
      req.compileOptions
    );
    const elapsedMs = Math.max(0, nowMs() - t0);
    const rapierActive = timeline.physicsTelemetry.backend === 'rapier3d-wasm';

    self.postMessage({
      type: 'COMPILE_SPATIAL_MATCH_RESULT',
      requestId: req.requestId,
      timeline,
      elapsedMs,
      rapierActive,
    } satisfies SpatialWorkerResponse);
  } catch (err) {
    self.postMessage({
      type: 'COMPILE_SPATIAL_MATCH_ERROR',
      requestId: req.requestId,
      error: err instanceof Error ? err.message : String(err),
    } satisfies SpatialWorkerResponse);
  }
};

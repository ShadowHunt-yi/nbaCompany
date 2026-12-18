import { afterEach, describe, expect, it, vi } from 'vitest';
import { createInitialLeagueState } from '@/data/initialLeague';
import { simulateFullGame, type FullGameSimulation } from '@/engine/simEngine';
import {
  compileSpatialMatch,
  defaultSpatialProfileResolver,
  SPATIAL_HZ,
  type SpatialMatchTimeline,
  type SpatialProfileResolver,
} from '@/engine/spatialMatchEngine';
import type {
  CompileSpatialMatchWorkerRequest,
  SpatialWorkerResponse,
} from '@/worker/spatialCompile.worker';
import {
  buildSerializedSpatialProfiles,
  compileSpatialMatchAsync,
  isSpatialCompileAbortError,
  terminateSpatialWorker,
} from '@/worker/spatialWorkerClient';

function createTinySimulation(seed = 2026): { sim: FullGameSimulation; homeTeamId: string } {
  const league = createInitialLeagueState('LAL');
  const home = league.teams.LAL;
  const away = league.teams.BOS;
  const homeRoster = Object.values(league.players).filter((p) => p.teamId === home.id);
  const awayRoster = Object.values(league.players).filter((p) => p.teamId === away.id);
  const full = simulateFullGame(`spatial-worker-test-${seed}`, home, away, homeRoster, awayRoster, seed);
  // Keep a small slice of events so tests compile quickly while preserving real on-court rosters & physics.
  const sliced: FullGameSimulation = {
    ...full,
    events: full.events.slice(0, 8),
  };
  return { sim: sliced, homeTeamId: home.id };
}

type WorkerListener = (event: MessageEvent<SpatialWorkerResponse> | Event) => void;

class MockSpatialWorker {
  public static instances: MockSpatialWorker[] = [];
  public postedRequests: CompileSpatialMatchWorkerRequest[] = [];
  public terminated = false;
  private listeners = new Map<string, Set<WorkerListener>>();

  constructor(
    public readonly scriptUrl: URL | string,
    public readonly options?: WorkerOptions
  ) {
    MockSpatialWorker.instances.push(this);
  }

  addEventListener(type: string, listener: WorkerListener): void {
    let set = this.listeners.get(type);
    if (!set) {
      set = new Set();
      this.listeners.set(type, set);
    }
    set.add(listener);
  }

  removeEventListener(type: string, listener: WorkerListener): void {
    this.listeners.get(type)?.delete(listener);
  }

  postMessage(data: CompileSpatialMatchWorkerRequest): void {
    // Assert structured-cloneability (throws if any function/symbol/DOM/non-serializable ref slips in)
    const cloned = structuredClone(data);
    this.postedRequests.push(cloned);
  }

  terminate(): void {
    this.terminated = true;
  }

  emitMessage(data: SpatialWorkerResponse): void {
    const ev = { data } as MessageEvent<SpatialWorkerResponse>;
    for (const fn of Array.from(this.listeners.get('message') ?? [])) {
      fn(ev);
    }
  }

  emitError(): void {
    const ev = new Event('error');
    for (const fn of Array.from(this.listeners.get('error') ?? [])) {
      fn(ev);
    }
  }
}

describe('spatialWorkerClient', () => {
  afterEach(() => {
    terminateSpatialWorker();
    MockSpatialWorker.instances = [];
    vi.unstubAllGlobals();
    vi.useRealTimers();
  });

  it('falls back cleanly to main-thread 60Hz compilation when Worker is unavailable', async () => {
    vi.stubGlobal('Worker', undefined);
    const { sim, homeTeamId } = createTinySimulation(101);

    const profileCalls = new Set<string>();
    const customResolver: SpatialProfileResolver = (englishName, posLabel, playerId) => {
      profileCalls.add(playerId);
      return defaultSpatialProfileResolver(englishName, posLabel, playerId);
    };

    const result = await compileSpatialMatchAsync(sim, homeTeamId, customResolver, {
      compileOptions: { skipGrammarAudit: true },
    });

    expect(result.mode).toBe('main-thread');
    expect(result.timeline.hz).toBe(SPATIAL_HZ);
    expect(result.timeline.hz).toBe(60);
    expect(result.timeline.possessions.length).toBe(sim.events.length);
    expect(result.timeline.totalFrames).toBeGreaterThan(0);
    expect(result.elapsedMs).toBeGreaterThanOrEqual(0);
    expect(profileCalls.size).toBeGreaterThan(0);

    // Verify serialized profile map covers slots + on-court players and is structured-cloneable
    const serializedProfiles = buildSerializedSpatialProfiles(sim, defaultSpatialProfileResolver);
    expect(serializedProfiles).toBeDefined();
    expect(serializedProfiles?.['home-slot-0']).toBeDefined();
    expect(serializedProfiles?.['away-slot-4']).toBeDefined();
    expect(() => structuredClone(serializedProfiles)).not.toThrow();
  });

  it('dispatches a serializable request to the Worker and resolves async result with mode="worker"', async () => {
    vi.stubGlobal('Worker', MockSpatialWorker as unknown as typeof Worker);
    const { sim, homeTeamId } = createTinySimulation(202);
    const expectedTimeline: SpatialMatchTimeline = compileSpatialMatch(
      sim,
      homeTeamId,
      defaultSpatialProfileResolver,
      { skipGrammarAudit: true }
    );

    const promise = compileSpatialMatchAsync(sim, homeTeamId, defaultSpatialProfileResolver, {
      compileOptions: { skipGrammarAudit: true },
    });

    expect(MockSpatialWorker.instances).toHaveLength(1);
    const worker = MockSpatialWorker.instances[0];
    expect(worker.options?.type).toBe('module');
    expect(worker.postedRequests).toHaveLength(1);

    const sent = worker.postedRequests[0];
    expect(sent.type).toBe('COMPILE_SPATIAL_MATCH');
    expect(sent.homeTeamId).toBe(homeTeamId);
    expect(sent.requestId).toMatch(/^spatial-/);
    expect(sent.profilesByPlayerId).toBeDefined();
    expect(Object.keys(sent.profilesByPlayerId ?? {}).length).toBeGreaterThanOrEqual(10);

    // Emit unrelated stale message first to prove strict requestId filtering
    worker.emitMessage({
      type: 'COMPILE_SPATIAL_MATCH_RESULT',
      requestId: 'stale-other-request',
      timeline: expectedTimeline,
      elapsedMs: 999,
      rapierActive: false,
    });

    // Emit matching response
    worker.emitMessage({
      type: 'COMPILE_SPATIAL_MATCH_RESULT',
      requestId: sent.requestId,
      timeline: expectedTimeline,
      elapsedMs: 42.5,
      rapierActive: true,
    });

    const result = await promise;
    expect(result.mode).toBe('worker');
    expect(result.rapierActive).toBe(true);
    expect(result.elapsedMs).toBe(42.5);
    expect(result.timeline.hz).toBe(60);
    expect(result.timeline.possessions.length).toBe(sim.events.length);
  });

  it('aborts cleanly via AbortSignal and ignores late worker responses without leaking state', async () => {
    vi.stubGlobal('Worker', MockSpatialWorker as unknown as typeof Worker);
    const { sim, homeTeamId } = createTinySimulation(303);
    const controller = new AbortController();

    const promise = compileSpatialMatchAsync(sim, homeTeamId, defaultSpatialProfileResolver, {
      signal: controller.signal,
    });

    const worker = MockSpatialWorker.instances[0];
    const req = worker.postedRequests[0];

    controller.abort();

    let caught: unknown;
    try {
      await promise;
    } catch (err) {
      caught = err;
    }
    expect(isSpatialCompileAbortError(caught)).toBe(true);

    // Late worker response after abort must be silently ignored
    const lateTimeline = compileSpatialMatch(sim, homeTeamId, defaultSpatialProfileResolver, {
      skipGrammarAudit: true,
    });
    expect(() =>
      worker.emitMessage({
        type: 'COMPILE_SPATIAL_MATCH_RESULT',
        requestId: req.requestId,
        timeline: lateTimeline,
        elapsedMs: 12,
        rapierActive: true,
      })
    ).not.toThrow();
  });

  it('supersedes stale in-flight requests when a newer compile starts (game switch / timeout re-sim)', async () => {
    vi.stubGlobal('Worker', MockSpatialWorker as unknown as typeof Worker);
    const first = createTinySimulation(401);
    const second = createTinySimulation(402);

    const p1 = compileSpatialMatchAsync(first.sim, first.homeTeamId, defaultSpatialProfileResolver, {
      compileOptions: { skipGrammarAudit: true },
    });
    const p2 = compileSpatialMatchAsync(second.sim, second.homeTeamId, defaultSpatialProfileResolver, {
      compileOptions: { skipGrammarAudit: true },
    });

    const worker = MockSpatialWorker.instances[0];
    expect(worker.postedRequests).toHaveLength(2);
    const [req1, req2] = worker.postedRequests;

    // First request is aborted as superseded
    let err1: unknown;
    try {
      await p1;
    } catch (err) {
      err1 = err;
    }
    expect(isSpatialCompileAbortError(err1)).toBe(true);

    // Late response for req1 must NOT resolve p2
    const timeline1 = compileSpatialMatch(first.sim, first.homeTeamId, defaultSpatialProfileResolver, {
      skipGrammarAudit: true,
    });
    worker.emitMessage({
      type: 'COMPILE_SPATIAL_MATCH_RESULT',
      requestId: req1.requestId,
      timeline: timeline1,
      elapsedMs: 10,
      rapierActive: false,
    });

    // Matching response for req2 resolves p2
    const timeline2 = compileSpatialMatch(second.sim, second.homeTeamId, defaultSpatialProfileResolver, {
      skipGrammarAudit: true,
    });
    worker.emitMessage({
      type: 'COMPILE_SPATIAL_MATCH_RESULT',
      requestId: req2.requestId,
      timeline: timeline2,
      elapsedMs: 25,
      rapierActive: true,
    });

    const res2 = await p2;
    expect(res2.mode).toBe('worker');
    expect(res2.timeline.gameId).toBe(second.sim.gameId);
    expect(res2.timeline.hz).toBe(60);
  });

  it('falls back seamlessly to main-thread compilation on Worker runtime error or error message', async () => {
    vi.stubGlobal('Worker', MockSpatialWorker as unknown as typeof Worker);
    const { sim, homeTeamId } = createTinySimulation(505);

    // Case 1: Worker emits native 'error' event
    const pErr = compileSpatialMatchAsync(sim, homeTeamId, defaultSpatialProfileResolver, {
      compileOptions: { skipGrammarAudit: true },
    });
    const firstWorker = MockSpatialWorker.instances[0];
    firstWorker.emitError();

    const fallbackRes1 = await pErr;
    expect(firstWorker.terminated).toBe(true);
    expect(fallbackRes1.mode).toBe('main-thread');
    expect(fallbackRes1.timeline.hz).toBe(60);
    expect(fallbackRes1.timeline.possessions.length).toBe(sim.events.length);

    // Case 2: Fresh worker returns COMPILE_SPATIAL_MATCH_ERROR
    const pMsgErr = compileSpatialMatchAsync(sim, homeTeamId, defaultSpatialProfileResolver, {
      compileOptions: { skipGrammarAudit: true },
    });
    expect(MockSpatialWorker.instances).toHaveLength(2);
    const secondWorker = MockSpatialWorker.instances[1];
    secondWorker.emitMessage({
      type: 'COMPILE_SPATIAL_MATCH_ERROR',
      requestId: secondWorker.postedRequests[0].requestId,
      error: 'Simulated WASM init failure',
    });

    const fallbackRes2 = await pMsgErr;
    expect(fallbackRes2.mode).toBe('main-thread');
    expect(fallbackRes2.timeline.hz).toBe(60);
    expect(fallbackRes2.timeline.possessions.length).toBe(sim.events.length);
  });

  it('falls back cleanly to main-thread compilation when Worker times out, and terminateSpatialWorker cancels pending requests', async () => {
    vi.stubGlobal('Worker', MockSpatialWorker as unknown as typeof Worker);
    const { sim, homeTeamId } = createTinySimulation(606);

    // Timeout fallback
    const pTimeout = compileSpatialMatchAsync(sim, homeTeamId, defaultSpatialProfileResolver, {
      timeoutMs: 25,
      compileOptions: { skipGrammarAudit: true },
    });
    const hangingWorker = MockSpatialWorker.instances[0];
    const timeoutRes = await pTimeout;
    expect(hangingWorker.terminated).toBe(true);
    expect(timeoutRes.mode).toBe('main-thread');
    expect(timeoutRes.timeline.hz).toBe(60);

    // terminateSpatialWorker aborts pending request and disposes active worker
    const pPending = compileSpatialMatchAsync(sim, homeTeamId, defaultSpatialProfileResolver, {
      compileOptions: { skipGrammarAudit: true },
    });
    const activeWorker = MockSpatialWorker.instances[1];
    terminateSpatialWorker();
    expect(activeWorker.terminated).toBe(true);
    let caught: unknown;
    try {
      await pPending;
    } catch (err) {
      caught = err;
    }
    expect(isSpatialCompileAbortError(caught)).toBe(true);
  });
});

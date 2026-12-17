import type { GameMode, LeagueState } from '@/domain';
import { advanceLeagueByTargetDate } from '@/engine/livingLeague';
import {
  simRegularSeasonToPlayoffs,
  simulatePlayoffRound,
} from '@/engine/seasonLifecycle';
import type { FullGameSimulation } from '@/engine/simEngine';

export type WorkerRequest =
  | { id: string; type: 'SIM_TO_PLAYOFFS'; league: LeagueState }
  | { id: string; type: 'SIM_PLAYOFF_ROUND'; league: LeagueState; seedBase: number }
  | {
      id: string;
      type: 'ADVANCE_TO_DATE';
      league: LeagueState;
      targetDateStr: string;
      mode: GameMode;
    };

export type WorkerResponse =
  | { id: string; type: 'PROGRESS'; pct: number; label: string }
  | { id: string; type: 'SIM_TO_PLAYOFFS_DONE'; league: LeagueState }
  | {
      id: string;
      type: 'SIM_PLAYOFF_ROUND_DONE';
      league: LeagueState;
      lastUserSim: FullGameSimulation | null;
    }
  | {
      id: string;
      type: 'ADVANCE_TO_DATE_DONE';
      league: LeagueState;
      gamesSimulated: number;
      summary: string;
    }
  | { id: string; type: 'ERROR'; error: string };

self.onmessage = (event: MessageEvent<WorkerRequest>) => {
  const req = event.data;
  try {
    if (req.type === 'SIM_TO_PLAYOFFS') {
      self.postMessage({
        id: req.id,
        type: 'PROGRESS',
        pct: 35,
        label: '正在 Web Worker 后台模拟 30 队剩余常规赛...',
      } satisfies WorkerResponse);

      const nextLeague = simRegularSeasonToPlayoffs(req.league);

      self.postMessage({
        id: req.id,
        type: 'PROGRESS',
        pct: 85,
        label: '附加赛结算与赛季 MVP/DPOY 评选完成...',
      } satisfies WorkerResponse);

      self.postMessage({
        id: req.id,
        type: 'SIM_TO_PLAYOFFS_DONE',
        league: nextLeague,
      } satisfies WorkerResponse);
    } else if (req.type === 'SIM_PLAYOFF_ROUND') {
      self.postMessage({
        id: req.id,
        type: 'PROGRESS',
        pct: 45,
        label: '正在后台逐场结算本轮七场四胜制季后赛...',
      } satisfies WorkerResponse);

      const result = simulatePlayoffRound(req.league, req.seedBase);
      self.postMessage({
        id: req.id,
        type: 'SIM_PLAYOFF_ROUND_DONE',
        league: result.league,
        lastUserSim: result.lastUserSim,
      } satisfies WorkerResponse);
    } else if (req.type === 'ADVANCE_TO_DATE') {
      const result = advanceLeagueByTargetDate(
        req.league,
        req.targetDateStr,
        req.mode,
        (pct, label) => {
          self.postMessage({
            id: req.id,
            type: 'PROGRESS',
            pct,
            label,
          } satisfies WorkerResponse);
        }
      );

      self.postMessage({
        id: req.id,
        type: 'ADVANCE_TO_DATE_DONE',
        league: result.league,
        gamesSimulated: result.gamesSimulated,
        summary: result.summary,
      } satisfies WorkerResponse);
    }
  } catch (err) {
    self.postMessage({
      id: req.id,
      type: 'ERROR',
      error: err instanceof Error ? err.message : String(err),
    } satisfies WorkerResponse);
  }
};

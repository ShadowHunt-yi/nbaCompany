import { beforeAll, describe, expect, it } from 'vitest';
import { createInitialLeagueState } from '@/data/initialLeague';
import { distanceToHoopMeters, HOOP_X } from '@/engine/courtGeometry';
import { auditSpatialMatchTimeline } from '@/engine/engineAuditLog';
import {
  ensureRapierReady,
  RAPIER_BALL_SUBSTEP_HZ,
} from '@/engine/rapierPhysicsWorld';
import { simulateFullGame } from '@/engine/simEngine';
import {
  compileSpatialMatch,
  SPATIAL_DT,
  SPATIAL_HZ,
} from '@/engine/spatialMatchEngine';
import {
  resolvePlayerMotionPackage,
  resolveSignatureProfile,
} from '@/features/simcast/signatureProfiles';

function resolveRealProfile(
  englishName: string | undefined,
  posLabel: string,
  playerId: string
) {
  const sig = resolveSignatureProfile(englishName, posLabel, playerId);
  const pkg = resolvePlayerMotionPackage(englishName, posLabel, playerId);
  return {
    heightScale: sig.heightScale,
    agility: pkg.agility,
    contactStrength: pkg.contactStrength,
    dribbleHz: pkg.dribbleStyle.dribbleHz,
    pocketHeight: pkg.dribbleStyle.pocketHeight,
    lateralWidth: pkg.dribbleStyle.lateralWidth,
    primaryDribbleAction: pkg.primaryDribblePkg.animAction,
    secondaryDribbleAction: pkg.secondaryDribblePkg.animAction,
    dribbleStyleLabelZh: pkg.dribbleStyle.labelZh,
    primaryDribblePkgLabelZh: pkg.primaryDribblePkg.labelZh,
    shotBaseLabelZh: pkg.shotBase.labelZh,
    shotUpperLabelZh: pkg.shotUpper.labelZh,
    jumpHeightMeters: pkg.shotBase.jumpHeightMeters,
    releaseSpeedMult: pkg.shotBase.releaseSpeedMult,
    fastRelease: sig.fastRelease,
    arcPeakBonus: pkg.shotUpper.arcPeakBonus,
    backspinRadPerSec: pkg.shotUpper.backspinRadPerSec,
    isSuperstar: sig.isSuperstar,
    preferredDunk: sig.preferredDunk,
    preferredLayup: sig.preferredLayup,
    preferredShot: sig.preferredShot,
    shotCallout: sig.shotCallout,
    rimCallout: sig.rimCallout,
    signatureTag: sig.signatureTag,
  };
}

function wrapDeltaAngle(target: number, current: number): number {
  let d = target - current;
  while (d > Math.PI) d -= Math.PI * 2;
  while (d < -Math.PI) d += Math.PI * 2;
  return d;
}

describe('60Hz Spatial Engine + Real NBA Basketball IQ Realism Gates', () => {
  beforeAll(async () => {
    const rapier = await ensureRapierReady();
    expect(rapier).not.toBeNull();
  });

  it('simulates full 48-minute NBA games at 60Hz/120Hz with 0 uncontested fadeaways, 0 dribble yaw-twitching, 0 open-lane stalls & 0 audit errors', () => {
    const league = createInitialLeagueState('LAL');
    // Matchups packed with fadeaway/stepback superstars (LAL LeBron/Luka, DEN Jokic, GSW Curry, BOS Tatum, DAL Kyrie)
    const matchups: Array<[string, string, number]> = [
      ['LAL', 'DEN', 601201],
      ['GSW', 'BOS', 601202],
      ['DAL', 'OKC', 601203],
    ];

    let totalFadeawayFrames = 0;
    let uncontestedFadeawayFrames = 0;
    const uncontestedSamples: string[] = [];
    let totalDribbleFramesChecked = 0;
    let maxDribbleYawRateRadPerSec = 0;
    let dribbleYawTwitchWindows = 0;
    let openLaneStallViolations = 0;
    const openLaneSamples: string[] = [];
    let fastBreakStallFlags = 0;
    let totalAuditErrors = 0;
    const compileTimesMs: number[] = [];

    for (const [homeId, awayId, seed] of matchups) {
      const home = league.teams[homeId];
      const away = league.teams[awayId];
      const homeRoster = Object.values(league.players).filter((p) => p.teamId === homeId);
      const awayRoster = Object.values(league.players).filter((p) => p.teamId === awayId);

      const sim = simulateFullGame(
        `nba-realism-60hz-${homeId}-${awayId}`,
        home,
        away,
        homeRoster,
        awayRoster,
        seed
      );
      const spatial = compileSpatialMatch(sim, homeId, resolveRealProfile);
      compileTimesMs.push(spatial.compileMs);

      // 1. 60Hz + 120Hz Rapier Substep & performance budget
      expect(SPATIAL_HZ).toBe(60);
      expect(SPATIAL_DT).toBeCloseTo(1 / 60, 8);
      expect(RAPIER_BALL_SUBSTEP_HZ).toBe(120);
      expect(spatial.hz).toBe(60);
      expect(spatial.dtSec).toBeCloseTo(1 / 60, 8);
      expect(spatial.physicsTelemetry.backend).toBe('rapier3d-wasm');
      expect(spatial.physicsTelemetry.substepHz).toBe(120);
      expect(spatial.compileMs).toBeLessThan(4000);

      // 5. All 24 engineAuditLog hard gates pass with 0 errors
      const audit = auditSpatialMatchTimeline(spatial);
      const auditErrors = audit.anomalies.filter((a) => a.severity === 'error');
      totalAuditErrors += auditErrors.length;
      expect(audit.anomalies).toEqual([]);
      expect(audit.teleportCount).toBe(0);
      expect(audit.shotCoveragePct).toBe(100);

      for (const pos of spatial.possessions) {
        if (pos.hasFastBreakStall) fastBreakStallFlags += 1;

        const frames = pos.frames;
        const hoopX = pos.offSign * HOOP_X;
        const offTeamSide = pos.offenseIsHome ? 'home' : 'away';

        // Track per-player dribble yaw reversal window (0.30s = 18 frames @ 60Hz)
        const windowTicks = Math.round(0.30 * spatial.hz);
        // Track per-player recent yaw deltas during continuous non-spin dribble
        const dribbleDeltaHist = new Map<string, Array<{ tick: number; dyaw: number }>>();
        let carrierHadRunningSpeed = false;
        let openLaneConsecutiveBadTicks = 0;

        for (let fIdx = 0; fIdx < frames.length; fIdx++) {
          const fr = frames[fIdx];
          const prevFr = fIdx > 0 ? frames[fIdx - 1] : null;

          // 2. Zero Uncontested Fadeaways: 100% of shoot-fadeaway frames have a contesting defender <= 2.15m
          for (const pl of fr.players) {
            if (pl.action === 'shoot-fadeaway') {
              totalFadeawayFrames += 1;
              let minDefDist = Infinity;
              for (const other of fr.players) {
                if (other.teamSide === pl.teamSide) continue;
                const d = Math.hypot(other.x - pl.x, other.z - pl.z);
                if (d < minDefDist) minDefDist = d;
              }
              if (minDefDist > 2.15) {
                uncontestedFadeawayFrames += 1;
                if (uncontestedSamples.length < 10) {
                  uncontestedSamples.push(
                    `${homeId}v${awayId} EV#${pos.eventIndex} f${fIdx}/${frames.length} phase=${fr.phase} ballMode=${fr.ball.mode} actionPhase=${pl.actionPhase} minDef=${minDefDist.toFixed(2)}m`
                  );
                }
              }
            }
          }

          // 3. Zero Ball-Chase Rotational Twitching on all dribble-* frames (excluding dribble-spin)
          if (prevFr && !fr.isDeadBallSnap) {
            for (let pi = 0; pi < fr.players.length; pi++) {
              const cur = fr.players[pi];
              const prev = prevFr.players[pi];
              const isNonSpinDribble =
                cur.action.startsWith('dribble-') && cur.action !== 'dribble-spin';
              const prevWasNonSpinDribble =
                prev &&
                prev.playerId === cur.playerId &&
                prev.action.startsWith('dribble-') &&
                prev.action !== 'dribble-spin';

              if (isNonSpinDribble && prevWasNonSpinDribble) {
                totalDribbleFramesChecked += 1;
                const dyaw = wrapDeltaAngle(cur.facingYaw, prev.facingYaw);
                const yawRate = Math.abs(dyaw) / spatial.dtSec;
                if (yawRate > maxDribbleYawRateRadPerSec) {
                  maxDribbleYawRateRadPerSec = yawRate;
                }

                let hist = dribbleDeltaHist.get(cur.playerId);
                if (!hist) {
                  hist = [];
                  dribbleDeltaHist.set(cur.playerId, hist);
                }
                hist.push({ tick: fIdx, dyaw });
                // Prune outside 0.30s rolling window
                while (hist.length > 0 && fIdx - hist[0].tick > windowTicks) {
                  hist.shift();
                }

                // Count significant monotonic swing legs (> 0.35 rad) with direction reversals within 0.30s
                let legSign = 0;
                let legAcc = 0;
                let reversals = 0;
                let lastCommittedSign = 0;
                for (let hi = 0; hi < hist.length; hi++) {
                  const d = hist[hi].dyaw;
                  if (Math.abs(d) < 1e-4) continue;
                  const s = d > 0 ? 1 : -1;
                  if (legSign === 0 || s === legSign) {
                    legSign = s;
                    legAcc += Math.abs(d);
                  } else {
                    if (legAcc > 0.35) {
                      if (lastCommittedSign !== 0 && lastCommittedSign !== legSign) {
                        reversals += 1;
                      }
                      lastCommittedSign = legSign;
                    }
                    legSign = s;
                    legAcc = Math.abs(d);
                  }
                }
                if (legAcc > 0.35 && lastCommittedSign !== 0 && lastCommittedSign !== legSign) {
                  reversals += 1;
                }
                if (reversals >= 2) {
                  dribbleYawTwitchWindows += 1;
                }
              } else {
                dribbleDeltaHist.delete(cur.playerId);
              }
            }
          }

          // 4. Zero Open-Lane Circling / Stalling:
          // On live transition/drive dribble frames (bringup / play), ball-handler must NEVER reach < 5.5m
          // of the rim with 0 defenders ahead and then slow < 2.5 m/s or reverse away from the basket to wait for a teammate!
          if (
            (fr.phase === 'bringup' || fr.phase === 'play') &&
            fr.ball.mode === 'dribble' &&
            fr.ball.carrierTeam === offTeamSide &&
            fr.ball.carrierSlot !== undefined &&
            pos.isRimFinish
          ) {
            const cIdx = (fr.ball.carrierTeam === 'home' ? 0 : 5) + fr.ball.carrierSlot;
            const carrier = fr.players[cIdx];
            if (carrier) {
              const distHoop = distanceToHoopMeters(carrier.x, carrier.z, pos.offenseIsHome);
              let defsAhead = 0;
              for (const p of fr.players) {
                if (p.teamSide === carrier.teamSide) continue;
                if (pos.offSign * (p.x - carrier.x) > 0.35) defsAhead += 1;
              }
              if (carrier.speed >= 3.0) carrierHadRunningSpeed = true;
              if (distHoop < 5.5 && defsAhead === 0) {
                const toHoopX = hoopX - carrier.x;
                const toHoopZ = -carrier.z;
                const toHoopLen = Math.hypot(toHoopX, toHoopZ) || 1;
                const towardHoopVel =
                  (carrier.vx * toHoopX + carrier.vz * toHoopZ) / toHoopLen;
                // Flag if reversing away from basket (< -0.5 m/s) OR slowing down < 2.5 m/s after running
                const isReversing = towardHoopVel < -0.5;
                const isSlowingStall = carrierHadRunningSpeed && carrier.speed < 2.5;
                if (isReversing || isSlowingStall) {
                  openLaneConsecutiveBadTicks += 1;
                  if (openLaneConsecutiveBadTicks >= 3) {
                    openLaneStallViolations += 1;
                    if (openLaneSamples.length < 10) {
                      openLaneSamples.push(
                        `${homeId}v${awayId} EV#${pos.eventIndex} play=${pos.playCall} trans=${pos.transitionType} f${fIdx}/${frames.length} phase=${fr.phase} beat=${fr.activeBeatLabel ?? ''} dist=${distHoop.toFixed(2)}m spd=${carrier.speed.toFixed(2)} toward=${towardHoopVel.toFixed(2)} carrier=${carrier.name} isActor=${carrier.slotIndex === pos.actorSlot && carrier.teamSide === pos.actorTeam}`
                      );
                    }
                  }
                } else {
                  openLaneConsecutiveBadTicks = 0;
                }
              } else {
                openLaneConsecutiveBadTicks = 0;
              }
            }
          } else {
            openLaneConsecutiveBadTicks = 0;
          }
        }
      }
    }

    expect(totalAuditErrors).toBe(0);
    expect(uncontestedSamples).toEqual([]);
    expect(uncontestedFadeawayFrames).toBe(0);
    expect(totalDribbleFramesChecked).toBeGreaterThan(15_000);
    expect(maxDribbleYawRateRadPerSec).toBeLessThanOrEqual(7.0);
    expect(dribbleYawTwitchWindows).toBe(0);
    expect(fastBreakStallFlags).toBe(0);
    expect(openLaneSamples).toEqual([]);
    expect(openLaneStallViolations).toBe(0);

    // Log metrics for benchmark visibility
    const avgCompileMs =
      compileTimesMs.reduce((a, b) => a + b, 0) / Math.max(1, compileTimesMs.length);
    console.info(
      `[60Hz NBA Realism Audit] games=${matchups.length} avgCompileMs=${avgCompileMs.toFixed(1)}ms ` +
        `fadeawayFrames=${totalFadeawayFrames} (uncontested=${uncontestedFadeawayFrames}) ` +
        `dribbleFrames=${totalDribbleFramesChecked} maxYawRate=${maxDribbleYawRateRadPerSec.toFixed(2)}rad/s ` +
        `twitchWindows=${dribbleYawTwitchWindows} openLaneStalls=${openLaneStallViolations}`
    );
  });
});

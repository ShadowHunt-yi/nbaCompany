import { beforeAll, describe, expect, it } from 'vitest';
import { createInitialLeagueState } from '@/data/initialLeague';
import { auditSpatialMatchTimeline } from '@/engine/engineAuditLog';
import { ensureRapierReady } from '@/engine/rapierPhysicsWorld';
import { simulateFullGame } from '@/engine/simEngine';
import {
  compileSpatialMatch,
  type SpatialCalloutCue,
  type SpatialMatchTimeline,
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

const DEAD_BALL_BANNER_RE =
  /死球停表|裁判鸣哨|交球发球|交球恢复|边线交球|中圈高抛跳球|官方死球换人|开节 · 裁判|🔄 换人/;

function isDeadBallBannerCue(cue: SpatialCalloutCue): boolean {
  return DEAD_BALL_BANNER_RE.test(cue.text);
}

/** Replicate SimCastCourt3D.tsx active-callout consumption: latest cue fired at <= timeSec */
function getActiveCueAtTime(
  cues: readonly SpatialCalloutCue[],
  timeSec: number
): SpatialCalloutCue | null {
  let active: SpatialCalloutCue | null = null;
  for (let i = 0; i < cues.length; i++) {
    if (cues[i].timeSec <= timeSec + 1e-6) {
      active = cues[i];
    }
  }
  return active;
}

function getMaxClusterSize(
  pts: ReadonlyArray<{ x: number; z: number }>,
  radiusMeters: number
): number {
  let maxCluster = 0;
  for (let i = 0; i < pts.length; i++) {
    let count = 0;
    for (let j = 0; j < pts.length; j++) {
      if (Math.hypot(pts[i].x - pts[j].x, pts[i].z - pts[j].z) <= radiusMeters) {
        count++;
      }
    }
    if (count > maxCluster) maxCluster = count;
  }
  return maxCluster;
}

interface CompiledMatchFixture {
  label: string;
  spatial: SpatialMatchTimeline;
}

describe('1x NBA Broadcast Polish Fixes (Full 48-Minute 60Hz Verification)', () => {
  const fixtures: CompiledMatchFixture[] = [];

  beforeAll(async () => {
    const rapier = await ensureRapierReady();
    expect(rapier).not.toBeNull();

    const league = createInitialLeagueState('BOS');
    const matchups: Array<[string, string, number]> = [
      ['BOS', 'CHI', 20260418],
      ['LAL', 'DEN', 601201],
      ['GSW', 'DAL', 601299],
    ];

    for (const [homeId, awayId, seed] of matchups) {
      const home = league.teams[homeId];
      const away = league.teams[awayId];
      const homeRoster = Object.values(league.players).filter((p) => p.teamId === homeId);
      const awayRoster = Object.values(league.players).filter((p) => p.teamId === awayId);
      const sim = simulateFullGame(
        `nba-1x-polish-${homeId}-${awayId}-${seed}`,
        home,
        away,
        homeRoster,
        awayRoster,
        seed
      );
      fixtures.push({
        label: `${homeId}v${awayId}`,
        spatial: compileSpatialMatch(sim, homeId, resolveRealProfile),
      });
    }
  });

  it('Fix #1: zero dead-ball/officiating callout cues remain active during release or live drive-or-shot frames', () => {
    let totalReleaseFrames = 0;
    let deadBallCuesExpired = 0;
    const violations: string[] = [];

    for (const { label, spatial } of fixtures) {
      for (const pos of spatial.possessions) {
        // Cues must be monotonically non-decreasing in timeSec
        for (let ci = 1; ci < pos.cues.length; ci++) {
          if (pos.cues[ci].timeSec < pos.cues[ci - 1].timeSec - 1e-6) {
            violations.push(
              `${label} EV#${pos.eventIndex} cue out-of-order: ${pos.cues[ci - 1].timeSec} -> ${pos.cues[ci].timeSec}`
            );
          }
        }

        // Dead-ball cues on live field-goal possessions must declare explicit expiry before shot release
        if (!pos.isFreeThrow && !pos.isInjury && pos.tReleaseSec !== null) {
          for (const cue of pos.cues) {
            if (isDeadBallBannerCue(cue)) {
              deadBallCuesExpired += 1;
              if (
                cue.endSec === undefined ||
                cue.durationSec === undefined ||
                cue.endSec > pos.tReleaseSec + 1e-6
              ) {
                violations.push(
                  `${label} EV#${pos.eventIndex} dead-ball cue "${cue.text}" missing/late expiry endSec=${cue.endSec} release=${pos.tReleaseSec}`
                );
              }
            }
          }
        }

        for (const fr of pos.frames) {
          if (fr.phase === 'release') {
            totalReleaseFrames += 1;
            const activeCue = getActiveCueAtTime(pos.cues, fr.timeSec);
            if (activeCue && isDeadBallBannerCue(activeCue)) {
              violations.push(
                `${label} EV#${pos.eventIndex} release@${fr.timeSec.toFixed(2)}s still shows "${activeCue.text}"`
              );
            }
          } else if (fr.phase === 'drive-or-shot' && !pos.isFreeThrow && !pos.isInjury) {
            const activeCue = getActiveCueAtTime(pos.cues, fr.timeSec);
            if (activeCue && isDeadBallBannerCue(activeCue)) {
              violations.push(
                `${label} EV#${pos.eventIndex} drive-or-shot@${fr.timeSec.toFixed(2)}s still shows "${activeCue.text}"`
              );
            }
          }
        }
      }
    }

    expect(totalReleaseFrames).toBeGreaterThan(200);
    expect(deadBallCuesExpired).toBeGreaterThan(10);
    expect(violations).toEqual([]);
  });

  it('Fix #2: zero defenders execute block-load or block-swat beyond real NBA contest range across entire 48-minute 60Hz games', () => {
    let totalFramesChecked = 0;
    let totalValidContestFrames = 0;
    const violations: string[] = [];

    for (const { label, spatial } of fixtures) {
      for (const pos of spatial.possessions) {
        const defTeamSide = pos.offenseIsHome ? 'away' : 'home';
        for (let fi = 0; fi < pos.frames.length; fi++) {
          const fr = pos.frames[fi];
          totalFramesChecked += 1;
          const shooter = fr.players.find(
            (p) => p.teamSide === pos.actorTeam && p.slotIndex === pos.actorSlot
          );
          if (!shooter) continue;

          for (const pl of fr.players) {
            if (pl.teamSide !== defTeamSide) continue;
            if (pl.action === 'block-load' || pl.action === 'block-swat') {
              const distToShooter = Math.hypot(pl.x - shooter.x, pl.z - shooter.z);
              if (distToShooter > 3.5) {
                violations.push(
                  `${label} EV#${pos.eventIndex} f${fi} ${pl.name} ${pl.action} at ${distToShooter.toFixed(2)}m (>3.5m)`
                );
              } else if (pl.action === 'block-swat' && distToShooter > 2.6) {
                violations.push(
                  `${label} EV#${pos.eventIndex} f${fi} ${pl.name} block-swat at ${distToShooter.toFixed(2)}m (>2.6m)`
                );
              } else {
                totalValidContestFrames += 1;
              }
            }
          }
        }
      }
    }

    expect(totalFramesChecked).toBeGreaterThan(100_000);
    expect(totalValidContestFrames).toBeGreaterThan(1_000);
    expect(violations).toEqual([]);
  });

  it('Fix #3: opening tip-off possession (ev#0) establishes prompt ball pickup and avoids 4-defender wing clumping', () => {
    const violations: string[] = [];

    for (const { label, spatial } of fixtures) {
      const pos = spatial.possessions[0];
      expect(pos).toBeDefined();
      expect(pos.eventIndex).toBe(0);
      const offTeamSide = pos.offenseIsHome ? 'home' : 'away';
      const defTeamSide = pos.offenseIsHome ? 'away' : 'home';

      const firstLiveCarrierFrame = pos.frames.find(
        (fr) =>
          fr.phase !== 'officiating' &&
          (fr.ball.mode === 'dribble' || fr.ball.mode === 'hold') &&
          fr.ball.carrierTeam === offTeamSide
      );
      const pickupSec = firstLiveCarrierFrame?.timeSec ?? Infinity;
      if (pickupSec > 0.85) {
        violations.push(`${label} EV#0 late tip-off ball pickup: ${pickupSec.toFixed(3)}s (>0.85s)`);
      }

      const checkStartSec = Math.min(pos.tPlayEndSec, pos.tInboundEndSec + 0.35);
      const checkEndSec = Math.max(checkStartSec, pos.tPlayEndSec);
      let clumpTicks = 0;
      let checkedTicks = 0;
      let maxDefZSpan = 0;
      for (const fr of pos.frames) {
        if (fr.timeSec < checkStartSec || fr.timeSec > checkEndSec) continue;
        checkedTicks += 1;
        const defs = fr.players.filter((p) => p.teamSide === defTeamSide);
        if (getMaxClusterSize(defs, 2.35) >= 4) {
          clumpTicks += 1;
        }
        const zs = defs.map((d) => d.z);
        const span = Math.max(...zs) - Math.min(...zs);
        if (span > maxDefZSpan) maxDefZSpan = span;
      }

      if (clumpTicks > Math.max(2, Math.floor(checkedTicks * 0.1))) {
        violations.push(`${label} EV#0 4-defender wing clumping: ${clumpTicks}/${checkedTicks} ticks`);
      }
      if (checkedTicks > 0 && maxDefZSpan < 4.5) {
        violations.push(`${label} EV#0 narrow defender spread: maxZSpan=${maxDefZSpan.toFixed(2)}m`);
      }
    }

    expect(violations).toEqual([]);
  });

  it('Fix #4: 2nd-chance / OREB kickout possessions maintain crisp 5-out offensive teammate spacing without elbow clumping', () => {
    let orebCount = 0;
    const violations: string[] = [];
    const prolongedThresholdTicks = Math.round(0.30 * 60); // >= 0.30s sustained 3-player clump within < 1.8m

    for (const { label, spatial } of fixtures) {
      for (const pos of spatial.possessions) {
        const isSecondChance =
          pos.playCall === 'second-chance' || pos.transitionType === 'after-oreb';
        if (!isSecondChance || pos.isFreeThrow || pos.isInjury) continue;
        orebCount += 1;

        const offTeamSide = pos.offenseIsHome ? 'home' : 'away';
        const startCheckSec = Math.min(pos.tImpactSec, 0.55);
        const endCheckSec = pos.tReleaseSec ?? pos.tImpactSec;
        let consecutiveClumpTicks = 0;
        let maxConsecutiveClumpTicks = 0;

        for (const fr of pos.frames) {
          if (fr.timeSec < startCheckSec || fr.timeSec > endCheckSec) continue;
          const offPlayers = fr.players.filter((p) => p.teamSide === offTeamSide);
          if (getMaxClusterSize(offPlayers, 1.8) >= 3) {
            consecutiveClumpTicks += 1;
            if (consecutiveClumpTicks > maxConsecutiveClumpTicks) {
              maxConsecutiveClumpTicks = consecutiveClumpTicks;
            }
          } else {
            consecutiveClumpTicks = 0;
          }
        }

        if (maxConsecutiveClumpTicks >= prolongedThresholdTicks) {
          violations.push(
            `${label} EV#${pos.eventIndex} prolonged 3-off elbow clump=${maxConsecutiveClumpTicks} ticks`
          );
        }

        // At release / play end, non-involved offensive teammates must be cleanly spaced
        const evalSec = pos.tReleaseSec ?? pos.tPlayEndSec;
        if (evalSec >= 0.95) {
          const evalFrame =
            pos.frames.find((f) => f.timeSec >= evalSec - 1e-4) ??
            pos.frames[Math.max(0, pos.frames.length - 1)];
          if (evalFrame) {
            const nonInvolvedOff = evalFrame.players.filter(
              (p) =>
                p.teamSide === offTeamSide &&
                !(p.slotIndex === pos.actorSlot && p.teamSide === pos.actorTeam) &&
                !(p.slotIndex === pos.handlerSlot && p.teamSide === pos.handlerTeam)
            );
            let minNonInvolvedDist = Infinity;
            for (let i = 0; i < nonInvolvedOff.length; i++) {
              for (let j = i + 1; j < nonInvolvedOff.length; j++) {
                const d = Math.hypot(
                  nonInvolvedOff[i].x - nonInvolvedOff[j].x,
                  nonInvolvedOff[i].z - nonInvolvedOff[j].z
                );
                if (d < minNonInvolvedDist) minNonInvolvedDist = d;
              }
            }
            if (nonInvolvedOff.length >= 2 && minNonInvolvedDist < 2.4) {
              violations.push(
                `${label} EV#${pos.eventIndex} tight non-involved spacing=${minNonInvolvedDist.toFixed(2)}m`
              );
            }
          }
        }
      }
    }

    expect(orebCount).toBeGreaterThan(20);
    expect(violations).toEqual([]);
  });

  it('Gate 5: all 24 engineAuditLog hard gates pass with 0 errors across every compiled 60Hz game', () => {
    for (const { spatial } of fixtures) {
      const audit = auditSpatialMatchTimeline(spatial);
      const errors = audit.anomalies.filter((a) => a.severity === 'error');
      expect(errors).toEqual([]);
      expect(audit.teleportCount).toBe(0);
      expect(audit.shotCoveragePct).toBe(100);
    }
  });
});

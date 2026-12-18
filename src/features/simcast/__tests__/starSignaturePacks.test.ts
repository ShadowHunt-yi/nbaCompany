import { describe, expect, it } from 'vitest';
import {
  ARCHETYPE_SIGNATURE_PACKS,
  CELEBRATION_SIGNATURES,
  FRUSTRATION_SIGNATURES,
  SUPERSTAR_SIGNATURE_PACKS,
  applyStarSignaturePoseModulation,
  listArchetypeSignaturePackIds,
  listStarSignaturePackIds,
  resolveStarShotTiming,
  resolveStarSignaturePack,
  type CelebrationStyleId,
  type FrustrationStyleId,
  type StarSignatureArchetypeId,
  type StarSignaturePack,
} from '../starSignaturePacks';
import {
  resolvePlayerMotionPackage,
  resolveSignaturePackBundle,
  resolveSignatureProfile,
} from '../signatureProfiles';
import {
  auditPoseAnatomyBounds,
  createZeroPose,
  resetPose,
  type BasketballAction,
  type RigPose,
} from '../rigPoseTypes';
import { evaluateBasketballPose } from '../proceduralAnimEngine';

const REQUIRED_SUPERSTARS = [
  'Stephen Curry',
  'Kevin Durant',
  'LeBron James',
  'Luka Dončić',
  'Kyrie Irving',
  'Giannis Antetokounmpo',
  'Nikola Jokić',
  'Victor Wembanyama',
  'Michael Jordan',
  'Kobe Bryant',
  'James Harden',
  'Anthony Edwards',
  'Shai Gilgeous-Alexander',
  'Jayson Tatum',
  'Dirk Nowitzki',
  'Kawhi Leonard',
] as const;

const REQUIRED_ARCHETYPES: readonly StarSignatureArchetypeId[] = [
  'guard-sniper',
  'wing-slasher',
  'two-way-stopper',
  'point-forward',
  'post-big',
] as const;

const AUDIT_ACTIONS: readonly BasketballAction[] = [
  'shoot-jumper',
  'shoot-fadeaway',
  'shoot-stepback',
  'dribble-crossover',
  'dribble-hesi',
  'layup-eurostep',
  'layup-scoop',
  'dunk-tomahawk',
  'dunk-twohand',
  'defense-slide',
  'block-swat',
  'celebrate',
  'foul-call',
  'stumble',
] as const;

function assertValidFingers10(f: Float32Array, label: string): void {
  expect(f.length).toBe(10);
  for (let i = 0; i < 10; i++) {
    expect(Number.isFinite(f[i]), `${label} finger[${i}] must be finite`).toBe(true);
    expect(f[i], `${label} finger[${i}] >= -0.45`).toBeGreaterThanOrEqual(-0.45 - 1e-5);
    expect(f[i], `${label} finger[${i}] <= 1.35`).toBeLessThanOrEqual(1.35 + 1e-5);
  }
}

function l1DistanceFingers(a: Float32Array, b: Float32Array): number {
  let sum = 0;
  for (let i = 0; i < 10; i++) {
    sum += Math.abs(a[i] - b[i]);
  }
  return sum;
}

describe('M4a: 7-Category Superstar Signature Motion Packs (starSignaturePacks)', () => {
  it('resolves all 16 marquee superstars and 5 deterministic archetype fallbacks with full 7-category payloads', () => {
    expect(listStarSignaturePackIds().length).toBeGreaterThanOrEqual(16);
    expect(listArchetypeSignaturePackIds()).toEqual(REQUIRED_ARCHETYPES);

    // Verify every marquee superstar resolves cleanly (including diacritics & hyphenated names)
    for (const name of REQUIRED_SUPERSTARS) {
      const pack = resolveStarSignaturePack(name);
      expect(pack.isSuperstar, `${name} should resolve as superstar`).toBe(true);
      expect(pack.shot.dipSec).toBeGreaterThan(0.05);
      expect(pack.shot.riseSec).toBeGreaterThan(0.15);
      expect(pack.shot.apexHangSec).toBeGreaterThan(0.03);
      expect(pack.dribble.crossSnapMult).toBeGreaterThan(0.6);
      expect(['left', 'right', 'two-foot']).toContain(pack.layup.takeoffFoot);
      expect(['left', 'right', 'two-foot']).toContain(pack.dunk.takeoffFoot);
      expect(pack.defense.activeHandHeight).toBeGreaterThan(0);
      expect(CELEBRATION_SIGNATURES[pack.celebration.style]).toBe(pack.celebration);
      expect(FRUSTRATION_SIGNATURES[pack.frustration.style]).toBe(pack.frustration);
    }

    // Verify all 5 deterministic archetype fallbacks resolve by position, ratings, or direct ID
    expect(resolveStarSignaturePack('Unknown PG', 'PG').archetype).toBe('guard-sniper');
    expect(resolveStarSignaturePack('Unknown SG', 'SG').archetype).toBe('wing-slasher');
    expect(resolveStarSignaturePack('Unknown SF', 'SF').archetype).toBe('two-way-stopper');
    expect(resolveStarSignaturePack('Unknown PF', 'PF').archetype).toBe('point-forward');
    expect(resolveStarSignaturePack('Unknown C', 'C').archetype).toBe('post-big');

    // Rating-aware archetype routing overrides position cleanly
    expect(
      resolveStarSignaturePack('Lockdown Guard', 'SG', { defense: 92, threePoint: 74 }).archetype
    ).toBe('two-way-stopper');
    expect(
      resolveStarSignaturePack('Playmaking Forward', 'SF', { playmaking: 89, defense: 75 }).archetype
    ).toBe('point-forward');
    expect(
      resolveStarSignaturePack('Stretch Guard', 'PG', { threePoint: 93, defense: 72 }).archetype
    ).toBe('guard-sniper');

    // Direct archetype ID lookup
    for (const arch of REQUIRED_ARCHETYPES) {
      const p = resolveStarSignaturePack(arch);
      expect(p).toBe(ARCHETYPE_SIGNATURE_PACKS[arch]);
      expect(p.isSuperstar).toBe(false);
    }
  });

  it('passes auditPoseAnatomyBounds with 0 violations and valid 10-finger bounds for all 16 superstars + 5 archetypes across all action categories', () => {
    const allPacks: StarSignaturePack[] = [
      ...Object.values(SUPERSTAR_SIGNATURE_PACKS),
      ...Object.values(ARCHETYPE_SIGNATURE_PACKS),
    ];
    expect(allPacks.length).toBeGreaterThanOrEqual(21);

    const pose: RigPose = createZeroPose();
    const fingers10 = new Float32Array(10);
    const phases = [0.0, 0.25, 0.5, 0.75, 1.0];

    for (const pack of allPacks) {
      const motionPkg = resolvePlayerMotionPackage(pack.displayName, 'SF');
      for (const action of AUDIT_ACTIONS) {
        for (const progress of phases) {
          // Test 1: Modulation directly on zero pose
          resetPose(pose);
          fingers10.fill(0);
          applyStarSignaturePoseModulation(pose, fingers10, {
            pack,
            action,
            progress,
            timeSec: progress * 1.4,
            dribblePhase: progress * Math.PI * 2,
          });
          const zeroViolations = auditPoseAnatomyBounds(pose);
          expect(
            zeroViolations,
            `${pack.id} / ${action} @ ${progress} (zero base) violated bounds: ${JSON.stringify(zeroViolations)}`
          ).toHaveLength(0);
          assertValidFingers10(fingers10, `${pack.id}/${action}@${progress}`);

          // Test 2: Modulation stacked on realistic proceduralAnimEngine pose
          evaluateBasketballPose(
            {
              action,
              phase: progress,
              speed: 4.5,
              stridePhase: progress * Math.PI * 2,
              nowSec: progress * 1.4,
              dribblePhase: progress * Math.PI * 2,
              jumpY: 0,
              slotIndex: 0,
              motionPkg,
              isOffense: true,
            },
            pose
          );
          applyStarSignaturePoseModulation(pose, fingers10, {
            pack,
            action,
            progress,
            timeSec: progress * 1.4,
            dribblePhase: progress * Math.PI * 2,
          });
          const procViolations = auditPoseAnatomyBounds(pose);
          expect(
            procViolations,
            `${pack.id} / ${action} @ ${progress} (procedural base) violated bounds: ${JSON.stringify(procViolations)}`
          ).toHaveLength(0);
          assertValidFingers10(fingers10, `${pack.id}/${action}@${progress} (proc)`);
        }
      }
    }
  });

  it('produces historically faithful shot timing separation (Curry quick 1-motion vs Kobe/MJ 2-motion hang vs Jokic deliberate sling) with zero-GC caching', () => {
    const curry = resolveStarSignaturePack('Stephen Curry');
    const kd = resolveStarSignaturePack('Kevin Durant');
    const jokic = resolveStarSignaturePack('Nikola Jokić');
    const kobe = resolveStarSignaturePack('Kobe Bryant');
    const mj = resolveStarSignaturePack('Michael Jordan');

    const curryT = resolveStarShotTiming(curry, 'shoot-jumper');
    const kdT = resolveStarShotTiming(kd, 'shoot-jumper');
    const jokicT = resolveStarShotTiming(jokic, 'shoot-jumper');
    const kobeT = resolveStarShotTiming(kobe, 'shoot-jumper');
    const mjT = resolveStarShotTiming(mj, 'shoot-jumper');

    // Zero-GC cached reference reuse
    expect(resolveStarShotTiming(curry, 'shoot-jumper')).toBe(curryT);

    // Curry ~0.33s << KD ~0.425s < Jokic ~0.485s < Kobe ~0.505s <= MJ ~0.51s
    expect(curryT.totalShotSec).toBeCloseTo(0.33, 2);
    expect(kobeT.totalShotSec).toBeGreaterThanOrEqual(0.49);
    expect(mjT.totalShotSec).toBeGreaterThanOrEqual(0.50);
    expect(jokicT.totalShotSec).toBeGreaterThanOrEqual(0.47);

    expect(curryT.totalShotSec).toBeLessThan(kdT.totalShotSec);
    expect(kdT.totalShotSec).toBeLessThan(jokicT.totalShotSec);
    expect(curryT.totalShotSec).toBeLessThan(kobeT.totalShotSec - 0.14);
    expect(curryT.apexHangSec).toBeLessThan(kobeT.apexHangSec * 0.5);

    // Fadeaway has longer hang than jumper, floater is faster than jumper
    const kobeFade = resolveStarShotTiming(kobe, 'shoot-fadeaway');
    const curryFloater = resolveStarShotTiming(curry, 'shoot-floater');
    expect(kobeFade.apexHangSec).toBeGreaterThan(kobeT.apexHangSec);
    expect(curryFloater.totalShotSec).toBeLessThan(curryT.totalShotSec);
  });

  it('produces strong multi-joint + 10-finger differentiation across Curry, KD, Jokic, Kobe, Giannis, and LeBron', () => {
    const curry = resolveStarSignaturePack('Stephen Curry');
    const kd = resolveStarSignaturePack('Kevin Durant');
    const jokic = resolveStarSignaturePack('Nikola Jokic');
    const kobe = resolveStarSignaturePack('Kobe Bryant');
    const giannis = resolveStarSignaturePack('Giannis Antetokounmpo');
    const lebron = resolveStarSignaturePack('LeBron James');

    // 1. Shooting multi-joint separation: Curry vs KD (> 0.25 rad shoulder/elbow/wrist separation!)
    const poseCurry = createZeroPose();
    const poseKD = createZeroPose();
    const poseJokic = createZeroPose();
    const poseKobe = createZeroPose();
    const fCurry = new Float32Array(10);
    const fKD = new Float32Array(10);
    const fJokic = new Float32Array(10);
    const fKobe = new Float32Array(10);

    applyStarSignaturePoseModulation(poseCurry, fCurry, {
      pack: curry,
      action: 'shoot-jumper',
      progress: 0.58,
    });
    applyStarSignaturePoseModulation(poseKD, fKD, {
      pack: kd,
      action: 'shoot-jumper',
      progress: 0.58,
    });
    applyStarSignaturePoseModulation(poseJokic, fJokic, {
      pack: jokic,
      action: 'shoot-jumper',
      progress: 0.58,
    });
    applyStarSignaturePoseModulation(poseKobe, fKobe, {
      pack: kobe,
      action: 'shoot-fadeaway',
      progress: 0.58,
    });

    const curryVsKdUpperDelta =
      Math.abs(poseCurry.rShoulderX - poseKD.rShoulderX) +
      Math.abs(poseCurry.rElbowX - poseKD.rElbowX) +
      Math.abs(poseCurry.rWristX - poseKD.rWristX);
    expect(curryVsKdUpperDelta).toBeGreaterThan(0.5);
    expect(Math.abs(poseCurry.rShoulderX - poseKD.rShoulderX)).toBeGreaterThan(0.35);

    // KD releases much higher (more negative rShoulderX) than Curry's quick low chest flick
    expect(poseKD.rShoulderX).toBeLessThan(poseCurry.rShoulderX - 0.35);

    // Jokic sling elbow flare vs KD tight elbow tuck + one-leg lift separation
    expect(poseJokic.rShoulderZ).toBeGreaterThan(poseKD.rShoulderZ + 0.25);
    expect(poseJokic.rKneeX).toBeGreaterThan(poseCurry.rKneeX + 0.4);

    // Kobe fadeaway leans farther back than Curry jumper
    expect(poseKobe.spinePitch).toBeLessThan(poseCurry.spinePitch - 0.15);

    // Curry's gooseneck index snap is sharper than Jokic's soft catapult push
    expect(fCurry[6]).toBeGreaterThan(fJokic[6] + 0.15);

    // 2. Dunk & Layup separation: Giannis & LeBron vs Jokic
    const poseGiannisDunk = createZeroPose();
    const poseLeBronDunk = createZeroPose();
    const poseJokicDunk = createZeroPose();
    applyStarSignaturePoseModulation(poseGiannisDunk, null, {
      pack: giannis,
      action: 'dunk-tomahawk',
      progress: 0.44,
    });
    applyStarSignaturePoseModulation(poseLeBronDunk, null, {
      pack: lebron,
      action: 'dunk-tomahawk',
      progress: 0.44,
    });
    applyStarSignaturePoseModulation(poseJokicDunk, null, {
      pack: jokic,
      action: 'dunk-tomahawk',
      progress: 0.44,
    });

    // Giannis & LeBron cock back far harder and flare off-arm wider than Jokic
    expect(poseLeBronDunk.rShoulderX).toBeLessThan(poseJokicDunk.rShoulderX - 0.15);
    expect(poseGiannisDunk.lShoulderZ).toBeLessThan(poseJokicDunk.lShoulderZ - 0.12);

    // 3. Defense separation: Giannis vs Curry active hand contest & stance width
    const poseGiannisDef = createZeroPose();
    const poseCurryDef = createZeroPose();
    applyStarSignaturePoseModulation(poseGiannisDef, null, {
      pack: giannis,
      action: 'defense-slide',
      progress: 0.5,
      timeSec: 0.3,
    });
    applyStarSignaturePoseModulation(poseCurryDef, null, {
      pack: curry,
      action: 'defense-slide',
      progress: 0.5,
      timeSec: 0.3,
    });
    expect(poseGiannisDef.rShoulderX).toBeLessThan(poseCurryDef.rShoulderX - 0.15);
    expect(poseGiannisDef.rHipZ).toBeGreaterThan(poseCurryDef.rHipZ + 0.05);
  });

  it('articulates distinct 10-finger celebration gestures (night-night vs three-goggles vs flex-roar vs silencer vs point-sky) and all 4 frustration styles', () => {
    const allCelebs: CelebrationStyleId[] = [
      'night-night',
      'silencer',
      'shimmy',
      'three-goggles',
      'ice-in-veins',
      'flex-roar',
      'bow-arrow',
      'point-sky',
    ];
    const basePack = resolveStarSignaturePack('Stephen Curry');
    const fingerSnapshots = new Map<CelebrationStyleId, Float32Array>();
    const poseSnapshots = new Map<CelebrationStyleId, RigPose>();

    for (const style of allCelebs) {
      const p = createZeroPose();
      const f = new Float32Array(10);
      applyStarSignaturePoseModulation(p, f, {
        pack: basePack,
        action: 'celebrate',
        progress: 0.55,
        timeSec: 0.5 / CELEBRATION_SIGNATURES[style].cadenceHz,
        celebrationOverride: style,
      });
      expect(auditPoseAnatomyBounds(p)).toHaveLength(0);
      assertValidFingers10(f, `celebrate:${style}`);
      fingerSnapshots.set(style, f);
      poseSnapshots.set(style, p);
    }

    // Night-Night: both palms pressed flat near cheek (all 10 fingers near 0, cheek head tilt!)
    const fNight = fingerSnapshots.get('night-night')!;
    const pNight = poseSnapshots.get('night-night')!;
    for (let i = 0; i < 10; i++) {
      expect(Math.abs(fNight[i])).toBeLessThan(0.18);
    }
    expect(pNight.headYaw).toBeGreaterThan(0.2);

    // Three-Goggles: thumb + index curled into O-ring (> 0.80) while middle/ring/pinky extended (< -0.15)!
    const fGoggles = fingerSnapshots.get('three-goggles')!;
    expect(fGoggles[0]).toBeGreaterThan(0.8); // L_Thumb curled
    expect(fGoggles[1]).toBeGreaterThan(0.9); // L_Index curled
    expect(fGoggles[2]).toBeLessThan(-0.15); // L_Middle extended
    expect(fGoggles[3]).toBeLessThan(-0.15); // L_Ring extended
    expect(fGoggles[4]).toBeLessThan(-0.12); // L_Pinky extended
    expect(fGoggles[5]).toBeGreaterThan(0.8); // R_Thumb curled
    expect(fGoggles[6]).toBeGreaterThan(0.9); // R_Index curled
    expect(fGoggles[7]).toBeLessThan(-0.15); // R_Middle extended

    // Flex-Roar: all 10 fingers clenched tightly into fists (> 1.05) + puffed chest!
    const fFlex = fingerSnapshots.get('flex-roar')!;
    const pFlex = poseSnapshots.get('flex-roar')!;
    for (let i = 0; i < 10; i++) {
      expect(fFlex[i]).toBeGreaterThan(1.05);
    }
    expect(pFlex.spinePitch).toBeLessThan(-0.18);

    // Strong pairwise 10-finger separation between night-night, three-goggles, and flex-roar
    expect(l1DistanceFingers(fNight, fGoggles)).toBeGreaterThan(4.0);
    expect(l1DistanceFingers(fNight, fFlex)).toBeGreaterThan(9.0);
    expect(l1DistanceFingers(fGoggles, fFlex)).toBeGreaterThan(6.5);

    // Point-Sky: right index extended pointing up (< -0.25) while middle/ring/pinky curled (> 0.95)
    const fPoint = fingerSnapshots.get('point-sky')!;
    const pPoint = poseSnapshots.get('point-sky')!;
    expect(fPoint[6]).toBeLessThan(-0.25);
    expect(fPoint[7]).toBeGreaterThan(0.95);
    expect(pPoint.rShoulderX).toBeLessThan(-2.7);

    // Frustration styles: verify all 4, specifically palms-up-ref (supinated forearms + flat open 10 fingers + upturned head!)
    const allFrust: FrustrationStyleId[] = [
      'palms-up-ref',
      'hands-on-hips',
      'head-shake-clap',
      'towel-drop',
    ];
    const frustFingers = new Map<FrustrationStyleId, Float32Array>();
    const frustPoses = new Map<FrustrationStyleId, RigPose>();

    for (const style of allFrust) {
      const p = createZeroPose();
      const f = new Float32Array(10);
      applyStarSignaturePoseModulation(p, f, {
        pack: basePack,
        action: 'foul-call',
        progress: 0.72,
        timeSec: 0.45,
        frustrationOverride: style,
      });
      expect(auditPoseAnatomyBounds(p)).toHaveLength(0);
      assertValidFingers10(f, `frustration:${style}`);
      frustFingers.set(style, f);
      frustPoses.set(style, p);
    }

    const pPalms = frustPoses.get('palms-up-ref')!;
    const fPalms = frustFingers.get('palms-up-ref')!;
    expect(pPalms.lForearmY).toBeLessThan(-1.0);
    expect(pPalms.rForearmY).toBeGreaterThan(1.0);
    expect(pPalms.headPitch).toBeLessThan(-0.18);
    for (let i = 0; i < 10; i++) {
      expect(fPalms[i]).toBeLessThan(-0.15);
    }

    const pSlump = frustPoses.get('towel-drop')!;
    expect(pSlump.headPitch).toBeGreaterThan(0.2);
    expect(l1DistanceFingers(fPalms, frustFingers.get('towel-drop')!)).toBeGreaterThan(5.0);
  });

  it('maintains 100% backward compatibility with signatureProfiles & motionPackages helper links', () => {
    const profile = resolveSignatureProfile('Stephen Curry', 'PG');
    const motionPkg = resolvePlayerMotionPackage('Stephen Curry', 'PG');
    const bundle = resolveSignaturePackBundle('Stephen Curry', 'PG');

    expect(profile.id).toBe('stephen curry');
    expect(motionPkg.shotBase.id).toBe('quick-one-motion');
    expect(motionPkg.starSignaturePack?.id).toBe('stephen curry');
    expect(bundle.profile).toBe(profile);
    expect(bundle.motionPackage).toBe(motionPkg);
    expect(bundle.starPack.id).toBe('stephen curry');
    expect(bundle.starPack.celebration.style).toBe('night-night');
  });
});

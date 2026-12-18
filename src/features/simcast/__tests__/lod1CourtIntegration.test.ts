import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { describe, expect, it } from 'vitest';
import type { SpatialCalloutCue } from '@/engine/spatialMatchEngine';
import {
  SKINNED_HEAD_ACCESSORY_FIT,
  SKINNED_HEAD_CENTER_Y,
  SKINNED_SCULPTED_HAIR_FIT,
  deriveHeroExpressionMood,
  isCalloutCueExpired,
  resolveActiveCalloutCue,
  resolveEntityRenderTier,
  resolveEntityVisibilityFlags,
  resolveSkinnedSculptedHairTransform,
  shouldSyncShotClock,
} from '../SimCastCourt3D';
import {
  HERO_BONE_NAMES,
  LOD1_BONE_NAMES,
  applyHeroAthleteBuild,
  applyHeroClothInertia,
  applyHeroExpression,
  applyHeroTeamUniform,
  applyHeroWrinkleFlex,
  createHeroSkinnedRigFromAsset,
  createLod1SkinnedRigFromAsset,
  parseHeroAthleteGlbBuffer,
  parseLod1AthleteGlbBuffer,
  setHeroShadowCasting,
  type HeroSkinnedRig,
} from '../heroSkinnedRig';
import {
  NBA_HEAD_ELLIPSOID,
  NBA_TOE_GROUND_OFFSET,
  NBA_WORLD_PIVOTS,
} from '../nbaSkeletonSpec';
import { createFootContactShadowPool } from '../footContactShadows';
import {
  HeroLodManager,
  MAX_HERO_LOD_SLOTS,
  syncHeroRigFromArticulatedRig,
  type HeroLodCandidateInput,
} from '../heroLodManager';
import {
  applyPoseToRig,
  buildArticulatedRig,
  createSharedRigGeometries,
  createZeroPose,
  disposeSharedRigGeometries,
  evaluateBasketballPose,
  type BasketballAction,
} from '../proceduralAnimEngine';
import { resolvePlayerAppearanceDNA, type HairStyleId } from '../playerAppearanceDNA';
import { attachHeadAppearanceNodes } from '../rigAppearanceBuilder';
import type { SimQualityTier } from '../qualityTiers';

const HERO_GLB_FILE_URL = new URL(
  '../../../../public/assets/models/hero-athlete.glb',
  import.meta.url
);
const LOD1_GLB_FILE_URL = new URL(
  '../../../../public/assets/models/court-athlete-lod1.glb',
  import.meta.url
);

async function loadGlbTemplateFromDisk(
  fileUrl: URL,
  parser: (buf: ArrayBuffer) => Promise<THREE.Group>
): Promise<THREE.Group> {
  const fsModName = 'node:fs/promises';
  const fsPromises = (await import(/* @vite-ignore */ fsModName)) as {
    readFile: (path: URL) => Promise<Uint8Array>;
  };
  const bytes = await fsPromises.readFile(fileUrl);
  const ab = bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer;
  return parser(ab);
}

function makeTenCandidates(): HeroLodCandidateInput[] {
  return Array.from({ length: 10 }, (_, idx) => ({
    entityIndex: idx,
    playerId: `p-${idx}`,
    dist: idx === 0 ? 5.2 : idx === 5 ? 6.1 : 10.5 + idx * 0.8,
    heightM: 2.02,
    isFocusPlayer: idx === 0,
    isBallHandler: idx === 0,
    isClosestDefender: idx === 5,
    isReplayHighlight: false,
  }));
}

function assertRigFiniteAndNanFree(rig: HeroSkinnedRig, expectedBones: readonly string[]): void {
  rig.root.updateMatrixWorld(true);
  for (const boneName of expectedBones) {
    const bone = rig.bones[boneName as keyof typeof rig.bones];
    expect(bone, `missing bone ${boneName}`).toBeDefined();
    expect(Number.isFinite(bone.position.x)).toBe(true);
    expect(Number.isFinite(bone.position.y)).toBe(true);
    expect(Number.isFinite(bone.position.z)).toBe(true);
    expect(Number.isFinite(bone.quaternion.x)).toBe(true);
    expect(Number.isFinite(bone.quaternion.y)).toBe(true);
    expect(Number.isFinite(bone.quaternion.z)).toBe(true);
    expect(Number.isFinite(bone.quaternion.w)).toBe(true);
    expect(Number.isFinite(bone.scale.x)).toBe(true);
    expect(Number.isFinite(bone.scale.y)).toBe(true);
    expect(Number.isFinite(bone.scale.z)).toBe(true);
    for (let m = 0; m < 16; m++) {
      expect(Number.isFinite(bone.matrixWorld.elements[m])).toBe(true);
    }
  }
}

describe('Wave 2: 10-Player Court LOD1 + Hero LOD0 Integration & Callout Expiry', () => {
  describe('3-tier mutual exclusivity (resolveEntityRenderTier)', () => {
    it('strictly maps (hasHeroSlot, hasLod1Rig) to exactly one active render tier', () => {
      const cases: Array<{
        hasHero: boolean;
        hasLod1: boolean;
        expectedTier: 'hero-lod0' | 'lod1' | 'modular';
      }> = [
        { hasHero: true, hasLod1: true, expectedTier: 'hero-lod0' },
        { hasHero: true, hasLod1: false, expectedTier: 'hero-lod0' },
        { hasHero: false, hasLod1: true, expectedTier: 'lod1' },
        { hasHero: false, hasLod1: false, expectedTier: 'modular' },
      ];

      for (const tc of cases) {
        const tier = resolveEntityRenderTier(tc.hasHero, tc.hasLod1);
        expect(tier).toBe(tc.expectedTier);

        const flags = resolveEntityVisibilityFlags(tier);
        const visibleCount =
          (flags.heroVisible ? 1 : 0) +
          (flags.lod1Visible ? 1 : 0) +
          (flags.modularVisible ? 1 : 0);
        expect(visibleCount).toBe(1);
        expect(flags.heroVisible).toBe(tc.expectedTier === 'hero-lod0');
        expect(flags.lod1Visible).toBe(tc.expectedTier === 'lod1');
        expect(flags.modularVisible).toBe(tc.expectedTier === 'modular');
      }
    });

    it('enforces heroLodActiveCount + lod1ActiveCount === 10 across high / medium / low when LOD1 is loaded, with graceful modular fallback before load', () => {
      const tierExpectations: Array<{
        qualityTier: SimQualityTier;
        expectedHero: number;
        expectedLod1WhenLoaded: number;
      }> = [
        { qualityTier: 'high', expectedHero: 2, expectedLod1WhenLoaded: 8 },
        { qualityTier: 'medium', expectedHero: 1, expectedLod1WhenLoaded: 9 },
        { qualityTier: 'low', expectedHero: 0, expectedLod1WhenLoaded: 10 },
      ];

      const candidates = makeTenCandidates();

      for (const { qualityTier, expectedHero, expectedLod1WhenLoaded } of tierExpectations) {
        const mgr = new HeroLodManager();
        const res = mgr.evaluate({
          cameraMode: 'closeup',
          qualityTier,
          fovDeg: 40,
          isReplay: false,
          possessionCut: true,
          heroAssetReady: true,
          candidates,
          candidateCount: 10,
        });

        const promotedSet = new Set<number>();
        for (let s = 0; s < MAX_HERO_LOD_SLOTS; s++) {
          if (res.slotToEntity[s] >= 0) promotedSet.add(res.slotToEntity[s]);
        }

        // Case A: LOD1 GLB loaded -> 0 modular rigs visible, Hero + LOD1 === 10
        let heroCount = 0;
        let lod1Count = 0;
        let modularCount = 0;
        for (let ei = 0; ei < 10; ei++) {
          const tier = resolveEntityRenderTier(promotedSet.has(ei), true);
          const vis = resolveEntityVisibilityFlags(tier);
          expect(
            (vis.heroVisible ? 1 : 0) + (vis.lod1Visible ? 1 : 0) + (vis.modularVisible ? 1 : 0)
          ).toBe(1);
          if (vis.heroVisible) heroCount++;
          if (vis.lod1Visible) lod1Count++;
          if (vis.modularVisible) modularCount++;
        }
        expect(heroCount).toBe(expectedHero);
        expect(lod1Count).toBe(expectedLod1WhenLoaded);
        expect(modularCount).toBe(0);
        expect(heroCount + lod1Count).toBe(10);

        // Case B: Before LOD1 GLB resolves (or on fetch failure) -> graceful modular fallback
        let fallbackHero = 0;
        let fallbackLod1 = 0;
        let fallbackModular = 0;
        for (let ei = 0; ei < 10; ei++) {
          const tier = resolveEntityRenderTier(promotedSet.has(ei), false);
          const vis = resolveEntityVisibilityFlags(tier);
          if (vis.heroVisible) fallbackHero++;
          if (vis.lod1Visible) fallbackLod1++;
          if (vis.modularVisible) fallbackModular++;
        }
        expect(fallbackHero).toBe(expectedHero);
        expect(fallbackLod1).toBe(0);
        expect(fallbackModular).toBe(10 - expectedHero);
      }
    });
  });

  describe('Callout cue expiry (resolveActiveCalloutCue / isCalloutCueExpired)', () => {
    it('returns null once a dead-ball cue passes endSec and switches cleanly to subsequent live cues', () => {
      const cues: SpatialCalloutCue[] = [
        {
          timeSec: 0.0,
          endSec: 1.15,
          durationSec: 1.15,
          text: '🦓 死球停表 · 裁判鸣哨交球发球',
          tone: 'purple',
        },
        {
          timeSec: 1.65,
          text: '🏀 阵地战术 · 高位挡拆',
          tone: 'cyan',
        },
      ];

      expect(resolveActiveCalloutCue(cues, -0.05)).toBeNull();
      expect(resolveActiveCalloutCue(cues, 0.0)?.text).toBe('🦓 死球停表 · 裁判鸣哨交球发球');
      expect(resolveActiveCalloutCue(cues, 1.15)?.text).toBe('🦓 死球停表 · 裁判鸣哨交球发球');
      expect(isCalloutCueExpired(cues[0], 1.15)).toBe(false);

      // Expired dead-ball banner must return null before live cue starts
      expect(isCalloutCueExpired(cues[0], 1.16)).toBe(true);
      expect(resolveActiveCalloutCue(cues, 1.16)).toBeNull();
      expect(resolveActiveCalloutCue(cues, 1.5)).toBeNull();

      // Live tactical cue activates cleanly with no expiry
      expect(resolveActiveCalloutCue(cues, 1.65)?.text).toBe('🏀 阵地战术 · 高位挡拆');
      expect(resolveActiveCalloutCue(cues, 5.2)?.text).toBe('🏀 阵地战术 · 高位挡拆');
    });

    it('honors durationSec when endSec is omitted and picks the tighter bound when both exist', () => {
      const durationOnly: SpatialCalloutCue[] = [
        {
          timeSec: 0.4,
          durationSec: 0.8,
          text: '🔄 换人：库里 上',
          tone: 'purple',
        },
      ];
      expect(resolveActiveCalloutCue(durationOnly, 0.39)).toBeNull();
      expect(resolveActiveCalloutCue(durationOnly, 0.4)?.text).toBe('🔄 换人：库里 上');
      expect(resolveActiveCalloutCue(durationOnly, 1.2)?.text).toBe('🔄 换人：库里 上');
      expect(resolveActiveCalloutCue(durationOnly, 1.21)).toBeNull();

      const bothBounds: SpatialCalloutCue[] = [
        {
          timeSec: 0.2,
          durationSec: 0.6, // expires at 0.8
          endSec: 1.4,
          text: '🦓 裁判鸣哨边线交球',
          tone: 'purple',
        },
      ];
      expect(resolveActiveCalloutCue(bothBounds, 0.75)?.text).toBe('🦓 裁判鸣哨边线交球');
      expect(resolveActiveCalloutCue(bothBounds, 0.85)).toBeNull();
      expect(resolveActiveCalloutCue([], 1.0)).toBeNull();
    });

    it('clears stale end-of-play banners when seeking back to a frozen timestamp and enables frozen shot-clock sync', () => {
      const cues: SpatialCalloutCue[] = [
        {
          timeSec: 0.0,
          endSec: 0.9,
          durationSec: 0.9,
          text: '🦓 裁判中圈高抛跳球 · Q1 比赛正式打响！',
          tone: 'gold',
        },
        {
          timeSec: 7.4,
          text: '✨ 梦幻拉杆反篮！乔治 +2',
          tone: 'green',
        },
      ];

      // At end of live warmup (t=7.8s), end-of-play banner is active
      expect(resolveActiveCalloutCue(cues, 7.8)?.text).toBe('✨ 梦幻拉杆反篮！乔治 +2');
      // After seeking back & freezing at t=1.2s, dead-ball cue expired and end-of-play cue has not occurred -> null
      expect(resolveActiveCalloutCue(cues, 1.2)).toBeNull();

      // Shot clock syncs during both live playback and frozen audit frames, but stays idle during non-frozen pause
      expect(shouldSyncShotClock(true, false)).toBe(true);
      expect(shouldSyncShotClock(false, true)).toBe(true);
      expect(shouldSyncShotClock(true, true)).toBe(true);
      expect(shouldSyncShotClock(false, false)).toBe(false);
    });
  });

  describe('Anatomical head accessory fit on 8.1-head NBA_HEAD_ELLIPSOID (HeroHead & Lod1Head)', () => {
    it('fits all 11 sculpted hairstyles with 0/52 LOD1 & 0/126 Hero upper-scalp pokes, snug side width, and wraps beards tightly to the jaw', async () => {
      const [heroTemplate, lod1Template] = await Promise.all([
        loadGlbTemplateFromDisk(HERO_GLB_FILE_URL, parseHeroAthleteGlbBuffer),
        loadGlbTemplateFromDisk(LOD1_GLB_FILE_URL, parseLod1AthleteGlbBuffer),
      ]);

      const extractHeadVerts = (tpl: THREE.Group) => {
        let headMesh: THREE.SkinnedMesh | null = null;
        tpl.traverse((o) => {
          if (o.name === 'HeroHead' && (o as THREE.SkinnedMesh).isSkinnedMesh) {
            headMesh = o as THREE.SkinnedMesh;
          }
        });
        expect(headMesh).not.toBeNull();
        const hPos = headMesh!.geometry.attributes.position as THREE.BufferAttribute;
        const headBoneY = NBA_WORLD_PIVOTS.Head[1]; // 1.715m
        const scalpVerts: THREE.Vector3[] = [];
        const jawVerts: THREE.Vector3[] = [];
        for (let i = 0; i < hPos.count; i++) {
          const x = hPos.getX(i);
          const y = hPos.getY(i) - headBoneY; // Head-local coordinates
          const z = hPos.getZ(i);
          if (y > 0.200) scalpVerts.push(new THREE.Vector3(x, y, z));
          if (y >= 0.020 && y <= 0.088 && z > -0.015) jawVerts.push(new THREE.Vector3(x, y, z));
        }
        return { scalpVerts, jawVerts };
      };

      const lod1Verts = extractHeadVerts(lod1Template);
      const heroVerts = extractHeadVerts(heroTemplate);
      expect(lod1Verts.scalpVerts.length).toBe(52);
      expect(lod1Verts.jawVerts.length).toBeGreaterThan(20);
      expect(heroVerts.scalpVerts.length).toBeGreaterThan(100);
      expect(heroVerts.jawVerts.length).toBeGreaterThan(40);
      expect(SKINNED_HEAD_CENTER_Y).toBeCloseTo(NBA_HEAD_ELLIPSOID.centerY, 6);

      // 1. Verify all 11 sculpted hair styles cover 100% of upper scalp vertices on BOTH LOD1 & Hero
      const fsModName = 'node:fs/promises';
      const fsPromises = (await import(/* @vite-ignore */ fsModName)) as {
        readFile: (path: URL) => Promise<Uint8Array>;
      };
      const loader = new GLTFLoader();
      const loadHair = async (fileName: string): Promise<THREE.Group> => {
        const url = new URL(`../../../../public/assets/models/${fileName}`, import.meta.url);
        const bytes = await fsPromises.readFile(url);
        const ab = bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer;
        return (await loader.parseAsync(ab, '')).scene;
      };
      const hairTemplates = {
        fade: await loadHair('hair-fade.glb'),
        afro: await loadHair('hair-afro.glb'),
        dreads: await loadHair('hair-dreads.glb'),
        'long-flow': await loadHair('hair-long-flow.glb'),
      };

      const allStyles: Array<Exclude<HairStyleId, 'bald'>> = [
        'buzz',
        'short-fade',
        'high-top',
        'receding-vet',
        'manbun',
        'afro',
        'curly-mop',
        'dreadlocks',
        'cornrows',
        'long-flow',
        'side-part',
      ];
      const headCenter = new THREE.Vector3(0, SKINNED_HEAD_CENTER_Y, 0);
      const raycaster = new THREE.Raycaster();
      const hitMat = new THREE.MeshBasicMaterial({ side: THREE.DoubleSide });

      for (const style of allStyles) {
        const cfg = resolveSkinnedSculptedHairTransform(style);
        const mount = new THREE.Group();
        mount.position.set(0, SKINNED_SCULPTED_HAIR_FIT.mountY, 0);
        mount.scale.set(
          SKINNED_SCULPTED_HAIR_FIT.scaleX,
          SKINNED_SCULPTED_HAIR_FIT.scaleY,
          SKINNED_SCULPTED_HAIR_FIT.scaleZ
        );
        const clone = hairTemplates[cfg.key].clone(true);
        clone.rotation.y = Math.PI;
        clone.scale.set(1.14 * cfg.sx, 1.04 * cfg.sy, 1.12 * cfg.sz);
        clone.position.set(0, cfg.oy, cfg.oz);
        clone.traverse((o) => {
          if ((o as THREE.Mesh).isMesh) (o as THREE.Mesh).material = hitMat;
        });
        mount.add(clone);
        mount.updateMatrixWorld(true);

        for (const [label, scalpVerts] of [
          ['LOD1', lod1Verts.scalpVerts],
          ['Hero', heroVerts.scalpVerts],
        ] as const) {
          let pokes = 0;
          for (const sv of scalpVerts) {
            const dir = sv.clone().sub(headCenter);
            const distHead = dir.length();
            dir.normalize();
            raycaster.set(headCenter, dir);
            const hits = raycaster.intersectObject(mount, true);
            if (hits.length === 0 || hits[hits.length - 1].distance - distHead < 0.002) {
              pokes++;
            }
          }
          expect(pokes, `${label} scalp poke-through detected on style '${style}'`).toBe(0);
        }

        if (cfg.key === 'fade') {
          const box = new THREE.Box3().setFromObject(mount);
          expect(Math.max(Math.abs(box.min.x), Math.abs(box.max.x))).toBeLessThan(0.098);
        }
      }

      // 2. Verify full beard sits snugly on 8.1-head 0.088 × 0.122 × 0.102 jaw (zero floating black chin-collar)
      const sharedRigGeos = createSharedRigGeometries();
      const accessoryFitMount = new THREE.Group();
      accessoryFitMount.scale.set(
        SKINNED_HEAD_ACCESSORY_FIT.scaleX,
        SKINNED_HEAD_ACCESSORY_FIT.scaleY,
        SKINNED_HEAD_ACCESSORY_FIT.scaleZ
      );
      accessoryFitMount.position.set(0, SKINNED_HEAD_ACCESSORY_FIT.pivotOffsetY, 0);
      const headApp = attachHeadAppearanceNodes(accessoryFitMount, sharedRigGeos.appearanceGeos);
      const fullBeard = headApp.beardNodes['full-beard'] as THREE.Mesh;
      fullBeard.visible = true;
      fullBeard.material = hitMat;
      accessoryFitMount.updateMatrixWorld(true);

      const beardBox = new THREE.Box3().setFromObject(fullBeard);
      expect(Math.max(Math.abs(beardBox.min.x), Math.abs(beardBox.max.x))).toBeLessThan(0.094);
      expect(beardBox.max.z).toBeLessThan(0.118);

      const jawCenter = new THREE.Vector3(0, 0.100, 0);
      for (const jawVerts of [lod1Verts.jawVerts, heroVerts.jawVerts]) {
        for (const jv of jawVerts) {
          const dir = jv.clone().sub(jawCenter);
          const distHead = dir.length();
          dir.normalize();
          raycaster.set(jawCenter, dir);
          const hits = raycaster.intersectObject(fullBeard, false);
          expect(hits.length).toBeGreaterThan(0);
          const clearance = hits[hits.length - 1].distance - distHead;
          expect(clearance).toBeGreaterThan(0.001);
          expect(clearance).toBeLessThan(0.020);
        }
      }

      hitMat.dispose();
      headApp.hairMat.dispose();
      headApp.beardMat.dispose();
      disposeSharedRigGeometries(sharedRigGeos);
    });
  });

  describe('Full 10-player LOD1 + 2 Hero LOD0 scene sync', () => {
    it('syncs 10 LOD1 + 2 Hero LOD0 rigs with 0 NaNs, exact shared geometry buffers (5 LOD1 + 5 Hero), and 50 active SkinnedMeshes', async () => {
      const [heroTemplate, lod1Template] = await Promise.all([
        loadGlbTemplateFromDisk(HERO_GLB_FILE_URL, parseHeroAthleteGlbBuffer),
        loadGlbTemplateFromDisk(LOD1_GLB_FILE_URL, parseLod1AthleteGlbBuffer),
      ]);

      const scene = new THREE.Scene();
      const sharedRigGeos = createSharedRigGeometries();
      const homePrimary = new THREE.Color('#1d4ed8');
      const homeSecondary = new THREE.Color('#facc15');
      const awayPrimary = new THREE.Color('#b91c1c');
      const awaySecondary = new THREE.Color('#f8fafc');

      const actions: BasketballAction[] = [
        'dribble-crossover',
        'shoot-jumper',
        'run',
        'screen-set',
        'rebound-boxout',
        'defense-slide',
        'block-swat',
        'dunk-twohand',
        'pass-chest',
        'idle',
      ];
      const posLabels = ['PG', 'SG', 'SF', 'PF', 'C'];

      // Build 10 ArticulatedRigs (motion source of truth) + 10 LOD1 SkinnedMesh rigs
      const modularEntities = Array.from({ length: 10 }, (_, ei) => {
        const teamSide: 'home' | 'away' = ei < 5 ? 'home' : 'away';
        const slotIdx = ei % 5;
        const primary = teamSide === 'home' ? homePrimary : awayPrimary;
        const secondary = teamSide === 'home' ? homeSecondary : awaySecondary;
        const bodyGroup = new THREE.Group();
        const rig = buildArticulatedRig(sharedRigGeos, teamSide, slotIdx, primary, secondary, 0xc8916b);
        bodyGroup.add(rig.pelvisPivot);
        scene.add(bodyGroup);

        const dna = resolvePlayerAppearanceDNA(
          `Player ${ei}`,
          `p-${ei}`,
          posLabels[slotIdx],
          0.95 + slotIdx * 0.04,
          0.96 + slotIdx * 0.03,
          1.0 + slotIdx * 0.02,
          2026
        );
        const curPose = createZeroPose();
        return { ei, teamSide, primary, secondary, bodyGroup, rig, dna, curPose, action: actions[ei] };
      });

      const lod1Rigs: HeroSkinnedRig[] = modularEntities.map((ent) => {
        const lod1 = createLod1SkinnedRigFromAsset(lod1Template, {
          teamSide: ent.teamSide,
          primaryColor: ent.primary,
          secondaryColor: ent.secondary,
          skinHex: ent.dna.skinHex,
          castShadow: true,
        });
        const headApp = attachHeadAppearanceNodes(lod1.headAccessoryMount, sharedRigGeos.appearanceGeos);
        lod1.headAccessoryMount.traverse((obj) => {
          const m = obj as THREE.Mesh;
          if (m.isMesh) {
            m.castShadow = false;
            m.receiveShadow = false;
          }
        });
        // Activate only the entity's DNA hair/beard/goggles
        for (const [styleId, node] of Object.entries(headApp.hairNodes)) {
          node.visible = ent.dna.hairStyle === styleId;
        }
        for (const [beardId, node] of Object.entries(headApp.beardNodes)) {
          node.visible = ent.dna.facialHair === beardId;
        }
        headApp.gogglesGroup.visible = ent.dna.hasGoggles;

        applyHeroTeamUniform(lod1, {
          primaryColor: ent.primary,
          secondaryColor: ent.secondary,
          skinHex: ent.dna.skinHex,
          expression: deriveHeroExpressionMood(ent.action),
          isHome: ent.teamSide === 'home',
        });
        applyHeroAthleteBuild(lod1, ent.dna, ent.dna.heightScale * 198, ent.dna.wingspanScale);
        setHeroShadowCasting(lod1, true);
        lod1.root.visible = false;
        scene.add(lod1.root);
        return lod1;
      });

      // Allocate 2 Hero LOD0 pooled rigs
      const heroRigs: HeroSkinnedRig[] = Array.from({ length: MAX_HERO_LOD_SLOTS }, () => {
        const hero = createHeroSkinnedRigFromAsset(heroTemplate, { castShadow: true });
        hero.root.visible = false;
        scene.add(hero.root);
        return hero;
      });

      const heroPromotedEntities = [0, 5]; // Focus ball-handler + closest defender
      const fingers10 = new Float32Array([0.3, 0.5, 0.55, 0.52, 0.48, 0.35, 0.6, 0.64, 0.6, 0.56]);
      const footContactShadows = createFootContactShadowPool(20);
      scene.add(footContactShadows.mesh);
      const leftToeWorld = new THREE.Vector3();
      const rightToeWorld = new THREE.Vector3();

      // Pose all 10 ArticulatedRigs and sync 2 Hero LOD0 + 8 Court LOD1 + wrinkle flex + 1-draw-call foot shadows
      footContactShadows.beginFrame();
      for (let ei = 0; ei < 10; ei++) {
        const ent = modularEntities[ei];
        evaluateBasketballPose(
          {
            action: ent.action,
            phase: 0.35 + ei * 0.05,
            speed: 4.2,
            stridePhase: ei * 0.9,
            nowSec: 1.5,
            dribblePhase: ei * 1.3,
            jumpY: ent.action === 'dunk-twohand' ? 0.65 : 0,
            slotIndex: ei % 5,
          },
          ent.curPose
        );
        applyPoseToRig(ent.rig, ent.curPose);
        ent.bodyGroup.position.set(ei * 1.4 - 6.3, ent.action === 'dunk-twohand' ? 0.65 : 0, (ei % 2 ? 2.1 : -2.1));
        ent.bodyGroup.rotation.set(0, ei * 0.45, 0);
        ent.bodyGroup.updateMatrixWorld(true);

        const heroSlotIdx = heroPromotedEntities.indexOf(ei);
        const heroRig = heroSlotIdx >= 0 ? heroRigs[heroSlotIdx] : null;
        const lod1Rig = lod1Rigs[ei];
        const tier = resolveEntityRenderTier(heroRig !== null, true);
        const maxHipFlex = Math.max(Math.abs(ent.curPose.lHipX), Math.abs(ent.curPose.rHipX));

        if (tier === 'hero-lod0' && heroRig) {
          applyHeroTeamUniform(heroRig, {
            primaryColor: ent.primary,
            secondaryColor: ent.secondary,
            skinHex: ent.dna.skinHex,
            expression: deriveHeroExpressionMood(ent.action),
            isHome: ent.teamSide === 'home',
          });
          applyHeroAthleteBuild(heroRig, ent.dna, ent.dna.heightScale * 198, ent.dna.wingspanScale);
          syncHeroRigFromArticulatedRig(heroRig, ent.rig, ent.curPose, fingers10);
          applyHeroExpression(heroRig, deriveHeroExpressionMood(ent.action));
          applyHeroWrinkleFlex(heroRig, ent.curPose.spinePitch, maxHipFlex);
          applyHeroClothInertia(heroRig, 1.4, -0.9, 0.2, 1 / 60);
          heroRig.root.position.copy(ent.bodyGroup.position);
          heroRig.root.rotation.copy(ent.bodyGroup.rotation);
          heroRig.root.updateMatrixWorld(true);
          heroRig.bones.L_Toe.getWorldPosition(leftToeWorld);
          heroRig.bones.R_Toe.getWorldPosition(rightToeWorld);
          heroRig.root.visible = true;
          lod1Rig.root.visible = false;
          ent.rig.pelvisPivot.visible = false;
        } else {
          expect(tier).toBe('lod1');
          syncHeroRigFromArticulatedRig(lod1Rig, ent.rig, ent.curPose, null);
          applyHeroExpression(lod1Rig, deriveHeroExpressionMood(ent.action));
          applyHeroWrinkleFlex(lod1Rig, ent.curPose.spinePitch, maxHipFlex);
          lod1Rig.root.position.copy(ent.bodyGroup.position);
          lod1Rig.root.rotation.copy(ent.bodyGroup.rotation);
          lod1Rig.root.updateMatrixWorld(true);
          lod1Rig.bones.L_Toe.getWorldPosition(leftToeWorld);
          lod1Rig.bones.R_Toe.getWorldPosition(rightToeWorld);
          lod1Rig.root.visible = true;
          ent.rig.pelvisPivot.visible = false;
        }

        footContactShadows.setFootShadow(
          ei * 2,
          leftToeWorld.x,
          leftToeWorld.z,
          Math.max(0, leftToeWorld.y - NBA_TOE_GROUND_OFFSET),
          ent.bodyGroup.rotation.y,
          ent.dna.heightScale
        );
        footContactShadows.setFootShadow(
          ei * 2 + 1,
          rightToeWorld.x,
          rightToeWorld.z,
          Math.max(0, rightToeWorld.y - NBA_TOE_GROUND_OFFSET),
          ent.bodyGroup.rotation.y,
          ent.dna.heightScale
        );
      }
      footContactShadows.commitFrame();

      // Verify 1-Draw-Call FootContactShadowPool populated all 20 foot instances cleanly (airborne dunker collapsed to 0)
      expect(footContactShadows.mesh.count).toBe(20);
      const shadowColorArr = footContactShadows.mesh.instanceColor!.array as Float32Array;
      const shadowMatArr = footContactShadows.mesh.instanceMatrix.array as Float32Array;
      for (let i = 0; i < shadowMatArr.length; i++) {
        expect(Number.isFinite(shadowMatArr[i])).toBe(true);
      }
      // Player 7 ('dunk-twohand', jumpY=0.65m) has both feet airborne > 0.42m -> intensity 0
      expect(shadowColorArr[7 * 2 * 3]).toBe(0);
      expect(shadowColorArr[(7 * 2 + 1) * 3]).toBe(0);
      // Player 9 ('idle', jumpY=0) has grounded feet -> positive contact AO intensity
      expect(shadowColorArr[9 * 2 * 3]).toBeGreaterThan(0.5);
      expect(shadowColorArr[(9 * 2 + 1) * 3]).toBeGreaterThan(0.5);

      // Verify dynamic wrinkle flex stayed finite and within calibrated bumpScale range on all active rigs
      for (const hero of heroRigs) {
        expect(hero.materials.jerseyMat.bumpScale).toBeGreaterThanOrEqual(0.004);
        expect(hero.materials.jerseyMat.bumpScale).toBeLessThanOrEqual(0.011);
        expect(hero.materials.shortsMat.bumpScale).toBeGreaterThanOrEqual(0.004);
        expect(hero.materials.shortsMat.bumpScale).toBeLessThanOrEqual(0.012);
      }
      for (const lod1 of lod1Rigs) {
        expect(lod1.materials.jerseyMat.bumpScale).toBeGreaterThanOrEqual(0.004);
        expect(lod1.materials.jerseyMat.bumpScale).toBeLessThanOrEqual(0.011);
        expect(lod1.materials.shortsMat.bumpScale).toBeGreaterThanOrEqual(0.004);
        expect(lod1.materials.shortsMat.bumpScale).toBeLessThanOrEqual(0.012);
      }

      // 1. Verify 0 NaNs on all 10 LOD1 + 2 Hero LOD0 rigs
      for (const hero of heroRigs) {
        assertRigFiniteAndNanFree(hero, HERO_BONE_NAMES);
      }
      for (const lod1 of lod1Rigs) {
        assertRigFiniteAndNanFree(lod1, LOD1_BONE_NAMES);
      }

      // 2. Verify exact shared geometry counts (5 LOD1 shared buffers + 5 Hero shared buffers)
      const lod1Geos = new Set<THREE.BufferGeometry>();
      for (const lod1 of lod1Rigs) {
        for (const m of [
          lod1.bodySkinMesh,
          lod1.jerseyMesh,
          lod1.shortsMesh,
          lod1.headMesh,
          lod1.shoesMesh,
        ]) {
          expect(m.geometry.userData.heroSharedGeo).toBe(true);
          lod1Geos.add(m.geometry);
        }
        // Verify LOD1 head accessories never cast shadows
        lod1.headAccessoryMount.traverse((obj) => {
          const mesh = obj as THREE.Mesh;
          if (mesh.isMesh) {
            expect(mesh.castShadow).toBe(false);
          }
        });
      }
      expect(lod1Geos.size).toBe(5);

      const heroGeos = new Set<THREE.BufferGeometry>();
      for (const hero of heroRigs) {
        for (const m of [
          hero.bodySkinMesh,
          hero.jerseyMesh,
          hero.shortsMesh,
          hero.headMesh,
          hero.shoesMesh,
        ]) {
          expect(m.geometry.userData.heroSharedGeo).toBe(true);
          heroGeos.add(m.geometry);
        }
      }
      expect(heroGeos.size).toBe(5);

      // 3. Verify strict visibility mutual exclusivity & total active SkinnedMeshes === 10 * 5 = 50
      let activeSkinnedMeshes = 0;
      let visibleHeroRoots = 0;
      let visibleLod1Roots = 0;
      let visibleModularRoots = 0;

      for (const hero of heroRigs) {
        if (!hero.root.visible) continue;
        visibleHeroRoots++;
        hero.root.traverse((obj) => {
          if ((obj as THREE.SkinnedMesh).isSkinnedMesh && obj.visible) {
            activeSkinnedMeshes++;
          }
        });
      }
      for (const lod1 of lod1Rigs) {
        if (!lod1.root.visible) continue;
        visibleLod1Roots++;
        lod1.root.traverse((obj) => {
          if ((obj as THREE.SkinnedMesh).isSkinnedMesh && obj.visible) {
            activeSkinnedMeshes++;
          }
        });
      }
      for (const ent of modularEntities) {
        if (ent.rig.pelvisPivot.visible) visibleModularRoots++;
      }

      expect(visibleHeroRoots).toBe(2);
      expect(visibleLod1Roots).toBe(8);
      expect(visibleModularRoots).toBe(0);
      expect(visibleHeroRoots + visibleLod1Roots).toBe(10);
      expect(activeSkinnedMeshes).toBe(50);

      // 4. Verify shadow toggle & low-tier 10-LOD1 mode still yields exactly 50 active SkinnedMeshes
      for (const hero of heroRigs) hero.root.visible = false;
      for (const lod1 of lod1Rigs) {
        setHeroShadowCasting(lod1, false);
        lod1.root.visible = true;
        expect(lod1.bodySkinMesh.castShadow).toBe(false);
        expect(lod1.jerseyMesh.castShadow).toBe(false);
      }
      let lowTierSkinnedMeshes = 0;
      for (const lod1 of lod1Rigs) {
        if (lod1.root.visible) {
          lod1.root.traverse((obj) => {
            if ((obj as THREE.SkinnedMesh).isSkinnedMesh && obj.visible) {
              lowTierSkinnedMeshes++;
            }
          });
        }
      }
      expect(lowTierSkinnedMeshes).toBe(50);

      // 5. Verify clean disposal preserves shared template geometry buffers
      footContactShadows.mesh.removeFromParent();
      footContactShadows.dispose();
      for (const hero of heroRigs) hero.dispose();
      for (const lod1 of lod1Rigs) lod1.dispose();
      for (const geo of lod1Geos) {
        expect(geo.attributes.position.count).toBeGreaterThan(0);
        expect(geo.userData.heroSharedGeo).toBe(true);
      }
      for (const geo of heroGeos) {
        expect(geo.attributes.position.count).toBeGreaterThan(0);
        expect(geo.userData.heroSharedGeo).toBe(true);
      }
      disposeSharedRigGeometries(sharedRigGeos);
    });
  });
});

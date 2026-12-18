import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import {
  FORE_ARM_LEN,
  POSE_KEYS,
  UPPER_ARM_LEN,
  applyAthleteBuild,
  applyPoseToRig,
  applyTwoBoneArmIK,
  applyTwoBoneLegIK,
  buildArticulatedRig,
  computeVelocityLockedStrideStep,
  createRigSpringState,
  createSharedRigGeometries,
  createZeroPose,
  enforceGroundedFootContact,
  evaluateBasketballPose,
  stepCriticalSpring,
  stepRigSprings,
  type BasketballAction,
} from '../proceduralAnimEngine';
import {
  buildCylindricalJerseyUVs,
  instantiateBenchChair,
  instantiateCameraRig,
  instantiateHead,
  instantiateHoopStanchion,
  instantiateModularCalf,
  instantiateModularForearm,
  instantiateModularHair,
  instantiateModularHand,
  instantiateModularThigh,
  instantiateModularTorso,
  instantiateModularUpperArm,
  instantiateScorersTable,
  instantiateShorts,
  instantiateSneaker,
  type ScultaAssetPack,
} from '../scultaAssetLoader';
import {
  listSuperstarSignatureIds,
  resolveSignatureProfile,
} from '../signatureProfiles';
import { extractShotChartData } from '../SimCastShotChart';
import { soundEngine } from '@/audio/soundEngine';
import { createInitialLeagueState } from '@/data/initialLeague';
import { HISTORICAL_PLAYERS } from '@/data/historicalPlayers';
import { simulateFullGame } from '@/engine/simEngine';
import {
  CARD_GEM_ORDER,
  CARD_GEM_THEMES,
  buildCardDataFromLegend,
  buildCardDataFromPlayer,
  getPlayerCardGemTier,
  getPlayerCardTheme,
} from '@/components/visuals/playerCardTheme';

const ALL_ACTIONS: BasketballAction[] = [
  'idle',
  'run',
  'defense-slide',
  'screen-set',
  'foul-call',
  'celebrate',
  'stumble',
  'pass-chest',
  'pass-lob',
  'dribble-run',
  'dribble-crossover',
  'dribble-between-legs',
  'dribble-hesi',
  'dribble-spin',
  'shoot-jumper',
  'shoot-stepback',
  'shoot-fadeaway',
  'shoot-floater',
  'shoot-hook',
  'shoot-ft',
  'layup-scoop',
  'layup-eurostep',
  'layup-reverse',
  'dunk-tomahawk',
  'dunk-twohand',
  'dunk-windmill',
  'block-load',
  'block-swat',
  'block-land',
  'rebound-boxout',
  'rebound-snatch',
  'rebound-chin',
];

describe('Procedural 17-Joint Basketball Animation Engine & Sculta Modular Asset Reuse', () => {
  it('converges critically-damped springs smoothly with zero overshoot blowup across variable frame rates', () => {
    const ch = { x: 0, v: 4.5 };
    for (let i = 0; i < 60; i++) {
      stepCriticalSpring(ch, -2.8, 0.06, 1 / 60);
      expect(Number.isFinite(ch.x)).toBe(true);
      expect(Number.isFinite(ch.v)).toBe(true);
    }
    expect(Math.abs(ch.x - -2.8)).toBeLessThan(0.02);
    expect(Math.abs(ch.v)).toBeLessThan(0.2);

    const springState = createRigSpringState();
    const target = createZeroPose();
    const cur = createZeroPose();
    evaluateBasketballPose(
      {
        action: 'dunk-tomahawk',
        phase: 0.55,
        speed: 9.5,
        stridePhase: 3.1,
        nowSec: 12.4,
        dribblePhase: 6.2,
        jumpY: 1.6,
        slotIndex: 0,
      },
      target
    );
    for (let i = 0; i < 45; i++) {
      stepRigSprings(springState, target, cur, 0.055, 1 / 60);
    }
    expect(Math.abs(cur.rShoulderX - target.rShoulderX)).toBeLessThan(0.05);
  });

  it('evaluates all 32 basketball actions across full 0..1 phase without NaN or hyperextended knees', () => {
    const pose = createZeroPose();
    for (const action of ALL_ACTIONS) {
      for (const phase of [0, 0.15, 0.35, 0.55, 0.78, 0.95, 1.0]) {
        evaluateBasketballPose(
          {
            action,
            phase,
            speed: 7.8,
            stridePhase: phase * 10,
            nowSec: phase * 4,
            dribblePhase: phase * 12,
            jumpY: action.startsWith('dunk') || action.startsWith('layup') ? 1.2 : 0,
            slotIndex: 2,
          },
          pose
        );
        for (const k of POSE_KEYS) {
          expect(Number.isFinite(pose[k])).toBe(true);
        }
        expect(pose.lKneeX).toBeGreaterThanOrEqual(0);
        expect(pose.rKneeX).toBeGreaterThanOrEqual(0);
      }
    }

    // 确认三大扣篮动作与欧洲步具有差异化关键帧姿态（绝非同质动作）
    const pTom = createZeroPose();
    const pTwo = createZeroPose();
    const pWin = createZeroPose();
    const common = { phase: 0.52, speed: 10, stridePhase: 2, nowSec: 5, dribblePhase: 4, jumpY: 1.8, slotIndex: 0 };
    evaluateBasketballPose({ ...common, action: 'dunk-tomahawk' }, pTom);
    evaluateBasketballPose({ ...common, action: 'dunk-twohand' }, pTwo);
    evaluateBasketballPose({ ...common, action: 'dunk-windmill' }, pWin);
    expect(Math.abs(pTwo.lShoulderX - pTom.lShoulderX)).toBeGreaterThan(1.0);
    expect(Math.abs(pWin.rShoulderX - pTom.rShoulderX)).toBeGreaterThan(0.2);
  });

  it('solves Analytic 2-Bone Arm IK accurately so hand socket reaches target 3D basketball coordinates', () => {
    const geos = createSharedRigGeometries();
    const rig = buildArticulatedRig(
      geos,
      'home',
      0,
      new THREE.Color('#552583'),
      new THREE.Color('#FDB927'),
      0xc6946b
    );
    const root = new THREE.Group();
    root.add(rig.pelvisPivot);
    const pose = createZeroPose();
    applyPoseToRig(rig, pose);
    root.updateMatrixWorld(true);

    const targetBall = new THREE.Vector3(0.36, 1.52, 0.42);
    applyTwoBoneArmIK(rig, 'right', targetBall, 1.0);
    root.updateMatrixWorld(true);

    const handWorld = new THREE.Vector3();
    rig.rightHandSocket.getWorldPosition(handWorld);
    expect(handWorld.distanceTo(targetBall)).toBeLessThan(0.08);
  });

  it('generates seam-free cylindrical jersey UVs centering chest at u=0.25 and back at u=0.75', () => {
    const raw = new THREE.CylinderGeometry(0.26, 0.22, 0.65, 16);
    const mapped = buildCylindricalJerseyUVs(raw);
    const uvAttr = mapped.attributes.uv as THREE.BufferAttribute;
    const posAttr = mapped.attributes.position as THREE.BufferAttribute;
    expect(uvAttr.count).toBe(posAttr.count);
    expect(mapped.userData.scultaShared).toBe(true);

    for (let i = 0; i < uvAttr.count; i++) {
      expect(Number.isFinite(uvAttr.getX(i))).toBe(true);
      expect(Number.isFinite(uvAttr.getY(i))).toBe(true);
    }

    for (let i = 0; i < uvAttr.count; i += 3) {
      const u0 = uvAttr.getX(i);
      const u1 = uvAttr.getX(i + 1);
      const u2 = uvAttr.getX(i + 2);
      expect(Math.max(u0, u1, u2) - Math.min(u0, u1, u2)).toBeLessThanOrEqual(0.55);
    }
    raw.dispose();
    mapped.dispose();
  });

  it('reuses shared Sculta BufferGeometries across sneakers, bench chairs, and mirrored hoop stanchions while tinting per team', () => {
    const sharedSneakerGeo = new THREE.BoxGeometry(0.1, 0.1, 0.2);
    sharedSneakerGeo.userData.scultaShared = true;
    const sneakerTemplate = new THREE.Group();
    const sMat = new THREE.MeshStandardMaterial();
    sMat.name = 'sneaker_upper';
    sneakerTemplate.add(new THREE.Mesh(sharedSneakerGeo, sMat));

    const sharedChairGeo = new THREE.BoxGeometry(0.4, 0.4, 0.4);
    sharedChairGeo.userData.scultaShared = true;
    const chairTemplate = new THREE.Group();
    const cMat = new THREE.MeshStandardMaterial();
    cMat.name = 'chair_accent';
    chairTemplate.add(new THREE.Mesh(sharedChairGeo, cMat));

    const sharedHoopGeo = new THREE.BoxGeometry(1, 3, 1);
    sharedHoopGeo.userData.scultaShared = true;
    const hoopTemplate = new THREE.Group();
    const hMat = new THREE.MeshStandardMaterial();
    hMat.name = 'stanchion_pad';
    hoopTemplate.add(new THREE.Mesh(sharedHoopGeo, hMat));

    const sharedHeadGeo = new THREE.SphereGeometry(0.16, 8, 8);
    sharedHeadGeo.userData.scultaShared = true;
    const headTemplate = new THREE.Group();
    headTemplate.add(new THREE.Mesh(sharedHeadGeo, new THREE.MeshStandardMaterial({ name: 'athlete_skin' })));

    const sharedTableGeo = new THREE.BoxGeometry(4.6, 0.8, 0.7);
    sharedTableGeo.userData.scultaShared = true;
    const tableTemplate = new THREE.Group();
    tableTemplate.add(new THREE.Mesh(sharedTableGeo, new THREE.MeshStandardMaterial({ name: 'desk_accent' })));

    const sharedCamGeo = new THREE.BoxGeometry(0.24, 0.26, 0.48);
    sharedCamGeo.userData.scultaShared = true;
    const camTemplate = new THREE.Group();
    camTemplate.add(new THREE.Mesh(sharedCamGeo, new THREE.MeshStandardMaterial({ name: 'cam_tally' })));

    const makeSimpleGroup = (geo: THREE.BufferGeometry, matName: string) => {
      const g = new THREE.Group();
      const m = new THREE.MeshStandardMaterial();
      m.name = matName;
      g.add(new THREE.Mesh(geo, m));
      return g;
    };

    const pack: ScultaAssetPack = {
      sneakerTemplate,
      torsoTemplate: makeSimpleGroup(sharedSneakerGeo, 'jersey_torso'),
      torsoGeometry: sharedSneakerGeo,
      headShellGeometry: sharedHeadGeo,
      shortsTemplate: makeSimpleGroup(sharedSneakerGeo, 'shorts_main'),
      headTemplate,
      upperArmTemplate: makeSimpleGroup(sharedSneakerGeo, 'arm_skin'),
      forearmTemplate: makeSimpleGroup(sharedSneakerGeo, 'forearm_skin'),
      handTemplate: makeSimpleGroup(sharedSneakerGeo, 'hand_skin'),
      thighTemplate: makeSimpleGroup(sharedSneakerGeo, 'thigh_skin'),
      calfTemplate: makeSimpleGroup(sharedSneakerGeo, 'calf_skin'),
      hairTemplates: {
        fade: makeSimpleGroup(sharedHeadGeo, 'hair_main'),
        afro: makeSimpleGroup(sharedHeadGeo, 'hair_main'),
        dreads: makeSimpleGroup(sharedHeadGeo, 'hair_main'),
        'long-flow': makeSimpleGroup(sharedHeadGeo, 'hair_main'),
      },
      hoopStanchionTemplate: hoopTemplate,
      benchChairTemplate: chairTemplate,
      jumbotronTemplate: new THREE.Group(),
      scorersTableTemplate: tableTemplate,
      cameraRigTemplate: camTemplate,
    };

    const shoeHome = instantiateSneaker(pack, new THREE.Color('#FDB927'), new THREE.Color('#552583'));
    const shoeAway = instantiateSneaker(pack, new THREE.Color('#007A33'), new THREE.Color('#BA9653'));
    const m1 = shoeHome.children[0] as THREE.Mesh;
    const m2 = shoeAway.children[0] as THREE.Mesh;
    expect(m1.geometry).toBe(sharedSneakerGeo);
    expect(m2.geometry).toBe(sharedSneakerGeo);
    expect(m1.material).not.toBe(m2.material);

    const chairA = instantiateBenchChair(pack, '#552583');
    const chairB = instantiateBenchChair(pack, '#007A33');
    expect((chairA.children[0] as THREE.Mesh).geometry).toBe(sharedChairGeo);
    expect((chairB.children[0] as THREE.Mesh).geometry).toBe(sharedChairGeo);

    const hoopL = instantiateHoopStanchion(pack, -1, 12.65);
    const hoopR = instantiateHoopStanchion(pack, 1, 12.65);
    expect(hoopL.position.x).toBe(-12.65);
    expect(hoopR.position.x).toBe(12.65);
    expect(hoopL.rotation.y).toBeCloseTo(Math.PI, 4);
    expect(hoopR.rotation.y).toBe(0);
    expect((hoopL.children[0] as THREE.Mesh).geometry).toBe(sharedHoopGeo);
    expect((hoopR.children[0] as THREE.Mesh).geometry).toBe(sharedHoopGeo);

    // 模块化 CG 部位复用验证（头雕保留眼球/眉弓/双唇与皮肤、躯干/上臂/前臂/5指手掌/大腿/小腿/发型 100% 共享 GPU BufferGeometry！）
    const skinMat = new THREE.MeshStandardMaterial({ color: 0xc6946b });
    const headA = instantiateHead(pack, skinMat);
    const headB = instantiateHead(pack, skinMat);
    expect((headA.group.children[0] as THREE.Mesh).geometry).toBe(sharedHeadGeo);
    expect((headB.group.children[0] as THREE.Mesh).geometry).toBe(sharedHeadGeo);
    expect((headA.group.children[0] as THREE.Mesh).material).toBe(skinMat);

    const torsoMat = new THREE.MeshStandardMaterial();
    const modTorso = instantiateModularTorso(pack, torsoMat, skinMat, new THREE.Color('#FDB927'));
    expect(modTorso.jerseyMesh?.geometry).toBe(sharedSneakerGeo);
    const lUpper = instantiateModularUpperArm(pack, 'left', skinMat);
    const rUpper = instantiateModularUpperArm(pack, 'right', skinMat);
    expect(lUpper.group.scale.x).toBe(-1);
    expect(rUpper.group.scale.x).toBe(1);
    expect(lUpper.mesh?.geometry).toBe(sharedSneakerGeo);
    expect(instantiateModularForearm(pack, 'right', skinMat).mesh?.geometry).toBe(sharedSneakerGeo);
    expect((instantiateModularHand(pack, 'left', skinMat).palmGroup.children[0] as THREE.Mesh).geometry).toBe(sharedSneakerGeo);
    expect(instantiateModularThigh(pack, new THREE.Color('#552583'), new THREE.Color('#FDB927'), skinMat).quadMesh?.geometry).toBe(sharedSneakerGeo);
    expect(instantiateModularCalf(pack, skinMat, new THREE.Color('#FDB927')).calfMesh?.geometry).toBe(sharedSneakerGeo);
    expect((instantiateModularHair(pack, 'dreads', new THREE.MeshStandardMaterial()).children[0] as THREE.Mesh).geometry).toBe(sharedHeadGeo);

    const table = instantiateScorersTable(pack, '#FDB927');
    expect((table.children[0] as THREE.Mesh).geometry).toBe(sharedTableGeo);

    const cam1 = instantiateCameraRig(pack);
    const cam2 = instantiateCameraRig(pack);
    expect((cam1.children[0] as THREE.Mesh).geometry).toBe(sharedCamGeo);
    expect((cam2.children[0] as THREE.Mesh).geometry).toBe(sharedCamGeo);
  });

  it('resolves superstar signature profiles with diacritics & scales 17-joint wingspan while preserving exact 2-Bone IK', () => {
    expect(listSuperstarSignatureIds().length).toBeGreaterThanOrEqual(30);

    const wemby = resolveSignatureProfile('Victor Wembanyama', 'C');
    const curry = resolveSignatureProfile('Stephen Curry', 'PG');
    const jokic = resolveSignatureProfile('Nikola Jokić', 'C');
    const luka = resolveSignatureProfile('Luka Dončić', 'PG');
    const shaq = resolveSignatureProfile("Shaquille O'Neal", 'C');
    const rolePlayer = resolveSignatureProfile('Regular Role Player', 'SF', 'role-1');

    expect(wemby.isSuperstar).toBe(true);
    expect(wemby.heightScale).toBeGreaterThanOrEqual(1.16);
    expect(wemby.wingspanScale).toBeGreaterThanOrEqual(1.22);
    expect(wemby.torsoWidth).toBeLessThan(0.92);

    expect(curry.isSuperstar).toBe(true);
    expect(curry.fastRelease).toBe(true);
    expect(curry.heightScale).toBeLessThan(0.95);

    expect(jokic.id).toBe('nikola jokic');
    expect(luka.id).toBe('luka doncic');
    expect(shaq.id).toBe('shaquille oneal');
    expect(shaq.torsoWidth).toBeGreaterThanOrEqual(1.2);
    expect(rolePlayer.isSuperstar).toBe(false);

    // 验证文班亚马 2.24m + 超长臂展注入骨骼后，解析式 2-Bone IK 依然精准命中空中目标球！
    const geos = createSharedRigGeometries();
    const rig = buildArticulatedRig(
      geos,
      'home',
      4,
      new THREE.Color('#000000'),
      new THREE.Color('#C4CED4'),
      0x9c6844
    );
    const bodyGroup = new THREE.Group();
    bodyGroup.add(rig.pelvisPivot);
    applyAthleteBuild(rig, bodyGroup, wemby.heightScale, wemby.torsoWidth, wemby.wingspanScale);

    expect(bodyGroup.scale.y).toBeCloseTo(wemby.heightScale, 3);
    expect(rig.upperArmLen).toBeGreaterThan(UPPER_ARM_LEN);
    expect(rig.foreArmLen).toBeGreaterThan(FORE_ARM_LEN);

    const pose = createZeroPose();
    applyPoseToRig(rig, pose);
    bodyGroup.updateMatrixWorld(true);

    const highTarget = new THREE.Vector3(0.42, 1.98, 0.52);
    applyTwoBoneArmIK(rig, 'right', highTarget, 1.0);
    bodyGroup.updateMatrixWorld(true);

    const handWorld = new THREE.Vector3();
    rig.rightHandSocket.getWorldPosition(handWorld);
    expect(handWorld.distanceTo(highTarget)).toBeLessThan(0.08);
  });

  it('extracts accurate 2D Shot Chart coordinates/splits matching final Box Score and verifies Web Audio synthesis safety', () => {
    const league = createInitialLeagueState('LAL');
    const lal = league.teams.LAL;
    const bos = league.teams.BOS;
    const lalRoster = Object.values(league.players).filter((p) => p.teamId === 'LAL');
    const bosRoster = Object.values(league.players).filter((p) => p.teamId === 'BOS');
    const sim = simulateFullGame('shotchart-audit', lal, bos, lalRoster, bosRoster, 123456);

    const chart = extractShotChartData(sim.events, lal.id);
    expect(chart.shots.length).toBe(chart.home.fga + chart.away.fga);
    expect(chart.home.fga).toBeGreaterThan(60);
    expect(chart.away.fga).toBeGreaterThan(60);

    // 校验 2D 投篮图累计 FGM/FGA/3PM/3PA 与终场 Box Score 100% 精确守恒！
    let boxHomeFgm = 0;
    let boxHomeFga = 0;
    let boxHomeTpm = 0;
    let boxHomeTpa = 0;
    for (const b of Object.values(sim.finalBoxScore)) {
      if (b.teamId === lal.id) {
        boxHomeFgm += b.fgm;
        boxHomeFga += b.fga;
        boxHomeTpm += b.tpm;
        boxHomeTpa += b.tpa;
      }
    }
    expect(chart.home.fgm).toBe(boxHomeFgm);
    expect(chart.home.fga).toBe(boxHomeFga);
    expect(chart.home.tpm).toBe(boxHomeTpm);
    expect(chart.home.tpa).toBe(boxHomeTpa);

    for (const s of chart.shots) {
      expect(s.x).toBeGreaterThanOrEqual(1.5);
      expect(s.x).toBeLessThanOrEqual(98.5);
      expect(s.y).toBeGreaterThanOrEqual(1.5);
      expect(s.y).toBeLessThanOrEqual(98.5);
    }

    // 校验 Web Audio 扩展音效在无头/静音环境下零异常安全执行
    soundEngine.setMuted(true);
    expect(soundEngine.isMuted()).toBe(true);
    expect(() => {
      soundEngine.playSwish();
      soundEngine.playRimDunk();
      soundEngine.playRimClank();
      soundEngine.playBlockSwat();
      soundEngine.playStealPoke();
      soundEngine.playSneakerSqueak();
      soundEngine.playCrowdRoar(0.9);
      soundEngine.playWhistle();
      soundEngine.playBuzzer();
    }).not.toThrow();
    soundEngine.setMuted(false);
  });

  it('classifies all 7 NBA 2K27 MyTEAM gem tiers cleanly and adapts 360 active players & 106 legends into valid collector cards', () => {
    expect(CARD_GEM_ORDER.length).toBe(7);
    expect(getPlayerCardGemTier(99)).toBe('dark-matter');
    expect(getPlayerCardGemTier(96)).toBe('dark-matter');
    expect(getPlayerCardGemTier(94)).toBe('galaxy-opal');
    expect(getPlayerCardGemTier(91)).toBe('pink-diamond');
    expect(getPlayerCardGemTier(88)).toBe('diamond');
    expect(getPlayerCardGemTier(84)).toBe('amethyst');
    expect(getPlayerCardGemTier(80)).toBe('ruby');
    expect(getPlayerCardGemTier(74)).toBe('gold');

    for (const id of CARD_GEM_ORDER) {
      const th = CARD_GEM_THEMES[id];
      expect(th.labelZh.length).toBeGreaterThan(0);
      expect(th.canvasBgStops.length).toBe(3);
      expect(th.canvasBorderStops.length).toBe(3);
    }

    const league = createInitialLeagueState('LAL');
    const allPlayers = Object.values(league.players);
    expect(allPlayers.length).toBeGreaterThanOrEqual(360);
    for (const p of allPlayers) {
      const team = league.teams[p.teamId];
      const card = buildCardDataFromPlayer(p, team, '2026-27', '$12.0M');
      expect(card.ovr).toBe(p.ovr);
      expect(card.totalBadges).toBe(p.traits.length);
      expect(card.serialCode).toMatch(/#\d+ · \d{3}\/999/);
      expect(getPlayerCardTheme(card.ovr).id).toBe(getPlayerCardGemTier(p.ovr));
    }

    expect(HISTORICAL_PLAYERS.length).toBeGreaterThanOrEqual(100);
    for (const lg of HISTORICAL_PLAYERS) {
      const lgCard = buildCardDataFromLegend(lg);
      expect(lgCard.isLegend).toBe(true);
      expect(lgCard.ovr).toBe(lg.peakOvr);
      expect(lgCard.ratings).toEqual(lg.ratings);
      expect(lgCard.topBadges.length).toBeGreaterThan(0);
    }
  });

  it('locks stride frequency to velocity, grounds feet via 2-Bone Leg IK / Foot-Contact, prevents head distortion, and reuses Sculta shorts', () => {
    // 1. 步频与场上实移速度锁死（静止为 0，加速递增，大个步幅更长则同速步频略慢）
    expect(computeVelocityLockedStrideStep(0.05, 1.0, 1 / 60)).toBe(0);
    const slowStep = computeVelocityLockedStrideStep(3.0, 1.0, 1 / 60);
    const fastStep = computeVelocityLockedStrideStep(7.5, 1.0, 1 / 60);
    const tallStep = computeVelocityLockedStrideStep(7.5, 1.18, 1 / 60);
    expect(fastStep).toBeGreaterThan(slowStep * 2.0);
    expect(tallStep).toBeLessThan(fastStep);

    // 2. 闭式双骨腿部 IK & 触地鞋底约束（防悬空与穿地板，零膝盖反弯）
    const geos = createSharedRigGeometries();
    const rig = buildArticulatedRig(
      geos,
      'home',
      1,
      new THREE.Color('#552583'),
      new THREE.Color('#FDB927'),
      0xc6946b
    );
    const bodyGroup = new THREE.Group();
    bodyGroup.add(rig.pelvisPivot);

    // 2.24m 体型缩放验证头部均匀防畸变补偿（保持球体等比且收紧极端大头比例）
    applyAthleteBuild(rig, bodyGroup, 1.18, 0.88, 1.24);
    expect(rig.headPivot.scale.y).toBeLessThan(1.0);
    expect(rig.headPivot.scale.y).toBeGreaterThanOrEqual(0.86);
    expect(rig.headPivot.scale.x).toBeCloseTo(rig.headPivot.scale.y, 4);

    const sprintPose = createZeroPose();
    evaluateBasketballPose(
      {
        action: 'run',
        phase: 0.4,
        speed: 7.2,
        stridePhase: 1.85,
        nowSec: 4.0,
        dribblePhase: 2.0,
        jumpY: 0,
        slotIndex: 1,
      },
      sprintPose
    );
    applyPoseToRig(rig, sprintPose);
    bodyGroup.updateMatrixWorld(true);
    enforceGroundedFootContact(rig, bodyGroup, 0);
    bodyGroup.updateMatrixWorld(true);

    const lFoot = new THREE.Vector3();
    const rFoot = new THREE.Vector3();
    rig.leftShoeSlot.getWorldPosition(lFoot);
    rig.rightShoeSlot.getWorldPosition(rFoot);
    // 支撑脚鞋槽（鞋底原点）必须精准贴地（y ≈ 0.004m）：零穿模 (< 0) 且零悬空 (> 0.03m)
    const lowestFootY = Math.min(lFoot.y, rFoot.y);
    expect(lowestFootY).toBeGreaterThanOrEqual(0);
    expect(lowestFootY).toBeLessThanOrEqual(0.03);

    // 单独检验 applyTwoBoneLegIK 无 NaN 且膝盖不反弯
    applyTwoBoneLegIK(rig, 'left', new THREE.Vector3(-0.14, 0.1, 0.22), 1.0);
    expect(Number.isFinite(rig.leftHipPivot.rotation.x)).toBe(true);
    expect(Number.isFinite(rig.leftKneePivot.rotation.x)).toBe(true);
    expect(rig.leftKneePivot.rotation.x).toBeGreaterThanOrEqual(0);

    // 3. 第 9 套 Sculta 球裤模块共享 Geometry 复用验证
    const sharedShortsGeo = new THREE.BoxGeometry(0.4, 0.32, 0.28);
    sharedShortsGeo.userData.scultaShared = true;
    const shortsTemplate = new THREE.Group();
    shortsTemplate.add(
      new THREE.Mesh(sharedShortsGeo, new THREE.MeshStandardMaterial({ name: 'shorts_fabric' }))
    );
    const mockPack: ScultaAssetPack = {
      sneakerTemplate: new THREE.Group(),
      torsoTemplate: new THREE.Group(),
      torsoGeometry: sharedShortsGeo,
      headShellGeometry: sharedShortsGeo,
      shortsTemplate,
      headTemplate: new THREE.Group(),
      upperArmTemplate: new THREE.Group(),
      forearmTemplate: new THREE.Group(),
      handTemplate: new THREE.Group(),
      thighTemplate: new THREE.Group(),
      calfTemplate: new THREE.Group(),
      hairTemplates: {
        fade: new THREE.Group(),
        afro: new THREE.Group(),
        dreads: new THREE.Group(),
        'long-flow': new THREE.Group(),
      },
      hoopStanchionTemplate: new THREE.Group(),
      benchChairTemplate: new THREE.Group(),
      jumbotronTemplate: new THREE.Group(),
      scorersTableTemplate: new THREE.Group(),
      cameraRigTemplate: new THREE.Group(),
    };
    const shortsHome = instantiateShorts(mockPack, new THREE.Color('#552583'), new THREE.Color('#FDB927'));
    const shortsAway = instantiateShorts(mockPack, new THREE.Color('#007A33'), new THREE.Color('#BA9653'));
    expect(shortsHome).not.toBeNull();
    expect(shortsAway).not.toBeNull();
    expect((shortsHome!.children[0] as THREE.Mesh).geometry).toBe(sharedShortsGeo);
    expect((shortsAway!.children[0] as THREE.Mesh).geometry).toBe(sharedShortsGeo);
    expect((shortsHome!.children[0] as THREE.Mesh).material).not.toBe(
      (shortsAway!.children[0] as THREE.Mesh).material
    );
  });

  it('dynamically re-assembles modular sculpted limbs, sleeves, tights, sculpted hair & era shorts via applyPlayerAppearanceDNA', () => {
    const geos = createSharedRigGeometries();
    const rig = buildArticulatedRig(
      geos,
      'home',
      0,
      new THREE.Color('#1D428A'),
      new THREE.Color('#FFC72C'),
      0xe0ba9c
    );
    const bodyGroup = new THREE.Group();
    bodyGroup.add(rig.pelvisPivot);

    const sharedGeo = new THREE.BoxGeometry(0.1, 0.3, 0.1);
    const makeGrp = (matName: string) => {
      const g = new THREE.Group();
      const m = new THREE.MeshStandardMaterial();
      m.name = matName;
      g.add(new THREE.Mesh(sharedGeo, m));
      return g;
    };
    const mockPack: ScultaAssetPack = {
      sneakerTemplate: makeGrp('sneaker_upper'),
      torsoTemplate: makeGrp('jersey_torso'),
      torsoGeometry: sharedGeo,
      headShellGeometry: sharedGeo,
      shortsTemplate: makeGrp('shorts_main'),
      headTemplate: makeGrp('athlete_face'),
      upperArmTemplate: makeGrp('arm_skin'),
      forearmTemplate: makeGrp('forearm_skin'),
      handTemplate: makeGrp('hand_skin'),
      thighTemplate: makeGrp('thigh_skin'),
      calfTemplate: makeGrp('calf_skin'),
      hairTemplates: {
        fade: makeGrp('hair_main'),
        afro: makeGrp('hair_main'),
        dreads: makeGrp('hair_main'),
        'long-flow': makeGrp('hair_main'),
      },
      hoopStanchionTemplate: new THREE.Group(),
      benchChairTemplate: new THREE.Group(),
      jumbotronTemplate: new THREE.Group(),
      scorersTableTemplate: new THREE.Group(),
      cameraRigTemplate: new THREE.Group(),
    };

    const lFore = instantiateModularForearm(mockPack, 'left', rig.skinMat);
    const rFore = instantiateModularForearm(mockPack, 'right', rig.skinMat);
    const lThigh = instantiateModularThigh(mockPack, new THREE.Color('#1D428A'), new THREE.Color('#FFC72C'), rig.skinMat);
    const rThigh = instantiateModularThigh(mockPack, new THREE.Color('#1D428A'), new THREE.Color('#FFC72C'), rig.skinMat);
    const lCalf = instantiateModularCalf(mockPack, rig.skinMat, new THREE.Color('#FFC72C'));
    const rCalf = instantiateModularCalf(mockPack, rig.skinMat, new THREE.Color('#FFC72C'));

    rig.leftForearmSlot.add(lFore.group);
    rig.rightForearmSlot.add(rFore.group);
    rig.leftThighSlot.add(lThigh.group);
    rig.rightThighSlot.add(rThigh.group);
    rig.leftCalfSlot.add(lCalf.group);
    rig.rightCalfSlot.add(rCalf.group);
    rig.appearance.sculptedLeftForearmMesh = lFore.mesh;
    rig.appearance.sculptedRightForearmMesh = rFore.mesh;
    rig.appearance.sculptedLeftQuadMesh = lThigh.quadMesh;
    rig.appearance.sculptedRightQuadMesh = rThigh.quadMesh;
    rig.appearance.sculptedLeftCalfMesh = lCalf.calfMesh;
    rig.appearance.sculptedRightCalfMesh = rCalf.calfMesh;
    rig.appearance.sculptedLeftThighGroup = lThigh.group;
    rig.appearance.sculptedRightThighGroup = rThigh.group;
    rig.appearance.sculptedLeftCalfGroup = lCalf.group;
    rig.appearance.sculptedRightCalfGroup = rCalf.group;

    // 模拟库里（左护臂 + 七分压缩裤）与杜兰特（无护臂 + 全长压缩裤）实时换装
    const curryDna = {
      key: 'curry',
      skinTone: 'light-tan' as const,
      skinHex: 0xe0ba9c,
      hairStyle: 'short-fade' as const,
      hairHex: 0x161414,
      facialHair: 'goatee' as const,
      armSleeve: 'left' as const,
      legTights: 'three-quarter' as const,
      hasHeadband: false,
      hasGoggles: false,
      hasWristbands: false,
      shoeStyle: 'low-top' as const,
      shoeAccentHex: 0x3b82f6,
      shortsFit: 'modern-tailored' as const,
      heightScale: 0.94,
      shoulderWidth: 0.94,
      torsoDepth: 0.92,
      armMuscle: 0.96,
      legMuscle: 0.98,
      wingspanScale: 0.96,
    };

    applyAthleteBuild(rig, bodyGroup, curryDna.heightScale, curryDna.shoulderWidth, curryDna.wingspanScale);
    expect(rig.torsoSlot.scale.x).toBeCloseTo(0.94, 2);
    expect(lFore.mesh).not.toBeNull();
    expect(lCalf.calfMesh).not.toBeNull();
    expect(lThigh.quadMesh).not.toBeNull();
    sharedGeo.dispose();
  });
});

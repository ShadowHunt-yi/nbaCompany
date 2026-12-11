import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { Team } from '@/domain';
import type { SimOnCourtPlayer } from '@/engine/simEngine';
import { HOOP_X, HOOP_Y } from '@/engine/courtGeometry';
import {
  buildArticulatedRig,
  createRigSpringState,
  createZeroPose,
  type ArticulatedRig,
  type BasketballAction,
  type RigPose,
  type RigSpringState,
  type SharedRigGeometries,
} from './proceduralAnimEngine';
import {
  resolvePlayerMotionPackage,
  resolveSignatureProfile,
  type PlayerSignatureProfile,
} from './signatureProfiles';
import type { PlayerMotionPackage } from './motionPackages';
import {
  resolvePlayerAppearanceDNA,
  type PlayerAppearanceDNA,
} from './playerAppearanceDNA';

export const SKIN_TONES = [0xdcb995, 0xc6946b, 0x9c6844, 0x7b4e31, 0xe8c4a2];

export type ArmIKMode = 'none' | 'right-ball' | 'left-ball' | 'both-ball' | 'right-rim';
export type PlayerContactState =
  | 'none'
  | 'bump-off'
  | 'bump-def'
  | 'screen-hit'
  | 'post-off'
  | 'post-def'
  | 'rim-contact';

export interface PersistentPlayer3D {
  teamSide: 'home' | 'away';
  teamHex: string;
  secondaryHex: string;
  slotIndex: number;
  playerId: string;
  englishName: string;
  sigProfile: PlayerSignatureProfile;
  motionPkg: PlayerMotionPackage;
  appearanceDNA: PlayerAppearanceDNA;
  jersey: number;
  posLabel: string;
  root: THREE.Group;
  bodyGroup: THREE.Group;
  rig: ArticulatedRig;
  springState: RigSpringState;
  targetPose: RigPose;
  curPose: RigPose;
  haloMesh: THREE.Mesh;
  haloMat: THREE.MeshBasicMaterial;
  spriteMat: THREE.SpriteMaterial;
  pos: THREE.Vector3;
  prevFramePos: THREE.Vector3;
  vel: THREE.Vector3;
  prevVel: THREE.Vector3;
  smoothAccel: THREE.Vector3;
  targetPos: THREE.Vector3;
  facingYaw: number;
  stridePhase: number;
  dribblePhase: number;
  jumpY: number;
  prevJumpY: number;
  action: BasketballAction;
  actionPhase: number;
  contactState: PlayerContactState;
  contactTimer: number;
  contactDuration: number;
  contactCooldown: number;
  ikMode: ArmIKMode;
  ikBlend: number;
  maxSpeed: number;
  lastLabelKey: string;
  lastJerseyTexKey: string;
  lastBuildKey: string;
  lastAppearanceKey: string;
}

export function createPersistentPlayer(
  sharedGeos: SharedRigGeometries,
  teamSide: 'home' | 'away',
  slotIndex: number,
  primaryHex: string,
  secondaryHex: string
): PersistentPlayer3D {
  const root = new THREE.Group();
  const bodyGroup = new THREE.Group();
  root.add(bodyGroup);

  const primaryColor = new THREE.Color(primaryHex);
  const secondaryColor = new THREE.Color(secondaryHex);

  // 地板投影阴影圆（紧贴地板，不随跳起升高）
  const shadowMesh = new THREE.Mesh(
    new THREE.CircleGeometry(0.38, 18),
    new THREE.MeshBasicMaterial({
      color: 0x000000,
      transparent: true,
      opacity: 0.44,
      depthWrite: false,
    })
  );
  shadowMesh.rotation.x = -Math.PI / 2;
  shadowMesh.position.y = 0.02;
  root.add(shadowMesh);

  // 永久绑定所属球队的脚下光环（收紧至肩宽 0.37m 半径，确保底角与弧顶三分射手脚环完整位于三分线外！）
  const ringMesh = new THREE.Mesh(
    new THREE.RingGeometry(0.28, 0.37, 24),
    new THREE.MeshBasicMaterial({
      color: primaryColor,
      transparent: true,
      opacity: 0.88,
      side: THREE.DoubleSide,
      depthWrite: false,
    })
  );
  ringMesh.rotation.x = -Math.PI / 2;
  ringMesh.position.y = 0.04;
  root.add(ringMesh);

  // 2K Takeover / 持球焦点外光环
  const haloMat = new THREE.MeshBasicMaterial({
    color: 0xf5c842,
    transparent: true,
    opacity: 0,
    side: THREE.DoubleSide,
    depthWrite: false,
  });
  const haloMesh = new THREE.Mesh(new THREE.RingGeometry(0.42, 0.56, 28), haloMat);
  haloMesh.rotation.x = -Math.PI / 2;
  haloMesh.position.y = 0.05;
  root.add(haloMesh);

  // 17 关节层级人形骨架（骨盆 -> 脊柱 -> 头颈 / 双肩 -> 双肘 -> 双手世界挂点 / 双髋 -> 双膝 -> 双脚）
  const rig = buildArticulatedRig(
    sharedGeos,
    teamSide,
    slotIndex,
    primaryColor,
    secondaryColor,
    SKIN_TONES[slotIndex % SKIN_TONES.length]
  );
  bodyGroup.add(rig.pelvisPivot);

  // 悬浮球衣背号胶囊
  const spriteMat = new THREE.SpriteMaterial({ transparent: true, depthTest: false });
  const sprite = new THREE.Sprite(spriteMat);
  sprite.scale.set(1.26, 0.63, 1);
  sprite.position.y = 2.28;
  root.add(sprite);

  const initPosLabel = ['PG', 'SG', 'SF', 'PF', 'C'][slotIndex] ?? 'SF';
  const initSig = resolveSignatureProfile(undefined, initPosLabel);
  return {
    teamSide,
    teamHex: primaryHex,
    secondaryHex,
    slotIndex,
    playerId: '',
    englishName: '',
    sigProfile: initSig,
    motionPkg: resolvePlayerMotionPackage(undefined, initPosLabel, `${teamSide}-${slotIndex}`),
    appearanceDNA: resolvePlayerAppearanceDNA(
      undefined,
      `${teamSide}-${slotIndex}`,
      initPosLabel,
      initSig.heightScale,
      initSig.torsoWidth,
      initSig.wingspanScale,
      2026
    ),
    jersey: slotIndex + 1,
    posLabel: initPosLabel,
    root,
    bodyGroup,
    rig,
    springState: createRigSpringState(),
    targetPose: createZeroPose(),
    curPose: createZeroPose(),
    haloMesh,
    haloMat,
    spriteMat,
    pos: new THREE.Vector3(0, 0, 0),
    prevFramePos: new THREE.Vector3(0, 0, 0),
    vel: new THREE.Vector3(0, 0, 0),
    prevVel: new THREE.Vector3(0, 0, 0),
    smoothAccel: new THREE.Vector3(0, 0, 0),
    targetPos: new THREE.Vector3(0, 0, 0),
    facingYaw: teamSide === 'home' ? Math.PI / 2 : -Math.PI / 2,
    stridePhase: slotIndex * 1.1,
    dribblePhase: slotIndex * 0.7,
    jumpY: 0,
    prevJumpY: 0,
    action: 'run',
    actionPhase: 0,
    contactState: 'none',
    contactTimer: 0,
    contactDuration: 0.28,
    contactCooldown: 0,
    ikMode: 'none',
    ikBlend: 0,
    maxSpeed: 7.4,
    lastLabelKey: '',
    lastJerseyTexKey: '',
    lastBuildKey: '',
    lastAppearanceKey: '',
  };
}

export function buildHoopAssembly(side: -1 | 1): {
  group: THREE.Group;
  stanchionFallbackGroup: THREE.Group;
  rimPivot: THREE.Group;
  netMesh: THREE.Mesh;
  ledStripMat: THREE.MeshBasicMaterial;
  shotClockTex: THREE.CanvasTexture;
  updateShotClock: (sec: number) => void;
} {
  const group = new THREE.Group();
  const x = side * HOOP_X;

  const poleMat = new THREE.MeshStandardMaterial({
    color: 0x161c28,
    metalness: 0.72,
    roughness: 0.34,
  });
  const padMat = new THREE.MeshStandardMaterial({
    color: 0x0f172a,
    roughness: 0.72,
    metalness: 0.08,
  });
  // NBA 防撞海绵底座 + 液压斜撑支架（程序化回退壳体；Sculta hoop-stanchion.glb 就绪后自动热替换并隐藏）
  const stanchionFallbackGroup = new THREE.Group();
  const basePad = new THREE.Mesh(new THREE.BoxGeometry(0.92, 1.5, 0.92), padMat);
  basePad.position.set(x + side * 1.6, 0.75, 0);
  stanchionFallbackGroup.add(basePad);

  const pole = new THREE.Mesh(new THREE.BoxGeometry(0.32, 3.65, 0.32), poleMat);
  pole.position.set(x + side * 1.38, 1.85, 0);
  stanchionFallbackGroup.add(pole);

  const arm = new THREE.Mesh(new THREE.BoxGeometry(1.15, 0.2, 0.24), poleMat);
  arm.position.set(x + side * 0.86, 3.35, 0);
  stanchionFallbackGroup.add(arm);
  group.add(stanchionFallbackGroup);

  const board = new THREE.Mesh(
    new THREE.BoxGeometry(0.08, 1.25, 2.05),
    new THREE.MeshPhysicalMaterial({
      color: 0xdbeafe,
      transparent: true,
      opacity: 0.28,
      roughness: 0.08,
      metalness: 0.12,
    })
  );
  board.position.set(x + side * 0.42, 3.45, 0);
  group.add(board);

  // 篮板内框投篮方框（Shooter's Square）+ 金色外边框
  const boardFrameBox = new THREE.BoxGeometry(0.09, 1.26, 2.06);
  const boardFrame = new THREE.LineSegments(
    new THREE.EdgesGeometry(boardFrameBox),
    new THREE.LineBasicMaterial({ color: 0xe5c158, transparent: true, opacity: 0.82 })
  );
  boardFrameBox.dispose();
  boardFrame.position.copy(board.position);
  group.add(boardFrame);

  const innerBox = new THREE.BoxGeometry(0.095, 0.46, 0.62);
  const shooterSquare = new THREE.LineSegments(
    new THREE.EdgesGeometry(innerBox),
    new THREE.LineBasicMaterial({ color: 0xf8fafc, transparent: true, opacity: 0.75 })
  );
  innerBox.dispose();
  shooterSquare.position.set(x + side * 0.42, 3.24, 0);
  group.add(shooterSquare);

  // 弹簧式减震篮筐总成（暴扣与打铁时真实向下弯折回弹！）
  const rimPivot = new THREE.Group();
  rimPivot.position.set(x + side * 0.36, HOOP_Y, 0);
  const rim = new THREE.Mesh(
    new THREE.TorusGeometry(0.34, 0.042, 12, 28),
    new THREE.MeshStandardMaterial({
      color: 0xf97316,
      emissive: 0x9a3412,
      emissiveIntensity: 0.5,
      metalness: 0.78,
      roughness: 0.24,
    })
  );
  rim.rotation.x = Math.PI / 2;
  rim.position.set(-side * 0.36, 0, 0);
  rimPivot.add(rim);

  const netMesh = new THREE.Mesh(
    new THREE.CylinderGeometry(0.33, 0.2, 0.64, 14, 5, true),
    new THREE.MeshBasicMaterial({
      color: 0xf8fafc,
      wireframe: true,
      transparent: true,
      opacity: 0.78,
    })
  );
  netMesh.position.set(-side * 0.36, -0.33, 0);
  rimPivot.add(netMesh);
  group.add(rimPivot);

  // 篮板上沿 2K27 进攻计时/压哨红光灯带
  const ledStripMat = new THREE.MeshBasicMaterial({
    color: 0xef4444,
    transparent: true,
    opacity: 0.22,
  });
  const ledStrip = new THREE.Mesh(new THREE.BoxGeometry(0.11, 0.08, 2.08), ledStripMat);
  ledStrip.position.set(x + side * 0.42, 4.1, 0);
  group.add(ledStrip);

  // 篮架顶部 3D 实时 24 秒进攻计时器方盒！
  const scCanvas = document.createElement('canvas');
  scCanvas.width = 128;
  scCanvas.height = 96;
  const scCtx = scCanvas.getContext('2d')!;
  const shotClockTex = new THREE.CanvasTexture(scCanvas);
  shotClockTex.colorSpace = THREE.SRGBColorSpace;
  let lastSc = -1;
  const updateShotClock = (sec: number) => {
    const clamped = Math.max(0, Math.min(24, Math.round(sec)));
    if (clamped === lastSc) return;
    lastSc = clamped;
    scCtx.fillStyle = '#07090F';
    scCtx.fillRect(0, 0, 128, 96);
    scCtx.strokeStyle = clamped <= 4 ? '#EF4444' : '#E5C158';
    scCtx.lineWidth = 5;
    scCtx.strokeRect(4, 4, 120, 88);
    scCtx.fillStyle = clamped <= 4 ? '#FCA5A5' : '#FB923C';
    scCtx.font = '900 56px "Barlow Condensed", system-ui, sans-serif';
    scCtx.textAlign = 'center';
    scCtx.textBaseline = 'middle';
    scCtx.fillText(String(clamped).padStart(2, '0'), 64, 51);
    shotClockTex.needsUpdate = true;
  };
  updateShotClock(24);

  const scMat = new THREE.MeshBasicMaterial({ map: shotClockTex });
  const scCube = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.52, 0.68), scMat);
  scCube.position.set(x + side * 0.56, 4.46, 0);
  group.add(scCube);

  return { group, stanchionFallbackGroup, rimPivot, netMesh, ledStripMat, shotClockTex, updateShotClock };
}

export interface StadiumAtmosphere {
  group: THREE.Group;
  ledTex: THREE.CanvasTexture;
  jumbotronTex: THREE.CanvasTexture;
  rafterTextures: THREE.CanvasTexture[];
  scorersTableFallback: THREE.Mesh;
  benchSeatsFallback: THREE.Group;
  benchTorsoMeshes: THREE.Mesh[];
  benchTorsoFallbackGeo: THREE.BufferGeometry;
  benchHeadMeshes: THREE.Mesh[];
  benchHeadMat: THREE.MeshStandardMaterial;
  benchChairAnchors: Array<{ x: number; z: number; teamHex: string }>;
  jumboGroup: THREE.Group;
  jumboFallbackBox: THREE.Mesh;
  jumboScreenMat: THREE.MeshBasicMaterial;
  updateLedText: (msg: string, accentHex: string) => void;
  updateJumbotron: (awayScore: number, homeScore: number, qLabel: string, clockStr: string) => void;
  updateCrowd: (nowSec: number, energy: number, frameParity: number) => void;
}

/**
 * NBA 2K27 球馆氛围总成（高性能 InstancedMesh：564 名动态欢呼观众仅占 2 次 Draw Call + 3 面动态滚动 LED 灯带 + 4 道顶棚聚光光束）
 */
export function buildStadiumAtmosphere(homeTeam: Team, awayTeam: Team): StadiumAtmosphere {
  const group = new THREE.Group();

  // 1. 阶梯式看台底座合批（16 个看台台阶合批为 1 次 Draw Call！）
  const tierMat = new THREE.MeshStandardMaterial({
    color: 0x0b0f19,
    roughness: 0.85,
    metalness: 0.1,
  });
  const tierGeos: THREE.BufferGeometry[] = [];
  for (let row = 0; row < 6; row++) {
    const h = 0.52 + row * 0.56;
    const zPos = -9.55 - row * 1.05;
    const g = new THREE.BoxGeometry(36, 0.55, 1.02);
    g.translate(0, h - 0.32, zPos);
    tierGeos.push(g);
  }
  for (const side of [-1, 1] as const) {
    for (let row = 0; row < 5; row++) {
      const h = 0.52 + row * 0.56;
      const xPos = side * (16.4 + row * 1.02);
      const g = new THREE.BoxGeometry(1.0, 0.55, 18.6);
      g.translate(xPos, h - 0.32, -0.4);
      tierGeos.push(g);
    }
  }
  const mergedTiers = mergeGeometries(tierGeos, false);
  for (const g of tierGeos) g.dispose();
  if (mergedTiers) {
    group.add(new THREE.Mesh(mergedTiers, tierMat));
  }

  // 2. 564 名 InstancedMesh 球馆观众（随 Hawkes 势头与十佳球起伏人浪！）
  const seats: Array<{ x: number; y: number; z: number; phase: number; color: THREE.Color }> = [];
  const homeCol = new THREE.Color(homeTeam.colors.primary);
  const awayCol = new THREE.Color(awayTeam.colors.primary);
  const goldCol = new THREE.Color(0xd4af37);
  const darkColA = new THREE.Color(0x1f2937);
  const darkColB = new THREE.Color(0x334155);

  const pickFanColor = (seed: number) => {
    const r = (seed * 73 + 19) % 100;
    if (r < 48) return homeCol;
    if (r < 58) return awayCol;
    if (r < 66) return goldCol;
    return r % 2 === 0 ? darkColA : darkColB;
  };

  // 远侧边线 6 排 × 54 人 = 324 人
  for (let row = 0; row < 6; row++) {
    const y = 0.62 + row * 0.56;
    const z = -9.55 - row * 1.05;
    for (let col = 0; col < 54; col++) {
      const x = -16.8 + (col / 53) * 33.6 + ((row % 2) * 0.25 - 0.12);
      seats.push({ x, y, z, phase: col * 0.35 + row * 0.7, color: pickFanColor(row * 59 + col) });
    }
  }
  // 左右底线各 5 排 × 24 人 = 240 人
  for (const side of [-1, 1] as const) {
    for (let row = 0; row < 5; row++) {
      const y = 0.62 + row * 0.56;
      const x = side * (16.4 + row * 1.02);
      for (let col = 0; col < 24; col++) {
        const z = -8.4 + (col / 23) * 16.0;
        seats.push({
          x,
          y,
          z,
          phase: col * 0.42 + row * 0.9 + (side > 0 ? 1.5 : 0),
          color: pickFanColor((side > 0 ? 500 : 200) + row * 31 + col),
        });
      }
    }
  }

  const fanCount = seats.length;
  const baseX = new Float32Array(fanCount);
  const baseY = new Float32Array(fanCount);
  const baseZ = new Float32Array(fanCount);
  const basePhase = new Float32Array(fanCount);

  const bodyInst = new THREE.InstancedMesh(
    new THREE.CylinderGeometry(0.16, 0.21, 0.54, 6),
    new THREE.MeshStandardMaterial({ roughness: 0.72, metalness: 0.08 }),
    fanCount
  );
  const headInst = new THREE.InstancedMesh(
    new THREE.SphereGeometry(0.13, 6, 6),
    new THREE.MeshStandardMaterial({ color: 0xc9a888, roughness: 0.75 }),
    fanCount
  );

  const dummy = new THREE.Object3D();
  for (let i = 0; i < fanCount; i++) {
    const s = seats[i];
    baseX[i] = s.x;
    baseY[i] = s.y;
    baseZ[i] = s.z;
    basePhase[i] = s.phase;

    dummy.position.set(s.x, s.y, s.z);
    dummy.updateMatrix();
    bodyInst.setMatrixAt(i, dummy.matrix);
    bodyInst.setColorAt(i, s.color);

    dummy.position.set(s.x, s.y + 0.37, s.z);
    dummy.updateMatrix();
    headInst.setMatrixAt(i, dummy.matrix);
  }
  bodyInst.instanceMatrix.needsUpdate = true;
  if (bodyInst.instanceColor) bodyInst.instanceColor.needsUpdate = true;
  headInst.instanceMatrix.needsUpdate = true;
  group.add(bodyInst, headInst);

  // 3. 球场 3 面动态滚动 LED 灯带（远侧技术台 + 左右底线，仅文案变更时重绘 Canvas，日常仅 UV 滚动）
  const ledCanvas = document.createElement('canvas');
  ledCanvas.width = 1024;
  ledCanvas.height = 64;
  const ledCtx = ledCanvas.getContext('2d')!;
  const ledTex = new THREE.CanvasTexture(ledCanvas);
  ledTex.wrapS = THREE.RepeatWrapping;
  ledTex.wrapT = THREE.ClampToEdgeWrapping;
  ledTex.repeat.set(2.2, 1);
  ledTex.colorSpace = THREE.SRGBColorSpace;

  let lastLedKey = '';
  const updateLedText = (msg: string, accentHex: string) => {
    const key = `${msg}|${accentHex}`;
    if (key === lastLedKey) return;
    lastLedKey = key;

    ledCtx.fillStyle = '#070A12';
    ledCtx.fillRect(0, 0, 1024, 64);
    ledCtx.fillStyle = `${accentHex}38`;
    ledCtx.fillRect(0, 0, 1024, 64);
    ledCtx.fillStyle = accentHex;
    ledCtx.fillRect(0, 0, 1024, 4);
    ledCtx.fillRect(0, 60, 1024, 4);

    ledCtx.fillStyle = '#F8FAFC';
    ledCtx.font = '800 28px "Barlow Condensed", system-ui, sans-serif';
    ledCtx.textAlign = 'center';
    ledCtx.textBaseline = 'middle';
    ledCtx.fillText(msg, 256, 33);
    ledCtx.fillText(msg, 768, 33);
    ledTex.needsUpdate = true;
  };
  updateLedText(`${homeTeam.abbr} vs ${awayTeam.abbr} · NBA 2K27 LIVE`, homeTeam.colors.primary);

  const ledMat = new THREE.MeshBasicMaterial({ map: ledTex });
  const farLed = new THREE.Mesh(new THREE.PlaneGeometry(28.5, 0.88), ledMat);
  farLed.position.set(0, 0.48, -8.52);
  group.add(farLed);

  const leftLed = new THREE.Mesh(new THREE.PlaneGeometry(14.8, 0.8), ledMat);
  leftLed.rotation.y = Math.PI / 2;
  leftLed.position.set(-15.35, 0.45, 0);
  group.add(leftLed);

  const rightLed = new THREE.Mesh(new THREE.PlaneGeometry(14.8, 0.8), ledMat);
  rightLed.rotation.y = -Math.PI / 2;
  rightLed.position.set(15.35, 0.45, 0);
  group.add(rightLed);

  // 4. 顶棚 4 道黄金时间柔和聚光体积光束（AdditiveBlending，零性能负担）
  const coneGeo = new THREE.ConeGeometry(5.6, 20, 18, 1, true);
  const coneMat = new THREE.MeshBasicMaterial({
    color: 0xffe8a3,
    transparent: true,
    opacity: 0.032,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
    side: THREE.DoubleSide,
  });
  const beamPositions: [number, number][] = [
    [-8.5, -2.5],
    [8.5, -2.5],
    [-4.2, 2.2],
    [4.2, 2.2],
  ];
  for (const [bx, bz] of beamPositions) {
    const beam = new THREE.Mesh(coneGeo, coneMat);
    beam.position.set(bx, 10.5, bz);
    group.add(beam);
  }

  // 5. 场边技术台 + 双方替补席长椅与坐席替补队员（为真实换人提供清晰空间来源！）
  const benchMat = new THREE.MeshStandardMaterial({ color: 0x141926, roughness: 0.6, metalness: 0.25 });
  const scorersTable = new THREE.Mesh(new THREE.BoxGeometry(4.6, 0.78, 0.72), benchMat);
  scorersTable.position.set(0, 0.39, -8.15);
  group.add(scorersTable);

  const awayBenchMat = new THREE.MeshStandardMaterial({ color: new THREE.Color(awayTeam.colors.primary), roughness: 0.55 });
  const homeBenchMat = new THREE.MeshStandardMaterial({ color: new THREE.Color(homeTeam.colors.primary), roughness: 0.55 });
  const benchSeatsFallback = new THREE.Group();
  const awayBenchSeat = new THREE.Mesh(new THREE.BoxGeometry(6.8, 0.38, 0.56), benchMat);
  awayBenchSeat.position.set(-7.2, 0.19, -8.25);
  const homeBenchSeat = new THREE.Mesh(new THREE.BoxGeometry(6.8, 0.38, 0.56), benchMat);
  homeBenchSeat.position.set(7.2, 0.19, -8.25);
  benchSeatsFallback.add(awayBenchSeat, homeBenchSeat);
  group.add(benchSeatsFallback);

  // 双方各 5 名坐席替补球员轮廓（Sculta 加载后自动升级为 10 张折叠皮椅 + 10 具雕塑躯干 + 10 具头雕复用！）
  const benchTorsoGeo = new THREE.CylinderGeometry(0.16, 0.19, 0.56, 8);
  const benchHeadGeo = new THREE.SphereGeometry(0.13, 8, 8);
  const benchHeadMat = new THREE.MeshStandardMaterial({ color: 0xc8a382, roughness: 0.65 });
  const benchTorsoMeshes: THREE.Mesh[] = [];
  const benchHeadMeshes: THREE.Mesh[] = [];
  const benchChairAnchors: Array<{ x: number; z: number; teamHex: string }> = [];
  for (let b = 0; b < 5; b++) {
    const ax = -10.0 + b * 1.35;
    const at = new THREE.Mesh(benchTorsoGeo, awayBenchMat);
    at.position.set(ax, 0.68, -8.22);
    const ah = new THREE.Mesh(benchHeadGeo, benchHeadMat);
    ah.position.set(ax, 1.11, -8.22);
    group.add(at, ah);
    benchTorsoMeshes.push(at);
    benchHeadMeshes.push(ah);
    benchChairAnchors.push({ x: ax, z: -8.25, teamHex: awayTeam.colors.primary });

    const hx = 4.4 + b * 1.35;
    const ht = new THREE.Mesh(benchTorsoGeo, homeBenchMat);
    ht.position.set(hx, 0.68, -8.22);
    const hh = new THREE.Mesh(benchHeadGeo, benchHeadMat);
    hh.position.set(hx, 1.11, -8.22);
    group.add(ht, hh);
    benchTorsoMeshes.push(ht);
    benchHeadMeshes.push(hh);
    benchChairAnchors.push({ x: hx, z: -8.25, teamHex: homeTeam.colors.primary });
  }

  // 6. 球馆中央悬吊四面实时高清大屏（Jumbotron）
  const jumboCanvas = document.createElement('canvas');
  jumboCanvas.width = 512;
  jumboCanvas.height = 192;
  const jumboCtx = jumboCanvas.getContext('2d')!;
  const jumbotronTex = new THREE.CanvasTexture(jumboCanvas);
  jumbotronTex.colorSpace = THREE.SRGBColorSpace;
  let lastJumboKey = '';
  const updateJumbotron = (awayScore: number, homeScore: number, qLabel: string, clockStr: string) => {
    const k = `${awayScore}-${homeScore}-${qLabel}-${clockStr}`;
    if (k === lastJumboKey) return;
    lastJumboKey = k;
    jumboCtx.fillStyle = '#060911';
    jumboCtx.fillRect(0, 0, 512, 192);
    jumboCtx.fillStyle = awayTeam.colors.primary;
    jumboCtx.fillRect(0, 0, 170, 14);
    jumboCtx.fillStyle = homeTeam.colors.primary;
    jumboCtx.fillRect(342, 0, 170, 14);
    jumboCtx.strokeStyle = 'rgba(229,193,88,0.75)';
    jumboCtx.lineWidth = 4;
    jumboCtx.strokeRect(4, 4, 504, 184);

    jumboCtx.textAlign = 'center';
    jumboCtx.textBaseline = 'middle';
    jumboCtx.fillStyle = '#CBD5E1';
    jumboCtx.font = '800 30px "Barlow Condensed", system-ui, sans-serif';
    jumboCtx.fillText(awayTeam.abbr, 92, 54);
    jumboCtx.fillText(homeTeam.abbr, 420, 54);

    jumboCtx.fillStyle = '#F8FAFC';
    jumboCtx.font = '900 72px "Barlow Condensed", system-ui, sans-serif';
    jumboCtx.fillText(String(awayScore), 92, 126);
    jumboCtx.fillText(String(homeScore), 420, 126);

    jumboCtx.fillStyle = '#FACC15';
    jumboCtx.font = '800 32px "Barlow Condensed", system-ui, sans-serif';
    jumboCtx.fillText(qLabel, 256, 68);
    jumboCtx.fillStyle = '#E2E8F0';
    jumboCtx.font = '700 36px "Barlow Condensed", system-ui, sans-serif';
    jumboCtx.fillText(clockStr, 256, 122);
    jumbotronTex.needsUpdate = true;
  };
  updateJumbotron(0, 0, 'Q1', '12:00');

  const jumboGroup = new THREE.Group();
  jumboGroup.position.set(0, 11.6, -1.6);
  const jumboMat = new THREE.MeshBasicMaterial({ map: jumbotronTex });
  const jumboCapMat = new THREE.MeshStandardMaterial({ color: 0x0b0f19, metalness: 0.7, roughness: 0.35 });
  const jumboBox = new THREE.Mesh(
    new THREE.BoxGeometry(5.6, 2.1, 3.8),
    [jumboMat, jumboMat, jumboCapMat, jumboCapMat, jumboMat, jumboMat]
  );
  jumboGroup.add(jumboBox);
  group.add(jumboGroup);

  // 7. 球馆穹顶冠军旗帜 & 退役球衣横梁（Phase 3：真实反映 homeTeam.championshipYears 与 homeTeam.retiredJerseys！）
  const rafterTextures: THREE.CanvasTexture[] = [];
  const rafterItems: Array<
    | { kind: 'champ'; year: number }
    | { kind: 'jersey'; jersey: number; label: string }
  > = [];
  const recentChamps = [...(homeTeam.championshipYears ?? [])].slice(-6);
  for (const yr of recentChamps) {
    rafterItems.push({ kind: 'champ', year: yr });
  }
  const retiredList = [...(homeTeam.retiredJerseys ?? [])].slice(-4);
  for (const rj of retiredList) {
    const shortLabel = (rj.englishName?.split(' ').pop() ?? rj.playerName).slice(0, 10).toUpperCase();
    rafterItems.push({ kind: 'jersey', jersey: rj.jersey, label: shortLabel });
  }
  if (rafterItems.length > 0) {
    const rafterBeam = new THREE.Mesh(
      new THREE.BoxGeometry(Math.max(14, rafterItems.length * 2.1 + 2), 0.18, 0.22),
      new THREE.MeshStandardMaterial({ color: 0x1e293b, metalness: 0.7, roughness: 0.35 })
    );
    rafterBeam.position.set(0, 10.7, -12.4);
    group.add(rafterBeam);

    const bannerGeo = new THREE.PlaneGeometry(1.48, 2.18);
    const totalSpan = (rafterItems.length - 1) * 1.92;
    rafterItems.forEach((item, idx) => {
      const c = document.createElement('canvas');
      c.width = 192;
      c.height = 280;
      const bctx = c.getContext('2d')!;
      bctx.fillStyle = item.kind === 'champ' ? '#120F08' : '#0B1220';
      bctx.fillRect(0, 0, 192, 280);
      bctx.fillStyle = item.kind === 'champ' ? '#D4AF37' : homeTeam.colors.primary;
      bctx.fillRect(0, 0, 192, 22);
      bctx.strokeStyle = item.kind === 'champ' ? '#F5D061' : '#E2E8F0';
      bctx.lineWidth = 8;
      bctx.strokeRect(8, 8, 176, 264);
      bctx.textAlign = 'center';
      bctx.textBaseline = 'middle';
      bctx.fillStyle = '#F8FAFC';
      bctx.font = '800 22px "Barlow Condensed", system-ui, sans-serif';
      bctx.fillText(homeTeam.abbr, 96, 56);
      if (item.kind === 'champ') {
        bctx.fillStyle = '#FACC15';
        bctx.font = '900 54px "Barlow Condensed", system-ui, sans-serif';
        bctx.fillText(String(item.year), 96, 134);
        bctx.fillStyle = '#FEF08A';
        bctx.font = '700 18px "Barlow Condensed", system-ui, sans-serif';
        bctx.fillText('WORLD', 96, 194);
        bctx.fillText('CHAMPIONS', 96, 220);
      } else {
        bctx.fillStyle = '#F5D061';
        bctx.font = '900 72px "Barlow Condensed", system-ui, sans-serif';
        bctx.fillText(`#${item.jersey}`, 96, 136);
        bctx.fillStyle = '#F8FAFC';
        bctx.font = '700 20px "Barlow Condensed", system-ui, sans-serif';
        bctx.fillText(item.label, 96, 206);
        bctx.fillStyle = '#94A3B8';
        bctx.font = '700 14px "Barlow Condensed", system-ui, sans-serif';
        bctx.fillText('RETIRED', 96, 236);
      }
      const tex = new THREE.CanvasTexture(c);
      tex.colorSpace = THREE.SRGBColorSpace;
      rafterTextures.push(tex);
      const bannerMat = new THREE.MeshBasicMaterial({ map: tex, side: THREE.DoubleSide });
      const bannerMesh = new THREE.Mesh(bannerGeo, bannerMat);
      bannerMesh.position.set(-totalSpan / 2 + idx * 1.92, 9.45, -12.35);
      group.add(bannerMesh);
    });
  }

  let wasExcited = false;
  const updateCrowd = (nowSec: number, energy: number, frameParity: number) => {
    // 仅在有势头/高光欢呼时以 ~30fps 节流更新观众席人浪；平稳期 0 矩阵上传！
    if (energy < 0.08) {
      if (wasExcited) {
        wasExcited = false;
        for (let i = 0; i < fanCount; i++) {
          dummy.position.set(baseX[i], baseY[i], baseZ[i]);
          dummy.updateMatrix();
          bodyInst.setMatrixAt(i, dummy.matrix);
          dummy.position.set(baseX[i], baseY[i] + 0.37, baseZ[i]);
          dummy.updateMatrix();
          headInst.setMatrixAt(i, dummy.matrix);
        }
        bodyInst.instanceMatrix.needsUpdate = true;
        headInst.instanceMatrix.needsUpdate = true;
      }
      return;
    }
    if (frameParity % 2 !== 0) return;
    wasExcited = true;
    const amp = Math.min(0.36, 0.1 + energy * 0.26);
    for (let i = 0; i < fanCount; i++) {
      const hop = Math.abs(Math.sin(nowSec * 7.5 + basePhase[i])) * amp;
      dummy.position.set(baseX[i], baseY[i] + hop, baseZ[i]);
      dummy.updateMatrix();
      bodyInst.setMatrixAt(i, dummy.matrix);
      dummy.position.set(baseX[i], baseY[i] + 0.37 + hop, baseZ[i]);
      dummy.updateMatrix();
      headInst.setMatrixAt(i, dummy.matrix);
    }
    bodyInst.instanceMatrix.needsUpdate = true;
    headInst.instanceMatrix.needsUpdate = true;
  };

  return {
    group,
    ledTex,
    jumbotronTex,
    rafterTextures,
    scorersTableFallback: scorersTable,
    benchSeatsFallback,
    benchTorsoMeshes,
    benchTorsoFallbackGeo: benchTorsoGeo,
    benchHeadMeshes,
    benchHeadMat,
    benchChairAnchors,
    jumboGroup,
    jumboFallbackBox: jumboBox,
    jumboScreenMat: jumboMat,
    updateLedText,
    updateJumbotron,
    updateCrowd,
  };
}

/**
 * 同步在场 5 名真实球员身份至 5 个持久化球队实体：
 * 仍在场上的球员严格保留原实体坐标与速度（零瞬移/零换身），仅换人槽位平滑更新背号。
 */
export function syncTeamEntities(
  entities: PersistentPlayer3D[],
  lineup: SimOnCourtPlayer[] | undefined,
  fallbackActorId: string,
  fallbackJersey: number,
  isOffense: boolean
) {
  if (!lineup || lineup.length === 0) {
    if (isOffense && !entities.some((e) => e.playerId === fallbackActorId)) {
      entities[0].playerId = fallbackActorId;
      entities[0].jersey = fallbackJersey;
      entities[0].root.visible = true;
    }
    return;
  }

  const desired = lineup.slice(0, 5);
  const desiredIds = new Set(desired.map((p) => p.id));
  const assignedIds = new Set<string>();

  // 1. 已在场上的球员保持原物理实体不变
  for (const ent of entities) {
    if (ent.playerId && desiredIds.has(ent.playerId)) {
      const info = desired.find((p) => p.id === ent.playerId)!;
      ent.jersey = info.jersey;
      ent.posLabel = info.pos;
      ent.englishName = info.englishName ?? '';
      ent.root.visible = true;
      assignedIds.add(ent.playerId);
    }
  }

  // 2. 新替补上场的球员填入空缺槽位；若极端阵容 <5 人，则隐藏多余槽位防止幽灵人残留
  const newcomers = desired.filter((p) => !assignedIds.has(p.id));
  let ni = 0;
  for (const ent of entities) {
    if (ent.playerId && assignedIds.has(ent.playerId)) continue;
    const nextP = newcomers[ni++];
    if (nextP) {
      ent.playerId = nextP.id;
      ent.jersey = nextP.jersey;
      ent.posLabel = nextP.pos;
      ent.englishName = nextP.englishName ?? '';
      ent.root.visible = true;
    } else {
      ent.playerId = '';
      ent.englishName = '';
      ent.root.visible = false;
    }
  }
}


import * as THREE from 'three';
import type {
  FacialHairId,
  HairStyleId,
  PlayerAppearanceDNA,
} from './playerAppearanceDNA';

/**
 * 共享模块化外观几何体池（12 种发型 + 6 种面部毛发 + 复古护目镜 + 紧身压缩裤 + 护臂腕带）
 * 全部共享 BufferGeometry 零重复显存分配，10 名球员排列组合呈现千人千面！
 */
export interface CombinatorialAppearanceGeometries {
  hairBuzz: THREE.BufferGeometry;
  hairFadeCrown: THREE.BufferGeometry;
  hairAfro: THREE.BufferGeometry;
  hairHighTop: THREE.BufferGeometry;
  hairDreadStrand: THREE.BufferGeometry;
  hairCornrowRidge: THREE.BufferGeometry;
  hairCurlyPuff: THREE.BufferGeometry;
  hairLongFlow: THREE.BufferGeometry;
  hairManbunKnot: THREE.BufferGeometry;
  hairSidePart: THREE.BufferGeometry;
  beardGoatee: THREE.BufferGeometry;
  beardFull: THREE.BufferGeometry;
  beardBushy: THREE.BufferGeometry;
  beardMustache: THREE.BufferGeometry;
  goggleLens: THREE.BufferGeometry;
  goggleStrap: THREE.BufferGeometry;
  wristband: THREE.BufferGeometry;
  tightsLegFull: THREE.BufferGeometry;
  tightsLegThreeQtr: THREE.BufferGeometry;
  shoeHighCollar: THREE.BufferGeometry;
}

export function createCombinatorialAppearanceGeometries(): CombinatorialAppearanceGeometries {
  return {
    hairBuzz: new THREE.SphereGeometry(0.191, 12, 8, 0, Math.PI * 2, 0, Math.PI * 0.48),
    hairFadeCrown: new THREE.CylinderGeometry(0.172, 0.184, 0.085, 12),
    hairAfro: new THREE.SphereGeometry(0.245, 14, 12),
    hairHighTop: new THREE.CylinderGeometry(0.168, 0.176, 0.145, 12),
    hairDreadStrand: new THREE.CylinderGeometry(0.021, 0.017, 0.19, 6),
    hairCornrowRidge: new THREE.CylinderGeometry(0.018, 0.018, 0.24, 6),
    hairCurlyPuff: new THREE.SphereGeometry(0.068, 8, 8),
    hairLongFlow: new THREE.SphereGeometry(0.215, 12, 10, 0, Math.PI * 2, 0, Math.PI * 0.68),
    hairManbunKnot: new THREE.SphereGeometry(0.065, 8, 8),
    hairSidePart: new THREE.SphereGeometry(0.198, 12, 9, 0, Math.PI * 2, 0, Math.PI * 0.54),
    beardGoatee: new THREE.BoxGeometry(0.095, 0.075, 0.055),
    beardFull: new THREE.SphereGeometry(0.176, 12, 8, 0, Math.PI * 2, Math.PI * 0.56, Math.PI * 0.42),
    beardBushy: new THREE.ConeGeometry(0.145, 0.19, 10),
    beardMustache: new THREE.BoxGeometry(0.105, 0.026, 0.032),
    goggleLens: new THREE.BoxGeometry(0.24, 0.062, 0.055),
    goggleStrap: new THREE.TorusGeometry(0.184, 0.014, 6, 18),
    wristband: new THREE.CylinderGeometry(0.053, 0.052, 0.06, 10),
    tightsLegFull: new THREE.CylinderGeometry(0.068, 0.056, 0.28, 10),
    tightsLegThreeQtr: new THREE.CylinderGeometry(0.071, 0.062, 0.17, 10),
    shoeHighCollar: new THREE.CylinderGeometry(0.064, 0.068, 0.075, 10),
  };
}

export function disposeCombinatorialAppearanceGeometries(
  g: CombinatorialAppearanceGeometries
): void {
  Object.values(g).forEach((geo) => geo.dispose());
}

export interface RigAppearanceHandles {
  hairMat: THREE.MeshStandardMaterial;
  beardMat: THREE.MeshStandardMaterial;
  sleeveMat: THREE.MeshStandardMaterial;
  tightsMat: THREE.MeshStandardMaterial;
  headbandMat: THREE.MeshStandardMaterial;
  shoeMat: THREE.MeshStandardMaterial;
  hairNodes: Record<Exclude<HairStyleId, 'bald'>, THREE.Object3D>;
  beardNodes: Record<Exclude<FacialHairId, 'none'>, THREE.Object3D>;
  gogglesGroup: THREE.Group;
  leftSleeveMeshes: [THREE.Mesh, THREE.Mesh]; // [elbowBall, foreArm]
  rightSleeveMeshes: [THREE.Mesh, THREE.Mesh];
  leftWristband: THREE.Mesh;
  rightWristband: THREE.Mesh;
  leftTightsFull: THREE.Mesh;
  rightTightsFull: THREE.Mesh;
  leftTightsThreeQtr: THREE.Mesh;
  rightTightsThreeQtr: THREE.Mesh;
  leftHighCollar: THREE.Mesh;
  rightHighCollar: THREE.Mesh;
  leftThighMesh: THREE.Mesh;
  rightThighMesh: THREE.Mesh;
  leftCalfMesh: THREE.Mesh;
  rightCalfMesh: THREE.Mesh;
  /** 高精度 Sculta 模块化肢体热插拔槽位句柄（异步加载就绪后自动接管材质与体型 DNA！） */
  sculptedLeftForearmMesh?: THREE.Mesh | null;
  sculptedRightForearmMesh?: THREE.Mesh | null;
  sculptedLeftQuadMesh?: THREE.Mesh | null;
  sculptedRightQuadMesh?: THREE.Mesh | null;
  sculptedLeftCalfMesh?: THREE.Mesh | null;
  sculptedRightCalfMesh?: THREE.Mesh | null;
  sculptedLeftThighGroup?: THREE.Group | null;
  sculptedRightThighGroup?: THREE.Group | null;
  sculptedLeftCalfGroup?: THREE.Group | null;
  sculptedRightCalfGroup?: THREE.Group | null;
  hasSculptedShoes?: boolean;
  lipMeshes?: THREE.Mesh[];
}

/**
 * 为头部构建 12 种组合发型节点 + 6 种面部毛发节点 + 复古护目镜（全部复用共享几何，切换 O(1) 零重建！）
 */
export function attachHeadAppearanceNodes(
  headPivot: THREE.Group,
  appGeos: CombinatorialAppearanceGeometries
): {
  hairMat: THREE.MeshStandardMaterial;
  beardMat: THREE.MeshStandardMaterial;
  hairNodes: Record<Exclude<HairStyleId, 'bald'>, THREE.Object3D>;
  beardNodes: Record<Exclude<FacialHairId, 'none'>, THREE.Object3D>;
  gogglesGroup: THREE.Group;
} {
  const hairMat = new THREE.MeshStandardMaterial({ color: 0x161414, roughness: 0.86 });
  const beardMat = new THREE.MeshStandardMaterial({ color: 0x161414, roughness: 0.9 });

  const hairBuzz = new THREE.Mesh(appGeos.hairBuzz, hairMat);
  hairBuzz.position.y = 0.225;

  const hairShortFade = new THREE.Group();
  const fadeCap = new THREE.Mesh(appGeos.hairBuzz, hairMat);
  fadeCap.position.y = 0.23;
  const fadeTop = new THREE.Mesh(appGeos.hairFadeCrown, hairMat);
  fadeTop.position.y = 0.345;
  hairShortFade.add(fadeCap, fadeTop);

  const hairAfro = new THREE.Mesh(appGeos.hairAfro, hairMat);
  hairAfro.position.set(0, 0.275, -0.025);

  const hairHighTop = new THREE.Group();
  const htBase = new THREE.Mesh(appGeos.hairBuzz, hairMat);
  htBase.position.y = 0.228;
  const htTower = new THREE.Mesh(appGeos.hairHighTop, hairMat);
  htTower.position.y = 0.375;
  hairHighTop.add(htBase, htTower);

  const hairCornrows = new THREE.Group();
  const crBase = new THREE.Mesh(appGeos.hairBuzz, hairMat);
  crBase.position.y = 0.224;
  hairCornrows.add(crBase);
  for (let i = -2; i <= 2; i++) {
    const ridge = new THREE.Mesh(appGeos.hairCornrowRidge, hairMat);
    ridge.rotation.x = Math.PI * 0.45;
    ridge.position.set(i * 0.048, 0.345 - Math.abs(i) * 0.015, -0.02);
    hairCornrows.add(ridge);
  }

  const hairDreadlocks = new THREE.Group();
  const drBase = new THREE.Mesh(appGeos.hairBuzz, hairMat);
  drBase.position.y = 0.228;
  hairDreadlocks.add(drBase);
  for (let i = 0; i < 9; i++) {
    const angle = (i / 9) * Math.PI * 2;
    const strand = new THREE.Mesh(appGeos.hairDreadStrand, hairMat);
    const r = 0.165;
    strand.position.set(Math.sin(angle) * r, 0.255, Math.cos(angle) * r - 0.025);
    strand.rotation.z = -Math.sin(angle) * 0.28;
    strand.rotation.x = Math.cos(angle) * 0.26;
    hairDreadlocks.add(strand);
  }

  const hairCurlyMop = new THREE.Group();
  const cmBase = new THREE.Mesh(appGeos.hairBuzz, hairMat);
  cmBase.position.y = 0.226;
  hairCurlyMop.add(cmBase);
  const puffOffsets: Array<[number, number, number]> = [
    [0, 0.385, 0.03], [-0.09, 0.365, 0.02], [0.09, 0.365, 0.02],
    [-0.12, 0.33, -0.06], [0.12, 0.33, -0.06], [0, 0.36, -0.09],
  ];
  for (const [px, py, pz] of puffOffsets) {
    const puff = new THREE.Mesh(appGeos.hairCurlyPuff, hairMat);
    puff.position.set(px, py, pz);
    hairCurlyMop.add(puff);
  }

  const hairLongFlow = new THREE.Group();
  const lfTop = new THREE.Mesh(appGeos.hairLongFlow, hairMat);
  lfTop.position.set(0, 0.23, -0.035);
  lfTop.scale.set(1.02, 0.96, 1.15);
  const lfBack = new THREE.Mesh(appGeos.hairFadeCrown, hairMat);
  lfBack.position.set(0, 0.17, -0.13);
  lfBack.scale.set(0.95, 1.55, 0.65);
  hairLongFlow.add(lfTop, lfBack);

  const hairReceding = new THREE.Mesh(appGeos.hairBuzz, hairMat);
  hairReceding.position.set(0, 0.242, -0.036);
  hairReceding.scale.set(0.96, 0.92, 0.94);

  const hairManbun = new THREE.Group();
  const mbBase = new THREE.Mesh(appGeos.hairBuzz, hairMat);
  mbBase.position.y = 0.226;
  const mbKnot = new THREE.Mesh(appGeos.hairManbunKnot, hairMat);
  mbKnot.position.set(0, 0.335, -0.175);
  hairManbun.add(mbBase, mbKnot);

  const hairSidePart = new THREE.Mesh(appGeos.hairSidePart, hairMat);
  hairSidePart.position.set(0.012, 0.234, 0.005);
  hairSidePart.scale.set(1.03, 1.0, 1.03);

  const hairNodes: Record<Exclude<HairStyleId, 'bald'>, THREE.Object3D> = {
    buzz: hairBuzz,
    'short-fade': hairShortFade,
    afro: hairAfro,
    'high-top': hairHighTop,
    cornrows: hairCornrows,
    dreadlocks: hairDreadlocks,
    'curly-mop': hairCurlyMop,
    'long-flow': hairLongFlow,
    'receding-vet': hairReceding,
    manbun: hairManbun,
    'side-part': hairSidePart,
  };
  Object.values(hairNodes).forEach((node) => {
    node.visible = false;
    headPivot.add(node);
  });

  // 6 种组合面部毛发
  const goatee = new THREE.Mesh(appGeos.beardGoatee, beardMat);
  goatee.position.set(0, 0.115, 0.165);

  const fullBeard = new THREE.Mesh(appGeos.beardFull, beardMat);
  fullBeard.position.set(0, 0.195, 0.025);

  const bushyBeard = new THREE.Group();
  const bbBase = new THREE.Mesh(appGeos.beardFull, beardMat);
  bbBase.position.set(0, 0.19, 0.03);
  const bbChin = new THREE.Mesh(appGeos.beardBushy, beardMat);
  bbChin.rotation.x = Math.PI;
  bbChin.position.set(0, 0.055, 0.13);
  bushyBeard.add(bbBase, bbChin);

  const mustache = new THREE.Mesh(appGeos.beardMustache, beardMat);
  mustache.position.set(0, 0.155, 0.182);

  const stubble = new THREE.Mesh(appGeos.beardFull, beardMat);
  stubble.position.set(0, 0.2, 0.018);
  stubble.scale.set(0.98, 0.96, 0.98);

  const beardNodes: Record<Exclude<FacialHairId, 'none'>, THREE.Object3D> = {
    goatee,
    'full-beard': fullBeard,
    'bushy-beard': bushyBeard,
    mustache,
    stubble,
  };
  Object.values(beardNodes).forEach((node) => {
    node.visible = false;
    headPivot.add(node);
  });

  // 复古护目镜（贾巴尔 / 沃西 / 格兰特）
  const gogglesGroup = new THREE.Group();
  const lensMat = new THREE.MeshStandardMaterial({
    color: 0xe2e8f0,
    roughness: 0.15,
    metalness: 0.55,
    transparent: true,
    opacity: 0.78,
  });
  const strapMat = new THREE.MeshStandardMaterial({ color: 0x0f172a, roughness: 0.65 });
  const lens = new THREE.Mesh(appGeos.goggleLens, lensMat);
  lens.position.set(0, 0.23, 0.17);
  const strap = new THREE.Mesh(appGeos.goggleStrap, strapMat);
  strap.rotation.x = Math.PI / 2;
  strap.position.set(0, 0.23, 0);
  gogglesGroup.add(lens, strap);
  gogglesGroup.visible = false;
  headPivot.add(gogglesGroup);

  return { hairMat, beardMat, hairNodes, beardNodes, gogglesGroup };
}

/**
 * 将组合外观 DNA O(1) 实时应用到 24 关节球员模型（肤色、发型、胡须、护臂、压缩裤、护目镜、发带、球鞋、时代球裤长度、6 维体型）
 */
export function applyAppearanceToHandles(
  handles: RigAppearanceHandles,
  skinMat: THREE.MeshStandardMaterial,
  headbandMesh: THREE.Mesh,
  shortsSlot: THREE.Group,
  dna: PlayerAppearanceDNA,
  teamSide: 'home' | 'away',
  primaryHex: string
): void {
  skinMat.color.setHex(dna.skinHex);
  handles.hairMat.color.setHex(dna.hairHex);
  handles.beardMat.color.setHex(dna.hairHex);
  handles.sleeveMat.color.setHex(teamSide === 'home' ? 0xf8fafc : 0x111827);
  handles.tightsMat.color.setHex(teamSide === 'home' ? 0xf1f5f9 : 0x0f172a);
  handles.headbandMat.color.set(primaryHex);
  handles.shoeMat.color.setHex(dna.shoeAccentHex);

  // 发型切换（12 选 1）
  for (const [styleId, node] of Object.entries(handles.hairNodes)) {
    node.visible = dna.hairStyle === styleId;
  }

  // 面部毛发切换（6 选 1）
  for (const [beardId, node] of Object.entries(handles.beardNodes)) {
    node.visible = dna.facialHair === beardId;
  }

  headbandMesh.visible = dna.hasHeadband;
  handles.gogglesGroup.visible = dna.hasGoggles;

  // 投篮护臂袖套切换（左/右/双/无 —— 同时同步程序化降级网格与高精度雕塑前臂 GLB！）
  const leftSleeveOn = dna.armSleeve === 'left' || dna.armSleeve === 'both';
  const rightSleeveOn = dna.armSleeve === 'right' || dna.armSleeve === 'both';
  handles.leftSleeveMeshes[0].material = leftSleeveOn ? handles.sleeveMat : skinMat;
  handles.leftSleeveMeshes[1].material = leftSleeveOn ? handles.sleeveMat : skinMat;
  handles.rightSleeveMeshes[0].material = rightSleeveOn ? handles.sleeveMat : skinMat;
  handles.rightSleeveMeshes[1].material = rightSleeveOn ? handles.sleeveMat : skinMat;
  if (handles.sculptedLeftForearmMesh) {
    handles.sculptedLeftForearmMesh.material = leftSleeveOn ? handles.sleeveMat : skinMat;
  }
  if (handles.sculptedRightForearmMesh) {
    handles.sculptedRightForearmMesh.material = rightSleeveOn ? handles.sleeveMat : skinMat;
  }

  // 雕塑双唇自动贴合球员肤色深度
  if (handles.lipMeshes && handles.lipMeshes.length > 0) {
    const lipMat = handles.lipMeshes[0].material as THREE.MeshStandardMaterial;
    if (lipMat?.color) {
      lipMat.color.setHex(dna.skinHex).multiplyScalar(0.76);
    }
  }

  handles.leftWristband.visible = dna.hasWristbands;
  handles.rightWristband.visible = dna.hasWristbands;

  // 腿部紧身压缩裤（全长 / 七分 / 单腿 / 无 —— 同时同步高精度雕塑股四头肌与小腿 GLB！）
  const hasSculptedLegs = Boolean(handles.sculptedLeftCalfMesh);
  handles.leftTightsFull.visible = !hasSculptedLegs && dna.legTights === 'full';
  handles.rightTightsFull.visible = !hasSculptedLegs && dna.legTights === 'full';
  handles.leftTightsThreeQtr.visible =
    !hasSculptedLegs && (dna.legTights === 'three-quarter' || dna.legTights === 'one-leg');
  handles.rightTightsThreeQtr.visible = !hasSculptedLegs && dna.legTights === 'three-quarter';

  const leftUpperTights =
    dna.legTights === 'full' || dna.legTights === 'three-quarter' || dna.legTights === 'one-leg';
  const rightUpperTights = dna.legTights === 'full' || dna.legTights === 'three-quarter';
  if (handles.sculptedLeftQuadMesh) {
    handles.sculptedLeftQuadMesh.material = leftUpperTights ? handles.tightsMat : skinMat;
  }
  if (handles.sculptedRightQuadMesh) {
    handles.sculptedRightQuadMesh.material = rightUpperTights ? handles.tightsMat : skinMat;
  }
  if (handles.sculptedLeftCalfMesh) {
    handles.sculptedLeftCalfMesh.material =
      dna.legTights === 'full' ? handles.tightsMat : skinMat;
  }
  if (handles.sculptedRightCalfMesh) {
    handles.sculptedRightCalfMesh.material =
      dna.legTights === 'full' ? handles.tightsMat : skinMat;
  }

  // 球鞋高低帮（高精度 Sculta 战靴就绪后屏蔽降级圆柱鞋帮，彻底杜绝穿模！）
  const isHigh = dna.shoeStyle === 'high-top' || dna.shoeStyle === 'retro';
  handles.leftHighCollar.visible = isHigh && !handles.hasSculptedShoes;
  handles.rightHighCollar.visible = isHigh && !handles.hasSculptedShoes;

  // 时代球裤版型（1980s 超短裤 / 2000s 宽大长球裤 / 现代修身短裤）
  const shortsYScale =
    dna.shortsFit === 'retro-short' ? 0.82 : dna.shortsFit === 'baggy-2000s' ? 1.2 : 1.0;
  const shortsXZBonus =
    dna.shortsFit === 'baggy-2000s' ? 1.1 : dna.shortsFit === 'retro-short' ? 0.94 : 1.0;
  shortsSlot.scale.set(
    (0.9 + dna.shoulderWidth * 0.1) * shortsXZBonus,
    shortsYScale,
    (0.92 + dna.torsoDepth * 0.08) * shortsXZBonus
  );

  // 腿部肌肉纬度微调（程序化网格 + 高精度雕塑模块同步缩放！）
  handles.leftThighMesh.scale.set(dna.legMuscle, 1, dna.legMuscle);
  handles.rightThighMesh.scale.set(dna.legMuscle, 1, dna.legMuscle);
  handles.leftCalfMesh.scale.set(dna.legMuscle, 1, dna.legMuscle);
  handles.rightCalfMesh.scale.set(dna.legMuscle, 1, dna.legMuscle);
  if (handles.sculptedLeftThighGroup) {
    handles.sculptedLeftThighGroup.scale.set(dna.legMuscle * shortsXZBonus, 1, dna.legMuscle * shortsXZBonus);
  }
  if (handles.sculptedRightThighGroup) {
    handles.sculptedRightThighGroup.scale.set(dna.legMuscle * shortsXZBonus, 1, dna.legMuscle * shortsXZBonus);
  }
  if (handles.sculptedLeftCalfGroup) {
    handles.sculptedLeftCalfGroup.scale.set(dna.legMuscle, 1, dna.legMuscle);
  }
  if (handles.sculptedRightCalfGroup) {
    handles.sculptedRightCalfGroup.scale.set(dna.legMuscle, 1, dna.legMuscle);
  }
}

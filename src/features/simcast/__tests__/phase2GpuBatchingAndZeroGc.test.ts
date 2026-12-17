import * as THREE from 'three';
import { describe, expect, it, vi } from 'vitest';
import {
  instantiateInstancedBenchSet,
  mergeTemplateMeshesByRole,
  type ScultaAssetPack,
} from '../scultaAssetLoader';
import { syncRigSculptedHairOnDemand, type ActiveSculptedHairSlot } from '../SimCastCourt3D';
import {
  applyPlayerAppearanceDNA,
  applyPoseToRig,
  buildArticulatedRig,
  createSharedRigGeometries,
  createZeroPose,
  disposeSharedRigGeometries,
} from '../proceduralAnimEngine';
import { resolvePlayerAppearanceDNA } from '../playerAppearanceDNA';
import {
  createCameraDirectorOutput,
  evaluateCameraDirector,
  findCameraSightlineOccluder,
  isCameraSightlineOccluded,
  type CameraDirectorInput,
} from '../cameraDirector';
import {
  SimCastVisualAuditTracker,
  evaluateFocusScreenFraming,
  evaluateForegroundPlayerAreaPct,
} from '../visualAudit';
import { createDualFootLockState, solveDualFootGroundedLegIK } from '../biomechanicsIK';

function countGeometryTriangles(geo: THREE.BufferGeometry): number {
  if (geo.index) return Math.round(geo.index.count / 3);
  const pos = geo.attributes.position;
  return pos ? Math.round(pos.count / 3) : 0;
}

describe('Phase 2 SimCast GPU Batching, Index Preservation, Hair-on-Demand & Zero-GC Hot Loops', () => {
  it('preserves index buffers during role merge, prevents vertex bloat with cylindrical UVs, and reuses a single static PLACEHOLDER_MAT', () => {
    // 构造多子网格索引场景（移除 UV 模拟真实 GLB 资产，验证 withCylUV=true 依然保持索引缓冲！）
    const root = new THREE.Group();
    const g1 = new THREE.SphereGeometry(0.24, 16, 12);
    g1.deleteAttribute('uv');
    const g2 = new THREE.CylinderGeometry(0.22, 0.18, 0.56, 16);
    g2.deleteAttribute('uv');
    const g3 = new THREE.BoxGeometry(0.3, 0.2, 0.3);
    g3.deleteAttribute('uv');

    const rawTriangles = countGeometryTriangles(g1) + countGeometryTriangles(g2);
    const nonIndexedVertCount = rawTriangles * 3;

    const m1 = new THREE.Mesh(g1, new THREE.MeshStandardMaterial({ name: 'jersey_torso_a' }));
    const m2 = new THREE.Mesh(g2, new THREE.MeshStandardMaterial({ name: 'jersey_torso_b' }));
    m2.position.y = -0.3;
    const m3 = new THREE.Mesh(g3, new THREE.MeshStandardMaterial({ name: 'jersey_trim' }));
    root.add(m1, m2, m3);

    const merged = mergeTemplateMeshesByRole(root, true, (name) =>
      name.includes('trim') ? 'jersey_trim' : 'jersey_torso'
    );

    const meshes: THREE.Mesh[] = [];
    merged.traverse((obj) => {
      if (obj instanceof THREE.Mesh) meshes.push(obj);
    });
    expect(meshes.length).toBe(2);

    // 两个材质槽必须共用同一个模块级静态 PLACEHOLDER_MAT 实例（零按角色重复 new Material）
    expect(meshes[0].material).toBe(meshes[1].material);
    expect((meshes[0].material as THREE.Material).userData.scultaShared).toBe(true);

    const torsoMesh = meshes.find((m) => m.name === 'jersey_torso')!;
    expect(torsoMesh).toBeDefined();
    // 索引缓冲完整保留！
    expect(torsoMesh.geometry.index).not.toBeNull();
    expect(countGeometryTriangles(torsoMesh.geometry)).toBe(rawTriangles);
    // 保留索引缓冲后顶点数远低于非索引版本（至少减少 60% 以上）
    const indexedVerts = torsoMesh.geometry.attributes.position.count;
    expect(indexedVerts).toBeLessThan(nonIndexedVertCount * 0.4);

    // 校验所有索引三角形柱面 UV 均无缝撕裂（每三角形 maxU - minU <= 0.55）
    const idxAttr = torsoMesh.geometry.index!;
    const uvAttr = torsoMesh.geometry.attributes.uv as THREE.BufferAttribute;
    expect(uvAttr.count).toBe(indexedVerts);
    for (let t = 0; t < idxAttr.count; t += 3) {
      const u0 = uvAttr.getX(idxAttr.getX(t));
      const u1 = uvAttr.getX(idxAttr.getX(t + 1));
      const u2 = uvAttr.getX(idxAttr.getX(t + 2));
      expect(Math.max(u0, u1, u2) - Math.min(u0, u1, u2)).toBeLessThanOrEqual(0.55);
    }

    for (const m of meshes) m.geometry.dispose();
  });

  it('safely merges mixed indexed and non-indexed sub-geometries in the same role bucket without returning null', () => {
    const root = new THREE.Group();
    const indexedBox = new THREE.BoxGeometry(0.4, 0.4, 0.4);
    const nonIndexedSphere = new THREE.SphereGeometry(0.25, 8, 8).toNonIndexed();
    const expectedTris =
      countGeometryTriangles(indexedBox) + countGeometryTriangles(nonIndexedSphere);

    root.add(
      new THREE.Mesh(indexedBox, new THREE.MeshStandardMaterial({ name: 'part_a' })),
      new THREE.Mesh(nonIndexedSphere, new THREE.MeshStandardMaterial({ name: 'part_b' }))
    );

    const merged = mergeTemplateMeshesByRole(root, false, () => 'all');
    const meshes: THREE.Mesh[] = [];
    merged.traverse((obj) => {
      if (obj instanceof THREE.Mesh) meshes.push(obj);
    });
    expect(meshes.length).toBe(1);
    expect(meshes[0].geometry.index).toBeNull();
    expect(countGeometryTriangles(meshes[0].geometry)).toBe(expectedTris);
    meshes[0].geometry.dispose();
  });

  it('renders instanced bench players with lightweight low-poly geometry (<400 tris/player, saving >54k tris vs high-poly GLB)', () => {
    const chairSeatGeo = new THREE.BoxGeometry(0.45, 0.45, 0.45);
    chairSeatGeo.userData.scultaShared = true;
    const chairTemplate = new THREE.Group();
    const seatMesh = new THREE.Mesh(chairSeatGeo, new THREE.MeshStandardMaterial());
    seatMesh.name = 'seat';
    const frameMesh = new THREE.Mesh(chairSeatGeo, new THREE.MeshStandardMaterial());
    frameMesh.name = 'frame';
    const accentMesh = new THREE.Mesh(chairSeatGeo, new THREE.MeshStandardMaterial());
    accentMesh.name = 'accent';
    chairTemplate.add(seatMesh, frameMesh, accentMesh);

    // 模拟高模 5,872 三角面（躯干 2,688 + 头雕 3,184）传入 pack，验证 bench 不再使用高模！
    const highPolyTorso = new THREE.SphereGeometry(0.25, 42, 34);
    const highPolyHead = new THREE.SphereGeometry(0.15, 46, 36);
    const highPolyPerPlayerTris =
      countGeometryTriangles(highPolyTorso) + countGeometryTriangles(highPolyHead);
    expect(highPolyPerPlayerTris).toBeGreaterThan(5500);

    const pack = {
      benchChairTemplate: chairTemplate,
      torsoGeometry: highPolyTorso,
      headShellGeometry: highPolyHead,
    } as unknown as ScultaAssetPack;

    const anchors = Array.from({ length: 10 }, (_, idx) => ({
      x: -6 + idx * 1.3,
      z: -8.25,
      teamHex: idx < 5 ? '#552583' : '#007A33',
    }));
    const benchHeadMat = new THREE.MeshStandardMaterial({ color: 0xc8a382 });
    const benchGroup = instantiateInstancedBenchSet(pack, anchors, benchHeadMat);

    const instMeshes: THREE.InstancedMesh[] = [];
    benchGroup.traverse((obj) => {
      if (obj instanceof THREE.InstancedMesh) instMeshes.push(obj);
    });
    // 3 椅件 + 1 替补躯干 + 1 替补头雕 = 5 Instanced Draw Calls
    expect(instMeshes.length).toBe(5);

    const torsoInst = instMeshes[3];
    const headInst = instMeshes[4];
    expect(torsoInst.geometry).not.toBe(highPolyTorso);
    expect(headInst.geometry).not.toBe(highPolyHead);
    expect(torsoInst.geometry.userData.scultaShared).toBe(true);
    expect(headInst.geometry.userData.scultaShared).toBe(true);
    expect(torsoInst.geometry.index).not.toBeNull();
    expect(headInst.geometry.index).not.toBeNull();

    const lowPolyPerPlayerTris =
      countGeometryTriangles(torsoInst.geometry) + countGeometryTriangles(headInst.geometry);
    expect(lowPolyPerPlayerTris).toBeLessThan(400);
    // 10 名替补合批较旧版节省 > 54,000 三角面！
    expect((highPolyPerPlayerTris - lowPolyPerPlayerTris) * 10).toBeGreaterThan(54000);

    chairSeatGeo.dispose();
    highPolyTorso.dispose();
    highPolyHead.dispose();
    benchHeadMat.dispose();
  });

  it('mounts only 1 sculpted hair subtree on demand per player, swaps cleanly on hairStyle change, and mounts 0 for bald', () => {
    const sharedGeos = createSharedRigGeometries();
    const rig = buildArticulatedRig(
      sharedGeos,
      'home',
      0,
      new THREE.Color('#552583'),
      new THREE.Color('#FDB927'),
      0xc6946b
    );
    const bodyGroup = new THREE.Group();
    bodyGroup.add(rig.pelvisPivot);

    const makeHairTpl = (tag: string) => {
      const g = new THREE.Group();
      const geo = new THREE.SphereGeometry(0.16, 8, 6);
      geo.userData.scultaShared = true;
      const m = new THREE.Mesh(geo, new THREE.MeshStandardMaterial());
      m.name = tag;
      g.add(m);
      return g;
    };
    const pack = {
      hairTemplates: {
        fade: makeHairTpl('fade'),
        afro: makeHairTpl('afro'),
        dreads: makeHairTpl('dreads'),
        'long-flow': makeHairTpl('long-flow'),
      },
    } as unknown as ScultaAssetPack;

    // 初始 headPivot 挂载了全部 11 组程序化发型
    expect(Object.values(rig.appearance.hairNodes).filter((n) => n.parent === rig.headPivot).length).toBe(11);

    const slot: ActiveSculptedHairSlot = { style: null, group: null, fallbackDetached: false };
    const countSculptedHairInHeadSlot = () =>
      rig.headSlot.children.filter((c) => c === slot.group).length;

    // 1. 挂载 afro：全部 11 组回退发型从 headPivot 彻底移除，headSlot 仅挂载 1 组雕塑发型
    syncRigSculptedHairOnDemand(rig, slot, 'afro', pack);
    expect(Object.values(rig.appearance.hairNodes).filter((n) => n.parent !== null).length).toBe(0);
    expect(slot.group).not.toBeNull();
    expect(countSculptedHairInHeadSlot()).toBe(1);
    const afroGroup = slot.group!;

    // 2. 切换至 dreadlocks：旧 afroGroup 彻底卸除，仅挂载 1 组新 dreads 发型
    syncRigSculptedHairOnDemand(rig, slot, 'dreadlocks', pack);
    expect(afroGroup.parent).toBeNull();
    expect(slot.group).not.toBeNull();
    expect(slot.group).not.toBe(afroGroup);
    expect(countSculptedHairInHeadSlot()).toBe(1);

    // 3. 切换至 bald：卸除雕塑发型，场景树中 0 组发型节点
    syncRigSculptedHairOnDemand(rig, slot, 'bald', pack);
    expect(slot.group).toBeNull();
    expect(countSculptedHairInHeadSlot()).toBe(0);

    // 4. applyPlayerAppearanceDNA 仍能安全执行且不会把已卸除节点重新挂回场景树
    const dna = resolvePlayerAppearanceDNA('LeBron James', 'lbj', 'SF', 1.04, 1.08, 1.06, 2026);
    expect(() =>
      applyPlayerAppearanceDNA(rig, bodyGroup, dna, 'home', '#552583')
    ).not.toThrow();
    expect(Object.values(rig.appearance.hairNodes).filter((n) => n.parent !== null).length).toBe(0);

    disposeSharedRigGeometries(sharedGeos);
  });

  it('keeps evaluateCameraDirector, visualAudit, and solveDualFootGroundedLegIK zero-GC and limb-scoped', () => {
    const focusPos = new THREE.Vector3(4.2, 0, -1.5);
    const otherPositions = [
      focusPos,
      new THREE.Vector3(3.1, 0, 2.2),
      new THREE.Vector3(6.4, 0, -0.8),
    ];
    const input: CameraDirectorInput = {
      mode: 'closeup',
      replayMode: false,
      fovDeg: 36,
      aspect: 16 / 9,
      playbackSec: 1.4,
      tNorm: 0.45,
      tReleaseSec: 2.1,
      tImpactSec: 2.6,
      tPlayEndSec: 3.2,
      offSign: 1,
      isShotPlay: true,
      isDunk: false,
      isBlock: false,
      isFreeThrow: false,
      isHighlight: false,
      isIsoDribble: false,
      focusPos,
      focusJumpY: 0,
      focusHeightMeters: 2.02,
      actorPos: focusPos,
      ballPos: new THREE.Vector3(4.4, 1.0, -1.4),
      otherPlayerPositions: otherPositions,
    };

    const allocOut = evaluateCameraDirector(input, null);
    const scratchOut = createCameraDirectorOutput();
    const reusedOut = evaluateCameraDirector(input, null, scratchOut);
    expect(reusedOut).toBe(scratchOut);
    expect(reusedOut.desiredPos.distanceTo(allocOut.desiredPos)).toBeLessThan(1e-6);
    expect(reusedOut.desiredLook.distanceTo(allocOut.desiredLook)).toBeLessThan(1e-6);
    expect(
      isCameraSightlineOccluded(reusedOut.desiredPos, reusedOut.desiredLook)
    ).toBe(findCameraSightlineOccluder(reusedOut.desiredPos, reusedOut.desiredLook) !== null);

    // 校验 visualAudit 复用 out 参数与 alloc 路径完全等价
    const cam = new THREE.PerspectiveCamera(36, 16 / 9, 0.1, 125);
    cam.position.copy(reusedOut.desiredPos);
    cam.lookAt(reusedOut.desiredLook);
    cam.updateMatrixWorld();

    const framingAlloc = evaluateFocusScreenFraming(cam, focusPos, 0, 2.02);
    const framingScratch = { heightRatio: 0, headroomRatio: 0, inSafeFrame: false };
    const framingReused = evaluateFocusScreenFraming(cam, focusPos, 0, 2.02, framingScratch);
    expect(framingReused).toBe(framingScratch);
    expect(framingReused).toEqual(framingAlloc);
    expect(evaluateForegroundPlayerAreaPct(cam, focusPos, otherPositions)).toBeGreaterThanOrEqual(0);

    const tracker = new SimCastVisualAuditTracker();
    for (let i = 1; i <= 20; i++) tracker.recordFrame(10 + i, false);
    expect(tracker.getP95FrameTimeMs()).toBe(30);

    // 校验 solveDualFootGroundedLegIK 不再对整具身体调用 bodyGroup.updateMatrixWorld(true)
    const sharedGeos = createSharedRigGeometries();
    const rig = buildArticulatedRig(
      sharedGeos,
      'home',
      0,
      new THREE.Color('#552583'),
      new THREE.Color('#FDB927'),
      0xc6946b
    );
    const bodyGroup = new THREE.Group();
    bodyGroup.add(rig.pelvisPivot);
    applyPoseToRig(rig, createZeroPose());
    const footState = createDualFootLockState();

    const fullBodySpy = vi.spyOn(bodyGroup, 'updateMatrixWorld');
    solveDualFootGroundedLegIK(rig, bodyGroup, footState, {
      jumpY: 0,
      speed: 0,
      stridePhase: 0,
      dtSec: 1 / 60,
      heightScale: 1.0,
      contactMask: 0,
      mocapMatched: false,
      action: 'idle',
    });
    expect(fullBodySpy).not.toHaveBeenCalled();
    expect(footState.left.locked).toBe(true);
    expect(footState.right.locked).toBe(true);
    expect(footState.lastLeftDrift).toBeLessThan(0.02);
    expect(footState.lastRightDrift).toBeLessThan(0.02);

    fullBodySpy.mockRestore();
    disposeSharedRigGeometries(sharedGeos);
  });
});

import * as THREE from 'three';
import { HOOP_X } from '@/engine/courtGeometry';
import type { SimCameraMode } from './SimCastCourt3D';

export type ReplayCameraCut = 'baseline-closeup' | 'side-slowmo' | 'rim-landing';

export interface ArenaOccluderBox {
  readonly id: string;
  readonly minX: number;
  readonly maxX: number;
  readonly minY: number;
  readonly maxY: number;
  readonly minZ: number;
  readonly maxZ: number;
}

/**
 * 球馆静态遮挡体包围盒清单（篮架立柱/底座、技术台、三面 LED 围栏与看台墙体）
 * 用于相机的零穿模安全包络与射线避障检测。
 */
export const ARENA_OCCLUDER_BOXES: readonly ArenaOccluderBox[] = [
  // 左侧篮架底座与立柱
  { id: 'stanchion-left', minX: -(HOOP_X + 2.4), maxX: -(HOOP_X + 0.55), minY: 0, maxY: 4.5, minZ: -1.15, maxZ: 1.15 },
  // 右侧篮架底座与立柱
  { id: 'stanchion-right', minX: HOOP_X + 0.55, maxX: HOOP_X + 2.4, minY: 0, maxY: 4.5, minZ: -1.15, maxZ: 1.15 },
  // 远侧技术台
  { id: 'scorers-table', minX: -2.6, maxX: 2.6, minY: 0, maxY: 1.15, minZ: -8.75, maxZ: -7.75 },
  // 远侧 LED 围栏与看台墙体
  { id: 'far-bleachers', minX: -18.5, maxX: 18.5, minY: 0, maxY: 5.2, minZ: -17.0, maxZ: -8.35 },
  // 左侧底线 LED 与看台墙体
  { id: 'left-bleachers', minX: -22.5, maxX: -15.15, minY: 0, maxY: 5.2, minZ: -9.8, maxZ: 9.8 },
  // 右侧底线 LED 与看台墙体
  { id: 'right-bleachers', minX: 15.15, maxX: 22.5, minY: 0, maxY: 5.2, minZ: -9.8, maxZ: 9.8 },
];

export interface CameraDirectorInput {
  mode: SimCameraMode;
  replayMode: boolean;
  fovDeg: number;
  /** 实际视口宽高比（camera.aspect），用于精确计算水平视场与前景遮挡投影，避免写死 16:9 */
  aspect?: number;
  playbackSec: number;
  tNorm: number;
  tReleaseSec: number | null;
  tImpactSec: number;
  tPlayEndSec: number;
  offSign: -1 | 1;
  isShotPlay: boolean;
  isDunk: boolean;
  isBlock: boolean;
  isFreeThrow: boolean;
  isHighlight: boolean;
  isIsoDribble: boolean;
  focusPos: THREE.Vector3;
  focusJumpY: number;
  focusHeightMeters: number;
  actorPos: THREE.Vector3;
  ballPos: THREE.Vector3;
  otherPlayerPositions?: readonly THREE.Vector3[];
}

export interface CameraDirectorOutput {
  desiredPos: THREE.Vector3;
  desiredLook: THREE.Vector3;
  posSmoothRate: number;
  lookSmoothRate: number;
  occlusionAvoided: boolean;
  occluderId: string | null;
  replayCut: ReplayCameraCut | null;
  shouldSnapCut: boolean;
  hideJumbotron: boolean;
}

/**
 * 射线与 AABB 相交检测（返回线段 [0, 1] 内首次命中参数 t，未命中返回 null）
 */
export function intersectSegmentAABB(
  ax: number,
  ay: number,
  az: number,
  bx: number,
  by: number,
  bz: number,
  box: ArenaOccluderBox
): number | null {
  const dx = bx - ax;
  const dy = by - ay;
  const dz = bz - az;

  let tMin = 0;
  let tMax = 1;

  // X 轴 slab 检测（零数组分配）
  if (Math.abs(dx) < 1e-7) {
    if (ax < box.minX || ax > box.maxX) return null;
  } else {
    let t1 = (box.minX - ax) / dx;
    let t2 = (box.maxX - ax) / dx;
    if (t1 > t2) {
      const tmp = t1;
      t1 = t2;
      t2 = tmp;
    }
    if (t1 > tMin) tMin = t1;
    if (t2 < tMax) tMax = t2;
    if (tMin > tMax) return null;
  }

  // Y 轴 slab 检测
  if (Math.abs(dy) < 1e-7) {
    if (ay < box.minY || ay > box.maxY) return null;
  } else {
    let t1 = (box.minY - ay) / dy;
    let t2 = (box.maxY - ay) / dy;
    if (t1 > t2) {
      const tmp = t1;
      t1 = t2;
      t2 = tmp;
    }
    if (t1 > tMin) tMin = t1;
    if (t2 < tMax) tMax = t2;
    if (tMin > tMax) return null;
  }

  // Z 轴 slab 检测
  if (Math.abs(dz) < 1e-7) {
    if (az < box.minZ || az > box.maxZ) return null;
  } else {
    let t1 = (box.minZ - az) / dz;
    let t2 = (box.maxZ - az) / dz;
    if (t1 > t2) {
      const tmp = t1;
      t1 = t2;
      t2 = tmp;
    }
    if (t1 > tMin) tMin = t1;
    if (t2 < tMax) tMax = t2;
    if (tMin > tMax) return null;
  }

  return tMin >= 0 && tMin <= 1 ? tMin : null;
}

// 模块级预分配零 GC 临时对象（消除每帧 15+ Vector3 与候选数组分配）
const SCRATCH_CANDIDATE_ANGLES = new Float64Array(10);
const SCRATCH_FWD = new THREE.Vector3();
const SCRATCH_RIGHT = new THREE.Vector3();
const SCRATCH_TO_OTHER = new THREE.Vector3();
const WORLD_UP = new THREE.Vector3(0, 1, 0);
const SCRATCH_CAND_POS = new THREE.Vector3();
const SCRATCH_OCCLUDER_HIT: { box: ArenaOccluderBox; t: number } = {
  box: ARENA_OCCLUDER_BOXES[0],
  t: 1,
};

function findNearestSightlineOccluder(
  camPos: THREE.Vector3,
  lookPos: THREE.Vector3,
  out: { box: ArenaOccluderBox; t: number },
  boxes: readonly ArenaOccluderBox[] = ARENA_OCCLUDER_BOXES
): boolean {
  let found = false;
  let nearestT = Infinity;
  let nearestBox = boxes[0];
  for (let i = 0; i < boxes.length; i++) {
    const box = boxes[i];
    const t = intersectSegmentAABB(
      camPos.x,
      camPos.y,
      camPos.z,
      lookPos.x,
      lookPos.y,
      lookPos.z,
      box
    );
    if (t !== null && t < 0.96 && t < nearestT) {
      found = true;
      nearestT = t;
      nearestBox = box;
    }
  }
  if (found) {
    out.box = nearestBox;
    out.t = nearestT;
  }
  return found;
}

/**
 * 零 GC 射线遮挡布尔检测（供 60fps 渲染热循环使用）
 */
export function isCameraSightlineOccluded(
  camPos: THREE.Vector3,
  lookPos: THREE.Vector3,
  boxes: readonly ArenaOccluderBox[] = ARENA_OCCLUDER_BOXES
): boolean {
  for (let i = 0; i < boxes.length; i++) {
    const t = intersectSegmentAABB(
      camPos.x,
      camPos.y,
      camPos.z,
      lookPos.x,
      lookPos.y,
      lookPos.z,
      boxes[i]
    );
    if (t !== null && t < 0.96) return true;
  }
  return false;
}

/**
 * 预分配可复用镜头导演输出对象（搭配 evaluateCameraDirector 第 3 参数实现每帧 0 GC）
 */
export function createCameraDirectorOutput(): CameraDirectorOutput {
  return {
    desiredPos: new THREE.Vector3(),
    desiredLook: new THREE.Vector3(),
    posSmoothRate: 4.2,
    lookSmoothRate: 5.2,
    occlusionAvoided: false,
    occluderId: null,
    replayCut: null,
    shouldSnapCut: false,
    hideJumbotron: false,
  };
}

/**
 * 检查相机位置到注视点连线是否被球馆静态遮挡体阻挡
 */
export function findCameraSightlineOccluder(
  camPos: THREE.Vector3,
  lookPos: THREE.Vector3,
  boxes: readonly ArenaOccluderBox[] = ARENA_OCCLUDER_BOXES
): { box: ArenaOccluderBox; t: number } | null {
  if (!findNearestSightlineOccluder(camPos, lookPos, SCRATCH_OCCLUDER_HIT, boxes)) {
    return null;
  }
  return { box: SCRATCH_OCCLUDER_HIT.box, t: SCRATCH_OCCLUDER_HIT.t };
}

/**
 * 基于视场角与安全框占比（默认主体占屏高 58%）计算特写理想摄距
 */
export function computeSafeFrameDistance(
  subjectHeightMeters: number,
  fovDeg: number,
  targetViewportRatio = 0.58
): number {
  const halfFovRad = THREE.MathUtils.degToRad(fovDeg * 0.5);
  const tanHalf = Math.max(0.15, Math.tan(halfFovRad));
  return THREE.MathUtils.clamp(
    subjectHeightMeters / (2 * Math.max(0.35, targetViewportRatio) * tanHalf),
    4.6,
    7.4
  );
}

/**
 * 在特写机位评估候选方位角，自动避开球馆墙体、篮架以及前景阻挡球员（零 GC 写入 outPos）
 */
function resolveSafeCloseupPosition(
  input: CameraDirectorInput,
  lookTarget: THREE.Vector3,
  outPos: THREE.Vector3
): THREE.Vector3 {
  const idealDist = computeSafeFrameDistance(input.focusHeightMeters, input.fovDeg, 0.58);
  const hoopX = input.offSign * HOOP_X;
  const toHoopYaw = Math.atan2(hoopX - input.focusPos.x, -input.focusPos.z);

  // 根据焦点球员所处半边线自动选择向球场内侧展开的首选侧位，彻底杜绝场边看台/LED 墙切入画面左侧！
  const preferPositiveZ = input.focusPos.z <= 2.4;
  const baseSideOffset = preferPositiveZ ? Math.PI * 0.38 : -Math.PI * 0.38;

  // 复用预分配 Float64Array(10) 存储候选拍摄方位（优先 3/4 正侧翼，覆盖更宽的无前景遮挡搜索弧，绝不钻入边线墙后）
  SCRATCH_CANDIDATE_ANGLES[0] = toHoopYaw + baseSideOffset;
  SCRATCH_CANDIDATE_ANGLES[1] = toHoopYaw - baseSideOffset;
  SCRATCH_CANDIDATE_ANGLES[2] = preferPositiveZ ? 0 : Math.PI;
  SCRATCH_CANDIDATE_ANGLES[3] = preferPositiveZ ? 0.45 : Math.PI - 0.45;
  SCRATCH_CANDIDATE_ANGLES[4] = preferPositiveZ ? -0.45 : -Math.PI + 0.45;
  SCRATCH_CANDIDATE_ANGLES[5] = toHoopYaw + Math.PI * 0.62;
  SCRATCH_CANDIDATE_ANGLES[6] = toHoopYaw - Math.PI * 0.62;
  SCRATCH_CANDIDATE_ANGLES[7] = preferPositiveZ ? 0.82 : Math.PI - 0.82;
  SCRATCH_CANDIDATE_ANGLES[8] = preferPositiveZ ? -0.82 : -Math.PI + 0.82;
  SCRATCH_CANDIDATE_ANGLES[9] = toHoopYaw + Math.PI * 0.82;

  let bestScore = -Infinity;

  const camY = THREE.MathUtils.clamp(2.35 + input.focusJumpY * 0.42, 2.05, 3.65);
  const safeAspect = THREE.MathUtils.clamp(input.aspect ?? 16 / 9, 0.75, 3.2);
  const halfFovTan = Math.tan(THREE.MathUtils.degToRad(input.fovDeg * 0.5));
  const halfHFovTan = halfFovTan * safeAspect;

  for (let i = 0; i < SCRATCH_CANDIDATE_ANGLES.length; i++) {
    const ang = SCRATCH_CANDIDATE_ANGLES[i];
    // 候选位置严格钳制在球场内部无遮挡走廊内（x ∈ [-13.4, 13.4], z ∈ [-7.45, 8.6]）
    const rawX = input.focusPos.x + Math.sin(ang) * idealDist;
    const rawZ = input.focusPos.z + Math.cos(ang) * idealDist;
    const cx = THREE.MathUtils.clamp(rawX, -13.4, 13.4);
    const cz = THREE.MathUtils.clamp(rawZ, -7.45, 8.6);
    SCRATCH_CAND_POS.set(cx, camY, cz);

    const actualDist = SCRATCH_CAND_POS.distanceTo(lookTarget);
    let score = 100 - i * 3.5;
    // 惩罚过近或过远（保证焦点人物占屏高 55%–68%）
    score -= Math.abs(actualDist - idealDist) * 14;

    // 优先站在 +Z（靠近电视转播主侧）避免 180° 轴线跳变
    if (cz > input.focusPos.z) score += 8;

    // 静态遮挡体严格否决（零 GC 检测）
    if (isCameraSightlineOccluded(SCRATCH_CAND_POS, lookTarget)) {
      score -= 140;
    }

    // 避免相机贴近远侧围栏或底线篮架
    if (cz < -6.8) score -= (Math.abs(cz) - 6.8) * 28;
    if (Math.abs(cx) > 12.6) score -= (Math.abs(cx) - 12.6) * 22;

    // 屏幕空间透视锥前景球员遮挡检测：严厉惩罚站在镜头近处或占满下屏的非焦点球员！
    if (input.otherPlayerPositions) {
      SCRATCH_FWD.subVectors(lookTarget, SCRATCH_CAND_POS).normalize();
      SCRATCH_RIGHT.crossVectors(SCRATCH_FWD, WORLD_UP).normalize();
      for (let oi = 0; oi < input.otherPlayerPositions.length; oi++) {
        const other = input.otherPlayerPositions[oi];
        if (other.distanceToSquared(input.focusPos) < 0.16) continue;
        SCRATCH_TO_OTHER.set(
          other.x - SCRATCH_CAND_POS.x,
          1.0 - SCRATCH_CAND_POS.y,
          other.z - SCRATCH_CAND_POS.z
        );
        const depth = SCRATCH_TO_OTHER.dot(SCRATCH_FWD);
        // 仅检测位于相机前方且比焦点球员更近的非焦点球员
        if (depth <= 0.35 || depth >= actualDist - 0.3) continue;

        const latOffset = Math.abs(SCRATCH_TO_OTHER.dot(SCRATCH_RIGHT));
        const halfViewW = depth * halfHFovTan;
        const ndcX = latOffset / Math.max(0.2, halfViewW);
        if (ndcX > 1.08) continue;

        // 估算该近景球员投影屏幕高度占比与中心廊道侵入程度
        const projHeightRatio = Math.min(1.2, 2.0 / Math.max(0.4, 2 * depth * halfFovTan));
        const centerWeight = ndcX < 0.42 ? 1.55 : ndcX < 0.78 ? 1.0 : 0.45;
        if (depth < 3.0) {
          // 贴脸前景巨物强烈否决
          score -= (3.0 - depth) * 42 * centerWeight;
        }
        score -= projHeightRatio * 34 * centerWeight;
      }
    }

    if (score > bestScore) {
      bestScore = score;
      outPos.copy(SCRATCH_CAND_POS);
    }
  }

  return outPos;
}

/**
 * 预知型 3D 虚拟镜头导演（Virtual Director）
 * - 利用 24Hz 预编译权威时间轴提前 0.35–0.45s 预判出手/扣篮/封盖并预先就位
 * - 多机位回放自动剪辑：底线特写 -> 侧方慢镜 -> 篮筐落点
 * - 所有机位内置安全框构图与静态遮挡体射线避障
 */
export function evaluateCameraDirector(
  input: CameraDirectorInput,
  prevReplayCut: ReplayCameraCut | null,
  out?: CameraDirectorOutput
): CameraDirectorOutput {
  const {
    mode,
    replayMode,
    playbackSec,
    tNorm,
    tReleaseSec,
    tImpactSec,
    tPlayEndSec,
    offSign,
    isShotPlay,
    isDunk,
    isBlock,
    isFreeThrow,
    isHighlight,
    isIsoDribble,
    focusPos,
    focusJumpY,
    actorPos,
    ballPos,
  } = input;

  const desiredPos = out ? out.desiredPos : new THREE.Vector3();
  const desiredLook = out ? out.desiredLook : new THREE.Vector3();
  let posSmoothRate = 4.2;
  let lookSmoothRate = 5.2;
  let replayCut: ReplayCameraCut | null = null;
  let shouldSnapCut = false;

  const focusX = ballPos.x * 0.58 + offSign * 1.6;
  const focusZ = ballPos.z * 0.28;

  // 提前 0.42s 预判出手窗口（时间轴已知的独有导演优势！）
  const isAnticipatedShot =
    isShotPlay &&
    tReleaseSec !== null &&
    playbackSec >= tReleaseSec - 0.44 &&
    playbackSec <= tReleaseSec + 0.55;

  const isClimaxWindow =
    playbackSec >= Math.min(tPlayEndSec - 0.16, tImpactSec - 0.45) &&
    (isDunk || isBlock || isHighlight);

  const actionZoomBoost = isAnticipatedShot ? 1.75 : isIsoDribble ? 1.15 : 0;
  const zoomBoost = Math.max(
    actionZoomBoost,
    isDunk && tNorm > 0.62 ? 2.2 : isHighlight && tNorm > 0.66 ? 1.3 : 0
  );

  // 1. 多机位慢镜回放自动剪辑（在导演/广播/特写模式下激活 3 段式电影回放）
  if (replayMode && mode !== 'tactical' && mode !== '2k-cam') {
    if (tNorm < 0.42) {
      replayCut = 'baseline-closeup';
      // 镜头 1：底线低位特写，贴地仰拍启动/合球
      const baseZ = focusPos.z >= 0 ? 5.8 : -5.6;
      desiredPos.set(
        THREE.MathUtils.clamp(offSign * (HOOP_X - 1.2), -13.2, 13.2),
        2.35 + focusJumpY * 0.28,
        baseZ
      );
      desiredLook.set(
        THREE.MathUtils.lerp(focusPos.x, ballPos.x, 0.22),
        1.18 + focusJumpY * 0.45,
        THREE.MathUtils.lerp(focusPos.z, ballPos.z, 0.22)
      );
      posSmoothRate = 5.2;
    } else if (tNorm < 0.78) {
      replayCut = 'side-slowmo';
      // 镜头 2：侧翼英雄慢镜，完整捕捉起跳/出手/空中对抗
      const wingZ = actorPos.z >= 0 ? -5.8 : 6.2;
      desiredPos.set(
        THREE.MathUtils.clamp(actorPos.x - offSign * 3.8, -12.8, 12.8),
        3.15 + focusJumpY * 0.42,
        THREE.MathUtils.clamp(wingZ, -7.2, 8.2)
      );
      desiredLook.set(
        THREE.MathUtils.lerp(actorPos.x, ballPos.x, 0.35),
        1.55 + focusJumpY * 0.5,
        THREE.MathUtils.lerp(actorPos.z, ballPos.z, 0.35)
      );
      posSmoothRate = 4.6;
    } else {
      replayCut = 'rim-landing';
      // 镜头 3：篮筐斜上方落点机位，清晰看球穿网与篮网形变
      desiredPos.set(
        THREE.MathUtils.clamp(offSign * (HOOP_X - 5.4), -12.6, 12.6),
        4.65,
        actorPos.z >= 0 ? 6.6 : -6.2
      );
      desiredLook.set(
        THREE.MathUtils.lerp(ballPos.x, offSign * HOOP_X, 0.55),
        2.55,
        THREE.MathUtils.lerp(ballPos.z, 0, 0.55)
      );
      posSmoothRate = 5.0;
    }
    shouldSnapCut = prevReplayCut !== null && prevReplayCut !== replayCut;
  } else if (mode === 'director') {
    if (isFreeThrow) {
      // 罚球线电视转播肘区侧拍
      desiredPos.set(offSign * (HOOP_X - 7.6), 4.4, 7.6);
      desiredLook.set(offSign * (HOOP_X - 2.6), 1.85, 0);
      posSmoothRate = 3.6;
    } else if (isClimaxWindow) {
      // 扣篮/封盖/十佳球高潮：预切至篮下侧翼低机位
      const sideZ = actorPos.z >= 0 ? 6.8 : -6.4;
      desiredPos.set(
        THREE.MathUtils.clamp(offSign * (HOOP_X - 5.1), -12.8, 12.8),
        4.15,
        sideZ
      );
      desiredLook.set(
        THREE.MathUtils.lerp(ballPos.x, offSign * HOOP_X, 0.45),
        2.0,
        THREE.MathUtils.lerp(ballPos.z, 0, 0.45)
      );
      posSmoothRate = 5.0;
    } else if (isAnticipatedShot) {
      // 预知型出手镜头：提前 0.4s 拉近至射手肩后 3/4 翼侧，同时框住射手与篮筐
      const shoulderZ = actorPos.z >= 0 ? Math.min(8.2, actorPos.z + 4.8) : Math.max(-7.1, actorPos.z - 4.8);
      desiredPos.set(
        THREE.MathUtils.clamp(actorPos.x - offSign * 5.2, -13.0, 13.0),
        5.1 + focusJumpY * 0.35,
        shoulderZ
      );
      desiredLook.set(
        THREE.MathUtils.lerp(actorPos.x, offSign * HOOP_X, 0.28),
        1.78 + focusJumpY * 0.4,
        THREE.MathUtils.lerp(actorPos.z, 0, 0.28)
      );
      posSmoothRate = 4.6;
    } else if (isIsoDribble) {
      desiredPos.set(focusX * 0.72, 9.2, 13.8);
      desiredLook.set(
        THREE.MathUtils.lerp(focusX * 0.82, focusPos.x, 0.36),
        1.48,
        focusZ * 0.45
      );
    } else {
      desiredPos.set(focusX * 0.68, 10.6 - zoomBoost * 0.35, 15.8 - zoomBoost * 0.85);
      desiredLook.set(focusX * 0.78, 1.45, focusZ * 0.42);
    }
  } else if (mode === 'broadcast') {
    desiredPos.set(focusX * 0.64, 11.4 - zoomBoost * 0.35, 17.6 - zoomBoost * 0.9);
    desiredLook.set(focusX * 0.78, 1.38, focusZ * 0.38);
  } else if (mode === '2k-cam') {
    desiredPos.set(-offSign * 15.2, 10.4 - zoomBoost * 0.25, focusZ * 0.45);
    desiredLook.set(offSign * 7.2, 1.45, focusZ * 0.35);
  } else if (mode === 'closeup') {
    // 安全框特写：注视焦点胸肩中心（留出头顶安全留白并框住双脚落地），位置自动防遮挡
    const safeChestY = input.focusHeightMeters * 0.56 + focusJumpY * 0.52;
    desiredLook.set(
      THREE.MathUtils.lerp(focusPos.x, ballPos.x, 0.16),
      safeChestY,
      THREE.MathUtils.lerp(focusPos.z, ballPos.z, 0.16)
    );
    resolveSafeCloseupPosition(input, desiredLook, desiredPos);
    posSmoothRate = 5.4;
    lookSmoothRate = 6.2;
  } else {
    // tactical 战术俯视
    desiredPos.set(focusX * 0.2, 26.8, 5.2);
    desiredLook.set(focusX * 0.2, 0, 0);
  }

  // 2. 全局遮挡避障安全门（广播/俯视高空机位不介入，低机位/特写/导演/回放强制避障）
  let occlusionAvoided = false;
  let occluderId: string | null = null;
  if (mode === 'closeup' || mode === 'director' || replayMode) {
    if (findNearestSightlineOccluder(desiredPos, desiredLook, SCRATCH_OCCLUDER_HIT)) {
      occlusionAvoided = true;
      occluderId = SCRATCH_OCCLUDER_HIT.box.id;
      // 将相机沿视线安全前移至遮挡体前方 + 适度抬升，确保中心焦点区 0% 遮挡
      const pullRatio = Math.min(0.82, SCRATCH_OCCLUDER_HIT.t + 0.12);
      desiredPos.lerp(desiredLook, pullRatio);
      desiredPos.y = Math.max(
        desiredPos.y,
        Math.min(4.8, SCRATCH_OCCLUDER_HIT.box.maxY * 0.62 + 1.2)
      );
      desiredPos.x = THREE.MathUtils.clamp(desiredPos.x, -13.4, 13.4);
      desiredPos.z = THREE.MathUtils.clamp(desiredPos.z, -7.45, 9.2);
    }
  }

  const hideJumbotron =
    mode === '2k-cam' || mode === 'tactical' || mode === 'closeup' || replayMode;

  if (out) {
    out.posSmoothRate = posSmoothRate;
    out.lookSmoothRate = lookSmoothRate;
    out.occlusionAvoided = occlusionAvoided;
    out.occluderId = occluderId;
    out.replayCut = replayCut;
    out.shouldSnapCut = shouldSnapCut;
    out.hideJumbotron = hideJumbotron;
    return out;
  }

  return {
    desiredPos,
    desiredLook,
    posSmoothRate,
    lookSmoothRate,
    occlusionAvoided,
    occluderId,
    replayCut,
    shouldSnapCut,
    hideJumbotron,
  };
}

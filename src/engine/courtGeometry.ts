import type { HotZoneTemp, Player, PlayerHotZones } from '@/domain';

/**
 * NBA 规则标准球场几何唯一真相源（Single Source of Truth）
 * 模拟引擎（simEngine.ts）、3D 播报引擎（SimCastCourt3D.tsx）、
 * 14 分区半场热区图（HalfCourtHotZones.tsx）与双引擎审计日志（engineAuditLog.ts）
 * 全部共享本模块的坐标系与合法分区判定，彻底杜绝「三分线上篮」与画线坐标漂移。
 */
export const COURT_LENGTH = 28.6; // World X: -14.3 .. +14.3 (meters)
export const COURT_WIDTH = 15.2; // World Z: -7.6 .. +7.6 (meters)
export const HALF_LENGTH = COURT_LENGTH / 2; // 14.3
export const HALF_WIDTH = COURT_WIDTH / 2; // 7.6

export const HOOP_X = 12.65; // 篮筐中心距底线 1.65m
export const HOOP_Y = 3.05; // 篮筐标准高度 10 ft = 3.05m
export const THREE_ARC_RADIUS = 7.24; // NBA 标准三分弧半径 23 ft 9 in = 7.24m
export const CORNER_THREE_Z = 6.70; // NBA 标准底角三分线距中轴 22 ft = 6.70m
export const CORNER_BREAK_DX = Math.sqrt(
  THREE_ARC_RADIUS * THREE_ARC_RADIUS - CORNER_THREE_Z * CORNER_THREE_Z
); // ~2.743m
export const CORNER_BREAK_X = HOOP_X - CORNER_BREAK_DX; // ~9.907m
export const PAINT_HALF_WIDTH = 2.44; // NBA 油漆区半宽 8 ft = 2.44m
export const PAINT_DEPTH = 5.79; // NBA 罚球线距底线 19 ft = 5.79m
export const FT_LINE_X = HALF_LENGTH - PAINT_DEPTH; // 8.51m
export const FT_CIRCLE_RADIUS = 1.83; // 罚球圈半径 6 ft = 1.83m
export const RESTRICTED_AREA_RADIUS = 1.25; // 合理冲撞区半径 ~4 ft

/** 篮下终结（上篮 / 扣篮 / 欧洲步 / 补扣）最大合法出手距篮筐半径（米） */
export const RIM_FINISH_MAX_DIST = 2.55;
/** 篮下终结 20Hz 物理起跳硬门禁半径（留 0.20m 缓冲，杜绝边缘越界） */
export const RIM_TAKEOFF_MAX_DIST = 2.35;
/** 抛投 / 勾手等近框油漆区出手最大合法距篮筐半径（米） */
export const PAINT_FLOATER_MAX_DIST = 4.35;

/**
 * 视觉鞋尖 + 脚底光环清线余量（FM 行业标准唯一空间裁决参数）：
 * 球员鞋尖前伸 ~0.22m、脚底队色环外径 0.37m；只有当球员质心距三分线外侧达到以下清线余量，
 * 才在 3D 画面中呈现肉眼 100% 无可争议的「双脚完整站在三分线外」！
 */
export const SHOOTER_TOE_MARGIN_ARC = 0.44;
export const SHOOTER_TOE_MARGIN_CORNER = 0.34;
/** 两分球严格位于三分线内侧的安全清线余量（杜绝两分中投看起来像踩线三分） */
export const TWO_PT_INSIDE_MARGIN = 0.36;
/** 权威球场物理活动边界（放宽 Z 至 ±7.30m，让底角三分射手 7.08..7.28m 从容清线又不踩边线 7.60m！） */
export const SPATIAL_CLAMP_X = 13.75;
export const SPATIAL_CLAMP_Z = 7.3;

export type ShotZone14Id =
  | 'rim'
  | 'paint_non_ra'
  | 'mid_left_short'
  | 'mid_left_deep'
  | 'mid_left_wing'
  | 'mid_center'
  | 'mid_right_wing'
  | 'mid_right_deep'
  | 'mid_right_short'
  | 'three_left_corner'
  | 'three_left_wing'
  | 'three_top'
  | 'three_right_wing'
  | 'three_right_corner';

export interface ShotZone14Meta {
  id: ShotZone14Id;
  labelZh: string;
  shortZh: string;
  isThree: boolean;
  /** 映射到 5 键基础 HotZone 以便与旧存档及引擎热区加成 100% 互通 */
  legacyKey: keyof PlayerHotZones;
  /** NBA 联盟基准命中率（%） */
  nbaAvgFgPct: number;
}

export const SHOT_ZONE_14_CATALOG: Record<ShotZone14Id, ShotZone14Meta> = {
  rim: {
    id: 'rim',
    labelZh: '合理冲撞区（篮下）',
    shortZh: '篮下',
    isThree: false,
    legacyKey: 'rim',
    nbaAvgFgPct: 64.2,
  },
  paint_non_ra: {
    id: 'paint_non_ra',
    labelZh: '油漆区近框（非冲撞区）',
    shortZh: '近框',
    isThree: false,
    legacyKey: 'rim',
    nbaAvgFgPct: 43.8,
  },
  mid_left_short: {
    id: 'mid_left_short',
    labelZh: '左底线近中投',
    shortZh: '左底中',
    isThree: false,
    legacyKey: 'midRange',
    nbaAvgFgPct: 41.5,
  },
  mid_left_deep: {
    id: 'mid_left_deep',
    labelZh: '左底线长两分',
    shortZh: '左长两',
    isThree: false,
    legacyKey: 'midRange',
    nbaAvgFgPct: 40.4,
  },
  mid_left_wing: {
    id: 'mid_left_wing',
    labelZh: '左肘区 45° 中投',
    shortZh: '左肘中',
    isThree: false,
    legacyKey: 'midRange',
    nbaAvgFgPct: 41.8,
  },
  mid_center: {
    id: 'mid_center',
    labelZh: '罚球线弧顶中投',
    shortZh: '弧顶中',
    isThree: false,
    legacyKey: 'midRange',
    nbaAvgFgPct: 42.6,
  },
  mid_right_wing: {
    id: 'mid_right_wing',
    labelZh: '右肘区 45° 中投',
    shortZh: '右肘中',
    isThree: false,
    legacyKey: 'midRange',
    nbaAvgFgPct: 41.8,
  },
  mid_right_deep: {
    id: 'mid_right_deep',
    labelZh: '右底线长两分',
    shortZh: '右长两',
    isThree: false,
    legacyKey: 'midRange',
    nbaAvgFgPct: 40.4,
  },
  mid_right_short: {
    id: 'mid_right_short',
    labelZh: '右底线近中投',
    shortZh: '右底中',
    isThree: false,
    legacyKey: 'midRange',
    nbaAvgFgPct: 41.5,
  },
  three_left_corner: {
    id: 'three_left_corner',
    labelZh: '左侧底角三分',
    shortZh: '左底角3',
    isThree: true,
    legacyKey: 'leftCorner',
    nbaAvgFgPct: 38.6,
  },
  three_left_wing: {
    id: 'three_left_wing',
    labelZh: '左翼 45° 三分',
    shortZh: '左翼3',
    isThree: true,
    legacyKey: 'topArc',
    nbaAvgFgPct: 36.4,
  },
  three_top: {
    id: 'three_top',
    labelZh: '弧顶正中三分',
    shortZh: '弧顶3',
    isThree: true,
    legacyKey: 'topArc',
    nbaAvgFgPct: 36.1,
  },
  three_right_wing: {
    id: 'three_right_wing',
    labelZh: '右翼 45° 三分',
    shortZh: '右翼3',
    isThree: true,
    legacyKey: 'topArc',
    nbaAvgFgPct: 36.4,
  },
  three_right_corner: {
    id: 'three_right_corner',
    labelZh: '右侧底角三分',
    shortZh: '右底角3',
    isThree: true,
    legacyKey: 'rightCorner',
    nbaAvgFgPct: 38.6,
  },
};

export const SHOT_ZONE_14_LIST: ShotZone14Id[] = [
  'rim',
  'paint_non_ra',
  'mid_left_short',
  'mid_left_deep',
  'mid_left_wing',
  'mid_center',
  'mid_right_wing',
  'mid_right_deep',
  'mid_right_short',
  'three_left_corner',
  'three_left_wing',
  'three_top',
  'three_right_wing',
  'three_right_corner',
];

/** 0..100 球场逻辑坐标 -> 3D 世界坐标（精确线性双射，零失真） */
export function courtToWorldX(courtX: number): number {
  const c = Math.max(0, Math.min(100, courtX));
  return ((c - 50) / 50) * HALF_LENGTH;
}

export function courtToWorldZ(courtY: number): number {
  const c = Math.max(0, Math.min(100, courtY));
  return ((c - 50) / 50) * HALF_WIDTH;
}

/** 3D 世界坐标 -> 0..100 球场逻辑坐标 */
export function worldToCourtX(worldX: number): number {
  return Math.max(0, Math.min(100, Number((50 + (worldX / HALF_LENGTH) * 50).toFixed(2))));
}

export function worldToCourtY(worldZ: number): number {
  return Math.max(0, Math.min(100, Number((50 + (worldZ / HALF_WIDTH) * 50).toFixed(2))));
}

export function distanceToHoopMeters(
  worldX: number,
  worldZ: number,
  attackRight: boolean
): number {
  const hoopX = attackRight ? HOOP_X : -HOOP_X;
  return Math.hypot(worldX - hoopX, worldZ);
}

/**
 * 计算坐标距三分线的有符号清线距离（米）：
 * - 正值 = 位于三分线外侧（距白线距离，单位米）
 * - 负值 = 位于三分线内侧（两分区域）
 */
export function signedDistanceOutsideThreeLine(
  worldX: number,
  worldZ: number,
  attackRight: boolean
): number {
  const hoopX = attackRight ? HOOP_X : -HOOP_X;
  const dx = attackRight ? hoopX - worldX : worldX - hoopX; // 沿篮筐向半场正方向的距离
  const az = Math.abs(worldZ);
  if (dx <= CORNER_BREAK_DX) {
    return az - CORNER_THREE_Z;
  }
  return Math.hypot(dx, az) - THREE_ARC_RADIUS;
}

/**
 * 权威 NBA 三分线几何判定（底角直线 |z| >= 6.70m 且 x 位于底角段，或弧顶距篮筐 >= 7.24m）
 */
export function isThreePointWorld(
  worldX: number,
  worldZ: number,
  attackRight: boolean
): boolean {
  return signedDistanceOutsideThreeLine(worldX, worldZ, attackRight) >= 0;
}

/**
 * FM 级鞋尖与光环清线三分裁决：
 * 不仅质心过线，且双脚鞋尖 + 脚下队色环均严格处于三分线外侧（弧顶 ≥7.68m / 底角 ≥7.04m），
 * 彻底根除「质心 7.26m 过线但视觉脚踩线内」的假三分现象！
 */
export function isThreePointToeClear(
  worldX: number,
  worldZ: number,
  attackRight: boolean
): boolean {
  const hoopX = attackRight ? HOOP_X : -HOOP_X;
  const dx = attackRight ? hoopX - worldX : worldX - hoopX;
  const margin = dx <= CORNER_BREAK_DX ? SHOOTER_TOE_MARGIN_CORNER : SHOOTER_TOE_MARGIN_ARC;
  return (
    signedDistanceOutsideThreeLine(worldX, worldZ, attackRight) >= margin &&
    Math.abs(worldX) <= SPATIAL_CLAMP_X + 0.05 &&
    Math.abs(worldZ) <= SPATIAL_CLAMP_Z + 0.05
  );
}

/**
 * 两分球内侧清线裁决：质心与鞋尖严格处于三分线以内至少 TWO_PT_INSIDE_MARGIN (0.36m)
 */
export function isTwoPointInsideClear(
  worldX: number,
  worldZ: number,
  attackRight: boolean
): boolean {
  return signedDistanceOutsideThreeLine(worldX, worldZ, attackRight) <= -TWO_PT_INSIDE_MARGIN;
}

/**
 * 将任意目标世界坐标安全投影至对应投篮类型的合法清线区域内
 */
export function projectToLegalShotSpot(
  worldX: number,
  worldZ: number,
  kind: 'three' | 'two-mid' | 'floater' | 'rim',
  attackRight: boolean
): { x: number; z: number } {
  const hoopX = attackRight ? HOOP_X : -HOOP_X;
  const dir = attackRight ? -1 : 1; // 从篮筐指向半场中线
  let wx = Math.max(-SPATIAL_CLAMP_X, Math.min(SPATIAL_CLAMP_X, worldX));
  let wz = Math.max(-SPATIAL_CLAMP_Z, Math.min(SPATIAL_CLAMP_Z, worldZ));

  if (kind === 'three') {
    const rawDx = attackRight ? hoopX - wx : wx - hoopX;
    const safeMinMargin =
      rawDx <= CORNER_BREAK_DX - 0.35
        ? SHOOTER_TOE_MARGIN_CORNER + 0.05
        : SHOOTER_TOE_MARGIN_ARC + 0.06;
    if (
      isThreePointToeClear(wx, wz, attackRight) &&
      signedDistanceOutsideThreeLine(wx, wz, attackRight) >= safeMinMargin
    ) {
      return { x: Number(wx.toFixed(2)), z: Number(wz.toFixed(2)) };
    }
    const dx = Math.max(0.25, attackRight ? hoopX - wx : wx - hoopX);
    if (dx <= CORNER_BREAK_DX - 0.15) {
      const zSign = wz < 0 ? -1 : 1;
      const safeDx = Math.max(0.35, Math.min(CORNER_BREAK_DX - 0.35, dx));
      wx = hoopX + dir * safeDx;
      wz = zSign * (CORNER_THREE_Z + SHOOTER_TOE_MARGIN_CORNER + 0.12); // 7.16m
    } else {
      const targetR = Math.max(THREE_ARC_RADIUS + SHOOTER_TOE_MARGIN_ARC + 0.12, Math.hypot(dx, wz));
      const rawAngle = Math.atan2(wz, Math.max(0.5, dx));
      const maxArcAngle = (52 * Math.PI) / 180;
      const clampedAngle = Math.max(-maxArcAngle, Math.min(maxArcAngle, rawAngle));
      wx = hoopX + dir * Math.cos(clampedAngle) * targetR;
      wz = Math.sin(clampedAngle) * targetR;
    }
  } else if (kind === 'rim') {
    const dist = distanceToHoopMeters(wx, wz, attackRight);
    if (dist > 1.72) {
      const dx = Math.max(0.3, attackRight ? hoopX - wx : wx - hoopX);
      const angle = Math.max(-1.05, Math.min(1.05, Math.atan2(wz, dx)));
      wx = hoopX + dir * Math.cos(angle) * 1.25;
      wz = Math.sin(angle) * 1.25;
    }
  } else if (kind === 'floater') {
    const dist = distanceToHoopMeters(wx, wz, attackRight);
    if (dist > PAINT_FLOATER_MAX_DIST - 0.35 || !isTwoPointInsideClear(wx, wz, attackRight)) {
      const dx = Math.max(0.5, attackRight ? hoopX - wx : wx - hoopX);
      const angle = Math.max(-1.1, Math.min(1.1, Math.atan2(wz, dx)));
      const r = Math.min(3.55, Math.max(2.05, dist));
      wx = hoopX + dir * Math.cos(angle) * r;
      wz = Math.sin(angle) * r;
    }
  } else {
    // two-mid: 严格处于三分线内至少 0.42m 且距篮筐 >= 2.8m
    if (!isTwoPointInsideClear(wx, wz, attackRight)) {
      const dx = Math.max(0.4, attackRight ? hoopX - wx : wx - hoopX);
      const angle = Math.max(-1.28, Math.min(1.28, Math.atan2(wz, dx)));
      const maxR = THREE_ARC_RADIUS - TWO_PT_INSIDE_MARGIN - 0.22; // 6.66m
      wx = hoopX + dir * Math.cos(angle) * Math.min(maxR, 5.85);
      wz = Math.max(-6.1, Math.min(6.1, Math.sin(angle) * Math.min(maxR, 5.85)));
    }
  }

  wx = Math.max(-SPATIAL_CLAMP_X, Math.min(SPATIAL_CLAMP_X, wx));
  wz = Math.max(-SPATIAL_CLAMP_Z, Math.min(SPATIAL_CLAMP_Z, wz));
  return { x: Number(wx.toFixed(2)), z: Number(wz.toFixed(2)) };
}

/**
 * 将任意 3D 世界坐标精确归类至 NBA 14 标准投篮分区
 */
export function classifyShotZone14(
  worldX: number,
  worldZ: number,
  attackRight: boolean
): ShotZone14Id {
  const hoopX = attackRight ? HOOP_X : -HOOP_X;
  const dx = attackRight ? hoopX - worldX : worldX - hoopX; // >= 0 向半场延伸
  // 进攻视角左侧为负（面朝篮筐时左手边：attackRight 时 +X 方向左手边为 -Z，attackLeft 时 -X 方向左手边为 +Z）
  const lateral = attackRight ? worldZ : -worldZ;
  const dist = Math.hypot(dx, lateral);
  const isThree = isThreePointWorld(worldX, worldZ, attackRight);

  if (isThree) {
    if (dx <= CORNER_BREAK_DX + 0.35) {
      return lateral < 0 ? 'three_left_corner' : 'three_right_corner';
    }
    const angleDeg = (Math.atan2(lateral, Math.max(0.01, dx)) * 180) / Math.PI;
    if (angleDeg < -24) return 'three_left_wing';
    if (angleDeg > 24) return 'three_right_wing';
    return 'three_top';
  }

  // 两分内线与中距离 9 分区
  if (dist <= 1.75 && Math.abs(lateral) <= 1.85) {
    return 'rim';
  }
  if (Math.abs(lateral) <= PAINT_HALF_WIDTH && dx <= PAINT_DEPTH - 1.55) {
    return 'paint_non_ra';
  }

  const angleDeg = (Math.atan2(lateral, Math.max(0.01, dx)) * 180) / Math.PI;
  if (angleDeg < -58) {
    return dist <= 4.35 ? 'mid_left_short' : 'mid_left_deep';
  }
  if (angleDeg > 58) {
    return dist <= 4.35 ? 'mid_right_short' : 'mid_right_deep';
  }
  if (angleDeg < -19) return 'mid_left_wing';
  if (angleDeg > 19) return 'mid_right_wing';
  return 'mid_center';
}

export type SampleShotKind = 'rim' | 'paint-floater' | 'mid' | 'corner-3' | 'arc-3';

export interface SampledShotPoint {
  courtX: number;
  courtY: number;
  worldX: number;
  worldZ: number;
  zone14: ShotZone14Id;
  distMeters: number;
  isThree: boolean;
}

/**
 * 权威坐标采样器：根据回合进攻类型生成 100% 满足 NBA 几何不变量的出手坐标
 * - 'rim'（扣篮/上篮/欧洲步/补篮）：严格落在距篮筐 0.70m–1.75m 的合理冲撞区内
 * - 'paint-floater'（抛投/勾手）：严格落在距篮筐 1.85m–3.85m 油漆区近框内
 * - 'mid'（中投/后仰/急停）：严格落在三分线内 4.2m–6.45m 中距离（绝不踩出三分线！）
 * - 'corner-3'（底角三分）：严格落在 |z| ∈ [6.86, 7.22] 底角三分线外
 * - 'arc-3'（弧顶/45°三分）：严格落在距篮筐 7.45m–8.55m 三分弧外
 */
export function sampleShotPoint(
  kind: SampleShotKind,
  attackRight: boolean,
  rand: () => number,
  cornerLeftPref?: boolean
): SampledShotPoint {
  const dir = attackRight ? -1 : 1; // 从篮筐向中场延伸的 X 方向
  const hoopX = attackRight ? HOOP_X : -HOOP_X;
  let wx = hoopX;
  let wz = 0;

  if (kind === 'rim') {
    const dist = 0.72 + rand() * 0.95; // 0.72 .. 1.67m
    const angle = (rand() - 0.5) * Math.PI * 0.72; // -65° .. +65° 篮筐正面及两侧
    wx = hoopX + dir * Math.cos(angle) * dist;
    wz = Math.sin(angle) * dist;
  } else if (kind === 'paint-floater') {
    const dist = 1.95 + rand() * 1.85; // 1.95 .. 3.80m
    const angle = (rand() - 0.5) * Math.PI * 0.78;
    wx = hoopX + dir * Math.cos(angle) * dist;
    wz = Math.sin(angle) * dist;
  } else if (kind === 'mid') {
    const dist = 4.2 + rand() * 2.15; // 4.20 .. 6.35m（严格低于 7.24m 三分弧并保留 ≥0.89m 清线余量）
    const angle = (rand() - 0.5) * Math.PI * 0.84; // -75.6° .. +75.6°
    wx = hoopX + dir * Math.cos(angle) * dist;
    wz = Math.max(-6.12, Math.min(6.12, Math.sin(angle) * dist));
  } else if (kind === 'corner-3') {
    const isLeft = cornerLeftPref !== undefined ? cornerLeftPref : rand() > 0.5;
    // 进攻视角左侧：attackRight 时 z < 0，attackLeft 时 z > 0
    const zSign = attackRight ? (isLeft ? -1 : 1) : isLeft ? 1 : -1;
    const dx = 0.3 + rand() * 1.9; // 距篮筐水平 0.30 .. 2.20m（严格在底角直线段内，远离弧线交点）
    wx = hoopX + dir * dx;
    wz = zSign * (CORNER_THREE_Z + SHOOTER_TOE_MARGIN_CORNER + 0.04 + rand() * 0.2); // 7.08 .. 7.28m（鞋尖+光环完整清线！）
  } else {
    // 弧顶 / 左右 45° 三分（严格位于三分弧外 >= 7.76m，双脚鞋尖 + 地板光环 100% 清线！）
    const dist = THREE_ARC_RADIUS + SHOOTER_TOE_MARGIN_ARC + 0.08 + rand() * 0.96; // 7.76 .. 8.72m
    const angle = (rand() - 0.5) * ((104 * Math.PI) / 180); // -52° .. +52°（绝不触碰边线或底角交点）
    wx = hoopX + dir * Math.cos(angle) * dist;
    wz = Math.sin(angle) * dist;
  }

  wx = Math.max(-SPATIAL_CLAMP_X, Math.min(SPATIAL_CLAMP_X, wx));
  wz = Math.max(-SPATIAL_CLAMP_Z, Math.min(SPATIAL_CLAMP_Z, wz));

  const distMeters = Number(distanceToHoopMeters(wx, wz, attackRight).toFixed(2));
  const isThree = isThreePointWorld(wx, wz, attackRight);
  const zone14 = classifyShotZone14(wx, wz, attackRight);

  return {
    courtX: worldToCourtX(wx),
    courtY: worldToCourtY(wz),
    worldX: Number(wx.toFixed(2)),
    worldZ: Number(wz.toFixed(2)),
    zone14,
    distMeters,
    isThree,
  };
}

export interface Zone14PlayerSplit {
  id: ShotZone14Id;
  labelZh: string;
  shortZh: string;
  isThree: boolean;
  temp: HotZoneTemp;
  fgPct: number;
  engineModPct: number;
}

function stableHash(str: string): number {
  let h = 2166136261;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return (h >>> 0) / 4294967295;
}

/**
 * 为任意球员生成 14 分区标准半场投篮热区分布（兼容所有既有 5 键存档，与引擎热区加成 100% 同步）
 */
export function buildPlayer14ZoneProfile(player: Pick<Player, 'id' | 'ratings' | 'hotZones' | 'stats'>): Record<ShotZone14Id, Zone14PlayerSplit> {
  const out = {} as Record<ShotZone14Id, Zone14PlayerSplit>;
  const finDelta = (player.ratings.finishing - 78) * 0.28;
  const shootDelta = (player.ratings.shooting - 78) * 0.26;
  const threeDelta = (player.ratings.shooting - 78) * 0.22;

  for (const id of SHOT_ZONE_14_LIST) {
    const meta = SHOT_ZONE_14_CATALOG[id];
    const baseTemp: HotZoneTemp = player.hotZones[meta.legacyKey] ?? 'neutral';
    const noise = (stableHash(`${player.id}|${id}`) - 0.5) * 6.4;

    // 严格保持 14 分区冷热色温与模拟引擎 player.hotZones[meta.legacyKey] 100% 同源，杜绝 UI 标红热但引擎算冷/中！
    const temp: HotZoneTemp = baseTemp;

    const tempPctDelta = temp === 'hot' ? 4.4 : temp === 'cold' ? -5.1 : 0;
    const skillDelta = id === 'rim' || id === 'paint_non_ra'
      ? finDelta
      : meta.isThree
        ? threeDelta
        : shootDelta;

    const seasonOffset =
      player.stats && player.stats.gp > 0
        ? meta.isThree && player.stats.tpPct > 0
          ? (player.stats.tpPct - 36.2) * 0.25
          : !meta.isThree && player.stats.fgPct > 0
            ? (player.stats.fgPct - 46.8) * 0.22
            : 0
        : 0;
    const rawPct = meta.nbaAvgFgPct + skillDelta + tempPctDelta + seasonOffset + noise * 0.45;
    const minPct = meta.isThree ? 21.5 : id === 'rim' ? 46.0 : 28.0;
    const maxPct = meta.isThree ? 47.8 : id === 'rim' ? 76.5 : 57.5;
    const fgPct = Number(Math.max(minPct, Math.min(maxPct, rawPct)).toFixed(1));

    const engineModPct =
      temp === 'hot'
        ? meta.isThree
          ? 2.0
          : 2.2
        : temp === 'cold'
          ? -2.4
          : 0;

    out[id] = {
      id,
      labelZh: meta.labelZh,
      shortZh: meta.shortZh,
      isThree: meta.isThree,
      temp,
      fgPct,
      engineModPct,
    };
  }

  return out;
}

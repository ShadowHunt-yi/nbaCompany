import type { DefenseScheme } from '@/domain';
import { HOOP_X, SPATIAL_CLAMP_X, SPATIAL_CLAMP_Z } from './courtGeometry';
import type { SimPlayCall } from './simEngine';
import flowData from '@/data/generated/tacticalFlowTemplates.json';

/**
 * L1 宏观 5v5 战术流规划器（TacticalFlowPlanner — 借鉴 MingFengKuo/Basketball_Flow 范式）
 *
 * 将静态站桩式半场落位升级为「战术草图条件 → 多变体 5v5 攻防协同连续样条」：
 * - 8 大经典 NBA 战术族 × 3 组随机多样性变体 × 左右镜像翻转 = 48+ 种真实跑位流；
 * - 进攻无球球员沿 Catmull-Rom 连续弧线执行兜出、反切、顺下、弱侧补位；
 * - 防守人按真实人类反应滞后（~0.16s）与防守策略（Drop / Switch / Blitz / Zone / Pack-Paint）协同伸缩护筐与轮转！
 */

interface FlowVariantData {
  readonly name: string;
  /** 5 个进攻槽位 × 4 个时间控制点 [x, z]（标准进攻 +X 方向，单位米） */
  readonly offenseWaypoints: readonly (readonly (readonly [number, number])[])[];
}

interface FlowFamilyData {
  readonly id: string;
  readonly labelZh: string;
  readonly playCalls: readonly string[];
  readonly variants: readonly FlowVariantData[];
}

interface FlowLibraryData {
  readonly schemaVersion: number;
  readonly families: readonly FlowFamilyData[];
}

const FLOW_LIB = flowData as unknown as FlowLibraryData;

export interface FlowPoint2D {
  x: number;
  z: number;
}

export interface ResolvedTacticalFlow {
  readonly flowId: string;
  readonly labelZh: string;
  readonly variantName: string;
  readonly isTransitionFlow: boolean;
  readonly offSign: 1 | -1;
  readonly mirrorZ: 1 | -1;
  readonly defenseScheme: DefenseScheme;
  /** 采样进攻端第 slotIdx 位无球球员在战术进度 u ∈ [0, 1] 处的平滑目标位置 */
  sampleOffenseSlot: (slotIdx: number, uRaw: number) => FlowPoint2D;
  /**
   * 采样防守端第 slotIdx 位防守人的协同追踪/协防位置：
   * - 仅当对位进攻人沿战术流跑位（matchedOffUsesFlow=true）时才混入 0.14 滞后样条，防错盯幻影槽位！
   * - 依据 Drop / Switch / Zone / Pack-Paint 动态调整护筐收缩与强弱侧轮转
   */
  sampleDefenseReaction: (
    matchedOffSlotIdx: number,
    matchedOffX: number,
    matchedOffZ: number,
    ballX: number,
    ballZ: number,
    uRaw: number,
    isRimProtector: boolean,
    matchedOffUsesFlow?: boolean
  ) => FlowPoint2D;
}

const clamp = (v: number, lo: number, hi: number): number => Math.max(lo, Math.min(hi, v));

function evalCatmullRom2D(
  pts: readonly (readonly [number, number])[],
  uRaw: number,
  offSign: 1 | -1,
  mirrorZ: 1 | -1
): FlowPoint2D {
  const n = pts.length;
  if (n === 0) return { x: offSign * 6, z: 0 };
  if (n === 1) {
    return {
      x: clamp(pts[0][0] * offSign, -SPATIAL_CLAMP_X, SPATIAL_CLAMP_X),
      z: clamp(pts[0][1] * mirrorZ, -SPATIAL_CLAMP_Z, SPATIAL_CLAMP_Z),
    };
  }
  const u = clamp(uRaw, 0, 1);
  const segF = u * (n - 1);
  const i1 = Math.min(n - 2, Math.floor(segF));
  const t = segF - i1;
  const i0 = Math.max(0, i1 - 1);
  const i2 = Math.min(n - 1, i1 + 1);
  const i3 = Math.min(n - 1, i1 + 2);

  const p0 = pts[i0];
  const p1 = pts[i1];
  const p2 = pts[i2];
  const p3 = pts[i3];

  const t2 = t * t;
  const t3 = t2 * t;
  const cr = (v0: number, v1: number, v2: number, v3: number): number =>
    0.5 *
    (2 * v1 +
      (-v0 + v2) * t +
      (2 * v0 - 5 * v1 + 4 * v2 - v3) * t2 +
      (-v0 + 3 * v1 - 3 * v2 + v3) * t3);

  const x = clamp(cr(p0[0], p1[0], p2[0], p3[0]) * offSign, -SPATIAL_CLAMP_X, SPATIAL_CLAMP_X);
  const z = clamp(cr(p0[1], p1[1], p2[1], p3[1]) * mirrorZ, -SPATIAL_CLAMP_Z, SPATIAL_CLAMP_Z);
  return { x, z };
}

export function getTacticalFlowCatalog(): readonly FlowFamilyData[] {
  return FLOW_LIB.families;
}

/**
 * 按当前战术呼叫、防守策略与回合确定性种子条件采样一条 5v5 协同战术流
 */
export function selectTacticalFlow(
  playCall: SimPlayCall,
  defenseScheme: DefenseScheme,
  seed: number,
  offSign: 1 | -1,
  sideSign: 1 | -1
): ResolvedTacticalFlow {
  const candidates = FLOW_LIB.families.filter((f) => f.playCalls.includes(playCall));
  const pool = candidates.length > 0 ? candidates : FLOW_LIB.families;
  const absSeed = Math.abs(Math.floor(seed));
  const family = pool[absSeed % pool.length];
  const variant = family.variants[(absSeed >> 2) % family.variants.length];
  const mirrorZ: 1 | -1 = sideSign >= 0 ? 1 : -1;
  const hoopX = offSign * HOOP_X;

  const sampleOffenseSlot = (slotIdx: number, uRaw: number): FlowPoint2D => {
    const pts = variant.offenseWaypoints[slotIdx % variant.offenseWaypoints.length];
    return evalCatmullRom2D(pts, uRaw, offSign, mirrorZ);
  };

  const sampleDefenseReaction = (
    matchedOffSlotIdx: number,
    matchedOffX: number,
    matchedOffZ: number,
    ballX: number,
    ballZ: number,
    uRaw: number,
    isRimProtector: boolean,
    matchedOffUsesFlow = true
  ): FlowPoint2D => {
    // 仅当对位进攻人真实沿战术流样条跑动时才叠加 ~0.16s 滞后；否则直接紧跟对位进攻人真实目标！
    let trackX = matchedOffX;
    let trackZ = matchedOffZ;
    if (matchedOffUsesFlow) {
      const laggedU = clamp(uRaw - 0.14, 0, 1);
      const laggedOff = sampleOffenseSlot(matchedOffSlotIdx, laggedU);
      trackX = laggedOff.x * 0.45 + matchedOffX * 0.55;
      trackZ = laggedOff.z * 0.45 + matchedOffZ * 0.55;
    }

    if (defenseScheme === 'zone-2-3') {
      const zoneAnchors: readonly [number, number][] = [
        [HOOP_X - 5.9, -2.5],
        [HOOP_X - 5.9, 2.5],
        [HOOP_X - 2.6, -4.3],
        [HOOP_X - 2.6, 4.3],
        [HOOP_X - 1.85, 0],
      ];
      const [ax, az] = zoneAnchors[matchedOffSlotIdx % 5];
      const ballShiftZ = clamp(ballZ * 0.28, -1.65, 1.65);
      const ballShiftX = clamp((ballX * offSign - 6.0) * 0.14, -0.75, 0.75);
      return {
        x: clamp((ax + ballShiftX) * offSign, -SPATIAL_CLAMP_X, SPATIAL_CLAMP_X),
        z: clamp(az + ballShiftZ, -SPATIAL_CLAMP_Z, SPATIAL_CLAMP_Z),
      };
    }

    if (isRimProtector) {
      const dropDist =
        defenseScheme === 'drop-coverage' || defenseScheme === 'pack-paint'
          ? 1.95
          : defenseScheme === 'blitz-pnr'
            ? 3.1
            : 2.35;
      const paintX = offSign * (HOOP_X - dropDist);
      const paintZ = clamp(trackZ * 0.25 + ballZ * 0.18, -2.2, 2.2);
      return {
        x: clamp(paintX, -SPATIAL_CLAMP_X, SPATIAL_CLAMP_X),
        z: clamp(paintZ, -SPATIAL_CLAMP_Z, SPATIAL_CLAMP_Z),
      };
    }

    // 人盯人协防与强弱侧收缩（弱侧无球防守人自动向禁区“站一步帮助位 Help-Side Shell”！）
    const isWeakSide = trackZ * ballZ < -1.5;
    const toHoopX = hoopX - trackX;
    const toHoopZ = -trackZ;
    const len = Math.hypot(toHoopX, toHoopZ) || 1;
    const cushion =
      defenseScheme === 'blitz-pnr'
        ? 0.92
        : defenseScheme === 'pack-paint'
          ? 1.65
          : isWeakSide
            ? 1.72
            : 1.15;

    let defX = trackX + (toHoopX / len) * cushion;
    let defZ = trackZ + (toHoopZ / len) * cushion;
    if (isWeakSide) {
      // 弱侧协防向中轴内收（Help-the-Helper Tag）
      defZ *= 0.78;
    }
    return {
      x: clamp(defX, -SPATIAL_CLAMP_X, SPATIAL_CLAMP_X),
      z: clamp(defZ, -SPATIAL_CLAMP_Z, SPATIAL_CLAMP_Z),
    };
  };

  return {
    flowId: family.id,
    labelZh: family.labelZh,
    variantName: variant.name,
    isTransitionFlow: family.id === 'flow_transition_3lane',
    offSign,
    mirrorZ,
    defenseScheme,
    sampleOffenseSlot,
    sampleDefenseReaction,
  };
}

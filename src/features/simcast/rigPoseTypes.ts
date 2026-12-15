/**
 * 30 关节 / 46 通道精细化解剖篮球骨骼姿态核心类型定义（零外部循环依赖底座）
 * - 含前臂旋前/旋后（lForearmY/rForearmY）、4 指弯曲/鹅颈拨指（lFingerCurl/rFingerCurl）、
 *   髋关节内外旋（lHipY/rHipY）、踝侧倾（lAnkleZ/rAnkleZ）与前脚掌蹬离（lToeX/rToeX）；
 * - 保留 `MOCAP_CHANNEL_KEYS`（36 通道）与离线编译双源动捕 JSON 100% 向后兼容！
 */

export type BasketballAction =
  | 'idle'
  | 'run'
  | 'defense-slide'
  | 'screen-set'
  | 'foul-call'
  | 'celebrate'
  | 'stumble'
  | 'pass-chest'
  | 'pass-lob'
  | 'dribble-run'
  | 'dribble-sizeup'
  | 'dribble-crossover'
  | 'dribble-between-legs'
  | 'dribble-behind-back'
  | 'dribble-hesi'
  | 'dribble-spin'
  | 'dribble-stepback-escape'
  | 'dribble-in-and-out'
  | 'contact-bump-off'
  | 'contact-bump-def'
  | 'contact-screen-hit'
  | 'post-backdown'
  | 'post-defend'
  | 'rim-contact-finish'
  | 'shoot-jumper'
  | 'shoot-stepback'
  | 'shoot-fadeaway'
  | 'shoot-floater'
  | 'shoot-hook'
  | 'shoot-ft'
  | 'layup-scoop'
  | 'layup-eurostep'
  | 'layup-reverse'
  | 'dunk-tomahawk'
  | 'dunk-twohand'
  | 'dunk-windmill'
  | 'block-load'
  | 'block-swat'
  | 'block-land'
  | 'rebound-boxout'
  | 'rebound-snatch'
  | 'rebound-chin';

export interface RigPose {
  pelvisX: number;
  pelvisY: number;
  pelvisPitch: number;
  pelvisRoll: number;
  pelvisYaw: number;
  spinePitch: number;
  spineYaw: number;
  spineRoll: number;
  chestPitch: number;
  chestYaw: number;
  chestRoll: number;
  neckYaw: number;
  headPitch: number;
  headYaw: number;
  lClavicleZ: number;
  rClavicleZ: number;
  lShoulderX: number;
  lShoulderY: number;
  lShoulderZ: number;
  lElbowX: number;
  lForearmY: number;
  lWristX: number;
  lWristZ: number;
  lFingerCurl: number;
  rShoulderX: number;
  rShoulderY: number;
  rShoulderZ: number;
  rElbowX: number;
  rForearmY: number;
  rWristX: number;
  rWristZ: number;
  rFingerCurl: number;
  lHipX: number;
  lHipY: number;
  lHipZ: number;
  lKneeX: number;
  lAnkleX: number;
  lAnkleZ: number;
  lToeX: number;
  rHipX: number;
  rHipY: number;
  rHipZ: number;
  rKneeX: number;
  rAnkleX: number;
  rAnkleZ: number;
  rToeX: number;
}

/** 离线编译双源动捕 JSON（ballplay_clips.json / rokoko_clips.json）的 36 通道固定布局 */
export const MOCAP_CHANNEL_KEYS: ReadonlyArray<keyof RigPose> = [
  'pelvisX',
  'pelvisY',
  'pelvisPitch',
  'pelvisRoll',
  'pelvisYaw',
  'spinePitch',
  'spineYaw',
  'spineRoll',
  'chestPitch',
  'chestYaw',
  'chestRoll',
  'neckYaw',
  'headPitch',
  'headYaw',
  'lClavicleZ',
  'rClavicleZ',
  'lShoulderX',
  'lShoulderY',
  'lShoulderZ',
  'lElbowX',
  'lWristX',
  'lWristZ',
  'rShoulderX',
  'rShoulderY',
  'rShoulderZ',
  'rElbowX',
  'rWristX',
  'rWristZ',
  'lHipX',
  'lHipZ',
  'lKneeX',
  'lAnkleX',
  'rHipX',
  'rHipZ',
  'rKneeX',
  'rAnkleX',
] as const;

/** 全量 46 通道精细化骨骼姿态键表（36 动捕核心通道 + 10 精细解剖关节通道） */
export const POSE_KEYS: ReadonlyArray<keyof RigPose> = [
  ...MOCAP_CHANNEL_KEYS,
  'lForearmY',
  'rForearmY',
  'lFingerCurl',
  'rFingerCurl',
  'lHipY',
  'rHipY',
  'lAnkleZ',
  'rAnkleZ',
  'lToeX',
  'rToeX',
] as const;

export function createZeroPose(): RigPose {
  return {
    pelvisX: 0,
    pelvisY: 0,
    pelvisPitch: 0,
    pelvisRoll: 0,
    pelvisYaw: 0,
    spinePitch: 0,
    spineYaw: 0,
    spineRoll: 0,
    chestPitch: 0,
    chestYaw: 0,
    chestRoll: 0,
    neckYaw: 0,
    headPitch: 0,
    headYaw: 0,
    lClavicleZ: 0,
    rClavicleZ: 0,
    lShoulderX: 0,
    lShoulderY: 0,
    lShoulderZ: -0.08,
    lElbowX: -0.22,
    lForearmY: 0,
    lWristX: 0,
    lWristZ: 0,
    lFingerCurl: 0.12,
    rShoulderX: 0,
    rShoulderY: 0,
    rShoulderZ: 0.08,
    rElbowX: -0.22,
    rForearmY: 0,
    rWristX: 0,
    rWristZ: 0,
    rFingerCurl: 0.12,
    lHipX: 0,
    lHipY: 0,
    lHipZ: 0,
    lKneeX: 0.06,
    lAnkleX: 0,
    lAnkleZ: 0,
    lToeX: 0,
    rHipX: 0,
    rHipY: 0,
    rHipZ: 0,
    rKneeX: 0.06,
    rAnkleX: 0,
    rAnkleZ: 0,
    rToeX: 0,
  };
}

export function resetPose(p: RigPose): void {
  p.pelvisX = 0;
  p.pelvisY = 0;
  p.pelvisPitch = 0;
  p.pelvisRoll = 0;
  p.pelvisYaw = 0;
  p.spinePitch = 0;
  p.spineYaw = 0;
  p.spineRoll = 0;
  p.chestPitch = 0;
  p.chestYaw = 0;
  p.chestRoll = 0;
  p.neckYaw = 0;
  p.headPitch = 0;
  p.headYaw = 0;
  p.lClavicleZ = 0;
  p.rClavicleZ = 0;
  p.lShoulderX = 0;
  p.lShoulderY = 0;
  p.lShoulderZ = -0.08;
  p.lElbowX = -0.22;
  p.lForearmY = 0;
  p.lWristX = 0;
  p.lWristZ = 0;
  p.lFingerCurl = 0.12;
  p.rShoulderX = 0;
  p.rShoulderY = 0;
  p.rShoulderZ = 0.08;
  p.rElbowX = -0.22;
  p.rForearmY = 0;
  p.rWristX = 0;
  p.rWristZ = 0;
  p.rFingerCurl = 0.12;
  p.lHipX = 0;
  p.lHipY = 0;
  p.lHipZ = 0;
  p.lKneeX = 0.06;
  p.lAnkleX = 0;
  p.lAnkleZ = 0;
  p.lToeX = 0;
  p.rHipX = 0;
  p.rHipY = 0;
  p.rHipZ = 0;
  p.rKneeX = 0.06;
  p.rAnkleX = 0;
  p.rAnkleZ = 0;
  p.rToeX = 0;
}

export interface PoseAnatomyViolation {
  channel: keyof RigPose;
  value: number;
  min: number;
  max: number;
}

/** 46 通道人体解剖学安全边界（审计规则 #24 MOCAP_POSE_ANATOMY_BOUNDS 与运行时钳位共源） */
export const POSE_ANATOMY_LIMITS: Readonly<Record<keyof RigPose, readonly [number, number]>> = {
  pelvisX: [-0.45, 0.45],
  pelvisY: [-0.48, 0.35],
  pelvisPitch: [-0.95, 0.95],
  pelvisRoll: [-0.75, 0.75],
  // 骨盆绕竖直 Y 轴可做 360° 转身（dribble-spin / 翻身跳投）；脊柱扭转由 spineYaw/chestYaw 严格限幅
  pelvisYaw: [-6.38, 6.38],
  spinePitch: [-0.85, 1.15],
  spineYaw: [-1.15, 1.15],
  spineRoll: [-0.75, 0.75],
  chestPitch: [-0.85, 0.95],
  chestYaw: [-1.15, 1.15],
  chestRoll: [-0.75, 0.75],
  neckYaw: [-0.9, 0.9],
  headPitch: [-0.95, 0.85],
  headYaw: [-1.2, 1.2],
  lClavicleZ: [-0.45, 0.45],
  rClavicleZ: [-0.45, 0.45],
  lShoulderX: [-3.35, 1.65],
  lShoulderY: [-1.85, 1.85],
  lShoulderZ: [-2.45, 1.35],
  lElbowX: [-2.75, 0.08],
  lForearmY: [-1.65, 1.65],
  lWristX: [-1.45, 1.55],
  lWristZ: [-0.95, 0.95],
  lFingerCurl: [-0.55, 1.35],
  rShoulderX: [-3.35, 1.65],
  rShoulderY: [-1.85, 1.85],
  rShoulderZ: [-1.35, 2.45],
  rElbowX: [-2.75, 0.08],
  rForearmY: [-1.65, 1.65],
  rWristX: [-1.45, 1.55],
  rWristZ: [-0.95, 0.95],
  rFingerCurl: [-0.55, 1.35],
  lHipX: [-2.25, 1.35],
  lHipY: [-0.95, 0.95],
  lHipZ: [-1.25, 0.85],
  lKneeX: [0, 2.65],
  lAnkleX: [-1.15, 1.25],
  lAnkleZ: [-0.62, 0.62],
  lToeX: [-0.65, 0.85],
  rHipX: [-2.25, 1.35],
  rHipY: [-0.95, 0.95],
  rHipZ: [-0.85, 1.25],
  rKneeX: [0, 2.65],
  rAnkleX: [-1.15, 1.25],
  rAnkleZ: [-0.62, 0.62],
  rToeX: [-0.65, 0.85],
};

/** 审计规则 #24 共用：校验任意 36 通道 RigPose 是否 100% 有限值且满足人体解剖边界 */
export function auditPoseAnatomyBounds(pose: RigPose): PoseAnatomyViolation[] {
  const violations: PoseAnatomyViolation[] = [];
  for (let i = 0; i < POSE_KEYS.length; i++) {
    const channel = POSE_KEYS[i];
    const value = pose[channel];
    const [min, max] = POSE_ANATOMY_LIMITS[channel];
    if (!Number.isFinite(value) || value < min - 1e-4 || value > max + 1e-4) {
      violations.push({ channel, value, min, max });
    }
  }
  return violations;
}

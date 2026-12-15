export type SimQualityTier = 'low' | 'medium' | 'high';

export interface SimQualityPreset {
  readonly tier: SimQualityTier;
  readonly label: string;
  readonly maxPixelRatio: number;
  readonly enableShadows: boolean;
  readonly shadowMapSize: number;
  readonly shadowRadius: number;
  readonly enablePmremEnv: boolean;
  readonly envMapIntensity: number;
  readonly floorClearcoat: number;
  readonly floorClearcoatRoughness: number;
  /** 零 GPU 额外 Pass 开销的轻量 CSS 广播暗角强度（0 表示关闭） */
  readonly enableVignette: boolean;
  readonly vignetteStrength: number;
  readonly targetFrameMs: number;
}

export const SIM_QUALITY_ORDER: readonly SimQualityTier[] = ['low', 'medium', 'high'];

export const SIM_QUALITY_PRESETS: Readonly<Record<SimQualityTier, SimQualityPreset>> = {
  low: {
    tier: 'low',
    label: '流畅',
    maxPixelRatio: 1.0,
    enableShadows: false,
    shadowMapSize: 0,
    shadowRadius: 1.0,
    enablePmremEnv: false,
    envMapIntensity: 0.0,
    floorClearcoat: 0.0,
    floorClearcoatRoughness: 0.58,
    enableVignette: false,
    vignetteStrength: 0,
    targetFrameMs: 16.7,
  },
  medium: {
    tier: 'medium',
    label: '均衡',
    maxPixelRatio: 1.25,
    enableShadows: true,
    shadowMapSize: 1024,
    shadowRadius: 2.2,
    enablePmremEnv: true,
    envMapIntensity: 0.28,
    floorClearcoat: 0.12,
    floorClearcoatRoughness: 0.54,
    enableVignette: false,
    vignetteStrength: 0,
    targetFrameMs: 16.7,
  },
  high: {
    tier: 'high',
    label: '高画质',
    maxPixelRatio: 1.75,
    enableShadows: true,
    shadowMapSize: 2048,
    shadowRadius: 2.8,
    enablePmremEnv: true,
    envMapIntensity: 0.36,
    floorClearcoat: 0.2,
    floorClearcoatRoughness: 0.48,
    enableVignette: true,
    vignetteStrength: 0.18,
    targetFrameMs: 16.7,
  },
};

export function resolveInitialQualityTier(): SimQualityTier {
  if (typeof window === 'undefined') return 'high';
  const cores = typeof navigator !== 'undefined' ? (navigator.hardwareConcurrency ?? 8) : 8;
  if (cores <= 4) return 'medium';
  return 'high';
}

export function downgradeQualityTier(current: SimQualityTier): SimQualityTier {
  const idx = SIM_QUALITY_ORDER.indexOf(current);
  if (idx <= 0) return 'low';
  return SIM_QUALITY_ORDER[idx - 1];
}

/**
 * 基于真实流逝时间（秒）的自适应降档状态：
 * - 彻底摒弃按“帧数”预热与按“每 60 帧”检查（在 5fps 低配设备上会拖延 18–36 秒！）
 * - 预热严格控制在 1.5s，每 1.0s 评估一次；极端 5fps 设备可在 ~3.5–4.5s 内可靠降档保护！
 */
export interface AutoDowngradeState {
  warmupSecRemaining: number;
  evalElapsedSec: number;
  consecutiveSlowWindows: number;
  cooldownSec: number;
  autoEnabled: boolean;
}

export function createAutoDowngradeState(warmupSec = 1.5): AutoDowngradeState {
  return {
    warmupSecRemaining: warmupSec,
    evalElapsedSec: 0,
    consecutiveSlowWindows: 0,
    cooldownSec: 0,
    autoEnabled: true,
  };
}

/**
 * 评估持续低帧率窗口：
 * - 极端低帧率快判通道（例如 5–12fps，单帧 >= 70ms）：仅需 >= 6 帧且占比 >= 70% 即判定持续卡顿
 * - 普通偏慢设备：需要 >= 45 帧且 p95 > 24.5ms 且中位数 p50 > 19.5ms（过滤偶发抖动）
 */
export function evaluateSustainedSlowWindow(
  frameTimesMs: readonly number[],
  p95BudgetMs = 24.5,
  medianBudgetMs = 19.5,
  minSamples = 45
): { isSlow: boolean; isSevere: boolean } {
  if (frameTimesMs.length === 0) return { isSlow: false, isSevere: false };

  if (frameTimesMs.length >= 6) {
    let severeSlowCount = 0;
    for (let i = 0; i < frameTimesMs.length; i++) {
      if (frameTimesMs[i] >= 70) severeSlowCount += 1;
    }
    if (severeSlowCount / frameTimesMs.length >= 0.7) {
      return { isSlow: true, isSevere: true };
    }
  }

  if (frameTimesMs.length < minSamples) return { isSlow: false, isSevere: false };
  const sorted = [...frameTimesMs].sort((a, b) => a - b);
  const p50 = sorted[Math.floor(sorted.length * 0.5)];
  const p95 = sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * 0.95))];
  const slow = p95 > p95BudgetMs && p50 > medianBudgetMs;
  return { isSlow: slow, isSevere: false };
}

/**
 * 按真实时钟步进自动降档状态机（每 ~1.0s 评估一次；极端卡顿连续 2 秒即降档，普通偏慢连续 3 秒降档）
 */
export function stepAutoDowngradeClock(
  state: AutoDowngradeState,
  elapsedSec: number,
  frameTimesMs: readonly number[],
  currentTier: SimQualityTier,
  evalIntervalSec = 1.0
): boolean {
  const safeDt = Math.max(0, Math.min(0.5, elapsedSec));
  if (state.cooldownSec > 0) {
    state.cooldownSec = Math.max(0, state.cooldownSec - safeDt);
  }
  if (state.warmupSecRemaining > 0) {
    state.warmupSecRemaining = Math.max(0, state.warmupSecRemaining - safeDt);
    return false;
  }
  if (!state.autoEnabled || currentTier === 'low' || state.cooldownSec > 0) {
    return false;
  }

  state.evalElapsedSec += safeDt;
  if (state.evalElapsedSec < evalIntervalSec) {
    return false;
  }
  state.evalElapsedSec -= evalIntervalSec;

  const { isSlow, isSevere } = evaluateSustainedSlowWindow(frameTimesMs);
  if (isSlow) {
    state.consecutiveSlowWindows += 1;
    const required = isSevere ? 2 : 3;
    if (state.consecutiveSlowWindows >= required) {
      state.consecutiveSlowWindows = 0;
      return true;
    }
  } else {
    state.consecutiveSlowWindows = Math.max(0, state.consecutiveSlowWindows - 1);
  }
  return false;
}

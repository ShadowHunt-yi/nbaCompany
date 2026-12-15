export type SimQualityTier = 'low' | 'medium' | 'high' | 'ultra';

export interface SimQualityPreset {
  readonly tier: SimQualityTier;
  readonly label: string;
  readonly maxPixelRatio: number;
  readonly enableShadows: boolean;
  readonly shadowMapSize: number;
  readonly enablePmremEnv: boolean;
  readonly envMapIntensity: number;
  readonly floorClearcoat: number;
  readonly floorClearcoatRoughness: number;
  readonly enablePostFx: boolean;
  readonly enableBloom: boolean;
  readonly bloomStrength: number;
  readonly bloomRadius: number;
  readonly bloomThreshold: number;
  readonly enableVignette: boolean;
  readonly vignetteStrength: number;
  readonly targetFrameMs: number;
}

export const SIM_QUALITY_ORDER: readonly SimQualityTier[] = ['low', 'medium', 'high', 'ultra'];

export const SIM_QUALITY_PRESETS: Readonly<Record<SimQualityTier, SimQualityPreset>> = {
  low: {
    tier: 'low',
    label: '流畅',
    maxPixelRatio: 1.0,
    enableShadows: false,
    shadowMapSize: 0,
    enablePmremEnv: false,
    envMapIntensity: 0.0,
    floorClearcoat: 0.0,
    floorClearcoatRoughness: 0.58,
    enablePostFx: false,
    enableBloom: false,
    bloomStrength: 0,
    bloomRadius: 0,
    bloomThreshold: 2.5,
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
    enablePmremEnv: true,
    envMapIntensity: 0.36,
    floorClearcoat: 0.24,
    floorClearcoatRoughness: 0.38,
    enablePostFx: false,
    enableBloom: false,
    bloomStrength: 0,
    bloomRadius: 0,
    bloomThreshold: 2.5,
    enableVignette: false,
    vignetteStrength: 0,
    targetFrameMs: 16.7,
  },
  high: {
    tier: 'high',
    label: '高画质',
    maxPixelRatio: 1.5,
    enableShadows: true,
    shadowMapSize: 2048,
    enablePmremEnv: true,
    envMapIntensity: 0.44,
    floorClearcoat: 0.36,
    floorClearcoatRoughness: 0.32,
    // 高画质先关闭全屏 Bloom（彻底杜绝木地板/球衣发白过曝），仅保留 ACES + 轻度 sRGB 暗角调色
    enablePostFx: true,
    enableBloom: false,
    bloomStrength: 0,
    bloomRadius: 0.22,
    bloomThreshold: 2.2,
    enableVignette: true,
    vignetteStrength: 0.16,
    targetFrameMs: 16.7,
  },
  ultra: {
    tier: 'ultra',
    label: '影院',
    maxPixelRatio: 2.0,
    enableShadows: true,
    shadowMapSize: 2048,
    enablePmremEnv: true,
    envMapIntensity: 0.5,
    floorClearcoat: 0.44,
    floorClearcoatRoughness: 0.28,
    // 影院档在 HalfFloat HDR 目标上仅对 > 2.1 的极高亮光源做极克制局部辉光（strength 0.08）
    enablePostFx: true,
    enableBloom: true,
    bloomStrength: 0.08,
    bloomRadius: 0.24,
    bloomThreshold: 2.1,
    enableVignette: true,
    vignetteStrength: 0.2,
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

export interface AutoDowngradeState {
  warmupFramesRemaining: number;
  consecutiveSlowWindows: number;
  cooldownSec: number;
  userLockedTier: boolean;
}

export function createAutoDowngradeState(warmupFrames = 120): AutoDowngradeState {
  return {
    warmupFramesRemaining: warmupFrames,
    consecutiveSlowWindows: 0,
    cooldownSec: 0,
    userLockedTier: false,
  };
}

/**
 * 过滤暂停/切后台/单帧截图卡顿毛刺，要求「连续 N 个采样窗口」同时满足 p95 与 p50 偏慢才触发自动降档
 */
export function evaluateSustainedSlowWindow(
  frameTimesMs: readonly number[],
  p95BudgetMs = 24.5,
  medianBudgetMs = 19.5,
  minSamples = 60
): boolean {
  if (frameTimesMs.length < minSamples) return false;
  const sorted = [...frameTimesMs].sort((a, b) => a - b);
  const p50 = sorted[Math.floor(sorted.length * 0.5)];
  const p95 = sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * 0.95))];
  return p95 > p95BudgetMs && p50 > medianBudgetMs;
}

export function shouldAutoDowngradeQuality(
  frameTimesMs: readonly number[],
  currentTier: SimQualityTier,
  state?: AutoDowngradeState,
  requiredConsecutiveWindows = 3
): boolean {
  if (currentTier === 'low') return false;
  if (state) {
    if (state.userLockedTier || state.warmupFramesRemaining > 0 || state.cooldownSec > 0) {
      return false;
    }
  }
  const isSlow = evaluateSustainedSlowWindow(frameTimesMs);
  if (!state) return isSlow;
  if (isSlow) {
    state.consecutiveSlowWindows += 1;
    if (state.consecutiveSlowWindows >= requiredConsecutiveWindows) {
      state.consecutiveSlowWindows = 0;
      return true;
    }
  } else {
    state.consecutiveSlowWindows = Math.max(0, state.consecutiveSlowWindows - 1);
  }
  return false;
}

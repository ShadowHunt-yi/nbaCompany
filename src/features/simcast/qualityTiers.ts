export type SimQualityTier = 'low' | 'medium' | 'high' | 'ultra';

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
  /** 是否启用 Three.js EffectComposer 后处理管线（仅当未来具备材质/图层局部 Bloom 遮罩时开启） */
  readonly enablePostFx: boolean;
  readonly enableBloom: boolean;
  readonly bloomStrength: number;
  readonly bloomRadius: number;
  readonly bloomThreshold: number;
  /** 零 GPU 额外 Pass 开销的轻量 CSS 广播暗角强度（0 表示关闭） */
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
    shadowRadius: 1.0,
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
    shadowRadius: 2.2,
    enablePmremEnv: true,
    envMapIntensity: 0.28,
    floorClearcoat: 0.14,
    floorClearcoatRoughness: 0.54,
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
    shadowRadius: 2.6,
    enablePmremEnv: true,
    envMapIntensity: 0.34,
    floorClearcoat: 0.18,
    floorClearcoatRoughness: 0.5,
    // 直通原生 WebGL MSAA 渲染 + 轻量 CSS 暗角（无需为了暗角跑整套 HalfFloat EffectComposer！）
    enablePostFx: false,
    enableBloom: false,
    bloomStrength: 0,
    bloomRadius: 0,
    bloomThreshold: 2.5,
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
    shadowRadius: 3.0,
    enablePmremEnv: true,
    envMapIntensity: 0.38,
    floorClearcoat: 0.22,
    floorClearcoatRoughness: 0.46,
    // 在实现真正的材质/图层局部自发光遮罩前，关闭全屏 UnrealBloomPass（杜绝 Ultra 灰雾/黄绿泛光），
    // 以原生 2x 高清锐利渲染 + 最高级软阴影 + 细腻清漆反射 + 影院暗角作为 Ultra 视觉优势
    enablePostFx: false,
    enableBloom: false,
    bloomStrength: 0,
    bloomRadius: 0,
    bloomThreshold: 2.5,
    enableVignette: true,
    vignetteStrength: 0.22,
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
  autoEnabled: boolean;
}

export function createAutoDowngradeState(warmupFrames = 120): AutoDowngradeState {
  return {
    warmupFramesRemaining: warmupFrames,
    consecutiveSlowWindows: 0,
    cooldownSec: 0,
    autoEnabled: true,
  };
}

/**
 * 评估持续低帧率窗口：
 * - 普通偏慢设备：需要 p95 > 24.5ms 且 中位数 p50 > 19.5ms（过滤偶发单帧抖动）
 * - 极端低帧率设备（< 12fps，单帧 85–200ms）：即使样本较少（>= 15 帧）只要持续慢帧占比 >= 70% 同样立刻判定偏慢！
 */
export function evaluateSustainedSlowWindow(
  frameTimesMs: readonly number[],
  p95BudgetMs = 24.5,
  medianBudgetMs = 19.5,
  minSamples = 60
): boolean {
  if (frameTimesMs.length === 0) return false;

  // 极端低帧率快判通道（例如 5–10fps，100–200ms/帧，避免等待 60 帧长达 10 秒才响应）
  if (frameTimesMs.length >= 15) {
    let severeSlowCount = 0;
    for (let i = 0; i < frameTimesMs.length; i++) {
      if (frameTimesMs[i] >= 70) severeSlowCount += 1;
    }
    if (severeSlowCount / frameTimesMs.length >= 0.7) {
      return true;
    }
  }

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
    if (!state.autoEnabled || state.warmupFramesRemaining > 0 || state.cooldownSec > 0) {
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

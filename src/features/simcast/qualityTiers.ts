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
    floorClearcoatRoughness: 0.55,
    enablePostFx: false,
    bloomStrength: 0,
    bloomRadius: 0,
    bloomThreshold: 1.0,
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
    envMapIntensity: 0.48,
    floorClearcoat: 0.32,
    floorClearcoatRoughness: 0.34,
    enablePostFx: false,
    bloomStrength: 0,
    bloomRadius: 0,
    bloomThreshold: 0.95,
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
    envMapIntensity: 0.62,
    floorClearcoat: 0.48,
    floorClearcoatRoughness: 0.28,
    enablePostFx: true,
    bloomStrength: 0.2,
    bloomRadius: 0.35,
    bloomThreshold: 0.92,
    enableVignette: true,
    vignetteStrength: 0.24,
    targetFrameMs: 16.7,
  },
  ultra: {
    tier: 'ultra',
    label: '影院',
    maxPixelRatio: 2.0,
    enableShadows: true,
    shadowMapSize: 2048,
    enablePmremEnv: true,
    envMapIntensity: 0.72,
    floorClearcoat: 0.58,
    floorClearcoatRoughness: 0.24,
    enablePostFx: true,
    bloomStrength: 0.24,
    bloomRadius: 0.42,
    bloomThreshold: 0.88,
    enableVignette: true,
    vignetteStrength: 0.28,
    targetFrameMs: 16.7,
  },
};

export function resolveInitialQualityTier(): SimQualityTier {
  if (typeof window === 'undefined') return 'high';
  const cores = typeof navigator !== 'undefined' ? (navigator.hardwareConcurrency ?? 8) : 8;
  const dpr = window.devicePixelRatio || 1;
  if (cores <= 4) return 'medium';
  if (dpr >= 2 && cores >= 8) return 'high';
  return 'high';
}

export function downgradeQualityTier(current: SimQualityTier): SimQualityTier {
  const idx = SIM_QUALITY_ORDER.indexOf(current);
  if (idx <= 0) return 'low';
  return SIM_QUALITY_ORDER[idx - 1];
}

export function shouldAutoDowngradeQuality(
  frameTimesMs: readonly number[],
  currentTier: SimQualityTier,
  budgetMs = 22.5,
  minSamples = 45
): boolean {
  if (currentTier === 'low' || frameTimesMs.length < minSamples) return false;
  const sorted = [...frameTimesMs].sort((a, b) => a - b);
  const p95Idx = Math.min(sorted.length - 1, Math.floor(sorted.length * 0.95));
  return sorted[p95Idx] > budgetMs;
}

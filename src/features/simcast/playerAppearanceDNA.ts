import { normalizePlayerSignatureKey } from './signatureProfiles';

/**
 * 24 关节精细化模块化排列组合球员建模 DNA 系统（Combinatorial Player Appearance & Anthropometrics）
 *
 * 通过「真实球星精准 DNA 档案表 + 全联盟确定性排列组合哈希」实现：
 * - 7 档真实校准肤色（彻底告别旧版 slotIndex % 5 随机变色！）
 * - 12 种 3D 组合发型几何体（光头/寸头/短渐变/爆炸头/地垄沟/脏辫/高顶/卷发/飘逸长发/老将发际线/发髻/侧分）
 * - 6 种面部毛发（无胡/山羊胡/络腮胡/大胡子/八十年代胡子/胡茬）
 * - 10 种护具球鞋组合（护臂袖套/紧身压缩裤/护膝/发带/复古护目镜/腕带/球鞋造型与配色）
 * - 3 档时代球裤版型（1980s 复古超短裤 / 2000s 宽大长裤 / 现代修身短裤）
 * - 6 维解剖体型参数（身高/肩宽/胸厚/臂肌/腿肌/臂展）
 */

export type SkinToneId =
  | 'fair-light'
  | 'light-tan'
  | 'med-olive'
  | 'golden-tan'
  | 'warm-brown'
  | 'deep-brown'
  | 'rich-ebony';

export const SKIN_TONE_PALETTE: Readonly<Record<SkinToneId, number>> = Object.freeze({
  'fair-light': 0xedd1bc,
  'light-tan': 0xe0ba9c,
  'med-olive': 0xd2a37c,
  'golden-tan': 0xbe8960,
  'warm-brown': 0x9c6844,
  'deep-brown': 0x7b4c2f,
  'rich-ebony': 0x5c3721,
});

export type HairStyleId =
  | 'bald'
  | 'buzz'
  | 'short-fade'
  | 'afro'
  | 'cornrows'
  | 'dreadlocks'
  | 'high-top'
  | 'curly-mop'
  | 'long-flow'
  | 'receding-vet'
  | 'manbun'
  | 'side-part';

export type FacialHairId =
  | 'none'
  | 'goatee'
  | 'full-beard'
  | 'bushy-beard'
  | 'mustache'
  | 'stubble';

export type ArmSleeveMode = 'none' | 'left' | 'right' | 'both';
export type LegTightsMode = 'none' | 'full' | 'three-quarter' | 'one-leg';
export type ShoeStyleId = 'low-top' | 'high-top' | 'retro';
export type EraShortsFit = 'retro-short' | 'baggy-2000s' | 'modern-tailored';

export interface PlayerAppearanceDNA {
  readonly key: string;
  readonly skinTone: SkinToneId;
  readonly skinHex: number;
  readonly hairStyle: HairStyleId;
  readonly hairHex: number;
  readonly facialHair: FacialHairId;
  readonly armSleeve: ArmSleeveMode;
  readonly legTights: LegTightsMode;
  readonly hasHeadband: boolean;
  readonly hasGoggles: boolean;
  readonly hasWristbands: boolean;
  readonly shoeStyle: ShoeStyleId;
  readonly shoeAccentHex: number;
  readonly shortsFit: EraShortsFit;
  /** 6 维解剖体型微调 */
  readonly heightScale: number;
  readonly shoulderWidth: number;
  readonly torsoDepth: number;
  readonly armMuscle: number;
  readonly legMuscle: number;
  readonly wingspanScale: number;
}

type PartialAppearance = Partial<Omit<PlayerAppearanceDNA, 'key' | 'skinHex' | 'shortsFit'>>;

const HAIR_BLACK = 0x161414;
const HAIR_DARK_BROWN = 0x2f2118;
const HAIR_BLONDE = 0xc5a25b;
const HAIR_LIGHT_BROWN = 0x6b4b32;
const HAIR_RED_BLONDE = 0x9b5a34;

/** 真实球星与历史传奇精准视觉 DNA（涵盖现代巨星与 1984–2026 经典名宿） */
const CURATED_APPEARANCES: Readonly<Record<string, PartialAppearance>> = Object.freeze({
  'michael jordan': {
    skinTone: 'warm-brown', hairStyle: 'bald', facialHair: 'goatee',
    armSleeve: 'none', legTights: 'one-leg', hasWristbands: true,
    shoeStyle: 'retro', shoeAccentHex: 0xdc2626, shoulderWidth: 1.03, armMuscle: 1.08, legMuscle: 1.08,
  },
  'larry bird': {
    skinTone: 'fair-light', hairStyle: 'long-flow', hairHex: HAIR_BLONDE, facialHair: 'mustache',
    armSleeve: 'none', legTights: 'none', hasWristbands: false,
    shoeStyle: 'retro', shoeAccentHex: 0xf8fafc, shoulderWidth: 1.02, torsoDepth: 1.02,
  },
  'magic johnson': {
    skinTone: 'warm-brown', hairStyle: 'short-fade', facialHair: 'mustache',
    armSleeve: 'none', legTights: 'none', hasWristbands: false,
    shoeStyle: 'retro', shoeAccentHex: 0xfacc15, shoulderWidth: 1.06, torsoDepth: 1.05,
  },
  'kareem abdul jabbar': {
    skinTone: 'deep-brown', hairStyle: 'bald', facialHair: 'goatee',
    hasGoggles: true, armSleeve: 'none', legTights: 'none',
    shoeStyle: 'retro', shoeAccentHex: 0xfacc15, shoulderWidth: 0.94, torsoDepth: 0.9,
  },
  'kevin mchale': {
    skinTone: 'fair-light', hairStyle: 'side-part', hairHex: HAIR_DARK_BROWN, facialHair: 'none',
    armSleeve: 'none', legTights: 'none', shoeStyle: 'retro', shoeAccentHex: 0x16a34a,
    shoulderWidth: 0.96, wingspanScale: 1.16,
  },
  'robert parish': {
    skinTone: 'rich-ebony', hairStyle: 'buzz', facialHair: 'mustache',
    armSleeve: 'none', legTights: 'none', shoeStyle: 'retro', shoeAccentHex: 0x16a34a,
    shoulderWidth: 1.04, torsoDepth: 1.04,
  },
  'kobe bryant': {
    skinTone: 'warm-brown', hairStyle: 'bald', facialHair: 'goatee',
    armSleeve: 'right', legTights: 'none', hasWristbands: true,
    shoeStyle: 'low-top', shoeAccentHex: 0xfacc15, shoulderWidth: 1.0, armMuscle: 1.04,
  },
  'shaquille oneal': {
    skinTone: 'deep-brown', hairStyle: 'bald', facialHair: 'goatee',
    armSleeve: 'none', legTights: 'none', shoeStyle: 'high-top', shoeAccentHex: 0x1e293b,
    shoulderWidth: 1.24, torsoDepth: 1.26, armMuscle: 1.28, legMuscle: 1.26,
  },
  'allen iverson': {
    skinTone: 'warm-brown', hairStyle: 'cornrows', facialHair: 'goatee',
    armSleeve: 'right', legTights: 'none', hasHeadband: true,
    shoeStyle: 'retro', shoeAccentHex: 0xef4444, shoulderWidth: 0.9, torsoDepth: 0.88,
  },
  'lebron james': {
    skinTone: 'deep-brown', hairStyle: 'receding-vet', facialHair: 'full-beard',
    armSleeve: 'right', legTights: 'three-quarter', hasHeadband: false,
    shoeStyle: 'high-top', shoeAccentHex: 0xfacc15, shoulderWidth: 1.14, torsoDepth: 1.12, armMuscle: 1.2, legMuscle: 1.18,
  },
  'stephen curry': {
    skinTone: 'light-tan', hairStyle: 'short-fade', facialHair: 'goatee',
    armSleeve: 'left', legTights: 'three-quarter', shoeStyle: 'low-top', shoeAccentHex: 0x3b82f6,
    shoulderWidth: 0.94, torsoDepth: 0.92, armMuscle: 0.96,
  },
  'kevin durant': {
    skinTone: 'deep-brown', hairStyle: 'buzz', facialHair: 'full-beard',
    armSleeve: 'none', legTights: 'full', shoeStyle: 'low-top', shoeAccentHex: 0x38bdf8,
    shoulderWidth: 0.91, torsoDepth: 0.86, armMuscle: 0.88, wingspanScale: 1.16,
  },
  'luka doncic': {
    skinTone: 'fair-light', hairStyle: 'side-part', hairHex: HAIR_LIGHT_BROWN, facialHair: 'stubble',
    armSleeve: 'none', legTights: 'three-quarter', shoeStyle: 'low-top', shoeAccentHex: 0x60a5fa,
    shoulderWidth: 1.09, torsoDepth: 1.1, legMuscle: 1.12,
  },
  'nikola jokic': {
    skinTone: 'fair-light', hairStyle: 'buzz', hairHex: HAIR_LIGHT_BROWN, facialHair: 'stubble',
    armSleeve: 'none', legTights: 'none', shoeStyle: 'high-top', shoeAccentHex: 0xf59e0b,
    shoulderWidth: 1.18, torsoDepth: 1.2, armMuscle: 1.12, legMuscle: 1.18,
  },
  'giannis antetokounmpo': {
    skinTone: 'rich-ebony', hairStyle: 'short-fade', facialHair: 'stubble',
    armSleeve: 'none', legTights: 'full', shoeStyle: 'low-top', shoeAccentHex: 0x22c55e,
    shoulderWidth: 1.14, torsoDepth: 1.06, armMuscle: 1.22, legMuscle: 1.16, wingspanScale: 1.16,
  },
  'victor wembanyama': {
    skinTone: 'golden-tan', hairStyle: 'short-fade', facialHair: 'none',
    armSleeve: 'none', legTights: 'full', shoeStyle: 'high-top', shoeAccentHex: 0xe2e8f0,
    shoulderWidth: 0.88, torsoDepth: 0.82, armMuscle: 0.84, legMuscle: 0.86, wingspanScale: 1.24,
  },
  'james harden': {
    skinTone: 'deep-brown', hairStyle: 'high-top', facialHair: 'bushy-beard',
    armSleeve: 'left', legTights: 'full', shoeStyle: 'low-top', shoeAccentHex: 0xef4444,
    shoulderWidth: 1.1, torsoDepth: 1.14, armMuscle: 1.12,
  },
  'kyrie irving': {
    skinTone: 'warm-brown', hairStyle: 'afro', facialHair: 'full-beard',
    armSleeve: 'none', legTights: 'three-quarter', shoeStyle: 'low-top', shoeAccentHex: 0x38bdf8,
    shoulderWidth: 0.95, torsoDepth: 0.94,
  },
  'jayson tatum': {
    skinTone: 'golden-tan', hairStyle: 'short-fade', facialHair: 'full-beard',
    armSleeve: 'left', legTights: 'one-leg', shoeStyle: 'low-top', shoeAccentHex: 0x22c55e,
    shoulderWidth: 1.05, torsoDepth: 1.02, armMuscle: 1.06,
  },
  'jaylen brown': {
    skinTone: 'deep-brown', hairStyle: 'short-fade', facialHair: 'full-beard',
    armSleeve: 'left', legTights: 'three-quarter', shoeStyle: 'low-top', shoeAccentHex: 0x22c55e,
    shoulderWidth: 1.08, torsoDepth: 1.06, armMuscle: 1.12,
  },
  'kristaps porzingis': {
    skinTone: 'fair-light', hairStyle: 'side-part', hairHex: HAIR_BLONDE, facialHair: 'stubble',
    armSleeve: 'none', legTights: 'full', shoeStyle: 'high-top', shoeAccentHex: 0x22c55e,
    shoulderWidth: 0.96, torsoDepth: 0.92,
  },
  'payton pritchard': {
    skinTone: 'fair-light', hairStyle: 'buzz', hairHex: HAIR_DARK_BROWN, facialHair: 'none',
    armSleeve: 'none', legTights: 'none', shoeStyle: 'low-top', shoeAccentHex: 0x22c55e,
    shoulderWidth: 0.96, torsoDepth: 0.96,
  },
  'luke kornet': {
    skinTone: 'fair-light', hairStyle: 'side-part', hairHex: HAIR_LIGHT_BROWN, facialHair: 'stubble',
    armSleeve: 'none', legTights: 'none', shoeStyle: 'high-top', shoeAccentHex: 0x22c55e,
  },
  'shai gilgeous alexander': {
    skinTone: 'warm-brown', hairStyle: 'cornrows', facialHair: 'stubble',
    armSleeve: 'left', legTights: 'full', shoeStyle: 'low-top', shoeAccentHex: 0x38bdf8,
    shoulderWidth: 0.95, torsoDepth: 0.92, wingspanScale: 1.09,
  },
  'anthony edwards': {
    skinTone: 'deep-brown', hairStyle: 'dreadlocks', facialHair: 'goatee',
    armSleeve: 'right', legTights: 'three-quarter', shoeStyle: 'low-top', shoeAccentHex: 0x38bdf8,
    shoulderWidth: 1.08, torsoDepth: 1.05, armMuscle: 1.14,
  },
  'ja morant': {
    skinTone: 'warm-brown', hairStyle: 'dreadlocks', facialHair: 'stubble',
    armSleeve: 'right', legTights: 'three-quarter', shoeStyle: 'low-top', shoeAccentHex: 0x38bdf8,
    shoulderWidth: 0.93, torsoDepth: 0.9,
  },
  'anthony davis': {
    skinTone: 'warm-brown', hairStyle: 'high-top', facialHair: 'full-beard',
    armSleeve: 'both', legTights: 'full', shoeStyle: 'high-top', shoeAccentHex: 0xfacc15,
    shoulderWidth: 1.08, torsoDepth: 1.04, wingspanScale: 1.15,
  },
  'joel embiid': {
    skinTone: 'rich-ebony', hairStyle: 'short-fade', facialHair: 'full-beard',
    armSleeve: 'none', legTights: 'full', shoeStyle: 'high-top', shoeAccentHex: 0x3b82f6,
    shoulderWidth: 1.18, torsoDepth: 1.18, armMuscle: 1.18, legMuscle: 1.2,
  },
  'kawhi leonard': {
    skinTone: 'deep-brown', hairStyle: 'cornrows', facialHair: 'goatee',
    armSleeve: 'none', legTights: 'full', shoeStyle: 'high-top', shoeAccentHex: 0xef4444,
    shoulderWidth: 1.1, torsoDepth: 1.06, armMuscle: 1.14, wingspanScale: 1.14,
  },
  'jimmy butler': {
    skinTone: 'deep-brown', hairStyle: 'dreadlocks', facialHair: 'goatee',
    armSleeve: 'right', legTights: 'three-quarter', shoeStyle: 'low-top', shoeAccentHex: 0xef4444,
    shoulderWidth: 1.05, torsoDepth: 1.04,
  },
  'trae young': {
    skinTone: 'golden-tan', hairStyle: 'curly-mop', facialHair: 'goatee',
    armSleeve: 'right', legTights: 'three-quarter', shoeStyle: 'low-top', shoeAccentHex: 0xef4444,
    shoulderWidth: 0.89, torsoDepth: 0.88,
  },
  'lamelo ball': {
    skinTone: 'light-tan', hairStyle: 'curly-mop', facialHair: 'none',
    armSleeve: 'right', legTights: 'full', shoeStyle: 'low-top', shoeAccentHex: 0x22d3ee,
    shoulderWidth: 0.94, torsoDepth: 0.9,
  },
  'devin booker': {
    skinTone: 'light-tan', hairStyle: 'short-fade', facialHair: 'stubble',
    armSleeve: 'none', legTights: 'three-quarter', shoeStyle: 'low-top', shoeAccentHex: 0xf97316,
  },
  'dirk nowitzki': {
    skinTone: 'fair-light', hairStyle: 'long-flow', hairHex: HAIR_BLONDE, facialHair: 'none',
    armSleeve: 'none', legTights: 'none', shoeStyle: 'high-top', shoeAccentHex: 0x3b82f6,
    shoulderWidth: 1.02, torsoDepth: 0.98,
  },
  'steve nash': {
    skinTone: 'fair-light', hairStyle: 'long-flow', hairHex: HAIR_LIGHT_BROWN, facialHair: 'none',
    armSleeve: 'none', legTights: 'none', shoeStyle: 'low-top', shoeAccentHex: 0xf97316,
    shoulderWidth: 0.92, torsoDepth: 0.9,
  },
  'tim duncan': {
    skinTone: 'warm-brown', hairStyle: 'buzz', facialHair: 'goatee',
    armSleeve: 'none', legTights: 'none', shoeStyle: 'high-top', shoeAccentHex: 0xe2e8f0,
    shoulderWidth: 1.08, torsoDepth: 1.08,
  },
  'hakeem olajuwon': {
    skinTone: 'rich-ebony', hairStyle: 'short-fade', facialHair: 'mustache',
    armSleeve: 'none', legTights: 'none', shoeStyle: 'retro', shoeAccentHex: 0xef4444,
    shoulderWidth: 1.08, torsoDepth: 1.04, armMuscle: 1.12,
  },
  'charles barkley': {
    skinTone: 'deep-brown', hairStyle: 'bald', facialHair: 'goatee',
    armSleeve: 'none', legTights: 'none', shoeStyle: 'retro', shoeAccentHex: 0xef4444,
    shoulderWidth: 1.2, torsoDepth: 1.22, legMuscle: 1.24,
  },
  'julius erving': {
    skinTone: 'deep-brown', hairStyle: 'afro', facialHair: 'mustache',
    armSleeve: 'none', legTights: 'none', shoeStyle: 'retro', shoeAccentHex: 0xef4444,
    shoulderWidth: 1.02, wingspanScale: 1.12,
  },
  'moses malone': {
    skinTone: 'rich-ebony', hairStyle: 'buzz', facialHair: 'mustache',
    armSleeve: 'none', legTights: 'none', shoeStyle: 'retro', shoeAccentHex: 0xef4444,
    shoulderWidth: 1.14, torsoDepth: 1.14,
  },
  'john stockton': {
    skinTone: 'fair-light', hairStyle: 'side-part', hairHex: HAIR_DARK_BROWN, facialHair: 'none',
    armSleeve: 'none', legTights: 'none', shoeStyle: 'retro', shoeAccentHex: 0xe2e8f0,
    shoulderWidth: 0.94, torsoDepth: 0.94,
  },
  'karl malone': {
    skinTone: 'warm-brown', hairStyle: 'bald', facialHair: 'goatee',
    armSleeve: 'none', legTights: 'none', shoeStyle: 'high-top', shoeAccentHex: 0x8b5cf6,
    shoulderWidth: 1.2, torsoDepth: 1.16, armMuscle: 1.26, legMuscle: 1.22,
  },
  'scottie pippen': {
    skinTone: 'deep-brown', hairStyle: 'high-top', facialHair: 'goatee',
    armSleeve: 'none', legTights: 'none', shoeStyle: 'retro', shoeAccentHex: 0xdc2626,
    shoulderWidth: 1.04, wingspanScale: 1.15,
  },
  'dennis rodman': {
    skinTone: 'deep-brown', hairStyle: 'buzz', hairHex: 0xf43f5e, facialHair: 'none',
    armSleeve: 'none', legTights: 'none', shoeStyle: 'retro', shoeAccentHex: 0xdc2626,
    shoulderWidth: 1.02, armMuscle: 1.08,
  },
  'klay thompson': {
    skinTone: 'light-tan', hairStyle: 'short-fade', facialHair: 'goatee',
    armSleeve: 'none', legTights: 'three-quarter', hasHeadband: true,
    shoeStyle: 'low-top', shoeAccentHex: 0x3b82f6,
  },
  'draymond green': {
    skinTone: 'deep-brown', hairStyle: 'buzz', facialHair: 'full-beard',
    armSleeve: 'none', legTights: 'three-quarter', shoeStyle: 'high-top', shoeAccentHex: 0x3b82f6,
    shoulderWidth: 1.12, torsoDepth: 1.12,
  },
  'zion williamson': {
    skinTone: 'deep-brown', hairStyle: 'short-fade', facialHair: 'stubble',
    armSleeve: 'none', legTights: 'three-quarter', shoeStyle: 'high-top', shoeAccentHex: 0xfacc15,
    shoulderWidth: 1.24, torsoDepth: 1.24, armMuscle: 1.24, legMuscle: 1.26,
  },
  'jalen brunson': {
    skinTone: 'warm-brown', hairStyle: 'dreadlocks', facialHair: 'full-beard',
    armSleeve: 'left', legTights: 'three-quarter', shoeStyle: 'low-top', shoeAccentHex: 0xf97316,
    shoulderWidth: 1.04, torsoDepth: 1.04,
  },
  'damian lillard': {
    skinTone: 'warm-brown', hairStyle: 'short-fade', facialHair: 'full-beard',
    armSleeve: 'left', legTights: 'three-quarter', shoeStyle: 'low-top', shoeAccentHex: 0xef4444,
  },
  'tyrese haliburton': {
    skinTone: 'golden-tan', hairStyle: 'short-fade', facialHair: 'stubble',
    armSleeve: 'right', legTights: 'full', shoeStyle: 'low-top', shoeAccentHex: 0xfacc15,
    shoulderWidth: 0.93, torsoDepth: 0.9,
  },
  'chet holmgren': {
    skinTone: 'fair-light', hairStyle: 'short-fade', hairHex: HAIR_LIGHT_BROWN, facialHair: 'stubble',
    armSleeve: 'none', legTights: 'full', shoeStyle: 'high-top', shoeAccentHex: 0x38bdf8,
    shoulderWidth: 0.87, torsoDepth: 0.83, armMuscle: 0.84, wingspanScale: 1.2,
  },
  'domantas sabonis': {
    skinTone: 'fair-light', hairStyle: 'short-fade', hairHex: HAIR_DARK_BROWN, facialHair: 'full-beard',
    armSleeve: 'none', legTights: 'none', shoeStyle: 'high-top', shoeAccentHex: 0x8b5cf6,
    shoulderWidth: 1.12, torsoDepth: 1.12,
  },
  'austin reaves': {
    skinTone: 'fair-light', hairStyle: 'side-part', hairHex: HAIR_DARK_BROWN, facialHair: 'none',
    armSleeve: 'none', legTights: 'none', shoeStyle: 'low-top', shoeAccentHex: 0xfacc15,
  },
  'alex caruso': {
    skinTone: 'fair-light', hairStyle: 'bald', facialHair: 'stubble',
    hasHeadband: true, armSleeve: 'none', legTights: 'none', shoeStyle: 'low-top', shoeAccentHex: 0x38bdf8,
  },
  'danny ainge': {
    skinTone: 'fair-light', hairStyle: 'side-part', hairHex: HAIR_DARK_BROWN, facialHair: 'none',
    shoeStyle: 'retro', shoeAccentHex: 0x16a34a,
  },
  'dennis johnson': {
    skinTone: 'warm-brown', hairStyle: 'buzz', hairHex: HAIR_RED_BLONDE, facialHair: 'mustache',
    shoeStyle: 'retro', shoeAccentHex: 0x16a34a,
  },
  'paul george': {
    skinTone: 'golden-tan', hairStyle: 'short-fade', facialHair: 'full-beard',
    armSleeve: 'right', legTights: 'three-quarter', shoeStyle: 'low-top', shoeAccentHex: 0x22c55e,
  },
  'donovan mitchell': {
    skinTone: 'deep-brown', hairStyle: 'dreadlocks', facialHair: 'goatee',
    armSleeve: 'left', legTights: 'three-quarter', shoeStyle: 'low-top', shoeAccentHex: 0xef4444,
    shoulderWidth: 1.05, wingspanScale: 1.1,
  },
  'bam adebayo': {
    skinTone: 'rich-ebony', hairStyle: 'short-fade', facialHair: 'full-beard',
    armSleeve: 'none', legTights: 'three-quarter', shoeStyle: 'high-top', shoeAccentHex: 0xef4444,
    shoulderWidth: 1.12, armMuscle: 1.16,
  },
  'karl anthony towns': {
    skinTone: 'golden-tan', hairStyle: 'short-fade', facialHair: 'full-beard',
    armSleeve: 'none', legTights: 'full', shoeStyle: 'high-top', shoeAccentHex: 0xf97316,
    shoulderWidth: 1.12, torsoDepth: 1.1,
  },
  'paolo banchero': {
    skinTone: 'golden-tan', hairStyle: 'short-fade', facialHair: 'stubble',
    armSleeve: 'right', legTights: 'three-quarter', hasHeadband: true,
    shoeStyle: 'high-top', shoeAccentHex: 0x3b82f6, shoulderWidth: 1.14, torsoDepth: 1.12,
  },
  'cade cunningham': {
    skinTone: 'warm-brown', hairStyle: 'afro', facialHair: 'full-beard',
    armSleeve: 'left', legTights: 'three-quarter', shoeStyle: 'low-top', shoeAccentHex: 0xef4444,
  },
  'jarrett allen': {
    skinTone: 'deep-brown', hairStyle: 'afro', facialHair: 'goatee',
    armSleeve: 'none', legTights: 'full', shoeStyle: 'high-top', shoeAccentHex: 0xef4444,
  },
  'de aron fox': {
    skinTone: 'deep-brown', hairStyle: 'short-fade', facialHair: 'stubble',
    armSleeve: 'none', legTights: 'three-quarter', shoeStyle: 'low-top', shoeAccentHex: 0x8b5cf6,
  },
  'deaaron fox': {
    skinTone: 'deep-brown', hairStyle: 'short-fade', facialHair: 'stubble',
    armSleeve: 'none', legTights: 'three-quarter', shoeStyle: 'low-top', shoeAccentHex: 0x8b5cf6,
  },
  'alperen sengun': {
    skinTone: 'light-tan', hairStyle: 'short-fade', hairHex: HAIR_DARK_BROWN, facialHair: 'stubble',
    armSleeve: 'none', legTights: 'none', shoeStyle: 'high-top', shoeAccentHex: 0xef4444,
  },
  'franz wagner': {
    skinTone: 'fair-light', hairStyle: 'side-part', hairHex: HAIR_LIGHT_BROWN, facialHair: 'none',
    armSleeve: 'none', legTights: 'none', shoeStyle: 'low-top', shoeAccentHex: 0x3b82f6,
  },
  'lauri markkanen': {
    skinTone: 'fair-light', hairStyle: 'curly-mop', hairHex: HAIR_BLONDE, facialHair: 'stubble',
    armSleeve: 'none', legTights: 'none', shoeStyle: 'high-top', shoeAccentHex: 0x8b5cf6,
  },
  'rudy gobert': {
    skinTone: 'golden-tan', hairStyle: 'buzz', facialHair: 'goatee',
    armSleeve: 'none', legTights: 'full', shoeStyle: 'high-top', shoeAccentHex: 0x3b82f6,
    shoulderWidth: 0.98, wingspanScale: 1.2,
  },
  'malik monk': {
    skinTone: 'deep-brown', hairStyle: 'dreadlocks', facialHair: 'goatee',
    armSleeve: 'left', legTights: 'three-quarter', hasHeadband: true,
    shoeStyle: 'low-top', shoeAccentHex: 0x8b5cf6,
  },
});

function stableHash(str: string): number {
  let h = 2166136261;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

const MODERN_HAIRS: HairStyleId[] = [
  'short-fade', 'buzz', 'dreadlocks', 'cornrows', 'curly-mop', 'afro', 'high-top', 'bald', 'side-part', 'manbun',
];
const RETRO_HAIRS: HairStyleId[] = [
  'short-fade', 'afro', 'buzz', 'high-top', 'bald', 'side-part', 'long-flow', 'receding-vet',
];
const SKIN_POOL: SkinToneId[] = [
  'warm-brown', 'deep-brown', 'rich-ebony', 'golden-tan', 'light-tan', 'fair-light', 'med-olive',
];
const BEARD_MODERN: FacialHairId[] = ['full-beard', 'goatee', 'stubble', 'none', 'stubble', 'full-beard'];
const BEARD_RETRO: FacialHairId[] = ['mustache', 'none', 'goatee', 'mustache', 'none', 'stubble'];

export function resolveEraShortsFit(seasonYear: number): EraShortsFit {
  if (seasonYear <= 1994) return 'retro-short';
  if (seasonYear <= 2012) return 'baggy-2000s';
  return 'modern-tailored';
}

/**
 * 为任意 NBA 球员解析唯一确定的 24 关节精细组合建模 DNA：
 * 球星命中精确外貌表，角色球员按姓名+位置+年代进行确定性排列组合（同一球员跨回合、跨换人外貌 100% 锁定不变！）
 */
export function resolvePlayerAppearanceDNA(
  englishName: string | undefined,
  playerId: string | undefined,
  posLabel: string,
  baseHeightScale: number,
  baseTorsoWidth: number,
  baseWingspanScale: number,
  seasonYear = 2027
): PlayerAppearanceDNA {
  const normName = normalizePlayerSignatureKey(englishName);
  const curated = normName ? CURATED_APPEARANCES[normName] : undefined;
  const seedKey = normName || playerId || `pos-${posLabel}`;
  const h = stableHash(seedKey);
  const isRetro = seasonYear <= 1995;
  const shortsFit = resolveEraShortsFit(seasonYear);

  const skinTone: SkinToneId = curated?.skinTone ?? SKIN_POOL[h % SKIN_POOL.length];
  const hairPool = isRetro ? RETRO_HAIRS : MODERN_HAIRS;
  const hairStyle: HairStyleId = curated?.hairStyle ?? hairPool[(h >>> 4) % hairPool.length];
  const hairHex =
    curated?.hairHex ??
    (skinTone === 'fair-light'
      ? (h >>> 8) % 3 === 0
        ? HAIR_BLONDE
        : (h >>> 8) % 3 === 1
          ? HAIR_LIGHT_BROWN
          : HAIR_DARK_BROWN
      : HAIR_BLACK);

  const beardPool = isRetro ? BEARD_RETRO : BEARD_MODERN;
  const facialHair: FacialHairId = curated?.facialHair ?? beardPool[(h >>> 11) % beardPool.length];

  const armSleeve: ArmSleeveMode =
    curated?.armSleeve ??
    (isRetro
      ? 'none'
      : (h >>> 15) % 5 === 0
        ? 'right'
        : (h >>> 15) % 5 === 1
          ? 'left'
          : 'none');

  const legTights: LegTightsMode =
    curated?.legTights ??
    (isRetro
      ? 'none'
      : (h >>> 18) % 4 === 0
        ? 'three-quarter'
        : (h >>> 18) % 4 === 1
          ? 'full'
          : 'none');

  const hasHeadband = curated?.hasHeadband ?? ((h >>> 21) % 7 === 0);
  const hasGoggles = curated?.hasGoggles ?? (isRetro && (h >>> 24) % 19 === 0);
  const hasWristbands = curated?.hasWristbands ?? ((h >>> 26) % 4 === 0);
  const shoeStyle: ShoeStyleId =
    curated?.shoeStyle ??
    (isRetro ? 'retro' : posLabel === 'C' || posLabel === 'PF' ? 'high-top' : 'low-top');
  const shoeAccentPalette = [0xf8fafc, 0x1e293b, 0xd4af37, 0xef4444, 0x3b82f6, 0x22c55e];
  const shoeAccentHex = curated?.shoeAccentHex ?? shoeAccentPalette[(h >>> 28) % shoeAccentPalette.length];

  const shoulderWidth = curated?.shoulderWidth ?? baseTorsoWidth;
  const torsoDepth = curated?.torsoDepth ?? (0.94 + (baseTorsoWidth - 0.94) * 0.9);
  const armMuscle = curated?.armMuscle ?? (posLabel === 'C' || posLabel === 'PF' ? 1.08 : 0.98 + ((h % 13) - 6) * 0.014);
  const legMuscle = curated?.legMuscle ?? (posLabel === 'C' || posLabel === 'PF' ? 1.1 : 1.0 + (((h >>> 3) % 11) - 5) * 0.015);
  const heightScale = curated?.heightScale ?? baseHeightScale;
  const wingspanScale = curated?.wingspanScale ?? baseWingspanScale;

  const key = [
    seedKey,
    skinTone,
    hairStyle,
    facialHair,
    armSleeve,
    legTights,
    hasHeadband ? 1 : 0,
    hasGoggles ? 1 : 0,
    shortsFit,
    heightScale.toFixed(2),
    shoulderWidth.toFixed(2),
    wingspanScale.toFixed(2),
  ].join('|');

  return {
    key,
    skinTone,
    skinHex: SKIN_TONE_PALETTE[skinTone],
    hairStyle,
    hairHex,
    facialHair,
    armSleeve,
    legTights,
    hasHeadband,
    hasGoggles,
    hasWristbands,
    shoeStyle,
    shoeAccentHex,
    shortsFit,
    heightScale,
    shoulderWidth,
    torsoDepth,
    armMuscle,
    legMuscle,
    wingspanScale,
  };
}

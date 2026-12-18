import type { BasketballAction } from './proceduralAnimEngine';
import {
  DRIBBLE_PACKAGES,
  DRIBBLE_STYLES,
  JUMP_SHOT_BASES,
  JUMP_SHOT_UPPERS,
  type DribblePackageId,
  type DribbleStyleId,
  type JumpShotBaseId,
  type JumpShotUpperId,
  type PlayerMotionPackage,
} from './motionPackages';
import {
  applyStarSignaturePoseModulation,
  listArchetypeSignaturePackIds,
  listStarSignaturePackIds,
  resolveStarShotTiming,
  resolveStarSignaturePack,
  type CelebrationStyleId,
  type FrustrationStyleId,
  type StarPoseModulationContext,
  type StarShotTiming,
  type StarSignatureArchetypeId,
  type StarSignaturePack,
  type StarSignatureRatingsHint,
} from './starSignaturePacks';

export {
  applyStarSignaturePoseModulation,
  listArchetypeSignaturePackIds,
  listStarSignaturePackIds,
  resolveStarShotTiming,
  resolveStarSignaturePack,
  type CelebrationStyleId,
  type FrustrationStyleId,
  type StarPoseModulationContext,
  type StarShotTiming,
  type StarSignatureArchetypeId,
  type StarSignaturePack,
  type StarSignatureRatingsHint,
};

/**
 * NBA 2K27 球星招牌动作包与真实体型臂展引擎（Superstar Signature DNA & Anthropometrics）
 *
 * 为现役核心巨星与传奇名宿提供差异化的：
 * 1. 真实身高 / 肩宽体型 / 臂展比例（同步驱动 3D 骨骼与 2-Bone IK 臂长，确保文班亚马/杜兰特等长臂怪精准抓板与遮天大帽）
 * 2. 招牌动作包（运球过人、上篮终结、扣篮动作、招牌投篮、极速出手节奏）
 * 3. 转播级高光标签（在巨星命中高难度球/隔扣/大帽时触发「🌟 招牌绝技」播报）
 */

export type SignatureDunkAction = Extract<BasketballAction, 'dunk-tomahawk' | 'dunk-twohand' | 'dunk-windmill'>;
export type SignatureLayupAction = Extract<BasketballAction, 'layup-scoop' | 'layup-eurostep' | 'layup-reverse'>;
export type SignatureDribbleAction = Extract<
  BasketballAction,
  'dribble-crossover' | 'dribble-between-legs' | 'dribble-hesi' | 'dribble-spin'
>;
export type SignatureShotAction = Extract<
  BasketballAction,
  'shoot-jumper' | 'shoot-stepback' | 'shoot-fadeaway' | 'shoot-floater' | 'shoot-hook'
>;

export interface PlayerSignatureProfile {
  readonly id: string;
  readonly isSuperstar: boolean;
  /** 身高倍率（相对 1.98m 基准模型；例如特雷杨 0.89，库里 0.92，詹姆斯 1.05，文班亚马 1.18） */
  readonly heightScale: number;
  /** 躯干/肩宽倍率（例如文班/切特 0.88，杜兰特 0.92，詹姆斯 1.08，约基奇/恩比德 1.14，锡安/奥尼尔 1.18） */
  readonly torsoWidth: number;
  /** 臂展倍率（同时缩放 3D 上下臂与 2-Bone IK 臂长；例如文班 1.24，KD/字母/浓眉/戈贝尔 1.13） */
  readonly wingspanScale: number;
  readonly preferredDunk: SignatureDunkAction;
  readonly preferredLayup: SignatureLayupAction;
  readonly preferredDribble: SignatureDribbleAction;
  readonly preferredShot: SignatureShotAction;
  /** 是否拥有极速出手机制（库里/利拉德/特雷杨/布克） */
  readonly fastRelease: boolean;
  readonly signatureTag?: string;
  readonly shotCallout?: string;
  readonly rimCallout?: string;
}

export function normalizePlayerSignatureKey(name: string | undefined): string {
  if (!name) return '';
  return name
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/['’.`]/g, '')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

const SUPERSTAR_PROFILES: Readonly<Record<string, PlayerSignatureProfile>> = Object.freeze({
  'victor wembanyama': {
    id: 'victor wembanyama',
    isSuperstar: true,
    heightScale: 1.18,
    torsoWidth: 0.88,
    wingspanScale: 1.24,
    preferredDunk: 'dunk-twohand',
    preferredLayup: 'layup-eurostep',
    preferredDribble: 'dribble-crossover',
    preferredShot: 'shoot-stepback',
    fastRelease: false,
    signatureTag: '文班外星长臂',
    shotCallout: '文班长臂无视封盖干拔',
    rimCallout: '文班遮天长臂隔扣',
  },
  'stephen curry': {
    id: 'stephen curry',
    isSuperstar: true,
    heightScale: 0.92,
    torsoWidth: 0.93,
    wingspanScale: 0.94,
    preferredDunk: 'dunk-twohand',
    preferredLayup: 'layup-scoop',
    preferredDribble: 'dribble-between-legs',
    preferredShot: 'shoot-stepback',
    fastRelease: true,
    signatureTag: '库里极速三分',
    shotCallout: '库里极速后撤三分',
    rimCallout: '库里高打板挑篮',
  },
  'luka doncic': {
    id: 'luka doncic',
    isSuperstar: true,
    heightScale: 1.03,
    torsoWidth: 1.08,
    wingspanScale: 1.03,
    preferredDunk: 'dunk-twohand',
    preferredLayup: 'layup-eurostep',
    preferredDribble: 'dribble-hesi',
    preferredShot: 'shoot-stepback',
    fastRelease: false,
    signatureTag: '东契奇慢三步后撤',
    shotCallout: '东契奇招牌后撤三分',
    rimCallout: '东契奇节奏抛投终结',
  },
  'kyrie irving': {
    id: 'kyrie irving',
    isSuperstar: true,
    heightScale: 0.93,
    torsoWidth: 0.94,
    wingspanScale: 0.96,
    preferredDunk: 'dunk-twohand',
    preferredLayup: 'layup-reverse',
    preferredDribble: 'dribble-crossover',
    preferredShot: 'shoot-fadeaway',
    fastRelease: true,
    signatureTag: '欧文蝴蝶穿花',
    shotCallout: '欧文拉杆后仰跳投',
    rimCallout: '欧文极限拉杆反篮',
  },
  'giannis antetokounmpo': {
    id: 'giannis antetokounmpo',
    isSuperstar: true,
    heightScale: 1.11,
    torsoWidth: 1.10,
    wingspanScale: 1.15,
    preferredDunk: 'dunk-tomahawk',
    preferredLayup: 'layup-eurostep',
    preferredDribble: 'dribble-spin',
    preferredShot: 'shoot-hook',
    fastRelease: false,
    signatureTag: '字母哥欧洲步劈扣',
    shotCallout: '字母哥转身小勾手',
    rimCallout: '字母哥三大步战斧暴扣',
  },
  'lebron james': {
    id: 'lebron james',
    isSuperstar: true,
    heightScale: 1.05,
    torsoWidth: 1.11,
    wingspanScale: 1.08,
    preferredDunk: 'dunk-tomahawk',
    preferredLayup: 'layup-scoop',
    preferredDribble: 'dribble-hesi',
    preferredShot: 'shoot-fadeaway',
    fastRelease: false,
    signatureTag: '詹姆斯战斧劈扣',
    shotCallout: '詹姆斯金鸡独立后仰',
    rimCallout: '詹姆斯招牌战斧劈扣',
  },
  'nikola jokic': {
    id: 'nikola jokic',
    isSuperstar: true,
    heightScale: 1.12,
    torsoWidth: 1.16,
    wingspanScale: 1.09,
    preferredDunk: 'dunk-twohand',
    preferredLayup: 'layup-scoop',
    preferredDribble: 'dribble-spin',
    preferredShot: 'shoot-hook',
    fastRelease: false,
    signatureTag: '约基奇梦幻勾手',
    shotCallout: '约基奇桑博式单脚后仰',
    rimCallout: '约基奇柔和勾手终结',
  },
  'kevin durant': {
    id: 'kevin durant',
    isSuperstar: true,
    heightScale: 1.10,
    torsoWidth: 0.91,
    wingspanScale: 1.15,
    preferredDunk: 'dunk-tomahawk',
    preferredLayup: 'layup-scoop',
    preferredDribble: 'dribble-crossover',
    preferredShot: 'shoot-fadeaway',
    fastRelease: false,
    signatureTag: '死神无解干拔',
    shotCallout: '杜兰特死神高位干拔',
    rimCallout: '杜兰特长臂单手劈扣',
  },
  'shai gilgeous alexander': {
    id: 'shai gilgeous alexander',
    isSuperstar: true,
    heightScale: 1.00,
    torsoWidth: 0.95,
    wingspanScale: 1.08,
    preferredDunk: 'dunk-tomahawk',
    preferredLayup: 'layup-eurostep',
    preferredDribble: 'dribble-hesi',
    preferredShot: 'shoot-fadeaway',
    fastRelease: false,
    signatureTag: 'SGA蛇形变速',
    shotCallout: '亚历山大节奏后仰中投',
    rimCallout: '亚历山大蛇形欧洲步',
  },
  'anthony edwards': {
    id: 'anthony edwards',
    isSuperstar: true,
    heightScale: 0.99,
    torsoWidth: 1.06,
    wingspanScale: 1.05,
    preferredDunk: 'dunk-windmill',
    preferredLayup: 'layup-reverse',
    preferredDribble: 'dribble-crossover',
    preferredShot: 'shoot-stepback',
    fastRelease: false,
    signatureTag: '华子大风车暴扣',
    shotCallout: '爱德华兹霸气后撤三分',
    rimCallout: '爱德华兹炸裂大风车暴扣',
  },
  'ja morant': {
    id: 'ja morant',
    isSuperstar: true,
    heightScale: 0.93,
    torsoWidth: 0.92,
    wingspanScale: 1.01,
    preferredDunk: 'dunk-windmill',
    preferredLayup: 'layup-reverse',
    preferredDribble: 'dribble-crossover',
    preferredShot: 'shoot-floater',
    fastRelease: false,
    signatureTag: '莫兰特腰王拉杆',
    shotCallout: '莫兰特高弧度抛投',
    rimCallout: '莫兰特空中360折叠拉杆',
  },
  'joel embiid': {
    id: 'joel embiid',
    isSuperstar: true,
    heightScale: 1.13,
    torsoWidth: 1.16,
    wingspanScale: 1.13,
    preferredDunk: 'dunk-twohand',
    preferredLayup: 'layup-eurostep',
    preferredDribble: 'dribble-spin',
    preferredShot: 'shoot-fadeaway',
    fastRelease: false,
    signatureTag: '大帝梦幻后仰',
    shotCallout: '恩比德中锋教科书后仰',
    rimCallout: '恩比德强硬双手炸筐',
  },
  'anthony davis': {
    id: 'anthony davis',
    isSuperstar: true,
    heightScale: 1.10,
    torsoWidth: 1.06,
    wingspanScale: 1.15,
    preferredDunk: 'dunk-twohand',
    preferredLayup: 'layup-scoop',
    preferredDribble: 'dribble-spin',
    preferredShot: 'shoot-fadeaway',
    fastRelease: false,
    signatureTag: '浓眉遮天护筐',
    shotCallout: '戴维斯高位翻身跳投',
    rimCallout: '戴维斯空接双手灌篮',
  },
  'jayson tatum': {
    id: 'jayson tatum',
    isSuperstar: true,
    heightScale: 1.04,
    torsoWidth: 1.03,
    wingspanScale: 1.07,
    preferredDunk: 'dunk-tomahawk',
    preferredLayup: 'layup-eurostep',
    preferredDribble: 'dribble-between-legs',
    preferredShot: 'shoot-stepback',
    fastRelease: false,
    signatureTag: '塔图姆侧撤三分',
    shotCallout: '塔图姆招牌侧撤步三分',
    rimCallout: '塔图姆单臂展腹暴扣',
  },
  'jaylen brown': {
    id: 'jaylen brown',
    isSuperstar: true,
    heightScale: 1.01,
    torsoWidth: 1.06,
    wingspanScale: 1.07,
    preferredDunk: 'dunk-tomahawk',
    preferredLayup: 'layup-reverse',
    preferredDribble: 'dribble-spin',
    preferredShot: 'shoot-fadeaway',
    fastRelease: false,
    signatureTag: '杰伦布朗铁血劈扣',
    shotCallout: '布朗急停干拔中距离',
    rimCallout: '布朗暴力隔人劈扣',
  },
  'jalen brunson': {
    id: 'jalen brunson',
    isSuperstar: true,
    heightScale: 0.91,
    torsoWidth: 1.02,
    wingspanScale: 0.94,
    preferredDunk: 'dunk-twohand',
    preferredLayup: 'layup-scoop',
    preferredDribble: 'dribble-spin',
    preferredShot: 'shoot-floater',
    fastRelease: false,
    signatureTag: '布伦森陀螺转身',
    shotCallout: '布伦森低位陀螺转身跳投',
    rimCallout: '布伦森灵动小抛投',
  },
  'devin booker': {
    id: 'devin booker',
    isSuperstar: true,
    heightScale: 1.00,
    torsoWidth: 0.99,
    wingspanScale: 1.02,
    preferredDunk: 'dunk-tomahawk',
    preferredLayup: 'layup-scoop',
    preferredDribble: 'dribble-hesi',
    preferredShot: 'shoot-fadeaway',
    fastRelease: true,
    signatureTag: '布克教科书干拔',
    shotCallout: '布克科比式翻身后仰',
    rimCallout: '布克丝滑挑篮打进',
  },
  'james harden': {
    id: 'james harden',
    isSuperstar: true,
    heightScale: 1.00,
    torsoWidth: 1.08,
    wingspanScale: 1.05,
    preferredDunk: 'dunk-twohand',
    preferredLayup: 'layup-eurostep',
    preferredDribble: 'dribble-between-legs',
    preferredShot: 'shoot-stepback',
    fastRelease: false,
    signatureTag: '哈登招牌后撤步',
    shotCallout: '哈登双后撤步三分',
    rimCallout: '哈登经典欧洲步上篮',
  },
  'kawhi leonard': {
    id: 'kawhi leonard',
    isSuperstar: true,
    heightScale: 1.03,
    torsoWidth: 1.09,
    wingspanScale: 1.14,
    preferredDunk: 'dunk-tomahawk',
    preferredLayup: 'layup-scoop',
    preferredDribble: 'dribble-hesi',
    preferredShot: 'shoot-fadeaway',
    fastRelease: false,
    signatureTag: '小卡机器人中投',
    shotCallout: '伦纳德死亡缠绕翻身中投',
    rimCallout: '伦纳德大手单臂暴扣',
  },
  'zion williamson': {
    id: 'zion williamson',
    isSuperstar: true,
    heightScale: 1.01,
    torsoWidth: 1.20,
    wingspanScale: 1.05,
    preferredDunk: 'dunk-windmill',
    preferredLayup: 'layup-reverse',
    preferredDribble: 'dribble-spin',
    preferredShot: 'shoot-floater',
    fastRelease: false,
    signatureTag: '锡安重型坦克',
    shotCallout: '锡安禁区柔和舔篮',
    rimCallout: '锡安重型大风车砸筐',
  },
  'rudy gobert': {
    id: 'rudy gobert',
    isSuperstar: true,
    heightScale: 1.14,
    torsoWidth: 0.99,
    wingspanScale: 1.19,
    preferredDunk: 'dunk-twohand',
    preferredLayup: 'layup-scoop',
    preferredDribble: 'dribble-hesi',
    preferredShot: 'shoot-hook',
    fastRelease: false,
    signatureTag: '法国铁塔禁飞区',
    shotCallout: '戈贝尔篮下勾手放进',
    rimCallout: '戈贝尔双臂暴力挂筐',
  },
  'chet holmgren': {
    id: 'chet holmgren',
    isSuperstar: true,
    heightScale: 1.14,
    torsoWidth: 0.86,
    wingspanScale: 1.17,
    preferredDunk: 'dunk-twohand',
    preferredLayup: 'layup-eurostep',
    preferredDribble: 'dribble-crossover',
    preferredShot: 'shoot-jumper',
    fastRelease: false,
    signatureTag: '切特独角兽护筐',
    shotCallout: '霍姆格伦空间型高炮三分',
    rimCallout: '霍姆格伦长臂补扣',
  },
  'trae young': {
    id: 'trae young',
    isSuperstar: true,
    heightScale: 0.89,
    torsoWidth: 0.89,
    wingspanScale: 0.91,
    preferredDunk: 'dunk-twohand',
    preferredLayup: 'layup-scoop',
    preferredDribble: 'dribble-between-legs',
    preferredShot: 'shoot-floater',
    fastRelease: true,
    signatureTag: '吹杨超远抛投',
    shotCallout: '特雷杨超远Logo三分',
    rimCallout: '特雷杨招牌高抛打进',
  },
  'donovan mitchell': {
    id: 'donovan mitchell',
    isSuperstar: true,
    heightScale: 0.94,
    torsoWidth: 1.03,
    wingspanScale: 1.05,
    preferredDunk: 'dunk-windmill',
    preferredLayup: 'layup-reverse',
    preferredDribble: 'dribble-crossover',
    preferredShot: 'shoot-stepback',
    fastRelease: true,
    signatureTag: '米切尔蜘蛛拉杆',
    shotCallout: '米切尔急停干拔三分',
    rimCallout: '米切尔炸裂单臂暴扣',
  },
  'damian lillard': {
    id: 'damian lillard',
    isSuperstar: true,
    heightScale: 0.93,
    torsoWidth: 0.98,
    wingspanScale: 0.99,
    preferredDunk: 'dunk-tomahawk',
    preferredLayup: 'layup-scoop',
    preferredDribble: 'dribble-hesi',
    preferredShot: 'shoot-stepback',
    fastRelease: true,
    signatureTag: '利拉德看表时刻',
    shotCallout: '利拉德超远看表三分',
    rimCallout: '利拉德变速上篮打进',
  },
  'deaaron fox': {
    id: 'deaaron fox',
    isSuperstar: true,
    heightScale: 0.94,
    torsoWidth: 0.93,
    wingspanScale: 0.99,
    preferredDunk: 'dunk-tomahawk',
    preferredLayup: 'layup-eurostep',
    preferredDribble: 'dribble-crossover',
    preferredShot: 'shoot-floater',
    fastRelease: true,
    signatureTag: '福克斯闪电过人',
    shotCallout: '福克斯急停中距离',
    rimCallout: '福克斯闪电直杀篮下',
  },
  // 传奇名宿签名动作包
  'michael jordan': {
    id: 'michael jordan',
    isSuperstar: true,
    heightScale: 1.01,
    torsoWidth: 1.02,
    wingspanScale: 1.08,
    preferredDunk: 'dunk-windmill',
    preferredLayup: 'layup-reverse',
    preferredDribble: 'dribble-hesi',
    preferredShot: 'shoot-fadeaway',
    fastRelease: false,
    signatureTag: '飞人滞空后仰',
    shotCallout: '乔丹经典滞空翻身后仰',
    rimCallout: '乔丹空中换手拉杆',
  },
  'kobe bryant': {
    id: 'kobe bryant',
    isSuperstar: true,
    heightScale: 1.01,
    torsoWidth: 1.01,
    wingspanScale: 1.06,
    preferredDunk: 'dunk-windmill',
    preferredLayup: 'layup-reverse',
    preferredDribble: 'dribble-spin',
    preferredShot: 'shoot-fadeaway',
    fastRelease: false,
    signatureTag: '科比美如画后仰',
    shotCallout: '科比教科书高难度后仰',
    rimCallout: '科比反手大风车折叠扣篮',
  },
  'shaquille oneal': {
    id: 'shaquille oneal',
    isSuperstar: true,
    heightScale: 1.15,
    torsoWidth: 1.24,
    wingspanScale: 1.15,
    preferredDunk: 'dunk-twohand',
    preferredLayup: 'layup-scoop',
    preferredDribble: 'dribble-spin',
    preferredShot: 'shoot-hook',
    fastRelease: false,
    signatureTag: '鲨鱼霸王硬上弓',
    shotCallout: '奥尼尔小霸王转身勾手',
    rimCallout: '奥尼尔双手霸王炸筐',
  },
  'dirk nowitzki': {
    id: 'dirk nowitzki',
    isSuperstar: true,
    heightScale: 1.12,
    torsoWidth: 1.03,
    wingspanScale: 1.10,
    preferredDunk: 'dunk-twohand',
    preferredLayup: 'layup-scoop',
    preferredDribble: 'dribble-hesi',
    preferredShot: 'shoot-fadeaway',
    fastRelease: false,
    signatureTag: '诺天王金鸡独立',
    shotCallout: '诺维茨基招牌金鸡独立',
    rimCallout: '诺维茨基高位切入放篮',
  },
  'hakeem olajuwon': {
    id: 'hakeem olajuwon',
    isSuperstar: true,
    heightScale: 1.11,
    torsoWidth: 1.07,
    wingspanScale: 1.13,
    preferredDunk: 'dunk-twohand',
    preferredLayup: 'layup-reverse',
    preferredDribble: 'dribble-spin',
    preferredShot: 'shoot-fadeaway',
    fastRelease: false,
    signatureTag: '大梦梦幻舞步',
    shotCallout: '奥拉朱旺梦幻舞步翻身跳投',
    rimCallout: '奥拉朱旺梦幻脚步篮下终结',
  },
  'allen iverson': {
    id: 'allen iverson',
    isSuperstar: true,
    heightScale: 0.88,
    torsoWidth: 0.89,
    wingspanScale: 0.94,
    preferredDunk: 'dunk-tomahawk',
    preferredLayup: 'layup-reverse',
    preferredDribble: 'dribble-crossover',
    preferredShot: 'shoot-stepback',
    fastRelease: true,
    signatureTag: '答案招牌晃倒',
    shotCallout: '艾弗森急停变向跳投',
    rimCallout: '艾弗森变向过人反手挑篮',
  },
});

const POSITION_ARCHETYPES: Readonly<Record<string, PlayerSignatureProfile>> = Object.freeze({
  PG: {
    id: 'archetype-pg',
    isSuperstar: false,
    heightScale: 0.93,
    torsoWidth: 0.94,
    wingspanScale: 0.96,
    preferredDunk: 'dunk-tomahawk',
    preferredLayup: 'layup-scoop',
    preferredDribble: 'dribble-crossover',
    preferredShot: 'shoot-floater',
    fastRelease: true,
  },
  SG: {
    id: 'archetype-sg',
    isSuperstar: false,
    heightScale: 0.98,
    torsoWidth: 0.98,
    wingspanScale: 1.01,
    preferredDunk: 'dunk-windmill',
    preferredLayup: 'layup-reverse',
    preferredDribble: 'dribble-between-legs',
    preferredShot: 'shoot-stepback',
    fastRelease: false,
  },
  SF: {
    id: 'archetype-sf',
    isSuperstar: false,
    heightScale: 1.02,
    torsoWidth: 1.02,
    wingspanScale: 1.05,
    preferredDunk: 'dunk-tomahawk',
    preferredLayup: 'layup-eurostep',
    preferredDribble: 'dribble-hesi',
    preferredShot: 'shoot-fadeaway',
    fastRelease: false,
  },
  PF: {
    id: 'archetype-pf',
    isSuperstar: false,
    heightScale: 1.06,
    torsoWidth: 1.07,
    wingspanScale: 1.08,
    preferredDunk: 'dunk-tomahawk',
    preferredLayup: 'layup-eurostep',
    preferredDribble: 'dribble-spin',
    preferredShot: 'shoot-fadeaway',
    fastRelease: false,
  },
  C: {
    id: 'archetype-c',
    isSuperstar: false,
    heightScale: 1.11,
    torsoWidth: 1.11,
    wingspanScale: 1.12,
    preferredDunk: 'dunk-twohand',
    preferredLayup: 'layup-scoop',
    preferredDribble: 'dribble-spin',
    preferredShot: 'shoot-hook',
    fastRelease: false,
  },
});

const FALLBACK_CACHE = new Map<string, PlayerSignatureProfile>();

const DRIBBLE_POOL: readonly SignatureDribbleAction[] = [
  'dribble-crossover',
  'dribble-between-legs',
  'dribble-hesi',
  'dribble-spin',
];

const LAYUP_POOL: readonly SignatureLayupAction[] = [
  'layup-scoop',
  'layup-eurostep',
  'layup-reverse',
];

function hashString(input: string): number {
  let h = 2166136261;
  for (let i = 0; i < input.length; i++) {
    h ^= input.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return Math.abs(h);
}

/**
 * 按英文名精确匹配球星签名动作包；若为普通球员则按位置与稳定姓名哈希生成
 * 带自然身高/臂展微调的共享 Profile（缓存复用，渲染循环零分配）。
 */
export function resolveSignatureProfile(
  englishName: string | undefined,
  position: string,
  fallbackId?: string,
): PlayerSignatureProfile {
  const key = normalizePlayerSignatureKey(englishName);
  if (key) {
    const exact = SUPERSTAR_PROFILES[key];
    if (exact) return exact;
  }

  const posKey = position in POSITION_ARCHETYPES ? position : 'SF';
  const base = POSITION_ARCHETYPES[posKey];
  const cacheKey = `${posKey}:${key || fallbackId || 'default'}`;
  const cached = FALLBACK_CACHE.get(cacheKey);
  if (cached) return cached;

  const h = hashString(cacheKey);
  const heightJitter = ((h % 7) - 3) * 0.008; // ±2.4% 身高微差
  const widthJitter = (((h >> 3) % 7) - 3) * 0.010; // ±3.0% 体型微差
  const wingspanJitter = (((h >> 6) % 7) - 3) * 0.012; // ±3.6% 臂展微差

  const built: PlayerSignatureProfile = Object.freeze({
    id: cacheKey,
    isSuperstar: false,
    heightScale: Number((base.heightScale + heightJitter).toFixed(3)),
    torsoWidth: Number((base.torsoWidth + widthJitter).toFixed(3)),
    wingspanScale: Number((base.wingspanScale + wingspanJitter).toFixed(3)),
    preferredDunk: base.preferredDunk,
    preferredLayup: posKey === 'C' ? 'layup-scoop' : LAYUP_POOL[h % LAYUP_POOL.length],
    preferredDribble: posKey === 'C' ? 'dribble-spin' : DRIBBLE_POOL[(h >> 2) % DRIBBLE_POOL.length],
    preferredShot: base.preferredShot,
    fastRelease: base.fastRelease,
  });

  if (FALLBACK_CACHE.size > 1200) {
    FALLBACK_CACHE.clear();
  }
  FALLBACK_CACHE.set(cacheKey, built);
  return built;
}

export function listSuperstarSignatureIds(): string[] {
  return Object.keys(SUPERSTAR_PROFILES);
}

interface CuratedMotionSpec {
  dribbleStyle: DribbleStyleId;
  primaryPkg?: DribblePackageId;
  secondaryPkg?: DribblePackageId;
  shotBase: JumpShotBaseId;
  shotUpper: JumpShotUpperId;
  contactStrength: number;
  agility: number;
}

const CURATED_MOTION_PACKAGES: Readonly<Record<string, CuratedMotionSpec>> = Object.freeze({
  'stephen curry': { dribbleStyle: 'curry-quick', primaryPkg: 'behind-back-escape', secondaryPkg: 'between-legs-snap', shotBase: 'quick-one-motion', shotUpper: 'low-chest-flick', contactStrength: 0.78, agility: 1.2 },
  'kyrie irving': { dribbleStyle: 'kyrie-shifty', primaryPkg: 'killer-crossover', secondaryPkg: 'hesi-shamgod', shotBase: 'balanced-wing', shotUpper: 'fade-high-follow', contactStrength: 0.8, agility: 1.24 },
  'james harden': { dribbleStyle: 'harden-rhythm', primaryPkg: 'sizeup-rapid', secondaryPkg: 'stepback-escape', shotBase: 'wide-stepback', shotUpper: 'low-chest-flick', contactStrength: 1.06, agility: 1.04 },
  'luka doncic': { dribbleStyle: 'luka-decel', primaryPkg: 'stepback-escape', secondaryPkg: 'hesi-shamgod', shotBase: 'wide-stepback', shotUpper: 'sling-catapult', contactStrength: 1.12, agility: 0.98 },
  'lebron james': { dribbleStyle: 'lebron-power', primaryPkg: 'hesi-shamgod', secondaryPkg: 'power-spin', shotBase: 'high-apex-two-motion', shotUpper: 'fade-high-follow', contactStrength: 1.28, agility: 1.14 },
  'giannis antetokounmpo': { dribbleStyle: 'giannis-stride', primaryPkg: 'power-spin', secondaryPkg: 'in-and-out', shotBase: 'set-grounded', shotUpper: 'high-overhead-sniper', contactStrength: 1.32, agility: 1.18 },
  'kevin durant': { dribbleStyle: 'kd-high-cross', primaryPkg: 'killer-crossover', secondaryPkg: 'hesi-shamgod', shotBase: 'high-apex-two-motion', shotUpper: 'high-overhead-sniper', contactStrength: 0.92, agility: 1.08 },
  'nikola jokic': { dribbleStyle: 'jokic-deliberate', primaryPkg: 'power-spin', secondaryPkg: 'hesi-shamgod', shotBase: 'one-leg-flamingo', shotUpper: 'sling-catapult', contactStrength: 1.3, agility: 0.84 },
  'victor wembanyama': { dribbleStyle: 'kd-high-cross', primaryPkg: 'behind-back-escape', secondaryPkg: 'in-and-out', shotBase: 'balanced-wing', shotUpper: 'high-overhead-sniper', contactStrength: 0.94, agility: 1.08 },
  'michael jordan': { dribbleStyle: 'iverson-wide', primaryPkg: 'hesi-shamgod', secondaryPkg: 'killer-crossover', shotBase: 'high-apex-two-motion', shotUpper: 'fade-high-follow', contactStrength: 1.1, agility: 1.24 },
  'kobe bryant': { dribbleStyle: 'kyrie-shifty', primaryPkg: 'hesi-shamgod', secondaryPkg: 'power-spin', shotBase: 'high-apex-two-motion', shotUpper: 'fade-high-follow', contactStrength: 1.04, agility: 1.2 },
  'allen iverson': { dribbleStyle: 'iverson-wide', primaryPkg: 'killer-crossover', secondaryPkg: 'in-and-out', shotBase: 'high-apex-two-motion', shotUpper: 'classic-elbow-90', contactStrength: 0.76, agility: 1.25 },
  'larry bird': { dribbleStyle: 'jokic-deliberate', primaryPkg: 'hesi-shamgod', secondaryPkg: 'in-and-out', shotBase: 'set-grounded', shotUpper: 'sling-catapult', contactStrength: 1.06, agility: 0.94 },
  'magic johnson': { dribbleStyle: 'lebron-power', primaryPkg: 'in-and-out', secondaryPkg: 'power-spin', shotBase: 'set-grounded', shotUpper: 'push-wide', contactStrength: 1.14, agility: 1.06 },
  'dirk nowitzki': { dribbleStyle: 'jokic-deliberate', primaryPkg: 'hesi-shamgod', secondaryPkg: 'stepback-escape', shotBase: 'one-leg-flamingo', shotUpper: 'high-overhead-sniper', contactStrength: 1.08, agility: 0.88 },
  'shaquille oneal': { dribbleStyle: 'jokic-deliberate', primaryPkg: 'power-spin', secondaryPkg: 'hesi-shamgod', shotBase: 'set-grounded', shotUpper: 'push-wide', contactStrength: 1.35, agility: 0.86 },
  'shai gilgeous alexander': { dribbleStyle: 'luka-decel', primaryPkg: 'hesi-shamgod', secondaryPkg: 'stepback-escape', shotBase: 'balanced-wing', shotUpper: 'fade-high-follow', contactStrength: 0.96, agility: 1.18 },
  'anthony edwards': { dribbleStyle: 'lebron-power', primaryPkg: 'killer-crossover', secondaryPkg: 'behind-back-escape', shotBase: 'high-apex-two-motion', shotUpper: 'classic-elbow-90', contactStrength: 1.14, agility: 1.22 },
  'ja morant': { dribbleStyle: 'kyrie-shifty', primaryPkg: 'in-and-out', secondaryPkg: 'killer-crossover', shotBase: 'quick-one-motion', shotUpper: 'push-wide', contactStrength: 0.84, agility: 1.25 },
  'jayson tatum': { dribbleStyle: 'harden-rhythm', primaryPkg: 'between-legs-snap', secondaryPkg: 'stepback-escape', shotBase: 'wide-stepback', shotUpper: 'high-overhead-sniper', contactStrength: 1.08, agility: 1.08 },
  'jaylen brown': { dribbleStyle: 'lebron-power', primaryPkg: 'power-spin', secondaryPkg: 'behind-back-escape', shotBase: 'high-apex-two-motion', shotUpper: 'classic-elbow-90', contactStrength: 1.14, agility: 1.14 },
  'devin booker': { dribbleStyle: 'fundamental-pro', primaryPkg: 'hesi-shamgod', secondaryPkg: 'between-legs-snap', shotBase: 'high-apex-two-motion', shotUpper: 'fade-high-follow', contactStrength: 0.96, agility: 1.12 },
  'trae young': { dribbleStyle: 'curry-quick', primaryPkg: 'sizeup-rapid', secondaryPkg: 'between-legs-snap', shotBase: 'quick-one-motion', shotUpper: 'low-chest-flick', contactStrength: 0.72, agility: 1.2 },
  'damian lillard': { dribbleStyle: 'curry-quick', primaryPkg: 'stepback-escape', secondaryPkg: 'sizeup-rapid', shotBase: 'quick-one-motion', shotUpper: 'classic-elbow-90', contactStrength: 0.9, agility: 1.14 },
  'klay thompson': { dribbleStyle: 'fundamental-pro', primaryPkg: 'in-and-out', secondaryPkg: 'between-legs-snap', shotBase: 'balanced-wing', shotUpper: 'classic-elbow-90', contactStrength: 0.98, agility: 1.02 },
  'tyrese haliburton': { dribbleStyle: 'curry-quick', primaryPkg: 'behind-back-escape', secondaryPkg: 'in-and-out', shotBase: 'quick-one-motion', shotUpper: 'push-wide', contactStrength: 0.84, agility: 1.14 },
  'jalen brunson': { dribbleStyle: 'luka-decel', primaryPkg: 'power-spin', secondaryPkg: 'hesi-shamgod', shotBase: 'balanced-wing', shotUpper: 'low-chest-flick', contactStrength: 1.02, agility: 1.1 },
  'joel embiid': { dribbleStyle: 'jokic-deliberate', primaryPkg: 'hesi-shamgod', secondaryPkg: 'power-spin', shotBase: 'balanced-wing', shotUpper: 'high-overhead-sniper', contactStrength: 1.32, agility: 0.86 },
  'anthony davis': { dribbleStyle: 'kd-high-cross', primaryPkg: 'power-spin', secondaryPkg: 'hesi-shamgod', shotBase: 'balanced-wing', shotUpper: 'high-overhead-sniper', contactStrength: 1.18, agility: 1.02 },
  'kawhi leonard': { dribbleStyle: 'lebron-power', primaryPkg: 'hesi-shamgod', secondaryPkg: 'in-and-out', shotBase: 'high-apex-two-motion', shotUpper: 'classic-elbow-90', contactStrength: 1.2, agility: 1.04 },
  'donovan mitchell': { dribbleStyle: 'kyrie-shifty', primaryPkg: 'killer-crossover', secondaryPkg: 'stepback-escape', shotBase: 'high-apex-two-motion', shotUpper: 'classic-elbow-90', contactStrength: 1.04, agility: 1.2 },
  'zion williamson': { dribbleStyle: 'giannis-stride', primaryPkg: 'power-spin', secondaryPkg: 'in-and-out', shotBase: 'set-grounded', shotUpper: 'push-wide', contactStrength: 1.35, agility: 1.14 },
  'kristaps porzingis': { dribbleStyle: 'kd-high-cross', primaryPkg: 'hesi-shamgod', secondaryPkg: 'stepback-escape', shotBase: 'set-grounded', shotUpper: 'high-overhead-sniper', contactStrength: 1.04, agility: 0.92 },
  'payton pritchard': { dribbleStyle: 'curry-quick', primaryPkg: 'sizeup-rapid', secondaryPkg: 'stepback-escape', shotBase: 'quick-one-motion', shotUpper: 'low-chest-flick', contactStrength: 0.86, agility: 1.16 },
});

const MOTION_CACHE = new Map<string, PlayerMotionPackage>();
const ALL_DRIBBLE_STYLES: DribbleStyleId[] = [
  'curry-quick', 'kyrie-shifty', 'harden-rhythm', 'luka-decel', 'lebron-power',
  'giannis-stride', 'kd-high-cross', 'iverson-wide', 'jokic-deliberate', 'fundamental-pro',
];
const ALL_SHOT_BASES: JumpShotBaseId[] = [
  'quick-one-motion', 'high-apex-two-motion', 'wide-stepback', 'one-leg-flamingo', 'set-grounded', 'balanced-wing',
];
const ALL_SHOT_UPPERS: JumpShotUpperId[] = [
  'low-chest-flick', 'high-overhead-sniper', 'classic-elbow-90', 'sling-catapult', 'push-wide', 'fade-high-follow',
];

/**
 * 解析每名球员独一无二的 NBA 2K 运球风格 + 运球包 + 投篮包（Base × Upper）+ 身体对抗参数！
 */
export function resolvePlayerMotionPackage(
  englishName: string | undefined,
  position: string,
  fallbackId?: string
): PlayerMotionPackage {
  const key = normalizePlayerSignatureKey(englishName);
  const cacheKey = `${position}:${key || fallbackId || 'default'}`;
  const cached = MOTION_CACHE.get(cacheKey);
  if (cached) return cached;

  const starSignaturePack = resolveStarSignaturePack(englishName, position);
  const curated = key ? CURATED_MOTION_PACKAGES[key] : undefined;
  let built: PlayerMotionPackage;
  if (curated) {
    const style = DRIBBLE_STYLES[curated.dribbleStyle];
    built = Object.freeze({
      dribbleStyle: style,
      primaryDribblePkg: DRIBBLE_PACKAGES[curated.primaryPkg ?? style.signaturePackages[0]],
      secondaryDribblePkg: DRIBBLE_PACKAGES[curated.secondaryPkg ?? style.signaturePackages[1]],
      shotBase: JUMP_SHOT_BASES[curated.shotBase],
      shotUpper: JUMP_SHOT_UPPERS[curated.shotUpper],
      contactStrength: curated.contactStrength,
      agility: curated.agility,
      starSignaturePack,
    });
  } else {
    const h = hashString(cacheKey);
    const guardStyles: DribbleStyleId[] = ['curry-quick', 'kyrie-shifty', 'harden-rhythm', 'iverson-wide', 'fundamental-pro'];
    const wingStyles: DribbleStyleId[] = ['luka-decel', 'lebron-power', 'kd-high-cross', 'harden-rhythm', 'fundamental-pro'];
    const bigStyles: DribbleStyleId[] = ['jokic-deliberate', 'giannis-stride', 'kd-high-cross', 'fundamental-pro'];
    const stylePool =
      position === 'PG' || position === 'SG'
        ? guardStyles
        : position === 'C' || position === 'PF'
          ? bigStyles
          : wingStyles;
    const style = DRIBBLE_STYLES[stylePool[h % stylePool.length] ?? ALL_DRIBBLE_STYLES[0]];
    const shotBasePool: JumpShotBaseId[] =
      position === 'PG' || position === 'SG'
        ? ['quick-one-motion', 'wide-stepback', 'balanced-wing', 'high-apex-two-motion']
        : position === 'C'
          ? ['set-grounded', 'one-leg-flamingo', 'balanced-wing']
          : ALL_SHOT_BASES;
    const shotBase = JUMP_SHOT_BASES[shotBasePool[(h >>> 4) % shotBasePool.length]];
    const shotUpper = JUMP_SHOT_UPPERS[ALL_SHOT_UPPERS[(h >>> 8) % ALL_SHOT_UPPERS.length]];
    const contactStrength =
      position === 'C'
        ? 1.15 + ((h >>> 12) % 16) * 0.01
        : position === 'PF'
          ? 1.05 + ((h >>> 12) % 16) * 0.01
          : position === 'SF'
            ? 0.94 + ((h >>> 12) % 15) * 0.01
            : 0.78 + ((h >>> 12) % 15) * 0.01;
    const agility =
      position === 'PG' || position === 'SG'
        ? 1.08 + ((h >>> 16) % 14) * 0.01
        : position === 'C'
          ? 0.84 + ((h >>> 16) % 14) * 0.01
          : 0.96 + ((h >>> 16) % 14) * 0.01;
    built = Object.freeze({
      dribbleStyle: style,
      primaryDribblePkg: DRIBBLE_PACKAGES[style.signaturePackages[0]],
      secondaryDribblePkg: DRIBBLE_PACKAGES[style.signaturePackages[1]],
      shotBase,
      shotUpper,
      contactStrength: Number(contactStrength.toFixed(2)),
      agility: Number(agility.toFixed(2)),
      starSignaturePack,
    });
  }

  if (MOTION_CACHE.size > 1500) MOTION_CACHE.clear();
  MOTION_CACHE.set(cacheKey, built);
  return built;
}

/**
 * Convenience helper linking anthropometric `PlayerSignatureProfile`, `PlayerMotionPackage`,
 * and M4a 7-category `StarSignaturePack` without altering any existing API.
 */
export function resolveSignaturePackBundle(
  englishName: string | undefined,
  position: string,
  fallbackId?: string,
  ratings?: StarSignatureRatingsHint
): {
  readonly profile: PlayerSignatureProfile;
  readonly motionPackage: PlayerMotionPackage;
  readonly starPack: StarSignaturePack;
} {
  return {
    profile: resolveSignatureProfile(englishName, position, fallbackId),
    motionPackage: resolvePlayerMotionPackage(englishName, position, fallbackId),
    starPack: resolveStarSignaturePack(englishName, position, ratings),
  };
}

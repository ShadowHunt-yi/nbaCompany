import type { BadgeTier, Player, PlayerTrait } from '@/domain';
import {
  buildBadgesForProfile,
  createBadge,
  resolveCanonicalBadgeId,
  TRAIT_CATALOG,
} from './cbaConstants';

/**
 * NBA 2K26 / 2K27 官方 40 徽章紧凑编码表（参考 2KRatings 真实球员徽章配置与球风定位）
 * 覆盖联盟全部 30 支球队 175 名实名球星与核心轮换：
 * - L = 传奇 (Legend) · H = 名人堂 (HOF) · G = 金牌 (Gold) · S = 银牌 (Silver) · B = 铜牌 (Bronze)
 * - 95+ 超巨：19–25 枚（含 2–4 枚专属传奇赤焰徽章）
 * - 88–94 全明星：14–21 枚（库里/欧文/杜兰特/恩比德等划时代绝技保留专属传奇徽章）
 * - 80–87 实力首发与最佳第六人（如蒙克 15 枚、怀特 17 枚）：10–17 枚
 * - 76–79 角色拼图与专精工兵：6–10 枚
 */

type ShortTier = 'L' | 'H' | 'G' | 'S' | 'B';

const TIER_MAP: Record<ShortTier, BadgeTier> = {
  L: 'legend',
  H: 'hof',
  G: 'gold',
  S: 'silver',
  B: 'bronze',
};

const TIER_RANK: Record<BadgeTier, number> = {
  bronze: 1,
  silver: 2,
  gold: 3,
  hof: 4,
  legend: 5,
};

type BadgePair = readonly [string, ShortTier];

export const PLAYER_BADGES_2K27: Record<string, ReadonlyArray<BadgePair>> = {
  // ==================== LAL 洛杉矶湖人 ====================
  'luka-doncic': [
    ['floor_general', 'L'], ['versatile_visionary', 'L'], ['shifty_shooter', 'L'], ['strong_handle', 'L'],
    ['deadeye', 'H'], ['limitless_range', 'H'], ['ankle_assassin', 'H'], ['bail_out', 'H'],
    ['handles_for_days', 'H'], ['post_fade_phenom', 'H'], ['float_game', 'H'],
    ['layup_mixmaster', 'G'], ['slasher', 'G'], ['unpluckable', 'G'], ['break_starter', 'G'],
    ['post_up_poet', 'G'], ['post_powerhouse', 'G'], ['set_shot', 'G'],
    ['rebound_chaser', 'S'], ['glass_cleaner', 'S'], ['interceptor', 'S'], ['immovable_enforcer', 'S'],
    ['lightning_launch', 'B'], ['paint_prodigy', 'B'],
  ],
  'austin-reaves': [
    ['layup_mixmaster', 'G'], ['float_game', 'G'], ['deadeye', 'G'], ['set_shot', 'G'],
    ['shifty_shooter', 'G'], ['floor_general', 'G'], ['handles_for_days', 'G'], ['unpluckable', 'G'],
    ['slasher', 'S'], ['ankle_assassin', 'S'], ['lightning_launch', 'S'], ['bail_out', 'S'],
    ['versatile_visionary', 'S'], ['slippery_off_ball', 'S'],
    ['limitless_range', 'B'], ['three_and_d', 'B'], ['pick_dodger', 'B'],
  ],
  'walker-kessler': [
    ['rim_protector', 'H'], ['pogo_stick', 'H'], ['glass_cleaner', 'G'], ['rebound_chaser', 'G'],
    ['high_flying_denier', 'G'], ['post_lockdown', 'G'], ['brick_wall', 'G'], ['rise_up', 'G'],
    ['aerial_wizard', 'S'], ['paint_prodigy', 'S'], ['immovable_enforcer', 'S'], ['break_starter', 'S'],
    ['hook_specialist', 'B'], ['posterizer', 'B'],
  ],
  'collin-sexton': [
    ['lightning_launch', 'G'], ['slasher', 'G'], ['layup_mixmaster', 'G'], ['handles_for_days', 'G'],
    ['set_shot', 'S'], ['deadeye', 'S'], ['shifty_shooter', 'S'], ['mini_marksman', 'S'],
    ['ankle_assassin', 'S'], ['float_game', 'S'], ['lockdown', 'B'], ['pick_dodger', 'B'],
    ['off_ball_pest', 'B'], ['unpluckable', 'B'],
  ],
  'matisse-thybulle': [
    ['interceptor', 'H'], ['glove', 'G'], ['lockdown', 'G'], ['pick_dodger', 'G'],
    ['three_and_d', 'G'], ['high_flying_denier', 'G'], ['off_ball_pest', 'G'],
    ['set_shot', 'B'], ['pogo_stick', 'B'],
  ],
  'jake-laravia': [
    ['set_shot', 'G'], ['slippery_off_ball', 'S'], ['three_and_d', 'S'], ['deadeye', 'S'],
    ['off_ball_pest', 'S'], ['glass_cleaner', 'B'], ['float_game', 'B'], ['immovable_enforcer', 'B'],
  ],

  // ==================== PHI 费城 76 人 ====================
  'joel-embiid': [
    ['post_powerhouse', 'L'], ['post_fade_phenom', 'L'], ['paint_prodigy', 'L'],
    ['post_up_poet', 'H'], ['hook_specialist', 'H'], ['rim_protector', 'H'], ['deadeye', 'H'],
    ['glass_cleaner', 'H'], ['brick_wall', 'H'], ['post_lockdown', 'H'],
    ['rebound_chaser', 'G'], ['rise_up', 'G'], ['slasher', 'G'], ['set_shot', 'G'],
    ['immovable_enforcer', 'G'], ['pogo_stick', 'G'], ['shifty_shooter', 'S'],
    ['floor_general', 'S'], ['break_starter', 'S'], ['high_flying_denier', 'S'], ['bail_out', 'B'],
  ],
  'jaylen-brown': [
    ['posterizer', 'H'], ['slasher', 'H'], ['strong_handle', 'H'], ['shifty_shooter', 'G'],
    ['deadeye', 'G'], ['post_fade_phenom', 'G'], ['lightning_launch', 'G'], ['lockdown', 'G'],
    ['immovable_enforcer', 'G'], ['three_and_d', 'G'], ['layup_mixmaster', 'G'],
    ['set_shot', 'S'], ['ankle_assassin', 'S'], ['handles_for_days', 'S'], ['aerial_wizard', 'S'],
    ['pick_dodger', 'S'], ['interceptor', 'S'], ['off_ball_pest', 'S'], ['unpluckable', 'B'],
  ],
  'tyrese-maxey': [
    ['lightning_launch', 'L'], ['handles_for_days', 'H'], ['float_game', 'H'], ['limitless_range', 'H'],
    ['layup_mixmaster', 'G'], ['deadeye', 'G'], ['shifty_shooter', 'G'], ['set_shot', 'G'],
    ['mini_marksman', 'G'], ['ankle_assassin', 'G'], ['unpluckable', 'G'], ['slippery_off_ball', 'G'],
    ['floor_general', 'S'], ['slasher', 'S'], ['bail_out', 'S'], ['interceptor', 'S'],
    ['three_and_d', 'B'], ['pick_dodger', 'B'],
  ],
  'lebron-james': [
    ['floor_general', 'H'], ['versatile_visionary', 'H'], ['slasher', 'H'], ['strong_handle', 'H'],
    ['posterizer', 'H'], ['break_starter', 'H'], ['high_flying_denier', 'G'], ['bail_out', 'G'],
    ['layup_mixmaster', 'G'], ['post_fade_phenom', 'G'], ['post_powerhouse', 'G'],
    ['immovable_enforcer', 'G'], ['set_shot', 'G'], ['deadeye', 'G'], ['unpluckable', 'G'],
    ['aerial_wizard', 'S'], ['limitless_range', 'S'], ['shifty_shooter', 'S'],
    ['rebound_chaser', 'S'], ['post_lockdown', 'S'], ['interceptor', 'S'],
  ],
  'jared-mccain': [
    ['set_shot', 'G'], ['deadeye', 'G'], ['limitless_range', 'G'], ['slippery_off_ball', 'G'],
    ['shifty_shooter', 'S'], ['mini_marksman', 'S'], ['float_game', 'S'], ['handles_for_days', 'S'],
    ['lightning_launch', 'S'], ['unpluckable', 'S'], ['floor_general', 'B'], ['pick_dodger', 'B'],
  ],
  'kelly-oubre': [
    ['posterizer', 'G'], ['aerial_wizard', 'G'], ['slasher', 'S'], ['set_shot', 'S'],
    ['high_flying_denier', 'S'], ['interceptor', 'S'], ['three_and_d', 'B'], ['off_ball_pest', 'B'],
  ],

  // ==================== BOS 波士顿凯尔特人 ====================
  'jayson-tatum': [
    ['deadeye', 'L'], ['shifty_shooter', 'L'], ['set_shot', 'H'], ['slasher', 'H'],
    ['strong_handle', 'H'], ['post_fade_phenom', 'H'], ['limitless_range', 'G'], ['posterizer', 'G'],
    ['layup_mixmaster', 'G'], ['ankle_assassin', 'G'], ['handles_for_days', 'G'], ['unpluckable', 'G'],
    ['floor_general', 'G'], ['three_and_d', 'G'], ['lockdown', 'G'], ['immovable_enforcer', 'G'],
    ['rebound_chaser', 'G'], ['glass_cleaner', 'S'], ['post_lockdown', 'S'], ['interceptor', 'S'],
    ['pick_dodger', 'S'], ['high_flying_denier', 'B'],
  ],
  'paul-george': [
    ['deadeye', 'G'], ['set_shot', 'G'], ['shifty_shooter', 'G'], ['three_and_d', 'G'],
    ['interceptor', 'G'], ['lockdown', 'G'], ['glove', 'G'], ['ankle_assassin', 'S'],
    ['handles_for_days', 'S'], ['limitless_range', 'S'], ['post_fade_phenom', 'S'],
    ['pick_dodger', 'S'], ['off_ball_pest', 'S'], ['layup_mixmaster', 'S'], ['unpluckable', 'B'],
  ],
  'derrick-white': [
    ['three_and_d', 'H'], ['pick_dodger', 'H'], ['high_flying_denier', 'H'], ['lockdown', 'G'],
    ['off_ball_pest', 'G'], ['interceptor', 'G'], ['set_shot', 'G'], ['deadeye', 'G'],
    ['rim_protector', 'G'], ['floor_general', 'S'], ['unpluckable', 'S'], ['float_game', 'S'],
    ['limitless_range', 'S'], ['glove', 'S'], ['slippery_off_ball', 'S'], ['immovable_enforcer', 'B'],
    ['pogo_stick', 'B'],
  ],
  'mitchell-robinson': [
    ['rebound_chaser', 'H'], ['glass_cleaner', 'H'], ['rim_protector', 'G'], ['pogo_stick', 'G'],
    ['aerial_wizard', 'G'], ['rise_up', 'G'], ['brick_wall', 'G'], ['post_lockdown', 'S'],
    ['high_flying_denier', 'S'], ['paint_prodigy', 'S'], ['immovable_enforcer', 'B'],
  ],
  'payton-pritchard': [
    ['limitless_range', 'G'], ['set_shot', 'G'], ['mini_marksman', 'G'], ['deadeye', 'G'],
    ['handles_for_days', 'G'], ['shifty_shooter', 'S'], ['unpluckable', 'S'], ['lightning_launch', 'S'],
    ['off_ball_pest', 'S'], ['pick_dodger', 'S'], ['float_game', 'S'], ['floor_general', 'S'],
    ['slippery_off_ball', 'B'],
  ],
  'neemias-queta': [
    ['glass_cleaner', 'G'], ['rebound_chaser', 'S'], ['rim_protector', 'S'], ['rise_up', 'S'],
    ['brick_wall', 'S'], ['pogo_stick', 'B'], ['aerial_wizard', 'B'],
  ],

  // ==================== MIA 迈阿密热火 ====================
  'giannis': [
    ['posterizer', 'L'], ['slasher', 'L'], ['rise_up', 'L'], ['paint_prodigy', 'L'],
    ['aerial_wizard', 'H'], ['layup_mixmaster', 'H'], ['strong_handle', 'H'], ['rim_protector', 'H'],
    ['high_flying_denier', 'H'], ['pogo_stick', 'H'], ['immovable_enforcer', 'H'],
    ['post_powerhouse', 'G'], ['lightning_launch', 'G'], ['break_starter', 'G'],
    ['glass_cleaner', 'G'], ['rebound_chaser', 'G'], ['post_lockdown', 'G'],
    ['floor_general', 'G'], ['brick_wall', 'G'], ['float_game', 'S'], ['bail_out', 'S'],
    ['unpluckable', 'S'], ['lockdown', 'S'], ['interceptor', 'S'], ['post_fade_phenom', 'B'],
  ],
  'bam-adebayo': [
    ['immovable_enforcer', 'H'], ['post_lockdown', 'H'], ['lockdown', 'H'], ['brick_wall', 'H'],
    ['rim_protector', 'G'], ['three_and_d', 'G'], ['glass_cleaner', 'G'], ['rebound_chaser', 'G'],
    ['pogo_stick', 'G'], ['pick_dodger', 'G'], ['paint_prodigy', 'G'], ['aerial_wizard', 'S'],
    ['rise_up', 'S'], ['floor_general', 'S'], ['break_starter', 'S'], ['post_fade_phenom', 'S'],
    ['high_flying_denier', 'S'], ['interceptor', 'S'], ['set_shot', 'B'],
  ],
  'andrew-wiggins': [
    ['posterizer', 'G'], ['three_and_d', 'G'], ['lockdown', 'G'], ['set_shot', 'S'],
    ['slasher', 'S'], ['pick_dodger', 'S'], ['off_ball_pest', 'S'], ['high_flying_denier', 'S'],
    ['aerial_wizard', 'S'], ['immovable_enforcer', 'B'], ['deadeye', 'B'],
  ],
  'bobby-portis': [
    ['rebound_chaser', 'G'], ['glass_cleaner', 'G'], ['set_shot', 'G'], ['post_fade_phenom', 'S'],
    ['post_powerhouse', 'S'], ['paint_prodigy', 'S'], ['deadeye', 'S'], ['brick_wall', 'S'],
    ['hook_specialist', 'B'], ['immovable_enforcer', 'B'],
  ],
  'nikola-jovic': [
    ['set_shot', 'G'], ['break_starter', 'S'], ['floor_general', 'S'], ['deadeye', 'S'],
    ['slippery_off_ball', 'S'], ['float_game', 'B'], ['rebound_chaser', 'B'], ['three_and_d', 'B'],
  ],
  'davion-mitchell': [
    ['lockdown', 'H'], ['pick_dodger', 'G'], ['off_ball_pest', 'G'], ['immovable_enforcer', 'G'],
    ['glove', 'S'], ['three_and_d', 'S'], ['lightning_launch', 'S'], ['floor_general', 'B'],
  ],

  // ==================== MIL 密尔沃基雄鹿 ====================
  'tyler-herro': [
    ['deadeye', 'H'], ['shifty_shooter', 'H'], ['set_shot', 'G'], ['limitless_range', 'G'],
    ['float_game', 'G'], ['slippery_off_ball', 'G'], ['handles_for_days', 'G'],
    ['ankle_assassin', 'G'], ['layup_mixmaster', 'S'], ['floor_general', 'S'],
    ['unpluckable', 'S'], ['lightning_launch', 'S'], ['versatile_visionary', 'S'],
    ['bail_out', 'B'], ['mini_marksman', 'B'],
  ],
  'myles-turner': [
    ['rim_protector', 'H'], ['high_flying_denier', 'G'], ['pogo_stick', 'G'], ['set_shot', 'G'],
    ['brick_wall', 'G'], ['post_lockdown', 'G'], ['deadeye', 'S'], ['rise_up', 'S'],
    ['glass_cleaner', 'S'], ['rebound_chaser', 'S'], ['aerial_wizard', 'S'],
    ['paint_prodigy', 'S'], ['limitless_range', 'B'],
  ],
  'jaime-jaquez': [
    ['post_up_poet', 'G'], ['slasher', 'G'], ['layup_mixmaster', 'G'], ['float_game', 'S'],
    ['strong_handle', 'S'], ['immovable_enforcer', 'S'], ['post_fade_phenom', 'S'],
    ['off_ball_pest', 'S'], ['lockdown', 'B'], ['glass_cleaner', 'B'],
  ],
  'brayden-burries': [
    ['slasher', 'G'], ['strong_handle', 'G'], ['lightning_launch', 'S'], ['layup_mixmaster', 'S'],
    ['deadeye', 'S'], ['shifty_shooter', 'S'], ['immovable_enforcer', 'S'], ['lockdown', 'B'],
    ['set_shot', 'B'],
  ],
  'kyle-kuzma': [
    ['slasher', 'G'], ['float_game', 'S'], ['layup_mixmaster', 'S'], ['set_shot', 'S'],
    ['shifty_shooter', 'S'], ['rebound_chaser', 'S'], ['break_starter', 'B'], ['posterizer', 'B'],
  ],
  'kelel-ware': [
    ['aerial_wizard', 'G'], ['rim_protector', 'G'], ['pogo_stick', 'G'], ['rise_up', 'G'],
    ['rebound_chaser', 'G'], ['glass_cleaner', 'S'], ['set_shot', 'S'], ['posterizer', 'S'],
    ['high_flying_denier', 'S'], ['brick_wall', 'B'],
  ],

  // ==================== OKC 俄克拉荷马城雷霆 ====================
  'sga': [
    ['shifty_shooter', 'L'], ['layup_mixmaster', 'L'], ['slasher', 'L'], ['handles_for_days', 'L'],
    ['ankle_assassin', 'H'], ['lightning_launch', 'H'], ['deadeye', 'H'], ['float_game', 'H'],
    ['strong_handle', 'H'], ['unpluckable', 'H'], ['lockdown', 'G'], ['glove', 'G'],
    ['interceptor', 'G'], ['three_and_d', 'G'], ['post_fade_phenom', 'G'], ['floor_general', 'G'],
    ['bail_out', 'G'], ['pick_dodger', 'G'], ['set_shot', 'S'], ['versatile_visionary', 'S'],
    ['immovable_enforcer', 'S'], ['off_ball_pest', 'S'], ['posterizer', 'S'],
    ['limitless_range', 'B'], ['high_flying_denier', 'B'],
  ],
  'jalen-williams': [
    ['slasher', 'H'], ['layup_mixmaster', 'G'], ['posterizer', 'G'], ['deadeye', 'G'],
    ['shifty_shooter', 'G'], ['set_shot', 'G'], ['strong_handle', 'G'], ['lockdown', 'G'],
    ['three_and_d', 'G'], ['interceptor', 'G'], ['immovable_enforcer', 'G'], ['pick_dodger', 'G'],
    ['float_game', 'S'], ['lightning_launch', 'S'], ['handles_for_days', 'S'], ['floor_general', 'S'],
    ['glove', 'S'], ['high_flying_denier', 'S'], ['unpluckable', 'S'],
  ],
  'chet-holmgren': [
    ['rim_protector', 'H'], ['high_flying_denier', 'H'], ['pogo_stick', 'H'], ['aerial_wizard', 'G'],
    ['paint_prodigy', 'G'], ['rise_up', 'G'], ['set_shot', 'G'], ['deadeye', 'G'],
    ['post_lockdown', 'G'], ['rebound_chaser', 'G'], ['glass_cleaner', 'G'], ['three_and_d', 'S'],
    ['posterizer', 'S'], ['limitless_range', 'S'], ['shifty_shooter', 'S'], ['break_starter', 'S'],
    ['brick_wall', 'B'],
  ],
  'isaiah-hartenstein': [
    ['float_game', 'H'], ['glass_cleaner', 'G'], ['rebound_chaser', 'G'], ['brick_wall', 'G'],
    ['rim_protector', 'G'], ['post_lockdown', 'G'], ['floor_general', 'S'], ['break_starter', 'S'],
    ['paint_prodigy', 'S'], ['immovable_enforcer', 'S'], ['pogo_stick', 'S'], ['versatile_visionary', 'B'],
  ],
  'cason-wallace': [
    ['lockdown', 'H'], ['glove', 'G'], ['pick_dodger', 'G'], ['three_and_d', 'G'],
    ['off_ball_pest', 'G'], ['interceptor', 'G'], ['set_shot', 'S'], ['immovable_enforcer', 'S'],
    ['lightning_launch', 'S'], ['float_game', 'B'], ['unpluckable', 'B'],
  ],
  'alex-caruso': [
    ['lockdown', 'H'], ['glove', 'H'], ['interceptor', 'H'], ['pick_dodger', 'H'],
    ['off_ball_pest', 'H'], ['three_and_d', 'G'], ['immovable_enforcer', 'G'],
    ['high_flying_denier', 'S'], ['set_shot', 'S'], ['post_lockdown', 'S'], ['unpluckable', 'B'],
  ],

  // ==================== NYK 纽约尼克斯 ====================
  'jalen-brunson': [
    ['shifty_shooter', 'L'], ['mini_marksman', 'L'], ['deadeye', 'H'], ['handles_for_days', 'H'],
    ['ankle_assassin', 'H'], ['float_game', 'H'], ['unpluckable', 'H'], ['layup_mixmaster', 'H'],
    ['strong_handle', 'G'], ['post_up_poet', 'G'], ['post_fade_phenom', 'G'], ['set_shot', 'G'],
    ['limitless_range', 'G'], ['floor_general', 'G'], ['lightning_launch', 'G'], ['slasher', 'G'],
    ['bail_out', 'S'], ['versatile_visionary', 'S'], ['immovable_enforcer', 'S'], ['slippery_off_ball', 'B'],
  ],
  'karl-anthony-towns': [
    ['set_shot', 'H'], ['deadeye', 'H'], ['limitless_range', 'H'], ['paint_prodigy', 'G'],
    ['post_powerhouse', 'G'], ['post_fade_phenom', 'G'], ['hook_specialist', 'G'], ['slasher', 'G'],
    ['rebound_chaser', 'G'], ['glass_cleaner', 'G'], ['brick_wall', 'G'], ['shifty_shooter', 'S'],
    ['rise_up', 'S'], ['floor_general', 'S'], ['break_starter', 'S'], ['strong_handle', 'S'],
    ['rim_protector', 'B'], ['post_lockdown', 'B'],
  ],
  'og-anunoby': [
    ['lockdown', 'H'], ['immovable_enforcer', 'H'], ['three_and_d', 'H'], ['post_lockdown', 'G'],
    ['glove', 'G'], ['interceptor', 'G'], ['pick_dodger', 'G'], ['off_ball_pest', 'G'],
    ['set_shot', 'G'], ['high_flying_denier', 'S'], ['slasher', 'S'], ['posterizer', 'S'],
    ['deadeye', 'S'], ['rim_protector', 'B'],
  ],
  'mikal-bridges': [
    ['three_and_d', 'G'], ['pick_dodger', 'G'], ['off_ball_pest', 'G'], ['lockdown', 'G'],
    ['set_shot', 'G'], ['deadeye', 'G'], ['shifty_shooter', 'G'], ['interceptor', 'G'],
    ['slippery_off_ball', 'S'], ['post_fade_phenom', 'S'], ['layup_mixmaster', 'S'],
    ['glove', 'S'], ['unpluckable', 'B'],
  ],
  'josh-hart': [
    ['rebound_chaser', 'H'], ['glass_cleaner', 'G'], ['slasher', 'G'], ['break_starter', 'G'],
    ['immovable_enforcer', 'G'], ['off_ball_pest', 'G'], ['lockdown', 'S'], ['pick_dodger', 'S'],
    ['interceptor', 'S'], ['floor_general', 'S'], ['layup_mixmaster', 'S'], ['set_shot', 'B'],
  ],
  'miles-mcbride': [
    ['lockdown', 'G'], ['pick_dodger', 'G'], ['off_ball_pest', 'G'], ['set_shot', 'G'],
    ['three_and_d', 'S'], ['deadeye', 'S'], ['glove', 'S'], ['mini_marksman', 'B'],
  ],

  // ==================== SAS 圣安东尼奥马刺 ====================
  'victor-wembanyama': [
    ['rim_protector', 'L'], ['high_flying_denier', 'L'], ['pogo_stick', 'L'],
    ['aerial_wizard', 'H'], ['rise_up', 'H'], ['paint_prodigy', 'H'], ['rebound_chaser', 'H'],
    ['post_lockdown', 'H'], ['glass_cleaner', 'H'], ['posterizer', 'G'], ['hook_specialist', 'G'],
    ['limitless_range', 'G'], ['deadeye', 'G'], ['set_shot', 'G'], ['interceptor', 'G'],
    ['three_and_d', 'G'], ['immovable_enforcer', 'G'], ['shifty_shooter', 'S'],
    ['post_fade_phenom', 'S'], ['break_starter', 'S'], ['floor_general', 'S'],
    ['brick_wall', 'S'], ['slasher', 'S'], ['handles_for_days', 'B'], ['versatile_visionary', 'B'],
  ],
  'stephon-castle': [
    ['lockdown', 'H'], ['immovable_enforcer', 'G'], ['pick_dodger', 'G'], ['slasher', 'G'],
    ['strong_handle', 'G'], ['three_and_d', 'G'], ['off_ball_pest', 'G'], ['posterizer', 'S'],
    ['layup_mixmaster', 'S'], ['lightning_launch', 'S'], ['floor_general', 'S'], ['glove', 'S'],
    ['interceptor', 'S'], ['set_shot', 'B'],
  ],
  'devin-vassell': [
    ['deadeye', 'G'], ['shifty_shooter', 'G'], ['set_shot', 'G'], ['slippery_off_ball', 'S'],
    ['limitless_range', 'S'], ['post_fade_phenom', 'S'], ['three_and_d', 'S'], ['layup_mixmaster', 'S'],
    ['interceptor', 'S'], ['handles_for_days', 'B'], ['pick_dodger', 'B'],
  ],
  'julian-champagnie': [
    ['set_shot', 'G'], ['slippery_off_ball', 'S'], ['deadeye', 'S'], ['three_and_d', 'S'],
    ['limitless_range', 'B'], ['off_ball_pest', 'B'], ['rebound_chaser', 'B'],
  ],
  'jeremy-sochan': [
    ['lockdown', 'G'], ['immovable_enforcer', 'G'], ['off_ball_pest', 'G'], ['post_lockdown', 'S'],
    ['rebound_chaser', 'S'], ['glass_cleaner', 'S'], ['pick_dodger', 'S'], ['slasher', 'S'],
    ['aerial_wizard', 'B'], ['high_flying_denier', 'B'],
  ],
  'deaaron-fox': [
    ['lightning_launch', 'L'], ['handles_for_days', 'H'], ['layup_mixmaster', 'H'], ['float_game', 'H'],
    ['shifty_shooter', 'G'], ['deadeye', 'G'], ['ankle_assassin', 'G'], ['slasher', 'G'],
    ['floor_general', 'G'], ['unpluckable', 'G'], ['glove', 'G'], ['interceptor', 'G'],
    ['posterizer', 'S'], ['strong_handle', 'S'], ['set_shot', 'S'], ['pick_dodger', 'S'],
    ['bail_out', 'S'], ['limitless_range', 'B'],
  ],

  // ==================== DEN 丹佛掘金 ====================
  'nikola-jokic': [
    ['floor_general', 'L'], ['versatile_visionary', 'L'], ['post_powerhouse', 'L'], ['paint_prodigy', 'L'],
    ['bail_out', 'H'], ['break_starter', 'H'], ['float_game', 'H'], ['hook_specialist', 'H'],
    ['post_up_poet', 'H'], ['post_fade_phenom', 'H'], ['glass_cleaner', 'H'], ['rebound_chaser', 'H'],
    ['deadeye', 'G'], ['set_shot', 'G'], ['brick_wall', 'G'], ['strong_handle', 'G'],
    ['unpluckable', 'G'], ['slasher', 'G'], ['shifty_shooter', 'S'], ['post_lockdown', 'S'],
    ['interceptor', 'S'], ['immovable_enforcer', 'S'], ['limitless_range', 'B'], ['rise_up', 'B'],
  ],
  'jamal-murray': [
    ['deadeye', 'H'], ['shifty_shooter', 'H'], ['handles_for_days', 'G'], ['ankle_assassin', 'G'],
    ['set_shot', 'G'], ['limitless_range', 'G'], ['layup_mixmaster', 'G'], ['float_game', 'G'],
    ['floor_general', 'G'], ['unpluckable', 'G'], ['strong_handle', 'S'], ['bail_out', 'S'],
    ['versatile_visionary', 'S'], ['post_fade_phenom', 'S'], ['lightning_launch', 'S'],
    ['slippery_off_ball', 'B'],
  ],
  'cameron-johnson': [
    ['set_shot', 'H'], ['deadeye', 'G'], ['limitless_range', 'G'], ['slippery_off_ball', 'G'],
    ['three_and_d', 'S'], ['shifty_shooter', 'S'], ['off_ball_pest', 'S'], ['slasher', 'B'],
    ['floor_general', 'B'], ['rebound_chaser', 'B'],
  ],
  'aaron-gordon': [
    ['aerial_wizard', 'H'], ['posterizer', 'H'], ['rise_up', 'G'], ['slasher', 'G'],
    ['immovable_enforcer', 'G'], ['post_lockdown', 'G'], ['post_powerhouse', 'G'],
    ['lockdown', 'G'], ['rebound_chaser', 'S'], ['glass_cleaner', 'S'], ['high_flying_denier', 'S'],
    ['pogo_stick', 'S'], ['set_shot', 'B'], ['brick_wall', 'B'],
  ],
  'christian-braun': [
    ['posterizer', 'G'], ['slasher', 'G'], ['pick_dodger', 'G'], ['off_ball_pest', 'G'],
    ['lockdown', 'S'], ['three_and_d', 'S'], ['immovable_enforcer', 'S'], ['set_shot', 'S'],
    ['aerial_wizard', 'S'], ['high_flying_denier', 'B'],
  ],
  'peyton-watson': [
    ['high_flying_denier', 'H'], ['rim_protector', 'G'], ['pogo_stick', 'G'], ['three_and_d', 'S'],
    ['lockdown', 'S'], ['off_ball_pest', 'S'], ['aerial_wizard', 'S'], ['set_shot', 'B'],
  ],

  // ==================== GSW 金州勇士 ====================
  'stephen-curry': [
    ['limitless_range', 'L'], ['deadeye', 'L'], ['shifty_shooter', 'L'], ['slippery_off_ball', 'L'],
    ['set_shot', 'H'], ['mini_marksman', 'H'], ['handles_for_days', 'H'], ['ankle_assassin', 'H'],
    ['layup_mixmaster', 'H'], ['float_game', 'G'], ['floor_general', 'G'], ['versatile_visionary', 'G'],
    ['unpluckable', 'G'], ['lightning_launch', 'G'], ['bail_out', 'G'], ['strong_handle', 'S'],
    ['off_ball_pest', 'S'], ['interceptor', 'S'], ['break_starter', 'S'],
    ['three_and_d', 'B'], ['pick_dodger', 'B'],
  ],
  'kristaps-porzingis': [
    ['rim_protector', 'H'], ['limitless_range', 'G'], ['set_shot', 'G'], ['deadeye', 'G'],
    ['post_fade_phenom', 'G'], ['paint_prodigy', 'G'], ['post_lockdown', 'G'], ['pogo_stick', 'S'],
    ['high_flying_denier', 'S'], ['rise_up', 'S'], ['aerial_wizard', 'S'], ['glass_cleaner', 'S'],
    ['brick_wall', 'S'], ['rebound_chaser', 'B'],
  ],
  'jimmy-butler': [
    ['slasher', 'H'], ['immovable_enforcer', 'H'], ['glove', 'H'], ['interceptor', 'H'],
    ['lockdown', 'G'], ['post_up_poet', 'G'], ['post_fade_phenom', 'G'], ['strong_handle', 'G'],
    ['layup_mixmaster', 'G'], ['unpluckable', 'G'], ['floor_general', 'G'], ['bail_out', 'G'],
    ['post_lockdown', 'G'], ['three_and_d', 'S'], ['paint_prodigy', 'S'], ['deadeye', 'S'],
    ['rebound_chaser', 'S'],
  ],
  'draymond-green': [
    ['post_lockdown', 'H'], ['immovable_enforcer', 'H'], ['brick_wall', 'H'], ['rim_protector', 'H'],
    ['interceptor', 'G'], ['lockdown', 'G'], ['floor_general', 'G'], ['break_starter', 'G'],
    ['versatile_visionary', 'G'], ['glass_cleaner', 'G'], ['high_flying_denier', 'S'],
    ['three_and_d', 'S'], ['pogo_stick', 'S'], ['set_shot', 'B'],
  ],
  'brandin-podziemski': [
    ['rebound_chaser', 'G'], ['float_game', 'G'], ['floor_general', 'S'], ['set_shot', 'S'],
    ['off_ball_pest', 'S'], ['pick_dodger', 'S'], ['slippery_off_ball', 'S'], ['unpluckable', 'S'],
    ['glass_cleaner', 'S'], ['deadeye', 'B'], ['break_starter', 'B'],
  ],
  'yaxel-lendeborg': [
    ['rebound_chaser', 'G'], ['glass_cleaner', 'G'], ['rim_protector', 'S'], ['three_and_d', 'S'],
    ['aerial_wizard', 'S'], ['set_shot', 'B'], ['immovable_enforcer', 'B'], ['pogo_stick', 'B'],
  ],

  // ==================== HOU 休斯顿火箭 ====================
  'kevin-durant': [
    ['deadeye', 'L'], ['shifty_shooter', 'L'], ['post_fade_phenom', 'L'],
    ['set_shot', 'H'], ['limitless_range', 'H'], ['strong_handle', 'G'], ['handles_for_days', 'G'],
    ['unpluckable', 'G'], ['layup_mixmaster', 'G'], ['float_game', 'G'], ['three_and_d', 'G'],
    ['rim_protector', 'S'], ['high_flying_denier', 'S'], ['ankle_assassin', 'S'],
    ['floor_general', 'S'], ['post_up_poet', 'S'], ['rebound_chaser', 'S'], ['slasher', 'S'],
    ['lockdown', 'B'],
  ],
  'alperen-sengun': [
    ['post_up_poet', 'H'], ['post_powerhouse', 'H'], ['paint_prodigy', 'H'], ['hook_specialist', 'H'],
    ['floor_general', 'G'], ['versatile_visionary', 'G'], ['float_game', 'G'], ['bail_out', 'G'],
    ['glass_cleaner', 'G'], ['rebound_chaser', 'G'], ['brick_wall', 'G'], ['break_starter', 'G'],
    ['post_fade_phenom', 'G'], ['slasher', 'S'], ['strong_handle', 'S'], ['immovable_enforcer', 'S'],
    ['post_lockdown', 'S'], ['rise_up', 'S'],
  ],
  'amen-thompson': [
    ['lockdown', 'H'], ['high_flying_denier', 'H'], ['posterizer', 'H'], ['aerial_wizard', 'H'],
    ['lightning_launch', 'H'], ['slasher', 'G'], ['immovable_enforcer', 'G'], ['pick_dodger', 'G'],
    ['off_ball_pest', 'G'], ['interceptor', 'G'], ['glove', 'G'], ['rebound_chaser', 'G'],
    ['pogo_stick', 'G'], ['layup_mixmaster', 'S'], ['floor_general', 'S'], ['three_and_d', 'S'],
    ['rim_protector', 'S'],
  ],
  'jabari-smith-jr': [
    ['set_shot', 'G'], ['deadeye', 'G'], ['three_and_d', 'G'], ['rebound_chaser', 'S'],
    ['glass_cleaner', 'S'], ['rim_protector', 'S'], ['post_fade_phenom', 'S'], ['lockdown', 'S'],
    ['high_flying_denier', 'S'], ['limitless_range', 'B'], ['immovable_enforcer', 'B'],
  ],
  'fred-vanvleet': [
    ['unpluckable', 'H'], ['glove', 'G'], ['floor_general', 'G'], ['pick_dodger', 'G'],
    ['set_shot', 'G'], ['limitless_range', 'S'], ['deadeye', 'S'], ['mini_marksman', 'S'],
    ['off_ball_pest', 'S'], ['interceptor', 'S'], ['lockdown', 'S'], ['handles_for_days', 'S'],
  ],
  'reed-sheppard': [
    ['set_shot', 'G'], ['limitless_range', 'G'], ['deadeye', 'G'], ['interceptor', 'G'],
    ['glove', 'S'], ['mini_marksman', 'S'], ['slippery_off_ball', 'S'], ['floor_general', 'S'],
    ['high_flying_denier', 'B'], ['shifty_shooter', 'B'],
  ],

  // ==================== DAL 达拉斯独行侠 ====================
  'cooper-flagg': [
    ['lockdown', 'H'], ['high_flying_denier', 'H'], ['rim_protector', 'G'], ['posterizer', 'G'],
    ['slasher', 'G'], ['immovable_enforcer', 'G'], ['three_and_d', 'G'], ['interceptor', 'G'],
    ['aerial_wizard', 'G'], ['rebound_chaser', 'G'], ['pogo_stick', 'G'], ['set_shot', 'S'],
    ['deadeye', 'S'], ['shifty_shooter', 'S'], ['floor_general', 'S'], ['strong_handle', 'S'],
    ['post_lockdown', 'S'], ['pick_dodger', 'S'],
  ],
  'kyrie-irving': [
    ['ankle_assassin', 'L'], ['handles_for_days', 'L'], ['layup_mixmaster', 'L'], ['shifty_shooter', 'L'],
    ['unpluckable', 'H'], ['deadeye', 'H'], ['float_game', 'H'], ['mini_marksman', 'H'],
    ['set_shot', 'G'], ['limitless_range', 'G'], ['lightning_launch', 'G'], ['bail_out', 'G'],
    ['floor_general', 'G'], ['post_fade_phenom', 'G'], ['strong_handle', 'S'],
    ['versatile_visionary', 'S'], ['glove', 'S'], ['slippery_off_ball', 'B'],
  ],
  'pj-washington': [
    ['three_and_d', 'G'], ['set_shot', 'G'], ['immovable_enforcer', 'G'], ['post_lockdown', 'S'],
    ['rim_protector', 'S'], ['lockdown', 'S'], ['rebound_chaser', 'S'], ['glass_cleaner', 'S'],
    ['slasher', 'S'], ['high_flying_denier', 'B'],
  ],
  'daniel-gafford': [
    ['aerial_wizard', 'H'], ['rise_up', 'G'], ['rim_protector', 'G'], ['pogo_stick', 'G'],
    ['posterizer', 'G'], ['paint_prodigy', 'G'], ['brick_wall', 'G'], ['glass_cleaner', 'S'],
    ['rebound_chaser', 'S'], ['high_flying_denier', 'S'], ['post_lockdown', 'B'],
  ],
  'max-christie': [
    ['three_and_d', 'G'], ['pick_dodger', 'G'], ['set_shot', 'G'], ['lockdown', 'S'],
    ['off_ball_pest', 'S'], ['slippery_off_ball', 'S'], ['deadeye', 'B'], ['posterizer', 'B'],
  ],
  'khris-middleton': [
    ['deadeye', 'G'], ['shifty_shooter', 'G'], ['post_fade_phenom', 'G'], ['set_shot', 'G'],
    ['floor_general', 'S'], ['unpluckable', 'S'], ['post_up_poet', 'S'], ['bail_out', 'B'],
  ],

  // ==================== WAS 华盛顿奇才 ====================
  'anthony-davis': [
    ['rim_protector', 'L'], ['pogo_stick', 'L'], ['high_flying_denier', 'H'], ['aerial_wizard', 'H'],
    ['rebound_chaser', 'H'], ['glass_cleaner', 'H'], ['post_lockdown', 'H'], ['paint_prodigy', 'H'],
    ['rise_up', 'G'], ['posterizer', 'G'], ['immovable_enforcer', 'G'], ['post_fade_phenom', 'G'],
    ['post_powerhouse', 'G'], ['hook_specialist', 'G'], ['three_and_d', 'G'], ['lockdown', 'G'],
    ['brick_wall', 'G'], ['slasher', 'S'], ['interceptor', 'S'], ['set_shot', 'B'],
  ],
  'trae-young': [
    ['floor_general', 'L'], ['versatile_visionary', 'L'], ['limitless_range', 'H'], ['float_game', 'H'],
    ['handles_for_days', 'H'], ['ankle_assassin', 'H'], ['mini_marksman', 'G'], ['deadeye', 'G'],
    ['shifty_shooter', 'G'], ['lightning_launch', 'G'], ['bail_out', 'G'], ['unpluckable', 'G'],
    ['set_shot', 'S'], ['layup_mixmaster', 'S'], ['break_starter', 'S'], ['slippery_off_ball', 'B'],
  ],
  'aj-dybantsa': [
    ['posterizer', 'H'], ['slasher', 'G'], ['shifty_shooter', 'G'], ['lightning_launch', 'G'],
    ['deadeye', 'G'], ['aerial_wizard', 'G'], ['lockdown', 'G'], ['three_and_d', 'S'],
    ['strong_handle', 'S'], ['layup_mixmaster', 'S'], ['set_shot', 'S'], ['high_flying_denier', 'S'],
    ['ankle_assassin', 'B'],
  ],
  'alex-sarr': [
    ['rim_protector', 'G'], ['high_flying_denier', 'G'], ['pogo_stick', 'G'], ['aerial_wizard', 'S'],
    ['three_and_d', 'S'], ['post_lockdown', 'S'], ['rebound_chaser', 'S'], ['set_shot', 'S'],
    ['rise_up', 'S'], ['glass_cleaner', 'B'],
  ],
  'bilal-coulibaly': [
    ['lockdown', 'G'], ['pick_dodger', 'G'], ['high_flying_denier', 'G'], ['three_and_d', 'S'],
    ['off_ball_pest', 'S'], ['interceptor', 'S'], ['posterizer', 'S'], ['slasher', 'S'],
    ['aerial_wizard', 'B'], ['set_shot', 'B'],
  ],
  'bub-carrington': [
    ['shifty_shooter', 'S'], ['floor_general', 'S'], ['handles_for_days', 'S'], ['set_shot', 'S'],
    ['deadeye', 'B'], ['unpluckable', 'B'], ['rebound_chaser', 'B'],
  ],

  // ==================== MIN 明尼苏达森林狼 ====================
  'anthony-edwards': [
    ['posterizer', 'L'], ['lightning_launch', 'L'], ['deadeye', 'H'], ['shifty_shooter', 'H'],
    ['slasher', 'H'], ['strong_handle', 'H'], ['limitless_range', 'G'], ['set_shot', 'G'],
    ['aerial_wizard', 'G'], ['layup_mixmaster', 'G'], ['ankle_assassin', 'G'],
    ['handles_for_days', 'G'], ['lockdown', 'G'], ['immovable_enforcer', 'G'],
    ['three_and_d', 'G'], ['float_game', 'S'], ['bail_out', 'S'], ['unpluckable', 'S'],
    ['break_starter', 'S'], ['interceptor', 'S'], ['high_flying_denier', 'B'],
  ],
  'lamelo-ball': [
    ['versatile_visionary', 'H'], ['floor_general', 'H'], ['limitless_range', 'H'],
    ['handles_for_days', 'H'], ['ankle_assassin', 'G'], ['shifty_shooter', 'G'], ['deadeye', 'G'],
    ['float_game', 'G'], ['bail_out', 'G'], ['break_starter', 'G'], ['lightning_launch', 'S'],
    ['layup_mixmaster', 'S'], ['set_shot', 'S'], ['rebound_chaser', 'S'], ['interceptor', 'S'],
    ['unpluckable', 'B'],
  ],
  'rudy-gobert': [
    ['rim_protector', 'L'], ['glass_cleaner', 'H'], ['rebound_chaser', 'H'], ['pogo_stick', 'H'],
    ['post_lockdown', 'H'], ['brick_wall', 'H'], ['immovable_enforcer', 'G'],
    ['high_flying_denier', 'G'], ['rise_up', 'G'], ['aerial_wizard', 'G'], ['paint_prodigy', 'S'],
  ],
  'jaden-mcdaniels': [
    ['lockdown', 'H'], ['pick_dodger', 'H'], ['three_and_d', 'H'], ['off_ball_pest', 'G'],
    ['high_flying_denier', 'G'], ['rim_protector', 'S'], ['interceptor', 'S'], ['set_shot', 'S'],
    ['posterizer', 'S'], ['slasher', 'B'],
  ],
  'donte-divincenzo': [
    ['limitless_range', 'G'], ['set_shot', 'G'], ['deadeye', 'G'], ['slippery_off_ball', 'G'],
    ['off_ball_pest', 'G'], ['interceptor', 'S'], ['pick_dodger', 'S'], ['three_and_d', 'S'],
    ['shifty_shooter', 'S'], ['rebound_chaser', 'B'],
  ],
  'josh-green': [
    ['pick_dodger', 'G'], ['off_ball_pest', 'S'], ['three_and_d', 'S'], ['set_shot', 'S'],
    ['aerial_wizard', 'S'], ['interceptor', 'B'],
  ],

  // ==================== CHA 夏洛特黄蜂 ====================
  'brandon-miller': [
    ['deadeye', 'H'], ['set_shot', 'H'], ['limitless_range', 'G'], ['shifty_shooter', 'G'],
    ['posterizer', 'G'], ['slasher', 'S'], ['slippery_off_ball', 'S'], ['three_and_d', 'S'],
    ['handles_for_days', 'S'], ['ankle_assassin', 'S'], ['layup_mixmaster', 'S'],
    ['post_fade_phenom', 'S'], ['lockdown', 'B'], ['rebound_chaser', 'B'],
  ],
  'naz-reid': [
    ['set_shot', 'G'], ['deadeye', 'G'], ['limitless_range', 'G'], ['paint_prodigy', 'G'],
    ['slasher', 'G'], ['posterizer', 'S'], ['rebound_chaser', 'S'], ['glass_cleaner', 'S'],
    ['rim_protector', 'S'], ['post_powerhouse', 'S'], ['brick_wall', 'B'], ['strong_handle', 'B'],
  ],
  'miles-bridges': [
    ['posterizer', 'H'], ['aerial_wizard', 'G'], ['slasher', 'G'], ['rise_up', 'S'],
    ['set_shot', 'S'], ['rebound_chaser', 'S'], ['immovable_enforcer', 'S'], ['post_powerhouse', 'B'],
    ['deadeye', 'B'],
  ],
  'tidjane-salaun': [
    ['set_shot', 'S'], ['rebound_chaser', 'S'], ['three_and_d', 'S'], ['aerial_wizard', 'S'],
    ['off_ball_pest', 'B'], ['high_flying_denier', 'B'],
  ],
  'tre-mann': [
    ['ankle_assassin', 'G'], ['shifty_shooter', 'G'], ['handles_for_days', 'S'],
    ['lightning_launch', 'S'], ['deadeye', 'S'], ['mini_marksman', 'S'], ['float_game', 'B'],
  ],
  'nick-smith-jr': [
    ['set_shot', 'S'], ['deadeye', 'S'], ['shifty_shooter', 'S'], ['float_game', 'B'],
    ['slippery_off_ball', 'B'], ['mini_marksman', 'B'],
  ],

  // ==================== POR 波特兰开拓者 ====================
  'ja-morant': [
    ['posterizer', 'L'], ['lightning_launch', 'L'], ['layup_mixmaster', 'H'], ['aerial_wizard', 'H'],
    ['ankle_assassin', 'H'], ['handles_for_days', 'H'], ['float_game', 'H'], ['slasher', 'G'],
    ['floor_general', 'G'], ['versatile_visionary', 'G'], ['bail_out', 'G'], ['unpluckable', 'G'],
    ['strong_handle', 'S'], ['break_starter', 'S'], ['shifty_shooter', 'S'],
    ['high_flying_denier', 'S'], ['deadeye', 'B'], ['set_shot', 'B'],
  ],
  'shaedon-sharpe': [
    ['posterizer', 'H'], ['aerial_wizard', 'H'], ['slasher', 'G'], ['layup_mixmaster', 'G'],
    ['lightning_launch', 'G'], ['shifty_shooter', 'S'], ['deadeye', 'S'], ['set_shot', 'S'],
    ['ankle_assassin', 'S'], ['high_flying_denier', 'S'], ['float_game', 'B'],
  ],
  'deni-avdija': [
    ['slasher', 'G'], ['immovable_enforcer', 'G'], ['lockdown', 'G'], ['break_starter', 'G'],
    ['strong_handle', 'S'], ['rebound_chaser', 'S'], ['three_and_d', 'S'], ['floor_general', 'S'],
    ['set_shot', 'S'], ['post_lockdown', 'S'], ['layup_mixmaster', 'B'],
  ],
  'jrue-holiday': [
    ['lockdown', 'H'], ['immovable_enforcer', 'H'], ['pick_dodger', 'H'], ['post_lockdown', 'G'],
    ['glove', 'G'], ['three_and_d', 'G'], ['off_ball_pest', 'G'], ['interceptor', 'G'],
    ['set_shot', 'G'], ['floor_general', 'S'], ['unpluckable', 'S'], ['strong_handle', 'S'],
  ],
  'donovan-clingan': [
    ['rim_protector', 'H'], ['glass_cleaner', 'G'], ['rebound_chaser', 'G'], ['brick_wall', 'G'],
    ['pogo_stick', 'G'], ['post_lockdown', 'G'], ['rise_up', 'S'], ['paint_prodigy', 'S'],
    ['high_flying_denier', 'B'],
  ],
  'toumani-camara': [
    ['lockdown', 'H'], ['off_ball_pest', 'G'], ['pick_dodger', 'G'], ['immovable_enforcer', 'G'],
    ['three_and_d', 'G'], ['interceptor', 'S'], ['rebound_chaser', 'S'], ['set_shot', 'S'],
    ['glove', 'B'],
  ],

  // ==================== MEM 孟菲斯灰熊 ====================
  'jaren-jackson-jr': [
    ['rim_protector', 'H'], ['high_flying_denier', 'H'], ['pogo_stick', 'H'], ['post_lockdown', 'G'],
    ['paint_prodigy', 'G'], ['float_game', 'G'], ['hook_specialist', 'G'], ['set_shot', 'G'],
    ['deadeye', 'G'], ['three_and_d', 'G'], ['immovable_enforcer', 'G'], ['slasher', 'S'],
    ['post_powerhouse', 'S'], ['lockdown', 'S'], ['rise_up', 'S'], ['glass_cleaner', 'B'],
  ],
  'cameron-boozer': [
    ['glass_cleaner', 'G'], ['rebound_chaser', 'G'], ['post_powerhouse', 'G'], ['slasher', 'G'],
    ['paint_prodigy', 'G'], ['immovable_enforcer', 'G'], ['set_shot', 'S'], ['break_starter', 'S'],
    ['floor_general', 'S'], ['post_lockdown', 'S'], ['brick_wall', 'S'], ['rise_up', 'B'],
  ],
  'jerami-grant': [
    ['set_shot', 'G'], ['deadeye', 'G'], ['three_and_d', 'S'], ['slasher', 'S'],
    ['shifty_shooter', 'S'], ['post_fade_phenom', 'S'], ['lockdown', 'S'], ['high_flying_denier', 'B'],
  ],
  'zach-edey': [
    ['glass_cleaner', 'H'], ['rebound_chaser', 'H'], ['rise_up', 'G'], ['post_powerhouse', 'G'],
    ['hook_specialist', 'G'], ['brick_wall', 'G'], ['paint_prodigy', 'G'], ['rim_protector', 'S'],
    ['pogo_stick', 'S'], ['post_lockdown', 'S'],
  ],
  'jaylen-wells': [
    ['three_and_d', 'G'], ['set_shot', 'G'], ['lockdown', 'S'], ['pick_dodger', 'S'],
    ['off_ball_pest', 'S'], ['deadeye', 'S'], ['slippery_off_ball', 'B'],
  ],
  'dangelo-russell': [
    ['limitless_range', 'G'], ['set_shot', 'G'], ['deadeye', 'G'], ['shifty_shooter', 'G'],
    ['floor_general', 'G'], ['versatile_visionary', 'G'], ['float_game', 'G'],
    ['handles_for_days', 'S'], ['ankle_assassin', 'S'], ['bail_out', 'S'], ['unpluckable', 'B'],
  ],

  // ==================== TOR 多伦多猛龙 ====================
  'kawhi-leonard': [
    ['glove', 'L'], ['lockdown', 'H'], ['immovable_enforcer', 'H'], ['deadeye', 'H'],
    ['post_fade_phenom', 'H'], ['shifty_shooter', 'H'], ['three_and_d', 'H'], ['interceptor', 'G'],
    ['set_shot', 'G'], ['strong_handle', 'G'], ['slasher', 'G'], ['post_lockdown', 'G'],
    ['post_up_poet', 'G'], ['unpluckable', 'G'], ['pick_dodger', 'S'], ['rebound_chaser', 'S'],
    ['layup_mixmaster', 'S'], ['posterizer', 'B'],
  ],
  'scottie-barnes': [
    ['immovable_enforcer', 'H'], ['lockdown', 'G'], ['rim_protector', 'G'], ['high_flying_denier', 'G'],
    ['post_lockdown', 'G'], ['floor_general', 'G'], ['versatile_visionary', 'G'],
    ['break_starter', 'G'], ['slasher', 'G'], ['rebound_chaser', 'G'], ['glass_cleaner', 'G'],
    ['paint_prodigy', 'G'], ['pogo_stick', 'S'], ['interceptor', 'S'], ['posterizer', 'S'],
    ['strong_handle', 'S'], ['three_and_d', 'S'], ['set_shot', 'B'],
  ],
  'rj-barrett': [
    ['slasher', 'G'], ['layup_mixmaster', 'G'], ['strong_handle', 'G'], ['set_shot', 'S'],
    ['deadeye', 'S'], ['posterizer', 'S'], ['float_game', 'S'], ['floor_general', 'S'],
    ['rebound_chaser', 'B'], ['immovable_enforcer', 'B'],
  ],
  'immanuel-quickley': [
    ['float_game', 'H'], ['limitless_range', 'G'], ['set_shot', 'G'], ['deadeye', 'G'],
    ['shifty_shooter', 'S'], ['mini_marksman', 'S'], ['handles_for_days', 'S'], ['floor_general', 'S'],
    ['lightning_launch', 'S'], ['pick_dodger', 'B'], ['unpluckable', 'B'],
  ],
  'jakob-poeltl': [
    ['paint_prodigy', 'G'], ['brick_wall', 'G'], ['glass_cleaner', 'G'], ['rebound_chaser', 'G'],
    ['rim_protector', 'G'], ['post_lockdown', 'G'], ['hook_specialist', 'S'], ['pogo_stick', 'S'],
    ['float_game', 'S'], ['break_starter', 'B'],
  ],
  'ochai-agbaji': [
    ['set_shot', 'G'], ['three_and_d', 'S'], ['pick_dodger', 'S'], ['off_ball_pest', 'S'],
    ['aerial_wizard', 'S'], ['slippery_off_ball', 'B'],
  ],

  // ==================== LAC 洛杉矶快船 ====================
  'james-harden': [
    ['floor_general', 'H'], ['versatile_visionary', 'H'], ['handles_for_days', 'H'],
    ['shifty_shooter', 'H'], ['ankle_assassin', 'G'], ['strong_handle', 'G'], ['limitless_range', 'G'],
    ['deadeye', 'G'], ['bail_out', 'G'], ['unpluckable', 'G'], ['float_game', 'G'],
    ['post_lockdown', 'G'], ['slasher', 'S'], ['layup_mixmaster', 'S'], ['set_shot', 'S'],
    ['immovable_enforcer', 'S'], ['break_starter', 'S'],
  ],
  'brandon-ingram': [
    ['deadeye', 'H'], ['shifty_shooter', 'H'], ['post_fade_phenom', 'H'], ['layup_mixmaster', 'G'],
    ['strong_handle', 'G'], ['handles_for_days', 'G'], ['floor_general', 'G'], ['float_game', 'S'],
    ['set_shot', 'S'], ['ankle_assassin', 'S'], ['unpluckable', 'S'], ['slasher', 'S'],
    ['bail_out', 'S'], ['three_and_d', 'B'],
  ],
  'ivica-zubac': [
    ['hook_specialist', 'H'], ['glass_cleaner', 'H'], ['rebound_chaser', 'H'], ['brick_wall', 'H'],
    ['paint_prodigy', 'G'], ['post_powerhouse', 'G'], ['rim_protector', 'G'], ['post_lockdown', 'G'],
    ['rise_up', 'G'], ['immovable_enforcer', 'S'], ['pogo_stick', 'S'],
  ],
  'norman-powell': [
    ['set_shot', 'H'], ['deadeye', 'G'], ['limitless_range', 'G'], ['shifty_shooter', 'G'],
    ['slippery_off_ball', 'G'], ['slasher', 'G'], ['lightning_launch', 'S'], ['posterizer', 'S'],
    ['layup_mixmaster', 'S'], ['three_and_d', 'B'], ['off_ball_pest', 'B'],
  ],
  'gradey-dick': [
    ['set_shot', 'G'], ['slippery_off_ball', 'G'], ['deadeye', 'S'], ['limitless_range', 'S'],
    ['shifty_shooter', 'S'], ['float_game', 'B'], ['layup_mixmaster', 'B'],
  ],
  'brook-lopez': [
    ['rim_protector', 'H'], ['post_lockdown', 'G'], ['brick_wall', 'G'], ['set_shot', 'G'],
    ['limitless_range', 'S'], ['deadeye', 'S'], ['glass_cleaner', 'S'], ['paint_prodigy', 'B'],
  ],

  // ==================== CLE 克利夫兰骑士 ====================
  'donovan-mitchell': [
    ['posterizer', 'H'], ['lightning_launch', 'H'], ['shifty_shooter', 'H'], ['deadeye', 'H'],
    ['limitless_range', 'H'], ['handles_for_days', 'H'], ['ankle_assassin', 'G'],
    ['layup_mixmaster', 'G'], ['slasher', 'G'], ['mini_marksman', 'G'], ['set_shot', 'G'],
    ['float_game', 'G'], ['strong_handle', 'G'], ['unpluckable', 'G'], ['floor_general', 'S'],
    ['aerial_wizard', 'S'], ['interceptor', 'S'], ['glove', 'S'], ['bail_out', 'B'],
  ],
  'evan-mobley': [
    ['rim_protector', 'H'], ['high_flying_denier', 'H'], ['pogo_stick', 'H'], ['post_lockdown', 'H'],
    ['lockdown', 'G'], ['three_and_d', 'G'], ['immovable_enforcer', 'G'], ['rebound_chaser', 'G'],
    ['glass_cleaner', 'G'], ['aerial_wizard', 'G'], ['paint_prodigy', 'G'], ['rise_up', 'G'],
    ['hook_specialist', 'S'], ['slasher', 'S'], ['floor_general', 'S'], ['set_shot', 'S'],
    ['brick_wall', 'S'], ['interceptor', 'S'],
  ],
  'darius-garland': [
    ['handles_for_days', 'H'], ['ankle_assassin', 'H'], ['floor_general', 'H'], ['float_game', 'H'],
    ['limitless_range', 'G'], ['deadeye', 'G'], ['shifty_shooter', 'G'], ['mini_marksman', 'G'],
    ['versatile_visionary', 'G'], ['lightning_launch', 'G'], ['unpluckable', 'G'], ['set_shot', 'G'],
    ['layup_mixmaster', 'S'], ['bail_out', 'S'], ['slippery_off_ball', 'B'],
  ],
  'jarrett-allen': [
    ['aerial_wizard', 'H'], ['glass_cleaner', 'H'], ['rebound_chaser', 'H'], ['rim_protector', 'G'],
    ['rise_up', 'G'], ['brick_wall', 'G'], ['paint_prodigy', 'G'], ['pogo_stick', 'G'],
    ['post_lockdown', 'G'], ['posterizer', 'S'], ['high_flying_denier', 'S'], ['immovable_enforcer', 'S'],
  ],
  'max-strus': [
    ['set_shot', 'G'], ['slippery_off_ball', 'G'], ['limitless_range', 'S'], ['deadeye', 'S'],
    ['three_and_d', 'S'], ['off_ball_pest', 'B'], ['break_starter', 'B'],
  ],
  'deandre-hunter': [
    ['set_shot', 'G'], ['deadeye', 'G'], ['three_and_d', 'G'], ['immovable_enforcer', 'G'],
    ['lockdown', 'S'], ['slasher', 'S'], ['shifty_shooter', 'S'], ['post_lockdown', 'S'],
    ['pick_dodger', 'B'], ['limitless_range', 'B'],
  ],

  // ==================== ORL 奥兰多魔术 ====================
  'paolo-banchero': [
    ['slasher', 'H'], ['strong_handle', 'H'], ['posterizer', 'H'], ['post_powerhouse', 'G'],
    ['post_fade_phenom', 'G'], ['shifty_shooter', 'G'], ['deadeye', 'G'], ['layup_mixmaster', 'G'],
    ['handles_for_days', 'G'], ['floor_general', 'G'], ['immovable_enforcer', 'G'],
    ['paint_prodigy', 'S'], ['set_shot', 'S'], ['ankle_assassin', 'S'], ['unpluckable', 'S'],
    ['rebound_chaser', 'S'], ['bail_out', 'S'], ['versatile_visionary', 'B'],
  ],
  'franz-wagner': [
    ['layup_mixmaster', 'H'], ['slasher', 'H'], ['strong_handle', 'G'], ['float_game', 'G'],
    ['lockdown', 'G'], ['immovable_enforcer', 'G'], ['three_and_d', 'G'], ['pick_dodger', 'G'],
    ['floor_general', 'G'], ['handles_for_days', 'S'], ['shifty_shooter', 'S'], ['deadeye', 'S'],
    ['set_shot', 'S'], ['interceptor', 'S'], ['rebound_chaser', 'S'], ['unpluckable', 'S'],
    ['high_flying_denier', 'B'],
  ],
  'desmond-bane': [
    ['set_shot', 'H'], ['deadeye', 'H'], ['limitless_range', 'G'], ['slippery_off_ball', 'G'],
    ['shifty_shooter', 'G'], ['immovable_enforcer', 'G'], ['slasher', 'G'], ['three_and_d', 'S'],
    ['floor_general', 'S'], ['strong_handle', 'S'], ['layup_mixmaster', 'S'], ['pick_dodger', 'S'],
    ['off_ball_pest', 'B'],
  ],
  'jalen-suggs': [
    ['lockdown', 'H'], ['pick_dodger', 'H'], ['glove', 'H'], ['off_ball_pest', 'H'],
    ['immovable_enforcer', 'G'], ['interceptor', 'G'], ['three_and_d', 'G'],
    ['high_flying_denier', 'S'], ['set_shot', 'S'], ['lightning_launch', 'S'], ['slasher', 'S'],
    ['deadeye', 'B'],
  ],
  'wendell-carter': [
    ['glass_cleaner', 'G'], ['brick_wall', 'G'], ['rebound_chaser', 'S'], ['post_lockdown', 'S'],
    ['immovable_enforcer', 'S'], ['set_shot', 'S'], ['paint_prodigy', 'S'], ['rim_protector', 'B'],
  ],
  'jonathan-isaac': [
    ['rim_protector', 'H'], ['high_flying_denier', 'H'], ['interceptor', 'H'], ['post_lockdown', 'G'],
    ['lockdown', 'G'], ['pogo_stick', 'G'], ['three_and_d', 'G'], ['glove', 'S'],
  ],

  // ==================== IND 印第安纳步行者 ====================
  'tyrese-haliburton': [
    ['floor_general', 'L'], ['versatile_visionary', 'L'], ['break_starter', 'H'], ['bail_out', 'H'],
    ['limitless_range', 'H'], ['unpluckable', 'H'], ['handles_for_days', 'G'], ['deadeye', 'G'],
    ['set_shot', 'G'], ['shifty_shooter', 'G'], ['ankle_assassin', 'G'], ['float_game', 'G'],
    ['lightning_launch', 'S'], ['layup_mixmaster', 'S'], ['interceptor', 'S'],
    ['slippery_off_ball', 'S'], ['three_and_d', 'B'],
  ],
  'pascal-siakam': [
    ['post_up_poet', 'H'], ['slasher', 'H'], ['layup_mixmaster', 'G'], ['paint_prodigy', 'G'],
    ['post_fade_phenom', 'G'], ['float_game', 'G'], ['strong_handle', 'G'], ['set_shot', 'G'],
    ['rebound_chaser', 'G'], ['glass_cleaner', 'S'], ['immovable_enforcer', 'S'],
    ['lockdown', 'S'], ['three_and_d', 'S'], ['deadeye', 'S'], ['floor_general', 'S'],
    ['break_starter', 'B'],
  ],
  'andrew-nembhard': [
    ['lockdown', 'H'], ['pick_dodger', 'H'], ['off_ball_pest', 'G'], ['three_and_d', 'G'],
    ['unpluckable', 'G'], ['deadeye', 'S'], ['shifty_shooter', 'S'], ['floor_general', 'S'],
    ['handles_for_days', 'S'], ['float_game', 'S'], ['glove', 'S'], ['immovable_enforcer', 'B'],
  ],
  'bennedict-mathurin': [
    ['slasher', 'G'], ['posterizer', 'G'], ['layup_mixmaster', 'S'], ['strong_handle', 'S'],
    ['set_shot', 'S'], ['deadeye', 'S'], ['shifty_shooter', 'S'], ['lightning_launch', 'S'],
    ['immovable_enforcer', 'B'], ['rebound_chaser', 'B'],
  ],
  'aaron-nesmith': [
    ['three_and_d', 'G'], ['set_shot', 'G'], ['lockdown', 'G'], ['pick_dodger', 'S'],
    ['off_ball_pest', 'S'], ['immovable_enforcer', 'S'], ['deadeye', 'S'], ['slippery_off_ball', 'B'],
  ],
  'obi-toppin': [
    ['aerial_wizard', 'H'], ['posterizer', 'H'], ['rise_up', 'G'], ['set_shot', 'S'],
    ['slasher', 'S'], ['pogo_stick', 'B'], ['break_starter', 'B'],
  ],

  // ==================== DET 底特律活塞 ====================
  'cade-cunningham': [
    ['floor_general', 'H'], ['versatile_visionary', 'H'], ['strong_handle', 'H'], ['handles_for_days', 'H'],
    ['deadeye', 'G'], ['shifty_shooter', 'G'], ['post_fade_phenom', 'G'], ['slasher', 'G'],
    ['layup_mixmaster', 'G'], ['float_game', 'G'], ['ankle_assassin', 'G'], ['unpluckable', 'G'],
    ['bail_out', 'G'], ['set_shot', 'S'], ['immovable_enforcer', 'S'], ['lockdown', 'S'],
    ['rebound_chaser', 'S'], ['three_and_d', 'S'], ['limitless_range', 'B'],
  ],
  'jalen-duren': [
    ['rebound_chaser', 'H'], ['glass_cleaner', 'H'], ['aerial_wizard', 'H'], ['rise_up', 'G'],
    ['posterizer', 'G'], ['brick_wall', 'G'], ['paint_prodigy', 'G'], ['pogo_stick', 'G'],
    ['rim_protector', 'S'], ['post_powerhouse', 'S'], ['immovable_enforcer', 'S'], ['break_starter', 'B'],
  ],
  'jaden-ivey': [
    ['lightning_launch', 'H'], ['posterizer', 'G'], ['slasher', 'G'], ['layup_mixmaster', 'G'],
    ['handles_for_days', 'S'], ['ankle_assassin', 'S'], ['set_shot', 'S'], ['shifty_shooter', 'S'],
    ['float_game', 'S'], ['aerial_wizard', 'B'], ['unpluckable', 'B'],
  ],
  'ausar-thompson': [
    ['lockdown', 'H'], ['high_flying_denier', 'H'], ['interceptor', 'H'], ['glove', 'G'],
    ['pick_dodger', 'G'], ['off_ball_pest', 'G'], ['aerial_wizard', 'G'], ['posterizer', 'G'],
    ['rebound_chaser', 'G'], ['pogo_stick', 'G'], ['three_and_d', 'S'], ['slasher', 'S'],
  ],
  'duncan-robinson': [
    ['set_shot', 'H'], ['slippery_off_ball', 'H'], ['limitless_range', 'G'], ['deadeye', 'G'],
    ['shifty_shooter', 'S'], ['floor_general', 'B'],
  ],
  'ron-holland': [
    ['slasher', 'G'], ['posterizer', 'G'], ['lockdown', 'G'], ['off_ball_pest', 'S'],
    ['immovable_enforcer', 'S'], ['aerial_wizard', 'S'], ['interceptor', 'S'], ['pick_dodger', 'B'],
  ],

  // ==================== PHX 菲尼克斯太阳 ====================
  'devin-booker': [
    ['deadeye', 'L'], ['shifty_shooter', 'L'], ['set_shot', 'H'], ['post_fade_phenom', 'H'],
    ['handles_for_days', 'H'], ['floor_general', 'G'], ['versatile_visionary', 'G'],
    ['limitless_range', 'G'], ['ankle_assassin', 'G'], ['unpluckable', 'G'], ['strong_handle', 'G'],
    ['layup_mixmaster', 'G'], ['float_game', 'G'], ['slippery_off_ball', 'G'], ['bail_out', 'S'],
    ['slasher', 'S'], ['lightning_launch', 'S'], ['three_and_d', 'B'],
  ],
  'dejounte-murray': [
    ['glove', 'G'], ['interceptor', 'G'], ['lockdown', 'G'], ['shifty_shooter', 'G'],
    ['handles_for_days', 'G'], ['floor_general', 'G'], ['rebound_chaser', 'G'], ['layup_mixmaster', 'S'],
    ['float_game', 'S'], ['deadeye', 'S'], ['pick_dodger', 'S'], ['unpluckable', 'S'],
    ['ankle_assassin', 'S'], ['set_shot', 'B'],
  ],
  'bradley-beal': [
    ['shifty_shooter', 'G'], ['deadeye', 'G'], ['set_shot', 'G'], ['layup_mixmaster', 'S'],
    ['handles_for_days', 'S'], ['slippery_off_ball', 'S'], ['ankle_assassin', 'S'],
    ['float_game', 'S'], ['lightning_launch', 'S'], ['floor_general', 'B'], ['unpluckable', 'B'],
  ],
  'dillon-brooks': [
    ['immovable_enforcer', 'H'], ['lockdown', 'H'], ['off_ball_pest', 'H'], ['pick_dodger', 'G'],
    ['three_and_d', 'G'], ['post_lockdown', 'G'], ['set_shot', 'S'], ['deadeye', 'B'],
  ],
  'grayson-allen': [
    ['set_shot', 'H'], ['limitless_range', 'G'], ['deadeye', 'G'], ['slippery_off_ball', 'G'],
    ['three_and_d', 'S'], ['off_ball_pest', 'S'], ['pick_dodger', 'B'],
  ],
  'nick-richards': [
    ['glass_cleaner', 'G'], ['rebound_chaser', 'G'], ['aerial_wizard', 'S'], ['rise_up', 'S'],
    ['rim_protector', 'S'], ['brick_wall', 'S'], ['pogo_stick', 'B'],
  ],

  // ==================== ATL 亚特兰大老鹰 ====================
  'jalen-johnson': [
    ['posterizer', 'H'], ['aerial_wizard', 'H'], ['break_starter', 'H'], ['slasher', 'G'],
    ['rebound_chaser', 'G'], ['glass_cleaner', 'G'], ['floor_general', 'G'], ['versatile_visionary', 'G'],
    ['strong_handle', 'G'], ['high_flying_denier', 'G'], ['lightning_launch', 'S'],
    ['layup_mixmaster', 'S'], ['lockdown', 'S'], ['three_and_d', 'S'], ['pogo_stick', 'S'],
    ['set_shot', 'S'], ['immovable_enforcer', 'B'],
  ],
  'dyson-daniels': [
    ['glove', 'L'], ['interceptor', 'L'], ['lockdown', 'H'], ['pick_dodger', 'H'],
    ['off_ball_pest', 'H'], ['three_and_d', 'G'], ['immovable_enforcer', 'G'],
    ['float_game', 'S'], ['slasher', 'S'], ['rebound_chaser', 'S'], ['floor_general', 'S'],
    ['high_flying_denier', 'S'], ['set_shot', 'B'],
  ],
  'zaccharie-risacher': [
    ['set_shot', 'G'], ['three_and_d', 'G'], ['slippery_off_ball', 'S'], ['deadeye', 'S'],
    ['lockdown', 'S'], ['off_ball_pest', 'S'], ['aerial_wizard', 'S'], ['slasher', 'B'],
    ['high_flying_denier', 'B'],
  ],
  'nickeil-alexander-walker': [
    ['pick_dodger', 'H'], ['lockdown', 'G'], ['three_and_d', 'G'], ['off_ball_pest', 'G'],
    ['set_shot', 'G'], ['interceptor', 'S'], ['deadeye', 'S'], ['glove', 'S'],
    ['slippery_off_ball', 'B'],
  ],
  'onyeka-okongwu': [
    ['rim_protector', 'G'], ['pogo_stick', 'G'], ['post_lockdown', 'G'], ['paint_prodigy', 'G'],
    ['glass_cleaner', 'G'], ['rebound_chaser', 'S'], ['brick_wall', 'S'], ['aerial_wizard', 'S'],
    ['rise_up', 'S'], ['immovable_enforcer', 'S'], ['set_shot', 'B'],
  ],
  'kingston-flemings': [
    ['lightning_launch', 'G'], ['handles_for_days', 'S'], ['ankle_assassin', 'S'], ['floor_general', 'S'],
    ['layup_mixmaster', 'S'], ['float_game', 'S'], ['glove', 'S'], ['set_shot', 'B'],
  ],

  // ==================== SAC 萨克拉门托国王 ====================
  'domantas-sabonis': [
    ['glass_cleaner', 'L'], ['rebound_chaser', 'L'], ['brick_wall', 'L'],
    ['post_powerhouse', 'H'], ['paint_prodigy', 'H'], ['floor_general', 'H'], ['break_starter', 'H'],
    ['versatile_visionary', 'G'], ['hook_specialist', 'G'], ['slasher', 'G'], ['post_up_poet', 'G'],
    ['immovable_enforcer', 'G'], ['pogo_stick', 'G'], ['bail_out', 'S'], ['rise_up', 'S'],
    ['post_lockdown', 'S'], ['set_shot', 'B'],
  ],
  'zach-lavine': [
    ['posterizer', 'H'], ['aerial_wizard', 'G'], ['limitless_range', 'G'], ['deadeye', 'G'],
    ['shifty_shooter', 'G'], ['set_shot', 'G'], ['lightning_launch', 'G'], ['layup_mixmaster', 'G'],
    ['slasher', 'S'], ['handles_for_days', 'S'], ['ankle_assassin', 'S'], ['slippery_off_ball', 'S'],
    ['float_game', 'B'], ['unpluckable', 'B'],
  ],
  'demar-derozan': [
    ['post_fade_phenom', 'H'], ['shifty_shooter', 'H'], ['deadeye', 'H'], ['post_up_poet', 'G'],
    ['slasher', 'G'], ['layup_mixmaster', 'G'], ['strong_handle', 'G'], ['unpluckable', 'G'],
    ['handles_for_days', 'S'], ['floor_general', 'S'], ['float_game', 'S'], ['bail_out', 'S'],
  ],
  'keegan-murray': [
    ['set_shot', 'G'], ['three_and_d', 'G'], ['lockdown', 'G'], ['deadeye', 'S'],
    ['rebound_chaser', 'S'], ['immovable_enforcer', 'S'], ['pick_dodger', 'S'],
    ['slippery_off_ball', 'S'], ['post_lockdown', 'B'], ['high_flying_denier', 'B'],
  ],
  'malik-monk': [
    ['posterizer', 'G'], ['lightning_launch', 'G'], ['shifty_shooter', 'G'], ['deadeye', 'G'],
    ['aerial_wizard', 'G'], ['ankle_assassin', 'S'], ['handles_for_days', 'S'], ['float_game', 'S'],
    ['layup_mixmaster', 'S'], ['set_shot', 'S'], ['floor_general', 'S'], ['unpluckable', 'S'],
    ['slippery_off_ball', 'S'], ['bail_out', 'B'], ['limitless_range', 'B'],
  ],
  'darius-acuff': [
    ['lightning_launch', 'G'], ['handles_for_days', 'S'], ['ankle_assassin', 'S'],
    ['shifty_shooter', 'S'], ['floor_general', 'S'], ['deadeye', 'S'], ['mini_marksman', 'B'],
    ['layup_mixmaster', 'B'],
  ],

  // ==================== NOP 新奥尔良鹈鹕 ====================
  'zion-williamson': [
    ['slasher', 'L'], ['posterizer', 'L'], ['paint_prodigy', 'H'], ['post_powerhouse', 'H'],
    ['strong_handle', 'H'], ['aerial_wizard', 'H'], ['layup_mixmaster', 'H'], ['rise_up', 'G'],
    ['lightning_launch', 'G'], ['pogo_stick', 'G'], ['immovable_enforcer', 'G'],
    ['rebound_chaser', 'S'], ['glass_cleaner', 'S'], ['floor_general', 'S'], ['float_game', 'S'],
    ['high_flying_denier', 'S'], ['bail_out', 'B'],
  ],
  'jalen-green': [
    ['posterizer', 'H'], ['lightning_launch', 'H'], ['aerial_wizard', 'G'], ['shifty_shooter', 'G'],
    ['ankle_assassin', 'G'], ['handles_for_days', 'G'], ['layup_mixmaster', 'G'],
    ['limitless_range', 'S'], ['deadeye', 'S'], ['set_shot', 'S'], ['slasher', 'S'],
    ['float_game', 'B'], ['unpluckable', 'B'],
  ],
  'trey-murphy': [
    ['limitless_range', 'H'], ['set_shot', 'H'], ['posterizer', 'G'], ['deadeye', 'G'],
    ['aerial_wizard', 'G'], ['slippery_off_ball', 'G'], ['three_and_d', 'S'], ['shifty_shooter', 'S'],
    ['slasher', 'S'], ['high_flying_denier', 'S'], ['off_ball_pest', 'B'], ['interceptor', 'B'],
  ],
  'herbert-jones': [
    ['lockdown', 'H'], ['pick_dodger', 'H'], ['three_and_d', 'H'], ['off_ball_pest', 'H'],
    ['glove', 'G'], ['interceptor', 'G'], ['high_flying_denier', 'G'], ['immovable_enforcer', 'G'],
    ['set_shot', 'S'], ['post_lockdown', 'S'], ['rim_protector', 'B'],
  ],
  'yves-missi': [
    ['aerial_wizard', 'G'], ['rim_protector', 'G'], ['pogo_stick', 'G'], ['rebound_chaser', 'G'],
    ['glass_cleaner', 'S'], ['rise_up', 'S'], ['high_flying_denier', 'S'], ['brick_wall', 'S'],
    ['posterizer', 'B'],
  ],
  'jordan-hawkins': [
    ['set_shot', 'G'], ['slippery_off_ball', 'G'], ['limitless_range', 'S'], ['deadeye', 'S'],
    ['shifty_shooter', 'S'], ['mini_marksman', 'B'],
  ],

  // ==================== CHI 芝加哥公牛 ====================
  'josh-giddey': [
    ['floor_general', 'H'], ['versatile_visionary', 'H'], ['break_starter', 'G'],
    ['rebound_chaser', 'G'], ['glass_cleaner', 'G'], ['bail_out', 'G'], ['float_game', 'S'],
    ['strong_handle', 'S'], ['layup_mixmaster', 'S'], ['slasher', 'S'], ['unpluckable', 'S'],
    ['set_shot', 'B'],
  ],
  'coby-white': [
    ['limitless_range', 'G'], ['deadeye', 'G'], ['shifty_shooter', 'G'], ['lightning_launch', 'G'],
    ['set_shot', 'G'], ['handles_for_days', 'G'], ['ankle_assassin', 'S'], ['layup_mixmaster', 'S'],
    ['float_game', 'S'], ['floor_general', 'S'], ['unpluckable', 'S'], ['slippery_off_ball', 'B'],
  ],
  'caleb-wilson': [
    ['rim_protector', 'G'], ['high_flying_denier', 'G'], ['posterizer', 'G'], ['aerial_wizard', 'G'],
    ['lockdown', 'S'], ['pogo_stick', 'S'], ['rebound_chaser', 'S'], ['slasher', 'S'],
    ['immovable_enforcer', 'S'], ['three_and_d', 'B'],
  ],
  'matas-buzelis': [
    ['posterizer', 'G'], ['high_flying_denier', 'G'], ['aerial_wizard', 'S'], ['slasher', 'S'],
    ['rim_protector', 'S'], ['set_shot', 'S'], ['pogo_stick', 'B'], ['three_and_d', 'B'],
  ],
  'tre-jones': [
    ['floor_general', 'G'], ['unpluckable', 'G'], ['float_game', 'S'], ['pick_dodger', 'S'],
    ['off_ball_pest', 'S'], ['glove', 'S'], ['handles_for_days', 'B'], ['versatile_visionary', 'B'],
  ],
  'patrick-williams': [
    ['immovable_enforcer', 'G'], ['three_and_d', 'S'], ['lockdown', 'S'], ['set_shot', 'S'],
    ['post_lockdown', 'S'], ['high_flying_denier', 'B'],
  ],

  // ==================== BKN 布鲁克林篮网 ====================
  'cam-thomas': [
    ['deadeye', 'H'], ['shifty_shooter', 'H'], ['handles_for_days', 'G'], ['ankle_assassin', 'G'],
    ['limitless_range', 'G'], ['float_game', 'G'], ['layup_mixmaster', 'G'], ['mini_marksman', 'S'],
    ['set_shot', 'S'], ['lightning_launch', 'S'], ['slasher', 'S'], ['unpluckable', 'B'],
  ],
  'nic-claxton': [
    ['rim_protector', 'G'], ['pogo_stick', 'G'], ['aerial_wizard', 'G'], ['lockdown', 'G'],
    ['high_flying_denier', 'G'], ['rebound_chaser', 'S'], ['glass_cleaner', 'S'], ['rise_up', 'S'],
    ['three_and_d', 'S'], ['post_lockdown', 'S'], ['brick_wall', 'B'],
  ],
  'mikel-brown-jr': [
    ['floor_general', 'G'], ['limitless_range', 'G'], ['handles_for_days', 'S'],
    ['lightning_launch', 'S'], ['deadeye', 'S'], ['shifty_shooter', 'S'], ['ankle_assassin', 'S'],
    ['versatile_visionary', 'S'], ['set_shot', 'B'],
  ],
  'michael-porter-jr': [
    ['set_shot', 'H'], ['deadeye', 'H'], ['limitless_range', 'G'], ['rebound_chaser', 'G'],
    ['slippery_off_ball', 'G'], ['shifty_shooter', 'S'], ['aerial_wizard', 'S'], ['glass_cleaner', 'S'],
    ['posterizer', 'B'], ['post_fade_phenom', 'B'],
  ],
  'noah-clowney': [
    ['rim_protector', 'G'], ['pogo_stick', 'S'], ['set_shot', 'S'], ['high_flying_denier', 'S'],
    ['rebound_chaser', 'S'], ['aerial_wizard', 'B'],
  ],
  'dayron-sharpe': [
    ['glass_cleaner', 'G'], ['rebound_chaser', 'G'], ['brick_wall', 'G'], ['paint_prodigy', 'S'],
    ['rise_up', 'S'], ['pogo_stick', 'S'], ['post_powerhouse', 'B'], ['rim_protector', 'B'],
  ],

  // ==================== UTA 犹他爵士 ====================
  'lauri-markkanen': [
    ['set_shot', 'H'], ['deadeye', 'H'], ['slippery_off_ball', 'H'], ['limitless_range', 'G'],
    ['posterizer', 'G'], ['aerial_wizard', 'G'], ['shifty_shooter', 'G'], ['rebound_chaser', 'G'],
    ['glass_cleaner', 'S'], ['slasher', 'S'], ['paint_prodigy', 'S'], ['post_fade_phenom', 'S'],
    ['rise_up', 'B'], ['three_and_d', 'B'],
  ],
  'darryn-peterson': [
    ['shifty_shooter', 'G'], ['deadeye', 'G'], ['slasher', 'G'], ['lightning_launch', 'G'],
    ['lockdown', 'G'], ['handles_for_days', 'G'], ['ankle_assassin', 'S'], ['three_and_d', 'S'],
    ['set_shot', 'S'], ['layup_mixmaster', 'S'], ['floor_general', 'S'], ['posterizer', 'S'],
    ['pick_dodger', 'B'],
  ],
  'keyonte-george': [
    ['shifty_shooter', 'G'], ['handles_for_days', 'G'], ['limitless_range', 'S'], ['deadeye', 'S'],
    ['ankle_assassin', 'S'], ['lightning_launch', 'S'], ['floor_general', 'S'], ['set_shot', 'S'],
    ['float_game', 'B'],
  ],
  'taylor-hendricks': [
    ['three_and_d', 'G'], ['rim_protector', 'S'], ['high_flying_denier', 'S'], ['set_shot', 'S'],
    ['pogo_stick', 'S'], ['rebound_chaser', 'S'], ['lockdown', 'B'],
  ],
  'kyle-filipowski': [
    ['floor_general', 'S'], ['set_shot', 'S'], ['paint_prodigy', 'S'], ['rebound_chaser', 'S'],
    ['break_starter', 'S'], ['post_up_poet', 'B'], ['brick_wall', 'B'],
  ],
  'cody-williams': [
    ['lockdown', 'S'], ['three_and_d', 'S'], ['pick_dodger', 'S'], ['slasher', 'S'],
    ['high_flying_denier', 'B'], ['off_ball_pest', 'B'],
  ],
};

/**
 * 构建指定实名球员的 NBA 2K26 / 2K27 官方徽章列表；
 * 命中 175 名实名库时直接采用 2KRatings 真实球风配置，其余生成替补/选秀新秀无缝走智能构筑器。
 */
export function buildOfficial2K27PlayerBadges(
  playerId: string,
  fallbackBaseIds: string[],
  ovr: number,
  ratings: Player['ratings'],
  pos: Player['position'],
  heightStr?: string
): PlayerTrait[] {
  const curated = PLAYER_BADGES_2K27[playerId];
  if (!curated || curated.length === 0) {
    return buildBadgesForProfile(fallbackBaseIds, ovr, ratings, pos, heightStr);
  }
  const seen = new Set<string>();
  const out: PlayerTrait[] = [];
  for (const [rawId, shortTier] of curated) {
    const id = resolveCanonicalBadgeId(rawId);
    if (seen.has(id)) continue;
    const badge = createBadge(id, TIER_MAP[shortTier]);
    if (badge) {
      seen.add(id);
      out.push(badge);
    }
  }
  return out;
}

/**
 * 旧存档无缝升级迁移器：
 * - 将旧存档里的历史 ID（clutch/pnr_maestro/spark_plug/locker_leader/corner_specialist）与旧文案（Challenger 3&D）平滑升级为正统 NBA 2K26/2K27 40 徽章
 * - 对 175 名实名球员自动补齐最新官方徽章数据，同时保留玩家通过老将导师制已练出的更高阶位与额外传承徽章！
 */
export function migratePlayerTraitsTo2K27(player: Player): PlayerTrait[] {
  const existingMap = new Map<string, PlayerTrait>();
  let needsUpgrade = false;

  for (const raw of player.traits ?? []) {
    const canonicalId = resolveCanonicalBadgeId(raw.id);
    const catalog = TRAIT_CATALOG[canonicalId];
    if (!catalog) {
      needsUpgrade = true;
      continue;
    }
    if (
      raw.id !== canonicalId ||
      raw.englishName !== catalog.englishName ||
      raw.category !== catalog.category ||
      !raw.tierEffects ||
      !raw.unlockRequirement
    ) {
      needsUpgrade = true;
    }
    const prev = existingMap.get(canonicalId);
    const mergedTier: BadgeTier =
      prev && TIER_RANK[prev.tier] > TIER_RANK[raw.tier] ? prev.tier : raw.tier;
    const rebuilt = createBadge(canonicalId, mergedTier);
    if (rebuilt) existingMap.set(canonicalId, rebuilt);
  }

  const curated = PLAYER_BADGES_2K27[player.id];
  if (curated && curated.length > 0) {
    // 若存档里的实名球员徽章少于官方库（旧版仅 2–5 枚），立刻合并升级至完整 2K27 徽章库并保留导师更高阶位
    if (needsUpgrade || existingMap.size < curated.length) {
      const merged = new Map<string, PlayerTrait>();
      for (const [rawId, shortTier] of curated) {
        const cid = resolveCanonicalBadgeId(rawId);
        const targetTier = TIER_MAP[shortTier];
        const prev = existingMap.get(cid);
        const bestTier =
          prev && TIER_RANK[prev.tier] > TIER_RANK[targetTier] ? prev.tier : targetTier;
        const badge = createBadge(cid, bestTier);
        if (badge) merged.set(cid, badge);
      }
      // 保留老将导师制额外学到的徽章
      for (const [cid, b] of existingMap.entries()) {
        if (!merged.has(cid)) merged.set(cid, b);
      }
      return Array.from(merged.values());
    }
  }

  if (!needsUpgrade) return player.traits;
  return Array.from(existingMap.values());
}

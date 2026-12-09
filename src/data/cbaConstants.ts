import type { BadgeCategory, BadgeTier, LeagueCapRules, PlayerRatings, PlayerTrait, Position } from '@/domain';

/**
 * 2026–27 赛季 NBA 官方 CBA 财务红线口径（单位：美元）
 */
export const CBA_2026_27: LeagueCapRules = {
  seasonLabel: '2026–27',
  salaryCap: 164_961_000,
  capFloor: 148_465_000,
  luxuryTax: 200_428_000,
  firstApron: 209_015_000,
  secondApron: 221_686_000,
  fullMle: 14_104_000,
  taxpayerMle: 5_685_000,
  roomMle: 8_781_000,
  bae: 5_134_000,
  maxCashPerSeason: 7_500_000,
};

export const BADGE_TIER_RANK: Record<BadgeTier, number> = {
  bronze: 1,
  silver: 2,
  gold: 3,
  hof: 4,
  legend: 5,
};

export const BADGE_TIER_MULTIPLIER: Record<BadgeTier, number> = {
  bronze: 0.65,
  silver: 0.9,
  gold: 1.15,
  hof: 1.45,
  legend: 1.75,
};

export const BADGE_TIER_LABELS: Record<BadgeTier, { short: string; full: string; en: string }> = {
  bronze: { short: '铜牌', full: '铜牌 Bronze', en: 'BRONZE' },
  silver: { short: '银牌', full: '银牌 Silver', en: 'SILVER' },
  gold: { short: '金牌', full: '金牌 Gold', en: 'GOLD' },
  hof: { short: 'HOF', full: '名人堂 HOF', en: 'HALL OF FAME' },
  legend: { short: '传奇', full: 'LEGEND 传奇', en: 'LEGEND' },
};

export const BADGE_CATEGORY_LABELS: Record<BadgeCategory, { zh: string; en: string; color: string }> = {
  finishing: { zh: '终结', en: 'FINISHING', color: '#3B82F6' },
  shooting: { zh: '投射', en: 'SHOOTING', color: '#22C55E' },
  playmaking: { zh: '组织', en: 'PLAYMAKING', color: '#F59E0B' },
  defense: { zh: '防守', en: 'DEFENSE', color: '#EF4444' },
  rebounding: { zh: '篮板与全能', en: 'REBOUND / GEN', color: '#A855F7' },
};

function makeTierEffects(
  template: (pct: string) => string,
  basePct: number,
  decimals = 1
): Record<BadgeTier, string> {
  const fmt = (mult: number) => `${(basePct * mult).toFixed(decimals)}%`;
  return {
    bronze: template(fmt(BADGE_TIER_MULTIPLIER.bronze)),
    silver: template(fmt(BADGE_TIER_MULTIPLIER.silver)),
    gold: template(fmt(BADGE_TIER_MULTIPLIER.gold)),
    hof: template(fmt(BADGE_TIER_MULTIPLIER.hof)),
    legend: template(fmt(BADGE_TIER_MULTIPLIER.legend)),
  };
}

/**
 * NBA 2K26 / 2K27 官方正统 40 枚徽章体系（5 大分类 × 5 阶梯：铜 / 银 / 金 / 名人堂 HOF / 赤焰 Legend）
 * - 终结 Finishing (11)：Aerial Wizard, Float Game, Hook Specialist, Layup Mixmaster, Paint Prodigy,
 *   Physical Finisher, Post Fade Phenom, Post Powerhouse, Post-Up Poet, Posterizer, Rise Up
 * - 投射 Shooting (5)：Deadeye, Limitless Range, Mini Marksman, Set Shot Specialist, Shifty Shooter
 * - 组织 Playmaking (9)：Ankle Assassin, Bail Out, Break Starter, Dimer, Handles for Days,
 *   Lightning Launch, Strong Handle, Unpluckable, Versatile Visionary
 * - 防守 Defense (10)：Challenger, Glove, High-Flying Denier, Immovable Enforcer, Interceptor,
 *   Off-Ball Pest, On-Ball Menace, Paint Patroller, Pick Dodger, Post Lockdown
 * - 篮板与全能 Rebounding & General (5)：Boxout Beast, Brick Wall, Pogo Stick, Rebound Chaser, Slippery Off-Ball
 * 全部 40 枚徽章均与 simEngine.ts 实时回合概率及体能/封盖/抢断/篮板结算直接联动。
 */
export const TRAIT_CATALOG: Record<string, PlayerTrait> = {
  // ================= 1. 终结徽章 Finishing (11) =================
  posterizer: {
    id: 'posterizer',
    name: '海报扣将',
    englishName: 'Posterizer',
    category: 'finishing',
    tier: 'gold',
    summary: '面对护框内线强起隔扣的成功率与对抗终结大幅提升',
    triggerEffect: '禁区对抗扣篮命中 +1.3%，隔扣触发率大幅提升',
    unlockRequirement: '终结+运动 75 / 82 / 88 / 93 / 97',
    tierEffects: makeTierEffects((p) => `篮下隔扣与强起终结命中 +${p}，无视部分护框干扰`, 1.1),
  },
  slasher: {
    id: 'slasher',
    name: '对抗终结者',
    englishName: 'Physical Finisher',
    category: 'finishing',
    tier: 'gold',
    summary: '强硬身体对抗下完成高难度上篮，同时提升突破造犯规杀伤率',
    triggerEffect: '强对抗上篮命中 +1.0%，突破造犯规罚球率提升',
    unlockRequirement: '终结能力 74 / 80 / 86 / 92 / 96',
    tierEffects: makeTierEffects((p) => `对抗上篮终结命中 +${p}，突破造犯规率同步抬升`, 0.9),
  },
  aerial_wizard: {
    id: 'aerial_wizard',
    name: '空中魔术师',
    englishName: 'Aerial Wizard',
    category: 'finishing',
    tier: 'silver',
    summary: '挡拆顺下空接暴扣与进攻篮板空中补扣终结效率大幅跃升',
    triggerEffect: '空接顺下与前场板二次补扣命中 +1.0%',
    unlockRequirement: '终结+弹跳 72 / 79 / 85 / 91 / 96',
    tierEffects: makeTierEffects((p) => `受助攻顺下空接与前场补扣篮下命中 +${p}`, 0.9),
  },
  float_game: {
    id: 'float_game',
    name: '抛投大师',
    englishName: 'Float Game',
    category: 'finishing',
    tier: 'silver',
    summary: '在罚球线与合理冲撞区之间高弧度抛投，精准惩罚沉退护框中锋',
    triggerEffect: '油漆区抛投命中 +1.0%，被帽率大幅压低',
    unlockRequirement: '终结/近投 73 / 80 / 86 / 92 / 96',
    tierEffects: makeTierEffects((p) => `油漆区近框抛投命中 +${p}，护框被封盖率显著下降`, 0.9),
  },
  hook_specialist: {
    id: 'hook_specialist',
    name: '勾手专家',
    englishName: 'Hook Specialist',
    category: 'finishing',
    tier: 'silver',
    summary: '天勾、小勾手与左右手背身抛勾几乎无法被正面封盖',
    triggerEffect: '背身小勾手命中 +0.9%，显著压低正面封盖判定',
    unlockRequirement: '内线终结 74 / 81 / 87 / 93 / 97',
    tierEffects: makeTierEffects((p) => `低位近框勾手命中 +${p}，正面被帽判定显著降低`, 0.8),
  },
  layup_mixmaster: {
    id: 'layup_mixmaster',
    name: '花式上篮大师',
    englishName: 'Layup Mixmaster',
    category: 'finishing',
    tier: 'silver',
    summary: '欧洲步、垫步、陀螺转身与梦幻拉杆反篮等高阶技巧终结如鱼得水',
    triggerEffect: '花式技巧上篮命中 +0.9%，规避协防正面封盖',
    unlockRequirement: '上篮+控球 74 / 80 / 86 / 92 / 96',
    tierEffects: makeTierEffects((p) => `欧洲步/拉杆等技巧上篮命中 +${p}，规避正面协防盖帽`, 0.8),
  },
  paint_prodigy: {
    id: 'paint_prodigy',
    name: '禁区奇才',
    englishName: 'Paint Prodigy',
    category: 'finishing',
    tier: 'gold',
    summary: '在油漆区深处拥有顶级柔和终结手感与快速二次出手能力',
    triggerEffect: '油漆区近框出手与补篮终结命中 +1.0%',
    unlockRequirement: '近距离终结 76 / 82 / 88 / 93 / 97',
    tierEffects: makeTierEffects((p) => `油漆区快速出手与二次进攻点篮命中 +${p}`, 0.9),
  },
  post_fade_phenom: {
    id: 'post_fade_phenom',
    name: '背身后仰奇才',
    englishName: 'Post Fade Phenom',
    category: 'finishing',
    tier: 'gold',
    summary: '教科书级翻身后仰与低位撤步跳投（乔丹/科比/诺维茨基绝学）',
    triggerEffect: '中距离翻身后仰跳投命中 +1.2%，抵消外线贴防',
    unlockRequirement: '背身+中投 75 / 81 / 87 / 93 / 97',
    tierEffects: makeTierEffects((p) => `低位翻身后仰与中距离单打命中 +${p}，抵消贴防干扰`, 1.0),
  },
  post_powerhouse: {
    id: 'post_powerhouse',
    name: '背打巨兽',
    englishName: 'Post Powerhouse',
    category: 'finishing',
    tier: 'gold',
    summary: '强力背身顶防推土机与沉底步强吃错位，专克无限换防小球阵',
    triggerEffect: '内外结合/背身强吃错位回合命中 +1.8%',
    unlockRequirement: '终结+力量 76 / 82 / 88 / 93 / 97',
    tierEffects: makeTierEffects((p) => `低位强打与沉底步攻框命中 +${p}，克制换防小球阵`, 1.6),
  },
  post_up_poet: {
    id: 'post_up_poet',
    name: '低位诗人',
    englishName: 'Post-Up Poet',
    category: 'finishing',
    tier: 'silver',
    summary: '梦幻脚步晃飞、上下步假动作与转身戏耍防守者轻松得分',
    triggerEffect: '背身假动作脚步终结命中 +0.8%，提高造犯规率',
    unlockRequirement: '低位脚步 73 / 79 / 85 / 91 / 96',
    tierEffects: makeTierEffects((p) => `低位假动作晃飞与上下步终结命中 +${p}`, 0.7),
  },
  rise_up: {
    id: 'rise_up',
    name: '原地起飞',
    englishName: 'Rise Up',
    category: 'finishing',
    tier: 'gold',
    summary: '大个子篮下卡深位接球无需助跑直接起飞原地双手炸筐',
    triggerEffect: '篮下原地起飞暴扣命中 +1.0%，无视轻度贴防',
    unlockRequirement: '原地扣篮 75 / 81 / 87 / 93 / 97',
    tierEffects: makeTierEffects((p) => `内线篮下原地起飞暴扣命中 +${p}，无视轻度护框干扰`, 0.9),
  },

  // ================= 2. 投射徽章 Shooting (5 — NBA 2K26/2K27 官方精炼 5 强) =================
  deadeye: {
    id: 'deadeye',
    name: '冷血狙击',
    englishName: 'Deadeye',
    category: 'shooting',
    tier: 'gold',
    summary: '面对晚到扑防与强硬干扰时大幅衰减投篮惩罚，大心脏必杀技',
    triggerEffect: '外线扑防抗干扰命中 +1.3%，关键时刻额外生效',
    unlockRequirement: '中投/三分 78 / 85 / 90 / 95 / 98',
    tierEffects: makeTierEffects((p) => `扑防干扰下三分/中投命中 +${p}（末节关键球再增幅）`, 1.1),
  },
  limitless_range: {
    id: 'limitless_range',
    name: '无限射程',
    englishName: 'Limitless Range',
    category: 'shooting',
    tier: 'hof',
    summary: '大幅延伸三分有效射程至 Logo 超远距离，彻底拉扯对手防线空间',
    triggerEffect: '弧顶与超远三分命中 +1.6%，全队外线空间拉满',
    unlockRequirement: '三分投射 83 / 89 / 93 / 96 / 99',
    tierEffects: makeTierEffects((p) => `弧顶与超远距离三分命中 +${p}，极大拉开突破走廊`, 1.1),
  },
  mini_marksman: {
    id: 'mini_marksman',
    name: '小个神射',
    englishName: 'Mini Marksman',
    category: 'shooting',
    tier: 'silver',
    summary: '矮个后卫面对更高大长臂防守者换防扑防时高弧度投篮稳准狠',
    triggerEffect: '小体型后卫跨身高对位三分命中 +0.8%',
    unlockRequirement: '身高 ≤1.93m 且投射 78 / 84 / 89 / 94 / 98',
    tierEffects: makeTierEffects((p) => `面对更高大防守人换防扑防时三分/中投命中 +${p}`, 0.7),
  },
  set_shot: {
    id: 'set_shot',
    name: '定点射手',
    englishName: 'Set Shot Specialist',
    category: 'shooting',
    tier: 'silver',
    summary: '接队友传球后站定接球投篮（含底角冷箭与侧翼定点）命中显著跃升',
    triggerEffect: '受助攻定点与底角三分命中 +1.3%，与十美分完美叠加',
    unlockRequirement: '三分/中投 75 / 81 / 87 / 93 / 97',
    tierEffects: makeTierEffects((p) => `受助攻接球定点与底角三分命中 +${p}（叠加十美分）`, 1.1),
  },
  shifty_shooter: {
    id: 'shifty_shooter',
    name: '漂移干拔',
    englishName: 'Shifty Shooter',
    category: 'shooting',
    tier: 'gold',
    summary: '运球后撤步三分、急停干拔中投与漂移高难度跳投的终极杀招',
    triggerEffect: '运球自主撤步三分与急停干拔命中 +1.3%',
    unlockRequirement: '三分+运球 77 / 83 / 89 / 94 / 98',
    tierEffects: makeTierEffects((p) => `运球急停跳投、后撤步三分与漂移中投命中 +${p}`, 1.1),
  },

  // ================= 3. 组织徽章 Playmaking (9 — NBA 2K26/2K27 官方正统 9 枚) =================
  ankle_assassin: {
    id: 'ankle_assassin',
    name: '脚踝杀手',
    englishName: 'Ankle Assassin',
    category: 'playmaking',
    tier: 'gold',
    summary: '体前变向、拜佛急停与胯下交叉步直接晃飞防守人重心创造大空位',
    triggerEffect: '持球单打变向命中 +0.9%，大幅提升脚踝终结触发率',
    unlockRequirement: '控球能力 75 / 82 / 88 / 93 / 97',
    tierEffects: makeTierEffects((p) => `持球变向单打命中 +${p}，晃飞单防重心削弱干扰`, 0.8),
  },
  bail_out: {
    id: 'bail_out',
    name: '空中救球',
    englishName: 'Bail Out',
    category: 'playmaking',
    tier: 'silver',
    summary: '起跳遇阻或遭遇双人包夹瞬间仍能精准分球外线空位射手',
    triggerEffect: '包夹/高对抗传球失误率 -2.0%，外传助攻更稳健',
    unlockRequirement: '传球视野 78 / 85 / 90 / 94 / 98',
    tierEffects: makeTierEffects((p) => `遭遇双人包夹或空中改传时失误率 -${p}`, 2.2),
  },
  break_starter: {
    id: 'break_starter',
    name: '长传发动',
    englishName: 'Break Starter',
    category: 'playmaking',
    tier: 'silver',
    summary: '保护后场篮板后一记跨越全场的橄榄球长传直接催生快攻得分',
    triggerEffect: '后场板转换长传助攻三分与反击命中 +0.6%',
    unlockRequirement: '传球+篮板 74 / 80 / 86 / 92 / 96',
    tierEffects: makeTierEffects((p) => `摘板后全场长传助攻与快攻终结命中 +${p}`, 0.6),
  },
  floor_general: {
    id: 'floor_general',
    name: '十美分',
    englishName: 'Dimer',
    category: 'playmaking',
    tier: 'hof',
    summary: '传球大脑化身进攻引擎，精准送球显著提升空位接球队友投篮命中',
    triggerEffect: '助攻队友接球投篮命中 +1.3%，团队失误率同步下降',
    unlockRequirement: '传球精准度 76 / 83 / 89 / 94 / 98',
    tierEffects: makeTierEffects((p) => `传球助攻队友接球出手命中 +${p}，自身失误率下降`, 0.9),
  },
  handles_for_days: {
    id: 'handles_for_days',
    name: '控球大师',
    englishName: 'Handles for Days',
    category: 'playmaking',
    tier: 'gold',
    summary: '大幅降低连续花式运球与高球权单打回合的体能流失速度',
    triggerEffect: '高球权持球单打体能衰减降低 20%，末节保持稳定手感',
    unlockRequirement: '控球+体能 76 / 82 / 88 / 93 / 97',
    tierEffects: makeTierEffects((p) => `持球回合体能消耗减免 ${p}，末节抗疲劳惩罚显著增强`, 18.0, 0),
  },
  lightning_launch: {
    id: 'lightning_launch',
    name: '闪电启动',
    englishName: 'Lightning Launch',
    category: 'playmaking',
    tier: 'gold',
    summary: '三威胁第一步爆发与外线加速启动瞬间过掉防守人直插油漆区',
    triggerEffect: '突破启动攻框命中 +0.9%，突破造犯规率提升',
    unlockRequirement: '持球速度 75 / 81 / 87 / 93 / 97',
    tierEffects: makeTierEffects((p) => `外线加速突破第一步攻框命中 +${p}，撕裂防线提速`, 0.8),
  },
  strong_handle: {
    id: 'strong_handle',
    name: '铁腕控球',
    englishName: 'Strong Handle',
    category: 'playmaking',
    tier: 'silver',
    summary: '凭借强壮身板与重心碾压外线贴身纠缠，无惧身体碰撞丢球',
    triggerEffect: '对抗持球被断/失误率 -0.9%，碾压突破更稳健',
    unlockRequirement: '控球+对抗 74 / 80 / 86 / 92 / 96',
    tierEffects: makeTierEffects((p) => `强身体对抗下持球失误率 -${p}，碾压推进更稳`, 1.0),
  },
  unpluckable: {
    id: 'unpluckable',
    name: '护球宗师',
    englishName: 'Unpluckable',
    category: 'playmaking',
    tier: 'silver',
    summary: '面对死亡手套掏球与全场施压夹击时极大降低被生断失误概率',
    triggerEffect: '被生断与运球失误率 -2.0%，克制死亡手套',
    unlockRequirement: '控球能力 75 / 82 / 88 / 93 / 97',
    tierEffects: makeTierEffects((p) => `面对掏球与全场紧逼时被抢断失误率 -${p}`, 2.2),
  },
  versatile_visionary: {
    id: 'versatile_visionary',
    name: '全能视野',
    englishName: 'Versatile Visionary',
    category: 'playmaking',
    tier: 'gold',
    summary: '狭缝击地、不看人妙传与跨场转移视野拉满，大幅减少传球失误',
    triggerEffect: '传球失误率 -1.2%，队友接球终结命中 +0.7%',
    unlockRequirement: '传球精准度 76 / 83 / 89 / 94 / 98',
    tierEffects: makeTierEffects((p) => `各类高难度传球失误率 -${p}，同步赋能队友接球命中`, 1.0),
  },

  // ================= 4. 防守徽章 Defense (10 — NBA 2K26/2K27 官方正统 10 枚) =================
  three_and_d: {
    id: 'three_and_d',
    name: '外线干扰',
    englishName: 'Challenger',
    category: 'defense',
    tier: 'silver',
    summary: '大幅强化扑防外线三分与中距离跳投时的长臂封眼干扰效率',
    triggerEffect: '对位对手三分与中距离跳投命中 -1.0%',
    unlockRequirement: '外线防守 74 / 80 / 86 / 92 / 96',
    tierEffects: makeTierEffects((p) => `扑防干扰使对手三分与中投命中率 -${p}`, 1.0),
  },
  glove: {
    id: 'glove',
    name: '死亡手套',
    englishName: 'Glove',
    category: 'defense',
    tier: 'gold',
    summary: '快如闪电的切球手活，正面掏球生断令对方持球核心胆寒',
    triggerEffect: '正面持球掏球生断对手失误率 +1.7%',
    unlockRequirement: '抢断能力 76 / 83 / 89 / 94 / 98',
    tierEffects: makeTierEffects((p) => `正面掏球迫使对方持球生断失误率 +${p}`, 1.5),
  },
  high_flying_denier: {
    id: 'high_flying_denier',
    name: '追帽大闸',
    englishName: 'High-Flying Denier',
    category: 'defense',
    tier: 'gold',
    summary: '惊人弹速与追身补防时机，快攻与协防钉板大帽震慑全场',
    triggerEffect: '协防追身封盖触发率 +2.5%，压低对手攻框命中',
    unlockRequirement: '盖帽+弹跳 75 / 81 / 87 / 93 / 97',
    tierEffects: makeTierEffects((p) => `追身与协防钉板封盖率 +${p}，对手篮下命中同步下降`, 2.2),
  },
  immovable_enforcer: {
    id: 'immovable_enforcer',
    name: '铜墙铁壁',
    englishName: 'Immovable Enforcer',
    category: 'defense',
    tier: 'gold',
    summary: '用宽厚身板与顶级力量正面顶停突破手，彻底掐断冲框路线',
    triggerEffect: '正面身体对抗压低对手突破攻框命中 -1.2%',
    unlockRequirement: '防守+力量 75 / 81 / 87 / 93 / 97',
    tierEffects: makeTierEffects((p) => `正面顶防阻断突破，对手篮下攻框命中 -${p}`, 1.0),
  },
  interceptor: {
    id: 'interceptor',
    name: '鹰眼拦截',
    englishName: 'Interceptor',
    category: 'defense',
    tier: 'gold',
    summary: '顶级传球路线预判与抢断覆盖半径，飞身抄截横传球直打反击',
    triggerEffect: '传球路线抄截制造对手失误率 +1.4%',
    unlockRequirement: '抢断+球商 74 / 81 / 87 / 93 / 97',
    tierEffects: makeTierEffects((p) => `传球路线预判抄截制造对手失误率 +${p}`, 1.2),
  },
  off_ball_pest: {
    id: 'off_ball_pest',
    name: '无球缠绕',
    englishName: 'Off-Ball Pest',
    category: 'defense',
    tier: 'silver',
    summary: '死死黏住无球跑位与反跑切入射手，大幅削弱对手接球空位质量',
    triggerEffect: '对手受助攻接球三分与无球切入命中 -0.9%',
    unlockRequirement: '外线防守 73 / 79 / 85 / 91 / 96',
    tierEffects: makeTierEffects((p) => `贴防无球跑位，压低对手受助攻接球三分命中 -${p}`, 0.9),
  },
  lockdown: {
    id: 'lockdown',
    name: '持球噩梦',
    englishName: 'On-Ball Menace',
    category: 'defense',
    tier: 'gold',
    summary: '顶级横移脚步与压迫式领防，紧贴锁死对方外线头号持球大核',
    triggerEffect: '对位对手跳投命中 -1.5%，迫使持球失误 +2.1%',
    unlockRequirement: '外线防守 76 / 83 / 89 / 94 / 98',
    tierEffects: makeTierEffects((p) => `紧贴领防压低对手命中 -${p}，并大幅推高持球失误`, 1.3),
  },
  rim_protector: {
    id: 'rim_protector',
    name: '禁区巡逻官',
    englishName: 'Paint Patroller',
    category: 'defense',
    tier: 'hof',
    summary: '镇守油漆区形成绝对封盖威慑，沉退护框体系下破坏力成倍放大',
    triggerEffect: '对手篮下命中 -2.3%，禁区封盖触发率 +4.6%',
    unlockRequirement: '内线防守+盖帽 78 / 84 / 90 / 95 / 98',
    tierEffects: makeTierEffects((p) => `镇守篮下压低对手攻框命中 -${p}，禁区盖帽率倍增`, 1.6),
  },
  pick_dodger: {
    id: 'pick_dodger',
    name: '绕掩护高手',
    englishName: 'Pick Dodger',
    category: 'defense',
    tier: 'silver',
    summary: '灵巧挤过挡拆掩护墙不被挂住，专克高频高位挡拆持球大核',
    triggerEffect: '挡拆回合对手持球投篮与顺下效率 -1.0%',
    unlockRequirement: '外线防守+敏捷 74 / 80 / 86 / 92 / 96',
    tierEffects: makeTierEffects((p) => `挤过挡拆掩护，降低对手挡拆战术回合命中 -${p}`, 1.0),
  },
  post_lockdown: {
    id: 'post_lockdown',
    name: '低位锁防',
    englishName: 'Post Lockdown',
    category: 'defense',
    tier: 'gold',
    summary: '强硬顶防低位背身单打、沉底步与小勾手，专克背打巨兽中锋',
    triggerEffect: '对手低位背打、勾手与翻身后仰命中 -1.5%',
    unlockRequirement: '内线防守 75 / 81 / 87 / 93 / 97',
    tierEffects: makeTierEffects((p) => `锁死低位背身推进、勾手与沉底步命中 -${p}`, 1.3),
  },

  // ================= 5. 篮板与全能徽章 Rebounding & General (5 — NBA 2K26/2K27 官方正统 5 枚) =================
  glass_cleaner: {
    id: 'glass_cleaner',
    name: '卡位猛兽',
    englishName: 'Boxout Beast',
    category: 'rebounding',
    tier: 'gold',
    summary: '利用下盘力量死死卡住内线身位统治前后场篮板，封锁对手二次进攻',
    triggerEffect: '篮板卡位争夺权重 +25%，稳固后场篮板控制',
    unlockRequirement: '篮板+力量 75 / 81 / 87 / 93 / 97',
    tierEffects: makeTierEffects((p) => `前后场卡位篮板权重 +${p}，强力压制对手冲板`, 22.0, 0),
  },
  rebound_chaser: {
    id: 'rebound_chaser',
    name: '篮板猎手',
    englishName: 'Rebound Chaser',
    category: 'rebounding',
    tier: 'gold',
    summary: '超远起跳追踪半径与落点直觉，长篮板与冲抢前场板极具侵略性',
    triggerEffect: '全范围篮板追踪权重 +20%，进攻篮板率 +1.8%',
    unlockRequirement: '进攻/防守篮板 76 / 82 / 88 / 93 / 97',
    tierEffects: makeTierEffects((p) => `长距离篮板追踪权重 +${p}，大幅提高前场二次进攻率`, 18.0, 0),
  },
  brick_wall: {
    id: 'brick_wall',
    name: '铜墙掩护',
    englishName: 'Brick Wall',
    category: 'rebounding',
    tier: 'gold',
    summary: '如花岗岩般扎实的高质量挡拆掩护，直接撞停追防人并消耗其体能',
    triggerEffect: '掩护质量拉满，挡拆回合队友投篮命中 +1.0%',
    unlockRequirement: '力量+卡位 74 / 80 / 86 / 92 / 96',
    tierEffects: makeTierEffects((p) => `扎实挡拆掩护，为本队挡拆进攻回合提供 +${p} 命中加成`, 0.9),
  },
  pogo_stick: {
    id: 'pogo_stick',
    name: '弹簧人',
    englishName: 'Pogo Stick',
    category: 'rebounding',
    tier: 'silver',
    summary: '惊人的连续二次起跳恢复速度，落地瞬间即可再次封盖或点抢篮板',
    triggerEffect: '连续封盖与二次点抢进攻篮板成功率显著提升',
    unlockRequirement: '弹跳+防守/篮板 74 / 80 / 86 / 92 / 96',
    tierEffects: makeTierEffects((p) => `二次起跳封盖率 +${p}，连续点抢篮板反应提速`, 1.4),
  },
  slippery_off_ball: {
    id: 'slippery_off_ball',
    name: '无球泥鳅',
    englishName: 'Slippery Off-Ball',
    category: 'rebounding',
    tier: 'silver',
    summary: '借双掩护绕出、反跑兜出空位与空切钻缝能力极强，让追防者疲于奔命',
    triggerEffect: '无球接球投篮与空切终结命中 +0.8%，克制无球缠绕',
    unlockRequirement: '敏捷+无球跑动 73 / 79 / 85 / 91 / 96',
    tierEffects: makeTierEffects((p) => `无球绕掩护兜出与反跑空切命中 +${p}，破解贴身追防`, 0.8),
  },
};

/** 历史旧存档/旧模板徽章 ID 无缝映射至正统 NBA 2K26/2K27 官方 40 徽章，保证 100% 向后兼容 */
export const LEGACY_BADGE_ALIASES: Record<string, string> = {
  clutch: 'deadeye',
  corner_specialist: 'set_shot',
  green_machine: 'shifty_shooter',
  pnr_maestro: 'versatile_visionary',
  spark_plug: 'lightning_launch',
  locker_leader: 'immovable_enforcer',
};

export function resolveCanonicalBadgeId(id: string): string {
  return LEGACY_BADGE_ALIASES[id] ?? id;
}

export function getBadgeEffectiveText(badge: PlayerTrait): string {
  const canonical = TRAIT_CATALOG[resolveCanonicalBadgeId(badge.id)];
  const map = badge.tierEffects ?? canonical?.tierEffects;
  if (map && map[badge.tier]) return map[badge.tier];
  return badge.triggerEffect;
}

export function createBadge(id: string, tierOverride?: BadgeTier): PlayerTrait | null {
  const canonicalId = resolveCanonicalBadgeId(id);
  const base = TRAIT_CATALOG[canonicalId];
  if (!base) return null;
  const finalTier = tierOverride ?? base.tier;
  return {
    ...base,
    tier: finalTier,
    triggerEffect: base.tierEffects?.[finalTier] ?? base.triggerEffect,
  };
}

/**
 * NBA 2K27 官方 40 徽章智能构筑器：
 * 按球员 OVR、六维能力、位置与身高自动生成立体丰富的五阶梯徽章配置
 * - 95+ 划时代超巨：9–13 枚（含 1–3 枚赤焰 Legend 传奇徽章）
 * - 88–94 全明星：7–10 枚（含 HOF 紫金与多枚金牌）
 * - 80–87 实力首发：5–7 枚
 * - 79 以下轮换替补：2–4 枚
 */
export function buildBadgesForProfile(
  baseIds: string[],
  ovr: number,
  ratings: PlayerRatings,
  pos: Position,
  heightStr?: string
): PlayerTrait[] {
  const seen = new Set<string>();
  const result: PlayerTrait[] = [];

  const maxLegend = ovr >= 97 ? 3 : ovr >= 95 ? 2 : 0;
  let legendUsed = 0;

  const push = (rawId: string, tier: BadgeTier) => {
    const id = resolveCanonicalBadgeId(rawId);
    if (seen.has(id)) return;
    let finalTier = tier;
    if (finalTier === 'legend') {
      if (legendUsed < maxLegend) {
        legendUsed += 1;
      } else {
        finalTier = 'hof';
      }
    }
    const badge = createBadge(id, finalTier);
    if (badge) {
      seen.add(id);
      result.push(badge);
    }
  };

  const tierByStat = (stat: number, eliteBoost = 0): BadgeTier => {
    const score = stat + eliteBoost;
    if (ovr >= 95 && score >= 97) return 'legend';
    if (score >= 93 || (ovr >= 92 && score >= 90)) return 'hof';
    if (score >= 86) return 'gold';
    if (score >= 80) return 'silver';
    return 'bronze';
  };

  // 1. 优先写入球员核心招牌徽章（95+ 超级巨星首枚招牌升华为 2K27 Legend 传奇赤焰！）
  baseIds.forEach((rawId, idx) => {
    const tier: BadgeTier =
      ovr >= 95 && idx === 0
        ? 'legend'
        : ovr >= 91 && idx <= 1
          ? 'hof'
          : ovr >= 86
            ? 'gold'
            : ovr >= 80
              ? 'silver'
              : 'bronze';
    push(rawId, tier);
  });

  const heightMeters = heightStr
    ? Number.parseFloat(heightStr) || 2.0
    : pos === 'PG'
      ? 1.91
      : pos === 'C'
        ? 2.12
        : 2.01;
  const isBig = pos === 'C' || pos === 'PF';
  const isGuard = pos === 'PG' || pos === 'SG';

  // 2. 终结 Finishing (11)
  if (ratings.finishing >= 89 && ratings.athleticism >= 86) {
    push('posterizer', tierByStat((ratings.finishing + ratings.athleticism) / 2, 1));
  }
  if (ratings.finishing >= 84) {
    push('slasher', tierByStat(ratings.finishing));
  }
  if (isBig && ratings.finishing >= 85 && ratings.athleticism >= 80) {
    push('rise_up', tierByStat(ratings.finishing));
    push('aerial_wizard', tierByStat((ratings.finishing + ratings.athleticism) / 2 - 2));
  }
  if (isBig && ratings.finishing >= 88) {
    push('paint_prodigy', tierByStat(ratings.finishing));
    if (ovr >= 88) push('post_powerhouse', tierByStat(ratings.finishing, 1));
    if (ratings.finishing >= 90) push('hook_specialist', tierByStat(ratings.finishing - 3));
  }
  if (!isBig && ratings.finishing >= 84 && ratings.playmaking >= 78) {
    push('layup_mixmaster', tierByStat(ratings.finishing - 1));
  }
  if (isGuard && ratings.finishing >= 80 && ratings.shooting >= 82) {
    push('float_game', tierByStat((ratings.finishing + ratings.shooting) / 2 - 2));
  }
  if ((pos === 'SF' || pos === 'PF') && ratings.finishing >= 86 && ratings.shooting >= 84) {
    push('post_up_poet', tierByStat(ratings.finishing - 2));
  }
  if (ratings.shooting >= 86 && ratings.finishing >= 86 && ovr >= 88) {
    push('post_fade_phenom', tierByStat(ratings.shooting));
  }

  // 3. 投射 Shooting (5)
  if (ratings.shooting >= 91) {
    push('limitless_range', tierByStat(ratings.shooting, 1));
  }
  if (ratings.shooting >= 86) {
    push('deadeye', tierByStat(ratings.shooting));
  }
  if (ratings.shooting >= 85 && ratings.playmaking >= 79) {
    push('shifty_shooter', tierByStat((ratings.shooting + ratings.playmaking) / 2 + 1));
  }
  if (ratings.shooting >= 80) {
    push('set_shot', tierByStat(ratings.shooting - 1));
  }
  if (heightMeters <= 1.93 && ratings.shooting >= 85) {
    push('mini_marksman', tierByStat(ratings.shooting));
  }

  // 4. 组织 Playmaking (9)
  if (ratings.playmaking >= 87) {
    push('floor_general', tierByStat(ratings.playmaking, 1));
    push('versatile_visionary', tierByStat(ratings.playmaking));
    push('unpluckable', tierByStat(ratings.playmaking - 1));
  } else if (ratings.playmaking >= 81) {
    push('unpluckable', tierByStat(ratings.playmaking - 2));
  }
  if (ratings.playmaking >= 85 && ratings.athleticism >= 83) {
    push('handles_for_days', tierByStat((ratings.playmaking + ratings.athleticism) / 2));
    push('ankle_assassin', tierByStat((ratings.playmaking + ratings.athleticism) / 2 - 1));
    push('lightning_launch', tierByStat(ratings.athleticism));
  } else if (ratings.athleticism >= 87 && ratings.finishing >= 84) {
    push('lightning_launch', tierByStat(ratings.athleticism - 1));
  }
  if (ratings.playmaking >= 82 && ratings.finishing >= 84 && !isBig) {
    push('strong_handle', tierByStat((ratings.playmaking + ratings.finishing) / 2 - 2));
  }
  if (ratings.playmaking >= 86 && ovr >= 88) {
    push('bail_out', tierByStat(ratings.playmaking - 3));
  }
  if (isBig && ratings.rebounding >= 85 && ratings.playmaking >= 75) {
    push('break_starter', tierByStat((ratings.rebounding + ratings.playmaking) / 2));
  }

  // 5. 防守 Defense (10)
  if (ratings.defense >= 86 && isBig) {
    push('rim_protector', tierByStat(ratings.defense, 1));
    push('post_lockdown', tierByStat(ratings.defense - 1));
  }
  if (ratings.defense >= 84 && ratings.athleticism >= 84) {
    push('high_flying_denier', tierByStat((ratings.defense + ratings.athleticism) / 2 - 1));
  }
  if (ratings.defense >= 85 && !isBig) {
    push('lockdown', tierByStat(ratings.defense, 1));
    push('three_and_d', tierByStat(ratings.defense - 1));
    push('pick_dodger', tierByStat(ratings.defense - 2));
  } else if (ratings.defense >= 80 && !isBig) {
    push('three_and_d', tierByStat(ratings.defense - 2));
    if (ratings.athleticism >= 80) push('off_ball_pest', tierByStat(ratings.defense - 2));
  }
  if (ratings.defense >= 85 && isGuard) {
    push('glove', tierByStat(ratings.defense));
  }
  if (ratings.defense >= 83 && ratings.athleticism >= 81) {
    push('interceptor', tierByStat(ratings.defense - 1));
  }
  if (ratings.defense >= 85 && (pos === 'SF' || pos === 'PF' || pos === 'C')) {
    push('immovable_enforcer', tierByStat(ratings.defense - 1));
  }

  // 6. 篮板与全能 Rebounding & General (5)
  if (ratings.rebounding >= 85) {
    push('glass_cleaner', tierByStat(ratings.rebounding, 1));
    push('rebound_chaser', tierByStat(ratings.rebounding));
  } else if (ratings.rebounding >= 80 && isBig) {
    push('glass_cleaner', tierByStat(ratings.rebounding - 2));
  }
  if (isBig && ratings.rebounding >= 82 && ratings.defense >= 80) {
    push('brick_wall', tierByStat((ratings.rebounding + ratings.defense) / 2 - 1));
  }
  if (isBig && ratings.athleticism >= 82 && ratings.defense >= 83) {
    push('pogo_stick', tierByStat((ratings.athleticism + ratings.defense) / 2 - 2));
  }
  if (ratings.shooting >= 83 && ratings.athleticism >= 80 && !isBig) {
    push('slippery_off_ball', tierByStat(ratings.shooting - 3));
  }

  const maxBadges = ovr >= 95 ? 13 : ovr >= 90 ? 10 : ovr >= 85 ? 8 : ovr >= 80 ? 6 : 4;
  return result
    .sort((a, b) => BADGE_TIER_RANK[b.tier] - BADGE_TIER_RANK[a.tier])
    .slice(0, maxBadges);
}

import type { OffenseScheme } from '@/domain';

export type EraRuleBucketId =
  | 'magic-bird'
  | 'jordan-golden'
  | 'short-three'
  | 'deadball-iso'
  | 'handcheck-ban'
  | 'pace-space-revolution'
  | 'modern-apron';

export interface EraRuleChip {
  label: string;
  detail: string;
  tone: 'gold' | 'blue' | 'red' | 'green';
}

export interface EraRulesProfile {
  eraId: EraRuleBucketId;
  eraNameZh: string;
  startYear: number;
  seasonYear: number;
  seasonLabel: string;
  /** 是否允许外线手部接触防守（2004–05 赛季起全面禁止） */
  handCheckingAllowed: boolean;
  /** 是否执行非法防守规则（2001–02 赛季起联防正式合法化） */
  illegalDefenseRule: boolean;
  /** 是否处于 22 英尺缩短三分线窗口（1994–95 至 1996–97） */
  shortenedThreePointLine: boolean;
  /** 前场篮板二次进攻计时（2018–19 赛季起由 24 秒缩短为 14 秒） */
  orbShotClockSeconds: 14 | 24;
  /** 是否启用 7–10 名季后赛附加赛（2020–21 起常态化） */
  playInEnabled: boolean;
  /** 是否启用新版 CBA 双土豪线（2023–24 起实施） */
  doubleApronCba: boolean;
  /** 历史三分出手占比缩放系数（1.0 = 现代 2026–27 基准，0.34 = 1984 魔鸟时代） */
  threePointAttemptScale: number;
  /** 规则对三分命中率的直接修正（如 1994–97 短三分线 +2.2%） */
  threePointAccuracyBonus: number;
  /** 手部接触防守对外线投篮/突破的额外压制系数 */
  handCheckPerimeterDefBonus: number;
  /** 年代节奏偏移（影响快慢模拟场均回合与得分分布，如 1999–04 死球时代偏低分肉搏） */
  eraPaceShift: number;
  /** 当代最契合的主流进攻战术 */
  preferredSchemes: OffenseScheme[];
  /** 面向 UI 展示的精简规则徽标 */
  ruleChips: EraRuleChip[];
  /** 一句话时代战术综述 */
  summary: string;
}

export interface EraRuleMilestone {
  seasonYear: number;
  headline: string;
  detail: string;
}

/**
 * 依据赛季结束年份（如 1985 对应 1984–85 赛季，2016 对应 2015–16 赛季，2027 对应 2026–27 赛季）
 * 返回对标 NBA 2K MyNBA Eras 的完整时代规则画像与模拟引擎修正参数。
 */
export function getEraRulesProfile(seasonYear = 2027): EraRulesProfile {
  const sy = Math.max(1980, Math.round(seasonYear));
  const startYear = sy - 1;
  const seasonLabel = `${startYear}–${String(sy).slice(-2)}`;

  const handCheckingAllowed = sy <= 2004;
  const illegalDefenseRule = sy <= 2001;
  const shortenedThreePointLine = sy >= 1995 && sy <= 1997;
  const orbShotClockSeconds: 14 | 24 = sy >= 2019 ? 14 : 24;
  const playInEnabled = sy >= 2021;
  const doubleApronCba = sy >= 2024;

  // 真实 NBA 历年三分出手占比平滑演变曲线（1984 ~4% 3PA -> 1996 ~20% -> 2016 ~29% -> 2026 ~42%）
  let threePointAttemptScale = 1.0;
  if (sy <= 1987) threePointAttemptScale = 0.34;
  else if (sy <= 1994) threePointAttemptScale = 0.48;
  else if (sy <= 1997) threePointAttemptScale = 0.64; // 短三分线窗口三分骤增
  else if (sy <= 2004) threePointAttemptScale = 0.56; // 恢复标准线 + 死球单打时代
  else if (sy <= 2012) threePointAttemptScale = 0.72; // 禁手部接触 + 炮轰/挡拆兴起
  else if (sy <= 2017) threePointAttemptScale = 0.88; // 库里 73 胜三分革命
  else if (sy <= 2021) threePointAttemptScale = 0.96; // 魔球全面普及
  else threePointAttemptScale = 1.0;

  const threePointAccuracyBonus = shortenedThreePointLine
    ? 0.022
    : sy <= 1989
      ? -0.012
      : 0;
  const handCheckPerimeterDefBonus = handCheckingAllowed ? 0.016 : 0;

  let eraId: EraRuleBucketId;
  let eraNameZh: string;
  let eraPaceShift: number;
  let preferredSchemes: OffenseScheme[];
  let summary: string;

  if (sy <= 1989) {
    eraId = 'magic-bird';
    eraNameZh = '魔鸟争霸时代';
    eraPaceShift = 2.6;
    preferredSchemes = ['post-centric', 'motion', 'seven-seconds'];
    summary = '允许手部接触防守且严禁联防，节奏飞快但三分稀少，禁区背身与快攻反击主宰赛场。';
  } else if (sy <= 1994) {
    eraId = 'jordan-golden';
    eraNameZh = '乔丹黄金九零';
    eraPaceShift = -0.8;
    preferredSchemes = ['post-centric', 'motion', 'balanced'];
    summary = '非法防守强制一对一单防，超级外线与统治级中锋在肘区和中距离展开铁血肉搏。';
  } else if (sy <= 1997) {
    eraId = 'short-three';
    eraNameZh = '短三分线铁血纪元';
    eraPaceShift = -3.4;
    preferredSchemes = ['post-centric', 'motion', 'balanced'];
    summary = 'NBA 临时将三分线统一缩短至 22 英尺（6.71m），外线命中率飙升但整体回合偏慢、对抗凶狠。';
  } else if (sy <= 2004) {
    eraId = 'deadball-iso';
    eraNameZh = '死球单打时代';
    eraPaceShift = -5.6;
    preferredSchemes = ['post-centric', 'pick-and-roll', 'balanced'];
    summary =
      sy >= 2002
        ? '2001 年联防合法化叠加手部接触防守，全联盟进入史上防守强度最高、低比分单打肉搏时代。'
        : '三分线回调标准距离，手部接触与重型双塔盛行，半场阵地单打决定季后赛生死。';
  } else if (sy <= 2013) {
    eraId = 'handcheck-ban';
    eraNameZh = '禁手部接触 · 挡拆黄金期';
    eraPaceShift = -1.6;
    preferredSchemes = ['pick-and-roll', 'seven-seconds', 'motion'];
    summary = '2004 年起全面禁止外线手部接触防守，持球挡拆、突破造犯规与七秒快攻迎来大爆发。';
  } else if (sy <= 2022) {
    eraId = 'pace-space-revolution';
    eraNameZh = '三分空间革命时代';
    eraPaceShift = 1.2;
    preferredSchemes = ['pace-and-space', 'motion', 'pick-and-roll'];
    summary = '库里与五小空间彻底改写篮球几何学，三分出手占比跃升、无限换防与转换三分席卷联盟。';
  } else {
    eraId = 'modern-apron';
    eraNameZh = '现代双土豪线五外时代';
    eraPaceShift = 2.0;
    preferredSchemes = ['pace-and-space', 'motion', 'seven-seconds'];
    summary = '全员空间拉满与五外魔球成为标配，新版 CBA 双土豪线深度重塑争冠建队与交易博弈。';
  }

  const ruleChips: EraRuleChip[] = [
    handCheckingAllowed
      ? { label: '允许 Hand-Check', detail: '外线贴防施压更强，持球干拔更吃对抗', tone: 'red' }
      : { label: '禁手部接触', detail: '鼓励突破与挡拆外线持球进攻', tone: 'green' },
    illegalDefenseRule
      ? { label: '禁止联防 (非法防守)', detail: '强制人盯人，巨星低位/弧顶单打威慑极大', tone: 'gold' }
      : { label: '联防合法化', detail: '2-3 联防与协防轮转全面解锁', tone: 'blue' },
    ...(shortenedThreePointLine
      ? [{ label: '22ft 短三分线', detail: '1994–97 特殊规则：三分命中率显著上浮', tone: 'gold' as const }]
      : []),
    {
      label: `前场板 ${orbShotClockSeconds}s`,
      detail: orbShotClockSeconds === 14 ? '2018–19 新规：二次进攻提速至 14 秒' : '传统规则：抢下前场篮板回满 24 秒',
      tone: orbShotClockSeconds === 14 ? 'blue' : 'gold',
    },
    ...(doubleApronCba
      ? [{ label: 'CBA 双土豪线', detail: '2023 新版劳资协议，高薪豪门交易严控', tone: 'red' as const }]
      : playInEnabled
        ? [{ label: '附加赛启用', detail: '东西部第 7–10 名单败淘汰争夺季后赛门票', tone: 'blue' as const }]
        : [{ label: '经典 16 队季后赛', detail: '无附加赛与双土豪线，传统薪资体系', tone: 'gold' as const }]),
  ];

  return {
    eraId,
    eraNameZh,
    startYear,
    seasonYear: sy,
    seasonLabel,
    handCheckingAllowed,
    illegalDefenseRule,
    shortenedThreePointLine,
    orbShotClockSeconds,
    playInEnabled,
    doubleApronCba,
    threePointAttemptScale,
    threePointAccuracyBonus,
    handCheckPerimeterDefBonus,
    eraPaceShift,
    preferredSchemes,
    ruleChips,
    summary,
  };
}

const RULE_MILESTONES: Record<number, { headline: string; detail: string }> = {
  1995: {
    headline: '【联盟规则变革】NBA 正式将三分线缩短至统一 22 英尺！',
    detail: '为打破低比分铁血防守僵局，联盟本季启用 22 英尺短三分线，外线射手迎来命中率红利期。',
  },
  1998: {
    headline: '【联盟规则变革】三分线正式恢复至标准 23 英尺 9 英寸！',
    detail: '三年短三分线实验落幕，联盟回归标准三分线距离，内线低位与中距离单打重新主导进攻。',
  },
  2002: {
    headline: '【联盟规则变革】废除“非法防守”规则，区域联防正式合法化！',
    detail: 'NBA 同步引入防守三秒规则，2-3 联防与强侧协防轮转解禁，各队防守体系迎来大革新。',
  },
  2005: {
    headline: '【联盟规则变革】全面禁止外线 Hand-Checking（手部接触防守）！',
    detail: '联盟严厉打击外线手部阻挡犯规，突破型后卫、挡拆发起手与七秒跑轰战术迎来黄金时代。',
  },
  2019: {
    headline: '【联盟规则变革】前场篮板二次进攻时钟由 24 秒缩短至 14 秒！',
    detail: '进攻节奏再度提速，外线空间拉开与转换三分成为全联盟争冠标配。',
  },
  2021: {
    headline: '【联盟规则变革】季后赛附加赛（Play-In Tournament）正式常态化！',
    detail: '东西部第 7–10 名将通过附加赛争夺最后两个季后赛席位，常规赛末段卡位战空前惨烈。',
  },
  2024: {
    headline: '【联盟规则变革】新版 CBA 劳资协议生效，第二土豪线正式落地！',
    detail: '超级高薪球队将面临选秀权冻结、禁止薪资聚合打包与禁用中产特例等严苛限制。',
  },
};

/**
 * 在跨季推进时检测是否恰好踏入历史性 NBA 规则变革年份，自动生成 MyNBA Eras 风格的联盟大事件新闻。
 */
export function getRuleEvolutionMilestone(newSeasonYear: number): EraRuleMilestone | null {
  const hit = RULE_MILESTONES[newSeasonYear];
  if (!hit) return null;
  return {
    seasonYear: newSeasonYear,
    headline: hit.headline,
    detail: hit.detail,
  };
}

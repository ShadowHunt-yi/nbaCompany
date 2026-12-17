export type GameMode = 'simple' | 'pro';

export type Position = 'PG' | 'SG' | 'SF' | 'PF' | 'C';
export type Conference = 'East' | 'West';
export type Division =
  | 'Atlantic'
  | 'Central'
  | 'Southeast'
  | 'Northwest'
  | 'Pacific'
  | 'Southwest';

export type SeasonPhase =
  | 'PRESEASON'
  | 'REGULAR_SEASON'
  | 'PLAY_IN'
  | 'PLAYOFFS'
  | 'SEASON_REVIEW'
  | 'DRAFT_LOTTERY'
  | 'NBA_DRAFT'
  | 'OPTIONS_AND_QO'
  | 'MORATORIUM'
  | 'FREE_AGENCY';

export type BirdRights = 'full' | 'early' | 'non' | 'none';
export type PlayerRole = 'franchise' | 'starter' | 'sixth-man' | 'rotation' | 'prospect' | 'bench';
export type TeamDirection = 'contender' | 'playoff' | 'retool' | 'rebuild';
export type CapTier = 'under-cap' | 'over-cap' | 'luxury-tax' | 'first-apron' | 'second-apron';

export interface PlayerRatings {
  finishing: number;   // 终结
  shooting: number;    // 投射
  playmaking: number;  // 组织
  defense: number;     // 防守
  rebounding: number;  // 篮板
  athleticism: number; // 体能与球商
}

export type BadgeCategory = 'finishing' | 'shooting' | 'playmaking' | 'defense' | 'rebounding';
export type BadgeTier = 'bronze' | 'silver' | 'gold' | 'hof' | 'legend';

export interface PlayerTrait {
  id: string;
  name: string;
  englishName: string;
  category: BadgeCategory;
  tier: BadgeTier;
  summary: string;
  /** 在比赛引擎中的具体触发条件与数值收益说明（默认金牌口径） */
  triggerEffect: string;
  /** NBA 2K27 属性解锁门槛参考（铜/银/金/HOF/传奇） */
  unlockRequirement?: string;
  /** 按五阶梯分档精确展示引擎实战数值收益 */
  tierEffects?: Record<BadgeTier, string>;
}

export type HotZoneTemp = 'hot' | 'neutral' | 'cold';

export interface PlayerHotZones {
  rim: HotZoneTemp;          // 篮下油漆区
  midRange: HotZoneTemp;     // 中距离肘区
  leftCorner: HotZoneTemp;   // 左底角三分
  rightCorner: HotZoneTemp;  // 右底角三分
  topArc: HotZoneTemp;       // 弧顶/45度三分
}

export interface PlayerTendencies {
  drivePct: number;          // 突破攻框倾向 0-100
  threePtPct: number;        // 外线三分倾向 0-100
  passPct: number;           // 传导组织倾向 0-100
  drawFoulPct: number;       // 造犯规倾向 0-100
}

export type InjurySeverity = 'day-to-day' | 'minor' | 'moderate' | 'severe';

export interface PlayerInjury {
  type: string;              // 如 '右踝轻度扭伤' / '腿筋紧张' / '膝盖酸痛'
  severity: InjurySeverity;
  gamesRemaining: number;
  /** 带伤出战可否上场（仅 day-to-day 允许带伤出战但受属性折损） */
  playable: boolean;
  ovrPenalty: number;        // 带伤出战能力惩罚
}

export interface PlayerContract {
  currentSalary: number;        // 本季薪资（美元）
  yearsRemaining: number;       // 含本季剩余年限
  annualSalaries: number[];     // 逐年薪资列表
  playerOption?: boolean;       // 末年球员选项
  teamOption?: boolean;         // 末年球队选项
  birdRights: BirdRights;       // 鸟权状态
  noTradeClause?: boolean;      // 交易否决权 (NTC)
  tradeKickerPct?: number;      // 交易保证金百分比 (0-15)
  isRFA?: boolean;              // 合同期满是否为受限制自由球员
  isOneYearBirdConsent?: boolean; // 一年伯德条款隐性否决权
  signedRecently?: boolean;     // 新签约交易冷冻期内
  signedDate?: string;          // 签约日期（用于 30 天交易冷冻期解冻）
  acquiredViaTradeDate?: string; // 交易获得日期（CBA 60 天聚合锁：60 天内仅可单人转卖，禁打包聚合）
  isExtension?: boolean;        // 提前续约标记（休赛期续约跨季仍正常推进已打完的本季合同，区别于新签自由球员）
  capHold?: number;             // 自由球员占位金额
}

export interface PlayerSeasonStats {
  gp: number;
  mpg: number;
  ppg: number;
  rpg: number;
  apg: number;
  spg: number;
  bpg: number;
  fgPct: number;
  tpPct: number;
  ftPct: number;
  /** 累计真实投篮明细（用于精准计算赛季 FG%/3P%/FT% 与真实命中率 TS%） */
  totalPts?: number;
  totalFgm?: number;
  totalFga?: number;
  totalTpm?: number;
  totalTpa?: number;
  totalFtm?: number;
  totalFta?: number;
}

export type OffenseScheme =
  | 'pace-and-space'
  | 'motion'
  | 'pick-and-roll'
  | 'post-centric'
  | 'seven-seconds'
  | 'balanced';

export type DefenseScheme =
  | 'drop-coverage'
  | 'switch-everything'
  | 'blitz-pnr'
  | 'zone-2-3'
  | 'pack-paint';

export type OffenseFocus = 'balanced' | 'attack-paint' | 'shoot-threes' | 'feed-star';
export type DefenseFocus = 'balanced' | 'protect-paint' | 'run-off-three' | 'full-court-press';

export type TrainingFocus =
  | 'balanced'
  | 'shooting'
  | 'finishing'
  | 'playmaking'
  | 'defense'
  | 'rebounding'
  | 'athleticism';

export interface PlayoffSeriesGamePlan {
  rotationTightness: 'normal-9' | 'tight-8' | 'star-7';
  defensiveAdjustment: 'standard' | 'box-and-one' | 'switch-hunt' | 'pack-paint';
  paceAdjustment: 'normal' | 'grind-slow' | 'push-tempo';
}

export interface RetiredJerseyRecord {
  jersey: number;
  playerName: string;
  englishName?: string;
  year: number;
}

export interface AllTimePlayerLedgerEntry {
  playerId: string;
  name: string;
  englishName: string;
  teamId: string;
  pts: number;
  reb: number;
  ast: number;
  tpm: number;
  blk: number;
  active: boolean;
}

export interface Player {
  id: string;
  name: string;                 // 中文常用名
  englishName: string;          // 英文全名
  teamId: string;
  age: number;
  position: Position;
  secondaryPosition?: Position;
  archetype: string;            // 2K 球风模板，如 '全能持球大核' / '3D 锋线大闸'
  height: string;               // 如 2.06m
  weightKg: number;
  jersey: number;
  ovr: number;                  // 40-99
  pot: number;                  // 40-99
  durability: number;           // 耐操度 50-99（影响伤病概率与恢复速度）
  ratings: PlayerRatings;
  traits: PlayerTrait[];
  hotZones: PlayerHotZones;
  tendencies: PlayerTendencies;
  systemProficiency: Record<OffenseScheme, number>; // 对 6 大进攻体系的熟练度 55-99
  dynamicDuoWith?: string;      // 关联队友 Player.id
  dynamicDuoName?: string;      // 组合名称
  morale: number;               // 0-100
  fatigue: number;              // 累积疲劳值 0-100（0=满血充沛，100=极度透支）
  injury: PlayerInjury | null;  // 当前伤病状态（null=完全健康）
  role: PlayerRole;
  contract: PlayerContract;
  stats: PlayerSeasonStats;
  bio: string;
  draftYear?: number;
  draftPick?: number;
  /** 跨赛季生涯逐年数据归档 */
  careerHistory?: PlayerCareerSeason[];
  allStarAppearances?: number;
  allNbaSelections?: number;
  rings?: number;
  /** 交易货架标记（挂牌后可接收多队竞价，且对自家非卖品解锁可交易） */
  onTradeBlock?: boolean;
  /** 季中交易新加盟磨合倒计时（10 → 0 场，期间体系熟练度由 86% 线性爬坡回 100%） */
  integrationGamesLeft?: number;
  /** 年代版本标签（如 '2015–16' / '1991–92' / '2026–27'），直观区分同一球星在不同年代的属性与打法 */
  eraVersionTag?: string;
  /** 历史真实赛季统计基线与开源数据出处（FiveThirtyEight CC-BY 4.0 / NBA Stats） */
  historicalBaseline?: PlayerHistoricalBaseline;
  /** 专项养成训练方向（作用于休赛期定向属性增长与新徽章突破觉醒） */
  trainingFocus?: TrainingFocus;
  /** 是否下放发展联盟（G-League / 双向培养：确保 24 岁以下新秀获得稳定 30 分钟成长经验） */
  inGLeague?: boolean;
}

export interface PlayerHistoricalBaseline {
  seasonLabel: string;
  teamAbbr: string;
  age: number;
  gp: number;
  mpg: number;
  ppg: number;
  rpg: number;
  apg: number;
  tsPct: number;
  threePct: number;
  usgPct: number;
  raptorWar: number;
  dataSource: string;
}

export interface PlayerCareerSeason {
  seasonLabel: string;
  teamId: string;
  age: number;
  ovr: number;
  gp: number;
  ppg: number;
  rpg: number;
  apg: number;
  fgPct: number;
}

export type PickProtection = 'unprotected' | 'top-3' | 'top-5' | 'top-10' | 'lottery';

export interface DraftPick {
  id: string;
  year: number;
  round: 1 | 2;
  originalTeamId: string;
  ownerTeamId: string;
  protection: PickProtection;
  isSwap?: boolean;
  swapWithTeamId?: string;
  projectedSlot: number;        // 1-60 预测顺位
}

export interface TradeException {
  id: string;
  amount: number;
  expiresYear: number;
  sourceNote: string;
}

export interface TeamExceptions {
  fullMleRemaining: number;
  taxpayerMleRemaining: number;
  roomMleRemaining: number;
  baeAvailable: boolean;
  tpes: TradeException[];
}

export type CoachGrade = 'A+' | 'A' | 'A-' | 'B+' | 'B' | 'B-' | 'C+';

export interface TeamCoach {
  name: string;
  englishName: string;
  specialtyLabel: string;       // 如 '五外空间魔球教头' / '铁血换防大师'
  offenseGrade: CoachGrade;
  defenseGrade: CoachGrade;
  developmentGrade: CoachGrade;
  preferredOffense: OffenseScheme;
  preferredDefense: DefenseScheme;
  /** 战术契合时全队命中/防守效率额外增益 (0.01 - 0.03) */
  synergyBonus: number;
  philosophy: string;
}

export interface TeamStaff {
  headDoctor: {
    name: string;
    grade: CoachGrade;
    recoveryBonus: number;
    injuryReduction: number;
  };
  headScout: {
    name: string;
    grade: CoachGrade;
    scoutBoost: number;
  };
}

export interface MentorshipAssignment {
  id: string;
  mentorId: string;
  menteeId: string;
  targetBadgeId: string;
  progress: number;
}

export interface DefensiveMatchup {
  stopperId: string | null;
  doubleTeamStar: boolean;
}

export interface TeamTactics {
  offenseScheme: OffenseScheme;
  defenseScheme: DefenseScheme;
  offenseFocus: OffenseFocus;
  defenseFocus: DefenseFocus;
  pace: number;                 // 30-95
  /** 明确的首发五虎站位映射：PG/SG/SF/PF/C -> Player.id */
  startingLineup: Record<Position, string>;
  defensiveMatchup: DefensiveMatchup;
  rotationMinutes: Record<string, number>;
}

export interface TeamColors {
  primary: string;              // 暗底对比度校准后的球队主色
  secondary: string;            // 球队副色
  softTint: string;             // 半透明柔光底色
}

export type GmPersonality = 'win-now' | 'asset-hoarder' | 'star-hunter' | 'balanced';

export interface Team {
  id: string;                   // 如 'LAL', 'BOS'
  abbr: string;
  city: string;                 // 中文城市名
  name: string;                 // 中文队名
  englishName: string;          // 英文全名
  conference: Conference;
  division: Division;
  arena: string;
  championships: number;
  championshipYears: number[];
  colors: TeamColors;
  wins: number;
  losses: number;
  chemistry: number;            // 0-100
  gmTrust: number;              // 0-100
  direction: TeamDirection;
  /** AI 总经理性格原型（梭哈争冠 / 囤签重建 / 追星豪门 / 稳健均衡） */
  gmPersonality?: GmPersonality;
  /** 谈判耐心值（0–100，持续发垃圾报价会消耗耐心并触发冷静期） */
  tradePatience?: number;
  /** 谈判拉黑冷静期截止日期（YYYY-MM-DD） */
  tradeCooldownUntil?: string;
  hardCappedAtFirstApron: boolean;
  /** 第二土豪线硬帽标记（2023+ 双土豪线 CBA 下动用迷你中产 Taxpayer MLE 触发，休赛期跨季自动清零） */
  hardCappedAtSecondApron?: boolean;
  cashAvailable: number;        // 本季可用于交易的现金上限（如 $7,500,000）
  capHoldsTotal: number;
  /** 裁员延伸条款形成的不可放弃死钱（跨季按年递减，不可通过 Renounce Cap Hold 清除） */
  deadCapTotal?: number;
  deadCapSchedule?: number[];
  /** 球队每季教练/医疗/球探职员运营预算（美元） */
  staffBudget?: number;
  /** 上次执行全队理疗减负的日期（7 天冷却防无限连点） */
  lastRestDate?: string;
  exceptions: TeamExceptions;
  coach: TeamCoach;
  staff: TeamStaff;
  mentorships: MentorshipAssignment[];
  tactics: TeamTactics;
  franchiseSummary: string;
  retiredLegendNames: string[];
  /** 本档总经理亲手退役的功勋球衣号码（锁定该号不被新秀复用，并挂入 3D 球馆穹顶！） */
  retiredJerseys?: RetiredJerseyRecord[];
}

export type HistoricalEra =
  | '1950s-pioneers'
  | '1960s-dynasty'
  | '1970s-merger'
  | '1980s-showtime'
  | '1990s-golden'
  | '2000s-iso'
  | '2010s-pace'
  | '2020s-modern';

export interface HistoricalPlayer {
  id: string;
  name: string;
  englishName: string;
  era: HistoricalEra;
  activeYears: string;
  primaryTeamId: string;
  teamsPlayed: string[];
  position: Position;
  peakOvr: number;
  isNBA75: boolean;
  championships: number;
  mvps: number;
  fmvps: number;
  allStars: number;
  careerPpg: number;
  careerRpg: number;
  careerApg: number;
  ratings: PlayerRatings;
  signatureTraits: string[];
  accoladesSummary: string;
  scoutingBio: string;
}

export interface DraftProspect {
  id: string;
  name: string;
  englishName: string;
  age: number;
  position: Position;
  height: string;
  schoolOrTeam: string;
  projectedPick: number;
  scoutedPct: number;
  ovrRange: [number, number];
  potRange: [number, number];
  /** 隐藏真实即战力与潜力上限（球探考察逐级逼近真值，选秀入队时结算，制造真实水货/捡漏信息差） */
  trueOvr?: number;
  truePot?: number;
  archetype: string;
  strengths: string[];
  weaknesses: string[];
  comparison: string;
}

export interface ScheduledGame {
  id: string;
  date: string;
  homeTeamId: string;
  awayTeamId: string;
  status: 'final' | 'upcoming';
  homeScore?: number;
  awayScore?: number;
  note?: string;
  isBackToBack?: boolean;
}

export interface LeagueCapRules {
  seasonLabel: string;
  salaryCap: number;
  capFloor: number;
  luxuryTax: number;
  firstApron: number;
  secondApron: number;
  fullMle: number;
  taxpayerMle: number;
  roomMle: number;
  bae: number;
  maxCashPerSeason: number;
}

export interface PlayoffGameLog {
  gameId?: string;
  gameNo: number;
  homeTeamId: string;
  awayTeamId: string;
  homeScore: number;
  awayScore: number;
  mvpName: string;
  mvpLine: string;
}

export interface PlayoffSeries {
  id: string;
  round: 1 | 2 | 3 | 4;
  conference: 'East' | 'West' | 'Finals';
  higherSeedId: string;
  lowerSeedId: string;
  higherSeedRank: number;
  lowerSeedRank: number;
  higherWins: number;
  lowerWins: number;
  winnerId?: string;
  gameLogs?: PlayoffGameLog[];
  /** 季后赛 7 场系列赛玩家针对性棋局布置（缩减轮换 / 防守变阵 / 节奏压制） */
  userGamePlan?: PlayoffSeriesGamePlan;
  /** AI 对手主帅基于上一场 Box Score 生成的真实反制情报与临场应对 */
  aiCounterNote?: string;
  /** 系列赛全勤累积数据（用于真实评选系列赛/总决赛 MVP，杜绝单场爆发抢走 FMVP） */
  seriesPlayerStats?: Record<
    string,
    {
      name: string;
      teamId: string;
      games: number;
      pts: number;
      reb: number;
      ast: number;
      stl: number;
      blk: number;
    }
  >;
}

export interface PlayoffBracket {
  seasonYear: number;
  currentRound: 1 | 2 | 3 | 4;
  series: PlayoffSeries[];
  championId?: string;
  finalsMvpName?: string;
}

export interface SeasonAwards {
  seasonYear: number;
  mvp: { playerId: string; name: string; teamId: string; summary: string };
  dpoy: { playerId: string; name: string; teamId: string; summary: string };
  sixthMan: { playerId: string; name: string; teamId: string; summary: string };
  championTeamId?: string;
  finalsMvpName?: string;
}

export interface InboxMessage {
  id: string;
  date: string;
  category: 'medical' | 'morale' | 'trade-offer' | 'mentorship' | 'owner';
  title: string;
  body: string;
  read: boolean;
  resolved: boolean;
  relatedPlayerId?: string;
  suggestedTrade?: {
    partnerTeamId: string;
    userPlayerIds: string[];
    partnerPlayerIds: string[];
  };
  actions?: Array<{
    id: string;
    label: string;
    variant: 'gold' | 'secondary';
  }>;
}

export interface FreeAgentCandidate {
  id: string;
  name: string;
  englishName: string;
  position: Position;
  age: number;
  ovr: number;
  pot: number;
  archetype: string;
  askingSalary: number;
  yearsDesired: number;
  isRFA: boolean;
  formerTeamId?: string;
  /** 若来源是本联盟到期真实球员，保留其原 Player.id，签约后原样继承生涯履历/戒指/全明星/Duo */
  sourcePlayerId?: string;
  /** 若因拒绝合同选项已移出球队花名册，暂存其完整原始 Player 档案以便签约后零失忆还原 */
  archivedProfile?: Player;
  ratings: PlayerRatings;
  traitIds: string[];
  /** 若为 RFA，他队可能开出的待匹配报价单 */
  offerSheetFromTeamId?: string;
}

export interface PlayInResult {
  conference: 'East' | 'West';
  seed7TeamId: string;
  seed8TeamId: string;
  summary: string;
}

export interface LotteryEntry {
  pick: number;
  teamId: string;
  oddsPct: number;
  movedUp: number;
}

export interface LeagueNewsItem {
  id: string;
  date: string;
  category: 'ai-trade' | 'free-agency' | 'all-star' | 'record' | 'draft' | 'buyout' | 'retirement';
  headline: string;
  detail: string;
}

export interface RetiredLegendRecord {
  id: string;
  name: string;
  englishName: string;
  retiredYear: number;
  primaryTeamId: string;
  jerseyRetired: number;
  position: Position;
  peakOvr: number;
  rings: number;
  allStars: number;
  allNba: number;
  careerPpg: number;
  careerRpg: number;
  careerApg: number;
  seasonsPlayed: number;
}

export interface LeagueRecords {
  singleGamePts: { playerName: string; teamId: string; value: number; date: string };
  singleGameReb: { playerName: string; teamId: string; value: number; date: string };
  singleGameAst: { playerName: string; teamId: string; value: number; date: string };
  seasonPpg: { playerName: string; teamId: string; value: number; seasonLabel: string };
}

export interface AllNbaRoster {
  firstTeam: Array<{ playerId: string; name: string; teamId: string; position: Position; ovr: number; summary: string }>;
  secondTeam: Array<{ playerId: string; name: string; teamId: string; position: Position; ovr: number; summary: string }>;
  thirdTeam: Array<{ playerId: string; name: string; teamId: string; position: Position; ovr: number; summary: string }>;
}

export interface AllStarRosters {
  seasonLabel: string;
  east: Array<{ playerId: string; name: string; teamId: string; ovr: number; ppg: number }>;
  west: Array<{ playerId: string; name: string; teamId: string; ovr: number; ppg: number }>;
}

export interface DraftRoomPickLog {
  pickNumber: number;
  round?: 1 | 2;
  teamId: string;
  prospectName: string;
  position: Position;
  ovr: number;
  pot: number;
  isUserPick: boolean;
}

export interface DraftRoomState {
  seasonYear: number;
  /** 两轮 60 顺位（1–30 首轮 + 31–60 次轮）持有球队 ID 顺序 */
  orderTeamIds: string[];
  /** 两轮 60 顺位对应的原始归属球队 ID（用于与 league.picks 双向精确同步） */
  orderOriginalTeamIds?: string[];
  /** 两轮 60 顺位绑定的 league.picks 选秀权 ID（空串表示兜底签） */
  orderPickIds?: string[];
  currentPickIndex: number;
  availableProspects: DraftProspect[];
  draftedLog: DraftRoomPickLog[];
  completed: boolean;
  /** 选秀夜已完成的跳签交易次数（防无限向下交易刷次轮签） */
  tradeCount?: number;
  /** 选秀权保护条款/互换权在乐透后真实触发/兑现的播报记录 */
  protectionAlerts?: string[];
}

export interface OwnerGoal {
  id: string;
  title: string;
  description: string;
  type: 'wins' | 'playoffs' | 'conf-finals' | 'champion' | 'under-tax';
  targetValue: number;
  rewardTrust: number;
  penaltyTrust: number;
  status: 'active' | 'achieved' | 'failed';
}

export interface SimWeekRecap {
  dateRange: string;
  gamesPlayed: number;
  wins: number;
  losses: number;
  highlights: string[];
  injuries: string[];
  aiTrades: string[];
}

export interface ContractOptionItem {
  playerId: string;
  playerName: string;
  teamId: string;
  optionType: 'team' | 'player';
  salary: number;
  ovr: number;
  age: number;
  resolved: boolean;
  decision?: 'exercised' | 'declined';
}

export interface BuyoutCandidate {
  id: string;
  name: string;
  englishName: string;
  position: Position;
  age: number;
  ovr: number;
  pot: number;
  archetype: string;
  waivedByTeamId: string;
  ratings: PlayerRatings;
  traitIds: string[];
}

export interface ScenarioMeta {
  kind: 'modern' | 'era' | 'custom-year' | 'random-universe' | 'fantasy-legends';
  label: string;
  startYear: number;
  seed?: number;
  description: string;
}

export interface LeagueState {
  seasonYear: number;
  currentDate: string;
  phase: SeasonPhase;
  tradeDeadlineDate: string;
  userTeamId: string;
  capRules: LeagueCapRules;
  teams: Record<string, Team>;
  players: Record<string, Player>;
  picks: DraftPick[];
  prospects: DraftProspect[];
  schedule: ScheduledGame[];
  playInResults: PlayInResult[];
  playoffs: PlayoffBracket | null;
  lotteryResults: LotteryEntry[];
  freeAgents: FreeAgentCandidate[];
  latestAwards: SeasonAwards | null;
  inbox: InboxMessage[];
  leagueNews: LeagueNewsItem[];
  hallOfFame: RetiredLegendRecord[];
  records: LeagueRecords;
  /** 全联盟历史总榜累计账本（常规赛逐场实时累加，驱动历史得分/篮板/助攻/三分/盖帽总榜追逐！） */
  allTimeCareerStats?: Record<string, AllTimePlayerLedgerEntry>;
  allStarRosters: AllStarRosters | null;
  allNbaTeams: AllNbaRoster | null;
  draftRoom: DraftRoomState | null;
  pendingOptions: ContractOptionItem[];
  buyoutPool: BuyoutCandidate[];
  /** 本赛季买断市场是否已开放（每季限生成一次，杜绝签空后无限重生克隆） */
  buyoutMarketOpened?: boolean;
  isFantasyLegendsMode?: boolean;
  scenarioMeta?: ScenarioMeta;
  /** 玩家在建档向导中签署的总经理姓名与王朝档名 */
  gmName?: string;
  saveSlotName?: string;
  /** 本赛季剩余球探考察点数（每赛季重置为 12 点，防止无限免费点满全部新秀） */
  scoutingPoints?: number;
  /** 本赛季乐透是否已完成（锁定防反复重抽） */
  lotteryCompleted?: boolean;
  /** GM 是否因信任度跌破底线被董事会解雇 */
  gmFired?: boolean;
  /** 解雇后愿意聘请玩家东山再起的 3 支求贤球队 ID */
  jobOffers?: string[];
  ownerGoals: OwnerGoal[];
  lastWeekRecap: SimWeekRecap | null;
  dynastyHistory: Array<{
    seasonYear: number;
    championTeamId: string;
    championName: string;
    finalsMvp: string;
    mvpName: string;
    userRecord: string;
  }>;
}

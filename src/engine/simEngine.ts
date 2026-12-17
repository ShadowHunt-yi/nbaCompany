import type { BadgeTier, DefenseScheme, Player, PlayerInjury, Team } from '@/domain';
import {
  BADGE_TIER_MULTIPLIER,
  BADGE_TIER_RANK,
  resolveCanonicalBadgeId,
} from '@/data/cbaConstants';
import {
  classifyShotZone14,
  courtToWorldX,
  courtToWorldZ,
  distanceToHoopMeters,
  sampleShotPoint,
  type ShotZone14Id,
} from './courtGeometry';
import {
  evaluateLineupTactics,
  evaluateMatchupCounter,
  evaluateTeamPower,
  type LineupTacticsReport,
} from './tacticsFit';
import { getEraRulesProfile } from './eraRules';

export type SimPlayType =
  | 'three-make'
  | 'three-miss'
  | 'dunk'
  | 'layup-make'
  | 'mid-make'
  | 'two-miss'
  | 'free-throws'
  | 'turnover'
  | 'block'
  | 'steal'
  | 'injury';

export type SimTransitionType =
  | 'tipoff'
  | 'after-make'
  | 'after-dreb'
  | 'after-oreb'
  | 'after-steal'
  | 'after-block'
  | 'after-tov';

/** 权威 NBA 死球停表与裁判执裁类型（仅死球窗口允许换人与裁判鸣哨交球，彻底杜绝活球瞬移！） */
export type SimDeadBallType =
  | 'tipoff'
  | 'ot-tipoff'
  | 'quarter-start'
  | 'official-timeout'
  | 'user-timeout'
  | 'after-tov'
  | 'after-foul-ft'
  | 'after-injury';

export type SimPlayCall =
  | 'fast-break'
  | 'second-chance'
  | 'pick-and-roll'
  | 'five-out-motion'
  | 'horns-set'
  | 'iso-drive'
  | 'post-up'
  | 'free-throws';

export interface SimOnCourtPlayer {
  id: string;
  name: string;
  englishName?: string;
  jersey: number;
  pos: string;
}

export type SimTacticalBeatType =
  | 'screen-switch'
  | 'swing-pass'
  | 'drive-kick'
  | 'fastbreak-split'
  | 'post-entry'
  | 'pin-down';

export interface SimTacticalBeat {
  type: SimTacticalBeatType;
  fromPlayerId: string;
  toPlayerId: string;
  helperPlayerId?: string;
  fromX: number;
  fromY: number;
  toX: number;
  toY: number;
  label: string;
}

export interface SimSubstitution {
  teamId: string;
  outPlayer: SimOnCourtPlayer;
  inPlayer: SimOnCourtPlayer;
  reason: 'rotation' | 'foul-trouble' | 'foul-out' | 'injury' | 'clutch' | 'quarter-start';
}

export type SimShotStyle =
  | 'catch-and-shoot'
  | 'stepback'
  | 'pullup'
  | 'fadeaway'
  | 'floater'
  | 'layup'
  | 'eurostep'
  | 'reverse-layup'
  | 'alley-oop'
  | 'poster-dunk'
  | 'post-hook'
  | 'putback';

export interface TriggeredBadgeTag {
  id: string;
  name: string;
  tier: BadgeTier;
}

export interface ActiveTakeoverBadge {
  playerId: string;
  name: string;
  teamId: string;
  label: string;
  category: 'shooting' | 'finishing' | 'playmaking' | 'defense';
  remaining: number;
}

export interface PlayerBoxLine {
  playerId: string;
  name: string;
  jersey: number;
  position: string;
  teamId: string;
  minutesPlayed: number;
  endStamina: number;
  pts: number;
  reb: number;
  ast: number;
  stl: number;
  blk: number;
  fgm: number;
  fga: number;
  tpm: number;
  tpa: number;
  ftm: number;
  fta: number;
  /** 个人犯规次数（6 犯毕业，受 ZenGM 犯规麻烦保护轮换调度） */
  pf?: number;
}

export interface SimPossessionEvent {
  index: number;
  quarter: number; // 1-4, 5=OT
  clockStr: string;
  secondsRemaining: number;
  offenseTeamId: string;
  defenseTeamId: string;
  type: SimPlayType;
  points: number;
  actorId: string;
  actorName: string;
  actorJersey: number;
  assistName?: string;
  assistPlayerId?: string;
  reboundPlayerId?: string;
  stealPlayerId?: string;
  blockPlayerId?: string;
  ftMade?: number;
  ftAttempted?: number;
  /** 逐罚精确命中明细（[第1罚, 第2罚]），驱动 3D 渲染真实的两次独立罚球 + 末罚偏出抢板 */
  ftResults?: [0 | 1, 0 | 1];
  elapsedSeconds?: number;
  onCourtIds?: string[];
  homeOnCourt?: SimOnCourtPlayer[];
  awayOnCourt?: SimOnCourtPlayer[];
  /** 本回合死球/节间发生的真实换人记录（供 3D 替补席登场动画与播报流换人横幅渲染） */
  substitutions?: SimSubstitution[];
  staminaSnapshot?: Record<string, number>;
  defenderId?: string;
  defenderName?: string;
  ballHandlerId?: string;
  screenerId?: string;
  transitionType?: SimTransitionType;
  transitionTriggerPlayerId?: string;
  /** 若本回合起始前发生 NBA 死球停表，标明官方死球原因以驱动 20Hz 裁判吹哨、跳球、换人示意与边线交球 */
  deadBallType?: SimDeadBallType;
  playCall?: SimPlayCall;
  /** 防守方当前执行的真实防守体系（驱动 3D 挡拆换防 / 沉退护筐 / 延误夹击 / 2-3联防 / 收缩禁区） */
  defenseScheme?: DefenseScheme;
  /** 回合内多拍战术脚本（确定性生成、零额外 rand()，驱动 3D 连续传球转移 / 挡拆反应 / 无球掩护 / 快攻推进） */
  tacticalScript?: SimTacticalBeat[];
  /** 精细化投篮/终结动作风格（驱动 3D 后撤步/欧洲步/空接/抛投/翻身后仰/补扣等差异化动画） */
  shotStyle?: SimShotStyle;
  /** NBA 14 标准投篮分区（与 3D 地板画线、热区图与双引擎审计日志严格 1:1 统一） */
  shotZone14?: ShotZone14Id;
  /** 模拟引擎权威出手距篮筐距离（米） */
  shotDistMeters?: number;
  /** 是否为篮下合理冲撞区终结（上篮/扣篮/补篮/篮下封盖），用于严格锁定 3D 必须突至篮下才可起跳！ */
  isRimAttempt?: boolean;
  /** 当前回合执行者的实时累计数据快照（用于双引擎逐时刻可审计日志） */
  actorBoxSnapshot?: {
    pts: number;
    reb: number;
    ast: number;
    stl: number;
    blk: number;
    fgm: number;
    fga: number;
    tpm: number;
    tpa: number;
    pf: number;
  };
  preHomeScore?: number;
  preAwayScore?: number;
  liveSetupText?: string;
  /** Hawkes 互激势头值：[-100..+100]，正值主队起势，负值客队起势 */
  momentum?: number;
  /** 当前连续得分攻击波所属球队与分差（例如 BOS 10-0 RUN） */
  runTeamId?: string;
  runPoints?: number;
  /** 本节团队犯规与 BONUS 罚球奖励状态 */
  homeQuarterFouls?: number;
  awayQuarterFouls?: number;
  homeInBonus?: boolean;
  awayInBonus?: boolean;
  foulPlayerId?: string;
  foulPlayerName?: string;
  foulCountAfter?: number;
  fouledOutPlayerId?: string;
  reboundType?: 'offensive' | 'defensive';
  rebounderName?: string;
  /** 进攻计时器起点（24s / 前场板 14s）与出手剩余秒数 */
  shotClockStart?: 24 | 14;
  shotClockRemaining?: number;
  /** 当前场上激活的 NBA 2K27 Takeover 统治模式球员 */
  activeTakeovers?: ActiveTakeoverBadge[];
  /** 模拟引擎权威空间锚点（0..100 球场坐标系，彻底打通模拟引擎与 3D 动画引擎的空间因果联动！） */
  startCourtX?: number;
  startCourtY?: number;
  /** 转换/发球出球接应点（严格保证前向推进，永不前场往后场回传！） */
  outletCourtX?: number;
  outletCourtY?: number;
  /** 本回合结束时球的真实物理落点（篮板落点 / 抢断反击推进点 / 命中底线），严格流入下一回合起点 */
  endCourtX?: number;
  endCourtY?: number;
  courtX: number;
  courtY: number;
  homeScore: number;
  awayScore: number;
  homeWinProb: number;
  homeAvgStamina: number;
  awayAvgStamina: number;
  triggeredBadges: TriggeredBadgeTag[];
  isHighlight: boolean;
  commentary: string;
}

export interface GameInjuryReport {
  playerId: string;
  playerName: string;
  teamId: string;
  injury: PlayerInjury;
}

export interface FullGameSimulation {
  gameId: string;
  homeTeamId: string;
  awayTeamId: string;
  homeScore: number;
  awayScore: number;
  quarterScores: {
    home: number[];
    away: number[];
  };
  events: SimPossessionEvent[];
  finalBoxScore: Record<string, PlayerBoxLine>;
  mvp: PlayerBoxLine;
  homeTacticsReport: LineupTacticsReport;
  awayTacticsReport: LineupTacticsReport;
  matchupSummary: string;
  /** 赛后持久疲劳值更新（直接写回 LeagueState） */
  fatigueUpdates: Record<string, number>;
  /** 比赛中产生的新伤病事件 */
  newInjuries: GameInjuryReport[];
  /** 锁定单场手感波动，防止 SimCast 暂停重算时 S/L 刷手感 */
  homeNightVariance: number;
  awayNightVariance: number;
}

function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Box-Muller 标准正态采样（截断在 ±2.2σ），用于贴合真实 NBA 单场手感高斯波动 */
function gaussianRand(rand: () => number): number {
  const u1 = Math.max(1e-6, rand());
  const u2 = rand();
  const z = Math.sqrt(-2 * Math.log(u1)) * Math.cos(2 * Math.PI * u2);
  return Math.max(-2.2, Math.min(2.2, z));
}

function getTakeoverProfile(p: Player): {
  label: string;
  category: ActiveTakeoverBadge['category'];
} {
  const { shooting, finishing, playmaking, defense } = p.ratings;
  if (shooting >= finishing && shooting >= playmaking && shooting >= defense) {
    return { label: '🎯 射术大师', category: 'shooting' };
  }
  if (finishing >= playmaking && finishing >= defense) {
    return { label: '⚡ 禁区统治', category: 'finishing' };
  }
  if (playmaking >= defense) {
    return { label: '🧠 球场大脑', category: 'playmaking' };
  }
  return { label: '🛡️ 铁血锁防', category: 'defense' };
}

function formatClock(seconds: number): string {
  const clamped = Math.max(0, Math.floor(seconds));
  const m = Math.floor(clamped / 60);
  const s = clamped % 60;
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}

function pickWeighted<T>(items: T[], weights: number[], rand: () => number): T {
  const total = weights.reduce((a, b) => a + b, 0);
  let r = rand() * total;
  for (let i = 0; i < items.length; i++) {
    r -= weights[i];
    if (r <= 0) return items[i];
  }
  return items[items.length - 1];
}

function getBadgeBonus(
  player: Player,
  badgeId: string,
  baseBonus: number,
  triggered?: TriggeredBadgeTag[]
): number {
  const canonicalTarget = resolveCanonicalBadgeId(badgeId);
  const found = player.traits.find((t) => resolveCanonicalBadgeId(t.id) === canonicalTarget);
  if (!found) return 0;
  const scaled = baseBonus * BADGE_TIER_MULTIPLIER[found.tier];
  if (triggered && !triggered.some((b) => b.id === found.id)) {
    triggered.push({ id: found.id, name: found.name, tier: found.tier });
  }
  return scaled;
}

function computeWinProb(
  homeScore: number,
  awayScore: number,
  quarter: number,
  secondsRemaining: number,
  homeEdge: number
): number {
  const totalSecLeft =
    quarter <= 4 ? (4 - quarter) * 720 + secondsRemaining : secondsRemaining;
  const diff = homeScore - awayScore + homeEdge * (totalSecLeft / 2880);
  const scale = Math.max(2.6, Math.sqrt(Math.max(12, totalSecLeft) / 22));
  const prob = 1 / (1 + Math.exp(-diff / scale));
  return Math.round(Math.max(2, Math.min(98, prob * 100)));
}

const POSSIBLE_INJURIES: Array<{
  type: string;
  severity: PlayerInjury['severity'];
  games: number;
  playable: boolean;
  ovrPenalty: number;
}> = [
  { type: '脚踝轻度扭伤', severity: 'day-to-day', games: 2, playable: true, ovrPenalty: 4 },
  { type: '膝盖撞伤酸痛', severity: 'day-to-day', games: 2, playable: true, ovrPenalty: 3 },
  { type: '右腿筋轻度拉伤', severity: 'minor', games: 4, playable: false, ovrPenalty: 0 },
  { type: '小腿肌肉紧张', severity: 'minor', games: 3, playable: false, ovrPenalty: 0 },
  { type: '肩部挫伤', severity: 'moderate', games: 6, playable: false, ovrPenalty: 0 },
];

export interface SimCheckpoint {
  quarter: number;
  secondsRemaining: number;
  homeScore: number;
  awayScore: number;
  quarterScores: { home: number[]; away: number[] };
  pastEvents: SimPossessionEvent[];
  boxSoFar: Record<string, PlayerBoxLine>;
  staminaSoFar: Record<string, number>;
  /** 可选：精确逐人累计出场秒数，防止暂停重算时 <30s 出场被四舍五入清零丢数据 */
  secondsPlayedSoFar?: Record<string, number>;
  homeNightVariance?: number;
  awayNightVariance?: number;
  /** 上半场已受伤离场的球员 ID 与伤病报告，防止叫暂停后满血复活或抹除伤病 */
  injuredInGameIds?: string[];
  pastInjuries?: GameInjuryReport[];
  /** 暂停时的 Hawkes 势头快照与「叫暂停止血」衰减开关（打断对手 70% 攻击波势头） */
  momentumSoFar?: number;
  dampenMomentumOnTimeout?: boolean;
  /** 暂停后下一回合专项 ATO 战术画板（生效 1 次后自动消费） */
  atoPlayCall?: 'auto' | 'iso-star' | 'pnr-mismatch' | 'elevator-three' | 'post-seal';
  atoTeamId?: string;
  /** 末节落后战术犯规模式（防守方最后 90 秒内落后 1–9 分时立刻故意犯规冻结停表） */
  intentionalFoulTeamId?: string;
}

export interface SimulateFullGameOptions {
  /** 为 true 时跳过逐回合 SimPossessionEvent/解说/战术脚本构造，保持比分、Box Score、伤病、体能与手感 100% 一致 */
  skipEvents?: boolean;
}

/**
 * NBA 2K27 深度回合模拟引擎：
 * 整合主教练体系 × 首发站位适配 × 空间指数 × 攻防克制矩阵 × 2K 四级徽章 × 进攻热区 × 实时体能疲劳 × 伤病系统
 * 支持传入 checkpoint，在 SimCast 叫暂停修改战术/包夹/锁防后，从当前比分与时间点实时重算剩余回合！
 */
export function simulateFullGame(
  gameId: string,
  homeTeam: Team,
  awayTeam: Team,
  homeRoster: Player[],
  awayRoster: Player[],
  seed: number,
  checkpoint?: SimCheckpoint,
  seasonYear = 2027,
  options?: SimulateFullGameOptions
): FullGameSimulation {
  const skipEvents = Boolean(options?.skipEvents);
  const rand = mulberry32(seed);
  const eraRules = getEraRulesProfile(seasonYear);

  const homeTacticsReport = evaluateLineupTactics(homeTeam, homeRoster);
  const awayTacticsReport = evaluateLineupTactics(awayTeam, awayRoster);
  const homeOffCounter = evaluateMatchupCounter(homeTeam, awayTeam);
  const awayOffCounter = evaluateMatchupCounter(awayTeam, homeTeam);

  // 构建可出战阵容（伤停不可出战与下放 G-League 球员自动剔除，同时保留第 11–18 人 deepBench 应对极端犯满/伤停）
  const buildActiveRotation = (roster: Player[], report: LineupTacticsReport, team: Team) => {
    const starterIds = new Set(report.starters.map((s) => s.player?.id).filter(Boolean));
    const starters = report.starters.map((s) => s.player).filter((p): p is Player => Boolean(p));
    const healthyBenchSorted = roster
      .filter((p) => !starterIds.has(p.id) && !p.inGLeague && (!p.injury || p.injury.playable))
      .sort(
        (a, b) =>
          (team.tactics.rotationMinutes[b.id] ?? 0) - (team.tactics.rotationMinutes[a.id] ?? 0) ||
          b.ovr - a.ovr
      );
    const emergencyGLeague = roster
      .filter((p) => !starterIds.has(p.id) && p.inGLeague && (!p.injury || p.injury.playable))
      .sort((a, b) => b.ovr - a.ovr);
    const bench = healthyBenchSorted.slice(0, 5);
    const deepBench = [...healthyBenchSorted.slice(5), ...emergencyGLeague];
    const all = [...starters, ...bench];
    const fullPool = [...all, ...deepBench];
    return { starters, bench, deepBench, all, fullPool };
  };

  const homeRot = buildActiveRotation(homeRoster, homeTacticsReport, homeTeam);
  const awayRot = buildActiveRotation(awayRoster, awayTacticsReport, awayTeam);

  // 极端边界保护：任一球队完全无可用球员时安全返回空比赛快照，绝不抛出 TypeError
  if (homeRot.fullPool.length === 0 || awayRot.fullPool.length === 0) {
    const fallbackMvp: PlayerBoxLine = {
      playerId: 'none',
      name: homeTeam.name,
      jersey: 0,
      position: 'PG',
      teamId: homeTeam.id,
      minutesPlayed: 0,
      endStamina: 100,
      pts: 0,
      reb: 0,
      ast: 0,
      stl: 0,
      blk: 0,
      fgm: 0,
      fga: 0,
      tpm: 0,
      tpa: 0,
      ftm: 0,
      fta: 0,
      pf: 0,
    };
    return {
      gameId,
      homeTeamId: homeTeam.id,
      awayTeamId: awayTeam.id,
      homeScore: checkpoint?.homeScore ?? 0,
      awayScore: checkpoint?.awayScore ?? 0,
      quarterScores: checkpoint?.quarterScores ?? { home: [0, 0, 0, 0], away: [0, 0, 0, 0] },
      events: checkpoint?.pastEvents ?? [],
      finalBoxScore: checkpoint?.boxSoFar ?? {},
      mvp: fallbackMvp,
      homeTacticsReport,
      awayTacticsReport,
      matchupSummary: homeOffCounter.summary,
      fatigueUpdates: {},
      newInjuries: checkpoint?.pastInjuries ?? [],
      homeNightVariance: checkpoint?.homeNightVariance ?? 0,
      awayNightVariance: checkpoint?.awayNightVariance ?? 0,
    };
  }

  // 实时体能池（受赛前累积疲劳值直接影响；暂停重算时完整继承已产生的本场伤病，杜绝 S/L 消伤！）
  const staminaMap: Record<string, number> = {};
  const minutesSecMap: Record<string, number> = {};
  const foulsMap: Record<string, number> = {};
  const takeoverMeter: Record<string, number> = {};
  const takeoverLeft: Record<string, number> = {};
  const coldStreak: Record<string, number> = {};
  const injuredInGame = new Set<string>(checkpoint?.injuredInGameIds ?? []);
  const newInjuries: GameInjuryReport[] = [...(checkpoint?.pastInjuries ?? [])];

  const box: Record<string, PlayerBoxLine> = {};
  const ensureBoxEntry = (p: Player) => {
    if (box[p.id]) return;
    box[p.id] = {
      playerId: p.id,
      name: p.name,
      jersey: p.jersey,
      position: p.position,
      teamId: p.teamId,
      minutesPlayed: 0,
      endStamina: staminaMap[p.id] ?? 80,
      pts: 0,
      reb: 0,
      ast: 0,
      stl: 0,
      blk: 0,
      fgm: 0,
      fga: 0,
      tpm: 0,
      tpa: 0,
      ftm: 0,
      fta: 0,
      pf: foulsMap[p.id] ?? 0,
    };
  };

  // 完整保留断点前已经出战并有数据记录的所有球员（即便暂停换阵后不再位于前 10 轮换，也绝不抹除其前几节得分与统计！）
  if (checkpoint?.boxSoFar) {
    for (const [pid, prevLine] of Object.entries(checkpoint.boxSoFar)) {
      box[pid] = { ...prevLine, pf: prevLine.pf ?? 0 };
      minutesSecMap[pid] =
        checkpoint.secondsPlayedSoFar?.[pid] ?? (prevLine.minutesPlayed ?? 0) * 60;
      staminaMap[pid] = checkpoint.staminaSoFar[pid] ?? prevLine.endStamina ?? 78;
      foulsMap[pid] = prevLine.pf ?? 0;
    }
  }
  for (const p of [...homeRot.fullPool, ...awayRot.fullPool]) {
    staminaMap[p.id] =
      checkpoint?.staminaSoFar[p.id] ?? staminaMap[p.id] ?? Math.max(52, Math.round(100 - p.fatigue * 0.48));
    minutesSecMap[p.id] =
      checkpoint?.secondsPlayedSoFar?.[p.id] ??
      (checkpoint?.boxSoFar[p.id]?.minutesPlayed ?? 0) * 60;
    foulsMap[p.id] = checkpoint?.boxSoFar[p.id]?.pf ?? foulsMap[p.id] ?? 0;
    takeoverMeter[p.id] = 0;
    takeoverLeft[p.id] = 0;
    coldStreak[p.id] = 0;
  }
  for (const p of [...homeRot.all, ...awayRot.all]) {
    const prevLine = checkpoint?.boxSoFar[p.id];
    box[p.id] = prevLine
      ? { ...prevLine, pf: prevLine.pf ?? foulsMap[p.id] }
      : {
          playerId: p.id,
          name: p.name,
          jersey: p.jersey,
          position: p.position,
          teamId: p.teamId,
          minutesPlayed: 0,
          endStamina: staminaMap[p.id],
          pts: 0,
          reb: 0,
          ast: 0,
          stl: 0,
          blk: 0,
          fgm: 0,
          fga: 0,
          tpm: 0,
          tpa: 0,
          ftm: 0,
          fta: 0,
          pf: 0,
        };
  }

  // Hawkes 互激势头（+100 主队爆发 / -100 客队爆发）：叫暂停可立即打断 70% 对手势头！
  const lastCheckpointEvent =
    checkpoint && checkpoint.pastEvents.length > 0
      ? checkpoint.pastEvents[checkpoint.pastEvents.length - 1]
      : undefined;
  let momentum = checkpoint?.momentumSoFar ?? lastCheckpointEvent?.momentum ?? 0;
  if (checkpoint?.dampenMomentumOnTimeout) {
    momentum = Math.round(momentum * 0.3);
  }
  let runTeamId: string | undefined = lastCheckpointEvent?.runTeamId;
  let runPoints = lastCheckpointEvent?.runPoints ?? 0;
  if (lastCheckpointEvent?.activeTakeovers) {
    for (const tk of lastCheckpointEvent.activeTakeovers) {
      takeoverLeft[tk.playerId] = tk.remaining;
    }
  }

  const getTeamBaseBoost = (team: Team, lineup: Player[], report: LineupTacticsReport) => {
    const chemBoost = (team.chemistry - 75) * 0.0008;
    const hasDuo = lineup.some(
      (p) => p.dynamicDuoWith && lineup.some((t) => t.id === p.dynamicDuoWith)
    );
    const duoBoost = hasDuo ? 0.01 : 0;
    const avgMorale = lineup.reduce((s, p) => s + p.morale, 0) / Math.max(1, lineup.length);
    const moraleBoost = (avgMorale - 75) * 0.00045;
    return chemBoost + duoBoost + moraleBoost + report.offenseEffMod * 0.72;
  };

  // 校准单场高斯手感波动（独立于体系系数直接注入命中率，σ = 0.048 精准对应真实 NBA 球队单场 ±4.8% eFG% 波动，强队对弱队胜率稳落 65–82%！）
  const homeNightVariance = checkpoint?.homeNightVariance ?? gaussianRand(rand) * 0.048;
  const awayNightVariance = checkpoint?.awayNightVariance ?? gaussianRand(rand) * 0.048;

  const homeIllegalZonePen =
    eraRules.illegalDefenseRule && homeTeam.tactics.defenseScheme === 'zone-2-3' ? 0.032 : 0;
  const awayIllegalZonePen =
    eraRules.illegalDefenseRule && awayTeam.tactics.defenseScheme === 'zone-2-3' ? 0.032 : 0;
  const homeBaseBoost =
    getTeamBaseBoost(homeTeam, homeRot.starters, homeTacticsReport) + 0.008 + awayIllegalZonePen;
  const awayBaseBoost =
    getTeamBaseBoost(awayTeam, awayRot.starters, awayTacticsReport) + homeIllegalZonePen;

  const avgOvr = (list: Player[]) =>
    list.reduce((s, p) => s + (p.ovr - (p.injury?.ovrPenalty ?? 0)), 0) / Math.max(1, list.length);
  const homeEdge =
    (avgOvr(homeRot.starters) - avgOvr(awayRot.starters)) * 0.55 +
    (homeTacticsReport.offenseEffMod - awayTacticsReport.offenseEffMod) * 120 +
    1.8;

  let pendingAtoPlay = checkpoint?.atoPlayCall && checkpoint.atoPlayCall !== 'auto' ? checkpoint.atoPlayCall : null;
  const atoTeamId = checkpoint?.atoTeamId ?? null;
  const intentionalFoulTeamId = checkpoint?.intentionalFoulTeamId ?? null;

  const events: SimPossessionEvent[] = checkpoint && !skipEvents ? [...checkpoint.pastEvents] : [];
  const quarterScores = checkpoint
    ? {
        home: [...checkpoint.quarterScores.home],
        away: [...checkpoint.quarterScores.away],
      }
    : { home: [0, 0, 0, 0], away: [0, 0, 0, 0] };

  let homeScore = checkpoint?.homeScore ?? 0;
  let awayScore = checkpoint?.awayScore ?? 0;
  // 若从暂停断点续演：严格按上一回合真实结局继承下一回合球权（前场板保球，其余回合交换球权），绝不随机抛硬币！
  const homeIdSet = new Set(homeRoster.map((p) => p.id));
  const resolveNextHomeHasBall = (lastEv: SimPossessionEvent | undefined): boolean => {
    if (!lastEv) return rand() > 0.5;
    if (lastEv.reboundPlayerId && lastEv.type !== 'block') {
      const rebTeamId =
        box[lastEv.reboundPlayerId]?.teamId ??
        (homeIdSet.has(lastEv.reboundPlayerId) ? homeTeam.id : awayTeam.id);
      if (rebTeamId === lastEv.offenseTeamId) {
        return lastEv.offenseTeamId === homeTeam.id;
      }
    }
    return lastEv.defenseTeamId === homeTeam.id;
  };
  let homeHasBall = lastCheckpointEvent ? resolveNextHomeHasBall(lastCheckpointEvent) : rand() > 0.5;
  let eventIdx = events.length;

  const avgPace = Math.max(45, Math.min(98, (homeTeam.tactics.pace + awayTeam.tactics.pace) / 2 + eraRules.eraPaceShift));
  const paceMultiplier = 1.11 - (avgPace / 100) * 0.31;

  // 真实 NBA 分段轮换状态机（参考 nba_api GameRotation Stint 模型：死球/官方暂停窗口换人 + 在场滞后稳定期，杜绝 12 秒一换的乱跳！）
  const enteredAtSecMap: Record<string, number> = {};
  const hydrateOnCourt = (
    list: SimOnCourtPlayer[] | undefined,
    fullPool: Player[]
  ): Player[] => {
    if (!list || list.length === 0) return [];
    const byId = new Map(fullPool.map((p) => [p.id, p]));
    return list.map((x) => byId.get(x.id)).filter((p): p is Player => Boolean(p));
  };
  let curHomeFive: Player[] = lastCheckpointEvent
    ? hydrateOnCourt(lastCheckpointEvent.homeOnCourt, homeRot.fullPool)
    : [];
  let curAwayFive: Player[] = lastCheckpointEvent
    ? hydrateOnCourt(lastCheckpointEvent.awayOnCourt, awayRot.fullPool)
    : [];
  let homeLastSubSec = -999;
  let awayLastSubSec = -999;
  let pendingTimeoutSubCheck = Boolean(checkpoint);

  const calcTotalElapsedSec = (quarter: number, secLeft: number): number =>
    quarter <= 4
      ? (quarter - 1) * 720 + (720 - secLeft)
      : 2880 + (quarter - 5) * 300 + (300 - secLeft);

  // 根据节次、体能、伤停、6犯毕业/犯规麻烦保护（ZenGM 逻辑）、在场 Stint 滞后稳定期与 240 分钟目标轮换调度场上 5 人
  const pickOnCourtFive = (
    team: Team,
    rot: { starters: Player[]; bench: Player[]; deepBench: Player[]; all: Player[]; fullPool: Player[] },
    quarter: number,
    secLeft: number,
    isClutch: boolean,
    incumbents: Player[] = [],
    allowIncumbentStability = false,
    totalGameSec = 0,
    honorStartersNow = false
  ): Player[] => {
    const isEligible = (p: Player) => !injuredInGame.has(p.id) && (foulsMap[p.id] ?? 0) < 6;
    const isInFoulTrouble = (p: Player) => {
      if (isClutch || quarter >= 5 || (quarter >= 4 && secLeft <= 300)) return false;
      const pf = foulsMap[p.id] ?? 0;
      return (quarter === 1 && pf >= 2) || (quarter === 2 && pf >= 3) || (quarter === 3 && pf >= 4);
    };

    const healthyAll = rot.all.filter(isEligible);
    if (healthyAll.length < 5) {
      // 先从板凳席第 11–18 人启用可用替补，若极端犯满仍不足 5 人则按 NBA 最后一名犯满球员留场规则补足 5 人！
      const five = [...healthyAll];
      for (const db of rot.deepBench) {
        if (five.length >= 5) break;
        if (isEligible(db) && !five.some((x) => x.id === db.id)) {
          ensureBoxEntry(db);
          five.push(db);
        }
      }
      if (five.length < 5) {
        const nonInjuredByFouls = rot.fullPool
          .filter((p) => !injuredInGame.has(p.id) && !five.some((x) => x.id === p.id))
          .sort((a, b) => (foulsMap[a.id] ?? 0) - (foulsMap[b.id] ?? 0) || b.ovr - a.ovr);
        for (const p of nonInjuredByFouls) {
          if (five.length >= 5) break;
          ensureBoxEntry(p);
          five.push(p);
        }
      }
      if (five.length < 5) {
        for (const p of rot.fullPool) {
          if (five.length >= 5) break;
          if (!five.some((x) => x.id === p.id)) {
            ensureBoxEntry(p);
            five.push(p);
          }
        }
      }
      return five.slice(0, 5);
    }

    // 关键时刻、末节最后 5 分钟收官段、加时赛、首节/三节开局前 5.5 分钟，或用户刚叫暂停完成临场变阵：健康首发立即出击！
    if (
      honorStartersNow ||
      isClutch ||
      (quarter === 4 && secLeft <= 300) ||
      quarter >= 5 ||
      (quarter === 1 && secLeft > 390) ||
      (quarter === 3 && secLeft > 390)
    ) {
      // 即使暂停点名首发，也尊重常规时段犯规保护，避免刚换上犯规麻烦主力 12 秒后又立刻被换下形成乒乓抖动
      const five = rot.starters.filter((p) => isEligible(p) && !isInFoulTrouble(p));
      for (const b of rot.bench) {
        if (five.length >= 5) break;
        if (isEligible(b) && !isInFoulTrouble(b) && !five.some((x) => x.id === b.id)) five.push(b);
      }
      for (const p of healthyAll) {
        if (five.length >= 5) break;
        if (!five.some((x) => x.id === p.id)) five.push(p);
      }
      return five.slice(0, 5);
    }

    // 结合玩家设置的 rotationMinutes 目标出场时间缺口 + 实时体能 + 犯规保护 + 真实 NBA Stint 滞后稳定期调度轮换
    const gameElapsedFraction =
      quarter >= 5
        ? 1
        : Math.min(1, ((quarter - 1) * 720 + (720 - secLeft)) / 2880);
    // 真实 NBA 错峰轮换窗口：Q2/Q4 前半段主打「3 替补 + 2 错峰主力」，Q1/Q3 后半段逐步切入第六人与轮换
    const benchWindow = (quarter === 2 && secLeft > 330) || (quarter === 4 && secLeft > 370);
    const activePool = healthyAll.filter((p) => (team.tactics.rotationMinutes[p.id] ?? 12) > 0);
    const pool = activePool.length >= 5 ? activePool : healthyAll;
    const incumbentIds = new Set(incumbents.map((p) => p.id));

    const scorePlayer = (p: Player) => {
      const isStarter = rot.starters.some((s) => s.id === p.id);
      const target = team.tactics.rotationMinutes[p.id] ?? (isStarter ? 33 : 16);
      const played = (minutesSecMap[p.id] ?? 0) / 60;
      const minGap = target * Math.max(0.22, gameElapsedFraction) - played;
      const foulPen = isInFoulTrouble(p) ? -42 : 0;
      const stam = staminaMap[p.id] ?? 80;
      let stabilityBonus = 0;
      if (allowIncumbentStability && incumbentIds.has(p.id) && stam >= 50 && minGap > -3.2) {
        const stintDur = totalGameSec - (enteredAtSecMap[p.id] ?? 0);
        stabilityBonus = stintDur < 140 ? 11.5 : 4.5;
      }
      return (
        p.ovr * 0.42 +
        minGap * 2.45 +
        (stam - 62) * 0.48 +
        foulPen +
        stabilityBonus +
        (benchWindow ? (isStarter ? -9 : 11) : isStarter ? 4.5 : 0)
      );
    };

    const candidates = [...pool].sort((a, b) => scorePlayer(b) - scorePlayer(a));
    return candidates.slice(0, 5);
  };

  const resolveStintLineup = (
    team: Team,
    rot: { starters: Player[]; bench: Player[]; deepBench: Player[]; all: Player[]; fullPool: Player[] },
    quarter: number,
    secLeft: number,
    isClutch: boolean,
    isQuarterStart: boolean,
    prevWasDeadBall: boolean,
    canSubOnThisStoppage: boolean,
    forceCheck: boolean,
    prevFive: Player[],
    lastSubSec: number
  ): { five: Player[]; lastSubSec: number; subs: SimSubstitution[] } => {
    const totalGameSec = calcTotalElapsedSec(quarter, secLeft);
    const isInFoulTroubleNow = (p: Player) => {
      if (isClutch || quarter >= 5 || (quarter >= 4 && secLeft <= 300)) return false;
      const pf = foulsMap[p.id] ?? 0;
      return (quarter === 1 && pf >= 2) || (quarter === 2 && pf >= 3) || (quarter === 3 && pf >= 4);
    };
    const forcedOutIds = new Set(
      prevFive
        .filter(
          (p) =>
            injuredInGame.has(p.id) ||
            (foulsMap[p.id] ?? 0) >= 6 ||
            isInFoulTroubleNow(p)
        )
        .map((p) => p.id)
    );
    const needEmergency = prevFive.length < 5 || forcedOutIds.size > 0;
    // NBA Official Rule No. 3：严禁在活球阶段（刚生断反击、刚抢篮板、刚盖帽活球）换人！
    if (!canSubOnThisStoppage && prevFive.length === 5) {
      return { five: prevFive, lastSubSec, subs: [] };
    }
    const enteringClosing =
      (isClutch || (quarter === 4 && secLeft <= 300)) &&
      prevFive.some(
        (p) =>
          !rot.starters.some((s) => s.id === p.id) &&
          rot.starters.some(
            (s) =>
              !injuredInGame.has(s.id) &&
              (foulsMap[s.id] ?? 0) < 6 &&
              !prevFive.some((x) => x.id === s.id)
          )
      );
    const routineWindow =
      isQuarterStart ||
      forceCheck ||
      (prevWasDeadBall && totalGameSec - lastSubSec >= 90) ||
      totalGameSec - lastSubSec >= 165;

    if (!needEmergency && !enteringClosing && !routineWindow) {
      return { five: prevFive, lastSubSec, subs: [] };
    }

    const nextFive = pickOnCourtFive(
      team,
      rot,
      quarter,
      secLeft,
      isClutch,
      prevFive,
      !isQuarterStart && !forceCheck && !enteringClosing,
      totalGameSec,
      forceCheck
    );

    const prevIds = new Set(prevFive.map((p) => p.id));
    const nextIds = new Set(nextFive.map((p) => p.id));
    const outgoing = prevFive.filter((p) => !nextIds.has(p.id));
    const incoming = nextFive.filter((p) => !prevIds.has(p.id));
    const subs: SimSubstitution[] = [];

    if (prevFive.length === 5 && outgoing.length > 0 && incoming.length > 0) {
      const pairs = Math.min(outgoing.length, incoming.length);
      for (let k = 0; k < pairs; k++) {
        const outP = outgoing[k];
        const inP = incoming[k];
        enteredAtSecMap[inP.id] = totalGameSec;
        const reason: SimSubstitution['reason'] = injuredInGame.has(outP.id)
          ? 'injury'
          : (foulsMap[outP.id] ?? 0) >= 6
            ? 'foul-out'
            : isInFoulTroubleNow(outP)
              ? 'foul-trouble'
              : isQuarterStart
                ? 'quarter-start'
                : isClutch
                  ? 'clutch'
                  : 'rotation';
        subs.push({
          teamId: team.id,
          outPlayer: { id: outP.id, name: outP.name, englishName: outP.englishName, jersey: outP.jersey, pos: outP.position },
          inPlayer: { id: inP.id, name: inP.name, englishName: inP.englishName, jersey: inP.jersey, pos: inP.position },
          reason,
        });
      }
      return { five: nextFive, lastSubSec: totalGameSec, subs };
    }

    // 首次开赛建阵：记录所有首发登场时间，不发换人事件
    for (const p of nextFive) {
      if (enteredAtSecMap[p.id] === undefined) enteredAtSecMap[p.id] = totalGameSec;
    }
    return { five: nextFive, lastSubSec: prevFive.length === 0 ? totalGameSec : lastSubSec, subs: [] };
  };

  const updateStaminaForTick = (
    allPlayers: Player[],
    onCourt: Player[],
    elapsedSec: number,
    drainMod: number
  ) => {
    const onCourtIds = new Set(onCourt.map((p) => p.id));
    for (const p of allPlayers) {
      if (injuredInGame.has(p.id)) continue;
      if (onCourtIds.has(p.id)) {
        minutesSecMap[p.id] = (minutesSecMap[p.id] ?? 0) + elapsedSec;
        const ageFactor = p.age >= 34 ? 1.28 : p.age >= 30 ? 1.1 : 0.92;
        const athResist = 1.15 - (p.ratings.athleticism / 100) * 0.35;
        const drain = (elapsedSec / 60) * 1.48 * drainMod * ageFactor * athResist;
        staminaMap[p.id] = Math.max(22, staminaMap[p.id] - drain);
      } else {
        // 坐板凳休息迅速恢复体能
        const recover = (elapsedSec / 60) * 2.8;
        staminaMap[p.id] = Math.min(98, staminaMap[p.id] + recover);
      }
    }
  };

  const avgStamina = (five: Player[]) =>
    Math.round(five.reduce((s, p) => s + (staminaMap[p.id] ?? 80), 0) / Math.max(1, five.length));

  const toOnCourtList = (five: Player[]): SimOnCourtPlayer[] =>
    five.map((p) => ({ id: p.id, name: p.name, englishName: p.englishName, jersey: p.jersey, pos: p.position }));

  const buildStaminaSnapshot = (): Record<string, number> => {
    const snap: Record<string, number> = {};
    for (const p of [...homeRot.fullPool, ...awayRot.fullPool]) {
      if (box[p.id]) {
        snap[p.id] = Math.round(staminaMap[p.id] ?? 80);
      }
    }
    return snap;
  };

  const buildActiveTakeoversList = (homeFive: Player[], awayFive: Player[]): ActiveTakeoverBadge[] =>
    [...homeFive, ...awayFive]
      .filter((p) => (takeoverLeft[p.id] ?? 0) > 0)
      .map((p) => {
        const prof = getTakeoverProfile(p);
        return {
          playerId: p.id,
          name: p.name,
          teamId: p.teamId,
          label: prof.label,
          category: prof.category,
          remaining: takeoverLeft[p.id],
        };
      });

  const simulateQuarter = (quarter: number, durationSec: number) => {
    let secLeft = durationSec;
    const isResumingSameQuarter = Boolean(
      checkpoint &&
        quarter === checkpoint.quarter &&
        lastCheckpointEvent &&
        lastCheckpointEvent.quarter === quarter
    );
    let homeQuarterFouls = isResumingSameQuarter
      ? (lastCheckpointEvent?.homeQuarterFouls ?? 0)
      : 0;
    let awayQuarterFouls = isResumingSameQuarter
      ? (lastCheckpointEvent?.awayQuarterFouls ?? 0)
      : 0;
    // 节间休息略微回落势头（若已在暂停断点刚衰减过势头且恰好跨节，则不重复双倍衰减）
    if (
      !checkpoint ||
      (quarter !== checkpoint.quarter &&
        !(checkpoint.dampenMomentumOnTimeout && quarter === checkpoint.quarter + 1 && checkpoint.secondsRemaining <= 4))
    ) {
      momentum = Math.round(momentum * 0.45);
    }
    // 追踪上一回合结局与权威球坐标，驱动下一回合的真实空间连续衔接（底线发球 / 后场板快攻 / 前场板二次进攻 / 生断反击）
    let prevTransition: {
      type: SimTransitionType;
      triggerPlayerId?: string;
      ballX?: number;
      ballY?: number;
    } = { type: 'tipoff', ballX: 50, ballY: 50 };
    if (isResumingSameQuarter && lastCheckpointEvent) {
      const lastEv = lastCheckpointEvent;
      const carryX = lastEv.endCourtX ?? lastEv.courtX;
      const carryY = lastEv.endCourtY ?? lastEv.courtY;
      if (lastEv.type === 'steal') {
        prevTransition = {
          type: 'after-steal',
          triggerPlayerId: lastEv.stealPlayerId,
          ballX: carryX,
          ballY: carryY,
        };
      } else if (lastEv.type === 'block') {
        prevTransition = {
          type: 'after-block',
          triggerPlayerId: lastEv.reboundPlayerId ?? lastEv.blockPlayerId,
          ballX: carryX,
          ballY: carryY,
        };
      } else if (lastEv.reboundPlayerId) {
        const sameOffense = lastEv.offenseTeamId === (homeHasBall ? homeTeam.id : awayTeam.id);
        prevTransition = {
          type: sameOffense ? 'after-oreb' : 'after-dreb',
          triggerPlayerId: lastEv.reboundPlayerId,
          ballX: carryX,
          ballY: carryY,
        };
      } else if (lastEv.points > 0) {
        prevTransition = { type: 'after-make', ballX: carryX, ballY: carryY };
      } else {
        prevTransition = { type: 'after-tov', ballX: carryX, ballY: carryY };
      }
    }
    // 修复加时赛暂停断点重算 Bug：仅在 quarterScores 长度不足时补齐新节，绝不重复 push 空节
    while (quarterScores.home.length < quarter) {
      quarterScores.home.push(0);
      quarterScores.away.push(0);
    }

    let isQuarterFirstPoss = !isResumingSameQuarter;
    let prevWasDeadBall = isQuarterFirstPoss || Boolean(
      isResumingSameQuarter &&
        lastCheckpointEvent &&
        (lastCheckpointEvent.type === 'turnover' ||
          lastCheckpointEvent.type === 'injury' ||
          (lastCheckpointEvent.type === 'free-throws' && !lastCheckpointEvent.reboundPlayerId))
    );
    let prevWasInjury = Boolean(
      isResumingSameQuarter && lastCheckpointEvent && lastCheckpointEvent.type === 'injury'
    );

    while (secLeft > 0) {
      const preHomeScore = homeScore;
      const preAwayScore = awayScore;
      const shotClockStart: 24 | 14 =
        prevTransition.type === 'after-oreb' ? eraRules.orbShotClockSeconds : 24;

      // 先判定是否触发末节故意犯规战术（必须在扣表前判定，以便 2–4 秒内立刻犯规冻结停表！）
      const defTeamPrelim = homeHasBall ? awayTeam : homeTeam;
      const defTrailingPrelim =
        defTeamPrelim.id === homeTeam.id ? awayScore - homeScore : homeScore - awayScore;
      const triggerIntentionalFoul =
        Boolean(intentionalFoulTeamId && defTeamPrelim.id === intentionalFoulTeamId) &&
        quarter >= 4 &&
        secLeft <= 90 &&
        defTrailingPrelim >= 1 &&
        defTrailingPrelim <= 9;

      const rawElapsed = triggerIntentionalFoul
        ? Math.round(2 + rand() * 2)
        : secLeft <= 4
          ? secLeft
          : Math.round((11 + rand() * 7.5) * paceMultiplier);
      const unclampedElapsed =
        triggerIntentionalFoul || secLeft <= 4
          ? rawElapsed
          : shotClockStart === 14
            ? Math.max(4, Math.min(13, Math.round(rawElapsed * 0.68)))
            : rawElapsed;
      const elapsed = Math.min(secLeft, Math.max(1, unclampedElapsed));
      secLeft = Math.max(0, secLeft - elapsed);
      const shotClockRemaining =
        secLeft <= 0
          ? 0
          : Math.min(secLeft, Math.max(1, shotClockStart - Math.min(shotClockStart - 1, elapsed)));

      // Hawkes 互激势头自然指数衰减（半衰期 ~21 秒，防止极端 30-0 雪球，自然涌现 10-0 ~ 18-0 真实 NBA 攻击波）
      momentum *= Math.exp(-0.032 * elapsed);

      const isClutch = quarter >= 4 && secLeft <= 150 && Math.abs(homeScore - awayScore) <= 7;
      const wasQuarterFirst = isQuarterFirstPoss;
      const forceTimeoutCheck = pendingTimeoutSubCheck;
      pendingTimeoutSubCheck = false;
      if (forceTimeoutCheck && !wasQuarterFirst) {
        // 球队叫暂停后立即转入死球边线发球（ATO），不再沿用上一回合的活球抢板/生断转换态（开节跳球/开节发球保持原状！）
        prevTransition = { type: 'after-tov', ballX: prevTransition.ballX, ballY: prevTransition.ballY };
      }
      // NBA Official Rule No. 3：仅开节、暂停、犯规罚球命中/界外失误/伤病死球、或常规时段进球后官方电视暂停允许换人，严禁活球（生断/抢板/盖帽）换人！
      const isLiveBallTransition =
        prevTransition.type === 'after-steal' ||
        prevTransition.type === 'after-dreb' ||
        prevTransition.type === 'after-oreb' ||
        prevTransition.type === 'after-block';
      const canSubAfterMake =
        prevTransition.type === 'after-make' && !(quarter >= 4 && secLeft <= 120);
      const canSubOnThisStoppage =
        wasQuarterFirst ||
        forceTimeoutCheck ||
        (!isLiveBallTransition && (prevWasDeadBall || canSubAfterMake));

      const homeStint = resolveStintLineup(
        homeTeam,
        homeRot,
        quarter,
        secLeft,
        isClutch,
        wasQuarterFirst,
        prevWasDeadBall,
        canSubOnThisStoppage,
        forceTimeoutCheck,
        curHomeFive,
        homeLastSubSec
      );
      const awayStint = resolveStintLineup(
        awayTeam,
        awayRot,
        quarter,
        secLeft,
        isClutch,
        wasQuarterFirst,
        prevWasDeadBall,
        canSubOnThisStoppage,
        forceTimeoutCheck,
        curAwayFive,
        awayLastSubSec
      );
      curHomeFive = homeStint.five;
      homeLastSubSec = homeStint.lastSubSec;
      curAwayFive = awayStint.five;
      awayLastSubSec = awayStint.lastSubSec;
      const homeFive = curHomeFive;
      const awayFive = curAwayFive;
      const substitutions = [...homeStint.subs, ...awayStint.subs];
      isQuarterFirstPoss = false;

      // 判定本回合开球前的 NBA 权威死球执裁类型（用于 20Hz 裁判跳球 / 吹哨交球 / 换人示意）
      const deadBallType: SimDeadBallType | undefined = wasQuarterFirst
        ? quarter === 1
          ? 'tipoff'
          : quarter >= 5
            ? 'ot-tipoff'
            : 'quarter-start'
        : forceTimeoutCheck
          ? 'user-timeout'
          : prevWasInjury
            ? 'after-injury'
            : prevTransition.type === 'after-tov'
              ? 'after-tov'
              : prevWasDeadBall
                ? 'after-foul-ft'
                : substitutions.length > 0
                  ? 'official-timeout'
                  : undefined;
      prevWasInjury = false;

      // 攻防作用域精准拆分：进攻方使用 offStaminaDrainMod，防守方使用 defStaminaDrainMod，
      // 彻底消除全场紧逼/七秒快打双重扣体能以及防守施压误伤对方进攻体能的 Bug！
      const activeCounter = homeHasBall ? homeOffCounter : awayOffCounter;
      const homeDrainMod = homeHasBall
        ? activeCounter.offStaminaDrainMod
        : activeCounter.defStaminaDrainMod;
      const awayDrainMod = homeHasBall
        ? activeCounter.defStaminaDrainMod
        : activeCounter.offStaminaDrainMod;
      updateStaminaForTick(homeRot.fullPool, homeFive, elapsed, homeDrainMod);
      updateStaminaForTick(awayRot.fullPool, awayFive, elapsed, awayDrainMod);

      const offTeam = homeHasBall ? homeTeam : awayTeam;
      const defTeam = homeHasBall ? awayTeam : homeTeam;
      const activeOff = homeHasBall ? homeFive : awayFive;
      const activeDef = homeHasBall ? awayFive : homeFive;
      const offBaseBoost = homeHasBall ? homeBaseBoost : awayBaseBoost;
      const offNightVar = homeHasBall ? homeNightVariance : awayNightVariance;
      const offReport = homeHasBall ? homeTacticsReport : awayTacticsReport;
      const defReport = homeHasBall ? awayTacticsReport : homeTacticsReport;
      const counter = homeHasBall ? homeOffCounter : awayOffCounter;

      const lockerLeaderCanon = resolveCanonicalBadgeId('locker_leader');
      const clutchCanon = resolveCanonicalBadgeId('clutch');
      const hasLockerLeader = activeOff.some((p) =>
        p.traits.some((t) => resolveCanonicalBadgeId(t.id) === lockerLeaderCanon)
      );

      // 读取本回合生效的暂停后 ATO 专项战术（在选出手人/对位防守人之前即生效，且回合结束必清防泄漏！）
      const activeAtoNow =
        pendingAtoPlay && (!atoTeamId || atoTeamId === offTeam.id) ? pendingAtoPlay : null;
      if (activeAtoNow) pendingAtoPlay = null;
      const atoAccuracyBonus = activeAtoNow ? 0.036 : 0;

      // 精准定位在场最高 OVR 核心球星（修复 feed-star / iso-star 错喂给非核心的 Bug！）
      const offStarId = activeOff.reduce((b, c) => (c.ovr > b.ovr ? c : b), activeOff[0])?.id;

      // 球权分配（结合能力值 + ATO 专项点名 + 进攻专注“喂球头号核心” + 生断快攻 1打0 一条龙真实球商！）
      const stealerOnOffNow =
        prevTransition.type === 'after-steal' && prevTransition.triggerPlayerId
          ? activeOff.find((p) => p.id === prevTransition.triggerPlayerId)
          : undefined;
      const usageWeights = activeOff.map((p) => {
        const effOvr = p.ovr - (p.injury?.ovrPenalty ?? 0);
        let w = Math.pow(Math.max(1, effOvr - 65), 1.65);
        if (offTeam.tactics.offenseFocus === 'feed-star' && p.id === offStarId) w *= 1.55;
        if (isClutch && p.traits.some((t) => resolveCanonicalBadgeId(t.id) === clutchCanon)) w *= 1.35;
        if (activeAtoNow === 'iso-star' && p.id === offStarId) w *= 6.0;
        if (activeAtoNow === 'elevator-three') w *= Math.pow(Math.max(40, p.ratings.shooting) / 72, 3.2);
        if (activeAtoNow === 'post-seal') {
          w *= (p.position === 'C' || p.position === 'PF' ? 3.5 : 0.45) * (p.ratings.finishing / 75);
        }
        if (activeAtoNow === 'pnr-mismatch' && (p.position === 'PG' || p.position === 'SG' || p.id === offStarId)) {
          w *= 2.4;
        }
        // 真实 NBA 抢断反击：抢断者本人大概率 1打0 一条龙高速直冲篮筐终结，杜绝无故减速等队友！
        if (stealerOnOffNow && p.id === stealerOnOffNow.id) {
          w *= p.position === 'C' ? 1.8 : 3.6;
        }
        return w;
      });

      const shooter =
        activeAtoNow === 'iso-star'
          ? (activeOff.find((p) => p.id === offStarId) ?? pickWeighted(activeOff, usageWeights, rand))
          : pickWeighted(activeOff, usageWeights, rand);
      const passerPool = activeOff.filter((p) => p.id !== shooter.id);
      // 若抢断后由前场领跑队友终结（2打1），传球助攻人严格锁定为抢断者本人（绝不出现三人无效倒手！）
      const passer =
        stealerOnOffNow && stealerOnOffNow.id !== shooter.id
          ? stealerOnOffNow
          : passerPool.length > 0
            ? pickWeighted(
                passerPool,
                passerPool.map((p) => Math.max(20, p.ratings.playmaking)),
                rand
              )
            : shooter;
      // 防守对位指派逻辑（NBA 2K27 Defensive Matchups + ATO 挡拆点名弱环）
      const isOffStarShooting = shooter.id === offStarId;
      const designatedStopper = defTeam.tactics.defensiveMatchup?.stopperId
        ? activeDef.find((p) => p.id === defTeam.tactics.defensiveMatchup.stopperId)
        : undefined;
      const weakestDefender = activeDef.reduce(
        (weak, cur) => (cur.ratings.defense < weak.ratings.defense ? cur : weak),
        activeDef[0]
      );
      const defender =
        activeAtoNow === 'pnr-mismatch'
          ? weakestDefender
          : isOffStarShooting && designatedStopper
            ? designatedStopper
            : activeDef[Math.floor(rand() * activeDef.length)] ?? activeDef[0];
      const doubleStarActive =
        Boolean(defTeam.tactics.defensiveMatchup?.doubleTeamStar) && isOffStarShooting;
      const doubleTeamPenalty = doubleStarActive ? 0.045 : 0;
      const doubleTeamTeammateBonus =
        Boolean(defTeam.tactics.defensiveMatchup?.doubleTeamStar) && !isOffStarShooting ? 0.022 : 0;

      const shooterStamina = staminaMap[shooter.id] ?? 80;
      const defenderStamina = staminaMap[defender.id] ?? 80;

      // 疲劳惩罚（体能 < 58 显著下降，更衣室领袖徽章可减半惩罚）
      const rawFatiguePenalty =
        shooterStamina < 58 ? ((58 - shooterStamina) / 36) * 0.085 : 0;
      const fatiguePenalty = hasLockerLeader ? rawFatiguePenalty * 0.55 : rawFatiguePenalty;
      const injuryOvrPenalty = (shooter.injury?.ovrPenalty ?? 0) * 0.008;

      // 队医伤病预防系数 + 真实概率临场伤病检定（每场最多 1 次，约 3–7% 场次触发，凸显首席队医价值）
      const doctorShield = Math.max(0.55, 1 - (offTeam.staff?.headDoctor?.injuryReduction ?? 0.2));
      if (
        newInjuries.length === 0 &&
        shooterStamina < 84 &&
        rand() <
          ((110 - shooter.durability) / 100) *
            (shooterStamina < 58 ? 0.0055 : 0.0024) *
            doctorShield
      ) {
        const template = POSSIBLE_INJURIES[Math.floor(rand() * POSSIBLE_INJURIES.length)];
        const newInj: PlayerInjury = {
          type: template.type,
          severity: template.severity,
          gamesRemaining: template.games,
          playable: template.playable,
          ovrPenalty: template.ovrPenalty,
        };
        injuredInGame.add(shooter.id);
        newInjuries.push({
          playerId: shooter.id,
          playerName: shooter.name,
          teamId: shooter.teamId,
          injury: newInj,
        });
        if (!skipEvents) {
          const injStartX = prevTransition.ballX ?? (homeHasBall ? 18 : 82);
          const injOutletX =
            prevTransition.type === 'after-oreb'
              ? homeHasBall
                ? Math.max(58, injStartX)
                : Math.min(42, injStartX)
              : prevTransition.type === 'after-steal'
                ? homeHasBall
                  ? Math.max(injStartX, 54)
                  : Math.min(injStartX, 46)
                : homeHasBall
                  ? Math.max(injStartX, 52)
                  : Math.min(injStartX, 48);

          ensureBoxEntry(shooter);
          const injActorBox = box[shooter.id];
          events.push({
            index: eventIdx++,
            quarter,
            clockStr: formatClock(secLeft),
            secondsRemaining: secLeft,
            elapsedSeconds: elapsed,
            offenseTeamId: offTeam.id,
            defenseTeamId: defTeam.id,
            type: 'injury',
            points: 0,
            actorId: shooter.id,
            actorName: shooter.name,
            actorJersey: shooter.jersey,
            actorBoxSnapshot: injActorBox
              ? {
                  pts: injActorBox.pts,
                  reb: injActorBox.reb,
                  ast: injActorBox.ast,
                  stl: injActorBox.stl,
                  blk: injActorBox.blk,
                  fgm: injActorBox.fgm,
                  fga: injActorBox.fga,
                  tpm: injActorBox.tpm,
                  tpa: injActorBox.tpa,
                  pf: injActorBox.pf ?? 0,
                }
              : undefined,
            onCourtIds: [...homeFive.map((p) => p.id), ...awayFive.map((p) => p.id)],
            homeOnCourt: toOnCourtList(homeFive),
            awayOnCourt: toOnCourtList(awayFive),
            substitutions: substitutions.length > 0 ? substitutions : undefined,
            staminaSnapshot: buildStaminaSnapshot(),
            defenderId: defender.id,
            defenderName: defender.name,
            transitionType: prevTransition.type,
            transitionTriggerPlayerId: prevTransition.triggerPlayerId,
            deadBallType,
            playCall: 'iso-drive',
            defenseScheme: defTeam.tactics.defenseScheme,
            preHomeScore,
            preAwayScore,
            liveSetupText: `${shooter.name} 强行对抗突破，突发身体不适被迫停球！`,
            momentum: Math.max(-100, Math.min(100, Math.round(momentum))),
            runTeamId,
            runPoints,
            homeQuarterFouls,
            awayQuarterFouls,
            homeInBonus: awayQuarterFouls >= 5,
            awayInBonus: homeQuarterFouls >= 5,
            shotClockStart,
            shotClockRemaining,
            activeTakeovers: buildActiveTakeoversList(homeFive, awayFive),
            startCourtX: injStartX,
            startCourtY: prevTransition.ballY ?? 50,
            outletCourtX: injOutletX,
            outletCourtY: 50,
            endCourtX: homeHasBall ? 76 : 24,
            endCourtY: 92,
            courtX: homeHasBall ? 76 : 24,
            courtY: 50,
            homeScore,
            awayScore,
            homeWinProb: computeWinProb(homeScore, awayScore, quarter, secLeft, homeEdge),
            homeAvgStamina: avgStamina(homeFive),
            awayAvgStamina: avgStamina(awayFive),
            triggeredBadges: [],
            isHighlight: true,
            commentary: `⚠️ 伤病警报！${shooter.name} 在高强度对抗后落地不适（${newInj.type}，预计缺席 ${newInj.gamesRemaining} 场），已被队医搀扶离场！`,
          });
          prevTransition = { type: 'after-tov', ballX: homeHasBall ? 76 : 24, ballY: 92 };
        } else {
          eventIdx++;
          prevTransition = { type: 'after-tov' };
        }
        prevWasDeadBall = true;
        prevWasInjury = true;
        homeHasBall = !homeHasBall;
        continue;
      }

      const triggeredBadges: TriggeredBadgeTag[] | undefined = skipEvents ? undefined : [];
      const attackRight = homeHasBall;
      const placeX = (distFromBasket: number) =>
        attackRight
          ? Math.max(52, Math.min(94, 92 - distFromBasket))
          : Math.min(48, Math.max(6, 8 + distFromBasket));
      const randomY = (spread: number) => Math.max(10, Math.min(90, 50 + (rand() - 0.5) * spread));

      const clutchBonus = isClutch ? getBadgeBonus(shooter, 'deadeye', 0.028, triggeredBadges) : 0;
      const benchSparkBonus =
        !homeRot.starters.some((s) => s.id === shooter.id) &&
        !awayRot.starters.some((s) => s.id === shooter.id)
          ? getBadgeBonus(shooter, 'lightning_launch', 0.014, triggeredBadges)
          : 0;
      // 控球大师（Handles for Days）大幅降低持球核心的疲劳命中折损；铜墙铁壁逆风稳军心
      const handlesStaminaRelief = getBadgeBonus(shooter, 'handles_for_days', 0.22, triggeredBadges);
      const teamTrailing = homeHasBall ? homeScore < awayScore : awayScore < homeScore;
      const effectiveFatiguePenalty =
        fatiguePenalty *
        Math.max(0.45, 1 - handlesStaminaRelief) *
        (hasLockerLeader && teamTrailing ? 0.65 : 1);

      // Hawkes 势头修正因子 + 隐马尔可夫 Hot/Cold Hand & NBA 2K27 Takeover 统治加成
      const offMomentum = homeHasBall ? momentum : -momentum; // 正值=本方起势，负值=被对手压制
      const momentumShotMod = (offMomentum / 100) * 0.022;
      const momentumTovMod = -(offMomentum / 100) * 0.007;
      const shooterTakeoverActive = (takeoverLeft[shooter.id] ?? 0) > 0;
      const shooterTakeoverProfile = shooterTakeoverActive ? getTakeoverProfile(shooter) : null;
      const defTakeoverLock = (takeoverLeft[defender.id] ?? 0) > 0 && getTakeoverProfile(defender).category === 'defense';
      const coldHandPenalty = (coldStreak[shooter.id] ?? 0) >= 3 ? 0.02 : 0;
      const floorMaestroTakeover = activeOff.some(
        (p) => (takeoverLeft[p.id] ?? 0) > 0 && getTakeoverProfile(p).category === 'playmaking'
      );

      // 1. 失误与抢断检定（先将检定徽章暂存至 tovBadges，仅当真正发生抢断/失误时才写入 triggeredBadges，杜绝投篮回合冒出死亡缠绕/手套徽章！）
      const tovBadges: TriggeredBadgeTag[] | undefined = skipEvents ? undefined : [];
      let tovRate =
        0.108 -
        (shooter.ratings.playmaking - 78) * 0.0012 +
        counter.tovMod +
        momentumTovMod +
        (defTakeoverLock ? 0.022 : 0) -
        (floorMaestroTakeover ? 0.018 : 0) +
        effectiveFatiguePenalty * 0.35;
      tovRate -= getBadgeBonus(shooter, 'unpluckable', 0.022, tovBadges);
      tovRate -= getBadgeBonus(shooter, 'floor_general', 0.012, tovBadges);
      tovRate -= getBadgeBonus(shooter, 'strong_handle', 0.01, tovBadges);
      tovRate -= getBadgeBonus(passer, 'versatile_visionary', 0.01, tovBadges);
      if (doubleTeamPenalty > 0) {
        // 双人包夹超巨显著提升压迫失误率（空中救球徽章仅抵消其中一部分，即使传奇空中救球仍净增失误风险！）
        tovRate += 0.032;
        tovRate -= getBadgeBonus(shooter, 'bail_out', 0.022, tovBadges);
      }
      tovRate += getBadgeBonus(defender, 'lockdown', 0.018, tovBadges);
      tovRate += getBadgeBonus(defender, 'glove', 0.015, tovBadges);
      tovRate += getBadgeBonus(defender, 'interceptor', 0.012, tovBadges);
      tovRate = Math.max(0.04, Math.min(0.24, tovRate));

      let playType: SimPlayType = 'two-miss';
      let pts = 0;
      let keepPossession = false; // 进攻篮板 (ORB) 触发真实二次进攻！
      let courtX = placeX(18);
      let courtY = randomY(54);
      let shotZone14: ShotZone14Id | undefined;
      let shotDistMeters: number | undefined;
      let isRimAttempt = false;
      let assistName: string | undefined;
      let assistPlayerId: string | undefined;
      let reboundPlayerId: string | undefined;
      let reboundType: 'offensive' | 'defensive' | undefined;
      let rebounderName: string | undefined;
      let stealPlayerId: string | undefined;
      let blockPlayerId: string | undefined;
      let foulPlayerId: string | undefined;
      let foulPlayerName: string | undefined;
      let foulCountAfter: number | undefined;
      let fouledOutPlayerId: string | undefined;
      let ftMade: number | undefined;
      let ftAttempted: number | undefined;
      let ftResults: [0 | 1, 0 | 1] | undefined;
      let shotStyle: SimShotStyle | undefined;
      let defenderName: string | undefined;
      let commentary = '';
      let isHighlight = false;

      if (!triggerIntentionalFoul && rand() < tovRate) {
        if (tovBadges && triggeredBadges) {
          for (const tb of tovBadges) {
            if (!triggeredBadges.some((b) => b.id === tb.id)) triggeredBadges.push(tb);
          }
        }
        const isSteal = rand() < 0.64;
        playType = isSteal ? 'steal' : 'turnover';
        defenderName = defender.name;
        courtX = placeX(28 + rand() * 14);
        courtY = randomY(65);
        if (isSteal) {
          box[defender.id].stl += 1;
          stealPlayerId = defender.id;
          if (!skipEvents) {
            commentary = `${defender.name} 祭出压迫贴防完成生断！${defTeam.name} 顺势推起快攻。`;
            isHighlight = isClutch || Boolean(triggeredBadges?.some((b) => b.id === 'lockdown'));
          }
        } else if (!skipEvents) {
          commentary = `${shooter.name} 遭遇防守轮转包夹出现失误，球权易主。`;
        }
      } else {
        // 2. 出手区域选择（结合球员倾向 + 进攻体系 + 进攻专注 + NBA 2K 时代三分规则缩放 + ATO 暂停专项战术）
        const shooterThreeBias = shooter.tendencies.threePtPct / 100;
        let threeShare =
          shooterThreeBias * 0.44 +
          (offTeam.tactics.offenseScheme === 'pace-and-space'
            ? 0.09
            : offTeam.tactics.offenseScheme === 'post-centric'
              ? -0.11
              : 0.02) +
          (offTeam.tactics.offenseFocus === 'shoot-threes'
            ? 0.08
            : offTeam.tactics.offenseFocus === 'attack-paint'
              ? -0.09
              : 0);
        threeShare *= eraRules.threePointAttemptScale;
        if (activeAtoNow === 'elevator-three') threeShare = 0.88;
        else if (activeAtoNow === 'post-seal') threeShare = 0.04;
        threeShare = Math.max(0.04, Math.min(0.88, threeShare));

        // 第 5 次团队犯规即触发 NBA BONUS，与事件记录的 homeInBonus/awayInBonus 保持 100% 同步！
        const defTeamInBonus = homeHasBall ? awayQuarterFouls + 1 >= 5 : homeQuarterFouls + 1 >= 5;
        const foulChance = triggerIntentionalFoul
          ? 0.96
          : 0.11 +
            (defTeamInBonus ? 0.016 : 0) +
            (shooter.tendencies.drawFoulPct - 55) * 0.0008 +
            (shooter.traits.some((t) => t.id === 'slasher' || t.id === 'lightning_launch' || t.id === 'post_up_poet')
              ? 0.018
              : 0) -
            (defender.traits.some((t) => t.id === 'immovable_enforcer') ? 0.012 : 0);

        const shotRoll = rand();
        if (shotRoll < foulChance) {
          playType = 'free-throws';
          // 精确对齐 NBA 罚球线坐标（FT_LINE_X = 8.51m）
          courtX = attackRight ? 79.75 : 20.25;
          courtY = 50;
          foulPlayerId = defender.id;
          foulPlayerName = defender.name;
          foulsMap[defender.id] = (foulsMap[defender.id] ?? 0) + 1;
          foulCountAfter = foulsMap[defender.id];
          box[defender.id].pf = foulsMap[defender.id];
          if (homeHasBall) awayQuarterFouls += 1;
          else homeQuarterFouls += 1;
          const isFoulOut = foulsMap[defender.id] >= 6;
          if (isFoulOut) fouledOutPlayerId = defender.id;

          const ftProb = Math.max(0.52, Math.min(0.94, 0.7 + (shooter.ratings.shooting - 68) * 0.0062 - effectiveFatiguePenalty * 0.35));
          const ft1: 0 | 1 = rand() < ftProb ? 1 : 0;
          const ft2: 0 | 1 = rand() < ftProb ? 1 : 0;
          pts = ft1 + ft2;
          ftMade = pts;
          ftAttempted = 2;
          ftResults = [ft1, ft2];
          box[shooter.id].pts += pts;
          box[shooter.id].ftm += pts;
          box[shooter.id].fta += 2;
          // 第二罚偏出时产生真实篮板争夺（6 犯毕业球员已离场，严禁再抢该次罚球篮板！）
          if (ft2 === 0) {
            const ftOrb = rand() < 0.12;
            const eligibleDefReb = isFoulOut
              ? activeDef.filter((p) => p.id !== defender.id)
              : activeDef;
            const rebPool = ftOrb
              ? activeOff
              : eligibleDefReb.length > 0
                ? eligibleDefReb
                : activeDef;
            const rebber = pickWeighted(
              rebPool,
              rebPool.map((p) => Math.max(25, p.ratings.rebounding)),
              rand
            );
            box[rebber.id].reb += 1;
            reboundPlayerId = rebber.id;
            reboundType = ftOrb ? 'offensive' : 'defensive';
            rebounderName = rebber.name;
            if (ftOrb) keepPossession = true;
          }
          const bonusTag = defTeamInBonus ? '（BONUS 犯满罚球）' : '';
          const foulOutTag = isFoulOut ? ` 🚨 ${defender.name} 领到第 6 犯毕业离场！` : '';
          const ftRebTag =
            rebounderName
              ? reboundType === 'offensive'
                ? ` ${rebounderName} 补抢前场篮板！`
                : ` ${rebounderName} 收下后场篮板。`
              : '';
          commentary = `${shooter.name} 强突造 ${defender.name} 犯规（第${foulCountAfter}犯）${bonusTag}，罚球线上两罚${
            pts === 2 ? '全中' : pts === 1 ? '一中' : '偏出'
          }。${ftRebTag}${foulOutTag}`;
        } else if (shotRoll < foulChance + (1 - foulChance) * threeShare) {
          // 三分投射回合（严格使用权威 NBA 球场几何采样，100% 落在三分线外！）
          const isCorner = rand() < 0.32;
          const isLeft = rand() > 0.5;
          const sampled3 = sampleShotPoint(
            isCorner ? 'corner-3' : 'arc-3',
            attackRight,
            rand,
            isLeft
          );
          courtX = sampled3.courtX;
          courtY = sampled3.courtY;
          shotZone14 = sampled3.zone14;
          shotDistMeters = sampled3.distMeters;
          isRimAttempt = false;

          const zoneTemp = isCorner
            ? isLeft
              ? shooter.hotZones.leftCorner
              : shooter.hotZones.rightCorner
            : shooter.hotZones.topArc;
          const zoneMod = zoneTemp === 'hot' ? 0.02 : zoneTemp === 'cold' ? -0.024 : 0;

          const assisted = rand() < 0.72 && passer.id !== shooter.id;
          let threeProb =
            0.312 +
            (shooter.ratings.shooting - 78) * 0.002 -
            (defender.ratings.defense - 78) * 0.001 +
            offBaseBoost * 0.56 +
            offNightVar -
            defReport.defenseEffMod * 0.34 +
            counter.threeMod +
            momentumShotMod +
            (shooterTakeoverProfile?.category === 'shooting' ? 0.026 : shooterTakeoverActive ? 0.012 : 0) +
            (floorMaestroTakeover ? 0.01 : 0) -
            (defTakeoverLock ? 0.018 : 0) -
            coldHandPenalty +
            zoneMod +
            clutchBonus * 0.55 +
            benchSparkBonus * 0.55 +
            doubleTeamTeammateBonus -
            doubleTeamPenalty -
            effectiveFatiguePenalty -
            injuryOvrPenalty +
            atoAccuracyBonus +
            eraRules.threePointAccuracyBonus -
            eraRules.handCheckPerimeterDefBonus * 0.65 +
            (defenderStamina < 55 ? 0.014 : 0);

          let threeBadgeNet = 0;
          if (!isCorner) threeBadgeNet += getBadgeBonus(shooter, 'limitless_range', 0.011, triggeredBadges);
          threeBadgeNet += getBadgeBonus(shooter, 'deadeye', 0.01, triggeredBadges);
          if (shooter.position === 'PG' || shooter.position === 'SG') {
            threeBadgeNet += getBadgeBonus(shooter, 'mini_marksman', 0.007, triggeredBadges);
          }
          if (assisted) {
            threeBadgeNet += getBadgeBonus(shooter, 'set_shot', isCorner ? 0.013 : 0.01, triggeredBadges);
            threeBadgeNet += getBadgeBonus(shooter, 'slippery_off_ball', 0.008, triggeredBadges);
            threeBadgeNet += getBadgeBonus(passer, 'floor_general', 0.009, triggeredBadges);
            threeBadgeNet += getBadgeBonus(passer, 'versatile_visionary', 0.006, triggeredBadges);
            threeBadgeNet += getBadgeBonus(passer, 'break_starter', 0.005, triggeredBadges);
            threeBadgeNet -= getBadgeBonus(defender, 'off_ball_pest', 0.009, triggeredBadges);
          } else {
            threeBadgeNet += getBadgeBonus(shooter, 'shifty_shooter', 0.011, triggeredBadges);
            threeBadgeNet += getBadgeBonus(shooter, 'ankle_assassin', 0.007, triggeredBadges);
          }
          if (offTeam.tactics.offenseScheme === 'pick-and-roll') {
            const pnrScreener = activeOff.find((p) => p.id !== shooter.id && p.traits.some((t) => t.id === 'brick_wall'));
            if (pnrScreener) threeBadgeNet += getBadgeBonus(pnrScreener, 'brick_wall', 0.008, triggeredBadges);
            threeBadgeNet -= getBadgeBonus(defender, 'pick_dodger', 0.009, triggeredBadges);
          }
          threeBadgeNet -= getBadgeBonus(defender, 'lockdown', 0.011, triggeredBadges);
          threeBadgeNet -= getBadgeBonus(defender, 'three_and_d', 0.01, triggeredBadges);
          // 单次出手徽章净增益封顶 ±3.6%，防止满身传奇徽章的巨星叠加出失真命中率
          threeProb += Math.max(-0.032, Math.min(0.036, threeBadgeNet));

          box[shooter.id].fga += 1;
          box[shooter.id].tpa += 1;

          shotStyle = assisted ? 'catch-and-shoot' : 'stepback';
          if (rand() < Math.max(0.15, Math.min(0.49, threeProb))) {
            playType = 'three-make';
            pts = 3;
            box[shooter.id].fgm += 1;
            box[shooter.id].tpm += 1;
            box[shooter.id].pts += 3;
            if (assisted) {
              box[passer.id].ast += 1;
              assistName = passer.name;
              assistPlayerId = passer.id;
            }
            if (!skipEvents) {
              isHighlight =
                isClutch ||
                Boolean(triggeredBadges?.some((b) => b.tier === 'legend' || b.tier === 'hof')) ||
                shooter.ovr >= 91;
              commentary = assistName
                ? `${passer.name} 撕裂防线精准分球，${shooter.name} ${isCorner ? '底角' : '弧顶'}三分空心入网！${isClutch ? '【关键球！】' : ''}`
                : `${shooter.name} 顶着 ${defender.name} 扑防干拔后撤步三分命中！${isClutch ? '【死神降临！】' : ''}`;
            }
          } else {
            playType = 'three-miss';
            const orbChance =
              0.21 +
              counter.orbMod +
              (activeOff.some((p) => p.traits.some((t) => t.id === 'rebound_chaser')) ? 0.018 : 0);
            const isOrb = rand() < orbChance;
            const rebTeam = isOrb ? activeOff : activeDef;
            const rebounder = pickWeighted(
              rebTeam,
              rebTeam.map(
                (p) =>
                  Math.max(25, p.ratings.rebounding) *
                  (p.traits.some((t) => t.id === 'glass_cleaner') ? 1.25 : 1) *
                  (p.traits.some((t) => t.id === 'rebound_chaser') ? 1.18 : 1)
              ),
              rand
            );
            box[rebounder.id].reb += 1;
            reboundPlayerId = rebounder.id;
            reboundType = isOrb ? 'offensive' : 'defensive';
            rebounderName = rebounder.name;
            if (isOrb) keepPossession = true;
            commentary = isOrb
              ? `${shooter.name} 三分偏出，${rebounder.name} 飞身点抢关键进攻篮板，为 ${offTeam.name} 赢得二次进攻！`
              : `${shooter.name} 外线三分打铁弹出，${rebounder.name} 强硬卡位保护后场篮板。`;
          }
        } else {
          // 两分进攻（先区分篮下冲框 vs 油漆区抛投/勾手 vs 三分线内中距离，让抛投/勾手真实存在命中与打铁！）
          const atRim =
            rand() <
            (0.6 +
              (shooter.tendencies.drivePct - 55) * 0.002 +
              (offTeam.tactics.offenseFocus === 'attack-paint' ? 0.1 : 0) +
              (activeAtoNow === 'post-seal' ? 0.24 : 0));
          const isPostBig = shooter.position === 'C' || shooter.position === 'PF';
          const hasFloatGame = shooter.traits.some((t) => t.id === 'float_game');
          const hasPosterPre = shooter.traits.some(
            (t) => t.id === 'posterizer' || t.id === 'aerial_wizard' || t.id === 'rise_up'
          );
          const preSelectedPaintStyle: 'post-hook' | 'floater' | null =
            atRim && (activeAtoNow === 'post-seal' || (isPostBig && rand() < (hasPosterPre ? 0.16 : 0.28)))
              ? 'post-hook'
              : atRim && hasFloatGame && rand() < (hasPosterPre ? 0.16 : 0.26)
                ? 'floater'
                : null;
          const sampled2 = sampleShotPoint(
            preSelectedPaintStyle ? 'paint-floater' : atRim ? 'rim' : 'mid',
            attackRight,
            rand
          );
          courtX = sampled2.courtX;
          courtY = sampled2.courtY;
          shotZone14 = sampled2.zone14;
          shotDistMeters = sampled2.distMeters;
          isRimAttempt = atRim && !preSelectedPaintStyle;
          box[shooter.id].fga += 1;

          const rimProtector = activeDef.reduce(
            (best, cur) =>
              cur.ratings.defense + (cur.position === 'C' || cur.position === 'PF' ? 8 : 0) >
              best.ratings.defense + (best.position === 'C' || best.position === 'PF' ? 8 : 0)
                ? cur
                : best,
            activeDef[0]
          );

          const blockBonus = atRim
            ? getBadgeBonus(rimProtector, 'rim_protector', 0.032, triggeredBadges) +
              getBadgeBonus(rimProtector, 'high_flying_denier', 0.022, triggeredBadges) +
              getBadgeBonus(rimProtector, 'pogo_stick', 0.014, triggeredBadges) -
              getBadgeBonus(shooter, 'float_game', 0.015, triggeredBadges) -
              getBadgeBonus(shooter, 'hook_specialist', 0.015, triggeredBadges) -
              getBadgeBonus(shooter, 'layup_mixmaster', 0.012, triggeredBadges)
            : 0;
          const blockChance = Math.max(
            0.012,
            (atRim ? 0.068 : 0.018) +
              Math.max(0, (rimProtector.ratings.defense - 78) * 0.002) +
              blockBonus +
              (defTeam.tactics.defenseScheme === 'drop-coverage' ? 0.022 : 0)
          );

          if (rand() < blockChance) {
            playType = 'block';
            defenderName = rimProtector.name;
            box[rimProtector.id].blk += 1;
            box[rimProtector.id].reb += 1;
            blockPlayerId = rimProtector.id;
            reboundPlayerId = rimProtector.id;
            reboundType = 'defensive';
            rebounderName = rimProtector.name;
            shotStyle =
              preSelectedPaintStyle ??
              (atRim ? ((events.length * 19 + secLeft) % 10 < 4 ? 'eurostep' : 'layup') : 'pullup');
            isRimAttempt = atRim && !preSelectedPaintStyle;
            isHighlight = true;
            commentary = preSelectedPaintStyle
              ? `禁飞区封盖！${rimProtector.name} 长臂起跳帽掉了 ${shooter.name} 的近框${preSelectedPaintStyle === 'post-hook' ? '小勾手' : '抛投'}！`
              : atRim
                ? `禁飞区封盖！${rimProtector.name} 遮天大帽直接扇飞 ${shooter.name} 的攻框！`
                : `外线飞身血帽！${rimProtector.name} 扑防封盖了 ${shooter.name} 的中距离跳投！`;
          } else {
            const zoneTemp = atRim ? shooter.hotZones.rim : shooter.hotZones.midRange;
            const zoneMod = zoneTemp === 'hot' ? 0.022 : zoneTemp === 'cold' ? -0.024 : 0;

            let twoProb =
              (atRim ? 0.625 : 0.476) +
              ((atRim ? shooter.ratings.finishing : shooter.ratings.shooting) - 78) * 0.0021 -
              (defender.ratings.defense - 78) * 0.0011 +
              offBaseBoost * 0.56 +
              offNightVar -
              defReport.defenseEffMod * 0.36 +
              (atRim ? counter.rimMod + offReport.spacingRimBonus * 0.55 : counter.midMod) +
              momentumShotMod +
              (atRim && shooterTakeoverProfile?.category === 'finishing'
                ? 0.028
                : !atRim && shooterTakeoverProfile?.category === 'shooting'
                  ? 0.026
                  : shooterTakeoverActive
                    ? 0.012
                    : 0) +
              (floorMaestroTakeover ? 0.01 : 0) -
              (defTakeoverLock ? 0.018 : 0) -
              coldHandPenalty +
              zoneMod +
              clutchBonus * 0.55 +
              benchSparkBonus * 0.55 +
              doubleTeamTeammateBonus -
              doubleTeamPenalty -
              effectiveFatiguePenalty -
              injuryOvrPenalty +
              atoAccuracyBonus -
              (atRim ? eraRules.handCheckPerimeterDefBonus * 0.45 : eraRules.handCheckPerimeterDefBonus * 0.8) +
              (defenderStamina < 55 ? 0.015 : 0);

            let twoBadgeNet = 0;
            if (atRim) {
              twoBadgeNet += getBadgeBonus(shooter, 'posterizer', 0.011, triggeredBadges);
              twoBadgeNet += getBadgeBonus(shooter, 'slasher', 0.009, triggeredBadges);
              twoBadgeNet += getBadgeBonus(shooter, 'aerial_wizard', 0.009, triggeredBadges);
              twoBadgeNet += getBadgeBonus(shooter, 'rise_up', 0.009, triggeredBadges);
              twoBadgeNet += getBadgeBonus(shooter, 'paint_prodigy', 0.009, triggeredBadges);
              twoBadgeNet += getBadgeBonus(shooter, 'layup_mixmaster', 0.008, triggeredBadges);
              twoBadgeNet += getBadgeBonus(shooter, 'hook_specialist', 0.008, triggeredBadges);
              twoBadgeNet += getBadgeBonus(shooter, 'float_game', 0.009, triggeredBadges);
              twoBadgeNet += getBadgeBonus(shooter, 'lightning_launch', 0.008, triggeredBadges);
              twoBadgeNet += getBadgeBonus(shooter, 'post_up_poet', 0.007, triggeredBadges);
              if (offTeam.tactics.offenseScheme === 'post-centric') {
                twoBadgeNet += getBadgeBonus(shooter, 'post_powerhouse', 0.016, triggeredBadges);
                twoBadgeNet -= getBadgeBonus(rimProtector, 'post_lockdown', 0.013, triggeredBadges);
              }
              twoBadgeNet -= getBadgeBonus(rimProtector, 'rim_protector', 0.016, triggeredBadges);
              twoBadgeNet -= getBadgeBonus(rimProtector, 'high_flying_denier', 0.01, triggeredBadges);
              twoBadgeNet -= getBadgeBonus(defender, 'immovable_enforcer', 0.01, triggeredBadges);
            } else {
              twoBadgeNet += getBadgeBonus(shooter, 'shifty_shooter', 0.011, triggeredBadges);
              twoBadgeNet += getBadgeBonus(shooter, 'versatile_visionary', 0.008, triggeredBadges);
              twoBadgeNet += getBadgeBonus(shooter, 'post_fade_phenom', 0.01, triggeredBadges);
              twoBadgeNet += getBadgeBonus(shooter, 'ankle_assassin', 0.008, triggeredBadges);
              if (offTeam.tactics.offenseScheme === 'pick-and-roll') {
                twoBadgeNet -= getBadgeBonus(defender, 'pick_dodger', 0.009, triggeredBadges);
              }
              twoBadgeNet -= getBadgeBonus(defender, 'lockdown', 0.014, triggeredBadges);
              twoBadgeNet -= getBadgeBonus(defender, 'three_and_d', 0.009, triggeredBadges);
            }
            twoProb += Math.max(-0.034, Math.min(0.038, twoBadgeNet));

            if (rand() < Math.max(0.24, Math.min(0.76, twoProb))) {
              const hasPoster = shooter.traits.some(
                (t) => t.id === 'posterizer' || t.id === 'aerial_wizard' || t.id === 'rise_up'
              );
              const isDunk =
                atRim &&
                !preSelectedPaintStyle &&
                (hasPoster || shooter.ratings.athleticism >= 85) &&
                rand() < (hasPoster ? 0.52 : 0.34);
              pts = 2;
              box[shooter.id].fgm += 1;
              box[shooter.id].pts += 2;
              const assistProb = activeAtoNow === 'iso-star' ? 0.05 : 0.58;
              if (rand() < assistProb && passer.id !== shooter.id) {
                box[passer.id].ast += 1;
                assistName = passer.name;
                assistPlayerId = passer.id;
              }
              if (!skipEvents) {
                isHighlight =
                  isDunk ||
                  isClutch ||
                  Boolean(triggeredBadges?.some((b) => b.tier === 'legend' || b.tier === 'hof'));
              }
              if (isDunk) {
                playType = 'dunk';
                if (!skipEvents) {
                  isRimAttempt = true;
                  // 严格统一 shotStyle 与解说：有助攻统一记 alley-oop 空接，仅无助攻前场板记 putback 补扣！
                  shotStyle = assistName
                    ? 'alley-oop'
                    : prevTransition.type === 'after-oreb'
                      ? 'putback'
                      : 'poster-dunk';
                  commentary = assistName
                    ? `${passer.name} 手术刀高抛，${shooter.name} 腾空空接单臂炸筐！`
                    : prevTransition.type === 'after-oreb'
                      ? prevTransition.triggerPlayerId === shooter.id
                        ? `${shooter.name} 抢下前场板直接原地起飞补扣炸筐！`
                        : `${shooter.name} 接前场板二次进攻腾空补扣炸筐！`
                      : `${shooter.name} 隔着 ${rimProtector.name} 起飞完成隔人海报暴扣！`;
                }
              } else if (preSelectedPaintStyle) {
                playType = 'mid-make';
                if (!skipEvents) {
                  shotStyle = preSelectedPaintStyle;
                  isRimAttempt = false;
                  commentary =
                    shotStyle === 'post-hook'
                      ? `${shooter.name} 低位背身晃肩小勾手稳稳打板命中！`
                      : `${shooter.name} 急停抛投越过 ${rimProtector.name} 指尖空心落网！`;
                }
              } else if (atRim) {
                playType = 'layup-make';
                if (!skipEvents) {
                  const hasEuroCraft =
                    shooter.traits.some(
                      (t) => t.id === 'layup_mixmaster' || t.id === 'slasher' || t.id === 'ankle_assassin'
                    ) || shooter.position === 'PG' || shooter.position === 'SG';
                  // 确定性样式分流（零额外 rand() 消耗，100% 保持同种子比赛数值与轮换复现性！）
                  const layupRoll = ((events.length * 37 + shooter.ovr * 13 + secLeft * 7) % 100) / 100;
                  if (layupRoll < (hasEuroCraft ? 0.44 : 0.24)) {
                    shotStyle = 'eurostep';
                    commentary = `${shooter.name} 蛇形欧洲步大幅横摆晃飞协防，低手挑篮打进！`;
                  } else if (layupRoll < (hasEuroCraft ? 0.62 : 0.38)) {
                    shotStyle = 'reverse-layup';
                    commentary = `${shooter.name} 沿底线钻入篮下反手拉杆反篮擦板命中！`;
                  } else {
                    shotStyle = 'layup';
                    commentary = `${shooter.name} 直线加速切入禁区高举指尖挑篮稳稳入网！`;
                  }
                  isRimAttempt = true;
                }
              } else {
                playType = 'mid-make';
                if (!skipEvents) {
                  isRimAttempt = false;
                  const isFade = shooter.traits.some((t) => t.id === 'post_fade_phenom' || t.id === 'shifty_shooter') || !assistName;
                  shotStyle = isFade ? 'fadeaway' : 'pullup';
                  commentary =
                    shotStyle === 'fadeaway'
                      ? `${shooter.name} 低位背身假动作晃肩，180° 翻身后仰跳投美如画空心入网！${isClutch ? '【关键两分！】' : ''}`
                      : `${shooter.name} 借掩护急停中距离干拔空心入网！${isClutch ? '【关键两分！】' : ''}`;
                }
              }
            } else {
              playType = 'two-miss';
              shotStyle =
                preSelectedPaintStyle ??
                (atRim ? ((events.length * 23 + secLeft) % 10 < 4 ? 'eurostep' : 'layup') : 'pullup');
              isRimAttempt = atRim && !preSelectedPaintStyle;
              const orbChance = 0.24 + counter.orbMod;
              const isOrb = rand() < orbChance;
              const rebTeam = isOrb ? activeOff : activeDef;
              const rebounder = pickWeighted(
                rebTeam,
                rebTeam.map(
                  (p) =>
                    Math.max(25, p.ratings.rebounding) *
                    (p.traits.some((t) => t.id === 'glass_cleaner') ? 1.35 : 1) *
                    (p.traits.some((t) => t.id === 'pogo_stick') ? 1.12 : 1)
                ),
                rand
              );
              box[rebounder.id].reb += 1;
              reboundPlayerId = rebounder.id;
              reboundType = isOrb ? 'offensive' : 'defensive';
              rebounderName = rebounder.name;
              if (isOrb) keepPossession = true;
              const missLabel =
                preSelectedPaintStyle === 'post-hook'
                  ? '低位小勾手'
                  : preSelectedPaintStyle === 'floater'
                    ? '禁区抛投'
                    : atRim
                      ? '攻框'
                      : '中投';
              commentary = isOrb
                ? `${shooter.name} ${missLabel}偏出，${rebounder.name} 拼下关键前场篮板，${offTeam.name} 获得二次进攻！`
                : `${shooter.name} 面对严防${missLabel}偏出，${rebounder.name} 牢牢保护后场篮板。`;
            }
          }
        }
      }

      if (pts > 0) {
        if (homeHasBall) {
          homeScore += pts;
          quarterScores.home[quarter - 1] += pts;
        } else {
          awayScore += pts;
          quarterScores.away[quarter - 1] += pts;
        }
        // 更新连续得分攻击波
        if (runTeamId === offTeam.id) {
          runPoints += pts;
        } else {
          runTeamId = offTeam.id;
          runPoints = pts;
        }
      }

      // 更新 Hawkes 互激势头（正=主队，负=客队）与 NBA 2K27 球员 Takeover 能量条
      const dirSign = homeHasBall ? 1 : -1;
      if (playType === 'dunk' || (playType === 'three-make' && isClutch)) {
        momentum += dirSign * 18;
      } else if (playType === 'three-make') {
        momentum += dirSign * 13;
      } else if (playType === 'layup-make' || playType === 'mid-make') {
        momentum += dirSign * 8;
      } else if (playType === 'free-throws' && pts > 0) {
        momentum += dirSign * (pts * 3);
      } else if (playType === 'steal' || playType === 'block') {
        momentum -= dirSign * 14;
      } else if (playType === 'turnover') {
        momentum -= dirSign * 7;
      } else if (keepPossession) {
        momentum += dirSign * 6;
      } else {
        momentum -= dirSign * 4;
      }
      momentum = Math.max(-100, Math.min(100, Math.round(momentum)));

      // 递减在场已有 Takeover 回合数并自然衰减未充能满的冷却能量，确保 Takeover 是稀缺高光时刻（单场约 2–5 次爆发）
      for (const p of [...homeFive, ...awayFive]) {
        if ((takeoverLeft[p.id] ?? 0) > 0) {
          takeoverLeft[p.id] = Math.max(0, takeoverLeft[p.id] - 1);
        } else if ((takeoverMeter[p.id] ?? 0) > 0) {
          takeoverMeter[p.id] = Math.max(0, takeoverMeter[p.id] - 2);
        }
      }
      const addTakeover = (pid: string, delta: number, playerObj?: Player) => {
        if ((takeoverLeft[pid] ?? 0) > 0) return;
        const nextVal = Math.max(0, Math.min(100, (takeoverMeter[pid] ?? 0) + delta));
        takeoverMeter[pid] = nextVal;
        if (nextVal >= 100 && playerObj && playerObj.ovr >= 80) {
          takeoverMeter[pid] = 0;
          takeoverLeft[pid] = 4;
          if (!skipEvents) {
            const prof = getTakeoverProfile(playerObj);
            if (!commentary.includes('统治模式')) {
              commentary += ` 🔥 ${playerObj.name} 点燃 2K27【${prof.label}】统治模式！`;
            }
            isHighlight = true;
          }
        }
      };

      if (pts > 0) {
        coldStreak[shooter.id] = 0;
        addTakeover(shooter.id, playType === 'dunk' || playType === 'three-make' ? 22 : 14, shooter);
        if (assistPlayerId) {
          const ap = activeOff.find((p) => p.id === assistPlayerId);
          addTakeover(assistPlayerId, 8, ap);
        }
      } else if (playType === 'three-miss' || playType === 'two-miss' || playType === 'block') {
        coldStreak[shooter.id] = Math.min(4, (coldStreak[shooter.id] ?? 0) + 1);
        takeoverMeter[shooter.id] = Math.max(0, (takeoverMeter[shooter.id] ?? 0) - 18);
      }
      if (stealPlayerId) {
        const sp = activeDef.find((p) => p.id === stealPlayerId);
        addTakeover(stealPlayerId, 16, sp);
      }
      if (blockPlayerId) {
        const bp = activeDef.find((p) => p.id === blockPlayerId);
        addTakeover(blockPlayerId, 18, bp);
      }

      let endCourtX: number | undefined;
      let endCourtY: number | undefined;
      if (skipEvents) {
        eventIdx++;
      } else {
      const activeTakeovers = buildActiveTakeoversList(homeFive, awayFive);
      const staminaSnapshot = buildStaminaSnapshot();

      // 推导本回合真实战术跑位类型、控球推进者与挡拆掩护人（不消耗 rand()，100% 保持原蒙特卡洛仿真分布）
      // 空间联动：生断反击时抢断者始终是第一持球推进人（绝不先原地倒手给第 3 人再传！）
      const triggerOnOff = prevTransition.triggerPlayerId
        ? activeOff.find((p) => p.id === prevTransition.triggerPlayerId)
        : undefined;
      const preferTriggerHandler =
        Boolean(triggerOnOff) &&
        (prevTransition.type === 'after-steal' ||
          (!assistPlayerId &&
            prevTransition.type === 'after-oreb' &&
            triggerOnOff?.id === shooter.id));

      const ballHandler =
        prevTransition.type === 'after-steal' && triggerOnOff
          ? triggerOnOff
          : (activeOff.find((p) => p.id === assistPlayerId) ??
            (preferTriggerHandler ? triggerOnOff : undefined) ??
            activeOff.reduce(
              (best, cur) =>
                (cur.position === 'PG' ? 12 : cur.position === 'SG' ? 4 : 0) + cur.ratings.playmaking >
                (best.position === 'PG' ? 12 : best.position === 'SG' ? 4 : 0) + best.ratings.playmaking
                  ? cur
                  : best,
              activeOff[0]
            ));
      const screenerCandidates = activeOff.filter(
        (p) => p.id !== ballHandler.id && p.id !== shooter.id
      );
      const screener =
        screenerCandidates.find((p) => p.position === 'C' || p.position === 'PF') ??
        screenerCandidates[0] ??
        ballHandler;

      // 权威空间路径契约（0..100 球场坐标）：startCourt -> outletCourt -> court(finish) -> endCourt
      // 严格保证：前场抢断/前场板/后场板任何传球只沿进攻方向推进或留在进攻前场，绝不回传后场！
      const clampCX = (x: number) => Math.max(4, Math.min(96, Math.round(x * 10) / 10));
      const clampCY = (y: number) => Math.max(8, Math.min(92, Math.round(y * 10) / 10));
      const dir = attackRight ? 1 : -1;

      let startCourtX: number;
      let startCourtY: number;
      if (prevTransition.type === 'tipoff') {
        startCourtX = 50;
        startCourtY = 50;
      } else if (prevTransition.type === 'after-make') {
        startCourtX = prevTransition.ballX ?? (attackRight ? 5 : 95);
        startCourtY = prevTransition.ballY ?? 54;
      } else if (prevTransition.type === 'after-tov') {
        startCourtX = clampCX(prevTransition.ballX ?? (attackRight ? 38 : 62));
        startCourtY = (prevTransition.ballY ?? 50) >= 50 ? 92 : 8;
      } else {
        // after-steal / after-dreb / after-block / after-oreb 严格承接上一回合终点的真实球坐标！
        startCourtX = clampCX(
          prevTransition.ballX ??
            (prevTransition.type === 'after-oreb'
              ? placeX(8)
              : prevTransition.type === 'after-steal'
                ? 50
                : attackRight
                  ? 14
                  : 86)
        );
        startCourtY = clampCY(prevTransition.ballY ?? 50);
      }

      let outletCourtX: number;
      let outletCourtY: number;
      if (prevTransition.type === 'after-oreb') {
        // 前场进攻篮板：球已在进攻前场禁区，禁止任何越过中线回传后场的违例传球！
        if (ballHandler.id === prevTransition.triggerPlayerId) {
          outletCourtX = startCourtX;
          outletCourtY = startCourtY;
        } else {
          // 仅在前场三分线内侧/弧顶(>= 56 或 <= 44)分球重组二次进攻
          outletCourtX = attackRight
            ? Math.max(58, Math.min(82, courtX - 4))
            : Math.min(42, Math.max(18, courtX + 4));
          outletCourtY = clampCY(courtY >= 50 ? Math.max(22, courtY - 16) : Math.min(78, courtY + 16));
        }
      } else if (prevTransition.type === 'after-steal') {
        // 生断反击：若抢断者本人带球则零回传直推；若分球队友，必须严格向前传给快下接应点！
        if (ballHandler.id === prevTransition.triggerPlayerId) {
          outletCourtX = startCourtX;
          outletCourtY = startCourtY;
        } else {
          const leadX = startCourtX + dir * 16;
          outletCourtX = attackRight
            ? Math.max(startCourtX, Math.min(86, Math.max(startCourtX + 6, Math.min(courtX - 3, leadX))))
            : Math.min(startCourtX, Math.max(14, Math.min(startCourtX - 6, Math.max(courtX + 3, leadX))));
          outletCourtY = clampCY(courtY >= 50 ? 28 : 72);
        }
      } else if (prevTransition.type === 'after-dreb' || prevTransition.type === 'after-block') {
        // 防守篮板/盖帽收球出球：严格向前交给翼侧接应控卫
        outletCourtX = attackRight
          ? Math.max(startCourtX + 10, Math.min(46, Math.max(30, startCourtX + 18)))
          : Math.min(startCourtX - 10, Math.max(54, Math.min(70, startCourtX - 18)));
        outletCourtY = clampCY(startCourtY >= 50 ? 32 : 68);
      } else if (prevTransition.type === 'after-make') {
        outletCourtX = attackRight ? 18 : 82;
        outletCourtY = clampCY(startCourtY >= 50 ? 40 : 60);
      } else {
        outletCourtX = attackRight
          ? Math.max(startCourtX, Math.min(72, startCourtX + 8))
          : Math.min(startCourtX, Math.max(28, startCourtX - 8));
        outletCourtY = clampCY(50 + (startCourtY >= 50 ? -14 : 14));
      }

      // 推导本回合结束时球的真实物理落点，无损传入下一回合 startCourtX / startCourtY！
      if (playType === 'steal') {
        // 抢断者在抢断点接管球权，并向自己进攻方向(-dir)迈出启动推进步
        endCourtX = clampCX(courtX - dir * 10);
        endCourtY = clampCY(courtY * 0.72 + 14);
      } else if (reboundPlayerId) {
        // 投篮打铁 / 盖帽扇飞 / 末罚偏出：确定性篮板落点（零额外 rand() 消耗，前场/后场精确对齐！）
        const rebDist = playType === 'block' ? 12 + ((eventIdx * 11) % 10) : 6 + ((eventIdx * 17) % 10);
        endCourtX = placeX(rebDist);
        const rebSide = eventIdx % 2 === 0 ? 1 : -1;
        endCourtY = clampCY(50 + rebSide * (8 + ((eventIdx * 13) % 14)));
      } else if (pts > 0) {
        // 投篮/暴扣/罚球命中：球从篮筐正下方落入底线发球区
        endCourtX = attackRight ? 95 : 5;
        endCourtY = courtY >= 50 ? 58 : 42;
      } else {
        // 非抢断失误死球：边线发球点
        endCourtX = clampCX(courtX);
        endCourtY = courtY >= 50 ? 92 : 8;
      }

      const effectiveDefenderId = blockPlayerId ?? stealPlayerId ?? defender.id;
      const isTransitionFastBreak =
        prevTransition.type === 'after-steal' ||
        prevTransition.type === 'after-block' ||
        (prevTransition.type === 'after-dreb' &&
          (offTeam.tactics.offenseScheme === 'seven-seconds' ||
            playType === 'dunk' ||
            eventIdx % 4 === 0));

      let playCall: SimPlayCall;
      if (playType === 'free-throws') {
        playCall = 'free-throws';
      } else if (activeAtoNow === 'iso-star') {
        playCall = 'iso-drive';
      } else if (activeAtoNow === 'pnr-mismatch') {
        playCall = 'pick-and-roll';
      } else if (activeAtoNow === 'post-seal') {
        playCall = 'post-up';
      } else if (activeAtoNow === 'elevator-three') {
        playCall = 'five-out-motion';
      } else if (prevTransition.type === 'after-oreb') {
        playCall = 'second-chance';
      } else if (isTransitionFastBreak) {
        playCall = 'fast-break';
      } else if (
        offTeam.tactics.offenseScheme === 'post-centric' &&
        (shooter.position === 'C' || shooter.position === 'PF') &&
        playType !== 'three-make' &&
        playType !== 'three-miss'
      ) {
        playCall = 'post-up';
      } else if (
        offTeam.tactics.offenseScheme === 'pick-and-roll' ||
        (assistPlayerId && (playType === 'dunk' || playType === 'layup-make' || playType === 'mid-make'))
      ) {
        playCall = 'pick-and-roll';
      } else if (
        offTeam.tactics.offenseScheme === 'pace-and-space' ||
        offTeam.tactics.offenseScheme === 'motion'
      ) {
        playCall = 'five-out-motion';
      } else if (
        !assistPlayerId &&
        (playType === 'dunk' || playType === 'layup-make' || playType === 'two-miss' || playType === 'block')
      ) {
        playCall = 'iso-drive';
      } else {
        playCall = 'horns-set';
      }

      const setupPrefix =
        prevTransition.type === 'after-steal'
          ? `生断转换！${offTeam.name} 顺势下快攻，`
          : prevTransition.type === 'after-oreb'
            ? `二次进攻！${offTeam.name} 抢下前场板立刻重组，`
            : prevTransition.type === 'after-dreb' && playCall === 'fast-break'
              ? `后场长传反击！${ballHandler.name} 高速推进，`
              : prevTransition.type === 'after-make'
                ? `${offTeam.name} 底线发球推进，`
                : prevTransition.type === 'tipoff'
                  ? `新节开打，${ballHandler.name} 控球过半场，`
                  : `${ballHandler.name} 稳住节奏过半场，`;

      const liveSetupText =
        playCall === 'free-throws'
          ? `${shooter.name} 杀入内线造犯规，站上罚球线准备执行罚球...`
          : playCall === 'fast-break'
            ? `${setupPrefix}${shooter.name} 全速切入前场寻找终结机会...`
            : playCall === 'second-chance'
              ? `${setupPrefix}${shooter.name} 在禁区与外线拉扯出空当...`
              : playCall === 'pick-and-roll'
                ? `${setupPrefix}呼叫 ${screener.name} 上提高位挡拆，${shooter.name} 借掩护寻机出手...`
                : playCall === 'post-up'
                  ? `${setupPrefix}球吊给低位要球的 ${shooter.name} 单打 ${defender.name}...`
                  : playCall === 'five-out-motion'
                    ? `${setupPrefix}五外阵型快速传导，${shooter.name} 无球兜出接球准备出手...`
                    : playCall === 'iso-drive'
                      ? `${setupPrefix}队友拉开空间，${shooter.name} 弧顶单挑 ${defender.name} 强突...`
                      : `${setupPrefix}落位牛角战术，${shooter.name} 借双掩护兜出接球...`;

      const defScheme = defTeam.tactics.defenseScheme;
      const defSchemeShortLabel =
        defScheme === 'switch-everything'
          ? '无限换防'
          : defScheme === 'blitz-pnr'
            ? '延误夹击'
            : defScheme === 'drop-coverage'
              ? '沉退护筐'
              : defScheme === 'zone-2-3'
                ? '2-3联防'
                : '收缩禁区';

      // 回合内多拍战术脚本（确定性生成、严格零 rand() 消耗，所有节点坐标严格遵守进攻方向与空间连续性）
      const connectorCandidates = activeOff.filter(
        (p) => p.id !== ballHandler.id && p.id !== shooter.id
      );
      const connector =
        connectorCandidates.find((p) => p.id !== screener.id) ??
        connectorCandidates[0] ??
        ballHandler;
      const frontX = (distFromRim: number) =>
        attackRight
          ? Math.max(54, Math.min(92, 92 - distFromRim))
          : Math.min(46, Math.max(8, 8 + distFromRim));

      const tacticalScript: SimTacticalBeat[] = [];
      if (playCall === 'pick-and-roll') {
        const pnrStartX = frontX(28);
        const pnrStartY = clampCY(courtY >= 50 ? 34 : 66);
        const pnrSplitX = frontX(21);
        const pnrSplitY = clampCY(50 + (courtY >= 50 ? 8 : -8));
        tacticalScript.push({
          type: 'screen-switch',
          fromPlayerId: ballHandler.id,
          toPlayerId: ballHandler.id,
          helperPlayerId: screener.id,
          fromX: pnrStartX,
          fromY: pnrStartY,
          toX: pnrSplitX,
          toY: pnrSplitY,
          label: `高位挡拆 · ${defSchemeShortLabel}`,
        });
        tacticalScript.push({
          type: 'drive-kick',
          fromPlayerId: ballHandler.id,
          toPlayerId: shooter.id,
          helperPlayerId: screener.id,
          fromX: pnrSplitX,
          fromY: pnrSplitY,
          toX: courtX,
          toY: courtY,
          label: ballHandler.id === shooter.id ? '借掩护切入攻击' : '挡拆突分传导',
        });
      } else if (playCall === 'five-out-motion' || playCall === 'horns-set') {
        const topX = frontX(30);
        const topY = clampCY(courtY >= 50 ? 28 : 72);
        const wingX = frontX(24);
        const wingY = clampCY(courtY >= 50 ? 74 : 26);
        tacticalScript.push({
          type: 'swing-pass',
          fromPlayerId: ballHandler.id,
          toPlayerId: connector.id,
          fromX: topX,
          fromY: topY,
          toX: wingX,
          toY: wingY,
          label: '强弱侧弧顶转移',
        });
        tacticalScript.push({
          type: 'pin-down',
          fromPlayerId: connector.id,
          toPlayerId: shooter.id,
          helperPlayerId: screener.id,
          fromX: wingX,
          fromY: wingY,
          toX: courtX,
          toY: courtY,
          label: '无球掩护兜出接球',
        });
      } else if (playCall === 'fast-break') {
        // 快攻反击：1打0 抢断本人直接一条龙直冲篮筐（零多余传球！）；2打1 才由抢断者行进间向前直塞领跑队友！
        const fbFromX = attackRight
          ? Math.min(courtX, Math.max(outletCourtX, Math.min(courtX - 8, outletCourtX + 10)))
          : Math.max(courtX, Math.min(outletCourtX, Math.max(courtX + 8, outletCourtX - 10)));
        const fbToX = attackRight ? Math.max(fbFromX, courtX) : Math.min(fbFromX, courtX);
        tacticalScript.push({
          type: 'fastbreak-split',
          fromPlayerId: ballHandler.id,
          toPlayerId: shooter.id,
          helperPlayerId: connector.id,
          fromX: clampCX(fbFromX),
          fromY: clampCY(50 + (courtY >= 50 ? -12 : 12)),
          toX: clampCX(fbToX),
          toY: courtY,
          label:
            ballHandler.id === shooter.id
              ? '生断一条龙快攻直杀篮筐'
              : '2打1快攻前场领跑直塞',
        });
      } else if (playCall === 'post-up') {
        tacticalScript.push({
          type: 'post-entry',
          fromPlayerId: ballHandler.id,
          toPlayerId: shooter.id,
          fromX: frontX(25),
          fromY: clampCY(courtY >= 50 ? 76 : 24),
          toX: courtX,
          toY: courtY,
          label: '翼侧吊球低位背打',
        });
      } else if (playCall === 'second-chance') {
        const scFromX = attackRight ? Math.max(56, outletCourtX) : Math.min(44, outletCourtX);
        tacticalScript.push({
          type: 'drive-kick',
          fromPlayerId: ballHandler.id,
          toPlayerId: shooter.id,
          fromX: clampCX(scFromX),
          fromY: outletCourtY,
          toX: courtX,
          toY: courtY,
          label: '前场板二次分球',
        });
      } else if (playCall === 'iso-drive') {
        tacticalScript.push({
          type: 'drive-kick',
          fromPlayerId: ballHandler.id,
          toPlayerId: shooter.id,
          fromX: frontX(29),
          fromY: clampCY(courtY >= 50 ? 64 : 36),
          toX: courtX,
          toY: courtY,
          label: ballHandler.id === shooter.id ? '拉开空间单挑强突' : '突破分球外线',
        });
      }

      const finalWorldX = courtToWorldX(courtX);
      const finalWorldZ = courtToWorldZ(courtY);
      const resolvedZone14 = shotZone14 ?? classifyShotZone14(finalWorldX, finalWorldZ, attackRight);
      const resolvedDistMeters =
        shotDistMeters ?? Number(distanceToHoopMeters(finalWorldX, finalWorldZ, attackRight).toFixed(2));
      const actorBoxLine = box[shooter.id];

      events.push({
        index: eventIdx++,
        quarter,
        clockStr: formatClock(secLeft),
        secondsRemaining: secLeft,
        offenseTeamId: offTeam.id,
        defenseTeamId: defTeam.id,
        type: playType,
        points: pts,
        actorId: shooter.id,
        actorName: shooter.name,
        actorJersey: shooter.jersey,
        assistName,
        assistPlayerId,
        reboundPlayerId,
        stealPlayerId,
        blockPlayerId,
        ftMade,
        ftAttempted,
        ftResults,
        elapsedSeconds: elapsed,
        onCourtIds: [...homeFive.map((p) => p.id), ...awayFive.map((p) => p.id)],
        homeOnCourt: toOnCourtList(homeFive),
        awayOnCourt: toOnCourtList(awayFive),
        substitutions: substitutions.length > 0 ? substitutions : undefined,
        staminaSnapshot,
        defenderId: effectiveDefenderId,
        defenderName: defenderName ?? defender.name,
        ballHandlerId: ballHandler.id,
        screenerId: screener.id,
        transitionType: prevTransition.type,
        transitionTriggerPlayerId: prevTransition.triggerPlayerId,
        deadBallType,
        playCall,
        defenseScheme: defScheme,
        tacticalScript: tacticalScript.length > 0 ? tacticalScript : undefined,
        shotStyle,
        shotZone14: resolvedZone14,
        shotDistMeters: resolvedDistMeters,
        isRimAttempt,
        actorBoxSnapshot: actorBoxLine
          ? {
              pts: actorBoxLine.pts,
              reb: actorBoxLine.reb,
              ast: actorBoxLine.ast,
              stl: actorBoxLine.stl,
              blk: actorBoxLine.blk,
              fgm: actorBoxLine.fgm,
              fga: actorBoxLine.fga,
              tpm: actorBoxLine.tpm,
              tpa: actorBoxLine.tpa,
              pf: actorBoxLine.pf ?? 0,
            }
          : undefined,
        preHomeScore,
        preAwayScore,
        liveSetupText,
        momentum,
        runTeamId,
        runPoints,
        homeQuarterFouls,
        awayQuarterFouls,
        homeInBonus: awayQuarterFouls >= 5,
        awayInBonus: homeQuarterFouls >= 5,
        foulPlayerId,
        foulPlayerName,
        foulCountAfter,
        fouledOutPlayerId,
        reboundType,
        rebounderName,
        shotClockStart,
        shotClockRemaining,
        activeTakeovers,
        startCourtX,
        startCourtY,
        outletCourtX,
        outletCourtY,
        endCourtX,
        endCourtY,
        courtX,
        courtY,
        homeScore,
        awayScore,
        homeWinProb: computeWinProb(homeScore, awayScore, quarter, secLeft, homeEdge),
        homeAvgStamina: avgStamina(homeFive),
        awayAvgStamina: avgStamina(awayFive),
        triggeredBadges: [...(triggeredBadges ?? [])]
          .sort((a, b) => BADGE_TIER_RANK[b.tier] - BADGE_TIER_RANK[a.tier])
          .slice(0, 4),
        isHighlight,
        commentary,
      });
      }

      // 更新下一回合的因果衔接上下文（含精确球权终点坐标与真正收球人 ID，彻底打通模拟与动画空间链路！）
      if (playType === 'steal') {
        prevTransition = {
          type: 'after-steal',
          triggerPlayerId: stealPlayerId,
          ballX: endCourtX,
          ballY: endCourtY,
        };
      } else if (playType === 'block') {
        prevTransition = {
          type: 'after-block',
          triggerPlayerId: reboundPlayerId ?? blockPlayerId,
          ballX: endCourtX,
          ballY: endCourtY,
        };
      } else if (playType === 'turnover') {
        prevTransition = { type: 'after-tov', ballX: endCourtX, ballY: endCourtY };
      } else if (fouledOutPlayerId) {
        // NBA 规则：6 犯毕业必须立刻通过裁判死球执裁换人离场，严禁 6 犯球员因罚球篮板继续留场打球或领到第 7 犯！
        prevTransition = { type: 'after-tov', ballX: endCourtX, ballY: endCourtY };
      } else if (reboundPlayerId) {
        prevTransition = {
          type: keepPossession ? 'after-oreb' : 'after-dreb',
          triggerPlayerId: reboundPlayerId,
          ballX: endCourtX,
          ballY: endCourtY,
        };
      } else {
        prevTransition = { type: 'after-make', ballX: endCourtX, ballY: endCourtY };
      }

      // 标记本回合是否产生死球（6犯毕业强制死球换人 / 罚球末罚命中 / 界外失误），供下一回合开启合法 NBA 换人窗口
      prevWasDeadBall =
        Boolean(fouledOutPlayerId) ||
        (playType === 'free-throws' && !reboundPlayerId) ||
        playType === 'turnover';

      // 抢下进攻篮板保留球权继续二次进攻，否则交换球权！
      if (!keepPossession) {
        homeHasBall = !homeHasBall;
      }
    }
  };

  const startQuarter = checkpoint?.quarter ?? 1;
  for (let q = startQuarter; q <= 4; q++) {
    const dur = q === startQuarter && checkpoint ? checkpoint.secondsRemaining : 720;
    if (dur > 0) simulateQuarter(q, dur);
  }
  let ot = 5;
  if (checkpoint && startQuarter > 4) {
    if (checkpoint.secondsRemaining > 4) {
      simulateQuarter(startQuarter, checkpoint.secondsRemaining);
    }
    ot = startQuarter + 1;
  }
  while (homeScore === awayScore && ot <= 7) {
    simulateQuarter(ot, 300);
    ot++;
  }
  if (homeScore === awayScore) {
    // 3 加时仍平局：压哨绝杀 2 分真实记入主队健康且未 6 犯毕业核心数据与完整回合遥测，严格保持 BoxScore 得分 === 比分板！
    const preHome3OT = homeScore;
    const preAway3OT = awayScore;
    homeScore += 2;
    quarterScores.home[quarterScores.home.length - 1] += 2;
    const finalOtQ = Math.max(5, quarterScores.home.length);
    const homeFiveFinal = pickOnCourtFive(homeTeam, homeRot, finalOtQ, 4, true);
    const awayFiveFinal = pickOnCourtFive(awayTeam, awayRot, finalOtQ, 4, true);
    const hero =
      homeFiveFinal.find((p) => !injuredInGame.has(p.id) && (foulsMap[p.id] ?? 0) < 6) ??
      homeRot.starters.find((p) => !injuredInGame.has(p.id) && (foulsMap[p.id] ?? 0) < 6) ??
      homeRot.fullPool.find((p) => !injuredInGame.has(p.id) && (foulsMap[p.id] ?? 0) < 6) ??
      homeRot.starters[0] ??
      homeRot.fullPool[0];
    if (hero) {
      ensureBoxEntry(hero);
      box[hero.id].pts += 2;
      box[hero.id].fgm += 1;
      box[hero.id].fga += 1;
      for (const pl of [...homeFiveFinal, ...awayFiveFinal]) {
        ensureBoxEntry(pl);
        minutesSecMap[pl.id] = (minutesSecMap[pl.id] ?? 0) + 4;
      }
      if (!skipEvents) {
      const lastPrevEv = events[events.length - 1];
      const finalDef = awayFiveFinal[0] ?? awayRot.fullPool[0];
      const buildOt3Subs = (teamId: string, prevFive: Player[], nextFive: Player[]): SimSubstitution[] => {
        if (prevFive.length !== 5) return [];
        const prevIds = new Set(prevFive.map((p) => p.id));
        const nextIds = new Set(nextFive.map((p) => p.id));
        const outgoing = prevFive.filter((p) => !nextIds.has(p.id));
        const incoming = nextFive.filter((p) => !prevIds.has(p.id));
        const pairs = Math.min(outgoing.length, incoming.length);
        const list: SimSubstitution[] = [];
        for (let k = 0; k < pairs; k++) {
          const outP = outgoing[k];
          const inP = incoming[k];
          list.push({
            teamId,
            outPlayer: { id: outP.id, name: outP.name, englishName: outP.englishName, jersey: outP.jersey, pos: outP.position },
            inPlayer: { id: inP.id, name: inP.name, englishName: inP.englishName, jersey: inP.jersey, pos: inP.position },
            reason: 'clutch',
          });
        }
        return list;
      };
      const ot3Subs: SimSubstitution[] = [
        ...buildOt3Subs(homeTeam.id, curHomeFive, homeFiveFinal),
        ...buildOt3Subs(awayTeam.id, curAwayFive, awayFiveFinal),
      ];
      const heroBox = box[hero.id];
      events.push({
        index: events.length,
        quarter: finalOtQ,
        clockStr: '00:00',
        secondsRemaining: 0,
        elapsedSeconds: 4,
        offenseTeamId: homeTeam.id,
        defenseTeamId: awayTeam.id,
        actorId: hero.id,
        actorName: hero.name,
        actorJersey: hero.jersey,
        onCourtIds: [...homeFiveFinal.map((p) => p.id), ...awayFiveFinal.map((p) => p.id)],
        homeOnCourt: toOnCourtList(homeFiveFinal),
        awayOnCourt: toOnCourtList(awayFiveFinal),
        substitutions: ot3Subs.length > 0 ? ot3Subs : undefined,
        staminaSnapshot: buildStaminaSnapshot(),
        defenderId: finalDef?.id,
        defenderName: finalDef?.name,
        ballHandlerId: hero.id,
        transitionType: 'after-tov',
        deadBallType: 'official-timeout',
        defenseScheme: awayTeam.tactics.defenseScheme,
        playCall: 'iso-drive',
        shotStyle: 'fadeaway',
        shotZone14: 'mid_center',
        shotDistMeters: 4.5,
        isRimAttempt: false,
        actorBoxSnapshot: heroBox
          ? {
              pts: heroBox.pts,
              reb: heroBox.reb,
              ast: heroBox.ast,
              stl: heroBox.stl,
              blk: heroBox.blk,
              fgm: heroBox.fgm,
              fga: heroBox.fga,
              tpm: heroBox.tpm,
              tpa: heroBox.tpa,
              pf: heroBox.pf ?? 0,
            }
          : undefined,
        preHomeScore: preHome3OT,
        preAwayScore: preAway3OT,
        liveSetupText: `三加时最后 4 秒！${hero.name} 接球单挑出手压哨绝杀...`,
        momentum: 100,
        runTeamId: homeTeam.id,
        runPoints: runTeamId === homeTeam.id ? runPoints + 2 : 2,
        homeQuarterFouls: lastPrevEv?.homeQuarterFouls ?? 0,
        awayQuarterFouls: lastPrevEv?.awayQuarterFouls ?? 0,
        homeInBonus: (lastPrevEv?.awayQuarterFouls ?? 0) >= 5,
        awayInBonus: (lastPrevEv?.homeQuarterFouls ?? 0) >= 5,
        shotClockStart: 24,
        shotClockRemaining: 0,
        activeTakeovers: buildActiveTakeoversList(homeFiveFinal, awayFiveFinal),
        type: 'mid-make',
        points: 2,
        homeScore,
        awayScore,
        homeWinProb: 100,
        courtX: 84,
        courtY: 50,
        commentary: `三加时压哨绝杀！${hero.name} 漂移后仰跳投一剑封喉！`,
        isHighlight: true,
        triggeredBadges: [{ id: 'clutch', name: '关键先生', tier: 'gold' }],
        homeAvgStamina: avgStamina(homeFiveFinal),
        awayAvgStamina: avgStamina(awayFiveFinal),
      });
      }
    }
  }

  // 结算每名球员的本场出场分钟、终场体能与赛后持久疲劳度更新
  const fatigueUpdates: Record<string, number> = {};
  for (const p of [...homeRoster, ...awayRoster]) {
    const rawSec = minutesSecMap[p.id] ?? 0;
    // 只要短暂登场（哪怕 < 30 秒），至少记 1 分钟，防止登场得分/篮板被四舍五入为 0 分钟而丢弃统计！
    const playedMin = rawSec > 0 ? Math.max(1, Math.round(rawSec / 60)) : 0;
    if (box[p.id]) {
      box[p.id].minutesPlayed = playedMin;
      box[p.id].endStamina = Math.round(staminaMap[p.id] ?? 80);
    }
    if (playedMin >= 28) {
      const gain = Math.round((playedMin - 24) * 0.72 + (p.age >= 33 ? 4 : 0));
      fatigueUpdates[p.id] = Math.min(92, p.fatigue + gain);
    } else if (playedMin >= 12) {
      fatigueUpdates[p.id] = Math.max(5, Math.min(85, p.fatigue + 2));
    } else {
      // 未出场或出场时间极少：深度恢复体能
      fatigueUpdates[p.id] = Math.max(4, p.fatigue - 14);
    }
  }

  const winnerTeamId = homeScore > awayScore ? homeTeam.id : awayTeam.id;
  const winnerLines = Object.values(box).filter((b) => b.teamId === winnerTeamId);
  const allBoxLines = Object.values(box);
  const mvpCandidates = winnerLines.length > 0 ? winnerLines : allBoxLines;
  const mvp = mvpCandidates.reduce((best, cur) => {
    const scoreCur = cur.pts * 1.25 + cur.reb * 0.9 + cur.ast * 1.2 + cur.stl * 1.5 + cur.blk * 1.5;
    const scoreBest = best.pts * 1.25 + best.reb * 0.9 + best.ast * 1.2 + best.stl * 1.5 + best.blk * 1.5;
    return scoreCur > scoreBest ? cur : best;
  }, mvpCandidates[0]);

  return {
    gameId,
    homeTeamId: homeTeam.id,
    awayTeamId: awayTeam.id,
    homeScore,
    awayScore,
    quarterScores,
    events,
    finalBoxScore: box,
    mvp,
    homeTacticsReport,
    awayTacticsReport,
    matchupSummary: homeOffCounter.summary,
    fatigueUpdates,
    newInjuries,
    homeNightVariance,
    awayNightVariance,
  };
}

/**
 * 将单场真实 Box Score 就地累加进已浅拷贝的球员表（仅覆盖本场出战的 ~20 名球员，彻底消除 O(G×P) 全联盟浅拷贝！）
 */
export function accumulateBoxScoreToSeasonStatsMutable(
  players: Record<string, Player>,
  boxScoreOrSim: FullGameSimulation['finalBoxScore'] | Pick<FullGameSimulation, 'finalBoxScore'>,
  _isPlayoff = false,
  seasonYear = 2027
): Record<string, Player> {
  const eraRulesForFallback = getEraRulesProfile(seasonYear);
  const boxScore: Record<string, PlayerBoxLine> =
    'finalBoxScore' in boxScoreOrSim &&
    boxScoreOrSim.finalBoxScore !== null &&
    typeof boxScoreOrSim.finalBoxScore === 'object' &&
    typeof (boxScoreOrSim as unknown as PlayerBoxLine).minutesPlayed !== 'number'
      ? (boxScoreOrSim as Pick<FullGameSimulation, 'finalBoxScore'>).finalBoxScore
      : (boxScoreOrSim as Record<string, PlayerBoxLine>);

  for (const [pid, line] of Object.entries(boxScore)) {
    const prev = players[pid];
    if (!prev || line.minutesPlayed <= 0) continue;
    const oldGp = prev.stats.gp;
    const newGp = oldGp + 1;
    const blend = (oldAvg: number, curVal: number) =>
      Number(((oldAvg * oldGp + curVal) / newGp).toFixed(1));

    const prevPts = prev.stats.totalPts ?? Math.round(prev.stats.ppg * oldGp);
    const prevFga = prev.stats.totalFga ?? Math.round(oldGp * Math.max(1, prev.stats.ppg * 0.72));
    const prevFgm = prev.stats.totalFgm ?? Math.round(prevFga * (prev.stats.fgPct / 100));
    // 依据球员真实三分倾向 × 时代三分缩放系数推算历史累计三分出手（告别一刀切 0.36）
    const fallbackThreeShare = Math.max(
      0.03,
      Math.min(
        0.65,
        ((prev.tendencies?.threePtPct ?? 55) / 100) * 0.55 * eraRulesForFallback.threePointAttemptScale
      )
    );
    const prevTpa =
      prev.stats.totalTpa ?? Math.min(prevFga, Math.round(prevFga * fallbackThreeShare));
    const prevTpm = prev.stats.totalTpm ?? Math.round(prevTpa * (prev.stats.tpPct / 100));
    const prevFta = prev.stats.totalFta ?? Math.round(oldGp * Math.max(0.5, prev.stats.ppg * 0.22));
    const prevFtm = prev.stats.totalFtm ?? Math.round(prevFta * (prev.stats.ftPct / 100));

    const totalPts = prevPts + line.pts;
    const totalFgm = prevFgm + line.fgm;
    const totalFga = prevFga + line.fga;
    const totalTpm = prevTpm + line.tpm;
    const totalTpa = prevTpa + line.tpa;
    const totalFtm = prevFtm + (line.ftm ?? 0);
    const totalFta = prevFta + (line.fta ?? 0);

    const fgPct = totalFga > 0 ? Number(((totalFgm / totalFga) * 100).toFixed(1)) : prev.stats.fgPct;
    const tpPct = totalTpa > 0 ? Number(((totalTpm / totalTpa) * 100).toFixed(1)) : prev.stats.tpPct;
    const ftPct = totalFta > 0 ? Number(((totalFtm / totalFta) * 100).toFixed(1)) : prev.stats.ftPct;

    players[pid] = {
      ...prev,
      integrationGamesLeft:
        prev.integrationGamesLeft && prev.integrationGamesLeft > 1
          ? prev.integrationGamesLeft - 1
          : undefined,
      stats: {
        gp: newGp,
        mpg: blend(prev.stats.mpg, line.minutesPlayed),
        ppg: Number((totalPts / newGp).toFixed(1)),
        rpg: blend(prev.stats.rpg, line.reb),
        apg: blend(prev.stats.apg, line.ast),
        spg: blend(prev.stats.spg, line.stl),
        bpg: blend(prev.stats.bpg, line.blk),
        fgPct,
        tpPct,
        ftPct,
        totalPts,
        totalFgm,
        totalFga,
        totalTpm,
        totalTpa,
        totalFtm,
        totalFta,
      },
    };
  }
  return players;
}

/**
 * 将单场真实 Box Score 累加进球员本赛季场均统计（严格基于真实累计总命中/总出手计算 FG%/3P%/FT%/TS%！）
 */
export function accumulateBoxScoreToSeasonStats(
  players: Record<string, Player>,
  sim: Pick<FullGameSimulation, 'finalBoxScore'>,
  seasonYear = 2027
): Record<string, Player> {
  return accumulateBoxScoreToSeasonStatsMutable({ ...players }, sim.finalBoxScore, false, seasonYear);
}

/**
 * 极速全联盟 30 队真实对阵模拟器（单场 < 0.05ms）：
 * 与慢模拟对齐攻防体系克制（evaluateMatchupCounter）、时代规则得分/三分修正（eraRules）、
 * 泊松无封顶抢断/盖帽分布及轻量级体能/伤病结算，同时严格保证 240 分钟守恒与得分 === BoxScore！
 */
export function simulateFastLeagueGame(
  homeTeam: Team,
  awayTeam: Team,
  homeRoster: Player[],
  awayRoster: Player[],
  seed: number,
  seasonYear = 2027
): {
  homeScore: number;
  awayScore: number;
  finalBoxScore: Record<string, PlayerBoxLine>;
  fatigueUpdates: Record<string, number>;
  newInjuries: Array<{
    playerId: string;
    playerName: string;
    teamId: string;
    injury: PlayerInjury;
  }>;
} {
  if (homeRoster.length === 0 || awayRoster.length === 0) {
    return { homeScore: 0, awayScore: 0, finalBoxScore: {}, fatigueUpdates: {}, newInjuries: [] };
  }
  const rand = mulberry32(seed);
  const eraRules = getEraRulesProfile(seasonYear);
  const samplePoisson = (lambda: number): number => {
    if (lambda <= 0) return 0;
    const L = Math.exp(-lambda);
    let k = 0;
    let pProb = 1;
    do {
      k++;
      pProb *= rand();
    } while (pProb > L && k < 12);
    return k - 1;
  };
  const pickRotation = (team: Team, roster: Player[]) => {
    const activeHealthy = roster.filter((p) => !p.inGLeague && (!p.injury || p.injury.playable));
    const healthy =
      activeHealthy.length >= 5
        ? activeHealthy
        : roster.filter((p) => !p.injury || p.injury.playable);
    const ordered = (healthy.length >= 5 ? healthy : roster)
      .slice()
      .sort(
        (a, b) =>
          (team.tactics.rotationMinutes[b.id] ?? 0) - (team.tactics.rotationMinutes[a.id] ?? 0) ||
          b.ovr - a.ovr
      );
    const activeByPlan = ordered.filter((p) => (team.tactics.rotationMinutes[p.id] ?? 0) > 0);
    const pool = activeByPlan.length >= 5 ? activeByPlan : ordered.slice(0, 9);
    const fallbackMins = [35, 34, 32, 30, 29, 24, 20, 18, 18];
    const raw = pool.map((p, idx) => {
      const explicit = team.tactics.rotationMinutes[p.id];
      const baseMin =
        explicit !== undefined && explicit > 0 ? explicit : fallbackMins[idx] ?? 12;
      return { player: p, min: Math.max(4, Math.min(44, baseMin)) };
    });
    // 严格缩放至 240 分钟常规赛总时长，按人数允许上限最高 48 分钟（防止 5 人名单卡死 44 导致第 5 人 64 分钟！）
    const maxPerPlayer = pool.length <= 5 ? 48 : 44;
    const sumMin = raw.reduce((s, r) => s + r.min, 0) || 1;
    let allocated = 0;
    const normalized = raw.map((r, idx) => {
      const scaled =
        idx === raw.length - 1
          ? Math.max(4, Math.min(maxPerPlayer, 240 - allocated))
          : Math.max(4, Math.min(maxPerPlayer, Math.round((r.min / sumMin) * 240)));
      allocated += scaled;
      return { player: r.player, min: scaled };
    });
    let diff = 240 - normalized.reduce((s, r) => s + r.min, 0);
    let guard = 0;
    while (diff !== 0 && normalized.length > 0 && guard < 240) {
      const idx = guard % normalized.length;
      if (diff > 0 && normalized[idx].min < maxPerPlayer) {
        normalized[idx].min += 1;
        diff -= 1;
      } else if (diff < 0 && normalized[idx].min > 4) {
        normalized[idx].min -= 1;
        diff += 1;
      }
      guard++;
    }
    return normalized;
  };

  const homeRot = pickRotation(homeTeam, homeRoster);
  const awayRot = pickRotation(awayTeam, awayRoster);

  // 统一快慢模拟赢球公式：融合 evaluateTeamPower + evaluateMatchupCounter + eraRules 得分/防守/节奏修正！
  const homePower = evaluateTeamPower(homeTeam, homeRoster);
  const awayPower = evaluateTeamPower(awayTeam, awayRoster);
  const homeOffCounter = evaluateMatchupCounter(homeTeam, awayTeam);
  const awayOffCounter = evaluateMatchupCounter(awayTeam, homeTeam);

  const counterPtsDelta = (c: ReturnType<typeof evaluateMatchupCounter>) =>
    (c.threeMod * 0.4 + c.rimMod * 0.38 + c.midMod * 0.22 + c.orbMod * 0.28 - c.tovMod * 0.55) * 95;
  const homeCounterPts = counterPtsDelta(homeOffCounter);
  const awayCounterPts = counterPtsDelta(awayOffCounter);

  const hStr = homePower.powerRating + 1.8; // 主场微弱优势
  const aStr = awayPower.powerRating;
  const avgPace = Math.max(45, Math.min(98, (homeTeam.tactics.pace + awayTeam.tactics.pace) / 2 + eraRules.eraPaceShift));
  const possBase = 90 + (avgPace - 65) * 0.25;
  // 时代规则得分修正：手部接触防守拉低得分，短三分线/现代空间略增得分
  const eraScoringShift =
    eraRules.threePointAccuracyBonus * 35 - eraRules.handCheckPerimeterDefBonus * 140;
  const minScoreFloor = eraRules.eraPaceShift < -2 ? 72 : 82;

  const hExpected =
    109 +
    eraScoringShift +
    homeCounterPts +
    (hStr - aStr) * 0.95 +
    (possBase - 92) * 0.45 +
    (rand() - 0.5) * 18;
  const aExpected =
    107.5 +
    eraScoringShift +
    awayCounterPts +
    (aStr - hStr) * 0.95 +
    (possBase - 92) * 0.45 +
    (rand() - 0.5) * 18;
  let homeScore = Math.max(minScoreFloor + 2, Math.min(144, Math.round(hExpected)));
  let awayScore = Math.max(minScoreFloor, Math.min(142, Math.round(aExpected)));
  if (homeScore === awayScore) {
    if (rand() < 0.52) homeScore += 3;
    else awayScore += 3;
  }

  const finalBoxScore: Record<string, PlayerBoxLine> = {};
  const fatigueUpdates: Record<string, number> = {};
  const newInjuries: Array<{
    playerId: string;
    playerName: string;
    teamId: string;
    injury: PlayerInjury;
  }> = [];

  const distributeTeamBox = (
    team: Team,
    roster: Player[],
    teamPts: number,
    rot: Array<{ player: Player; min: number }>,
    offCounter: ReturnType<typeof evaluateMatchupCounter>,
    oppOffCounter: ReturnType<typeof evaluateMatchupCounter>
  ) => {
    const teamId = team.id;
    const drainMult = (offCounter.offStaminaDrainMod + oppOffCounter.defStaminaDrainMod) / 2;
    const weights = rot.map((r) => Math.pow(Math.max(1, r.player.ovr - 62), 1.55) * (r.min / 30));
    const totalW = weights.reduce((s, w) => s + w, 0) || 1;
    const rebWeights = rot.map((r) => Math.pow(Math.max(1, r.player.ratings.rebounding - 45), 1.45) * (r.min / 30));
    const totalRebW = rebWeights.reduce((s, w) => s + w, 0) || 1;
    const astWeights = rot.map((r) => Math.pow(Math.max(1, r.player.ratings.playmaking - 45), 1.55) * (r.min / 30));
    const totalAstW = astWeights.reduce((s, w) => s + w, 0) || 1;

    const teamReb = Math.round(41 + offCounter.orbMod * 45 + rand() * 10);
    const teamAst = Math.round(22 + rand() * 8);

    // 先按权重与随机扰动生成初始得分，再将舍入差额按权重均摊给队内前 3 得分核心（告别把整队余数全砸给第 9 替补的畸变！）
    const ptsList = rot.map((_, idx) =>
      Math.max(0, Math.round(teamPts * (weights[idx] / totalW) * (0.86 + rand() * 0.28)))
    );
    let diff = teamPts - ptsList.reduce((s, v) => s + v, 0);
    const topScorers = rot
      .map((_, idx) => idx)
      .sort((a, b) => weights[b] - weights[a])
      .slice(0, Math.min(3, rot.length));
    let guard = 0;
    while (diff !== 0 && topScorers.length > 0 && guard < 200) {
      const targetIdx = topScorers[guard % topScorers.length];
      if (diff > 0) {
        ptsList[targetIdx] += 1;
        diff -= 1;
      } else if (ptsList[targetIdx] > 0) {
        ptsList[targetIdx] -= 1;
        diff += 1;
      } else {
        const anyPos = ptsList.findIndex((v) => v > 0);
        if (anyPos < 0) break;
        ptsList[anyPos] -= 1;
        diff += 1;
      }
      guard++;
    }

    const rotMinMap = new Map<string, number>();
    const healthyCount = roster.filter((pl) => !pl.injury || pl.injury.playable).length;
    let teamHadInjury = false;

    rot.forEach((r, idx) => {
      const p = r.player;
      rotMinMap.set(p.id, r.min);
      const pts = ptsList[idx];

      let fta = Math.max(0, Math.round((pts / 5.4) * (0.65 + (p.tendencies.drawFoulPct / 100) * 0.7) * (0.6 + rand() * 0.8)));
      const ftRate = Math.max(0.55, Math.min(0.93, 0.68 + (p.ratings.shooting - 68) * 0.0065));
      let ftm = Math.min(pts, Math.min(fta, Math.round(fta * ftRate)));
      const fgPts = Math.max(0, pts - ftm);
      const threeRatio = Math.max(
        0.04,
        Math.min(
          0.6,
          ((p.tendencies.threePtPct / 100) * 0.55 + offCounter.threeMod * 1.1) *
            eraRules.threePointAttemptScale
        )
      );
      const tpm = Math.min(Math.floor(fgPts / 3), Math.round((fgPts * threeRatio) / 3));
      const remAfterThree = Math.max(0, fgPts - tpm * 3);
      const twoMakes = Math.floor(remAfterThree / 2);
      // 若剩余分数为奇数，精确补入 1 记罚球，确保每名球员 ftm + 3*tpm + 2*twoMakes === pts 严丝合缝！
      const oddRem = remAfterThree - twoMakes * 2;
      if (oddRem > 0) {
        ftm += oddRem;
        fta = Math.max(fta, ftm);
      }
      const fgm = tpm + twoMakes;
      const effFgRate = Math.max(
        0.35,
        Math.min(
          0.64,
          0.435 +
            (p.ovr - 78) * 0.0045 +
            (offCounter.rimMod * 0.5 + offCounter.midMod * 0.35 - eraRules.handCheckPerimeterDefBonus * 0.6) +
            (rand() - 0.5) * 0.08
        )
      );
      const effTpRate = Math.max(
        0.22,
        Math.min(
          0.5,
          0.32 +
            (p.ratings.shooting - 75) * 0.0045 +
            offCounter.threeMod * 0.8 +
            eraRules.threePointAccuracyBonus -
            eraRules.handCheckPerimeterDefBonus * 0.4 +
            (rand() - 0.5) * 0.07
        )
      );
      const rawTpa = Math.max(tpm, Math.round(tpm / effTpRate));
      // 严格保证 2PA = fga - tpa >= twoMakes，杜绝「0 次两分出手命中 2 记两分」的数学悖论！
      const fga = Math.max(fgm, Math.round(fgm / effFgRate), rawTpa + twoMakes);
      const tpa = Math.min(fga - twoMakes, rawTpa);

      const reb = Math.max(0, Math.round(teamReb * (rebWeights[idx] / totalRebW)));
      const ast = Math.max(0, Math.round(teamAst * (astWeights[idx] / totalAstW)));

      // 真实泊松分布抢断/盖帽（移除硬封顶 2 次限制，顶级防守核心单场可轰出 4-7 断/帽）
      const minFactor = r.min / 32;
      const hasLockdown = p.traits.some((t) => t.id === 'lockdown');
      const posStlMult =
        p.position === 'PG' || p.position === 'SG' ? 1.15 : p.position === 'SF' ? 1.05 : 0.72;
      const stlLambda = Math.max(
        0.05,
        (0.28 + Math.max(0, p.ratings.defense - 62) * 0.038) *
          posStlMult *
          (hasLockdown ? 1.25 : 1.0) *
          minFactor
      );
      const stl = samplePoisson(stlLambda);

      const hasRimProtector = p.traits.some((t) => t.id === 'rim_protector');
      const posBlkBase =
        p.position === 'C' ? 0.95 : p.position === 'PF' ? 0.58 : p.position === 'SF' ? 0.28 : 0.14;
      const blkLambda = Math.max(
        0.03,
        posBlkBase *
          (0.45 + Math.max(0, p.ratings.defense - 60) * 0.034) *
          (hasRimProtector ? 1.48 : 1.0) *
          minFactor
      );
      const blk = samplePoisson(blkLambda);

      const endStamina = Math.max(
        42,
        Math.min(96, Math.round(98 - r.min * 0.65 * drainMult - p.fatigue * 0.15))
      );

      finalBoxScore[p.id] = {
        playerId: p.id,
        name: p.name,
        jersey: p.jersey,
        position: p.position,
        teamId,
        minutesPlayed: r.min,
        endStamina,
        pts: ftm + tpm * 3 + twoMakes * 2,
        reb,
        ast,
        stl,
        blk,
        fgm,
        fga,
        tpm,
        tpa,
        ftm,
        fta,
      };

      // 轻量级 AI 伤病概率检测（确保队内至少保持 8 名健康球员，避免压垮 AI 轮换）
      if (!teamHadInjury && !p.injury && r.min >= 18 && healthyCount >= 8) {
        const docReduction = team.staff?.headDoctor?.injuryReduction ?? 0;
        const fatigueFactor = p.fatigue >= 72 ? 1.55 : p.fatigue >= 58 ? 1.2 : 1.0;
        const durFactor = Math.max(0.45, (104 - p.durability) / 22);
        const injProb = Math.max(0.0008, 0.0028 * durFactor * fatigueFactor * (1 - docReduction));
        if (rand() < injProb) {
          teamHadInjury = true;
          const isMinor = rand() < 0.35;
          const injury: PlayerInjury = isMinor
            ? {
                type: rand() < 0.5 ? '右踝轻度扭伤' : '腿筋轻微拉伤',
                severity: 'minor',
                gamesRemaining: 2 + Math.floor(rand() * 4),
                playable: false,
                ovrPenalty: 0,
              }
            : {
                type: rand() < 0.5 ? '膝盖酸痛' : '背部紧绷',
                severity: 'day-to-day',
                gamesRemaining: 1 + Math.floor(rand() * 2),
                playable: true,
                ovrPenalty: 3,
              };
          newInjuries.push({
            playerId: p.id,
            playerName: p.name,
            teamId,
            injury,
          });
        }
      }
    });

    // 轻量级体能更新（覆盖出场主力与未出场轮休恢复）
    for (const p of roster) {
      const playedMin = rotMinMap.get(p.id) ?? 0;
      if (playedMin >= 28) {
        const rested = Math.max(4, p.fatigue - 11);
        const gain = Math.round((playedMin - 24) * 0.62 * drainMult + (p.age >= 33 ? 3 : 0));
        fatigueUpdates[p.id] = Math.max(8, Math.min(82, rested + gain));
      } else if (playedMin >= 12) {
        const rested = Math.max(4, p.fatigue - 11);
        fatigueUpdates[p.id] = Math.max(5, Math.min(72, rested + 2));
      } else {
        fatigueUpdates[p.id] = Math.max(4, p.fatigue - 14);
      }
    }
  };

  distributeTeamBox(homeTeam, homeRoster, homeScore, homeRot, homeOffCounter, awayOffCounter);
  distributeTeamBox(awayTeam, awayRoster, awayScore, awayRot, awayOffCounter, homeOffCounter);
  return { homeScore, awayScore, finalBoxScore, fatigueUpdates, newInjuries };
}

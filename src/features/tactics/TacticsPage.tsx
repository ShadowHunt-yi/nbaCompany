import React, { useEffect, useMemo, useState } from 'react';
import {
  Activity,
  AlertTriangle,
  CheckCircle2,
  ClipboardList,
  GraduationCap,
  HeartPulse,
  Shield,
  SlidersHorizontal,
  Sparkles,
  Trash2,
  UserCheck,
} from 'lucide-react';
import { resolveCanonicalBadgeId, TRAIT_CATALOG } from '@/data/cbaConstants';
import { PlayerAvatar } from '@/components/visuals/PlayerAvatar';
import {
  FREE_AGENT_COACHES,
  FREE_AGENT_DOCTORS,
  FREE_AGENT_SCOUTS,
  getCoachHiringCost,
  getSeasonStaffBudget,
  getStaffHiringCost,
} from '@/data/staffMarket';
import {
  formatMoney,
  type DefenseFocus,
  type DefenseScheme,
  type OffenseFocus,
  type OffenseScheme,
  type Player,
  type Position,
} from '@/domain';
import {
  DEFENSE_SCHEME_LABELS,
  evaluateLineupTactics,
  getPositionFit,
  getSlotEligiblePlayers,
  OFFENSE_SCHEME_LABELS,
  POSITION_ORDER,
} from '@/engine/tacticsFit';
import { getEraRulesProfile } from '@/engine/eraRules';
import { useGameStore } from '@/store/useGameStore';
import { CustomSelect } from '@/components/primitives/CustomSelect';
import { CustomSlider } from '@/components/primitives/CustomSlider';
import { Button } from '@/components/primitives/Button';
import { Term } from '@/components/glossary/Term';

const OFFENSE_OPTIONS: { value: OffenseScheme; label: string; sublabel: string }[] = [
  { value: 'pace-and-space', label: '空间魔球（Pace & Space）', sublabel: '克制沉退/收缩，需 ≥4 射手' },
  { value: 'motion', label: '动态传切（Motion）', sublabel: '高化学反应与无球掩护' },
  { value: 'pick-and-roll', label: '挡拆核心（Pick & Roll）', sublabel: '持球大核 + 吃饼内线' },
  { value: 'seven-seconds', label: '七秒快打（Seven Seconds）', sublabel: '克制 2-3 联防，加速消耗对手体能' },
  { value: 'post-centric', label: '内外结合（Post-Centric）', sublabel: '低位错位专克无限换防' },
  { value: 'balanced', label: '均衡体系（Balanced）', sublabel: '容错稳健，失误控制佳' },
];

const DEFENSE_OPTIONS: { value: DefenseScheme; label: string; sublabel: string }[] = [
  { value: 'switch-everything', label: '无限换防（Switch Everything）', sublabel: '拆解挡拆，需强硬换防侧翼' },
  { value: 'drop-coverage', label: '沉退护框（Drop Coverage）', sublabel: '放大禁飞区大闸封盖威力' },
  { value: 'blitz-pnr', label: '夹击持球人（Blitz PnR）', sublabel: '疯狂造失误，放空弱侧底角' },
  { value: 'zone-2-3', label: '2-3 区域联防（Zone 2-3）', sublabel: '节省首发体能，保护油漆区' },
  { value: 'pack-paint', label: '收缩禁区（Pack the Paint）', sublabel: '死守突破，赌对手外线手感' },
];

const OFFENSE_FOCUS_OPTIONS: { value: OffenseFocus; label: string }[] = [
  { value: 'balanced', label: '均衡进攻（自由阅读）' },
  { value: 'attack-paint', label: '强杀禁区（高频造犯规）' },
  { value: 'shoot-threes', label: '外线三分雨（魔球提产）' },
  { value: 'feed-star', label: '喂球头号核心（巨星接管）' },
];

const DEFENSE_FOCUS_OPTIONS: { value: DefenseFocus; label: string }[] = [
  { value: 'balanced', label: '均衡协防' },
  { value: 'protect-paint', label: '死守油漆区（防突破）' },
  { value: 'run-off-three', label: '扑防三分线（压远投）' },
  { value: 'full-court-press', label: '全场施压（高体能换高失误）' },
];

type StoreWithBatchRotation = {
  setRotationMinutesBatch?: (updates: Record<string, number>) => void;
};

function diffDaysIso(a?: string, b?: string): number {
  if (!a || !b) return 999;
  const t1 = Date.parse(`${a}T00:00:00Z`);
  const t2 = Date.parse(`${b}T00:00:00Z`);
  if (Number.isNaN(t1) || Number.isNaN(t2)) return 999;
  return Math.floor((t2 - t1) / 86_400_000);
}

export const TacticsPage: React.FC = () => {
  const league = useGameStore((s) => s.league);
  const updateOffenseScheme = useGameStore((s) => s.updateOffenseScheme);
  const updateDefenseScheme = useGameStore((s) => s.updateDefenseScheme);
  const updateOffenseFocus = useGameStore((s) => s.updateOffenseFocus);
  const updateDefenseFocus = useGameStore((s) => s.updateDefenseFocus);
  const setStartingLineupSlot = useGameStore((s) => s.setStartingLineupSlot);
  const setDefensiveStopper = useGameStore((s) => s.setDefensiveStopper);
  const toggleDoubleTeamStar = useGameStore((s) => s.toggleDoubleTeamStar);
  const assignMentorship = useGameStore((s) => s.assignMentorship);
  const removeMentorship = useGameStore((s) => s.removeMentorship);
  const updateTeamPace = useGameStore((s) => s.updateTeamPace);
  const updateRotationMinute = useGameStore((s) => s.updateRotationMinute);
  const restTeamLoadManagement = useGameStore((s) => s.restTeamLoadManagement);
  const hireCoach = useGameStore((s) => s.hireCoach);
  const hireDoctor = useGameStore((s) => s.hireDoctor);
  const hireScout = useGameStore((s) => s.hireScout);
  const openPlayer = useGameStore((s) => s.openPlayer);

  const [mentorPick, setMentorPick] = useState('');
  const [menteePick, setMenteePick] = useState('');
  const [badgePick, setBadgePick] = useState('');
  const [staffMarketOpen, setStaffMarketOpen] = useState(false);
  const [staffTab, setStaffTab] = useState<'coach' | 'doctor' | 'scout'>('coach');
  const [draftPace, setDraftPace] = useState<number | null>(null);

  const team = league.teams[league.userTeamId];
  const roster = useMemo(
    () =>
      Object.values(league.players)
        .filter((p) => p.teamId === team.id)
        .sort((a, b) => b.ovr - a.ovr),
    [league.players, team.id]
  );

  // 切队或球员被交易/裁员离队时，自动清空失效的导师/新星选择状态
  useEffect(() => {
    setMentorPick('');
    setMenteePick('');
    setBadgePick('');
  }, [team.id]);

  const effectiveMentorPick = useMemo(
    () => (roster.some((p) => p.id === mentorPick) ? mentorPick : ''),
    [roster, mentorPick]
  );
  const selectedMentor = effectiveMentorPick ? league.players[effectiveMentorPick] : undefined;
  const effectiveMenteePick = useMemo(
    () =>
      menteePick !== effectiveMentorPick &&
      roster.some(
        (p) =>
          p.id === menteePick &&
          (!selectedMentor ||
            (selectedMentor.age > p.age &&
              (selectedMentor.age >= 26 || selectedMentor.age >= p.age + 3)))
      )
        ? menteePick
        : '',
    [roster, menteePick, effectiveMentorPick, selectedMentor]
  );
  const selectedMentee = effectiveMenteePick ? league.players[effectiveMenteePick] : undefined;
  const effectiveBadgePick = useMemo(() => {
    if (!selectedMentor || selectedMentor.traits.length === 0) return '';
    const isTeachable = (badgeId: string) => {
      const existing = selectedMentee?.traits.find((mt) => mt.id === badgeId);
      return existing?.tier !== 'legend';
    };
    if (selectedMentor.traits.some((t) => t.id === badgePick && isTeachable(t.id))) {
      return badgePick;
    }
    const teachable = selectedMentor.traits.find((t) => isTeachable(t.id));
    return teachable?.id ?? '';
  }, [selectedMentor, selectedMentee, badgePick]);

  const currentStaffBudget = team.staffBudget ?? getSeasonStaffBudget(league.capRules);

  const restCooldownDays = useMemo(() => {
    if (!team.lastRestDate) return 0;
    const elapsed = diffDaysIso(team.lastRestDate, league.currentDate);
    return elapsed < 7 ? 7 - Math.max(0, elapsed) : 0;
  }, [team.lastRestDate, league.currentDate]);

  const report = useMemo(() => evaluateLineupTactics(team, roster), [team, roster]);

  // 排除不可出战伤员与 G-League 下放球员的隐藏分钟，保证顶部 240 分钟计数与下方可调节滑块严格一致！
  const totalMinutes = useMemo(
    () =>
      roster.reduce(
        (sum, p) =>
          sum +
          ((p.injury && !p.injury.playable) || p.inGLeague
            ? 0
            : (team.tactics.rotationMinutes[p.id] ?? 0)),
        0
      ),
    [roster, team.tactics.rotationMinutes]
  );

  // 一键将所有健康且在一队名单内的球员出场分钟精确配平至 240 分钟（批量提交，同时清零伤停/G-League 球员隐藏分钟）
  const handleAutoBalanceMinutes = () => {
    const activeHealthy = roster.filter((p) => !p.inGLeague && !(p.injury && !p.injury.playable));
    const healthy =
      activeHealthy.length >= 5
        ? activeHealthy
        : roster.filter((p) => !(p.injury && !p.injury.playable));
    if (healthy.length === 0) return;
    const healthySet = new Set(healthy.map((p) => p.id));
    const batchUpdates: Record<string, number> = {};
    for (const p of roster) {
      if (!healthySet.has(p.id) && (team.tactics.rotationMinutes[p.id] ?? 0) > 0) {
        batchUpdates[p.id] = 0;
      }
    }
    const starterIds = new Set(Object.values(team.tactics.startingLineup ?? {}));
    const ordered = [...healthy].sort((a, b) => {
      const sa = starterIds.has(a.id) ? 0 : 1;
      const sb = starterIds.has(b.id) ? 0 : 1;
      if (sa !== sb) return sa - sb;
      return b.ovr - a.ovr;
    });
    const targetTotal = Math.min(240, ordered.length * 42);
    const currentSum = ordered.reduce(
      (s, p) => s + (team.tactics.rotationMinutes[p.id] ?? 0),
      0
    );
    const nextMins = new Map<string, number>();
    if (currentSum > 0) {
      for (const p of ordered) {
        const cur = team.tactics.rotationMinutes[p.id] ?? 0;
        nextMins.set(p.id, Math.max(0, Math.min(42, Math.round((cur / currentSum) * targetTotal))));
      }
    } else {
      const template = [35, 34, 34, 33, 32, 22, 20, 16, 14];
      ordered.forEach((p, idx) => {
        nextMins.set(p.id, idx < template.length ? template[idx] : 0);
      });
    }
    let sum = Array.from(nextMins.values()).reduce((a, b) => a + b, 0);
    let safety = 300;
    while (sum !== targetTotal && safety-- > 0) {
      if (sum < targetTotal) {
        const cand = ordered.find((p) => (nextMins.get(p.id) ?? 0) < 42);
        if (!cand) break;
        nextMins.set(cand.id, (nextMins.get(cand.id) ?? 0) + 1);
        sum++;
      } else {
        const cand = [...ordered].reverse().find((p) => (nextMins.get(p.id) ?? 0) > 0);
        if (!cand) break;
        nextMins.set(cand.id, (nextMins.get(cand.id) ?? 0) - 1);
        sum--;
      }
    }
    for (const [pid, mins] of nextMins.entries()) {
      if ((team.tactics.rotationMinutes[pid] ?? 0) !== mins) {
        batchUpdates[pid] = mins;
      }
    }
    if (Object.keys(batchUpdates).length === 0) return;
    const setRotationMinutesBatch = (useGameStore.getState() as unknown as StoreWithBatchRotation)
      .setRotationMinutesBatch;
    if (typeof setRotationMinutesBatch === 'function') {
      setRotationMinutesBatch(batchUpdates);
    } else {
      for (const [pid, mins] of Object.entries(batchUpdates)) {
        updateRotationMinute(pid, mins);
      }
    }
  };

  const healthyOptions = useMemo(
    () =>
      roster.map((p) => ({
        value: p.id,
        label: `${p.name} (${p.position} · ${p.ovr})`,
        sublabel: p.injury ? (p.injury.playable ? '带伤' : '伤停') : `体能 ${100 - p.fatigue}%`,
        disabled: Boolean(p.injury && !p.injury.playable),
      })),
    [roster]
  );

  return (
    <div className="space-y-4">
      {/* 1. 主教练档案 + 实时 2K27 战术体系评级面板 */}
      <section className="gm-panel p-4 grid grid-cols-1 lg:grid-cols-12 gap-4">
        <div className="lg:col-span-5 space-y-2.5 lg:border-r border-white/10 lg:pr-4">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <ClipboardList className="w-4 h-4 text-[var(--accent-gold)]" />
              <span className="text-xs font-mono-code uppercase tracking-wider text-[var(--accent-gold)]">
                HEAD COACH · 主教练体系
              </span>
            </div>
            <div className="flex items-center gap-1.5">
              <Button
                variant={staffMarketOpen ? 'gold' : 'secondary'}
                size="sm"
                onClick={() => setStaffMarketOpen((v) => !v)}
              >
                <UserCheck className="w-3.5 h-3.5" />
                <span>{staffMarketOpen ? '收起招聘市场' : '教练/队医市场'}</span>
              </Button>
              <Button
                variant="secondary"
                size="sm"
                disabled={restCooldownDays > 0}
                title={
                  restCooldownDays > 0
                    ? `理疗减负 7 天冷却中，需推进赛程 ${restCooldownDays} 天后方可再次执行（上次执行：${team.lastRestDate}）`
                    : '首席队医主导全队理疗恢复，降低全队疲劳值（每次执行后冷却 7 天）'
                }
                onClick={restTeamLoadManagement}
              >
                <HeartPulse
                  className={`w-3.5 h-3.5 ${
                    restCooldownDays > 0 ? 'text-[var(--text-muted)]' : 'text-[#3FD085]'
                  }`}
                />
                <span>{restCooldownDays > 0 ? `冷却中 (${restCooldownDays}天)` : '理疗减负'}</span>
              </Button>
            </div>
          </div>

          <div>
            <h1 className="font-display text-2xl font-bold text-[var(--text-primary)] leading-tight">
              {team.coach.name}{' '}
              <span className="text-xs font-normal text-[var(--text-muted)]">
                {team.coach.englishName}
              </span>
            </h1>
            <div className="text-xs text-[var(--accent-gold-hover)] mt-0.5">
              {team.coach.specialtyLabel}
            </div>
          </div>

          <p className="text-xs text-[var(--text-secondary)] leading-relaxed m-0">
            {team.coach.philosophy}
          </p>

          <div className="grid grid-cols-3 gap-2 text-center text-xs pt-1">
            {[
              { k: '进攻执教', v: team.coach.offenseGrade },
              { k: '防守执教', v: team.coach.defenseGrade },
              { k: '新秀养成', v: team.coach.developmentGrade },
            ].map((g) => (
              <div key={g.k} className="rounded-lg bg-black/45 border border-white/10 py-1.5">
                <div className="text-[10px] text-[var(--text-muted)]">{g.k}</div>
                <div className="font-display text-lg font-bold text-[var(--accent-gold)]">{g.v}</div>
              </div>
            ))}
          </div>

          <div className="text-[11px] text-[var(--text-muted)] space-y-1">
            <div>
              擅长体系：<span className="text-[var(--text-primary)]">{OFFENSE_SCHEME_LABELS[team.coach.preferredOffense]}</span> ·{' '}
              <span className="text-[var(--text-primary)]">{DEFENSE_SCHEME_LABELS[team.coach.preferredDefense]}</span>
            </div>
            <div>
              首席队医：<span className="text-[#6EE7A8]">{team.staff.headDoctor.name} ({team.staff.headDoctor.grade})</span>（伤病率 -{Math.round(team.staff.headDoctor.injuryReduction * 100)}%） · 首席球探：<span className="text-[var(--text-primary)]">{team.staff.headScout.name} ({team.staff.headScout.grade})</span>
            </div>
          </div>
        </div>

        {/* 右侧 7 列：体系契合度总评 + 空间/护框/组织指数 + 实时战术诊断 */}
        <div className="lg:col-span-7 flex flex-col justify-between gap-3">
          <div className="grid grid-cols-4 gap-2.5 text-center">
            <div className="rounded-xl bg-[var(--accent-gold-soft)] border border-[var(--border-gold)] py-2 px-2">
              <div className="text-[10px] text-[var(--accent-gold-hover)]">体系总评</div>
              <div className="font-display text-3xl font-extrabold text-[var(--accent-gold)] leading-tight">
                {report.overallGrade}
              </div>
              <div className="text-[10px] text-[var(--text-secondary)]">
                熟练度 {report.systemProficiencyAvg}
              </div>
            </div>
            <div className="rounded-xl bg-black/45 border border-white/10 py-2 px-2">
              <div className="text-[10px] text-[var(--text-muted)]">外线空间指数</div>
              <div className="font-display text-2xl font-bold text-[var(--text-primary)] tabular-nums mt-0.5">
                {report.spacingScore}
              </div>
              <div className="text-[10px] text-[var(--text-secondary)]">影响三分与突破走廊</div>
            </div>
            <div className="rounded-xl bg-black/45 border border-white/10 py-2 px-2">
              <div className="text-[10px] text-[var(--text-muted)]">护框尺寸指数</div>
              <div className="font-display text-2xl font-bold text-[var(--text-primary)] tabular-nums mt-0.5">
                {report.rimDefenseScore}
              </div>
              <div className="text-[10px] text-[var(--text-secondary)]">影响封盖与后场板</div>
            </div>
            <div className="rounded-xl bg-black/45 border border-white/10 py-2 px-2">
              <div className="text-[10px] text-[var(--text-muted)]">首发平均疲劳</div>
              <div
                className={`font-display text-2xl font-bold tabular-nums mt-0.5 ${
                  report.avgStarterFatigue >= 55
                    ? 'text-[#F06060]'
                    : report.avgStarterFatigue >= 35
                      ? 'text-[#EAB33D]'
                      : 'text-[#3FD085]'
                }`}
              >
                {report.avgStarterFatigue}%
              </div>
              <div className="text-[10px] text-[var(--text-secondary)]">过高会降命中增伤病</div>
            </div>
          </div>

          <div className="space-y-1.5">
            {report.insights.map((ins, i) => (
              <div
                key={i}
                className={`rounded-lg px-3 py-1.5 text-xs flex items-center gap-2 border ${
                  ins.type === 'bonus'
                    ? 'bg-[#3FD085]/10 border-[#3FD085]/30 text-[#A7F3D0]'
                    : 'bg-[#EAB33D]/12 border-[#EAB33D]/35 text-[#FDE68A]'
                }`}
              >
                {ins.type === 'bonus' ? (
                  <CheckCircle2 className="w-3.5 h-3.5 text-[#3FD085] shrink-0" />
                ) : (
                  <AlertTriangle className="w-3.5 h-3.5 text-[#EAB33D] shrink-0" />
                )}
                <span>{ins.text}</span>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* 1.5 自由市场教练 / 首席队医 / 首席球探招聘中心 */}
      {staffMarketOpen && (
        <section className="gm-panel p-4 border-[var(--border-gold)]/55 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="font-display text-lg font-bold text-[var(--accent-gold-hover)]">
                管理层与教练组自由市场招聘（剩余职员预算：{formatMoney(currentStaffBudget)}）
              </h2>
              <p className="text-xs text-[var(--text-secondary)] m-0">
                聘任新职员需支付解约金与薪资预算（更换主帅将带来短期磨合化学反应 -5）。
              </p>
            </div>
            <div className="inline-flex rounded-lg p-0.5 bg-black/45 border border-white/10 text-xs">
              {(
                [
                  { id: 'coach', label: `名帅候选 (${FREE_AGENT_COACHES.length})` },
                  { id: 'doctor', label: `首席队医 (${FREE_AGENT_DOCTORS.length})` },
                  { id: 'scout', label: `首席球探 (${FREE_AGENT_SCOUTS.length})` },
                ] as const
              ).map((t) => (
                <button
                  key={t.id}
                  type="button"
                  onClick={() => setStaffTab(t.id)}
                  className={`px-2.5 py-1 rounded-md cursor-pointer transition-colors ${
                    staffTab === t.id
                      ? 'bg-[var(--accent-gold)] text-[#090C12] font-bold'
                      : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                  }`}
                >
                  {t.label}
                </button>
              ))}
            </div>
          </div>

          {staffTab === 'coach' && (
            <div className="space-y-2">
              <div className="text-[11px] text-[var(--text-secondary)]">
                本季剩余职员运营预算：<strong className="text-[var(--accent-gold)] font-mono-code">{formatMoney(currentStaffBudget)}</strong>
                <span className="text-[var(--text-muted)] ml-2">（中途换帅会带来磨合期化学反应 -5）</span>
              </div>
              <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-2.5">
                {FREE_AGENT_COACHES.map((c) => {
                  const isCurrent = team.coach.name === c.name;
                  const cost = getCoachHiringCost(c, league.capRules);
                  const cantAfford = !isCurrent && currentStaffBudget < cost;
                  return (
                    <div
                      key={c.englishName}
                      className="rounded-xl bg-black/45 border border-white/10 p-3 flex flex-col justify-between gap-2 text-xs"
                    >
                      <div className="space-y-1">
                        <div className="flex items-center justify-between">
                          <span className="font-semibold text-sm text-[var(--text-primary)]">
                            {c.name}
                          </span>
                          <span className="font-mono-code text-[11px] text-[var(--accent-gold)]">
                            攻{c.offenseGrade} · 防{c.defenseGrade} · 养{c.developmentGrade}
                          </span>
                        </div>
                        <div className="text-[11px] text-[var(--accent-gold-hover)]">
                          {c.specialtyLabel} · 聘任费 {formatMoney(cost)}
                        </div>
                        <div className="text-[11px] text-[var(--text-secondary)] leading-relaxed">
                          {c.philosophy}
                        </div>
                        <div className="text-[10px] text-[var(--text-muted)]">
                          偏好：{OFFENSE_SCHEME_LABELS[c.preferredOffense]} /{' '}
                          {DEFENSE_SCHEME_LABELS[c.preferredDefense]}
                        </div>
                      </div>
                      <Button
                        variant={isCurrent ? 'secondary' : 'gold'}
                        size="sm"
                        disabled={isCurrent || cantAfford}
                        onClick={() => hireCoach(c)}
                      >
                        {isCurrent ? '当前在任主帅' : cantAfford ? `预算不足 (${formatMoney(cost)})` : `聘请为主教练 (${formatMoney(cost)})`}
                      </Button>
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          {staffTab === 'doctor' && (
            <div className="space-y-2">
              <div className="text-[11px] text-[var(--text-secondary)]">
                本季剩余职员运营预算：<strong className="text-[var(--accent-gold)] font-mono-code">{formatMoney(currentStaffBudget)}</strong>
              </div>
              <div className="grid grid-cols-1 md:grid-cols-3 gap-2.5">
                {FREE_AGENT_DOCTORS.map((d) => {
                  const isCurrent = team.staff.headDoctor.name === d.name;
                  const cost = getStaffHiringCost(d.grade, league.capRules);
                  const cantAfford = !isCurrent && currentStaffBudget < cost;
                  return (
                    <div
                      key={d.name}
                      className="rounded-xl bg-black/45 border border-white/10 p-3 flex flex-col justify-between gap-2 text-xs"
                    >
                      <div className="space-y-1">
                        <div className="flex items-center justify-between">
                          <span className="font-semibold text-sm text-[var(--text-primary)]">
                            {d.name}
                          </span>
                          <span className="font-display text-base font-bold text-[#6EE7A8]">
                            {d.grade}
                          </span>
                        </div>
                        <div className="text-[11px] text-[var(--text-secondary)]">
                          伤病发生率 -{Math.round(d.injuryReduction * 100)}% · 赛后体能额外恢复 +
                          {d.recoveryBonus}
                        </div>
                      </div>
                      <Button
                        variant={isCurrent ? 'secondary' : 'gold'}
                        size="sm"
                        disabled={isCurrent || cantAfford}
                        onClick={() => hireDoctor(d)}
                      >
                        {isCurrent ? '当前医疗团队' : cantAfford ? `预算不足 (${formatMoney(cost)})` : `聘请医疗组 (${formatMoney(cost)})`}
                      </Button>
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          {staffTab === 'scout' && (
            <div className="space-y-2">
              <div className="text-[11px] text-[var(--text-secondary)]">
                本季剩余职员运营预算：<strong className="text-[var(--accent-gold)] font-mono-code">{formatMoney(currentStaffBudget)}</strong>
              </div>
              <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5">
                {FREE_AGENT_SCOUTS.map((sc) => {
                  const isCurrent = team.staff.headScout.name === sc.name;
                  const cost = getStaffHiringCost(sc.grade, league.capRules);
                  const cantAfford = !isCurrent && currentStaffBudget < cost;
                  return (
                    <div
                      key={sc.name}
                      className="rounded-xl bg-black/45 border border-white/10 p-3 flex flex-col justify-between gap-2 text-xs"
                    >
                      <div className="space-y-1">
                        <div className="flex items-center justify-between">
                          <span className="font-semibold text-sm text-[var(--text-primary)]">
                            {sc.name}
                          </span>
                          <span className="font-display text-base font-bold text-[var(--accent-gold)]">
                            {sc.grade}
                          </span>
                        </div>
                        <div className="text-[11px] text-[var(--text-secondary)]">
                          每次考察新秀进度提升 +{sc.scoutBoost}%（加速锁定真实潜力上限）
                        </div>
                      </div>
                      <Button
                        variant={isCurrent ? 'secondary' : 'gold'}
                        size="sm"
                        disabled={isCurrent || cantAfford}
                        onClick={() => hireScout(sc)}
                      >
                        {isCurrent ? '当前首席球探' : cantAfford ? `预算不足 (${formatMoney(cost)})` : `聘请为首席球探 (${formatMoney(cost)})`}
                      </Button>
                    </div>
                  );
                })}
              </div>
            </div>
          )}
        </section>
      )}

      {/* 2. 首发五虎站位分配（PG / SG / SF / PF / C，实时检测错位与体系熟练度） */}
      <section className="gm-panel p-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Sparkles className="w-4 h-4 text-[var(--accent-gold)]" />
            <h2 className="font-display text-lg font-bold text-[var(--text-primary)]">
              首发五虎站位配置（站位适配 × 空间 × 徽章协同）
            </h2>
          </div>
          <span className="text-xs text-[var(--text-muted)]">
            更换任意站位球员将立即重算空间指数、护框尺寸与模拟效率
          </span>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-2.5">
          {POSITION_ORDER.map((slot: Position) => {
            const slotReport = report.starters.find((s) => s.slot === slot);
            const player = slotReport?.player;
            const prof = player?.systemProficiency?.[team.tactics.offenseScheme] ?? 75;
            const energy = player ? 100 - player.fatigue : 0;

            return (
              <div
                key={slot}
                className="rounded-xl bg-black/45 border border-white/10 p-3 flex flex-col justify-between gap-2"
              >
                <div className="flex items-center justify-between">
                  <span className="font-display text-base font-extrabold text-[var(--accent-gold)]">
                    {slot}
                  </span>
                  {slotReport && (
                    <span
                      className={`text-[10px] px-1.5 py-0.5 rounded font-medium ${
                        slotReport.fitScore >= 96
                          ? 'bg-[#3FD085]/15 text-[#6EE7A8]'
                          : slotReport.fitScore >= 88
                            ? 'bg-[#EAB33D]/15 text-[#FDE68A]'
                            : 'bg-[#F06060]/20 text-[#FCA5A5]'
                      }`}
                    >
                      {slotReport.fitLabel} {slotReport.fitScore}%
                    </span>
                  )}
                </div>

                {(() => {
                  const { players: eligiblePlayers, isEmergencyFallback } = getSlotEligiblePlayers(
                    roster,
                    slot,
                    player?.id
                  );
                  const slotOptions = eligiblePlayers.map((p) => {
                    const fit = getPositionFit(p, slot);
                    const statusText = p.injury
                      ? p.injury.playable
                        ? '带伤'
                        : '伤停'
                      : `${fit.label} · 体能${100 - p.fatigue}%`;
                    return {
                      value: p.id,
                      label: `${p.name} (${p.position} · ${p.ovr})`,
                      sublabel: isEmergencyFallback ? `紧急客串 · ${statusText}` : statusText,
                      disabled: Boolean(p.injury && !p.injury.playable),
                    };
                  });
                  return (
                    <CustomSelect
                      size="sm"
                      value={player?.id ?? ''}
                      options={slotOptions}
                      onChange={(pid) => setStartingLineupSlot(slot, pid)}
                      ariaLabel={`选择 ${slot} 首发球员`}
                    />
                  );
                })()}

                {player && (
                  <div className="flex items-center gap-2 text-[11px]">
                    <PlayerAvatar
                      name={player.name}
                      englishName={player.englishName}
                      position={player.position}
                      jersey={player.jersey}
                      ovr={player.ovr}
                      accentColor={team.colors.primary}
                      size="sm"
                    />
                    <div className="min-w-0 flex-1 space-y-1">
                      <div className="flex items-center justify-between gap-1 text-[var(--text-secondary)]">
                        <span className="truncate">{player.archetype}</span>
                        <button
                          type="button"
                          onClick={() => openPlayer(player.id)}
                          className="text-[var(--accent-gold-hover)] hover:underline cursor-pointer shrink-0"
                        >
                          徽章({player.traits.length})
                        </button>
                      </div>
                      <div className="flex items-center justify-between font-mono-code text-[10px]">
                        <span className="text-[var(--text-muted)]">体系熟练 {prof}</span>
                        <span className={energy < 55 ? 'text-[#F06060]' : 'text-[#3FD085]'}>
                          体能 {energy}%
                        </span>
                      </div>
                    </div>
                  </div>
                )}

                {slotReport?.injuryWarning && (
                  <div className="text-[10px] text-[#FCA5A5] leading-tight">
                    {slotReport.injuryWarning}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      </section>

      {/* 3. 攻防战术体系与比赛专注配置 */}
      <section className="gm-panel p-4">
        <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
          <div className="flex items-center gap-2">
            <SlidersHorizontal className="w-4 h-4 text-[var(--accent-gold)]" />
            <h2 className="font-display text-lg font-bold text-[var(--text-primary)]">
              战术体系、专注指令与回合节奏
            </h2>
          </div>
          {getEraRulesProfile(league.seasonYear).illegalDefenseRule && (
            <span className="px-2.5 py-1 rounded-lg bg-[#EB5E5E]/14 border border-[#EB5E5E]/40 text-[11px] font-medium text-[#FCA5A5]">
              ⚠️ {league.capRules.seasonLabel} 非法防守规则生效中：禁止使用 2-3 区域联防
            </span>
          )}
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-5 gap-3">
          <div className="space-y-1">
            <label className="text-xs text-[var(--text-secondary)] block">进攻体系</label>
            <CustomSelect
              size="sm"
              value={team.tactics.offenseScheme}
              options={OFFENSE_OPTIONS}
              onChange={updateOffenseScheme}
            />
          </div>

          <div className="space-y-1">
            <label className="text-xs text-[var(--text-secondary)] block">防守策略</label>
            <CustomSelect
              size="sm"
              value={team.tactics.defenseScheme}
              options={DEFENSE_OPTIONS.map((opt) => {
                const eraRules = getEraRulesProfile(league.seasonYear);
                if (opt.value === 'zone-2-3' && eraRules.illegalDefenseRule) {
                  return {
                    ...opt,
                    disabled: true,
                    sublabel: '2001–02 前实行非法防守规则，联防禁用',
                  };
                }
                return opt;
              })}
              onChange={updateDefenseScheme}
            />
          </div>

          <div className="space-y-1">
            <label className="text-xs text-[var(--text-secondary)] block">进攻专注</label>
            <CustomSelect
              size="sm"
              value={team.tactics.offenseFocus}
              options={OFFENSE_FOCUS_OPTIONS}
              onChange={updateOffenseFocus}
            />
          </div>

          <div className="space-y-1">
            <label className="text-xs text-[var(--text-secondary)] block">防守专注</label>
            <CustomSelect
              size="sm"
              value={team.tactics.defenseFocus}
              options={DEFENSE_FOCUS_OPTIONS}
              onChange={updateDefenseFocus}
            />
          </div>

          <div className="space-y-1">
            <div className="flex items-center justify-between text-xs">
              <span className="text-[var(--text-secondary)]">回合节奏 Pace</span>
              <span className="font-display text-base font-bold text-[var(--accent-gold)] tabular-nums">
                {draftPace ?? team.tactics.pace}
              </span>
            </div>
            <div className="pt-1.5">
              <CustomSlider
                value={team.tactics.pace}
                min={30}
                max={95}
                step={1}
                onChange={setDraftPace}
                onChangeCommit={(v) => {
                  setDraftPace(null);
                  updateTeamPace(v);
                }}
                ariaLabel="调整球队节奏"
                ariaValueText={(v) => `回合节奏 ${v}`}
              />
            </div>
          </div>
        </div>

        {/* 赛场对位锁防指派（NBA 2K27 Defensive Matchups） */}
        <div className="mt-4 pt-3.5 border-t border-white/10 grid grid-cols-1 md:grid-cols-2 gap-3 items-center">
          <div className="flex items-center gap-3">
            <Shield className="w-4 h-4 text-[var(--accent-gold)] shrink-0" />
            <div className="flex-1 min-w-0">
              <div className="text-xs font-semibold text-[var(--text-primary)] mb-1">
                王牌锁防对位指派（专防对方头号得分手）
              </div>
              <CustomSelect
                size="sm"
                value={team.tactics.defensiveMatchup.stopperId ?? 'auto'}
                options={[
                  { value: 'auto', label: '自动按位置对位（默认）' },
                  ...healthyOptions,
                ]}
                onChange={(val) => setDefensiveStopper(val === 'auto' ? null : val)}
                ariaLabel="指派头号外线锁防大闸"
              />
            </div>
          </div>

          <div className="flex items-center justify-between rounded-xl bg-black/45 border border-white/10 px-3.5 py-2.5">
            <div>
              <div className="text-xs font-semibold text-[var(--text-primary)]">
                对对方头号巨星实施双人包夹
              </div>
              <div className="text-[11px] text-[var(--text-muted)]">
                开启后对方核心命中 -4.5%，但其余队友空位三分 +2.2%
              </div>
            </div>
            <button
              type="button"
              onClick={toggleDoubleTeamStar}
              className={`px-3 py-1.5 rounded-lg text-xs font-semibold border cursor-pointer transition-colors shrink-0 ${
                team.tactics.defensiveMatchup.doubleTeamStar
                  ? 'bg-[var(--accent-gold-soft)] border-[var(--border-gold)] text-[var(--accent-gold-hover)]'
                  : 'bg-white/[0.05] border-white/15 text-[var(--text-secondary)]'
              }`}
            >
              {team.tactics.defensiveMatchup.doubleTeamStar ? '已开启包夹' : '未开启'}
            </button>
          </div>
        </div>
      </section>

      {/* 3.5 老将导师制（NBA 2K27 Mentorship：传承 2K 徽章） */}
      <section className="gm-panel p-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <GraduationCap className="w-4 h-4 text-[var(--accent-gold)]" />
            <h2 className="font-display text-lg font-bold text-[var(--text-primary)]">
              老将导师制（2K27 Mentorship · 徽章薪火相传）
            </h2>
          </div>
          <span className="text-xs text-[var(--text-muted)]">
            每场并肩出战推进 +5% 进度（满 100% 约 20 场自动习得或晋升导师招牌徽章）
          </span>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5">
          {team.mentorships.map((m) => {
            const mentor = league.players[m.mentorId];
            const mentee = league.players[m.menteeId];
            const badge = TRAIT_CATALOG[resolveCanonicalBadgeId(m.targetBadgeId)];
            if (!mentor || !mentee) return null;
            return (
              <div
                key={m.id}
                className="rounded-xl bg-black/45 border border-[var(--border-gold)]/40 p-3 space-y-2 text-xs"
              >
                <div className="flex items-center justify-between gap-2">
                  <div>
                    <span className="font-semibold text-[var(--accent-gold-hover)]">{mentor.name}</span>
                    <span className="text-[var(--text-muted)] mx-1.5">指导 →</span>
                    <span className="font-semibold text-[var(--text-primary)]">{mentee.name}</span>
                  </div>
                  <button
                    type="button"
                    onClick={() => removeMentorship(m.id)}
                    aria-label="解除师徒关系"
                    className="text-[var(--text-muted)] hover:text-[#F06060] cursor-pointer"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
                <div className="flex items-center justify-between text-[11px]">
                  <span className="text-[var(--text-secondary)]">
                    传承徽章：<strong className="text-[var(--text-primary)]">{badge?.name ?? m.targetBadgeId}</strong>
                  </span>
                  <span className="font-mono-code text-[var(--accent-gold)]">{m.progress}%</span>
                </div>
                <div className="h-1.5 rounded-full bg-white/10 overflow-hidden">
                  <div
                    className="h-full rounded-full bg-gradient-to-r from-[#8B5CF6] to-[#D4AF37]"
                    style={{ width: `${m.progress}%` }}
                  />
                </div>
              </div>
            );
          })}
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2 pt-1 items-center">
          <CustomSelect
            size="sm"
            value={effectiveMentorPick}
            placeholder="选择导师（持有徽章的老将/核心）"
            options={roster
              .filter((p) => {
                if (p.traits.length === 0 || p.id === effectiveMenteePick) return false;
                // 队内必须存在比他更年轻的合格受教者
                return roster.some(
                  (m) =>
                    m.id !== p.id &&
                    p.age > m.age &&
                    (p.age >= 26 || p.age >= m.age + 3)
                );
              })
              .map((p) => ({
                value: p.id,
                label: `${p.name} (${p.age}岁 · ${p.traits.length}徽章)`,
                sublabel: p.traits.map((t) => t.name).join(' / '),
              }))}
            onChange={(val) => {
              setMentorPick(val);
              setBadgePick('');
              if (val === menteePick) setMenteePick('');
            }}
          />
          <CustomSelect
            size="sm"
            value={effectiveMenteePick}
            placeholder="选择受教新星（须更年轻）"
            options={roster
              .filter((p) => {
                if (p.id === effectiveMentorPick) return false;
                if (!selectedMentor) return true;
                return (
                  selectedMentor.age > p.age &&
                  (selectedMentor.age >= 26 || selectedMentor.age >= p.age + 3)
                );
              })
              .map((p) => ({
                value: p.id,
                label: `${p.name} (${p.age}岁 · OVR ${p.ovr})`,
              }))}
            onChange={setMenteePick}
          />
          <CustomSelect
            size="sm"
            value={effectiveBadgePick}
            placeholder={selectedMentor ? '选择传承徽章' : '请先选择导师'}
            options={(selectedMentor?.traits ?? []).map((tr) => {
              const menteeTrait = selectedMentee?.traits.find((mt) => mt.id === tr.id);
              const isMaxed = menteeTrait?.tier === 'legend';
              return {
                value: tr.id,
                label: tr.name,
                sublabel: isMaxed
                  ? '新星已满级 LEGEND'
                  : menteeTrait
                    ? `当前 ${menteeTrait.tier.toUpperCase()} → 升阶`
                    : '新星尚未习得',
                disabled: isMaxed,
              };
            })}
            onChange={setBadgePick}
          />
          <Button
            variant="secondary"
            size="sm"
            disabled={
              !effectiveMentorPick ||
              !effectiveMenteePick ||
              !effectiveBadgePick ||
              effectiveMentorPick === effectiveMenteePick
            }
            onClick={() => {
              const prevMatch = team.mentorships.find(
                (m) =>
                  m.mentorId === effectiveMentorPick &&
                  m.menteeId === effectiveMenteePick &&
                  m.targetBadgeId === effectiveBadgePick
              );
              assignMentorship(effectiveMentorPick, effectiveMenteePick, effectiveBadgePick);
              const afterList =
                useGameStore.getState().league.teams[team.id]?.mentorships ?? [];
              const nextMatch = afterList.find(
                (m) =>
                  m.mentorId === effectiveMentorPick &&
                  m.menteeId === effectiveMenteePick &&
                  m.targetBadgeId === effectiveBadgePick
              );
              if (nextMatch && nextMatch.id !== prevMatch?.id) {
                setMentorPick('');
                setMenteePick('');
                setBadgePick('');
              }
            }}
          >
            <GraduationCap className="w-3.5 h-3.5 text-[var(--accent-gold)]" />
            <span>建立导师带教</span>
          </Button>
        </div>
      </section>

      {/* 4. 240 分钟轮换分配（含实时体能、伤病与士气联动） */}
      <section className="gm-panel p-4">
        <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
          <div>
            <h2 className="font-display text-lg font-bold text-[var(--text-primary)]">
              240 分钟轮换与负荷管理（疲劳 × 伤病 × <Term id="morale">士气</Term>）
            </h2>
            <p className="text-xs text-[var(--text-secondary)] m-0">
              单场超过 36 分钟将加速累积疲劳并放大伤病风险；合理轮休可维持全队巅峰体能与{' '}
              <Term id="team-chemistry">球队化学反应</Term>。
            </p>
          </div>
          <div className="flex items-center gap-2">
            {totalMinutes !== 240 && (
              <Button variant="secondary" size="sm" onClick={handleAutoBalanceMinutes}>
                <Sparkles className="w-3.5 h-3.5 text-[var(--accent-gold)]" />
                <span>自动配平 240 分钟</span>
              </Button>
            )}
            <span
              className={`px-2.5 py-1 rounded-md text-xs font-mono-code font-semibold border ${
                totalMinutes === 240
                  ? 'bg-[#3FD085]/15 border-[#3FD085]/35 text-[#6EE7A8]'
                  : 'bg-[#EAB33D]/15 border-[#EAB33D]/40 text-[#FDE68A]'
              }`}
            >
              总分配：{totalMinutes} / 240 分钟
            </span>
          </div>
        </div>

        <div className="space-y-2">
          {roster.map((p) => (
            <RotationPlayerRow
              key={p.id}
              player={p}
              minutes={team.tactics.rotationMinutes[p.id] ?? 0}
              teamColor={team.colors.primary}
              onOpenPlayer={openPlayer}
              onCommitMinute={updateRotationMinute}
            />
          ))}
        </div>
      </section>
    </div>
  );
};

const RotationPlayerRow: React.FC<{
  player: Player;
  minutes: number;
  teamColor: string;
  onOpenPlayer: (playerId: string) => void;
  onCommitMinute: (playerId: string, minutes: number) => void;
}> = React.memo(({ player: p, minutes, teamColor, onOpenPlayer, onCommitMinute }) => {
  const [draftMins, setDraftMins] = useState<number | null>(null);
  const outInjured = Boolean(p.injury && !p.injury.playable);
  const inGLeague = Boolean(p.inGLeague);
  const sliderDisabled = outInjured || inGLeague;
  const energy = 100 - p.fatigue;
  const displayMins = draftMins !== null ? draftMins : minutes;

  return (
    <div
      title={
        inGLeague
          ? '该球员已下放 G-League 练级，请在「阵容」页召回一线队后再分配轮换分钟'
          : undefined
      }
      className={`rounded-xl border px-3 py-2 flex items-center gap-3 ${
        outInjured
          ? 'bg-[#F06060]/8 border-[#F06060]/30 opacity-75'
          : inGLeague
            ? 'bg-[#3FD085]/6 border-[#3FD085]/25 opacity-75'
            : 'bg-black/40 border-white/8'
      }`}
    >
      <button
        type="button"
        onClick={() => onOpenPlayer(p.id)}
        className="w-56 shrink-0 text-left hover:text-[var(--accent-gold-hover)] cursor-pointer min-w-0 flex items-center gap-2"
      >
        <PlayerAvatar
          name={p.name}
          englishName={p.englishName}
          position={p.position}
          jersey={p.jersey}
          ovr={p.ovr}
          accentColor={teamColor}
          size="xs"
        />
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-1.5">
            <span className="text-xs font-semibold text-[var(--text-primary)] truncate">
              {p.name}
            </span>
            {p.injury && (
              <span
                className={`text-[9px] px-1 rounded shrink-0 ${
                  p.injury.playable
                    ? 'bg-[#EAB33D]/20 text-[#FDE68A]'
                    : 'bg-[#F06060]/25 text-[#FCA5A5]'
                }`}
              >
                {p.injury.playable ? '带伤' : `伤停${p.injury.gamesRemaining}场`}
              </span>
            )}
            {inGLeague && (
              <span className="text-[9px] px-1 rounded shrink-0 bg-[#3FD085]/20 text-[#6EE7A8] border border-[#3FD085]/40">
                G-League
              </span>
            )}
          </div>
          <div className="text-[10px] text-[var(--text-muted)] flex items-center gap-2">
            <span>
              {p.position} · OVR {p.ovr}
            </span>
            <span
              className={`inline-flex items-center gap-0.5 ${
                energy < 55 ? 'text-[#F06060]' : 'text-[#3FD085]'
              }`}
            >
              <Activity className="w-2.5 h-2.5" /> 体能{energy}%
            </span>
          </div>
        </div>
      </button>

      <div className="flex-1 min-w-0">
        <CustomSlider
          value={sliderDisabled ? 0 : minutes}
          min={0}
          max={42}
          step={1}
          disabled={sliderDisabled}
          onChange={setDraftMins}
          onChangeCommit={(v) => {
            setDraftMins(null);
            onCommitMinute(p.id, v);
          }}
          ariaLabel={`${p.name} 场均出场分钟`}
          ariaValueText={(v) =>
            outInjured ? '伤停不可出战' : inGLeague ? 'G-League 练级中' : `${v} 分钟`
          }
        />
      </div>

      <div className="w-16 text-right font-display text-base font-bold text-[var(--accent-gold)] tabular-nums shrink-0">
        {outInjured ? '伤停' : inGLeague ? 'G联盟' : `${displayMins} 分`}
      </div>
    </div>
  );
});

RotationPlayerRow.displayName = 'RotationPlayerRow';

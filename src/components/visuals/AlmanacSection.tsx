import React, { useEffect, useMemo, useState } from 'react';
import { Award, BookOpen, Crown, Flame, Trophy } from 'lucide-react';
import {
  ALL_TIME_METRICS,
  getAllTimeLeaderboard,
  type AllTimeMetric,
} from '@/engine/allTimeRecords';
import { useGameStore } from '@/store/useGameStore';
import { TeamLogo } from '@/components/visuals/TeamLogo';

/**
 * NBA 联盟年鉴、历史生涯总榜与球馆穹顶荣耀馆（Phase 3）
 * - 实时追踪常规赛历史总得分/总篮板/总助攻/总三分/总盖帽榜单（随本档每场比赛实时跳动与破纪录）
 * - 展示本队球馆穹顶冠军旗帜与退役球衣墙，支持一键为功勋老将举办球衣退役仪式（永久封号并挂入 3D 球馆！）
 * - 汇总跨赛季王朝编年史
 */
export const AlmanacSection: React.FC = () => {
  const league = useGameStore((s) => s.league);
  const openPlayer = useGameStore((s) => s.openPlayer);
  const retirePlayerJersey = useGameStore((s) => s.retirePlayerJersey);

  const [metric, setMetric] = useState<AllTimeMetric>('pts');
  const [confirmRetireKey, setConfirmRetireKey] = useState<string | null>(null);
  const userTeam = league.teams[league.userTeamId];

  useEffect(() => {
    if (!confirmRetireKey) return;
    const timer = window.setTimeout(() => setConfirmRetireKey(null), 3000);
    return () => window.clearTimeout(timer);
  }, [confirmRetireKey]);

  const metricMeta = useMemo(
    () => ALL_TIME_METRICS.find((m) => m.id === metric) ?? ALL_TIME_METRICS[0],
    [metric]
  );

  const leaderboard = useMemo(
    () => getAllTimeLeaderboard(league, metric, 15),
    [league, metric]
  );
  const topValue = leaderboard[0]?.value ?? 1;

  // 符合本队功勋退役资格的候选人：本队现役 31 岁以上球星/老将或本队名人堂退役名宿（未退役该号码）
  const retiredJerseySet = useMemo(
    () => new Set((userTeam?.retiredJerseys ?? []).map((r) => r.jersey)),
    [userTeam]
  );

  const retireCandidates = useMemo(() => {
    if (!userTeam) return [];
    const activeVets = Object.values(league.players)
      .filter(
        (p) =>
          p.teamId === userTeam.id &&
          (p.age >= 31 || p.ovr >= 90 || (p.rings ?? 0) >= 1) &&
          !retiredJerseySet.has(p.jersey)
      )
      .sort((a, b) => b.ovr - a.ovr || b.age - a.age)
      .slice(0, 4)
      .map((p) => ({
        key: `act-${p.id}`,
        jersey: p.jersey,
        name: p.name,
        englishName: p.englishName,
        sub: `现役功勋 · ${p.age}岁 · OVR ${p.ovr}`,
      }));

    const hofVets = league.hallOfFame
      .filter(
        (h) =>
          h.primaryTeamId === userTeam.id && !retiredJerseySet.has(h.jerseyRetired)
      )
      .map((h) => ({
        key: `hof-${h.id}`,
        jersey: h.jerseyRetired,
        name: h.name,
        englishName: h.englishName,
        sub: `本档名人堂 · ${h.retiredYear}年退役`,
      }));

    return [...hofVets, ...activeVets];
  }, [league.players, league.hallOfFame, userTeam, retiredJerseySet]);

  return (
    <div className="space-y-4">
      {/* 1. 历史生涯总榜实时追踪 */}
      <section className="gm-panel p-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2.5">
          <div className="flex items-center gap-2">
            <Crown className="w-5 h-5 text-[var(--accent-gold)]" />
            <div>
              <h2 className="font-display text-lg font-bold text-[var(--text-primary)] leading-tight">
                NBA 历史生涯总榜实时追踪（All-Time Career Leaderboards）
              </h2>
              <p className="text-[11px] text-[var(--text-secondary)] m-0">
                融合当前年代真实历史基线与本档现役常规赛逐场累积数据——见证现役超巨冲击历史第一！
              </p>
            </div>
          </div>

          <div className="flex flex-wrap gap-1.5">
            {ALL_TIME_METRICS.map((m) => (
              <button
                key={m.id}
                type="button"
                onClick={() => setMetric(m.id)}
                className={`px-2.5 py-1 rounded-lg text-xs border cursor-pointer transition-colors ${
                  metric === m.id
                    ? 'bg-[var(--accent-gold)] text-[#090C12] border-[var(--accent-gold)] font-bold'
                    : 'bg-black/40 border-white/10 text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                }`}
              >
                {m.label}
              </button>
            ))}
          </div>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse text-xs">
            <thead>
              <tr className="border-b border-white/10 text-[var(--text-muted)]">
                <th className="py-2 px-2.5 w-10">#</th>
                <th className="py-2 px-2">传奇 / 现役球星</th>
                <th className="py-2 px-2">状态</th>
                <th className="py-2 px-2">代表球队</th>
                <th className="py-2 px-2 w-44 hidden sm:table-cell">追赶榜首进度</th>
                <th className="py-2 px-2.5 text-right text-[var(--accent-gold)]">
                  生涯累计{metricMeta.label.replace('历史', '')}
                </th>
              </tr>
            </thead>
            <tbody className="divide-y divide-white/[0.06]">
              {leaderboard.map((row) => {
                const tm = league.teams[row.teamId];
                const clickable = row.active && Boolean(league.players[row.playerId]);
                const pct = Math.min(100, Math.round((row.value / Math.max(1, topValue)) * 100));
                return (
                  <tr
                    key={row.playerId}
                    onClick={() => clickable && openPlayer(row.playerId)}
                    className={`transition-colors ${
                      clickable ? 'hover:bg-[var(--surface-hover)] cursor-pointer' : ''
                    } ${row.isUserTeam ? 'bg-[var(--accent-team-soft)]/50' : ''}`}
                  >
                    <td className="py-2 px-2.5 font-display font-bold tabular-nums text-[var(--accent-gold-hover)]">
                      {row.rank === 1 ? '👑 1' : row.rank}
                    </td>
                    <td className="py-2 px-2">
                      <div className="font-semibold text-[var(--text-primary)] flex items-center gap-1.5">
                        <span>{row.name}</span>
                        {row.isUserTeam && (
                          <span className="px-1.5 py-0.2 rounded text-[9px] bg-[var(--accent-gold-soft)] border border-[var(--border-gold)]/55 text-[var(--accent-gold-hover)]">
                            本队
                          </span>
                        )}
                      </div>
                      <div className="text-[10px] text-[var(--text-muted)]">{row.englishName}</div>
                    </td>
                    <td className="py-2 px-2">
                      <span
                        className={`px-1.5 py-0.5 rounded text-[10px] font-mono-code ${
                          row.active
                            ? 'bg-[#3FD085]/18 text-[#6EE7A8] border border-[#3FD085]/35'
                            : 'bg-white/[0.05] text-[var(--text-muted)] border border-white/10'
                        }`}
                      >
                        {row.active ? '现役追逐中' : '历史丰碑'}
                      </span>
                    </td>
                    <td className="py-2 px-2 text-[var(--text-secondary)]">
                      <span className="inline-flex items-center gap-1.5">
                        {tm && (
                          <TeamLogo
                            abbr={tm.abbr}
                            name={tm.name}
                            primaryColor={tm.colors.primary}
                            size="xs"
                          />
                        )}
                        <span>{tm?.name ?? row.teamId}</span>
                      </span>
                    </td>
                    <td className="py-2 px-2 hidden sm:table-cell">
                      <div className="h-1.5 w-full rounded-full bg-white/10 overflow-hidden">
                        <div
                          className="h-full rounded-full transition-all"
                          style={{
                            width: `${pct}%`,
                            backgroundColor: row.active ? '#D4AF37' : '#64748B',
                          }}
                        />
                      </div>
                    </td>
                    <td className="py-2 px-2.5 text-right font-display text-base font-bold tabular-nums text-[var(--accent-gold-hover)]">
                      {row.value.toLocaleString()}
                      <span className="text-[10px] font-sans font-normal text-[var(--text-muted)] ml-1">
                        {metricMeta.unit}
                      </span>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </section>

      {/* 2. 主场球馆穹顶：冠军旗帜与退役球衣荣誉殿堂（实时同步 3D SimCast 球馆穹顶！） */}
      {userTeam && (
        <section className="gm-panel p-4 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Award className="w-5 h-5 text-[var(--accent-gold)]" />
              <div>
                <h2 className="font-display text-lg font-bold text-[var(--text-primary)] leading-tight">
                  {userTeam.city}
                  {userTeam.name} · 球馆穹顶旗帜与球衣退役殿堂（同步 3D 球馆实景）
                </h2>
                <p className="text-[11px] text-[var(--text-secondary)] m-0">
                  已高挂的总冠军旗帜（{userTeam.championshipYears.length} 面）与退役球衣（
                  {(userTeam.retiredJerseys ?? []).length} 件）均会实时悬吊在主场 3D SimCast 穹顶横梁！
                </p>
              </div>
            </div>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-3">
            {/* 冠军旗帜墙 */}
            <div className="rounded-xl bg-black/45 border border-[var(--border-gold)]/35 p-3.5 space-y-2">
              <div className="text-xs font-semibold text-[var(--accent-gold-hover)] flex items-center gap-1.5">
                <Trophy className="w-3.5 h-3.5" />
                <span>总冠军穹顶旗帜（共 {userTeam.championshipYears.length} 冠）</span>
              </div>
              {userTeam.championshipYears.length === 0 ? (
                <div className="text-[11px] text-[var(--text-muted)] py-2">
                  球队尚未捧起奥布莱恩金杯——赢下总决赛后，首面总冠军金旗将自动升上主场 3D 球馆穹顶！
                </div>
              ) : (
                <div className="flex flex-wrap gap-1.5">
                  {userTeam.championshipYears.map((yr) => (
                    <span
                      key={yr}
                      className="px-2.5 py-1 rounded-lg bg-[var(--accent-gold-soft)]/70 border border-[var(--border-gold)] text-[11px] font-display font-bold text-[var(--accent-gold-hover)] tabular-nums"
                    >
                      🏆 {yr}
                    </span>
                  ))}
                </div>
              )}
            </div>

            {/* 退役球衣墙 + 一键退役仪式 */}
            <div className="rounded-xl bg-black/45 border border-white/10 p-3.5 space-y-2.5">
              <div className="text-xs font-semibold text-[var(--text-primary)] flex items-center gap-1.5">
                <Flame className="w-3.5 h-3.5 text-[var(--accent-gold)]" />
                <span>高挂退役球衣号码（封存号码，禁止未来新秀复用）</span>
              </div>
              {(userTeam.retiredJerseys ?? []).length > 0 ? (
                <div className="flex flex-wrap gap-2">
                  {(userTeam.retiredJerseys ?? []).map((r) => (
                    <div
                      key={`${r.jersey}-${r.playerName}`}
                      className="px-2.5 py-1.5 rounded-lg border text-center min-w-[76px]"
                      style={{
                        backgroundColor: `${userTeam.colors.primary}26`,
                        borderColor: `${userTeam.colors.primary}88`,
                      }}
                    >
                      <div className="font-display text-lg font-extrabold text-[var(--accent-gold-hover)] leading-none tabular-nums">
                        #{r.jersey}
                      </div>
                      <div className="text-[10px] font-semibold text-[var(--text-primary)] mt-0.5 truncate max-w-[92px]">
                        {r.playerName}
                      </div>
                      <div className="text-[9px] font-mono-code text-[var(--text-muted)]">
                        {r.year} 退役
                      </div>
                    </div>
                  ))}
                </div>
              ) : (
                <div className="text-[11px] text-[var(--text-muted)]">
                  本档尚未举办手动球衣退役仪式。下方可为队史功勋核心提前举行封号升旗仪式！
                </div>
              )}

              {retireCandidates.length > 0 && (
                <div className="pt-2 border-t border-white/10 space-y-1.5">
                  <div className="text-[10px] text-[var(--text-muted)]">
                    可举办球衣退役仪式的本队功勋：
                  </div>
                  <div className="flex flex-wrap gap-1.5">
                    {retireCandidates.map((cand) => {
                      const isConfirming = confirmRetireKey === cand.key;
                      return (
                        <button
                          key={cand.key}
                          type="button"
                          onClick={() => {
                            if (!isConfirming) {
                              setConfirmRetireKey(cand.key);
                              return;
                            }
                            setConfirmRetireKey(null);
                            retirePlayerJersey(cand.jersey, cand.name, cand.englishName);
                          }}
                          title={
                            isConfirming
                              ? `再次点击将永久退役 #${cand.jersey} 号码（不可撤销，3 秒后自动取消）`
                              : cand.sub
                          }
                          className={`px-2.5 py-1 rounded-lg border text-[11px] font-medium cursor-pointer transition-colors ${
                            isConfirming
                              ? 'bg-[#EB5E5E] text-white border-[#FCA5A5] font-semibold'
                              : 'bg-[var(--accent-gold-soft)]/50 hover:bg-[var(--accent-gold)] hover:text-[#090C12] border-[var(--border-gold)]/60 text-[var(--accent-gold-hover)]'
                          }`}
                        >
                          {isConfirming
                            ? `确认永久退役 #${cand.jersey}?`
                            : `退役 #${cand.jersey} ${cand.name}`}
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}
            </div>
          </div>
        </section>
      )}

      {/* 3. 跨赛季王朝编年史 */}
      <section className="gm-panel p-4 space-y-2.5">
        <div className="flex items-center gap-2">
          <BookOpen className="w-4 h-4 text-[var(--accent-gold)]" />
          <h2 className="font-display text-lg font-bold text-[var(--text-primary)]">
            跨赛季王朝编年史（League Almanac Chronicle）
          </h2>
        </div>
        {league.dynastyHistory.length === 0 ? (
          <div className="rounded-xl bg-black/40 border border-white/10 p-5 text-center text-xs text-[var(--text-muted)]">
            首季激战进行中。每季总决赛落幕后，总冠军、FMVP、常规赛 MVP 与本队战绩将永久载入联盟年鉴！
          </div>
        ) : (
          <div className="space-y-1.5 text-xs">
            {league.dynastyHistory.map((h) => (
              <div
                key={h.seasonYear}
                className="rounded-xl bg-black/45 border border-white/10 px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-2"
              >
                <span className="font-semibold text-[var(--text-primary)]">
                  🏆 {h.seasonYear - 1}–{String(h.seasonYear).slice(-2)} 总冠军：{h.championName}
                </span>
                <span className="text-[var(--text-secondary)] font-mono-code text-[11px]">
                  FMVP：{h.finalsMvp} · MVP：{h.mvpName} · 本队：{h.userRecord}
                </span>
              </div>
            ))}
          </div>
        )}
      </section>
    </div>
  );
};

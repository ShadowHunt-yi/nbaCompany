import React, { useEffect, useState } from 'react';
import { Download, Sparkles, Trophy, X, Zap } from 'lucide-react';
import { formatMoney } from '@/domain';
import type { FullGameSimulation } from '@/engine/simEngine';
import { exportPosterPng } from '@/utils/posterExport';
import { useGameStore } from '@/store/useGameStore';
import { Button } from '@/components/primitives/Button';
import { TeamLogo } from '@/components/visuals/TeamLogo';
import { PlayerAvatar } from '@/components/visuals/PlayerAvatar';
import { PlayerCardInspectorModal } from '@/components/visuals/PlayerCard2K';
import {
  buildCardDataFromPlayer,
  getPlayerCardTheme,
  type UnifiedPlayerCardData,
} from '@/components/visuals/playerCardTheme';

interface QuickSimModalProps {
  sim: FullGameSimulation;
  onSimNext?: () => void;
  onClose: () => void;
}

/**
 * 直接模拟（Instant Sim）终场速报弹窗
 */
export const QuickSimModal: React.FC<QuickSimModalProps> = ({ sim, onSimNext, onClose }) => {
  const league = useGameStore((s) => s.league);
  const openPlayer = useGameStore((s) => s.openPlayer);
  const [mvpCardInspect, setMvpCardInspect] = useState<UnifiedPlayerCardData | null>(null);
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        if (mvpCardInspect) return;
        const st = useGameStore.getState();
        if (st.commandPaletteOpen || st.drawerStack.length > 0) return;
        e.preventDefault();
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [onClose, mvpCardInspect]);
  const home = league.teams[sim.homeTeamId];
  const away = league.teams[sim.awayTeamId];
  if (!home || !away) return null;

  const homeWon = sim.homeScore > sim.awayScore;
  const homeTop = Object.values(sim.finalBoxScore)
    .filter((b) => b.teamId === home.id)
    .sort((a, b) => b.pts - a.pts)
    .slice(0, 4);
  const awayTop = Object.values(sim.finalBoxScore)
    .filter((b) => b.teamId === away.id)
    .sort((a, b) => b.pts - a.pts)
    .slice(0, 4);

  return (
    <div className="fixed inset-0 z-50 bg-[#04060A]/80 backdrop-blur-md flex items-center justify-center p-4">
      <div className="w-full max-w-[660px] max-h-[92vh] flex flex-col gm-elevated border border-[var(--border-gold)]/50 overflow-hidden">
        <div className="px-5 py-3.5 shrink-0 bg-[#090C14] border-b border-[var(--border-subtle)] flex items-center justify-between">
          <div className="flex items-center gap-2 text-xs font-semibold text-[var(--accent-gold-hover)]">
            <Zap className="w-4 h-4 text-[var(--accent-gold)]" />
            <span>直接模拟 · 终场速报</span>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="关闭速报"
            className="w-7 h-7 rounded-md inline-flex items-center justify-center text-[var(--text-secondary)] hover:text-[var(--text-primary)] cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-5 space-y-4 flex-1 min-h-0 overflow-y-auto">
          {/* 大比分 */}
          <div className="flex items-center justify-around py-2">
            <div className="text-center flex flex-col items-center">
              <TeamLogo abbr={away.abbr} name={`${away.city}${away.name}`} primaryColor={away.colors.primary} size="lg" />
              <div className="text-xs text-[var(--text-secondary)] mt-1">
                {away.city}
                {away.name}（客）
              </div>
              <div
                className={`font-display text-5xl font-extrabold tabular-nums mt-0.5 ${
                  !homeWon ? 'text-[var(--accent-gold)]' : 'text-[var(--text-secondary)]'
                }`}
              >
                {sim.awayScore}
              </div>
            </div>
            <div className="text-xs font-mono-code text-[var(--text-muted)]">FINAL</div>
            <div className="text-center flex flex-col items-center">
              <TeamLogo abbr={home.abbr} name={`${home.city}${home.name}`} primaryColor={home.colors.primary} size="lg" />
              <div className="text-xs text-[var(--text-secondary)] mt-1">
                {home.city}
                {home.name}（主）
              </div>
              <div
                className={`font-display text-5xl font-extrabold tabular-nums mt-0.5 ${
                  homeWon ? 'text-[var(--accent-gold)]' : 'text-[var(--text-secondary)]'
                }`}
              >
                {sim.homeScore}
              </div>
            </div>
          </div>

          {/* 节次比分表 */}
          <div className="rounded-lg bg-[var(--bg-deep)] border border-[var(--border-subtle)] overflow-hidden text-xs">
            <table className="w-full text-center border-collapse tabular-nums">
              <thead>
                <tr className="border-b border-[var(--border-subtle)] text-[var(--text-muted)]">
                  <th className="py-1.5 px-3 text-left">球队</th>
                  {sim.quarterScores.home.map((_, i) => (
                    <th key={i} className="py-1.5 px-2">
                      {i < 4 ? `Q${i + 1}` : `OT${i - 3}`}
                    </th>
                  ))}
                  <th className="py-1.5 px-3 text-[var(--accent-gold)]">总分</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--border-subtle)]">
                <tr>
                  <td className="py-1.5 px-3 text-left font-semibold">{away.name}</td>
                  {sim.quarterScores.away.map((s, i) => (
                    <td key={i} className="py-1.5 px-2 text-[var(--text-secondary)]">{s}</td>
                  ))}
                  <td className="py-1.5 px-3 font-bold text-[var(--text-primary)]">{sim.awayScore}</td>
                </tr>
                <tr>
                  <td className="py-1.5 px-3 text-left font-semibold">{home.name}</td>
                  {sim.quarterScores.home.map((s, i) => (
                    <td key={i} className="py-1.5 px-2 text-[var(--text-secondary)]">{s}</td>
                  ))}
                  <td className="py-1.5 px-3 font-bold text-[var(--text-primary)]">{sim.homeScore}</td>
                </tr>
              </tbody>
            </table>
          </div>

          {/* 全场 MVP 典藏卡条 */}
          {(() => {
            const mvpPlayer = league.players[sim.mvp.playerId];
            const mvpTeam = mvpPlayer ? league.teams[mvpPlayer.teamId] : undefined;
            const mvpTheme = mvpPlayer ? getPlayerCardTheme(mvpPlayer.ovr) : null;
            const mvpCard = mvpPlayer
              ? buildCardDataFromPlayer(
                  mvpPlayer,
                  mvpTeam,
                  league.capRules.seasonLabel,
                  `${formatMoney(mvpPlayer.contract.currentSalary)} / ${mvpPlayer.contract.yearsRemaining}年`
                )
              : null;
            return (
              <div className="rounded-lg bg-[var(--accent-gold-soft)] border border-[var(--border-gold)] px-4 py-3 flex items-center justify-between gap-3">
                <div className="flex items-center gap-3 min-w-0">
                  {mvpPlayer && (
                    <PlayerAvatar
                      name={mvpPlayer.name}
                      englishName={mvpPlayer.englishName}
                      position={mvpPlayer.position}
                      jersey={mvpPlayer.jersey}
                      ovr={mvpPlayer.ovr}
                      accentColor={mvpTeam?.colors.primary ?? '#D4AF37'}
                      size="md"
                    />
                  )}
                  <div className="min-w-0">
                    <div className="flex items-center gap-1.5 text-[10px] font-mono-code uppercase tracking-widest text-[var(--accent-gold-hover)]">
                      <span>PLAYER OF THE GAME · 全场最佳</span>
                      {mvpTheme && (
                        <span
                          className="px-1.5 py-0.2 rounded text-[9px] font-bold"
                          style={{ background: `${mvpTheme.borderHex}2A`, color: mvpTheme.accentHex }}
                        >
                          {mvpTheme.labelZh} {mvpPlayer?.ovr}
                        </span>
                      )}
                    </div>
                    <button
                      type="button"
                      onClick={() => mvpPlayer && openPlayer(mvpPlayer.id)}
                      className="font-display text-xl font-bold text-[var(--text-primary)] hover:text-[var(--accent-gold-hover)] cursor-pointer truncate block text-left"
                    >
                      {sim.mvp.name}
                    </button>
                    <div className="text-xs text-[var(--text-secondary)] tabular-nums">
                      {sim.mvp.pts} 分 · {sim.mvp.reb} 篮板 · {sim.mvp.ast} 助攻 · {sim.mvp.stl} 抢断 ·{' '}
                      {sim.mvp.blk} 盖帽
                    </div>
                  </div>
                </div>
                {mvpCard ? (
                  <button
                    type="button"
                    onClick={() => setMvpCardInspect(mvpCard)}
                    className="px-3 py-1.5 rounded-lg bg-[var(--accent-gold)] hover:bg-[var(--accent-gold-hover)] text-[#05070B] text-xs font-bold inline-flex items-center gap-1 shrink-0 cursor-pointer transition-colors"
                  >
                    <Sparkles className="w-3.5 h-3.5" />
                    <span>典藏 MVP 卡</span>
                  </button>
                ) : (
                  <Trophy className="w-7 h-7 text-[var(--accent-gold)]" />
                )}
              </div>
            );
          })()}

          {/* 战术复盘与伤病速报 */}
          <div className="rounded-lg bg-black/45 border border-white/10 px-3.5 py-2.5 text-xs space-y-1">
            <div className="text-[var(--text-secondary)]">
              <strong className="text-[var(--accent-gold-hover)]">战术博弈：</strong>
              {sim.matchupSummary}（体系评级 {away.abbr} {sim.awayTacticsReport.overallGrade} vs{' '}
              {home.abbr} {sim.homeTacticsReport.overallGrade}）
            </div>
            {sim.newInjuries.length > 0 && (
              <div className="text-[#FCA5A5]">
                ⚠️ 赛场伤病：{sim.newInjuries[0].playerName} 遭遇「{sim.newInjuries[0].injury.type}」
                （预计休战 {sim.newInjuries[0].injury.gamesRemaining} 场）
              </div>
            )}
          </div>

          {/* 双方主力得分 */}
          <div className="grid grid-cols-2 gap-3 text-xs">
            {[
              { name: away.name, list: awayTop },
              { name: home.name, list: homeTop },
            ].map((side) => (
              <div
                key={side.name}
                className="rounded-lg bg-[var(--bg-deep)]/75 border border-[var(--border-subtle)] p-3 space-y-1.5"
              >
                <div className="font-semibold text-[var(--text-secondary)]">{side.name} 得分王</div>
                {side.list.map((p) => (
                  <div key={p.playerId} className="flex items-center justify-between tabular-nums">
                    <button
                      type="button"
                      onClick={() => openPlayer(p.playerId)}
                      className="text-[var(--text-primary)] hover:text-[var(--accent-gold-hover)] truncate cursor-pointer text-left"
                    >
                      {p.name}
                    </button>
                    <span className="font-mono-code text-[var(--text-secondary)] shrink-0">
                      <strong className="text-[var(--accent-gold-hover)]">{p.pts}</strong>分 / {p.reb}板 / {p.ast}助
                    </span>
                  </div>
                ))}
              </div>
            ))}
          </div>
        </div>

        <div className="px-5 py-3.5 border-t border-[var(--border-subtle)] bg-[#090C14]/80 flex items-center justify-between gap-2.5">
          <Button
            variant="ghost"
            size="sm"
            onClick={() =>
              exportPosterPng({
                kicker: `INSTANT SIM · ${league.capRules.seasonLabel}`,
                title: `${away.name} ${sim.awayScore} : ${sim.homeScore} ${home.name}`,
                subtitle: `全场 MVP：${sim.mvp.name}（${sim.mvp.pts}分 ${sim.mvp.reb}板 ${sim.mvp.ast}助）`,
                accentHex: home.colors.primary,
                highlights: [
                  { label: `${away.city}${away.name}`, value: `${sim.awayScore} 分` },
                  { label: `${home.city}${home.name}`, value: `${sim.homeScore} 分` },
                  { label: 'MVP 贡献', value: `${sim.mvp.pts}分 ${sim.mvp.reb}板 ${sim.mvp.ast}助` },
                ],
                footerNote: `DYNASTY GM · ${league.capRules.seasonLabel} · ${sim.matchupSummary}`,
                filename: `dynasty-${league.seasonYear}-recap-${away.abbr}-at-${home.abbr}.png`,
              })
            }
          >
            <Download className="w-3.5 h-3.5 text-[var(--accent-gold)]" />
            <span>导出战报海报</span>
          </Button>
          <div className="flex items-center gap-2">
            {onSimNext && (
              <Button variant="secondary" size="sm" onClick={onSimNext}>
                <Zap className="w-3.5 h-3.5" />
                <span>继续直接模拟下一场</span>
              </Button>
            )}
            <Button variant="gold" size="sm" onClick={onClose}>
              确认并返回
            </Button>
          </div>
        </div>
      </div>
      <PlayerCardInspectorModal
        data={mvpCardInspect}
        onClose={() => setMvpCardInspect(null)}
      />
    </div>
  );
};

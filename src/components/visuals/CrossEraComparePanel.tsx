import React, { useEffect, useMemo, useState } from 'react';
import { CalendarClock, Database, GitCompare } from 'lucide-react';
import type { Player } from '@/domain';
import {
  getPlayerCrossEraSnapshots,
  pickHeadlineEraSnapshots,
  type StarEraSnapshot,
} from '@/data/eraComparison';

interface CrossEraComparePanelProps {
  englishName: string;
  playerNameZh: string;
  currentPlayer?: Player | null;
  currentSeasonYear?: number;
}

const RATING_ROWS: Array<{ key: keyof StarEraSnapshot['ratings']; label: string }> = [
  { key: 'finishing', label: '终结' },
  { key: 'shooting', label: '投射' },
  { key: 'playmaking', label: '组织' },
  { key: 'defense', label: '防守' },
  { key: 'rebounding', label: '篮板' },
  { key: 'athleticism', label: '运动' },
];

/**
 * NBA 2K MyNBA Eras 跨年代版本对比面板
 * 懒加载 FiveThirtyEight CC-BY 4.0 历年真实数据 + 2026–27 现役动态评估，
 * 让玩家直观对比同一球星在不同年代（如 2010 热火詹姆斯 vs 2015 骑士詹姆斯 vs 2026 费城老将詹姆斯）的六维与真实季均差异！
 */
export const CrossEraComparePanel: React.FC<CrossEraComparePanelProps> = ({
  englishName,
  playerNameZh,
  currentPlayer,
  currentSeasonYear = 2027,
}) => {
  const [snapshots, setSnapshots] = useState<StarEraSnapshot[]>([]);
  const [loading, setLoading] = useState(true);
  const [showAllYears, setShowAllYears] = useState(false);
  const [leftKey, setLeftKey] = useState<string>('');
  const [rightKey, setRightKey] = useState<string>('');
  const [pickingSlot, setPickingSlot] = useState<'left' | 'right'>('left');

  useEffect(() => {
    let active = true;
    setLoading(true);
    setShowAllYears(false);
    void getPlayerCrossEraSnapshots(englishName, currentPlayer, currentSeasonYear).then((list) => {
      if (!active) return;
      setSnapshots(list);
      if (list.length >= 2) {
        // 默认智能配对最具戏剧性的两个版本：如 2015 詹姆斯 vs 2026 现役詹姆斯，或巅峰季 vs 末季/新秀季
        const modernCur = list.find((s) => s.isModernCurrent);
        const era2015 = list.find((s) => s.startYear === 2015);
        const era1991 = list.find((s) => s.startYear === 1991);
        const peak = [...list].sort(
          (a, b) => b.ovr - a.ovr || b.stats.raptorWar - a.stats.raptorWar
        )[0];

        if (modernCur && era2015 && modernCur.key !== era2015.key) {
          setLeftKey(era2015.key);
          setRightKey(modernCur.key);
        } else if (modernCur && peak.key !== modernCur.key) {
          setLeftKey(peak.key);
          setRightKey(modernCur.key);
        } else if (era1991 && list[list.length - 1].key !== era1991.key) {
          setLeftKey(era1991.key);
          setRightKey(list[list.length - 1].key);
        } else if (peak.key !== list[0].key) {
          setLeftKey(list[0].key);
          setRightKey(peak.key);
        } else {
          setLeftKey(list[0].key);
          setRightKey(list[list.length - 1].key);
        }
      } else if (list.length === 1) {
        setLeftKey(list[0].key);
        setRightKey(list[0].key);
      }
      setLoading(false);
    });
    return () => {
      active = false;
    };
  }, [englishName, currentPlayer?.id, currentSeasonYear]);

  const displayedPills = useMemo(
    () => (showAllYears ? snapshots : pickHeadlineEraSnapshots(snapshots)),
    [snapshots, showAllYears]
  );

  const leftSnap = useMemo(
    () => snapshots.find((s) => s.key === leftKey) ?? snapshots[0] ?? null,
    [snapshots, leftKey]
  );
  const rightSnap = useMemo(
    () => snapshots.find((s) => s.key === rightKey) ?? snapshots[snapshots.length - 1] ?? null,
    [snapshots, rightKey]
  );

  if (loading) {
    return (
      <div className="rounded-xl bg-black/45 border border-white/10 p-4 text-center text-xs text-[var(--text-muted)]">
        正在检索 {playerNameZh} 的历年开源历史档案...
      </div>
    );
  }

  if (snapshots.length < 2 || !leftSnap || !rightSnap) {
    return (
      <div className="rounded-xl bg-black/45 border border-white/10 p-3.5 space-y-1.5 text-xs">
        <div className="flex items-center gap-1.5 font-semibold text-[var(--text-primary)]">
          <CalendarClock className="w-3.5 h-3.5 text-[var(--accent-gold)]" />
          <span>跨年代档案暂未收录多季版本</span>
        </div>
        <p className="text-[11px] text-[var(--text-muted)] m-0 leading-relaxed">
          {playerNameZh} 属于 2020 后新生代或非跨时代多季样本。当前开源历史逐年库完整覆盖 1979–80 至 2018–19 赛季 146 位跨年代标志球星（如詹姆斯、乔丹、库里、科比、杜兰特、字母哥、约基奇、东契奇等）。
        </p>
      </div>
    );
  }

  const ovrDelta = leftSnap.ovr - rightSnap.ovr;

  return (
    <div className="space-y-3">
      {/* 顶部标题与双槽位选择引导 */}
      <div className="rounded-xl bg-black/45 border border-white/10 p-3 space-y-2.5">
        <div className="flex items-center justify-between gap-2">
          <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-[var(--accent-gold-hover)]">
            <GitCompare className="w-3.5 h-3.5" />
            <span>跨年代版本对比（共 {snapshots.length} 个赛季）</span>
          </span>
          {snapshots.length > 6 && (
            <button
              type="button"
              onClick={() => setShowAllYears((v) => !v)}
              className="text-[10px] text-[var(--text-secondary)] hover:text-[var(--accent-gold-hover)] underline cursor-pointer"
            >
              {showAllYears ? '收起至精选节点' : `展开全部 ${snapshots.length} 季`}
            </button>
          )}
        </div>

        {/* 切换当前正在挑选 A / B 对比槽位 */}
        <div className="grid grid-cols-2 gap-1.5 text-[11px]">
          <button
            type="button"
            onClick={() => setPickingSlot('left')}
            className={`rounded-lg px-2.5 py-2 text-left border transition-colors cursor-pointer ${
              pickingSlot === 'left'
                ? 'bg-[var(--accent-gold-soft)] border-[var(--accent-gold)] text-[var(--text-primary)]'
                : 'bg-white/[0.03] border-white/10 text-[var(--text-secondary)] hover:border-white/25'
            }`}
          >
            <div className="text-[9px] font-mono-code uppercase text-[var(--accent-gold)]">
              版本 A {pickingSlot === 'left' ? '· 选择中' : ''}
            </div>
            <div className="font-display text-sm font-bold text-white leading-tight mt-0.5">
              {leftSnap.seasonLabel} {leftSnap.teamId}
            </div>
            <div className="text-[10px] text-[var(--text-muted)] font-mono-code">
              {leftSnap.age}岁 · OVR {leftSnap.ovr} · {leftSnap.pos}
            </div>
          </button>

          <button
            type="button"
            onClick={() => setPickingSlot('right')}
            className={`rounded-lg px-2.5 py-2 text-left border transition-colors cursor-pointer ${
              pickingSlot === 'right'
                ? 'bg-[#5896F7]/18 border-[#5896F7] text-[var(--text-primary)]'
                : 'bg-white/[0.03] border-white/10 text-[var(--text-secondary)] hover:border-white/25'
            }`}
          >
            <div className="text-[9px] font-mono-code uppercase text-[#8AB4FA]">
              版本 B {pickingSlot === 'right' ? '· 选择中' : ''}
            </div>
            <div className="font-display text-sm font-bold text-white leading-tight mt-0.5">
              {rightSnap.seasonLabel} {rightSnap.teamId}
            </div>
            <div className="text-[10px] text-[var(--text-muted)] font-mono-code">
              {rightSnap.age}岁 · OVR {rightSnap.ovr} · {rightSnap.pos}
            </div>
          </button>
        </div>

        {/* 历年年代节点胶囊（零原生 select！） */}
        <div className="flex flex-wrap gap-1.5">
          {displayedPills.map((snap) => {
            const isLeft = snap.key === leftSnap.key;
            const isRight = snap.key === rightSnap.key;
            return (
              <button
                key={snap.key}
                type="button"
                onClick={() => {
                  if (pickingSlot === 'left') {
                    setLeftKey(snap.key);
                    setPickingSlot('right');
                  } else {
                    setRightKey(snap.key);
                    setPickingSlot('left');
                  }
                }}
                className={`px-2 py-1 rounded-md text-[10px] font-mono-code border transition-colors cursor-pointer ${
                  isLeft
                    ? 'bg-[var(--accent-gold)] text-[#080B12] border-[var(--accent-gold)] font-bold'
                    : isRight
                      ? 'bg-[#5896F7] text-[#080B12] border-[#5896F7] font-bold'
                      : 'bg-white/[0.04] border-white/12 text-[var(--text-secondary)] hover:border-[var(--border-gold)] hover:text-white'
                }`}
              >
                {snap.seasonLabel} {snap.teamId} ({snap.ovr})
                {snap.isModernCurrent ? ' ·现役' : ''}
              </button>
            );
          })}
        </div>
      </div>

      {/* OVR + 六维属性双轨差值条 */}
      <div className="rounded-xl bg-black/45 border border-white/10 p-3 space-y-2.5 text-xs">
        <div className="flex items-center justify-between border-b border-white/10 pb-2">
          <div>
            <span className="text-[10px] text-[var(--accent-gold)] font-mono-code">A </span>
            <span className="font-display text-lg font-extrabold text-white tabular-nums">
              {leftSnap.ovr}
            </span>
          </div>
          <span
            className={`px-2 py-0.5 rounded-full text-[10px] font-mono-code font-bold border ${
              ovrDelta > 0
                ? 'bg-[var(--accent-gold-soft)] border-[var(--border-gold)] text-[var(--accent-gold-hover)]'
                : ovrDelta < 0
                  ? 'bg-[#5896F7]/18 border-[#5896F7]/60 text-[#93C5FD]'
                  : 'bg-white/5 border-white/15 text-[var(--text-muted)]'
            }`}
          >
            {ovrDelta === 0 ? 'OVR 持平' : ovrDelta > 0 ? `A 领先 +${ovrDelta}` : `B 领先 +${-ovrDelta}`}
          </span>
          <div>
            <span className="font-display text-lg font-extrabold text-white tabular-nums">
              {rightSnap.ovr}
            </span>
            <span className="text-[10px] text-[#8AB4FA] font-mono-code"> B</span>
          </div>
        </div>

        <div className="space-y-2">
          {RATING_ROWS.map((row) => {
            const a = leftSnap.ratings[row.key];
            const b = rightSnap.ratings[row.key];
            const diff = a - b;
            return (
              <div key={row.key} className="space-y-0.5">
                <div className="flex items-center justify-between text-[11px] font-mono-code tabular-nums">
                  <span className={a >= b ? 'text-[var(--accent-gold-hover)] font-bold' : 'text-slate-300'}>
                    {a}
                  </span>
                  <span className="text-[var(--text-secondary)] font-sans">
                    {row.label}
                    {diff !== 0 && (
                      <span
                        className={`ml-1 text-[10px] font-mono-code ${
                          diff > 0 ? 'text-[var(--accent-gold)]' : 'text-[#8AB4FA]'
                        }`}
                      >
                        ({diff > 0 ? `+${diff}` : diff})
                      </span>
                    )}
                  </span>
                  <span className={b >= a ? 'text-[#93C5FD] font-bold' : 'text-slate-300'}>
                    {b}
                  </span>
                </div>
                <div className="grid grid-cols-2 gap-1.5 h-1.5">
                  <div className="rounded-full bg-white/10 overflow-hidden flex justify-end">
                    <div
                      className="h-full rounded-full bg-[var(--accent-gold)]"
                      style={{ width: `${a}%` }}
                    />
                  </div>
                  <div className="rounded-full bg-white/10 overflow-hidden">
                    <div
                      className="h-full rounded-full bg-[#5896F7]"
                      style={{ width: `${b}%` }}
                    />
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      </div>

      {/* 真实历史赛季高阶数据对比表 */}
      <div className="rounded-xl bg-black/45 border border-white/10 p-3 space-y-2 text-[11px]">
        <div className="font-semibold text-[var(--text-primary)]">
          对应年代真实赛季统计基线对比
        </div>
        <div className="grid grid-cols-3 gap-1 text-center font-mono-code text-[10px] text-[var(--text-muted)] pb-1 border-b border-white/10">
          <span className="text-[var(--accent-gold-hover)] truncate">
            {leftSnap.seasonLabel} {leftSnap.teamId}
          </span>
          <span>指标</span>
          <span className="text-[#93C5FD] truncate">
            {rightSnap.seasonLabel} {rightSnap.teamId}
          </span>
        </div>
        {[
          { label: '年龄', a: `${leftSnap.age} 岁`, b: `${rightSnap.age} 岁` },
          { label: '场均得分', a: `${leftSnap.stats.ppg}`, b: `${rightSnap.stats.ppg}` },
          { label: '场均篮板', a: `${leftSnap.stats.rpg}`, b: `${rightSnap.stats.rpg}` },
          { label: '场均助攻', a: `${leftSnap.stats.apg}`, b: `${rightSnap.stats.apg}` },
          { label: '真实命中 TS%', a: `${leftSnap.stats.tsPct}%`, b: `${rightSnap.stats.tsPct}%` },
          { label: '三分命中率', a: `${leftSnap.stats.threePct}%`, b: `${rightSnap.stats.threePct}%` },
          { label: '球权占比 USG%', a: `${leftSnap.stats.usgPct}%`, b: `${rightSnap.stats.usgPct}%` },
          {
            label: 'RAPTOR WAR',
            a: leftSnap.isModernCurrent ? '动态演进' : `${leftSnap.stats.raptorWar}`,
            b: rightSnap.isModernCurrent ? '动态演进' : `${rightSnap.stats.raptorWar}`,
          },
        ].map((item) => (
          <div
            key={item.label}
            className="grid grid-cols-3 gap-1 text-center font-mono-code tabular-nums py-0.5 border-b border-white/[0.04] last:border-0"
          >
            <span className="text-[var(--text-primary)]">{item.a}</span>
            <span className="text-[var(--text-muted)] font-sans">{item.label}</span>
            <span className="text-[var(--text-primary)]">{item.b}</span>
          </div>
        ))}
      </div>

      {/* 开源数据出处声明 */}
      <div className="rounded-lg bg-white/[0.03] border border-white/10 px-2.5 py-2 flex items-start gap-2 text-[10px] text-[var(--text-muted)] leading-relaxed">
        <Database className="w-3.5 h-3.5 text-[var(--accent-gold)] shrink-0 mt-0.5" />
        <span>
          历史赛季真实统计源自开源 <strong className="text-[var(--text-secondary)]">FiveThirtyEight NBA Historical Metrics (CC-BY 4.0)</strong>，按单赛季高阶效率与年龄曲线换算六维；2026–27 为本游戏现代最新阵容评估。
        </span>
      </div>
    </div>
  );
};

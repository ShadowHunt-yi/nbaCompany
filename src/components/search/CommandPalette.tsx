import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Award, BookOpen, Building2, Search, User, X } from 'lucide-react';
import { GLOSSARY_ENTRIES } from '@/domain';
import { HISTORICAL_PLAYERS } from '@/data/historicalPlayers';
import { useGameStore } from '@/store/useGameStore';

type ResultKind = 'term' | 'player' | 'legend' | 'team';

interface SearchResultItem {
  id: string;
  kind: ResultKind;
  title: string;
  subtitle: string;
  badge: string;
  accentColor?: string;
}

const KIND_META: Record<ResultKind, { label: string; icon: React.FC<{ className?: string }> }> = {
  term: { label: 'CBA 术语', icon: BookOpen },
  player: { label: '现役球员', icon: User },
  legend: { label: '历史名宿', icon: Award },
  team: { label: 'NBA 球队', icon: Building2 },
};

export const CommandPalette: React.FC = () => {
  const open = useGameStore((s) => s.commandPaletteOpen);
  const setOpen = useGameStore((s) => s.setCommandPaletteOpen);
  const league = useGameStore((s) => s.league);
  const openTerm = useGameStore((s) => s.openTerm);
  const openPlayer = useGameStore((s) => s.openPlayer);
  const openLegend = useGameStore((s) => s.openLegend);
  const openTeam = useGameStore((s) => s.openTeam);

  const [query, setQuery] = useState('');
  const [selectedIndex, setSelectedIndex] = useState(0);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (open) {
      setQuery('');
      setSelectedIndex(0);
      requestAnimationFrame(() => inputRef.current?.focus());
    }
  }, [open]);

  // 全局 Escape 关闭速查面板（捕获阶段优先拦截，绝不穿透误关底层抽屉或弹窗）
  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopImmediatePropagation();
        setOpen(false);
      }
    };
    window.addEventListener('keydown', onKeyDown, true);
    return () => window.removeEventListener('keydown', onKeyDown, true);
  }, [open, setOpen]);

  const results = useMemo<SearchResultItem[]>(() => {
    const q = query.trim().toLowerCase();
    const out: SearchResultItem[] = [];

    if (!q) {
      // 默认推荐：高频 CBA 术语 + 当前主队前 3 核心 + 传奇代表
      for (const id of ['salary-matching', 'second-apron', 'stepien-rule', 'bird-rights']) {
        const entry = GLOSSARY_ENTRIES.find((g) => g.id === id);
        if (entry) {
          out.push({
            id: entry.id,
            kind: 'term',
            title: entry.term,
            subtitle: entry.shortDef,
            badge: entry.appliesTo === 'pro-only' ? '专业规则' : '通用术语',
          });
        }
      }
      const userStars = Object.values(league.players)
        .filter((p) => p.teamId === league.userTeamId)
        .sort((a, b) => b.ovr - a.ovr)
        .slice(0, 4);
      for (const p of userStars) {
        out.push({
          id: p.id,
          kind: 'player',
          title: p.name,
          subtitle: `${p.englishName} · ${p.position} · ${p.archetype}`,
          badge: `OVR ${p.ovr}`,
        });
      }
      return out;
    }

    // 1. 术语检索（32 条）
    for (const g of GLOSSARY_ENTRIES) {
      if (
        g.term.toLowerCase().includes(q) ||
        g.id.toLowerCase().includes(q) ||
        g.shortDef.toLowerCase().includes(q) ||
        g.aliases.some((a) => a.toLowerCase().includes(q))
      ) {
        out.push({
          id: g.id,
          kind: 'term',
          title: g.term,
          subtitle: g.shortDef,
          badge: g.appliesTo === 'pro-only' ? '仅专业模式' : '全局规则',
        });
      }
    }

    // 2. 现役球员检索（360 人）
    const matchedPlayers = Object.values(league.players)
      .filter((p) => {
        const tm = league.teams[p.teamId];
        return (
          p.name.toLowerCase().includes(q) ||
          p.englishName.toLowerCase().includes(q) ||
          p.archetype.toLowerCase().includes(q) ||
          tm?.name.toLowerCase().includes(q) ||
          tm?.abbr.toLowerCase() === q
        );
      })
      .sort((a, b) => b.ovr - a.ovr)
      .slice(0, 10);

    for (const p of matchedPlayers) {
      const tm = league.teams[p.teamId];
      out.push({
        id: p.id,
        kind: 'player',
        title: p.name,
        subtitle: `${tm?.city ?? ''}${tm?.name ?? p.teamId} · ${p.position} · ${p.englishName}`,
        badge: `OVR ${p.ovr}`,
        accentColor: tm?.colors.primary,
      });
    }

    // 3. 球队检索（30 队）
    for (const t of Object.values(league.teams)) {
      if (
        t.name.toLowerCase().includes(q) ||
        t.city.toLowerCase().includes(q) ||
        t.englishName.toLowerCase().includes(q) ||
        t.abbr.toLowerCase().includes(q)
      ) {
        out.push({
          id: t.id,
          kind: 'team',
          title: `${t.city}${t.name}`,
          subtitle: `${t.englishName} · ${t.wins}胜-${t.losses}负 · ${t.championships} 冠`,
          badge: t.abbr,
          accentColor: t.colors.primary,
        });
      }
    }

    // 4. 历史名宿检索（106 人）
    const matchedLegends = HISTORICAL_PLAYERS.filter(
      (lg) =>
        lg.name.toLowerCase().includes(q) ||
        lg.englishName.toLowerCase().includes(q) ||
        lg.accoladesSummary.toLowerCase().includes(q)
    ).slice(0, 8);

    for (const lg of matchedLegends) {
      out.push({
        id: lg.id,
        kind: 'legend',
        title: lg.name,
        subtitle: `${lg.englishName} · ${lg.accoladesSummary}`,
        badge: `巅峰 ${lg.peakOvr}`,
      });
    }

    return out.slice(0, 18);
  }, [query, league.players, league.teams, league.userTeamId]);

  useEffect(() => {
    setSelectedIndex(0);
  }, [query]);

  const handleSelect = (item: SearchResultItem) => {
    setOpen(false);
    if (item.kind === 'term') openTerm(item.id);
    else if (item.kind === 'player') openPlayer(item.id);
    else if (item.kind === 'legend') openLegend(item.id);
    else openTeam(item.id);
  };

  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-[75] flex items-start justify-center pt-[12vh] px-4 bg-black/70 backdrop-blur-md"
      role="dialog"
      aria-modal="true"
      aria-label="全局快速检索"
      onClick={() => setOpen(false)}
    >
      <div
        className="w-full max-w-2xl rounded-2xl bg-[#0B0F1A]/96 border border-[var(--border-gold)]/65 shadow-[0_30px_90px_rgba(0,0,0,0.85)] overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        {/* 顶部搜索输入栏 */}
        <div className="flex items-center gap-3 px-4 py-3.5 border-b border-white/10">
          <Search className="w-4 h-4 text-[var(--accent-gold)] shrink-0" />
          <input
            ref={inputRef}
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Escape') {
                e.preventDefault();
                setOpen(false);
              } else if (e.key === 'ArrowDown') {
                e.preventDefault();
                setSelectedIndex((i) => Math.min(Math.max(0, results.length - 1), i + 1));
              } else if (e.key === 'ArrowUp') {
                e.preventDefault();
                setSelectedIndex((i) => Math.max(0, i - 1));
              } else if (e.key === 'Enter' && results[selectedIndex]) {
                e.preventDefault();
                handleSelect(results[selectedIndex]);
              }
            }}
            placeholder="搜索 CBA 术语、360 名现役球员、106 位名宿或 30 支球队（如 鸟权 / 东契奇 / 乔丹 / LAL）..."
            className="flex-1 bg-transparent text-sm text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:outline-none"
          />
          <button
            type="button"
            onClick={() => setOpen(false)}
            aria-label="关闭全局搜索"
            className="p-1 rounded-lg text-[var(--text-muted)] hover:text-[var(--text-primary)] hover:bg-white/10 cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* 结果列表 */}
        <div className="max-h-[55vh] overflow-y-auto p-2 space-y-1">
          {results.length === 0 ? (
            <div className="py-10 text-center text-xs text-[var(--text-muted)]">
              未找到匹配「{query}」的术语、球员或球队。试试搜索「土豪线」「文班亚马」「科比」。
            </div>
          ) : (
            results.map((item, idx) => {
              const meta = KIND_META[item.kind];
              const Icon = meta.icon;
              const active = idx === selectedIndex;
              return (
                <button
                  key={`${item.kind}-${item.id}`}
                  type="button"
                  onMouseEnter={() => setSelectedIndex(idx)}
                  onClick={() => handleSelect(item)}
                  className={`w-full rounded-xl px-3 py-2.5 flex items-center justify-between gap-3 text-left transition-colors cursor-pointer ${
                    active
                      ? 'bg-[var(--accent-gold-soft)] border border-[var(--border-gold)]/70'
                      : 'border border-transparent hover:bg-white/[0.05]'
                  }`}
                >
                  <div className="flex items-center gap-3 min-w-0">
                    <div
                      className="w-8 h-8 rounded-lg bg-black/50 border border-white/10 flex items-center justify-center shrink-0"
                      style={
                        item.accentColor ? { borderColor: `${item.accentColor}88` } : undefined
                      }
                    >
                      <Icon className="w-4 h-4 text-[var(--accent-gold)]" />
                    </div>
                    <div className="min-w-0">
                      <div className="flex items-center gap-2">
                        <span className="text-sm font-semibold text-[var(--text-primary)] truncate">
                          {item.title}
                        </span>
                        <span className="text-[10px] px-1.5 py-0.5 rounded bg-white/8 text-[var(--text-muted)] shrink-0">
                          {meta.label}
                        </span>
                      </div>
                      <div className="text-xs text-[var(--text-secondary)] truncate mt-0.5">
                        {item.subtitle}
                      </div>
                    </div>
                  </div>
                  <span className="font-mono-code text-xs font-semibold text-[var(--accent-gold-hover)] shrink-0">
                    {item.badge}
                  </span>
                </button>
              );
            })
          )}
        </div>

        {/* 底部快捷键提示 */}
        <div className="px-4 py-2 border-t border-white/10 bg-black/40 flex items-center justify-between text-[11px] text-[var(--text-muted)]">
          <span>↑ ↓ 选择 · Enter 打开右侧详档抽屉 · Esc 关闭</span>
          <span className="font-mono-code">Cmd / Ctrl + K</span>
        </div>
      </div>
    </div>
  );
};

import React, { useMemo, useState } from 'react';
import { BookOpen, Scale, Search, Sparkles } from 'lucide-react';
import {
  GLOSSARY_CATEGORY_META,
  GLOSSARY_ENTRIES,
  searchGlossary,
  type GlossaryCategory,
} from '@/domain';
import { useGameStore } from '@/store/useGameStore';

const CATEGORY_ORDER: GlossaryCategory[] = [
  'salary-cap',
  'contract',
  'trade',
  'draft',
  'game-system',
];

export const GlossaryPage: React.FC = () => {
  const [query, setQuery] = useState('');
  const [selectedCategory, setSelectedCategory] = useState<GlossaryCategory | 'all'>('all');
  const [modeFilter, setModeFilter] = useState<'all' | 'pro-only' | 'both'>('all');

  const openTerm = useGameStore((s) => s.openTerm);

  const filtered = useMemo(
    () =>
      searchGlossary(query, {
        category: selectedCategory,
        appliesTo: modeFilter,
      }),
    [query, selectedCategory, modeFilter]
  );

  const grouped = useMemo(() => {
    return CATEGORY_ORDER.map((cat) => ({
      category: cat,
      meta: GLOSSARY_CATEGORY_META[cat],
      items: filtered.filter((item) => item.category === cat),
    })).filter((g) => g.items.length > 0);
  }, [filtered]);

  return (
    <div className="space-y-4">
      {/* 页头与搜索栏 */}
      <section className="gm-panel p-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <div className="flex items-center gap-2">
              <BookOpen className="w-5 h-5 text-[var(--accent-gold)]" />
              <h1 className="font-display text-2xl font-bold text-[var(--text-primary)]">
                NBA 总经理术语词典
              </h1>
              <span className="text-xs px-2 py-0.5 rounded bg-[var(--accent-gold-soft)] border border-[var(--border-gold)] text-[var(--accent-gold-hover)] font-mono-code">
                已收录 {GLOSSARY_ENTRIES.length} 条
              </span>
            </div>
            <p className="text-xs text-[var(--text-secondary)] mt-1 m-0">
              点击任意术语卡片，在右侧统一上下文面板查看本游戏口径、公式与真实 CBA 条款依据。
            </p>
          </div>
        </div>

        {/* 搜索输入框 + 模式筛选 */}
        <div className="flex flex-wrap items-center gap-2.5">
          <div className="relative flex-1 min-w-[240px]">
            <Search className="w-4 h-4 text-[var(--text-muted)] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="搜索中文词条、英文名或简称（如 奢侈税 / MLE / Stepien / NTC）..."
              className="w-full h-9 pl-9 pr-3 rounded-lg bg-[var(--bg-deep)] border border-[var(--border-strong)] text-sm text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:border-[var(--border-gold)] transition-colors"
            />
          </div>

          <div className="inline-flex items-center p-0.5 rounded-lg bg-[var(--bg-deep)] border border-[var(--border-subtle)] text-xs">
            {(
              [
                { id: 'all', label: '全部规则' },
                { id: 'pro-only', label: '仅专业模式' },
                { id: 'both', label: '双模式通用' },
              ] as const
            ).map((opt) => (
              <button
                key={opt.id}
                type="button"
                onClick={() => setModeFilter(opt.id)}
                className={`h-8 px-2.5 rounded-md cursor-pointer transition-colors ${
                  modeFilter === opt.id
                    ? 'bg-[var(--bg-elevated)] text-[var(--accent-gold-hover)] font-medium'
                    : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>
        </div>

        {/* 分类过滤标签 */}
        <div className="flex flex-wrap gap-1.5">
          <button
            type="button"
            onClick={() => setSelectedCategory('all')}
            className={`px-3 py-1 rounded-md text-xs font-medium border cursor-pointer transition-colors ${
              selectedCategory === 'all'
                ? 'bg-[var(--accent-gold-soft)] border-[var(--border-gold)] text-[var(--accent-gold-hover)]'
                : 'bg-[var(--bg-deep)] border-[var(--border-subtle)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
            }`}
          >
            全部分类 ({GLOSSARY_ENTRIES.length})
          </button>
          {CATEGORY_ORDER.map((cat) => {
            const count = GLOSSARY_ENTRIES.filter((e) => e.category === cat).length;
            const active = selectedCategory === cat;
            return (
              <button
                key={cat}
                type="button"
                onClick={() => setSelectedCategory(cat)}
                className={`px-3 py-1 rounded-md text-xs font-medium border cursor-pointer transition-colors ${
                  active
                    ? 'bg-[var(--accent-gold-soft)] border-[var(--border-gold)] text-[var(--accent-gold-hover)]'
                    : 'bg-[var(--bg-deep)] border-[var(--border-subtle)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                }`}
              >
                {GLOSSARY_CATEGORY_META[cat].label} ({count})
              </button>
            );
          })}
        </div>
      </section>

      {/* 分组术语网格 */}
      {grouped.length === 0 ? (
        <div className="gm-panel p-10 text-center text-sm text-[var(--text-secondary)]">
          未找到与「{query}」匹配的术语，请尝试搜索英文缩写（如 TPE、RFA、NTC、MLE）。
        </div>
      ) : (
        grouped.map((group) => (
          <section key={group.category} className="space-y-2.5">
            <div className="flex items-baseline justify-between px-1">
              <h2 className="font-display text-lg font-bold text-[var(--text-primary)]">
                {group.meta.label}
              </h2>
              <span className="text-xs text-[var(--text-muted)]">{group.meta.description}</span>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3">
              {group.items.map((entry) => (
                <button
                  key={entry.id}
                  type="button"
                  onClick={() => openTerm(entry.id)}
                  className="gm-panel p-3.5 text-left hover:border-[var(--border-gold)] hover:bg-[var(--bg-elevated)]/65 transition-all cursor-pointer flex flex-col justify-between gap-2.5"
                >
                  <div>
                    <div className="flex items-center justify-between gap-2 mb-1">
                      <span className="font-semibold text-sm text-[var(--text-primary)]">
                        {entry.term}
                      </span>
                      <span
                        className={`inline-flex items-center gap-1 text-[10px] px-1.5 py-0.5 rounded border shrink-0 ${
                          entry.appliesTo === 'pro-only'
                            ? 'bg-[var(--accent-gold-soft)] border-[var(--border-gold)] text-[var(--accent-gold-hover)]'
                            : 'bg-white/5 border-[var(--border-subtle)] text-[var(--text-secondary)]'
                        }`}
                      >
                        {entry.appliesTo === 'pro-only' ? (
                          <>
                            <Scale className="w-2.5 h-2.5" /> 仅专业模式
                          </>
                        ) : (
                          <>
                            <Sparkles className="w-2.5 h-2.5" /> 双模式通用
                          </>
                        )}
                      </span>
                    </div>
                    <div className="text-[11px] text-[var(--text-muted)] truncate mb-1.5">
                      {entry.aliases.join(' · ')}
                    </div>
                    <p className="text-xs text-[var(--text-secondary)] leading-relaxed m-0">
                      {entry.shortDef}
                    </p>
                  </div>

                  {entry.formula && (
                    <div className="font-mono-code text-[10px] text-[var(--accent-gold-hover)] bg-[var(--bg-deep)]/80 border border-[var(--border-subtle)] rounded px-2 py-1 truncate">
                      {entry.formula}
                    </div>
                  )}
                </button>
              ))}
            </div>
          </section>
        ))
      )}
    </div>
  );
};

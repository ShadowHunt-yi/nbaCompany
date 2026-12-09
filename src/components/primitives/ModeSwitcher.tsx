import React from 'react';
import { Scale, Sparkles } from 'lucide-react';
import type { GameMode } from '@/domain';

interface ModeSwitcherProps {
  mode: GameMode;
  onChange: (mode: GameMode) => void;
}

export const ModeSwitcher: React.FC<ModeSwitcherProps> = ({ mode, onChange }) => {
  return (
    <div
      role="tablist"
      aria-label="交易规则模式切换"
      className="inline-flex items-center p-0.5 rounded-lg bg-[var(--bg-deep)] border border-[var(--border-strong)]"
    >
      <button
        type="button"
        role="tab"
        aria-selected={mode === 'simple'}
        onClick={() => onChange('simple')}
        className={`inline-flex items-center gap-1.5 h-7 px-2.5 rounded-md text-xs font-medium transition-all duration-150 cursor-pointer ${
          mode === 'simple'
            ? 'bg-[var(--bg-elevated)] text-[var(--text-primary)] border border-[var(--border-strong)] shadow-sm'
            : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)] border border-transparent'
        }`}
      >
        <Sparkles className="w-3.5 h-3.5 text-[#5896F7]" />
        <span>简易模式</span>
      </button>
      <button
        type="button"
        role="tab"
        aria-selected={mode === 'pro'}
        onClick={() => onChange('pro')}
        className={`inline-flex items-center gap-1.5 h-7 px-2.5 rounded-md text-xs font-medium transition-all duration-150 cursor-pointer ${
          mode === 'pro'
            ? 'bg-[var(--accent-gold-soft)] text-[var(--accent-gold-hover)] border border-[var(--border-gold)] shadow-sm'
            : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)] border border-transparent'
        }`}
      >
        <Scale className="w-3.5 h-3.5 text-[var(--accent-gold)]" />
        <span>专业模式</span>
      </button>
    </div>
  );
};

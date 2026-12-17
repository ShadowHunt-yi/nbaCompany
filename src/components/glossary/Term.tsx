import React, { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { getGlossaryEntry } from '@/domain';
import { useGameStore } from '@/store/useGameStore';
import { cn } from '@/utils/cn';

interface TermProps {
  /** 必须对应 src/domain/glossary.ts 中的 GlossaryEntry.id */
  id: string;
  children?: React.ReactNode;
  className?: string;
}

const HOVER_DELAY_MS = 300;

/**
 * 全局专业术语触发组件 <Term id="luxury-tax">奢侈税线</Term>
 * - 1px 克制虚线下划线，继承父级文字颜色
 * - Hover 300ms 延迟弹出轻量浮层显示 shortDef
 * - Click / Enter 打开统一右侧上下文栏显示完整释义与公式
 * - 完整键盘可达：Tab focus-visible 高亮、Enter 打开、Esc 关闭浮层
 */
export const Term: React.FC<TermProps> = ({ id, children, className = '' }) => {
  const entry = getGlossaryEntry(id);
  const openTerm = useGameStore((s) => s.openTerm);

  const triggerRef = useRef<HTMLSpanElement>(null);
  const timerRef = useRef<number | null>(null);
  const [hovered, setHovered] = useState(false);
  const [coords, setCoords] = useState<{ top: number; left: number; placeAbove: boolean } | null>(
    null
  );

  const clearTimer = () => {
    if (timerRef.current !== null) {
      window.clearTimeout(timerRef.current);
      timerRef.current = null;
    }
  };

  useEffect(() => clearTimer, []);

  // 页面或内部滚动面板发生滚动时自动收起浮层，杜绝提示框悬空漂移
  useEffect(() => {
    if (!hovered) return;
    const dismiss = () => {
      clearTimer();
      setHovered(false);
    };
    window.addEventListener('scroll', dismiss, true);
    window.addEventListener('resize', dismiss);
    return () => {
      window.removeEventListener('scroll', dismiss, true);
      window.removeEventListener('resize', dismiss);
    };
  }, [hovered]);

  if (!entry) {
    return <span className={className}>{children ?? id}</span>;
  }

  const computeCoords = () => {
    const el = triggerRef.current;
    if (!el) return null;
    const rect = el.getBoundingClientRect();
    const tooltipWidth = 288;
    const estHeight = 132;
    const placeAbove = rect.bottom + estHeight > window.innerHeight && rect.top > estHeight;
    const idealLeft = rect.left + rect.width / 2 - tooltipWidth / 2;
    const clampedLeft = Math.max(12, Math.min(window.innerWidth - tooltipWidth - 12, idealLeft));
    const rawTop = placeAbove ? Math.max(estHeight + 8, rect.top - 8) : Math.min(window.innerHeight - 24, rect.bottom + 8);
    return {
      top: rawTop,
      left: clampedLeft,
      placeAbove,
    };
  };

  const handleMouseEnter = () => {
    clearTimer();
    timerRef.current = window.setTimeout(() => {
      const next = computeCoords();
      if (next) {
        setCoords(next);
        setHovered(true);
      }
    }, HOVER_DELAY_MS);
  };

  const handleMouseLeave = () => {
    clearTimer();
    setHovered(false);
  };

  const handleOpen = (e: React.MouseEvent | React.KeyboardEvent) => {
    e.stopPropagation();
    clearTimer();
    setHovered(false);
    openTerm(entry.id);
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLSpanElement>) => {
    if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault();
      handleOpen(e);
    } else if (e.key === 'Escape' && hovered) {
      e.preventDefault();
      e.stopPropagation();
      e.nativeEvent.stopImmediatePropagation();
      clearTimer();
      setHovered(false);
    }
  };

  return (
    <>
      <span
        ref={triggerRef}
        role="button"
        tabIndex={0}
        aria-label={`查看术语释义：${entry.term}`}
        onMouseEnter={handleMouseEnter}
        onMouseLeave={handleMouseLeave}
        onFocus={handleMouseEnter}
        onBlur={handleMouseLeave}
        onClick={handleOpen}
        onKeyDown={handleKeyDown}
        className={cn('term-trigger', className)}
      >
        {children ?? entry.term}
      </span>

      {hovered &&
        coords &&
        typeof document !== 'undefined' &&
        createPortal(
          <div
            role="tooltip"
            style={{
              position: 'fixed',
              top: coords.top,
              left: coords.left,
              transform: coords.placeAbove ? 'translateY(-100%)' : 'none',
              width: 288,
            }}
            className="z-[var(--z-tooltip)] pointer-events-none rounded-lg bg-[var(--bg-elevated)] border border-[var(--border-gold)] shadow-[var(--shadow-popover)] p-3 text-left"
          >
            <div className="flex items-center justify-between gap-2 mb-1.5">
              <span className="text-xs font-semibold text-[var(--accent-gold-hover)]">
                {entry.term}
              </span>
              <span
                className={cn(
                  'text-[10px] px-1.5 py-0.5 rounded font-medium',
                  entry.appliesTo === 'pro-only'
                    ? 'bg-[var(--accent-gold-soft)] text-[var(--accent-gold-hover)] border border-[var(--border-gold)]'
                    : 'bg-white/6 text-[var(--text-secondary)] border border-[var(--border-subtle)]'
                )}
              >
                {entry.appliesTo === 'pro-only' ? '仅专业模式' : '双模式通用'}
              </span>
            </div>
            <p className="text-xs leading-relaxed text-[var(--text-primary)] m-0">
              {entry.shortDef}
            </p>
            <div className="mt-2 pt-1.5 border-t border-[var(--border-subtle)] text-[10px] text-[var(--text-muted)]">
              点击查看完整口径与计算公式 →
            </div>
          </div>,
          document.body
        )}
    </>
  );
};

import { useCallback, useEffect, useId, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Check, ChevronDown } from 'lucide-react';
import { cn } from '@/utils/cn';

export interface SelectOption<T extends string = string> {
  value: T;
  label: string;
  sublabel?: string;
  accentColor?: string;
  disabled?: boolean;
}

interface CustomSelectProps<T extends string = string> {
  value: T;
  options: SelectOption<T>[];
  onChange: (value: T) => void;
  placeholder?: string;
  className?: string;
  size?: 'sm' | 'md';
  ariaLabel?: string;
}

interface MenuCoords {
  left: number;
  width: number;
  top?: number;
  bottom?: number;
  maxHeight: number;
}

/**
 * 全局自定义下拉选择器（Portal 顶层渲染，彻底免疫 .gm-panel backdrop-blur 层叠上下文与 overflow-hidden 裁剪！）
 * - 通过 createPortal 挂载到 document.body，位于全局 --z-popover (80) 层
 * - 实时计算视口空间，底部空间不足时自动向上翻转展开并做水平防溢出钳位
 * - 完整 WAI-ARIA Listbox 语义与全键盘导航（ArrowUp/Down/Home/End/Enter/Space/Escape）
 */
export function CustomSelect<T extends string = string>({
  value,
  options,
  onChange,
  placeholder = '请选择',
  className = '',
  size = 'md',
  ariaLabel,
}: CustomSelectProps<T>) {
  const listboxId = useId();
  const [open, setOpen] = useState(false);
  const [coords, setCoords] = useState<MenuCoords | null>(null);
  const [activeIndex, setActiveIndex] = useState<number>(-1);
  const rootRef = useRef<HTMLDivElement>(null);
  const buttonRef = useRef<HTMLButtonElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  const optionRefs = useRef<(HTMLButtonElement | null)[]>([]);

  const selectedIndex = options.findIndex((o) => o.value === value);
  const selected = selectedIndex >= 0 ? options[selectedIndex] : undefined;

  const findFirstEnabled = useCallback(() => {
    return options.findIndex((o) => !o.disabled);
  }, [options]);

  const findLastEnabled = useCallback(() => {
    for (let i = options.length - 1; i >= 0; i--) {
      if (!options[i].disabled) return i;
    }
    return -1;
  }, [options]);

  const findNextEnabled = useCallback(
    (startIdx: number, delta: 1 | -1) => {
      if (options.length === 0) return -1;
      let idx = startIdx + delta;
      while (idx >= 0 && idx < options.length) {
        if (!options[idx].disabled) return idx;
        idx += delta;
      }
      return startIdx >= 0 && startIdx < options.length && !options[startIdx].disabled
        ? startIdx
        : -1;
    },
    [options]
  );

  const openMenu = useCallback(
    (initialIdx?: number) => {
      const targetIdx =
        initialIdx !== undefined && initialIdx >= 0 && !options[initialIdx]?.disabled
          ? initialIdx
          : selectedIndex >= 0 && !options[selectedIndex]?.disabled
            ? selectedIndex
            : findFirstEnabled();
      setActiveIndex(targetIdx);
      setOpen(true);
    },
    [options, selectedIndex, findFirstEnabled]
  );

  const closeMenu = useCallback((restoreFocus = false) => {
    setOpen(false);
    setActiveIndex(-1);
    if (restoreFocus) {
      requestAnimationFrame(() => buttonRef.current?.focus());
    }
  }, []);

  const commitIndex = useCallback(
    (idx: number) => {
      const opt = options[idx];
      if (!opt || opt.disabled) return;
      onChange(opt.value);
      closeMenu(true);
    },
    [options, onChange, closeMenu]
  );

  const updateCoords = useCallback(() => {
    const trigger = buttonRef.current;
    if (!trigger) return;
    const rect = trigger.getBoundingClientRect();
    // 若触发器随容器滚动离开可视视口，自动收起下拉框防止悬浮脱节
    if (rect.bottom < 0 || rect.top > window.innerHeight || rect.width === 0) {
      setOpen(false);
      return;
    }
    const gap = 6;
    const margin = 8;
    const idealMaxH = 264;
    const estimatedH = Math.min(idealMaxH, options.length * 36 + 12);

    const spaceBelow = window.innerHeight - rect.bottom - gap - margin;
    const spaceAbove = rect.top - gap - margin;
    const openUpward = spaceBelow < Math.min(estimatedH, 160) && spaceAbove > spaceBelow;

    const width = Math.min(window.innerWidth - margin * 2, Math.max(rect.width, 180));
    const left = Math.max(margin, Math.min(window.innerWidth - width - margin, rect.left));

    if (openUpward) {
      setCoords({
        left,
        width,
        bottom: window.innerHeight - rect.top + gap,
        maxHeight: Math.max(120, Math.min(idealMaxH, spaceAbove)),
      });
    } else {
      setCoords({
        left,
        width,
        top: rect.bottom + gap,
        maxHeight: Math.max(120, Math.min(idealMaxH, spaceBelow)),
      });
    }
  }, [options.length]);

  useLayoutEffect(() => {
    if (!open) return;
    updateCoords();
  }, [open, updateCoords]);

  // 键盘高亮项变化时自动滚入下拉视口
  useEffect(() => {
    if (!open || activeIndex < 0) return;
    optionRefs.current[activeIndex]?.scrollIntoView({ block: 'nearest' });
  }, [open, activeIndex]);

  useEffect(() => {
    if (!open) return;
    const handleOutside = (e: MouseEvent) => {
      const target = e.target as Node;
      if (
        rootRef.current &&
        !rootRef.current.contains(target) &&
        (!menuRef.current || !menuRef.current.contains(target))
      ) {
        closeMenu(false);
      }
    };
    const handleEsc = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        e.stopImmediatePropagation();
        closeMenu(true);
      }
    };
    const handleScrollOrResize = (e: Event) => {
      // 下拉菜单内部滚动时不重定位/不关闭
      if (menuRef.current && e.target instanceof Node && menuRef.current.contains(e.target)) {
        return;
      }
      updateCoords();
    };

    document.addEventListener('mousedown', handleOutside);
    window.addEventListener('keydown', handleEsc, true);
    window.addEventListener('resize', handleScrollOrResize);
    window.addEventListener('scroll', handleScrollOrResize, true);
    return () => {
      document.removeEventListener('mousedown', handleOutside);
      window.removeEventListener('keydown', handleEsc, true);
      window.removeEventListener('resize', handleScrollOrResize);
      window.removeEventListener('scroll', handleScrollOrResize, true);
    };
  }, [open, updateCoords, closeMenu]);

  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (!open) {
      if (e.key === 'ArrowDown' || e.key === 'Enter' || e.key === ' ') {
        e.preventDefault();
        openMenu();
      } else if (e.key === 'ArrowUp') {
        e.preventDefault();
        openMenu(selectedIndex >= 0 ? selectedIndex : findLastEnabled());
      } else if (e.key === 'Home') {
        e.preventDefault();
        openMenu(findFirstEnabled());
      } else if (e.key === 'End') {
        e.preventDefault();
        openMenu(findLastEnabled());
      }
      return;
    }

    switch (e.key) {
      case 'ArrowDown':
        e.preventDefault();
        setActiveIndex((cur) => (cur < 0 ? findFirstEnabled() : findNextEnabled(cur, 1)));
        break;
      case 'ArrowUp':
        e.preventDefault();
        setActiveIndex((cur) => (cur < 0 ? findLastEnabled() : findNextEnabled(cur, -1)));
        break;
      case 'Home':
        e.preventDefault();
        setActiveIndex(findFirstEnabled());
        break;
      case 'End':
        e.preventDefault();
        setActiveIndex(findLastEnabled());
        break;
      case 'Enter':
      case ' ':
        e.preventDefault();
        if (activeIndex >= 0) {
          commitIndex(activeIndex);
        } else {
          closeMenu(true);
        }
        break;
      case 'Escape':
        e.preventDefault();
        e.stopPropagation();
        closeMenu(true);
        break;
      case 'Tab':
        closeMenu(false);
        break;
      default:
        break;
    }
  };

  const activeDescendantId =
    open && activeIndex >= 0 && options[activeIndex]
      ? `${listboxId}-opt-${activeIndex}`
      : undefined;

  const heightCls = size === 'sm' ? 'h-8 px-2.5 text-xs' : 'h-9 px-3 text-sm';

  return (
    <div ref={rootRef} className={cn('relative', className)}>
      <button
        ref={buttonRef}
        type="button"
        aria-label={ariaLabel}
        aria-expanded={open}
        aria-haspopup="listbox"
        aria-controls={open ? listboxId : undefined}
        aria-activedescendant={activeDescendantId}
        onClick={() => (open ? closeMenu(false) : openMenu())}
        onKeyDown={handleKeyDown}
        className={cn(
          'w-full inline-flex items-center justify-between gap-2 rounded-lg bg-[var(--bg-elevated)] border transition-colors duration-150 cursor-pointer focus:outline-none focus-visible:border-[var(--accent-gold)] focus-visible:ring-1 focus-visible:ring-[var(--accent-gold)]/50',
          heightCls,
          open
            ? 'border-[var(--border-gold)] text-[var(--text-primary)]'
            : 'border-[var(--border-strong)] text-[var(--text-primary)] hover:border-[var(--border-gold)]'
        )}
      >
        <span className="flex items-center gap-2 min-w-0 truncate">
          {selected?.accentColor && (
            <span
              className="w-2 h-2 rounded-full shrink-0"
              style={{ backgroundColor: selected.accentColor }}
            />
          )}
          <span className="truncate font-medium">{selected?.label ?? placeholder}</span>
        </span>
        <ChevronDown
          className={cn(
            'w-3.5 h-3.5 shrink-0 text-[var(--text-secondary)] transition-transform duration-150',
            open && 'rotate-180 text-[var(--accent-gold)]'
          )}
        />
      </button>

      {open &&
        coords &&
        typeof document !== 'undefined' &&
        createPortal(
          <div
            ref={menuRef}
            id={listboxId}
            role="listbox"
            aria-label={ariaLabel}
            aria-activedescendant={activeDescendantId}
            onKeyDown={handleKeyDown}
            style={{
              position: 'fixed',
              left: coords.left,
              width: coords.width,
              top: coords.top,
              bottom: coords.bottom,
              maxHeight: coords.maxHeight,
            }}
            className="z-[var(--z-popover)] overflow-y-auto rounded-lg bg-[#141925]/98 backdrop-blur-xl border border-[var(--border-strong)] shadow-[0_18px_42px_rgba(0,0,0,0.82)] py-1"
          >
            {options.map((opt, idx) => {
              const isSelected = opt.value === value;
              const isActive = idx === activeIndex;
              return (
                <button
                  key={opt.value}
                  ref={(el) => {
                    optionRefs.current[idx] = el;
                  }}
                  id={`${listboxId}-opt-${idx}`}
                  type="button"
                  role="option"
                  tabIndex={-1}
                  aria-selected={isSelected}
                  aria-disabled={opt.disabled || undefined}
                  disabled={opt.disabled}
                  onMouseEnter={() => {
                    if (!opt.disabled) setActiveIndex(idx);
                  }}
                  onClick={() => commitIndex(idx)}
                  className={cn(
                    'w-full px-3 py-2 text-left text-xs flex items-center justify-between gap-2 transition-colors cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed',
                    isSelected
                      ? isActive
                        ? 'bg-[var(--accent-gold-soft)] text-[var(--accent-gold-hover)] font-medium ring-1 ring-inset ring-[var(--border-gold)]/70'
                        : 'bg-[var(--accent-gold-soft)] text-[var(--accent-gold-hover)] font-medium'
                      : isActive
                        ? 'bg-[var(--surface-hover)] text-[var(--text-primary)] ring-1 ring-inset ring-[var(--border-gold)]/45'
                        : 'text-[var(--text-primary)] hover:bg-[var(--surface-hover)]'
                  )}
                >
                  <span className="flex items-center gap-2 min-w-0">
                    {opt.accentColor && (
                      <span
                        className="w-2 h-2 rounded-full shrink-0"
                        style={{ backgroundColor: opt.accentColor }}
                      />
                    )}
                    <span className="truncate">{opt.label}</span>
                    {opt.sublabel && (
                      <span className="text-[11px] text-[var(--text-muted)] shrink-0">
                        {opt.sublabel}
                      </span>
                    )}
                  </span>
                  {isSelected && <Check className="w-3.5 h-3.5 shrink-0 text-[var(--accent-gold)]" />}
                </button>
              );
            })}
          </div>,
          document.body
        )}
    </div>
  );
}

import React, { useEffect, useRef, useState } from 'react';

interface CustomSliderProps {
  value: number;
  min: number;
  max: number;
  step?: number;
  onChange?: (value: number) => void;
  /** 仅在松手 / blur / Enter 时提交最终值，避免拖拽期间每帧触发全局 store 克隆 */
  onChangeCommit?: (value: number) => void;
  ariaLabel?: string;
  ariaValueText?: string | ((value: number) => string);
  className?: string;
  disabled?: boolean;
}

/**
 * 完全自研轨道与拖拽交互的轻质感滑杆（不使用浏览器默认 range 外观）
 * - 支持可选 onChangeCommit 本地草稿态（拖拽零 store 抖动，松手/失焦/Enter 提交）
 * - 完整键盘无障碍：方向键、PageUp/PageDown、Home/End、Enter 提交与 aria-valuetext
 */
export const CustomSlider: React.FC<CustomSliderProps> = ({
  value,
  min,
  max,
  step = 1,
  onChange,
  onChangeCommit,
  ariaLabel,
  ariaValueText,
  className = '',
  disabled = false,
}) => {
  const trackRef = useRef<HTMLDivElement>(null);
  const draggingRef = useRef(false);
  const draftRef = useRef<number | null>(null);
  const [draftValue, setDraftValue] = useState<number | null>(null);

  useEffect(() => {
    if (disabled && draftRef.current !== null) {
      draftRef.current = null;
      setDraftValue(null);
      draggingRef.current = false;
    }
  }, [disabled]);

  const displayValue = draftValue !== null ? draftValue : value;
  const span = Math.max(1, max - min);
  const pct = Math.max(0, Math.min(100, ((displayValue - min) / span) * 100));

  const clampAndSnap = (raw: number): number => {
    const safeMax = Math.max(min, max);
    const snapped = min + Math.round((raw - min) / step) * step;
    return Math.max(min, Math.min(safeMax, snapped));
  };

  const applyDraftOrChange = (nextVal: number) => {
    if (onChangeCommit) {
      draftRef.current = nextVal;
      setDraftValue(nextVal);
      onChange?.(nextVal);
    } else {
      onChange?.(nextVal);
    }
  };

  const commitDraftIfPending = () => {
    if (!onChangeCommit || draftRef.current === null) return;
    const finalVal = draftRef.current;
    draftRef.current = null;
    setDraftValue(null);
    if (finalVal !== value) {
      onChangeCommit(finalVal);
    }
  };

  const updateFromClientX = (clientX: number) => {
    if (disabled || !trackRef.current) return;
    const rect = trackRef.current.getBoundingClientRect();
    if (rect.width <= 0) return;
    const ratio = Math.max(0, Math.min(1, (clientX - rect.left) / rect.width));
    const raw = min + ratio * (max - min);
    applyDraftOrChange(clampAndSnap(raw));
  };

  const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (disabled) return;
    draggingRef.current = true;
    try {
      e.currentTarget.setPointerCapture(e.pointerId);
    } catch {
      // ignore synthetic event capture failures
    }
    updateFromClientX(e.clientX);
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!draggingRef.current || disabled) return;
    updateFromClientX(e.clientX);
  };

  const handlePointerUp = () => {
    if (!draggingRef.current) return;
    draggingRef.current = false;
    commitDraftIfPending();
  };

  const handleBlur = () => {
    if (!draggingRef.current) {
      commitDraftIfPending();
    }
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
    if (disabled) return;
    const pageStep = Math.max(step, Math.round((max - min) / 10 / step) * step);
    if (e.key === 'ArrowRight' || e.key === 'ArrowUp') {
      e.preventDefault();
      applyDraftOrChange(clampAndSnap(displayValue + step));
    } else if (e.key === 'ArrowLeft' || e.key === 'ArrowDown') {
      e.preventDefault();
      applyDraftOrChange(clampAndSnap(displayValue - step));
    } else if (e.key === 'PageUp') {
      e.preventDefault();
      applyDraftOrChange(clampAndSnap(displayValue + pageStep));
    } else if (e.key === 'PageDown') {
      e.preventDefault();
      applyDraftOrChange(clampAndSnap(displayValue - pageStep));
    } else if (e.key === 'Home') {
      e.preventDefault();
      applyDraftOrChange(min);
    } else if (e.key === 'End') {
      e.preventDefault();
      applyDraftOrChange(max);
    } else if (e.key === 'Enter') {
      if (onChangeCommit && draftRef.current !== null) {
        e.preventDefault();
        commitDraftIfPending();
      }
    }
  };

  const resolvedValueText =
    typeof ariaValueText === 'function'
      ? ariaValueText(displayValue)
      : ariaValueText ?? String(displayValue);

  return (
    <div
      ref={trackRef}
      role="slider"
      tabIndex={disabled ? -1 : 0}
      aria-label={ariaLabel}
      aria-valuemin={min}
      aria-valuemax={max}
      aria-valuenow={displayValue}
      aria-valuetext={resolvedValueText}
      aria-disabled={disabled || undefined}
      onPointerDown={handlePointerDown}
      onPointerMove={handlePointerMove}
      onPointerUp={handlePointerUp}
      onPointerCancel={handlePointerUp}
      onBlur={handleBlur}
      onKeyDown={handleKeyDown}
      className={`relative h-5 flex items-center select-none touch-none ${
        disabled ? 'opacity-40 cursor-not-allowed' : 'cursor-pointer group'
      } ${className}`}
    >
      <div className="w-full h-1.5 rounded-full bg-[var(--bg-deep)] border border-[var(--border-subtle)] overflow-hidden">
        <div
          className="h-full rounded-full transition-[width] duration-75"
          style={{
            width: `${pct}%`,
            backgroundColor: 'var(--accent-team)',
          }}
        />
      </div>
      <div
        className="absolute top-1/2 -translate-y-1/2 -translate-x-1/2 w-3.5 h-3.5 rounded-full bg-[var(--accent-gold)] border-2 border-[#0B0D11] shadow-[0_0_0_2px_rgba(201,162,39,0.28)] group-hover:scale-110 transition-transform"
        style={{ left: `${pct}%` }}
      />
    </div>
  );
};

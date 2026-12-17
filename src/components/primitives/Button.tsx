import React from 'react';
import { cn } from '@/utils/cn';

type ButtonVariant = 'gold' | 'secondary' | 'ghost' | 'danger';
type ButtonSize = 'sm' | 'md' | 'lg';

interface ButtonProps extends React.ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: ButtonVariant;
  size?: ButtonSize;
}

const VARIANT_STYLES: Record<ButtonVariant, string> = {
  gold:
    'bg-[var(--accent-gold)] text-[#0B0D11] font-semibold border border-[#E5C158]/40 shadow-[inset_0_1px_0_rgba(255,255,255,0.28)] hover:bg-[var(--accent-gold-hover)] active:translate-y-[1px] active:brightness-95',
  secondary:
    'bg-[var(--bg-elevated)] text-[var(--text-primary)] font-medium border border-[var(--border-strong)] hover:border-[var(--border-gold)] hover:bg-[#222938] active:translate-y-[1px]',
  ghost:
    'bg-transparent text-[var(--text-secondary)] font-medium border border-transparent hover:text-[var(--text-primary)] hover:bg-[var(--surface-hover)] active:bg-[var(--surface-pressed)]',
  danger:
    'bg-[#EB5E5E]/15 text-[#F69494] font-medium border border-[#EB5E5E]/40 hover:bg-[#EB5E5E]/25 active:translate-y-[1px]',
};

const SIZE_STYLES: Record<ButtonSize, string> = {
  sm: 'h-7 px-2.5 text-xs rounded-md gap-1.5',
  md: 'h-9 px-3.5 text-sm rounded-lg gap-2',
  lg: 'h-10 px-5 text-sm rounded-lg gap-2',
};

export const Button: React.FC<ButtonProps> = ({
  variant = 'secondary',
  size = 'md',
  className = '',
  disabled,
  children,
  ...rest
}) => {
  return (
    <button
      type="button"
      disabled={disabled}
      className={cn(
        'inline-flex items-center justify-center select-none transition-all duration-150 cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed disabled:pointer-events-none',
        VARIANT_STYLES[variant],
        SIZE_STYLES[size],
        className
      )}
      {...rest}
    >
      {children}
    </button>
  );
};

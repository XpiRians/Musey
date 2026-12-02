'use client';

import { forwardRef, useEffect, useRef, useState } from 'react';

export type TgButtonVariant = 'primary' | 'secondary' | 'ghost' | 'danger';
export type TgButtonSize = 'sm' | 'md' | 'lg' | 'icon';

interface RippleWave {
  id: number;
  x: number;
  y: number;
  size: number;
}

export interface TgButtonProps
  extends React.ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: TgButtonVariant;
  size?: TgButtonSize;
  enableRipple?: boolean;
}

const VARIANT_CLASSES: Record<TgButtonVariant, string> = {
  primary:
    'bg-[var(--tg-accent)] text-white hover:bg-[var(--tg-accent-hover)] shadow-xs',
  secondary:
    'bg-[var(--tg-bg-elevated)] text-[var(--tg-text-primary)] border border-[var(--tg-border)] hover:bg-[var(--tg-bg-hover)]',
  ghost:
    'bg-transparent text-[var(--tg-text-secondary)] hover:bg-[var(--tg-bg-hover)] hover:text-[var(--tg-text-primary)]',
  danger:
    'bg-[var(--tg-danger-soft)] text-[var(--tg-danger)] hover:opacity-90',
};

const SIZE_CLASSES: Record<TgButtonSize, string> = {
  sm: 'h-8 px-3 text-xs rounded-[var(--tg-radius-sm)]',
  md: 'h-10 px-4 text-sm rounded-[var(--tg-radius-md)]',
  lg: 'h-11 px-5 text-sm rounded-[var(--tg-radius-md)]',
  icon: 'h-10 w-10 rounded-full',
};

export const TgButton = forwardRef<HTMLButtonElement, TgButtonProps>(
  function TgButton(
    {
      variant = 'secondary',
      size = 'md',
      enableRipple = true,
      className = '',
      children,
      disabled,
      onPointerDown,
      type = 'button',
      ...rest
    },
    ref,
  ) {
    const [ripples, setRipples] = useState<RippleWave[]>([]);
    const nextIdRef = useRef(0);
    const timersRef = useRef<number[]>([]);

    useEffect(() => {
      const timers = timersRef.current;
      return () => {
        for (const id of timers) {
          window.clearTimeout(id);
        }
      };
    }, []);

    const handlePointerDown = (e: React.PointerEvent<HTMLButtonElement>) => {
      onPointerDown?.(e);
      if (!enableRipple || disabled) return;
      if (
        typeof window !== 'undefined' &&
        window.matchMedia('(prefers-reduced-motion: reduce)').matches
      ) {
        return;
      }

      const rect = e.currentTarget.getBoundingClientRect();
      const sizePx = Math.max(rect.width, rect.height);
      const x = e.clientX - rect.left - sizePx / 2;
      const y = e.clientY - rect.top - sizePx / 2;
      const id = ++nextIdRef.current;

      setRipples((prev) => [...prev.slice(-2), { id, x, y, size: sizePx }]);
      const tId = window.setTimeout(() => {
        setRipples((prev) => prev.filter((item) => item.id !== id));
      }, 450);
      timersRef.current.push(tId);
    };

    return (
      <button
        ref={ref}
        type={type}
        disabled={disabled}
        onPointerDown={handlePointerDown}
        className={`relative inline-flex shrink-0 items-center justify-center gap-2 overflow-hidden font-semibold transition-transform duration-150 active:scale-[0.97] disabled:pointer-events-none disabled:opacity-50 ${VARIANT_CLASSES[variant]} ${SIZE_CLASSES[size]} ${className}`}
        {...rest}
      >
        {ripples.map((wave) => (
          <span
            key={wave.id}
            aria-hidden="true"
            style={{
              left: wave.x,
              top: wave.y,
              width: wave.size,
              height: wave.size,
            }}
            className="tg-ripple-wave"
          />
        ))}
        <span className="relative z-10 inline-flex items-center justify-center gap-2">
          {children}
        </span>
      </button>
    );
  },
);

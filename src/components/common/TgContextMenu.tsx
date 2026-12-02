'use client';

import { useEffect, useRef } from 'react';
import type { LucideIcon } from 'lucide-react';

export interface TgContextMenuItem {
  id: string;
  label: string;
  icon?: LucideIcon;
  danger?: boolean;
  disabled?: boolean;
  onSelect: () => void;
}

interface TgContextMenuProps {
  open: boolean;
  anchor: { x: number; y: number } | null;
  items: TgContextMenuItem[];
  onClose: () => void;
  ariaLabel?: string;
}

export function TgContextMenu({
  open,
  anchor,
  items,
  onClose,
  ariaLabel = 'Context menu',
}: TgContextMenuProps) {
  const menuRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const onPointerDown = (e: PointerEvent) => {
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) {
        onClose();
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        onClose();
      }
    };
    window.addEventListener('pointerdown', onPointerDown, true);
    window.addEventListener('keydown', onKeyDown);
    return () => {
      window.removeEventListener('pointerdown', onPointerDown, true);
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [onClose, open]);

  if (!open || !anchor || items.length === 0) return null;

  const vw = typeof window !== 'undefined' ? window.innerWidth : 1024;
  const vh = typeof window !== 'undefined' ? window.innerHeight : 768;
  const menuWidth = 216;
  const estimatedHeight = items.length * 40 + 12;
  const left = Math.min(Math.max(8, anchor.x), vw - menuWidth - 8);
  const top = Math.min(Math.max(8, anchor.y), vh - estimatedHeight - 8);

  return (
    <div
      ref={menuRef}
      role="menu"
      aria-label={ariaLabel}
      style={{ left, top, width: menuWidth }}
      className="tg-modal-surface musey-spring-in fixed z-50 overflow-hidden rounded-[var(--tg-radius-md)] border border-[var(--tg-border)] py-1.5"
    >
      {items.map((item) => {
        const Icon = item.icon;
        return (
          <button
            key={item.id}
            type="button"
            role="menuitem"
            disabled={item.disabled}
            onClick={() => {
              item.onSelect();
              onClose();
            }}
            className={`flex h-10 w-full items-center gap-2.5 px-3.5 text-left text-[13px] font-medium transition-colors disabled:opacity-45 ${
              item.danger
                ? 'text-[var(--tg-danger)] hover:bg-[var(--tg-danger-soft)]'
                : 'text-[var(--tg-text-primary)] hover:bg-[var(--tg-bg-hover)]'
            }`}
          >
            {Icon ? <Icon className="h-4 w-4 shrink-0 opacity-85" aria-hidden="true" /> : null}
            <span className="truncate">{item.label}</span>
          </button>
        );
      })}
    </div>
  );
}

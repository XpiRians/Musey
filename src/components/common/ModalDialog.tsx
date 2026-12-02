'use client';

import { useCallback, useEffect, useId, useRef, useState } from 'react';
import { X } from 'lucide-react';
import { useSwipeBack } from '@/client/use-swipe-back';

interface ModalDialogProps {
  open: boolean;
  onClose: () => void;
  title: string;
  subtitle?: string;
  closeLabel?: string;
  children: React.ReactNode;
}

export function ModalDialog({
  open,
  onClose,
  title,
  subtitle,
  closeLabel = 'Close dialog',
  children,
}: ModalDialogProps) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  const onCloseRef = useRef(onClose);
  const dragStartYRef = useRef<number | null>(null);
  const [sheetDragY, setSheetDragY] = useState(0);

  const handleCloseDialog = useCallback(() => {
    dialogRef.current?.close();
  }, []);

  const { dragX, isDragging, handlers: swipeBackHandlers } = useSwipeBack({
    enabled: open,
    onBack: handleCloseDialog,
  });

  useEffect(() => {
    onCloseRef.current = onClose;
  }, [onClose]);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;

    if (open && !dialog.open) {
      dialog.showModal();
    } else if (!open && dialog.open) {
      dialog.close();
    }
  }, [open]);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;

    const handleClose = () => {
      dialog.returnValue = '';
      onCloseRef.current();
    };

    dialog.addEventListener('close', handleClose);

    if ('closedBy' in HTMLDialogElement.prototype) {
      return () => {
        dialog.removeEventListener('close', handleClose);
      };
    }

    // Fallback for browsers without native closedby="any" support:
    // require both pointerdown and pointerup outside the dialog box.
    const isOutside = (event: PointerEvent) => {
      const rect = dialog.getBoundingClientRect();
      return (
        event.clientX < rect.left ||
        event.clientX > rect.right ||
        event.clientY < rect.top ||
        event.clientY > rect.bottom
      );
    };

    let pressedOutside = false;

    const handlePointerDown = (event: PointerEvent) => {
      pressedOutside = isOutside(event);
    };

    const handlePointerUp = (event: PointerEvent) => {
      if (pressedOutside && isOutside(event) && dialog.open) {
        dialog.close();
      }
      pressedOutside = false;
    };

    dialog.addEventListener('pointerdown', handlePointerDown);
    dialog.addEventListener('pointerup', handlePointerUp);

    return () => {
      dialog.removeEventListener('close', handleClose);
      dialog.removeEventListener('pointerdown', handlePointerDown);
      dialog.removeEventListener('pointerup', handlePointerUp);
    };
  }, []);

  return (
    <dialog
      ref={dialogRef}
      aria-labelledby={titleId}
      {...swipeBackHandlers}
      style={
        dragX > 0
          ? {
              transform: `translate3d(${dragX}px, 0, 0)`,
              transition: isDragging
                ? 'none'
                : 'transform 220ms cubic-bezier(0.22, 1, 0.36, 1)',
            }
          : sheetDragY > 0
            ? {
                transform: `translateY(${sheetDragY}px)`,
                transition: 'none',
              }
            : {
                transition: 'transform 220ms cubic-bezier(0.22, 1, 0.36, 1)',
              }
      }
      className="musey-dialog tg-modal-surface musey-theme-transition"
      {...({ closedby: 'any' } as Record<string, string>)}
    >
      <div
        onTouchStart={(e) => {
          const t = e.touches[0];
          dragStartYRef.current = t ? t.clientY : null;
        }}
        onTouchMove={(e) => {
          if (dragStartYRef.current === null) return;
          const t = e.touches[0];
          if (!t) return;
          const dy = Math.max(0, t.clientY - dragStartYRef.current);
          if (dy > 4) setSheetDragY(dy);
        }}
        onTouchEnd={() => {
          const pulled = sheetDragY;
          dragStartYRef.current = null;
          setSheetDragY(0);
          if (pulled > 88) {
            dialogRef.current?.close();
          }
        }}
        className="touch-none select-none"
      >
        <div className="flex justify-center pt-2.5 pb-0.5 sm:hidden" aria-hidden="true">
          <span className="h-1 w-10 rounded-full bg-[var(--tg-border-strong)]" />
        </div>
        <div className="flex items-start justify-between gap-4 border-b border-[var(--tg-border)] px-5 py-3 sm:py-4">
          <div className="min-w-0">
            <h1
              id={titleId}
              className="text-base font-semibold tracking-tight text-[var(--tg-text-primary)]"
            >
              {title}
            </h1>
            {subtitle ? (
              <p className="mt-1 text-xs text-[var(--tg-text-secondary)]">
                {subtitle}
              </p>
            ) : null}
          </div>
          <button
            type="button"
            onClick={() => dialogRef.current?.close()}
            aria-label={closeLabel}
            className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-full border border-transparent text-[var(--tg-text-secondary)] hover:bg-[var(--tg-bg-hover)] hover:text-[var(--tg-text-primary)]"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>
      </div>
      <div className="musey-scroll p-4 sm:p-5">{children}</div>
    </dialog>
  );
}

'use client';

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { AlertCircle, CheckCircle2, Info, X } from 'lucide-react';
import { useI18n } from '@/i18n/I18nProvider';

export type ToastVariant = 'info' | 'success' | 'error';

export interface ToastItem {
  id: string;
  message: string;
  variant: ToastVariant;
}

interface TgToastContextValue {
  showToast: (message: string, variant?: ToastVariant) => void;
}

const TgToastContext = createContext<TgToastContextValue>({
  showToast: () => {},
});

export function useToast(): TgToastContextValue {
  return useContext(TgToastContext);
}

export function TgToastProvider({ children }: { children: React.ReactNode }) {
  const { t } = useI18n();
  const [toasts, setToasts] = useState<ToastItem[]>([]);
  const timersRef = useRef<Map<string, number>>(new Map());
  const seqRef = useRef(0);

  const dismiss = useCallback((id: string) => {
    const timer = timersRef.current.get(id);
    if (timer) {
      window.clearTimeout(timer);
      timersRef.current.delete(id);
    }
    setToasts((prev) => prev.filter((item) => item.id !== id));
  }, []);

  const showToast = useCallback(
    (message: string, variant: ToastVariant = 'info') => {
      const id = `toast-${++seqRef.current}`;
      setToasts((prev) => [...prev.slice(-3), { id, message, variant }]);
      const timer = window.setTimeout(() => {
        dismiss(id);
      }, 3200);
      timersRef.current.set(id, timer);
    },
    [dismiss],
  );

  useEffect(() => {
    const timers = timersRef.current;
    return () => {
      for (const timer of timers.values()) {
        window.clearTimeout(timer);
      }
      timers.clear();
    };
  }, []);

  const value = useMemo(() => ({ showToast }), [showToast]);

  return (
    <TgToastContext.Provider value={value}>
      {children}
      {toasts.length > 0 ? (
        <div
          aria-live="polite"
          className="pointer-events-none fixed inset-x-0 bottom-20 z-50 flex flex-col items-center gap-2 px-4 md:bottom-6"
        >
          {toasts.map((item) => (
            <div
              key={item.id}
              role="status"
              className="tg-toast-in pointer-events-auto flex w-full max-w-sm items-center gap-2.5 rounded-[var(--tg-radius-md)] border border-[var(--tg-border)] bg-[var(--tg-bg-modal)] px-3.5 py-2.5 text-xs font-medium text-[var(--tg-text-primary)] shadow-[var(--tg-shadow-float)]"
            >
              {item.variant === 'error' ? (
                <AlertCircle className="h-4 w-4 shrink-0 text-[var(--tg-danger)]" aria-hidden="true" />
              ) : item.variant === 'success' ? (
                <CheckCircle2 className="h-4 w-4 shrink-0 text-[var(--tg-teal)]" aria-hidden="true" />
              ) : (
                <Info className="h-4 w-4 shrink-0 text-[var(--tg-accent)]" aria-hidden="true" />
              )}
              <span className="min-w-0 flex-1 truncate">{item.message}</span>
              <button
                type="button"
                onClick={() => dismiss(item.id)}
                aria-label={t.common.close}
                className="inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-full text-[var(--tg-text-muted)] hover:bg-[var(--tg-bg-hover)] hover:text-[var(--tg-text-primary)]"
              >
                <X className="h-3.5 w-3.5" aria-hidden="true" />
              </button>
            </div>
          ))}
        </div>
      ) : null}
    </TgToastContext.Provider>
  );
}

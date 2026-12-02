'use client';

import { ArrowLeft, CheckCircle2, Circle, Layers, X } from 'lucide-react';
import type { StageProgressItem } from '@/contracts';
import type { HealthResponseData } from '@/client/api-client';
import { useSwipeBack } from '@/client/use-swipe-back';
import { useI18n } from '@/i18n/I18nProvider';

interface InspectorDrawerProps {
  open: boolean;
  onClose: () => void;
  health: HealthResponseData | null;
  stages: StageProgressItem[];
}

export function InspectorDrawer({
  open,
  onClose,
  health,
  stages,
}: InspectorDrawerProps) {
  const { t } = useI18n();
  const { dragX, isDragging, handlers } = useSwipeBack({
    enabled: open,
    onBack: onClose,
  });

  if (!open) {
    return null;
  }

  return (
    <aside
      aria-label={t.inspector.title}
      {...handlers}
      style={
        dragX > 0
          ? {
              transform: `translate3d(${dragX}px, 0, 0)`,
              transition: isDragging ? 'none' : undefined,
            }
          : undefined
      }
      className="musey-theme-transition musey-msg-recv fixed inset-0 z-40 flex w-full flex-col border-l border-[var(--tg-border)] bg-[var(--tg-bg-surface)] pt-safe pb-safe shadow-2xl md:inset-y-0 md:left-auto md:w-[340px] xl:static xl:z-auto xl:w-[328px] xl:shrink-0 xl:shadow-none"
    >
      <div className="tg-header-surface flex h-14 items-center justify-between border-b border-[var(--tg-border)] px-3 sm:h-15 sm:px-4">
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={onClose}
            aria-label={t.inspector.close}
            className="inline-flex h-10 w-10 items-center justify-center rounded-full text-[var(--tg-text-secondary)] hover:bg-[var(--tg-bg-hover)] hover:text-[var(--tg-text-primary)] md:hidden"
          >
            <ArrowLeft className="h-5 w-5" aria-hidden="true" />
          </button>
          <Layers
            className="h-4 w-4 text-[var(--tg-accent)]"
            aria-hidden="true"
          />
          <h2 className="text-sm font-semibold text-[var(--tg-text-primary)]">
            {t.inspector.title}
          </h2>
        </div>
        <button
          type="button"
          onClick={onClose}
          aria-label={t.inspector.close}
          className="hidden h-9 w-9 items-center justify-center rounded-lg text-[var(--tg-text-secondary)] hover:bg-[var(--tg-bg-hover)] hover:text-[var(--tg-text-primary)] md:inline-flex"
        >
          <X className="h-4 w-4" aria-hidden="true" />
        </button>
      </div>

      <div className="musey-scroll flex-1 space-y-5 p-4">
        <section className="rounded-xl border border-[var(--musey-border)] bg-[var(--musey-bg-elevated)] p-3.5">
          <h3 className="text-xs font-semibold tracking-wide text-[var(--musey-text-secondary)] uppercase">
            {t.inspector.contractTitle}
          </h3>
          <dl className="mt-2.5 space-y-2 text-xs">
            <div className="flex items-center justify-between gap-2">
              <dt className="text-[var(--musey-text-muted)]">
                {t.inspector.endpointLabel}
              </dt>
              <dd className="font-mono text-[var(--musey-text-primary)]">
                GET /api/v1/health
              </dd>
            </div>
            <div className="flex items-center justify-between gap-2">
              <dt className="text-[var(--musey-text-muted)]">
                {t.inspector.statusLabel}
              </dt>
              <dd className="inline-flex items-center gap-1.5 font-medium text-[var(--musey-teal)]">
                <span
                  aria-hidden="true"
                  className="h-1.5 w-1.5 rounded-full bg-[var(--musey-teal)]"
                />
                {health
                  ? health.status === 'healthy'
                    ? t.inspector.statusHealthy
                    : health.status
                  : t.common.loading}
              </dd>
            </div>
            <div className="flex items-center justify-between gap-2">
              <dt className="text-[var(--musey-text-muted)]">
                {t.inspector.supabaseEnvLabel}
              </dt>
              <dd className="font-mono text-[var(--musey-text-primary)]">
                {health?.supabaseConfigured
                  ? t.inspector.configured
                  : t.inspector.missing}
              </dd>
            </div>
            <div className="flex items-center justify-between gap-2">
              <dt className="text-[var(--musey-text-muted)]">
                {t.inspector.targetsLabel}
              </dt>
              <dd className="text-right text-[var(--musey-text-secondary)]">
                Web · Android · Windows
              </dd>
            </div>
          </dl>
        </section>

        <section>
          <h3 className="mb-2.5 text-xs font-semibold tracking-wide text-[var(--musey-text-secondary)] uppercase">
            {t.inspector.stagesTitle}
          </h3>
          <ol className="space-y-2">
            {stages.map((item) => {
              const done = item.status === 'completed';
              const localized = t.inspector.stageDescriptions[item.stage];
              return (
                <li
                  key={item.stage}
                  className="rounded-xl border border-[var(--musey-border)] bg-[var(--musey-bg-elevated)] p-3"
                >
                  <div className="flex items-start gap-2.5">
                    {done ? (
                      <CheckCircle2
                        className="mt-0.5 h-4 w-4 shrink-0 text-[var(--musey-teal)]"
                        aria-hidden="true"
                      />
                    ) : (
                      <Circle
                        className="mt-0.5 h-4 w-4 shrink-0 text-[var(--musey-text-muted)]"
                        aria-hidden="true"
                      />
                    )}
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span className="font-mono text-[11px] font-semibold text-[var(--musey-accent)]">
                          S{item.stage}
                        </span>
                        <span className="text-xs font-semibold text-[var(--musey-text-primary)]">
                          {localized?.title ?? item.title}
                        </span>
                      </div>
                      <p className="mt-1 text-[11px] leading-relaxed text-[var(--musey-text-secondary)]">
                        {localized?.summary ?? item.summary}
                      </p>
                    </div>
                  </div>
                </li>
              );
            })}
          </ol>
        </section>
      </div>
    </aside>
  );
}

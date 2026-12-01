'use client';

import Link from 'next/link';
import { Globe, Moon, Sun } from 'lucide-react';
import {
  toggleTwoStateColorScheme,
  useColorSchemeState,
} from '@/client/theme';
import { useI18n } from '@/i18n/I18nProvider';
import { MuseyLogo } from '@/components/brand/MuseyLogo';

interface AuthShellProps {
  title: string;
  subtitle: string;
  children: React.ReactNode;
  footer?: React.ReactNode;
}

export function AuthShell({
  title,
  subtitle,
  children,
  footer,
}: AuthShellProps) {
  const { resolved } = useColorSchemeState();
  const { locale, t, setLocale } = useI18n();

  const toggleLocale = () => {
    setLocale(locale === 'ru' ? 'en' : 'ru');
  };

  return (
    <div className="musey-theme-transition flex min-h-[100dvh] flex-col bg-[var(--musey-bg-canvas)] text-[var(--musey-text-primary)]">
      <header className="flex items-center justify-between px-5 py-4 sm:px-8">
        <Link
          href="/auth/login"
          className="inline-flex items-center gap-2.5 rounded-xl py-1 pr-2 font-bold tracking-tight text-[var(--musey-text-primary)]"
        >
          <MuseyLogo decorative className="h-9 w-9" />
          <span className="text-base">{t.common.appName}</span>
        </Link>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={toggleLocale}
            aria-label={t.common.languageLabel}
            className="inline-flex h-10 items-center gap-1.5 rounded-xl border border-[var(--musey-border)] bg-[var(--musey-bg-surface)] px-3 font-mono text-xs font-semibold text-[var(--musey-text-secondary)] hover:border-[var(--musey-border-strong)] hover:text-[var(--musey-text-primary)]"
          >
            <Globe className="h-3.5 w-3.5" aria-hidden="true" />
            <span>{locale.toUpperCase()}</span>
          </button>

          <button
            type="button"
            onClick={() => toggleTwoStateColorScheme()}
            aria-label={
              resolved === 'dark' ? t.common.switchToLight : t.common.switchToDark
            }
            className="inline-flex h-10 w-10 items-center justify-center rounded-xl border border-[var(--musey-border)] bg-[var(--musey-bg-surface)] text-[var(--musey-text-secondary)] hover:border-[var(--musey-border-strong)] hover:text-[var(--musey-text-primary)]"
          >
            {resolved === 'dark' ? (
              <Sun className="h-[18px] w-[18px]" aria-hidden="true" />
            ) : (
              <Moon className="h-[18px] w-[18px]" aria-hidden="true" />
            )}
          </button>
        </div>
      </header>

      <main className="flex flex-1 items-center justify-center px-4 py-6 sm:px-6">
        <div className="w-full max-w-[28rem] rounded-3xl border border-[var(--musey-border)] bg-[var(--musey-bg-surface)] p-6 shadow-sm sm:p-8">
          <div className="mb-6">
            <span className="inline-flex items-center gap-1.5 rounded-full border border-[var(--musey-border-strong)] bg-[var(--musey-bg-elevated)] px-2.5 py-1 font-mono text-[11px] font-medium text-[var(--musey-accent)]">
              {t.auth.brandBadge}
            </span>
            <h1 className="mt-3 text-xl font-bold tracking-tight text-[var(--musey-text-primary)] sm:text-2xl">
              {title}
            </h1>
            <p className="mt-1.5 text-sm leading-relaxed text-[var(--musey-text-secondary)]">
              {subtitle}
            </p>
          </div>

          {children}

          {footer ? (
            <div className="mt-6 border-t border-[var(--musey-border)] pt-5 text-sm text-[var(--musey-text-secondary)]">
              {footer}
            </div>
          ) : null}

          <div className="mt-5 flex flex-wrap items-center justify-center gap-x-4 gap-y-1 text-xs text-[var(--musey-text-muted)]">
            <Link
              href="/legal/privacy"
              className="hover:text-[var(--musey-text-primary)] hover:underline"
            >
              {t.settings.privacyPolicyLink}
            </Link>
            <span aria-hidden="true">·</span>
            <Link
              href="/legal/terms"
              className="hover:text-[var(--musey-text-primary)] hover:underline"
            >
              {t.settings.termsOfServiceLink}
            </Link>
          </div>
        </div>
      </main>
    </div>
  );
}

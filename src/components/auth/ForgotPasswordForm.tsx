'use client';

import { useId, useRef, useState } from 'react';
import Link from 'next/link';
import { AlertCircle, CheckCircle2 } from 'lucide-react';
import { requestPasswordRecovery } from '@/client/api-client';
import { translateApiError } from '@/i18n';
import { useI18n } from '@/i18n/I18nProvider';
import { AuthShell } from './AuthShell';

export function ForgotPasswordForm() {
  const { locale, t } = useI18n();
  const emailRef = useRef<HTMLInputElement>(null);
  const emailErrId = useId();
  const [email, setEmail] = useState('');
  const [emailError, setEmailError] = useState<string | null>(null);
  const [formError, setFormError] = useState<string | null>(null);
  const [sentMessage, setSentMessage] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const handleSubmit = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (submitting) return;

    setFormError(null);
    setSentMessage(null);

    const trimmed = email.trim().toLowerCase();
    if (!trimmed || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(trimmed)) {
      setEmailError(t.auth.validation.emailInvalid);
      emailRef.current?.focus();
      return;
    }

    setEmailError(null);
    setSubmitting(true);
    try {
      const res = await requestPasswordRecovery({ email: trimmed });
      if (!res.ok) {
        setFormError(
          translateApiError(locale, res.error.code, res.error.message),
        );
        return;
      }
      setSentMessage(
        locale === 'ru'
          ? 'Если аккаунт с такой почтой существует, мы отправили ссылку для восстановления пароля.'
          : res.data.message,
      );
    } catch {
      setFormError(t.auth.validation.unreachable);
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <AuthShell
      title={t.auth.forgotTitle}
      subtitle={t.auth.forgotSubtitle}
      footer={
        <div className="flex flex-wrap items-center justify-between gap-2">
          <span>{t.auth.rememberedPassword}</span>
          <Link
            href="/auth/login"
            className="font-semibold text-[var(--musey-accent)] hover:text-[var(--musey-accent-hover)]"
          >
            {t.auth.backToSignIn}
          </Link>
        </div>
      }
    >
      <form
        method="POST"
        noValidate
        onSubmit={handleSubmit}
        className="flex flex-col gap-4"
      >
        {formError ? (
          <div
            role="alert"
            className="flex items-start gap-2 rounded-xl border border-[var(--musey-danger)] bg-[var(--musey-danger-soft)] px-3.5 py-3 text-xs font-medium text-[var(--musey-danger)]"
          >
            <AlertCircle
              className="mt-0.5 h-4 w-4 shrink-0"
              aria-hidden="true"
            />
            <span>{formError}</span>
          </div>
        ) : null}

        {sentMessage ? (
          <div
            role="status"
            className="flex items-start gap-2 rounded-xl border border-[var(--musey-teal)] bg-[var(--musey-teal-soft)] px-3.5 py-3 text-xs font-medium text-[var(--musey-text-primary)]"
          >
            <CheckCircle2
              className="mt-0.5 h-4 w-4 shrink-0 text-[var(--musey-teal)]"
              aria-hidden="true"
            />
            <span>{sentMessage}</span>
          </div>
        ) : null}

        <div className="flex flex-col gap-1.5">
          <label
            htmlFor="forgot-email"
            className="text-sm font-medium text-[var(--musey-text-primary)]"
          >
            {t.auth.emailLabel}
          </label>
          <input
            ref={emailRef}
            id="forgot-email"
            name="email"
            type="email"
            value={email}
            onChange={(e) => {
              setEmail(e.target.value);
              if (emailError) setEmailError(null);
            }}
            autoComplete="email"
            spellCheck={false}
            required
            placeholder={t.auth.emailPlaceholder}
            aria-invalid={emailError ? 'true' : 'false'}
            aria-describedby={emailError ? emailErrId : undefined}
            className="musey-input w-full rounded-xl border border-[var(--musey-border-strong)] bg-[var(--musey-bg-elevated)] px-3.5 text-[var(--musey-text-primary)] placeholder:text-[var(--musey-text-muted)] focus:border-[var(--musey-accent)]"
          />
          {emailError ? (
            <p
              id={emailErrId}
              className="text-xs font-medium text-[var(--musey-danger)]"
            >
              {emailError}
            </p>
          ) : null}
        </div>

        <button
          type="submit"
          disabled={submitting}
          className="mt-1 inline-flex h-12 items-center justify-center rounded-xl bg-[var(--musey-accent)] px-4 text-sm font-semibold text-white hover:bg-[var(--musey-accent-hover)] disabled:cursor-wait disabled:opacity-60"
        >
          {submitting ? t.auth.sendingRecoveryLink : t.auth.sendRecoveryLink}
        </button>
      </form>
    </AuthShell>
  );
}

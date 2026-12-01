'use client';

import { useId, useState } from 'react';
import Link from 'next/link';
import { AlertCircle, CheckCircle2, MailCheck } from 'lucide-react';
import { resendVerification } from '@/client/api-client';
import { translateApiError } from '@/i18n';
import { useI18n } from '@/i18n/I18nProvider';
import { AuthShell } from './AuthShell';

interface VerifyFormProps {
  initialEmail: string;
  verified: boolean;
  expiredError: boolean;
  justCreated: boolean;
}

export function VerifyForm({
  initialEmail,
  verified,
  expiredError,
  justCreated,
}: VerifyFormProps) {
  const { locale, t } = useI18n();
  const emailErrId = useId();
  const [email, setEmail] = useState(initialEmail);
  const [emailError, setEmailError] = useState<string | null>(null);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const handleResend = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (submitting) return;

    setStatusMessage(null);
    setErrorMessage(null);

    const trimmed = email.trim().toLowerCase();
    if (!trimmed || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(trimmed)) {
      setEmailError(t.auth.validation.emailInvalid);
      return;
    }

    setEmailError(null);
    setSubmitting(true);
    try {
      const res = await resendVerification({ email: trimmed });
      if (!res.ok) {
        setErrorMessage(
          translateApiError(locale, res.error.code, res.error.message),
        );
        return;
      }
      setStatusMessage(`${t.auth.resendSuccessPrefix} ${trimmed}.`);
    } catch {
      setErrorMessage(t.auth.validation.unreachable);
    } finally {
      setSubmitting(false);
    }
  };

  if (verified) {
    return (
      <AuthShell
        title={t.auth.verifyTitleDone}
        subtitle={t.auth.verifySubtitleDone}
      >
        <div className="space-y-5">
          <div className="flex items-start gap-3 rounded-2xl border border-[var(--musey-teal)] bg-[var(--musey-teal-soft)] p-4 text-sm text-[var(--musey-text-primary)]">
            <CheckCircle2
              className="mt-0.5 h-5 w-5 shrink-0 text-[var(--musey-teal)]"
              aria-hidden="true"
            />
            <div>
              <p className="font-semibold">{t.auth.verifyCompleteHeading}</p>
              <p className="mt-1 text-xs leading-relaxed text-[var(--musey-text-secondary)]">
                {t.auth.verifyCompleteText}
              </p>
            </div>
          </div>

          <Link
            href="/"
            className="inline-flex h-12 w-full items-center justify-center rounded-xl bg-[var(--musey-accent)] px-4 text-sm font-semibold text-white hover:bg-[var(--musey-accent-hover)]"
          >
            {t.auth.openWorkspace}
          </Link>
        </div>
      </AuthShell>
    );
  }

  return (
    <AuthShell
      title={expiredError ? t.auth.verifyTitleExpired : t.auth.verifyTitlePending}
      subtitle={
        expiredError
          ? t.auth.verifySubtitleExpired
          : t.auth.verifySubtitlePending
      }
      footer={
        <div className="flex flex-wrap items-center justify-between gap-2">
          <span>{t.auth.alreadyVerified}</span>
          <Link
            href="/auth/login"
            className="font-semibold text-[var(--musey-accent)] hover:text-[var(--musey-accent-hover)]"
          >
            {t.auth.signInLink}
          </Link>
        </div>
      }
    >
      <div className="space-y-5">
        {justCreated ? (
          <div className="flex items-start gap-3 rounded-2xl border border-[var(--musey-border-strong)] bg-[var(--musey-bg-elevated)] p-4 text-xs leading-relaxed text-[var(--musey-text-secondary)]">
            <MailCheck
              className="mt-0.5 h-5 w-5 shrink-0 text-[var(--musey-accent)]"
              aria-hidden="true"
            />
            <div>
              <p className="font-semibold text-[var(--musey-text-primary)]">
                {t.auth.checkInboxHeading}
              </p>
              <p className="mt-1">
                {t.auth.checkInboxTextPrefix}{' '}
                {initialEmail ? (
                  <>
                    {t.auth.checkInboxTextTo}{' '}
                    <strong className="text-[var(--musey-text-primary)]">
                      {initialEmail}
                    </strong>
                  </>
                ) : null}
                {t.auth.checkInboxTextSuffix}
              </p>
            </div>
          </div>
        ) : null}

        {expiredError ? (
          <div
            role="alert"
            className="flex items-start gap-2 rounded-xl border border-[var(--musey-danger)] bg-[var(--musey-danger-soft)] px-3.5 py-3 text-xs font-medium text-[var(--musey-danger)]"
          >
            <AlertCircle
              className="mt-0.5 h-4 w-4 shrink-0"
              aria-hidden="true"
            />
            <span>{t.auth.expiredVerifyBanner}</span>
          </div>
        ) : null}

        {statusMessage ? (
          <div
            role="status"
            className="rounded-xl border border-[var(--musey-teal)] bg-[var(--musey-teal-soft)] px-3.5 py-3 text-xs font-medium text-[var(--musey-text-primary)]"
          >
            {statusMessage}
          </div>
        ) : null}

        {errorMessage ? (
          <div
            role="alert"
            className="rounded-xl border border-[var(--musey-danger)] bg-[var(--musey-danger-soft)] px-3.5 py-3 text-xs font-medium text-[var(--musey-danger)]"
          >
            {errorMessage}
          </div>
        ) : null}

        <form
          method="POST"
          noValidate
          onSubmit={handleResend}
          className="flex flex-col gap-4"
        >
          <div className="flex flex-col gap-1.5">
            <label
              htmlFor="verify-email"
              className="text-sm font-medium text-[var(--musey-text-primary)]"
            >
              {t.auth.emailLabel}
            </label>
            <input
              id="verify-email"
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
            className="inline-flex h-12 items-center justify-center rounded-xl bg-[var(--musey-accent)] px-4 text-sm font-semibold text-white hover:bg-[var(--musey-accent-hover)] disabled:cursor-wait disabled:opacity-60"
          >
            {submitting ? t.auth.sendingLink : t.auth.resendVerification}
          </button>
        </form>
      </div>
    </AuthShell>
  );
}

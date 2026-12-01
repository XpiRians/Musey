'use client';

import { useRef, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { AlertCircle, CheckCircle2 } from 'lucide-react';
import { validatePasswordPolicy } from '@/contracts';
import { resetPassword } from '@/client/api-client';
import { translateApiError } from '@/i18n';
import { useI18n } from '@/i18n/I18nProvider';
import { AuthShell } from './AuthShell';
import { PasswordInput } from './PasswordInput';
import {
  mapPasswordPolicyError,
  PasswordStrengthMeter,
} from './PasswordStrengthMeter';

interface ResetPasswordFormProps {
  hasSession: boolean;
  expiredError: boolean;
}

export function ResetPasswordForm({
  hasSession,
  expiredError,
}: ResetPasswordFormProps) {
  const router = useRouter();
  const { locale, t } = useI18n();
  const passwordRef = useRef<HTMLInputElement>(null);
  const confirmRef = useRef<HTMLInputElement>(null);

  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [passwordError, setPasswordError] = useState<string | null>(null);
  const [confirmError, setConfirmError] = useState<string | null>(null);
  const [formError, setFormError] = useState<string | null>(null);
  const [done, setDone] = useState(false);
  const [submitting, setSubmitting] = useState(false);

  if (!hasSession || expiredError) {
    return (
      <AuthShell
        title={t.auth.resetInvalidTitle}
        subtitle={t.auth.resetInvalidSubtitle}
      >
        <div className="space-y-5">
          <div
            role="alert"
            className="flex items-start gap-2 rounded-xl border border-[var(--musey-danger)] bg-[var(--musey-danger-soft)] px-3.5 py-3 text-xs font-medium text-[var(--musey-danger)]"
          >
            <AlertCircle
              className="mt-0.5 h-4 w-4 shrink-0"
              aria-hidden="true"
            />
            <span>{t.auth.resetInvalidBanner}</span>
          </div>

          <Link
            href="/auth/forgot-password"
            className="inline-flex h-12 w-full items-center justify-center rounded-xl bg-[var(--musey-accent)] px-4 text-sm font-semibold text-white hover:bg-[var(--musey-accent-hover)]"
          >
            {t.auth.requestNewRecoveryLink}
          </Link>
        </div>
      </AuthShell>
    );
  }

  const handleSubmit = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (submitting) return;

    setFormError(null);
    const policy = password
      ? validatePasswordPolicy(password)
      : { valid: false as const, error: t.auth.validation.passwordRequired };
    const pErr = policy.valid
      ? null
      : mapPasswordPolicyError(policy.error, t);
    const cErr = !confirmPassword
      ? t.auth.validation.confirmRequired
      : confirmPassword !== password
        ? t.auth.validation.passwordsMismatch
        : null;

    setPasswordError(pErr);
    setConfirmError(cErr);

    if (pErr) {
      passwordRef.current?.focus();
      return;
    }
    if (cErr) {
      confirmRef.current?.focus();
      return;
    }

    setSubmitting(true);
    try {
      const res = await resetPassword({ password, confirmPassword });
      if (!res.ok) {
        setFormError(
          translateApiError(locale, res.error.code, res.error.message),
        );
        return;
      }
      setDone(true);
      router.replace('/');
    } catch {
      setFormError(t.auth.validation.unreachable);
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <AuthShell
      title={t.auth.resetTitle}
      subtitle={t.auth.resetSubtitle}
    >
      {done ? (
        <div
          role="status"
          className="flex items-start gap-2 rounded-xl border border-[var(--musey-teal)] bg-[var(--musey-teal-soft)] px-3.5 py-3 text-xs font-medium text-[var(--musey-text-primary)]"
        >
          <CheckCircle2
            className="mt-0.5 h-4 w-4 shrink-0 text-[var(--musey-teal)]"
            aria-hidden="true"
          />
          <span>{t.auth.passwordUpdatedRedirect}</span>
        </div>
      ) : (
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

          <div className="flex flex-col gap-2">
            <PasswordInput
              ref={passwordRef}
              id="reset-password"
              name="password"
              label={t.auth.newPasswordLabel}
              value={password}
              onChange={(val) => {
                setPassword(val);
                if (passwordError) setPasswordError(null);
              }}
              autoComplete="new-password"
              enterKeyHint="next"
              minLength={8}
              maxLength={128}
              hint={t.auth.registerPasswordHint}
              error={passwordError}
              placeholder={t.auth.registerPasswordPlaceholder}
            />
            <PasswordStrengthMeter password={password} />
          </div>

          <PasswordInput
            ref={confirmRef}
            id="reset-confirm-password"
            name="confirmPassword"
            label={t.auth.confirmPasswordLabel}
            value={confirmPassword}
            onChange={(val) => {
              setConfirmPassword(val);
              if (confirmError) setConfirmError(null);
            }}
            autoComplete="new-password"
            enterKeyHint="done"
            error={confirmError}
            placeholder={t.auth.confirmPasswordPlaceholder}
          />

          <button
            type="submit"
            disabled={submitting}
            className="mt-1 inline-flex h-12 items-center justify-center rounded-xl bg-[var(--musey-accent)] px-4 text-sm font-semibold text-white hover:bg-[var(--musey-accent-hover)] disabled:cursor-wait disabled:opacity-60"
          >
            {submitting ? t.auth.updatingPassword : t.auth.updatePassword}
          </button>
        </form>
      )}
    </AuthShell>
  );
}

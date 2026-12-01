'use client';

import { useId, useRef, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { AlertCircle, ArrowRight } from 'lucide-react';
import { loginAccount } from '@/client/api-client';
import { translateApiError } from '@/i18n';
import { persistClientLocale, useI18n } from '@/i18n/I18nProvider';
import { AuthShell } from './AuthShell';
import { PasswordInput } from './PasswordInput';

interface LoginFormProps {
  nextPath: string;
}

export function LoginForm({ nextPath }: LoginFormProps) {
  const router = useRouter();
  const { locale, t, setLocale } = useI18n();
  const emailRef = useRef<HTMLInputElement>(null);
  const passwordRef = useRef<HTMLInputElement>(null);
  const emailErrorId = useId();

  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [emailError, setEmailError] = useState<string | null>(null);
  const [passwordError, setPasswordError] = useState<string | null>(null);
  const [formError, setFormError] = useState<string | null>(null);
  const [unverifiedEmail, setUnverifiedEmail] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const validateEmailField = (value: string): string | null => {
    const trimmed = value.trim();
    if (!trimmed) return t.auth.validation.emailRequired;
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(trimmed)) {
      return t.auth.validation.emailInvalid;
    }
    return null;
  };

  const handleSubmit = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (submitting) return;

    setFormError(null);
    setUnverifiedEmail(null);

    const nextEmailErr = validateEmailField(email);
    const nextPassErr = password ? null : t.auth.validation.passwordRequired;
    setEmailError(nextEmailErr);
    setPasswordError(nextPassErr);

    if (nextEmailErr) {
      emailRef.current?.focus();
      return;
    }
    if (nextPassErr) {
      passwordRef.current?.focus();
      return;
    }

    setSubmitting(true);
    try {
      const result = await loginAccount({
        email: email.trim().toLowerCase(),
        password,
      });

      if (!result.ok) {
        setFormError(
          translateApiError(locale, result.error.code, result.error.message),
        );
        if (result.error.code === 'EMAIL_NOT_VERIFIED') {
          setUnverifiedEmail(email.trim().toLowerCase());
        }
        return;
      }

      if (result.data.profile?.preferredLocale) {
        persistClientLocale(result.data.profile.preferredLocale);
        setLocale(result.data.profile.preferredLocale);
      }

      router.replace(nextPath.startsWith('/auth/') ? '/' : nextPath);
    } catch {
      setFormError(t.auth.validation.unreachable);
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <AuthShell
      title={t.auth.loginTitle}
      subtitle={t.auth.loginSubtitle}
      footer={
        <div className="flex flex-wrap items-center justify-between gap-2">
          <span>{t.auth.newToMusey}</span>
          <Link
            href="/auth/register"
            className="font-semibold text-[var(--musey-accent)] hover:text-[var(--musey-accent-hover)]"
          >
            {t.auth.createAccountLink}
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
            className="rounded-xl border border-[var(--musey-danger)] bg-[var(--musey-danger-soft)] px-3.5 py-3 text-xs leading-relaxed text-[var(--musey-danger)]"
          >
            <div className="flex items-start gap-2 font-medium">
              <AlertCircle
                className="mt-0.5 h-4 w-4 shrink-0"
                aria-hidden="true"
              />
              <span>{formError}</span>
            </div>
            {unverifiedEmail ? (
              <div className="mt-2 pl-6">
                <Link
                  href={`/auth/verify?email=${encodeURIComponent(unverifiedEmail)}`}
                  className="inline-flex items-center gap-1 font-semibold underline underline-offset-2"
                >
                  {t.auth.openVerificationPage}
                  <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
                </Link>
              </div>
            ) : null}
          </div>
        ) : null}

        <div className="flex flex-col gap-1.5">
          <label
            htmlFor="login-email"
            className="text-sm font-medium text-[var(--musey-text-primary)]"
          >
            {t.auth.emailLabel}
          </label>
          <input
            ref={emailRef}
            id="login-email"
            name="email"
            type="email"
            value={email}
            onChange={(e) => {
              setEmail(e.target.value);
              if (emailError) setEmailError(null);
            }}
            onBlur={() => {
              if (email.trim()) setEmailError(validateEmailField(email));
            }}
            autoComplete="username"
            spellCheck={false}
            enterKeyHint="next"
            required
            placeholder={t.auth.emailPlaceholder}
            aria-invalid={emailError ? 'true' : 'false'}
            aria-describedby={emailError ? emailErrorId : undefined}
            className="musey-input w-full rounded-xl border border-[var(--musey-border-strong)] bg-[var(--musey-bg-elevated)] px-3.5 text-[var(--musey-text-primary)] placeholder:text-[var(--musey-text-muted)] focus:border-[var(--musey-accent)]"
          />
          {emailError ? (
            <p
              id={emailErrorId}
              className="flex items-start gap-1.5 text-xs font-medium text-[var(--musey-danger)]"
            >
              <AlertCircle
                className="mt-0.5 h-3.5 w-3.5 shrink-0"
                aria-label={t.common.errorLabel}
              />
              <span>{emailError}</span>
            </p>
          ) : null}
        </div>

        <PasswordInput
          ref={passwordRef}
          id="login-password"
          name="password"
          label={t.auth.passwordLabel}
          value={password}
          onChange={(val) => {
            setPassword(val);
            if (passwordError) setPasswordError(null);
          }}
          autoComplete="current-password"
          enterKeyHint="done"
          minLength={1}
          error={passwordError}
          placeholder={t.auth.loginPasswordPlaceholder}
        />

        <div className="flex justify-end">
          <Link
            href="/auth/forgot-password"
            className="text-xs font-medium text-[var(--musey-accent)] hover:text-[var(--musey-accent-hover)]"
          >
            {t.auth.forgotPasswordLink}
          </Link>
        </div>

        <button
          type="submit"
          disabled={submitting}
          className="mt-1 inline-flex h-12 items-center justify-center rounded-xl bg-[var(--musey-accent)] px-4 text-sm font-semibold text-white transition-colors hover:bg-[var(--musey-accent-hover)] disabled:cursor-wait disabled:opacity-60"
        >
          {submitting ? t.auth.signingIn : t.auth.signIn}
        </button>
      </form>
    </AuthShell>
  );
}

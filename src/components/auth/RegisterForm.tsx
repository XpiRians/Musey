'use client';

import { useEffect, useId, useRef, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { AlertCircle, CheckCircle2, Loader2 } from 'lucide-react';
import { validatePasswordPolicy } from '@/contracts';
import {
  checkUsernameAvailabilityApi,
  registerAccount,
} from '@/client/api-client';
import { formatText, translateApiError } from '@/i18n';
import { useI18n } from '@/i18n/I18nProvider';
import { AuthShell } from './AuthShell';
import { PasswordInput } from './PasswordInput';
import {
  mapPasswordPolicyError,
  PasswordStrengthMeter,
} from './PasswordStrengthMeter';

const USERNAME_PATTERN = /^[A-Za-z0-9_]{3,32}$/;

export function RegisterForm() {
  const router = useRouter();
  const { locale, t } = useI18n();
  const emailRef = useRef<HTMLInputElement>(null);
  const usernameRef = useRef<HTMLInputElement>(null);
  const displayNameRef = useRef<HTMLInputElement>(null);
  const passwordRef = useRef<HTMLInputElement>(null);
  const confirmPasswordRef = useRef<HTMLInputElement>(null);

  const emailHintId = useId();
  const emailErrId = useId();
  const usernameHintId = useId();
  const usernameErrId = useId();
  const displayHintId = useId();
  const displayErrId = useId();

  const [email, setEmail] = useState('');
  const [username, setUsername] = useState('');
  const [displayName, setDisplayName] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');

  const [errors, setErrors] = useState<{
    email?: string | null;
    username?: string | null;
    displayName?: string | null;
    password?: string | null;
    confirmPassword?: string | null;
  }>({});

  const [usernameStatus, setUsernameStatus] = useState<{
    state: 'idle' | 'checking' | 'available' | 'taken' | 'error';
    username?: string;
    message?: string;
  }>({ state: 'idle' });

  const [formError, setFormError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    const trimmed = username.trim();
    if (!trimmed || !USERNAME_PATTERN.test(trimmed)) {
      return;
    }

    const controller = new AbortController();
    const timer = window.setTimeout(async () => {
      setUsernameStatus({ state: 'checking' });
      try {
        const res = await checkUsernameAvailabilityApi(
          trimmed,
          controller.signal,
        );
        if (!res.ok) {
          setUsernameStatus({
            state: 'error',
            message: translateApiError(
              locale,
              res.error.code,
              res.error.message,
            ),
          });
          return;
        }
        if (res.data.available) {
          setUsernameStatus({
            state: 'available',
            username: res.data.username,
          });
        } else {
          const isReserved = res.data.reason?.toLowerCase().includes('reserved');
          setUsernameStatus({
            state: 'taken',
            message: isReserved
              ? t.auth.validation.usernameReserved
              : t.auth.usernameTaken,
          });
        }
      } catch (err) {
        if (err instanceof DOMException && err.name === 'AbortError') return;
        setUsernameStatus({ state: 'idle' });
      }
    }, 320);

    return () => {
      window.clearTimeout(timer);
      controller.abort();
    };
  }, [username, locale, t.auth.usernameTaken, t.auth.validation.usernameReserved]);

  const validateEmail = (value: string) => {
    const trimmed = value.trim();
    if (!trimmed) return t.auth.validation.emailRequired;
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(trimmed)) {
      return t.auth.validation.emailInvalid;
    }
    return null;
  };

  const validateUsername = (value: string) => {
    const trimmed = value.trim();
    if (!trimmed) return t.auth.validation.usernameRequired;
    if (!USERNAME_PATTERN.test(trimmed)) {
      return t.auth.validation.usernameInvalid;
    }
    if (usernameStatus.state === 'taken') {
      return usernameStatus.message || t.auth.usernameTaken;
    }
    return null;
  };

  const validateDisplayName = (value: string) => {
    const trimmed = value.trim();
    if (!trimmed) return t.auth.validation.displayNameRequired;
    if (trimmed.length > 64) return t.auth.validation.displayNameTooLong;
    return null;
  };

  const validatePassword = (value: string) => {
    if (!value) return t.auth.validation.passwordRequired;
    const check = validatePasswordPolicy(value, { email, username });
    return check.valid ? null : mapPasswordPolicyError(check.error, t);
  };

  const validateConfirm = (value: string, pwd: string) => {
    if (!value) return t.auth.validation.confirmRequired;
    if (value !== pwd) return t.auth.validation.passwordsMismatch;
    return null;
  };

  const handleSubmit = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (submitting) return;

    setFormError(null);

    const nextErrors = {
      email: validateEmail(email),
      username: validateUsername(username),
      displayName: validateDisplayName(displayName),
      password: validatePassword(password),
      confirmPassword: validateConfirm(confirmPassword, password),
    };
    setErrors(nextErrors);

    if (nextErrors.email) {
      emailRef.current?.focus();
      return;
    }
    if (nextErrors.username) {
      usernameRef.current?.focus();
      return;
    }
    if (nextErrors.displayName) {
      displayNameRef.current?.focus();
      return;
    }
    if (nextErrors.password) {
      passwordRef.current?.focus();
      return;
    }
    if (nextErrors.confirmPassword) {
      confirmPasswordRef.current?.focus();
      return;
    }

    setSubmitting(true);
    try {
      const result = await registerAccount({
        email: email.trim().toLowerCase(),
        username: username.trim(),
        displayName: displayName.trim(),
        password,
        confirmPassword,
        preferredLocale: locale,
      });

      if (!result.ok) {
        const localized = translateApiError(
          locale,
          result.error.code,
          result.error.message,
        );
        setFormError(localized);
        if (result.error.code === 'USERNAME_TAKEN') {
          setErrors((prev) => ({ ...prev, username: localized }));
          usernameRef.current?.focus();
        } else if (result.error.code === 'EMAIL_ALREADY_REGISTERED') {
          setErrors((prev) => ({ ...prev, email: localized }));
          emailRef.current?.focus();
        }
        return;
      }

      router.replace(
        `/auth/verify?email=${encodeURIComponent(result.data.email)}&created=1`,
      );
    } catch {
      setFormError(t.auth.validation.unreachable);
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <AuthShell
      title={t.auth.registerTitle}
      subtitle={t.auth.registerSubtitle}
      footer={
        <div className="flex flex-wrap items-center justify-between gap-2">
          <span>{t.auth.alreadyRegistered}</span>
          <Link
            href="/auth/login"
            className="font-semibold text-[var(--musey-accent)] hover:text-[var(--musey-accent-hover)]"
          >
            {t.auth.signInLink}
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
            className="flex items-start gap-2 rounded-xl border border-[var(--musey-danger)] bg-[var(--musey-danger-soft)] px-3.5 py-3 text-xs font-medium leading-relaxed text-[var(--musey-danger)]"
          >
            <AlertCircle
              className="mt-0.5 h-4 w-4 shrink-0"
              aria-hidden="true"
            />
            <span>{formError}</span>
          </div>
        ) : null}

        <div className="flex flex-col gap-1.5">
          <label
            htmlFor="reg-email"
            className="text-sm font-medium text-[var(--musey-text-primary)]"
          >
            {t.auth.emailLabel}
          </label>
          <span
            id={emailHintId}
            className="text-xs text-[var(--musey-text-muted)]"
          >
            {t.auth.emailPrivateHint}
          </span>
          <input
            ref={emailRef}
            id="reg-email"
            name="email"
            type="email"
            value={email}
            onChange={(e) => {
              setEmail(e.target.value);
              if (errors.email) setErrors((prev) => ({ ...prev, email: null }));
            }}
            onBlur={() => {
              if (email.trim()) {
                setErrors((prev) => ({ ...prev, email: validateEmail(email) }));
              }
            }}
            autoComplete="email"
            spellCheck={false}
            enterKeyHint="next"
            required
            placeholder={t.auth.emailPlaceholder}
            aria-invalid={errors.email ? 'true' : 'false'}
            aria-describedby={
              [emailHintId, errors.email ? emailErrId : null]
                .filter(Boolean)
                .join(' ') || undefined
            }
            className="musey-input w-full rounded-xl border border-[var(--musey-border-strong)] bg-[var(--musey-bg-elevated)] px-3.5 text-[var(--musey-text-primary)] placeholder:text-[var(--musey-text-muted)] focus:border-[var(--musey-accent)]"
          />
          {errors.email ? (
            <p
              id={emailErrId}
              className="flex items-start gap-1.5 text-xs font-medium text-[var(--musey-danger)]"
            >
              <AlertCircle
                className="mt-0.5 h-3.5 w-3.5 shrink-0"
                aria-label={t.common.errorLabel}
              />
              <span>{errors.email}</span>
            </p>
          ) : null}
        </div>

        <div className="flex flex-col gap-1.5">
          <label
            htmlFor="reg-username"
            className="text-sm font-medium text-[var(--musey-text-primary)]"
          >
            {t.auth.usernameLabel}
          </label>
          <span
            id={usernameHintId}
            className="text-xs text-[var(--musey-text-muted)]"
          >
            {t.auth.usernameHint}
          </span>
          <div className="relative flex items-center">
            <span
              aria-hidden="true"
              className="pointer-events-none absolute left-3.5 font-mono text-sm text-[var(--musey-text-muted)]"
            >
              @
            </span>
            <input
              ref={usernameRef}
              id="reg-username"
              name="username"
              type="text"
              value={username}
              onChange={(e) => {
                setUsername(e.target.value);
                setUsernameStatus({ state: 'idle' });
                if (errors.username) {
                  setErrors((prev) => ({ ...prev, username: null }));
                }
              }}
              onBlur={() => {
                if (username.trim()) {
                  setErrors((prev) => ({
                    ...prev,
                    username: validateUsername(username),
                  }));
                }
              }}
              autoComplete="username"
              autoCorrect="off"
              autoCapitalize="none"
              spellCheck={false}
              enterKeyHint="next"
              minLength={3}
              maxLength={32}
              pattern="[A-Za-z0-9_]{3,32}"
              required
              placeholder={t.auth.usernamePlaceholder}
              aria-invalid={
                errors.username || usernameStatus.state === 'taken'
                  ? 'true'
                  : 'false'
              }
              aria-describedby={
                [usernameHintId, errors.username ? usernameErrId : null]
                  .filter(Boolean)
                  .join(' ') || undefined
              }
              className="musey-input w-full rounded-xl border border-[var(--musey-border-strong)] bg-[var(--musey-bg-elevated)] pr-10 pl-8 font-mono text-sm text-[var(--musey-text-primary)] placeholder:text-[var(--musey-text-muted)] focus:border-[var(--musey-accent)]"
            />
            {usernameStatus.state === 'checking' ? (
              <Loader2
                className="absolute right-3 h-4 w-4 animate-spin text-[var(--musey-text-muted)]"
                aria-hidden="true"
              />
            ) : null}
            {usernameStatus.state === 'available' ? (
              <CheckCircle2
                className="absolute right-3 h-4 w-4 text-[var(--musey-teal)]"
                aria-hidden="true"
              />
            ) : null}
          </div>

          <div aria-live="polite" className="min-h-4 text-xs">
            {errors.username ? (
              <p
                id={usernameErrId}
                className="flex items-start gap-1.5 font-medium text-[var(--musey-danger)]"
              >
                <AlertCircle
                  className="mt-0.5 h-3.5 w-3.5 shrink-0"
                  aria-label={t.common.errorLabel}
                />
                <span>{errors.username}</span>
              </p>
            ) : usernameStatus.state === 'available' &&
              usernameStatus.username ? (
              <p className="font-medium text-[var(--musey-teal)]">
                {formatText(t.auth.usernameAvailable, {
                  username: usernameStatus.username,
                })}
              </p>
            ) : usernameStatus.state === 'taken' ? (
              <p className="flex items-start gap-1.5 font-medium text-[var(--musey-danger)]">
                <AlertCircle
                  className="mt-0.5 h-3.5 w-3.5 shrink-0"
                  aria-label={t.common.errorLabel}
                />
                <span>{usernameStatus.message}</span>
              </p>
            ) : usernameStatus.state === 'error' ? (
              <p className="font-medium text-[var(--musey-amber)]">
                {usernameStatus.message}
              </p>
            ) : null}
          </div>
        </div>

        <div className="flex flex-col gap-1.5">
          <label
            htmlFor="reg-display-name"
            className="text-sm font-medium text-[var(--musey-text-primary)]"
          >
            {t.auth.displayNameLabel}
          </label>
          <span
            id={displayHintId}
            className="text-xs text-[var(--musey-text-muted)]"
          >
            {t.auth.displayNameHint}
          </span>
          <input
            ref={displayNameRef}
            id="reg-display-name"
            name="displayName"
            type="text"
            value={displayName}
            onChange={(e) => {
              setDisplayName(e.target.value);
              if (errors.displayName) {
                setErrors((prev) => ({ ...prev, displayName: null }));
              }
            }}
            onBlur={() => {
              if (displayName.trim()) {
                setErrors((prev) => ({
                  ...prev,
                  displayName: validateDisplayName(displayName),
                }));
              }
            }}
            autoComplete="name"
            enterKeyHint="next"
            maxLength={64}
            required
            placeholder={t.auth.displayNamePlaceholder}
            aria-invalid={errors.displayName ? 'true' : 'false'}
            aria-describedby={
              [displayHintId, errors.displayName ? displayErrId : null]
                .filter(Boolean)
                .join(' ') || undefined
            }
            className="musey-input w-full rounded-xl border border-[var(--musey-border-strong)] bg-[var(--musey-bg-elevated)] px-3.5 text-[var(--musey-text-primary)] placeholder:text-[var(--musey-text-muted)] focus:border-[var(--musey-accent)]"
          />
          {errors.displayName ? (
            <p
              id={displayErrId}
              className="flex items-start gap-1.5 text-xs font-medium text-[var(--musey-danger)]"
            >
              <AlertCircle
                className="mt-0.5 h-3.5 w-3.5 shrink-0"
                aria-label={t.common.errorLabel}
              />
              <span>{errors.displayName}</span>
            </p>
          ) : null}
        </div>

        <div className="flex flex-col gap-2">
          <PasswordInput
            ref={passwordRef}
            id="reg-password"
            name="password"
            label={t.auth.passwordLabel}
            value={password}
            onChange={(val) => {
              setPassword(val);
              if (errors.password) {
                setErrors((prev) => ({ ...prev, password: null }));
              }
            }}
            onBlur={() => {
              if (password) {
                setErrors((prev) => ({
                  ...prev,
                  password: validatePassword(password),
                }));
              }
            }}
            autoComplete="new-password"
            enterKeyHint="next"
            minLength={8}
            maxLength={128}
            hint={t.auth.registerPasswordHint}
            error={errors.password}
            placeholder={t.auth.registerPasswordPlaceholder}
          />
          <PasswordStrengthMeter
            password={password}
            context={{ email, username }}
          />
        </div>

        <PasswordInput
          ref={confirmPasswordRef}
          id="reg-confirm-password"
          name="confirmPassword"
          label={t.auth.confirmPasswordLabel}
          value={confirmPassword}
          onChange={(val) => {
            setConfirmPassword(val);
            if (errors.confirmPassword) {
              setErrors((prev) => ({ ...prev, confirmPassword: null }));
            }
          }}
          onBlur={() => {
            if (confirmPassword) {
              setErrors((prev) => ({
                ...prev,
                confirmPassword: validateConfirm(confirmPassword, password),
              }));
            }
          }}
          autoComplete="new-password"
          enterKeyHint="done"
          error={errors.confirmPassword}
          placeholder={t.auth.confirmPasswordPlaceholder}
        />

        <button
          type="submit"
          disabled={submitting}
          className="mt-2 inline-flex h-12 items-center justify-center rounded-xl bg-[var(--musey-accent)] px-4 text-sm font-semibold text-white transition-colors hover:bg-[var(--musey-accent-hover)] disabled:cursor-wait disabled:opacity-60"
        >
          {submitting ? t.auth.creatingAccount : t.auth.createAccount}
        </button>
      </form>
    </AuthShell>
  );
}

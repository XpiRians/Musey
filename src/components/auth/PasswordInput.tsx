'use client';

import { forwardRef, useId, useState } from 'react';
import { AlertCircle, Eye, EyeOff } from 'lucide-react';
import { useI18n } from '@/i18n/I18nProvider';

interface PasswordInputProps {
  id: string;
  name: string;
  label: string;
  value: string;
  onChange: (value: string) => void;
  onBlur?: () => void;
  autoComplete: 'current-password' | 'new-password';
  enterKeyHint?: 'next' | 'done';
  required?: boolean;
  minLength?: number;
  maxLength?: number;
  pattern?: string;
  hint?: React.ReactNode;
  error?: string | null;
  placeholder?: string;
}

export const PasswordInput = forwardRef<HTMLInputElement, PasswordInputProps>(
  function PasswordInput(
    {
      id,
      name,
      label,
      value,
      onChange,
      onBlur,
      autoComplete,
      enterKeyHint = 'done',
      required = true,
      minLength = 8,
      maxLength = 128,
      pattern,
      hint,
      error,
      placeholder,
    },
    ref,
  ) {
    const { t } = useI18n();
    const [visible, setVisible] = useState(false);
    const hintId = useId();
    const errorId = useId();
    const warningId = useId();

    const describedBy =
      [hint ? hintId : null, error ? errorId : null]
        .filter(Boolean)
        .join(' ') || undefined;

    return (
      <div className="flex flex-col gap-1.5">
        <div className="flex items-center justify-between gap-2">
          <label
            htmlFor={id}
            className="text-sm font-medium text-[var(--musey-text-primary)]"
          >
            {label}
          </label>
        </div>

        {hint ? (
          <div id={hintId} className="text-xs text-[var(--musey-text-muted)]">
            {hint}
          </div>
        ) : null}

        <div className="relative flex items-center">
          <input
            ref={ref}
            id={id}
            name={name}
            type={visible ? 'text' : 'password'}
            value={value}
            onChange={(e) => onChange(e.target.value)}
            onBlur={onBlur}
            autoComplete={autoComplete}
            enterKeyHint={enterKeyHint}
            required={required}
            minLength={minLength}
            maxLength={maxLength}
            pattern={pattern}
            placeholder={placeholder}
            aria-invalid={error ? 'true' : 'false'}
            aria-describedby={describedBy}
            className="musey-input w-full rounded-xl border border-[var(--musey-border-strong)] bg-[var(--musey-bg-elevated)] pr-12 pl-3.5 text-[var(--musey-text-primary)] placeholder:text-[var(--musey-text-muted)] focus:border-[var(--musey-accent)]"
          />

          <button
            type="button"
            onClick={() => setVisible((prev) => !prev)}
            aria-pressed={visible}
            aria-label={visible ? t.auth.hidePassword : t.auth.showPassword}
            aria-describedby={warningId}
            className="absolute right-1.5 inline-flex h-10 w-10 items-center justify-center rounded-lg text-[var(--musey-text-secondary)] hover:bg-[var(--musey-bg-hover)] hover:text-[var(--musey-text-primary)]"
          >
            {visible ? (
              <EyeOff className="h-4 w-4" aria-hidden="true" />
            ) : (
              <Eye className="h-4 w-4" aria-hidden="true" />
            )}
          </button>
          <span id={warningId} className="visually-hidden">
            {t.auth.passwordDisplayWarning}
          </span>
        </div>

        {error ? (
          <p
            id={errorId}
            className="flex items-start gap-1.5 text-xs font-medium text-[var(--musey-danger)]"
          >
            <AlertCircle
              className="mt-0.5 h-3.5 w-3.5 shrink-0"
              aria-label={t.common.errorLabel}
            />
            <span>{error}</span>
          </p>
        ) : null}
      </div>
    );
  },
);

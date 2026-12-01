'use client';

import { evaluatePasswordStrength, type PasswordContext } from '@/contracts';
import { useI18n } from '@/i18n/I18nProvider';
import type { TranslationDictionary } from '@/i18n/types';

interface PasswordStrengthMeterProps {
  password: string;
  context?: PasswordContext;
}

export function mapPasswordPolicyError(
  rawError: string | null,
  t: TranslationDictionary,
): string | null {
  if (!rawError) return null;
  const lower = rawError.toLowerCase();
  if (lower.includes('at least 8')) return t.auth.validation.passwordMinLength;
  if (lower.includes('at most 128')) return t.auth.validation.passwordMaxLength;
  if (lower.includes('only spaces')) return t.auth.validation.passwordOnlySpaces;
  if (lower.includes('too common') || lower.includes('breaches')) {
    return t.auth.validation.passwordCommon;
  }
  if (lower.includes('repeating')) return t.auth.validation.passwordRepeated;
  if (lower.includes('sequential') || lower.includes('keyboard')) {
    return t.auth.validation.passwordSequential;
  }
  if (lower.includes('username')) {
    return t.auth.validation.passwordMatchesUsername;
  }
  if (lower.includes('email')) return t.auth.validation.passwordMatchesEmail;
  return rawError;
}

export function PasswordStrengthMeter({
  password,
  context,
}: PasswordStrengthMeterProps) {
  const { t } = useI18n();
  const result = evaluatePasswordStrength(password, context);

  const label =
    result.score === 0
      ? t.auth.strengthLabels.empty
      : result.score === 1
        ? t.auth.strengthLabels.weak
        : result.score === 2
          ? t.auth.strengthLabels.fair
          : result.score === 3
            ? t.auth.strengthLabels.good
            : t.auth.strengthLabels.strong;

  const tip =
    result.score === 0
      ? t.auth.strengthTips.empty
      : result.score === 1
        ? (mapPasswordPolicyError(result.error, t) ?? t.auth.strengthTips.empty)
        : result.score === 2
          ? t.auth.strengthTips.fair
          : result.score === 3
            ? t.auth.strengthTips.good
            : t.auth.strengthTips.strong;

  const toneColor =
    result.score === 1
      ? 'var(--musey-danger)'
      : result.score === 2
        ? 'var(--musey-amber)'
        : result.score === 3
          ? 'var(--musey-accent)'
          : result.score === 4
            ? 'var(--musey-teal)'
            : 'var(--musey-border-strong)';

  return (
    <div className="space-y-1.5 pt-0.5">
      <div className="flex items-center justify-between gap-2 text-xs">
        <span className="text-[var(--musey-text-muted)]">
          {t.auth.strengthTitle}
        </span>
        <span
          className="font-medium"
          style={{
            color:
              result.score === 0 ? 'var(--musey-text-muted)' : toneColor,
          }}
        >
          {label}
        </span>
      </div>

      <div
        role="meter"
        aria-label={t.auth.strengthTitle}
        aria-valuemin={0}
        aria-valuemax={4}
        aria-valuenow={result.score}
        aria-valuetext={label}
        className="grid grid-cols-4 gap-1.5"
      >
        {[1, 2, 3, 4].map((segment) => {
          const active = result.score >= segment;
          return (
            <span
              key={segment}
              aria-hidden="true"
              className="h-1.5 rounded-full transition-colors"
              style={{
                backgroundColor: active
                  ? toneColor
                  : 'var(--musey-border-strong)',
              }}
            />
          );
        })}
      </div>

      <p className="text-[11px] leading-snug text-[var(--musey-text-muted)]">
        {tip}
      </p>
    </div>
  );
}

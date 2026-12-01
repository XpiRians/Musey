import type { ApiErrorCode, Locale } from '@/contracts';
import { en } from './en';
import { ru } from './ru';
import type { TranslationDictionary } from './types';

export const SUPPORTED_LOCALES: readonly Locale[] = ['en', 'ru'] as const;
export const LOCALE_COOKIE_NAME = 'musey-locale';
export const LOCALE_STORAGE_KEY = 'musey-locale';

const DICTIONARIES: Record<Locale, TranslationDictionary> = {
  en,
  ru,
};

export function normalizeLocale(value: string | null | undefined): Locale | null {
  if (!value) return null;
  const lower = value.trim().toLowerCase();
  if (lower === 'ru' || lower.startsWith('ru-')) return 'ru';
  if (lower === 'en' || lower.startsWith('en-')) return 'en';
  return null;
}

export function detectLocaleFromAcceptLanguage(
  headerValue: string | null | undefined,
): Locale {
  if (!headerValue) return 'en';
  const parts = headerValue.split(',');
  for (const part of parts) {
    const tag = part.split(';')[0]?.trim();
    const normalized = normalizeLocale(tag);
    if (normalized) return normalized;
  }
  return 'en';
}

export function getDictionary(locale: Locale): TranslationDictionary {
  return DICTIONARIES[locale] ?? DICTIONARIES.en;
}

export function formatText(
  template: string,
  vars?: Record<string, string | number>,
): string {
  if (!vars) return template;
  return template.replace(/\{\{(\w+)\}\}/g, (_, key: string) =>
    key in vars ? String(vars[key]) : '',
  );
}

export function translateApiError(
  locale: Locale,
  code?: ApiErrorCode | string,
  fallbackMessage?: string,
): string {
  const dict = getDictionary(locale);
  if (code && code in dict.apiErrors) {
    const mapped = dict.apiErrors[code as ApiErrorCode];
    if (mapped) return mapped;
  }
  return fallbackMessage || dict.apiErrors.fallback;
}

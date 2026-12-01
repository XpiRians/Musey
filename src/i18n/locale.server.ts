import { cookies, headers } from 'next/headers';
import type { Locale } from '@/contracts';
import {
  detectLocaleFromAcceptLanguage,
  LOCALE_COOKIE_NAME,
  normalizeLocale,
} from './index';

export async function resolveServerLocale(
  profileLocale?: Locale | null,
): Promise<Locale> {
  if (profileLocale === 'ru' || profileLocale === 'en') {
    return profileLocale;
  }

  const cookieStore = await cookies();
  const cookieLocale = normalizeLocale(cookieStore.get(LOCALE_COOKIE_NAME)?.value);
  if (cookieLocale) {
    return cookieLocale;
  }

  const headerStore = await headers();
  return detectLocaleFromAcceptLanguage(headerStore.get('accept-language'));
}

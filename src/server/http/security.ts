import { apiError } from './response';
import { getAppMetadata } from '@/server/env';

/**
 * Enforces same-origin validation for browser cookie-authenticated mutations.
 * Native clients (Android / Windows) authenticate via explicit Authorization: Bearer JWT
 * headers and do not rely on ambient browser cookies.
 */
export function verifySameOriginRequest(request: Request) {
  const authHeader = request.headers.get('authorization');
  if (authHeader?.toLowerCase().startsWith('bearer ')) {
    return null;
  }

  const originHeader = request.headers.get('origin');
  if (!originHeader) {
    // Non-browser API clients without Origin header are allowed when no ambient cross-site origin exists,
    // while browsers always attach Origin on cross-origin/fetch POST/PATCH/DELETE requests.
    const secFetchSite = request.headers.get('sec-fetch-site')?.toLowerCase();
    if (secFetchSite && secFetchSite !== 'same-origin' && secFetchSite !== 'none') {
      return apiError('FORBIDDEN', 'Cross-site state mutation rejected.');
    }
    return null;
  }

  const expectedOrigins = new Set<string>();

  try {
    const reqUrl = new URL(request.url);
    expectedOrigins.add(reqUrl.origin);
  } catch {
    // Ignore malformed request URL.
  }

  try {
    expectedOrigins.add(new URL(getAppMetadata().url).origin);
  } catch {
    // Ignore malformed fallback URL.
  }

  const host = request.headers.get('x-forwarded-host') ?? request.headers.get('host');
  if (host && /^[A-Za-z0-9.\-:]+$/.test(host)) {
    const proto = request.headers.get('x-forwarded-proto') === 'https' ? 'https' : 'http';
    expectedOrigins.add(`${proto}://${host}`);
  }

  if (!expectedOrigins.has(originHeader)) {
    return apiError('FORBIDDEN', 'Invalid request origin.');
  }

  return null;
}

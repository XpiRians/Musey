import { getAppMetadata } from '@/server/env';

export function sanitizeRedirectPath(
  candidate: string | null | undefined,
  fallback = '/',
): string {
  if (!candidate) {
    return fallback;
  }

  const trimmed = candidate.trim();
  if (
    !trimmed.startsWith('/') ||
    trimmed.startsWith('//') ||
    trimmed.startsWith('/\\') ||
    trimmed.includes('\r') ||
    trimmed.includes('\n')
  ) {
    return fallback;
  }

  return trimmed;
}

export function resolveRequestOrigin(request: Request): string {
  const configuredUrl = getAppMetadata().url;

  try {
    const reqUrl = new URL(request.url);
    const forwardedHost = request.headers.get('x-forwarded-host')?.trim();
    const forwardedProto = request.headers.get('x-forwarded-proto')?.trim();

    if (forwardedHost && /^[A-Za-z0-9.\-:]+$/.test(forwardedHost)) {
      const proto = forwardedProto === 'https' ? 'https' : 'http';
      return `${proto}://${forwardedHost}`;
    }

    if (reqUrl.origin && reqUrl.origin !== 'null') {
      return reqUrl.origin;
    }
  } catch {
    // Fall back to configured app URL.
  }

  return configuredUrl;
}

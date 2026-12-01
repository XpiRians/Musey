import { NextResponse } from 'next/server';
import { apiError } from './response';

interface RateLimitBucket {
  count: number;
  resetAt: number;
}

const buckets = new Map<string, RateLimitBucket>();

function extractClientIp(request: Request): string {
  const forwarded = request.headers.get('x-forwarded-for');
  if (forwarded) {
    return forwarded.split(',')[0]?.trim() || 'unknown';
  }
  return request.headers.get('x-real-ip')?.trim() || 'local';
}

/**
 * Per-instance sliding-window rate guard for auth endpoints.
 * Production deployments across multiple serverless nodes should pair this
 * with an external store (e.g., Redis / Upstash / Cloudflare WAF).
 */
export function enforceRateLimit(
  request: Request,
  bucketKey: string,
  limit: number,
  windowMs: number,
): NextResponse | null {
  const now = Date.now();
  const key = `${bucketKey}:${extractClientIp(request)}`;

  if (buckets.size > 5000) {
    for (const [k, entry] of buckets) {
      if (entry.resetAt <= now) {
        buckets.delete(k);
      }
    }
  }

  const current = buckets.get(key);
  if (!current || current.resetAt <= now) {
    buckets.set(key, { count: 1, resetAt: now + windowMs });
    return null;
  }

  if (current.count >= limit) {
    const retrySeconds = Math.max(1, Math.ceil((current.resetAt - now) / 1000));
    const response = apiError(
      'RATE_LIMITED',
      `Too many requests. Try again in ${retrySeconds} seconds.`,
      { retryAfterSeconds: retrySeconds },
    );
    response.headers.set('Retry-After', String(retrySeconds));
    return response;
  }

  current.count += 1;
  return null;
}

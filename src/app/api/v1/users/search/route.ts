import { enforceRateLimit } from '@/server/http/rate-limit';
import { apiError, apiOk } from '@/server/http/response';
import { searchUsersByUsername } from '@/server/services/discovery.service';
import { getAuthenticatedContext } from '@/server/supabase/client';

export const dynamic = 'force-dynamic';

export async function GET(request: Request) {
  const ipRateError = enforceRateLimit(request, 'users:search:ip', 60, 60_000);
  if (ipRateError) return ipRateError;

  const auth = await getAuthenticatedContext(request, { allowUnverified: false });
  if (!auth) {
    return apiError('UNAUTHORIZED', 'Authentication required.');
  }

  const userRateError = enforceRateLimit(
    request,
    `users:search:uid:${auth.user.id}`,
    30,
    60_000,
  );
  if (userRateError) return userRateError;

  const url = new URL(request.url);
  const query = url.searchParams.get('q') ?? '';
  const rawLimit = Number.parseInt(url.searchParams.get('limit') ?? '15', 10);
  const limit = Number.isFinite(rawLimit) ? rawLimit : 15;

  const result = await searchUsersByUsername(auth.supabase, query, limit);
  if (!result.ok) {
    return apiError(result.code, result.message, result.details);
  }

  return apiOk(result.data);
}

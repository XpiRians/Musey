import { apiError, apiOk } from '@/server/http/response';
import { enforceRateLimit } from '@/server/http/rate-limit';
import { getStorageUsageStats } from '@/server/services/attachment.service';
import { getAuthenticatedContext } from '@/server/supabase/client';

export const dynamic = 'force-dynamic';

export async function GET(request: Request) {
  const auth = await getAuthenticatedContext(request, { allowUnverified: false });
  if (!auth) {
    return apiError('UNAUTHORIZED', 'Authentication required.');
  }

  const rateError = enforceRateLimit(
    request,
    `storage:quota:${auth.user.id}`,
    30,
    60_000,
  );
  if (rateError) return rateError;

  const result = await getStorageUsageStats(auth.supabase);
  if (!result.ok) {
    return apiError(result.code, result.message);
  }

  return apiOk(result.data);
}

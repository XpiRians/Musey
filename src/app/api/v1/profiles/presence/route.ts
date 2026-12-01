import { enforceRateLimit } from '@/server/http/rate-limit';
import { apiError, apiOk } from '@/server/http/response';
import { verifySameOriginRequest } from '@/server/http/security';
import { touchMyLastSeen } from '@/server/services/privacy.service';
import { getAuthenticatedContext } from '@/server/supabase/client';

export const dynamic = 'force-dynamic';

export async function POST(request: Request) {
  const csrfError = verifySameOriginRequest(request);
  if (csrfError) return csrfError;

  const auth = await getAuthenticatedContext(request, { allowUnverified: false });
  if (!auth) return apiError('UNAUTHORIZED', 'Authentication required.');

  const rateError = enforceRateLimit(
    request,
    `profiles:presence:${auth.user.id}`,
    30,
    60_000,
  );
  if (rateError) return rateError;

  await touchMyLastSeen(auth.supabase);
  return apiOk({ updated: true });
}

import { enforceRateLimit } from '@/server/http/rate-limit';
import { apiError, apiOk } from '@/server/http/response';
import { verifySameOriginRequest } from '@/server/http/security';
import { deleteOwnAccount } from '@/server/services/account.service';
import { getAuthenticatedContext } from '@/server/supabase/client';

export const dynamic = 'force-dynamic';

export async function DELETE(request: Request) {
  const csrfError = verifySameOriginRequest(request);
  if (csrfError) return csrfError;

  const auth = await getAuthenticatedContext(request, { allowUnverified: false });
  if (!auth) {
    return apiError('UNAUTHORIZED', 'Authentication required.');
  }

  const rateError = enforceRateLimit(
    request,
    `account:delete:${auth.user.id}`,
    5,
    60_000,
  );
  if (rateError) return rateError;

  const result = await deleteOwnAccount(auth.supabase, auth.user.id);
  if (!result.ok) {
    return apiError(result.code, result.message);
  }

  return apiOk(result.data);
}

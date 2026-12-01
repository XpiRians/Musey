import { z } from 'zod';
import { enforceRateLimit } from '@/server/http/rate-limit';
import { apiError, apiOk } from '@/server/http/response';
import { verifySameOriginRequest } from '@/server/http/security';
import { unblockUser } from '@/server/services/block.service';
import { getAuthenticatedContext } from '@/server/supabase/client';

export const dynamic = 'force-dynamic';

const uuidSchema = z.string().uuid();

export async function DELETE(
  request: Request,
  context: { params: Promise<{ userId: string }> },
) {
  const csrfError = verifySameOriginRequest(request);
  if (csrfError) return csrfError;

  const auth = await getAuthenticatedContext(request, { allowUnverified: false });
  if (!auth) {
    return apiError('UNAUTHORIZED', 'Authentication required.');
  }

  const rateError = enforceRateLimit(
    request,
    `blocks:remove:${auth.user.id}`,
    30,
    60_000,
  );
  if (rateError) return rateError;

  const { userId } = await context.params;
  if (!uuidSchema.safeParse(userId).success) {
    return apiError('VALIDATION_ERROR', 'Invalid user ID.');
  }

  const result = await unblockUser(auth.supabase, auth.user.id, userId);
  if (!result.ok) {
    return apiError(result.code, result.message);
  }

  return apiOk(result.data);
}

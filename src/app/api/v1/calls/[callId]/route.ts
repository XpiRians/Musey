import { z } from 'zod';
import { parseJsonBody } from '@/server/http/parse-json';
import { enforceRateLimit } from '@/server/http/rate-limit';
import { apiError, apiOk } from '@/server/http/response';
import { verifySameOriginRequest } from '@/server/http/security';
import { updateCallSessionStatus } from '@/server/services/call.service';
import { getAuthenticatedContext } from '@/server/supabase/client';
import { updateCallActionSchema } from '@/server/validation/auth.schemas';

export const dynamic = 'force-dynamic';

const uuidSchema = z.string().uuid();

export async function PATCH(
  request: Request,
  context: { params: Promise<{ callId: string }> },
) {
  const csrfError = verifySameOriginRequest(request);
  if (csrfError) return csrfError;

  const auth = await getAuthenticatedContext(request, { allowUnverified: false });
  if (!auth) {
    return apiError('UNAUTHORIZED', 'Authentication required.');
  }

  const { callId } = await context.params;
  if (!uuidSchema.safeParse(callId).success) {
    return apiError('VALIDATION_ERROR', 'Invalid call ID.');
  }

  const rateError = enforceRateLimit(
    request,
    `calls:update:${auth.user.id}`,
    40,
    60_000,
  );
  if (rateError) return rateError;

  const parsed = await parseJsonBody(request, updateCallActionSchema);
  if (!parsed.ok) return parsed.response;

  const result = await updateCallSessionStatus(
    auth.supabase,
    callId,
    auth.user.id,
    parsed.data.action,
    parsed.data.endReason,
  );
  if (!result.ok) {
    return apiError(result.code, result.message);
  }

  return apiOk(result.data);
}

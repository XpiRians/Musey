import { parseJsonBody } from '@/server/http/parse-json';
import { enforceRateLimit } from '@/server/http/rate-limit';
import { apiError, apiOk } from '@/server/http/response';
import { verifySameOriginRequest } from '@/server/http/security';
import { openOrCreateDirectConversation } from '@/server/services/messaging.service';
import { getAuthenticatedContext } from '@/server/supabase/client';
import { createDirectConversationSchema } from '@/server/validation/auth.schemas';

export async function POST(request: Request) {
  const csrfError = verifySameOriginRequest(request);
  if (csrfError) return csrfError;

  const auth = await getAuthenticatedContext(request, { allowUnverified: false });
  if (!auth) {
    return apiError('UNAUTHORIZED', 'Authentication required.');
  }

  const rateError = enforceRateLimit(
    request,
    `conversations:direct:${auth.user.id}`,
    30,
    60_000,
  );
  if (rateError) return rateError;

  const json = await parseJsonBody(request);
  if (!json.ok) return json.response;

  const parsed = createDirectConversationSchema.safeParse(json.data);
  if (!parsed.success) {
    return apiError(
      'VALIDATION_ERROR',
      parsed.error.issues[0]?.message || 'Invalid target user.',
      parsed.error.flatten().fieldErrors,
    );
  }

  const result = await openOrCreateDirectConversation(
    auth.supabase,
    auth.user.id,
    parsed.data.targetUserId,
  );
  if (!result.ok) {
    return apiError(result.code, result.message, result.details);
  }

  return apiOk(result.data, undefined, 200);
}

import { z } from 'zod';
import { parseJsonBody } from '@/server/http/parse-json';
import { enforceRateLimit } from '@/server/http/rate-limit';
import { apiError, apiOk } from '@/server/http/response';
import { verifySameOriginRequest } from '@/server/http/security';
import { pinConversationMessage } from '@/server/services/messaging.service';
import { getAuthenticatedContext } from '@/server/supabase/client';
import { pinMessageSchema } from '@/server/validation/auth.schemas';

export const dynamic = 'force-dynamic';

const uuidSchema = z.string().uuid();

export async function POST(
  request: Request,
  context: { params: Promise<{ id: string }> },
) {
  const csrfError = verifySameOriginRequest(request);
  if (csrfError) return csrfError;

  const auth = await getAuthenticatedContext(request, { allowUnverified: false });
  if (!auth) {
    return apiError('UNAUTHORIZED', 'Authentication required.');
  }

  const rateError = enforceRateLimit(
    request,
    `conversations:pin:${auth.user.id}`,
    30,
    60_000,
  );
  if (rateError) return rateError;

  const { id } = await context.params;
  if (!uuidSchema.safeParse(id).success) {
    return apiError('VALIDATION_ERROR', 'Invalid conversation ID.');
  }

  const json = await parseJsonBody(request);
  if (!json.ok) return json.response;

  const parsed = pinMessageSchema.safeParse(json.data);
  if (!parsed.success) {
    return apiError('VALIDATION_ERROR', 'Invalid pin payload.');
  }

  const result = await pinConversationMessage(
    auth.supabase,
    id,
    parsed.data.messageId,
  );
  if (!result.ok) {
    return apiError(result.code, result.message);
  }

  return apiOk(result.data);
}

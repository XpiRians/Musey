import { z } from 'zod';
import { enforceRateLimit } from '@/server/http/rate-limit';
import { apiError, apiOk } from '@/server/http/response';
import { verifySameOriginRequest } from '@/server/http/security';
import { markConversationDelivered } from '@/server/services/messaging.service';
import { getAuthenticatedContext } from '@/server/supabase/client';
import { markConversationReadSchema } from '@/server/validation/auth.schemas';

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
    `messages:delivered:${auth.user.id}`,
    120,
    60_000,
  );
  if (rateError) return rateError;

  const { id } = await context.params;
  if (!uuidSchema.safeParse(id).success) {
    return apiError('VALIDATION_ERROR', 'Invalid conversation ID.');
  }

  let deliveredUntil: string | undefined;
  const rawBody = await request.text();
  if (rawBody.trim().length > 0) {
    let parsedJson: unknown;
    try {
      parsedJson = JSON.parse(rawBody);
    } catch {
      return apiError('BAD_REQUEST', 'Request body must be valid JSON.');
    }
    const parsed = markConversationReadSchema.safeParse(parsedJson);
    if (!parsed.success) {
      return apiError('VALIDATION_ERROR', 'Invalid delivery timestamp.');
    }
    deliveredUntil = parsed.data.readUntil;
  }

  const result = await markConversationDelivered(auth.supabase, id, deliveredUntil);
  return apiOk(result.data);
}

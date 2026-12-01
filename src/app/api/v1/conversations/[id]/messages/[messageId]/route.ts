import { z } from 'zod';
import { parseJsonBody } from '@/server/http/parse-json';
import { enforceRateLimit } from '@/server/http/rate-limit';
import { apiError, apiOk } from '@/server/http/response';
import { verifySameOriginRequest } from '@/server/http/security';
import {
  editOwnMessage,
  getConversationMessageById,
  softDeleteOwnMessage,
} from '@/server/services/messaging.service';
import { getAuthenticatedContext } from '@/server/supabase/client';
import { editMessageSchema } from '@/server/validation/auth.schemas';

export const dynamic = 'force-dynamic';

const uuidSchema = z.string().uuid();

export async function GET(
  request: Request,
  context: { params: Promise<{ id: string; messageId: string }> },
) {
  const auth = await getAuthenticatedContext(request, { allowUnverified: false });
  if (!auth) {
    return apiError('UNAUTHORIZED', 'Authentication required.');
  }

  const { id, messageId } = await context.params;
  if (!uuidSchema.safeParse(id).success || !uuidSchema.safeParse(messageId).success) {
    return apiError('VALIDATION_ERROR', 'Invalid conversation or message ID.');
  }

  const result = await getConversationMessageById(
    auth.supabase,
    id,
    messageId,
    auth.user.id,
  );
  if (!result.ok) {
    return apiError(result.code, result.message);
  }

  return apiOk(result.data);
}

export async function PATCH(
  request: Request,
  context: { params: Promise<{ id: string; messageId: string }> },
) {
  const csrfError = verifySameOriginRequest(request);
  if (csrfError) return csrfError;

  const auth = await getAuthenticatedContext(request, { allowUnverified: false });
  if (!auth) {
    return apiError('UNAUTHORIZED', 'Authentication required.');
  }

  const rateError = enforceRateLimit(
    request,
    `messages:edit:${auth.user.id}`,
    60,
    60_000,
  );
  if (rateError) return rateError;

  const { id, messageId } = await context.params;
  if (!uuidSchema.safeParse(id).success || !uuidSchema.safeParse(messageId).success) {
    return apiError('VALIDATION_ERROR', 'Invalid conversation or message ID.');
  }

  const json = await parseJsonBody(request);
  if (!json.ok) return json.response;

  const parsed = editMessageSchema.safeParse(json.data);
  if (!parsed.success) {
    return apiError(
      'VALIDATION_ERROR',
      parsed.error.issues[0]?.message || 'Invalid edit payload.',
    );
  }

  const result = await editOwnMessage(
    auth.supabase,
    id,
    messageId,
    auth.user.id,
    parsed.data.body,
  );
  if (!result.ok) {
    return apiError(result.code, result.message);
  }

  return apiOk(result.data);
}

export async function DELETE(
  request: Request,
  context: { params: Promise<{ id: string; messageId: string }> },
) {
  const csrfError = verifySameOriginRequest(request);
  if (csrfError) return csrfError;

  const auth = await getAuthenticatedContext(request, { allowUnverified: false });
  if (!auth) {
    return apiError('UNAUTHORIZED', 'Authentication required.');
  }

  const rateError = enforceRateLimit(
    request,
    `messages:delete:${auth.user.id}`,
    60,
    60_000,
  );
  if (rateError) return rateError;

  const { id, messageId } = await context.params;
  if (!uuidSchema.safeParse(id).success || !uuidSchema.safeParse(messageId).success) {
    return apiError('VALIDATION_ERROR', 'Invalid conversation or message ID.');
  }

  const result = await softDeleteOwnMessage(
    auth.supabase,
    id,
    messageId,
    auth.user.id,
  );
  if (!result.ok) {
    return apiError(result.code, result.message);
  }

  return apiOk(result.data);
}

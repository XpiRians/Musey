import { z } from 'zod';
import { parseJsonBody } from '@/server/http/parse-json';
import { enforceRateLimit } from '@/server/http/rate-limit';
import { apiError, apiOk } from '@/server/http/response';
import { verifySameOriginRequest } from '@/server/http/security';
import {
  deleteConversationTopic,
  updateConversationTopic,
} from '@/server/services/community.service';
import { getAuthenticatedContext } from '@/server/supabase/client';
import { updateTopicSchema } from '@/server/validation/auth.schemas';

export const dynamic = 'force-dynamic';

const uuidSchema = z.string().uuid();

export async function PATCH(
  request: Request,
  context: { params: Promise<{ id: string; topicId: string }> },
) {
  const csrfError = verifySameOriginRequest(request);
  if (csrfError) return csrfError;

  const auth = await getAuthenticatedContext(request, { allowUnverified: false });
  if (!auth) return apiError('UNAUTHORIZED', 'Authentication required.');

  const { id, topicId } = await context.params;
  if (!uuidSchema.safeParse(id).success || !uuidSchema.safeParse(topicId).success) {
    return apiError('VALIDATION_ERROR', 'Invalid conversation or topic ID.');
  }

  const rateError = enforceRateLimit(request, `community:topic:patch:${auth.user.id}`, 40, 60_000);
  if (rateError) return rateError;

  const parsed = await parseJsonBody(request, updateTopicSchema);
  if (!parsed.ok) return parsed.response;

  const res = await updateConversationTopic(
    auth.supabase,
    id,
    topicId,
    auth.user.id,
    parsed.data,
  );
  if (!res.ok) return apiError(res.code, res.message);
  return apiOk(res.data);
}

export async function DELETE(
  request: Request,
  context: { params: Promise<{ id: string; topicId: string }> },
) {
  const csrfError = verifySameOriginRequest(request);
  if (csrfError) return csrfError;

  const auth = await getAuthenticatedContext(request, { allowUnverified: false });
  if (!auth) return apiError('UNAUTHORIZED', 'Authentication required.');

  const { id, topicId } = await context.params;
  if (!uuidSchema.safeParse(id).success || !uuidSchema.safeParse(topicId).success) {
    return apiError('VALIDATION_ERROR', 'Invalid conversation or topic ID.');
  }

  const res = await deleteConversationTopic(auth.supabase, id, topicId);
  if (!res.ok) return apiError(res.code, res.message);
  return apiOk(res.data);
}

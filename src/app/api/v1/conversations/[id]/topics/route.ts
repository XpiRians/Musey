import { z } from 'zod';
import { parseJsonBody } from '@/server/http/parse-json';
import { enforceRateLimit } from '@/server/http/rate-limit';
import { apiError, apiOk } from '@/server/http/response';
import { verifySameOriginRequest } from '@/server/http/security';
import {
  createConversationTopic,
  listConversationTopics,
} from '@/server/services/community.service';
import { getAuthenticatedContext } from '@/server/supabase/client';
import { createTopicSchema } from '@/server/validation/auth.schemas';

export const dynamic = 'force-dynamic';

const uuidSchema = z.string().uuid();

export async function GET(
  request: Request,
  context: { params: Promise<{ id: string }> },
) {
  const auth = await getAuthenticatedContext(request, { allowUnverified: false });
  if (!auth) return apiError('UNAUTHORIZED', 'Authentication required.');

  const { id } = await context.params;
  if (!uuidSchema.safeParse(id).success) {
    return apiError('VALIDATION_ERROR', 'Invalid conversation ID.');
  }

  const res = await listConversationTopics(auth.supabase, id, auth.user.id);
  return apiOk(res.data);
}

export async function POST(
  request: Request,
  context: { params: Promise<{ id: string }> },
) {
  const csrfError = verifySameOriginRequest(request);
  if (csrfError) return csrfError;

  const auth = await getAuthenticatedContext(request, { allowUnverified: false });
  if (!auth) return apiError('UNAUTHORIZED', 'Authentication required.');

  const { id } = await context.params;
  if (!uuidSchema.safeParse(id).success) {
    return apiError('VALIDATION_ERROR', 'Invalid conversation ID.');
  }

  const rateError = enforceRateLimit(request, `community:topic:create:${auth.user.id}`, 20, 60_000);
  if (rateError) return rateError;

  const parsed = await parseJsonBody(request, createTopicSchema);
  if (!parsed.ok) return parsed.response;

  const res = await createConversationTopic(auth.supabase, id, auth.user.id, parsed.data);
  if (!res.ok) return apiError(res.code, res.message);
  return apiOk(res.data, undefined, 201);
}

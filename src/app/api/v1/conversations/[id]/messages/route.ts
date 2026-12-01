import { z } from 'zod';
import { parseJsonBody } from '@/server/http/parse-json';
import { enforceRateLimit } from '@/server/http/rate-limit';
import { apiError, apiOk } from '@/server/http/response';
import { verifySameOriginRequest } from '@/server/http/security';
import {
  listConversationMessages,
  sendMessage,
} from '@/server/services/messaging.service';
import { getAuthenticatedContext } from '@/server/supabase/client';
import { sendMessageSchema } from '@/server/validation/auth.schemas';

export const dynamic = 'force-dynamic';

const uuidSchema = z.string().uuid();

export async function GET(
  request: Request,
  context: { params: Promise<{ id: string }> },
) {
  const auth = await getAuthenticatedContext(request, { allowUnverified: false });
  if (!auth) {
    return apiError('UNAUTHORIZED', 'Authentication required.');
  }

  const { id } = await context.params;
  if (!uuidSchema.safeParse(id).success) {
    return apiError('VALIDATION_ERROR', 'Invalid conversation ID.');
  }

  const url = new URL(request.url);
  const before = url.searchParams.get('before');
  const after = url.searchParams.get('after');
  const topicId = url.searchParams.get('topicId');
  const threadRootMessageId = url.searchParams.get('threadRootMessageId');
  const searchQuery = url.searchParams.get('q');
  const rawLimit = Number.parseInt(url.searchParams.get('limit') ?? '30', 10);
  const limit = Number.isFinite(rawLimit) ? rawLimit : 30;

  if (topicId && !uuidSchema.safeParse(topicId).success) {
    return apiError('VALIDATION_ERROR', 'Invalid topicId.');
  }
  if (threadRootMessageId && !uuidSchema.safeParse(threadRootMessageId).success) {
    return apiError('VALIDATION_ERROR', 'Invalid threadRootMessageId.');
  }

  const result = await listConversationMessages(
    auth.supabase,
    id,
    before,
    limit,
    after,
    {
      callerId: auth.user.id,
      topicId,
      threadRootMessageId,
      searchQuery,
    },
  );
  if (!result.ok) {
    return apiError(result.code, result.message, result.details);
  }

  return apiOk(result.data, result.meta);
}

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
    `messages:send:${auth.user.id}`,
    60,
    60_000,
  );
  if (rateError) return rateError;

  const { id } = await context.params;
  if (!uuidSchema.safeParse(id).success) {
    return apiError('VALIDATION_ERROR', 'Invalid conversation ID.');
  }

  const json = await parseJsonBody(request);
  if (!json.ok) return json.response;

  const parsed = sendMessageSchema.safeParse(json.data);
  if (!parsed.success) {
    return apiError(
      'VALIDATION_ERROR',
      parsed.error.issues[0]?.message || 'Invalid message payload.',
      parsed.error.flatten().fieldErrors,
    );
  }

  const result = await sendMessage(auth.supabase, id, auth.user.id, {
    body: parsed.data.body,
    kind: parsed.data.kind,
    attachmentIds: parsed.data.attachmentIds,
    replyToId: parsed.data.replyToId,
    forwardedFromMessageId: parsed.data.forwardedFromMessageId,
    forwardedFromUserId: parsed.data.forwardedFromUserId,
    topicId: parsed.data.topicId,
    mentions: parsed.data.mentions,
    linkedChannelMessageId: parsed.data.linkedChannelMessageId,
    threadRootMessageId: parsed.data.threadRootMessageId,
    clientNonce: parsed.data.clientNonce,
  });
  if (!result.ok) {
    return apiError(result.code, result.message, result.details);
  }

  return apiOk(result.data, undefined, 201);
}

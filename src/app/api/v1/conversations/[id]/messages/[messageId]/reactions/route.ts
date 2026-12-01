import { z } from 'zod';
import { parseJsonBody } from '@/server/http/parse-json';
import { enforceRateLimit } from '@/server/http/rate-limit';
import { apiError, apiOk } from '@/server/http/response';
import { verifySameOriginRequest } from '@/server/http/security';
import { toggleMessageReaction } from '@/server/services/community.service';
import { getAuthenticatedContext } from '@/server/supabase/client';
import { toggleReactionSchema } from '@/server/validation/auth.schemas';

export const dynamic = 'force-dynamic';

const uuidSchema = z.string().uuid();

export async function POST(
  request: Request,
  context: { params: Promise<{ id: string; messageId: string }> },
) {
  const csrfError = verifySameOriginRequest(request);
  if (csrfError) return csrfError;

  const auth = await getAuthenticatedContext(request, { allowUnverified: false });
  if (!auth) return apiError('UNAUTHORIZED', 'Authentication required.');

  const { id, messageId } = await context.params;
  if (!uuidSchema.safeParse(id).success || !uuidSchema.safeParse(messageId).success) {
    return apiError('VALIDATION_ERROR', 'Invalid conversation or message ID.');
  }

  const rateError = enforceRateLimit(request, `messages:react:${auth.user.id}`, 80, 60_000);
  if (rateError) return rateError;

  const parsed = await parseJsonBody(request, toggleReactionSchema);
  if (!parsed.ok) return parsed.response;

  const res = await toggleMessageReaction(
    auth.supabase,
    messageId,
    auth.user.id,
    parsed.data.emoji,
  );
  if (!res.ok) return apiError(res.code, res.message);
  return apiOk(res.data);
}

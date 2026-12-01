import { z } from 'zod';
import { parseJsonBody } from '@/server/http/parse-json';
import { enforceRateLimit } from '@/server/http/rate-limit';
import { apiError, apiOk } from '@/server/http/response';
import { verifySameOriginRequest } from '@/server/http/security';
import {
  joinByInviteCode,
  joinPublicCommunity,
} from '@/server/services/community.service';
import { getAuthenticatedContext } from '@/server/supabase/client';

export const dynamic = 'force-dynamic';

const joinSchema = z
  .object({
    conversationId: z.string().uuid().optional(),
    code: z.string().trim().min(4).max(64).optional(),
  })
  .refine((d) => Boolean(d.conversationId || d.code), {
    message: 'Provide conversationId or invite code.',
  });

export async function POST(request: Request) {
  const csrfError = verifySameOriginRequest(request);
  if (csrfError) return csrfError;

  const auth = await getAuthenticatedContext(request, { allowUnverified: false });
  if (!auth) return apiError('UNAUTHORIZED', 'Authentication required.');

  const rateError = enforceRateLimit(request, `community:join:${auth.user.id}`, 30, 60_000);
  if (rateError) return rateError;

  const parsed = await parseJsonBody(request, joinSchema);
  if (!parsed.ok) return parsed.response;

  const res = parsed.data.code
    ? await joinByInviteCode(auth.supabase, auth.user.id, parsed.data.code)
    : await joinPublicCommunity(auth.supabase, auth.user.id, parsed.data.conversationId!);

  if (!res.ok) return apiError(res.code, res.message);
  return apiOk(res.data);
}

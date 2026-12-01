import { z } from 'zod';
import { parseJsonBody } from '@/server/http/parse-json';
import { enforceRateLimit } from '@/server/http/rate-limit';
import { apiError, apiOk } from '@/server/http/response';
import { verifySameOriginRequest } from '@/server/http/security';
import {
  manageCommunityMember,
  removeOrBanCommunityMember,
} from '@/server/services/community.service';
import { getAuthenticatedContext } from '@/server/supabase/client';
import {
  banMemberSchema,
  manageMemberSchema,
} from '@/server/validation/auth.schemas';

export const dynamic = 'force-dynamic';

const uuidSchema = z.string().uuid();

export async function PATCH(
  request: Request,
  context: { params: Promise<{ id: string; userId: string }> },
) {
  const csrfError = verifySameOriginRequest(request);
  if (csrfError) return csrfError;

  const auth = await getAuthenticatedContext(request, { allowUnverified: false });
  if (!auth) return apiError('UNAUTHORIZED', 'Authentication required.');

  const { id, userId } = await context.params;
  if (!uuidSchema.safeParse(id).success || !uuidSchema.safeParse(userId).success) {
    return apiError('VALIDATION_ERROR', 'Invalid conversation or user ID.');
  }

  const rateError = enforceRateLimit(request, `community:member:patch:${auth.user.id}`, 40, 60_000);
  if (rateError) return rateError;

  const parsed = await parseJsonBody(request, manageMemberSchema);
  if (!parsed.ok) return parsed.response;

  const res = await manageCommunityMember(auth.supabase, id, userId, parsed.data);
  if (!res.ok) return apiError(res.code, res.message);
  return apiOk(res.data);
}

export async function DELETE(
  request: Request,
  context: { params: Promise<{ id: string; userId: string }> },
) {
  const csrfError = verifySameOriginRequest(request);
  if (csrfError) return csrfError;

  const auth = await getAuthenticatedContext(request, { allowUnverified: false });
  if (!auth) return apiError('UNAUTHORIZED', 'Authentication required.');

  const { id, userId } = await context.params;
  if (!uuidSchema.safeParse(id).success || !uuidSchema.safeParse(userId).success) {
    return apiError('VALIDATION_ERROR', 'Invalid conversation or user ID.');
  }

  const rateError = enforceRateLimit(request, `community:member:del:${auth.user.id}`, 30, 60_000);
  if (rateError) return rateError;

  let ban = false;
  let reason: string | undefined;
  const raw = await request.text();
  if (raw.trim()) {
    try {
      const parsed = banMemberSchema.safeParse(JSON.parse(raw));
      if (parsed.success) {
        ban = parsed.data.ban;
        reason = parsed.data.reason;
      }
    } catch {
      return apiError('BAD_REQUEST', 'Invalid JSON body.');
    }
  }

  const res = await removeOrBanCommunityMember(auth.supabase, id, userId, ban, reason);
  if (!res.ok) return apiError(res.code, res.message);
  return apiOk(res.data);
}

import { z } from 'zod';
import { enforceRateLimit } from '@/server/http/rate-limit';
import { apiError, apiOk } from '@/server/http/response';
import { verifySameOriginRequest } from '@/server/http/security';
import {
  listCommunityBans,
  unbanCommunityMember,
} from '@/server/services/community.service';
import { getAuthenticatedContext } from '@/server/supabase/client';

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

  const res = await listCommunityBans(auth.supabase, id);
  return apiOk(res.data);
}

export async function DELETE(
  request: Request,
  context: { params: Promise<{ id: string }> },
) {
  const csrfError = verifySameOriginRequest(request);
  if (csrfError) return csrfError;

  const auth = await getAuthenticatedContext(request, { allowUnverified: false });
  if (!auth) return apiError('UNAUTHORIZED', 'Authentication required.');

  const { id } = await context.params;
  const { searchParams } = new URL(request.url);
  const userId = searchParams.get('userId') ?? '';
  if (!uuidSchema.safeParse(id).success || !uuidSchema.safeParse(userId).success) {
    return apiError('VALIDATION_ERROR', 'Invalid conversation or user ID.');
  }

  const rateError = enforceRateLimit(request, `community:unban:${auth.user.id}`, 30, 60_000);
  if (rateError) return rateError;

  const res = await unbanCommunityMember(auth.supabase, id, userId);
  if (!res.ok) return apiError(res.code, res.message);
  return apiOk(res.data);
}

import { z } from 'zod';
import { parseJsonBody } from '@/server/http/parse-json';
import { enforceRateLimit } from '@/server/http/rate-limit';
import { apiError, apiOk } from '@/server/http/response';
import { verifySameOriginRequest } from '@/server/http/security';
import {
  inviteCommunityMembers,
  listCommunityMembers,
} from '@/server/services/community.service';
import { getAuthenticatedContext } from '@/server/supabase/client';
import { inviteMembersSchema } from '@/server/validation/auth.schemas';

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

  const url = new URL(request.url);
  const searchQuery = url.searchParams.get('q') ?? undefined;
  const offset = Number.parseInt(url.searchParams.get('offset') ?? '0', 10);
  const limit = Number.parseInt(url.searchParams.get('limit') ?? '30', 10);

  const res = await listCommunityMembers(auth.supabase, id, {
    searchQuery,
    offset: Number.isFinite(offset) ? offset : 0,
    limit: Number.isFinite(limit) ? limit : 30,
  });
  return apiOk(res.data, res.meta);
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

  const rateError = enforceRateLimit(request, `community:invite:${auth.user.id}`, 30, 60_000);
  if (rateError) return rateError;

  const parsed = await parseJsonBody(request, inviteMembersSchema);
  if (!parsed.ok) return parsed.response;

  const res = await inviteCommunityMembers(auth.supabase, id, parsed.data.userIds);
  if (!res.ok) return apiError(res.code, res.message);
  return apiOk(res.data);
}

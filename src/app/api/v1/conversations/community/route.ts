import { parseJsonBody } from '@/server/http/parse-json';
import { enforceRateLimit } from '@/server/http/rate-limit';
import { apiError, apiOk } from '@/server/http/response';
import { verifySameOriginRequest } from '@/server/http/security';
import {
  createGroupOrChannel,
  searchPublicCommunities,
} from '@/server/services/community.service';
import { getAuthenticatedContext } from '@/server/supabase/client';
import { createGroupOrChannelSchema } from '@/server/validation/auth.schemas';

export const dynamic = 'force-dynamic';

export async function GET(request: Request) {
  const auth = await getAuthenticatedContext(request, { allowUnverified: false });
  if (!auth) return apiError('UNAUTHORIZED', 'Authentication required.');

  const rateError = enforceRateLimit(request, `community:search:${auth.user.id}`, 40, 60_000);
  if (rateError) return rateError;

  const { searchParams } = new URL(request.url);
  const q = searchParams.get('q') ?? '';
  const res = await searchPublicCommunities(auth.supabase, q, 20);
  return apiOk(
    res.data,
    res.inviteInvalid ? { inviteInvalid: true } : undefined,
  );
}

export async function POST(request: Request) {
  const csrfError = verifySameOriginRequest(request);
  if (csrfError) return csrfError;

  const auth = await getAuthenticatedContext(request, { allowUnverified: false });
  if (!auth) return apiError('UNAUTHORIZED', 'Authentication required.');

  const rateError = enforceRateLimit(request, `community:create:${auth.user.id}`, 15, 60_000);
  if (rateError) return rateError;

  const parsed = await parseJsonBody(request, createGroupOrChannelSchema);
  if (!parsed.ok) return parsed.response;

  const res = await createGroupOrChannel(auth.supabase, auth.user.id, parsed.data);
  if (!res.ok) return apiError(res.code, res.message);
  return apiOk(res.data, undefined, 201);
}

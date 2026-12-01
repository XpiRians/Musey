import { z } from 'zod';
import { parseJsonBody } from '@/server/http/parse-json';
import { enforceRateLimit } from '@/server/http/rate-limit';
import { apiError, apiOk } from '@/server/http/response';
import { verifySameOriginRequest } from '@/server/http/security';
import {
  createCommunityInvite,
  listCommunityInvites,
  revokeCommunityInvite,
} from '@/server/services/community.service';
import { getAuthenticatedContext } from '@/server/supabase/client';
import { createInviteSchema } from '@/server/validation/auth.schemas';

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

  const res = await listCommunityInvites(auth.supabase, id);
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

  const rateError = enforceRateLimit(request, `community:invite:create:${auth.user.id}`, 20, 60_000);
  if (rateError) return rateError;

  const parsed = await parseJsonBody(request, createInviteSchema);
  if (!parsed.ok) return parsed.response;

  const res = await createCommunityInvite(auth.supabase, id, auth.user.id, parsed.data);
  if (!res.ok) return apiError(res.code, res.message);
  return apiOk(res.data, undefined, 201);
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
  const inviteId = searchParams.get('inviteId') ?? '';
  if (!uuidSchema.safeParse(id).success || !uuidSchema.safeParse(inviteId).success) {
    return apiError('VALIDATION_ERROR', 'Invalid conversation or invite ID.');
  }

  const res = await revokeCommunityInvite(auth.supabase, id, inviteId);
  if (!res.ok) return apiError(res.code, res.message);
  return apiOk(res.data);
}

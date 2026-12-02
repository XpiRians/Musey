import { parseJsonBody } from '@/server/http/parse-json';
import { enforceRateLimit } from '@/server/http/rate-limit';
import { apiError, apiOk } from '@/server/http/response';
import { verifySameOriginRequest } from '@/server/http/security';
import {
  createCallSession,
  listActiveOrRecentCalls,
} from '@/server/services/call.service';
import { getAuthenticatedContext } from '@/server/supabase/client';
import { createCallSchema } from '@/server/validation/auth.schemas';

export const dynamic = 'force-dynamic';

export async function GET(request: Request) {
  const auth = await getAuthenticatedContext(request, { allowUnverified: false });
  if (!auth) {
    return apiError('UNAUTHORIZED', 'Authentication required.');
  }

  const result = await listActiveOrRecentCalls(auth.supabase, auth.user.id);
  return apiOk(result.data);
}

export async function POST(request: Request) {
  const csrfError = verifySameOriginRequest(request);
  if (csrfError) return csrfError;

  const auth = await getAuthenticatedContext(request, { allowUnverified: false });
  if (!auth) {
    return apiError('UNAUTHORIZED', 'Authentication required.');
  }

  const rateError = enforceRateLimit(
    request,
    `calls:create:${auth.user.id}`,
    20,
    60_000,
  );
  if (rateError) return rateError;

  const parsed = await parseJsonBody(request, createCallSchema);
  if (!parsed.ok) return parsed.response;

  const result = await createCallSession(auth.supabase, auth.user.id, parsed.data);
  if (!result.ok) {
    return apiError(result.code, result.message, result.details);
  }

  return apiOk(result.data, undefined, 201);
}

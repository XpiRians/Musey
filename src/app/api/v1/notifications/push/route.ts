import { parseJsonBody } from '@/server/http/parse-json';
import { enforceRateLimit } from '@/server/http/rate-limit';
import { apiError, apiOk } from '@/server/http/response';
import { verifySameOriginRequest } from '@/server/http/security';
import {
  removePushSubscription,
  savePushSubscription,
} from '@/server/services/notification.service';
import { getAuthenticatedContext } from '@/server/supabase/client';
import { pushSubscriptionSchema } from '@/server/validation/auth.schemas';

export const dynamic = 'force-dynamic';

export async function POST(request: Request) {
  const csrfError = verifySameOriginRequest(request);
  if (csrfError) return csrfError;

  const auth = await getAuthenticatedContext(request, { allowUnverified: false });
  if (!auth) {
    return apiError('UNAUTHORIZED', 'Authentication required.');
  }

  const rateError = enforceRateLimit(
    request,
    `notifications:push:${auth.user.id}`,
    20,
    60_000,
  );
  if (rateError) return rateError;

  const json = await parseJsonBody(request);
  if (!json.ok) return json.response;

  const parsed = pushSubscriptionSchema.safeParse(json.data);
  if (!parsed.success) {
    return apiError('VALIDATION_ERROR', 'Invalid Web Push subscription payload.');
  }

  const result = await savePushSubscription(auth.supabase, auth.user.id, {
    ...parsed.data,
    userAgent: request.headers.get('user-agent')?.slice(0, 200) ?? null,
  });
  if (!result.ok) {
    return apiError(result.code, result.message);
  }

  return apiOk(result.data, undefined, 201);
}

export async function DELETE(request: Request) {
  const csrfError = verifySameOriginRequest(request);
  if (csrfError) return csrfError;

  const auth = await getAuthenticatedContext(request, { allowUnverified: false });
  if (!auth) {
    return apiError('UNAUTHORIZED', 'Authentication required.');
  }

  let endpoint: string | undefined;
  const raw = await request.text();
  if (raw.trim()) {
    try {
      const parsed = JSON.parse(raw) as { endpoint?: string };
      if (typeof parsed.endpoint === 'string') endpoint = parsed.endpoint;
    } catch {
      return apiError('BAD_REQUEST', 'Invalid JSON body.');
    }
  }

  const result = await removePushSubscription(
    auth.supabase,
    auth.user.id,
    endpoint,
  );
  return apiOk(result.data);
}

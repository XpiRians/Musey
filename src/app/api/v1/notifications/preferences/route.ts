import { parseJsonBody } from '@/server/http/parse-json';
import { enforceRateLimit } from '@/server/http/rate-limit';
import { apiError, apiOk } from '@/server/http/response';
import { verifySameOriginRequest } from '@/server/http/security';
import {
  getNotificationPreferences,
  updateNotificationPreferences,
} from '@/server/services/notification.service';
import { getAuthenticatedContext } from '@/server/supabase/client';
import { updateNotificationPreferencesSchema } from '@/server/validation/auth.schemas';

export const dynamic = 'force-dynamic';

export async function GET(request: Request) {
  const auth = await getAuthenticatedContext(request, { allowUnverified: false });
  if (!auth) {
    return apiError('UNAUTHORIZED', 'Authentication required.');
  }

  const result = await getNotificationPreferences(auth.supabase, auth.user.id);
  return apiOk(result.data);
}

export async function PATCH(request: Request) {
  const csrfError = verifySameOriginRequest(request);
  if (csrfError) return csrfError;

  const auth = await getAuthenticatedContext(request, { allowUnverified: false });
  if (!auth) {
    return apiError('UNAUTHORIZED', 'Authentication required.');
  }

  const rateError = enforceRateLimit(
    request,
    `notifications:prefs:${auth.user.id}`,
    30,
    60_000,
  );
  if (rateError) return rateError;

  const json = await parseJsonBody(request);
  if (!json.ok) return json.response;

  const parsed = updateNotificationPreferencesSchema.safeParse(json.data);
  if (!parsed.success) {
    return apiError(
      'VALIDATION_ERROR',
      parsed.error.issues[0]?.message || 'Invalid notification settings.',
    );
  }

  const result = await updateNotificationPreferences(
    auth.supabase,
    auth.user.id,
    parsed.data,
  );
  if (!result.ok) {
    return apiError(result.code, result.message);
  }

  return apiOk(result.data);
}

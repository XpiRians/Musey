import { z } from 'zod';
import { enforceRateLimit } from '@/server/http/rate-limit';
import { apiError, apiOk } from '@/server/http/response';
import { verifySameOriginRequest } from '@/server/http/security';
import {
  listNotifications,
  markNotificationsRead,
} from '@/server/services/notification.service';
import { getAuthenticatedContext } from '@/server/supabase/client';

export const dynamic = 'force-dynamic';

const markReadSchema = z.object({
  notificationIds: z.array(z.string().uuid()).max(100).optional(),
});

export async function GET(request: Request) {
  const auth = await getAuthenticatedContext(request, { allowUnverified: false });
  if (!auth) {
    return apiError('UNAUTHORIZED', 'Authentication required.');
  }

  const rateError = enforceRateLimit(
    request,
    `notifications:list:${auth.user.id}`,
    60,
    60_000,
  );
  if (rateError) return rateError;

  const result = await listNotifications(auth.supabase, auth.user.id);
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
    `notifications:read:${auth.user.id}`,
    60,
    60_000,
  );
  if (rateError) return rateError;

  let notificationIds: string[] | undefined;
  const raw = await request.text();
  if (raw.trim()) {
    let json: unknown;
    try {
      json = JSON.parse(raw);
    } catch {
      return apiError('BAD_REQUEST', 'Invalid JSON body.');
    }
    const parsed = markReadSchema.safeParse(json);
    if (!parsed.success) {
      return apiError('VALIDATION_ERROR', 'Invalid notification IDs.');
    }
    notificationIds = parsed.data.notificationIds;
  }

  const result = await markNotificationsRead(
    auth.supabase,
    auth.user.id,
    notificationIds,
  );
  if (!result.ok) {
    return apiError(result.code, result.message);
  }

  return apiOk(result.data);
}

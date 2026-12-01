import { z } from 'zod';
import { parseJsonBody } from '@/server/http/parse-json';
import { enforceRateLimit } from '@/server/http/rate-limit';
import { apiError, apiOk } from '@/server/http/response';
import { verifySameOriginRequest } from '@/server/http/security';
import {
  deletePrivacyException,
  listPrivacyExceptions,
  upsertPrivacyException,
} from '@/server/services/privacy.service';
import { getAuthenticatedContext } from '@/server/supabase/client';
import {
  privacySettingKeySchema,
  upsertPrivacyExceptionSchema,
} from '@/server/validation/auth.schemas';

export const dynamic = 'force-dynamic';

const deleteSchema = z.object({
  settingKey: privacySettingKeySchema,
  targetUserId: z.string().uuid('Invalid target user ID.'),
});

export async function GET(request: Request) {
  const auth = await getAuthenticatedContext(request, { allowUnverified: false });
  if (!auth) return apiError('UNAUTHORIZED', 'Authentication required.');

  const res = await listPrivacyExceptions(auth.supabase, auth.user.id);
  return apiOk(res.data);
}

export async function POST(request: Request) {
  const csrfError = verifySameOriginRequest(request);
  if (csrfError) return csrfError;

  const auth = await getAuthenticatedContext(request, { allowUnverified: false });
  if (!auth) return apiError('UNAUTHORIZED', 'Authentication required.');

  const rateError = enforceRateLimit(
    request,
    `privacy:exceptions:${auth.user.id}`,
    40,
    60_000,
  );
  if (rateError) return rateError;

  const parsed = await parseJsonBody(request, upsertPrivacyExceptionSchema);
  if (!parsed.ok) return parsed.response;

  const res = await upsertPrivacyException(
    auth.supabase,
    auth.user.id,
    parsed.data.settingKey,
    parsed.data.targetUserId,
    parsed.data.rule,
  );
  if (!res.ok) return apiError(res.code, res.message);
  return apiOk(res.data);
}

export async function DELETE(request: Request) {
  const csrfError = verifySameOriginRequest(request);
  if (csrfError) return csrfError;

  const auth = await getAuthenticatedContext(request, { allowUnverified: false });
  if (!auth) return apiError('UNAUTHORIZED', 'Authentication required.');

  const rateError = enforceRateLimit(
    request,
    `privacy:exceptions:delete:${auth.user.id}`,
    40,
    60_000,
  );
  if (rateError) return rateError;

  const parsed = await parseJsonBody(request, deleteSchema);
  if (!parsed.ok) return parsed.response;

  const res = await deletePrivacyException(
    auth.supabase,
    auth.user.id,
    parsed.data.settingKey,
    parsed.data.targetUserId,
  );
  return apiOk(res.data);
}

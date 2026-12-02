import { parseJsonBody } from '@/server/http/parse-json';
import { enforceRateLimit } from '@/server/http/rate-limit';
import { apiError, apiOk } from '@/server/http/response';
import { verifySameOriginRequest } from '@/server/http/security';
import {
  getAppearanceSettings,
  updateAppearanceSettings,
} from '@/server/services/appearance.service';
import { getAuthenticatedContext } from '@/server/supabase/client';
import { appearanceSettingsSchema } from '@/server/validation/auth.schemas';
import type { AppearanceSettingsDto } from '@/contracts';

export const dynamic = 'force-dynamic';

export async function GET(request: Request) {
  const auth = await getAuthenticatedContext(request, { allowUnverified: false });
  if (!auth) {
    return apiError('UNAUTHORIZED', 'Authentication required.');
  }

  const result = await getAppearanceSettings(auth.supabase, auth.user.id);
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
    `appearance:patch:${auth.user.id}`,
    40,
    60_000,
  );
  if (rateError) return rateError;

  const parsed = await parseJsonBody(request, appearanceSettingsSchema);
  if (!parsed.ok) return parsed.response;

  const result = await updateAppearanceSettings(
    auth.supabase,
    auth.user.id,
    parsed.data as Partial<AppearanceSettingsDto>,
  );
  if (!result.ok) {
    return apiError(result.code, result.message);
  }

  return apiOk(result.data);
}

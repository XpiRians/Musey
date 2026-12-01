import { parseJsonBody } from '@/server/http/parse-json';
import { apiError, apiOk } from '@/server/http/response';
import { verifySameOriginRequest } from '@/server/http/security';
import {
  getOrHydrateOwnProfile,
  updateOwnProfile,
} from '@/server/services/profile.service';
import { getAuthenticatedContext } from '@/server/supabase/client';
import { updateProfileSchema } from '@/server/validation/auth.schemas';

export const dynamic = 'force-dynamic';

export async function GET(request: Request) {
  const auth = await getAuthenticatedContext(request, { allowUnverified: false });
  if (!auth) {
    return apiError('UNAUTHORIZED', 'Authentication required.');
  }

  const profile = await getOrHydrateOwnProfile(auth.supabase, auth.user);
  if (!profile) {
    return apiError(
      'NOT_FOUND',
      'Profile record was not found. Ensure database migration 0001 has been applied.',
    );
  }

  return apiOk(profile);
}

export async function PATCH(request: Request) {
  const csrfError = verifySameOriginRequest(request);
  if (csrfError) return csrfError;

  const auth = await getAuthenticatedContext(request, { allowUnverified: false });
  if (!auth) {
    return apiError('UNAUTHORIZED', 'Authentication required.');
  }

  const json = await parseJsonBody(request);
  if (!json.ok) return json.response;

  const parsed = updateProfileSchema.safeParse(json.data);
  if (!parsed.success) {
    return apiError(
      'VALIDATION_ERROR',
      parsed.error.issues[0]?.message || 'Invalid profile update payload.',
      parsed.error.flatten().fieldErrors,
    );
  }

  const result = await updateOwnProfile(
    auth.supabase,
    auth.user.id,
    parsed.data,
  );
  if (!result.ok) {
    return apiError(result.code, result.message, result.details);
  }

  return apiOk(result.data);
}

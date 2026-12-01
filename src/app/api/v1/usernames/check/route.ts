import { enforceRateLimit } from '@/server/http/rate-limit';
import { apiError, apiOk } from '@/server/http/response';
import {
  checkUsernameAvailability,
  getOwnProfile,
} from '@/server/services/profile.service';
import { getAuthenticatedContext } from '@/server/supabase/client';

export const dynamic = 'force-dynamic';

export async function GET(request: Request) {
  const rateError = enforceRateLimit(request, 'usernames:check', 60, 60_000);
  if (rateError) return rateError;

  const url = new URL(request.url);
  const candidate = url.searchParams.get('username') ?? '';

  if (!candidate.trim()) {
    return apiError('VALIDATION_ERROR', 'Query parameter username is required.');
  }

  let currentUsername: string | undefined;
  const auth = await getAuthenticatedContext(request, { allowUnverified: false });
  if (auth) {
    const profile = await getOwnProfile(auth.supabase, auth.user.id);
    currentUsername = profile?.username;
  }

  const result = await checkUsernameAvailability(candidate, currentUsername);
  if (!result.ok) {
    return apiError(result.code, result.message, result.details);
  }

  return apiOk(result.data);
}

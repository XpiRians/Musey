import { apiError, apiOk } from '@/server/http/response';
import { getOrHydrateOwnProfile } from '@/server/services/profile.service';
import { getAuthenticatedContext } from '@/server/supabase/client';

export const dynamic = 'force-dynamic';

export async function GET(request: Request) {
  const auth = await getAuthenticatedContext(request, { allowUnverified: false });
  if (!auth) {
    return apiError('UNAUTHORIZED', 'Not authenticated.');
  }

  const profile = await getOrHydrateOwnProfile(auth.supabase, auth.user);

  return apiOk({
    user: {
      id: auth.user.id,
      email: auth.user.email ?? '',
      emailConfirmed: Boolean(auth.user.email_confirmed_at),
    },
    profile,
  });
}

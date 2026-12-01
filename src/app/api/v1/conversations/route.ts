import { apiError, apiOk } from '@/server/http/response';
import { listMyConversations } from '@/server/services/messaging.service';
import { getAuthenticatedContext } from '@/server/supabase/client';

export const dynamic = 'force-dynamic';

export async function GET(request: Request) {
  const auth = await getAuthenticatedContext(request, { allowUnverified: false });
  if (!auth) {
    return apiError('UNAUTHORIZED', 'Authentication required.');
  }

  const url = new URL(request.url);
  const query = url.searchParams.get('q') ?? undefined;

  const result = await listMyConversations(auth.supabase, auth.user.id, query);
  if (!result.ok) {
    return apiError(result.code, result.message, result.details);
  }

  return apiOk(result.data);
}

import { z } from 'zod';
import { enforceRateLimit } from '@/server/http/rate-limit';
import { apiError, apiOk } from '@/server/http/response';
import { getPrivacyPreviewForViewer } from '@/server/services/privacy.service';
import { getAuthenticatedContext } from '@/server/supabase/client';

export const dynamic = 'force-dynamic';

const uuidSchema = z.string().uuid();

export async function GET(request: Request) {
  const auth = await getAuthenticatedContext(request, { allowUnverified: false });
  if (!auth) return apiError('UNAUTHORIZED', 'Authentication required.');

  const rateError = enforceRateLimit(
    request,
    `privacy:preview:${auth.user.id}`,
    40,
    60_000,
  );
  if (rateError) return rateError;

  const { searchParams } = new URL(request.url);
  const viewerUserId = searchParams.get('viewerUserId')?.trim() ?? '';
  if (!uuidSchema.safeParse(viewerUserId).success) {
    return apiError('VALIDATION_ERROR', 'Provide a valid viewerUserId.');
  }

  const res = await getPrivacyPreviewForViewer(
    auth.supabase,
    auth.user.id,
    viewerUserId,
  );
  if (!res.ok) return apiError(res.code, res.message);
  return apiOk(res.data);
}

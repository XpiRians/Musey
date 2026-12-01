import { z } from 'zod';
import { parseJsonBody } from '@/server/http/parse-json';
import { enforceRateLimit } from '@/server/http/rate-limit';
import { apiError, apiOk } from '@/server/http/response';
import { verifySameOriginRequest } from '@/server/http/security';
import {
  deleteProfileGalleryPhoto,
  updateProfilePhotoRole,
} from '@/server/services/profile.service';
import { getAuthenticatedContext } from '@/server/supabase/client';

export const dynamic = 'force-dynamic';

const uuidSchema = z.string().uuid();
const patchSchema = z.object({
  mode: z.enum(['primary', 'public_fallback']),
});

export async function PATCH(
  request: Request,
  context: { params: Promise<{ photoId: string }> },
) {
  const csrfError = verifySameOriginRequest(request);
  if (csrfError) return csrfError;

  const auth = await getAuthenticatedContext(request, { allowUnverified: false });
  if (!auth) return apiError('UNAUTHORIZED', 'Authentication required.');

  const { photoId } = await context.params;
  if (!uuidSchema.safeParse(photoId).success) {
    return apiError('VALIDATION_ERROR', 'Invalid photo ID.');
  }

  const parsed = await parseJsonBody(request, patchSchema);
  if (!parsed.ok) return parsed.response;

  const rateError = enforceRateLimit(
    request,
    `profiles:photos:patch:${auth.user.id}`,
    30,
    60_000,
  );
  if (rateError) return rateError;

  const res = await updateProfilePhotoRole(
    auth.supabase,
    auth.user.id,
    photoId,
    parsed.data.mode,
  );
  if (!res.ok) return apiError(res.code, res.message, res.details);
  return apiOk(res.data);
}

export async function DELETE(
  request: Request,
  context: { params: Promise<{ photoId: string }> },
) {
  const csrfError = verifySameOriginRequest(request);
  if (csrfError) return csrfError;

  const auth = await getAuthenticatedContext(request, { allowUnverified: false });
  if (!auth) return apiError('UNAUTHORIZED', 'Authentication required.');

  const { photoId } = await context.params;
  if (!uuidSchema.safeParse(photoId).success) {
    return apiError('VALIDATION_ERROR', 'Invalid photo ID.');
  }

  const rateError = enforceRateLimit(
    request,
    `profiles:photos:delete:${auth.user.id}`,
    30,
    60_000,
  );
  if (rateError) return rateError;

  const res = await deleteProfileGalleryPhoto(
    auth.supabase,
    auth.user.id,
    photoId,
  );
  if (!res.ok) return apiError(res.code, res.message, res.details);
  return apiOk(res.data);
}

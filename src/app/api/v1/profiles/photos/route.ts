import { enforceRateLimit } from '@/server/http/rate-limit';
import { apiError, apiOk } from '@/server/http/response';
import { verifySameOriginRequest } from '@/server/http/security';
import {
  listOwnProfilePhotos,
  reorderProfilePhotos,
  uploadProfileGalleryPhoto,
} from '@/server/services/profile.service';
import { getAuthenticatedContext } from '@/server/supabase/client';
import { reorderProfilePhotosSchema } from '@/server/validation/auth.schemas';

export const dynamic = 'force-dynamic';

export async function GET(request: Request) {
  const auth = await getAuthenticatedContext(request, { allowUnverified: false });
  if (!auth) {
    return apiError('UNAUTHORIZED', 'Authentication required.');
  }

  const photos = await listOwnProfilePhotos(auth.supabase, auth.user.id);
  return apiOk(photos);
}

export async function POST(request: Request) {
  const csrfError = verifySameOriginRequest(request);
  if (csrfError) return csrfError;

  const auth = await getAuthenticatedContext(request, { allowUnverified: false });
  if (!auth) {
    return apiError('UNAUTHORIZED', 'Authentication required.');
  }

  const rateError = enforceRateLimit(
    request,
    `profiles:photos:upload:${auth.user.id}`,
    20,
    60_000,
  );
  if (rateError) return rateError;

  let form: FormData;
  try {
    form = await request.formData();
  } catch {
    return apiError('BAD_REQUEST', 'Expected multipart form data.');
  }

  const file = form.get('file');
  if (!(file instanceof File)) {
    return apiError('VALIDATION_ERROR', 'Photo file is required.');
  }

  const rawMode = form.get('mode');
  const mode =
    rawMode === 'primary' || rawMode === 'public_fallback'
      ? rawMode
      : 'gallery';

  const result = await uploadProfileGalleryPhoto(
    auth.supabase,
    auth.user.id,
    file,
    mode,
  );

  if (!result.ok) {
    return apiError(result.code, result.message, result.details);
  }
  return apiOk(result.data, undefined, 201);
}

export async function PATCH(request: Request) {
  const csrfError = verifySameOriginRequest(request);
  if (csrfError) return csrfError;

  const auth = await getAuthenticatedContext(request, { allowUnverified: false });
  if (!auth) {
    return apiError('UNAUTHORIZED', 'Authentication required.');
  }

  let json: unknown;
  try {
    json = await request.json();
  } catch {
    return apiError('BAD_REQUEST', 'Invalid JSON body.');
  }

  const parsed = reorderProfilePhotosSchema.safeParse(json);
  if (!parsed.success) {
    return apiError(
      'VALIDATION_ERROR',
      parsed.error.issues[0]?.message ?? 'Invalid reorder payload.',
    );
  }

  const result = await reorderProfilePhotos(
    auth.supabase,
    auth.user.id,
    parsed.data.photoIds,
  );
  if (!result.ok) {
    return apiError(result.code, result.message, result.details);
  }
  return apiOk(result.data);
}

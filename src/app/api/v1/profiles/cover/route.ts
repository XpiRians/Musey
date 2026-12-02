import { enforceRateLimit } from '@/server/http/rate-limit';
import { apiError, apiOk } from '@/server/http/response';
import { verifySameOriginRequest } from '@/server/http/security';
import {
  removeProfileCover,
  uploadProfileCover,
} from '@/server/services/profile.service';
import { getAuthenticatedContext } from '@/server/supabase/client';

export const dynamic = 'force-dynamic';

export async function POST(request: Request) {
  const csrfError = verifySameOriginRequest(request);
  if (csrfError) return csrfError;

  const auth = await getAuthenticatedContext(request, { allowUnverified: false });
  if (!auth) {
    return apiError('UNAUTHORIZED', 'Authentication required.');
  }

  const rateError = enforceRateLimit(
    request,
    `profiles:cover:upload:${auth.user.id}`,
    15,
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
    return apiError('VALIDATION_ERROR', 'Cover file is required.');
  }

  const result = await uploadProfileCover(auth.supabase, auth.user.id, file);
  if (!result.ok) {
    return apiError(result.code, result.message, result.details);
  }
  return apiOk(result.data, undefined, 200);
}

export async function DELETE(request: Request) {
  const csrfError = verifySameOriginRequest(request);
  if (csrfError) return csrfError;

  const auth = await getAuthenticatedContext(request, { allowUnverified: false });
  if (!auth) {
    return apiError('UNAUTHORIZED', 'Authentication required.');
  }

  const result = await removeProfileCover(auth.supabase, auth.user.id);
  if (!result.ok) {
    return apiError(result.code, result.message, result.details);
  }
  return apiOk(result.data);
}

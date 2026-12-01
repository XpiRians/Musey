import { enforceRateLimit } from '@/server/http/rate-limit';
import { apiError, apiOk } from '@/server/http/response';
import { verifySameOriginRequest } from '@/server/http/security';
import {
  removeOwnAvatar,
  uploadOwnAvatar,
} from '@/server/services/profile.service';
import { getAuthenticatedContext } from '@/server/supabase/client';

export async function POST(request: Request) {
  const csrfError = verifySameOriginRequest(request);
  if (csrfError) return csrfError;

  const auth = await getAuthenticatedContext(request, { allowUnverified: false });
  if (!auth) {
    return apiError('UNAUTHORIZED', 'Authentication required.');
  }

  const rateError = enforceRateLimit(
    request,
    `profiles:avatar:${auth.user.id}`,
    20,
    60_000,
  );
  if (rateError) return rateError;

  let formData: FormData;
  try {
    formData = await request.formData();
  } catch {
    return apiError('BAD_REQUEST', 'Expected multipart/form-data upload.');
  }

  const file = formData.get('file');
  if (!(file instanceof File)) {
    return apiError('VALIDATION_ERROR', 'Image file is required.');
  }

  const result = await uploadOwnAvatar(auth.supabase, auth.user.id, file);
  if (!result.ok) {
    return apiError(result.code, result.message, result.details);
  }

  return apiOk(result.data);
}

export async function DELETE(request: Request) {
  const csrfError = verifySameOriginRequest(request);
  if (csrfError) return csrfError;

  const auth = await getAuthenticatedContext(request, { allowUnverified: false });
  if (!auth) {
    return apiError('UNAUTHORIZED', 'Authentication required.');
  }

  const result = await removeOwnAvatar(auth.supabase, auth.user.id);
  if (!result.ok) {
    return apiError(result.code, result.message, result.details);
  }

  return apiOk(result.data);
}

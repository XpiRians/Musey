import { parseJsonBody } from '@/server/http/parse-json';
import { enforceRateLimit } from '@/server/http/rate-limit';
import { apiError, apiOk } from '@/server/http/response';
import { verifySameOriginRequest } from '@/server/http/security';
import { updateAuthenticatedPassword } from '@/server/services/auth.service';
import { getAuthenticatedContext } from '@/server/supabase/client';
import { resetPasswordSchema } from '@/server/validation/auth.schemas';

export async function POST(request: Request) {
  const csrfError = verifySameOriginRequest(request);
  if (csrfError) return csrfError;

  const rateError = enforceRateLimit(request, 'auth:reset', 10, 60_000);
  if (rateError) return rateError;

  const auth = await getAuthenticatedContext(request, { allowUnverified: false });
  if (!auth) {
    return apiError(
      'INVALID_OR_EXPIRED_TOKEN',
      'Your recovery session is missing or has expired. Request a new password reset link.',
    );
  }

  const json = await parseJsonBody(request);
  if (!json.ok) return json.response;

  const parsed = resetPasswordSchema.safeParse(json.data);
  if (!parsed.success) {
    return apiError(
      'VALIDATION_ERROR',
      parsed.error.issues[0]?.message || 'Invalid new password.',
      parsed.error.flatten().fieldErrors,
    );
  }

  const result = await updateAuthenticatedPassword(
    auth.supabase,
    parsed.data.password,
  );
  if (!result.ok) {
    return apiError(result.code, result.message, result.details);
  }

  return apiOk(result.data);
}

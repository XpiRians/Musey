import { parseJsonBody } from '@/server/http/parse-json';
import { enforceRateLimit } from '@/server/http/rate-limit';
import { resolveRequestOrigin } from '@/server/http/redirect';
import { apiError, apiOk } from '@/server/http/response';
import { verifySameOriginRequest } from '@/server/http/security';
import { resendSignupVerificationEmail } from '@/server/services/auth.service';
import { resendVerificationSchema } from '@/server/validation/auth.schemas';

export async function POST(request: Request) {
  const csrfError = verifySameOriginRequest(request);
  if (csrfError) return csrfError;

  const rateError = enforceRateLimit(request, 'auth:resend', 5, 60_000);
  if (rateError) return rateError;

  const json = await parseJsonBody(request);
  if (!json.ok) return json.response;

  const parsed = resendVerificationSchema.safeParse(json.data);
  if (!parsed.success) {
    return apiError(
      'VALIDATION_ERROR',
      parsed.error.issues[0]?.message || 'Enter a valid email address.',
      parsed.error.flatten().fieldErrors,
    );
  }

  const origin = resolveRequestOrigin(request);
  const result = await resendSignupVerificationEmail(origin, parsed.data.email);

  if (!result.ok) {
    return apiError(result.code, result.message, result.details);
  }

  return apiOk(result.data);
}

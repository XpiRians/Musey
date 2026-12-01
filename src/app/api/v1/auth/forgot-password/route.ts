import { parseJsonBody } from '@/server/http/parse-json';
import { enforceRateLimit } from '@/server/http/rate-limit';
import { resolveRequestOrigin } from '@/server/http/redirect';
import { apiError, apiOk } from '@/server/http/response';
import { verifySameOriginRequest } from '@/server/http/security';
import { sendPasswordRecoveryEmail } from '@/server/services/auth.service';
import { forgotPasswordSchema } from '@/server/validation/auth.schemas';

export async function POST(request: Request) {
  const csrfError = verifySameOriginRequest(request);
  if (csrfError) return csrfError;

  const rateError = enforceRateLimit(request, 'auth:forgot', 5, 60_000);
  if (rateError) return rateError;

  const json = await parseJsonBody(request);
  if (!json.ok) return json.response;

  const parsed = forgotPasswordSchema.safeParse(json.data);
  if (!parsed.success) {
    return apiError(
      'VALIDATION_ERROR',
      parsed.error.issues[0]?.message || 'Enter a valid email address.',
      parsed.error.flatten().fieldErrors,
    );
  }

  const origin = resolveRequestOrigin(request);
  const result = await sendPasswordRecoveryEmail(origin, parsed.data.email);

  if (!result.ok) {
    return apiError(result.code, result.message, result.details);
  }

  return apiOk({
    sent: true,
    message:
      'If an account exists for that email address, a password recovery link has been sent.',
  });
}

import { parseJsonBody } from '@/server/http/parse-json';
import { enforceRateLimit } from '@/server/http/rate-limit';
import { resolveRequestOrigin } from '@/server/http/redirect';
import { apiError, apiOk } from '@/server/http/response';
import { verifySameOriginRequest } from '@/server/http/security';
import { registerUserAccount } from '@/server/services/auth.service';
import { registerSchema } from '@/server/validation/auth.schemas';

export async function POST(request: Request) {
  const csrfError = verifySameOriginRequest(request);
  if (csrfError) return csrfError;

  const rateError = enforceRateLimit(request, 'auth:register', 10, 60_000);
  if (rateError) return rateError;

  const json = await parseJsonBody(request);
  if (!json.ok) return json.response;

  const parsed = registerSchema.safeParse(json.data);
  if (!parsed.success) {
    return apiError(
      'VALIDATION_ERROR',
      parsed.error.issues[0]?.message || 'Invalid registration fields.',
      parsed.error.flatten().fieldErrors,
    );
  }

  const origin = resolveRequestOrigin(request);
  const result = await registerUserAccount(origin, parsed.data);

  if (!result.ok) {
    return apiError(result.code, result.message, result.details);
  }

  return apiOk(result.data, undefined, 201);
}

import { parseJsonBody } from '@/server/http/parse-json';
import { enforceRateLimit } from '@/server/http/rate-limit';
import { apiError, apiOk, parseClientPlatform } from '@/server/http/response';
import { verifySameOriginRequest } from '@/server/http/security';
import { loginUserWithPassword } from '@/server/services/auth.service';
import { loginSchema } from '@/server/validation/auth.schemas';

export async function POST(request: Request) {
  const csrfError = verifySameOriginRequest(request);
  if (csrfError) return csrfError;

  const rateError = enforceRateLimit(request, 'auth:login', 15, 60_000);
  if (rateError) return rateError;

  const json = await parseJsonBody(request);
  if (!json.ok) return json.response;

  const parsed = loginSchema.safeParse(json.data);
  if (!parsed.success) {
    return apiError(
      'VALIDATION_ERROR',
      parsed.error.issues[0]?.message || 'Invalid login credentials.',
      parsed.error.flatten().fieldErrors,
    );
  }

  const platform = parseClientPlatform(request.headers);
  const result = await loginUserWithPassword(parsed.data, platform !== 'web');

  if (!result.ok) {
    return apiError(result.code, result.message, result.details);
  }

  return apiOk(result.data);
}

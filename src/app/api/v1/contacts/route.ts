import { parseJsonBody } from '@/server/http/parse-json';
import { enforceRateLimit } from '@/server/http/rate-limit';
import { apiError, apiOk } from '@/server/http/response';
import { verifySameOriginRequest } from '@/server/http/security';
import { addContact, listMyContacts } from '@/server/services/contact.service';
import { getAuthenticatedContext } from '@/server/supabase/client';
import { addContactSchema } from '@/server/validation/auth.schemas';

export const dynamic = 'force-dynamic';

export async function GET(request: Request) {
  const auth = await getAuthenticatedContext(request, { allowUnverified: false });
  if (!auth) {
    return apiError('UNAUTHORIZED', 'Authentication required.');
  }

  const rateError = enforceRateLimit(
    request,
    `contacts:list:${auth.user.id}`,
    60,
    60_000,
  );
  if (rateError) return rateError;

  const result = await listMyContacts(auth.supabase, auth.user.id);
  if (!result.ok) {
    return apiError(result.code, result.message, result.details);
  }

  return apiOk(result.data);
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
    `contacts:add:${auth.user.id}`,
    30,
    60_000,
  );
  if (rateError) return rateError;

  const json = await parseJsonBody(request);
  if (!json.ok) return json.response;

  const parsed = addContactSchema.safeParse(json.data);
  if (!parsed.success) {
    return apiError(
      'VALIDATION_ERROR',
      parsed.error.issues[0]?.message || 'Invalid contact payload.',
      parsed.error.flatten().fieldErrors,
    );
  }

  const result = await addContact(
    auth.supabase,
    auth.user.id,
    parsed.data.contactUserId,
  );
  if (!result.ok) {
    return apiError(result.code, result.message, result.details);
  }

  return apiOk(result.data, undefined, 201);
}

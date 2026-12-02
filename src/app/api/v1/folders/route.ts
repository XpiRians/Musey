import { parseJsonBody } from '@/server/http/parse-json';
import { enforceRateLimit } from '@/server/http/rate-limit';
import { apiError, apiOk } from '@/server/http/response';
import { verifySameOriginRequest } from '@/server/http/security';
import { createChatFolder, listChatFolders } from '@/server/services/folder.service';
import { getAuthenticatedContext } from '@/server/supabase/client';
import { createChatFolderSchema } from '@/server/validation/auth.schemas';

export const dynamic = 'force-dynamic';

export async function GET(request: Request) {
  const auth = await getAuthenticatedContext(request, { allowUnverified: false });
  if (!auth) return apiError('UNAUTHORIZED', 'Authentication required.');

  const rateError = enforceRateLimit(request, `folders:list:${auth.user.id}`, 60, 60_000);
  if (rateError) return rateError;

  const result = await listChatFolders(auth.supabase, auth.user.id);
  if (!result.ok) return apiError(result.code, result.message);
  return apiOk(result.data);
}

export async function POST(request: Request) {
  const csrfError = verifySameOriginRequest(request);
  if (csrfError) return csrfError;

  const auth = await getAuthenticatedContext(request, { allowUnverified: false });
  if (!auth) return apiError('UNAUTHORIZED', 'Authentication required.');

  const rateError = enforceRateLimit(request, `folders:create:${auth.user.id}`, 30, 60_000);
  if (rateError) return rateError;

  const json = await parseJsonBody(request);
  if (!json.ok) return json.response;

  const parsed = createChatFolderSchema.safeParse(json.data);
  if (!parsed.success) {
    return apiError('VALIDATION_ERROR', parsed.error.issues[0]?.message || 'Invalid folder payload.');
  }

  const result = await createChatFolder(auth.supabase, auth.user.id, parsed.data);
  if (!result.ok) return apiError(result.code, result.message);
  return apiOk(result.data, undefined, 201);
}

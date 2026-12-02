import { z } from 'zod';
import { parseJsonBody } from '@/server/http/parse-json';
import { enforceRateLimit } from '@/server/http/rate-limit';
import { apiError, apiOk } from '@/server/http/response';
import { verifySameOriginRequest } from '@/server/http/security';
import { deleteChatFolder, updateChatFolder } from '@/server/services/folder.service';
import { getAuthenticatedContext } from '@/server/supabase/client';
import { updateChatFolderSchema } from '@/server/validation/auth.schemas';

export const dynamic = 'force-dynamic';

const uuidSchema = z.string().uuid();

export async function PATCH(
  request: Request,
  context: { params: Promise<{ folderId: string }> },
) {
  const csrfError = verifySameOriginRequest(request);
  if (csrfError) return csrfError;

  const auth = await getAuthenticatedContext(request, { allowUnverified: false });
  if (!auth) return apiError('UNAUTHORIZED', 'Authentication required.');

  const { folderId } = await context.params;
  if (!uuidSchema.safeParse(folderId).success) {
    return apiError('VALIDATION_ERROR', 'Invalid folder ID.');
  }

  const rateError = enforceRateLimit(request, `folders:update:${auth.user.id}`, 40, 60_000);
  if (rateError) return rateError;

  const json = await parseJsonBody(request);
  if (!json.ok) return json.response;

  const parsed = updateChatFolderSchema.safeParse(json.data);
  if (!parsed.success) {
    return apiError('VALIDATION_ERROR', parsed.error.issues[0]?.message || 'Invalid folder update payload.');
  }

  const result = await updateChatFolder(auth.supabase, auth.user.id, folderId, parsed.data);
  if (!result.ok) return apiError(result.code, result.message);
  return apiOk(result.data);
}

export async function DELETE(
  request: Request,
  context: { params: Promise<{ folderId: string }> },
) {
  const csrfError = verifySameOriginRequest(request);
  if (csrfError) return csrfError;

  const auth = await getAuthenticatedContext(request, { allowUnverified: false });
  if (!auth) return apiError('UNAUTHORIZED', 'Authentication required.');

  const { folderId } = await context.params;
  if (!uuidSchema.safeParse(folderId).success) {
    return apiError('VALIDATION_ERROR', 'Invalid folder ID.');
  }

  const rateError = enforceRateLimit(request, `folders:delete:${auth.user.id}`, 30, 60_000);
  if (rateError) return rateError;

  const result = await deleteChatFolder(auth.supabase, auth.user.id, folderId);
  if (!result.ok) return apiError(result.code, result.message);
  return apiOk(result.data);
}

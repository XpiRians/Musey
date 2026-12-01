import { z } from 'zod';
import { parseJsonBody } from '@/server/http/parse-json';
import { enforceRateLimit } from '@/server/http/rate-limit';
import { apiError, apiOk } from '@/server/http/response';
import { verifySameOriginRequest } from '@/server/http/security';
import { createAttachmentUploadSession } from '@/server/services/attachment.service';
import { getAuthenticatedContext } from '@/server/supabase/client';
import { createAttachmentUploadSessionSchema } from '@/server/validation/auth.schemas';

export const dynamic = 'force-dynamic';

const uuidSchema = z.string().uuid();

export async function POST(
  request: Request,
  context: { params: Promise<{ id: string }> },
) {
  const csrfError = verifySameOriginRequest(request);
  if (csrfError) return csrfError;

  const auth = await getAuthenticatedContext(request, { allowUnverified: false });
  if (!auth) {
    return apiError('UNAUTHORIZED', 'Authentication required.');
  }

  const rateError = enforceRateLimit(
    request,
    `attachments:upload-session:${auth.user.id}`,
    60,
    60_000,
  );
  if (rateError) return rateError;

  const { id } = await context.params;
  if (!uuidSchema.safeParse(id).success) {
    return apiError('VALIDATION_ERROR', 'Invalid conversation ID.');
  }

  const json = await parseJsonBody(request);
  if (!json.ok) return json.response;

  const parsed = createAttachmentUploadSessionSchema.safeParse(json.data);
  if (!parsed.success) {
    return apiError(
      'VALIDATION_ERROR',
      parsed.error.issues[0]?.message || 'Invalid attachment metadata.',
      parsed.error.flatten().fieldErrors,
    );
  }

  const result = await createAttachmentUploadSession(
    auth.supabase,
    id,
    auth.user.id,
    parsed.data,
  );

  if (!result.ok) {
    return apiError(result.code, result.message, result.details);
  }

  return apiOk(result.data, undefined, 201);
}

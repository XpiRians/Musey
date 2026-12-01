import { z } from 'zod';
import { enforceRateLimit } from '@/server/http/rate-limit';
import { apiError, apiOk } from '@/server/http/response';
import { verifySameOriginRequest } from '@/server/http/security';
import { confirmAttachmentReceipt } from '@/server/services/attachment.service';
import { getAuthenticatedContext } from '@/server/supabase/client';

export const dynamic = 'force-dynamic';

const uuidSchema = z.string().uuid();

export async function POST(
  request: Request,
  context: { params: Promise<{ attachmentId: string }> },
) {
  const csrfError = verifySameOriginRequest(request);
  if (csrfError) return csrfError;

  const auth = await getAuthenticatedContext(request, { allowUnverified: false });
  if (!auth) {
    return apiError('UNAUTHORIZED', 'Authentication required.');
  }

  const rateError = enforceRateLimit(
    request,
    `attachments:receipt:${auth.user.id}`,
    120,
    60_000,
  );
  if (rateError) return rateError;

  const { attachmentId } = await context.params;
  if (!uuidSchema.safeParse(attachmentId).success) {
    return apiError('VALIDATION_ERROR', 'Invalid attachment ID.');
  }

  const result = await confirmAttachmentReceipt(auth.supabase, attachmentId);
  if (!result.ok) {
    return apiError(result.code, result.message);
  }

  return apiOk(result.data);
}

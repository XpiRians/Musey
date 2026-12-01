import { z } from 'zod';
import { enforceRateLimit } from '@/server/http/rate-limit';
import { apiError, apiOk } from '@/server/http/response';
import { verifySameOriginRequest } from '@/server/http/security';
import {
  cancelPendingAttachment,
  getAttachmentAccessUrl,
} from '@/server/services/attachment.service';
import { getAuthenticatedContext } from '@/server/supabase/client';

export const dynamic = 'force-dynamic';

const uuidSchema = z.string().uuid();

export async function GET(
  request: Request,
  context: { params: Promise<{ attachmentId: string }> },
) {
  const auth = await getAuthenticatedContext(request, { allowUnverified: false });
  if (!auth) {
    return apiError('UNAUTHORIZED', 'Authentication required.');
  }

  const rateError = enforceRateLimit(
    request,
    `attachments:access:${auth.user.id}`,
    180,
    60_000,
  );
  if (rateError) return rateError;

  const { attachmentId } = await context.params;
  if (!uuidSchema.safeParse(attachmentId).success) {
    return apiError('VALIDATION_ERROR', 'Invalid attachment ID.');
  }

  const url = new URL(request.url);
  const download = url.searchParams.get('download') === '1';

  const result = await getAttachmentAccessUrl(
    auth.supabase,
    attachmentId,
    download,
  );
  if (!result.ok) {
    return apiError(result.code, result.message, {
      expired: Boolean(result.expired),
    });
  }

  if (url.searchParams.get('redirect') === '1') {
    return Response.redirect(result.data.signedUrl, 302);
  }

  return apiOk(result.data);
}

export async function DELETE(
  request: Request,
  context: { params: Promise<{ attachmentId: string }> },
) {
  const csrfError = verifySameOriginRequest(request);
  if (csrfError) return csrfError;

  const auth = await getAuthenticatedContext(request, { allowUnverified: false });
  if (!auth) {
    return apiError('UNAUTHORIZED', 'Authentication required.');
  }

  const { attachmentId } = await context.params;
  if (!uuidSchema.safeParse(attachmentId).success) {
    return apiError('VALIDATION_ERROR', 'Invalid attachment ID.');
  }

  const result = await cancelPendingAttachment(
    auth.supabase,
    attachmentId,
    auth.user.id,
  );
  if (!result.ok) {
    return apiError(result.code, result.message);
  }

  return apiOk(result.data);
}

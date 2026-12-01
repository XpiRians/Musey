import { z } from 'zod';
import { apiError, apiOk } from '@/server/http/response';
import { verifySameOriginRequest } from '@/server/http/security';
import { removeContact } from '@/server/services/contact.service';
import { getAuthenticatedContext } from '@/server/supabase/client';

const uuidSchema = z.string().uuid();

export async function DELETE(
  request: Request,
  context: { params: Promise<{ contactUserId: string }> },
) {
  const csrfError = verifySameOriginRequest(request);
  if (csrfError) return csrfError;

  const auth = await getAuthenticatedContext(request, { allowUnverified: false });
  if (!auth) {
    return apiError('UNAUTHORIZED', 'Authentication required.');
  }

  const { contactUserId } = await context.params;
  if (!uuidSchema.safeParse(contactUserId).success) {
    return apiError('VALIDATION_ERROR', 'Invalid contact user ID.');
  }

  const result = await removeContact(
    auth.supabase,
    auth.user.id,
    contactUserId,
  );
  if (!result.ok) {
    return apiError(result.code, result.message, result.details);
  }

  return apiOk(result.data);
}

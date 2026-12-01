import type { z } from 'zod';
import { apiError } from './response';

export async function parseJsonBody<T = unknown>(
  request: Request,
): Promise<{ ok: true; data: T } | { ok: false; response: ReturnType<typeof apiError> }>;
export async function parseJsonBody<T>(
  request: Request,
  schema: z.ZodType<T>,
): Promise<{ ok: true; data: T } | { ok: false; response: ReturnType<typeof apiError> }>;
export async function parseJsonBody<T = unknown>(
  request: Request,
  schema?: z.ZodType<T>,
): Promise<{ ok: true; data: T } | { ok: false; response: ReturnType<typeof apiError> }> {
  let raw: unknown;
  try {
    raw = await request.json();
  } catch {
    return {
      ok: false,
      response: apiError('BAD_REQUEST', 'Invalid JSON request body.'),
    };
  }

  if (!schema) {
    return { ok: true, data: raw as T };
  }

  const parsed = schema.safeParse(raw);
  if (!parsed.success) {
    return {
      ok: false,
      response: apiError(
        'VALIDATION_ERROR',
        parsed.error.issues[0]?.message || 'Invalid request body.',
        parsed.error.flatten().fieldErrors,
      ),
    };
  }

  return { ok: true, data: parsed.data };
}

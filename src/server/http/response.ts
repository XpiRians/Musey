import { NextResponse } from 'next/server';
import type {
  ApiErrorCode,
  ApiFailure,
  ApiPaginationMeta,
  ApiSuccess,
  ClientPlatform,
} from '@/contracts';

const STATUS_BY_CODE: Record<ApiErrorCode, number> = {
  BAD_REQUEST: 400,
  UNAUTHORIZED: 401,
  FORBIDDEN: 403,
  NOT_FOUND: 404,
  CONFLICT: 409,
  VALIDATION_ERROR: 422,
  RATE_LIMITED: 429,
  NOT_IMPLEMENTED: 501,
  INTERNAL_ERROR: 500,
  INVALID_CREDENTIALS: 401,
  EMAIL_NOT_VERIFIED: 403,
  EMAIL_ALREADY_REGISTERED: 409,
  USERNAME_TAKEN: 409,
  INVALID_OR_EXPIRED_TOKEN: 401,
};

export function apiOk<T>(
  data: T,
  meta?: ApiPaginationMeta,
  status = 200,
): NextResponse<ApiSuccess<T>> {
  const payload: ApiSuccess<T> = meta ? { ok: true, data, meta } : { ok: true, data };
  return NextResponse.json(payload, { status });
}

export function apiError(
  code: ApiErrorCode,
  message: string,
  details?: unknown,
  statusOverride?: number,
): NextResponse<ApiFailure> {
  const status = statusOverride ?? STATUS_BY_CODE[code] ?? 500;
  return NextResponse.json(
    {
      ok: false,
      error: {
        code,
        message,
        ...(details !== undefined ? { details } : {}),
      },
    },
    { status },
  );
}

export function parseClientPlatform(headers: Headers): ClientPlatform {
  const raw = headers.get('x-musey-platform')?.toLowerCase().trim();
  if (raw === 'android' || raw === 'windows') {
    return raw;
  }
  return 'web';
}

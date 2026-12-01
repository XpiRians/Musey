import { NextResponse } from 'next/server';
import type { EmailOtpType } from '@supabase/supabase-js';
import { sanitizeRedirectPath } from '@/server/http/redirect';
import { createSupabaseServerClient } from '@/server/supabase/client';

const SUPPORTED_OTP_TYPES = new Set<EmailOtpType>([
  'signup',
  'recovery',
  'email_change',
  'email',
]);

export async function GET(request: Request) {
  const requestUrl = new URL(request.url);
  const code = requestUrl.searchParams.get('code');
  const tokenHash = requestUrl.searchParams.get('token_hash');
  const typeParam = requestUrl.searchParams.get('type');
  const nextPath = sanitizeRedirectPath(
    requestUrl.searchParams.get('next'),
    '/auth/verify?verified=1',
  );

  const errorCode = requestUrl.searchParams.get('error_code');
  const errorParam = requestUrl.searchParams.get('error');
  const isRecoveryFlow =
    typeParam === 'recovery' || nextPath.startsWith('/auth/reset-password');

  if (errorParam || errorCode) {
    const failureTarget = isRecoveryFlow
      ? '/auth/reset-password?error=expired'
      : '/auth/verify?error=expired';
    return NextResponse.redirect(new URL(failureTarget, requestUrl.origin));
  }

  const supabase = await createSupabaseServerClient();

  if (code) {
    const { error } = await supabase.auth.exchangeCodeForSession(code);
    if (!error) {
      return NextResponse.redirect(new URL(nextPath, requestUrl.origin));
    }
  } else if (
    tokenHash &&
    typeParam &&
    SUPPORTED_OTP_TYPES.has(typeParam as EmailOtpType)
  ) {
    const { error } = await supabase.auth.verifyOtp({
      token_hash: tokenHash,
      type: typeParam as EmailOtpType,
    });
    if (!error) {
      const verifiedTarget =
        typeParam === 'recovery' ? '/auth/reset-password' : nextPath;
      return NextResponse.redirect(new URL(verifiedTarget, requestUrl.origin));
    }
  }

  const fallbackError = isRecoveryFlow
    ? '/auth/reset-password?error=expired'
    : '/auth/verify?error=expired';
  return NextResponse.redirect(new URL(fallbackError, requestUrl.origin));
}

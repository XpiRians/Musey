import type { SupabaseClient } from '@supabase/supabase-js';
import type {
  ApiErrorCode,
  LoginRequestDto,
  LoginResponseDto,
  RegisterRequestDto,
  RegisterResponseDto,
} from '@/contracts';
import { createSupabaseServerClient } from '@/server/supabase/client';
import {
  checkUsernameAvailability,
  getOrHydrateOwnProfile,
} from './profile.service';

export type AuthServiceResult<T> =
  | { ok: true; data: T }
  | { ok: false; code: ApiErrorCode; message: string; details?: unknown };

export async function registerUserAccount(
  origin: string,
  input: RegisterRequestDto,
): Promise<AuthServiceResult<RegisterResponseDto>> {
  const availability = await checkUsernameAvailability(input.username);
  if (!availability.ok) {
    return {
      ok: false,
      code: availability.code,
      message: availability.message,
      details: availability.details,
    };
  }

  if (!availability.data.available) {
    return {
      ok: false,
      code: 'USERNAME_TAKEN',
      message: availability.data.reason || 'Username is already taken.',
    };
  }

  const supabase = await createSupabaseServerClient();
  const redirectTarget = `${origin}/auth/callback?next=${encodeURIComponent(
    '/auth/verify?verified=1',
  )}`;

  const { data, error } = await supabase.auth.signUp({
    email: input.email,
    password: input.password,
    options: {
      emailRedirectTo: redirectTarget,
      data: {
        username: input.username.trim(),
        display_name: input.displayName.trim(),
        preferred_locale: input.preferredLocale ?? 'en',
      },
    },
  });

  if (error) {
    const msg = error.message.toLowerCase();
    if (msg.includes('already registered') || msg.includes('already exists')) {
      return {
        ok: false,
        code: 'EMAIL_ALREADY_REGISTERED',
        message: 'An account with this email address already exists.',
      };
    }

    if (
      msg.includes('database error saving new user') ||
      msg.includes('duplicate') ||
      msg.includes('unique')
    ) {
      return {
        ok: false,
        code: 'USERNAME_TAKEN',
        message:
          'Unable to reserve that username or create your profile. Verify the username is unique and database migration 0001 is active.',
      };
    }

    if (msg.includes('rate limit') || error.status === 429) {
      return {
        ok: false,
        code: 'RATE_LIMITED',
        message: 'Too many signup attempts. Please wait before trying again.',
      };
    }

    if (
      error.code === 'weak_password' ||
      msg.includes('weak') ||
      msg.includes('pwned') ||
      msg.includes('password should')
    ) {
      return {
        ok: false,
        code: 'VALIDATION_ERROR',
        message:
          'This password is too weak or appears in known data breaches. Choose a longer memorable passphrase.',
      };
    }

    return {
      ok: false,
      code: 'BAD_REQUEST',
      message: error.message,
    };
  }

  // When email confirmation is enabled, Supabase returns an empty identities array
  // for an already-confirmed duplicate email rather than throwing an error.
  if (data.user && Array.isArray(data.user.identities) && data.user.identities.length === 0) {
    return {
      ok: false,
      code: 'EMAIL_ALREADY_REGISTERED',
      message: 'An account with this email address already exists.',
    };
  }

  if (!data.user) {
    return {
      ok: false,
      code: 'INTERNAL_ERROR',
      message: 'Account creation did not return a user record.',
    };
  }

  // Enforce verified-only access: if a session somehow exists while email is unconfirmed, clear it.
  if (!data.user.email_confirmed_at && data.session) {
    await supabase.auth.signOut();
  }

  return {
    ok: true,
    data: {
      userId: data.user.id,
      email: data.user.email ?? input.email,
      username: input.username.trim(),
      displayName: input.displayName.trim(),
      requiresEmailVerification: !data.user.email_confirmed_at,
    },
  };
}

export async function loginUserWithPassword(
  input: LoginRequestDto,
  includeBearerToken = false,
): Promise<AuthServiceResult<LoginResponseDto>> {
  const supabase = await createSupabaseServerClient();
  const { data, error } = await supabase.auth.signInWithPassword({
    email: input.email,
    password: input.password,
  });

  if (error) {
    const msg = error.message.toLowerCase();
    if (msg.includes('email not confirmed')) {
      return {
        ok: false,
        code: 'EMAIL_NOT_VERIFIED',
        message:
          'Please verify your email address before signing in to MUSEY.',
      };
    }

    if (msg.includes('rate limit') || error.status === 429) {
      return {
        ok: false,
        code: 'RATE_LIMITED',
        message: 'Too many sign-in attempts. Please wait and try again.',
      };
    }

    return {
      ok: false,
      code: 'INVALID_CREDENTIALS',
      message: 'Invalid email or password.',
    };
  }

  if (!data.user) {
    return {
      ok: false,
      code: 'INVALID_CREDENTIALS',
      message: 'Invalid email or password.',
    };
  }

  if (!data.user.email_confirmed_at) {
    await supabase.auth.signOut();
    return {
      ok: false,
      code: 'EMAIL_NOT_VERIFIED',
      message:
        'Your email address has not been verified yet. Check your inbox or request a new verification link.',
    };
  }

  const profile = await getOrHydrateOwnProfile(supabase, data.user);

  return {
    ok: true,
    data: {
      user: {
        id: data.user.id,
        email: data.user.email ?? input.email,
        emailConfirmed: Boolean(data.user.email_confirmed_at),
      },
      profile,
      ...(includeBearerToken && data.session?.access_token
        ? { accessToken: data.session.access_token }
        : {}),
    },
  };
}

export async function resendSignupVerificationEmail(
  origin: string,
  email: string,
): Promise<AuthServiceResult<{ sent: true }>> {
  const supabase = await createSupabaseServerClient();
  const redirectTarget = `${origin}/auth/callback?next=${encodeURIComponent(
    '/auth/verify?verified=1',
  )}`;

  const { error } = await supabase.auth.resend({
    type: 'signup',
    email,
    options: {
      emailRedirectTo: redirectTarget,
    },
  });

  if (error) {
    const msg = error.message.toLowerCase();
    if (msg.includes('rate limit') || error.status === 429) {
      return {
        ok: false,
        code: 'RATE_LIMITED',
        message: 'Please wait before requesting another verification email.',
      };
    }
    return {
      ok: false,
      code: 'BAD_REQUEST',
      message: error.message,
    };
  }

  return { ok: true, data: { sent: true } };
}

export async function sendPasswordRecoveryEmail(
  origin: string,
  email: string,
): Promise<AuthServiceResult<{ sent: true }>> {
  const supabase = await createSupabaseServerClient();
  const redirectTarget = `${origin}/auth/callback?next=${encodeURIComponent(
    '/auth/reset-password',
  )}`;

  const { error } = await supabase.auth.resetPasswordForEmail(email, {
    redirectTo: redirectTarget,
  });

  if (error) {
    const msg = error.message.toLowerCase();
    if (msg.includes('rate limit') || error.status === 429) {
      return {
        ok: false,
        code: 'RATE_LIMITED',
        message: 'Please wait before requesting another recovery email.',
      };
    }
    // Avoid exposing whether an arbitrary email exists unless Supabase enforces a rate limit.
  }

  return { ok: true, data: { sent: true } };
}

export async function updateAuthenticatedPassword(
  supabase: SupabaseClient,
  newPassword: string,
): Promise<AuthServiceResult<{ updated: true }>> {
  const { error } = await supabase.auth.updateUser({
    password: newPassword,
  });

  if (error) {
    const msg = error.message.toLowerCase();
    if (msg.includes('same password')) {
      return {
        ok: false,
        code: 'VALIDATION_ERROR',
        message: 'New password must be different from your current password.',
      };
    }
    if (
      error.code === 'weak_password' ||
      msg.includes('weak') ||
      msg.includes('pwned') ||
      msg.includes('password should')
    ) {
      return {
        ok: false,
        code: 'VALIDATION_ERROR',
        message:
          'This password is too weak or appears in known data breaches. Choose a longer memorable passphrase.',
      };
    }
    return {
      ok: false,
      code: 'BAD_REQUEST',
      message: error.message,
    };
  }

  return { ok: true, data: { updated: true } };
}

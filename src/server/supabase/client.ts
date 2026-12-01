import { cookies } from 'next/headers';
import { createServerClient } from '@supabase/ssr';
import { createClient, type SupabaseClient, type User } from '@supabase/supabase-js';
import { getPublicSupabaseConfig } from '@/server/env';

function requireSupabaseConfig() {
  const config = getPublicSupabaseConfig();
  if (!config) {
    throw new Error(
      'Supabase environment variables NEXT_PUBLIC_SUPABASE_URL and NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY are required.',
    );
  }
  return config;
}

export async function createSupabaseServerClient(): Promise<SupabaseClient> {
  const { url, publishableKey } = requireSupabaseConfig();
  const cookieStore = await cookies();

  return createServerClient(url, publishableKey, {
    cookies: {
      getAll() {
        return cookieStore.getAll();
      },
      setAll(cookiesToSet) {
        try {
          for (const { name, value, options } of cookiesToSet) {
            cookieStore.set(name, value, options);
          }
        } catch {
          // Called from a read-only Server Component; proxy.ts persists refreshed cookies.
        }
      },
    },
  });
}

export function createSupabaseTokenClient(accessToken: string): SupabaseClient {
  const { url, publishableKey } = requireSupabaseConfig();
  return createClient(url, publishableKey, {
    global: {
      headers: {
        Authorization: `Bearer ${accessToken}`,
      },
    },
    auth: {
      persistSession: false,
      autoRefreshToken: false,
      detectSessionInUrl: false,
    },
  });
}

export function createSupabaseAnonClient(): SupabaseClient {
  const { url, publishableKey } = requireSupabaseConfig();
  return createClient(url, publishableKey, {
    auth: {
      persistSession: false,
      autoRefreshToken: false,
      detectSessionInUrl: false,
    },
  });
}

export interface AuthenticatedContext {
  supabase: SupabaseClient;
  user: User;
  authType: 'bearer' | 'cookie';
}

export function extractBearerToken(request?: Request): string | null {
  if (!request) return null;
  const header = request.headers.get('authorization');
  if (!header) return null;
  const match = /^Bearer\s+(.+)$/i.exec(header.trim());
  return match?.[1]?.trim() || null;
}

/**
 * Verifies caller identity directly against Supabase Auth (never trusts client-supplied user IDs).
 * Supports both web SSR cookies and native Authorization: Bearer JWT tokens.
 */
export async function getAuthenticatedContext(
  request?: Request,
  options?: { allowUnverified?: boolean },
): Promise<AuthenticatedContext | null> {
  const bearerToken = extractBearerToken(request);

  if (bearerToken) {
    const supabase = createSupabaseTokenClient(bearerToken);
    const { data, error } = await supabase.auth.getUser(bearerToken);
    if (error || !data.user) {
      return null;
    }
    if (!options?.allowUnverified && !data.user.email_confirmed_at) {
      return null;
    }
    return { supabase, user: data.user, authType: 'bearer' };
  }

  const supabase = await createSupabaseServerClient();
  const { data, error } = await supabase.auth.getUser();
  if (error || !data.user) {
    return null;
  }
  if (!options?.allowUnverified && !data.user.email_confirmed_at) {
    return null;
  }

  return { supabase, user: data.user, authType: 'cookie' };
}

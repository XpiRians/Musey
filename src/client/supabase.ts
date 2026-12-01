'use client';

import { createBrowserClient } from '@supabase/ssr';
import type { SupabaseClient } from '@supabase/supabase-js';

let browserClient: SupabaseClient | null = null;
let authSyncBound = false;
let lastRealtimeToken: string | null = null;

export function getSupabaseBrowserClient(): SupabaseClient {
  if (!browserClient) {
    const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
    const key = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;

    if (!url || !key) {
      throw new Error(
        'Missing NEXT_PUBLIC_SUPABASE_URL or NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY.',
      );
    }

    browserClient = createBrowserClient(url, key);
  }

  if (!authSyncBound && typeof window !== 'undefined') {
    authSyncBound = true;
    browserClient.auth.onAuthStateChange((_, session) => {
      const token = session?.access_token ?? '';
      if (token && token !== lastRealtimeToken) {
        lastRealtimeToken = token;
        void browserClient?.realtime.setAuth(token);
      } else if (!token && lastRealtimeToken !== '') {
        lastRealtimeToken = '';
        void browserClient?.realtime.setAuth(null);
      }
    });
  }

  return browserClient;
}

/**
 * Ensures the browser Realtime WebSocket carries the current user's JWT
 * before subscribing to RLS-protected postgres_changes channels.
 */
export async function syncSupabaseRealtimeAuth(
  client: SupabaseClient = getSupabaseBrowserClient(),
): Promise<boolean> {
  try {
    const { data, error } = await client.auth.getSession();
    if (error || !data.session?.access_token) {
      return false;
    }

    const token = data.session.access_token;
    if (token !== lastRealtimeToken) {
      lastRealtimeToken = token;
      await client.realtime.setAuth(token);
    }
    return true;
  } catch {
    return false;
  }
}

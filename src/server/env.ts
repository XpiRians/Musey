export interface PublicSupabaseConfig {
  url: string;
  publishableKey: string;
}

export function getPublicSupabaseConfig(): PublicSupabaseConfig | null {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL?.trim();
  const publishableKey =
    process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY?.trim();

  if (!url || !publishableKey) {
    return null;
  }

  return { url, publishableKey };
}

export function getAppMetadata() {
  return {
    name: process.env.NEXT_PUBLIC_APP_NAME?.trim() || 'MUSEY',
    url: process.env.NEXT_PUBLIC_APP_URL?.trim() || 'http://localhost:3000',
  };
}

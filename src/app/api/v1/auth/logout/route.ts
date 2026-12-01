import { apiOk } from '@/server/http/response';
import { verifySameOriginRequest } from '@/server/http/security';
import { createSupabaseServerClient } from '@/server/supabase/client';

export async function POST(request: Request) {
  const csrfError = verifySameOriginRequest(request);
  if (csrfError) return csrfError;

  const supabase = await createSupabaseServerClient();
  await supabase.auth.signOut();

  return apiOk({ loggedOut: true });
}

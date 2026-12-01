import { redirect } from 'next/navigation';
import { LoginForm } from '@/components/auth/LoginForm';
import { sanitizeRedirectPath } from '@/server/http/redirect';
import { getAuthenticatedContext } from '@/server/supabase/client';

export const dynamic = 'force-dynamic';

export default async function LoginPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const auth = await getAuthenticatedContext();
  if (auth) {
    redirect('/');
  }

  const params = await searchParams;
  const rawNext = typeof params.next === 'string' ? params.next : '/';
  const sanitizedNext = sanitizeRedirectPath(rawNext, '/');
  const nextPath = sanitizedNext.startsWith('/auth/') ? '/' : sanitizedNext;

  return <LoginForm nextPath={nextPath} />;
}

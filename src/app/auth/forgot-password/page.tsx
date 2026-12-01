import { redirect } from 'next/navigation';
import { ForgotPasswordForm } from '@/components/auth/ForgotPasswordForm';
import { getAuthenticatedContext } from '@/server/supabase/client';

export const dynamic = 'force-dynamic';

export default async function ForgotPasswordPage() {
  const auth = await getAuthenticatedContext();
  if (auth) {
    redirect('/');
  }

  return <ForgotPasswordForm />;
}

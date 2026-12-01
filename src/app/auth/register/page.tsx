import { redirect } from 'next/navigation';
import { RegisterForm } from '@/components/auth/RegisterForm';
import { getAuthenticatedContext } from '@/server/supabase/client';

export const dynamic = 'force-dynamic';

export default async function RegisterPage() {
  const auth = await getAuthenticatedContext();
  if (auth) {
    redirect('/');
  }

  return <RegisterForm />;
}

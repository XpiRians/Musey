import { ResetPasswordForm } from '@/components/auth/ResetPasswordForm';
import { getAuthenticatedContext } from '@/server/supabase/client';

export const dynamic = 'force-dynamic';

export default async function ResetPasswordPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const params = await searchParams;
  const auth = await getAuthenticatedContext(undefined, { allowUnverified: false });
  const expiredError = params.error === 'expired';

  return (
    <ResetPasswordForm
      hasSession={Boolean(auth)}
      expiredError={expiredError}
    />
  );
}

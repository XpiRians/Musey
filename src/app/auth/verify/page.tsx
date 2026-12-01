import { VerifyForm } from '@/components/auth/VerifyForm';
import { getAuthenticatedContext } from '@/server/supabase/client';

export const dynamic = 'force-dynamic';

export default async function VerifyPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const params = await searchParams;
  const auth = await getAuthenticatedContext(undefined, { allowUnverified: true });

  const isVerifiedSession = Boolean(auth?.user.email_confirmed_at);
  const verifiedParam = params.verified === '1';
  const expiredError = params.error === 'expired';
  const justCreated = params.created === '1';
  const emailFromParam =
    typeof params.email === 'string' ? params.email : auth?.user.email ?? '';

  return (
    <VerifyForm
      initialEmail={emailFromParam}
      verified={isVerifiedSession || (verifiedParam && isVerifiedSession)}
      expiredError={expiredError && !isVerifiedSession}
      justCreated={justCreated}
    />
  );
}

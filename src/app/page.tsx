import { redirect } from 'next/navigation';
import { MessengerShell } from '@/components/messenger/MessengerShell';
import { listMyContacts } from '@/server/services/contact.service';
import { getHealthStatus } from '@/server/services/health.service';
import { listMyConversations } from '@/server/services/messaging.service';
import { getOrHydrateOwnProfile } from '@/server/services/profile.service';
import { MUSEY_STAGE_ROADMAP } from '@/server/services/roadmap.service';
import { getAuthenticatedContext } from '@/server/supabase/client';

export const dynamic = 'force-dynamic';

export default async function HomePage() {
  const auth = await getAuthenticatedContext(undefined, {
    allowUnverified: true,
  });

  if (!auth) {
    redirect('/auth/login?next=/');
  }

  if (!auth.user.email_confirmed_at) {
    const emailQuery = auth.user.email
      ? `?email=${encodeURIComponent(auth.user.email)}`
      : '';
    redirect(`/auth/verify${emailQuery}`);
  }

  const [profile, convResult, contactResult] = await Promise.all([
    getOrHydrateOwnProfile(auth.supabase, auth.user),
    listMyConversations(auth.supabase, auth.user.id),
    listMyContacts(auth.supabase, auth.user.id),
  ]);

  const initialHealth = {
    ...getHealthStatus(),
    requestPlatform: 'web' as const,
  };

  return (
    <MessengerShell
      initialHealth={initialHealth}
      initialStages={MUSEY_STAGE_ROADMAP}
      initialUser={{
        id: auth.user.id,
        email: auth.user.email ?? '',
        emailConfirmed: Boolean(auth.user.email_confirmed_at),
      }}
      initialProfile={profile}
      initialConversations={convResult.ok ? convResult.data : []}
      initialContacts={contactResult.ok ? contactResult.data : []}
    />
  );
}

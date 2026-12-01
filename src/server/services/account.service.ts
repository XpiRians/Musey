import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { getPublicSupabaseConfig } from '@/server/env';

export async function deleteOwnAccount(
  supabase: SupabaseClient,
  userId: string,
): Promise<
  | { ok: true; data: { accountCleared: true; hardDeletedAuth: boolean } }
  | { ok: false; code: 'INTERNAL_ERROR'; message: string }
> {
  // 1. Remove user's uploaded avatar files from Storage
  try {
    const { data: avatarFiles } = await supabase.storage
      .from('avatars')
      .list(userId, { limit: 100 });
    if (Array.isArray(avatarFiles) && avatarFiles.length > 0) {
      const paths = avatarFiles
        .filter((f) => f.name)
        .map((f) => `${userId}/${f.name}`);
      if (paths.length > 0) {
        await supabase.storage.from('avatars').remove(paths);
      }
    }
  } catch {
    // Best-effort avatar purge; continue account erasure cleanly.
  }

  // 2. Remove pending/owned attachment objects uploaded by user
  try {
    const { data: userAttachments } = await supabase
      .from('message_attachments')
      .select('id, storage_path')
      .eq('uploader_id', userId)
      .is('deleted_from_storage_at', null);
    if (Array.isArray(userAttachments) && userAttachments.length > 0) {
      const paths = userAttachments.map(
        (a: { storage_path: string }) => a.storage_path,
      );
      await supabase.storage.from('attachments').remove(paths);
      await supabase
        .from('message_attachments')
        .update({
          status: 'expired',
          deleted_from_storage_at: new Date().toISOString(),
        })
        .eq('uploader_id', userId);
    }
  } catch {
    // Continue cleanup.
  }

  // 3. Erase user contacts, notifications, blocks, preferences & push subscriptions
  await Promise.all([
    supabase.from('contacts').delete().eq('owner_id', userId),
    supabase.from('notifications').delete().eq('user_id', userId),
    supabase.from('push_subscriptions').delete().eq('user_id', userId),
    supabase.from('user_preferences').delete().eq('user_id', userId),
    supabase.from('user_blocks').delete().eq('blocker_id', userId),
  ]);

  // 4. Hard-delete auth.users record when server service key is present (cascades profiles cleanly),
  // otherwise scrub PII from profile and mark deleted_at while signing out session.
  const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY?.trim();
  const publicCfg = getPublicSupabaseConfig();

  if (serviceKey && publicCfg) {
    const adminClient = createClient(publicCfg.url, serviceKey, {
      auth: { persistSession: false, autoRefreshToken: false },
    });
    const { error: deleteUserErr } = await adminClient.auth.admin.deleteUser(userId);
    if (deleteUserErr) {
      return {
        ok: false,
        code: 'INTERNAL_ERROR',
        message: 'Could not erase authentication account record.',
      };
    }
    await supabase.auth.signOut();
    return {
      ok: true,
      data: { accountCleared: true, hardDeletedAuth: true },
    };
  }

  const anonymizedUsername = `deleted_${userId.replace(/-/g, '').slice(0, 12)}`;
  const profilePatch: Record<string, unknown> = {
    username: anonymizedUsername,
    display_name: 'Deleted User',
    avatar_url: null,
    bio: '',
    discoverable_by_username: false,
    avatar_visibility: 'nobody',
    bio_visibility: 'nobody',
    deleted_at: new Date().toISOString(),
  };

  const primaryErase = await supabase
    .from('profiles')
    .update(profilePatch)
    .eq('id', userId);

  if (primaryErase.error?.code === '42703') {
    delete profilePatch.deleted_at;
    await supabase.from('profiles').update(profilePatch).eq('id', userId);
  }

  await supabase.auth.signOut();

  return {
    ok: true,
    data: { accountCleared: true, hardDeletedAuth: false },
  };
}

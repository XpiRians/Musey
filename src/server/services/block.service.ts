import type { SupabaseClient } from '@supabase/supabase-js';
import type { UserBlockItem } from '@/contracts';
import { fetchVisibleProfilesMap } from './privacy.service';

export async function listBlockedUsers(
  supabase: SupabaseClient,
  userId: string,
): Promise<{ ok: true; data: UserBlockItem[] }> {
  const { data: blockRows, error } = await supabase
    .from('user_blocks')
    .select('blocked_id, created_at')
    .eq('blocker_id', userId)
    .order('created_at', { ascending: false });

  if (error || !blockRows || blockRows.length === 0) {
    return { ok: true, data: [] };
  }

  const rows = blockRows as Array<{ blocked_id: string; created_at: string }>;
  const ids = rows.map((r) => r.blocked_id);
  const profileMap = await fetchVisibleProfilesMap(supabase, ids);

  const result: UserBlockItem[] = [];
  for (const row of rows) {
    const user = profileMap.get(row.blocked_id) ?? {
      id: row.blocked_id,
      username: 'deleted_user',
      displayName: 'Deleted User',
      avatarUrl: null,
      bio: '',
      isOnline: false,
      lastSeenAt: null,
    };
    result.push({
      blockedUserId: row.blocked_id,
      createdAt: row.created_at,
      user,
    });
  }

  return { ok: true, data: result };
}

export async function blockUser(
  supabase: SupabaseClient,
  blockerId: string,
  targetUserId: string,
): Promise<
  | { ok: true; data: { blockedUserId: string } }
  | { ok: false; code: 'VALIDATION_ERROR' | 'INTERNAL_ERROR'; message: string }
> {
  if (blockerId === targetUserId) {
    return {
      ok: false,
      code: 'VALIDATION_ERROR',
      message: 'You cannot block yourself.',
    };
  }

  const { error } = await supabase.from('user_blocks').upsert(
    {
      blocker_id: blockerId,
      blocked_id: targetUserId,
    },
    { onConflict: 'blocker_id,blocked_id' },
  );

  if (error) {
    return {
      ok: false,
      code: 'INTERNAL_ERROR',
      message: 'Could not block user. Verify migration 0006 is applied.',
    };
  }

  return { ok: true, data: { blockedUserId: targetUserId } };
}

export async function unblockUser(
  supabase: SupabaseClient,
  blockerId: string,
  targetUserId: string,
): Promise<
  | { ok: true; data: { unblockedUserId: string } }
  | { ok: false; code: 'INTERNAL_ERROR'; message: string }
> {
  const { error } = await supabase
    .from('user_blocks')
    .delete()
    .eq('blocker_id', blockerId)
    .eq('blocked_id', targetUserId);

  if (error) {
    return {
      ok: false,
      code: 'INTERNAL_ERROR',
      message: 'Could not unblock user.',
    };
  }

  return { ok: true, data: { unblockedUserId: targetUserId } };
}

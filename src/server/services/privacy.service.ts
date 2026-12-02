import type { SupabaseClient } from '@supabase/supabase-js';
import type {
  PrivacyExceptionItem,
  PrivacyExceptionRule,
  PrivacySettingKey,
  ProfileThemeSettings,
  PublicUserSummary,
} from '@/contracts';

interface VisibleProfileRpcRow {
  id: string;
  username: string;
  display_name: string;
  avatar_url: string | null;
  bio: string | null;
  birth_date: string | null;
  last_seen_at: string | null;
  online_allowed: boolean;
  can_write_first: boolean;
  can_invite_to_group: boolean;
  can_view_shared_groups: boolean;
  profile_posts_visible: boolean;
  can_call?: boolean;
  profile_theme?: ProfileThemeSettings | null;
}

export async function fetchVisibleProfilesMap(
  supabase: SupabaseClient,
  targetIds: string[],
  simulatedViewerId?: string | null,
): Promise<Map<string, PublicUserSummary>> {
  const uniqueIds = Array.from(new Set(targetIds.filter(Boolean)));
  const map = new Map<string, PublicUserSummary>();
  if (uniqueIds.length === 0) return map;

  const { data, error } = await supabase.rpc('get_visible_profiles_batch', {
    target_ids: uniqueIds,
    simulated_viewer_id: simulatedViewerId ?? null,
  });

  if (!error && Array.isArray(data)) {
    for (const row of data as VisibleProfileRpcRow[]) {
      map.set(row.id, {
        id: row.id,
        username: row.username,
        displayName: row.display_name,
        avatarUrl: row.avatar_url,
        bio: row.bio ?? '',
        isOnline: false,
        lastSeenAt: row.last_seen_at,
        birthDate: row.birth_date,
        onlineAllowed: row.online_allowed,
        canWriteFirst: row.can_write_first,
        canInviteToGroup: row.can_invite_to_group,
        canViewSharedGroups: row.can_view_shared_groups,
        profilePostsVisible: row.profile_posts_visible,
        canCall: row.can_call ?? true,
        profileTheme: row.profile_theme ?? null,
      });
    }
    return map;
  }

  // Fallback when migration 0007 is not yet applied remotely
  if (!simulatedViewerId) {
    const fallback = await supabase
      .from('profiles')
      .select('id, username, display_name, avatar_url, bio, avatar_visibility, bio_visibility')
      .in('id', uniqueIds);

    for (const row of (fallback.data ?? []) as Array<{
      id: string;
      username: string;
      display_name: string;
      avatar_url: string | null;
      bio: string | null;
      avatar_visibility?: string | null;
      bio_visibility?: string | null;
    }>) {
      map.set(row.id, {
        id: row.id,
        username: row.username,
        displayName: row.display_name,
        avatarUrl: row.avatar_visibility === 'nobody' ? null : row.avatar_url,
        bio: row.bio_visibility === 'nobody' ? '' : (row.bio ?? ''),
        isOnline: false,
        lastSeenAt: null,
        onlineAllowed: true,
        canWriteFirst: true,
        canInviteToGroup: true,
        canViewSharedGroups: true,
        profilePostsVisible: true,
      });
    }
  }

  return map;
}

export async function listPrivacyExceptions(
  supabase: SupabaseClient,
  ownerId: string,
): Promise<{ ok: true; data: PrivacyExceptionItem[] }> {
  const { data, error } = await supabase
    .from('profile_privacy_exceptions')
    .select('setting_key, target_user_id, rule, created_at')
    .eq('owner_id', ownerId)
    .order('created_at', { ascending: false });

  if (error || !data || data.length === 0) {
    return { ok: true, data: [] };
  }

  const rows = data as Array<{
    setting_key: PrivacySettingKey;
    target_user_id: string;
    rule: PrivacyExceptionRule;
    created_at: string;
  }>;

  const userMap = await fetchVisibleProfilesMap(
    supabase,
    rows.map((r) => r.target_user_id),
  );

  return {
    ok: true,
    data: rows.map((r) => ({
      settingKey: r.setting_key,
      targetUserId: r.target_user_id,
      rule: r.rule,
      createdAt: r.created_at,
      user: userMap.get(r.target_user_id),
    })),
  };
}

export async function upsertPrivacyException(
  supabase: SupabaseClient,
  ownerId: string,
  settingKey: PrivacySettingKey,
  targetUserId: string,
  rule: PrivacyExceptionRule,
): Promise<
  | { ok: true; data: PrivacyExceptionItem }
  | { ok: false; code: 'VALIDATION_ERROR' | 'INTERNAL_ERROR'; message: string }
> {
  if (ownerId === targetUserId) {
    return {
      ok: false,
      code: 'VALIDATION_ERROR',
      message: 'Cannot add yourself as a privacy exception.',
    };
  }

  const { data, error } = await supabase
    .from('profile_privacy_exceptions')
    .upsert(
      {
        owner_id: ownerId,
        setting_key: settingKey,
        target_user_id: targetUserId,
        rule,
      },
      { onConflict: 'owner_id,setting_key,target_user_id' },
    )
    .select('setting_key, target_user_id, rule, created_at')
    .single();

  if (error || !data) {
    return {
      ok: false,
      code: 'INTERNAL_ERROR',
      message: 'Could not save privacy exception. Verify migration 0007 is applied.',
    };
  }

  const userMap = await fetchVisibleProfilesMap(supabase, [targetUserId]);
  const row = data as {
    setting_key: PrivacySettingKey;
    target_user_id: string;
    rule: PrivacyExceptionRule;
    created_at: string;
  };

  return {
    ok: true,
    data: {
      settingKey: row.setting_key,
      targetUserId: row.target_user_id,
      rule: row.rule,
      createdAt: row.created_at,
      user: userMap.get(targetUserId),
    },
  };
}

export async function deletePrivacyException(
  supabase: SupabaseClient,
  ownerId: string,
  settingKey: PrivacySettingKey,
  targetUserId: string,
): Promise<{ ok: true; data: { removed: true } }> {
  await supabase
    .from('profile_privacy_exceptions')
    .delete()
    .eq('owner_id', ownerId)
    .eq('setting_key', settingKey)
    .eq('target_user_id', targetUserId);

  return { ok: true, data: { removed: true } };
}

export async function getPrivacyPreviewForViewer(
  supabase: SupabaseClient,
  ownerId: string,
  viewerUserId: string,
): Promise<
  | { ok: true; data: PublicUserSummary }
  | { ok: false; code: 'INTERNAL_ERROR'; message: string }
> {
  const map = await fetchVisibleProfilesMap(supabase, [ownerId], viewerUserId);
  const preview = map.get(ownerId);
  if (!preview) {
    return {
      ok: false,
      code: 'INTERNAL_ERROR',
      message: 'Privacy preview requires migration 0007.',
    };
  }
  return { ok: true, data: preview };
}

export async function touchMyLastSeen(supabase: SupabaseClient): Promise<void> {
  await supabase.rpc('touch_last_seen');
}

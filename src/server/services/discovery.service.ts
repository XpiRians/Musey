import type { SupabaseClient } from '@supabase/supabase-js';
import type {
  ProfilePhotoItem,
  PublicProfileDetails,
  PublicUserSummary,
  SharedGroupSummary,
} from '@/contracts';
import { fetchVisibleProfilesMap } from './privacy.service';

interface PublicProfileRpcRow {
  id: string;
  username: string;
  display_name: string;
  avatar_url: string | null;
  bio: string | null;
}

export function mapPublicProfileRow(row: PublicProfileRpcRow): PublicUserSummary {
  return {
    id: row.id,
    username: row.username,
    displayName: row.display_name,
    avatarUrl: row.avatar_url,
    bio: row.bio ?? '',
    isOnline: false,
    lastSeenAt: null,
  };
}

export async function searchUsersByUsername(
  supabase: SupabaseClient,
  rawQuery: string,
  limit = 15,
): Promise<
  | { ok: true; data: PublicUserSummary[] }
  | { ok: false; code: 'VALIDATION_ERROR' | 'INTERNAL_ERROR'; message: string; details?: unknown }
> {
  const cleaned = rawQuery.trim().replace(/^@+/, '');
  if (cleaned.length < 2) {
    return {
      ok: false,
      code: 'VALIDATION_ERROR',
      message: 'Enter at least 2 characters to search by username.',
    };
  }

  if (cleaned.length > 32 || !/^[A-Za-z0-9_]+$/.test(cleaned)) {
    return { ok: true, data: [] };
  }

  const safeLimit = Math.min(Math.max(limit, 1), 20);
  const { data, error } = await supabase.rpc('search_users_by_username', {
    search_query: cleaned,
    max_results: safeLimit,
  });

  if (error) {
    return {
      ok: false,
      code: 'INTERNAL_ERROR',
      message:
        'User directory search unavailable. Verify database migration 0002 has been applied.',
      details: error.message,
    };
  }

  const rows = Array.isArray(data) ? (data as PublicProfileRpcRow[]) : [];
  return {
    ok: true,
    data: rows.map(mapPublicProfileRow),
  };
}

export async function getPublicProfileDetails(
  supabase: SupabaseClient,
  callerId: string,
  targetUserId: string,
): Promise<
  | { ok: true; data: PublicProfileDetails }
  | { ok: false; code: 'NOT_FOUND' | 'INTERNAL_ERROR'; message: string; details?: unknown }
> {
  const { data, error } = await supabase.rpc('get_public_profile', {
    target_user_id: targetUserId,
  });

  if (error) {
    return {
      ok: false,
      code: 'INTERNAL_ERROR',
      message:
        'Profile lookup unavailable. Verify database migration 0002 has been applied.',
      details: error.message,
    };
  }

  const rows = Array.isArray(data) ? (data as PublicProfileRpcRow[]) : [];
  const row = rows[0];
  if (!row) {
    return {
      ok: false,
      code: 'NOT_FOUND',
      message: 'User not found.',
    };
  }

  let isContact = false;
  if (callerId !== targetUserId) {
    const contactCheck = await supabase
      .from('contacts')
      .select('contact_user_id')
      .eq('owner_id', callerId)
      .eq('contact_user_id', targetUserId)
      .maybeSingle();

    isContact = Boolean(contactCheck.data);
  }

  const [visibleMap, photoRowsRes, sharedGroupsRes] = await Promise.all([
    fetchVisibleProfilesMap(supabase, [targetUserId]),
    supabase
      .from('profile_photos')
      .select('id, url, is_primary, is_public_fallback, sort_order, created_at')
      .eq('user_id', targetUserId)
      .order('is_primary', { ascending: false })
      .order('sort_order', { ascending: true })
      .order('created_at', { ascending: false }),
    supabase.rpc('get_shared_groups', { target_user_id: targetUserId }),
  ]);

  const baseUser = visibleMap.get(targetUserId) ?? mapPublicProfileRow(row);
  const photos: ProfilePhotoItem[] = !photoRowsRes.error && Array.isArray(photoRowsRes.data)
    ? (photoRowsRes.data as Array<{
        id: string;
        url: string;
        is_primary: boolean;
        is_public_fallback: boolean;
        sort_order: number;
        created_at: string;
      }>).map((p) => ({
        id: p.id,
        url: p.url,
        isPrimary: p.is_primary,
        isPublicFallback: p.is_public_fallback,
        sortOrder: p.sort_order,
        createdAt: p.created_at,
      }))
    : [];

  const sharedGroups: SharedGroupSummary[] =
    !sharedGroupsRes.error && Array.isArray(sharedGroupsRes.data)
      ? (sharedGroupsRes.data as Array<{
          id: string;
          title: string;
          username: string | null;
          avatar_url: string | null;
          member_count: number;
        }>).map((g) => ({
          id: g.id,
          title: g.title,
          username: g.username,
          avatarUrl: g.avatar_url,
          memberCount: g.member_count,
        }))
      : [];

  return {
    ok: true,
    data: {
      user: {
        ...baseUser,
        photos,
      },
      isContact,
      sharedGroups,
    },
  };
}

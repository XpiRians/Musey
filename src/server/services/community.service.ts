import crypto from 'node:crypto';
import type { SupabaseClient } from '@supabase/supabase-js';
import type {
  ConversationBanItem,
  ConversationInviteItem,
  ConversationMemberItem,
  ConversationSummary,
  ConversationTopicItem,
  GroupAdminPermissions,
  GroupMemberPermissions,
  MemberRole,
  PublicConversationSearchResult,
  ReactionSummary,
} from '@/contracts';
import { listMyConversations } from './messaging.service';
import { fetchVisibleProfilesMap } from './privacy.service';

export interface CreateGroupOrChannelInput {
  type: 'group' | 'channel';
  title: string;
  description?: string;
  isPublic?: boolean;
  username?: string | null;
  topicsEnabled?: boolean;
  hideMembers?: boolean;
  memberIds?: string[];
}

export async function createGroupOrChannel(
  supabase: SupabaseClient,
  callerId: string,
  input: CreateGroupOrChannelInput,
): Promise<
  | { ok: true; data: ConversationSummary }
  | { ok: false; code: 'VALIDATION_ERROR' | 'CONFLICT' | 'FORBIDDEN' | 'INTERNAL_ERROR'; message: string }
> {
  const { data: convId, error } = await supabase.rpc('create_group_or_channel', {
    conv_type: input.type,
    conv_title: input.title,
    conv_description: input.description ?? '',
    conv_is_public: Boolean(input.isPublic),
    conv_username: input.isPublic ? (input.username ?? null) : null,
    conv_topics_enabled: input.type === 'group' ? Boolean(input.topicsEnabled) : false,
    conv_hide_members: Boolean(input.hideMembers),
    initial_member_ids: input.memberIds ?? [],
  });

  if (error || !convId) {
    if (error?.code === '23505') {
      return { ok: false, code: 'CONFLICT', message: 'Public @username is already taken.' };
    }
    if (error?.code === '22023') {
      return { ok: false, code: 'VALIDATION_ERROR', message: error.message };
    }
    if (error?.code === '42501') {
      return { ok: false, code: 'FORBIDDEN', message: error.message };
    }
    return {
      ok: false,
      code: 'INTERNAL_ERROR',
      message: error?.message || 'Could not create conversation. Verify migration 0007.',
    };
  }

  const list = await listMyConversations(supabase, callerId);
  if (!list.ok) {
    return { ok: false, code: 'INTERNAL_ERROR', message: list.message };
  }
  const found = list.data.find((c) => c.id === String(convId));
  if (!found) {
    return { ok: false, code: 'INTERNAL_ERROR', message: 'Conversation created but missing from list.' };
  }
  return { ok: true, data: found };
}

function extractInviteToken(rawQuery: string): string | null {
  const cleaned = rawQuery.trim().replace(/^@+/, '');
  const match = /(?:^|\/)(musey_[A-Za-z0-9_-]{4,})/i.exec(cleaned);
  return match ? match[1] : null;
}

export async function searchPublicCommunities(
  supabase: SupabaseClient,
  query: string,
  limit = 20,
): Promise<{
  ok: true;
  data: PublicConversationSearchResult[];
  inviteInvalid?: boolean;
}> {
  const cleaned = query.trim().replace(/^@+/, '');
  if (cleaned.length < 2) {
    return { ok: true, data: [] };
  }

  const inviteToken = extractInviteToken(cleaned);
  if (inviteToken) {
    const { data: invData, error: invErr } = await supabase.rpc(
      'lookup_conversation_by_invite',
      { invite_code: inviteToken },
    );
    if (!invErr && Array.isArray(invData)) {
      const row = invData[0] as
        | {
            id: string;
            type: 'group' | 'channel';
            title: string;
            description: string;
            username: string | null;
            avatar_url: string | null;
            member_count: number;
            is_member: boolean;
            invite_valid: boolean;
          }
        | undefined;
      if (!row || !row.invite_valid) {
        return { ok: true, data: [], inviteInvalid: true };
      }
      return {
        ok: true,
        data: [
          {
            id: row.id,
            type: row.type,
            title: row.title,
            description: row.description ?? '',
            username: row.username,
            avatarUrl: row.avatar_url,
            memberCount: row.member_count ?? 0,
            isMember: Boolean(row.is_member),
            inviteCode: inviteToken,
          },
        ],
      };
    }
    return { ok: true, data: [], inviteInvalid: true };
  }

  const { data, error } = await supabase.rpc('search_public_conversations', {
    search_query: cleaned,
    max_results: Math.min(Math.max(limit, 1), 30),
  });
  if (error || !Array.isArray(data)) {
    return { ok: true, data: [] };
  }
  return {
    ok: true,
    data: (
      data as Array<{
        id: string;
        type: 'group' | 'channel';
        title: string;
        description: string;
        username: string | null;
        avatar_url: string | null;
        member_count: number;
        is_member: boolean;
      }>
    ).map((r) => ({
      id: r.id,
      type: r.type,
      title: r.title,
      description: r.description ?? '',
      username: r.username,
      avatarUrl: r.avatar_url,
      memberCount: r.member_count ?? 0,
      isMember: Boolean(r.is_member),
    })),
  };
}

export async function updateConversationDetails(
  supabase: SupabaseClient,
  conversationId: string,
  patch: {
    title?: string;
    description?: string;
    isPublic?: boolean;
    username?: string | null;
    hideMembers?: boolean;
    topicsEnabled?: boolean;
    defaultMemberPermissions?: Partial<GroupMemberPermissions>;
    linkedDiscussionGroupId?: string | null;
  },
): Promise<
  | { ok: true; data: { updated: true } }
  | { ok: false; code: 'VALIDATION_ERROR' | 'CONFLICT' | 'FORBIDDEN' | 'NOT_FOUND' | 'INTERNAL_ERROR'; message: string }
> {
  const { error } = await supabase.rpc('update_conversation_details', {
    target_conv_id: conversationId,
    next_title: patch.title ?? null,
    next_description: patch.description ?? null,
    next_avatar_url: null,
    clear_avatar: false,
    next_is_public: patch.isPublic ?? null,
    next_username: patch.username ?? null,
    next_hide_members: patch.hideMembers ?? null,
    next_topics_enabled: patch.topicsEnabled ?? null,
    next_default_member_perms: patch.defaultMemberPermissions ?? null,
    next_linked_discussion_group_id: patch.linkedDiscussionGroupId ?? null,
    unlink_discussion_group: patch.linkedDiscussionGroupId === null,
  });

  if (error) {
    if (error.code === '23505') return { ok: false, code: 'CONFLICT', message: 'Public @username is already taken.' };
    if (error.code === '42501') return { ok: false, code: 'FORBIDDEN', message: error.message };
    if (error.code === 'P0002') return { ok: false, code: 'NOT_FOUND', message: error.message };
    if (error.code === '22023') return { ok: false, code: 'VALIDATION_ERROR', message: error.message };
    return { ok: false, code: 'INTERNAL_ERROR', message: error.message };
  }
  return { ok: true, data: { updated: true } };
}

export async function uploadConversationAvatar(
  supabase: SupabaseClient,
  conversationId: string,
  file: File,
): Promise<
  | { ok: true; data: { avatarUrl: string } }
  | { ok: false; code: 'VALIDATION_ERROR' | 'FORBIDDEN' | 'INTERNAL_ERROR'; message: string }
> {
  if (file.size <= 0 || file.size > 2 * 1024 * 1024) {
    return { ok: false, code: 'VALIDATION_ERROR', message: 'Avatar must be 2 MB or smaller.' };
  }
  const ext = file.type === 'image/png' ? 'png' : file.type === 'image/webp' ? 'webp' : 'jpg';
  const objectPath = `conv/${conversationId}/${Date.now()}-${crypto.randomUUID()}.${ext}`;
  const bytes = new Uint8Array(await file.arrayBuffer());

  const { error: uploadErr } = await supabase.storage
    .from('avatars')
    .upload(objectPath, bytes, { contentType: file.type || 'image/jpeg', upsert: false });

  if (uploadErr) {
    return { ok: false, code: 'FORBIDDEN', message: 'Permission denied or invalid avatar.' };
  }

  const { data: urlData } = supabase.storage.from('avatars').getPublicUrl(objectPath);
  const { error: rpcErr } = await supabase.rpc('update_conversation_details', {
    target_conv_id: conversationId,
    next_avatar_url: urlData.publicUrl,
  });

  if (rpcErr) {
    await supabase.storage.from('avatars').remove([objectPath]);
    return { ok: false, code: 'FORBIDDEN', message: rpcErr.message };
  }
  return { ok: true, data: { avatarUrl: urlData.publicUrl } };
}

export async function joinPublicCommunity(
  supabase: SupabaseClient,
  callerId: string,
  conversationId: string,
): Promise<
  | { ok: true; data: ConversationSummary }
  | { ok: false; code: 'FORBIDDEN' | 'NOT_FOUND' | 'INTERNAL_ERROR'; message: string }
> {
  const { error } = await supabase.rpc('join_public_conversation', {
    target_conv_id: conversationId,
  });
  if (error) {
    if (error.code === '42501') return { ok: false, code: 'FORBIDDEN', message: error.message };
    if (error.code === 'P0002') return { ok: false, code: 'NOT_FOUND', message: error.message };
    return { ok: false, code: 'INTERNAL_ERROR', message: error.message };
  }
  const list = await listMyConversations(supabase, callerId);
  if (!list.ok) return { ok: false, code: 'INTERNAL_ERROR', message: list.message };
  const found = list.data.find((c) => c.id === conversationId);
  if (!found) return { ok: false, code: 'NOT_FOUND', message: 'Joined conversation not found.' };
  return { ok: true, data: found };
}

export async function joinByInviteCode(
  supabase: SupabaseClient,
  callerId: string,
  code: string,
): Promise<
  | { ok: true; data: ConversationSummary }
  | { ok: false; code: 'FORBIDDEN' | 'NOT_FOUND' | 'INTERNAL_ERROR'; message: string }
> {
  const cleanedCode = code.trim().replace(/^@+/, '');
  const { data: convId, error } = await supabase.rpc('join_conversation_by_invite', {
    invite_code: cleanedCode,
  });
  if (error || !convId) {
    if (error?.code === '42501') return { ok: false, code: 'FORBIDDEN', message: error.message };
    if (error?.code === 'P0002') return { ok: false, code: 'NOT_FOUND', message: error.message };
    return { ok: false, code: 'INTERNAL_ERROR', message: error?.message || 'Could not join.' };
  }
  const list = await listMyConversations(supabase, callerId);
  if (!list.ok) return { ok: false, code: 'INTERNAL_ERROR', message: list.message };
  const found = list.data.find((c) => c.id === String(convId));
  if (!found) return { ok: false, code: 'NOT_FOUND', message: 'Joined conversation not found.' };
  return { ok: true, data: found };
}

export async function leaveCommunity(
  supabase: SupabaseClient,
  conversationId: string,
): Promise<
  | { ok: true; data: { left: true } }
  | { ok: false; code: 'FORBIDDEN' | 'NOT_FOUND' | 'INTERNAL_ERROR'; message: string }
> {
  const { error } = await supabase.rpc('leave_conversation', {
    target_conv_id: conversationId,
  });
  if (error) {
    if (error.code === '42501') return { ok: false, code: 'FORBIDDEN', message: error.message };
    if (error.code === 'P0002') return { ok: false, code: 'NOT_FOUND', message: error.message };
    return { ok: false, code: 'INTERNAL_ERROR', message: error.message };
  }
  return { ok: true, data: { left: true } };
}

export async function transferCommunityOwnership(
  supabase: SupabaseClient,
  conversationId: string,
  newOwnerId: string,
): Promise<
  | { ok: true; data: { transferred: true } }
  | { ok: false; code: 'FORBIDDEN' | 'NOT_FOUND' | 'VALIDATION_ERROR' | 'INTERNAL_ERROR'; message: string }
> {
  const { error } = await supabase.rpc('transfer_conversation_ownership', {
    target_conv_id: conversationId,
    new_owner_id: newOwnerId,
  });
  if (error) {
    if (error.code === '42501') return { ok: false, code: 'FORBIDDEN', message: error.message };
    if (error.code === 'P0002') return { ok: false, code: 'NOT_FOUND', message: error.message };
    if (error.code === '22023') return { ok: false, code: 'VALIDATION_ERROR', message: error.message };
    return { ok: false, code: 'INTERNAL_ERROR', message: error.message };
  }
  return { ok: true, data: { transferred: true } };
}

export async function listCommunityMembers(
  supabase: SupabaseClient,
  conversationId: string,
  options?: { searchQuery?: string; offset?: number; limit?: number },
): Promise<{
  ok: true;
  data: ConversationMemberItem[];
  meta: { hasMore: boolean; nextOffset: number };
}> {
  const limit = Math.min(Math.max(options?.limit ?? 30, 1), 50);
  const offset = Math.max(options?.offset ?? 0, 0);

  const { data, error } = await supabase
    .from('conversation_members')
    .select(
      'conversation_id, user_id, role, admin_title, admin_permissions, member_permissions, restricted_until, joined_at',
    )
    .eq('conversation_id', conversationId)
    .order('joined_at', { ascending: true })
    .range(offset, offset + limit);

  if (error || !Array.isArray(data)) {
    return { ok: true, data: [], meta: { hasMore: false, nextOffset: offset } };
  }

  const raw = data as Array<{
    conversation_id: string;
    user_id: string;
    role: MemberRole;
    admin_title: string | null;
    admin_permissions: Partial<GroupAdminPermissions> | null;
    member_permissions: Partial<GroupMemberPermissions> | null;
    restricted_until: string | null;
    joined_at: string;
  }>;

  const hasMore = raw.length > limit;
  const page = hasMore ? raw.slice(0, limit) : raw;
  const profileMap = await fetchVisibleProfilesMap(
    supabase,
    page.map((r) => r.user_id),
  );

  let items: ConversationMemberItem[] = page.map((r) => ({
    conversationId: r.conversation_id,
    userId: r.user_id,
    role: r.role,
    adminTitle: r.admin_title,
    adminPermissions: r.admin_permissions ?? {},
    memberPermissions: r.member_permissions ?? null,
    restrictedUntil: r.restricted_until,
    joinedAt: r.joined_at,
    user: profileMap.get(r.user_id) ?? {
      id: r.user_id,
      username: 'user',
      displayName: 'User',
      avatarUrl: null,
      bio: '',
      isOnline: false,
      lastSeenAt: null,
    },
  }));

  const q = options?.searchQuery?.trim().toLowerCase().replace(/^@+/, '');
  if (q) {
    items = items.filter(
      (m) =>
        m.user.username.toLowerCase().includes(q) ||
        m.user.displayName.toLowerCase().includes(q),
    );
  }

  return {
    ok: true,
    data: items,
    meta: { hasMore, nextOffset: offset + page.length },
  };
}

export async function inviteCommunityMembers(
  supabase: SupabaseClient,
  conversationId: string,
  userIds: string[],
): Promise<
  | { ok: true; data: { addedCount: number } }
  | { ok: false; code: 'FORBIDDEN' | 'NOT_FOUND' | 'INTERNAL_ERROR'; message: string }
> {
  const { data, error } = await supabase.rpc('invite_conversation_members', {
    target_conv_id: conversationId,
    user_ids: userIds,
  });
  if (error) {
    if (error.code === '42501') return { ok: false, code: 'FORBIDDEN', message: error.message };
    if (error.code === 'P0002') return { ok: false, code: 'NOT_FOUND', message: error.message };
    return { ok: false, code: 'INTERNAL_ERROR', message: error.message };
  }
  return { ok: true, data: { addedCount: Number(data ?? 0) } };
}

export async function manageCommunityMember(
  supabase: SupabaseClient,
  conversationId: string,
  targetUserId: string,
  input: {
    role?: 'admin' | 'member' | 'subscriber';
    adminTitle?: string | null;
    adminPermissions?: Partial<GroupAdminPermissions>;
    memberPermissions?: Partial<GroupMemberPermissions>;
    restrictionMinutes?: number | null;
    clearRestriction?: boolean;
  },
): Promise<
  | { ok: true; data: { updated: true } }
  | { ok: false; code: 'FORBIDDEN' | 'NOT_FOUND' | 'VALIDATION_ERROR' | 'INTERNAL_ERROR'; message: string }
> {
  const restrictedUntil =
    input.restrictionMinutes && input.restrictionMinutes > 0
      ? new Date(Date.now() + input.restrictionMinutes * 60_000).toISOString()
      : null;

  const { error } = await supabase.rpc('manage_conversation_member', {
    target_conv_id: conversationId,
    target_user_id: targetUserId,
    next_role: input.role ?? null,
    next_admin_title: input.adminTitle ?? null,
    next_admin_perms: input.adminPermissions ?? null,
    next_member_perms: input.memberPermissions ?? null,
    next_restricted_until: restrictedUntil,
    clear_restriction: Boolean(input.clearRestriction),
  });

  if (error) {
    if (error.code === '42501') return { ok: false, code: 'FORBIDDEN', message: error.message };
    if (error.code === 'P0002') return { ok: false, code: 'NOT_FOUND', message: error.message };
    if (error.code === '22023') return { ok: false, code: 'VALIDATION_ERROR', message: error.message };
    return { ok: false, code: 'INTERNAL_ERROR', message: error.message };
  }
  return { ok: true, data: { updated: true } };
}

export async function removeOrBanCommunityMember(
  supabase: SupabaseClient,
  conversationId: string,
  targetUserId: string,
  ban: boolean,
  reason?: string,
): Promise<
  | { ok: true; data: { removed: true; banned: boolean } }
  | { ok: false; code: 'FORBIDDEN' | 'VALIDATION_ERROR' | 'INTERNAL_ERROR'; message: string }
> {
  const { error } = await supabase.rpc('remove_or_ban_conversation_member', {
    target_conv_id: conversationId,
    target_user_id: targetUserId,
    ban_user: ban,
    ban_reason: reason ?? null,
  });
  if (error) {
    if (error.code === '42501') return { ok: false, code: 'FORBIDDEN', message: error.message };
    if (error.code === '22023') return { ok: false, code: 'VALIDATION_ERROR', message: error.message };
    return { ok: false, code: 'INTERNAL_ERROR', message: error.message };
  }
  return { ok: true, data: { removed: true, banned: ban } };
}

export async function listCommunityBans(
  supabase: SupabaseClient,
  conversationId: string,
): Promise<{ ok: true; data: ConversationBanItem[] }> {
  const { data, error } = await supabase
    .from('conversation_bans')
    .select('conversation_id, user_id, banned_by, reason, created_at')
    .eq('conversation_id', conversationId)
    .order('created_at', { ascending: false });

  if (error || !Array.isArray(data) || data.length === 0) {
    return { ok: true, data: [] };
  }

  const rows = data as Array<{
    conversation_id: string;
    user_id: string;
    banned_by: string | null;
    reason: string | null;
    created_at: string;
  }>;
  const profileMap = await fetchVisibleProfilesMap(
    supabase,
    rows.map((r) => r.user_id),
  );

  return {
    ok: true,
    data: rows.map((r) => ({
      conversationId: r.conversation_id,
      userId: r.user_id,
      bannedBy: r.banned_by,
      reason: r.reason,
      createdAt: r.created_at,
      user: profileMap.get(r.user_id) ?? {
        id: r.user_id,
        username: 'user',
        displayName: 'User',
        avatarUrl: null,
        bio: '',
        isOnline: false,
        lastSeenAt: null,
      },
    })),
  };
}

export async function unbanCommunityMember(
  supabase: SupabaseClient,
  conversationId: string,
  userId: string,
): Promise<{ ok: true; data: { unbanned: true } } | { ok: false; code: 'FORBIDDEN'; message: string }> {
  const { error } = await supabase
    .from('conversation_bans')
    .delete()
    .eq('conversation_id', conversationId)
    .eq('user_id', userId);
  if (error) {
    return { ok: false, code: 'FORBIDDEN', message: error.message };
  }
  return { ok: true, data: { unbanned: true } };
}

export async function listCommunityInvites(
  supabase: SupabaseClient,
  conversationId: string,
): Promise<{ ok: true; data: ConversationInviteItem[] }> {
  const { data, error } = await supabase
    .from('conversation_invites')
    .select('id, conversation_id, code, label, expires_at, max_uses, use_count, revoked_at, created_at')
    .eq('conversation_id', conversationId)
    .is('revoked_at', null)
    .order('created_at', { ascending: false });

  if (error || !Array.isArray(data)) return { ok: true, data: [] };
  return {
    ok: true,
    data: (
      data as Array<{
        id: string;
        conversation_id: string;
        code: string;
        label: string | null;
        expires_at: string | null;
        max_uses: number | null;
        use_count: number;
        revoked_at: string | null;
        created_at: string;
      }>
    ).map((r) => ({
      id: r.id,
      conversationId: r.conversation_id,
      code: r.code,
      label: r.label,
      expiresAt: r.expires_at,
      maxUses: r.max_uses,
      useCount: r.use_count,
      revokedAt: r.revoked_at,
      createdAt: r.created_at,
    })),
  };
}

export async function createCommunityInvite(
  supabase: SupabaseClient,
  conversationId: string,
  callerId: string,
  input: { label?: string; expiresInHours?: number | null; maxUses?: number | null },
): Promise<
  | { ok: true; data: ConversationInviteItem }
  | { ok: false; code: 'FORBIDDEN' | 'INTERNAL_ERROR'; message: string }
> {
  const code = `musey_${crypto.randomBytes(8).toString('base64url')}`;
  const expiresAt =
    input.expiresInHours && input.expiresInHours > 0
      ? new Date(Date.now() + input.expiresInHours * 3600_000).toISOString()
      : null;

  const { data, error } = await supabase
    .from('conversation_invites')
    .insert({
      conversation_id: conversationId,
      code,
      created_by: callerId,
      label: input.label ?? null,
      expires_at: expiresAt,
      max_uses: input.maxUses ?? null,
    })
    .select('id, conversation_id, code, label, expires_at, max_uses, use_count, revoked_at, created_at')
    .single();

  if (error || !data) {
    return {
      ok: false,
      code: error?.code === '42501' ? 'FORBIDDEN' : 'INTERNAL_ERROR',
      message: error?.message || 'Could not create invite link.',
    };
  }
  const r = data as {
    id: string;
    conversation_id: string;
    code: string;
    label: string | null;
    expires_at: string | null;
    max_uses: number | null;
    use_count: number;
    revoked_at: string | null;
    created_at: string;
  };
  return {
    ok: true,
    data: {
      id: r.id,
      conversationId: r.conversation_id,
      code: r.code,
      label: r.label,
      expiresAt: r.expires_at,
      maxUses: r.max_uses,
      useCount: r.use_count,
      revokedAt: r.revoked_at,
      createdAt: r.created_at,
    },
  };
}

export async function revokeCommunityInvite(
  supabase: SupabaseClient,
  conversationId: string,
  inviteId: string,
): Promise<{ ok: true; data: { revoked: true } } | { ok: false; code: 'FORBIDDEN'; message: string }> {
  const { error } = await supabase
    .from('conversation_invites')
    .update({ revoked_at: new Date().toISOString() })
    .eq('id', inviteId)
    .eq('conversation_id', conversationId);
  if (error) return { ok: false, code: 'FORBIDDEN', message: error.message };
  return { ok: true, data: { revoked: true } };
}

export async function listConversationTopics(
  supabase: SupabaseClient,
  conversationId: string,
  userId: string,
): Promise<{ ok: true; data: ConversationTopicItem[] }> {
  const [topicsRes, prefsRes] = await Promise.all([
    supabase
      .from('conversation_topics')
      .select(
        'id, conversation_id, title, icon_emoji, icon_color, is_closed, is_pinned, pinned_message_id, created_by, last_message_at, last_message_preview, created_at',
      )
      .eq('conversation_id', conversationId)
      .order('is_pinned', { ascending: false })
      .order('last_message_at', { ascending: false, nullsFirst: false })
      .order('created_at', { ascending: true }),
    supabase
      .from('topic_member_preferences')
      .select('topic_id, is_muted')
      .eq('user_id', userId),
  ]);

  if (topicsRes.error || !Array.isArray(topicsRes.data)) return { ok: true, data: [] };

  const mutedSet = new Set(
    ((prefsRes.data ?? []) as Array<{ topic_id: string; is_muted: boolean }>)
      .filter((p) => p.is_muted)
      .map((p) => p.topic_id),
  );

  return {
    ok: true,
    data: (
      topicsRes.data as Array<{
        id: string;
        conversation_id: string;
        title: string;
        icon_emoji: string;
        icon_color: string;
        is_closed: boolean;
        is_pinned: boolean;
        pinned_message_id: string | null;
        created_by: string | null;
        last_message_at: string | null;
        last_message_preview: string | null;
        created_at: string;
      }>
    ).map((r) => ({
      id: r.id,
      conversationId: r.conversation_id,
      title: r.title,
      iconEmoji: r.icon_emoji,
      iconColor: r.icon_color,
      isClosed: r.is_closed,
      isPinned: r.is_pinned,
      pinnedMessageId: r.pinned_message_id,
      createdBy: r.created_by,
      lastMessageAt: r.last_message_at,
      lastMessagePreview: r.last_message_preview,
      isMuted: mutedSet.has(r.id),
      createdAt: r.created_at,
    })),
  };
}

export async function createConversationTopic(
  supabase: SupabaseClient,
  conversationId: string,
  userId: string,
  input: { title: string; iconEmoji?: string; iconColor?: string },
): Promise<
  | { ok: true; data: ConversationTopicItem }
  | { ok: false; code: 'FORBIDDEN' | 'INTERNAL_ERROR'; message: string }
> {
  const { data, error } = await supabase
    .from('conversation_topics')
    .insert({
      conversation_id: conversationId,
      title: input.title,
      icon_emoji: input.iconEmoji ?? '💬',
      icon_color: input.iconColor ?? '#4F46E5',
      created_by: userId,
    })
    .select(
      'id, conversation_id, title, icon_emoji, icon_color, is_closed, is_pinned, pinned_message_id, created_by, last_message_at, last_message_preview, created_at',
    )
    .single();

  if (error || !data) {
    return {
      ok: false,
      code: error?.code === '42501' ? 'FORBIDDEN' : 'INTERNAL_ERROR',
      message: error?.message || 'Could not create topic.',
    };
  }
  const r = data as {
    id: string;
    conversation_id: string;
    title: string;
    icon_emoji: string;
    icon_color: string;
    is_closed: boolean;
    is_pinned: boolean;
    pinned_message_id: string | null;
    created_by: string | null;
    last_message_at: string | null;
    last_message_preview: string | null;
    created_at: string;
  };
  return {
    ok: true,
    data: {
      id: r.id,
      conversationId: r.conversation_id,
      title: r.title,
      iconEmoji: r.icon_emoji,
      iconColor: r.icon_color,
      isClosed: r.is_closed,
      isPinned: r.is_pinned,
      pinnedMessageId: r.pinned_message_id,
      createdBy: r.created_by,
      lastMessageAt: r.last_message_at,
      lastMessagePreview: r.last_message_preview,
      isMuted: false,
      createdAt: r.created_at,
    },
  };
}

export async function updateConversationTopic(
  supabase: SupabaseClient,
  conversationId: string,
  topicId: string,
  userId: string,
  patch: {
    title?: string;
    iconEmoji?: string;
    iconColor?: string;
    isClosed?: boolean;
    isPinned?: boolean;
    pinnedMessageId?: string | null;
    isMuted?: boolean;
  },
): Promise<{ ok: true; data: { updated: true } } | { ok: false; code: 'FORBIDDEN' | 'INTERNAL_ERROR'; message: string }> {
  if (patch.isMuted !== undefined) {
    await supabase.from('topic_member_preferences').upsert(
      { topic_id: topicId, user_id: userId, is_muted: patch.isMuted },
      { onConflict: 'topic_id,user_id' },
    );
  }

  const updates: Record<string, unknown> = {};
  if (patch.title !== undefined) updates.title = patch.title;
  if (patch.iconEmoji !== undefined) updates.icon_emoji = patch.iconEmoji;
  if (patch.iconColor !== undefined) updates.icon_color = patch.iconColor;
  if (patch.isClosed !== undefined) updates.is_closed = patch.isClosed;
  if (patch.isPinned !== undefined) updates.is_pinned = patch.isPinned;
  if (patch.pinnedMessageId !== undefined) updates.pinned_message_id = patch.pinnedMessageId;

  if (Object.keys(updates).length > 0) {
    const { error } = await supabase
      .from('conversation_topics')
      .update(updates)
      .eq('id', topicId)
      .eq('conversation_id', conversationId);
    if (error) {
      return {
        ok: false,
        code: error.code === '42501' ? 'FORBIDDEN' : 'INTERNAL_ERROR',
        message: error.message,
      };
    }
  }
  return { ok: true, data: { updated: true } };
}

export async function deleteConversationTopic(
  supabase: SupabaseClient,
  conversationId: string,
  topicId: string,
): Promise<{ ok: true; data: { deleted: true } } | { ok: false; code: 'FORBIDDEN'; message: string }> {
  const { error } = await supabase
    .from('conversation_topics')
    .delete()
    .eq('id', topicId)
    .eq('conversation_id', conversationId);
  if (error) return { ok: false, code: 'FORBIDDEN', message: error.message };
  return { ok: true, data: { deleted: true } };
}

export async function toggleMessageReaction(
  supabase: SupabaseClient,
  messageId: string,
  userId: string,
  emoji: string,
): Promise<
  | { ok: true; data: ReactionSummary[] }
  | { ok: false; code: 'FORBIDDEN' | 'INTERNAL_ERROR'; message: string }
> {
  const { data: existing } = await supabase
    .from('message_reactions')
    .select('emoji')
    .eq('message_id', messageId)
    .eq('user_id', userId)
    .eq('emoji', emoji)
    .maybeSingle();

  if (existing) {
    const { error } = await supabase
      .from('message_reactions')
      .delete()
      .eq('message_id', messageId)
      .eq('user_id', userId)
      .eq('emoji', emoji);
    if (error) return { ok: false, code: 'FORBIDDEN', message: error.message };
  } else {
    const { error } = await supabase
      .from('message_reactions')
      .insert({ message_id: messageId, user_id: userId, emoji });
    if (error) return { ok: false, code: 'FORBIDDEN', message: error.message };
  }

  const { data: all } = await supabase
    .from('message_reactions')
    .select('user_id, emoji')
    .eq('message_id', messageId);

  const counts = new Map<string, { count: number; reactedByMe: boolean }>();
  for (const r of (all ?? []) as Array<{ user_id: string; emoji: string }>) {
    const entry = counts.get(r.emoji) ?? { count: 0, reactedByMe: false };
    entry.count += 1;
    if (r.user_id === userId) entry.reactedByMe = true;
    counts.set(r.emoji, entry);
  }
  return {
    ok: true,
    data: Array.from(counts.entries()).map(([k, v]) => ({
      emoji: k,
      count: v.count,
      reactedByMe: v.reactedByMe,
    })),
  };
}

export async function recordChannelViews(
  supabase: SupabaseClient,
  messageIds: string[],
): Promise<Record<string, number>> {
  if (messageIds.length === 0) return {};
  const { data, error } = await supabase.rpc('record_channel_post_views', {
    msg_ids: messageIds,
  });
  const counts: Record<string, number> = {};
  if (!error && Array.isArray(data)) {
    for (const row of data as Array<{ message_id: string; views_count: number }>) {
      counts[row.message_id] = row.views_count;
    }
  }
  return counts;
}

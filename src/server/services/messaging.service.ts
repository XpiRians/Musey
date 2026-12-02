import crypto from 'node:crypto';
import type { SupabaseClient } from '@supabase/supabase-js';
import type {
  AttachmentMeta,
  ConversationSummary,
  ConversationType,
  ForwardedSourceConversation,
  GroupAdminPermissions,
  GroupMemberPermissions,
  MemberRole,
  MentionMeta,
  MessageItem,
  MessageKind,
  PublicUserSummary,
  ReactionSummary,
  ReplyPreviewMeta,
} from '@/contracts';
import {
  ATTACHMENT_RETENTION_DAYS,
  extractFileExtension,
} from '@/contracts';
import {
  fetchAttachmentsByMessageIds,
  linkAttachmentsToMessage,
  verifyAndPrepareAttachmentsForSend,
} from './attachment.service';
import { fetchVisibleProfilesMap } from './privacy.service';

interface ConversationRow {
  id: string;
  type: ConversationType;
  title: string | null;
  description?: string | null;
  username?: string | null;
  avatar_url: string | null;
  is_public?: boolean;
  hide_members?: boolean;
  topics_enabled?: boolean;
  linked_discussion_group_id?: string | null;
  linked_channel_id?: string | null;
  default_member_permissions?: Partial<GroupMemberPermissions> | null;
  member_count?: number;
  pinned_message_id?: string | null;
  pinned_at?: string | null;
  last_message_preview: string | null;
  last_message_sender_id: string | null;
  last_message_at: string | null;
  updated_at: string;
}

interface MemberRow {
  conversation_id: string;
  user_id: string;
  role?: MemberRole;
  admin_permissions?: Partial<GroupAdminPermissions> | null;
  member_permissions?: Partial<GroupMemberPermissions> | null;
  restricted_until?: string | null;
}

interface MessageRow {
  id: string;
  conversation_id: string;
  sender_id: string;
  reply_to_id?: string | null;
  forwarded_from_message_id?: string | null;
  forwarded_from_user_id?: string | null;
  forwarded_from_conversation_id?: string | null;
  topic_id?: string | null;
  mentions?: MentionMeta[] | null;
  views_count?: number | null;
  author_display_mode?: 'user' | 'channel' | null;
  linked_channel_message_id?: string | null;
  thread_root_message_id?: string | null;
  kind: MessageKind;
  body: string | null;
  client_nonce: string | null;
  created_at: string;
  edited_at: string | null;
  deleted_at: string | null;
}

interface SyncStateRow {
  conversation_id: string;
  unread_count: number;
  my_last_read_at: string | null;
  peer_last_read_at: string | null;
  peer_last_delivered_at?: string | null;
  is_muted?: boolean;
  is_pinned?: boolean;
  is_archived?: boolean;
  pinned_order?: number | null;
}

const MESSAGE_COLUMNS_V8 =
  'id, conversation_id, sender_id, reply_to_id, forwarded_from_message_id, forwarded_from_user_id, forwarded_from_conversation_id, topic_id, mentions, views_count, author_display_mode, linked_channel_message_id, thread_root_message_id, kind, body, client_nonce, created_at, edited_at, deleted_at';
const MESSAGE_COLUMNS_V7 =
  'id, conversation_id, sender_id, reply_to_id, forwarded_from_message_id, forwarded_from_user_id, topic_id, mentions, views_count, author_display_mode, linked_channel_message_id, thread_root_message_id, kind, body, client_nonce, created_at, edited_at, deleted_at';
const MESSAGE_COLUMNS_EXTENDED =
  'id, conversation_id, sender_id, reply_to_id, forwarded_from_message_id, forwarded_from_user_id, kind, body, client_nonce, created_at, edited_at, deleted_at';
const MESSAGE_COLUMNS_BASE =
  'id, conversation_id, sender_id, kind, body, client_nonce, created_at, edited_at, deleted_at';

const CONVERSATION_COLUMNS_V7 =
  'id, type, title, description, username, avatar_url, is_public, hide_members, topics_enabled, linked_discussion_group_id, linked_channel_id, default_member_permissions, member_count, pinned_message_id, pinned_at, last_message_preview, last_message_sender_id, last_message_at, updated_at';
const CONVERSATION_COLUMNS_EXTENDED =
  'id, type, title, avatar_url, pinned_message_id, pinned_at, last_message_preview, last_message_sender_id, last_message_at, updated_at';
const CONVERSATION_COLUMNS_BASE =
  'id, type, title, avatar_url, last_message_preview, last_message_sender_id, last_message_at, updated_at';

export function mapMessageRow(
  row: MessageRow,
  attachments: AttachmentMeta[] = [],
  replyPreview: ReplyPreviewMeta | null = null,
  forwardedFromName: string | null = null,
  reactions: ReactionSummary[] = [],
  authorProfile: PublicUserSummary | null = null,
  commentsCount = 0,
  forwardedFromProfile: PublicUserSummary | null = null,
  forwardedFromConversation: ForwardedSourceConversation | null = null,
): MessageItem {
  const isChannelPost = row.author_display_mode === 'channel';
  return {
    id: row.id,
    conversationId: row.conversation_id,
    senderId: isChannelPost ? row.conversation_id : row.sender_id,
    replyToId: row.reply_to_id ?? null,
    replyPreview,
    forwardedFromMessageId: row.forwarded_from_message_id ?? null,
    forwardedFromUserId: row.forwarded_from_user_id ?? null,
    forwardedFromName,
    forwardedFromProfile,
    forwardedFromConversationId: row.forwarded_from_conversation_id ?? null,
    forwardedFromConversation,
    topicId: row.topic_id ?? null,
    mentions: Array.isArray(row.mentions) ? row.mentions : [],
    viewsCount: typeof row.views_count === 'number' ? row.views_count : 0,
    authorDisplayMode: row.author_display_mode ?? 'user',
    authorProfile: isChannelPost ? null : authorProfile,
    linkedChannelMessageId: row.linked_channel_message_id ?? null,
    threadRootMessageId: row.thread_root_message_id ?? null,
    commentsCount,
    kind: row.kind,
    body: row.body,
    attachments,
    reactions,
    clientNonce: row.client_nonce,
    isEdited: Boolean(row.edited_at),
    editedAt: row.edited_at,
    deletedAt: row.deleted_at,
    createdAt: row.created_at,
  };
}

async function hydrateRichMessageRows(
  supabase: SupabaseClient,
  rows: MessageRow[],
  viewerUserId?: string,
): Promise<MessageItem[]> {
  if (rows.length === 0) return [];

  const msgIds = rows.map((r) => r.id);
  const mediaIds = rows
    .filter(
      (r) => r.kind === 'media' || r.kind === 'voice' || r.kind === 'video_note',
    )
    .map((r) => r.id);

  const replyIds = Array.from(
    new Set(
      rows
        .map((r) => r.reply_to_id)
        .filter((id): id is string => Boolean(id)),
    ),
  );

  const senderIdsForProfiles = rows
    .filter((r) => r.author_display_mode !== 'channel')
    .map((r) => r.sender_id);

  const forwardUserIds = rows
    .map((r) => r.forwarded_from_user_id)
    .filter((id): id is string => Boolean(id));

  const forwardConvIds = Array.from(
    new Set(
      rows
        .map((r) => r.forwarded_from_conversation_id)
        .filter((id): id is string => Boolean(id)),
    ),
  );

  const channelMsgIds = rows
    .filter((r) => r.author_display_mode === 'channel')
    .map((r) => r.id);

  const [attMap, replyRowsResult, reactionRes, commentCountRes, forwardConvsRes] =
    await Promise.all([
      mediaIds.length > 0
        ? fetchAttachmentsByMessageIds(supabase, mediaIds)
        : Promise.resolve(new Map<string, AttachmentMeta[]>()),
      replyIds.length > 0
        ? supabase
            .from('messages')
            .select('id, sender_id, kind, body, deleted_at')
            .in('id', replyIds)
        : Promise.resolve({ data: null, error: null }),
      supabase
        .from('message_reactions')
        .select('message_id, user_id, emoji')
        .in('message_id', msgIds),
      channelMsgIds.length > 0
        ? supabase
            .from('messages')
            .select('thread_root_message_id')
            .in('thread_root_message_id', channelMsgIds)
            .is('deleted_at', null)
        : Promise.resolve({ data: null, error: null }),
      forwardConvIds.length > 0
        ? supabase
            .from('conversations')
            .select('id, type, title, username, avatar_url')
            .in('id', forwardConvIds)
        : Promise.resolve({ data: null, error: null }),
    ]);

  const forwardConvMap = new Map<string, ForwardedSourceConversation>();
  if (!forwardConvsRes.error && Array.isArray(forwardConvsRes.data)) {
    for (const c of forwardConvsRes.data as Array<{
      id: string;
      type: ConversationType;
      title: string | null;
      username: string | null;
      avatar_url: string | null;
    }>) {
      forwardConvMap.set(c.id, {
        id: c.id,
        type: c.type,
        title: c.title || 'Channel',
        username: c.username,
        avatarUrl: c.avatar_url,
      });
    }
  }

  const replyRawRows = (replyRowsResult.data ?? []) as Array<{
    id: string;
    sender_id: string;
    kind: MessageKind;
    body: string | null;
    deleted_at: string | null;
  }>;

  const profileLookupIds = Array.from(
    new Set([
      ...senderIdsForProfiles,
      ...forwardUserIds,
      ...replyRawRows.map((r) => r.sender_id).filter(Boolean),
    ]),
  );

  const visibleProfileMap =
    profileLookupIds.length > 0
      ? await fetchVisibleProfilesMap(supabase, profileLookupIds)
      : new Map<string, PublicUserSummary>();

  const nameMap = new Map<string, string>();
  for (const [id, p] of visibleProfileMap) {
    nameMap.set(id, p.displayName || `@${p.username}`);
  }

  const reactionMap = new Map<string, Map<string, { count: number; reactedByMe: boolean }>>();
  if (!reactionRes.error && Array.isArray(reactionRes.data)) {
    for (const r of reactionRes.data as Array<{
      message_id: string;
      user_id: string;
      emoji: string;
    }>) {
      let byEmoji = reactionMap.get(r.message_id);
      if (!byEmoji) {
        byEmoji = new Map();
        reactionMap.set(r.message_id, byEmoji);
      }
      const existing = byEmoji.get(r.emoji) ?? { count: 0, reactedByMe: false };
      existing.count += 1;
      if (viewerUserId && r.user_id === viewerUserId) {
        existing.reactedByMe = true;
      }
      byEmoji.set(r.emoji, existing);
    }
  }

  const commentsCountMap = new Map<string, number>();
  if (!commentCountRes.error && Array.isArray(commentCountRes.data)) {
    for (const row of commentCountRes.data as Array<{ thread_root_message_id: string | null }>) {
      if (row.thread_root_message_id) {
        commentsCountMap.set(
          row.thread_root_message_id,
          (commentsCountMap.get(row.thread_root_message_id) ?? 0) + 1,
        );
      }
    }
  }

  const replyMap = new Map<string, ReplyPreviewMeta>();
  for (const rep of replyRawRows) {
    replyMap.set(rep.id, {
      id: rep.id,
      senderId: rep.sender_id,
      senderName: nameMap.get(rep.sender_id) ?? 'MUSEY',
      kind: rep.kind,
      body: rep.deleted_at ? null : rep.body,
    });
  }

  return rows.map((row) => {
    const byEmoji = reactionMap.get(row.id);
    const reactions: ReactionSummary[] = byEmoji
      ? Array.from(byEmoji.entries()).map(([emoji, info]) => ({
          emoji,
          count: info.count,
          reactedByMe: info.reactedByMe,
        }))
      : [];

    const fwdConv = row.forwarded_from_conversation_id
      ? (forwardConvMap.get(row.forwarded_from_conversation_id) ?? null)
      : null;
    const fwdProfile = row.forwarded_from_user_id
      ? (visibleProfileMap.get(row.forwarded_from_user_id) ?? null)
      : null;
    const fwdName =
      fwdConv?.title ??
      (row.forwarded_from_user_id
        ? (nameMap.get(row.forwarded_from_user_id) ?? null)
        : null);

    return mapMessageRow(
      row,
      attMap.get(row.id) ?? [],
      row.reply_to_id ? (replyMap.get(row.reply_to_id) ?? null) : null,
      fwdName,
      reactions,
      visibleProfileMap.get(row.sender_id) ?? null,
      commentsCountMap.get(row.id) ?? 0,
      fwdProfile,
      fwdConv,
    );
  });
}

export async function listMyConversations(
  supabase: SupabaseClient,
  userId: string,
  searchQuery?: string,
): Promise<
  | { ok: true; data: ConversationSummary[] }
  | { ok: false; code: 'INTERNAL_ERROR'; message: string; details?: unknown }
> {
  const v7Convs = await supabase
    .from('conversations')
    .select(CONVERSATION_COLUMNS_V7)
    .order('last_message_at', { ascending: false, nullsFirst: false })
    .order('updated_at', { ascending: false });

  let convRows = v7Convs.data as ConversationRow[] | null;
  let convError = v7Convs.error;

  if (convError?.code === '42703') {
    const primaryConvs = await supabase
      .from('conversations')
      .select(CONVERSATION_COLUMNS_EXTENDED)
      .order('last_message_at', { ascending: false, nullsFirst: false })
      .order('updated_at', { ascending: false });
    convRows = primaryConvs.data as ConversationRow[] | null;
    convError = primaryConvs.error;

    if (convError?.code === '42703') {
      const legacyConvs = await supabase
        .from('conversations')
        .select(CONVERSATION_COLUMNS_BASE)
        .order('last_message_at', { ascending: false, nullsFirst: false })
        .order('updated_at', { ascending: false });
      convRows = legacyConvs.data as ConversationRow[] | null;
      convError = legacyConvs.error;
    }
  }

  if (convError) {
    return {
      ok: false,
      code: 'INTERNAL_ERROR',
      message:
        'Conversations unavailable. Verify database migrations have been applied.',
      details: convError.message,
    };
  }

  const conversations = (convRows ?? []) as ConversationRow[];
  if (conversations.length === 0) {
    return { ok: true, data: [] };
  }

  const convIds = conversations.map((c) => c.id);
  const v7Members = await supabase
    .from('conversation_members')
    .select(
      'conversation_id, user_id, role, admin_permissions, member_permissions, restricted_until',
    )
    .in('conversation_id', convIds);

  let memberRows = v7Members.data as MemberRow[] | null;
  let memberError = v7Members.error;

  if (memberError?.code === '42703') {
    const legacyMembers = await supabase
      .from('conversation_members')
      .select('conversation_id, user_id')
      .in('conversation_id', convIds);
    memberRows = legacyMembers.data as MemberRow[] | null;
    memberError = legacyMembers.error;
  }

  if (memberError) {
    return {
      ok: false,
      code: 'INTERNAL_ERROR',
      message: 'Could not load conversation members.',
      details: memberError.message,
    };
  }

  const members = (memberRows ?? []) as MemberRow[];
  const myMemberConvIds = new Set(
    members.filter((m) => m.user_id === userId).map((m) => m.conversation_id),
  );
  const myConversations = conversations.filter((c) => myMemberConvIds.has(c.id));
  if (myConversations.length === 0) {
    return { ok: true, data: [] };
  }

  const directPeerIds = Array.from(
    new Set(
      members
        .filter((m) => {
          if (m.user_id === userId) return false;
          const conv = myConversations.find((c) => c.id === m.conversation_id);
          return conv?.type === 'direct';
        })
        .map((m) => m.user_id),
    ),
  );

  let profilesMap = new Map<string, PublicUserSummary>();
  if (directPeerIds.length > 0) {
    profilesMap = await fetchVisibleProfilesMap(supabase, directPeerIds);
  }

  const syncRes = await supabase.rpc('get_conversation_sync_state');
  const syncMap = new Map<string, SyncStateRow>();
  if (!syncRes.error && Array.isArray(syncRes.data)) {
    for (const row of syncRes.data as SyncStateRow[]) {
      syncMap.set(row.conversation_id, row);
    }
  }

  const myMemberMap = new Map<string, MemberRow>();
  const peerByConv = new Map<string, PublicUserSummary>();
  for (const member of members) {
    if (member.user_id === userId) {
      myMemberMap.set(member.conversation_id, member);
    } else if (!peerByConv.has(member.conversation_id)) {
      const peer = profilesMap.get(member.user_id);
      if (peer) {
        peerByConv.set(member.conversation_id, peer);
      }
    }
  }

  let summaries: ConversationSummary[] = myConversations
    .map((conv) => {
      const peer = conv.type === 'direct' ? (peerByConv.get(conv.id) ?? null) : null;
      const sync = syncMap.get(conv.id);
      const myMem = myMemberMap.get(conv.id);
      return {
        id: conv.id,
        type: conv.type,
        title: peer?.displayName || conv.title || 'Direct Conversation',
        description: conv.description ?? '',
        handle: peer?.username ?? conv.username ?? null,
        avatarUrl: peer?.avatarUrl ?? conv.avatar_url,
        isPublic: Boolean(conv.is_public),
        hideMembers: Boolean(conv.hide_members),
        topicsEnabled: Boolean(conv.topics_enabled),
        linkedDiscussionGroupId: conv.linked_discussion_group_id ?? null,
        linkedChannelId: conv.linked_channel_id ?? null,
        memberCount: conv.member_count ?? 0,
        myRole: myMem?.role ?? null,
        myAdminPermissions: myMem?.admin_permissions ?? null,
        myMemberPermissions: myMem?.member_permissions ?? null,
        myRestrictedUntil: myMem?.restricted_until ?? null,
        defaultMemberPermissions: conv.default_member_permissions ?? null,
        unreadCount: sync?.unread_count ?? 0,
        isPinned: Boolean(sync?.is_pinned),
        pinnedOrder: sync?.pinned_order ?? 0,
        isMuted: Boolean(sync?.is_muted),
        isArchived: Boolean(sync?.is_archived),
        pinnedMessageId: conv.pinned_message_id ?? null,
        pinnedAt: conv.pinned_at ?? null,
        lastMessagePreview: conv.last_message_preview,
        lastMessageSenderId: conv.last_message_sender_id,
        lastMessageAt: conv.last_message_at ?? conv.updated_at,
        peerLastDeliveredAt: sync?.peer_last_delivered_at ?? sync?.peer_last_read_at ?? null,
        peerLastReadAt: sync?.peer_last_read_at ?? null,
        peer,
      };
    })
    .sort((a, b) => {
      if (a.isPinned !== b.isPinned) return a.isPinned ? -1 : 1;
      if (a.isPinned && b.isPinned) {
        const orderDiff = (a.pinnedOrder ?? 0) - (b.pinnedOrder ?? 0);
        if (orderDiff !== 0) return orderDiff;
      }
      const tA = a.lastMessageAt ? Date.parse(a.lastMessageAt) : 0;
      const tB = b.lastMessageAt ? Date.parse(b.lastMessageAt) : 0;
      return tB - tA;
    });

  const q = searchQuery?.trim().toLowerCase().replace(/^@+/, '');
  if (q) {
    summaries = summaries.filter((item) => {
      const titleMatch = item.title.toLowerCase().includes(q);
      const handleMatch = item.handle?.toLowerCase().includes(q) ?? false;
      const previewMatch =
        item.lastMessagePreview?.toLowerCase().includes(q) ?? false;
      return titleMatch || handleMatch || previewMatch;
    });
  }

  return { ok: true, data: summaries };
}

export async function openOrCreateDirectConversation(
  supabase: SupabaseClient,
  callerId: string,
  targetUserId: string,
): Promise<
  | { ok: true; data: ConversationSummary }
  | {
      ok: false;
      code: 'VALIDATION_ERROR' | 'NOT_FOUND' | 'FORBIDDEN' | 'INTERNAL_ERROR';
      message: string;
      details?: unknown;
    }
> {
  if (callerId === targetUserId) {
    return {
      ok: false,
      code: 'VALIDATION_ERROR',
      message: 'Cannot start a direct chat with yourself.',
    };
  }

  const blockCheck = await supabase
    .from('user_blocks')
    .select('blocker_id')
    .or(
      `and(blocker_id.eq.${callerId},blocked_id.eq.${targetUserId}),and(blocker_id.eq.${targetUserId},blocked_id.eq.${callerId})`,
    )
    .maybeSingle();

  if (!blockCheck.error && blockCheck.data) {
    return {
      ok: false,
      code: 'FORBIDDEN',
      message: 'Messaging is unavailable because a block is active between these accounts.',
    };
  }

  const { data: convId, error } = await supabase.rpc(
    'get_or_create_direct_conversation',
    {
      target_user_id: targetUserId,
    },
  );

  if (error || !convId) {
    if (error?.code === 'P0002') {
      return {
        ok: false,
        code: 'NOT_FOUND',
        message: 'Target user not found.',
      };
    }
    if (error?.code === '42501') {
      return {
        ok: false,
        code: 'FORBIDDEN',
        message:
          'Messaging is unavailable due to privacy or block settings.',
      };
    }
    return {
      ok: false,
      code: 'INTERNAL_ERROR',
      message:
        'Could not create direct conversation. Verify migration 0002 is applied.',
      details: error?.message,
    };
  }

  const listResult = await listMyConversations(supabase, callerId);
  if (!listResult.ok) {
    return listResult;
  }

  const created = listResult.data.find((c) => c.id === String(convId));
  if (!created) {
    return {
      ok: false,
      code: 'INTERNAL_ERROR',
      message: 'Conversation created but could not be retrieved.',
    };
  }

  return { ok: true, data: created };
}

export async function listConversationMessages(
  supabase: SupabaseClient,
  conversationId: string,
  beforeCursor?: string | null,
  limit = 30,
  afterCursor?: string | null,
  options?: {
    callerId?: string;
    topicId?: string | null;
    threadRootMessageId?: string | null;
    searchQuery?: string | null;
  },
): Promise<
  | {
      ok: true;
      data: MessageItem[];
      meta: { cursor: string | null; hasMore: boolean };
    }
  | {
      ok: false;
      code: 'FORBIDDEN' | 'NOT_FOUND' | 'VALIDATION_ERROR' | 'INTERNAL_ERROR';
      message: string;
      details?: unknown;
    }
> {
  const { data: convCheck, error: convCheckErr } = await supabase
    .from('conversations')
    .select('id')
    .eq('id', conversationId)
    .maybeSingle();

  if (convCheckErr) {
    return {
      ok: false,
      code: 'INTERNAL_ERROR',
      message: 'Could not verify conversation access.',
      details: convCheckErr.message,
    };
  }

  if (!convCheck) {
    return {
      ok: false,
      code: 'FORBIDDEN',
      message: 'Conversation not found or you do not have access to it.',
    };
  }

  const safeLimit = Math.min(Math.max(limit, 1), 60);
  const topicId = options?.topicId ?? null;
  const threadRootMessageId = options?.threadRootMessageId ?? null;
  const cleanedSearch = options?.searchQuery?.trim() ?? '';

  if (afterCursor) {
    const [afterTime, afterId] = afterCursor.split('|');
    if (!afterTime || Number.isNaN(Date.parse(afterTime))) {
      return {
        ok: false,
        code: 'VALIDATION_ERROR',
        message: 'Invalid sync cursor.',
      };
    }

    const runDelta = (cols: string, allowV7Filters: boolean) => {
      let dq = supabase
        .from('messages')
        .select(cols)
        .eq('conversation_id', conversationId)
        .is('deleted_at', null)
        .order('created_at', { ascending: true })
        .order('id', { ascending: true })
        .limit(100);

      if (allowV7Filters && topicId) {
        dq = dq.eq('topic_id', topicId);
      }
      if (allowV7Filters && threadRootMessageId) {
        dq = dq.eq('thread_root_message_id', threadRootMessageId);
      }
      if (cleanedSearch) {
        dq = dq.ilike('body', `%${cleanedSearch}%`);
      }

      if (afterId && /^[0-9a-f-]{36}$/i.test(afterId)) {
        dq = dq.or(
          `created_at.gt.${afterTime},and(created_at.eq.${afterTime},id.gt.${afterId})`,
        );
      } else {
        dq = dq.gt('created_at', afterTime);
      }
      return dq;
    };

    const v8Delta = await runDelta(MESSAGE_COLUMNS_V8, true);
    let newerData = v8Delta.data;
    let newerErr = v8Delta.error;

    if (newerErr?.code === '42703') {
      const v7Delta = await runDelta(MESSAGE_COLUMNS_V7, true);
      newerData = v7Delta.data;
      newerErr = v7Delta.error;
    }

    if (newerErr?.code === '42703') {
      const primaryDelta = await runDelta(MESSAGE_COLUMNS_EXTENDED, false);
      newerData = primaryDelta.data;
      newerErr = primaryDelta.error;
      if (newerErr?.code === '42703') {
        const fallbackDelta = await runDelta(MESSAGE_COLUMNS_BASE, false);
        newerData = fallbackDelta.data;
        newerErr = fallbackDelta.error;
      }
    }

    if (newerErr) {
      return {
        ok: false,
        code: 'INTERNAL_ERROR',
        message: 'Could not synchronize recent messages.',
        details: newerErr.message,
      };
    }

    const mapped = await hydrateRichMessageRows(
      supabase,
      (newerData ?? []) as unknown as MessageRow[],
      options?.callerId,
    );
    return {
      ok: true,
      data: mapped,
      meta: {
        cursor: null,
        hasMore: false,
      },
    };
  }

  if (beforeCursor) {
    const [cursorTime] = beforeCursor.split('|');
    if (!cursorTime || Number.isNaN(Date.parse(cursorTime))) {
      return {
        ok: false,
        code: 'VALIDATION_ERROR',
        message: 'Invalid pagination cursor.',
      };
    }
  }

  const runPage = (cols: string, allowV7Filters: boolean) => {
    let q = supabase
      .from('messages')
      .select(cols)
      .eq('conversation_id', conversationId)
      .is('deleted_at', null)
      .order('created_at', { ascending: false })
      .order('id', { ascending: false })
      .limit(safeLimit + 1);

    if (allowV7Filters && topicId) {
      q = q.eq('topic_id', topicId);
    }
    if (allowV7Filters && threadRootMessageId) {
      q = q.eq('thread_root_message_id', threadRootMessageId);
    } else if (allowV7Filters && !topicId && !cleanedSearch) {
      q = q.is('thread_root_message_id', null);
    }
    if (cleanedSearch) {
      q = q.ilike('body', `%${cleanedSearch}%`);
    }

    if (beforeCursor) {
      const [cursorTime, cursorId] = beforeCursor.split('|');
      if (cursorId && /^[0-9a-f-]{36}$/i.test(cursorId)) {
        q = q.or(
          `created_at.lt.${cursorTime},and(created_at.eq.${cursorTime},id.lt.${cursorId})`,
        );
      } else {
        q = q.lt('created_at', cursorTime);
      }
    }
    return q;
  };

  const v8Page = await runPage(MESSAGE_COLUMNS_V8, true);
  let data = v8Page.data;
  let error = v8Page.error;

  if (error?.code === '42703') {
    const v7Page = await runPage(MESSAGE_COLUMNS_V7, true);
    data = v7Page.data;
    error = v7Page.error;
  }

  if (error?.code === '42703') {
    const primaryPage = await runPage(MESSAGE_COLUMNS_EXTENDED, false);
    data = primaryPage.data;
    error = primaryPage.error;
    if (error?.code === '42703') {
      const fallbackPage = await runPage(MESSAGE_COLUMNS_BASE, false);
      data = fallbackPage.data;
      error = fallbackPage.error;
    }
  }

  if (error) {
    return {
      ok: false,
      code: 'INTERNAL_ERROR',
      message: 'Could not load conversation messages.',
      details: error.message,
    };
  }

  const rows = (data ?? []) as unknown as MessageRow[];
  const hasMore = rows.length > safeLimit;
  const pageRows = hasMore ? rows.slice(0, safeLimit) : rows;
  const chronological = await hydrateRichMessageRows(
    supabase,
    pageRows.reverse(),
    options?.callerId,
  );
  const oldest = chronological[0];

  return {
    ok: true,
    data: chronological,
    meta: {
      cursor: oldest ? `${oldest.createdAt}|${oldest.id}` : null,
      hasMore,
    },
  };
}

export async function getConversationMessageById(
  supabase: SupabaseClient,
  conversationId: string,
  messageId: string,
  callerId?: string,
): Promise<
  | { ok: true; data: MessageItem }
  | { ok: false; code: 'NOT_FOUND' | 'INTERNAL_ERROR'; message: string }
> {
  const v8 = await supabase
    .from('messages')
    .select(MESSAGE_COLUMNS_V8)
    .eq('conversation_id', conversationId)
    .eq('id', messageId)
    .is('deleted_at', null)
    .maybeSingle();

  let data: Record<string, unknown> | null =
    (v8.data as Record<string, unknown> | null) ?? null;
  let error = v8.error;

  if (error?.code === '42703') {
    const v7 = await supabase
      .from('messages')
      .select(MESSAGE_COLUMNS_V7)
      .eq('conversation_id', conversationId)
      .eq('id', messageId)
      .is('deleted_at', null)
      .maybeSingle();
    data = (v7.data as Record<string, unknown> | null) ?? null;
    error = v7.error;
  }

  if (error?.code === '42703') {
    const primary = await supabase
      .from('messages')
      .select(MESSAGE_COLUMNS_EXTENDED)
      .eq('conversation_id', conversationId)
      .eq('id', messageId)
      .is('deleted_at', null)
      .maybeSingle();
    data = (primary.data as Record<string, unknown> | null) ?? null;
    error = primary.error;

    if (error?.code === '42703') {
      const fallback = await supabase
        .from('messages')
        .select(MESSAGE_COLUMNS_BASE)
        .eq('conversation_id', conversationId)
        .eq('id', messageId)
        .is('deleted_at', null)
        .maybeSingle();
      data = (fallback.data as Record<string, unknown> | null) ?? null;
      error = fallback.error;
    }
  }

  if (error) {
    return {
      ok: false,
      code: 'INTERNAL_ERROR',
      message: 'Could not fetch conversation message.',
    };
  }

  if (!data) {
    return {
      ok: false,
      code: 'NOT_FOUND',
      message: 'Message not found.',
    };
  }

  const hydrated = await hydrateRichMessageRows(
    supabase,
    [data as unknown as MessageRow],
    callerId,
  );
  return { ok: true, data: hydrated[0] };
}

export async function sendMessage(
  supabase: SupabaseClient,
  conversationId: string,
  senderId: string,
  input: {
    body?: string | null;
    kind?: 'text' | 'media' | 'voice' | 'video_note';
    attachmentIds?: string[];
    replyToId?: string | null;
    forwardedFromMessageId?: string | null;
    forwardedFromUserId?: string | null;
    topicId?: string | null;
    mentions?: MentionMeta[];
    linkedChannelMessageId?: string | null;
    threadRootMessageId?: string | null;
    clientNonce?: string;
  },
): Promise<
  | { ok: true; data: MessageItem }
  | {
      ok: false;
      code: 'FORBIDDEN' | 'VALIDATION_ERROR' | 'INTERNAL_ERROR';
      message: string;
      details?: unknown;
    }
> {
  let trimmed = input.body?.trim() ?? '';
  const attachmentIds = Array.from(new Set(input.attachmentIds ?? []));

  if (!trimmed && attachmentIds.length === 0 && !input.forwardedFromMessageId) {
    return {
      ok: false,
      code: 'VALIDATION_ERROR',
      message: 'Message must contain text or at least one attachment.',
    };
  }

  if (trimmed.length > 4000) {
    return {
      ok: false,
      code: 'VALIDATION_ERROR',
      message: 'Message must be 4000 characters or fewer.',
    };
  }

  const { data: convCheck } = await supabase
    .from('conversations')
    .select('id')
    .eq('id', conversationId)
    .maybeSingle();

  if (!convCheck) {
    return {
      ok: false,
      code: 'FORBIDDEN',
      message: 'You are not a member of this conversation.',
    };
  }

  if (input.replyToId) {
    const { data: replyTarget } = await supabase
      .from('messages')
      .select('id')
      .eq('id', input.replyToId)
      .eq('conversation_id', conversationId)
      .is('deleted_at', null)
      .maybeSingle();

    if (!replyTarget) {
      return {
        ok: false,
        code: 'VALIDATION_ERROR',
        message: 'Reply target message does not exist in this conversation.',
      };
    }
  }

  let verifiedForwardSenderId: string | null = null;
  let verifiedForwardConvId: string | null = null;
  let forwardSourceKind: MessageKind | null = null;
  let forwardSourceAtts: Array<{
    kind: string;
    storage_bucket: string;
    storage_path: string;
    file_name: string;
    mime_type: string;
    byte_size: number;
    width: number | null;
    height: number | null;
    duration_ms: number | null;
    waveform: number[] | null;
  }> = [];

  if (input.forwardedFromMessageId) {
    const v8Fwd = await supabase
      .from('messages')
      .select(
        'id, conversation_id, sender_id, kind, body, author_display_mode, forwarded_from_user_id, forwarded_from_conversation_id',
      )
      .eq('id', input.forwardedFromMessageId)
      .is('deleted_at', null)
      .maybeSingle();

    let forwardSource = v8Fwd.data as {
      id: string;
      conversation_id: string;
      sender_id: string;
      kind: MessageKind;
      body: string | null;
      author_display_mode?: 'user' | 'channel' | null;
      forwarded_from_user_id?: string | null;
      forwarded_from_conversation_id?: string | null;
    } | null;

    if (v8Fwd.error?.code === '42703') {
      const legacyFwd = await supabase
        .from('messages')
        .select('id, conversation_id, sender_id, kind, body, forwarded_from_user_id')
        .eq('id', input.forwardedFromMessageId)
        .is('deleted_at', null)
        .maybeSingle();
      forwardSource = (legacyFwd.data as typeof forwardSource) ?? null;
    }

    if (!forwardSource) {
      return {
        ok: false,
        code: 'FORBIDDEN',
        message: 'Forwarded message not found or inaccessible.',
      };
    }

    forwardSourceKind = forwardSource.kind;
    if (!trimmed && forwardSource.body?.trim()) {
      trimmed = forwardSource.body.trim();
    }

    if (forwardSource.author_display_mode === 'channel') {
      verifiedForwardConvId =
        forwardSource.forwarded_from_conversation_id ??
        forwardSource.conversation_id;
      verifiedForwardSenderId = forwardSource.forwarded_from_user_id ?? null;
    } else {
      verifiedForwardConvId =
        forwardSource.forwarded_from_conversation_id ?? null;
      verifiedForwardSenderId =
        forwardSource.forwarded_from_user_id ?? forwardSource.sender_id;
    }

    if (attachmentIds.length === 0) {
      const { data: srcAtts } = await supabase
        .from('message_attachments')
        .select(
          'kind, storage_bucket, storage_path, file_name, mime_type, byte_size, width, height, duration_ms, waveform, status, deleted_from_storage_at',
        )
        .eq('message_id', forwardSource.id)
        .eq('status', 'ready')
        .is('deleted_from_storage_at', null);

      if (Array.isArray(srcAtts)) {
        forwardSourceAtts = srcAtts;
      }
    }

    if (!trimmed && forwardSourceAtts.length === 0 && attachmentIds.length === 0) {
      return {
        ok: false,
        code: 'VALIDATION_ERROR',
        message: 'Forwarded message has no content or active attachments.',
      };
    }
  }

  if (input.clientNonce) {
    const existing = await supabase
      .from('messages')
      .select(MESSAGE_COLUMNS_BASE)
      .eq('conversation_id', conversationId)
      .eq('sender_id', senderId)
      .eq('client_nonce', input.clientNonce)
      .maybeSingle();

    if (existing.data) {
      const hydrated = await hydrateRichMessageRows(supabase, [
        existing.data as unknown as MessageRow,
      ]);
      return {
        ok: true,
        data: hydrated[0],
      };
    }
  }

  const attVerification = await verifyAndPrepareAttachmentsForSend(
    supabase,
    conversationId,
    senderId,
    attachmentIds,
  );
  if (!attVerification.ok) {
    return attVerification;
  }

  let resolvedKind: 'text' | 'media' | 'voice' | 'video_note' = 'text';
  if (attVerification.rows.length > 0) {
    const allVoice = attVerification.rows.every((r) => r.kind === 'voice');
    const allVideoNote = attVerification.rows.every(
      (r) => r.kind === 'video_note',
    );
    if (allVideoNote || input.kind === 'video_note') {
      resolvedKind = 'video_note';
    } else if (allVoice || input.kind === 'voice') {
      resolvedKind = 'voice';
    } else {
      resolvedKind = 'media';
    }
  } else if (forwardSourceAtts.length > 0) {
    if (
      forwardSourceKind === 'video_note' ||
      forwardSourceAtts.every((a) => a.kind === 'video_note')
    ) {
      resolvedKind = 'video_note';
    } else if (
      forwardSourceKind === 'voice' ||
      forwardSourceAtts.every((a) => a.kind === 'voice')
    ) {
      resolvedKind = 'voice';
    } else {
      resolvedKind = 'media';
    }
  }

  const insertPayload: Record<string, unknown> = {
    conversation_id: conversationId,
    sender_id: senderId,
    kind: resolvedKind,
    body: trimmed.length > 0 ? trimmed : null,
  };

  if (input.clientNonce) {
    insertPayload.client_nonce = input.clientNonce;
  }
  if (input.replyToId) {
    insertPayload.reply_to_id = input.replyToId;
  }
  if (input.forwardedFromMessageId) {
    insertPayload.forwarded_from_message_id = input.forwardedFromMessageId;
    insertPayload.forwarded_from_user_id =
      verifiedForwardSenderId ?? input.forwardedFromUserId ?? null;
    if (verifiedForwardConvId) {
      insertPayload.forwarded_from_conversation_id = verifiedForwardConvId;
    }
  }
  if (input.topicId) {
    insertPayload.topic_id = input.topicId;
  }
  if (input.mentions && input.mentions.length > 0) {
    insertPayload.mentions = input.mentions;
  }
  if (input.linkedChannelMessageId) {
    insertPayload.linked_channel_message_id = input.linkedChannelMessageId;
  }
  if (input.threadRootMessageId) {
    insertPayload.thread_root_message_id = input.threadRootMessageId;
  }

  const v8Insert = await supabase
    .from('messages')
    .insert(insertPayload)
    .select(MESSAGE_COLUMNS_V8)
    .single();

  let data: Record<string, unknown> | null =
    (v8Insert.data as Record<string, unknown> | null) ?? null;
  let error = v8Insert.error;

  if (error?.code === '42703') {
    delete insertPayload.forwarded_from_conversation_id;
    const v7Insert = await supabase
      .from('messages')
      .insert(insertPayload)
      .select(MESSAGE_COLUMNS_V7)
      .single();
    data = (v7Insert.data as Record<string, unknown> | null) ?? null;
    error = v7Insert.error;
  }

  if (error?.code === '42703') {
    delete insertPayload.topic_id;
    delete insertPayload.mentions;
    delete insertPayload.linked_channel_message_id;
    delete insertPayload.thread_root_message_id;
    const primaryInsert = await supabase
      .from('messages')
      .insert(insertPayload)
      .select(MESSAGE_COLUMNS_EXTENDED)
      .single();
    data = (primaryInsert.data as Record<string, unknown> | null) ?? null;
    error = primaryInsert.error;

    if (error?.code === '42703') {
      delete insertPayload.reply_to_id;
      delete insertPayload.forwarded_from_message_id;
      delete insertPayload.forwarded_from_user_id;
      const fallbackInsert = await supabase
        .from('messages')
        .insert(insertPayload)
        .select(MESSAGE_COLUMNS_BASE)
        .single();
      data = (fallbackInsert.data as Record<string, unknown> | null) ?? null;
      error = fallbackInsert.error;
    }
  }

  if (error) {
    if (error.code === '23505' && input.clientNonce) {
      const existing = await supabase
        .from('messages')
        .select(MESSAGE_COLUMNS_BASE)
        .eq('conversation_id', conversationId)
        .eq('sender_id', senderId)
        .eq('client_nonce', input.clientNonce)
        .maybeSingle();

      if (existing.data) {
        const hydrated = await hydrateRichMessageRows(
          supabase,
          [existing.data as unknown as MessageRow],
          senderId,
        );
        return {
          ok: true,
          data: hydrated[0],
        };
      }
    }

    if (error.code === '42501') {
      return {
        ok: false,
        code: 'FORBIDDEN',
        message: 'You are not authorized to send messages to this conversation.',
      };
    }

    return {
      ok: false,
      code: 'INTERNAL_ERROR',
      message: 'Could not send message.',
      details: error.message,
    };
  }

  const inserted = data as unknown as MessageRow;
  if (attachmentIds.length > 0) {
    await linkAttachmentsToMessage(
      supabase,
      attachmentIds,
      inserted.id,
      conversationId,
      senderId,
    );
  } else if (forwardSourceAtts.length > 0) {
    const expiresAtIso = new Date(
      Date.now() + ATTACHMENT_RETENTION_DAYS * 24 * 60 * 60 * 1000,
    ).toISOString();
    for (const srcAtt of forwardSourceAtts) {
      const clonedId = crypto.randomUUID();
      const ext = extractFileExtension(srcAtt.file_name) || 'bin';
      const destPath = `${conversationId}/${senderId}/${clonedId}.${ext}`;
      const copyRes = await supabase.storage
        .from(srcAtt.storage_bucket)
        .copy(srcAtt.storage_path, destPath);
      if (!copyRes.error) {
        await supabase.from('message_attachments').insert({
          id: clonedId,
          conversation_id: conversationId,
          message_id: inserted.id,
          uploader_id: senderId,
          kind: srcAtt.kind,
          storage_bucket: srcAtt.storage_bucket,
          storage_path: destPath,
          file_name: srcAtt.file_name,
          mime_type: srcAtt.mime_type,
          byte_size: srcAtt.byte_size,
          width: srcAtt.width,
          height: srcAtt.height,
          duration_ms: srcAtt.duration_ms,
          waveform: srcAtt.waveform,
          status: 'ready',
          expires_at: expiresAtIso,
        });
      }
    }
  }

  const [fullMessage] = await hydrateRichMessageRows(
    supabase,
    [inserted],
    senderId,
  );
  return {
    ok: true,
    data: fullMessage,
  };
}

export async function editOwnMessage(
  supabase: SupabaseClient,
  conversationId: string,
  messageId: string,
  senderId: string,
  body: string,
): Promise<
  | { ok: true; data: MessageItem }
  | {
      ok: false;
      code: 'FORBIDDEN' | 'NOT_FOUND' | 'VALIDATION_ERROR' | 'INTERNAL_ERROR';
      message: string;
    }
> {
  const trimmed = body.trim();
  if (!trimmed || trimmed.length > 4000) {
    return {
      ok: false,
      code: 'VALIDATION_ERROR',
      message: 'Edited message must be between 1 and 4000 characters.',
    };
  }

  const { data: existing, error: fetchErr } = await supabase
    .from('messages')
    .select(MESSAGE_COLUMNS_BASE)
    .eq('conversation_id', conversationId)
    .eq('id', messageId)
    .is('deleted_at', null)
    .maybeSingle();

  if (fetchErr) {
    return { ok: false, code: 'INTERNAL_ERROR', message: 'Could not find message.' };
  }
  if (!existing) {
    return { ok: false, code: 'NOT_FOUND', message: 'Message not found.' };
  }

  // RLS validates sender ownership or channel admin canEditMessages permission
  const v7 = await supabase
    .from('messages')
    .update({ body: trimmed, edited_at: new Date().toISOString() })
    .eq('id', messageId)
    .eq('conversation_id', conversationId)
    .is('deleted_at', null)
    .select(MESSAGE_COLUMNS_V7)
    .maybeSingle();

  let updated: Record<string, unknown> | null =
    (v7.data as Record<string, unknown> | null) ?? null;
  let updateErr = v7.error;

  if (updateErr?.code === '42703') {
    const primary = await supabase
      .from('messages')
      .update({ body: trimmed, edited_at: new Date().toISOString() })
      .eq('id', messageId)
      .eq('conversation_id', conversationId)
      .eq('sender_id', senderId)
      .is('deleted_at', null)
      .select(MESSAGE_COLUMNS_EXTENDED)
      .maybeSingle();
    updated = (primary.data as Record<string, unknown> | null) ?? null;
    updateErr = primary.error;

    if (updateErr?.code === '42703') {
      const fallback = await supabase
        .from('messages')
        .update({ body: trimmed, edited_at: new Date().toISOString() })
        .eq('id', messageId)
        .eq('conversation_id', conversationId)
        .eq('sender_id', senderId)
        .is('deleted_at', null)
        .select(MESSAGE_COLUMNS_BASE)
        .maybeSingle();
      updated = (fallback.data as Record<string, unknown> | null) ?? null;
      updateErr = fallback.error;
    }
  }

  if (updateErr?.code === '42501') {
    return { ok: false, code: 'FORBIDDEN', message: 'You do not have permission to edit this message.' };
  }

  if (updateErr || !updated) {
    return {
      ok: false,
      code: 'FORBIDDEN',
      message: 'Could not update message or permission denied.',
    };
  }

  const [hydrated] = await hydrateRichMessageRows(
    supabase,
    [updated as unknown as MessageRow],
    senderId,
  );
  return { ok: true, data: hydrated };
}

export async function softDeleteOwnMessage(
  supabase: SupabaseClient,
  conversationId: string,
  messageId: string,
  senderId: string,
): Promise<
  | { ok: true; data: { deleted: true; messageId: string; conversationId: string } }
  | {
      ok: false;
      code: 'FORBIDDEN' | 'NOT_FOUND' | 'INTERNAL_ERROR';
      message: string;
    }
> {
  const { data: existing, error: fetchErr } = await supabase
    .from('messages')
    .select('id, sender_id')
    .eq('conversation_id', conversationId)
    .eq('id', messageId)
    .is('deleted_at', null)
    .maybeSingle();

  if (fetchErr) {
    return { ok: false, code: 'INTERNAL_ERROR', message: 'Could not locate message.' };
  }
  if (!existing) {
    return { ok: false, code: 'NOT_FOUND', message: 'Message not found.' };
  }

  // Delete message soft-first under RLS (author or admin with canDeleteMessages)
  const { data: delRows, error: delErr } = await supabase
    .from('messages')
    .update({ deleted_at: new Date().toISOString() })
    .eq('id', messageId)
    .eq('conversation_id', conversationId)
    .is('deleted_at', null)
    .select('id');

  if (delErr) {
    return {
      ok: false,
      code: delErr.code === '42501' ? 'FORBIDDEN' : 'INTERNAL_ERROR',
      message: 'Could not delete message.',
    };
  }
  if (!delRows || delRows.length === 0) {
    return {
      ok: false,
      code: 'FORBIDDEN',
      message: 'You do not have permission to delete this message.',
    };
  }

  const { data: attRows } = await supabase
    .from('message_attachments')
    .select('id, storage_path')
    .eq('message_id', messageId);

  if (Array.isArray(attRows) && attRows.length > 0 && (existing as { sender_id: string }).sender_id === senderId) {
    const paths = attRows.map((a: { storage_path: string }) => a.storage_path);
    await supabase.storage.from('attachments').remove(paths);
    await supabase
      .from('message_attachments')
      .update({
        status: 'expired',
        deleted_from_storage_at: new Date().toISOString(),
      })
      .eq('message_id', messageId);
  }

  return {
    ok: true,
    data: { deleted: true, messageId, conversationId },
  };
}

export async function pinConversationMessage(
  supabase: SupabaseClient,
  conversationId: string,
  messageId: string | null,
): Promise<
  | { ok: true; data: { conversationId: string; pinnedMessageId: string | null } }
  | { ok: false; code: 'FORBIDDEN' | 'NOT_FOUND' | 'INTERNAL_ERROR'; message: string }
> {
  const { error } = await supabase.rpc('pin_conversation_message', {
    conv_id: conversationId,
    msg_id: messageId,
  });

  if (error) {
    if (error.code === '42501') {
      return { ok: false, code: 'FORBIDDEN', message: 'Access denied.' };
    }
    if (error.code === 'P0002') {
      return { ok: false, code: 'NOT_FOUND', message: 'Message not found.' };
    }
    return {
      ok: false,
      code: 'INTERNAL_ERROR',
      message: 'Could not update pinned message. Verify migration 0006 is applied.',
    };
  }

  return { ok: true, data: { conversationId, pinnedMessageId: messageId } };
}

export async function updateConversationMemberState(
  supabase: SupabaseClient,
  conversationId: string,
  userId: string,
  updates: {
    isMuted?: boolean;
    isPinned?: boolean;
    isArchived?: boolean;
    pinnedOrder?: number;
  },
): Promise<
  | {
      ok: true;
      data: {
        conversationId: string;
        isMuted?: boolean;
        isPinned?: boolean;
        isArchived?: boolean;
        pinnedOrder?: number;
      };
    }
  | { ok: false; code: 'FORBIDDEN' | 'INTERNAL_ERROR'; message: string }
> {
  const patch: Record<string, boolean | number> = {};
  if (updates.isMuted !== undefined) patch.is_muted = updates.isMuted;
  if (updates.isPinned !== undefined) patch.is_pinned = updates.isPinned;
  if (updates.isArchived !== undefined) patch.is_archived = updates.isArchived;
  if (updates.pinnedOrder !== undefined) patch.pinned_order = updates.pinnedOrder;

  const { data, error } = await supabase
    .from('conversation_members')
    .update(patch)
    .eq('conversation_id', conversationId)
    .eq('user_id', userId)
    .select('conversation_id, is_muted, is_pinned, is_archived, pinned_order')
    .maybeSingle();

  if (error) {
    if (error.code === '42703') {
      if (updates.isMuted !== undefined || updates.isPinned !== undefined) {
        const legacyPatch: Record<string, boolean> = {};
        if (updates.isMuted !== undefined) legacyPatch.is_muted = updates.isMuted;
        if (updates.isPinned !== undefined) legacyPatch.is_pinned = updates.isPinned;
        const legacy = await supabase
          .from('conversation_members')
          .update(legacyPatch)
          .eq('conversation_id', conversationId)
          .eq('user_id', userId)
          .select('conversation_id, is_muted, is_pinned')
          .maybeSingle();
        if (!legacy.error && legacy.data) {
          const r = legacy.data as { is_muted: boolean; is_pinned: boolean };
          return {
            ok: true,
            data: {
              conversationId,
              isMuted: r.is_muted,
              isPinned: r.is_pinned,
              isArchived: false,
              pinnedOrder: 0,
            },
          };
        }
      }
      return {
        ok: false,
        code: 'INTERNAL_ERROR',
        message: 'Archive & pin order require migration 0010.',
      };
    }
    return { ok: false, code: 'INTERNAL_ERROR', message: 'Could not update conversation preferences.' };
  }

  if (!data) {
    return { ok: false, code: 'FORBIDDEN', message: 'You are not a member of this conversation.' };
  }

  const row = data as {
    is_muted: boolean;
    is_pinned: boolean;
    is_archived?: boolean;
    pinned_order?: number;
  };
  return {
    ok: true,
    data: {
      conversationId,
      isMuted: row.is_muted,
      isPinned: row.is_pinned,
      isArchived: Boolean(row.is_archived),
      pinnedOrder: row.pinned_order ?? 0,
    },
  };
}

export async function markConversationDelivered(
  supabase: SupabaseClient,
  conversationId: string,
  deliveredUntil?: string,
): Promise<{ ok: true; data: { conversationId: string; lastDeliveredAt: string } }> {
  const nowIso = deliveredUntil ?? new Date().toISOString();
  const { data } = await supabase.rpc('mark_conversation_delivered', {
    conv_id: conversationId,
    delivered_until: nowIso,
  });

  return {
    ok: true,
    data: {
      conversationId,
      lastDeliveredAt: typeof data === 'string' ? data : nowIso,
    },
  };
}

export async function sendTextMessage(
  supabase: SupabaseClient,
  conversationId: string,
  senderId: string,
  body: string,
  clientNonce?: string,
) {
  return sendMessage(supabase, conversationId, senderId, {
    body,
    kind: 'text',
    clientNonce,
  });
}

export async function markConversationRead(
  supabase: SupabaseClient,
  conversationId: string,
  userId: string,
  readUntil?: string,
): Promise<
  | { ok: true; data: { conversationId: string; lastReadAt: string } }
  | {
      ok: false;
      code: 'FORBIDDEN' | 'INTERNAL_ERROR';
      message: string;
      details?: unknown;
    }
> {
  const { data: rpcTs, error: rpcError } = await supabase.rpc(
    'mark_conversation_read',
    {
      conv_id: conversationId,
      read_until: readUntil ?? new Date().toISOString(),
    },
  );

  if (!rpcError && typeof rpcTs === 'string') {
    return {
      ok: true,
      data: { conversationId, lastReadAt: rpcTs },
    };
  }

  if (rpcError?.code === '42501') {
    return {
      ok: false,
      code: 'FORBIDDEN',
      message: 'You are not a member of this conversation.',
    };
  }

  const nowIso = readUntil ?? new Date().toISOString();
  const { data: memberRow, error: updateErr } = await supabase
    .from('conversation_members')
    .update({ last_read_at: nowIso })
    .eq('conversation_id', conversationId)
    .eq('user_id', userId)
    .select('last_read_at')
    .maybeSingle();

  if (updateErr) {
    return {
      ok: false,
      code: 'INTERNAL_ERROR',
      message: 'Could not update read receipt.',
      details: updateErr.message,
    };
  }

  if (!memberRow) {
    return {
      ok: false,
      code: 'FORBIDDEN',
      message: 'You are not a member of this conversation.',
    };
  }

  return {
    ok: true,
    data: {
      conversationId,
      lastReadAt: (memberRow as { last_read_at?: string }).last_read_at ?? nowIso,
    },
  };
}

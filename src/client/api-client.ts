import type {
  ApiResponse,
  AppearanceSettingsDto,
  AttachmentAccessDto,
  AttachmentKind,
  AttachmentUploadSessionDto,
  CallSessionDto,
  ChatFolderDto,
  ContactItem,
  ConversationBanItem,
  ConversationInviteItem,
  ConversationMemberItem,
  ConversationSummary,
  ConversationTopicItem,
  ForgotPasswordRequestDto,
  GroupAdminPermissions,
  GroupMemberPermissions,
  HealthStatusDto,
  LoginRequestDto,
  LoginResponseDto,
  MessageItem,
  NotificationItem,
  NotificationPreferencesDto,
  PrivacyExceptionItem,
  PrivacyExceptionRule,
  PrivacySettingKey,
  ProfilePhotoItem,
  PublicConversationSearchResult,
  PublicProfileDetails,
  PublicUserSummary,
  ReactionSummary,
  RegisterRequestDto,
  RegisterResponseDto,
  ResendVerificationRequestDto,
  ResetPasswordRequestDto,
  SendMessageRequestDto,
  StageProgressItem,
  StorageQuotaStatsDto,
  UpdateProfileRequestDto,
  UserBlockItem,
  UsernameAvailabilityDto,
  UserProfile,
} from '@/contracts';

export interface HealthResponseData extends HealthStatusDto {
  requestPlatform: 'web' | 'android' | 'windows';
}

export interface RoadmapResponseData {
  currentStage: number;
  stages: StageProgressItem[];
}

async function requestApi<T>(
  path: string,
  init?: RequestInit,
): Promise<ApiResponse<T>> {
  const isFormData =
    typeof FormData !== 'undefined' && init?.body instanceof FormData;

  let response: Response;
  try {
    response = await fetch(path, {
      ...init,
      headers: {
        ...(isFormData ? {} : { 'Content-Type': 'application/json' }),
        'X-Musey-Platform': 'web',
        'X-Musey-Client-Version': '0.3.0',
        ...(init?.headers ?? {}),
      },
    });
  } catch (err) {
    const isAbort = err instanceof DOMException && err.name === 'AbortError';
    return {
      ok: false,
      error: {
        code: 'INTERNAL_ERROR',
        message: isAbort
          ? 'Request timed out.'
          : err instanceof Error
            ? err.message
            : 'Network request failed.',
      },
    };
  }

  try {
    return (await response.json()) as ApiResponse<T>;
  } catch {
    return {
      ok: false,
      error: {
        code: 'INTERNAL_ERROR',
        message: `Unexpected server response (${response.status}).`,
      },
    };
  }
}

export function fetchHealthStatus() {
  return requestApi<HealthResponseData>('/api/v1/health', {
    cache: 'no-store',
  });
}

export function fetchStageRoadmap() {
  return requestApi<RoadmapResponseData>('/api/v1/roadmap', {
    cache: 'no-store',
  });
}

export function registerAccount(payload: RegisterRequestDto) {
  return requestApi<RegisterResponseDto>('/api/v1/auth/register', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}

export function loginAccount(payload: LoginRequestDto) {
  return requestApi<LoginResponseDto>('/api/v1/auth/login', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}

export function logoutAccount() {
  return requestApi<{ loggedOut: boolean }>('/api/v1/auth/logout', {
    method: 'POST',
  });
}

export function resendVerification(payload: ResendVerificationRequestDto) {
  return requestApi<{ sent: boolean }>('/api/v1/auth/resend-verification', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}

export function requestPasswordRecovery(payload: ForgotPasswordRequestDto) {
  return requestApi<{ sent: boolean; message: string }>(
    '/api/v1/auth/forgot-password',
    {
      method: 'POST',
      body: JSON.stringify(payload),
    },
  );
}

export function resetPassword(payload: ResetPasswordRequestDto) {
  return requestApi<{ updated: boolean }>('/api/v1/auth/reset-password', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}

export function checkUsernameAvailabilityApi(
  username: string,
  signal?: AbortSignal,
) {
  const params = new URLSearchParams({ username });
  return requestApi<UsernameAvailabilityDto>(
    `/api/v1/usernames/check?${params.toString()}`,
    {
      cache: 'no-store',
      signal,
    },
  );
}

export function fetchMyProfile() {
  return requestApi<UserProfile>('/api/v1/profiles/me', {
    cache: 'no-store',
  });
}

export function updateMyProfile(payload: UpdateProfileRequestDto) {
  return requestApi<UserProfile>('/api/v1/profiles/me', {
    method: 'PATCH',
    body: JSON.stringify(payload),
  });
}

export function uploadAvatarApi(file: File) {
  const body = new FormData();
  body.append('file', file);
  return requestApi<UserProfile>('/api/v1/profiles/avatar', {
    method: 'POST',
    body,
  });
}

export function removeAvatarApi() {
  return requestApi<UserProfile>('/api/v1/profiles/avatar', {
    method: 'DELETE',
  });
}

export function searchUsersApi(
  query: string,
  limit = 15,
  signal?: AbortSignal,
) {
  const params = new URLSearchParams({ q: query, limit: String(limit) });
  return requestApi<PublicUserSummary[]>(
    `/api/v1/users/search?${params.toString()}`,
    {
      cache: 'no-store',
      signal,
    },
  );
}

export function fetchPublicProfileApi(userId: string) {
  return requestApi<PublicProfileDetails>(`/api/v1/users/${userId}`, {
    cache: 'no-store',
  });
}

export function listContactsApi() {
  return requestApi<ContactItem[]>('/api/v1/contacts', {
    cache: 'no-store',
  });
}

export function addContactApi(contactUserId: string) {
  return requestApi<ContactItem>('/api/v1/contacts', {
    method: 'POST',
    body: JSON.stringify({ contactUserId }),
  });
}

export function removeContactApi(contactUserId: string) {
  return requestApi<{ removed: true; contactUserId: string }>(
    `/api/v1/contacts/${contactUserId}`,
    {
      method: 'DELETE',
    },
  );
}

export function listConversationsApi(query?: string, signal?: AbortSignal) {
  const params = new URLSearchParams();
  if (query?.trim()) params.set('q', query.trim());
  const suffix = params.toString() ? `?${params.toString()}` : '';
  return requestApi<ConversationSummary[]>(`/api/v1/conversations${suffix}`, {
    cache: 'no-store',
    signal,
  });
}

export function openDirectConversationApi(targetUserId: string) {
  return requestApi<ConversationSummary>('/api/v1/conversations/direct', {
    method: 'POST',
    body: JSON.stringify({ targetUserId }),
  });
}

export function fetchMessagesApi(
  conversationId: string,
  beforeCursor?: string | null,
  limit = 30,
  signal?: AbortSignal,
  afterCursor?: string | null,
  extra?: {
    topicId?: string | null;
    threadRootMessageId?: string | null;
    searchQuery?: string | null;
  },
) {
  const params = new URLSearchParams({ limit: String(limit) });
  if (beforeCursor) params.set('before', beforeCursor);
  if (afterCursor) params.set('after', afterCursor);
  if (extra?.topicId) params.set('topicId', extra.topicId);
  if (extra?.threadRootMessageId) {
    params.set('threadRootMessageId', extra.threadRootMessageId);
  }
  if (extra?.searchQuery?.trim()) params.set('q', extra.searchQuery.trim());
  return requestApi<MessageItem[]>(
    `/api/v1/conversations/${conversationId}/messages?${params.toString()}`,
    {
      cache: 'no-store',
      signal,
    },
  );
}

export function markConversationReadApi(
  conversationId: string,
  readUntil?: string,
) {
  return requestApi<{ conversationId: string; lastReadAt: string }>(
    `/api/v1/conversations/${conversationId}/read`,
    {
      method: 'POST',
      body: JSON.stringify(readUntil ? { readUntil } : {}),
    },
  );
}

export function fetchMessageByIdApi(
  conversationId: string,
  messageId: string,
  signal?: AbortSignal,
) {
  return requestApi<MessageItem>(
    `/api/v1/conversations/${conversationId}/messages/${messageId}`,
    {
      cache: 'no-store',
      signal,
    },
  );
}

export function createAttachmentUploadSessionApi(
  conversationId: string,
  payload: {
    kind: AttachmentKind;
    fileName: string;
    mimeType: string;
    byteSize: number;
    width?: number | null;
    height?: number | null;
    durationMs?: number | null;
    waveform?: number[] | null;
  },
  signal?: AbortSignal,
) {
  return requestApi<AttachmentUploadSessionDto>(
    `/api/v1/conversations/${conversationId}/attachments/upload-session`,
    {
      method: 'POST',
      body: JSON.stringify(payload),
      signal,
    },
  );
}

export function uploadFileToSignedUrlApi(
  uploadUrl: string,
  file: Blob,
  onProgress: (percent: number) => void,
  signal?: AbortSignal,
): Promise<{ ok: true } | { ok: false; canceled?: boolean; error: string }> {
  return new Promise((resolve) => {
    const xhr = new XMLHttpRequest();
    let settled = false;

    const finish = (
      result: { ok: true } | { ok: false; canceled?: boolean; error: string },
    ) => {
      if (settled) return;
      settled = true;
      signal?.removeEventListener('abort', handleAbort);
      resolve(result);
    };

    const handleAbort = () => {
      xhr.abort();
      finish({ ok: false, canceled: true, error: 'Upload canceled.' });
    };

    if (signal?.aborted) {
      finish({ ok: false, canceled: true, error: 'Upload canceled.' });
      return;
    }

    signal?.addEventListener('abort', handleAbort, { once: true });

    xhr.upload.onprogress = (event) => {
      if (event.lengthComputable && event.total > 0) {
        const pct = Math.min(99, Math.round((event.loaded / event.total) * 100));
        onProgress(pct);
      }
    };

    xhr.onload = () => {
      if (xhr.status >= 200 && xhr.status < 300) {
        onProgress(100);
        finish({ ok: true });
      } else {
        finish({
          ok: false,
          error: `Storage upload failed (${xhr.status}).`,
        });
      }
    };

    xhr.onerror = () => {
      finish({ ok: false, error: 'Network error during file upload.' });
    };

    xhr.onabort = () => {
      finish({ ok: false, canceled: true, error: 'Upload canceled.' });
    };

    const formData = new FormData();
    formData.append('cacheControl', '3600');
    formData.append('', file);

    xhr.open('PUT', uploadUrl);
    xhr.setRequestHeader('x-upsert', 'false');
    xhr.send(formData);
  });
}

export function cancelPendingAttachmentApi(attachmentId: string) {
  return requestApi<{ removed: true; attachmentId: string }>(
    `/api/v1/attachments/${attachmentId}`,
    {
      method: 'DELETE',
    },
  );
}

export function fetchAttachmentAccessUrlApi(
  attachmentId: string,
  download = false,
) {
  const query = download ? '?download=1' : '';
  return requestApi<AttachmentAccessDto>(
    `/api/v1/attachments/${attachmentId}${query}`,
    {
      cache: 'no-store',
    },
  );
}

export function sendMessageApi(
  conversationId: string,
  payload: SendMessageRequestDto,
) {
  return requestApi<MessageItem>(
    `/api/v1/conversations/${conversationId}/messages`,
    {
      method: 'POST',
      body: JSON.stringify(payload),
    },
  );
}

export function editMessageApi(
  conversationId: string,
  messageId: string,
  body: string,
) {
  return requestApi<MessageItem>(
    `/api/v1/conversations/${conversationId}/messages/${messageId}`,
    {
      method: 'PATCH',
      body: JSON.stringify({ body }),
    },
  );
}

export function deleteMessageApi(conversationId: string, messageId: string) {
  return requestApi<{ deleted: true; messageId: string; conversationId: string }>(
    `/api/v1/conversations/${conversationId}/messages/${messageId}`,
    {
      method: 'DELETE',
    },
  );
}

export function pinConversationMessageApi(
  conversationId: string,
  messageId: string | null,
) {
  return requestApi<{ conversationId: string; pinnedMessageId: string | null }>(
    `/api/v1/conversations/${conversationId}/pin`,
    {
      method: 'POST',
      body: JSON.stringify({ messageId }),
    },
  );
}

export function updateConversationPreferencesApi(
  conversationId: string,
  patch: {
    isMuted?: boolean;
    isPinned?: boolean;
    isArchived?: boolean;
    pinnedOrder?: number;
  },
) {
  return requestApi<{
    conversationId: string;
    isMuted?: boolean;
    isPinned?: boolean;
    isArchived?: boolean;
    pinnedOrder?: number;
  }>(`/api/v1/conversations/${conversationId}/preferences`, {
    method: 'PATCH',
    body: JSON.stringify(patch),
  });
}

export function markConversationDeliveredApi(
  conversationId: string,
  readUntil?: string,
) {
  return requestApi<{ conversationId: string; lastDeliveredAt: string }>(
    `/api/v1/conversations/${conversationId}/delivered`,
    {
      method: 'POST',
      body: JSON.stringify(readUntil ? { readUntil } : {}),
    },
  );
}

export function confirmAttachmentReceiptApi(attachmentId: string) {
  return requestApi<{ attachmentId: string; allReceived: boolean }>(
    `/api/v1/attachments/${attachmentId}/receipt`,
    {
      method: 'POST',
    },
  );
}

export function fetchStorageQuotaApi() {
  return requestApi<StorageQuotaStatsDto>('/api/v1/storage/quota', {
    cache: 'no-store',
  });
}

export function listNotificationsApi() {
  return requestApi<NotificationItem[]>('/api/v1/notifications', {
    cache: 'no-store',
  });
}

export function markNotificationsReadApi(notificationIds?: string[]) {
  return requestApi<{ updated: true }>('/api/v1/notifications', {
    method: 'PATCH',
    body: JSON.stringify(
      notificationIds?.length ? { notificationIds } : {},
    ),
  });
}

export function fetchNotificationPreferencesApi() {
  return requestApi<NotificationPreferencesDto>(
    '/api/v1/notifications/preferences',
    {
      cache: 'no-store',
    },
  );
}

export function updateNotificationPreferencesApi(
  patch: Partial<NotificationPreferencesDto>,
) {
  return requestApi<NotificationPreferencesDto>(
    '/api/v1/notifications/preferences',
    {
      method: 'PATCH',
      body: JSON.stringify(patch),
    },
  );
}

export function savePushSubscriptionApi(sub: {
  endpoint: string;
  p256dh: string;
  auth: string;
}) {
  return requestApi<{ subscribed: true }>('/api/v1/notifications/push', {
    method: 'POST',
    body: JSON.stringify(sub),
  });
}

export function removePushSubscriptionApi(endpoint?: string) {
  return requestApi<{ removed: true }>('/api/v1/notifications/push', {
    method: 'DELETE',
    body: JSON.stringify(endpoint ? { endpoint } : {}),
  });
}

export function listBlockedUsersApi() {
  return requestApi<UserBlockItem[]>('/api/v1/blocks', {
    cache: 'no-store',
  });
}

export function blockUserApi(targetUserId: string) {
  return requestApi<{ blockedUserId: string }>('/api/v1/blocks', {
    method: 'POST',
    body: JSON.stringify({ targetUserId }),
  });
}

export function unblockUserApi(userId: string) {
  return requestApi<{ unblockedUserId: string }>(`/api/v1/blocks/${userId}`, {
    method: 'DELETE',
  });
}

export function deleteOwnAccountApi() {
  return requestApi<{ accountCleared: true; hardDeletedAuth: boolean }>(
    '/api/v1/account',
    {
      method: 'DELETE',
    },
  );
}

export function listProfilePhotosApi() {
  return requestApi<ProfilePhotoItem[]>('/api/v1/profiles/photos', {
    cache: 'no-store',
  });
}

export function uploadProfileGalleryPhotoApi(
  file: File,
  mode: 'primary' | 'gallery' | 'public_fallback' = 'gallery',
) {
  const form = new FormData();
  form.append('file', file);
  form.append('mode', mode);
  return requestApi<UserProfile>('/api/v1/profiles/photos', {
    method: 'POST',
    body: form,
  });
}

export function setProfilePhotoRoleApi(
  photoId: string,
  mode: 'primary' | 'public_fallback',
) {
  return requestApi<UserProfile>(`/api/v1/profiles/photos/${photoId}`, {
    method: 'PATCH',
    body: JSON.stringify({ mode }),
  });
}

export function deleteProfilePhotoApi(photoId: string) {
  return requestApi<UserProfile>(`/api/v1/profiles/photos/${photoId}`, {
    method: 'DELETE',
  });
}

export function reorderProfilePhotosApi(photoIds: string[]) {
  return requestApi<UserProfile>('/api/v1/profiles/photos', {
    method: 'PATCH',
    body: JSON.stringify({ photoIds }),
  });
}

export function uploadProfileCoverApi(file: File) {
  const form = new FormData();
  form.append('file', file);
  return requestApi<UserProfile>('/api/v1/profiles/cover', {
    method: 'POST',
    body: form,
  });
}

export function deleteProfileCoverApi() {
  return requestApi<UserProfile>('/api/v1/profiles/cover', {
    method: 'DELETE',
  });
}

export function touchLastSeenApi() {
  return requestApi<{ updated: true }>('/api/v1/profiles/presence', {
    method: 'POST',
  });
}

export function listPrivacyExceptionsApi() {
  return requestApi<PrivacyExceptionItem[]>('/api/v1/privacy/exceptions', {
    cache: 'no-store',
  });
}

export function upsertPrivacyExceptionApi(
  settingKey: PrivacySettingKey,
  targetUserId: string,
  rule: PrivacyExceptionRule,
) {
  return requestApi<PrivacyExceptionItem>('/api/v1/privacy/exceptions', {
    method: 'POST',
    body: JSON.stringify({ settingKey, targetUserId, rule }),
  });
}

export function deletePrivacyExceptionApi(
  settingKey: PrivacySettingKey,
  targetUserId: string,
) {
  return requestApi<{ removed: true }>('/api/v1/privacy/exceptions', {
    method: 'DELETE',
    body: JSON.stringify({ settingKey, targetUserId }),
  });
}

export function fetchPrivacyPreviewApi(viewerUserId: string) {
  return requestApi<PublicUserSummary>(
    `/api/v1/privacy/preview?viewerUserId=${encodeURIComponent(viewerUserId)}`,
    { cache: 'no-store' },
  );
}

export function createGroupOrChannelApi(payload: {
  type: 'group' | 'channel';
  title: string;
  description?: string;
  isPublic?: boolean;
  username?: string | null;
  topicsEnabled?: boolean;
  hideMembers?: boolean;
  memberIds?: string[];
}) {
  return requestApi<ConversationSummary>('/api/v1/conversations/community', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}

export function searchPublicCommunitiesApi(
  query: string,
  signal?: AbortSignal,
) {
  return requestApi<PublicConversationSearchResult[]>(
    `/api/v1/conversations/community?q=${encodeURIComponent(query)}`,
    { cache: 'no-store', signal },
  );
}

export function joinCommunityApi(payload: {
  conversationId?: string;
  code?: string;
}) {
  return requestApi<ConversationSummary>('/api/v1/conversations/join', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}

export function updateConversationDetailsApi(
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
) {
  return requestApi<{ updated: true }>(
    `/api/v1/conversations/${conversationId}/details`,
    {
      method: 'PATCH',
      body: JSON.stringify(patch),
    },
  );
}

export function uploadConversationAvatarApi(conversationId: string, file: File) {
  const form = new FormData();
  form.append('file', file);
  return requestApi<{ avatarUrl: string }>(
    `/api/v1/conversations/${conversationId}/avatar`,
    {
      method: 'POST',
      body: form,
    },
  );
}

export function leaveCommunityApi(conversationId: string) {
  return requestApi<{ left: true }>(
    `/api/v1/conversations/${conversationId}/leave`,
    { method: 'POST' },
  );
}

export function transferOwnershipApi(
  conversationId: string,
  newOwnerId: string,
) {
  return requestApi<{ transferred: true }>(
    `/api/v1/conversations/${conversationId}/transfer-ownership`,
    {
      method: 'POST',
      body: JSON.stringify({ newOwnerId }),
    },
  );
}

export function listCommunityMembersApi(
  conversationId: string,
  options?: { q?: string; offset?: number; limit?: number },
) {
  const params = new URLSearchParams();
  if (options?.q) params.set('q', options.q);
  if (options?.offset !== undefined) params.set('offset', String(options.offset));
  if (options?.limit !== undefined) params.set('limit', String(options.limit));
  return requestApi<ConversationMemberItem[]>(
    `/api/v1/conversations/${conversationId}/members?${params.toString()}`,
    { cache: 'no-store' },
  );
}

export function inviteCommunityMembersApi(
  conversationId: string,
  userIds: string[],
) {
  return requestApi<{ addedCount: number }>(
    `/api/v1/conversations/${conversationId}/members`,
    {
      method: 'POST',
      body: JSON.stringify({ userIds }),
    },
  );
}

export function manageCommunityMemberApi(
  conversationId: string,
  userId: string,
  patch: {
    role?: 'admin' | 'member' | 'subscriber';
    adminTitle?: string | null;
    adminPermissions?: Partial<GroupAdminPermissions>;
    memberPermissions?: Partial<GroupMemberPermissions>;
    restrictionMinutes?: number | null;
    clearRestriction?: boolean;
  },
) {
  return requestApi<{ updated: true }>(
    `/api/v1/conversations/${conversationId}/members/${userId}`,
    {
      method: 'PATCH',
      body: JSON.stringify(patch),
    },
  );
}

export function removeOrBanMemberApi(
  conversationId: string,
  userId: string,
  ban = false,
  reason?: string,
) {
  return requestApi<{ removed: true; banned: boolean }>(
    `/api/v1/conversations/${conversationId}/members/${userId}`,
    {
      method: 'DELETE',
      body: JSON.stringify({ ban, reason }),
    },
  );
}

export function listCommunityBansApi(conversationId: string) {
  return requestApi<ConversationBanItem[]>(
    `/api/v1/conversations/${conversationId}/bans`,
    { cache: 'no-store' },
  );
}

export function unbanMemberApi(conversationId: string, userId: string) {
  return requestApi<{ unbanned: true }>(
    `/api/v1/conversations/${conversationId}/bans?userId=${encodeURIComponent(userId)}`,
    { method: 'DELETE' },
  );
}

export function listCommunityInvitesApi(conversationId: string) {
  return requestApi<ConversationInviteItem[]>(
    `/api/v1/conversations/${conversationId}/invites`,
    { cache: 'no-store' },
  );
}

export function createCommunityInviteApi(
  conversationId: string,
  payload?: { label?: string; expiresInHours?: number | null; maxUses?: number | null },
) {
  return requestApi<ConversationInviteItem>(
    `/api/v1/conversations/${conversationId}/invites`,
    {
      method: 'POST',
      body: JSON.stringify(payload ?? {}),
    },
  );
}

export function revokeCommunityInviteApi(
  conversationId: string,
  inviteId: string,
) {
  return requestApi<{ revoked: true }>(
    `/api/v1/conversations/${conversationId}/invites?inviteId=${encodeURIComponent(inviteId)}`,
    { method: 'DELETE' },
  );
}

export function listTopicsApi(conversationId: string) {
  return requestApi<ConversationTopicItem[]>(
    `/api/v1/conversations/${conversationId}/topics`,
    { cache: 'no-store' },
  );
}

export function createTopicApi(
  conversationId: string,
  payload: { title: string; iconEmoji?: string; iconColor?: string },
) {
  return requestApi<ConversationTopicItem>(
    `/api/v1/conversations/${conversationId}/topics`,
    {
      method: 'POST',
      body: JSON.stringify(payload),
    },
  );
}

export function updateTopicApi(
  conversationId: string,
  topicId: string,
  patch: {
    title?: string;
    iconEmoji?: string;
    iconColor?: string;
    isClosed?: boolean;
    isPinned?: boolean;
    pinnedMessageId?: string | null;
    isMuted?: boolean;
  },
) {
  return requestApi<{ updated: true }>(
    `/api/v1/conversations/${conversationId}/topics/${topicId}`,
    {
      method: 'PATCH',
      body: JSON.stringify(patch),
    },
  );
}

export function deleteTopicApi(conversationId: string, topicId: string) {
  return requestApi<{ deleted: true }>(
    `/api/v1/conversations/${conversationId}/topics/${topicId}`,
    { method: 'DELETE' },
  );
}

export function toggleReactionApi(
  conversationId: string,
  messageId: string,
  emoji: string,
) {
  return requestApi<ReactionSummary[]>(
    `/api/v1/conversations/${conversationId}/messages/${messageId}/reactions`,
    {
      method: 'POST',
      body: JSON.stringify({ emoji }),
    },
  );
}

export function recordChannelViewsApi(
  conversationId: string,
  messageIds: string[],
) {
  return requestApi<Record<string, number>>(
    `/api/v1/conversations/${conversationId}/views`,
    {
      method: 'POST',
      body: JSON.stringify({ messageIds }),
    },
  );
}

export function listCallsApi() {
  return requestApi<CallSessionDto[]>('/api/v1/calls', {
    cache: 'no-store',
  });
}

export function createCallApi(
  payload: {
    targetUserId: string;
    conversationId?: string | null;
    hasVideo?: boolean;
  },
  signal?: AbortSignal,
) {
  return requestApi<CallSessionDto>('/api/v1/calls', {
    method: 'POST',
    body: JSON.stringify(payload),
    signal,
  });
}

export function fetchCallIceServersApi(signal?: AbortSignal) {
  return requestApi<{ iceServers: RTCIceServer[] }>('/api/v1/calls/ice', {
    cache: 'no-store',
    signal,
  });
}

export function updateCallActionApi(
  callId: string,
  action: 'accept' | 'decline' | 'end' | 'missed' | 'busy',
  endReason?: string,
  signal?: AbortSignal,
) {
  return requestApi<CallSessionDto>(`/api/v1/calls/${callId}`, {
    method: 'PATCH',
    body: JSON.stringify({ action, endReason }),
    signal,
  });
}

export function fetchAppearanceSettingsApi() {
  return requestApi<AppearanceSettingsDto>('/api/v1/appearance', {
    cache: 'no-store',
  });
}

export function updateAppearanceSettingsApi(
  patch: Partial<AppearanceSettingsDto>,
) {
  return requestApi<AppearanceSettingsDto>('/api/v1/appearance', {
    method: 'PATCH',
    body: JSON.stringify(patch),
  });
}

export function uploadChatWallpaperApi(file: File) {
  const body = new FormData();
  body.append('file', file);
  return requestApi<AppearanceSettingsDto>('/api/v1/appearance/wallpaper', {
    method: 'POST',
    body,
  });
}

export function listChatFoldersApi() {
  return requestApi<ChatFolderDto[]>('/api/v1/folders', {
    cache: 'no-store',
  });
}

export function createChatFolderApi(payload: {
  title: string;
  icon?: string;
  includeTypes?: Array<'direct' | 'group' | 'channel' | 'saved'>;
  conversationIds?: string[];
}) {
  return requestApi<ChatFolderDto>('/api/v1/folders', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}

export function updateChatFolderApi(
  folderId: string,
  patch: {
    title?: string;
    icon?: string;
    sortOrder?: number;
    includeTypes?: Array<'direct' | 'group' | 'channel' | 'saved'>;
    conversationIds?: string[];
  },
) {
  return requestApi<ChatFolderDto>(`/api/v1/folders/${folderId}`, {
    method: 'PATCH',
    body: JSON.stringify(patch),
  });
}

export function deleteChatFolderApi(folderId: string) {
  return requestApi<{ deleted: true }>(`/api/v1/folders/${folderId}`, {
    method: 'DELETE',
  });
}

export function reorderChatFoldersApi(folderIds: string[]) {
  return requestApi<ChatFolderDto[]>('/api/v1/folders/reorder', {
    method: 'POST',
    body: JSON.stringify({ folderIds }),
  });
}

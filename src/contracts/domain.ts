export type ThemePreference = 'dark' | 'light' | 'system';

export type ThemePreset =
  | 'liquid-dark'
  | 'crystal-light'
  | 'midnight-telegram'
  | 'emerald-glass'
  | 'sunset-accent';

export type BubbleStyle = 'glass' | 'classic' | 'minimal';

export type ChatWallpaperType = 'default' | 'gradient' | 'solid' | 'image';

export type ChatWallpaperPattern =
  | 'none'
  | 'doodles'
  | 'geometric'
  | 'waves'
  | 'stars';

export interface ChatWallpaperSettings {
  type: ChatWallpaperType;
  gradientId: string;
  patternId: ChatWallpaperPattern;
  patternOpacity: number;
  blurPx: number;
  solidColor: string;
  customImageUrl: string | null;
}

export interface AppearanceSettingsDto {
  themePreset: ThemePreset;
  accentColor: string;
  bubbleStyle: BubbleStyle;
  chatWallpaper: ChatWallpaperSettings;
}

export type ProfileBannerPattern =
  | 'none'
  | 'sparkles'
  | 'waves'
  | 'stars'
  | 'hearts'
  | 'geometry'
  | 'music';

export type ProfileCardStyle = 'glass' | 'solid' | 'gradient';

export interface ProfileThemeSettings {
  bannerColor: string;
  pattern: ProfileBannerPattern;
  patternEmoji: string;
  patternOpacity?: number;
  nameColor?: string | null;
  statusEmoji?: string | null;
  coverUrl?: string | null;
  firstName?: string | null;
  lastName?: string | null;
  cardStyle: ProfileCardStyle;
}

export type Locale = 'en' | 'ru';

export type PrivacyVisibility = 'everyone' | 'contacts' | 'nobody';

export type PrivacySettingKey =
  | 'avatar'
  | 'bio'
  | 'birth_date'
  | 'last_seen'
  | 'online'
  | 'search'
  | 'first_message'
  | 'group_invite'
  | 'shared_groups'
  | 'profile_posts'
  | 'calls';

export type PrivacyExceptionRule = 'always_allow' | 'never_allow';

export type ConversationType = 'direct' | 'group' | 'channel' | 'saved';

export type MemberRole = 'owner' | 'admin' | 'member' | 'subscriber';

export type MessageKind =
  | 'text'
  | 'media'
  | 'voice'
  | 'video_note'
  | 'poll'
  | 'system';

export type AttachmentKind =
  | 'image'
  | 'video'
  | 'document'
  | 'voice'
  | 'video_note';

export interface ProfilePhotoItem {
  id: string;
  url: string;
  isPrimary: boolean;
  isPublicFallback: boolean;
  sortOrder: number;
  createdAt: string;
}

export interface PrivacyExceptionItem {
  settingKey: PrivacySettingKey;
  targetUserId: string;
  rule: PrivacyExceptionRule;
  createdAt: string;
  user?: PublicUserSummary;
}

export interface SharedGroupSummary {
  id: string;
  title: string;
  username: string | null;
  avatarUrl: string | null;
  memberCount: number;
}

export interface PublicUserSummary {
  id: string;
  username: string;
  displayName: string;
  avatarUrl: string | null;
  bio: string;
  isOnline: boolean;
  lastSeenAt: string | null;
  birthDate?: string | null;
  onlineAllowed?: boolean;
  canWriteFirst?: boolean;
  canInviteToGroup?: boolean;
  canViewSharedGroups?: boolean;
  profilePostsVisible?: boolean;
  canCall?: boolean;
  profileTheme?: ProfileThemeSettings | null;
  photos?: ProfilePhotoItem[];
}

export interface UserProfile extends PublicUserSummary {
  preferredLocale: Locale;
  discoverableByUsername: boolean;
  avatarVisibility: PrivacyVisibility;
  bioVisibility: PrivacyVisibility;
  birthDate?: string | null;
  birthDateShowYear?: boolean;
  showBioInProfile?: boolean;
  publicFallbackAvatarUrl?: string | null;
  birthDateVisibility?: PrivacyVisibility;
  lastSeenVisibility?: PrivacyVisibility;
  onlineVisibility?: PrivacyVisibility;
  searchVisibility?: PrivacyVisibility;
  firstMessageVisibility?: PrivacyVisibility;
  groupInviteVisibility?: PrivacyVisibility;
  sharedGroupsVisibility?: PrivacyVisibility;
  profilePostsVisibility?: PrivacyVisibility;
  callVisibility?: PrivacyVisibility;
  profileTheme?: ProfileThemeSettings | null;
  createdAt: string;
  updatedAt: string;
}

export interface ContactItem {
  contactUserId: string;
  createdAt: string;
  user: PublicUserSummary;
}

export interface PublicProfileDetails {
  user: PublicUserSummary;
  isContact: boolean;
  sharedGroups?: SharedGroupSummary[];
}

export type AttachmentStatus = 'uploading' | 'ready' | 'expired' | 'failed';

export interface AttachmentMeta {
  id: string;
  kind: AttachmentKind;
  fileName: string;
  mimeType: string;
  byteSize: number;
  width: number | null;
  height: number | null;
  durationMs: number | null;
  waveform: number[] | null;
  status: AttachmentStatus;
  expiresAt: string;
  deletedFromStorageAt: string | null;
  signedUrl: string | null;
}

export interface AttachmentUploadSessionDto {
  attachmentId: string;
  uploadUrl: string;
  token: string;
  expiresAt: string;
  attachment: AttachmentMeta;
}

export interface AttachmentAccessDto {
  attachmentId: string;
  signedUrl: string;
  expiresInSeconds: number;
  fileName: string;
  mimeType: string;
  expiresAt: string;
}

export interface MentionMeta {
  userId: string;
  username: string;
}

export interface GroupMemberPermissions {
  canSendMessages: boolean;
  canSendMedia: boolean;
  canSendDocuments: boolean;
  canSendVoice: boolean;
  canAddMembers: boolean;
  canCreateTopics: boolean;
  canPinMessages: boolean;
}

export interface GroupAdminPermissions {
  canDeleteMessages: boolean;
  canBanUsers: boolean;
  canRestrictMembers: boolean;
  canInviteUsers: boolean;
  canChangeInfo: boolean;
  canManageAvatar: boolean;
  canPinMessages: boolean;
  canManageTopics: boolean;
  canPromoteAdmins: boolean;
  canManageInvites: boolean;
  canPostMessages: boolean;
  canEditMessages: boolean;
}

export interface ConversationMemberItem {
  conversationId: string;
  userId: string;
  role: MemberRole;
  adminTitle: string | null;
  adminPermissions: Partial<GroupAdminPermissions>;
  memberPermissions: Partial<GroupMemberPermissions> | null;
  restrictedUntil: string | null;
  joinedAt: string;
  user: PublicUserSummary;
}

export interface ConversationBanItem {
  conversationId: string;
  userId: string;
  bannedBy: string | null;
  reason: string | null;
  createdAt: string;
  user: PublicUserSummary;
}

export interface ConversationInviteItem {
  id: string;
  conversationId: string;
  code: string;
  label: string | null;
  expiresAt: string | null;
  maxUses: number | null;
  useCount: number;
  revokedAt: string | null;
  createdAt: string;
}

export interface ConversationTopicItem {
  id: string;
  conversationId: string;
  title: string;
  iconEmoji: string;
  iconColor: string;
  isClosed: boolean;
  isPinned: boolean;
  pinnedMessageId: string | null;
  createdBy: string | null;
  lastMessageAt: string | null;
  lastMessagePreview: string | null;
  isMuted: boolean;
  createdAt: string;
}

export interface PublicConversationSearchResult {
  id: string;
  type: 'group' | 'channel';
  title: string;
  description: string;
  username: string | null;
  avatarUrl: string | null;
  memberCount: number;
  isMember: boolean;
  inviteCode?: string;
}

export interface SendMessageRequestDto {
  body?: string | null;
  kind?: MessageKind;
  attachmentIds?: string[];
  replyToId?: string | null;
  forwardedFromMessageId?: string | null;
  forwardedFromUserId?: string | null;
  topicId?: string | null;
  mentions?: MentionMeta[];
  linkedChannelMessageId?: string | null;
  threadRootMessageId?: string | null;
  clientNonce?: string;
}

export interface ReplyPreviewMeta {
  id: string;
  senderId: string;
  senderName: string;
  kind: MessageKind;
  body: string | null;
}

export interface StorageQuotaStatsDto {
  usedBytes: number;
  attachmentsBytes: number;
  avatarsBytes: number;
  quotaBytes: number;
  usagePercent: number;
  thresholdStatus: 'ok' | 'warning' | 'critical' | 'blocked';
  activeAttachmentCount: number;
  expiredAttachmentCount: number;
  staleUploadCount: number;
}

export interface NotificationPreferencesDto {
  soundEnabled: boolean;
  browserNotificationsEnabled: boolean;
  pushEnabled: boolean;
  previewEnabled?: boolean;
  callsEnabled?: boolean;
}

export interface UserBlockItem {
  blockedUserId: string;
  createdAt: string;
  user: PublicUserSummary;
}

export interface ReactionSummary {
  emoji: string;
  count: number;
  reactedByMe: boolean;
}

export interface ForwardedSourceConversation {
  id: string;
  type: ConversationType;
  title: string;
  username: string | null;
  avatarUrl: string | null;
}

export interface MessageItem {
  id: string;
  conversationId: string;
  senderId: string;
  replyToId: string | null;
  replyPreview?: ReplyPreviewMeta | null;
  forwardedFromMessageId: string | null;
  forwardedFromUserId: string | null;
  forwardedFromName?: string | null;
  forwardedFromProfile?: PublicUserSummary | null;
  forwardedFromConversationId?: string | null;
  forwardedFromConversation?: ForwardedSourceConversation | null;
  topicId?: string | null;
  mentions?: MentionMeta[];
  viewsCount?: number;
  authorDisplayMode?: 'user' | 'channel';
  authorProfile?: PublicUserSummary | null;
  linkedChannelMessageId?: string | null;
  threadRootMessageId?: string | null;
  commentsCount?: number;
  kind: MessageKind;
  body: string | null;
  attachments: AttachmentMeta[];
  reactions: ReactionSummary[];
  clientNonce: string | null;
  isEdited: boolean;
  editedAt: string | null;
  deletedAt: string | null;
  createdAt: string;
}

export type CallStatus =
  | 'ringing'
  | 'active'
  | 'ended'
  | 'declined'
  | 'missed'
  | 'busy';

export interface CallSessionDto {
  id: string;
  conversationId: string | null;
  callerId: string;
  calleeId: string;
  hasVideo: boolean;
  status: CallStatus;
  startedAt: string;
  answeredAt: string | null;
  endedAt: string | null;
  endedBy: string | null;
  endReason: string | null;
  callerProfile?: PublicUserSummary | null;
  calleeProfile?: PublicUserSummary | null;
}

export interface ConversationSummary {
  id: string;
  type: ConversationType;
  title: string;
  description?: string;
  handle: string | null;
  avatarUrl: string | null;
  isPublic?: boolean;
  hideMembers?: boolean;
  topicsEnabled?: boolean;
  linkedDiscussionGroupId?: string | null;
  linkedChannelId?: string | null;
  memberCount?: number;
  myRole?: MemberRole | null;
  myAdminPermissions?: Partial<GroupAdminPermissions> | null;
  myMemberPermissions?: Partial<GroupMemberPermissions> | null;
  myRestrictedUntil?: string | null;
  defaultMemberPermissions?: Partial<GroupMemberPermissions> | null;
  unreadCount: number;
  isPinned: boolean;
  pinnedOrder?: number;
  isMuted: boolean;
  isArchived: boolean;
  pinnedMessageId?: string | null;
  pinnedAt?: string | null;
  lastMessagePreview: string | null;
  lastMessageSenderId: string | null;
  lastMessageAt: string | null;
  peerLastDeliveredAt?: string | null;
  peerLastReadAt: string | null;
  peer: PublicUserSummary | null;
}

export interface ChatFolderDto {
  id: string;
  title: string;
  icon: string;
  sortOrder: number;
  includeTypes: ConversationType[];
  conversationIds: string[];
}

export interface NotificationItem {
  id: string;
  type: 'message' | 'contact' | 'mention' | 'reaction' | 'group_invite' | 'system';
  title: string;
  body: string;
  conversationId: string | null;
  messageId: string | null;
  actorId?: string | null;
  isRead: boolean;
  createdAt: string;
}

export interface StageProgressItem {
  stage: number;
  title: string;
  status: 'completed' | 'in_progress' | 'planned';
  summary: string;
}

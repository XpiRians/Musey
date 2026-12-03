import { z } from 'zod';
import {
  ATTACHMENT_SIZE_LIMITS,
  MAX_ATTACHMENTS_PER_MESSAGE,
  MAX_VOICE_WAVEFORM_BARS,
  PASSWORD_MAX_LENGTH,
  PASSWORD_MIN_LENGTH,
  validatePasswordPolicy,
} from '@/contracts';

export const USERNAME_REGEX = /^[A-Za-z0-9_]{3,32}$/;

export const RESERVED_USERNAMES = new Set([
  'admin',
  'administrator',
  'root',
  'system',
  'support',
  'musey',
  'api',
  'auth',
  'login',
  'register',
  'settings',
  'null',
  'undefined',
]);

export function normalizeUsername(value: string): string {
  return value.trim();
}

export function isReservedUsername(username: string): boolean {
  return RESERVED_USERNAMES.has(username.trim().toLowerCase());
}

export const usernameSchema = z
  .string()
  .trim()
  .min(3, 'Username must be at least 3 characters.')
  .max(32, 'Username must be at most 32 characters.')
  .regex(
    USERNAME_REGEX,
    'Username may only contain letters, numbers, and underscores.',
  )
  .refine(
    (value) => !isReservedUsername(value),
    'This username is reserved.',
  );

export const emailSchema = z
  .string()
  .trim()
  .toLowerCase()
  .email('Enter a valid email address.')
  .max(254, 'Email address is too long.');

export const passwordSchema = z
  .string()
  .min(
    PASSWORD_MIN_LENGTH,
    `Password must be at least ${PASSWORD_MIN_LENGTH} characters.`,
  )
  .max(
    PASSWORD_MAX_LENGTH,
    `Password must be at most ${PASSWORD_MAX_LENGTH} characters.`,
  )
  .superRefine((value, ctx) => {
    const check = validatePasswordPolicy(value);
    if (!check.valid) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: check.error,
      });
    }
  });

export const displayNameSchema = z
  .string()
  .trim()
  .min(1, 'Display name is required.')
  .max(64, 'Display name must be at most 64 characters.');

export const bioSchema = z
  .string()
  .trim()
  .max(280, 'Biography must be at most 280 characters.');

export const localeSchema = z.enum(['en', 'ru']);

export const privacyVisibilitySchema = z.enum([
  'everyone',
  'contacts',
  'nobody',
]);

export const privacySettingKeySchema = z.enum([
  'avatar',
  'bio',
  'birth_date',
  'last_seen',
  'online',
  'search',
  'first_message',
  'group_invite',
  'shared_groups',
  'profile_posts',
  'calls',
]);

export const privacyExceptionRuleSchema = z.enum([
  'always_allow',
  'never_allow',
]);

export const upsertPrivacyExceptionSchema = z.object({
  settingKey: privacySettingKeySchema,
  targetUserId: z.string().uuid('Invalid target user ID.'),
  rule: privacyExceptionRuleSchema,
});

export const registerSchema = z
  .object({
    email: emailSchema,
    password: passwordSchema,
    confirmPassword: z.string().min(1, 'Please confirm your password.'),
    username: usernameSchema,
    displayName: displayNameSchema,
    preferredLocale: localeSchema.optional(),
  })
  .superRefine((data, ctx) => {
    const policy = validatePasswordPolicy(data.password, {
      email: data.email,
      username: data.username,
    });
    if (!policy.valid) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['password'],
        message: policy.error,
      });
    }
    if (data.password !== data.confirmPassword) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['confirmPassword'],
        message: 'Passwords do not match.',
      });
    }
  });

export const loginSchema = z.object({
  email: emailSchema,
  password: z.string().min(1, 'Password is required.').max(PASSWORD_MAX_LENGTH),
});

export const forgotPasswordSchema = z.object({
  email: emailSchema,
});

export const resendVerificationSchema = z.object({
  email: emailSchema,
});

export const resetPasswordSchema = z
  .object({
    password: passwordSchema,
    confirmPassword: z.string().min(1, 'Please confirm your new password.'),
  })
  .refine((data) => data.password === data.confirmPassword, {
    path: ['confirmPassword'],
    message: 'Passwords do not match.',
  });

export const profileThemeSchema = z.object({
  bannerColor: z.string().trim().min(1).max(64),
  pattern: z.enum([
    'none',
    'sparkles',
    'waves',
    'stars',
    'hearts',
    'geometry',
    'music',
  ]),
  patternEmoji: z.string().trim().max(16).default('✨'),
  patternOpacity: z.number().min(0).max(0.85).optional(),
  nameColor: z.string().trim().max(32).nullable().optional(),
  statusEmoji: z.string().trim().max(16).nullable().optional(),
  coverUrl: z.string().trim().max(512).nullable().optional(),
  firstName: z.string().trim().max(32).nullable().optional(),
  lastName: z.string().trim().max(32).nullable().optional(),
  cardStyle: z.enum(['glass', 'solid', 'gradient']).default('glass'),
});

export const reorderProfilePhotosSchema = z.object({
  photoIds: z.array(z.string().uuid()).min(1).max(30),
});

export const updateProfileSchema = z
  .object({
    username: usernameSchema.optional(),
    displayName: displayNameSchema.optional(),
    bio: bioSchema.optional(),
    preferredLocale: localeSchema.optional(),
    discoverableByUsername: z.boolean().optional(),
    avatarVisibility: privacyVisibilitySchema.optional(),
    bioVisibility: privacyVisibilitySchema.optional(),
    birthDate: z
      .string()
      .regex(/^\d{4}-\d{2}-\d{2}$/, 'Use YYYY-MM-DD format.')
      .nullable()
      .optional(),
    birthDateShowYear: z.boolean().optional(),
    showBioInProfile: z.boolean().optional(),
    birthDateVisibility: privacyVisibilitySchema.optional(),
    lastSeenVisibility: privacyVisibilitySchema.optional(),
    onlineVisibility: privacyVisibilitySchema.optional(),
    searchVisibility: privacyVisibilitySchema.optional(),
    firstMessageVisibility: privacyVisibilitySchema.optional(),
    groupInviteVisibility: privacyVisibilitySchema.optional(),
    sharedGroupsVisibility: privacyVisibilitySchema.optional(),
    profilePostsVisibility: privacyVisibilitySchema.optional(),
    callVisibility: privacyVisibilitySchema.optional(),
    profileTheme: profileThemeSchema.optional(),
  })
  .refine(
    (data) => Object.values(data).some((val) => val !== undefined),
    {
      message: 'Provide at least one profile field to update.',
    },
  );

export const addContactSchema = z.object({
  contactUserId: z.string().uuid('Invalid user ID.'),
});

export const createDirectConversationSchema = z.object({
  targetUserId: z.string().uuid('Invalid target user ID.'),
});

export const attachmentKindSchema = z.enum([
  'image',
  'video',
  'document',
  'voice',
  'video_note',
]);

export const createAttachmentUploadSessionSchema = z
  .object({
    kind: attachmentKindSchema,
    fileName: z
      .string()
      .trim()
      .min(1, 'File name is required.')
      .max(255, 'File name must be 255 characters or fewer.'),
    mimeType: z
      .string()
      .trim()
      .min(3, 'MIME type is required.')
      .max(127, 'MIME type is too long.'),
    byteSize: z
      .number()
      .int()
      .positive('File cannot be empty.')
      .max(52_428_800, 'File size exceeds the 50 MB limit.'),
    width: z.number().int().positive().max(16_384).nullable().optional(),
    height: z.number().int().positive().max(16_384).nullable().optional(),
    durationMs: z
      .number()
      .int()
      .min(0)
      .max(3_600_000)
      .nullable()
      .optional(),
    waveform: z
      .array(z.number().min(0).max(100))
      .max(MAX_VOICE_WAVEFORM_BARS)
      .nullable()
      .optional(),
  })
  .superRefine((data, ctx) => {
    const limit = ATTACHMENT_SIZE_LIMITS[data.kind];
    if (data.byteSize > limit) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['byteSize'],
        message: `File exceeds the maximum allowed size for ${data.kind}.`,
      });
    }
  });

export const sendMessageSchema = z
  .object({
    body: z
      .string()
      .max(4000, 'Message must be 4000 characters or fewer.')
      .nullable()
      .optional(),
    kind: z.enum(['text', 'media', 'voice', 'video_note']).optional(),
    attachmentIds: z
      .array(z.string().uuid('Invalid attachment ID.'))
      .max(
        MAX_ATTACHMENTS_PER_MESSAGE,
        `At most ${MAX_ATTACHMENTS_PER_MESSAGE} attachments per message.`,
      )
      .optional(),
    replyToId: z.string().uuid('Invalid reply target ID.').nullable().optional(),
    forwardedFromMessageId: z
      .string()
      .uuid('Invalid forwarded message ID.')
      .nullable()
      .optional(),
    forwardedFromUserId: z
      .string()
      .uuid('Invalid forwarded sender ID.')
      .nullable()
      .optional(),
    topicId: z.string().uuid('Invalid topic ID.').nullable().optional(),
    mentions: z
      .array(
        z.object({
          userId: z.string().uuid(),
          username: z.string().trim().min(1).max(32),
        }),
      )
      .max(50)
      .optional(),
    linkedChannelMessageId: z.string().uuid().nullable().optional(),
    threadRootMessageId: z.string().uuid().nullable().optional(),
    clientNonce: z.string().trim().min(6).max(64).optional(),
  })
  .superRefine((data, ctx) => {
    const hasText = Boolean(data.body?.trim());
    const hasAttachments = Boolean(data.attachmentIds?.length);
    const isForward = Boolean(data.forwardedFromMessageId);
    if (!hasText && !hasAttachments && !isForward) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['body'],
        message: 'Message text or at least one attachment is required.',
      });
    }
  });

export const editMessageSchema = z.object({
  body: z
    .string()
    .trim()
    .min(1, 'Message cannot be empty.')
    .max(4000, 'Message must be 4000 characters or fewer.'),
});

export const pinMessageSchema = z.object({
  messageId: z.string().uuid('Invalid message ID.').nullable(),
});

export const updateConversationMemberStateSchema = z
  .object({
    isMuted: z.boolean().optional(),
    isPinned: z.boolean().optional(),
    isArchived: z.boolean().optional(),
    pinnedOrder: z.number().int().min(0).max(10_000).optional(),
  })
  .refine(
    (data) =>
      data.isMuted !== undefined ||
      data.isPinned !== undefined ||
      data.isArchived !== undefined ||
      data.pinnedOrder !== undefined,
    { message: 'Provide at least one conversation preference field.' },
  );

export const updateNotificationPreferencesSchema = z
  .object({
    soundEnabled: z.boolean().optional(),
    browserNotificationsEnabled: z.boolean().optional(),
    pushEnabled: z.boolean().optional(),
    previewEnabled: z.boolean().optional(),
    callsEnabled: z.boolean().optional(),
  })
  .refine(
    (data) =>
      data.soundEnabled !== undefined ||
      data.browserNotificationsEnabled !== undefined ||
      data.pushEnabled !== undefined ||
      data.previewEnabled !== undefined ||
      data.callsEnabled !== undefined,
    { message: 'Provide at least one notification setting.' },
  );

export const pushSubscriptionSchema = z.object({
  endpoint: z.string().url().max(1000),
  p256dh: z.string().min(8).max(500),
  auth: z.string().min(8).max(200),
});

export const blockUserSchema = z.object({
  targetUserId: z.string().uuid('Invalid user ID.'),
});

export const markConversationReadSchema = z.object({
  readUntil: z.string().datetime({ offset: true }).optional(),
});

export const groupMemberPermissionsSchema = z.object({
  canSendMessages: z.boolean().optional(),
  canSendMedia: z.boolean().optional(),
  canSendDocuments: z.boolean().optional(),
  canSendVoice: z.boolean().optional(),
  canAddMembers: z.boolean().optional(),
  canCreateTopics: z.boolean().optional(),
  canPinMessages: z.boolean().optional(),
});

export const groupAdminPermissionsSchema = z.object({
  canDeleteMessages: z.boolean().optional(),
  canBanUsers: z.boolean().optional(),
  canRestrictMembers: z.boolean().optional(),
  canInviteUsers: z.boolean().optional(),
  canChangeInfo: z.boolean().optional(),
  canManageAvatar: z.boolean().optional(),
  canPinMessages: z.boolean().optional(),
  canManageTopics: z.boolean().optional(),
  canPromoteAdmins: z.boolean().optional(),
  canManageInvites: z.boolean().optional(),
  canPostMessages: z.boolean().optional(),
  canEditMessages: z.boolean().optional(),
});

export const createGroupOrChannelSchema = z.object({
  type: z.enum(['group', 'channel']),
  title: z.string().trim().min(1, 'Title is required.').max(100),
  description: z.string().trim().max(500).optional(),
  isPublic: z.boolean().optional(),
  username: z.string().trim().optional().nullable(),
  topicsEnabled: z.boolean().optional(),
  hideMembers: z.boolean().optional(),
  memberIds: z.array(z.string().uuid()).max(100).optional(),
});

export const updateGroupOrChannelSchema = z.object({
  title: z.string().trim().min(1).max(100).optional(),
  description: z.string().trim().max(500).optional(),
  isPublic: z.boolean().optional(),
  username: z.string().trim().nullable().optional(),
  hideMembers: z.boolean().optional(),
  topicsEnabled: z.boolean().optional(),
  defaultMemberPermissions: groupMemberPermissionsSchema.optional(),
  linkedDiscussionGroupId: z.string().uuid().nullable().optional(),
});

export const inviteMembersSchema = z.object({
  userIds: z.array(z.string().uuid()).min(1).max(50),
});

export const manageMemberSchema = z.object({
  role: z.enum(['admin', 'member', 'subscriber']).optional(),
  adminTitle: z.string().trim().max(32).nullable().optional(),
  adminPermissions: groupAdminPermissionsSchema.optional(),
  memberPermissions: groupMemberPermissionsSchema.optional(),
  restrictionMinutes: z.number().int().min(1).max(525_600).nullable().optional(),
  clearRestriction: z.boolean().optional(),
});

export const banMemberSchema = z.object({
  ban: z.boolean().default(true),
  reason: z.string().trim().max(200).optional(),
});

export const createInviteSchema = z.object({
  label: z.string().trim().max(64).optional(),
  expiresInHours: z.number().int().min(1).max(8760).nullable().optional(),
  maxUses: z.number().int().min(1).max(100_000).nullable().optional(),
});

export const joinByInviteSchema = z.object({
  code: z.string().trim().min(4).max(64),
});

export const transferOwnershipSchema = z.object({
  newOwnerId: z.string().uuid(),
});

export const createTopicSchema = z.object({
  title: z.string().trim().min(1).max(100),
  iconEmoji: z.string().trim().min(1).max(16).optional(),
  iconColor: z.string().trim().regex(/^#[0-9A-Fa-f]{6}$/).optional(),
});

export const updateTopicSchema = z.object({
  title: z.string().trim().min(1).max(100).optional(),
  iconEmoji: z.string().trim().min(1).max(16).optional(),
  iconColor: z.string().trim().regex(/^#[0-9A-Fa-f]{6}$/).optional(),
  isClosed: z.boolean().optional(),
  isPinned: z.boolean().optional(),
  pinnedMessageId: z.string().uuid().nullable().optional(),
  isMuted: z.boolean().optional(),
});

export const toggleReactionSchema = z.object({
  emoji: z.string().trim().min(1).max(16),
});

export const recordChannelViewsSchema = z.object({
  messageIds: z.array(z.string().uuid()).min(1).max(100),
});

export const createCallSchema = z.object({
  targetUserId: z.string().uuid('Invalid target user ID.'),
  conversationId: z.string().uuid('Invalid conversation ID.').nullable().optional(),
  hasVideo: z.boolean().optional(),
});

export const updateCallActionSchema = z.object({
  action: z.enum(['accept', 'decline', 'end', 'missed', 'busy']),
  endReason: z.string().trim().max(120).optional(),
});

export const appearanceSettingsSchema = z.object({
  themePreset: z
    .enum([
      'liquid-dark',
      'crystal-light',
      'midnight-telegram',
      'emerald-glass',
      'sunset-accent',
    ])
    .optional(),
  accentColor: z
    .string()
    .trim()
    .regex(/^#[0-9A-Fa-f]{6}$/)
    .optional(),
  bubbleStyle: z.enum(['glass', 'classic', 'minimal']).optional(),
  chatWallpaper: z
    .object({
      type: z.enum(['default', 'gradient', 'solid', 'image']).optional(),
      gradientId: z.string().trim().min(1).max(40).optional(),
      patternId: z
        .enum(['none', 'doodles', 'geometric', 'waves', 'stars'])
        .optional(),
      patternOpacity: z.number().min(0).max(1).optional(),
      blurPx: z.number().min(0).max(32).optional(),
      solidColor: z
        .string()
        .trim()
        .regex(/^#[0-9A-Fa-f]{6}$/)
        .optional(),
      customImageUrl: z.string().url().max(1000).nullable().optional(),
    })
    .optional(),
});

export const createChatFolderSchema = z.object({
  title: z.string().trim().min(1, 'Folder name is required.').max(32),
  icon: z.string().trim().min(1).max(24).optional(),
  includeTypes: z
    .array(z.enum(['direct', 'group', 'channel', 'saved']))
    .max(4)
    .optional(),
  conversationIds: z.array(z.string().uuid()).max(200).optional(),
});

export const updateChatFolderSchema = z
  .object({
    title: z.string().trim().min(1).max(32).optional(),
    icon: z.string().trim().min(1).max(24).optional(),
    sortOrder: z.number().int().min(0).max(1000).optional(),
    includeTypes: z
      .array(z.enum(['direct', 'group', 'channel', 'saved']))
      .max(4)
      .optional(),
    conversationIds: z.array(z.string().uuid()).max(200).optional(),
  })
  .refine((data) => Object.values(data).some((v) => v !== undefined), {
    message: 'Provide at least one folder field to update.',
  });

export const reorderChatFoldersSchema = z.object({
  folderIds: z.array(z.string().uuid()).min(1).max(40),
});

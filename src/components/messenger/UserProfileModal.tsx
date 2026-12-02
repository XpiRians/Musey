'use client';

import { useEffect, useMemo, useState } from 'react';
import {
  AlertCircle,
  Ban,
  Bell,
  BellOff,
  Calendar,
  Check,
  ChevronLeft,
  ChevronRight,
  Copy,
  FileText,
  Film,
  Link2,
  Lock,
  MessageSquare,
  Mic,
  MoreHorizontal,
  Phone,
  ShieldOff,
  UserMinus,
  UserPlus,
  Users,
  Video,
} from 'lucide-react';
import type {
  AttachmentMeta,
  MessageItem,
  ProfilePhotoItem,
  PublicProfileDetails,
} from '@/contracts';
import {
  DEFAULT_PROFILE_THEME,
  getPatternDataUri,
  getProfileBannerCss,
} from '@/client/appearance';
import { fetchMessagesApi, fetchPublicProfileApi } from '@/client/api-client';
import { translateApiError } from '@/i18n';
import { useI18n } from '@/i18n/I18nProvider';
import { ModalDialog } from '@/components/common/ModalDialog';
import { TgContextMenu, type TgContextMenuItem } from '@/components/common/TgContextMenu';
import { UserAvatar } from '@/components/common/UserAvatar';
import { AvatarLightboxModal } from './AvatarLightboxModal';
import type { UiActionResult } from './types';

type ProfileTab = 'media' | 'files' | 'links' | 'voice' | 'groups';

interface UserProfileModalProps {
  userId: string | null;
  currentUserId?: string;
  isOnline?: boolean;
  isBlocked?: boolean;
  isContactOverride?: boolean;
  directConversationId?: string | null;
  isMuted?: boolean;
  refreshVersion?: number;
  onClose: () => void;
  onStartChat: (userId: string) => Promise<UiActionResult>;
  onStartCall?: (userId: string, hasVideo: boolean) => void;
  onToggleContact: (
    userId: string,
    currentlyContact: boolean,
  ) => Promise<UiActionResult>;
  onToggleBlock?: (
    userId: string,
    currentlyBlocked: boolean,
  ) => Promise<UiActionResult>;
  onToggleMuteConversation?: (
    conversationId: string,
    currentlyMuted: boolean,
  ) => Promise<void> | void;
}

interface UserProfileContentProps {
  userId: string;
  currentUserId?: string;
  isOnline: boolean;
  isBlocked: boolean;
  isContactOverride?: boolean;
  directConversationId?: string | null;
  isMuted: boolean;
  refreshVersion: number;
  onClose: () => void;
  onStartChat: (userId: string) => Promise<UiActionResult>;
  onStartCall?: (userId: string, hasVideo: boolean) => void;
  onToggleContact: (
    userId: string,
    currentlyContact: boolean,
  ) => Promise<UiActionResult>;
  onToggleBlock?: (
    userId: string,
    currentlyBlocked: boolean,
  ) => Promise<UiActionResult>;
  onToggleMuteConversation?: (
    conversationId: string,
    currentlyMuted: boolean,
  ) => Promise<void> | void;
}

const URL_EXTRACT_RE = /https?:\/\/[^\s<>()]+/gi;

function formatBytesShort(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

function formatDurationShort(ms: number | null): string {
  if (!ms || ms <= 0) return '0:00';
  const totalSec = Math.round(ms / 1000);
  const mins = Math.floor(totalSec / 60);
  const secs = totalSec % 60;
  return `${mins}:${secs.toString().padStart(2, '0')}`;
}

function UserProfileModalContent({
  userId,
  currentUserId,
  isOnline,
  isBlocked,
  isContactOverride,
  directConversationId,
  isMuted,
  refreshVersion,
  onClose,
  onStartChat,
  onStartCall,
  onToggleContact,
  onToggleBlock,
  onToggleMuteConversation,
}: UserProfileContentProps) {
  const { locale, t } = useI18n();
  const [loading, setLoading] = useState(true);
  const [errorState, setErrorState] = useState<{
    code?: string;
    message?: string;
  } | null>(null);
  const [details, setDetails] = useState<PublicProfileDetails | null>(null);
  const [photoIdx, setPhotoIdx] = useState(0);
  const [lightboxOpen, setLightboxOpen] = useState(false);
  const [busyAction, setBusyAction] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);
  const [copiedUsername, setCopiedUsername] = useState(false);
  const [activeTab, setActiveTab] = useState<ProfileTab>('media');
  const [moreMenuPos, setMoreMenuPos] = useState<{ x: number; y: number } | null>(
    null,
  );
  const [sharedMessages, setSharedMessages] = useState<MessageItem[]>([]);
  const [loadingShared, setLoadingShared] = useState(false);
  const [loadedConvId, setLoadedConvId] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;

    void (async () => {
      try {
        const res = await fetchPublicProfileApi(userId);
        if (cancelled) return;
        if (!res.ok) {
          setErrorState({ code: res.error.code, message: res.error.message });
        } else {
          setDetails(res.data);
        }
      } catch {
        if (!cancelled) setErrorState({});
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [userId, refreshVersion]);

  useEffect(() => {
    if (!directConversationId || activeTab === 'groups') return;
    if (loadedConvId === directConversationId) return;
    let cancelled = false;

    void (async () => {
      setLoadingShared(true);
      try {
        const res = await fetchMessagesApi(directConversationId, null, 60);
        if (!cancelled && res.ok) {
          setSharedMessages(res.data);
          setLoadedConvId(directConversationId);
        }
      } finally {
        if (!cancelled) setLoadingShared(false);
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [activeTab, directConversationId, loadedConvId]);

  const error = errorState
    ? errorState.code
      ? translateApiError(locale, errorState.code, errorState.message)
      : t.apiErrors.fallback
    : null;

  const effectiveIsContact =
    isContactOverride !== undefined
      ? isContactOverride
      : Boolean(details?.isContact);

  const handleChatClick = async () => {
    if (!details || busyAction) return;
    setBusyAction(true);
    setActionError(null);
    try {
      const result = await onStartChat(details.user.id);
      if (result.ok) {
        onClose();
      } else {
        setActionError(result.error);
      }
    } finally {
      setBusyAction(false);
    }
  };

  const handleContactClick = async () => {
    if (!details || busyAction) return;
    setBusyAction(true);
    setActionError(null);
    try {
      const result = await onToggleContact(
        details.user.id,
        effectiveIsContact,
      );
      if (result.ok) {
        setDetails((prev) =>
          prev ? { ...prev, isContact: !effectiveIsContact } : prev,
        );
      } else {
        setActionError(result.error);
      }
    } finally {
      setBusyAction(false);
    }
  };

  const handleBlockClick = async () => {
    if (!details || !onToggleBlock || busyAction) return;
    setBusyAction(true);
    setActionError(null);
    try {
      const result = await onToggleBlock(details.user.id, isBlocked);
      if (!result.ok) {
        setActionError(result.error);
      }
    } finally {
      setBusyAction(false);
    }
  };

  const handleCopyUsername = async (username: string) => {
    try {
      await navigator.clipboard.writeText(`@${username}`);
      setCopiedUsername(true);
      window.setTimeout(() => setCopiedUsername(false), 1800);
    } catch {
      // Clipboard blocked in non-secure context
    }
  };

  const parsedTabs = useMemo(() => {
    const media: AttachmentMeta[] = [];
    const files: AttachmentMeta[] = [];
    const voice: AttachmentMeta[] = [];
    const links: Array<{ id: string; url: string; createdAt: string }> = [];

    for (const msg of sharedMessages) {
      if (msg.deletedAt) continue;
      for (const att of msg.attachments) {
        if (att.status === 'expired' || att.deletedFromStorageAt) continue;
        if (
          att.kind === 'image' ||
          att.kind === 'video' ||
          att.kind === 'video_note'
        ) {
          media.push(att);
        } else if (att.kind === 'document') {
          files.push(att);
        } else if (att.kind === 'voice') {
          voice.push(att);
        }
      }
      if (msg.body) {
        const matches = msg.body.match(URL_EXTRACT_RE);
        if (matches) {
          for (let i = 0; i < matches.length; i += 1) {
            links.push({
              id: `${msg.id}-${i}`,
              url: matches[i],
              createdAt: msg.createdAt,
            });
          }
        }
      }
    }

    return { media, files, voice, links };
  }, [sharedMessages]);

  if (loading) {
    return (
      <p className="py-8 text-center text-sm text-[var(--musey-text-secondary)]">
        {t.common.loading}
      </p>
    );
  }

  if (error) {
    return (
      <div
        role="alert"
        className="flex items-start gap-2 rounded-xl border border-[var(--musey-danger)] bg-[var(--musey-danger-soft)] p-3.5 text-xs font-medium text-[var(--musey-danger)]"
      >
        <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
        <span>{error}</span>
      </div>
    );
  }

  if (!details) return null;

  const photoItems: ProfilePhotoItem[] =
    details.user.photos && details.user.photos.length > 0
      ? details.user.photos
      : details.user.avatarUrl
        ? [
            {
              id: 'fallback-peer',
              url: details.user.avatarUrl,
              isPrimary: true,
              isPublicFallback: false,
              sortOrder: 0,
              createdAt: '',
            },
          ]
        : [];
  const activeAvatar =
    photoItems.length > 0
      ? photoItems[photoIdx % photoItems.length].url
      : details.user.avatarUrl;
  const effectiveOnline = details.user.onlineAllowed !== false && isOnline;
  const blockedFirstWrite = details.user.canWriteFirst === false;
  const isSelf = currentUserId === details.user.id;
  const canCallPeer =
    !isSelf && !isBlocked && details.user.canCall !== false;

  const pTheme = details.user.profileTheme ?? DEFAULT_PROFILE_THEME;
  const bannerCss = getProfileBannerCss(pTheme.bannerColor);
  const patternUri = getPatternDataUri(pTheme.pattern, pTheme.patternEmoji);
  const patternOpacity =
    typeof pTheme.patternOpacity === 'number' ? pTheme.patternOpacity : 0.25;
  const nameColorStyle = pTheme.nameColor
    ? { color: pTheme.nameColor }
    : undefined;

  const moreItems: TgContextMenuItem[] = !isSelf
    ? [
        {
          id: 'contact',
          label: effectiveIsContact
            ? t.profileModal.removeFromContacts
            : t.profileModal.addToContacts,
          icon: effectiveIsContact ? UserMinus : UserPlus,
          onSelect: () => void handleContactClick(),
        },
        ...(onToggleBlock
          ? [
              {
                id: 'block',
                label: isBlocked
                  ? t.profileModal.unblockUser
                  : t.profileModal.blockUser,
                icon: isBlocked ? ShieldOff : Ban,
                danger: !isBlocked,
                onSelect: () => void handleBlockClick(),
              },
            ]
          : []),
      ]
    : [];

  const tabItems: Array<{
    id: ProfileTab;
    label: string;
    count?: number;
  }> = [
    { id: 'media', label: t.profile.mediaTab, count: parsedTabs.media.length },
    { id: 'files', label: t.profile.filesTab, count: parsedTabs.files.length },
    { id: 'links', label: t.profile.linksTab, count: parsedTabs.links.length },
    { id: 'voice', label: t.profile.voiceTab, count: parsedTabs.voice.length },
    {
      id: 'groups',
      label: t.profile.sharedGroupsTab,
      count:
        details.user.canViewSharedGroups !== false
          ? details.sharedGroups?.length ?? 0
          : 0,
    },
  ];

  return (
    <div className="space-y-4">
      {/* Telegram Profile Header */}
      <div className="relative overflow-hidden rounded-2xl border border-[var(--musey-border)] bg-[var(--musey-bg-surface)]">
        <div
          style={
            pTheme.coverUrl
              ? {
                  backgroundImage: `url(${pTheme.coverUrl})`,
                  backgroundSize: 'cover',
                  backgroundPosition: 'center',
                }
              : { backgroundImage: bannerCss }
          }
          className="relative h-32 w-full"
        >
          {patternUri && !pTheme.coverUrl ? (
            <div
              aria-hidden="true"
              style={{ backgroundImage: patternUri, opacity: patternOpacity }}
              className="absolute inset-0 bg-repeat"
            />
          ) : null}
          <div className="absolute inset-0 bg-gradient-to-t from-black/55 via-black/15 to-transparent" />
        </div>

        <div className="flex flex-col items-center px-4 pb-4 text-center">
          <div className="relative -mt-12">
            <button
              type="button"
              onClick={() => {
                if (photoItems.length > 0) setLightboxOpen(true);
              }}
              disabled={photoItems.length === 0}
              aria-label={t.profile.openAvatarGallery}
              className="block rounded-full ring-4 ring-[var(--musey-bg-surface)] transition-transform hover:scale-[1.03] disabled:cursor-default"
            >
              <UserAvatar
                name={details.user.displayName}
                avatarUrl={activeAvatar}
                isOnline={effectiveOnline}
                size="lg"
              />
            </button>

            {photoItems.length > 1 ? (
              <div className="mt-1.5 flex items-center justify-center gap-1">
                <button
                  type="button"
                  onClick={() =>
                    setPhotoIdx(
                      (prev) =>
                        (prev - 1 + photoItems.length) % photoItems.length,
                    )
                  }
                  aria-label={t.chat.prevPhoto}
                  className="rounded border border-[var(--musey-border)] p-0.5 text-[var(--musey-text-muted)] hover:text-[var(--musey-text-primary)]"
                >
                  <ChevronLeft className="h-3 w-3" aria-hidden="true" />
                </button>
                <span className="font-mono text-[10px] text-[var(--musey-text-muted)]">
                  {(photoIdx % photoItems.length) + 1}/{photoItems.length}
                </span>
                <button
                  type="button"
                  onClick={() =>
                    setPhotoIdx((prev) => (prev + 1) % photoItems.length)
                  }
                  aria-label={t.chat.nextPhoto}
                  className="rounded border border-[var(--musey-border)] p-0.5 text-[var(--musey-text-muted)] hover:text-[var(--musey-text-primary)]"
                >
                  <ChevronRight className="h-3 w-3" aria-hidden="true" />
                </button>
              </div>
            ) : null}
          </div>

          <h2
            style={nameColorStyle}
            className="mt-2 flex max-w-full items-center justify-center gap-1.5 text-lg font-bold text-[var(--musey-text-primary)]"
          >
            <span className="truncate">{details.user.displayName}</span>
            {pTheme.statusEmoji ? (
              <span aria-hidden="true" className="shrink-0 text-base">
                {pTheme.statusEmoji}
              </span>
            ) : null}
          </h2>

          {effectiveOnline ? (
            <p className="mt-0.5 inline-flex items-center gap-1.5 text-xs font-medium text-[var(--musey-teal)]">
              <span
                aria-hidden="true"
                className="h-1.5 w-1.5 rounded-full bg-[var(--musey-teal)]"
              />
              <span>{t.chat.onlineStatus}</span>
            </p>
          ) : details.user.lastSeenAt ? (
            <p className="mt-0.5 text-xs text-[var(--musey-text-muted)]">
              {t.privacy.lastSeenPrefix}:{' '}
              {new Date(details.user.lastSeenAt).toLocaleString(locale)}
            </p>
          ) : details.user.onlineAllowed !== false ? (
            <p className="mt-0.5 inline-flex items-center gap-1.5 text-xs font-medium text-[var(--musey-text-muted)]">
              <span
                aria-hidden="true"
                className="h-1.5 w-1.5 rounded-full bg-[var(--musey-text-muted)]"
              />
              <span>{t.chat.offlineStatus}</span>
            </p>
          ) : null}

          {!isSelf ? (
            <div className="mt-4 flex flex-wrap items-center justify-center gap-2.5">
              <button
                type="button"
                disabled={busyAction || isBlocked || blockedFirstWrite}
                onClick={() => void handleChatClick()}
                className="flex min-w-[68px] flex-col items-center gap-1 rounded-xl border border-[var(--musey-border)] bg-[var(--musey-bg-elevated)] px-3 py-2 text-[11px] font-medium text-[var(--musey-accent)] hover:bg-[var(--musey-bg-hover)] disabled:opacity-50"
              >
                <MessageSquare className="h-4 w-4" aria-hidden="true" />
                <span className="max-w-[74px] truncate">
                  {t.profileModal.startChat}
                </span>
              </button>

              {onStartCall && canCallPeer ? (
                <>
                  <button
                    type="button"
                    onClick={() => {
                      onClose();
                      onStartCall(details.user.id, false);
                    }}
                    className="flex min-w-[68px] flex-col items-center gap-1 rounded-xl border border-[var(--musey-border)] bg-[var(--musey-bg-elevated)] px-3 py-2 text-[11px] font-medium text-[var(--musey-accent)] hover:bg-[var(--musey-bg-hover)]"
                  >
                    <Phone className="h-4 w-4" aria-hidden="true" />
                    <span className="max-w-[74px] truncate">
                      {t.calls.startVoiceCall}
                    </span>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      onClose();
                      onStartCall(details.user.id, true);
                    }}
                    className="flex min-w-[68px] flex-col items-center gap-1 rounded-xl border border-[var(--musey-border)] bg-[var(--musey-bg-elevated)] px-3 py-2 text-[11px] font-medium text-[var(--musey-accent)] hover:bg-[var(--musey-bg-hover)]"
                  >
                    <Video className="h-4 w-4" aria-hidden="true" />
                    <span className="max-w-[74px] truncate">
                      {t.calls.startVideoCall}
                    </span>
                  </button>
                </>
              ) : null}

              {directConversationId && onToggleMuteConversation ? (
                <button
                  type="button"
                  onClick={() =>
                    void onToggleMuteConversation(directConversationId, isMuted)
                  }
                  className="flex min-w-[68px] flex-col items-center gap-1 rounded-xl border border-[var(--musey-border)] bg-[var(--musey-bg-elevated)] px-3 py-2 text-[11px] font-medium text-[var(--musey-text-primary)] hover:bg-[var(--musey-bg-hover)]"
                >
                  {isMuted ? (
                    <Bell className="h-4 w-4 text-[var(--musey-accent)]" />
                  ) : (
                    <BellOff className="h-4 w-4" />
                  )}
                  <span className="max-w-[74px] truncate">
                    {isMuted ? t.chat.unmuteChat : t.chat.muteChat}
                  </span>
                </button>
              ) : null}

              {moreItems.length > 0 ? (
                <button
                  type="button"
                  onClick={(e) => {
                    const rect = e.currentTarget.getBoundingClientRect();
                    setMoreMenuPos({ x: rect.right - 16, y: rect.bottom + 4 });
                  }}
                  className="flex min-w-[68px] flex-col items-center gap-1 rounded-xl border border-[var(--musey-border)] bg-[var(--musey-bg-elevated)] px-3 py-2 text-[11px] font-medium text-[var(--musey-text-secondary)] hover:bg-[var(--musey-bg-hover)]"
                >
                  <MoreHorizontal className="h-4 w-4" aria-hidden="true" />
                  <span>{t.profile.moreBtn}</span>
                </button>
              ) : null}
            </div>
          ) : null}
        </div>
      </div>

      {/* Telegram-style flat info rows */}
      <div className="divide-y divide-[var(--musey-border)] overflow-hidden rounded-2xl border border-[var(--musey-border)] bg-[var(--musey-bg-elevated)]">
        <button
          type="button"
          onClick={() => void handleCopyUsername(details.user.username)}
          className="flex w-full items-center justify-between gap-3 px-4 py-3 text-left transition-colors hover:bg-[var(--musey-bg-hover)]"
        >
          <div className="min-w-0">
            <p className="truncate font-mono text-sm font-medium text-[var(--musey-accent)]">
              @{details.user.username}
            </p>
            <p className="text-[11px] text-[var(--musey-text-muted)]">
              {t.auth.usernameLabel}
            </p>
          </div>
          {copiedUsername ? (
            <span className="inline-flex items-center gap-1 text-[11px] font-medium text-[var(--musey-teal)]">
              <Check className="h-3.5 w-3.5" />
              {t.chat.copiedNotice}
            </span>
          ) : (
            <Copy
              className="h-4 w-4 shrink-0 text-[var(--musey-text-muted)]"
              aria-hidden="true"
            />
          )}
        </button>

        <div className="px-4 py-3">
          <p className="text-sm leading-relaxed text-[var(--musey-text-primary)]">
            {details.user.bio ? (
              details.user.bio
            ) : (
              <span className="text-[var(--musey-text-muted)]">
                {t.profileModal.noBio}
              </span>
            )}
          </p>
          <p className="mt-0.5 text-[11px] text-[var(--musey-text-muted)]">
            {t.profileModal.bioLabel}
          </p>
        </div>

        {details.user.birthDate ? (
          <div className="flex items-center gap-2.5 px-4 py-3 text-sm text-[var(--musey-text-primary)]">
            <Calendar
              className="h-4 w-4 shrink-0 text-[var(--musey-accent)]"
              aria-hidden="true"
            />
            <div>
              <p>{details.user.birthDate}</p>
              <p className="text-[11px] text-[var(--musey-text-muted)]">
                {t.privacy.birthDateLabel}
              </p>
            </div>
          </div>
        ) : null}
      </div>

      {/* Notices */}
      <p className="flex items-center gap-2 text-xs text-[var(--musey-text-muted)]">
        <Lock className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
        <span>{t.profileModal.privateEmailNotice}</span>
      </p>

      {blockedFirstWrite ? (
        <div className="rounded-xl border border-[var(--musey-amber)]/40 bg-[var(--musey-amber)]/10 px-3 py-2 text-xs text-[var(--musey-amber)]">
          {t.privacy.cannotMessageFirstNotice}
        </div>
      ) : null}

      {actionError ? (
        <div
          role="alert"
          className="flex items-start gap-2 rounded-xl border border-[var(--musey-danger)] bg-[var(--musey-danger-soft)] p-3 text-xs font-medium text-[var(--musey-danger)]"
        >
          <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
          <span>{actionError}</span>
        </div>
      ) : null}

      {isBlocked ? (
        <div className="flex items-center gap-2 rounded-xl border border-[var(--musey-danger)]/50 bg-[var(--musey-danger-soft)] px-3 py-2 text-xs font-medium text-[var(--musey-danger)]">
          <Ban className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
          <span>{t.profileModal.blockedNotice}</span>
        </div>
      ) : null}

      {/* Shared Media / Files / Links / Voice / Groups Tabs */}
      <div className="overflow-hidden rounded-2xl border border-[var(--musey-border)] bg-[var(--musey-bg-elevated)]">
        <div
          role="tablist"
          className="flex overflow-x-auto border-b border-[var(--musey-border)] px-1"
        >
          {tabItems.map((tab) => {
            const active = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                role="tab"
                aria-selected={active}
                onClick={() => setActiveTab(tab.id)}
                className={`relative shrink-0 px-3 py-2.5 text-xs font-semibold transition-colors ${
                  active
                    ? 'text-[var(--musey-accent)]'
                    : 'text-[var(--musey-text-secondary)] hover:text-[var(--musey-text-primary)]'
                }`}
              >
                <span>{tab.label}</span>
                {tab.count && tab.count > 0 ? (
                  <span className="ml-1 font-mono text-[10px] opacity-75">
                    {tab.count}
                  </span>
                ) : null}
                {active ? (
                  <span
                    aria-hidden="true"
                    className="absolute right-2 bottom-0 left-2 h-0.5 rounded-full bg-[var(--musey-accent)]"
                  />
                ) : null}
              </button>
            );
          })}
        </div>

        <div className="max-h-56 overflow-y-auto p-3">
          {loadingShared && activeTab !== 'groups' ? (
            <p className="py-4 text-center text-xs text-[var(--musey-text-muted)]">
              {t.common.loading}
            </p>
          ) : activeTab === 'media' ? (
            parsedTabs.media.length > 0 ? (
              <div className="grid grid-cols-3 gap-1.5">
                {parsedTabs.media.slice(0, 18).map((att) => (
                  <a
                    key={att.id}
                    href={att.signedUrl ?? '#'}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="group relative flex aspect-square items-center justify-center overflow-hidden rounded-xl bg-black/20"
                  >
                    {att.kind === 'image' && att.signedUrl ? (
                      /* eslint-disable-next-line @next/next/no-img-element */
                      <img
                        src={att.signedUrl}
                        alt={att.fileName}
                        className="h-full w-full object-cover transition-transform duration-150 group-hover:scale-105"
                      />
                    ) : (
                      <div className="flex flex-col items-center gap-1 text-white/85">
                        <Film className="h-5 w-5" />
                        <span className="font-mono text-[10px]">
                          {formatDurationShort(att.durationMs)}
                        </span>
                      </div>
                    )}
                  </a>
                ))}
              </div>
            ) : (
              <p className="py-4 text-center text-xs text-[var(--musey-text-muted)]">
                {t.profile.tabEmptyNotice}
              </p>
            )
          ) : activeTab === 'files' ? (
            parsedTabs.files.length > 0 ? (
              <ul className="space-y-1.5">
                {parsedTabs.files.slice(0, 15).map((att) => (
                  <li key={att.id}>
                    <a
                      href={att.signedUrl ?? '#'}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="flex items-center gap-2.5 rounded-xl px-2 py-1.5 text-xs hover:bg-[var(--musey-bg-hover)]"
                    >
                      <FileText className="h-4 w-4 shrink-0 text-[var(--musey-accent)]" />
                      <span className="min-w-0 flex-1 truncate font-medium text-[var(--musey-text-primary)]">
                        {att.fileName}
                      </span>
                      <span className="shrink-0 font-mono text-[11px] text-[var(--musey-text-muted)]">
                        {formatBytesShort(att.byteSize)}
                      </span>
                    </a>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="py-4 text-center text-xs text-[var(--musey-text-muted)]">
                {t.profile.tabEmptyNotice}
              </p>
            )
          ) : activeTab === 'links' ? (
            parsedTabs.links.length > 0 ? (
              <ul className="space-y-1.5">
                {parsedTabs.links.slice(0, 15).map((item) => (
                  <li key={item.id}>
                    <a
                      href={item.url}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="flex items-center gap-2 rounded-xl px-2 py-1.5 text-xs text-[var(--musey-accent)] hover:bg-[var(--musey-bg-hover)]"
                    >
                      <Link2 className="h-3.5 w-3.5 shrink-0" />
                      <span className="truncate">{item.url}</span>
                    </a>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="py-4 text-center text-xs text-[var(--musey-text-muted)]">
                {t.profile.tabEmptyNotice}
              </p>
            )
          ) : activeTab === 'voice' ? (
            parsedTabs.voice.length > 0 ? (
              <ul className="space-y-1.5">
                {parsedTabs.voice.slice(0, 15).map((att) => (
                  <li
                    key={att.id}
                    className="flex items-center justify-between rounded-xl px-2 py-1.5 text-xs text-[var(--musey-text-primary)]"
                  >
                    <span className="flex items-center gap-2 truncate">
                      <Mic className="h-4 w-4 shrink-0 text-[var(--musey-accent)]" />
                      <span className="truncate">{att.fileName}</span>
                    </span>
                    <span className="font-mono text-[11px] text-[var(--musey-text-muted)]">
                      {formatDurationShort(att.durationMs)}
                    </span>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="py-4 text-center text-xs text-[var(--musey-text-muted)]">
                {t.profile.tabEmptyNotice}
              </p>
            )
          ) : details.user.canViewSharedGroups !== false &&
            details.sharedGroups &&
            details.sharedGroups.length > 0 ? (
            <ul className="space-y-1.5">
              {details.sharedGroups.slice(0, 12).map((g) => (
                <li
                  key={g.id}
                  className="flex items-center justify-between rounded-xl px-2 py-1.5 text-xs text-[var(--musey-text-primary)]"
                >
                  <span className="flex min-w-0 items-center gap-2">
                    <Users className="h-4 w-4 shrink-0 text-[var(--musey-accent)]" />
                    <span className="truncate font-medium">{g.title}</span>
                  </span>
                  {g.username ? (
                    <span className="font-mono text-[11px] text-[var(--musey-text-muted)]">
                      @{g.username}
                    </span>
                  ) : null}
                </li>
              ))}
            </ul>
          ) : (
            <p className="py-4 text-center text-xs text-[var(--musey-text-muted)]">
              {t.profile.tabEmptyNotice}
            </p>
          )}
        </div>
      </div>

      <TgContextMenu
        open={moreMenuPos !== null}
        anchor={moreMenuPos}
        items={moreItems}
        onClose={() => setMoreMenuPos(null)}
        ariaLabel={t.profile.moreBtn}
      />

      <AvatarLightboxModal
        open={lightboxOpen}
        photos={photoItems}
        initialIndex={photoIdx}
        ownerName={details.user.displayName}
        isOwnProfile={isSelf}
        onClose={() => setLightboxOpen(false)}
      />
    </div>
  );
}

export function UserProfileModal({
  userId,
  currentUserId,
  isOnline = false,
  isBlocked = false,
  isContactOverride,
  directConversationId = null,
  isMuted = false,
  refreshVersion = 0,
  onClose,
  onStartChat,
  onStartCall,
  onToggleContact,
  onToggleBlock,
  onToggleMuteConversation,
}: UserProfileModalProps) {
  const { t } = useI18n();

  return (
    <ModalDialog
      open={Boolean(userId)}
      onClose={onClose}
      title={t.profileModal.title}
      closeLabel={t.common.close}
    >
      {userId ? (
        <UserProfileModalContent
          key={userId}
          userId={userId}
          currentUserId={currentUserId}
          isOnline={isOnline}
          isBlocked={isBlocked}
          isContactOverride={isContactOverride}
          directConversationId={directConversationId}
          isMuted={isMuted}
          refreshVersion={refreshVersion}
          onClose={onClose}
          onStartChat={onStartChat}
          onStartCall={onStartCall}
          onToggleContact={onToggleContact}
          onToggleBlock={onToggleBlock}
          onToggleMuteConversation={onToggleMuteConversation}
        />
      ) : null}
    </ModalDialog>
  );
}

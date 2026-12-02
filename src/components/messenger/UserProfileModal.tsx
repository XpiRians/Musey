'use client';

import { useEffect, useState } from 'react';
import {
  AlertCircle,
  Ban,
  Calendar,
  ChevronLeft,
  ChevronRight,
  Lock,
  MessageSquare,
  Phone,
  ShieldOff,
  UserMinus,
  UserPlus,
  Users,
  Video,
} from 'lucide-react';
import type { ProfilePhotoItem, PublicProfileDetails } from '@/contracts';
import {
  DEFAULT_PROFILE_THEME,
  getPatternDataUri,
  getProfileBannerCss,
} from '@/client/appearance';
import { fetchPublicProfileApi } from '@/client/api-client';
import { translateApiError } from '@/i18n';
import { useI18n } from '@/i18n/I18nProvider';
import { ModalDialog } from '@/components/common/ModalDialog';
import { UserAvatar } from '@/components/common/UserAvatar';
import { AvatarLightboxModal } from './AvatarLightboxModal';
import type { UiActionResult } from './types';

interface UserProfileModalProps {
  userId: string | null;
  currentUserId?: string;
  isOnline?: boolean;
  isBlocked?: boolean;
  isContactOverride?: boolean;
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
}

interface UserProfileContentProps {
  userId: string;
  currentUserId?: string;
  isOnline: boolean;
  isBlocked: boolean;
  isContactOverride?: boolean;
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
}

function UserProfileModalContent({
  userId,
  currentUserId,
  isOnline,
  isBlocked,
  isContactOverride,
  refreshVersion,
  onClose,
  onStartChat,
  onStartCall,
  onToggleContact,
  onToggleBlock,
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

  if (loading) {
    return (
      <p className="py-6 text-center text-sm text-[var(--musey-text-secondary)]">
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

  return (
    <div className="space-y-4">
      <div className="relative overflow-hidden rounded-2xl border border-[var(--musey-border)]">
        <div style={{ backgroundImage: bannerCss }} className="relative h-24 w-full">
          {patternUri ? (
            <div
              aria-hidden="true"
              style={{ backgroundImage: patternUri }}
              className="absolute inset-0 bg-repeat opacity-45"
            />
          ) : null}
          <div className="absolute inset-0 bg-gradient-to-t from-black/45 to-transparent" />
        </div>

        <div className="flex items-center gap-4 px-4 pb-4">
          <div className="relative -mt-8 shrink-0">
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
                      (prev) => (prev - 1 + photoItems.length) % photoItems.length,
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

          <div className="min-w-0 pt-2">
            <h2 className="truncate text-lg font-bold text-[var(--musey-text-primary)]">
              {details.user.displayName}
            </h2>
            <p className="truncate font-mono text-sm text-[var(--musey-accent)]">
              @{details.user.username}
            </p>
            {effectiveOnline ? (
              <p className="mt-1 inline-flex items-center gap-1.5 text-xs font-medium text-[var(--musey-teal)]">
                <span
                  aria-hidden="true"
                  className="h-1.5 w-1.5 rounded-full bg-[var(--musey-teal)]"
                />
                <span>{t.chat.onlineStatus}</span>
              </p>
            ) : details.user.lastSeenAt ? (
              <p className="mt-1 text-xs text-[var(--musey-text-muted)]">
                {t.privacy.lastSeenPrefix}:{' '}
                {new Date(details.user.lastSeenAt).toLocaleString(locale)}
              </p>
            ) : details.user.onlineAllowed !== false ? (
              <p className="mt-1 inline-flex items-center gap-1.5 text-xs font-medium text-[var(--musey-text-muted)]">
                <span
                  aria-hidden="true"
                  className="h-1.5 w-1.5 rounded-full bg-[var(--musey-text-muted)]"
                />
                <span>{t.chat.offlineStatus}</span>
              </p>
            ) : null}
          </div>
        </div>
      </div>

      <div className="rounded-2xl border border-[var(--musey-border)] bg-[var(--musey-bg-elevated)] p-3.5">
        <p className="text-[11px] font-semibold tracking-wide text-[var(--musey-text-muted)] uppercase">
          {t.profileModal.bioLabel}
        </p>
        <p className="mt-1 text-sm leading-relaxed text-[var(--musey-text-primary)]">
          {details.user.bio ? (
            details.user.bio
          ) : (
            <span className="text-[var(--musey-text-muted)]">
              {t.profileModal.noBio}
            </span>
          )}
        </p>
        {details.user.birthDate ? (
          <p className="mt-2.5 flex items-center gap-1.5 border-t border-[var(--musey-border)] pt-2 text-xs text-[var(--musey-text-secondary)]">
            <Calendar
              className="h-3.5 w-3.5 text-[var(--musey-accent)]"
              aria-hidden="true"
            />
            <span>{details.user.birthDate}</span>
          </p>
        ) : null}
      </div>

      {details.user.canViewSharedGroups !== false &&
      details.sharedGroups &&
      details.sharedGroups.length > 0 ? (
        <div className="rounded-2xl border border-[var(--musey-border)] bg-[var(--musey-bg-elevated)] p-3.5">
          <p className="flex items-center gap-1.5 text-[11px] font-semibold tracking-wide text-[var(--musey-text-muted)] uppercase">
            <Users className="h-3.5 w-3.5" aria-hidden="true" />
            <span>{t.privacy.sharedGroupsHeading}</span>
          </p>
          <ul className="mt-2 space-y-1.5">
            {details.sharedGroups.slice(0, 6).map((g) => (
              <li
                key={g.id}
                className="flex items-center justify-between text-xs text-[var(--musey-text-primary)]"
              >
                <span className="truncate font-medium">{g.title}</span>
                {g.username ? (
                  <span className="font-mono text-[11px] text-[var(--musey-text-muted)]">
                    @{g.username}
                  </span>
                ) : null}
              </li>
            ))}
          </ul>
        </div>
      ) : null}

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

      <div className="flex flex-wrap gap-2 pt-1">
        {!isSelf ? (
          <button
            type="button"
            disabled={busyAction || isBlocked || blockedFirstWrite}
            onClick={handleChatClick}
            className="inline-flex h-11 min-w-[120px] flex-1 items-center justify-center gap-2 rounded-2xl bg-[var(--musey-accent)] px-4 text-xs font-semibold text-white hover:opacity-95 disabled:opacity-60"
          >
            <MessageSquare className="h-4 w-4" aria-hidden="true" />
            <span>{t.profileModal.startChat}</span>
          </button>
        ) : null}

        {onStartCall && canCallPeer ? (
          <>
            <button
              type="button"
              onClick={() => {
                onClose();
                onStartCall(details.user.id, false);
              }}
              aria-label={t.calls.startVoiceCall}
              title={t.calls.startVoiceCall}
              className="inline-flex h-11 w-11 items-center justify-center rounded-2xl border border-[var(--musey-border-strong)] bg-[var(--musey-bg-elevated)] text-[var(--musey-teal)] hover:bg-[var(--musey-bg-hover)]"
            >
              <Phone className="h-4 w-4" aria-hidden="true" />
            </button>
            <button
              type="button"
              onClick={() => {
                onClose();
                onStartCall(details.user.id, true);
              }}
              aria-label={t.calls.startVideoCall}
              title={t.calls.startVideoCall}
              className="inline-flex h-11 w-11 items-center justify-center rounded-2xl border border-[var(--musey-border-strong)] bg-[var(--musey-bg-elevated)] text-[var(--musey-accent)] hover:bg-[var(--musey-bg-hover)]"
            >
              <Video className="h-4 w-4" aria-hidden="true" />
            </button>
          </>
        ) : null}

        {!isSelf ? (
          <button
            type="button"
            disabled={busyAction}
            onClick={handleContactClick}
            className="inline-flex h-11 items-center justify-center gap-2 rounded-2xl border border-[var(--musey-border-strong)] bg-[var(--musey-bg-elevated)] px-3.5 text-xs font-semibold text-[var(--musey-text-primary)] hover:bg-[var(--musey-bg-hover)] disabled:opacity-60"
          >
            {effectiveIsContact ? (
              <>
                <UserMinus className="h-4 w-4" aria-hidden="true" />
                <span>{t.profileModal.removeFromContacts}</span>
              </>
            ) : (
              <>
                <UserPlus className="h-4 w-4" aria-hidden="true" />
                <span>{t.profileModal.addToContacts}</span>
              </>
            )}
          </button>
        ) : null}

        {onToggleBlock && !isSelf ? (
          <button
            type="button"
            disabled={busyAction}
            onClick={() => void handleBlockClick()}
            className={`inline-flex h-11 items-center justify-center gap-2 rounded-2xl border px-3.5 text-xs font-semibold disabled:opacity-60 ${
              isBlocked
                ? 'border-[var(--musey-border-strong)] bg-[var(--musey-bg-elevated)] text-[var(--musey-text-primary)] hover:bg-[var(--musey-bg-hover)]'
                : 'border-[var(--musey-danger)]/50 text-[var(--musey-danger)] hover:bg-[var(--musey-danger-soft)]'
            }`}
          >
            {isBlocked ? (
              <>
                <ShieldOff className="h-4 w-4" aria-hidden="true" />
                <span>{t.profileModal.unblockUser}</span>
              </>
            ) : (
              <>
                <Ban className="h-4 w-4" aria-hidden="true" />
                <span>{t.profileModal.blockUser}</span>
              </>
            )}
          </button>
        ) : null}
      </div>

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
  refreshVersion = 0,
  onClose,
  onStartChat,
  onStartCall,
  onToggleContact,
  onToggleBlock,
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
          refreshVersion={refreshVersion}
          onClose={onClose}
          onStartChat={onStartChat}
          onStartCall={onStartCall}
          onToggleContact={onToggleContact}
          onToggleBlock={onToggleBlock}
        />
      ) : null}
    </ModalDialog>
  );
}

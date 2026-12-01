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
  ShieldOff,
  UserMinus,
  UserPlus,
  Users,
} from 'lucide-react';
import type { PublicProfileDetails } from '@/contracts';
import { fetchPublicProfileApi } from '@/client/api-client';
import { translateApiError } from '@/i18n';
import { useI18n } from '@/i18n/I18nProvider';
import { ModalDialog } from '@/components/common/ModalDialog';
import { UserAvatar } from '@/components/common/UserAvatar';
import type { UiActionResult } from './types';

interface UserProfileModalProps {
  userId: string | null;
  isOnline?: boolean;
  isBlocked?: boolean;
  refreshVersion?: number;
  onClose: () => void;
  onStartChat: (userId: string) => Promise<UiActionResult>;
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
  isOnline: boolean;
  isBlocked: boolean;
  refreshVersion: number;
  onClose: () => void;
  onStartChat: (userId: string) => Promise<UiActionResult>;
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
  isOnline,
  isBlocked,
  refreshVersion,
  onClose,
  onStartChat,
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
      const result = await onToggleContact(details.user.id, details.isContact);
      if (result.ok) {
        setDetails((prev) =>
          prev ? { ...prev, isContact: !prev.isContact } : prev,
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

  return loading ? (
    <p className="py-6 text-center text-sm text-[var(--musey-text-secondary)]">
      {t.common.loading}
    </p>
  ) : error ? (
    <div
      role="alert"
      className="flex items-start gap-2 rounded-xl border border-[var(--musey-danger)] bg-[var(--musey-danger-soft)] p-3.5 text-xs font-medium text-[var(--musey-danger)]"
    >
      <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
      <span>{error}</span>
    </div>
  ) : details ? (
    (() => {
      const photos =
        details.user.photos && details.user.photos.length > 0
          ? details.user.photos.map((p) => p.url)
          : details.user.avatarUrl
            ? [details.user.avatarUrl]
            : [];
      const activeAvatar =
        photos.length > 0 ? photos[photoIdx % photos.length] : details.user.avatarUrl;
      const effectiveOnline =
        details.user.onlineAllowed !== false && isOnline;
      const blockedFirstWrite = details.user.canWriteFirst === false;

      return (
        <div className="space-y-5">
          <div className="flex items-center gap-4">
            <div className="relative shrink-0">
              <UserAvatar
                name={details.user.displayName}
                avatarUrl={activeAvatar}
                isOnline={effectiveOnline}
                size="lg"
              />
              {photos.length > 1 ? (
                <div className="mt-1.5 flex items-center justify-center gap-1">
                  <button
                    type="button"
                    onClick={() =>
                      setPhotoIdx((prev) => (prev - 1 + photos.length) % photos.length)
                    }
                    aria-label={t.chat.prevPhoto}
                    className="rounded border border-[var(--musey-border)] p-0.5 text-[var(--musey-text-muted)] hover:text-[var(--musey-text-primary)]"
                  >
                    <ChevronLeft className="h-3 w-3" aria-hidden="true" />
                  </button>
                  <span className="font-mono text-[10px] text-[var(--musey-text-muted)]">
                    {(photoIdx % photos.length) + 1}/{photos.length}
                  </span>
                  <button
                    type="button"
                    onClick={() => setPhotoIdx((prev) => (prev + 1) % photos.length)}
                    aria-label={t.chat.nextPhoto}
                    className="rounded border border-[var(--musey-border)] p-0.5 text-[var(--musey-text-muted)] hover:text-[var(--musey-text-primary)]"
                  >
                    <ChevronRight className="h-3 w-3" aria-hidden="true" />
                  </button>
                </div>
              ) : null}
            </div>

            <div className="min-w-0">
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

          <div className="rounded-xl border border-[var(--musey-border)] bg-[var(--musey-bg-elevated)] p-3.5">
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
                <Calendar className="h-3.5 w-3.5 text-[var(--musey-accent)]" aria-hidden="true" />
                <span>{details.user.birthDate}</span>
              </p>
            ) : null}
          </div>

          {details.user.canViewSharedGroups !== false &&
          details.sharedGroups &&
          details.sharedGroups.length > 0 ? (
            <div className="rounded-xl border border-[var(--musey-border)] bg-[var(--musey-bg-elevated)] p-3.5">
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

          <div className="flex flex-wrap gap-2.5 pt-1">
            <button
              type="button"
              disabled={busyAction || isBlocked || blockedFirstWrite}
              onClick={handleChatClick}
              className="inline-flex h-10 flex-1 items-center justify-center gap-2 rounded-xl bg-[var(--musey-accent)] px-4 text-xs font-semibold text-white hover:bg-[var(--musey-accent-hover)] disabled:opacity-60"
            >
              <MessageSquare className="h-4 w-4" aria-hidden="true" />
              <span>{t.profileModal.startChat}</span>
            </button>

            <button
              type="button"
              disabled={busyAction}
              onClick={handleContactClick}
              className="inline-flex h-10 items-center justify-center gap-2 rounded-xl border border-[var(--musey-border-strong)] bg-[var(--musey-bg-elevated)] px-3.5 text-xs font-semibold text-[var(--musey-text-primary)] hover:bg-[var(--musey-bg-hover)] disabled:opacity-60"
            >
              {details.isContact ? (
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

            {onToggleBlock ? (
              <button
                type="button"
                disabled={busyAction}
                onClick={() => void handleBlockClick()}
                className={`inline-flex h-10 items-center justify-center gap-2 rounded-xl border px-3.5 text-xs font-semibold disabled:opacity-60 ${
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
        </div>
      );
    })()
  ) : null;
}

export function UserProfileModal({
  userId,
  isOnline = false,
  isBlocked = false,
  refreshVersion = 0,
  onClose,
  onStartChat,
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
          isOnline={isOnline}
          isBlocked={isBlocked}
          refreshVersion={refreshVersion}
          onClose={onClose}
          onStartChat={onStartChat}
          onToggleContact={onToggleContact}
          onToggleBlock={onToggleBlock}
        />
      ) : null}
    </ModalDialog>
  );
}

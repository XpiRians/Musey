'use client';

import { useState } from 'react';
import {
  AlertCircle,
  KeyRound,
  Loader2,
  Megaphone,
  Users,
} from 'lucide-react';
import type { ContactItem, ConversationSummary } from '@/contracts';
import {
  createGroupOrChannelApi,
  joinCommunityApi,
} from '@/client/api-client';
import { translateApiError } from '@/i18n';
import { useI18n } from '@/i18n/I18nProvider';
import { ModalDialog } from '@/components/common/ModalDialog';
import { UserAvatar } from '@/components/common/UserAvatar';

interface CreateCommunityModalProps {
  open: boolean;
  initialMode: 'group' | 'channel' | 'invite';
  contacts: ContactItem[];
  onClose: () => void;
  onSuccess: (conv: ConversationSummary) => void;
}

export function CreateCommunityModal({
  open,
  initialMode,
  contacts,
  onClose,
  onSuccess,
}: CreateCommunityModalProps) {
  const { locale, t } = useI18n();
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [isPublic, setIsPublic] = useState(false);
  const [username, setUsername] = useState('');
  const [topicsEnabled, setTopicsEnabled] = useState(false);
  const [hideMembers, setHideMembers] = useState(false);
  const [selectedIds, setSelectedIds] = useState<Set<string>>(() => new Set());
  const [inviteCode, setInviteCode] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const resetFields = () => {
    setTitle('');
    setDescription('');
    setIsPublic(false);
    setUsername('');
    setTopicsEnabled(false);
    setHideMembers(false);
    setSelectedIds(new Set());
    setInviteCode('');
    setError(null);
  };

  const handleClose = () => {
    if (busy) return;
    resetFields();
    onClose();
  };

  const handleSubmitCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (busy || initialMode === 'invite') return;
    setBusy(true);
    setError(null);
    try {
      const res = await createGroupOrChannelApi({
        type: initialMode,
        title: title.trim(),
        description: description.trim(),
        isPublic,
        username: isPublic ? username.trim().replace(/^@+/, '') : null,
        topicsEnabled: initialMode === 'group' ? topicsEnabled : false,
        hideMembers,
        memberIds: Array.from(selectedIds),
      });
      if (!res.ok) {
        setError(translateApiError(locale, res.error.code, res.error.message));
        return;
      }
      resetFields();
      onSuccess(res.data);
    } catch {
      setError(t.apiErrors.fallback);
    } finally {
      setBusy(false);
    }
  };

  const handleJoinInvite = async (e: React.FormEvent) => {
    e.preventDefault();
    if (busy) return;
    const cleaned = inviteCode.trim().split('/').pop()?.replace(/^@+/, '') ?? '';
    if (!cleaned) return;
    setBusy(true);
    setError(null);
    try {
      const res = await joinCommunityApi({ code: cleaned });
      if (!res.ok) {
        setError(
          res.error.code === 'NOT_FOUND'
            ? t.community.inviteInvalidOrExpired
            : translateApiError(locale, res.error.code, res.error.message),
        );
        return;
      }
      resetFields();
      onSuccess(res.data);
    } catch {
      setError(t.apiErrors.fallback);
    } finally {
      setBusy(false);
    }
  };

  const modalTitle =
    initialMode === 'group'
      ? t.community.createGroupTitle
      : initialMode === 'channel'
        ? t.community.createChannelTitle
        : t.community.joinInviteTitle;

  return (
    <ModalDialog
      open={open}
      onClose={handleClose}
      title={modalTitle}
      closeLabel={t.common.close}
    >
      {error ? (
        <div
          role="alert"
          className="mb-4 flex items-start gap-2 rounded-xl border border-[var(--musey-danger)] bg-[var(--musey-danger-soft)] px-3 py-2 text-xs font-medium text-[var(--musey-danger)]"
        >
          <AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden="true" />
          <span>{error}</span>
        </div>
      ) : null}

      {initialMode === 'invite' ? (
        <form onSubmit={handleJoinInvite} className="space-y-4">
          <div className="flex flex-col gap-1.5">
            <label className="text-xs font-medium text-[var(--musey-text-primary)]">
              {t.community.inviteCodeLabel}
            </label>
            <div className="relative">
              <KeyRound
                className="pointer-events-none absolute top-3 left-3 h-4 w-4 text-[var(--musey-text-muted)]"
                aria-hidden="true"
              />
              <input
                type="text"
                required
                value={inviteCode}
                onChange={(e) => setInviteCode(e.target.value)}
                placeholder={t.community.inviteCodePlaceholder}
                className="musey-input w-full rounded-xl border border-[var(--musey-border-strong)] bg-[var(--musey-bg-elevated)] pr-3 pl-9 font-mono text-xs text-[var(--musey-text-primary)]"
              />
            </div>
          </div>
          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={handleClose}
              className="inline-flex h-10 items-center rounded-xl border border-[var(--musey-border-strong)] px-4 text-xs font-medium text-[var(--musey-text-primary)]"
            >
              {t.common.cancel}
            </button>
            <button
              type="submit"
              disabled={busy || !inviteCode.trim()}
              className="inline-flex h-10 items-center gap-1.5 rounded-xl bg-[var(--musey-accent)] px-4 text-xs font-semibold text-white hover:bg-[var(--musey-accent-hover)] disabled:opacity-60"
            >
              {busy ? <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" /> : null}
              <span>{busy ? t.community.joiningBtn : t.community.joinBtn}</span>
            </button>
          </div>
        </form>
      ) : (
        <form onSubmit={handleSubmitCreate} className="space-y-4">
          <div className="flex items-center gap-2 rounded-xl border border-[var(--musey-border)] bg-[var(--musey-bg-elevated)] px-3 py-2 text-xs text-[var(--musey-text-secondary)]">
            {initialMode === 'group' ? (
              <Users className="h-4 w-4 text-[var(--musey-accent)]" aria-hidden="true" />
            ) : (
              <Megaphone className="h-4 w-4 text-[var(--musey-teal)]" aria-hidden="true" />
            )}
            <span>
              {initialMode === 'group'
                ? t.community.groupLabel
                : t.community.channelLabel}
            </span>
          </div>

          <div className="flex flex-col gap-1.5">
            <label className="text-xs font-medium text-[var(--musey-text-primary)]">
              {t.community.titleLabel}
            </label>
            <input
              type="text"
              required
              maxLength={100}
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder={t.community.titlePlaceholder}
              className="musey-input w-full rounded-xl border border-[var(--musey-border-strong)] bg-[var(--musey-bg-elevated)] px-3 text-sm text-[var(--musey-text-primary)]"
            />
          </div>

          <div className="flex flex-col gap-1.5">
            <label className="text-xs font-medium text-[var(--musey-text-primary)]">
              {t.community.descriptionLabel}
            </label>
            <textarea
              rows={2}
              maxLength={500}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder={t.community.descriptionPlaceholder}
              className="w-full rounded-xl border border-[var(--musey-border-strong)] bg-[var(--musey-bg-elevated)] p-2.5 text-xs text-[var(--musey-text-primary)]"
            />
          </div>

          <div className="space-y-2 rounded-xl border border-[var(--musey-border)] bg-[var(--musey-bg-elevated)] p-3 text-xs">
            <label className="flex cursor-pointer items-center gap-2">
              <input
                type="radio"
                checked={!isPublic}
                onChange={() => setIsPublic(false)}
                className="accent-[var(--musey-accent)]"
              />
              <span className="text-[var(--musey-text-primary)]">
                {t.community.visibilityPrivate}
              </span>
            </label>
            <label className="flex cursor-pointer items-center gap-2">
              <input
                type="radio"
                checked={isPublic}
                onChange={() => setIsPublic(true)}
                className="accent-[var(--musey-accent)]"
              />
              <span className="text-[var(--musey-text-primary)]">
                {t.community.visibilityPublic}
              </span>
            </label>
            {isPublic ? (
              <div className="pt-1">
                <input
                  type="text"
                  required
                  value={username}
                  onChange={(e) => setUsername(e.target.value)}
                  placeholder="my_community"
                  className="musey-input w-full rounded-lg border border-[var(--musey-border-strong)] bg-[var(--musey-bg-surface)] px-3 font-mono text-xs text-[var(--musey-text-primary)]"
                />
                <p className="mt-1 text-[11px] text-[var(--musey-text-muted)]">
                  {t.community.handleHint}
                </p>
              </div>
            ) : null}
          </div>

          <div className="space-y-2 text-xs">
            {initialMode === 'group' ? (
              <label className="flex cursor-pointer items-center gap-2">
                <input
                  type="checkbox"
                  checked={topicsEnabled}
                  onChange={(e) => setTopicsEnabled(e.target.checked)}
                  className="h-4 w-4 accent-[var(--musey-accent)]"
                />
                <span className="text-[var(--musey-text-primary)]">
                  {t.community.topicsEnabledLabel}
                </span>
              </label>
            ) : null}
            <label className="flex cursor-pointer items-center gap-2">
              <input
                type="checkbox"
                checked={hideMembers}
                onChange={(e) => setHideMembers(e.target.checked)}
                className="h-4 w-4 accent-[var(--musey-accent)]"
              />
              <span className="text-[var(--musey-text-primary)]">
                {t.community.hideMembersLabel}
              </span>
            </label>
          </div>

          {contacts.length > 0 ? (
            <div className="space-y-1.5">
              <p className="text-xs font-medium text-[var(--musey-text-primary)]">
                {t.community.initialMembersLabel}
              </p>
              <ul className="max-h-36 space-y-1 overflow-y-auto rounded-xl border border-[var(--musey-border)] bg-[var(--musey-bg-elevated)] p-2">
                {contacts.map((c) => {
                  const checked = selectedIds.has(c.contactUserId);
                  return (
                    <li key={c.contactUserId}>
                      <label className="flex cursor-pointer items-center gap-2 rounded-lg px-2 py-1 hover:bg-[var(--musey-bg-hover)]">
                        <input
                          type="checkbox"
                          checked={checked}
                          onChange={() =>
                            setSelectedIds((prev) => {
                              const next = new Set(prev);
                              if (next.has(c.contactUserId)) next.delete(c.contactUserId);
                              else next.add(c.contactUserId);
                              return next;
                            })
                          }
                          className="h-3.5 w-3.5 accent-[var(--musey-accent)]"
                        />
                        <UserAvatar
                          name={c.user.displayName}
                          avatarUrl={c.user.avatarUrl}
                          size="sm"
                        />
                        <span className="truncate text-xs text-[var(--musey-text-primary)]">
                          {c.user.displayName}{' '}
                          <span className="font-mono text-[var(--musey-text-muted)]">
                            @{c.user.username}
                          </span>
                        </span>
                      </label>
                    </li>
                  );
                })}
              </ul>
            </div>
          ) : null}

          <div className="flex justify-end gap-2 pt-1">
            <button
              type="button"
              onClick={handleClose}
              className="inline-flex h-10 items-center rounded-xl border border-[var(--musey-border-strong)] px-4 text-xs font-medium text-[var(--musey-text-primary)]"
            >
              {t.common.cancel}
            </button>
            <button
              type="submit"
              disabled={busy || !title.trim()}
              className="inline-flex h-10 items-center gap-1.5 rounded-xl bg-[var(--musey-accent)] px-4 text-xs font-semibold text-white hover:bg-[var(--musey-accent-hover)] disabled:opacity-60"
            >
              {busy ? <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" /> : null}
              <span>{busy ? t.community.creatingBtn : t.community.createBtn}</span>
            </button>
          </div>
        </form>
      )}
    </ModalDialog>
  );
}

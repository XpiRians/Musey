'use client';

import { useState } from 'react';
import {
  ArrowDown,
  ArrowUp,
  Check,
  FolderPlus,
  Loader2,
  Pencil,
  Trash2,
} from 'lucide-react';
import type {
  ChatFolderDto,
  ConversationSummary,
  ConversationType,
} from '@/contracts';
import { formatText } from '@/i18n';
import { useI18n } from '@/i18n/I18nProvider';
import { ModalDialog } from '@/components/common/ModalDialog';
import { UserAvatar } from '@/components/common/UserAvatar';
import type { UiActionResult } from './types';

interface ChatFoldersModalProps {
  open: boolean;
  folders: ChatFolderDto[];
  conversations: ConversationSummary[];
  onClose: () => void;
  onCreateFolder: (payload: {
    title: string;
    icon?: string;
    includeTypes?: ConversationType[];
    conversationIds?: string[];
  }) => Promise<UiActionResult>;
  onUpdateFolder: (
    folderId: string,
    patch: {
      title?: string;
      icon?: string;
      includeTypes?: ConversationType[];
      conversationIds?: string[];
    },
  ) => Promise<UiActionResult>;
  onDeleteFolder: (folderId: string) => Promise<void>;
  onReorderFolders: (folderIds: string[]) => Promise<void>;
}

export function ChatFoldersModal({
  open,
  folders,
  conversations,
  onClose,
  onCreateFolder,
  onUpdateFolder,
  onDeleteFolder,
  onReorderFolders,
}: ChatFoldersModalProps) {
  const { t } = useI18n();
  const [editingFolderId, setEditingFolderId] = useState<string | null>(null);
  const [titleDraft, setTitleDraft] = useState('');
  const [selectedConvIds, setSelectedConvIds] = useState<Set<string>>(
    () => new Set(),
  );
  const [creating, setCreating] = useState(false);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  const startCreate = () => {
    setEditingFolderId(null);
    setCreating(true);
    setTitleDraft('');
    setSelectedConvIds(new Set());
    setErr(null);
  };

  const startEdit = (folder: ChatFolderDto) => {
    setCreating(false);
    setEditingFolderId(folder.id);
    setTitleDraft(folder.title);
    setSelectedConvIds(new Set(folder.conversationIds));
    setErr(null);
  };

  const toggleConv = (convId: string) => {
    setSelectedConvIds((prev) => {
      const next = new Set(prev);
      if (next.has(convId)) next.delete(convId);
      else next.add(convId);
      return next;
    });
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const clean = titleDraft.trim();
    if (!clean || busy) return;
    setBusy(true);
    setErr(null);
    try {
      const res = editingFolderId
        ? await onUpdateFolder(editingFolderId, {
            title: clean,
            conversationIds: Array.from(selectedConvIds),
          })
        : await onCreateFolder({
            title: clean,
            conversationIds: Array.from(selectedConvIds),
          });
      if (!res.ok) {
        setErr(res.error);
        return;
      }
      setCreating(false);
      setEditingFolderId(null);
      setTitleDraft('');
      setSelectedConvIds(new Set());
    } finally {
      setBusy(false);
    }
  };

  const moveOrder = (idx: number, dir: -1 | 1) => {
    const target = idx + dir;
    if (target < 0 || target >= folders.length) return;
    const ids = folders.map((f) => f.id);
    const [moved] = ids.splice(idx, 1);
    ids.splice(target, 0, moved);
    void onReorderFolders(ids);
  };

  return (
    <ModalDialog
      open={open}
      onClose={() => {
        setCreating(false);
        setEditingFolderId(null);
        onClose();
      }}
      title={t.sidebar.foldersModalTitle}
      subtitle={t.sidebar.foldersModalSubtitle}
      closeLabel={t.common.close}
    >
      <div className="space-y-4">
        {err ? (
          <p
            role="alert"
            className="rounded-xl bg-[var(--tg-danger-soft)] px-3 py-2 text-xs font-medium text-[var(--tg-danger)]"
          >
            {err}
          </p>
        ) : null}

        {creating || editingFolderId ? (
          <form onSubmit={(e) => void handleSubmit(e)} className="space-y-3">
            <input
              type="text"
              value={titleDraft}
              onChange={(e) => setTitleDraft(e.target.value)}
              maxLength={32}
              autoFocus
              placeholder={t.sidebar.folderNamePlaceholder}
              className="h-10 w-full rounded-xl border border-[var(--tg-border-strong)] bg-[var(--tg-bg-elevated)] px-3 text-sm text-[var(--tg-text-primary)] focus:border-[var(--tg-accent)] focus:outline-none"
            />

            <div className="max-h-56 space-y-1 overflow-y-auto rounded-xl border border-[var(--tg-border)] bg-[var(--tg-bg-elevated)] p-2">
              {conversations.map((c) => {
                const picked = selectedConvIds.has(c.id);
                const label =
                  c.peer?.displayName ||
                  (c.title === 'Direct Conversation'
                    ? t.chat.directFallbackTitle
                    : c.title);
                return (
                  <button
                    key={c.id}
                    type="button"
                    onClick={() => toggleConv(c.id)}
                    className={`flex w-full items-center justify-between gap-2 rounded-lg px-2.5 py-2 text-left text-xs transition-colors ${
                      picked
                        ? 'bg-[var(--tg-accent-soft)] text-[var(--tg-text-primary)]'
                        : 'hover:bg-[var(--tg-bg-hover)] text-[var(--tg-text-secondary)]'
                    }`}
                  >
                    <div className="flex min-w-0 items-center gap-2">
                      <UserAvatar name={label} avatarUrl={c.avatarUrl} size="xs" />
                      <span className="truncate font-medium">{label}</span>
                    </div>
                    <span
                      className={`inline-flex h-5 w-5 shrink-0 items-center justify-center rounded-full border ${
                        picked
                          ? 'border-[var(--tg-accent)] bg-[var(--tg-accent)] text-white'
                          : 'border-[var(--tg-border-strong)]'
                      }`}
                    >
                      {picked ? <Check className="h-3 w-3" /> : null}
                    </span>
                  </button>
                );
              })}
            </div>

            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => {
                  setCreating(false);
                  setEditingFolderId(null);
                }}
                className="inline-flex h-9 items-center rounded-xl border border-[var(--tg-border-strong)] px-3 text-xs font-medium text-[var(--tg-text-secondary)] hover:bg-[var(--tg-bg-hover)]"
              >
                {t.common.cancel}
              </button>
              <button
                type="submit"
                disabled={busy || !titleDraft.trim()}
                className="inline-flex h-9 items-center gap-1.5 rounded-xl bg-[var(--tg-accent)] px-4 text-xs font-semibold text-white hover:bg-[var(--tg-accent-hover)] disabled:opacity-50"
              >
                {busy ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : null}
                <span>{t.common.save}</span>
              </button>
            </div>
          </form>
        ) : (
          <>
            <button
              type="button"
              onClick={startCreate}
              className="flex h-10 w-full items-center justify-center gap-2 rounded-xl bg-[var(--tg-accent-soft)] text-xs font-semibold text-[var(--tg-accent)] hover:opacity-90"
            >
              <FolderPlus className="h-4 w-4" aria-hidden="true" />
              <span>{t.sidebar.newFolderBtn}</span>
            </button>

            {folders.length === 0 ? (
              <p className="py-4 text-center text-xs text-[var(--tg-text-muted)]">
                {t.sidebar.folderEmptyDesc}
              </p>
            ) : (
              <ul className="space-y-1.5">
                {folders.map((folder, index) => (
                  <li
                    key={folder.id}
                    className="flex items-center justify-between gap-2 rounded-xl border border-[var(--tg-border)] bg-[var(--tg-bg-elevated)] px-3 py-2"
                  >
                    <div className="min-w-0">
                      <p className="truncate text-sm font-semibold text-[var(--tg-text-primary)]">
                        {folder.title}
                      </p>
                      <p className="text-[11px] text-[var(--tg-text-muted)]">
                        {formatText(t.sidebar.folderChatsCount, {
                          count: folder.conversationIds.length,
                        })}
                      </p>
                    </div>
                    <div className="flex shrink-0 items-center gap-1">
                      <button
                        type="button"
                        disabled={index === 0}
                        onClick={() => moveOrder(index, -1)}
                        aria-label={t.sidebar.movePinUp}
                        className="inline-flex h-8 w-8 items-center justify-center rounded-lg text-[var(--tg-text-secondary)] hover:bg-[var(--tg-bg-hover)] disabled:opacity-35"
                      >
                        <ArrowUp className="h-3.5 w-3.5" />
                      </button>
                      <button
                        type="button"
                        disabled={index === folders.length - 1}
                        onClick={() => moveOrder(index, 1)}
                        aria-label={t.sidebar.movePinDown}
                        className="inline-flex h-8 w-8 items-center justify-center rounded-lg text-[var(--tg-text-secondary)] hover:bg-[var(--tg-bg-hover)] disabled:opacity-35"
                      >
                        <ArrowDown className="h-3.5 w-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => startEdit(folder)}
                        aria-label={t.sidebar.folderRenameAction}
                        className="inline-flex h-8 w-8 items-center justify-center rounded-lg text-[var(--tg-text-secondary)] hover:bg-[var(--tg-bg-hover)]"
                      >
                        <Pencil className="h-3.5 w-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => void onDeleteFolder(folder.id)}
                        aria-label={t.sidebar.folderDeleteAction}
                        className="inline-flex h-8 w-8 items-center justify-center rounded-lg text-[var(--tg-danger)] hover:bg-[var(--tg-danger-soft)]"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </>
        )}
      </div>
    </ModalDialog>
  );
}

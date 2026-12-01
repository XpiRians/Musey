'use client';

import { useCallback, useEffect, useState } from 'react';
import { AlertCircle, Loader2, Send } from 'lucide-react';
import type { MessageItem } from '@/contracts';
import {
  fetchMessagesApi,
  joinCommunityApi,
  sendMessageApi,
} from '@/client/api-client';
import { translateApiError } from '@/i18n';
import { useI18n } from '@/i18n/I18nProvider';
import { ModalDialog } from '@/components/common/ModalDialog';
import { UserAvatar } from '@/components/common/UserAvatar';

interface ChannelCommentsModalProps {
  open: boolean;
  channelPost: MessageItem | null;
  discussionGroupId: string | null;
  onClose: () => void;
  onCommentAdded?: () => void;
}

export function ChannelCommentsModal({
  open,
  channelPost,
  discussionGroupId,
  onClose,
  onCommentAdded,
}: ChannelCommentsModalProps) {
  const { locale, t } = useI18n();
  const [comments, setComments] = useState<MessageItem[]>([]);
  const [loading, setLoading] = useState(false);
  const [draft, setDraft] = useState('');
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [needsJoin, setNeedsJoin] = useState(false);

  const loadComments = useCallback(async () => {
    if (!discussionGroupId || !channelPost) return;
    setLoading(true);
    setError(null);
    setNeedsJoin(false);
    try {
      const res = await fetchMessagesApi(discussionGroupId, null, 50, undefined, null, {
        threadRootMessageId: channelPost.id,
      });
      if (!res.ok) {
        if (res.error.code === 'FORBIDDEN') {
          setNeedsJoin(true);
        } else {
          setError(translateApiError(locale, res.error.code, res.error.message));
        }
        return;
      }
      setComments(res.data);
    } finally {
      setLoading(false);
    }
  }, [channelPost, discussionGroupId, locale]);

  useEffect(() => {
    if (!open || !channelPost || !discussionGroupId) return;
    let cancelled = false;
    void fetchMessagesApi(discussionGroupId, null, 50, undefined, null, {
      threadRootMessageId: channelPost.id,
    }).then((res) => {
      if (cancelled) return;
      if (!res.ok) {
        if (res.error.code === 'FORBIDDEN') {
          setNeedsJoin(true);
        } else {
          setError(translateApiError(locale, res.error.code, res.error.message));
        }
        setLoading(false);
        return;
      }
      setNeedsJoin(false);
      setError(null);
      setComments(res.data);
      setLoading(false);
    });
    return () => {
      cancelled = true;
    };
  }, [channelPost, discussionGroupId, locale, open]);

  const handleJoinAndLoad = async () => {
    if (!discussionGroupId) return;
    setSending(true);
    setError(null);
    try {
      const res = await joinCommunityApi({ conversationId: discussionGroupId });
      if (!res.ok) {
        setError(translateApiError(locale, res.error.code, res.error.message));
        return;
      }
      await loadComments();
    } finally {
      setSending(false);
    }
  };

  const handleSendComment = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!discussionGroupId || !channelPost || !draft.trim() || sending) return;
    setSending(true);
    setError(null);
    try {
      const res = await sendMessageApi(discussionGroupId, {
        body: draft.trim(),
        kind: 'text',
        linkedChannelMessageId: channelPost.id,
        threadRootMessageId: channelPost.id,
        clientNonce:
          typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
            ? crypto.randomUUID()
            : `${Date.now()}`,
      });
      if (!res.ok) {
        if (res.error.code === 'FORBIDDEN') setNeedsJoin(true);
        setError(translateApiError(locale, res.error.code, res.error.message));
        return;
      }
      setDraft('');
      setComments((prev) => [...prev, res.data]);
      onCommentAdded?.();
    } finally {
      setSending(false);
    }
  };

  return (
    <ModalDialog
      open={open}
      onClose={onClose}
      title={t.community.commentsModalTitle}
      closeLabel={t.common.close}
    >
      <div className="space-y-4">
        {channelPost ? (
          <div className="rounded-xl border border-[var(--musey-border)] bg-[var(--musey-bg-elevated)] p-3 text-xs text-[var(--musey-text-secondary)]">
            <p className="line-clamp-3 whitespace-pre-wrap text-[var(--musey-text-primary)]">
              {channelPost.body || channelPost.attachments[0]?.fileName}
            </p>
          </div>
        ) : null}

        {error ? (
          <div
            role="alert"
            className="flex items-start gap-2 rounded-xl border border-[var(--musey-danger)] bg-[var(--musey-danger-soft)] px-3 py-2 text-xs text-[var(--musey-danger)]"
          >
            <AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden="true" />
            <span>{error}</span>
          </div>
        ) : null}

        {needsJoin ? (
          <div className="flex flex-col items-center gap-3 py-4 text-center">
            <p className="text-xs text-[var(--musey-text-secondary)]">
              {t.community.joinToCommentBtn}
            </p>
            <button
              type="button"
              disabled={sending}
              onClick={() => void handleJoinAndLoad()}
              className="inline-flex h-9 items-center gap-1.5 rounded-xl bg-[var(--musey-accent)] px-4 text-xs font-semibold text-white"
            >
              {sending ? <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" /> : null}
              <span>{t.community.joinBtn}</span>
            </button>
          </div>
        ) : loading ? (
          <p className="py-6 text-center text-xs text-[var(--musey-text-muted)]">
            {t.common.loading}
          </p>
        ) : (
          <>
            {comments.length === 0 ? (
              <p className="py-4 text-center text-xs text-[var(--musey-text-muted)]">
                {t.community.commentsEmpty}
              </p>
            ) : (
              <ul className="max-h-64 space-y-2.5 overflow-y-auto pr-1">
                {comments.map((c) => (
                  <li
                    key={c.id}
                    className="flex items-start gap-2.5 rounded-xl border border-[var(--musey-border)] bg-[var(--musey-bg-elevated)] p-2.5 text-xs"
                  >
                    <UserAvatar
                      name={c.authorProfile?.displayName || 'User'}
                      avatarUrl={c.authorProfile?.avatarUrl}
                      size="sm"
                    />
                    <div className="min-w-0 flex-1">
                      <p className="font-semibold text-[var(--musey-text-primary)]">
                        {c.authorProfile?.displayName || 'Member'}
                        {c.authorProfile?.username ? (
                          <span className="ml-1.5 font-mono text-[11px] font-normal text-[var(--musey-text-muted)]">
                            @{c.authorProfile.username}
                          </span>
                        ) : null}
                      </p>
                      <p className="mt-1 whitespace-pre-wrap break-words text-[var(--musey-text-secondary)]">
                        {c.body}
                      </p>
                    </div>
                  </li>
                ))}
              </ul>
            )}

            <form onSubmit={handleSendComment} className="flex items-center gap-2 pt-1">
              <input
                type="text"
                maxLength={2000}
                value={draft}
                onChange={(e) => setDraft(e.target.value)}
                placeholder={t.chat.composerPlaceholder}
                className="musey-input flex-1 rounded-xl border border-[var(--musey-border-strong)] bg-[var(--musey-bg-elevated)] px-3 text-xs text-[var(--musey-text-primary)]"
              />
              <button
                type="submit"
                disabled={sending || !draft.trim()}
                aria-label={t.chat.sendMessage}
                className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-[var(--musey-accent)] text-white disabled:opacity-50"
              >
                {sending ? (
                  <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                ) : (
                  <Send className="h-4 w-4" aria-hidden="true" />
                )}
              </button>
            </form>
          </>
        )}
      </div>
    </ModalDialog>
  );
}

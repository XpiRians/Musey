'use client';

import { useState } from 'react';
import {
  Bell,
  BellRing,
  CheckCheck,
  MessageSquare,
  UserPlus,
  Volume2,
  VolumeX,
} from 'lucide-react';
import type { NotificationItem, NotificationPreferencesDto } from '@/contracts';
import { formatText } from '@/i18n';
import { useI18n } from '@/i18n/I18nProvider';

interface NotificationsWorkspaceProps {
  notifications: NotificationItem[];
  preferences: NotificationPreferencesDto;
  onMarkAllRead: () => Promise<void>;
  onOpenConversation: (conversationId: string) => void;
  onUpdatePreferences: (
    patch: Partial<NotificationPreferencesDto>,
  ) => Promise<void>;
  onSavePushSubscription: (sub: {
    endpoint: string;
    p256dh: string;
    auth: string;
  }) => Promise<void>;
}

function arrayBufferToBase64Url(buf: ArrayBuffer | null): string {
  if (!buf) return '';
  const bytes = new Uint8Array(buf);
  let binary = '';
  for (let i = 0; i < bytes.length; i += 1) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

export function NotificationsWorkspace({
  notifications,
  preferences,
  onMarkAllRead,
  onOpenConversation,
  onUpdatePreferences,
  onSavePushSubscription,
}: NotificationsWorkspaceProps) {
  const { locale, t } = useI18n();
  const [pushMessage, setPushMessage] = useState<string | null>(null);
  const [busyMark, setBusyMark] = useState(false);

  const unreadCount = notifications.filter((n) => !n.isRead).length;

  const timeFormatter = new Intl.DateTimeFormat(
    locale === 'ru' ? 'ru-RU' : 'en-US',
    {
      hour: '2-digit',
      minute: '2-digit',
      day: 'numeric',
      month: 'short',
    },
  );

  const handleEnableBrowserAlerts = async () => {
    setPushMessage(null);
    if (typeof window === 'undefined' || !('Notification' in window)) {
      setPushMessage(t.notifications.pushUnsupported);
      return;
    }

    const permission = await Notification.requestPermission();
    if (permission !== 'granted') {
      setPushMessage(t.notifications.pushUnsupported);
      return;
    }

    await onUpdatePreferences({ browserNotificationsEnabled: true });
    setPushMessage(t.notifications.pushEnabledNotice);

    if ('serviceWorker' in navigator) {
      try {
        const reg = await navigator.serviceWorker.register('/sw.js');
        const vapidKey = process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY?.trim();
        if (vapidKey && 'pushManager' in reg) {
          const existingSub = await reg.pushManager.getSubscription();
          const sub =
            existingSub ??
            (await reg.pushManager.subscribe({
              userVisibleOnly: true,
              applicationServerKey: vapidKey,
            }));
          const endpoint = sub.endpoint;
          const p256dh = arrayBufferToBase64Url(sub.getKey('p256dh'));
          const auth = arrayBufferToBase64Url(sub.getKey('auth'));
          if (endpoint && p256dh && auth) {
            await onSavePushSubscription({ endpoint, p256dh, auth });
            await onUpdatePreferences({ pushEnabled: true });
          }
        }
      } catch {
        // Browser Notification API still works while tab is open/backgrounded.
      }
    }
  };

  return (
    <div className="mx-auto w-full max-w-2xl space-y-5 px-4 py-6 sm:px-6">
      <div className="rounded-2xl border border-[var(--musey-border)] bg-[var(--musey-bg-surface)] p-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-base font-bold text-[var(--musey-text-primary)]">
              {t.notifications.title}
            </h2>
            {unreadCount > 0 ? (
              <p className="mt-0.5 text-xs font-medium text-[var(--musey-accent)]">
                {formatText(t.notifications.unreadCountLabel, {
                  count: unreadCount,
                })}
              </p>
            ) : null}
          </div>

          {unreadCount > 0 ? (
            <button
              type="button"
              disabled={busyMark}
              onClick={() => {
                setBusyMark(true);
                void onMarkAllRead().finally(() => setBusyMark(false));
              }}
              className="inline-flex h-9 items-center gap-1.5 rounded-xl border border-[var(--musey-border-strong)] bg-[var(--musey-bg-elevated)] px-3 text-xs font-semibold text-[var(--musey-text-primary)] hover:bg-[var(--musey-bg-hover)] disabled:opacity-60"
            >
              <CheckCheck className="h-3.5 w-3.5" aria-hidden="true" />
              <span>{t.notifications.markAllRead}</span>
            </button>
          ) : null}
        </div>

        <div className="mt-4 space-y-2.5 border-t border-[var(--musey-border)] pt-4">
          <div className="flex items-center justify-between gap-3 rounded-xl border border-[var(--musey-border)] bg-[var(--musey-bg-elevated)] p-3">
            <div className="flex min-w-0 items-center gap-2.5">
              {preferences.soundEnabled ? (
                <Volume2
                  className="h-4 w-4 shrink-0 text-[var(--musey-accent)]"
                  aria-hidden="true"
                />
              ) : (
                <VolumeX
                  className="h-4 w-4 shrink-0 text-[var(--musey-text-muted)]"
                  aria-hidden="true"
                />
              )}
              <div className="min-w-0">
                <p className="text-xs font-semibold text-[var(--musey-text-primary)]">
                  {t.notifications.soundLabel}
                </p>
                <p className="text-[11px] text-[var(--musey-text-muted)]">
                  {t.notifications.soundDesc}
                </p>
              </div>
            </div>

            <button
              type="button"
              role="switch"
              aria-checked={preferences.soundEnabled}
              aria-label={t.notifications.soundLabel}
              onClick={() =>
                void onUpdatePreferences({
                  soundEnabled: !preferences.soundEnabled,
                })
              }
              className={`relative inline-flex h-6 w-11 shrink-0 cursor-pointer items-center rounded-full transition-colors ${
                preferences.soundEnabled
                  ? 'bg-[var(--musey-accent)]'
                  : 'bg-[var(--musey-border-strong)]'
              }`}
            >
              <span
                className={`inline-block h-4 w-4 transform rounded-full bg-white transition-transform ${
                  preferences.soundEnabled ? 'translate-x-6' : 'translate-x-1'
                }`}
              />
            </button>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[var(--musey-border)] bg-[var(--musey-bg-elevated)] p-3">
            <div className="flex min-w-0 flex-1 items-center gap-2.5">
              <BellRing
                className="h-4 w-4 shrink-0 text-[var(--musey-teal)]"
                aria-hidden="true"
              />
              <div className="min-w-0">
                <p className="text-xs font-semibold text-[var(--musey-text-primary)]">
                  {t.notifications.browserLabel}
                </p>
                <p className="text-[11px] text-[var(--musey-text-muted)]">
                  {t.notifications.browserDesc}
                </p>
              </div>
            </div>

            <button
              type="button"
              onClick={() => void handleEnableBrowserAlerts()}
              className="inline-flex h-8 shrink-0 items-center gap-1.5 rounded-lg bg-[var(--musey-accent-soft)] px-3 text-xs font-semibold text-[var(--musey-accent)] hover:opacity-90"
            >
              <Bell className="h-3.5 w-3.5" aria-hidden="true" />
              <span>{t.notifications.enablePushBtn}</span>
            </button>
          </div>

          {pushMessage ? (
            <p className="text-xs font-medium text-[var(--musey-teal)]">
              {pushMessage}
            </p>
          ) : null}
        </div>
      </div>

      {notifications.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-[var(--musey-border-strong)] bg-[var(--musey-bg-surface)] p-8 text-center">
          <div className="mx-auto mb-3 inline-flex h-11 w-11 items-center justify-center rounded-2xl bg-[var(--musey-accent-soft)] text-[var(--musey-accent)]">
            <Bell className="h-5 w-5" aria-hidden="true" />
          </div>
          <h3 className="text-sm font-semibold text-[var(--musey-text-primary)]">
            {t.notifications.emptyTitle}
          </h3>
          <p className="mx-auto mt-1.5 max-w-sm text-xs leading-relaxed text-[var(--musey-text-secondary)]">
            {t.notifications.emptyDescription}
          </p>
        </div>
      ) : (
        <ul className="space-y-2">
          {notifications.map((item) => {
            const rawBody =
              item.body === '[voice]'
                ? t.sidebar.voicePreview
                : item.body === '[media]'
                  ? t.sidebar.filePreview
                  : item.type === 'contact'
                    ? `${t.notifications.newContactTitle} (${item.body})`
                    : item.body;

            return (
              <li key={item.id}>
                <button
                  type="button"
                  disabled={!item.conversationId}
                  onClick={() => {
                    if (item.conversationId) {
                      onOpenConversation(item.conversationId);
                    }
                  }}
                  className={`flex w-full items-start gap-3 rounded-2xl border p-3.5 text-left transition-colors ${
                    item.isRead
                      ? 'border-[var(--musey-border)] bg-[var(--musey-bg-surface)]'
                      : 'border-[var(--musey-accent)]/40 bg-[var(--musey-accent-soft)]/30'
                  } ${
                    item.conversationId
                      ? 'hover:border-[var(--musey-accent)]'
                      : 'cursor-default'
                  }`}
                >
                  <div className="mt-0.5 inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-[var(--musey-accent-soft)] text-[var(--musey-accent)]">
                    {item.type === 'contact' ? (
                      <UserPlus className="h-4 w-4" aria-hidden="true" />
                    ) : (
                      <MessageSquare className="h-4 w-4" aria-hidden="true" />
                    )}
                  </div>

                  <div className="min-w-0 flex-1">
                    <div className="flex items-baseline justify-between gap-2">
                      <p className="truncate text-xs font-semibold text-[var(--musey-text-primary)]">
                        {item.title}
                      </p>
                      <span className="shrink-0 font-mono text-[10px] text-[var(--musey-text-muted)]">
                        {timeFormatter.format(new Date(item.createdAt))}
                      </span>
                    </div>
                    <p className="mt-0.5 truncate text-xs text-[var(--musey-text-secondary)]">
                      {rawBody}
                    </p>
                  </div>
                </button>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}

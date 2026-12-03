'use client';

import { useState } from 'react';
import {
  AlertCircle,
  Bell,
  BellRing,
  CheckCircle2,
  Eye,
  PhoneIncoming,
  Volume2,
  VolumeX,
} from 'lucide-react';
import type { NotificationPreferencesDto } from '@/contracts';
import { useI18n } from '@/i18n/I18nProvider';

interface NotificationsWorkspaceProps {
  preferences: NotificationPreferencesDto;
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

function readNotificationPermission(): NotificationPermission | 'unsupported' {
  if (typeof window === 'undefined' || !('Notification' in window)) {
    return 'unsupported';
  }
  return Notification.permission;
}

export function NotificationsWorkspace({
  preferences,
  onUpdatePreferences,
  onSavePushSubscription,
}: NotificationsWorkspaceProps) {
  const { t } = useI18n();
  const [pushMessage, setPushMessage] = useState<string | null>(null);
  const [permissionState, setPermissionState] = useState<
    NotificationPermission | 'unsupported'
  >(() => readNotificationPermission());
  const [busyPush, setBusyPush] = useState(false);

  const previewEnabled = preferences.previewEnabled !== false;
  const callsEnabled = preferences.callsEnabled !== false;

  const tryRegisterPush = async () => {
    const vapidKey = process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY?.trim();
    if (!vapidKey || typeof navigator === 'undefined' || !('serviceWorker' in navigator)) {
      return;
    }
    try {
      const reg = await navigator.serviceWorker.register('/sw.js');
      if (!('pushManager' in reg)) return;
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
    } catch {
      // Missing/invalid VAPID keys must not block local browser notifications.
    }
  };

  const handleToggleBrowserAlerts = async () => {
    if (busyPush) return;
    setPushMessage(null);

    if (preferences.browserNotificationsEnabled) {
      await onUpdatePreferences({ browserNotificationsEnabled: false });
      return;
    }

    if (typeof window === 'undefined' || !('Notification' in window)) {
      setPermissionState('unsupported');
      setPushMessage(t.notifications.pushUnsupported);
      return;
    }

    setBusyPush(true);
    try {
      const permission = await Notification.requestPermission();
      setPermissionState(permission);
      if (permission !== 'granted') {
        await onUpdatePreferences({ browserNotificationsEnabled: false });
        setPushMessage(
          permission === 'denied'
            ? t.notifications.deniedHint
            : t.notifications.pushUnsupported,
        );
        return;
      }

      await onUpdatePreferences({ browserNotificationsEnabled: true });
      setPushMessage(t.notifications.pushEnabledNotice);
      void tryRegisterPush();
    } finally {
      setBusyPush(false);
    }
  };

  const statusBadgeText =
    permissionState === 'granted'
      ? t.notifications.statusGranted
      : permissionState === 'denied'
        ? t.notifications.statusDenied
        : permissionState === 'default'
          ? t.notifications.statusDefault
          : t.notifications.pushUnsupported;

  return (
    <div className="mx-auto w-full max-w-2xl space-y-5 px-4 py-6 sm:px-6">
      <div className="rounded-2xl border border-[var(--musey-border)] bg-[var(--musey-bg-surface)] p-5">
        <div>
          <h2 className="text-base font-bold text-[var(--musey-text-primary)]">
            {t.notifications.title}
          </h2>
          <p className="mt-1 text-xs text-[var(--musey-text-secondary)]">
            {t.notifications.settingsSubtitle}
          </p>
        </div>

        <div className="mt-4 space-y-3 border-t border-[var(--musey-border)] pt-4">
          {/* 1. System / Browser Notifications */}
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[var(--musey-border)] bg-[var(--musey-bg-elevated)] p-3.5">
            <div className="flex min-w-0 flex-1 items-center gap-3">
              <BellRing
                className="h-4 w-4 shrink-0 text-[var(--musey-teal)]"
                aria-hidden="true"
              />
              <div className="min-w-0">
                <div className="flex flex-wrap items-center gap-2">
                  <p className="text-xs font-semibold text-[var(--musey-text-primary)]">
                    {t.notifications.browserLabel}
                  </p>
                  <span
                    className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[10px] font-semibold ${
                      permissionState === 'granted'
                        ? 'bg-[var(--musey-teal-soft)] text-[var(--musey-teal)]'
                        : permissionState === 'denied'
                          ? 'bg-[var(--musey-danger-soft)] text-[var(--musey-danger)]'
                          : 'bg-[var(--musey-bg-surface)] text-[var(--musey-text-muted)]'
                    }`}
                  >
                    {permissionState === 'granted' ? (
                      <CheckCircle2 className="h-3 w-3" aria-hidden="true" />
                    ) : permissionState === 'denied' ? (
                      <AlertCircle className="h-3 w-3" aria-hidden="true" />
                    ) : (
                      <Bell className="h-3 w-3" aria-hidden="true" />
                    )}
                    {statusBadgeText}
                  </span>
                </div>
                <p className="mt-0.5 text-[11px] text-[var(--musey-text-muted)]">
                  {t.notifications.browserDesc}
                </p>
              </div>
            </div>

            <button
              type="button"
              role="switch"
              disabled={busyPush}
              aria-checked={
                preferences.browserNotificationsEnabled &&
                permissionState === 'granted'
              }
              aria-label={t.notifications.browserLabel}
              onClick={() => void handleToggleBrowserAlerts()}
              className={`relative inline-flex h-6 w-11 shrink-0 cursor-pointer items-center rounded-full transition-colors disabled:opacity-60 ${
                preferences.browserNotificationsEnabled &&
                permissionState === 'granted'
                  ? 'bg-[var(--musey-accent)]'
                  : 'bg-[var(--musey-border-strong)]'
              }`}
            >
              <span
                className={`inline-block h-4 w-4 transform rounded-full bg-white transition-transform ${
                  preferences.browserNotificationsEnabled &&
                  permissionState === 'granted'
                    ? 'translate-x-6'
                    : 'translate-x-1'
                }`}
              />
            </button>
          </div>

          {permissionState === 'denied' ? (
            <div
              role="note"
              className="flex items-start gap-2 rounded-xl border border-[var(--musey-danger)]/40 bg-[var(--musey-danger-soft)] px-3.5 py-2.5 text-xs text-[var(--musey-danger)]"
            >
              <AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden="true" />
              <span>{t.notifications.deniedHint}</span>
            </div>
          ) : null}

          {pushMessage ? (
            <p
              role="status"
              className="text-xs font-medium text-[var(--musey-teal)]"
            >
              {pushMessage}
            </p>
          ) : null}

          {/* 2. Message Sound */}
          <div className="flex items-center justify-between gap-3 rounded-xl border border-[var(--musey-border)] bg-[var(--musey-bg-elevated)] p-3.5">
            <div className="flex min-w-0 items-center gap-3">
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

          {/* 3. Message Text Preview */}
          <div className="flex items-center justify-between gap-3 rounded-xl border border-[var(--musey-border)] bg-[var(--musey-bg-elevated)] p-3.5">
            <div className="flex min-w-0 items-center gap-3">
              <Eye
                className="h-4 w-4 shrink-0 text-[var(--musey-accent)]"
                aria-hidden="true"
              />
              <div className="min-w-0">
                <p className="text-xs font-semibold text-[var(--musey-text-primary)]">
                  {t.notifications.previewLabel}
                </p>
                <p className="text-[11px] text-[var(--musey-text-muted)]">
                  {t.notifications.previewDesc}
                </p>
              </div>
            </div>

            <button
              type="button"
              role="switch"
              aria-checked={previewEnabled}
              aria-label={t.notifications.previewLabel}
              onClick={() =>
                void onUpdatePreferences({ previewEnabled: !previewEnabled })
              }
              className={`relative inline-flex h-6 w-11 shrink-0 cursor-pointer items-center rounded-full transition-colors ${
                previewEnabled
                  ? 'bg-[var(--musey-accent)]'
                  : 'bg-[var(--musey-border-strong)]'
              }`}
            >
              <span
                className={`inline-block h-4 w-4 transform rounded-full bg-white transition-transform ${
                  previewEnabled ? 'translate-x-6' : 'translate-x-1'
                }`}
              />
            </button>
          </div>

          {/* 4. Incoming Call Alerts */}
          <div className="flex items-center justify-between gap-3 rounded-xl border border-[var(--musey-border)] bg-[var(--musey-bg-elevated)] p-3.5">
            <div className="flex min-w-0 items-center gap-3">
              <PhoneIncoming
                className="h-4 w-4 shrink-0 text-[var(--musey-teal)]"
                aria-hidden="true"
              />
              <div className="min-w-0">
                <p className="text-xs font-semibold text-[var(--musey-text-primary)]">
                  {t.notifications.callsLabel}
                </p>
                <p className="text-[11px] text-[var(--musey-text-muted)]">
                  {t.notifications.callsDesc}
                </p>
              </div>
            </div>

            <button
              type="button"
              role="switch"
              aria-checked={callsEnabled}
              aria-label={t.notifications.callsLabel}
              onClick={() =>
                void onUpdatePreferences({ callsEnabled: !callsEnabled })
              }
              className={`relative inline-flex h-6 w-11 shrink-0 cursor-pointer items-center rounded-full transition-colors ${
                callsEnabled
                  ? 'bg-[var(--musey-accent)]'
                  : 'bg-[var(--musey-border-strong)]'
              }`}
            >
              <span
                className={`inline-block h-4 w-4 transform rounded-full bg-white transition-transform ${
                  callsEnabled ? 'translate-x-6' : 'translate-x-1'
                }`}
              />
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}

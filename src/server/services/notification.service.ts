import type { SupabaseClient } from '@supabase/supabase-js';
import type {
  NotificationItem,
  NotificationPreferencesDto,
} from '@/contracts';

interface NotificationRow {
  id: string;
  actor_id: string | null;
  type: 'message' | 'contact' | 'mention' | 'reaction' | 'system';
  title: string;
  body: string;
  conversation_id: string | null;
  message_id: string | null;
  is_read: boolean;
  created_at: string;
}

const DEFAULT_PREFS: NotificationPreferencesDto = {
  soundEnabled: true,
  browserNotificationsEnabled: false,
  pushEnabled: false,
  previewEnabled: true,
  callsEnabled: true,
};

export async function listNotifications(
  supabase: SupabaseClient,
  userId: string,
  limit = 40,
): Promise<{ ok: true; data: NotificationItem[] }> {
  const safeLimit = Math.min(Math.max(limit, 1), 100);
  const { data, error } = await supabase
    .from('notifications')
    .select(
      'id, actor_id, type, title, body, conversation_id, message_id, is_read, created_at',
    )
    .eq('user_id', userId)
    .order('created_at', { ascending: false })
    .limit(safeLimit);

  if (error) {
    // Graceful empty fallback before migration 0006
    return { ok: true, data: [] };
  }

  const mapped: NotificationItem[] = ((data ?? []) as NotificationRow[]).map(
    (row) => ({
      id: row.id,
      type: row.type,
      title: row.title,
      body: row.body,
      conversationId: row.conversation_id,
      messageId: row.message_id,
      actorId: row.actor_id,
      isRead: row.is_read,
      createdAt: row.created_at,
    }),
  );

  return { ok: true, data: mapped };
}

export async function markNotificationsRead(
  supabase: SupabaseClient,
  userId: string,
  notificationIds?: string[],
): Promise<
  | { ok: true; data: { updated: true } }
  | { ok: false; code: 'INTERNAL_ERROR'; message: string }
> {
  let query = supabase
    .from('notifications')
    .update({ is_read: true })
    .eq('user_id', userId)
    .eq('is_read', false);

  if (notificationIds && notificationIds.length > 0) {
    query = query.in('id', notificationIds);
  }

  const { error } = await query;
  if (error && error.code !== '42P01') {
    return {
      ok: false,
      code: 'INTERNAL_ERROR',
      message: 'Could not mark notifications as read.',
    };
  }

  return { ok: true, data: { updated: true } };
}

export async function getNotificationPreferences(
  supabase: SupabaseClient,
  userId: string,
): Promise<{ ok: true; data: NotificationPreferencesDto }> {
  const { data, error } = await supabase
    .from('user_preferences')
    .select(
      'sound_enabled, browser_notifications_enabled, push_enabled, notification_preview_enabled, call_notifications_enabled',
    )
    .eq('user_id', userId)
    .maybeSingle();

  if (error?.code === '42703') {
    const legacy = await supabase
      .from('user_preferences')
      .select('sound_enabled, browser_notifications_enabled, push_enabled')
      .eq('user_id', userId)
      .maybeSingle();
    if (legacy.error || !legacy.data) return { ok: true, data: DEFAULT_PREFS };
    const row = legacy.data as {
      sound_enabled: boolean;
      browser_notifications_enabled: boolean;
      push_enabled: boolean;
    };
    return {
      ok: true,
      data: {
        soundEnabled: row.sound_enabled,
        browserNotificationsEnabled: row.browser_notifications_enabled,
        pushEnabled: row.push_enabled,
        previewEnabled: true,
        callsEnabled: true,
      },
    };
  }

  if (error || !data) {
    return { ok: true, data: DEFAULT_PREFS };
  }

  const row = data as {
    sound_enabled: boolean;
    browser_notifications_enabled: boolean;
    push_enabled: boolean;
    notification_preview_enabled?: boolean;
    call_notifications_enabled?: boolean;
  };

  return {
    ok: true,
    data: {
      soundEnabled: row.sound_enabled,
      browserNotificationsEnabled: row.browser_notifications_enabled,
      pushEnabled: row.push_enabled,
      previewEnabled: row.notification_preview_enabled ?? true,
      callsEnabled: row.call_notifications_enabled ?? true,
    },
  };
}

export async function updateNotificationPreferences(
  supabase: SupabaseClient,
  userId: string,
  patch: Partial<NotificationPreferencesDto>,
): Promise<
  | { ok: true; data: NotificationPreferencesDto }
  | { ok: false; code: 'INTERNAL_ERROR'; message: string }
> {
  const payload: Record<string, unknown> = { user_id: userId };
  if (patch.soundEnabled !== undefined) payload.sound_enabled = patch.soundEnabled;
  if (patch.browserNotificationsEnabled !== undefined) {
    payload.browser_notifications_enabled = patch.browserNotificationsEnabled;
  }
  if (patch.pushEnabled !== undefined) payload.push_enabled = patch.pushEnabled;
  if (patch.previewEnabled !== undefined) {
    payload.notification_preview_enabled = patch.previewEnabled;
  }
  if (patch.callsEnabled !== undefined) {
    payload.call_notifications_enabled = patch.callsEnabled;
  }

  const { data, error } = await supabase
    .from('user_preferences')
    .upsert(payload, { onConflict: 'user_id' })
    .select(
      'sound_enabled, browser_notifications_enabled, push_enabled, notification_preview_enabled, call_notifications_enabled',
    )
    .single();

  if (error?.code === '42703') {
    const legacyPayload: Record<string, unknown> = { user_id: userId };
    if (patch.soundEnabled !== undefined) legacyPayload.sound_enabled = patch.soundEnabled;
    if (patch.browserNotificationsEnabled !== undefined) {
      legacyPayload.browser_notifications_enabled = patch.browserNotificationsEnabled;
    }
    if (patch.pushEnabled !== undefined) legacyPayload.push_enabled = patch.pushEnabled;
    const legacy = await supabase
      .from('user_preferences')
      .upsert(legacyPayload, { onConflict: 'user_id' })
      .select('sound_enabled, browser_notifications_enabled, push_enabled')
      .single();
    if (!legacy.error && legacy.data) {
      const row = legacy.data as {
        sound_enabled: boolean;
        browser_notifications_enabled: boolean;
        push_enabled: boolean;
      };
      return {
        ok: true,
        data: {
          soundEnabled: row.sound_enabled,
          browserNotificationsEnabled: row.browser_notifications_enabled,
          pushEnabled: row.push_enabled,
          previewEnabled: patch.previewEnabled ?? true,
          callsEnabled: patch.callsEnabled ?? true,
        },
      };
    }
  }

  if (error) {
    if (error.code === '42P01') {
      return {
        ok: false,
        code: 'INTERNAL_ERROR',
        message: 'Notification preferences require migration 0006.',
      };
    }
    return {
      ok: false,
      code: 'INTERNAL_ERROR',
      message: 'Could not update notification settings.',
    };
  }

  const row = data as {
    sound_enabled: boolean;
    browser_notifications_enabled: boolean;
    push_enabled: boolean;
    notification_preview_enabled?: boolean;
    call_notifications_enabled?: boolean;
  };

  return {
    ok: true,
    data: {
      soundEnabled: row.sound_enabled,
      browserNotificationsEnabled: row.browser_notifications_enabled,
      pushEnabled: row.push_enabled,
      previewEnabled: row.notification_preview_enabled ?? true,
      callsEnabled: row.call_notifications_enabled ?? true,
    },
  };
}

export async function savePushSubscription(
  supabase: SupabaseClient,
  userId: string,
  sub: { endpoint: string; p256dh: string; auth: string; userAgent?: string | null },
): Promise<
  | { ok: true; data: { subscribed: true } }
  | { ok: false; code: 'INTERNAL_ERROR'; message: string }
> {
  const { error } = await supabase.from('push_subscriptions').upsert(
    {
      user_id: userId,
      endpoint: sub.endpoint,
      p256dh: sub.p256dh,
      auth: sub.auth,
      user_agent: sub.userAgent ?? null,
    },
    { onConflict: 'user_id,endpoint' },
  );

  if (error) {
    return {
      ok: false,
      code: 'INTERNAL_ERROR',
      message: 'Could not save push subscription.',
    };
  }

  return { ok: true, data: { subscribed: true } };
}

export async function removePushSubscription(
  supabase: SupabaseClient,
  userId: string,
  endpoint?: string,
): Promise<{ ok: true; data: { removed: true } }> {
  let query = supabase
    .from('push_subscriptions')
    .delete()
    .eq('user_id', userId);
  if (endpoint) {
    query = query.eq('endpoint', endpoint);
  }
  await query;
  return { ok: true, data: { removed: true } };
}

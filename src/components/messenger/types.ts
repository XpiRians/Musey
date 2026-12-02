import type { MessageKind } from '@/contracts';

export type NavSection =
  | 'chats'
  | 'contacts'
  | 'profile'
  | 'notifications'
  | 'settings';

export type ConversationFilter = 'all' | 'direct' | 'group' | 'channel';

export type MobilePane = 'list' | 'workspace';

export type SettingsTab = 'appearance' | 'account' | 'privacy' | 'platform';

export type UiActionResult = { ok: true } | { ok: false; error: string };

export type RealtimeConnectionState =
  | 'connecting'
  | 'connected'
  | 'reconnecting'
  | 'offline';

export interface RealtimeMessageRecord {
  id: string;
  conversation_id: string;
  sender_id: string;
  reply_to_id?: string | null;
  forwarded_from_message_id?: string | null;
  forwarded_from_user_id?: string | null;
  topic_id?: string | null;
  kind: MessageKind;
  body: string | null;
  client_nonce: string | null;
  created_at: string;
  edited_at: string | null;
  deleted_at: string | null;
}

export interface RealtimeMessageEvent {
  type:
    | 'INSERT'
    | 'UPDATE'
    | 'DELETE'
    | 'ATTACHMENT_UPDATE'
    | 'REACTION_UPDATE';
  row: RealtimeMessageRecord;
}

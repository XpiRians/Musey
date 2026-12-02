export type RealtimeEventType =
  | 'message.created'
  | 'message.updated'
  | 'message.deleted'
  | 'typing.start'
  | 'typing.stop'
  | 'presence.sync'
  | 'read_receipt.updated'
  | 'notification.created';

export interface RealtimeEnvelope<T = unknown> {
  event: RealtimeEventType;
  conversationId?: string;
  actorId: string;
  timestamp: string;
  payload: T;
}

export interface TypingEventPayload {
  conversationId: string;
  userId: string;
  username: string;
  isTyping: boolean;
}

export const REALTIME_CHANNELS = {
  userInbox: (userId: string) => `musey:user:${userId}`,
  conversation: (conversationId: string) => `musey:conv:${conversationId}`,
  call: (callId: string) => `musey:call:${callId}`,
  presenceGlobal: () => 'musey:presence:global',
} as const;

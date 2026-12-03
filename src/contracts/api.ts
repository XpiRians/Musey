export type ApiErrorCode =
  | 'BAD_REQUEST'
  | 'UNAUTHORIZED'
  | 'FORBIDDEN'
  | 'NOT_FOUND'
  | 'CONFLICT'
  | 'VALIDATION_ERROR'
  | 'RATE_LIMITED'
  | 'NOT_IMPLEMENTED'
  | 'INTERNAL_ERROR'
  | 'INVALID_CREDENTIALS'
  | 'EMAIL_NOT_VERIFIED'
  | 'EMAIL_ALREADY_REGISTERED'
  | 'USERNAME_TAKEN'
  | 'INVALID_OR_EXPIRED_TOKEN';

export interface ApiErrorPayload {
  code: ApiErrorCode;
  message: string;
  details?: unknown;
}

export interface ApiPaginationMeta {
  cursor?: string | null;
  hasMore?: boolean;
  total?: number;
  inviteInvalid?: boolean;
}

export interface ApiSuccess<T> {
  ok: true;
  data: T;
  meta?: ApiPaginationMeta;
}

export interface ApiFailure {
  ok: false;
  error: ApiErrorPayload;
}

export type ApiResponse<T> = ApiSuccess<T> | ApiFailure;

export type ClientPlatform = 'web' | 'android' | 'windows';

export interface ApiClientHeaders {
  'X-Musey-Platform': ClientPlatform;
  'X-Musey-Client-Version': string;
  Authorization?: string;
}

export interface HealthStatusDto {
  service: 'musey-api';
  version: string;
  stage: number;
  status: 'healthy';
  timestamp: string;
  supabaseConfigured: boolean;
  capabilities: {
    auth: boolean;
    profiles: boolean;
    messaging: boolean;
    attachments: boolean;
    groupsAndChannels: boolean;
    notifications: boolean;
    callsAndStories: boolean;
  };
}

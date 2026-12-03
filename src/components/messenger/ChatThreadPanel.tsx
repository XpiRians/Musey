'use client';

import { useCallback, useEffect, useId, useRef, useState } from 'react';
import {
  AlertCircle,
  ArrowDown,
  Bell,
  BellOff,
  Check,
  CheckCheck,
  CheckSquare,
  ChevronUp,
  Clock,
  Copy,
  Eye,
  FileText,
  Film,
  Forward,
  Image as ImageIcon,
  Loader2,
  Lock,
  MessageCircle,
  Mic,
  MoreHorizontal,
  Paperclip,
  Pause,
  Pencil,
  Pin,
  PinOff,
  Play,
  Plus,
  Reply,
  RotateCcw,
  Search,
  Send,
  Smile,
  Trash2,
  Unlock,
  Video,
  X,
} from 'lucide-react';
import {
  ATTACHMENT_SIZE_LIMITS,
  formatDurationMs,
  formatFileSize,
  inferAttachmentKindFromMime,
  isBlockedAttachmentFile,
  MAX_ATTACHMENTS_PER_MESSAGE,
  normalizeMimeType,
  REALTIME_CHANNELS,
  type AppearanceSettingsDto,
  type AttachmentKind,
  type AttachmentMeta,
  type ContactItem,
  type ConversationMemberItem,
  type ConversationSummary,
  type ConversationTopicItem,
  type MentionMeta,
  type MessageItem,
  type MessageKind,
  type PublicConversationSearchResult,
} from '@/contracts';
import {
  cancelPendingAttachmentApi,
  createAttachmentUploadSessionApi,
  createTopicApi,
  deleteMessageApi,
  deleteTopicApi,
  editMessageApi,
  fetchAttachmentAccessUrlApi,
  fetchMessageByIdApi,
  fetchMessagesApi,
  joinCommunityApi,
  listCommunityMembersApi,
  listTopicsApi,
  openDirectConversationApi,
  pinConversationMessageApi,
  recordChannelViewsApi,
  searchPublicCommunitiesApi,
  sendMessageApi,
  toggleReactionApi,
  updateTopicApi,
  uploadFileToSignedUrlApi,
} from '@/client/api-client';
import {
  getPatternDataUri,
  WALLPAPER_GRADIENTS,
} from '@/client/appearance';
import {
  AUDIO_DEVICES_CHANGED_EVENT,
  buildAudioConstraints,
  getStoredAudioInputId,
} from '@/client/audio-devices';
import { optimizePhotoBeforeUpload } from '@/client/media-optimizer';
import {
  getSupabaseBrowserClient,
  syncSupabaseRealtimeAuth,
} from '@/client/supabase';
import { formatText, translateApiError } from '@/i18n';
import { useI18n } from '@/i18n/I18nProvider';
import { ModalDialog } from '@/components/common/ModalDialog';
import { MessageThreadSkeleton } from '@/components/common/TgSkeleton';
import { useToast } from '@/components/common/TgToast';
import { UserAvatar } from '@/components/common/UserAvatar';
import { GlobalMediaBar } from './GlobalMediaBar';
import { MediaLightboxModal } from './MediaLightboxModal';
import { MessageAttachmentView } from './MessageAttachmentView';
import type { ActiveVoicePlaybackControl } from './VoiceMessagePlayer';
import type {
  RealtimeConnectionState,
  RealtimeMessageEvent,
  RealtimeMessageRecord,
} from './types';

const QUICK_REACTIONS = ['❤️', '👍', '🔥', '😂', '😮', '😢', '🙏'];
const EXTRA_REACTIONS = [
  '🎉', '👏', '🤯', '🥰', '😎', '🤔',
  '💯', '✨', '🚀', '🤝', '💔', '👀',
  '🫡', '😇', '😴', '🥳', '⚡', '🌟',
];

interface ChatThreadPanelProps {
  conversation: ConversationSummary;
  conversations?: ConversationSummary[];
  contacts?: ContactItem[];
  appearance?: AppearanceSettingsDto;
  currentUserId: string;
  realtimeState: RealtimeConnectionState;
  isPeerOnline: boolean;
  syncVersion: number;
  subscribeToMessages: (
    listener: (event: RealtimeMessageEvent) => void,
  ) => () => void;
  onConversationActivity: (
    conversationId: string,
    preview: string,
    senderId: string,
    createdAt: string,
  ) => void;
  onConversationRead: (conversationId: string, readUntil?: string) => void;
  onConversationPinnedMessage?: (
    conversationId: string,
    pinnedMessageId: string | null,
  ) => void;
  onOpenComments?: (post: MessageItem) => void;
  onOpenProfile?: (userId: string) => void;
  onSelectConversation?: (conversationId: string) => void;
  onCommunityJoined?: (conversation: ConversationSummary) => void;
  onPeerTypingChange?: (isTyping: boolean) => void;
  onVideoNoteStart?: (onRecorded: (file: File, durationMs: number) => void) => void;
  onVideoNoteGesture?: (
    cancelRatio: number,
    lockRatio: number,
    shouldLock: boolean,
  ) => void;
  onVideoNoteRelease?: (canceled: boolean) => void;
  onGlobalPlaybackChange?: (control: ActiveVoicePlaybackControl | null) => void;
}

interface UiMessage extends MessageItem {
  deliveryState?: 'sending' | 'sent' | 'failed';
  retryKind?: 'text' | 'media' | 'voice';
  retryAttachmentIds?: string[];
}

interface StagedAttachment {
  localId: string;
  file: File;
  kind: AttachmentKind;
  previewUrl: string | null;
  fileName: string;
  mimeType: string;
  byteSize: number;
  width: number | null;
  height: number | null;
  durationMs: number | null;
  waveform: number[] | null;
  status: 'uploading' | 'ready' | 'error';
  progress: number;
  attachmentId?: string;
  uploadedMeta?: AttachmentMeta;
  error?: string;
  abortController?: AbortController;
}

function mapRealtimeRow(row: RealtimeMessageRecord): UiMessage {
  return {
    id: row.id,
    conversationId: row.conversation_id,
    senderId: row.sender_id,
    replyToId: null,
    forwardedFromMessageId: row.forwarded_from_message_id ?? null,
    forwardedFromUserId: row.forwarded_from_user_id ?? null,
    topicId: row.topic_id ?? null,
    kind: row.kind,
    body: row.body,
    attachments: [],
    reactions: [],
    clientNonce: row.client_nonce,
    isEdited: Boolean(row.edited_at),
    editedAt: row.edited_at,
    deletedAt: row.deleted_at,
    createdAt: row.created_at,
    deliveryState: 'sent',
  };
}

const WINDOW_SIZE = 72;
const WINDOW_THRESHOLD = 90;
const WINDOW_OVERSCAN = 28;
const ESTIMATED_MSG_HEIGHT = 72;

interface MessageWindowRange {
  start: number;
  end: number;
  topSpacerPx: number;
  bottomSpacerPx: number;
}

function formatVoiceTimerMs(ms: number): string {
  const safe = Math.max(0, ms);
  const mins = Math.floor(safe / 60_000);
  const secs = Math.floor((safe % 60_000) / 1000);
  const tenths = Math.floor((safe % 1000) / 100);
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')},${tenths}`;
}

function createClientNonce(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  const bytes = new Uint8Array(16);
  crypto.getRandomValues(bytes);
  return Array.from(bytes, (byte) => byte.toString(16).padStart(2, '0')).join('');
}

function mergeMessages(existing: UiMessage[], incoming: UiMessage): UiMessage[] {
  const index = existing.findIndex(
    (m) =>
      m.id === incoming.id ||
      (incoming.clientNonce && m.clientNonce === incoming.clientNonce),
  );

  if (index >= 0) {
    const prev = existing[index];
    const next = [...existing];
    const preserveAttachments =
      incoming.attachments.length === 0 && prev.attachments.length > 0;
    next[index] = {
      ...incoming,
      attachments: preserveAttachments ? prev.attachments : incoming.attachments,
      deliveryState: incoming.deliveryState ?? 'sent',
    };
    return next;
  }

  return [...existing, incoming].sort((a, b) => {
    const diff = Date.parse(a.createdAt) - Date.parse(b.createdAt);
    return diff !== 0 ? diff : a.id.localeCompare(b.id);
  });
}

function downsampleWaveform(samples: number[], targetBars = 28): number[] {
  if (samples.length === 0) {
    return Array.from({ length: targetBars }, () => 26);
  }
  if (samples.length <= targetBars) {
    return samples.map((v) => Math.max(15, Math.min(100, Math.round(v))));
  }
  const chunkSize = samples.length / targetBars;
  const bars: number[] = [];
  for (let i = 0; i < targetBars; i += 1) {
    const start = Math.floor(i * chunkSize);
    const end = Math.max(start + 1, Math.floor((i + 1) * chunkSize));
    let sum = 0;
    for (let j = start; j < end; j += 1) {
      sum += samples[j] ?? 20;
    }
    bars.push(Math.max(15, Math.min(100, Math.round(sum / (end - start)))));
  }
  return bars;
}

function pickSupportedRecorderMime(): {
  recorderMime: string | undefined;
  mimeType: string;
  ext: string;
} {
  if (typeof MediaRecorder === 'undefined') {
    return { recorderMime: undefined, mimeType: 'audio/webm', ext: 'webm' };
  }
  const candidates = [
    { mime: 'audio/webm;codecs=opus', clean: 'audio/webm', ext: 'webm' },
    { mime: 'audio/webm', clean: 'audio/webm', ext: 'webm' },
    { mime: 'audio/mp4;codecs=mp4a.40.2', clean: 'audio/mp4', ext: 'm4a' },
    { mime: 'audio/mp4', clean: 'audio/mp4', ext: 'm4a' },
    { mime: 'audio/ogg;codecs=opus', clean: 'audio/ogg', ext: 'ogg' },
    { mime: 'audio/ogg', clean: 'audio/ogg', ext: 'ogg' },
  ];
  for (const item of candidates) {
    if (MediaRecorder.isTypeSupported(item.mime)) {
      return { recorderMime: item.mime, mimeType: item.clean, ext: item.ext };
    }
  }
  return { recorderMime: undefined, mimeType: 'audio/webm', ext: 'webm' };
}

function inferKindWithFallback(file: File): AttachmentKind | null {
  const byMime = inferAttachmentKindFromMime(file.type);
  if (byMime) return byMime;
  const name = file.name.toLowerCase();
  if (/\.(pdf|txt|csv|json|zip|doc|docx|xls|xlsx|ppt|pptx)$/.test(name)) {
    return 'document';
  }
  return null;
}

function inferFallbackMime(file: File, kind: AttachmentKind): string {
  const normalized = normalizeMimeType(file.type);
  if (normalized) return normalized;
  if (kind !== 'document') return '';
  const name = file.name.toLowerCase();
  if (name.endsWith('.pdf')) return 'application/pdf';
  if (name.endsWith('.txt')) return 'text/plain';
  if (name.endsWith('.csv')) return 'text/csv';
  if (name.endsWith('.json')) return 'application/json';
  if (name.endsWith('.zip')) return 'application/zip';
  if (name.endsWith('.doc')) return 'application/msword';
  if (name.endsWith('.docx')) {
    return 'application/vnd.openxmlformats-officedocument.wordprocessingml.document';
  }
  if (name.endsWith('.xls')) return 'application/vnd.ms-excel';
  if (name.endsWith('.xlsx')) {
    return 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
  }
  if (name.endsWith('.ppt')) return 'application/vnd.ms-powerpoint';
  if (name.endsWith('.pptx')) {
    return 'application/vnd.openxmlformats-officedocument.presentationml.presentation';
  }
  return '';
}

const MESSAGE_LINK_OR_INVITE_RE =
  /(https?:\/\/[^\s<>]+)|(@?musey_[A-Za-z0-9_-]+)/g;
const INVITE_URL_CAPTURE_RE = /\/invite\/(musey_[A-Za-z0-9_-]+)/;
const TRAILING_URL_PUNCT_RE = /[.,;:!?)\]]+$/;

type MessageTextToken =
  | { type: 'text'; text: string }
  | { type: 'invite'; label: string; code: string }
  | { type: 'link'; label: string; href: string };

function tokenizeMessageText(text: string): MessageTextToken[] {
  const tokens: MessageTextToken[] = [];
  let lastIndex = 0;
  MESSAGE_LINK_OR_INVITE_RE.lastIndex = 0;
  let match: RegExpExecArray | null;

  while ((match = MESSAGE_LINK_OR_INVITE_RE.exec(text)) !== null) {
    const start = match.index;
    const rawMatch = match[0];
    const isUrl = Boolean(match[1]);

    if (!isUrl) {
      const prevChar = start > 0 ? text[start - 1] : '';
      if (start > 0 && !/[\s(\["'«>,]/.test(prevChar)) {
        continue;
      }
      if (start > lastIndex) {
        tokens.push({ type: 'text', text: text.slice(lastIndex, start) });
      }
      tokens.push({
        type: 'invite',
        label: rawMatch,
        code: rawMatch.replace(/^@+/, ''),
      });
      lastIndex = start + rawMatch.length;
      continue;
    }

    let cleanUrl = rawMatch;
    const punctMatch = cleanUrl.match(TRAILING_URL_PUNCT_RE);
    if (punctMatch) {
      cleanUrl = cleanUrl.slice(0, cleanUrl.length - punctMatch[0].length);
    }
    if (!cleanUrl) continue;

    if (start > lastIndex) {
      tokens.push({ type: 'text', text: text.slice(lastIndex, start) });
    }

    const inviteInUrl = cleanUrl.match(INVITE_URL_CAPTURE_RE);
    if (inviteInUrl) {
      tokens.push({
        type: 'invite',
        label: cleanUrl,
        code: inviteInUrl[1],
      });
    } else {
      tokens.push({
        type: 'link',
        label: cleanUrl,
        href: cleanUrl,
      });
    }
    lastIndex = start + cleanUrl.length;
    MESSAGE_LINK_OR_INVITE_RE.lastIndex = lastIndex;
  }

  if (lastIndex < text.length) {
    tokens.push({ type: 'text', text: text.slice(lastIndex) });
  }
  return tokens;
}

function FormattedMessageText({
  text,
  linkClassName,
  onInviteClick,
}: {
  text: string;
  linkClassName: string;
  onInviteClick: (code: string) => void;
}) {
  const tokens = tokenizeMessageText(text);
  return (
    <>
      {tokens.map((tok, idx) => {
        if (tok.type === 'invite') {
          return (
            <button
              key={`inv-${idx}`}
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                onInviteClick(tok.code);
              }}
              className={linkClassName}
            >
              {tok.label}
            </button>
          );
        }
        if (tok.type === 'link') {
          return (
            <a
              key={`lnk-${idx}`}
              href={tok.href}
              target="_blank"
              rel="noopener noreferrer"
              onClick={(e) => e.stopPropagation()}
              className={linkClassName}
            >
              {tok.label}
            </a>
          );
        }
        return <span key={`txt-${idx}`}>{tok.text}</span>;
      })}
    </>
  );
}

export function ChatThreadPanel({
  conversation,
  conversations = [],
  contacts = [],
  appearance,
  currentUserId,
  realtimeState,
  isPeerOnline,
  syncVersion,
  subscribeToMessages,
  onConversationActivity,
  onConversationRead,
  onConversationPinnedMessage,
  onOpenComments,
  onOpenProfile,
  onSelectConversation,
  onCommunityJoined,
  onPeerTypingChange,
  onVideoNoteStart,
  onVideoNoteGesture,
  onVideoNoteRelease,
  onGlobalPlaybackChange,
}: ChatThreadPanelProps) {
  const { locale, t } = useI18n();
  const { showToast } = useToast();

  const [invitePreviewOpen, setInvitePreviewOpen] = useState(false);
  const [invitePreviewLoading, setInvitePreviewLoading] = useState(false);
  const [invitePreviewCode, setInvitePreviewCode] = useState('');
  const [invitePreviewResult, setInvitePreviewResult] =
    useState<PublicConversationSearchResult | null>(null);
  const [inviteJoining, setInviteJoining] = useState(false);
  const inviteLookupAbortRef = useRef<AbortController | null>(null);

  const handleCloseInvitePreview = useCallback(() => {
    inviteLookupAbortRef.current?.abort();
    inviteLookupAbortRef.current = null;
    setInvitePreviewOpen(false);
    setInvitePreviewLoading(false);
    setInvitePreviewResult(null);
  }, []);

  const handleInviteTagClick = useCallback(
    async (rawCode: string) => {
      const normalized = rawCode.trim().replace(/^@+/, '');
      if (!normalized) return;

      inviteLookupAbortRef.current?.abort();
      const controller = new AbortController();
      inviteLookupAbortRef.current = controller;

      setInvitePreviewCode(normalized);
      setInvitePreviewResult(null);
      setInvitePreviewLoading(true);
      setInvitePreviewOpen(true);

      try {
        const res = await searchPublicCommunitiesApi(
          normalized,
          controller.signal,
        );
        if (controller.signal.aborted) return;

        if (!res.ok || res.meta?.inviteInvalid || res.data.length === 0) {
          setInvitePreviewOpen(false);
          setInvitePreviewLoading(false);
          showToast(t.community.inviteInvalidOrExpired, 'error');
          return;
        }

        const match =
          res.data.find((item) => item.inviteCode === normalized) ??
          res.data[0];
        setInvitePreviewResult(match);
        setInvitePreviewLoading(false);
      } catch (err) {
        if (err instanceof DOMException && err.name === 'AbortError') return;
        setInvitePreviewOpen(false);
        setInvitePreviewLoading(false);
        showToast(t.community.inviteInvalidOrExpired, 'error');
      }
    },
    [showToast, t.community.inviteInvalidOrExpired],
  );

  const handleConfirmJoinInvite = useCallback(async () => {
    if (!invitePreviewResult || inviteJoining) return;
    const alreadyMember =
      invitePreviewResult.isMember ||
      conversations.some((c) => c.id === invitePreviewResult.id);

    if (alreadyMember) {
      setInvitePreviewOpen(false);
      onSelectConversation?.(invitePreviewResult.id);
      return;
    }

    setInviteJoining(true);
    try {
      const res = await joinCommunityApi({
        code: invitePreviewResult.inviteCode || invitePreviewCode,
      });
      if (res.ok) {
        setInvitePreviewOpen(false);
        if (onCommunityJoined) {
          onCommunityJoined(res.data);
        } else {
          onSelectConversation?.(res.data.id);
        }
      } else {
        setInvitePreviewOpen(false);
        showToast(
          res.error.code === 'NOT_FOUND'
            ? t.community.inviteInvalidOrExpired
            : res.error.message || t.community.inviteInvalidOrExpired,
          'error',
        );
      }
    } finally {
      setInviteJoining(false);
    }
  }, [
    conversations,
    inviteJoining,
    invitePreviewCode,
    invitePreviewResult,
    onCommunityJoined,
    onSelectConversation,
    showToast,
    t.community.inviteInvalidOrExpired,
  ]);
  const composerId = useId();
  const scrollRef = useRef<HTMLDivElement>(null);
  const formRef = useRef<HTMLFormElement>(null);
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const attachMenuRef = useRef<HTMLDivElement>(null);
  const isNearBottomRef = useRef(true);
  const latestCursorRef = useRef<string | null>(null);
  const lastLoadedSyncRef = useRef<number>(syncVersion);
  const typingChannelRef = useRef<ReturnType<
    ReturnType<typeof getSupabaseBrowserClient>['channel']
  > | null>(null);
  const lastTypingSentAtRef = useRef<number>(0);
  const typingStopTimerRef = useRef<number | null>(null);
  const peerTypingTimerRef = useRef<number | null>(null);
  const onPeerTypingChangeRef = useRef(onPeerTypingChange);
  useEffect(() => {
    onPeerTypingChangeRef.current = onPeerTypingChange;
  }, [onPeerTypingChange]);

  const [messages, setMessages] = useState<UiMessage[]>([]);
  const [cursor, setCursor] = useState<string | null>(null);
  const [hasMore, setHasMore] = useState(false);
  const [loading, setLoading] = useState(true);
  const [loadingOlder, setLoadingOlder] = useState(false);
  const [loadErrorState, setLoadErrorState] = useState<{
    code?: string;
    message?: string;
  } | null>(null);
  const [peerTyping, setPeerTyping] = useState(false);

  const [draft, setDraft] = useState('');
  const [sending, setSending] = useState(false);
  const [showScrollDown, setShowScrollDown] = useState(false);
  const [unreadBelowCount, setUnreadBelowCount] = useState(0);
  const [animatingMsgMap, setAnimatingMsgMap] = useState<
    Record<string, 'send' | 'recv'>
  >({});
  const [todayDayKey, setTodayDayKey] = useState<string>(() =>
    new Date().toDateString(),
  );
  const [yesterdayDayKey, setYesterdayDayKey] = useState<string>(() =>
    new Date(Date.now() - 86_400_000).toDateString(),
  );
  const [todayYear, setTodayYear] = useState<number>(() =>
    new Date().getFullYear(),
  );
  const [stickyDateLabel, setStickyDateLabel] = useState<string>('');
  const [stickyDateVisible, setStickyDateVisible] = useState(false);
  const stickyDateTimerRef = useRef<number | null>(null);
  const msgHeightsRef = useRef<Map<string, number>>(new Map());
  const msgElementMapRef = useRef<Map<string, HTMLDivElement>>(new Map());
  const pendingScrollAnchorRef = useRef<{
    msgId: string;
    prevTop: number;
    wasAtTop: boolean;
  } | null>(null);
  const scrollRafRef = useRef<number | null>(null);
  const [windowRange, setWindowRange] = useState<MessageWindowRange>({
    start: 0,
    end: WINDOW_SIZE,
    topSpacerPx: 0,
    bottomSpacerPx: 0,
  });
  const [confirmDeleteSelectedOpen, setConfirmDeleteSelectedOpen] =
    useState(false);

  const [attachMenuOpen, setAttachMenuOpen] = useState(false);
  const [fileAccept, setFileAccept] = useState('*/*');
  const [forcedKind, setForcedKind] = useState<AttachmentKind | null>(null);
  const [stagedAttachments, setStagedAttachments] = useState<
    StagedAttachment[]
  >([]);
  const [composerError, setComposerError] = useState<string | null>(null);
  const [dragActive, setDragActive] = useState(false);
  const [lightboxAttId, setLightboxAttId] = useState<string | null>(null);

  const [recording, setRecording] = useState(false);
  const [recordingDurationMs, setRecordingDurationMs] = useState(0);
  const [recordingLevel, setRecordingLevel] = useState(0);
  const [liveWaveBars, setLiveWaveBars] = useState<number[]>([]);
  const [voiceLocked, setVoiceLocked] = useState(false);
  const [voiceCancelRatio, setVoiceCancelRatio] = useState(0);
  const [voiceLockRatio, setVoiceLockRatio] = useState(0);
  const [recordMode, setRecordMode] = useState<'voice' | 'video_note'>('voice');
  const [activeVoiceControl, setActiveVoiceControl] =
    useState<ActiveVoicePlaybackControl | null>(null);
  const onGlobalPlaybackChangeRef = useRef(onGlobalPlaybackChange);
  useEffect(() => {
    onGlobalPlaybackChangeRef.current = onGlobalPlaybackChange;
  }, [onGlobalPlaybackChange]);
  const [popReactionKey, setPopReactionKey] = useState<string | null>(null);
  const [emojiGridOpen, setEmojiGridOpen] = useState(false);
  const [longPressingMsgId, setLongPressingMsgId] = useState<string | null>(null);

  const voiceHoldRef = useRef<{
    mode: 'voice' | 'video_note';
    pointerId: number;
    startX: number;
    startY: number;
    holdTimer: number | null;
    started: boolean;
    locked: boolean;
    vibratedCancel: boolean;
    cancelRatio: number;
    cleanupWindow?: () => void;
  } | null>(null);

  const [sendOriginalPhoto, setSendOriginalPhoto] = useState(false);
  const [replyingTo, setReplyingTo] = useState<UiMessage | null>(null);
  const [editingMessage, setEditingMessage] = useState<UiMessage | null>(null);
  const [forwardingMessages, setForwardingMessages] = useState<UiMessage[]>([]);
  const [forwardSearch, setForwardSearch] = useState('');
  const [forwardingBusyKey, setForwardingBusyKey] = useState<string | null>(null);
  const [selectionMode, setSelectionMode] = useState(false);
  const [selectedMsgIds, setSelectedMsgIds] = useState<Set<string>>(
    () => new Set(),
  );
  const [actionMenuMsg, setActionMenuMsg] = useState<UiMessage | null>(null);
  const [swipeState, setSwipeState] = useState<{
    msgId: string;
    offsetX: number;
  } | null>(null);
  const [highlightedMsgId, setHighlightedMsgId] = useState<string | null>(null);
  const [confirmDeleteMsg, setConfirmDeleteMsg] = useState<UiMessage | null>(null);
  const [deletingBusy, setDeletingBusy] = useState(false);
  const [copiedMsgId, setCopiedMsgId] = useState<string | null>(null);
  const [pinnedBannerMessage, setPinnedBannerMessage] = useState<MessageItem | null>(null);
  const [topics, setTopics] = useState<ConversationTopicItem[]>([]);
  const [activeTopicId, setActiveTopicId] = useState<string | null>(null);
  const [newTopicOpen, setNewTopicOpen] = useState(false);
  const [newTopicTitle, setNewTopicTitle] = useState('');
  const [newTopicEmoji, setNewTopicEmoji] = useState('💬');
  const [creatingTopic, setCreatingTopic] = useState(false);
  const [searchOpen, setSearchOpen] = useState(false);
  const touchGestureRef = useRef<{
    msgId: string;
    startX: number;
    startY: number;
    lockedAxis: 'x' | 'y' | null;
    vibratedSwipe: boolean;
    longPressTimer: number | null;
  } | null>(null);
  const [historyQuery, setHistoryQuery] = useState('');
  const [debouncedHistoryQuery, setDebouncedHistoryQuery] = useState('');
  const [reactionPickerMsgId, setReactionPickerMsgId] = useState<string | null>(null);
  const [communityMembers, setCommunityMembers] = useState<ConversationMemberItem[]>([]);
  const [isRestrictedNow, setIsRestrictedNow] = useState(false);
  const viewedPostIdsRef = useRef<Set<string>>(new Set());

  const isGroup = conversation.type === 'group';
  const isChannel = conversation.type === 'channel';
  const isCommunity = isGroup || isChannel;
  const isOwnerRole = conversation.myRole === 'owner';
  const isAdminRole = conversation.myRole === 'admin';
  const adminPerms = conversation.myAdminPermissions ?? {};
  const memberPerms = {
    canSendMessages: true,
    canSendMedia: true,
    canSendDocuments: true,
    canSendVoice: true,
    canAddMembers: false,
    canCreateTopics: false,
    canPinMessages: false,
    ...(conversation.defaultMemberPermissions ?? {}),
    ...(conversation.myMemberPermissions ?? {}),
  };

  const activeTopic =
    activeTopicId ? topics.find((item) => item.id === activeTopicId) ?? null : null;

  const canManageTopics =
    isGroup &&
    (isOwnerRole || Boolean(isAdminRole && adminPerms.canManageTopics));
  const canCreateTopic =
    isGroup &&
    Boolean(conversation.topicsEnabled) &&
    (canManageTopics || (!isRestrictedNow && memberPerms.canCreateTopics));
  const canPinMessage =
    !isCommunity ||
    isOwnerRole ||
    Boolean(isAdminRole && adminPerms.canPinMessages) ||
    (!isRestrictedNow && memberPerms.canPinMessages);
  const canDeleteOtherMessage =
    isCommunity &&
    (isOwnerRole || Boolean(isAdminRole && adminPerms.canDeleteMessages));
  const canEditChannelPost =
    isChannel &&
    (isOwnerRole || Boolean(isAdminRole && adminPerms.canEditMessages));
  const canPost = isChannel
    ? isOwnerRole || Boolean(isAdminRole && adminPerms.canPostMessages)
    : isGroup
      ? isOwnerRole ||
        isAdminRole ||
        (!isRestrictedNow &&
          memberPerms.canSendMessages &&
          !(activeTopic?.isClosed && !canManageTopics))
      : true;
  const canSendMedia =
    !isGroup || isOwnerRole || isAdminRole || memberPerms.canSendMedia;
  const canSendDocuments =
    !isGroup || isOwnerRole || isAdminRole || memberPerms.canSendDocuments;
  const canSendVoice =
    !isGroup || isOwnerRole || isAdminRole || memberPerms.canSendVoice;

  useEffect(() => {
    const untilIso = conversation.myRestrictedUntil;
    if (!untilIso) {
      const id = window.setTimeout(() => setIsRestrictedNow(false), 0);
      return () => window.clearTimeout(id);
    }
    const targetMs = Date.parse(untilIso);
    if (!Number.isFinite(targetMs)) {
      const id = window.setTimeout(() => setIsRestrictedNow(false), 0);
      return () => window.clearTimeout(id);
    }
    const remaining = targetMs - Date.now();
    const idOn = window.setTimeout(() => setIsRestrictedNow(remaining > 0), 0);
    let idOff: number | null = null;
    if (remaining > 0 && remaining < 86_400_000) {
      idOff = window.setTimeout(() => setIsRestrictedNow(false), remaining + 200);
    }
    return () => {
      window.clearTimeout(idOn);
      if (idOff) window.clearTimeout(idOff);
    };
  }, [conversation.myRestrictedUntil]);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      setDebouncedHistoryQuery(historyQuery.trim());
    }, 250);
    return () => window.clearTimeout(timer);
  }, [historyQuery]);

  useEffect(() => {
    if (!isGroup || !conversation.topicsEnabled) {
      return;
    }
    let cancelled = false;
    void listTopicsApi(conversation.id).then((res) => {
      if (!cancelled && res.ok) {
        setTopics(res.data);
      }
    });
    return () => {
      cancelled = true;
    };
  }, [conversation.id, conversation.topicsEnabled, isGroup, syncVersion]);

  useEffect(() => {
    if (!isGroup || conversation.hideMembers) {
      return;
    }
    let cancelled = false;
    void listCommunityMembersApi(conversation.id, { limit: 50 }).then((res) => {
      if (!cancelled && res.ok) {
        setCommunityMembers(res.data);
      }
    });
    return () => {
      cancelled = true;
    };
  }, [conversation.hideMembers, conversation.id, isGroup]);

  useEffect(() => {
    if (!isChannel || messages.length === 0) return;
    const unseenIds = messages
      .filter(
        (m) =>
          m.deliveryState !== 'sending' &&
          m.deliveryState !== 'failed' &&
          !viewedPostIdsRef.current.has(m.id),
      )
      .map((m) => m.id);
    if (unseenIds.length === 0) return;
    for (const id of unseenIds) {
      viewedPostIdsRef.current.add(id);
    }
    void recordChannelViewsApi(conversation.id, unseenIds).then((res) => {
      if (!res.ok) return;
      const updatedMap = res.data;
      setMessages((prev) =>
        prev.map((m) =>
          updatedMap[m.id] !== undefined ? { ...m, viewsCount: updatedMap[m.id] } : m,
        ),
      );
    });
  }, [conversation.id, isChannel, messages]);

  const stagedRef = useRef<StagedAttachment[]>([]);
  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const mediaStreamRef = useRef<MediaStream | null>(null);
  const warmMicStreamRef = useRef<MediaStream | null>(null);
  const warmMicPromiseRef = useRef<Promise<MediaStream> | null>(null);
  const warmMicIdleTimerRef = useRef<number | null>(null);
  const stopTailTimerRef = useRef<number | null>(null);
  const audioCtxRef = useRef<AudioContext | null>(null);
  const recordTimerRef = useRef<number | null>(null);
  const recordStartedAtRef = useRef<number>(0);
  const recordChunksRef = useRef<Blob[]>([]);
  const recordSamplesRef = useRef<number[]>([]);
  const recordCanceledRef = useRef(false);
  const [voicePaused, setVoicePaused] = useState(false);
  const recordAccumulatedMsRef = useRef<number>(0);

  const releaseWarmMicStream = useCallback(() => {
    if (warmMicIdleTimerRef.current) {
      window.clearTimeout(warmMicIdleTimerRef.current);
      warmMicIdleTimerRef.current = null;
    }
    if (warmMicStreamRef.current) {
      warmMicStreamRef.current.getTracks().forEach((track) => track.stop());
      warmMicStreamRef.current = null;
    }
    warmMicPromiseRef.current = null;
  }, []);

  const scheduleWarmMicIdleRelease = useCallback(() => {
    if (warmMicIdleTimerRef.current) {
      window.clearTimeout(warmMicIdleTimerRef.current);
    }
    warmMicIdleTimerRef.current = window.setTimeout(() => {
      if (
        !mediaRecorderRef.current ||
        mediaRecorderRef.current.state === 'inactive'
      ) {
        releaseWarmMicStream();
      }
    }, 45_000);
  }, [releaseWarmMicStream]);

  const acquireWarmMicStream = useCallback(async (): Promise<MediaStream> => {
    const existing = warmMicStreamRef.current;
    if (
      existing &&
      existing
        .getAudioTracks()
        .some((track) => track.readyState === 'live' && track.enabled)
    ) {
      scheduleWarmMicIdleRelease();
      return existing;
    }
    if (warmMicPromiseRef.current) {
      return warmMicPromiseRef.current;
    }
    const storedMicId = getStoredAudioInputId();
    const requestStream = async (): Promise<MediaStream> => {
      try {
        return await navigator.mediaDevices.getUserMedia({
          audio: buildAudioConstraints(storedMicId),
        });
      } catch (err) {
        if (storedMicId) {
          console.warn('[voice] preferred mic failed, retrying default audio:', err);
          return await navigator.mediaDevices.getUserMedia({
            audio: buildAudioConstraints(null),
          });
        }
        throw err;
      }
    };
    const pending = requestStream()
      .then((stream) => {
        warmMicStreamRef.current = stream;
        warmMicPromiseRef.current = null;
        scheduleWarmMicIdleRelease();
        return stream;
      })
      .catch((err) => {
        warmMicPromiseRef.current = null;
        throw err;
      });
    warmMicPromiseRef.current = pending;
    return pending;
  }, [scheduleWarmMicIdleRelease]);

  useEffect(() => {
    const handleDeviceChange = () => {
      if (
        !mediaRecorderRef.current ||
        mediaRecorderRef.current.state === 'inactive'
      ) {
        releaseWarmMicStream();
      }
    };
    window.addEventListener(AUDIO_DEVICES_CHANGED_EVENT, handleDeviceChange);
    return () => {
      window.removeEventListener(AUDIO_DEVICES_CHANGED_EVENT, handleDeviceChange);
    };
  }, [releaseWarmMicStream]);

  useEffect(() => {
    stagedRef.current = stagedAttachments;
  }, [stagedAttachments]);

  useEffect(() => {
    const latest = [...messages]
      .reverse()
      .find((m) => m.deliveryState !== 'sending' && m.deliveryState !== 'failed');
    latestCursorRef.current = latest
      ? `${latest.createdAt}|${latest.id}`
      : null;
  }, [messages]);

  // Cleanup active uploads, preview URLs, and voice recorder on unmount
  useEffect(() => {
    return () => {
      for (const item of stagedRef.current) {
        item.abortController?.abort();
        if (item.previewUrl) URL.revokeObjectURL(item.previewUrl);
      }
      if (recordTimerRef.current) {
        window.clearInterval(recordTimerRef.current);
      }
      if (stopTailTimerRef.current) {
        window.clearTimeout(stopTailTimerRef.current);
      }
      if (mediaRecorderRef.current && mediaRecorderRef.current.state !== 'inactive') {
        recordCanceledRef.current = true;
        mediaRecorderRef.current.stop();
      }
      voiceHoldRef.current?.cleanupWindow?.();
      voiceHoldRef.current = null;
      mediaStreamRef.current = null;
      releaseWarmMicStream();
      inviteLookupAbortRef.current?.abort();
      onGlobalPlaybackChangeRef.current?.(null);
      if (audioCtxRef.current && audioCtxRef.current.state !== 'closed') {
        void audioCtxRef.current.close();
      }
      if (stickyDateTimerRef.current) {
        window.clearTimeout(stickyDateTimerRef.current);
      }
      if (scrollRafRef.current) {
        window.cancelAnimationFrame(scrollRafRef.current);
      }
    };
  }, [releaseWarmMicStream]);

  useEffect(() => {
    if (!attachMenuOpen) return;
    const handlePointerDown = (event: PointerEvent) => {
      if (
        attachMenuRef.current &&
        !attachMenuRef.current.contains(event.target as Node)
      ) {
        setAttachMenuOpen(false);
      }
    };
    const handleEsc = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setAttachMenuOpen(false);
      }
    };
    document.addEventListener('pointerdown', handlePointerDown);
    document.addEventListener('keydown', handleEsc);
    return () => {
      document.removeEventListener('pointerdown', handlePointerDown);
      document.removeEventListener('keydown', handleEsc);
    };
  }, [attachMenuOpen]);

  const loadError = loadErrorState
    ? loadErrorState.code
      ? translateApiError(locale, loadErrorState.code, loadErrorState.message)
      : t.apiErrors.fallback
    : null;

  const computeWindowForBounds = useCallback(
    (list: UiMessage[], rawStart: number, rawEnd: number): MessageWindowRange => {
      const total = list.length;
      if (total <= WINDOW_THRESHOLD) {
        return { start: 0, end: total, topSpacerPx: 0, bottomSpacerPx: 0 };
      }
      const start = Math.max(0, Math.min(rawStart, Math.max(0, total - 1)));
      const end = Math.max(start, Math.min(rawEnd, total));
      let topSpacerPx = 0;
      for (let i = 0; i < start; i += 1) {
        const id = list[i]?.id;
        topSpacerPx +=
          (id ? msgHeightsRef.current.get(id) : undefined) ??
          ESTIMATED_MSG_HEIGHT;
      }
      let bottomSpacerPx = 0;
      for (let i = end; i < total; i += 1) {
        const id = list[i]?.id;
        bottomSpacerPx +=
          (id ? msgHeightsRef.current.get(id) : undefined) ??
          ESTIMATED_MSG_HEIGHT;
      }
      return { start, end, topSpacerPx, bottomSpacerPx };
    },
    [],
  );

  const markMessageAnimated = useCallback(
    (msgKey: string, direction: 'send' | 'recv') => {
      setAnimatingMsgMap((prev) => ({ ...prev, [msgKey]: direction }));
      window.setTimeout(() => {
        setAnimatingMsgMap((prev) => {
          if (!(msgKey in prev)) return prev;
          const next = { ...prev };
          delete next[msgKey];
          return next;
        });
      }, 360);
    },
    [],
  );

  useEffect(() => {
    const id = window.setInterval(() => {
      const now = Date.now();
      const d = new Date(now);
      setTodayDayKey(d.toDateString());
      setYesterdayDayKey(new Date(now - 86_400_000).toDateString());
      setTodayYear(d.getFullYear());
    }, 60_000);
    return () => window.clearInterval(id);
  }, []);

  useEffect(() => {
    if (typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver((entries) => {
      for (const entry of entries) {
        const el = entry.target as HTMLElement;
        const msgId = el.dataset.msgId;
        if (msgId && entry.contentRect.height > 0) {
          msgHeightsRef.current.set(msgId, entry.contentRect.height);
        }
      }
    });
    for (const el of msgElementMapRef.current.values()) {
      ro.observe(el);
    }
    return () => ro.disconnect();
  }, [messages, windowRange.start, windowRange.end]);

  // Adjust scroll anchor synchronously after prepending older messages
  useEffect(() => {
    const anchor = pendingScrollAnchorRef.current;
    if (!anchor) return;
    pendingScrollAnchorRef.current = null;
    const scroller = scrollRef.current;
    if (!scroller) return;

    const anchorEl = msgElementMapRef.current.get(anchor.msgId);
    if (anchorEl) {
      const nextTop = anchorEl.getBoundingClientRect().top;
      const delta = nextTop - anchor.prevTop;
      if (Math.abs(delta) > 0.5) {
        scroller.scrollTop += delta;
      }
    } else if (anchor.wasAtTop) {
      scroller.scrollTop = Math.max(0, scroller.scrollTop + 280);
    }
  }, [messages, windowRange]);

  // Smooth auto-grow composer textarea on draft or mode change
  useEffect(() => {
    const el = textareaRef.current;
    if (!el) return;
    el.style.height = 'auto';
    el.style.height = `${Math.min(el.scrollHeight, 136)}px`;
  }, [draft]);

  useEffect(() => {
    if (replyingTo || editingMessage) {
      requestAnimationFrame(() => textareaRef.current?.focus());
    }
  }, [editingMessage, replyingTo]);

  useEffect(() => {
    if (!actionMenuMsg) return;
    const handleEsc = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setActionMenuMsg(null);
        setEmojiGridOpen(false);
      }
    };
    document.addEventListener('keydown', handleEsc);
    return () => document.removeEventListener('keydown', handleEsc);
  }, [actionMenuMsg]);

  const messagesRef = useRef<UiMessage[]>(messages);
  useEffect(() => {
    messagesRef.current = messages;
  }, [messages]);

  const scrollToBottom = useCallback(
    (behavior: ScrollBehavior = 'auto') => {
      const currentMsgs = messagesRef.current;
      setWindowRange((prev) => {
        if (currentMsgs.length <= WINDOW_THRESHOLD) {
          return {
            start: 0,
            end: currentMsgs.length,
            topSpacerPx: 0,
            bottomSpacerPx: 0,
          };
        }
        const tailStart = Math.max(0, currentMsgs.length - WINDOW_SIZE);
        if (prev.start === tailStart && prev.end === currentMsgs.length) {
          return prev;
        }
        return computeWindowForBounds(
          currentMsgs,
          tailStart,
          currentMsgs.length,
        );
      });
      requestAnimationFrame(() => {
        const el = scrollRef.current;
        if (!el) return;
        el.scrollTo({ top: el.scrollHeight, behavior });
      });
      isNearBottomRef.current = true;
      setShowScrollDown(false);
      setUnreadBelowCount(0);
    },
    [computeWindowForBounds],
  );

  // Initial message history load + mark read (re-runs on topic or search filter change)
  useEffect(() => {
    const controller = new AbortController();

    void (async () => {
      setLoading(true);
      setLoadErrorState(null);
      try {
        const res = await fetchMessagesApi(
          conversation.id,
          null,
          30,
          controller.signal,
          null,
          {
            topicId: isGroup && conversation.topicsEnabled ? activeTopicId : null,
            searchQuery: debouncedHistoryQuery || null,
          },
        );
        if (controller.signal.aborted) return;
        if (!res.ok) {
          setLoadErrorState({
            code: res.error.code,
            message: res.error.message,
          });
          return;
        }
        const initialList = res.data.map((m) => ({
          ...m,
          deliveryState: 'sent' as const,
        }));
        setMessages(initialList);
        setWindowRange(
          computeWindowForBounds(
            initialList,
            Math.max(0, initialList.length - WINDOW_SIZE),
            initialList.length,
          ),
        );
        setCursor(res.meta?.cursor ?? null);
        setHasMore(Boolean(res.meta?.hasMore));
        requestAnimationFrame(() => {
          const el = scrollRef.current;
          if (el) el.scrollTop = el.scrollHeight;
          isNearBottomRef.current = true;
          setShowScrollDown(false);
          setUnreadBelowCount(0);
        });

        if (!debouncedHistoryQuery) {
          const newest = res.data[res.data.length - 1];
          onConversationRead(conversation.id, newest?.createdAt);
        }
      } catch (err) {
        if (err instanceof DOMException && err.name === 'AbortError') return;
        setLoadErrorState({});
      } finally {
        if (!controller.signal.aborted) {
          setLoading(false);
        }
      }
    })();

    return () => controller.abort();
  }, [
    activeTopicId,
    computeWindowForBounds,
    conversation.id,
    conversation.topicsEnabled,
    debouncedHistoryQuery,
    isGroup,
    onConversationRead,
  ]);

  // Gapless missed-message catch-up after Realtime reconnect / offline recovery / tab resume
  useEffect(() => {
    if (syncVersion === lastLoadedSyncRef.current || debouncedHistoryQuery) {
      return;
    }
    lastLoadedSyncRef.current = syncVersion;

    const controller = new AbortController();
    void (async () => {
      try {
        const afterCursor = latestCursorRef.current;
        const res = await fetchMessagesApi(
          conversation.id,
          null,
          30,
          controller.signal,
          afterCursor,
          {
            topicId: isGroup && conversation.topicsEnabled ? activeTopicId : null,
          },
        );
        if (controller.signal.aborted || !res.ok || res.data.length === 0) {
          return;
        }

        const incoming = res.data.map((m) => ({
          ...m,
          deliveryState: 'sent' as const,
        }));

        let nextTotal = 0;
        setMessages((prev) => {
          let merged = [...prev];
          for (const item of incoming) {
            merged = mergeMessages(merged, item);
          }
          nextTotal = merged.length;
          return merged;
        });

        const latest = incoming[incoming.length - 1];
        const unreadIncoming = incoming.filter(
          (item) => item.senderId !== currentUserId,
        ).length;
        if (latest) {
          onConversationActivity(
            latest.conversationId,
            latest.body ?? '',
            latest.senderId,
            latest.createdAt,
          );
          if (
            document.visibilityState === 'visible' &&
            (isNearBottomRef.current || latest.senderId === currentUserId)
          ) {
            onConversationRead(conversation.id, latest.createdAt);
            requestAnimationFrame(() => scrollToBottom('smooth'));
          } else if (unreadIncoming > 0) {
            setUnreadBelowCount((c) => c + unreadIncoming);
            setShowScrollDown(true);
            setWindowRange((prev) =>
              nextTotal <= WINDOW_THRESHOLD
                ? { start: 0, end: nextTotal, topSpacerPx: 0, bottomSpacerPx: 0 }
                : prev,
            );
          }
        }
      } catch {
        // Ignore transient sync abort/error.
      }
    })();

    return () => controller.abort();
  }, [
    activeTopicId,
    conversation.id,
    conversation.topicsEnabled,
    currentUserId,
    debouncedHistoryQuery,
    isGroup,
    onConversationActivity,
    onConversationRead,
    scrollToBottom,
    syncVersion,
  ]);

  // Live incoming message updates multiplexed from MessengerShell's global user Realtime channel
  useEffect(() => {
    return subscribeToMessages((event) => {
      const { type, row } = event;
      if (row.conversation_id !== conversation.id) return;
      if (debouncedHistoryQuery) return;
      if (
        isGroup &&
        conversation.topicsEnabled &&
        activeTopicId &&
        row.topic_id !== undefined &&
        row.topic_id !== activeTopicId
      ) {
        return;
      }

      if (type === 'DELETE' || row.deleted_at) {
        setMessages((prev) => {
          const next = prev.filter((m) => m.id !== row.id);
          setWindowRange((w) =>
            computeWindowForBounds(next, w.start, Math.min(next.length, w.end)),
          );
          return next;
        });
        return;
      }

      if (
        type === 'ATTACHMENT_UPDATE' ||
        type === 'REACTION_UPDATE' ||
        type === 'UPDATE' ||
        isCommunity ||
        row.kind === 'media' ||
        row.kind === 'voice' ||
        row.kind === 'video_note' ||
        row.reply_to_id ||
        row.forwarded_from_message_id
      ) {
        if (type !== 'ATTACHMENT_UPDATE' && type !== 'REACTION_UPDATE') {
          const mapped = mapRealtimeRow(row);
          setMessages((prev) => {
            const next = mergeMessages(prev, mapped);
            if (isNearBottomRef.current || next.length <= WINDOW_THRESHOLD) {
              setWindowRange(
                computeWindowForBounds(
                  next,
                  Math.max(0, next.length - WINDOW_SIZE),
                  next.length,
                ),
              );
            }
            return next;
          });
        }

        void fetchMessageByIdApi(conversation.id, row.id).then((res) => {
          if (res.ok) {
            if (
              isGroup &&
              conversation.topicsEnabled &&
              activeTopicId &&
              res.data.topicId !== activeTopicId
            ) {
              return;
            }
            setMessages((prev) =>
              mergeMessages(prev, { ...res.data, deliveryState: 'sent' }),
            );
          }
        });
      } else {
        const mapped = mapRealtimeRow(row);
        setMessages((prev) => {
          const next = mergeMessages(prev, mapped);
          if (isNearBottomRef.current || next.length <= WINDOW_THRESHOLD) {
            setWindowRange(
              computeWindowForBounds(
                next,
                Math.max(0, next.length - WINDOW_SIZE),
                next.length,
              ),
            );
          }
          return next;
        });
      }

      if (type === 'INSERT') {
        if (row.sender_id !== currentUserId) {
          markMessageAnimated(row.id, 'recv');
          setPeerTyping(false);
          if (document.visibilityState === 'visible') {
            onConversationRead(conversation.id, row.created_at);
          }
        }

        if (isNearBottomRef.current || row.sender_id === currentUserId) {
          requestAnimationFrame(() => scrollToBottom('smooth'));
        } else if (row.sender_id !== currentUserId) {
          setUnreadBelowCount((c) => c + 1);
          setShowScrollDown(true);
        }
      }
    });
  }, [
    activeTopicId,
    computeWindowForBounds,
    conversation.id,
    conversation.topicsEnabled,
    currentUserId,
    debouncedHistoryQuery,
    isCommunity,
    isGroup,
    markMessageAnimated,
    onConversationRead,
    scrollToBottom,
    subscribeToMessages,
  ]);

  // Lightweight Broadcast channel exclusively for ephemeral "typing..." indicator
  useEffect(() => {
    let active = true;
    const supabase = getSupabaseBrowserClient();
    const channel = supabase.channel(
      REALTIME_CHANNELS.conversation(conversation.id),
      {
        config: {
          broadcast: { self: false },
        },
      },
    );

    channel.on('broadcast', { event: 'typing' }, ({ payload }) => {
      const data = payload as { userId?: string; isTyping?: boolean } | null;
      if (!data || !data.userId || data.userId === currentUserId) return;

      if (peerTypingTimerRef.current) {
        window.clearTimeout(peerTypingTimerRef.current);
        peerTypingTimerRef.current = null;
      }

      if (data.isTyping) {
        setPeerTyping(true);
        onPeerTypingChangeRef.current?.(true);
        peerTypingTimerRef.current = window.setTimeout(() => {
          setPeerTyping(false);
          onPeerTypingChangeRef.current?.(false);
        }, 3500);
      } else {
        setPeerTyping(false);
        onPeerTypingChangeRef.current?.(false);
      }
    });

    channel.on('broadcast', { event: 'reaction' }, ({ payload }) => {
      const data = payload as {
        messageId?: string;
        actorId?: string;
        reactions?: Array<{ emoji: string; count: number }>;
      } | null;
      if (!data?.messageId || !Array.isArray(data.reactions)) return;
      if (data.actorId === currentUserId) return;
      const incomingCounts = data.reactions;
      setMessages((prev) =>
        prev.map((m) => {
          if (m.id !== data.messageId) return m;
          const prevMine = new Set(
            m.reactions.filter((r) => r.reactedByMe).map((r) => r.emoji),
          );
          return {
            ...m,
            reactions: incomingCounts.map((item) => ({
              emoji: item.emoji,
              count: item.count,
              reactedByMe: prevMine.has(item.emoji),
            })),
          };
        }),
      );
    });

    void syncSupabaseRealtimeAuth(supabase).then(() => {
      if (!active) return;
      channel.subscribe();
      typingChannelRef.current = channel;
    });

    return () => {
      active = false;
      typingChannelRef.current = null;
      onPeerTypingChangeRef.current?.(false);
      if (typingStopTimerRef.current) {
        window.clearTimeout(typingStopTimerRef.current);
      }
      if (peerTypingTimerRef.current) {
        window.clearTimeout(peerTypingTimerRef.current);
      }
      void supabase.removeChannel(channel);
    };
  }, [conversation.id, currentUserId]);

  const emitTypingSignal = useCallback(
    (isTyping: boolean) => {
      const ch = typingChannelRef.current;
      if (!ch) return;
      void ch.send({
        type: 'broadcast',
        event: 'typing',
        payload: {
          conversationId: conversation.id,
          userId: currentUserId,
          isTyping,
        },
      });
    },
    [conversation.id, currentUserId],
  );

  const handleLoadOlder = useCallback(async () => {
    if (loadingOlder || !hasMore || !cursor) return;
    const scroller = scrollRef.current;

    // Pick first visible rendered message as geometric scroll anchor before prepending
    let anchorId: string | null = null;
    let anchorTop = 0;
    if (scroller) {
      const scrollerRect = scroller.getBoundingClientRect();
      const firstRendered = messagesRef.current
        .slice(windowRange.start, windowRange.end)
        .find((m) => msgElementMapRef.current.has(m.id));
      for (const candidate of messagesRef.current.slice(
        windowRange.start,
        windowRange.end,
      )) {
        const el = msgElementMapRef.current.get(candidate.id);
        if (!el) continue;
        const rect = el.getBoundingClientRect();
        if (rect.bottom >= scrollerRect.top + 8) {
          anchorId = candidate.id;
          anchorTop = rect.top;
          break;
        }
      }
      if (!anchorId && firstRendered) {
        const el = msgElementMapRef.current.get(firstRendered.id);
        if (el) {
          anchorId = firstRendered.id;
          anchorTop = el.getBoundingClientRect().top;
        }
      }
    }

    setLoadingOlder(true);
    try {
      const res = await fetchMessagesApi(
        conversation.id,
        cursor,
        30,
        undefined,
        null,
        {
          topicId: isGroup && conversation.topicsEnabled ? activeTopicId : null,
          searchQuery: debouncedHistoryQuery || null,
        },
      );
      if (!res.ok) return;

      const older = res.data.map((m) => ({
        ...m,
        deliveryState: 'sent' as const,
      }));
      const prevLen = messagesRef.current.length;
      const existingIds = new Set(messagesRef.current.map((m) => m.id));
      const newCount = older.filter((m) => !existingIds.has(m.id)).length;

      if (anchorId) {
        pendingScrollAnchorRef.current = {
          msgId: anchorId,
          prevTop: anchorTop,
          wasAtTop: Boolean(scroller && scroller.scrollTop < 60),
        };
      }

      setMessages((prev) => {
        let merged = [...prev];
        for (const item of older) {
          merged = mergeMessages(merged, item);
        }
        const addedTotal = Math.max(0, merged.length - prevLen);
        const shift = addedTotal || newCount;
        setWindowRange((w) => {
          if (merged.length <= WINDOW_THRESHOLD) {
            return {
              start: 0,
              end: merged.length,
              topSpacerPx: 0,
              bottomSpacerPx: 0,
            };
          }
          // Keep current anchor mounted while expanding slightly above to show prepended edge
          const nextStart = Math.max(0, w.start + shift - Math.min(20, shift));
          const nextEnd = Math.min(
            merged.length,
            Math.max(nextStart + WINDOW_SIZE, w.end + shift),
          );
          return computeWindowForBounds(merged, nextStart, nextEnd);
        });
        return merged;
      });
      setCursor(res.meta?.cursor ?? null);
      setHasMore(Boolean(res.meta?.hasMore));
    } finally {
      setLoadingOlder(false);
    }
  }, [
    activeTopicId,
    computeWindowForBounds,
    conversation.id,
    conversation.topicsEnabled,
    cursor,
    debouncedHistoryQuery,
    hasMore,
    isGroup,
    loadingOlder,
    windowRange.end,
    windowRange.start,
  ]);

  const handleScroll = () => {
    const el = scrollRef.current;
    if (!el) return;
    const distanceFromBottom = el.scrollHeight - el.scrollTop - el.clientHeight;
    const nearBottom = distanceFromBottom < 84;
    isNearBottomRef.current = nearBottom;
    setShowScrollDown(!nearBottom);
    if (nearBottom) {
      setUnreadBelowCount(0);
    }

    if (scrollRafRef.current) {
      window.cancelAnimationFrame(scrollRafRef.current);
    }
    scrollRafRef.current = window.requestAnimationFrame(() => {
      scrollRafRef.current = null;
      const scroller = scrollRef.current;
      if (!scroller) return;

      // Sticky date header tracking from topmost visible rendered message
      const scrollerTop = scroller.getBoundingClientRect().top + 14;
      let activeLabel = '';
      for (const candidate of messagesRef.current.slice(
        windowRange.start,
        windowRange.end,
      )) {
        const node = msgElementMapRef.current.get(candidate.id);
        if (!node) continue;
        const rect = node.getBoundingClientRect();
        if (rect.bottom >= scrollerTop) {
          activeLabel = node.dataset.dayLabel ?? '';
          break;
        }
      }
      if (activeLabel) {
        setStickyDateLabel(activeLabel);
        setStickyDateVisible(true);
        if (stickyDateTimerRef.current) {
          window.clearTimeout(stickyDateTimerRef.current);
        }
        stickyDateTimerRef.current = window.setTimeout(() => {
          setStickyDateVisible(false);
        }, 1250);
      }

      // Windowing slide when feed exceeds threshold
      const currentList = messagesRef.current;
      if (currentList.length > WINDOW_THRESHOLD) {
        const midY = scroller.scrollTop + scroller.clientHeight * 0.5;
        let accY = 0;
        let anchorIdx = 0;
        for (let i = 0; i < currentList.length; i += 1) {
          const h =
            msgHeightsRef.current.get(currentList[i]!.id) ??
            ESTIMATED_MSG_HEIGHT;
          if (accY + h >= midY) {
            anchorIdx = i;
            break;
          }
          accY += h;
          anchorIdx = i;
        }
        const half = Math.floor(WINDOW_SIZE / 2);
        const targetStart = Math.max(
          0,
          Math.min(anchorIdx - half, currentList.length - WINDOW_SIZE),
        );
        const targetEnd = Math.min(
          currentList.length,
          targetStart + WINDOW_SIZE,
        );
        if (
          Math.abs(targetStart - windowRange.start) >= WINDOW_OVERSCAN ||
          Math.abs(targetEnd - windowRange.end) >= WINDOW_OVERSCAN ||
          (scroller.scrollTop < windowRange.topSpacerPx + 120 &&
            windowRange.start > 0) ||
          (scroller.scrollTop + scroller.clientHeight >
            scroller.scrollHeight - windowRange.bottomSpacerPx - 120 &&
            windowRange.end < currentList.length)
        ) {
          setWindowRange(
            computeWindowForBounds(currentList, targetStart, targetEnd),
          );
        }
      }

      // Auto-load older history seamlessly near top
      if (scroller.scrollTop < 96 && hasMore && !loadingOlder && !loading) {
        void handleLoadOlder();
      }
    });
  };

  const startUploadForItem = useCallback(
    async (item: StagedAttachment) => {
      const controller = new AbortController();
      setStagedAttachments((prev) =>
        prev.map((entry) =>
          entry.localId === item.localId
            ? {
                ...entry,
                status: 'uploading',
                progress: 1,
                error: undefined,
                abortController: controller,
              }
            : entry,
        ),
      );

      try {
        const sessionRes = await createAttachmentUploadSessionApi(
          conversation.id,
          {
            kind: item.kind,
            fileName: item.fileName,
            mimeType: item.mimeType,
            byteSize: item.byteSize,
            width: item.width,
            height: item.height,
            durationMs: item.durationMs,
            waveform: item.waveform,
          },
          controller.signal,
        );

        if (controller.signal.aborted) return;

        if (!sessionRes.ok) {
          setStagedAttachments((prev) =>
            prev.map((entry) =>
              entry.localId === item.localId
                ? {
                    ...entry,
                    status: 'error',
                    error: translateApiError(
                      locale,
                      sessionRes.error.code,
                      sessionRes.error.message,
                    ),
                    abortController: undefined,
                  }
                : entry,
            ),
          );
          return;
        }

        const { attachmentId, uploadUrl, attachment } = sessionRes.data;

        setStagedAttachments((prev) =>
          prev.map((entry) =>
            entry.localId === item.localId
              ? { ...entry, attachmentId, uploadedMeta: attachment }
              : entry,
          ),
        );

        const uploadRes = await uploadFileToSignedUrlApi(
          uploadUrl,
          item.file,
          (percent) => {
            setStagedAttachments((prev) =>
              prev.map((entry) =>
                entry.localId === item.localId
                  ? { ...entry, progress: percent }
                  : entry,
              ),
            );
          },
          controller.signal,
        );

        if (uploadRes.ok) {
          setStagedAttachments((prev) =>
            prev.map((entry) =>
              entry.localId === item.localId
                ? {
                    ...entry,
                    status: 'ready',
                    progress: 100,
                    abortController: undefined,
                  }
                : entry,
            ),
          );
        } else if (!uploadRes.canceled) {
          setStagedAttachments((prev) =>
            prev.map((entry) =>
              entry.localId === item.localId
                ? {
                    ...entry,
                    status: 'error',
                    error: t.chat.uploadFailed,
                    abortController: undefined,
                  }
                : entry,
            ),
          );
        }
      } catch (err) {
        if (err instanceof DOMException && err.name === 'AbortError') return;
        setStagedAttachments((prev) =>
          prev.map((entry) =>
            entry.localId === item.localId
              ? {
                  ...entry,
                  status: 'error',
                  error: t.chat.uploadFailed,
                  abortController: undefined,
                }
              : entry,
          ),
        );
      }
    },
    [conversation.id, locale, t.chat.uploadFailed],
  );

  const enqueueAttachmentFiles = useCallback(
    async (
      files: File[],
      explicitKind: AttachmentKind | null = null,
      voiceMeta?: { durationMs: number; waveform: number[] },
    ) => {
      setComposerError(null);
      if (files.length === 0) return;

      const availableSlots =
        MAX_ATTACHMENTS_PER_MESSAGE - stagedRef.current.length;
      if (availableSlots <= 0) {
        setComposerError(
          t.chat.maxAttachmentsError.replace(
            '{{max}}',
            String(MAX_ATTACHMENTS_PER_MESSAGE),
          ),
        );
        return;
      }

      const selected = files.slice(0, availableSlots);
      if (files.length > availableSlots) {
        setComposerError(
          t.chat.maxAttachmentsError.replace(
            '{{max}}',
            String(MAX_ATTACHMENTS_PER_MESSAGE),
          ),
        );
      }

      for (let rawFile of selected) {
        if (isBlockedAttachmentFile(rawFile.name)) {
          setComposerError(t.chat.attachmentBlockedType);
          continue;
        }

        const kind = explicitKind ?? inferKindWithFallback(rawFile);
        if (!kind) {
          setComposerError(t.chat.attachmentBlockedType);
          continue;
        }

        let width: number | null = null;
        let height: number | null = null;
        let durationMs: number | null = voiceMeta?.durationMs ?? null;

        if (kind === 'image') {
          const optimized = await optimizePhotoBeforeUpload(rawFile, {
            preserveOriginal: sendOriginalPhoto,
          });
          rawFile = optimized.file;
          if (optimized.width > 0) width = optimized.width;
          if (optimized.height > 0) height = optimized.height;
        }

        const mimeType = inferFallbackMime(rawFile, kind);
        if (!mimeType) {
          setComposerError(t.chat.attachmentBlockedType);
          continue;
        }

        const maxBytes = ATTACHMENT_SIZE_LIMITS[kind];
        if (rawFile.size <= 0 || rawFile.size > maxBytes) {
          setComposerError(
            t.chat.attachmentTooLarge
              .replace('{{name}}', rawFile.name)
              .replace('{{max}}', String(Math.round(maxBytes / (1024 * 1024)))),
          );
          continue;
        }

        const localId = createClientNonce();
        const needsPreview =
          kind === 'image' || kind === 'video' || kind === 'voice';
        const previewUrl = needsPreview ? URL.createObjectURL(rawFile) : null;

        if (kind === 'image' && previewUrl && width === null) {
          const dims = await new Promise<{ w: number; h: number } | null>(
            (resolve) => {
              const img = new Image();
              img.onload = () => resolve({ w: img.naturalWidth, h: img.naturalHeight });
              img.onerror = () => resolve(null);
              img.src = previewUrl;
            },
          );
          if (dims) {
            width = dims.w;
            height = dims.h;
          }
        } else if (kind === 'video' && previewUrl) {
          const videoMeta = await new Promise<{
            w: number;
            h: number;
            durMs: number;
          } | null>((resolve) => {
            const vid = document.createElement('video');
            vid.preload = 'metadata';
            vid.onloadedmetadata = () =>
              resolve({
                w: vid.videoWidth || 0,
                h: vid.videoHeight || 0,
                durMs: Number.isFinite(vid.duration)
                  ? Math.round(vid.duration * 1000)
                  : 0,
              });
            vid.onerror = () => resolve(null);
            vid.src = previewUrl;
          });
          if (videoMeta) {
            width = videoMeta.w > 0 ? videoMeta.w : null;
            height = videoMeta.h > 0 ? videoMeta.h : null;
            durationMs = videoMeta.durMs > 0 ? videoMeta.durMs : null;
          }
        }

        const item: StagedAttachment = {
          localId,
          file: rawFile,
          kind,
          previewUrl,
          fileName: rawFile.name,
          mimeType,
          byteSize: rawFile.size,
          width,
          height,
          durationMs,
          waveform: voiceMeta?.waveform ?? null,
          status: 'uploading',
          progress: 0,
        };

        setStagedAttachments((prev) => [...prev, item]);
        void startUploadForItem(item);
      }
    },
    [
      sendOriginalPhoto,
      startUploadForItem,
      t.chat.attachmentBlockedType,
      t.chat.attachmentTooLarge,
      t.chat.maxAttachmentsError,
    ],
  );

  const handleRemoveOrCancelAttachment = useCallback(
    async (localId: string) => {
      const target = stagedRef.current.find((a) => a.localId === localId);
      if (!target) return;

      target.abortController?.abort();
      if (target.previewUrl) {
        URL.revokeObjectURL(target.previewUrl);
      }

      setStagedAttachments((prev) => prev.filter((a) => a.localId !== localId));

      if (target.attachmentId) {
        void cancelPendingAttachmentApi(target.attachmentId).catch(() => {
          // Safe to ignore transient cleanup failures; server 24h stale sweep covers orphans.
        });
      }
    },
    [],
  );

  const handleRetryStagedAttachment = useCallback(
    async (localId: string) => {
      const target = stagedRef.current.find((a) => a.localId === localId);
      if (!target) return;

      if (target.attachmentId) {
        void cancelPendingAttachmentApi(target.attachmentId).catch(() => undefined);
      }
      await startUploadForItem({
        ...target,
        attachmentId: undefined,
        uploadedMeta: undefined,
      });
    },
    [startUploadForItem],
  );

  const openFilePicker = (kind: AttachmentKind) => {
    setAttachMenuOpen(false);
    setForcedKind(kind);
    if (kind === 'image') {
      setFileAccept('image/jpeg,image/png,image/webp,image/gif,image/avif');
    } else if (kind === 'video') {
      setFileAccept('video/mp4,video/webm,video/quicktime');
    } else {
      setFileAccept(
        '.pdf,.txt,.csv,.json,.zip,.doc,.docx,.xls,.xlsx,.ppt,.pptx',
      );
    }
    requestAnimationFrame(() => {
      fileInputRef.current?.click();
    });
  };

  const stopRecorderCleanup = () => {
    if (recordTimerRef.current) {
      window.clearInterval(recordTimerRef.current);
      recordTimerRef.current = null;
    }
    if (stopTailTimerRef.current) {
      window.clearTimeout(stopTailTimerRef.current);
      stopTailTimerRef.current = null;
    }
    if (
      mediaStreamRef.current &&
      mediaStreamRef.current !== warmMicStreamRef.current
    ) {
      mediaStreamRef.current.getTracks().forEach((track) => track.stop());
    }
    mediaStreamRef.current = null;
    if (warmMicStreamRef.current) {
      scheduleWarmMicIdleRelease();
    }
    if (audioCtxRef.current && audioCtxRef.current.state !== 'closed') {
      void audioCtxRef.current.close();
    }
    audioCtxRef.current = null;
    mediaRecorderRef.current = null;
    recordAccumulatedMsRef.current = 0;
    setVoicePaused(false);
    setRecording(false);
    setRecordingLevel(0);
    setLiveWaveBars([]);
    setRecordingDurationMs(0);
    setVoiceLocked(false);
    setVoiceCancelRatio(0);
    setVoiceLockRatio(0);
  };

  const handleStartVoiceRecording = async () => {
    if (recording || sending) return;
    setComposerError(null);
    setAttachMenuOpen(false);

    if (
      typeof navigator === 'undefined' ||
      !navigator.mediaDevices?.getUserMedia ||
      typeof MediaRecorder === 'undefined'
    ) {
      setComposerError(t.chat.micPermissionError);
      return;
    }

    try {
      const stream = await acquireWarmMicStream();
      mediaStreamRef.current = stream;

      const audioTracks = stream.getAudioTracks();
      if (audioTracks.length === 0 || audioTracks[0]?.readyState !== 'live') {
        releaseWarmMicStream();
        const freshStream = await acquireWarmMicStream();
        mediaStreamRef.current = freshStream;
      }

      const activeStream = mediaStreamRef.current;
      const liveTrack = activeStream.getAudioTracks()[0];
      if (!liveTrack || liveTrack.readyState !== 'live') {
        throw new Error('Audio track is not live');
      }

      const { recorderMime, mimeType, ext } = pickSupportedRecorderMime();
      const recorder = recorderMime
        ? new MediaRecorder(activeStream, { mimeType: recorderMime })
        : new MediaRecorder(activeStream);
      mediaRecorderRef.current = recorder;
      recordChunksRef.current = [];
      recordSamplesRef.current = [];
      recordCanceledRef.current = false;
      recordAccumulatedMsRef.current = 0;
      setVoicePaused(false);

      let recordingIndicatorShown = false;
      const activateIndicatorAndTimer = () => {
        if (recordingIndicatorShown || recordCanceledRef.current) return;
        recordingIndicatorShown = true;
        recordStartedAtRef.current = Date.now();
        setRecording(true);
        setRecordingDurationMs(0);
      };

      try {
        const ctx = new AudioContext();
        if (ctx.state === 'suspended') {
          await ctx.resume().catch(() => {});
        }
        audioCtxRef.current = ctx;
        const source = ctx.createMediaStreamSource(activeStream);
        const analyser = ctx.createAnalyser();
        analyser.fftSize = 128;
        source.connect(analyser);
        const bins = new Uint8Array(analyser.frequencyBinCount);

        // Wait until first live audio frame from hardware flows through AudioContext (capped at 160ms)
        await new Promise<void>((resolve) => {
          const fallback = window.setTimeout(resolve, 160);
          requestAnimationFrame(() => {
            analyser.getByteFrequencyData(bins);
            window.clearTimeout(fallback);
            resolve();
          });
        });

        recordTimerRef.current = window.setInterval(() => {
          if (mediaRecorderRef.current?.state === 'paused') return;
          analyser.getByteFrequencyData(bins);
          let sum = 0;
          for (let i = 0; i < bins.length; i += 1) {
            sum += bins[i];
          }
          const avg = bins.length > 0 ? sum / bins.length : 0;
          const level = Math.min(100, Math.max(12, Math.round((avg / 140) * 100)));
          recordSamplesRef.current.push(level);
          setRecordingLevel(level);
          setLiveWaveBars((prev) => [...prev.slice(-15), level]);
          if (recordingIndicatorShown) {
            setRecordingDurationMs(
              recordAccumulatedMsRef.current +
                (Date.now() - recordStartedAtRef.current),
            );
          }
        }, 85);
      } catch {
        recordTimerRef.current = window.setInterval(() => {
          if (mediaRecorderRef.current?.state === 'paused') return;
          recordSamplesRef.current.push(40);
          setLiveWaveBars((prev) => [...prev.slice(-15), 40]);
          if (recordingIndicatorShown) {
            setRecordingDurationMs(
              recordAccumulatedMsRef.current +
                (Date.now() - recordStartedAtRef.current),
            );
          }
        }, 100);
      }

      recorder.ondataavailable = (event) => {
        if (event.data && event.data.size > 0) {
          recordChunksRef.current.push(event.data);
        }
      };

      recorder.onstart = () => {
        activateIndicatorAndTimer();
      };

      recorder.onstop = () => {
        const wasCanceled = recordCanceledRef.current;
        const activeElapsed =
          mediaRecorderRef.current?.state === 'paused'
            ? 0
            : recordStartedAtRef.current > 0
              ? Date.now() - recordStartedAtRef.current
              : 0;
        const totalDuration = Math.max(
          500,
          recordAccumulatedMsRef.current + activeElapsed,
        );
        const samples = [...recordSamplesRef.current];
        const chunks = [...recordChunksRef.current];
        const rawType =
          normalizeMimeType(recorder.mimeType || mimeType) || mimeType;
        stopRecorderCleanup();

        if (wasCanceled || chunks.length === 0) return;

        const blob = new Blob(chunks, { type: rawType });
        if (blob.size <= 0) return;

        const voiceFile = new File(
          [blob],
          `voice-${Date.now()}.${ext}`,
          { type: rawType },
        );
        const waveform = downsampleWaveform(samples, 28);
        void enqueueAttachmentFiles([voiceFile], 'voice', {
          durationMs: totalDuration,
          waveform,
        });
      };

      recorder.start(250);
    } catch {
      stopRecorderCleanup();
      releaseWarmMicStream();
      setComposerError(t.chat.micPermissionError);
    }
  };

  const handleToggleVoicePause = () => {
    const rec = mediaRecorderRef.current;
    if (!rec || rec.state === 'inactive') return;
    if (rec.state === 'recording') {
      recordAccumulatedMsRef.current += Math.max(
        0,
        Date.now() - recordStartedAtRef.current,
      );
      try {
        rec.pause();
      } catch {
        return;
      }
      setVoicePaused(true);
    } else if (rec.state === 'paused') {
      recordStartedAtRef.current = Date.now();
      try {
        rec.resume();
      } catch {
        return;
      }
      setVoicePaused(false);
    }
  };

  const handleStopVoiceRecording = () => {
    const recorder = mediaRecorderRef.current;
    if (!recorder || recorder.state === 'inactive') return;
    recordCanceledRef.current = false;
    if (stopTailTimerRef.current) return;
    // Keep recorder running ~280ms so final spoken syllables finish encoding cleanly
    stopTailTimerRef.current = window.setTimeout(() => {
      stopTailTimerRef.current = null;
      const activeRec = mediaRecorderRef.current;
      if (!activeRec || activeRec.state === 'inactive') return;
      try {
        activeRec.requestData?.();
      } catch {
        // Ignore browsers without requestData support on paused/stopping state.
      }
      activeRec.stop();
    }, 280);
  };

  const handleCancelVoiceRecording = () => {
    if (stopTailTimerRef.current) {
      window.clearTimeout(stopTailTimerRef.current);
      stopTailTimerRef.current = null;
    }
    const recorder = mediaRecorderRef.current;
    recordCanceledRef.current = true;
    if (recorder && recorder.state !== 'inactive') {
      recorder.stop();
    } else {
      stopRecorderCleanup();
    }
  };

  const handleDownloadAttachment = useCallback(
    async (attachment: AttachmentMeta) => {
      setComposerError(null);
      try {
        const res = await fetchAttachmentAccessUrlApi(attachment.id, true);
        if (!res.ok) {
          setComposerError(t.chat.downloadError);
          return;
        }
        const anchor = document.createElement('a');
        anchor.href = res.data.signedUrl;
        anchor.download = res.data.fileName;
        anchor.rel = 'noopener noreferrer';
        document.body.appendChild(anchor);
        anchor.click();
        anchor.remove();
      } catch {
        setComposerError(t.chat.downloadError);
      }
    },
    [t.chat.downloadError],
  );

  useEffect(() => {
    const pinnedId = conversation.pinnedMessageId;
    if (!pinnedId) return;
    if (messages.some((m) => m.id === pinnedId)) return;

    let cancelled = false;
    void fetchMessageByIdApi(conversation.id, pinnedId).then((res) => {
      if (!cancelled && res.ok) {
        setPinnedBannerMessage(res.data);
      }
    });
    return () => {
      cancelled = true;
    };
  }, [conversation.id, conversation.pinnedMessageId, messages]);

  const handleCopyMessage = useCallback(
    async (msg: UiMessage) => {
      if (!msg.body) return;
      try {
        await navigator.clipboard?.writeText(msg.body);
        setCopiedMsgId(msg.id);
        showToast(t.chat.copiedNotice, 'success');
        window.setTimeout(() => {
          setCopiedMsgId((prev) => (prev === msg.id ? null : prev));
        }, 1800);
      } catch {
        // Clipboard unavailable.
      }
    },
    [showToast, t.chat.copiedNotice],
  );

  const handleTogglePinMessage = useCallback(
    async (msgId: string | null) => {
      try {
        const res = await pinConversationMessageApi(conversation.id, msgId);
        if (res.ok) {
          if (msgId === null) setPinnedBannerMessage(null);
          onConversationPinnedMessage?.(conversation.id, res.data.pinnedMessageId);
        }
      } catch {
        // Ignore transient pin failure.
      }
    },
    [conversation.id, onConversationPinnedMessage],
  );

  const handleToggleReaction = useCallback(
    async (messageId: string, emoji: string) => {
      setReactionPickerMsgId(null);
      setPopReactionKey(`${messageId}:${emoji}`);
      window.setTimeout(() => {
        setPopReactionKey((prev) =>
          prev === `${messageId}:${emoji}` ? null : prev,
        );
      }, 360);

      let snapshot: MessageItem['reactions'] | null = null;
      setMessages((prev) =>
        prev.map((m) => {
          if (m.id !== messageId) return m;
          snapshot = m.reactions;
          const existing = m.reactions.find((r) => r.emoji === emoji);
          let nextReactions: MessageItem['reactions'];
          if (existing?.reactedByMe) {
            nextReactions = m.reactions
              .map((r) =>
                r.emoji === emoji
                  ? { ...r, count: Math.max(0, r.count - 1), reactedByMe: false }
                  : r,
              )
              .filter((r) => r.count > 0);
          } else if (existing) {
            nextReactions = m.reactions.map((r) =>
              r.emoji === emoji
                ? { ...r, count: r.count + 1, reactedByMe: true }
                : r,
            );
          } else {
            nextReactions = [
              ...m.reactions,
              { emoji, count: 1, reactedByMe: true },
            ];
          }
          return { ...m, reactions: nextReactions };
        }),
      );

      const res = await toggleReactionApi(conversation.id, messageId, emoji);
      if (res.ok) {
        setMessages((prev) =>
          prev.map((m) => (m.id === messageId ? { ...m, reactions: res.data } : m)),
        );
        const ch = typingChannelRef.current;
        if (ch) {
          void ch.send({
            type: 'broadcast',
            event: 'reaction',
            payload: {
              messageId,
              actorId: currentUserId,
              reactions: res.data.map((r) => ({
                emoji: r.emoji,
                count: r.count,
              })),
            },
          });
        }
      } else if (snapshot) {
        const revertTo = snapshot;
        setMessages((prev) =>
          prev.map((m) => (m.id === messageId ? { ...m, reactions: revertTo } : m)),
        );
      }
    },
    [conversation.id, currentUserId],
  );

  const handleCreateTopic = async (event: React.FormEvent) => {
    event.preventDefault();
    const title = newTopicTitle.trim();
    if (!title || creatingTopic) return;
    setCreatingTopic(true);
    try {
      const res = await createTopicApi(conversation.id, {
        title,
        iconEmoji: newTopicEmoji.trim() || '💬',
      });
      if (res.ok) {
        setTopics((prev) => [...prev, res.data]);
        setActiveTopicId(res.data.id);
        setNewTopicTitle('');
        setNewTopicOpen(false);
      }
    } finally {
      setCreatingTopic(false);
    }
  };

  const handleToggleTopicClosed = async (topic: ConversationTopicItem) => {
    const res = await updateTopicApi(conversation.id, topic.id, {
      isClosed: !topic.isClosed,
    });
    if (res.ok) {
      setTopics((prev) =>
        prev.map((item) =>
          item.id === topic.id ? { ...item, isClosed: !topic.isClosed } : item,
        ),
      );
    }
  };

  const handleToggleTopicMute = async (topic: ConversationTopicItem) => {
    const res = await updateTopicApi(conversation.id, topic.id, {
      isMuted: !topic.isMuted,
    });
    if (res.ok) {
      setTopics((prev) =>
        prev.map((item) =>
          item.id === topic.id ? { ...item, isMuted: !topic.isMuted } : item,
        ),
      );
    }
  };

  const handleDeleteTopic = async (topic: ConversationTopicItem) => {
    const res = await deleteTopicApi(conversation.id, topic.id);
    if (res.ok) {
      setTopics((prev) => prev.filter((item) => item.id !== topic.id));
      if (activeTopicId === topic.id) {
        setActiveTopicId(null);
      }
    }
  };

  const handleConfirmDelete = useCallback(async () => {
    if (!confirmDeleteMsg || deletingBusy) return;
    setDeletingBusy(true);
    try {
      const res = await deleteMessageApi(conversation.id, confirmDeleteMsg.id);
      if (res.ok) {
        setMessages((prev) => {
          const next = prev.filter((m) => m.id !== confirmDeleteMsg.id);
          setWindowRange((w) =>
            computeWindowForBounds(
              next,
              Math.min(w.start, Math.max(0, next.length - 1)),
              Math.min(w.end, next.length),
            ),
          );
          return next;
        });
        if (conversation.pinnedMessageId === confirmDeleteMsg.id) {
          onConversationPinnedMessage?.(conversation.id, null);
        }
        setConfirmDeleteMsg(null);
      } else {
        setComposerError(
          translateApiError(locale, res.error.code, res.error.message),
        );
      }
    } finally {
      setDeletingBusy(false);
    }
  }, [
    computeWindowForBounds,
    confirmDeleteMsg,
    conversation.id,
    conversation.pinnedMessageId,
    deletingBusy,
    locale,
    onConversationPinnedMessage,
  ]);

  const handleCopySelected = useCallback(async () => {
    const selectedText = messagesRef.current.filter(
      (m) => selectedMsgIds.has(m.id) && Boolean(m.body?.trim()),
    );
    if (selectedText.length === 0) return;
    const uniqueSenders = new Set(selectedText.map((m) => m.senderId));
    const joined =
      uniqueSenders.size <= 1
        ? selectedText.map((m) => m.body!.trim()).join('\n\n')
        : selectedText
            .map((m) => {
              const name =
                m.authorDisplayMode === 'channel'
                  ? conversation.title
                  : m.authorProfile?.displayName ||
                    (m.senderId === currentUserId
                      ? t.common.youPrefix
                      : conversation.peer?.displayName || conversation.title);
              return `${name}: ${m.body!.trim()}`;
            })
            .join('\n\n');
    try {
      await navigator.clipboard?.writeText(joined);
      showToast(
        selectedText.length === 1
          ? t.chat.copiedNotice
          : formatText(t.chat.copiedMultipleNotice, {
              count: selectedText.length,
            }),
        'success',
      );
      setSelectionMode(false);
      setSelectedMsgIds(new Set());
    } catch {
      // Clipboard unavailable.
    }
  }, [
    conversation.peer?.displayName,
    conversation.title,
    currentUserId,
    selectedMsgIds,
    showToast,
    t.chat.copiedMultipleNotice,
    t.chat.copiedNotice,
    t.common.youPrefix,
  ]);

  const handleConfirmDeleteSelected = useCallback(async () => {
    if (deletingBusy || selectedMsgIds.size === 0) return;
    const targets = messagesRef.current.filter(
      (m) =>
        selectedMsgIds.has(m.id) &&
        (m.senderId === currentUserId || canDeleteOtherMessage),
    );
    if (targets.length === 0) {
      setConfirmDeleteSelectedOpen(false);
      return;
    }
    setDeletingBusy(true);
    try {
      const results = await Promise.all(
        targets.map(async (m) => ({
          id: m.id,
          res: await deleteMessageApi(conversation.id, m.id),
        })),
      );
      const deletedSet = new Set(
        results.filter((item) => item.res.ok).map((item) => item.id),
      );
      if (deletedSet.size > 0) {
        setMessages((prev) => {
          const next = prev.filter((m) => !deletedSet.has(m.id));
          setWindowRange((w) =>
            computeWindowForBounds(
              next,
              Math.min(w.start, Math.max(0, next.length - 1)),
              Math.min(w.end, next.length),
            ),
          );
          return next;
        });
        if (
          conversation.pinnedMessageId &&
          deletedSet.has(conversation.pinnedMessageId)
        ) {
          onConversationPinnedMessage?.(conversation.id, null);
        }
      }
      if (deletedSet.size < selectedMsgIds.size) {
        showToast(
          formatText(t.chat.deleteSelectedPartialNotice, {
            deleted: deletedSet.size,
          }),
          'info',
        );
      }
      setConfirmDeleteSelectedOpen(false);
      setSelectionMode(false);
      setSelectedMsgIds(new Set());
    } finally {
      setDeletingBusy(false);
    }
  }, [
    canDeleteOtherMessage,
    computeWindowForBounds,
    conversation.id,
    conversation.pinnedMessageId,
    currentUserId,
    deletingBusy,
    onConversationPinnedMessage,
    selectedMsgIds,
    showToast,
    t.chat.deleteSelectedPartialNotice,
  ]);

  const jumpToMessage = useCallback(
    (targetId: string) => {
      const idx = messagesRef.current.findIndex((m) => m.id === targetId);
      if (idx < 0) return;
      const inWindow = idx >= windowRange.start && idx < windowRange.end;
      if (!inWindow && messagesRef.current.length > WINDOW_THRESHOLD) {
        const half = Math.floor(WINDOW_SIZE / 2);
        const start = Math.max(
          0,
          Math.min(idx - half, messagesRef.current.length - WINDOW_SIZE),
        );
        const end = Math.min(messagesRef.current.length, start + WINDOW_SIZE);
        setWindowRange(computeWindowForBounds(messagesRef.current, start, end));
        requestAnimationFrame(() => {
          requestAnimationFrame(() => {
            const targetEl = document.getElementById(`msg-${targetId}`);
            targetEl?.scrollIntoView({ behavior: 'smooth', block: 'center' });
          });
        });
      } else {
        const targetEl = document.getElementById(`msg-${targetId}`);
        targetEl?.scrollIntoView({ behavior: 'smooth', block: 'center' });
      }
      setHighlightedMsgId(targetId);
      window.setTimeout(() => {
        setHighlightedMsgId((prev) => (prev === targetId ? null : prev));
      }, 1600);
    },
    [computeWindowForBounds, windowRange.end, windowRange.start],
  );

  useEffect(() => {
    const onVoiceEnded = (e: Event) => {
      const endedAttachmentId = (e as CustomEvent<string>).detail;
      if (!endedAttachmentId) return;
      const list = messagesRef.current;
      const msgIdx = list.findIndex((m) =>
        m.attachments.some((a) => a.id === endedAttachmentId),
      );
      if (msgIdx < 0) return;
      const nextMsg = list[msgIdx + 1];
      if (!nextMsg || nextMsg.deletedAt) return;
      const nextVoice = nextMsg.attachments.find(
        (a) => a.kind === 'voice' && a.status === 'ready' && a.signedUrl,
      );
      if (nextVoice) {
        window.dispatchEvent(
          new CustomEvent('musey:voice-trigger-play', { detail: nextVoice.id }),
        );
      }
    };
    window.addEventListener('musey:voice-ended', onVoiceEnded);
    const onScrollToMessageEvent = (e: Event) => {
      const detail = (
        e as CustomEvent<{ conversationId?: string; messageId?: string }>
      ).detail;
      if (detail?.conversationId === conversation.id && detail.messageId) {
        jumpToMessage(detail.messageId);
      }
    };
    window.addEventListener('musey:scroll-to-message', onScrollToMessageEvent);
    const onToggleSearchEvent = (e: Event) => {
      const targetConvId = (e as CustomEvent<string>).detail;
      if (targetConvId === conversation.id) {
        setSearchOpen((prev) => {
          const next = !prev;
          if (!next) setHistoryQuery('');
          return next;
        });
      }
    };
    window.addEventListener('musey:toggle-chat-search', onToggleSearchEvent);
    return () => {
      window.removeEventListener('musey:voice-ended', onVoiceEnded);
      window.removeEventListener(
        'musey:scroll-to-message',
        onScrollToMessageEvent,
      );
      window.removeEventListener(
        'musey:toggle-chat-search',
        onToggleSearchEvent,
      );
    };
  }, [conversation.id, jumpToMessage]);

  const handleSendVideoNote = useCallback(
    async (file: File, durationMs: number) => {
      setComposerError(null);
      setSending(true);
      try {
        const sessionRes = await createAttachmentUploadSessionApi(
          conversation.id,
          {
            kind: 'video_note',
            fileName: file.name,
            mimeType: normalizeMimeType(file.type) || 'video/webm',
            byteSize: file.size,
            width: 400,
            height: 400,
            durationMs,
          },
        );
        if (!sessionRes.ok) {
          setComposerError(
            translateApiError(
              locale,
              sessionRes.error.code,
              sessionRes.error.message,
            ),
          );
          return;
        }
        const uploadRes = await uploadFileToSignedUrlApi(
          sessionRes.data.uploadUrl,
          file,
          () => {},
        );
        if (!uploadRes.ok) {
          void cancelPendingAttachmentApi(sessionRes.data.attachmentId).catch(
            () => {},
          );
          setComposerError(t.chat.uploadFailed);
          return;
        }

        const msgRes = await sendMessageApi(conversation.id, {
          kind: 'video_note',
          attachmentIds: [sessionRes.data.attachmentId],
          replyToId: replyingTo?.id ?? null,
          topicId: isGroup && conversation.topicsEnabled ? activeTopicId : null,
          clientNonce: createClientNonce(),
        });
        if (!msgRes.ok) {
          setComposerError(
            translateApiError(locale, msgRes.error.code, msgRes.error.message),
          );
          return;
        }
        setReplyingTo(null);
        markMessageAnimated(msgRes.data.id, 'send');
        setMessages((prev) => {
          const next = mergeMessages(prev, {
            ...msgRes.data,
            deliveryState: 'sent',
          });
          setWindowRange(
            computeWindowForBounds(
              next,
              Math.max(0, next.length - WINDOW_SIZE),
              next.length,
            ),
          );
          return next;
        });
        onConversationActivity(
          msgRes.data.conversationId,
          '[video_note]',
          msgRes.data.senderId,
          msgRes.data.createdAt,
        );
        requestAnimationFrame(() => scrollToBottom('smooth'));
      } finally {
        setSending(false);
      }
    },
    [
      activeTopicId,
      computeWindowForBounds,
      conversation.id,
      conversation.topicsEnabled,
      isGroup,
      locale,
      markMessageAnimated,
      onConversationActivity,
      replyingTo?.id,
      scrollToBottom,
      t.chat.uploadFailed,
    ],
  );

  const handleForwardToConversation = useCallback(
    async (targetConvId: string) => {
      if (forwardingMessages.length === 0 || forwardingBusyKey) return;
      setForwardingBusyKey(`conv:${targetConvId}`);
      try {
        const sorted = [...forwardingMessages].sort(
          (a, b) => Date.parse(a.createdAt) - Date.parse(b.createdAt),
        );
        for (const srcMsg of sorted) {
          const fallbackBody = srcMsg.body?.trim() || null;
          const res = await sendMessageApi(targetConvId, {
            body: fallbackBody,
            forwardedFromMessageId: srcMsg.id,
            forwardedFromUserId:
              srcMsg.forwardedFromUserId ??
              (srcMsg.authorDisplayMode === 'channel' ? null : srcMsg.senderId),
            clientNonce: createClientNonce(),
          });
          if (res.ok) {
            onConversationActivity(
              res.data.conversationId,
              res.data.body ?? `[${res.data.kind}]`,
              res.data.senderId,
              res.data.createdAt,
            );
          } else {
            setComposerError(
              translateApiError(locale, res.error.code, res.error.message),
            );
            return;
          }
        }
        setForwardingMessages([]);
        setForwardSearch('');
        setSelectionMode(false);
        setSelectedMsgIds(new Set());
        onSelectConversation?.(targetConvId);
      } finally {
        setForwardingBusyKey(null);
      }
    },
    [
      forwardingBusyKey,
      forwardingMessages,
      locale,
      onConversationActivity,
      onSelectConversation,
    ],
  );

  const handleForwardToContact = useCallback(
    async (contactUserId: string) => {
      if (forwardingMessages.length === 0 || forwardingBusyKey) return;
      setForwardingBusyKey(`user:${contactUserId}`);
      try {
        const convRes = await openDirectConversationApi(contactUserId);
        if (!convRes.ok) {
          setComposerError(
            translateApiError(locale, convRes.error.code, convRes.error.message),
          );
          return;
        }
        const sorted = [...forwardingMessages].sort(
          (a, b) => Date.parse(a.createdAt) - Date.parse(b.createdAt),
        );
        for (const srcMsg of sorted) {
          const res = await sendMessageApi(convRes.data.id, {
            body: srcMsg.body?.trim() || null,
            forwardedFromMessageId: srcMsg.id,
            forwardedFromUserId:
              srcMsg.forwardedFromUserId ??
              (srcMsg.authorDisplayMode === 'channel' ? null : srcMsg.senderId),
            clientNonce: createClientNonce(),
          });
          if (res.ok) {
            onConversationActivity(
              res.data.conversationId,
              res.data.body ?? `[${res.data.kind}]`,
              res.data.senderId,
              res.data.createdAt,
            );
          }
        }
        setForwardingMessages([]);
        setForwardSearch('');
        setSelectionMode(false);
        setSelectedMsgIds(new Set());
        onSelectConversation?.(convRes.data.id);
      } finally {
        setForwardingBusyKey(null);
      }
    },
    [
      forwardingBusyKey,
      forwardingMessages,
      locale,
      onConversationActivity,
      onSelectConversation,
    ],
  );

  const submitMessage = async (
    bodyText: string,
    existingNonce?: string,
    retryPayload?: {
      kind: 'text' | 'media' | 'voice';
      attachmentIds: string[];
      optimisticAttachments?: AttachmentMeta[];
    },
  ) => {
    const trimmed = bodyText.trim();

    if (editingMessage && !existingNonce && !retryPayload) {
      if (!trimmed || sending) return;
      setSending(true);
      try {
        const res = await editMessageApi(
          conversation.id,
          editingMessage.id,
          trimmed,
        );
        if (!res.ok) {
          setComposerError(
            translateApiError(locale, res.error.code, res.error.message),
          );
          return;
        }
        setMessages((prev) =>
          mergeMessages(prev, { ...res.data, deliveryState: 'sent' }),
        );
        setEditingMessage(null);
        setDraft('');
      } finally {
        setSending(false);
      }
      return;
    }

    const readyItems = retryPayload
      ? []
      : stagedAttachments.filter((a) => a.status === 'ready' && a.attachmentId);

    const hasUploading =
      !retryPayload && stagedAttachments.some((a) => a.status === 'uploading');
    if (hasUploading || sending) return;

    const attachmentIds = retryPayload
      ? retryPayload.attachmentIds
      : readyItems.map((a) => a.attachmentId!);

    if (!trimmed && attachmentIds.length === 0) return;

    const resolvedKind: 'text' | 'media' | 'voice' = retryPayload
      ? retryPayload.kind
      : readyItems.length > 0
        ? readyItems.every((a) => a.kind === 'voice')
          ? 'voice'
          : 'media'
        : 'text';

    const optimisticAttachments: AttachmentMeta[] = retryPayload
      ? (retryPayload.optimisticAttachments ?? [])
      : readyItems.map((a) => ({
          id: a.attachmentId!,
          kind: a.kind,
          fileName: a.fileName,
          mimeType: a.mimeType,
          byteSize: a.byteSize,
          width: a.width,
          height: a.height,
          durationMs: a.durationMs,
          waveform: a.waveform,
          status: 'ready',
          expiresAt:
            a.uploadedMeta?.expiresAt ??
            new Date(Date.now() + 30 * 86400_000).toISOString(),
          deletedFromStorageAt: null,
          signedUrl: a.previewUrl,
        }));

    const replyTarget = !retryPayload ? replyingTo : null;
    const clientNonce = existingNonce || createClientNonce();
    const resolvedTopicId =
      isGroup && conversation.topicsEnabled ? activeTopicId : null;

    const extractedMentions: MentionMeta[] = [];
    if (isGroup && trimmed && communityMembers.length > 0) {
      const seenMentionIds = new Set<string>();
      const matches = trimmed.matchAll(/@([a-zA-Z0-9_]{3,32})/g);
      for (const m of matches) {
        const uname = (m[1] ?? '').toLowerCase();
        const found = communityMembers.find(
          (member) => member.user.username.toLowerCase() === uname,
        );
        if (found && !seenMentionIds.has(found.userId)) {
          seenMentionIds.add(found.userId);
          extractedMentions.push({
            userId: found.userId,
            username: found.user.username,
          });
        }
      }
    }

    const optimistic: UiMessage = {
      id: `pending-${clientNonce}`,
      conversationId: conversation.id,
      senderId: currentUserId,
      replyToId: replyTarget?.id ?? null,
      replyPreview: replyTarget
        ? {
            id: replyTarget.id,
            senderId: replyTarget.senderId,
            senderName:
              replyTarget.senderId === currentUserId
                ? t.common.youPrefix
                : replyTarget.authorProfile?.displayName || conversation.title,
            kind: replyTarget.kind,
            body: replyTarget.body,
          }
        : null,
      forwardedFromMessageId: null,
      forwardedFromUserId: null,
      topicId: resolvedTopicId,
      mentions: extractedMentions,
      authorDisplayMode: isChannel ? 'channel' : 'user',
      viewsCount: isChannel ? 1 : 0,
      commentsCount: 0,
      kind: resolvedKind as MessageKind,
      body: trimmed || null,
      attachments: optimisticAttachments,
      reactions: [],
      clientNonce,
      isEdited: false,
      editedAt: null,
      deletedAt: null,
      createdAt: new Date().toISOString(),
      deliveryState: 'sending',
      retryKind: resolvedKind,
      retryAttachmentIds: attachmentIds,
    };

    setComposerError(null);
    markMessageAnimated(optimistic.id, 'send');
    setMessages((prev) => {
      const next = mergeMessages(prev, optimistic);
      setWindowRange(
        computeWindowForBounds(
          next,
          Math.max(0, next.length - WINDOW_SIZE),
          next.length,
        ),
      );
      return next;
    });

    const urlsToRevoke = !retryPayload
      ? readyItems.map((a) => a.previewUrl).filter(Boolean) as string[]
      : [];

    if (!existingNonce) {
      setDraft('');
      setReplyingTo(null);
      setStagedAttachments((prev) => prev.filter((a) => a.status !== 'ready'));
      emitTypingSignal(false);
      lastTypingSentAtRef.current = 0;
      if (typingStopTimerRef.current) {
        window.clearTimeout(typingStopTimerRef.current);
        typingStopTimerRef.current = null;
      }
    }
    requestAnimationFrame(() => scrollToBottom('smooth'));

    setSending(true);
    try {
      const res = await sendMessageApi(conversation.id, {
        body: trimmed || null,
        kind: resolvedKind,
        attachmentIds,
        replyToId: replyTarget?.id ?? null,
        topicId: resolvedTopicId,
        mentions: extractedMentions,
        clientNonce,
      });

      if (!res.ok) {
        setComposerError(
          translateApiError(locale, res.error.code, res.error.message),
        );
        setMessages((prev) =>
          prev.map((m) =>
            m.clientNonce === clientNonce
              ? { ...m, deliveryState: 'failed' }
              : m,
          ),
        );
        return;
      }

      for (const blobUrl of urlsToRevoke) {
        URL.revokeObjectURL(blobUrl);
      }

      setMessages((prev) =>
        mergeMessages(prev, { ...res.data, deliveryState: 'sent' }),
      );

      const previewSummary =
        res.data.body?.trim() ||
        (resolvedKind === 'voice' ? '[voice]' : '[media]');
      onConversationActivity(
        res.data.conversationId,
        previewSummary,
        res.data.senderId,
        res.data.createdAt,
      );
    } catch {
      setMessages((prev) =>
        prev.map((m) =>
          m.clientNonce === clientNonce ? { ...m, deliveryState: 'failed' } : m,
        ),
      );
    } finally {
      setSending(false);
    }
  };

  const handleFormSubmit = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    await submitMessage(draft);
    if (textareaRef.current) {
      textareaRef.current.style.height = 'auto';
    }
  };

  const handleKeyDown = (event: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if (event.key === 'Enter' && !event.shiftKey) {
      event.preventDefault();
      // IME-safe enter-to-submit including Safari compositionend keyCode 229 guard
      if (event.nativeEvent.isComposing || event.keyCode === 229) {
        return;
      }
      formRef.current?.requestSubmit();
    }
  };

  const timeFormatter = new Intl.DateTimeFormat(locale === 'ru' ? 'ru-RU' : 'en-US', {
    hour: '2-digit',
    minute: '2-digit',
  });
  const dayFormatter = new Intl.DateTimeFormat(locale === 'ru' ? 'ru-RU' : 'en-US', {
    day: 'numeric',
    month: 'long',
    year: 'numeric',
  });
  const dayMonthFormatter = new Intl.DateTimeFormat(
    locale === 'ru' ? 'ru-RU' : 'en-US',
    {
      day: 'numeric',
      month: 'long',
    },
  );
  const formatDayPillLabel = (dateObj: Date): string => {
    const dk = dateObj.toDateString();
    if (dk === todayDayKey) return t.chat.todayLabel;
    if (dk === yesterdayDayKey) return t.chat.yesterdayLabel;
    return dateObj.getFullYear() === todayYear
      ? dayMonthFormatter.format(dateObj)
      : dayFormatter.format(dateObj);
  };

  const connectionLabel =
    realtimeState === 'connected'
      ? t.chat.realtimeConnected
      : realtimeState === 'offline'
        ? t.chat.realtimeOffline
        : realtimeState === 'reconnecting'
          ? t.chat.realtimeReconnecting
          : t.chat.realtimeConnecting;

  const peerReadTime = conversation.peerLastReadAt
    ? Date.parse(conversation.peerLastReadAt)
    : Number.NaN;
  const peerDeliveredTime = conversation.peerLastDeliveredAt
    ? Date.parse(conversation.peerLastDeliveredAt)
    : peerReadTime;

  const activePinnedMessage = conversation.pinnedMessageId
    ? (messages.find((m) => m.id === conversation.pinnedMessageId) ??
      (pinnedBannerMessage?.id === conversation.pinnedMessageId
        ? pinnedBannerMessage
        : null))
    : null;

  const readyPhotos: AttachmentMeta[] = [];
  for (const msg of messages) {
    for (const att of msg.attachments) {
      if (att.kind === 'image' && att.status === 'ready' && att.signedUrl) {
        readyPhotos.push(att);
      }
    }
  }

  const lightboxIndex = lightboxAttId
    ? readyPhotos.findIndex((p) => p.id === lightboxAttId)
    : -1;

  const hasUploadingAttachment = stagedAttachments.some(
    (a) => a.status === 'uploading',
  );
  const hasReadyAttachment = stagedAttachments.some(
    (a) => a.status === 'ready',
  );
  const canSendMessage =
    !sending &&
    !hasUploadingAttachment &&
    (editingMessage
      ? draft.trim().length > 0
      : draft.trim().length > 0 || hasReadyAttachment);

  const isWindowed = messages.length > WINDOW_THRESHOLD;
  const visibleStart = isWindowed ? windowRange.start : 0;
  const visibleEnd = isWindowed ? windowRange.end : messages.length;
  const visibleSlice = isWindowed
    ? messages.slice(visibleStart, visibleEnd)
    : messages;

  return (
    <div
      onDragOver={(e) => {
        if (e.dataTransfer?.types.includes('Files')) {
          e.preventDefault();
          setDragActive(true);
        }
      }}
      onDragLeave={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget as Node | null)) {
          setDragActive(false);
        }
      }}
      onDrop={(e) => {
        e.preventDefault();
        setDragActive(false);
        const dropped = Array.from(e.dataTransfer?.files ?? []);
        if (dropped.length > 0) {
          void enqueueAttachmentFiles(dropped, null);
        }
      }}
      className="relative flex min-h-0 flex-1 flex-col"
    >
      {dragActive ? (
        <div className="pointer-events-none absolute inset-3 z-30 flex items-center justify-center rounded-2xl border-2 border-dashed border-[var(--musey-accent)] bg-[var(--musey-bg-surface)]/90 backdrop-blur-xs">
          <p className="rounded-xl bg-[var(--musey-accent-soft)] px-4 py-2.5 text-sm font-semibold text-[var(--musey-accent)]">
            {t.chat.dropHint}
          </p>
    </div>
      ) : null}
      {realtimeState !== 'connected' || searchOpen || conversation.handle ? (
        <div className="musey-glass flex min-h-8 items-center justify-between gap-3 border-b border-[var(--musey-border)]/60 px-3.5 py-1 text-[11px] text-[var(--musey-text-muted)] sm:px-4">
          <div className="flex min-w-0 items-center gap-2.5">
            {realtimeState !== 'connected' ? (
              <span className="inline-flex items-center gap-1.5 font-medium text-[var(--musey-amber)]">
                <span
                  aria-hidden="true"
                  className={`h-1.5 w-1.5 rounded-full ${
                    realtimeState === 'offline'
                      ? 'bg-[var(--musey-danger)]'
                      : 'bg-[var(--musey-amber)]'
                  }`}
                />
                {connectionLabel}
              </span>
            ) : conversation.handle ? (
              <span className="truncate font-mono">@{conversation.handle}</span>
            ) : (
              <span
                className={
                  peerTyping
                    ? 'font-medium text-[var(--musey-accent)]'
                    : isPeerOnline
                      ? 'font-medium text-[var(--musey-teal)]'
                      : 'text-[var(--musey-text-muted)]'
                }
              >
                {peerTyping
                  ? t.chat.typingIndicator
                  : isPeerOnline
                    ? t.chat.onlineStatus
                    : t.chat.offlineStatus}
              </span>
            )}
      </div>
          <button
            type="button"
            onClick={() => {
              setSearchOpen((prev) => {
                const next = !prev;
                if (!next) setHistoryQuery('');
                return next;
              });
            }}
            aria-label={t.community.searchMessagesPlaceholder}
            title={t.community.searchMessagesPlaceholder}
            className={`inline-flex h-6 w-6 items-center justify-center rounded-full transition-colors ${
              searchOpen
                ? 'bg-[var(--musey-accent-soft)] text-[var(--musey-accent)]'
                : 'text-[var(--musey-text-muted)] hover:bg-[var(--musey-bg-hover)] hover:text-[var(--musey-text-primary)]'
            }`}
          >
            <Search className="h-3.5 w-3.5" aria-hidden="true" />
          </button>
    </div>
      ) : (
        <button
          type="button"
          onClick={() => setSearchOpen(true)}
          aria-label={t.community.searchMessagesPlaceholder}
          title={t.community.searchMessagesPlaceholder}
          className="musey-glass absolute top-2 right-3 z-20 inline-flex h-8 w-8 items-center justify-center rounded-full text-[var(--musey-text-muted)] opacity-75 shadow-sm ring-1 ring-white/15 transition-opacity hover:opacity-100 hover:text-[var(--musey-text-primary)]"
        >
          <Search className="h-3.5 w-3.5" aria-hidden="true" />
        </button>
      )}

      {activeVoiceControl ? (
        <GlobalMediaBar
          control={activeVoiceControl}
          onJumpToSource={() => {
            if (activeVoiceControl.messageId) {
              jumpToMessage(activeVoiceControl.messageId);
            }
          }}
        />
      ) : null}

      {searchOpen ? (
        <div className="flex items-center gap-2 border-b border-[var(--musey-border)] bg-[var(--musey-bg-surface)] px-4 py-2">
          <Search
            className="h-3.5 w-3.5 shrink-0 text-[var(--musey-text-muted)]"
            aria-hidden="true"
          />
          <input
            type="search"
            value={historyQuery}
            onChange={(e) => setHistoryQuery(e.target.value)}
            placeholder={t.community.searchMessagesPlaceholder}
            className="h-7 min-w-0 flex-1 bg-transparent text-xs text-[var(--musey-text-primary)] placeholder:text-[var(--musey-text-muted)] focus:outline-none"
          />
          {historyQuery ? (
            <button
              type="button"
              onClick={() => setHistoryQuery('')}
              aria-label={t.common.clearSearch}
              className="rounded p-1 text-[var(--musey-text-muted)] hover:bg-[var(--musey-bg-hover)]"
            >
              <X className="h-3.5 w-3.5" aria-hidden="true" />
            </button>
          ) : null}
    </div>
      ) : null}

      {isGroup && conversation.topicsEnabled ? (
        <div className="border-b border-[var(--musey-border)] bg-[var(--musey-bg-surface)] px-4 py-2">
          <div className="flex items-center gap-1.5 overflow-x-auto">
            <button
              type="button"
              onClick={() => setActiveTopicId(null)}
              className={`shrink-0 rounded-lg px-2.5 py-1 text-xs font-medium transition-colors ${
                activeTopicId === null
                  ? 'bg-[var(--musey-accent)] text-white'
                  : 'bg-[var(--musey-bg-elevated)] text-[var(--musey-text-secondary)] hover:bg-[var(--musey-bg-hover)]'
              }`}
            >
              {t.community.topicsAllMessages}
            </button>
            {topics.map((topic) => {
              const selected = activeTopicId === topic.id;
              return (
                <button
                  key={topic.id}
                  type="button"
                  onClick={() => setActiveTopicId(topic.id)}
                  className={`inline-flex shrink-0 items-center gap-1.5 rounded-lg px-2.5 py-1 text-xs font-medium transition-colors ${
                    selected
                      ? 'bg-[var(--musey-accent)] text-white'
                      : 'bg-[var(--musey-bg-elevated)] text-[var(--musey-text-secondary)] hover:bg-[var(--musey-bg-hover)]'
                  }`}
                >
                  <span>{topic.iconEmoji}</span>
                  <span className="max-w-[140px] truncate">{topic.title}</span>
                  {topic.isPinned ? <Pin className="h-2.5 w-2.5" aria-hidden="true" /> : null}
                  {topic.isClosed ? (
                    <Lock className="h-2.5 w-2.5 opacity-80" aria-hidden="true" />
                  ) : null}
                  {topic.isMuted ? (
                    <BellOff className="h-2.5 w-2.5 opacity-70" aria-hidden="true" />
                  ) : null}
                </button>
              );
            })}
            {canCreateTopic ? (
              <button
                type="button"
                onClick={() => setNewTopicOpen((prev) => !prev)}
                className="inline-flex shrink-0 items-center gap-1 rounded-lg border border-dashed border-[var(--musey-border-strong)] px-2.5 py-1 text-xs font-medium text-[var(--musey-accent)] hover:bg-[var(--musey-accent-soft)]"
              >
                <Plus className="h-3 w-3" aria-hidden="true" />
                {t.community.newTopicBtn}
              </button>
            ) : null}
      </div>

          {activeTopic ? (
            <div className="mt-1.5 flex flex-wrap items-center justify-between gap-2 text-[11px] text-[var(--musey-text-muted)]">
              <span className="font-medium text-[var(--musey-text-secondary)]">
                {activeTopic.iconEmoji} {activeTopic.title}
                {activeTopic.isClosed ? ` · ${t.community.topicClosedBadge}` : ''}
              </span>
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => void handleToggleTopicMute(activeTopic)}
                  className="inline-flex items-center gap-1 rounded px-2 py-0.5 hover:bg-[var(--musey-bg-hover)]"
                >
                  {activeTopic.isMuted ? (
                    <Bell className="h-3 w-3" aria-hidden="true" />
                  ) : (
                    <BellOff className="h-3 w-3" aria-hidden="true" />
                  )}
                  {activeTopic.isMuted
                    ? t.community.unmuteTopicBtn
                    : t.community.muteTopicBtn}
                </button>
                {canManageTopics ? (
                  <>
                    <button
                      type="button"
                      onClick={() => void handleToggleTopicClosed(activeTopic)}
                      className="inline-flex items-center gap-1 rounded px-2 py-0.5 hover:bg-[var(--musey-bg-hover)]"
                    >
                      {activeTopic.isClosed ? (
                        <Unlock className="h-3 w-3" aria-hidden="true" />
                      ) : (
                        <Lock className="h-3 w-3" aria-hidden="true" />
                      )}
                      {activeTopic.isClosed
                        ? t.community.reopenTopicBtn
                        : t.community.closeTopicBtn}
                    </button>
                    <button
                      type="button"
                      onClick={() => void handleDeleteTopic(activeTopic)}
                      className="inline-flex items-center gap-1 rounded px-2 py-0.5 text-[var(--musey-danger)] hover:bg-[var(--musey-danger-soft)]"
                    >
                      <Trash2 className="h-3 w-3" aria-hidden="true" />
                      {t.community.deleteTopicBtn}
                    </button>
                  </>
                ) : null}
          </div>
        </div>
          ) : null}

          {newTopicOpen ? (
            <form
              onSubmit={(e) => void handleCreateTopic(e)}
              className="mt-2 flex items-center gap-2"
            >
              <input
                type="text"
                value={newTopicEmoji}
                onChange={(e) => setNewTopicEmoji(e.target.value)}
                maxLength={8}
                className="h-8 w-12 rounded-lg border border-[var(--musey-border)] bg-[var(--musey-bg-elevated)] text-center text-sm"
              />
              <input
                type="text"
                value={newTopicTitle}
                onChange={(e) => setNewTopicTitle(e.target.value)}
                maxLength={80}
                placeholder={t.community.topicTitlePlaceholder}
                className="h-8 min-w-0 flex-1 rounded-lg border border-[var(--musey-border)] bg-[var(--musey-bg-elevated)] px-2.5 text-xs text-[var(--musey-text-primary)]"
              />
              <button
                type="submit"
                disabled={creatingTopic || !newTopicTitle.trim()}
                className="h-8 rounded-lg bg-[var(--musey-accent)] px-3 text-xs font-semibold text-white disabled:opacity-50"
              >
                {t.community.createBtn}
              </button>
            </form>
          ) : null}
    </div>
      ) : null}

      {activePinnedMessage ? (
        <div className="flex items-center justify-between gap-3 border-b border-[var(--musey-border)] bg-[var(--musey-bg-surface)] px-4 py-2 text-xs">
          <button
            type="button"
            onClick={() => {
              const el = document.getElementById(`msg-${activePinnedMessage.id}`);
              el?.scrollIntoView({ behavior: 'smooth', block: 'center' });
            }}
            className="flex min-w-0 flex-1 items-center gap-2 text-left hover:opacity-85"
          >
            <Pin className="h-3.5 w-3.5 shrink-0 text-[var(--musey-accent)]" aria-hidden="true" />
            <div className="min-w-0">
              <span className="font-semibold text-[var(--musey-accent)]">
                {t.chat.pinnedMessageBanner}:{' '}
              </span>
              <span className="truncate text-[var(--musey-text-secondary)]">
                {activePinnedMessage.body ||
                  activePinnedMessage.attachments[0]?.fileName ||
                  t.chat.voiceMessageLabel}
              </span>
        </div>
          </button>
          <button
            type="button"
            onClick={() => void handleTogglePinMessage(null)}
            aria-label={t.chat.unpinAction}
            title={t.chat.unpinAction}
            className="inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-md text-[var(--musey-text-muted)] hover:bg-[var(--musey-bg-hover)] hover:text-[var(--musey-text-primary)]"
          >
            <PinOff className="h-3.5 w-3.5" aria-hidden="true" />
          </button>
    </div>
      ) : null}

      {selectionMode ? (() => {
        const selectedCount = selectedMsgIds.size;
        const canCopyAny = messages.some(
          (m) => selectedMsgIds.has(m.id) && Boolean(m.body?.trim()),
        );
        const canDeleteAny = messages.some(
          (m) =>
            selectedMsgIds.has(m.id) &&
            (m.senderId === currentUserId || canDeleteOtherMessage),
        );
        return (
          <div className="tg-header-surface musey-spring-in flex flex-wrap items-center justify-between gap-2 border-b border-[var(--tg-border)] px-3 py-2 text-xs sm:px-4">
            <span className="tg-tabular font-semibold text-[var(--tg-text-primary)]">
              {formatText(t.chat.selectedCount, { count: selectedCount })}
            </span>
            <div className="flex items-center gap-1.5 sm:gap-2">
              <button
                type="button"
                disabled={!canCopyAny}
                onClick={() => void handleCopySelected()}
                className="inline-flex h-8 items-center gap-1.5 rounded-full border border-[var(--tg-border-strong)] bg-[var(--tg-bg-surface)] px-3 text-xs font-medium text-[var(--tg-text-primary)] hover:bg-[var(--tg-bg-hover)] disabled:opacity-45"
              >
                <Copy className="h-3.5 w-3.5" aria-hidden="true" />
                <span className="hidden sm:inline">{t.chat.copySelectedAction}</span>
              </button>
              <button
                type="button"
                disabled={selectedCount === 0}
                onClick={() => {
                  const chosen = messages.filter((m) => selectedMsgIds.has(m.id));
                  if (chosen.length > 0) setForwardingMessages(chosen);
                }}
                className="inline-flex h-8 items-center gap-1.5 rounded-full bg-[var(--tg-accent)] px-3 text-xs font-semibold text-white hover:bg-[var(--tg-accent-hover)] disabled:opacity-45"
              >
                <Forward className="h-3.5 w-3.5" aria-hidden="true" />
                <span>{t.chat.forwardAction}</span>
              </button>
              <button
                type="button"
                disabled={!canDeleteAny}
                onClick={() => setConfirmDeleteSelectedOpen(true)}
                className="inline-flex h-8 items-center gap-1.5 rounded-full bg-[var(--tg-danger-soft)] px-3 text-xs font-semibold text-[var(--tg-danger)] hover:opacity-90 disabled:opacity-45"
              >
                <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                <span className="hidden sm:inline">{t.chat.deleteAction}</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  setSelectionMode(false);
                  setSelectedMsgIds(new Set());
                }}
                aria-label={t.common.cancel}
                className="inline-flex h-8 items-center rounded-full border border-[var(--tg-border-strong)] px-3 text-xs font-medium text-[var(--tg-text-secondary)] hover:bg-[var(--tg-bg-hover)]"
              >
                {t.common.cancel}
              </button>
        </div>
      </div>
        );
      })() : null}

      <div className="relative flex min-h-0 flex-1 flex-col overflow-hidden">
        {stickyDateLabel ? (
          <div
            aria-hidden="true"
            className={`pointer-events-none absolute top-2.5 left-1/2 z-20 -translate-x-1/2 transition-[opacity,transform] duration-200 ${
              stickyDateVisible
                ? 'translate-y-0 opacity-100'
                : '-translate-y-1.5 opacity-0'
            }`}
          >
            <span className="tg-header-surface inline-block rounded-full border border-[var(--tg-border)] px-3 py-1 text-[11px] font-medium text-[var(--tg-text-secondary)] shadow-[var(--tg-shadow-sm)]">
              {stickyDateLabel}
            </span>
      </div>
        ) : null}
        {(() => {
          const wp = appearance?.chatWallpaper;
          if (!wp) return null;
          const gradCss =
            WALLPAPER_GRADIENTS.find((g) => g.id === wp.gradientId)?.css ??
            WALLPAPER_GRADIENTS[0].css;
          const patUrl = getPatternDataUri(wp.patternId);
          return (
            <>
              {wp.type !== 'default' ? (
                <div
                  aria-hidden="true"
                  style={{
                    backgroundColor:
                      wp.type === 'solid' ? wp.solidColor : undefined,
                    backgroundImage:
                      wp.type === 'image' && wp.customImageUrl
                        ? `url(${wp.customImageUrl})`
                        : wp.type === 'gradient'
                          ? gradCss
                          : undefined,
                    backgroundSize: 'cover',
                    backgroundPosition: 'center',
                    filter: wp.blurPx > 0 ? `blur(${wp.blurPx}px)` : undefined,
                  }}
                  className="pointer-events-none absolute inset-0 scale-105"
                />
              ) : null}
              {patUrl ? (
                <div
                  aria-hidden="true"
                  style={{
                    backgroundImage: patUrl,
                    opacity: wp.patternOpacity,
                  }}
                  className="pointer-events-none absolute inset-0 bg-repeat"
                />
              ) : null}
            </>
          );
        })()}

        <div
          ref={scrollRef}
          onScroll={handleScroll}
          className="musey-scroll relative z-10 flex-1 px-3 py-4 sm:px-6"
        >
        {hasMore ? (
          <div className="mb-4 flex justify-center">
            <button
              type="button"
              disabled={loadingOlder}
              onClick={handleLoadOlder}
              className="inline-flex h-8 items-center gap-1.5 rounded-full border border-[var(--musey-border-strong)] bg-[var(--musey-bg-surface)] px-3.5 text-xs font-medium text-[var(--musey-text-secondary)] hover:bg-[var(--musey-bg-hover)] hover:text-[var(--musey-text-primary)] disabled:opacity-60"
            >
              {loadingOlder ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
              ) : (
                <ChevronUp className="h-3.5 w-3.5" aria-hidden="true" />
              )}
              <span>{loadingOlder ? t.chat.loadingOlder : t.chat.loadOlder}</span>
            </button>
      </div>
        ) : null}

        {loading ? (
          <MessageThreadSkeleton />
        ) : loadError ? (
          <div className="mx-auto max-w-md rounded-2xl border border-[var(--musey-danger)] bg-[var(--musey-danger-soft)] p-4 text-xs font-medium text-[var(--musey-danger)]">
            <div className="flex items-start gap-2">
              <AlertCircle
                className="mt-0.5 h-4 w-4 shrink-0"
                aria-hidden="true"
              />
              <span>{loadError}</span>
        </div>
      </div>
        ) : messages.length === 0 ? (
          <div className="flex h-full items-center justify-center">
            <div className="max-w-sm rounded-2xl border border-dashed border-[var(--musey-border-strong)] bg-[var(--musey-bg-surface)] p-6 text-center">
              <p className="text-sm font-semibold text-[var(--musey-text-primary)]">
                {t.chat.emptyThreadTitle}
              </p>
              <p className="mt-1.5 text-xs leading-relaxed text-[var(--musey-text-secondary)]">
                {t.chat.emptyThreadDesc}
              </p>
        </div>
      </div>
        ) : (
            <div className="mx-auto flex max-w-3xl flex-col gap-[2px]">
              {isWindowed && windowRange.topSpacerPx > 0 ? (
                <div
                  aria-hidden="true"
                  style={{ height: `${windowRange.topSpacerPx}px` }}
                />
              ) : null}

              {visibleSlice.map((msg, sliceIdx) => {
                const idx = visibleStart + sliceIdx;
                const isOwn = !isChannel && msg.senderId === currentUserId;
                const isChannelPost =
                  isChannel || msg.authorDisplayMode === 'channel';
                const dateObj = new Date(msg.createdAt);
                const msgMs = dateObj.getTime();
                const dayKey = dateObj.toDateString();
                const dayLabel = formatDayPillLabel(dateObj);
                const prevMsg = idx > 0 ? messages[idx - 1] : null;
                const nextMsg =
                  idx < messages.length - 1 ? messages[idx + 1] : null;
                const prevDayKey = prevMsg
                  ? new Date(prevMsg.createdAt).toDateString()
                  : null;
                const nextDayKey = nextMsg
                  ? new Date(nextMsg.createdAt).toDateString()
                  : null;
                const showDayDivider = dayKey !== prevDayKey;

                const sameSenderAsPrev =
                  Boolean(prevMsg) &&
                  !showDayDivider &&
                  prevMsg!.senderId === msg.senderId &&
                  (prevMsg!.authorDisplayMode ?? 'user') ===
                    (msg.authorDisplayMode ?? 'user') &&
                  Math.abs(msgMs - Date.parse(prevMsg!.createdAt)) <= 300_000;
                const sameSenderAsNext =
                  Boolean(nextMsg) &&
                  dayKey === nextDayKey &&
                  nextMsg!.senderId === msg.senderId &&
                  (nextMsg!.authorDisplayMode ?? 'user') ===
                    (msg.authorDisplayMode ?? 'user') &&
                  Math.abs(Date.parse(nextMsg!.createdAt) - msgMs) <= 300_000;

                const isFirstInGroup = !sameSenderAsPrev;
                const isLastInGroup = !sameSenderAsNext;

                const isPinnedMsg = conversation.pinnedMessageId === msg.id;
                const isSettled =
                  msg.deliveryState !== 'sending' &&
                  msg.deliveryState !== 'failed';
                const senderLabel = isChannelPost
                  ? conversation.title
                  : msg.authorProfile?.displayName ||
                    (msg.senderId === currentUserId
                      ? t.common.youPrefix
                      : conversation.peer?.displayName || conversation.title);
                const isSwiping = swipeState?.msgId === msg.id;
                const swipeOffset = isSwiping ? swipeState.offsetX : 0;
                const isSelectedForFwd =
                  selectionMode && selectedMsgIds.has(msg.id);
                const isHighlighted = highlightedMsgId === msg.id;
                const bubbleStyle = appearance?.bubbleStyle ?? 'glass';
                const animDir = animatingMsgMap[msg.id];
                const animClass =
                  animDir === 'send' || msg.deliveryState === 'sending'
                    ? 'musey-msg-send'
                    : animDir === 'recv'
                      ? 'musey-msg-recv'
                      : '';

                const isFramelessMedia =
                  !msg.body &&
                  !msg.replyPreview &&
                  !msg.forwardedFromUserId &&
                  !msg.forwardedFromName &&
                  !msg.forwardedFromConversation &&
                  msg.attachments.length === 1 &&
                  (msg.attachments[0]?.kind === 'video_note' ||
                    msg.attachments[0]?.kind === 'image');

                const bubbleRadiusClass = isOwn
                  ? `rounded-l-[16px] ${
                      isFirstInGroup ? 'rounded-tr-[16px]' : 'rounded-tr-[5px]'
                    } ${
                      isLastInGroup ? 'rounded-br-[4px]' : 'rounded-br-[5px]'
                    }`
                  : `rounded-r-[16px] ${
                      isFirstInGroup ? 'rounded-tl-[16px]' : 'rounded-tl-[5px]'
                    } ${
                      isLastInGroup ? 'rounded-bl-[4px]' : 'rounded-bl-[5px]'
                    }`;

                const showSvgTail =
                  isLastInGroup &&
                  !isFramelessMedia &&
                  bubbleStyle !== 'minimal';

                const statusNode = (
                  <span className="tg-tabular inline-flex items-center gap-1 text-[length:var(--tg-text-meta-size)] leading-none">
                    {isChannelPost ? (
                      <span className="mr-0.5 inline-flex items-center gap-0.5">
                        <Eye className="h-3 w-3" aria-hidden="true" />
                        <span>{msg.viewsCount ?? 0}</span>
                      </span>
                    ) : null}
                    {isPinnedMsg ? (
                      <Pin className="h-2.5 w-2.5 shrink-0" aria-hidden="true" />
                    ) : null}
                    {msg.isEdited ? <span>{t.chat.editedBadge}</span> : null}
                    <span>{timeFormatter.format(dateObj)}</span>
                    {isOwn && !isCommunity ? (
                      msg.deliveryState === 'sending' ? (
                        <span
                          className="inline-flex items-center"
                          aria-label={t.chat.sendingStatus}
                        >
                          <Clock className="h-3 w-3" aria-hidden="true" />
                        </span>
                      ) : msg.deliveryState === 'failed' ? (
                        <button
                          type="button"
                          onClick={() =>
                            submitMessage(
                              msg.body ?? '',
                              msg.clientNonce ?? undefined,
                              msg.retryAttachmentIds &&
                                msg.retryAttachmentIds.length > 0
                                ? {
                                    kind: msg.retryKind ?? 'media',
                                    attachmentIds: msg.retryAttachmentIds,
                                    optimisticAttachments: msg.attachments,
                                  }
                                : undefined,
                            )
                          }
                          className="inline-flex items-center gap-1 rounded bg-black/25 px-1.5 py-0.5 text-[10px] font-semibold text-white underline"
                        >
                          <AlertCircle className="h-3 w-3" aria-hidden="true" />
                          {t.common.retry}
                        </button>
                      ) : (() => {
                        const msgTime = Date.parse(msg.createdAt);
                        const isReadByPeer =
                          Number.isFinite(peerReadTime) &&
                          Number.isFinite(msgTime) &&
                          peerReadTime >= msgTime;
                        const isDeliveredByPeer =
                          isReadByPeer ||
                          (Number.isFinite(peerDeliveredTime) &&
                            Number.isFinite(msgTime) &&
                            peerDeliveredTime >= msgTime);

                        return (
                          <span
                            className="inline-flex items-center"
                            title={
                              isReadByPeer
                                ? t.chat.readStatus
                                : isDeliveredByPeer
                                  ? t.chat.deliveredStatus
                                  : t.chat.sentStatus
                            }
                            aria-label={
                              isReadByPeer
                                ? t.chat.readStatus
                                : isDeliveredByPeer
                                  ? t.chat.deliveredStatus
                                  : t.chat.sentStatus
                            }
                          >
                            {isReadByPeer ? (
                              <CheckCheck
                                className="h-3.5 w-3.5 text-cyan-200"
                                aria-hidden="true"
                              />
                            ) : isDeliveredByPeer ? (
                              <CheckCheck
                                className="h-3.5 w-3.5 opacity-80"
                                aria-hidden="true"
                              />
                            ) : (
                              <Check className="h-3 w-3" aria-hidden="true" />
                            )}
                          </span>
                        );
                      })()
                    ) : null}
                  </span>
                );

                return (
                  <div
                    key={msg.id}
                    id={`msg-${msg.id}`}
                    data-msg-id={msg.id}
                    data-day-label={dayLabel}
                    ref={(el) => {
                      if (el) msgElementMapRef.current.set(msg.id, el);
                      else msgElementMapRef.current.delete(msg.id);
                    }}
                    className={`${animClass} flex flex-col rounded-2xl transition-colors duration-200 ${
                      isFirstInGroup && idx > 0 ? 'mt-1.5' : ''
                    } ${
                      isHighlighted
                        ? 'bg-[var(--tg-accent-soft)] p-1 ring-2 ring-[var(--tg-accent)]'
                        : ''
                    }`}
                  >
                    {showDayDivider ? (
                      <div className="my-2.5 flex justify-center">
                        <span className="tg-header-surface rounded-full border border-[var(--tg-border)] px-3 py-1 text-[11px] font-medium text-[var(--tg-text-secondary)] shadow-[var(--tg-shadow-sm)]">
                          {dayLabel}
                        </span>
                  </div>
                    ) : null}

                    <div
                      onContextMenu={(e) => {
                        if (!isSettled || selectionMode) return;
                        e.preventDefault();
                        setEmojiGridOpen(false);
                        setActionMenuMsg(msg);
                      }}
                      onTouchStart={(e) => {
                        if (!isSettled || selectionMode) return;
                        const touch = e.touches[0];
                        if (!touch) return;
                        if (touchGestureRef.current?.longPressTimer) {
                          window.clearTimeout(
                            touchGestureRef.current.longPressTimer,
                          );
                        }
                        setLongPressingMsgId(msg.id);
                        const timer = window.setTimeout(() => {
                          setLongPressingMsgId(null);
                          setEmojiGridOpen(false);
                          if (typeof navigator !== 'undefined' && navigator.vibrate) {
                            navigator.vibrate(10);
                          }
                          setActionMenuMsg(msg);
                        }, 370);
                        touchGestureRef.current = {
                          msgId: msg.id,
                          startX: touch.clientX,
                          startY: touch.clientY,
                          lockedAxis: null,
                          vibratedSwipe: false,
                          longPressTimer: timer,
                        };
                      }}
                      onTouchMove={(e) => {
                        const g = touchGestureRef.current;
                        if (!g || g.msgId !== msg.id) return;
                        const touch = e.touches[0];
                        if (!touch) return;
                        const dx = touch.clientX - g.startX;
                        const dy = touch.clientY - g.startY;
                        if (Math.abs(dx) > 8 || Math.abs(dy) > 8) {
                          if (g.longPressTimer) {
                            window.clearTimeout(g.longPressTimer);
                            g.longPressTimer = null;
                          }
                          setLongPressingMsgId(null);
                        }
                        if (!g.lockedAxis) {
                          if (Math.abs(dx) > 10 && Math.abs(dx) > Math.abs(dy) * 1.25) {
                            g.lockedAxis = 'x';
                          } else if (Math.abs(dy) > 10) {
                            g.lockedAxis = 'y';
                          }
                        }
                        if (g.lockedAxis === 'x' && dx < 0 && !isChannelPost) {
                          const clamped = Math.max(-70, dx * 0.72);
                          if (clamped <= -44 && !g.vibratedSwipe) {
                            g.vibratedSwipe = true;
                            if (typeof navigator !== 'undefined' && navigator.vibrate) {
                              navigator.vibrate(10);
                            }
                          }
                          setSwipeState({ msgId: msg.id, offsetX: clamped });
                        }
                      }}
                      onTouchEnd={() => {
                        const g = touchGestureRef.current;
                        if (g?.longPressTimer) {
                          window.clearTimeout(g.longPressTimer);
                        }
                        touchGestureRef.current = null;
                        setLongPressingMsgId(null);
                        if (isSwiping && swipeOffset <= -44 && !isChannelPost) {
                          setEditingMessage(null);
                          setReplyingTo(msg);
                        }
                        setSwipeState(null);
                      }}
                      onTouchCancel={() => {
                        const g = touchGestureRef.current;
                        if (g?.longPressTimer) {
                          window.clearTimeout(g.longPressTimer);
                        }
                        touchGestureRef.current = null;
                        setLongPressingMsgId(null);
                        setSwipeState(null);
                      }}
                      onClick={() => {
                        if (selectionMode && isSettled) {
                          setSelectedMsgIds((prev) => {
                            const next = new Set(prev);
                            if (next.has(msg.id)) next.delete(msg.id);
                            else next.add(msg.id);
                            return next;
                          });
                        }
                      }}
                      className={`musey-no-callout group relative flex items-end gap-2 ${
                        selectionMode ? 'cursor-pointer rounded-xl px-1 py-0.5' : ''
                      } ${
                        isSelectedForFwd ? 'bg-[var(--tg-accent-soft)]' : ''
                      } ${isOwn ? 'justify-end' : 'justify-start'}`}
                    >
                      {selectionMode ? (
                        <span
                          aria-hidden="true"
                          className={`mb-1.5 inline-flex h-5 w-5 shrink-0 items-center justify-center rounded-full border transition-colors ${
                            isSelectedForFwd
                              ? 'border-[var(--tg-accent)] bg-[var(--tg-accent)] text-white'
                              : 'border-[var(--tg-border-strong)] bg-[var(--tg-bg-surface)] text-transparent'
                          }`}
                        >
                          <Check className="h-3 w-3" />
                        </span>
                      ) : null}

                      <div
                        className={`relative flex max-w-[85%] flex-col sm:max-w-[var(--tg-msg-max-width)] ${
                          isOwn ? 'items-end' : 'items-start'
                        }`}
                      >
                        {isSwiping && swipeOffset < -8 ? (
                          <div
                            style={{
                              opacity: Math.min(1, Math.abs(swipeOffset) / 44),
                              transform: `scale(${Math.min(1.08, 0.65 + Math.abs(swipeOffset) / 110)})`,
                            }}
                            className="pointer-events-none absolute top-1/2 -right-9 -translate-y-1/2 rounded-full bg-[var(--tg-accent)] p-2 text-white shadow-md"
                          >
                            <Reply className="h-4 w-4" aria-hidden="true" />
                      </div>
                        ) : null}

                        <div
                          style={
                            swipeOffset < 0
                              ? { transform: `translateX(${swipeOffset}px)`, transition: 'none' }
                              : undefined
                          }
                          className={`relative w-full ${bubbleRadiusClass} text-[length:var(--tg-text-msg-size)] leading-[var(--tg-text-msg-leading)] transition-transform duration-200 ${
                            longPressingMsgId === msg.id ? 'scale-[0.98]' : ''
                          } ${
                            isFramelessMedia
                              ? 'bg-transparent p-0 shadow-none'
                              : `${
                                  msg.attachments.length > 0 && !msg.body
                                    ? 'p-1.5'
                                    : 'px-3 py-2'
                                } ${
                                  isOwn
                                    ? bubbleStyle === 'minimal'
                                      ? 'border border-[var(--tg-accent)]/45 bg-[var(--tg-accent-soft)] text-[var(--tg-text-primary)]'
                                      : 'bg-[var(--tg-bubble-out)] text-[var(--tg-bubble-out-text)] shadow-[var(--tg-shadow-sm)]'
                                    : bubbleStyle === 'minimal'
                                      ? 'border border-[var(--tg-border-strong)] bg-transparent text-[var(--tg-text-primary)]'
                                      : 'bg-[var(--tg-bubble-in)] text-[var(--tg-bubble-in-text)] shadow-[var(--tg-shadow-sm)]'
                                }`
                          }`}
                        >
                          {showSvgTail ? (
                            <svg
                              aria-hidden="true"
                              width="9"
                              height="18"
                              viewBox="0 0 9 18"
                              className={`pointer-events-none absolute bottom-0 ${
                                isOwn
                                  ? '-right-[6px] text-[var(--tg-bubble-out)]'
                                  : '-left-[6px] -scale-x-100 text-[var(--tg-bubble-in)]'
                              }`}
                            >
                              <path
                                d="M0 0 C0 8 1.5 14.2 8.5 17.5 C8.9 17.7 8.7 18 8.1 18 L0 18 Z"
                                fill="currentColor"
                              />
                            </svg>
                          ) : null}

                          {isChannelPost && isFirstInGroup ? (
                            <div className="mb-1 flex items-center gap-1.5 text-[11px] font-semibold text-[var(--tg-accent)]">
                              <span>{conversation.title}</span>
                              {conversation.handle ? (
                                <span className="font-mono font-normal opacity-80">
                                  @{conversation.handle}
                                </span>
                              ) : null}
                        </div>
                          ) : isGroup && !isOwn && senderLabel && isFirstInGroup ? (
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                onOpenProfile?.(msg.senderId);
                              }}
                              className="mb-1 flex items-center gap-1.5 text-[11px] font-semibold text-[var(--tg-accent)] hover:underline"
                            >
                              <span>{senderLabel}</span>
                              {msg.authorProfile?.username ? (
                                <span className="font-mono font-normal opacity-75">
                                  @{msg.authorProfile.username}
                                </span>
                              ) : null}
                            </button>
                          ) : null}

                          {msg.forwardedFromUserId ||
                          msg.forwardedFromName ||
                          msg.forwardedFromConversation ? (
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                if (msg.forwardedFromUserId) {
                                  onOpenProfile?.(msg.forwardedFromUserId);
                                } else if (
                                  msg.forwardedFromConversationId &&
                                  onSelectConversation &&
                                  conversations.some(
                                    (c) => c.id === msg.forwardedFromConversationId,
                                  )
                                ) {
                                  onSelectConversation(
                                    msg.forwardedFromConversationId,
                                  );
                                }
                              }}
                              className={`mb-1 flex max-w-full items-center gap-1.5 text-left text-[11px] font-medium transition-opacity hover:opacity-80 ${
                                isOwn
                                  ? 'text-white/90'
                                  : 'text-[var(--tg-accent)]'
                              }`}
                            >
                              <Forward className="h-3 w-3 shrink-0" aria-hidden="true" />
                              {msg.forwardedFromProfile?.avatarUrl ||
                              msg.forwardedFromConversation?.avatarUrl ? (
                                <UserAvatar
                                  name={
                                    msg.forwardedFromConversation?.title ||
                                    msg.forwardedFromProfile?.displayName ||
                                    msg.forwardedFromName ||
                                    'User'
                                  }
                                  avatarUrl={
                                    msg.forwardedFromConversation?.avatarUrl ??
                                    msg.forwardedFromProfile?.avatarUrl
                                  }
                                  size="xs"
                                  className="!h-4 !w-4"
                                />
                              ) : null}
                              <span className="truncate italic underline-offset-2 hover:underline">
                                {t.chat.forwardedFromLabel}:{' '}
                                {msg.forwardedFromConversation?.title ||
                                  msg.forwardedFromProfile?.displayName ||
                                  msg.forwardedFromName ||
                                  t.chat.hiddenUserFallback}
                                {msg.forwardedFromProfile?.username
                                  ? ` (@${msg.forwardedFromProfile.username})`
                                  : msg.forwardedFromConversation?.username
                                    ? ` (@${msg.forwardedFromConversation.username})`
                                    : ''}
                              </span>
                            </button>
                          ) : null}

                          {msg.replyPreview ? (
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                jumpToMessage(msg.replyPreview!.id);
                              }}
                              className={`mb-1.5 block w-full rounded-[8px] border-l-[3px] px-2.5 py-1 text-left text-xs transition-opacity hover:opacity-90 ${
                                isOwn
                                  ? 'border-white/85 bg-white/15 text-white/95'
                                  : 'border-[var(--tg-accent)] bg-[var(--tg-accent-soft)] text-[var(--tg-text-primary)]'
                              }`}
                            >
                              <p
                                className={`truncate text-[11px] font-semibold ${
                                  isOwn ? 'text-white' : 'text-[var(--tg-accent)]'
                                }`}
                              >
                                {msg.replyPreview.senderId === currentUserId
                                  ? t.common.youPrefix
                                  : msg.replyPreview.senderName}
                              </p>
                              <p className="truncate opacity-85">
                                {msg.replyPreview.body ||
                                  (msg.replyPreview.kind === 'video_note'
                                    ? t.chat.videoNoteLabel
                                    : msg.replyPreview.kind === 'voice'
                                      ? t.chat.voiceMessageLabel
                                      : t.chat.attachPhoto)}
                              </p>
                            </button>
                          ) : null}

                          {msg.attachments.length > 0 ? (
                            <div
                              className={`flex flex-col gap-1.5 ${
                                msg.body ? 'mb-1.5' : ''
                              }`}
                            >
                              {msg.attachments.map((att) => (
                                <MessageAttachmentView
                                  key={att.id}
                                  attachment={att}
                                  isOwn={isOwn}
                                  compactTimestamp={
                                    isFramelessMedia ? statusNode : undefined
                                  }
                                  onOpenLightbox={(target) =>
                                    setLightboxAttId(target.id)
                                  }
                                  onDownload={handleDownloadAttachment}
                                  onVoicePlaybackChange={(ctrl) => {
                                    const enriched = ctrl
                                      ? {
                                          ...ctrl,
                                          messageId: msg.id,
                                          conversationId: conversation.id,
                                          senderLabel,
                                        }
                                      : null;
                                    setActiveVoiceControl(enriched);
                                    onGlobalPlaybackChangeRef.current?.(enriched);
                                  }}
                                />
                              ))}
                        </div>
                          ) : null}

                          {msg.body ? (
                            <div className="flow-root whitespace-pre-wrap break-words">
                              <span>
                                <FormattedMessageText
                                  text={msg.body}
                                  linkClassName={
                                    isOwn && bubbleStyle !== 'minimal'
                                      ? 'inline cursor-pointer break-all text-left font-medium text-white underline decoration-white/75 underline-offset-2 hover:decoration-white'
                                      : 'inline cursor-pointer break-all text-left font-medium text-[var(--tg-accent)] hover:underline underline-offset-2'
                                  }
                                  onInviteClick={(code) => {
                                    void handleInviteTagClick(code);
                                  }}
                                />
                              </span>
                              <span
                                className={`relative top-[3px] float-right mt-1 ml-2.5 inline-flex items-center gap-1 select-none ${
                                  isOwn
                                    ? bubbleStyle === 'minimal'
                                      ? 'text-[var(--tg-bubble-meta-in)]'
                                      : 'text-[var(--tg-bubble-meta-out)]'
                                    : 'text-[var(--tg-bubble-meta-in)]'
                                }`}
                              >
                                {statusNode}
                              </span>
                        </div>
                          ) : !isFramelessMedia ? (
                            <div
                              className={`mt-1 flex items-center justify-end ${
                                isOwn
                                  ? bubbleStyle === 'minimal'
                                    ? 'text-[var(--tg-bubble-meta-in)]'
                                    : 'text-[var(--tg-bubble-meta-out)]'
                                  : 'text-[var(--tg-bubble-meta-in)]'
                              }`}
                            >
                              {statusNode}
                        </div>
                          ) : null}
                    </div>

                        {msg.reactions.length > 0 ? (
                          <div
                            aria-label={t.community.reactionsAria}
                            className="mt-1 flex flex-wrap items-center gap-1"
                          >
                            {msg.reactions.map((rx) => (
                              <button
                                key={rx.emoji}
                                type="button"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  void handleToggleReaction(msg.id, rx.emoji);
                                }}
                                className={`inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-xs transition-transform active:scale-95 ${
                                  popReactionKey === `${msg.id}:${rx.emoji}`
                                    ? 'musey-reaction-pop'
                                    : ''
                                } ${
                                  rx.reactedByMe
                                    ? 'border-[var(--tg-accent)] bg-[var(--tg-accent-soft)] font-semibold text-[var(--tg-accent)]'
                                    : 'border-[var(--tg-border)] bg-[var(--tg-bg-surface)] text-[var(--tg-text-secondary)] hover:bg-[var(--tg-bg-hover)]'
                                }`}
                              >
                                <span>{rx.emoji}</span>
                                <span className="tg-tabular text-[11px]">{rx.count}</span>
                              </button>
                            ))}
                      </div>
                        ) : null}

                        {isChannelPost && conversation.linkedDiscussionGroupId && onOpenComments ? (
                          <button
                            type="button"
                            onClick={() => onOpenComments(msg)}
                            className="mt-1 inline-flex items-center gap-1.5 rounded-xl border border-[var(--tg-border)] bg-[var(--tg-bg-surface)] px-3 py-1 text-xs font-medium text-[var(--tg-accent)] hover:bg-[var(--tg-bg-hover)]"
                          >
                            <MessageCircle className="h-3.5 w-3.5" aria-hidden="true" />
                            <span>
                              {t.community.commentsBtn}
                              {typeof msg.commentsCount === 'number' && msg.commentsCount > 0
                                ? ` (${msg.commentsCount})`
                                : ''}
                            </span>
                          </button>
                        ) : null}

                        {isSettled && !selectionMode ? (
                          <div
                            role="toolbar"
                            aria-label={t.chat.messageActionsAria}
                            className="relative mt-1 hidden items-center gap-0.5 rounded-lg border border-[var(--tg-border)] bg-[var(--tg-bg-surface)] px-1 py-0.5 opacity-0 shadow-[var(--tg-shadow-sm)] transition-opacity group-hover:opacity-100 focus-within:opacity-100 sm:flex"
                          >
                            <button
                              type="button"
                              onClick={() =>
                                setReactionPickerMsgId((prev) =>
                                  prev === msg.id ? null : msg.id,
                                )
                              }
                              title={t.community.reactionsAria}
                              aria-label={t.community.reactionsAria}
                              className="rounded p-1 text-[var(--tg-text-muted)] hover:bg-[var(--tg-bg-hover)] hover:text-[var(--tg-text-primary)]"
                            >
                              <Smile className="h-3.5 w-3.5" aria-hidden="true" />
                            </button>
                            {reactionPickerMsgId === msg.id ? (
                              <div className="absolute bottom-full left-0 z-20 mb-1 flex items-center gap-1 rounded-xl border border-[var(--tg-border)] bg-[var(--tg-bg-modal)] p-1 shadow-[var(--tg-shadow-menu)]">
                                {QUICK_REACTIONS.map((emoji) => (
                                  <button
                                    key={emoji}
                                    type="button"
                                    onClick={() =>
                                      void handleToggleReaction(msg.id, emoji)
                                    }
                                    className="rounded-lg px-1.5 py-1 text-sm hover:bg-[var(--tg-bg-hover)]"
                                  >
                                    {emoji}
                                  </button>
                                ))}
                          </div>
                            ) : null}
                            {!isChannelPost ? (
                              <button
                                type="button"
                                onClick={() => {
                                  setEditingMessage(null);
                                  setReplyingTo(msg);
                                }}
                                title={t.chat.replyAction}
                                aria-label={t.chat.replyAction}
                                className="rounded p-1 text-[var(--tg-text-muted)] hover:bg-[var(--tg-bg-hover)] hover:text-[var(--tg-text-primary)]"
                              >
                                <Reply className="h-3.5 w-3.5" aria-hidden="true" />
                              </button>
                            ) : null}
                            <button
                              type="button"
                              onClick={() => setForwardingMessages([msg])}
                              title={t.chat.forwardAction}
                              aria-label={t.chat.forwardAction}
                              className="rounded p-1 text-[var(--tg-text-muted)] hover:bg-[var(--tg-bg-hover)] hover:text-[var(--tg-text-primary)]"
                            >
                              <Forward className="h-3.5 w-3.5" aria-hidden="true" />
                            </button>
                            <button
                              type="button"
                              onClick={() => setActionMenuMsg(msg)}
                              title={t.chat.messageActionsAria}
                              aria-label={t.chat.messageActionsAria}
                              className="rounded p-1 text-[var(--tg-text-muted)] hover:bg-[var(--tg-bg-hover)] hover:text-[var(--tg-text-primary)]"
                            >
                              <MoreHorizontal className="h-3.5 w-3.5" aria-hidden="true" />
                            </button>
                            {msg.body ? (
                              <button
                                type="button"
                                onClick={() => void handleCopyMessage(msg)}
                                title={
                                  copiedMsgId === msg.id
                                    ? t.chat.copiedNotice
                                    : t.chat.copyAction
                                }
                                aria-label={t.chat.copyAction}
                                className="rounded p-1 text-[var(--tg-text-muted)] hover:bg-[var(--tg-bg-hover)] hover:text-[var(--tg-text-primary)]"
                              >
                                {copiedMsgId === msg.id ? (
                                  <Check className="h-3.5 w-3.5 text-[var(--tg-teal)]" aria-hidden="true" />
                                ) : (
                                  <Copy className="h-3.5 w-3.5" aria-hidden="true" />
                                )}
                              </button>
                            ) : null}
                            {canPinMessage ? (
                              <button
                                type="button"
                                onClick={() =>
                                  void handleTogglePinMessage(isPinnedMsg ? null : msg.id)
                                }
                                title={isPinnedMsg ? t.chat.unpinAction : t.chat.pinAction}
                                aria-label={
                                  isPinnedMsg ? t.chat.unpinAction : t.chat.pinAction
                                }
                                className="rounded p-1 text-[var(--tg-text-muted)] hover:bg-[var(--tg-bg-hover)] hover:text-[var(--tg-accent)]"
                              >
                                {isPinnedMsg ? (
                                  <PinOff className="h-3.5 w-3.5" aria-hidden="true" />
                                ) : (
                                  <Pin className="h-3.5 w-3.5" aria-hidden="true" />
                                )}
                              </button>
                            ) : null}
                            {((isChannel ? canEditChannelPost : msg.senderId === currentUserId) &&
                              msg.body) ? (
                              <button
                                type="button"
                                onClick={() => {
                                  setReplyingTo(null);
                                  setEditingMessage(msg);
                                  setDraft(msg.body ?? '');
                                }}
                                title={t.chat.editAction}
                                aria-label={t.chat.editAction}
                                className="rounded p-1 text-[var(--tg-text-muted)] hover:bg-[var(--tg-bg-hover)] hover:text-[var(--tg-text-primary)]"
                              >
                                <Pencil className="h-3.5 w-3.5" aria-hidden="true" />
                              </button>
                            ) : null}
                            {(msg.senderId === currentUserId || canDeleteOtherMessage) ? (
                              <button
                                type="button"
                                onClick={() => setConfirmDeleteMsg(msg)}
                                title={t.chat.deleteAction}
                                aria-label={t.chat.deleteAction}
                                className="rounded p-1 text-[var(--tg-text-muted)] hover:bg-[var(--tg-danger-soft)] hover:text-[var(--tg-danger)]"
                              >
                                <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                              </button>
                            ) : null}
                      </div>
                        ) : null}
                  </div>
                </div>
              </div>
                );
              })}

              {isWindowed && windowRange.bottomSpacerPx > 0 ? (
                <div
                  aria-hidden="true"
                  style={{ height: `${windowRange.bottomSpacerPx}px` }}
                />
              ) : null}
            </div>
        )}
    </div>
  </div>

      <div
        className={`pointer-events-none absolute right-4 bottom-20 z-20 transition-[opacity,transform] duration-200 sm:right-6 ${
          showScrollDown
            ? 'translate-y-0 scale-100 opacity-100'
            : 'translate-y-2 scale-90 opacity-0'
        }`}
      >
        <div className="relative">
          {unreadBelowCount > 0 ? (
            <span className="tg-tabular absolute -top-2.5 left-1/2 -translate-x-1/2 rounded-full bg-[var(--tg-accent)] px-1.5 py-0.5 text-[10px] font-bold text-white shadow-sm">
              {unreadBelowCount > 99 ? '99+' : unreadBelowCount}
            </span>
          ) : null}
          <button
            type="button"
            disabled={!showScrollDown}
            tabIndex={showScrollDown ? 0 : -1}
            onClick={() => scrollToBottom('smooth')}
            aria-label={t.chat.scrollToBottom}
            className={`inline-flex h-11 w-11 items-center justify-center rounded-full border border-[var(--tg-border)] bg-[var(--tg-bg-surface)] text-[var(--tg-text-secondary)] shadow-[var(--tg-shadow-float)] transition-colors hover:bg-[var(--tg-bg-hover)] hover:text-[var(--tg-text-primary)] ${
              showScrollDown ? 'pointer-events-auto' : 'pointer-events-none'
            }`}
          >
            <ArrowDown className="h-5 w-5" aria-hidden="true" />
          </button>
    </div>
  </div>

      <div className="tg-header-surface musey-theme-transition shrink-0 border-t border-[var(--tg-border)] px-3 py-2 pb-[max(0.5rem,env(safe-area-inset-bottom))] sm:px-5 sm:py-2.5">
        <div className="mx-auto max-w-3xl space-y-2">
          {replyingTo || editingMessage ? (
            <div className="musey-spring-in flex items-center justify-between gap-2.5 rounded-xl bg-[var(--tg-bg-surface)] px-3 py-1.5 text-xs shadow-[var(--tg-shadow-sm)]">
              <div className="flex min-w-0 flex-1 items-center gap-2.5">
                {editingMessage ? (
                  <Pencil className="h-4 w-4 shrink-0 text-[var(--tg-accent)]" aria-hidden="true" />
                ) : (
                  <Reply className="h-4 w-4 shrink-0 text-[var(--tg-accent)]" aria-hidden="true" />
                )}
                <div className="min-w-0 flex-1 border-l-[3px] border-[var(--tg-accent)] pl-2.5">
                  <p className="truncate font-semibold text-[var(--tg-accent)]">
                    {editingMessage
                      ? t.chat.editingMessageLabel
                      : formatText(t.chat.replyingToLabel, {
                          name:
                            replyingTo!.senderId === currentUserId
                              ? t.common.youPrefix
                              : replyingTo!.authorProfile?.displayName ||
                                conversation.peer?.displayName ||
                                conversation.title,
                        })}
                  </p>
                  <p className="truncate text-[var(--tg-text-secondary)]">
                    {(editingMessage ?? replyingTo)!.body ||
                      (editingMessage ?? replyingTo)!.attachments[0]?.fileName ||
                      ((editingMessage ?? replyingTo)!.kind === 'video_note'
                        ? t.chat.videoNoteLabel
                        : t.chat.voiceMessageLabel)}
                  </p>
            </div>
          </div>
              <button
                type="button"
                onClick={() => {
                  setReplyingTo(null);
                  if (editingMessage) {
                    setEditingMessage(null);
                    setDraft('');
                  }
                }}
                aria-label={t.common.cancel}
                className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-[var(--tg-text-muted)] hover:bg-[var(--tg-bg-hover)] hover:text-[var(--tg-text-primary)]"
              >
                <X className="h-4 w-4" aria-hidden="true" />
              </button>
        </div>
          ) : null}

          {composerError ? (
            <div
              role="alert"
              className="flex items-center justify-between gap-2 rounded-xl border border-[var(--musey-danger)] bg-[var(--musey-danger-soft)] px-3 py-2 text-xs font-medium text-[var(--musey-danger)]"
            >
              <div className="flex min-w-0 items-center gap-2">
                <AlertCircle className="h-4 w-4 shrink-0" aria-hidden="true" />
                <span className="truncate">{composerError}</span>
          </div>
              <button
                type="button"
                onClick={() => setComposerError(null)}
                aria-label={t.common.close}
                className="shrink-0 rounded p-0.5 hover:bg-black/10"
              >
                <X className="h-3.5 w-3.5" aria-hidden="true" />
              </button>
        </div>
          ) : null}

          {stagedAttachments.length > 0 ? (
            <div className="space-y-2">
              <div className="flex flex-wrap gap-2">
                {stagedAttachments.map((item) => (
                  <div
                    key={item.localId}
                    className="flex w-full items-center gap-2.5 rounded-xl border border-[var(--musey-border-strong)] bg-[var(--musey-bg-elevated)] p-2 sm:w-[calc(50%-0.25rem)]"
                  >
                    {item.kind === 'image' && item.previewUrl ? (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img
                        src={item.previewUrl}
                        alt={item.fileName}
                        className="h-12 w-12 shrink-0 rounded-lg object-cover"
                      />
                    ) : item.kind === 'video' && item.previewUrl ? (
                      <div className="relative flex h-12 w-12 shrink-0 items-center justify-center overflow-hidden rounded-lg bg-black/80 text-white">
                        <Film className="h-5 w-5" aria-hidden="true" />
                  </div>
                    ) : (
                      <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-lg bg-[var(--musey-accent-soft)] text-[var(--musey-accent)]">
                        {item.kind === 'voice' ? (
                          <Mic className="h-5 w-5" aria-hidden="true" />
                        ) : (
                          <FileText className="h-5 w-5" aria-hidden="true" />
                        )}
                  </div>
                    )}

                    <div className="min-w-0 flex-1">
                      <p className="truncate text-xs font-semibold text-[var(--musey-text-primary)]">
                        {item.kind === 'voice'
                          ? t.chat.voiceMessageLabel
                          : item.fileName}
                      </p>
                      <p className="font-mono text-[11px] text-[var(--musey-text-muted)]">
                        {formatFileSize(item.byteSize, locale)}
                        {item.durationMs
                          ? ` · ${formatDurationMs(item.durationMs)}`
                          : ''}
                      </p>

                      {item.status === 'uploading' ? (
                        <div className="mt-1 space-y-1">
                          <div className="h-1.5 w-full overflow-hidden rounded-full bg-[var(--musey-border)]">
                            <div
                              style={{ width: `${item.progress}%` }}
                              className="h-full rounded-full bg-[var(--musey-accent)] transition-all duration-150"
                            />
                      </div>
                          <p className="font-mono text-[10px] text-[var(--musey-text-secondary)]">
                            {t.chat.uploadProgress.replace(
                              '{{percent}}',
                              String(item.progress),
                            )}
                          </p>
                    </div>
                      ) : item.status === 'error' ? (
                        <div className="mt-1 flex items-center gap-2">
                          <span className="truncate text-[11px] font-medium text-[var(--musey-danger)]">
                            {item.error || t.chat.uploadFailed}
                          </span>
                          <button
                            type="button"
                            onClick={() => void handleRetryStagedAttachment(item.localId)}
                            className="inline-flex shrink-0 items-center gap-1 rounded bg-[var(--musey-accent-soft)] px-1.5 py-0.5 text-[10px] font-semibold text-[var(--musey-accent)] hover:underline"
                          >
                            <RotateCcw className="h-2.5 w-2.5" aria-hidden="true" />
                            {t.chat.retryUpload}
                          </button>
                    </div>
                      ) : null}
                </div>

                    <button
                      type="button"
                      onClick={() => void handleRemoveOrCancelAttachment(item.localId)}
                      aria-label={
                        item.status === 'uploading'
                          ? t.chat.cancelUpload
                          : t.chat.removeAttachment
                      }
                      className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-[var(--musey-text-muted)] hover:bg-[var(--musey-bg-hover)] hover:text-[var(--musey-text-primary)]"
                    >
                      <X className="h-4 w-4" aria-hidden="true" />
                    </button>
              </div>
                ))}
          </div>
              <p className="text-[11px] text-[var(--musey-text-muted)]">
                {t.chat.retentionNotice}
              </p>
        </div>
          ) : null}

          <input
            ref={fileInputRef}
            type="file"
            multiple
            accept={fileAccept}
            onChange={(e) => {
              const chosen = Array.from(e.target.files ?? []);
              e.target.value = '';
              if (chosen.length > 0) {
                void enqueueAttachmentFiles(chosen, forcedKind);
              }
            }}
            className="visually-hidden"
          />

          {!canPost ? (
            <div className="rounded-xl border border-[var(--musey-border)] bg-[var(--musey-bg-elevated)] px-4 py-3 text-center text-xs text-[var(--musey-text-secondary)]">
              {isChannel
                ? t.community.channelReadOnlyNotice
                : isRestrictedNow && conversation.myRestrictedUntil
                  ? `${t.community.restrictedBadge} ${new Date(conversation.myRestrictedUntil).toLocaleString(locale === 'ru' ? 'ru-RU' : 'en-US')}`
                  : activeTopic?.isClosed
                    ? t.community.topicClosedBadge
                    : t.apiErrors.FORBIDDEN}
        </div>
          ) : recording ? (
            <div className="relative">
              {!voiceLocked ? (
                <div
                  style={{
                    transform: `translateY(${-voiceLockRatio * 18}px) scale(${0.92 + voiceLockRatio * 0.14})`,
                  }}
                  className="pointer-events-none absolute -top-12 right-1 z-20 flex flex-col items-center gap-1 rounded-full border border-[var(--tg-border)] bg-[var(--tg-bg-surface)] px-2.5 py-2 text-[var(--tg-accent)] shadow-[var(--tg-shadow-menu)] transition-transform duration-75"
                >
                  <Lock className="h-4 w-4" aria-hidden="true" />
                  <ChevronUp className="h-3 w-3 animate-bounce opacity-80" aria-hidden="true" />
                </div>
              ) : null}

              <div className="musey-spring-in flex items-center justify-between gap-2.5 rounded-full bg-[var(--tg-bg-elevated)] px-3 py-1.5 shadow-[var(--tg-shadow-sm)] ring-1 ring-[var(--tg-border)]">
                <div className="flex min-w-0 flex-1 items-center gap-2.5">
                  <span
                    aria-hidden="true"
                    style={{
                      transform: voicePaused
                        ? 'scale(1)'
                        : `scale(${1 + recordingLevel / 260})`,
                    }}
                    className={`h-2.5 w-2.5 shrink-0 rounded-full transition-transform duration-100 ${
                      voicePaused ? 'bg-[var(--tg-amber)]' : 'animate-pulse bg-[var(--tg-danger)]'
                    }`}
                  />
                  <span className="tg-tabular font-mono text-xs font-semibold text-[var(--tg-text-primary)]">
                    {formatVoiceTimerMs(recordingDurationMs)}
                  </span>

                  {voiceLocked ? (
                    <div
                      aria-hidden="true"
                      className="flex h-6 min-w-0 flex-1 items-center justify-center gap-[3px] overflow-hidden px-1"
                    >
                      {(liveWaveBars.length > 0 ? liveWaveBars : [22, 34, 28, 42, 30, 24]).map(
                        (lvl, barIdx) => (
                          <span
                            key={barIdx}
                            style={{
                              height: `${Math.max(20, Math.min(100, lvl))}%`,
                            }}
                            className="w-[3px] rounded-full bg-[var(--tg-accent)] transition-[height] duration-75"
                          />
                        ),
                      )}
                    </div>
                  ) : (
                    <span
                      style={{
                        transform: `translateX(${-voiceCancelRatio * 26}px)`,
                        opacity: Math.max(0.35, 1 - voiceCancelRatio * 0.65),
                      }}
                      className={`truncate text-xs font-medium transition-colors ${
                        voiceCancelRatio > 0.65
                          ? 'text-[var(--tg-danger)]'
                          : 'text-[var(--tg-text-muted)]'
                      }`}
                    >
                      ‹ {t.chat.slideLeftToCancel}
                    </span>
                  )}
                </div>

                <div className="flex shrink-0 items-center gap-1.5">
                  {voiceLocked ? (
                    <>
                      <button
                        type="button"
                        onClick={handleCancelVoiceRecording}
                        aria-label={t.chat.cancelRecording}
                        title={t.chat.cancelRecording}
                        className="inline-flex h-8 w-8 items-center justify-center rounded-full bg-[var(--tg-danger-soft)] text-[var(--tg-danger)] hover:opacity-90"
                      >
                        <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                      </button>
                      <button
                        type="button"
                        onClick={handleToggleVoicePause}
                        aria-label={
                          voicePaused ? t.chat.resumeRecording : t.chat.pauseRecording
                        }
                        title={
                          voicePaused ? t.chat.resumeRecording : t.chat.pauseRecording
                        }
                        className="inline-flex h-8 w-8 items-center justify-center rounded-full bg-[var(--tg-bg-surface)] text-[var(--tg-text-primary)] ring-1 ring-[var(--tg-border)] hover:bg-[var(--tg-bg-hover)]"
                      >
                        {voicePaused ? (
                          <Play className="ml-0.5 h-3.5 w-3.5 fill-current" aria-hidden="true" />
                        ) : (
                          <Pause className="h-3.5 w-3.5 fill-current" aria-hidden="true" />
                        )}
                      </button>
                      <button
                        type="button"
                        onClick={handleStopVoiceRecording}
                        aria-label={t.chat.sendMessage}
                        className="inline-flex h-9 w-9 items-center justify-center rounded-full bg-[var(--tg-accent)] text-white shadow hover:bg-[var(--tg-accent-hover)]"
                      >
                        <Send className="h-4 w-4" aria-hidden="true" />
                      </button>
                    </>
                  ) : (
                    <button
                      type="button"
                      onClick={() => setVoiceLocked(true)}
                      aria-label={t.chat.slideUpToLock}
                      title={t.chat.slideUpToLock}
                      className="inline-flex h-8 w-8 items-center justify-center rounded-full bg-[var(--tg-bg-surface)] text-[var(--tg-accent)] ring-1 ring-[var(--tg-border)]"
                    >
                      <Mic className="h-4 w-4" aria-hidden="true" />
                    </button>
                  )}
                </div>
              </div>
            </div>
          ) : (
            <form
              ref={formRef}
              onSubmit={handleFormSubmit}
              className="flex items-end gap-1.5 sm:gap-2"
            >
              <div ref={attachMenuRef} className="relative shrink-0">
                <button
                  type="button"
                  disabled={!canSendMedia && !canSendDocuments}
                  aria-expanded={attachMenuOpen}
                  aria-haspopup="menu"
                  aria-label={t.chat.attachButton}
                  onClick={() => setAttachMenuOpen((prev) => !prev)}
                  className={`inline-flex h-10 w-10 items-center justify-center rounded-full transition-colors disabled:cursor-not-allowed disabled:opacity-50 ${
                    attachMenuOpen
                      ? 'bg-[var(--musey-accent-soft)] text-[var(--musey-accent)]'
                      : 'text-[var(--musey-text-secondary)] hover:bg-[var(--musey-bg-hover)] hover:text-[var(--musey-text-primary)]'
                  }`}
                >
                  <Paperclip className="h-5 w-5" aria-hidden="true" />
                </button>

                {attachMenuOpen ? (
                  <div
                    role="menu"
                    aria-label={t.chat.attachMenuLabel}
                    className="musey-glass-strong musey-spring-in absolute bottom-12 left-0 z-20 w-52 rounded-2xl border border-[var(--musey-border-strong)] p-1.5 shadow-xl"
                  >
                    <button
                      type="button"
                      role="menuitem"
                      disabled={!canSendMedia}
                      onClick={() => openFilePicker('image')}
                      className="flex w-full items-center gap-2.5 rounded-xl px-3 py-2 text-left text-xs font-medium text-[var(--musey-text-primary)] hover:bg-[var(--musey-bg-hover)] disabled:cursor-not-allowed disabled:opacity-45"
                    >
                      <ImageIcon className="h-4 w-4 text-[var(--musey-accent)]" aria-hidden="true" />
                      <span>{t.chat.attachPhoto}</span>
                    </button>
                    <button
                      type="button"
                      role="menuitem"
                      disabled={!canSendMedia}
                      onClick={() => openFilePicker('video')}
                      className="flex w-full items-center gap-2.5 rounded-xl px-3 py-2 text-left text-xs font-medium text-[var(--musey-text-primary)] hover:bg-[var(--musey-bg-hover)] disabled:cursor-not-allowed disabled:opacity-45"
                    >
                      <Film className="h-4 w-4 text-[var(--musey-teal)]" aria-hidden="true" />
                      <span>{t.chat.attachVideo}</span>
                    </button>
                    <button
                      type="button"
                      role="menuitem"
                      disabled={!canSendDocuments}
                      onClick={() => openFilePicker('document')}
                      className="flex w-full items-center gap-2.5 rounded-xl px-3 py-2 text-left text-xs font-medium text-[var(--musey-text-primary)] hover:bg-[var(--musey-bg-hover)] disabled:cursor-not-allowed disabled:opacity-45"
                    >
                      <FileText className="h-4 w-4 text-[var(--musey-amber)]" aria-hidden="true" />
                      <span>{t.chat.attachDocument}</span>
                    </button>
                    <div className="my-1 border-t border-[var(--musey-border)]" />
                    <label className="flex cursor-pointer items-center gap-2 rounded-xl px-3 py-1.5 text-[11px] font-medium text-[var(--musey-text-secondary)] hover:bg-[var(--musey-bg-hover)]">
                      <input
                        type="checkbox"
                        checked={sendOriginalPhoto}
                        onChange={(e) => setSendOriginalPhoto(e.target.checked)}
                        className="h-3.5 w-3.5 accent-[var(--musey-accent)]"
                      />
                      <span>{t.chat.sendOriginalPhoto}</span>
                    </label>
              </div>
                ) : null}
          </div>

              <div className="relative min-w-0 flex-1">
                {(() => {
                  const mentionMatch =
                    isGroup && communityMembers.length > 0
                      ? draft.match(/(?:^|\s)@([a-zA-Z0-9_]{1,24})$/)
                      : null;
                  const mentionFilter = mentionMatch
                    ? (mentionMatch[1] ?? '').toLowerCase()
                    : null;
                  const suggestions =
                    mentionFilter !== null
                      ? communityMembers
                          .filter(
                            (m) =>
                              m.userId !== currentUserId &&
                              (m.user.username
                                .toLowerCase()
                                .includes(mentionFilter) ||
                                m.user.displayName
                                  .toLowerCase()
                                  .includes(mentionFilter)),
                          )
                          .slice(0, 5)
                      : [];
                  if (suggestions.length === 0) return null;
                  return (
                    <div className="musey-glass-strong absolute right-0 bottom-full left-0 z-20 mb-2 overflow-hidden rounded-2xl border border-[var(--musey-border)] shadow-lg">
                      {suggestions.map((member) => (
                        <button
                          key={member.userId}
                          type="button"
                          onMouseDown={(e) => {
                            e.preventDefault();
                            const nextDraft = draft.replace(
                              /@([a-zA-Z0-9_]{1,24})$/,
                              `@${member.user.username} `,
                            );
                            setDraft(nextDraft);
                          }}
                          className="flex w-full items-center gap-2 px-3 py-2 text-left text-xs hover:bg-[var(--musey-bg-hover)]"
                        >
                          <span className="font-semibold text-[var(--musey-text-primary)]">
                            {member.user.displayName}
                          </span>
                          <span className="font-mono text-[var(--musey-accent)]">
                            @{member.user.username}
                          </span>
                        </button>
                      ))}
                </div>
                  );
                })()}
                <label htmlFor={composerId} className="visually-hidden">
                  {t.chat.composerLabel}
                </label>
                <textarea
                  ref={textareaRef}
                  id={composerId}
                  rows={1}
                  value={draft}
                  maxLength={4000}
                  onPaste={(e) => {
                    const files = Array.from(e.clipboardData?.files ?? []);
                    if (files.length > 0) {
                      e.preventDefault();
                      void enqueueAttachmentFiles(files, null);
                    }
                  }}
                  onChange={(e) => {
                    const el = e.currentTarget;
                    el.style.height = 'auto';
                    el.style.height = `${Math.min(el.scrollHeight, 120)}px`;
                    const nextVal = e.target.value;
                    setDraft(nextVal);
                    if (!nextVal.trim()) {
                      emitTypingSignal(false);
                      lastTypingSentAtRef.current = 0;
                      if (typingStopTimerRef.current) {
                        window.clearTimeout(typingStopTimerRef.current);
                        typingStopTimerRef.current = null;
                      }
                      return;
                    }
                    const now = Date.now();
                    if (now - lastTypingSentAtRef.current > 1500) {
                      lastTypingSentAtRef.current = now;
                      emitTypingSignal(true);
                    }
                    if (typingStopTimerRef.current) {
                      window.clearTimeout(typingStopTimerRef.current);
                    }
                    typingStopTimerRef.current = window.setTimeout(() => {
                      emitTypingSignal(false);
                      lastTypingSentAtRef.current = 0;
                    }, 2800);
                  }}
                  onFocus={() => {
                    if (
                      typeof navigator !== 'undefined' &&
                      navigator.permissions?.query
                    ) {
                      void navigator.permissions
                        .query({ name: 'microphone' as PermissionName })
                        .then((status) => {
                          if (status.state === 'granted') {
                            void acquireWarmMicStream().catch(() => {});
                          }
                        })
                        .catch(() => {});
                    }
                  }}
                  onBlur={() => {
                    emitTypingSignal(false);
                    lastTypingSentAtRef.current = 0;
                  }}
                  onKeyDown={handleKeyDown}
                  placeholder={t.chat.composerPlaceholder}
                  className="block max-h-[136px] min-h-10 w-full resize-none rounded-2xl bg-[var(--tg-bg-elevated)] px-3.5 py-2 text-[length:var(--tg-text-msg-size)] leading-snug text-[var(--tg-text-primary)] placeholder:text-[var(--tg-text-muted)] transition-[height] duration-150 focus:ring-2 focus:ring-[var(--tg-accent)]/40 focus:outline-none"
                />
          </div>

              <div className="relative h-10 w-10 shrink-0">
                <button
                  type="submit"
                  disabled={!canSendMessage}
                  tabIndex={canSendMessage ? 0 : -1}
                  aria-hidden={!canSendMessage}
                  aria-label={t.chat.sendMessage}
                  className={`absolute inset-0 inline-flex h-10 w-10 items-center justify-center rounded-full bg-[var(--tg-accent)] text-white shadow-md transition-[opacity,transform] duration-200 hover:bg-[var(--tg-accent-hover)] active:scale-95 ${
                    canSendMessage
                      ? 'scale-100 opacity-100'
                      : 'pointer-events-none scale-50 opacity-0'
                  }`}
                >
                  {sending ? (
                    <Loader2 className="h-[18px] w-[18px] animate-spin" aria-hidden="true" />
                  ) : (
                    <Send className="h-[18px] w-[18px]" aria-hidden="true" />
                  )}
                </button>

                <button
                  type="button"
                  tabIndex={canSendMessage ? -1 : 0}
                  aria-hidden={canSendMessage}
                  disabled={
                    canSendMessage ||
                    sending ||
                    !canSendVoice ||
                    (recordMode === 'video_note' && !canSendMedia) ||
                    stagedAttachments.length >= MAX_ATTACHMENTS_PER_MESSAGE
                  }
                  onPointerDown={(e) => {
                    if (e.button !== 0 && e.pointerType === 'mouse') return;
                    const modeSnapshot = recordMode;
                    if (
                      modeSnapshot === 'voice' &&
                      typeof navigator !== 'undefined' &&
                      'mediaDevices' in navigator &&
                      typeof navigator.mediaDevices.getUserMedia === 'function'
                    ) {
                      void acquireWarmMicStream().catch(() => {});
                    }
                    const pointerId = e.pointerId;
                    const startX = e.clientX;
                    const startY = e.clientY;

                    const onWinMove = (ev: PointerEvent) => {
                      const hold = voiceHoldRef.current;
                      if (!hold || hold.pointerId !== ev.pointerId) return;
                      if (!hold.started || hold.locked) return;
                      const dx = ev.clientX - hold.startX;
                      const dy = ev.clientY - hold.startY;
                      const cancelRatio = Math.min(1, Math.max(0, -dx / 92));
                      const lockRatio = Math.min(1, Math.max(0, -dy / 68));
                      const shouldLock = lockRatio >= 1;
                      hold.cancelRatio = cancelRatio;
                      if (cancelRatio > 0.65 && !hold.vibratedCancel) {
                        hold.vibratedCancel = true;
                        if (typeof navigator !== 'undefined' && navigator.vibrate) {
                          navigator.vibrate(10);
                        }
                      } else if (cancelRatio <= 0.5) {
                        hold.vibratedCancel = false;
                      }
                      if (shouldLock) {
                        hold.locked = true;
                        if (typeof navigator !== 'undefined' && navigator.vibrate) {
                          navigator.vibrate(10);
                        }
                      }
                      if (hold.mode === 'video_note') {
                        onVideoNoteGesture?.(cancelRatio, lockRatio, shouldLock);
                      } else {
                        setVoiceCancelRatio(cancelRatio);
                        setVoiceLockRatio(lockRatio);
                        if (shouldLock) {
                          setVoiceLocked(true);
                        }
                      }
                    };

                    const finishHold = (ev: PointerEvent, forceCancel: boolean) => {
                      const hold = voiceHoldRef.current;
                      if (!hold || hold.pointerId !== ev.pointerId) return;
                      voiceHoldRef.current = null;
                      hold.cleanupWindow?.();
                      if (hold.holdTimer) {
                        window.clearTimeout(hold.holdTimer);
                      }
                      if (!hold.started) {
                        if (!forceCancel) {
                          setRecordMode((prev) =>
                            prev === 'voice' ? 'video_note' : 'voice',
                          );
                        }
                        return;
                      }
                      if (hold.locked) return;
                      const canceled = forceCancel || hold.cancelRatio > 0.65;
                      if (hold.mode === 'video_note') {
                        onVideoNoteRelease?.(canceled);
                      } else if (canceled) {
                        handleCancelVoiceRecording();
                      } else {
                        handleStopVoiceRecording();
                      }
                    };

                    const onWinUp = (ev: PointerEvent) => finishHold(ev, false);
                    const onWinCancel = (ev: PointerEvent) => finishHold(ev, true);

                    window.addEventListener('pointermove', onWinMove);
                    window.addEventListener('pointerup', onWinUp);
                    window.addEventListener('pointercancel', onWinCancel);

                    const timer = window.setTimeout(() => {
                      const hold = voiceHoldRef.current;
                      if (!hold) return;
                      hold.started = true;
                      if (typeof navigator !== 'undefined' && navigator.vibrate) {
                        navigator.vibrate(12);
                      }
                      if (modeSnapshot === 'video_note') {
                        onVideoNoteStart?.((file, durMs) =>
                          void handleSendVideoNote(file, durMs),
                        );
                      } else {
                        void handleStartVoiceRecording();
                      }
                    }, 210);

                    voiceHoldRef.current = {
                      mode: modeSnapshot,
                      pointerId,
                      startX,
                      startY,
                      holdTimer: timer,
                      started: false,
                      locked: false,
                      vibratedCancel: false,
                      cancelRatio: 0,
                      cleanupWindow: () => {
                        window.removeEventListener('pointermove', onWinMove);
                        window.removeEventListener('pointerup', onWinUp);
                        window.removeEventListener('pointercancel', onWinCancel);
                      },
                    };
                  }}
                  title={t.chat.holdToRecordTip}
                  aria-label={
                    recordMode === 'video_note'
                      ? t.chat.recordVideoNote
                      : t.chat.recordVoice
                  }
                  className={`absolute inset-0 inline-flex h-10 w-10 touch-none items-center justify-center rounded-full transition-[opacity,transform,background-color] duration-200 active:scale-90 disabled:cursor-not-allowed disabled:opacity-50 ${
                    canSendMessage
                      ? 'pointer-events-none scale-50 opacity-0'
                      : 'scale-100 opacity-100'
                  } ${
                    recordMode === 'video_note'
                      ? 'bg-[var(--tg-accent-soft)] text-[var(--tg-accent)] ring-1 ring-[var(--tg-accent)]/40'
                      : 'bg-[var(--tg-bg-elevated)] text-[var(--tg-text-secondary)] hover:bg-[var(--tg-bg-hover)] hover:text-[var(--tg-text-primary)]'
                  }`}
                >
                  <Mic
                    className={`absolute h-[19px] w-[19px] transition-[opacity,transform] duration-200 ${
                      recordMode === 'voice'
                        ? 'scale-100 rotate-0 opacity-100'
                        : 'scale-50 -rotate-45 opacity-0'
                    }`}
                    aria-hidden="true"
                  />
                  <Video
                    className={`absolute h-[19px] w-[19px] transition-[opacity,transform] duration-200 ${
                      recordMode === 'video_note'
                        ? 'scale-100 rotate-0 opacity-100'
                        : 'scale-50 rotate-45 opacity-0'
                    }`}
                    aria-hidden="true"
                  />
                </button>
          </div>
            </form>
          )}
    </div>
  </div>

      {lightboxIndex >= 0 ? (
        <MediaLightboxModal
          items={readyPhotos}
          initialIndex={lightboxIndex}
          onClose={() => setLightboxAttId(null)}
          onDownload={handleDownloadAttachment}
        />
      ) : null}

      {actionMenuMsg ? (
        <div
          role="dialog"
          aria-modal="true"
          aria-label={t.chat.messageActionsAria}
          onClick={(e) => {
            if (e.target === e.currentTarget) {
              setActionMenuMsg(null);
              setEmojiGridOpen(false);
            }
          }}
          className="fixed inset-0 z-50 flex flex-col items-center justify-center bg-black/50 p-4 backdrop-blur-md select-none"
        >
          <div className="musey-spring-in flex w-full max-w-sm flex-col gap-2.5">
            <div className="tg-modal-surface flex items-center justify-between gap-1 rounded-full border border-[var(--tg-border)] px-2.5 py-1.5 shadow-[var(--tg-shadow-float)]">
              {QUICK_REACTIONS.map((emoji) => (
                <button
                  key={emoji}
                  type="button"
                  onClick={() => {
                    void handleToggleReaction(actionMenuMsg.id, emoji);
                    setActionMenuMsg(null);
                    setEmojiGridOpen(false);
                  }}
                  className="inline-flex h-10 w-10 items-center justify-center rounded-full text-xl transition-transform hover:scale-125 active:scale-90"
                >
                  {emoji}
                </button>
              ))}
              <button
                type="button"
                onClick={() => setEmojiGridOpen((prev) => !prev)}
                aria-label={t.chat.moreReactionsAria}
                className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-[var(--tg-bg-elevated)] text-[var(--tg-text-primary)] hover:bg-[var(--tg-bg-hover)]"
              >
                <Plus className="h-4 w-4" aria-hidden="true" />
              </button>
        </div>

            {emojiGridOpen ? (
              <div className="tg-modal-surface musey-spring-in grid grid-cols-6 gap-1.5 rounded-2xl border border-[var(--tg-border)] p-2.5 shadow-[var(--tg-shadow-float)]">
                {EXTRA_REACTIONS.map((emoji) => (
                  <button
                    key={emoji}
                    type="button"
                    onClick={() => {
                      void handleToggleReaction(actionMenuMsg.id, emoji);
                      setActionMenuMsg(null);
                      setEmojiGridOpen(false);
                    }}
                    className="inline-flex h-10 items-center justify-center rounded-xl text-xl hover:bg-[var(--tg-bg-hover)]"
                  >
                    {emoji}
                  </button>
                ))}
          </div>
            ) : null}

            <div className="rounded-2xl bg-[var(--tg-bubble-out)] px-4 py-2.5 text-sm text-[var(--tg-bubble-out-text)] shadow-[var(--tg-shadow-menu)]">
              <p className="line-clamp-3 break-words">
                {actionMenuMsg.body ||
                  actionMenuMsg.attachments[0]?.fileName ||
                  (actionMenuMsg.kind === 'video_note'
                    ? t.chat.videoNoteLabel
                    : t.chat.voiceMessageLabel)}
              </p>
        </div>

            <div className="tg-modal-surface overflow-hidden rounded-2xl border border-[var(--tg-border)] py-1 shadow-[var(--tg-shadow-float)]">
              {!(isChannel || actionMenuMsg.authorDisplayMode === 'channel') ? (
                <button
                  type="button"
                  onClick={() => {
                    setEditingMessage(null);
                    setReplyingTo(actionMenuMsg);
                    setActionMenuMsg(null);
                  }}
                  className="flex h-11 w-full items-center gap-3 px-4 text-left text-sm font-medium text-[var(--tg-text-primary)] hover:bg-[var(--tg-bg-hover)]"
                >
                  <Reply className="h-4 w-4 text-[var(--tg-accent)]" />
                  <span>{t.chat.replyAction}</span>
                </button>
              ) : null}

              {actionMenuMsg.body ? (
                <button
                  type="button"
                  onClick={() => {
                    void handleCopyMessage(actionMenuMsg);
                    setActionMenuMsg(null);
                  }}
                  className="flex h-11 w-full items-center gap-3 px-4 text-left text-sm font-medium text-[var(--tg-text-primary)] hover:bg-[var(--tg-bg-hover)]"
                >
                  <Copy className="h-4 w-4 text-[var(--tg-text-secondary)]" />
                  <span>{t.chat.copyAction}</span>
                </button>
              ) : null}

              <button
                type="button"
                onClick={() => {
                  setForwardingMessages([actionMenuMsg]);
                  setActionMenuMsg(null);
                }}
                className="flex h-11 w-full items-center gap-3 px-4 text-left text-sm font-medium text-[var(--tg-text-primary)] hover:bg-[var(--tg-bg-hover)]"
              >
                <Forward className="h-4 w-4 text-[var(--tg-accent)]" />
                <span>{t.chat.forwardAction}</span>
              </button>

              {canPinMessage ? (
                <button
                  type="button"
                  onClick={() => {
                    const isPinned = conversation.pinnedMessageId === actionMenuMsg.id;
                    void handleTogglePinMessage(isPinned ? null : actionMenuMsg.id);
                    setActionMenuMsg(null);
                  }}
                  className="flex h-11 w-full items-center gap-3 px-4 text-left text-sm font-medium text-[var(--tg-text-primary)] hover:bg-[var(--tg-bg-hover)]"
                >
                  <Pin className="h-4 w-4 text-[var(--tg-accent)]" />
                  <span>
                    {conversation.pinnedMessageId === actionMenuMsg.id
                      ? t.chat.unpinAction
                      : t.chat.pinAction}
                  </span>
                </button>
              ) : null}

              {(isChannel
                ? canEditChannelPost
                : actionMenuMsg.senderId === currentUserId) &&
              actionMenuMsg.body ? (
                <button
                  type="button"
                  onClick={() => {
                    setReplyingTo(null);
                    setEditingMessage(actionMenuMsg);
                    setDraft(actionMenuMsg.body ?? '');
                    setActionMenuMsg(null);
                  }}
                  className="flex h-11 w-full items-center gap-3 px-4 text-left text-sm font-medium text-[var(--tg-text-primary)] hover:bg-[var(--tg-bg-hover)]"
                >
                  <Pencil className="h-4 w-4 text-[var(--tg-text-secondary)]" />
                  <span>{t.chat.editAction}</span>
                </button>
              ) : null}

              <button
                type="button"
                onClick={() => {
                  setSelectionMode(true);
                  setSelectedMsgIds(new Set([actionMenuMsg.id]));
                  setActionMenuMsg(null);
                }}
                className="flex h-11 w-full items-center gap-3 px-4 text-left text-sm font-medium text-[var(--tg-text-primary)] hover:bg-[var(--tg-bg-hover)]"
              >
                <CheckSquare className="h-4 w-4 text-[var(--tg-teal)]" />
                <span>{t.chat.selectMultipleAction}</span>
              </button>

              {actionMenuMsg.senderId === currentUserId || canDeleteOtherMessage ? (
                <button
                  type="button"
                  onClick={() => {
                    setConfirmDeleteMsg(actionMenuMsg);
                    setActionMenuMsg(null);
                  }}
                  className="flex h-11 w-full items-center gap-3 px-4 text-left text-sm font-medium text-[var(--tg-danger)] hover:bg-[var(--tg-danger-soft)]"
                >
                  <Trash2 className="h-4 w-4" />
                  <span>{t.chat.deleteAction}</span>
                </button>
              ) : null}
        </div>
      </div>
    </div>
      ) : null}

      <ModalDialog
        open={forwardingMessages.length > 0}
        onClose={() => {
          setForwardingMessages([]);
          setForwardSearch('');
        }}
        title={t.chat.forwardModalTitle}
        subtitle={
          forwardingMessages.length > 1
            ? formatText(t.chat.forwardMultipleSubtitle, {
                count: forwardingMessages.length,
              })
            : t.chat.forwardModalSubtitle
        }
        closeLabel={t.common.close}
      >
        <div className="space-y-3">
          <div className="relative flex items-center">
            <Search
              className="pointer-events-none absolute left-3 h-4 w-4 text-[var(--musey-text-muted)]"
              aria-hidden="true"
            />
            <input
              type="search"
              value={forwardSearch}
              onChange={(e) => setForwardSearch(e.target.value)}
              placeholder={t.chat.forwardSearchPlaceholder}
              className="musey-input w-full rounded-xl border border-[var(--musey-border-strong)] bg-[var(--musey-bg-elevated)] pr-3 pl-9 text-sm text-[var(--musey-text-primary)]"
            />
      </div>

          {(() => {
            const q = forwardSearch.trim().toLowerCase().replace(/^@+/, '');
            const filteredConvs = conversations.filter((item) => {
              if (!q) return true;
              const name = (item.peer?.displayName || item.title).toLowerCase();
              const handle = item.handle?.toLowerCase() ?? '';
              return name.includes(q) || handle.includes(q);
            });
            const existingPeerIds = new Set(
              conversations
                .filter((c) => c.type === 'direct' && c.peer?.id)
                .map((c) => c.peer!.id),
            );
            const filteredContacts = contacts.filter((c) => {
              if (existingPeerIds.has(c.contactUserId)) return false;
              if (!q) return true;
              return (
                c.user.displayName.toLowerCase().includes(q) ||
                c.user.username.toLowerCase().includes(q)
              );
            });

            if (filteredConvs.length === 0 && filteredContacts.length === 0) {
              return (
                <p className="py-4 text-center text-xs text-[var(--musey-text-muted)]">
                  {t.sidebar.chatsEmptyTitle}
                </p>
              );
            }

            return (
              <div className="max-h-80 space-y-3 overflow-y-auto pr-1">
                {filteredConvs.length > 0 ? (
                  <ul className="space-y-1.5">
                    {filteredConvs.map((item) => (
                      <li key={item.id}>
                        <button
                          type="button"
                          disabled={Boolean(forwardingBusyKey)}
                          onClick={() => void handleForwardToConversation(item.id)}
                          className="flex w-full items-center justify-between gap-3 rounded-2xl border border-[var(--musey-border)] bg-[var(--musey-bg-elevated)] px-3 py-2.5 text-left hover:border-[var(--musey-accent)] disabled:opacity-60"
                        >
                          <div className="flex min-w-0 items-center gap-2.5">
                            <UserAvatar
                              name={item.peer?.displayName || item.title}
                              avatarUrl={item.avatarUrl}
                              size="sm"
                            />
                            <div className="min-w-0">
                              <p className="truncate text-sm font-semibold text-[var(--musey-text-primary)]">
                                {item.peer?.displayName ||
                                  (item.title === 'Direct Conversation'
                                    ? t.chat.directFallbackTitle
                                    : item.title)}
                              </p>
                              {item.handle ? (
                                <p className="truncate font-mono text-xs text-[var(--musey-text-muted)]">
                                  @{item.handle}
                                </p>
                              ) : null}
                        </div>
                      </div>
                          <span className="inline-flex items-center gap-1 rounded-xl bg-[var(--musey-accent-soft)] px-2.5 py-1.5 text-xs font-semibold text-[var(--musey-accent)]">
                            {forwardingBusyKey === `conv:${item.id}` ? (
                              <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                            ) : (
                              <Forward className="h-3.5 w-3.5" aria-hidden="true" />
                            )}
                            <span>{t.chat.forwardAction}</span>
                          </span>
                        </button>
                      </li>
                    ))}
                  </ul>
                ) : null}

                {filteredContacts.length > 0 ? (
                  <div className="space-y-1.5">
                    <p className="px-1 text-[11px] font-semibold tracking-wide text-[var(--musey-text-muted)] uppercase">
                      {t.contacts.savedContactsTitle}
                    </p>
                    <ul className="space-y-1.5">
                      {filteredContacts.map((contact) => (
                        <li key={contact.contactUserId}>
                          <button
                            type="button"
                            disabled={Boolean(forwardingBusyKey)}
                            onClick={() =>
                              void handleForwardToContact(contact.contactUserId)
                            }
                            className="flex w-full items-center justify-between gap-3 rounded-2xl border border-[var(--musey-border)] bg-[var(--musey-bg-elevated)] px-3 py-2.5 text-left hover:border-[var(--musey-accent)] disabled:opacity-60"
                          >
                            <div className="flex min-w-0 items-center gap-2.5">
                              <UserAvatar
                                name={contact.user.displayName}
                                avatarUrl={contact.user.avatarUrl}
                                size="sm"
                              />
                              <div className="min-w-0">
                                <p className="truncate text-sm font-semibold text-[var(--musey-text-primary)]">
                                  {contact.user.displayName}
                                </p>
                                <p className="truncate font-mono text-xs text-[var(--musey-accent)]">
                                  @{contact.user.username}
                                </p>
                          </div>
                        </div>
                            <span className="inline-flex items-center gap-1 rounded-xl bg-[var(--musey-accent-soft)] px-2.5 py-1.5 text-xs font-semibold text-[var(--musey-accent)]">
                              {forwardingBusyKey ===
                              `user:${contact.contactUserId}` ? (
                                <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                              ) : (
                                <Forward className="h-3.5 w-3.5" aria-hidden="true" />
                              )}
                              <span>{t.chat.forwardAction}</span>
                            </span>
                          </button>
                        </li>
                      ))}
                    </ul>
              </div>
                ) : null}
          </div>
            );
          })()}
    </div>
      </ModalDialog>

      <ModalDialog
        open={Boolean(confirmDeleteMsg)}
        onClose={() => setConfirmDeleteMsg(null)}
        title={t.chat.deleteAction}
        closeLabel={t.common.close}
      >
        <div className="space-y-4">
          <p className="text-sm text-[var(--musey-text-secondary)]">
            {t.chat.deleteMessageConfirm}
          </p>
          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={() => setConfirmDeleteMsg(null)}
              className="inline-flex h-9 items-center rounded-xl border border-[var(--musey-border-strong)] bg-[var(--musey-bg-elevated)] px-3.5 text-xs font-medium text-[var(--musey-text-primary)] hover:bg-[var(--musey-bg-hover)]"
            >
              {t.common.cancel}
            </button>
            <button
              type="button"
              disabled={deletingBusy}
              onClick={() => void handleConfirmDelete()}
              className="inline-flex h-9 items-center gap-1.5 rounded-xl bg-[var(--musey-danger)] px-3.5 text-xs font-semibold text-white hover:opacity-90 disabled:opacity-60"
            >
              {deletingBusy ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
              ) : null}
              <span>{t.chat.deleteAction}</span>
            </button>
          </div>
        </div>
      </ModalDialog>

      <ModalDialog
        open={confirmDeleteSelectedOpen}
        onClose={() => setConfirmDeleteSelectedOpen(false)}
        title={t.chat.deleteAction}
        closeLabel={t.common.close}
      >
        <div className="space-y-4">
          <p className="text-sm text-[var(--tg-text-secondary)]">
            {formatText(t.chat.deleteSelectedConfirm, {
              count: messages.filter(
                (m) =>
                  selectedMsgIds.has(m.id) &&
                  (m.senderId === currentUserId || canDeleteOtherMessage),
              ).length,
            })}
          </p>
          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={() => setConfirmDeleteSelectedOpen(false)}
              className="inline-flex h-9 items-center rounded-xl border border-[var(--tg-border-strong)] bg-[var(--tg-bg-elevated)] px-3.5 text-xs font-medium text-[var(--tg-text-primary)] hover:bg-[var(--tg-bg-hover)]"
            >
              {t.common.cancel}
            </button>
            <button
              type="button"
              disabled={deletingBusy}
              onClick={() => void handleConfirmDeleteSelected()}
              className="inline-flex h-9 items-center gap-1.5 rounded-xl bg-[var(--tg-danger)] px-3.5 text-xs font-semibold text-white hover:opacity-90 disabled:opacity-60"
            >
              {deletingBusy ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
              ) : null}
              <span>{t.chat.deleteAction}</span>
            </button>
          </div>
        </div>
      </ModalDialog>
      <ModalDialog
        open={invitePreviewOpen}
        onClose={handleCloseInvitePreview}
        title={t.community.invitePreviewTitle}
        closeLabel={t.common.close}
      >
        {invitePreviewLoading ? (
          <div className="flex items-center justify-center py-8">
            <Loader2
              className="h-6 w-6 animate-spin text-[var(--tg-accent)]"
              aria-hidden="true"
            />
          </div>
        ) : invitePreviewResult ? (
          (() => {
            const isMember =
              invitePreviewResult.isMember ||
              conversations.some((c) => c.id === invitePreviewResult.id);
            return (
              <div className="space-y-4">
                <div className="flex items-center gap-3.5">
                  <UserAvatar
                    name={invitePreviewResult.title}
                    avatarUrl={invitePreviewResult.avatarUrl}
                    size="lg"
                  />
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-2">
                      <span className="inline-flex shrink-0 rounded-md bg-[var(--tg-accent-soft)] px-2 py-0.5 text-[11px] font-semibold text-[var(--tg-accent)]">
                        {invitePreviewResult.type === 'channel'
                          ? t.community.channelLabel
                          : t.community.groupLabel}
                      </span>
                      <span className="text-xs text-[var(--tg-text-muted)]">
                        {formatText(t.community.membersCountLabel, {
                          count: invitePreviewResult.memberCount,
                        })}
                      </span>
                    </div>
                    <h3 className="mt-1 truncate text-base font-semibold text-[var(--tg-text-primary)]">
                      {invitePreviewResult.title}
                    </h3>
                  </div>
                </div>

                {invitePreviewResult.description ? (
                  <p className="rounded-xl border border-[var(--tg-border)] bg-[var(--tg-bg-elevated)] px-3.5 py-2.5 text-xs leading-relaxed whitespace-pre-wrap text-[var(--tg-text-secondary)]">
                    {invitePreviewResult.description}
                  </p>
                ) : null}

                <div className="flex justify-end gap-2">
                  <button
                    type="button"
                    onClick={handleCloseInvitePreview}
                    className="inline-flex h-9 items-center rounded-xl border border-[var(--tg-border-strong)] bg-[var(--tg-bg-elevated)] px-3.5 text-xs font-medium text-[var(--tg-text-primary)] hover:bg-[var(--tg-bg-hover)]"
                  >
                    {t.common.close}
                  </button>
                  <button
                    type="button"
                    disabled={inviteJoining}
                    onClick={() => void handleConfirmJoinInvite()}
                    className="inline-flex h-9 items-center gap-1.5 rounded-xl bg-[var(--tg-accent)] px-4 text-xs font-semibold text-white hover:opacity-90 disabled:opacity-60"
                  >
                    {inviteJoining ? (
                      <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                    ) : null}
                    <span>
                      {isMember
                        ? t.community.openChatBtn
                        : inviteJoining
                          ? t.community.joiningBtn
                          : t.community.joinBtn}
                    </span>
                  </button>
                </div>
              </div>
            );
          })()
        ) : null}
      </ModalDialog>
    </div>
  );
}

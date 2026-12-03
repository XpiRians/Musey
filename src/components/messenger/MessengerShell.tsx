'use client';

import { useCallback, useEffect, useId, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import {
  Archive,
  ArchiveRestore,
  ArrowLeft,
  Ban,
  Bell,
  BellOff,
  Loader2,
  Megaphone,
  MessageSquare,
  Moon,
  MoreVertical,
  PanelRight,
  Phone,
  Pin,
  PinOff,
  Search,
  Settings,
  Shield,
  Smartphone,
  Sun,
  Trash2,
  User,
  Users,
  Video,
  Zap,
} from 'lucide-react';
import {
  REALTIME_CHANNELS,
  type AppearanceSettingsDto,
  type AuthUserSummary,
  type CallSessionDto,
  type ChatFolderDto,
  type ContactItem,
  type ConversationSummary,
  type ConversationType,
  type MessageItem,
  type NotificationPreferencesDto,
  type PublicUserSummary,
  type StageProgressItem,
  type ThemePreference,
  type UserBlockItem,
  type UserProfile,
} from '@/contracts';
import {
  addContactApi,
  blockUserApi,
  createCallApi,
  createChatFolderApi,
  deleteChatFolderApi,
  fetchAppearanceSettingsApi,
  fetchHealthStatus,
  fetchMyProfile,
  fetchNotificationPreferencesApi,
  fetchStageRoadmap,
  leaveCommunityApi,
  listBlockedUsersApi,
  listCallsApi,
  listChatFoldersApi,
  listContactsApi,
  listConversationsApi,
  logoutAccount,
  markConversationDeliveredApi,
  markConversationReadApi,
  openDirectConversationApi,
  removeContactApi,
  reorderChatFoldersApi,
  savePushSubscriptionApi,
  searchUsersApi,
  touchLastSeenApi,
  unblockUserApi,
  updateAppearanceSettingsApi,
  updateChatFolderApi,
  updateConversationPreferencesApi,
  updateNotificationPreferencesApi,
  type HealthResponseData,
} from '@/client/api-client';
import {
  applyAppearanceToDocument,
  readStoredAppearance,
} from '@/client/appearance';
import {
  getSupabaseBrowserClient,
  syncSupabaseRealtimeAuth,
} from '@/client/supabase';
import {
  applyColorSchemePreference,
  toggleTwoStateColorScheme,
  useColorSchemeState,
} from '@/client/theme';
import {
  applyAudioOutputSink,
  getStoredAudioOutputId,
  isSetSinkIdSupported,
} from '@/client/audio-devices';
import {
  acquireCallMediaStreamSafe,
  clearStashedCallStream,
  stashCallMediaStream,
} from '@/client/call-media';
import { useSwipeBack } from '@/client/use-swipe-back';
import { formatText, translateApiError } from '@/i18n';
import { useI18n } from '@/i18n/I18nProvider';
import { MuseyLogo } from '@/components/brand/MuseyLogo';
import { ModalDialog } from '@/components/common/ModalDialog';
import { TgContextMenu, type TgContextMenuItem } from '@/components/common/TgContextMenu';
import { useToast } from '@/components/common/TgToast';
import { UserAvatar } from '@/components/common/UserAvatar';
import { CallOverlay } from './CallOverlay';
import { ChannelCommentsModal } from './ChannelCommentsModal';
import { ChatThreadPanel } from './ChatThreadPanel';
import { CommunityManageModal } from './CommunityManageModal';
import { ContactsWorkspace } from './ContactsWorkspace';
import { ConversationSidebar } from './ConversationSidebar';
import { CreateCommunityModal } from './CreateCommunityModal';
import type { ActiveVoicePlaybackControl } from './VoiceMessagePlayer';
import { InspectorDrawer } from './InspectorDrawer';
import { NavRail } from './NavRail';
import { NotificationsWorkspace } from './NotificationsWorkspace';
import { ProfileWorkspace } from './ProfileWorkspace';
import { SettingsWorkspace } from './SettingsWorkspace';
import { UserProfileModal } from './UserProfileModal';
import { VideoNoteRecorder } from './VideoNoteRecorder';
import type {
  ConversationFilter,
  MobilePane,
  NavSection,
  RealtimeConnectionState,
  RealtimeMessageEvent,
  RealtimeMessageRecord,
  SettingsTab,
  UiActionResult,
} from './types';

interface MessengerShellProps {
  initialHealth: HealthResponseData;
  initialStages: StageProgressItem[];
  initialUser: AuthUserSummary;
  initialProfile: UserProfile | null;
  initialConversations: ConversationSummary[];
  initialContacts: ContactItem[];
}

const SIDEBAR_WIDTH_STORAGE_KEY = 'musey:sidebar-width';
const SIDEBAR_DEFAULT_WIDTH = 352;
const SIDEBAR_MIN_WIDTH = 280;
const SIDEBAR_MAX_WIDTH = 520;

function readStoredSidebarWidth(): number {
  if (typeof window === 'undefined') return SIDEBAR_DEFAULT_WIDTH;
  try {
    const raw = window.localStorage.getItem(SIDEBAR_WIDTH_STORAGE_KEY);
    const num = Number.parseInt(raw ?? '', 10);
    if (Number.isFinite(num) && num >= SIDEBAR_MIN_WIDTH && num <= SIDEBAR_MAX_WIDTH) {
      return num;
    }
  } catch {
    // Ignore storage read blocks.
  }
  return SIDEBAR_DEFAULT_WIDTH;
}

function sortByRecent(items: ConversationSummary[]): ConversationSummary[] {
  return [...items].sort((a, b) => {
    const pinDiff = (b.isPinned ? 1 : 0) - (a.isPinned ? 1 : 0);
    if (pinDiff !== 0) return pinDiff;
    if (a.isPinned && b.isPinned) {
      const orderDiff = (a.pinnedOrder ?? 0) - (b.pinnedOrder ?? 0);
      if (orderDiff !== 0) return orderDiff;
    }
    const tA = a.lastMessageAt ? Date.parse(a.lastMessageAt) : 0;
    const tB = b.lastMessageAt ? Date.parse(b.lastMessageAt) : 0;
    return tB - tA;
  });
}

let sharedNotificationAudioCtx: AudioContext | null = null;

function getSharedAudioContext(): AudioContext | null {
  if (typeof window === 'undefined') return null;
  const Ctx =
    window.AudioContext ||
    (window as unknown as { webkitAudioContext?: typeof AudioContext })
      .webkitAudioContext;
  if (!Ctx) return null;
  if (!sharedNotificationAudioCtx || sharedNotificationAudioCtx.state === 'closed') {
    sharedNotificationAudioCtx = new Ctx();
  }
  return sharedNotificationAudioCtx;
}

function unlockNotificationAudio() {
  try {
    const ctx = getSharedAudioContext();
    if (ctx && ctx.state === 'suspended') {
      void ctx.resume().catch(() => {});
    }
  } catch {
    // Ignore restricted audio unlock.
  }
}

function playNotificationTone(isCall = false) {
  if (typeof window === 'undefined') return;
  try {
    const ctx = getSharedAudioContext();
    if (!ctx) return;
    if (ctx.state === 'suspended') {
      void ctx.resume().catch(() => {});
    }
    if (ctx.state !== 'running') return;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sine';
    const now = ctx.currentTime;
    osc.frequency.setValueAtTime(isCall ? 740 : 660, now);
    osc.frequency.setValueAtTime(isCall ? 988 : 880, now + 0.09);
    gain.gain.setValueAtTime(0.06, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + (isCall ? 0.34 : 0.22));
    osc.connect(gain);
    const durationMs = isCall ? 420 : 280;
    const preferredSinkId = getStoredAudioOutputId();
    if (
      preferredSinkId &&
      isSetSinkIdSupported() &&
      typeof ctx.createMediaStreamDestination === 'function'
    ) {
      const dest = ctx.createMediaStreamDestination();
      gain.connect(dest);
      const toneEl = new Audio();
      toneEl.srcObject = dest.stream;
      osc.start(now);
      osc.stop(now + (isCall ? 0.36 : 0.24));
      void applyAudioOutputSink(toneEl, preferredSinkId).finally(() => {
        void toneEl.play().catch(() => {});
        window.setTimeout(() => {
          toneEl.pause();
          toneEl.srcObject = null;
          try {
            gain.disconnect(dest);
          } catch {
            // Ignore cleanup disconnect.
          }
        }, durationMs);
      });
      return;
    }
    gain.connect(ctx.destination);
    osc.start(now);
    osc.stop(now + (isCall ? 0.36 : 0.24));
  } catch {
    // Ignore autoplay/audio restriction.
  }
}

async function showSystemNotification(opts: {
  title: string;
  body: string;
  tag: string;
  conversationId?: string | null;
  onOpenConversation?: (convId: string) => void;
}) {
  if (
    typeof window === 'undefined' ||
    typeof Notification === 'undefined' ||
    Notification.permission !== 'granted'
  ) {
    return;
  }

  const targetUrl = opts.conversationId
    ? `/?conv=${encodeURIComponent(opts.conversationId)}`
    : '/';

  try {
    if ('serviceWorker' in navigator) {
      const reg = await Promise.race([
        navigator.serviceWorker.ready,
        new Promise<null>((resolve) => window.setTimeout(() => resolve(null), 250)),
      ]);
      if (reg && 'showNotification' in reg) {
        await reg.showNotification(opts.title, {
          body: opts.body,
          tag: opts.tag,
          icon: '/icons/icon-192.png',
          badge: '/icons/icon-192.png',
          data: {
            conversationId: opts.conversationId ?? null,
            url: targetUrl,
          },
        });
        return;
      }
    }
  } catch {
    // Fallback to Notification constructor below.
  }

  try {
    const notif = new Notification(opts.title, {
      body: opts.body,
      tag: opts.tag,
      icon: '/icons/icon-192.png',
    });
    notif.onclick = () => {
      window.focus();
      if (opts.conversationId && opts.onOpenConversation) {
        opts.onOpenConversation(opts.conversationId);
      }
      notif.close();
    };
  } catch {
    // Ignore restricted Notification environments.
  }
}

function formatPeerPresenceLabel(
  peer: PublicUserSummary,
  isOnline: boolean,
  isBlocked: boolean,
  nowMs: number,
  locale: string,
  chatStrings: {
    onlineStatus: string;
    offlineStatus: string;
    lastSeenRecently: string;
    lastSeenMinutesAgo: string;
    lastSeenTodayAt: string;
    lastSeenYesterdayAt: string;
    lastSeenOnDate: string;
  },
): string {
  if (isBlocked || peer.onlineAllowed === false) {
    return chatStrings.lastSeenRecently;
  }
  if (isOnline) {
    return chatStrings.onlineStatus;
  }
  if (!peer.lastSeenAt) {
    return chatStrings.offlineStatus;
  }
  const seenMs = Date.parse(peer.lastSeenAt);
  if (!Number.isFinite(seenMs)) {
    return chatStrings.offlineStatus;
  }
  const diffMin = Math.max(0, Math.floor((nowMs - seenMs) / 60_000));
  if (diffMin < 10) {
    return chatStrings.lastSeenRecently;
  }
  if (diffMin < 60) {
    return formatText(chatStrings.lastSeenMinutesAgo, { count: diffMin });
  }
  const loc = locale === 'ru' ? 'ru-RU' : 'en-US';
  const seenDate = new Date(seenMs);
  const nowDate = new Date(nowMs);
  const yesterdayDate = new Date(nowMs - 86_400_000);
  const timeText = new Intl.DateTimeFormat(loc, {
    hour: '2-digit',
    minute: '2-digit',
  }).format(seenDate);
  if (seenDate.toDateString() === nowDate.toDateString()) {
    return formatText(chatStrings.lastSeenTodayAt, { time: timeText });
  }
  if (seenDate.toDateString() === yesterdayDate.toDateString()) {
    return formatText(chatStrings.lastSeenYesterdayAt, { time: timeText });
  }
  const dateText = new Intl.DateTimeFormat(loc, {
    day: 'numeric',
    month: 'short',
  }).format(seenDate);
  return formatText(chatStrings.lastSeenOnDate, { date: dateText });
}

export function MessengerShell({
  initialHealth,
  initialStages,
  initialUser,
  initialProfile,
  initialConversations,
  initialContacts,
}: MessengerShellProps) {
  const router = useRouter();
  const { locale, t, setLocale } = useI18n();
  const { showToast } = useToast();
  const [sidebarWidth, setSidebarWidth] = useState<number>(() =>
    readStoredSidebarWidth(),
  );
  const [resizingSidebar, setResizingSidebar] = useState(false);
  const [chatFolders, setChatFolders] = useState<ChatFolderDto[]>([]);
  const [typingByConvId, setTypingByConvId] = useState<Record<string, boolean>>({});
  const [globalPlayback, setGlobalPlayback] =
    useState<ActiveVoicePlaybackControl | null>(null);
  const [headerMenuAnchor, setHeaderMenuAnchor] = useState<{
    x: number;
    y: number;
  } | null>(null);
  const [confirmHeaderDeleteConv, setConfirmHeaderDeleteConv] =
    useState<ConversationSummary | null>(null);
  const [headerDeleteBusy, setHeaderDeleteBusy] = useState(false);
  const [nowTickMs, setNowTickMs] = useState<number>(() => Date.now());

  useEffect(() => {
    const timer = window.setInterval(() => {
      setNowTickMs(Date.now());
    }, 60_000);
    return () => window.clearInterval(timer);
  }, []);
  const archivedConvIdsRef = useRef<Set<string>>(new Set());
  const modalSearchId = useId();

  const [activeSection, setActiveSection] = useState<NavSection>('chats');
  const [mobilePane, setMobilePane] = useState<MobilePane>('list');
  const [searchQuery, setSearchQuery] = useState('');
  const [activeFilter, setActiveFilter] = useState<ConversationFilter>('all');
  const [inspectorOpen, setInspectorOpen] = useState(false);

  const [newChatOpen, setNewChatOpen] = useState(false);
  const [newChatQuery, setNewChatQuery] = useState('');
  const [newChatSearching, setNewChatSearching] = useState(false);
  const [newChatResults, setNewChatResults] = useState<PublicUserSummary[]>([]);
  const [newChatError, setNewChatError] = useState<string | null>(null);
  const [openingNewChatUserId, setOpeningNewChatUserId] = useState<
    string | null
  >(null);

  const [health, setHealth] = useState<HealthResponseData>(initialHealth);
  const [stages, setStages] = useState<StageProgressItem[]>(initialStages);
  const [profile, setProfile] = useState<UserProfile | null>(initialProfile);

  const [conversations, setConversations] = useState<ConversationSummary[]>(
    sortByRecent(initialConversations),
  );
  const [selectedConversationId, setSelectedConversationId] = useState<
    string | null
  >(initialConversations[0]?.id ?? null);

  const [contacts, setContacts] = useState<ContactItem[]>(initialContacts);
  const [contactsLoading, setContactsLoading] = useState(false);
  const [contactsError, setContactsError] = useState<string | null>(null);
  const [profileModalUserId, setProfileModalUserId] = useState<string | null>(
    null,
  );
  const [createCommunityMode, setCreateCommunityMode] = useState<
    'group' | 'channel' | 'invite' | null
  >(null);
  const [manageCommunityOpen, setManageCommunityOpen] = useState(false);
  const [commentsPost, setCommentsPost] = useState<MessageItem | null>(null);
  const [realtimeState, setRealtimeState] =
    useState<RealtimeConnectionState>('connecting');
  const [onlineUserIds, setOnlineUserIds] = useState<Set<string>>(
    () => new Set(),
  );
  const [syncVersion, setSyncVersion] = useState(0);
  const [profileSyncVersion, setProfileSyncVersion] = useState(0);
  const [notificationPrefs, setNotificationPrefs] =
    useState<NotificationPreferencesDto>({
      soundEnabled: true,
      browserNotificationsEnabled: false,
      pushEnabled: false,
      previewEnabled: true,
      callsEnabled: true,
    });
  const [blockedUsers, setBlockedUsers] = useState<UserBlockItem[]>([]);
  const [appearance, setAppearance] = useState<AppearanceSettingsDto>(() =>
    readStoredAppearance(),
  );
  const [settingsTab, setSettingsTab] = useState<SettingsTab>('appearance');
  const [settingsReturnSection, setSettingsReturnSection] = useState<
    'profile' | null
  >(null);
  const [activeCall, setActiveCall] = useState<CallSessionDto | null>(null);
  const [startingCall, setStartingCall] = useState(false);
  const [callBannerError, setCallBannerError] = useState<string | null>(null);
  const [viewportHeight, setViewportHeight] = useState<number | null>(null);
  const [peerTypingConvId, setPeerTypingConvId] = useState<string | null>(null);
  const [videoNoteSession, setVideoNoteSession] = useState<{
    conversationId: string;
    locked: boolean;
    dragCancelRatio: number;
    dragLockRatio: number;
    autoSendRequested: boolean;
    onRecorded: (file: File, durationMs: number) => void;
  } | null>(null);
  const activeCallRef = useRef<CallSessionDto | null>(null);
  const pushedNavDepthRef = useRef(0);
  const poppingFromHistoryRef = useRef(false);
  const ignoreNextPopCountRef = useRef(0);
  const navBackHandlerRef = useRef<() => void>(() => undefined);

  useEffect(() => {
    activeCallRef.current = activeCall;
  }, [activeCall]);

  useEffect(() => {
    applyAppearanceToDocument(appearance);
  }, [appearance]);

  useEffect(() => {
    if (typeof window === 'undefined' || !window.visualViewport) return;
    const vv = window.visualViewport;
    const updateHeight = () => {
      setViewportHeight(Math.round(vv.height));
    };
    updateHeight();
    vv.addEventListener('resize', updateHeight);
    return () => {
      vv.removeEventListener('resize', updateHeight);
    };
  }, []);

  const {
    preference: themePreference,
    system: systemTheme,
    resolved: resolvedTheme,
  } = useColorSchemeState();

  const searchInputRef = useRef<HTMLInputElement>(null);
  const conversationIdsRef = useRef<Set<string>>(
    new Set(initialConversations.map((c) => c.id)),
  );
  const mutedConvIdsRef = useRef<Set<string>>(new Set());
  const blockedIdsRef = useRef<Set<string>>(new Set());
  const notificationPrefsRef = useRef<NotificationPreferencesDto>(
    notificationPrefs,
  );
  const peerUserIdsRef = useRef<Set<string>>(new Set());
  const convTitlesRef = useRef<Map<string, string>>(new Map());
  const selectConversationRef = useRef<(convId: string) => void>(() => undefined);
  const tNotificationsRef = useRef(t.notifications);
  const onlineVisibilityRef = useRef(profile?.onlineVisibility ?? 'everyone');
  const messageListenersRef = useRef<
    Set<(event: RealtimeMessageEvent) => void>
  >(new Set());
  const activeViewRef = useRef<{
    activeSection: NavSection;
    selectedConversationId: string | null;
  }>({
    activeSection: 'chats',
    selectedConversationId: initialConversations[0]?.id ?? null,
  });
  const lastSentReadUntilRef = useRef<Map<string, string>>(new Map());

  useEffect(() => {
    conversationIdsRef.current = new Set(conversations.map((c) => c.id));
    mutedConvIdsRef.current = new Set(
      conversations.filter((c) => c.isMuted).map((c) => c.id),
    );
    archivedConvIdsRef.current = new Set(
      conversations.filter((c) => c.isArchived).map((c) => c.id),
    );
    const peerIds = new Set<string>();
    const titleMap = new Map<string, string>();
    for (const conv of conversations) {
      if (conv.peer?.id) peerIds.add(conv.peer.id);
      const title =
        conv.peer?.displayName ||
        (conv.title === 'Direct Conversation'
          ? t.chat.directFallbackTitle
          : conv.title);
      titleMap.set(conv.id, title);
    }
    convTitlesRef.current = titleMap;
    for (const contact of contacts) {
      peerIds.add(contact.contactUserId);
    }
    if (profileModalUserId) {
      peerIds.add(profileModalUserId);
    }
    peerUserIdsRef.current = peerIds;
  }, [contacts, conversations, profileModalUserId, t.chat.directFallbackTitle]);

  useEffect(() => {
    blockedIdsRef.current = new Set(blockedUsers.map((b) => b.blockedUserId));
  }, [blockedUsers]);

  useEffect(() => {
    notificationPrefsRef.current = notificationPrefs;
  }, [notificationPrefs]);

  useEffect(() => {
    tNotificationsRef.current = t.notifications;
  }, [t.notifications]);

  useEffect(() => {
    const handleUnlock = () => unlockNotificationAudio();
    window.addEventListener('pointerdown', handleUnlock, {
      passive: true,
      capture: true,
    });
    window.addEventListener('keydown', handleUnlock, {
      passive: true,
      capture: true,
    });
    return () => {
      window.removeEventListener('pointerdown', handleUnlock, true);
      window.removeEventListener('keydown', handleUnlock, true);
    };
  }, []);

  useEffect(() => {
    onlineVisibilityRef.current = profile?.onlineVisibility ?? 'everyone';
  }, [profile?.onlineVisibility]);

  useEffect(() => {
    const pingPresence = () => {
      if (typeof document !== 'undefined' && document.visibilityState === 'visible') {
        void touchLastSeenApi().catch(() => {});
      }
    };
    pingPresence();
    const timer = window.setInterval(pingPresence, 45_000);
    const handleVis = () => pingPresence();
    document.addEventListener('visibilitychange', handleVis);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener('visibilitychange', handleVis);
    };
  }, []);

  useEffect(() => {
    activeViewRef.current = {
      activeSection,
      selectedConversationId,
    };
  }, [activeSection, selectedConversationId]);

  useEffect(() => {
    if (initialProfile?.preferredLocale) {
      setLocale(initialProfile.preferredLocale);
    }
  }, [initialProfile?.preferredLocale, setLocale]);

  useEffect(() => {
    let cancelled = false;
    void (async () => {
      try {
        const [healthRes, roadmapRes, prefsRes, blocksRes, appRes, foldersRes] =
          await Promise.all([
            fetchHealthStatus(),
            fetchStageRoadmap(),
            fetchNotificationPreferencesApi(),
            listBlockedUsersApi(),
            fetchAppearanceSettingsApi(),
            listChatFoldersApi(),
          ]);
        if (!cancelled && healthRes.ok) setHealth(healthRes.data);
        if (!cancelled && roadmapRes.ok) setStages(roadmapRes.data.stages);
        if (!cancelled && prefsRes.ok) setNotificationPrefs(prefsRes.data);
        if (!cancelled && blocksRes.ok) setBlockedUsers(blocksRes.data);
        if (!cancelled && appRes.ok) setAppearance(appRes.data);
        if (!cancelled && foldersRes.ok) setChatFolders(foldersRes.data);
      } catch {
        // Keep SSR snapshot on transient errors.
      }
    })();

    return () => {
      cancelled = true;
    };
  }, []);

  const refreshProfile = useCallback(async () => {
    try {
      const res = await fetchMyProfile();
      if (res.ok) {
        setProfile(res.data);
        if (res.data.preferredLocale) {
          setLocale(res.data.preferredLocale);
        }
      }
    } catch {
      // Ignore transient refresh failure.
    }
  }, [setLocale]);

  const refreshConversations = useCallback(async () => {
    try {
      const res = await listConversationsApi();
      if (res.ok) {
        setConversations(sortByRecent(res.data));
      }
    } catch {
      // Ignore transient refresh failure.
    }
  }, []);

  const refreshContacts = useCallback(async () => {
    setContactsLoading(true);
    setContactsError(null);
    try {
      const res = await listContactsApi();
      if (!res.ok) {
        setContactsError(
          translateApiError(locale, res.error.code, res.error.message),
        );
      } else {
        setContacts(res.data);
      }
    } catch {
      setContactsError(t.apiErrors.fallback);
    } finally {
      setContactsLoading(false);
    }
  }, [locale, t.apiErrors.fallback]);

  const refreshBlocks = useCallback(async () => {
    try {
      const res = await listBlockedUsersApi();
      if (res.ok) {
        setBlockedUsers(res.data);
      }
    } catch {
      // Ignore transient refresh failure.
    }
  }, []);

  const subscribeToMessages = useCallback(
    (listener: (event: RealtimeMessageEvent) => void) => {
      messageListenersRef.current.add(listener);
      return () => {
        messageListenersRef.current.delete(listener);
      };
    },
    [],
  );

  // Multiplexed Supabase Realtime lifecycle: single WebSocket carrying Postgres Changes + Presence
  useEffect(() => {
    const supabase = getSupabaseBrowserClient();
    let cancelled = false;
    let reconnectTimer: number | null = null;
    let reconnectAttempt = 0;
    let hasConnectedOnce = false;
    let userChannel: ReturnType<typeof supabase.channel> | null = null;
    let presenceChannel: ReturnType<typeof supabase.channel> | null = null;

    const syncActiveCalls = async () => {
      try {
        const res = await listCallsApi();
        if (cancelled || !res.ok) return;
        const nowMs = Date.now();
        const ringingForMe = res.data.find(
          (c) =>
            c.status === 'ringing' &&
            c.calleeId === initialUser.id &&
            nowMs - Date.parse(c.startedAt) < 45_000,
        );
        if (ringingForMe && !activeCallRef.current) {
          console.info(`[call] catch-up found incoming ringing callId=${ringingForMe.id}`);
          setActiveCall(ringingForMe);
          return;
        }
        const current = activeCallRef.current;
        if (current) {
          const fresh = res.data.find((c) => c.id === current.id);
          if (
            fresh &&
            (fresh.status === 'ended' ||
              fresh.status === 'declined' ||
              fresh.status === 'missed' ||
              fresh.status === 'busy')
          ) {
            setActiveCall(null);
          } else if (fresh && fresh.status !== current.status) {
            setActiveCall(fresh);
          }
        }
      } catch {
        // Ignore transient call catch-up failure.
      }
    };

    const triggerCatchUpSync = () => {
      if (cancelled) return;
      setSyncVersion((prev) => prev + 1);
      void refreshConversations();
      void refreshContacts();
      void refreshProfile();
      void syncActiveCalls();
    };

    const emitMessageEvent = (event: RealtimeMessageEvent) => {
      for (const listener of messageListenersRef.current) {
        listener(event);
      }
    };

    const cleanupChannels = async () => {
      const activeUserChannel = userChannel;
      const activePresenceChannel = presenceChannel;
      userChannel = null;
      presenceChannel = null;
      if (activeUserChannel) {
        await supabase.removeChannel(activeUserChannel);
      }
      if (activePresenceChannel) {
        await supabase.removeChannel(activePresenceChannel);
      }
    };

    const scheduleReconnect = () => {
      if (cancelled || reconnectTimer !== null) return;
      if (typeof navigator !== 'undefined' && navigator.onLine === false) {
        setRealtimeState('offline');
        return;
      }
      setRealtimeState('reconnecting');
      const delayMs = Math.min(
        15000,
        Math.round(1500 * Math.pow(1.6, reconnectAttempt)),
      );
      reconnectAttempt += 1;
      reconnectTimer = window.setTimeout(() => {
        reconnectTimer = null;
        if (!cancelled) {
          void connectRealtime();
        }
      }, delayMs);
    };

    const syncPresenceState = () => {
      if (!presenceChannel || cancelled) return;
      const state = presenceChannel.presenceState<Record<string, unknown>>();
      const nextOnline = new Set<string>();
      for (const [key, presences] of Object.entries(state)) {
        if (key) nextOnline.add(key);
        if (Array.isArray(presences)) {
          for (const item of presences) {
            const uid =
              typeof item?.user_id === 'string' ? item.user_id : null;
            if (uid) nextOnline.add(uid);
          }
        }
      }
      setOnlineUserIds(nextOnline);
    };

    const connectRealtime = async () => {
      if (cancelled) return;
      if (typeof navigator !== 'undefined' && navigator.onLine === false) {
        setRealtimeState('offline');
        return;
      }

      setRealtimeState(hasConnectedOnce ? 'reconnecting' : 'connecting');
      await syncSupabaseRealtimeAuth(supabase);
      if (cancelled) return;

      await cleanupChannels();
      if (cancelled) return;

      const normalizeMessageKind = (
        rawKind: unknown,
      ): RealtimeMessageRecord['kind'] => {
        if (
          rawKind === 'media' ||
          rawKind === 'voice' ||
          rawKind === 'poll' ||
          rawKind === 'system'
        ) {
          return rawKind;
        }
        return 'text';
      };

      const nextUserChannel = supabase
        .channel(REALTIME_CHANNELS.userInbox(initialUser.id))
        .on(
          'postgres_changes',
          {
            event: 'INSERT',
            schema: 'public',
            table: 'messages',
          },
          (payload) => {
            const row = payload.new as Partial<RealtimeMessageRecord>;
            if (
              !row?.id ||
              !row.conversation_id ||
              !row.sender_id ||
              !row.created_at
            ) {
              return;
            }

            const kind = normalizeMessageKind(row.kind);
            const bodyText = typeof row.body === 'string' ? row.body : null;
            const normalizedRow: RealtimeMessageRecord = {
              id: row.id,
              conversation_id: row.conversation_id,
              sender_id: row.sender_id,
              reply_to_id: row.reply_to_id ?? null,
              forwarded_from_message_id: row.forwarded_from_message_id ?? null,
              forwarded_from_user_id: row.forwarded_from_user_id ?? null,
              topic_id: row.topic_id ?? null,
              kind,
              body: bodyText,
              client_nonce: row.client_nonce ?? null,
              created_at: row.created_at,
              edited_at: row.edited_at ?? null,
              deleted_at: row.deleted_at ?? null,
            };

            emitMessageEvent({ type: 'INSERT', row: normalizedRow });

            if (normalizedRow.sender_id !== initialUser.id) {
              void markConversationDeliveredApi(
                normalizedRow.conversation_id,
                normalizedRow.created_at,
              ).catch(() => {});
            }

            if (!conversationIdsRef.current.has(normalizedRow.conversation_id)) {
              void refreshConversations();
              return;
            }

            const isViewingThread =
              activeViewRef.current.activeSection === 'chats' &&
              activeViewRef.current.selectedConversationId ===
                normalizedRow.conversation_id &&
              typeof document !== 'undefined' &&
              document.visibilityState === 'visible' &&
              (typeof document.hasFocus !== 'function' || document.hasFocus());

            const shouldIncrementUnread =
              normalizedRow.sender_id !== initialUser.id && !isViewingThread;

            const wasArchived = archivedConvIdsRef.current.has(
              normalizedRow.conversation_id,
            );
            const isMutedConv = mutedConvIdsRef.current.has(
              normalizedRow.conversation_id,
            );
            const unarchiveNow =
              wasArchived &&
              !isMutedConv &&
              normalizedRow.sender_id !== initialUser.id &&
              !blockedIdsRef.current.has(normalizedRow.sender_id);

            const shouldNotify =
              shouldIncrementUnread &&
              !isMutedConv &&
              !(wasArchived && isMutedConv) &&
              !blockedIdsRef.current.has(normalizedRow.sender_id);

            if (shouldNotify) {
              if (notificationPrefsRef.current.soundEnabled) {
                playNotificationTone(false);
              }
              if (notificationPrefsRef.current.browserNotificationsEnabled) {
                const senderTitle =
                  convTitlesRef.current.get(normalizedRow.conversation_id) ||
                  'MUSEY';
                const previewVisible =
                  notificationPrefsRef.current.previewEnabled !== false;
                const alertBody = previewVisible
                  ? bodyText && bodyText.trim().length > 0
                    ? bodyText.trim().slice(0, 120)
                    : kind === 'voice'
                      ? 'Voice message'
                      : 'Media attachment'
                  : tNotificationsRef.current.newMessageHiddenPreview;

                void showSystemNotification({
                  title: senderTitle,
                  body: alertBody,
                  tag: `musey-conv-${normalizedRow.conversation_id}`,
                  conversationId: normalizedRow.conversation_id,
                  onOpenConversation: (id) =>
                    selectConversationRef.current(id),
                });
              }
            }

            const fallbackPreview =
              bodyText && bodyText.trim().length > 0
                ? bodyText.trim().slice(0, 140)
                : kind === 'voice'
                  ? '[voice]'
                  : kind === 'media'
                    ? '[media]'
                    : '';

            setConversations((prev) => {
              if (
                !prev.some((c) => c.id === normalizedRow.conversation_id)
              ) {
                return prev;
              }
              return sortByRecent(
                prev.map((c) =>
                  c.id === normalizedRow.conversation_id
                    ? {
                        ...c,
                        isArchived: unarchiveNow ? false : c.isArchived,
                        lastMessagePreview: normalizedRow.deleted_at
                          ? c.lastMessagePreview
                          : fallbackPreview || c.lastMessagePreview,
                        lastMessageSenderId: normalizedRow.sender_id,
                        lastMessageAt: normalizedRow.created_at,
                        unreadCount: shouldIncrementUnread
                          ? (c.unreadCount || 0) + 1
                          : c.unreadCount,
                      }
                    : c,
                ),
              );
            });
          },
        )
        .on(
          'postgres_changes',
          {
            event: 'UPDATE',
            schema: 'public',
            table: 'messages',
          },
          (payload) => {
            const row = payload.new as Partial<RealtimeMessageRecord>;
            if (!row?.id || !row.conversation_id || !row.created_at) return;
            emitMessageEvent({
              type: 'UPDATE',
              row: {
                id: row.id,
                conversation_id: row.conversation_id,
                sender_id: row.sender_id ?? '',
                kind: normalizeMessageKind(row.kind),
                body: typeof row.body === 'string' ? row.body : null,
                client_nonce: row.client_nonce ?? null,
                created_at: row.created_at,
                edited_at: row.edited_at ?? null,
                deleted_at: row.deleted_at ?? null,
              },
            });
            void refreshConversations();
          },
        )
        .on(
          'postgres_changes',
          {
            event: 'DELETE',
            schema: 'public',
            table: 'messages',
          },
          (payload) => {
            const oldRow = payload.old as Partial<RealtimeMessageRecord>;
            if (oldRow?.id && oldRow.conversation_id) {
              emitMessageEvent({
                type: 'DELETE',
                row: {
                  id: oldRow.id,
                  conversation_id: oldRow.conversation_id,
                  sender_id: oldRow.sender_id ?? '',
                  kind: normalizeMessageKind(oldRow.kind),
                  body: typeof oldRow.body === 'string' ? oldRow.body : null,
                  client_nonce: oldRow.client_nonce ?? null,
                  created_at: oldRow.created_at ?? new Date().toISOString(),
                  edited_at: oldRow.edited_at ?? null,
                  deleted_at: oldRow.deleted_at ?? null,
                },
              });
            }
            void refreshConversations();
          },
        )
        .on(
          'postgres_changes',
          {
            event: 'UPDATE',
            schema: 'public',
            table: 'message_attachments',
          },
          (payload) => {
            const attRow = payload.new as {
              message_id?: string | null;
              conversation_id?: string | null;
            };
            if (!attRow?.message_id || !attRow.conversation_id) return;
            emitMessageEvent({
              type: 'ATTACHMENT_UPDATE',
              row: {
                id: attRow.message_id,
                conversation_id: attRow.conversation_id,
                sender_id: '',
                kind: 'media',
                body: null,
                client_nonce: null,
                created_at: new Date().toISOString(),
                edited_at: null,
                deleted_at: null,
              },
            });
          },
        )
        .on(
          'postgres_changes',
          {
            event: '*',
            schema: 'public',
            table: 'conversations',
          },
          () => {
            void refreshConversations();
          },
        )
        .on(
          'postgres_changes',
          {
            event: '*',
            schema: 'public',
            table: 'conversation_members',
          },
          (payload) => {
            const row = payload.new as {
              conversation_id?: string;
              user_id?: string;
              last_read_at?: string | null;
              last_delivered_at?: string | null;
              is_muted?: boolean;
              is_pinned?: boolean;
            };
            if (
              row?.conversation_id &&
              row.user_id &&
              row.user_id !== initialUser.id &&
              (row.last_read_at || row.last_delivered_at) &&
              payload.eventType === 'UPDATE'
            ) {
              const incomingReadMs = row.last_read_at
                ? Date.parse(row.last_read_at)
                : Number.NaN;
              const incomingDeliveredMs = row.last_delivered_at
                ? Date.parse(row.last_delivered_at)
                : Number.NaN;
              setConversations((prev) =>
                prev.map((c) => {
                  if (c.id !== row.conversation_id) return c;
                  const currentReadMs = c.peerLastReadAt
                    ? Date.parse(c.peerLastReadAt)
                    : 0;
                  const currentDeliveredMs = c.peerLastDeliveredAt
                    ? Date.parse(c.peerLastDeliveredAt)
                    : 0;
                  const nextReadAt =
                    Number.isFinite(incomingReadMs) &&
                    incomingReadMs > currentReadMs
                      ? (row.last_read_at ?? c.peerLastReadAt)
                      : c.peerLastReadAt;
                  const nextDeliveredAt =
                    Number.isFinite(incomingDeliveredMs) &&
                    incomingDeliveredMs > currentDeliveredMs
                      ? (row.last_delivered_at ?? c.peerLastDeliveredAt)
                      : c.peerLastDeliveredAt;
                  if (
                    nextReadAt === c.peerLastReadAt &&
                    nextDeliveredAt === c.peerLastDeliveredAt
                  ) {
                    return c;
                  }
                  return {
                    ...c,
                    peerLastReadAt: nextReadAt,
                    peerLastDeliveredAt: nextDeliveredAt,
                  };
                }),
              );
              return;
            }
            void refreshConversations();
          },
        )
        .on(
          'postgres_changes',
          {
            event: '*',
            schema: 'public',
            table: 'user_blocks',
          },
          () => {
            void refreshBlocks();
          },
        )
        .on(
          'postgres_changes',
          {
            event: '*',
            schema: 'public',
            table: 'contacts',
          },
          () => {
            void refreshContacts();
            void refreshConversations();
          },
        )
        .on(
          'postgres_changes',
          {
            event: 'UPDATE',
            schema: 'public',
            table: 'profiles',
          },
          (payload) => {
            const row = payload.new as { id?: string };
            if (!row?.id) return;
            setProfileSyncVersion((prev) => prev + 1);
            if (row.id === initialUser.id) {
              void refreshProfile();
              return;
            }
            if (peerUserIdsRef.current.has(row.id)) {
              void refreshConversations();
              void refreshContacts();
            }
          },
        )
        .on(
          'postgres_changes',
          {
            event: '*',
            schema: 'public',
            table: 'profile_update_events',
          },
          (payload) => {
            const row = (payload.new || payload.old) as { user_id?: string };
            if (!row?.user_id) return;
            setProfileSyncVersion((prev) => prev + 1);
            if (row.user_id === initialUser.id) {
              void refreshProfile();
              return;
            }
            if (peerUserIdsRef.current.has(row.user_id)) {
              void refreshConversations();
              void refreshContacts();
            }
          },
        )
        .on(
          'postgres_changes',
          {
            event: '*',
            schema: 'public',
            table: 'message_reactions',
          },
          (payload) => {
            const newRow = (payload.new ?? {}) as {
              message_id?: string;
              conversation_id?: string;
            };
            const oldRow = (payload.old ?? {}) as {
              message_id?: string;
              conversation_id?: string;
            };
            const messageId = newRow.message_id || oldRow.message_id;
            const convId =
              newRow.conversation_id ||
              oldRow.conversation_id ||
              activeViewRef.current.selectedConversationId;
            if (!messageId || !convId) return;
            emitMessageEvent({
              type: 'REACTION_UPDATE',
              row: {
                id: messageId,
                conversation_id: convId,
                sender_id: '',
                kind: 'text',
                body: null,
                client_nonce: null,
                created_at: new Date().toISOString(),
                edited_at: null,
                deleted_at: null,
              },
            });
          },
        )
        .on(
          'postgres_changes',
          {
            event: '*',
            schema: 'public',
            table: 'conversation_topics',
          },
          () => {
            setSyncVersion((prev) => prev + 1);
          },
        )
        .on(
          'postgres_changes',
          {
            event: 'UPDATE',
            schema: 'public',
            table: 'conversations',
          },
          () => {
            void refreshConversations();
          },
        )
        .on(
          'postgres_changes',
          {
            event: '*',
            schema: 'public',
            table: 'call_sessions',
          },
          (payload) => {
            const row = payload.new as Partial<CallSessionDto> & {
              id?: string;
              caller_id?: string;
              callee_id?: string;
              status?: CallSessionDto['status'];
            };
            if (!row?.id) return;
            if (
              row.caller_id !== initialUser.id &&
              row.callee_id !== initialUser.id
            ) {
              return;
            }
            console.info(
              `[call] realtime call_sessions event=${payload.eventType} callId=${row.id} status=${row.status}`,
            );
            if (row.status === 'ringing' && row.callee_id === initialUser.id) {
              void listCallsApi().then((res) => {
                if (res.ok) {
                  const found = res.data.find((c) => c.id === row.id);
                  if (found && found.status === 'ringing') {
                    console.info(`[call] presenting incoming callId=${found.id}`);
                    setActiveCall(found);
                    if (
                      notificationPrefsRef.current.callsEnabled !== false &&
                      !blockedIdsRef.current.has(found.callerId)
                    ) {
                      if (notificationPrefsRef.current.soundEnabled) {
                        playNotificationTone(true);
                      }
                      if (notificationPrefsRef.current.browserNotificationsEnabled) {
                        const callerName =
                          found.callerProfile?.displayName ||
                          found.callerProfile?.username ||
                          'MUSEY';
                        void showSystemNotification({
                          title: callerName,
                          body: formatText(
                            tNotificationsRef.current.incomingCallAlert,
                            { name: callerName },
                          ),
                          tag: `musey-call-${found.id}`,
                          conversationId: found.conversationId,
                          onOpenConversation: (id) =>
                            selectConversationRef.current(id),
                        });
                      }
                    }
                  }
                }
              });
              return;
            }
            if (activeCallRef.current?.id === row.id) {
              if (
                row.status === 'ended' ||
                row.status === 'declined' ||
                row.status === 'missed' ||
                row.status === 'busy'
              ) {
                console.info(`[call] closing session due to status=${row.status}`);
                setActiveCall(null);
              } else if (row.status === 'active') {
                void listCallsApi().then((res) => {
                  if (res.ok) {
                    const found = res.data.find((c) => c.id === row.id);
                    if (found) setActiveCall(found);
                  }
                });
              }
            }
          },
        );

      userChannel = nextUserChannel;
      nextUserChannel.subscribe((status) => {
        if (cancelled || userChannel !== nextUserChannel) return;
        if (status === 'SUBSCRIBED') {
          reconnectAttempt = 0;
          if (reconnectTimer !== null) {
            window.clearTimeout(reconnectTimer);
            reconnectTimer = null;
          }
          setRealtimeState(
            typeof navigator !== 'undefined' && navigator.onLine === false
              ? 'offline'
              : 'connected',
          );
          if (hasConnectedOnce) {
            triggerCatchUpSync();
          } else {
            void syncActiveCalls();
          }
          hasConnectedOnce = true;
        } else if (
          status === 'CHANNEL_ERROR' ||
          status === 'TIMED_OUT' ||
          status === 'CLOSED'
        ) {
          scheduleReconnect();
        }
      });

      const nextPresenceChannel = supabase.channel(
        REALTIME_CHANNELS.presenceGlobal(),
        {
          config: {
            presence: {
              key: initialUser.id,
            },
          },
        },
      );

      presenceChannel = nextPresenceChannel;
      nextPresenceChannel
        .on('presence', { event: 'sync' }, syncPresenceState)
        .on('presence', { event: 'join' }, syncPresenceState)
        .on('presence', { event: 'leave' }, syncPresenceState)
        .subscribe((status) => {
          if (cancelled || presenceChannel !== nextPresenceChannel) return;
          if (status === 'SUBSCRIBED' && onlineVisibilityRef.current !== 'nobody') {
            void nextPresenceChannel.track({
              user_id: initialUser.id,
              online_at: new Date().toISOString(),
            });
          }
        });
    };

    const handleOnline = () => {
      if (cancelled) return;
      reconnectAttempt = 0;
      if (reconnectTimer !== null) {
        window.clearTimeout(reconnectTimer);
        reconnectTimer = null;
      }
      triggerCatchUpSync();
      void connectRealtime();
    };

    const handleOffline = () => {
      if (cancelled) return;
      setRealtimeState('offline');
    };

    const handleVisibilityChange = () => {
      if (cancelled || document.visibilityState !== 'visible') return;
      void syncSupabaseRealtimeAuth(supabase);
      triggerCatchUpSync();
      if (!userChannel || userChannel.state !== 'joined') {
        void connectRealtime();
      } else if (presenceChannel?.state === 'joined') {
        void presenceChannel.track({
          user_id: initialUser.id,
          online_at: new Date().toISOString(),
        });
      }
    };

    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);
    document.addEventListener('visibilitychange', handleVisibilityChange);

    void connectRealtime();

    return () => {
      cancelled = true;
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('offline', handleOffline);
      document.removeEventListener('visibilitychange', handleVisibilityChange);
      if (reconnectTimer !== null) {
        window.clearTimeout(reconnectTimer);
        reconnectTimer = null;
      }
      void cleanupChannels();
    };
  }, [
    initialUser.id,
    refreshBlocks,
    refreshContacts,
    refreshConversations,
    refreshProfile,
  ]);

  useEffect(() => {
    const cleaned = newChatQuery.trim().replace(/^@+/, '');
    if (!newChatOpen || cleaned.length < 2) {
      return;
    }

    const controller = new AbortController();
    const timer = window.setTimeout(async () => {
      setNewChatSearching(true);
      try {
        const res = await searchUsersApi(cleaned, 12, controller.signal);
        if (res.ok) setNewChatResults(res.data);
        else setNewChatResults([]);
      } catch (err) {
        if (err instanceof DOMException && err.name === 'AbortError') return;
        setNewChatResults([]);
      } finally {
        setNewChatSearching(false);
      }
    }, 280);

    return () => {
      window.clearTimeout(timer);
      controller.abort();
    };
  }, [newChatOpen, newChatQuery]);

  useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent) => {
      if (
        event.key === '/' &&
        !event.metaKey &&
        !event.ctrlKey &&
        !event.altKey
      ) {
        const activeTag = document.activeElement?.tagName;
        if (
          activeTag !== 'INPUT' &&
          activeTag !== 'TEXTAREA' &&
          !newChatOpen &&
          !profileModalUserId
        ) {
          event.preventDefault();
          setMobilePane('list');
          searchInputRef.current?.focus();
        }
      } else if (
        event.key === 'Escape' &&
        inspectorOpen &&
        !newChatOpen &&
        !profileModalUserId
      ) {
        setInspectorOpen(false);
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [inspectorOpen, newChatOpen, profileModalUserId]);

  const handleToggleTheme = useCallback(() => {
    const nextScheme = toggleTwoStateColorScheme();
    setAppearance((prev) => ({
      ...prev,
      themePreset: nextScheme === 'light' ? 'crystal-light' : 'liquid-dark',
    }));
  }, []);

  const handleSelectTheme = useCallback((pref: ThemePreference) => {
    applyColorSchemePreference(pref);
  }, []);

  const handleUpdateAppearance = useCallback((next: AppearanceSettingsDto) => {
    setAppearance(next);
    void updateAppearanceSettingsApi(next);
  }, []);

  const startingCallRef = useRef(false);

  const handleStartCall = useCallback(
    async (
      targetUserId: string,
      hasVideo = false,
      conversationId?: string | null,
    ) => {
      if (startingCallRef.current) {
        console.warn('[call] ignoring duplicate start call while pending');
        return;
      }
      if (blockedIdsRef.current.has(targetUserId)) {
        console.warn(`[call] blocked peer target=${targetUserId}`);
        showToast(t.calls.callPrivacyBlocked, 'error');
        return;
      }

      startingCallRef.current = true;
      setStartingCall(true);
      setCallBannerError(null);
      console.info(
        `[call] start click target=${targetUserId} hasVideo=${hasVideo} conv=${conversationId ?? 'none'}`,
      );

      let effectiveVideo = hasVideo;
      try {
        // Request mic/cam right inside user click gesture; fall back cleanly to recvonly if missing
        const acquired = await acquireCallMediaStreamSafe(hasVideo, 'user');
        effectiveVideo = acquired.videoGranted;
        if (acquired.stream) {
          stashCallMediaStream(acquired.stream);
        }
        if (!acquired.audioGranted) {
          showToast(t.calls.recvOnlyNotice, 'info');
        } else if (hasVideo && !acquired.videoGranted) {
          showToast(t.calls.cameraFallbackNotice, 'info');
        }
      } catch (err) {
        console.warn('[call] prewarm media skipped, continuing recvonly:', err);
        effectiveVideo = false;
        showToast(t.calls.recvOnlyNotice, 'info');
      }

      const controller = new AbortController();
      const timeoutTimer = window.setTimeout(() => controller.abort(), 15_000);
      try {
        const res = await createCallApi(
          {
            targetUserId,
            conversationId: conversationId ?? null,
            hasVideo: effectiveVideo,
          },
          controller.signal,
        );
        if (!res.ok) {
          clearStashedCallStream();
          const msg = controller.signal.aborted
            ? t.calls.callRequestTimeout
            : res.error.code === 'FORBIDDEN'
              ? t.calls.callPrivacyBlocked
              : translateApiError(locale, res.error.code, res.error.message);
          console.error('[call] createCallApi failed:', res.error);
          setCallBannerError(msg);
          showToast(msg, 'error');
          window.setTimeout(() => setCallBannerError(null), 5000);
          return;
        }
        console.info(`[call] session created callId=${res.data.id} status=${res.data.status}`);
        setActiveCall(res.data);
      } catch (err) {
        clearStashedCallStream();
        const msg =
          err instanceof Error && err.message
            ? err.message
            : t.calls.callRequestTimeout;
        console.error('[call] unexpected createCall error:', err);
        setCallBannerError(msg);
        showToast(msg, 'error');
        window.setTimeout(() => setCallBannerError(null), 5000);
      } finally {
        window.clearTimeout(timeoutTimer);
        startingCallRef.current = false;
        setStartingCall(false);
      }
    },
    [locale, showToast, t.calls],
  );

  const handleSelectSection = useCallback(
    (section: NavSection) => {
      setSettingsReturnSection(null);
      setActiveSection(section);
      if (section !== 'chats') {
        setMobilePane('workspace');
      }
      if (section === 'contacts') {
        void refreshContacts();
      }
    },
    [refreshContacts],
  );

  const hasTopModalOverlay = Boolean(
    confirmHeaderDeleteConv ||
      profileModalUserId ||
      commentsPost ||
      manageCommunityOpen ||
      createCommunityMode ||
      newChatOpen ||
      inspectorOpen ||
      activeCall,
  );

  const handleNavigateBack = useCallback(() => {
    if (confirmHeaderDeleteConv) {
      setConfirmHeaderDeleteConv(null);
      return;
    }
    if (profileModalUserId) {
      setProfileModalUserId(null);
      return;
    }
    if (commentsPost) {
      setCommentsPost(null);
      return;
    }
    if (manageCommunityOpen) {
      setManageCommunityOpen(false);
      return;
    }
    if (createCommunityMode) {
      setCreateCommunityMode(null);
      return;
    }
    if (newChatOpen) {
      setNewChatOpen(false);
      return;
    }
    if (inspectorOpen) {
      setInspectorOpen(false);
      return;
    }
    if (activeSection === 'settings' && settingsReturnSection === 'profile') {
      setSettingsReturnSection(null);
      setActiveSection('profile');
      return;
    }
    setMobilePane('list');
  }, [
    activeSection,
    commentsPost,
    confirmHeaderDeleteConv,
    createCommunityMode,
    inspectorOpen,
    manageCommunityOpen,
    newChatOpen,
    profileModalUserId,
    settingsReturnSection,
  ]);

  useEffect(() => {
    navBackHandlerRef.current = handleNavigateBack;
  }, [handleNavigateBack]);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const onPopState = () => {
      if (ignoreNextPopCountRef.current > 0) {
        ignoreNextPopCountRef.current -= 1;
        return;
      }
      poppingFromHistoryRef.current = true;
      pushedNavDepthRef.current = Math.max(0, pushedNavDepthRef.current - 1);
      navBackHandlerRef.current();
    };
    window.addEventListener('popstate', onPopState);
    return () => window.removeEventListener('popstate', onPopState);
  }, []);

  const navDepth =
    (mobilePane === 'workspace' ? 1 : 0) +
    (activeSection === 'settings' && settingsReturnSection === 'profile'
      ? 1
      : 0) +
    (inspectorOpen ? 1 : 0) +
    (profileModalUserId ? 1 : 0) +
    (manageCommunityOpen ? 1 : 0) +
    (commentsPost ? 1 : 0) +
    (newChatOpen ? 1 : 0) +
    (createCommunityMode ? 1 : 0) +
    (confirmHeaderDeleteConv ? 1 : 0);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    if (poppingFromHistoryRef.current) {
      poppingFromHistoryRef.current = false;
      pushedNavDepthRef.current = navDepth;
      return;
    }
    if (navDepth > pushedNavDepthRef.current) {
      for (let d = pushedNavDepthRef.current + 1; d <= navDepth; d += 1) {
        window.history.pushState({ museyDepth: d }, '');
      }
      pushedNavDepthRef.current = navDepth;
    } else if (navDepth < pushedNavDepthRef.current) {
      const delta = pushedNavDepthRef.current - navDepth;
      ignoreNextPopCountRef.current += delta;
      pushedNavDepthRef.current = navDepth;
      window.history.go(-delta);
    }
  }, [navDepth]);

  const workspaceSwipeBack = useSwipeBack({
    enabled: mobilePane === 'workspace' && !hasTopModalOverlay,
    onBack: handleNavigateBack,
  });

  const handleSelectConversation = useCallback((conversationId: string) => {
    setSelectedConversationId(conversationId);
    setActiveSection('chats');
    setMobilePane('workspace');
    setConversations((prev) =>
      prev.map((c) =>
        c.id === conversationId && c.unreadCount > 0
          ? { ...c, unreadCount: 0 }
          : c,
      ),
    );
  }, []);

  useEffect(() => {
    selectConversationRef.current = handleSelectConversation;
  }, [handleSelectConversation]);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const params = new URLSearchParams(window.location.search);
    const convParam = params.get('conv');
    if (convParam && conversationIdsRef.current.has(convParam)) {
      window.setTimeout(() => selectConversationRef.current(convParam), 0);
    }
    if (!('serviceWorker' in navigator)) return;
    const onSwMessage = (event: MessageEvent) => {
      const payload = event.data as {
        type?: string;
        conversationId?: string | null;
      } | null;
      if (
        payload?.type === 'MUSEY_OPEN_CONVERSATION' &&
        payload.conversationId
      ) {
        selectConversationRef.current(payload.conversationId);
      }
    };
    navigator.serviceWorker.addEventListener('message', onSwMessage);
    return () => {
      navigator.serviceWorker.removeEventListener('message', onSwMessage);
    };
  }, []);

  const handleConversationRead = useCallback(
    (conversationId: string, readUntil?: string) => {
      setConversations((prev) =>
        prev.map((c) =>
          c.id === conversationId && c.unreadCount > 0
            ? { ...c, unreadCount: 0 }
            : c,
        ),
      );

      if (readUntil) {
        const lastSent = lastSentReadUntilRef.current.get(conversationId);
        const nextMs = Date.parse(readUntil);
        const lastMs = lastSent ? Date.parse(lastSent) : 0;
        if (lastSent && Number.isFinite(nextMs) && nextMs <= lastMs) {
          return;
        }
        lastSentReadUntilRef.current.set(conversationId, readUntil);
      } else if (lastSentReadUntilRef.current.has(conversationId)) {
        return;
      }

      void markConversationReadApi(conversationId, readUntil).catch(() => {
        // Transient mark-read failure will retry on next message or sync.
      });
    },
    [],
  );

  const handleStartDirectChat = useCallback(
    async (targetUserId: string): Promise<UiActionResult> => {
      try {
        const res = await openDirectConversationApi(targetUserId);
        if (!res.ok) {
          return {
            ok: false,
            error: translateApiError(locale, res.error.code, res.error.message),
          };
        }

        setConversations((prev) => {
          const filtered = prev.filter((c) => c.id !== res.data.id);
          return sortByRecent([res.data, ...filtered]);
        });
        setSelectedConversationId(res.data.id);
        setActiveSection('chats');
        setMobilePane('workspace');
        setSearchQuery('');
        setNewChatOpen(false);
        setNewChatError(null);
        setProfileModalUserId(null);
        return { ok: true };
      } catch {
        return { ok: false, error: t.apiErrors.fallback };
      }
    },
    [locale, t.apiErrors.fallback],
  );

  const handleNewChatSelect = useCallback(
    async (targetUserId: string) => {
      if (openingNewChatUserId) return;
      setOpeningNewChatUserId(targetUserId);
      setNewChatError(null);
      try {
        const result = await handleStartDirectChat(targetUserId);
        if (!result.ok) {
          setNewChatError(result.error);
        }
      } finally {
        setOpeningNewChatUserId(null);
      }
    },
    [handleStartDirectChat, openingNewChatUserId],
  );

  const handleConversationActivity = useCallback(
    (
      conversationId: string,
      preview: string,
      senderId: string,
      createdAt: string,
    ) => {
      setConversations((prev) =>
        sortByRecent(
          prev.map((c) =>
            c.id === conversationId
              ? {
                  ...c,
                  lastMessagePreview: preview.slice(0, 140),
                  lastMessageSenderId: senderId,
                  lastMessageAt: createdAt,
                }
              : c,
          ),
        ),
      );
    },
    [],
  );

  const handleAddContact = useCallback(
    async (contactUserId: string): Promise<UiActionResult> => {
      try {
        const res = await addContactApi(contactUserId);
        if (!res.ok) {
          return {
            ok: false,
            error: translateApiError(locale, res.error.code, res.error.message),
          };
        }
        setContacts((prev) => {
          const without = prev.filter((c) => c.contactUserId !== contactUserId);
          return [res.data, ...without];
        });
        return { ok: true };
      } catch {
        return { ok: false, error: t.apiErrors.fallback };
      }
    },
    [locale, t.apiErrors.fallback],
  );

  const handleRemoveContact = useCallback(
    async (contactUserId: string): Promise<UiActionResult> => {
      const snapshot = contacts;
      setContacts((prev) =>
        prev.filter((c) => c.contactUserId !== contactUserId),
      );
      try {
        const res = await removeContactApi(contactUserId);
        if (!res.ok) {
          setContacts(snapshot);
          return {
            ok: false,
            error: translateApiError(locale, res.error.code, res.error.message),
          };
        }
        return { ok: true };
      } catch {
        setContacts(snapshot);
        return { ok: false, error: t.apiErrors.fallback };
      }
    },
    [contacts, locale, t.apiErrors.fallback],
  );

  const handleToggleContact = useCallback(
    async (
      targetUserId: string,
      currentlyContact: boolean,
    ): Promise<UiActionResult> => {
      return currentlyContact
        ? handleRemoveContact(targetUserId)
        : handleAddContact(targetUserId);
    },
    [handleAddContact, handleRemoveContact],
  );

  const handleLogout = useCallback(async () => {
    await logoutAccount();
    router.replace('/auth/login');
  }, [router]);

  const handleAccountDeleted = useCallback(() => {
    router.replace('/auth/login');
  }, [router]);

  const handleConversationPinnedMessage = useCallback(
    (conversationId: string, pinnedMessageId: string | null) => {
      setConversations((prev) =>
        prev.map((c) =>
          c.id === conversationId
            ? {
                ...c,
                pinnedMessageId,
                pinnedAt: pinnedMessageId ? new Date().toISOString() : null,
              }
            : c,
        ),
      );
    },
    [],
  );

  const handleToggleChatMute = useCallback(
    async (conversationId: string, currentlyMuted: boolean) => {
      const nextMuted = !currentlyMuted;
      setConversations((prev) =>
        prev.map((c) =>
          c.id === conversationId ? { ...c, isMuted: nextMuted } : c,
        ),
      );
      const res = await updateConversationPreferencesApi(conversationId, {
        isMuted: nextMuted,
      });
      if (!res.ok) {
        setConversations((prev) =>
          prev.map((c) =>
            c.id === conversationId ? { ...c, isMuted: currentlyMuted } : c,
          ),
        );
      }
    },
    [],
  );

  const handleToggleChatPin = useCallback(
    async (conversationId: string, currentlyPinned: boolean) => {
      const nextPinned = !currentlyPinned;
      setConversations((prev) =>
        sortByRecent(
          prev.map((c) =>
            c.id === conversationId ? { ...c, isPinned: nextPinned } : c,
          ),
        ),
      );
      const res = await updateConversationPreferencesApi(conversationId, {
        isPinned: nextPinned,
      });
      if (!res.ok) {
        setConversations((prev) =>
          sortByRecent(
            prev.map((c) =>
              c.id === conversationId ? { ...c, isPinned: currentlyPinned } : c,
            ),
          ),
        );
      }
    },
    [],
  );

  const handleToggleChatArchive = useCallback(
    async (conversationId: string, currentlyArchived: boolean) => {
      const nextArchived = !currentlyArchived;
      setConversations((prev) =>
        sortByRecent(
          prev.map((c) =>
            c.id === conversationId
              ? {
                  ...c,
                  isArchived: nextArchived,
                  isPinned: nextArchived ? false : c.isPinned,
                }
              : c,
          ),
        ),
      );
      const res = await updateConversationPreferencesApi(conversationId, {
        isArchived: nextArchived,
        ...(nextArchived ? { isPinned: false } : {}),
      });
      if (!res.ok) {
        setConversations((prev) =>
          sortByRecent(
            prev.map((c) =>
              c.id === conversationId ? { ...c, isArchived: currentlyArchived } : c,
            ),
          ),
        );
        showToast(translateApiError(locale, res.error.code, res.error.message), 'error');
      }
    },
    [locale, showToast],
  );

  const handleMovePinOrder = useCallback(
    async (conversationId: string, direction: 'up' | 'down') => {
      const pinnedList = conversations.filter((c) => c.isPinned && !c.isArchived);
      const idx = pinnedList.findIndex((c) => c.id === conversationId);
      if (idx < 0) return;
      const swapIdx = direction === 'up' ? idx - 1 : idx + 1;
      if (swapIdx < 0 || swapIdx >= pinnedList.length) return;

      const reordered = [...pinnedList];
      const [item] = reordered.splice(idx, 1);
      reordered.splice(swapIdx, 0, item);

      const orderMap = new Map<string, number>();
      reordered.forEach((c, i) => orderMap.set(c.id, i));

      setConversations((prev) =>
        sortByRecent(
          prev.map((c) =>
            orderMap.has(c.id) ? { ...c, pinnedOrder: orderMap.get(c.id)! } : c,
          ),
        ),
      );

      for (const [cid, ord] of orderMap.entries()) {
        void updateConversationPreferencesApi(cid, { pinnedOrder: ord });
      }
    },
    [conversations],
  );

  const handleDeleteConversation = useCallback(
    async (conversationId: string): Promise<UiActionResult> => {
      const res = await leaveCommunityApi(conversationId);
      if (!res.ok) {
        const errMsg = translateApiError(locale, res.error.code, res.error.message);
        showToast(errMsg, 'error');
        return { ok: false, error: errMsg };
      }
      setConversations((prev) => prev.filter((c) => c.id !== conversationId));
      setSelectedConversationId((prev) => {
        if (prev !== conversationId) return prev;
        setMobilePane('list');
        return null;
      });
      return { ok: true };
    },
    [locale, showToast],
  );

  const handleCreateFolder = useCallback(
    async (payload: {
      title: string;
      icon?: string;
      includeTypes?: ConversationType[];
      conversationIds?: string[];
    }): Promise<UiActionResult> => {
      const res = await createChatFolderApi(payload);
      if (!res.ok) {
        const msg = translateApiError(locale, res.error.code, res.error.message);
        showToast(msg, 'error');
        return { ok: false, error: msg };
      }
      setChatFolders((prev) => [...prev, res.data]);
      return { ok: true };
    },
    [locale, showToast],
  );

  const handleUpdateFolder = useCallback(
    async (
      folderId: string,
      patch: {
        title?: string;
        icon?: string;
        includeTypes?: ConversationType[];
        conversationIds?: string[];
      },
    ): Promise<UiActionResult> => {
      const res = await updateChatFolderApi(folderId, patch);
      if (!res.ok) {
        const msg = translateApiError(locale, res.error.code, res.error.message);
        showToast(msg, 'error');
        return { ok: false, error: msg };
      }
      setChatFolders((prev) =>
        prev.map((f) => (f.id === folderId ? res.data : f)),
      );
      return { ok: true };
    },
    [locale, showToast],
  );

  const handleDeleteFolder = useCallback(
    async (folderId: string) => {
      const snapshot = chatFolders;
      setChatFolders((prev) => prev.filter((f) => f.id !== folderId));
      const res = await deleteChatFolderApi(folderId);
      if (!res.ok) {
        setChatFolders(snapshot);
        showToast(translateApiError(locale, res.error.code, res.error.message), 'error');
      }
    },
    [chatFolders, locale, showToast],
  );

  const handleReorderFolders = useCallback(
    async (folderIds: string[]) => {
      const orderMap = new Map(folderIds.map((id, i) => [id, i]));
      setChatFolders((prev) =>
        [...prev]
          .map((f) => ({ ...f, sortOrder: orderMap.get(f.id) ?? f.sortOrder }))
          .sort((a, b) => a.sortOrder - b.sortOrder),
      );
      const res = await reorderChatFoldersApi(folderIds);
      if (res.ok) {
        setChatFolders(res.data);
      }
    },
    [],
  );

  const commitSidebarWidth = useCallback((widthPx: number) => {
    const clamped = Math.min(
      SIDEBAR_MAX_WIDTH,
      Math.max(SIDEBAR_MIN_WIDTH, Math.round(widthPx)),
    );
    setSidebarWidth(clamped);
    try {
      window.localStorage.setItem(SIDEBAR_WIDTH_STORAGE_KEY, String(clamped));
    } catch {
      // Ignore storage write failure.
    }
  }, []);

  const handleToggleBlock = useCallback(
    async (
      targetUserId: string,
      currentlyBlocked: boolean,
    ): Promise<UiActionResult> => {
      try {
        if (currentlyBlocked) {
          const res = await unblockUserApi(targetUserId);
          if (!res.ok) {
            return {
              ok: false,
              error: translateApiError(locale, res.error.code, res.error.message),
            };
          }
          setBlockedUsers((prev) =>
            prev.filter((b) => b.blockedUserId !== targetUserId),
          );
          return { ok: true };
        }
        const res = await blockUserApi(targetUserId);
        if (!res.ok) {
          return {
            ok: false,
            error: translateApiError(locale, res.error.code, res.error.message),
          };
        }
        void refreshBlocks();
        return { ok: true };
      } catch {
        return { ok: false, error: t.apiErrors.fallback };
      }
    },
    [locale, refreshBlocks, t.apiErrors.fallback],
  );

  const handleUnblockUserFromSettings = useCallback(
    async (userId: string) => {
      const res = await unblockUserApi(userId);
      if (res.ok) {
        setBlockedUsers((prev) =>
          prev.filter((b) => b.blockedUserId !== userId),
        );
      }
    },
    [],
  );

  const handleUpdateNotificationPrefs = useCallback(
    async (patch: Partial<NotificationPreferencesDto>) => {
      setNotificationPrefs((prev) => ({ ...prev, ...patch }));
      const res = await updateNotificationPreferencesApi(patch);
      if (res.ok) {
        setNotificationPrefs(res.data);
      }
    },
    [],
  );

  const handleSavePushSubscription = useCallback(
    async (sub: { endpoint: string; p256dh: string; auth: string }) => {
      const res = await savePushSubscriptionApi(sub);
      if (res.ok) {
        setNotificationPrefs((prev) => ({ ...prev, pushEnabled: true }));
      }
    },
    [],
  );

  const activeConversation =
    conversations.find((c) => c.id === selectedConversationId) ?? null;

  const totalUnread = conversations.reduce(
    (sum, item) => sum + (item.unreadCount || 0),
    0,
  );
  const blockedUserIdSet = new Set(blockedUsers.map((b) => b.blockedUserId));

  const activeConversationTitle = activeConversation
    ? activeConversation.peer?.displayName ||
      (activeConversation.title === 'Direct Conversation'
        ? t.chat.directFallbackTitle
        : activeConversation.title)
    : null;

  const sectionTitle =
    activeSection === 'chats' && activeConversationTitle
      ? activeConversationTitle
      : activeSection === 'chats'
        ? t.chat.welcomeTitle
        : activeSection === 'contacts'
          ? t.contacts.title
          : activeSection === 'profile'
            ? t.nav.profile
            : activeSection === 'notifications'
              ? t.notifications.title
              : t.settings.title;

  const isInsideMobileChat =
    mobilePane === 'workspace' && activeSection === 'chats';

  return (
    <div
      style={viewportHeight ? { height: `${viewportHeight}px` } : undefined}
      className="musey-liquid-canvas musey-theme-transition flex h-[100dvh] w-full overflow-hidden text-[var(--musey-text-primary)]"
    >
      <NavRail
        activeSection={activeSection}
        hideOnMobile={isInsideMobileChat}
        onSelectSection={handleSelectSection}
        resolvedTheme={resolvedTheme}
        onToggleTheme={handleToggleTheme}
        displayName={profile?.displayName}
        username={profile?.username}
        avatarUrl={profile?.avatarUrl}
        totalUnread={totalUnread}
        unreadNotifications={0}
      />

      <div
        className={`relative flex min-w-0 flex-1 overflow-hidden ${
          isInsideMobileChat ? 'pb-0' : 'pb-20 md:pb-0'
        }`}
      >
        <ConversationSidebar
          visibleOnMobile={mobilePane === 'list'}
          desktopWidthPx={sidebarWidth}
          activeSection={activeSection}
          currentUserId={initialUser.id}
          conversations={conversations}
          folders={chatFolders}
          typingConvIds={typingByConvId}
          selectedConversationId={selectedConversationId}
          onlineUserIds={onlineUserIds}
          onSelectConversation={handleSelectConversation}
          onStartDirectChat={handleStartDirectChat}
          onTogglePin={handleToggleChatPin}
          onToggleMute={handleToggleChatMute}
          onToggleArchive={handleToggleChatArchive}
          onMovePinOrder={handleMovePinOrder}
          onDeleteConversation={handleDeleteConversation}
          onCreateFolder={handleCreateFolder}
          onUpdateFolder={handleUpdateFolder}
          onDeleteFolder={handleDeleteFolder}
          onReorderFolders={handleReorderFolders}
          searchQuery={searchQuery}
          onSearchChange={setSearchQuery}
          activeFilter={activeFilter}
          onFilterChange={setActiveFilter}
          onOpenNewConversation={() => {
            setNewChatQuery('');
            setNewChatResults([]);
            setNewChatError(null);
            setNewChatOpen(true);
            void refreshContacts();
          }}
          onOpenCreateCommunity={(mode) => {
            setCreateCommunityMode(mode);
            void refreshContacts();
          }}
          onCommunityJoined={(conv) => {
            setConversations((prev) =>
              sortByRecent([
                conv,
                ...prev.filter((item) => item.id !== conv.id),
              ]),
            );
            setActiveSection('chats');
            setSelectedConversationId(conv.id);
            setMobilePane('workspace');
          }}
          onOpenSection={setActiveSection}
          onOpenWorkspaceMobile={() => setMobilePane('workspace')}
          onOpenProfile={setProfileModalUserId}
          unreadNotifications={0}
          searchInputRef={searchInputRef}
          globalPlayback={globalPlayback}
          onJumpToPlayback={() => {
            if (!globalPlayback?.conversationId) return;
            const targetConvId = globalPlayback.conversationId;
            const targetMsgId = globalPlayback.messageId;
            setActiveSection('chats');
            setSelectedConversationId(targetConvId);
            setMobilePane('workspace');
            if (targetMsgId) {
              window.setTimeout(() => {
                window.dispatchEvent(
                  new CustomEvent('musey:scroll-to-message', {
                    detail: {
                      conversationId: targetConvId,
                      messageId: targetMsgId,
                    },
                  }),
                );
              }, 80);
            }
          }}
        />

        <div
          role="separator"
          tabIndex={0}
          aria-orientation="vertical"
          aria-label={t.sidebar.resizeSidebarAria}
          aria-valuemin={SIDEBAR_MIN_WIDTH}
          aria-valuemax={SIDEBAR_MAX_WIDTH}
          aria-valuenow={sidebarWidth}
          onDoubleClick={() => commitSidebarWidth(SIDEBAR_DEFAULT_WIDTH)}
          onKeyDown={(e) => {
            if (e.key === 'ArrowLeft') {
              e.preventDefault();
              commitSidebarWidth(sidebarWidth - 16);
            } else if (e.key === 'ArrowRight') {
              e.preventDefault();
              commitSidebarWidth(sidebarWidth + 16);
            } else if (e.key === 'Home') {
              e.preventDefault();
              commitSidebarWidth(SIDEBAR_MIN_WIDTH);
            } else if (e.key === 'End') {
              e.preventDefault();
              commitSidebarWidth(SIDEBAR_MAX_WIDTH);
            }
          }}
          onPointerDown={(e) => {
            if (e.button !== 0) return;
            e.preventDefault();
            const startX = e.clientX;
            const startWidth = sidebarWidth;
            setResizingSidebar(true);
            const onMove = (moveEvent: PointerEvent) => {
              const delta = moveEvent.clientX - startX;
              const next = Math.min(
                SIDEBAR_MAX_WIDTH,
                Math.max(SIDEBAR_MIN_WIDTH, Math.round(startWidth + delta)),
              );
              setSidebarWidth(next);
            };
            const onUp = (upEvent: PointerEvent) => {
              window.removeEventListener('pointermove', onMove);
              window.removeEventListener('pointerup', onUp);
              window.removeEventListener('pointercancel', onUp);
              setResizingSidebar(false);
              commitSidebarWidth(startWidth + (upEvent.clientX - startX));
            };
            window.addEventListener('pointermove', onMove);
            window.addEventListener('pointerup', onUp);
            window.addEventListener('pointercancel', onUp);
          }}
          title={t.sidebar.resizeSidebarAria}
          className={`hidden w-[5px] shrink-0 cursor-col-resize items-center justify-center transition-colors select-none md:flex ${
            resizingSidebar
              ? 'bg-[var(--tg-accent)]/60'
              : 'bg-transparent hover:bg-[var(--tg-accent)]/35'
          }`}
        />

        {workspaceSwipeBack.dragX > 0 ? (
          <div
            aria-hidden="true"
            style={{
              opacity: Math.max(
                0,
                0.28 * (1 - Math.min(1, workspaceSwipeBack.dragX / 320)),
              ),
            }}
            className="pointer-events-none fixed inset-0 z-10 bg-black md:hidden"
          />
        ) : null}

        <main
          {...workspaceSwipeBack.handlers}
          style={
            workspaceSwipeBack.dragX > 0
              ? {
                  transform: `translate3d(${workspaceSwipeBack.dragX}px, 0, 0)`,
                  transition: workspaceSwipeBack.isDragging ? 'none' : undefined,
                }
              : undefined
          }
          className={`musey-theme-transition fixed inset-0 z-20 flex min-w-0 flex-1 flex-col bg-[var(--musey-bg-canvas)] shadow-[-16px_0_36px_rgba(0,0,0,0.35)] transition-transform duration-300 ease-[cubic-bezier(0.22,1,0.36,1)] md:static md:z-auto md:translate-x-0 md:bg-transparent md:shadow-none ${
            mobilePane === 'workspace'
              ? 'translate-x-0 pointer-events-auto'
              : 'translate-x-full pointer-events-none md:pointer-events-auto'
          }`}
        >
          <header className="tg-header-surface musey-theme-transition flex min-h-14 shrink-0 items-center justify-between gap-2 border-b border-[var(--tg-border)] px-2.5 pt-safe sm:min-h-16 sm:gap-3 sm:px-5">
            <div className="flex min-w-0 items-center gap-1.5 sm:gap-2">
              <button
                type="button"
                onClick={handleNavigateBack}
                aria-label={t.chat.backToConversations}
                className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-full text-[var(--musey-text-secondary)] hover:bg-[var(--musey-bg-hover)] hover:text-[var(--musey-text-primary)] md:hidden"
              >
                <ArrowLeft className="h-5 w-5" aria-hidden="true" />
              </button>

              {activeSection === 'chats' && activeConversation?.peer ? (() => {
                const peer = activeConversation.peer;
                const peerBlocked = blockedUserIdSet.has(peer.id);
                const canSeeOnline = !peerBlocked && peer.onlineAllowed !== false;
                const peerIsOnline = canSeeOnline && onlineUserIds.has(peer.id);
                const isTypingNow =
                  peerTypingConvId === activeConversation.id &&
                  canSeeOnline &&
                  profile?.onlineVisibility !== 'nobody';
                const statusLabel = formatPeerPresenceLabel(
                  peer,
                  peerIsOnline,
                  peerBlocked,
                  nowTickMs,
                  locale,
                  t.chat,
                );
                return (
                  <button
                    type="button"
                    onClick={() => setProfileModalUserId(peer.id)}
                    className="flex min-w-0 items-center gap-2.5 rounded-xl py-1 pr-2 text-left hover:bg-[var(--musey-bg-hover)]"
                  >
                    <UserAvatar
                      name={activeConversation.title}
                      avatarUrl={activeConversation.avatarUrl}
                      size="sm"
                      isOnline={peerIsOnline}
                    />
                    <div className="min-w-0">
                      <h1 className="truncate text-[15px] font-semibold leading-tight tracking-tight text-[var(--musey-text-primary)]">
                        {activeConversationTitle || activeConversation.title}
                      </h1>
                      <p
                        className={`truncate text-[11px] leading-tight ${
                          isTypingNow
                            ? 'font-medium text-[var(--tg-accent)]'
                            : peerIsOnline
                              ? 'font-medium text-[var(--tg-teal)]'
                              : 'text-[var(--tg-text-muted)]'
                        }`}
                      >
                        {isTypingNow ? (
                          <span className="inline-flex items-center gap-1.5">
                            <span className="tg-typing-dots inline-flex items-center gap-0.5" aria-hidden="true">
                              <span />
                              <span />
                              <span />
                            </span>
                            <span>{t.chat.typingIndicator}</span>
                          </span>
                        ) : (
                          statusLabel
                        )}
                      </p>
                    </div>
                  </button>
                );
              })() : activeSection === 'chats' && activeConversation ? (
                <button
                  type="button"
                  onClick={() => setManageCommunityOpen(true)}
                  className="flex min-w-0 items-center gap-2.5 rounded-xl py-1 pr-2 text-left hover:bg-[var(--musey-bg-hover)]"
                >
                  <UserAvatar
                    name={activeConversation.title}
                    avatarUrl={activeConversation.avatarUrl}
                    size="sm"
                  />
                  <div className="min-w-0">
                    <h1 className="flex items-center gap-1.5 truncate text-[15px] font-semibold leading-tight tracking-tight text-[var(--musey-text-primary)]">
                      {activeConversation.type === 'channel' ? (
                        <Megaphone className="h-3.5 w-3.5 shrink-0 text-[var(--musey-accent)]" />
                      ) : (
                        <Users className="h-3.5 w-3.5 shrink-0 text-[var(--musey-accent)]" />
                      )}
                      <span className="truncate">{activeConversation.title}</span>
                    </h1>
                    <p
                      className={`truncate text-[11px] leading-tight ${
                        peerTypingConvId === activeConversation.id
                          ? 'font-medium text-[var(--tg-accent)]'
                          : 'text-[var(--tg-text-muted)]'
                      }`}
                    >
                      {peerTypingConvId === activeConversation.id ? (
                        <span className="inline-flex items-center gap-1.5">
                          <span className="tg-typing-dots inline-flex items-center gap-0.5" aria-hidden="true">
                            <span />
                            <span />
                            <span />
                          </span>
                          <span>{t.chat.typingIndicator}</span>
                        </span>
                      ) : (
                        `${activeConversation.handle ? `@${activeConversation.handle} · ` : ''}${activeConversation.memberCount ?? 0}`
                      )}
                    </p>
                  </div>
                </button>
              ) : (
                <div className="min-w-0">
                  <h1 className="truncate text-sm font-semibold tracking-tight text-[var(--musey-text-primary)] sm:text-base">
                    {sectionTitle}
                  </h1>
                  <div className="flex items-center gap-2 text-xs text-[var(--musey-text-muted)]">
                    <span
                      aria-hidden="true"
                      className="h-1.5 w-1.5 rounded-full bg-[var(--musey-teal)]"
                    />
                    <span className="truncate">
                      {profile ? `@${profile.username}` : initialUser.email}
                    </span>
                  </div>
                </div>
              )}
            </div>

            <div className="flex shrink-0 items-center gap-1 sm:gap-1.5">
              {activeSection === 'chats' && activeConversation?.peer ? (
                <>
                  <button
                    type="button"
                    disabled={startingCall}
                    onClick={() => {
                      if (
                        blockedUserIdSet.has(activeConversation.peer!.id) ||
                        activeConversation.peer!.canCall === false
                      ) {
                        showToast(t.calls.callPrivacyBlocked, 'error');
                        return;
                      }
                      void handleStartCall(
                        activeConversation.peer!.id,
                        false,
                        activeConversation.id,
                      );
                    }}
                    title={t.calls.startVoiceCall}
                    aria-label={t.calls.startVoiceCall}
                    className={`inline-flex h-10 w-10 items-center justify-center rounded-full transition-colors hover:bg-[var(--musey-bg-hover)] hover:text-[var(--musey-teal)] disabled:opacity-45 ${
                      blockedUserIdSet.has(activeConversation.peer.id) ||
                      activeConversation.peer.canCall === false
                        ? 'text-[var(--musey-text-muted)] opacity-55'
                        : 'text-[var(--musey-text-secondary)]'
                    }`}
                  >
                    <Phone className="h-[18px] w-[18px]" aria-hidden="true" />
                  </button>
                  <button
                    type="button"
                    disabled={startingCall}
                    onClick={() => {
                      if (
                        blockedUserIdSet.has(activeConversation.peer!.id) ||
                        activeConversation.peer!.canCall === false
                      ) {
                        showToast(t.calls.callPrivacyBlocked, 'error');
                        return;
                      }
                      void handleStartCall(
                        activeConversation.peer!.id,
                        true,
                        activeConversation.id,
                      );
                    }}
                    title={t.calls.startVideoCall}
                    aria-label={t.calls.startVideoCall}
                    className={`inline-flex h-10 w-10 items-center justify-center rounded-full transition-colors hover:bg-[var(--musey-bg-hover)] hover:text-[var(--musey-accent)] disabled:opacity-45 ${
                      blockedUserIdSet.has(activeConversation.peer.id) ||
                      activeConversation.peer.canCall === false
                        ? 'text-[var(--musey-text-muted)] opacity-55'
                        : 'text-[var(--musey-text-secondary)]'
                    }`}
                  >
                    <Video className="h-[18px] w-[18px]" aria-hidden="true" />
                  </button>
                </>
              ) : null}

              {activeSection === 'chats' && activeConversation ? (
                <button
                  type="button"
                  onClick={(e) => {
                    const rect = e.currentTarget.getBoundingClientRect();
                    setHeaderMenuAnchor({
                      x: rect.right - 216,
                      y: rect.bottom + 6,
                    });
                  }}
                  aria-haspopup="menu"
                  aria-expanded={Boolean(headerMenuAnchor)}
                  aria-label={t.chat.moreActionsAria}
                  title={t.chat.moreActionsAria}
                  className="inline-flex h-10 w-10 items-center justify-center rounded-full text-[var(--musey-text-secondary)] transition-colors hover:bg-[var(--musey-bg-hover)] hover:text-[var(--musey-text-primary)]"
                >
                  <MoreVertical className="h-[18px] w-[18px]" aria-hidden="true" />
                </button>
              ) : null}

              {activeSection !== 'chats' || !activeConversation ? (
                <button
                  type="button"
                  onClick={handleToggleTheme}
                  aria-label={
                    resolvedTheme === 'dark'
                      ? t.common.switchToLight
                      : t.common.switchToDark
                  }
                  className="inline-flex h-9 w-9 items-center justify-center rounded-full text-[var(--musey-text-secondary)] hover:bg-[var(--musey-bg-hover)] hover:text-[var(--musey-text-primary)] md:hidden"
                >
                  {resolvedTheme === 'dark' ? (
                    <Sun className="h-4 w-4" aria-hidden="true" />
                  ) : (
                    <Moon className="h-4 w-4" aria-hidden="true" />
                  )}
                </button>
              ) : null}

              {!(activeSection === 'chats' && activeConversation) ? (
                <button
                  type="button"
                  onClick={() => setInspectorOpen((prev) => !prev)}
                  aria-expanded={inspectorOpen}
                  aria-label={t.nav.toggleInspector}
                  className={`inline-flex h-9 items-center gap-2 rounded-full px-2.5 text-xs font-medium transition-colors sm:px-3 ${
                    inspectorOpen
                      ? 'bg-[var(--musey-accent-soft)] text-[var(--musey-accent)]'
                      : 'text-[var(--musey-text-secondary)] hover:bg-[var(--musey-bg-hover)] hover:text-[var(--musey-text-primary)]'
                  }`}
                >
                  <PanelRight className="h-4 w-4" aria-hidden="true" />
                  <span className="hidden lg:inline">{t.nav.inspector}</span>
                </button>
              ) : null}
            </div>
          </header>

          {callBannerError ? (
            <div
              role="alert"
              className="mx-4 mt-2 rounded-2xl border border-[var(--musey-danger)] bg-[var(--musey-danger-soft)] px-4 py-2 text-xs font-medium text-[var(--musey-danger)]"
            >
              {callBannerError}
            </div>
          ) : null}

          {activeSection === 'profile' ? (
            <div className="musey-scroll flex-1">
              <ProfileWorkspace
                user={initialUser}
                profile={profile}
                onProfileUpdated={setProfile}
                onOpenPrivacySettings={() => {
                  setSettingsReturnSection('profile');
                  setSettingsTab('privacy');
                  setActiveSection('settings');
                }}
              />
            </div>
          ) : null}

          {activeSection === 'settings' ? (
            <div className="musey-scroll flex-1">
              <SettingsWorkspace
                themePreference={themePreference}
                systemTheme={systemTheme}
                onSelectTheme={handleSelectTheme}
                appearance={appearance}
                onUpdateAppearance={handleUpdateAppearance}
                initialTab={settingsTab}
                health={health}
                user={initialUser}
                profile={profile}
                blockedUsers={blockedUsers}
                onUnblockUser={handleUnblockUserFromSettings}
                onAccountDeleted={handleAccountDeleted}
                onProfileUpdated={setProfile}
                onLogout={handleLogout}
              />
            </div>
          ) : null}

          {activeSection === 'contacts' ? (
            <div className="musey-scroll flex-1">
              <ContactsWorkspace
                contacts={contacts}
                contactsLoading={contactsLoading}
                contactsError={contactsError}
                onlineUserIds={onlineUserIds}
                onAddContact={handleAddContact}
                onRemoveContact={handleRemoveContact}
                onOpenChat={handleStartDirectChat}
                onOpenProfile={setProfileModalUserId}
                onSelectConversation={handleSelectConversation}
                onCommunityJoined={(conv) => {
                  setConversations((prev) =>
                    sortByRecent([
                      conv,
                      ...prev.filter((item) => item.id !== conv.id),
                    ]),
                  );
                  setActiveSection('chats');
                  setSelectedConversationId(conv.id);
                  setMobilePane('workspace');
                }}
              />
            </div>
          ) : null}

          {activeSection === 'notifications' ? (
            <div className="musey-scroll flex-1">
              <NotificationsWorkspace
                preferences={notificationPrefs}
                onUpdatePreferences={handleUpdateNotificationPrefs}
                onSavePushSubscription={handleSavePushSubscription}
              />
            </div>
          ) : null}

          {activeSection === 'chats' ? (
            activeConversation ? (
              <ChatThreadPanel
                key={activeConversation.id}
                conversation={activeConversation}
                conversations={conversations}
                contacts={contacts}
                appearance={appearance}
                currentUserId={initialUser.id}
                realtimeState={realtimeState}
                isPeerOnline={Boolean(
                  activeConversation.peer &&
                    !blockedUserIdSet.has(activeConversation.peer.id) &&
                    activeConversation.peer.onlineAllowed !== false &&
                    onlineUserIds.has(activeConversation.peer.id),
                )}
                syncVersion={syncVersion}
                subscribeToMessages={subscribeToMessages}
                onConversationActivity={handleConversationActivity}
                onConversationRead={handleConversationRead}
                onConversationPinnedMessage={handleConversationPinnedMessage}
                onOpenComments={(post) => setCommentsPost(post)}
                onOpenProfile={setProfileModalUserId}
                onSelectConversation={handleSelectConversation}
                onCommunityJoined={(conv) => {
                  setConversations((prev) =>
                    sortByRecent([
                      conv,
                      ...prev.filter((item) => item.id !== conv.id),
                    ]),
                  );
                  setActiveSection('chats');
                  setSelectedConversationId(conv.id);
                  setMobilePane('workspace');
                }}
                onPeerTypingChange={(isTyping) => {
                  const conv = activeConversation;
                  const peerBlocked = conv.peer
                    ? blockedUserIdSet.has(conv.peer.id)
                    : false;
                  const peerHidesOnline = conv.peer?.onlineAllowed === false;
                  const canShowTyping =
                    !peerBlocked &&
                    !peerHidesOnline &&
                    profile?.onlineVisibility !== 'nobody';
                  const allowedTyping = Boolean(isTyping && canShowTyping);
                  setPeerTypingConvId(allowedTyping ? conv.id : null);
                  setTypingByConvId((prev) => {
                    if (Boolean(prev[conv.id]) === allowedTyping) return prev;
                    const next = { ...prev };
                    if (allowedTyping) next[conv.id] = true;
                    else delete next[conv.id];
                    return next;
                  });
                }}
                onVideoNoteStart={(onRecorded) =>
                  setVideoNoteSession({
                    conversationId: activeConversation.id,
                    locked: false,
                    dragCancelRatio: 0,
                    dragLockRatio: 0,
                    autoSendRequested: false,
                    onRecorded,
                  })
                }
                onVideoNoteGesture={(cancelRatio, lockRatio, shouldLock) =>
                  setVideoNoteSession((prev) =>
                    prev
                      ? {
                          ...prev,
                          dragCancelRatio: cancelRatio,
                          dragLockRatio: lockRatio,
                          locked: prev.locked || shouldLock,
                        }
                      : null,
                  )
                }
                onVideoNoteRelease={(canceled) =>
                  setVideoNoteSession((prev) => {
                    if (!prev) return null;
                    if (canceled) return null;
                    if (prev.locked) return prev;
                    return { ...prev, autoSendRequested: true };
                  })
                }
                onGlobalPlaybackChange={setGlobalPlayback}
              />
            ) : (
              <div className="musey-scroll flex flex-1 flex-col items-center justify-center p-6">
                <div className="w-full max-w-xl rounded-3xl border border-[var(--musey-border)] bg-[var(--musey-bg-surface)] p-6 shadow-sm sm:p-8">
                  <div className="flex flex-col items-center text-center">
                    <MuseyLogo decorative className="h-14 w-14" />
                    <span className="mt-4 inline-flex items-center gap-1.5 rounded-full border border-[var(--musey-border-strong)] bg-[var(--musey-bg-elevated)] px-3 py-1 font-mono text-[11px] font-medium text-[var(--musey-teal)]">
                      <span
                        aria-hidden="true"
                        className="h-1.5 w-1.5 rounded-full bg-[var(--musey-teal)]"
                      />
                      {t.chat.welcomeBadgePrefix} ·{' '}
                      {profile ? `@${profile.username}` : initialUser.email}
                    </span>
                    <h2 className="mt-4 text-xl font-bold tracking-tight text-[var(--musey-text-primary)] sm:text-2xl">
                      {t.chat.welcomeHeadline}
                    </h2>
                    <p className="mt-2 max-w-[46ch] text-sm leading-relaxed text-[var(--musey-text-secondary)]">
                      {t.chat.welcomeDescription}
                    </p>
                  </div>

                  <div className="mt-6 grid gap-3 sm:grid-cols-3">
                    <div className="rounded-2xl border border-[var(--musey-border)] bg-[var(--musey-bg-elevated)] p-3.5">
                      <Shield
                        className="h-4 w-4 text-[var(--musey-accent)]"
                        aria-hidden="true"
                      />
                      <h3 className="mt-2 text-xs font-semibold text-[var(--musey-text-primary)]">
                        {t.chat.welcomeCardSecurityTitle}
                      </h3>
                      <p className="mt-1 text-xs text-[var(--musey-text-secondary)]">
                        {t.chat.welcomeCardSecurityDesc}
                      </p>
                    </div>
                    <div className="rounded-2xl border border-[var(--musey-border)] bg-[var(--musey-bg-elevated)] p-3.5">
                      <Smartphone
                        className="h-4 w-4 text-[var(--musey-teal)]"
                        aria-hidden="true"
                      />
                      <h3 className="mt-2 text-xs font-semibold text-[var(--musey-text-primary)]">
                        {t.chat.welcomeCardContractsTitle}
                      </h3>
                      <p className="mt-1 text-xs text-[var(--musey-text-secondary)]">
                        {t.chat.welcomeCardContractsDesc}
                      </p>
                    </div>
                    <div className="rounded-2xl border border-[var(--musey-border)] bg-[var(--musey-bg-elevated)] p-3.5">
                      <Zap
                        className="h-4 w-4 text-[var(--musey-amber)]"
                        aria-hidden="true"
                      />
                      <h3 className="mt-2 text-xs font-semibold text-[var(--musey-text-primary)]">
                        {t.chat.welcomeCardRealtimeTitle}
                      </h3>
                      <p className="mt-1 text-xs text-[var(--musey-text-secondary)]">
                        {t.chat.welcomeCardRealtimeDesc}
                      </p>
                    </div>
                  </div>

                  <div className="mt-6 flex flex-wrap items-center justify-center gap-3">
                    <button
                      type="button"
                      onClick={() => handleSelectSection('contacts')}
                      className="inline-flex h-10 items-center justify-center rounded-xl bg-[var(--musey-accent)] px-4 text-sm font-semibold text-white hover:bg-[var(--musey-accent-hover)]"
                    >
                      {t.chat.openContactsBtn}
                    </button>
                    <button
                      type="button"
                      onClick={() => handleSelectSection('settings')}
                      className="inline-flex h-10 items-center justify-center rounded-xl border border-[var(--musey-border-strong)] bg-[var(--musey-bg-elevated)] px-4 text-sm font-medium text-[var(--musey-text-primary)] hover:bg-[var(--musey-bg-hover)]"
                    >
                      {t.chat.openSettingsBtn}
                    </button>
                  </div>
                </div>
              </div>
            )
          ) : null}
        </main>

        <InspectorDrawer
          open={inspectorOpen}
          onClose={() => setInspectorOpen(false)}
          health={health}
          stages={stages}
        />
      </div>

      <ModalDialog
        open={newChatOpen}
        onClose={() => {
          setNewChatOpen(false);
          setNewChatError(null);
        }}
        title={t.newChatModal.title}
        subtitle={t.newChatModal.subtitle}
        closeLabel={t.common.close}
      >
        <div className="space-y-4">
          {newChatError ? (
            <div
              role="alert"
              className="rounded-xl border border-[var(--musey-danger)] bg-[var(--musey-danger-soft)] px-3 py-2.5 text-xs font-medium text-[var(--musey-danger)]"
            >
              {newChatError}
            </div>
          ) : null}

          <div className="relative flex items-center">
            <label htmlFor={modalSearchId} className="visually-hidden">
              {t.newChatModal.searchPlaceholder}
            </label>
            <Search
              className="pointer-events-none absolute left-3 h-4 w-4 text-[var(--musey-text-muted)]"
              aria-hidden="true"
            />
            <input
              id={modalSearchId}
              type="search"
              autoFocus
              value={newChatQuery}
              onChange={(e) => {
                const val = e.target.value;
                setNewChatQuery(val);
                if (val.trim().replace(/^@+/, '').length < 2) {
                  setNewChatResults([]);
                }
              }}
              placeholder={t.newChatModal.searchPlaceholder}
              autoComplete="off"
              spellCheck={false}
              className="musey-input w-full rounded-xl border border-[var(--musey-border-strong)] bg-[var(--musey-bg-elevated)] pr-9 pl-9 text-sm text-[var(--musey-text-primary)] placeholder:text-[var(--musey-text-muted)] focus:border-[var(--musey-accent)]"
            />
            {newChatSearching ? (
              <Loader2
                className="absolute right-3 h-4 w-4 animate-spin text-[var(--musey-accent)]"
                aria-hidden="true"
              />
            ) : null}
          </div>

          {newChatQuery.trim().replace(/^@+/, '').length >= 2 ? (
            <div className="space-y-2">
              <p className="text-[11px] font-semibold tracking-wide text-[var(--musey-text-muted)] uppercase">
                {t.newChatModal.resultsHeading}
              </p>
              {!newChatSearching && newChatResults.length === 0 ? (
                <p className="py-3 text-center text-xs text-[var(--musey-text-muted)]">
                  {t.newChatModal.noResults}
                </p>
              ) : (
                <ul className="space-y-1.5">
                  {newChatResults.map((person) => (
                    <li key={person.id}>
                      <button
                        type="button"
                        disabled={Boolean(openingNewChatUserId)}
                        onClick={() => void handleNewChatSelect(person.id)}
                        className="flex w-full items-center justify-between gap-3 rounded-xl border border-[var(--musey-border)] bg-[var(--musey-bg-elevated)] p-2.5 text-left hover:border-[var(--musey-accent)] disabled:opacity-60"
                      >
                        <div className="flex min-w-0 items-center gap-2.5">
                          <UserAvatar
                            name={person.displayName}
                            avatarUrl={person.avatarUrl}
                            size="sm"
                            isOnline={onlineUserIds.has(person.id)}
                          />
                          <div className="min-w-0">
                            <p className="truncate text-sm font-semibold text-[var(--musey-text-primary)]">
                              {person.displayName}
                            </p>
                            <p className="truncate font-mono text-xs text-[var(--musey-accent)]">
                              @{person.username}
                            </p>
                          </div>
                        </div>
                        <span className="inline-flex items-center gap-1 rounded-lg bg-[var(--musey-accent)] px-2.5 py-1.5 text-xs font-semibold text-white">
                          {openingNewChatUserId === person.id ? (
                            <Loader2
                              className="h-3.5 w-3.5 animate-spin"
                              aria-hidden="true"
                            />
                          ) : (
                            <MessageSquare
                              className="h-3.5 w-3.5"
                              aria-hidden="true"
                            />
                          )}
                          {t.newChatModal.startChat}
                        </span>
                      </button>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          ) : (
            <div className="space-y-2">
              <p className="text-xs text-[var(--musey-text-muted)]">
                {t.newChatModal.typeToSearch}
              </p>
              {contacts.length > 0 ? (
                <div className="space-y-2 pt-2">
                  <p className="text-[11px] font-semibold tracking-wide text-[var(--musey-text-muted)] uppercase">
                    {t.newChatModal.contactsHeading}
                  </p>
                  <ul className="space-y-1.5">
                    {contacts.map((contact) => (
                      <li key={contact.contactUserId}>
                        <button
                          type="button"
                          disabled={Boolean(openingNewChatUserId)}
                          onClick={() =>
                            void handleNewChatSelect(contact.contactUserId)
                          }
                          className="flex w-full items-center justify-between gap-3 rounded-xl border border-[var(--musey-border)] bg-[var(--musey-bg-elevated)] p-2.5 text-left hover:border-[var(--musey-accent)] disabled:opacity-60"
                        >
                          <div className="flex min-w-0 items-center gap-2.5">
                            <UserAvatar
                              name={contact.user.displayName}
                              avatarUrl={contact.user.avatarUrl}
                              size="sm"
                              isOnline={onlineUserIds.has(contact.contactUserId)}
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
                          <span className="inline-flex items-center gap-1 rounded-lg bg-[var(--musey-accent-soft)] px-2.5 py-1.5 text-xs font-semibold text-[var(--musey-accent)]">
                            <MessageSquare
                              className="h-3.5 w-3.5"
                              aria-hidden="true"
                            />
                            {t.newChatModal.startChat}
                          </span>
                        </button>
                      </li>
                    ))}
                  </ul>
                </div>
              ) : null}
            </div>
          )}
        </div>
      </ModalDialog>

      <UserProfileModal
        userId={profileModalUserId}
        currentUserId={initialUser.id}
        isOnline={Boolean(
          profileModalUserId && onlineUserIds.has(profileModalUserId),
        )}
        isBlocked={Boolean(
          profileModalUserId && blockedUserIdSet.has(profileModalUserId),
        )}
        isContactOverride={
          profileModalUserId
            ? contacts.some((c) => c.contactUserId === profileModalUserId)
            : undefined
        }
        directConversationId={
          profileModalUserId
            ? (conversations.find(
                (c) => c.type === 'direct' && c.peer?.id === profileModalUserId,
              )?.id ?? null)
            : null
        }
        isMuted={Boolean(
          profileModalUserId &&
            conversations.find(
              (c) => c.type === 'direct' && c.peer?.id === profileModalUserId,
            )?.isMuted,
        )}
        refreshVersion={profileSyncVersion}
        onClose={() => setProfileModalUserId(null)}
        onStartChat={handleStartDirectChat}
        onStartCall={(targetId, hasVideo) =>
          void handleStartCall(targetId, hasVideo)
        }
        onToggleContact={handleToggleContact}
        onToggleBlock={handleToggleBlock}
        onToggleMuteConversation={handleToggleChatMute}
      />

      {activeCall ? (
        <CallOverlay
          key={activeCall.id}
          call={activeCall}
          currentUserId={initialUser.id}
          onCallUpdated={(updated) => setActiveCall(updated)}
          onClose={() => setActiveCall(null)}
        />
      ) : null}

      {videoNoteSession ? (
        <VideoNoteRecorder
          locked={videoNoteSession.locked}
          dragCancelRatio={videoNoteSession.dragCancelRatio}
          dragLockRatio={videoNoteSession.dragLockRatio}
          autoSendRequested={videoNoteSession.autoSendRequested}
          onRecorded={(file, durMs) => {
            const cb = videoNoteSession.onRecorded;
            setVideoNoteSession(null);
            cb(file, durMs);
          }}
          onCancel={() => setVideoNoteSession(null)}
        />
      ) : null}

      {createCommunityMode ? (
        <CreateCommunityModal
          key={createCommunityMode}
          open={Boolean(createCommunityMode)}
          initialMode={createCommunityMode}
          contacts={contacts}
          onClose={() => setCreateCommunityMode(null)}
          onSuccess={(conv) => {
            setConversations((prev) =>
              sortByRecent([
                conv,
                ...prev.filter((item) => item.id !== conv.id),
              ]),
            );
            setActiveSection('chats');
            setSelectedConversationId(conv.id);
            setMobilePane('workspace');
          }}
        />
      ) : null}

      {manageCommunityOpen &&
      activeConversation &&
      activeConversation.type !== 'direct' ? (
        <CommunityManageModal
          open={manageCommunityOpen}
          conversation={activeConversation}
          allConversations={conversations}
          contacts={contacts}
          currentUserId={initialUser.id}
          onClose={() => setManageCommunityOpen(false)}
          onRefresh={refreshConversations}
          onLeftConversation={(leftId) => {
            setManageCommunityOpen(false);
            setConversations((prev) => prev.filter((item) => item.id !== leftId));
            setSelectedConversationId((prev) => (prev === leftId ? null : prev));
          }}
        />
      ) : null}

      {commentsPost && activeConversation?.linkedDiscussionGroupId ? (
        <ChannelCommentsModal
          open={Boolean(commentsPost)}
          channelPost={commentsPost}
          discussionGroupId={activeConversation.linkedDiscussionGroupId}
          onClose={() => setCommentsPost(null)}
          onCommentAdded={() => setSyncVersion((prev) => prev + 1)}
        />
      ) : null}

      {activeSection === 'chats' && activeConversation ? (() => {
        const isDirect = Boolean(activeConversation.peer);
        const peerId = activeConversation.peer?.id ?? null;
        const peerIsBlocked = peerId ? blockedUserIdSet.has(peerId) : false;
        const headerItems: TgContextMenuItem[] = [
          {
            id: 'search-chat',
            label: t.chat.searchInChat,
            icon: Search,
            onSelect: () => {
              window.dispatchEvent(
                new CustomEvent('musey:toggle-chat-search', {
                  detail: activeConversation.id,
                }),
              );
            },
          },
          {
            id: 'pin-chat',
            label: activeConversation.isPinned ? t.chat.unpinChat : t.chat.pinChat,
            icon: activeConversation.isPinned ? PinOff : Pin,
            onSelect: () =>
              void handleToggleChatPin(
                activeConversation.id,
                Boolean(activeConversation.isPinned),
              ),
          },
          {
            id: 'mute-chat',
            label: activeConversation.isMuted ? t.chat.unmuteChat : t.chat.muteChat,
            icon: activeConversation.isMuted ? Bell : BellOff,
            onSelect: () =>
              void handleToggleChatMute(
                activeConversation.id,
                Boolean(activeConversation.isMuted),
              ),
          },
          {
            id: 'archive-chat',
            label: activeConversation.isArchived
              ? t.sidebar.unarchiveChatsAction
              : t.sidebar.archiveChatsAction,
            icon: activeConversation.isArchived ? ArchiveRestore : Archive,
            onSelect: () =>
              void handleToggleChatArchive(
                activeConversation.id,
                Boolean(activeConversation.isArchived),
              ),
          },
          ...(isDirect && peerId
            ? [
                {
                  id: 'view-profile',
                  label: t.chat.viewProfile,
                  icon: User,
                  onSelect: () => setProfileModalUserId(peerId),
                },
              ]
            : [
                {
                  id: 'community-info',
                  label: t.community.infoTab,
                  icon: Settings,
                  onSelect: () => setManageCommunityOpen(true),
                },
              ]),
          {
            id: 'toggle-inspector',
            label: t.nav.inspector,
            icon: PanelRight,
            onSelect: () => setInspectorOpen((prev) => !prev),
          },
          ...(isDirect && peerId
            ? [
                {
                  id: 'toggle-block',
                  label: peerIsBlocked
                    ? t.profileModal.unblockUser
                    : t.profileModal.blockUser,
                  icon: Ban,
                  danger: !peerIsBlocked,
                  onSelect: () => void handleToggleBlock(peerId, peerIsBlocked),
                },
              ]
            : []),
          {
            id: 'delete-chat',
            label: t.sidebar.deleteChatAction,
            icon: Trash2,
            danger: true,
            onSelect: () => setConfirmHeaderDeleteConv(activeConversation),
          },
        ];

        return (
          <TgContextMenu
            open={Boolean(headerMenuAnchor)}
            anchor={headerMenuAnchor}
            items={headerItems}
            onClose={() => setHeaderMenuAnchor(null)}
            ariaLabel={t.chat.moreActionsAria}
          />
        );
      })() : null}

      <ModalDialog
        open={Boolean(confirmHeaderDeleteConv)}
        onClose={() => setConfirmHeaderDeleteConv(null)}
        title={t.sidebar.deleteChatConfirmTitle}
        closeLabel={t.common.close}
      >
        {confirmHeaderDeleteConv ? (
          <div className="space-y-4">
            <p className="text-sm text-[var(--tg-text-secondary)]">
              {confirmHeaderDeleteConv.type === 'direct'
                ? t.sidebar.deleteChatConfirmDesc
                : formatText(t.sidebar.leaveCommunityConfirmDesc, {
                    title: confirmHeaderDeleteConv.title,
                  })}
            </p>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setConfirmHeaderDeleteConv(null)}
                className="inline-flex h-9 items-center rounded-xl border border-[var(--tg-border-strong)] bg-[var(--tg-bg-elevated)] px-3.5 text-xs font-medium text-[var(--tg-text-primary)] hover:bg-[var(--tg-bg-hover)]"
              >
                {t.common.cancel}
              </button>
              <button
                type="button"
                disabled={headerDeleteBusy}
                onClick={async () => {
                  const target = confirmHeaderDeleteConv;
                  if (!target || headerDeleteBusy) return;
                  setHeaderDeleteBusy(true);
                  try {
                    const res = await handleDeleteConversation(target.id);
                    if (res.ok) {
                      setConfirmHeaderDeleteConv(null);
                      setMobilePane('list');
                    } else if (res.error) {
                      showToast(res.error, 'error');
                    }
                  } finally {
                    setHeaderDeleteBusy(false);
                  }
                }}
                className="inline-flex h-9 items-center gap-1.5 rounded-xl bg-[var(--tg-danger)] px-3.5 text-xs font-semibold text-white hover:opacity-90 disabled:opacity-60"
              >
                {headerDeleteBusy ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                ) : null}
                <span>{t.sidebar.deleteChatAction}</span>
              </button>
            </div>
          </div>
        ) : null}
      </ModalDialog>
    </div>
  );
}

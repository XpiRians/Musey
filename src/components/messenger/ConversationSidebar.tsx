'use client';

import { useEffect, useId, useMemo, useRef, useState } from 'react';
import {
  Archive,
  ArchiveRestore,
  ArrowDown,
  ArrowLeft,
  ArrowUp,
  Bell,
  BellOff,
  Check,
  CheckCheck,
  FolderCog,
  Link2,
  Loader2,
  Megaphone,
  MessageSquare,
  MessageSquarePlus,
  Pin,
  PinOff,
  Search,
  Sparkles,
  Trash2,
  User,
  Users,
  X,
} from 'lucide-react';
import type {
  ChatFolderDto,
  ConversationSummary,
  ConversationType,
  PublicConversationSearchResult,
  PublicUserSummary,
} from '@/contracts';
import {
  joinCommunityApi,
  searchPublicCommunitiesApi,
  searchUsersApi,
} from '@/client/api-client';
import { formatText } from '@/i18n';
import { useI18n } from '@/i18n/I18nProvider';
import { MuseyLogo } from '@/components/brand/MuseyLogo';
import { ModalDialog } from '@/components/common/ModalDialog';
import { TgContextMenu, type TgContextMenuItem } from '@/components/common/TgContextMenu';
import { UserAvatar } from '@/components/common/UserAvatar';
import { ChatFoldersModal } from './ChatFoldersModal';
import { GlobalMediaBar } from './GlobalMediaBar';
import type { ActiveVoicePlaybackControl } from './VoiceMessagePlayer';
import type { ConversationFilter, NavSection, UiActionResult } from './types';

interface ConversationSidebarProps {
  visibleOnMobile: boolean;
  desktopWidthPx?: number;
  activeSection: NavSection;
  currentUserId: string;
  conversations: ConversationSummary[];
  folders?: ChatFolderDto[];
  typingConvIds?: Record<string, boolean>;
  selectedConversationId: string | null;
  onlineUserIds: Set<string>;
  onSelectConversation: (conversationId: string) => void;
  onStartDirectChat: (targetUserId: string) => Promise<UiActionResult>;
  onTogglePin?: (conversationId: string, currentlyPinned: boolean) => void;
  onToggleMute?: (conversationId: string, currentlyMuted: boolean) => void;
  onToggleArchive?: (conversationId: string, currentlyArchived: boolean) => void;
  onMovePinOrder?: (conversationId: string, direction: 'up' | 'down') => void;
  onDeleteConversation?: (conversationId: string) => Promise<UiActionResult>;
  onCreateFolder?: (payload: {
    title: string;
    icon?: string;
    includeTypes?: ConversationType[];
    conversationIds?: string[];
  }) => Promise<UiActionResult>;
  onUpdateFolder?: (
    folderId: string,
    patch: {
      title?: string;
      icon?: string;
      includeTypes?: ConversationType[];
      conversationIds?: string[];
    },
  ) => Promise<UiActionResult>;
  onDeleteFolder?: (folderId: string) => Promise<void>;
  onReorderFolders?: (folderIds: string[]) => Promise<void>;
  searchQuery: string;
  onSearchChange: (value: string) => void;
  activeFilter: ConversationFilter;
  onFilterChange: (filter: ConversationFilter) => void;
  onOpenNewConversation: () => void;
  onOpenCreateCommunity?: (mode: 'group' | 'channel' | 'invite') => void;
  onCommunityJoined?: (conversation: ConversationSummary) => void;
  onOpenSection: (section: NavSection) => void;
  onOpenWorkspaceMobile: () => void;
  onOpenProfile?: (userId: string) => void;
  unreadNotifications?: number;
  searchInputRef: React.RefObject<HTMLInputElement | null>;
  globalPlayback?: ActiveVoicePlaybackControl | null;
  onJumpToPlayback?: () => void;
}

const ROW_HEIGHT = 70;
const OVERSCAN_ROWS = 6;
const SWIPE_TRAY_WIDTH = 208;

function formatChatTime(iso: string | null, locale: 'en' | 'ru'): string {
  if (!iso) return '';
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '';

  const now = new Date();
  const sameDay = date.toDateString() === now.toDateString();
  const tag = locale === 'ru' ? 'ru-RU' : 'en-US';

  if (sameDay) {
    return new Intl.DateTimeFormat(tag, {
      hour: '2-digit',
      minute: '2-digit',
    }).format(date);
  }

  return new Intl.DateTimeFormat(tag, {
    day: '2-digit',
    month: '2-digit',
  }).format(date);
}

export function ConversationSidebar({
  visibleOnMobile,
  desktopWidthPx = 352,
  activeSection,
  currentUserId,
  conversations,
  folders = [],
  typingConvIds = {},
  selectedConversationId,
  onlineUserIds,
  onSelectConversation,
  onStartDirectChat,
  onTogglePin,
  onToggleMute,
  onToggleArchive,
  onMovePinOrder,
  onDeleteConversation,
  onCreateFolder,
  onUpdateFolder,
  onDeleteFolder,
  onReorderFolders,
  searchQuery,
  onSearchChange,
  activeFilter,
  onFilterChange,
  onOpenNewConversation,
  onOpenCreateCommunity,
  onCommunityJoined,
  onOpenSection,
  onOpenWorkspaceMobile,
  onOpenProfile,
  unreadNotifications = 0,
  searchInputRef,
  globalPlayback = null,
  onJumpToPlayback,
}: ConversationSidebarProps) {
  const { locale, t } = useI18n();
  const searchInputId = useId();
  const listScrollRef = useRef<HTMLDivElement>(null);
  const scrollPosByTabRef = useRef<Map<string, number>>(new Map());

  const [createMenuOpen, setCreateMenuOpen] = useState(false);
  const [foldersModalOpen, setFoldersModalOpen] = useState(false);
  const [activeFolderId, setActiveFolderId] = useState<string | null>(null);
  const [archiveViewOpen, setArchiveViewOpen] = useState(false);

  const [scrollTop, setScrollTop] = useState(0);
  const [viewportHeight, setViewportHeight] = useState(560);

  const [swipeOpenConvId, setSwipeOpenConvId] = useState<string | null>(null);
  const [swipeDragState, setSwipeDragState] = useState<{
    convId: string;
    offsetX: number;
  } | null>(null);
  const swipeTouchRef = useRef<{
    convId: string;
    startX: number;
    startY: number;
    baseOffset: number;
    axis: 'x' | 'y' | null;
  } | null>(null);

  const swipeContextKey = `${selectedConversationId ?? ''}:${activeFolderId ?? ''}:${archiveViewOpen}:${activeSection}`;
  const [syncedSwipeKey, setSyncedSwipeKey] = useState(swipeContextKey);
  if (syncedSwipeKey !== swipeContextKey) {
    setSyncedSwipeKey(swipeContextKey);
    setSwipeOpenConvId(null);
    setSwipeDragState(null);
  }

  useEffect(() => {
    swipeTouchRef.current = null;
  }, [swipeContextKey]);

  const [contextMenuState, setContextMenuState] = useState<{
    conv: ConversationSummary;
    x: number;
    y: number;
  } | null>(null);
  const [confirmDeleteConv, setConfirmDeleteConv] =
    useState<ConversationSummary | null>(null);
  const [deletingConvBusy, setDeletingConvBusy] = useState(false);

  const [directoryMatches, setDirectoryMatches] = useState<PublicUserSummary[]>(
    [],
  );
  const [communityMatches, setCommunityMatches] = useState<
    PublicConversationSearchResult[]
  >([]);
  const [searchingDirectory, setSearchingDirectory] = useState(false);
  const [openingUserId, setOpeningUserId] = useState<string | null>(null);
  const [joiningCommunityId, setJoiningCommunityId] = useState<string | null>(
    null,
  );
  const [directoryChatError, setDirectoryChatError] = useState<string | null>(
    null,
  );
  const [inviteSearchError, setInviteSearchError] = useState<string | null>(
    null,
  );

  const currentTabKey = archiveViewOpen
    ? 'archive'
    : activeFolderId
      ? `folder:${activeFolderId}`
      : `filter:${activeFilter}`;

  useEffect(() => {
    const el = listScrollRef.current;
    if (!el) return;
    const measure = () => {
      setViewportHeight(el.clientHeight || 560);
    };
    measure();
    if (typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(measure);
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  // Restore saved scroll offset when switching folder / archive tab
  useEffect(() => {
    const el = listScrollRef.current;
    if (!el) return;
    const saved = scrollPosByTabRef.current.get(currentTabKey) ?? 0;
    el.scrollTop = saved;
    const frameId = requestAnimationFrame(() => {
      setScrollTop(saved);
    });
    return () => cancelAnimationFrame(frameId);
  }, [currentTabKey]);

  const handleOpenSearchedChat = async (userId: string) => {
    if (openingUserId) return;
    setOpeningUserId(userId);
    setDirectoryChatError(null);
    try {
      const result = await onStartDirectChat(userId);
      if (!result.ok) {
        setDirectoryChatError(result.error);
      }
    } finally {
      setOpeningUserId(null);
    }
  };

  const handleJoinPublicCommunity = async (
    community: PublicConversationSearchResult,
  ) => {
    if (community.isMember) {
      onSelectConversation(community.id);
      return;
    }
    if (joiningCommunityId) return;
    setJoiningCommunityId(community.id);
    setDirectoryChatError(null);
    setInviteSearchError(null);
    try {
      const res = await joinCommunityApi(
        community.inviteCode
          ? { code: community.inviteCode }
          : { conversationId: community.id },
      );
      if (res.ok) {
        setCommunityMatches((prev) =>
          prev.map((item) =>
            item.id === community.id ? { ...item, isMember: true } : item,
          ),
        );
        onCommunityJoined?.(res.data);
      } else {
        const msg =
          res.error.code === 'NOT_FOUND' && community.inviteCode
            ? t.community.inviteInvalidOrExpired
            : res.error.message;
        setDirectoryChatError(msg);
      }
    } finally {
      setJoiningCommunityId(null);
    }
  };

  const trimmedQuery = searchQuery.trim();
  const cleanedHandle = trimmedQuery.replace(/^@+/, '');
  const hasQuery = trimmedQuery.length > 0;

  useEffect(() => {
    if (cleanedHandle.length < 2) {
      return;
    }

    const controller = new AbortController();
    const timer = window.setTimeout(async () => {
      setSearchingDirectory(true);
      setInviteSearchError(null);
      try {
        const [usersRes, communitiesRes] = await Promise.all([
          searchUsersApi(cleanedHandle, 8, controller.signal),
          searchPublicCommunitiesApi(cleanedHandle, controller.signal),
        ]);
        if (usersRes.ok) {
          setDirectoryMatches(usersRes.data);
        } else {
          setDirectoryMatches([]);
        }
        if (communitiesRes.ok) {
          setCommunityMatches(communitiesRes.data);
          if (communitiesRes.meta?.inviteInvalid) {
            setInviteSearchError(t.community.inviteInvalidOrExpired);
          }
        } else {
          setCommunityMatches([]);
        }
      } catch (err) {
        if (err instanceof DOMException && err.name === 'AbortError') return;
        setDirectoryMatches([]);
        setCommunityMatches([]);
      } finally {
        setSearchingDirectory(false);
      }
    }, 300);

    return () => {
      window.clearTimeout(timer);
      controller.abort();
    };
  }, [cleanedHandle, t.community.inviteInvalidOrExpired]);

  const filters: Array<{ id: ConversationFilter; label: string }> = [
    { id: 'all', label: t.sidebar.filters.all },
    { id: 'direct', label: t.sidebar.filters.direct },
    { id: 'group', label: t.sidebar.filters.groups },
    { id: 'channel', label: t.sidebar.filters.channels },
  ];

  const nonArchivedConvs = useMemo(
    () => conversations.filter((c) => !c.isArchived),
    [conversations],
  );
  const archivedConvs = useMemo(
    () => conversations.filter((c) => c.isArchived),
    [conversations],
  );

  const activeCustomFolder = useMemo(
    () =>
      activeFolderId
        ? folders.find((f) => f.id === activeFolderId) ?? null
        : null,
    [activeFolderId, folders],
  );

  const unreadByStandardFilter = useMemo(() => {
    const counts: Record<ConversationFilter, number> = {
      all: 0,
      direct: 0,
      group: 0,
      channel: 0,
    };
    for (const c of nonArchivedConvs) {
      if (c.unreadCount > 0 && !c.isMuted) {
        counts.all += c.unreadCount;
        if (c.type === 'direct' || c.type === 'group' || c.type === 'channel') {
          counts[c.type] += c.unreadCount;
        }
      }
    }
    return counts;
  }, [nonArchivedConvs]);

  const unreadByFolderId = useMemo(() => {
    const map = new Map<string, number>();
    for (const f of folders) {
      const idSet = new Set(f.conversationIds);
      let sum = 0;
      for (const c of nonArchivedConvs) {
        if (c.unreadCount > 0 && !c.isMuted && idSet.has(c.id)) {
          sum += c.unreadCount;
        }
      }
      map.set(f.id, sum);
    }
    return map;
  }, [folders, nonArchivedConvs]);

  const archiveUnreadCount = useMemo(
    () => archivedConvs.reduce((acc, c) => acc + (c.unreadCount || 0), 0),
    [archivedConvs],
  );

  const normalizedFilterQuery = cleanedHandle.toLowerCase();

  const filteredConversations = useMemo(() => {
    const basePool = archiveViewOpen
      ? archivedConvs
      : hasQuery
        ? conversations
        : nonArchivedConvs;

    return basePool.filter((conv) => {
      if (!archiveViewOpen && !hasQuery) {
        if (activeCustomFolder) {
          const inList = activeCustomFolder.conversationIds.includes(conv.id);
          const inTypes =
            activeCustomFolder.includeTypes.length > 0 &&
            activeCustomFolder.includeTypes.includes(conv.type);
          if (!inList && !inTypes) return false;
        } else if (activeFilter !== 'all' && conv.type !== activeFilter) {
          return false;
        }
      }

      if (!normalizedFilterQuery) return true;
      return (
        conv.title.toLowerCase().includes(normalizedFilterQuery) ||
        (conv.handle?.toLowerCase().includes(normalizedFilterQuery) ?? false) ||
        (conv.lastMessagePreview
          ?.toLowerCase()
          .includes(normalizedFilterQuery) ??
          false)
      );
    });
  }, [
    activeCustomFolder,
    activeFilter,
    archiveViewOpen,
    archivedConvs,
    conversations,
    hasQuery,
    nonArchivedConvs,
    normalizedFilterQuery,
  ]);

  const showArchiveBanner =
    !archiveViewOpen &&
    !hasQuery &&
    !activeCustomFolder &&
    activeFilter === 'all' &&
    archivedConvs.length > 0;

  const totalPinnedActive = useMemo(
    () => nonArchivedConvs.filter((c) => c.isPinned).length,
    [nonArchivedConvs],
  );

  const startIdx = Math.max(
    0,
    Math.floor(scrollTop / ROW_HEIGHT) - OVERSCAN_ROWS,
  );
  const endIdx = Math.min(
    filteredConversations.length,
    Math.ceil((scrollTop + viewportHeight) / ROW_HEIGHT) + OVERSCAN_ROWS,
  );
  const visibleSlice = filteredConversations.slice(startIdx, endIdx);

  const subtitle =
    activeSection === 'chats'
      ? t.sidebar.workspaceSubtitle
      : activeSection === 'contacts'
        ? t.sidebar.contactsSubtitle
        : activeSection === 'notifications'
          ? t.sidebar.alertsSubtitle
          : activeSection === 'profile'
            ? t.nav.profile
            : t.sidebar.settingsSubtitle;

  const contextMenuItems: TgContextMenuItem[] = useMemo(() => {
    if (!contextMenuState) return [];
    const c = contextMenuState.conv;
    const pinnedIdx = c.isPinned
      ? nonArchivedConvs.filter((x) => x.isPinned).findIndex((x) => x.id === c.id)
      : -1;
    const list: TgContextMenuItem[] = [];
    if (onTogglePin && !c.isArchived) {
      list.push({
        id: 'pin',
        label: c.isPinned ? t.chat.unpinChat : t.chat.pinChat,
        icon: c.isPinned ? PinOff : Pin,
        onSelect: () => onTogglePin(c.id, Boolean(c.isPinned)),
      });
    }
    if (onMovePinOrder && c.isPinned && !c.isArchived && totalPinnedActive > 1) {
      if (pinnedIdx > 0) {
        list.push({
          id: 'pin-up',
          label: t.sidebar.movePinUp,
          icon: ArrowUp,
          onSelect: () => onMovePinOrder(c.id, 'up'),
        });
      }
      if (pinnedIdx >= 0 && pinnedIdx < totalPinnedActive - 1) {
        list.push({
          id: 'pin-down',
          label: t.sidebar.movePinDown,
          icon: ArrowDown,
          onSelect: () => onMovePinOrder(c.id, 'down'),
        });
      }
    }
    if (onToggleMute) {
      list.push({
        id: 'mute',
        label: c.isMuted ? t.chat.unmuteChat : t.chat.muteChat,
        icon: c.isMuted ? Bell : BellOff,
        onSelect: () => onToggleMute(c.id, Boolean(c.isMuted)),
      });
    }
    if (onToggleArchive) {
      list.push({
        id: 'archive',
        label: c.isArchived
          ? t.sidebar.unarchiveChatsAction
          : t.sidebar.archiveChatsAction,
        icon: c.isArchived ? ArchiveRestore : Archive,
        onSelect: () => onToggleArchive(c.id, Boolean(c.isArchived)),
      });
    }
    if (onDeleteConversation) {
      list.push({
        id: 'delete',
        label: t.sidebar.deleteChatAction,
        icon: Trash2,
        danger: true,
        onSelect: () => setConfirmDeleteConv(c),
      });
    }
    return list;
  }, [
    contextMenuState,
    nonArchivedConvs,
    onDeleteConversation,
    onMovePinOrder,
    onToggleArchive,
    onToggleMute,
    onTogglePin,
    t,
    totalPinnedActive,
  ]);

  return (
    <aside
      aria-label={t.nav.chats}
      style={{ '--tg-sidebar-w': `${desktopWidthPx}px` } as React.CSSProperties}
      className={`tg-surface musey-theme-transition flex h-full w-full min-w-0 flex-col border-r border-[var(--tg-border)] transition-[transform,opacity] duration-300 ease-[var(--tg-anim-ease)] md:static md:w-[var(--tg-sidebar-w)] md:shrink-0 md:translate-x-0 md:opacity-100 ${
        visibleOnMobile
          ? 'translate-x-0 opacity-100'
          : 'pointer-events-none -translate-x-[22%] opacity-75 md:pointer-events-auto'
      }`}
    >
      <div className="flex items-center justify-between gap-3 px-4 pt-3 pb-2.5 pt-safe">
        {archiveViewOpen ? (
          <div className="flex min-w-0 items-center gap-2">
            <button
              type="button"
              onClick={() => setArchiveViewOpen(false)}
              aria-label={t.common.back}
              className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-[var(--tg-text-secondary)] hover:bg-[var(--tg-bg-hover)] hover:text-[var(--tg-text-primary)]"
            >
              <ArrowLeft className="h-5 w-5" aria-hidden="true" />
            </button>
            <div className="min-w-0">
              <span className="block truncate text-[17px] font-bold tracking-tight text-[var(--tg-text-primary)]">
                {t.sidebar.archiveTitle}
              </span>
              <span className="block text-[11px] text-[var(--tg-text-muted)]">
                {formatText(t.sidebar.folderChatsCount, {
                  count: archivedConvs.length,
                })}
              </span>
            </div>
          </div>
        ) : (
          <div className="flex min-w-0 items-center gap-2.5">
            <MuseyLogo decorative className="h-8 w-8 shrink-0 md:hidden" />
            <div className="min-w-0">
              <div className="flex items-center gap-2">
                <span className="truncate text-[17px] font-bold tracking-tight text-[var(--tg-text-primary)]">
                  {t.common.appName}
                </span>
                <span className="rounded-full bg-[var(--tg-accent-soft)] px-2 py-0.5 text-[10px] font-semibold text-[var(--tg-accent)]">
                  {t.common.stageBadge}
                </span>
              </div>
              <p className="truncate text-[11px] text-[var(--tg-text-muted)]">
                {subtitle}
              </p>
            </div>
          </div>
        )}

        <div className="relative flex items-center gap-1.5">
          <button
            type="button"
            onClick={() => {
              onOpenSection('notifications');
              onOpenWorkspaceMobile();
            }}
            aria-label={t.nav.alerts}
            className="relative inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-[var(--tg-text-secondary)] hover:bg-[var(--tg-bg-hover)] hover:text-[var(--tg-text-primary)] md:hidden"
          >
            <Bell className="h-[18px] w-[18px]" aria-hidden="true" />
            {unreadNotifications > 0 ? (
              <span className="absolute top-1.5 right-1.5 h-2 w-2 rounded-full bg-[var(--tg-teal)]" />
            ) : null}
          </button>

          <button
            type="button"
            onClick={() => {
              if (onOpenCreateCommunity) {
                setCreateMenuOpen((prev) => !prev);
              } else {
                onOpenNewConversation();
              }
            }}
            aria-expanded={onOpenCreateCommunity ? createMenuOpen : undefined}
            aria-label={t.sidebar.newConversation}
            className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-[var(--tg-accent)] text-white transition-transform hover:scale-[1.03] active:scale-95"
          >
            <MessageSquarePlus className="h-[18px] w-[18px]" aria-hidden="true" />
          </button>

          {createMenuOpen && onOpenCreateCommunity ? (
            <div
              role="menu"
              className="tg-modal-surface musey-spring-in absolute top-11 right-0 z-30 w-52 rounded-2xl border border-[var(--tg-border)] p-1.5"
            >
              <button
                type="button"
                role="menuitem"
                onClick={() => {
                  setCreateMenuOpen(false);
                  onOpenNewConversation();
                }}
                className="flex w-full items-center gap-2 rounded-xl px-3 py-2 text-left text-xs font-medium text-[var(--tg-text-primary)] hover:bg-[var(--tg-bg-hover)]"
              >
                <MessageSquare className="h-3.5 w-3.5 text-[var(--tg-accent)]" />
                {t.sidebar.newChatButton}
              </button>
              <button
                type="button"
                role="menuitem"
                onClick={() => {
                  setCreateMenuOpen(false);
                  onOpenCreateCommunity('group');
                }}
                className="flex w-full items-center gap-2 rounded-xl px-3 py-2 text-left text-xs font-medium text-[var(--tg-text-primary)] hover:bg-[var(--tg-bg-hover)]"
              >
                <Users className="h-3.5 w-3.5 text-[var(--tg-accent)]" />
                {t.sidebar.newGroupButton}
              </button>
              <button
                type="button"
                role="menuitem"
                onClick={() => {
                  setCreateMenuOpen(false);
                  onOpenCreateCommunity('channel');
                }}
                className="flex w-full items-center gap-2 rounded-xl px-3 py-2 text-left text-xs font-medium text-[var(--tg-text-primary)] hover:bg-[var(--tg-bg-hover)]"
              >
                <Megaphone className="h-3.5 w-3.5 text-[var(--tg-accent)]" />
                {t.sidebar.newChannelButton}
              </button>
              <button
                type="button"
                role="menuitem"
                onClick={() => {
                  setCreateMenuOpen(false);
                  onOpenCreateCommunity('invite');
                }}
                className="flex w-full items-center gap-2 rounded-xl px-3 py-2 text-left text-xs font-medium text-[var(--tg-text-primary)] hover:bg-[var(--tg-bg-hover)]"
              >
                <Link2 className="h-3.5 w-3.5 text-[var(--tg-accent)]" />
                {t.sidebar.joinInviteButton}
              </button>
            </div>
          ) : null}
        </div>
      </div>

      <div className="px-3.5 pb-2">
        <label htmlFor={searchInputId} className="visually-hidden">
          {t.sidebar.searchLabel}
        </label>
        <div className="relative flex items-center">
          <Search
            className="pointer-events-none absolute left-3.5 h-4 w-4 text-[var(--tg-text-muted)]"
            aria-hidden="true"
          />
          <input
            ref={searchInputRef}
            id={searchInputId}
            type="search"
            value={searchQuery}
            onChange={(e) => {
              const next = e.target.value;
              onSearchChange(next);
              if (next.trim().replace(/^@+/, '').length < 2) {
                setDirectoryMatches([]);
                setCommunityMatches([]);
                setInviteSearchError(null);
              }
            }}
            placeholder={t.sidebar.searchPlaceholder}
            autoComplete="off"
            spellCheck={false}
            className="h-9 w-full rounded-full bg-[var(--tg-bg-elevated)] pr-9 pl-9 text-sm text-[var(--tg-text-primary)] placeholder:text-[var(--tg-text-muted)] focus:ring-2 focus:ring-[var(--tg-accent)]/50 focus:outline-none"
          />
          {hasQuery ? (
            <button
              type="button"
              onClick={() => {
                onSearchChange('');
                setDirectoryMatches([]);
                setCommunityMatches([]);
                setInviteSearchError(null);
              }}
              aria-label={t.common.clearSearch}
              className="absolute right-1.5 inline-flex h-7 w-7 items-center justify-center rounded-full text-[var(--tg-text-muted)] hover:bg-[var(--tg-bg-hover)] hover:text-[var(--tg-text-primary)]"
            >
              <X className="h-3.5 w-3.5" aria-hidden="true" />
            </button>
          ) : null}
        </div>
      </div>

      {globalPlayback ? (
        <GlobalMediaBar
          control={globalPlayback}
          onJumpToSource={onJumpToPlayback}
        />
      ) : null}

      {!archiveViewOpen ? (
        <div
          role="tablist"
          aria-label={t.sidebar.filtersAria}
          className="flex items-center gap-1 overflow-x-auto border-b border-[var(--tg-border)] px-3 pb-2"
        >
          {filters.map(({ id, label }) => {
            const selected = !activeFolderId && activeFilter === id;
            const badgeCount = unreadByStandardFilter[id];
            return (
              <button
                key={id}
                type="button"
                role="tab"
                aria-selected={selected}
                onClick={() => {
                  setActiveFolderId(null);
                  onFilterChange(id);
                }}
                className={`inline-flex shrink-0 items-center gap-1.5 rounded-full px-3 py-1 text-xs font-semibold transition-colors ${
                  selected
                    ? 'bg-[var(--tg-accent)] text-white'
                    : 'text-[var(--tg-text-secondary)] hover:bg-[var(--tg-bg-hover)] hover:text-[var(--tg-text-primary)]'
                }`}
              >
                <span>{label}</span>
                {badgeCount > 0 ? (
                  <span
                    className={`tg-tabular rounded-full px-1.5 text-[10px] leading-4 ${
                      selected
                        ? 'bg-white/25 text-white'
                        : 'bg-[var(--tg-accent-soft)] text-[var(--tg-accent)]'
                    }`}
                  >
                    {badgeCount > 99 ? '99+' : badgeCount}
                  </span>
                ) : null}
              </button>
            );
          })}

          {folders.map((folder) => {
            const selected = activeFolderId === folder.id;
            const badgeCount = unreadByFolderId.get(folder.id) ?? 0;
            return (
              <button
                key={folder.id}
                type="button"
                role="tab"
                aria-selected={selected}
                onClick={() => setActiveFolderId(folder.id)}
                className={`inline-flex shrink-0 items-center gap-1.5 rounded-full px-3 py-1 text-xs font-semibold transition-colors ${
                  selected
                    ? 'bg-[var(--tg-accent)] text-white'
                    : 'text-[var(--tg-text-secondary)] hover:bg-[var(--tg-bg-hover)] hover:text-[var(--tg-text-primary)]'
                }`}
              >
                <span className="max-w-[96px] truncate">{folder.title}</span>
                {badgeCount > 0 ? (
                  <span
                    className={`tg-tabular rounded-full px-1.5 text-[10px] leading-4 ${
                      selected
                        ? 'bg-white/25 text-white'
                        : 'bg-[var(--tg-accent-soft)] text-[var(--tg-accent)]'
                    }`}
                  >
                    {badgeCount > 99 ? '99+' : badgeCount}
                  </span>
                ) : null}
              </button>
            );
          })}

          {onCreateFolder ? (
            <button
              type="button"
              onClick={() => setFoldersModalOpen(true)}
              aria-label={t.sidebar.foldersManageBtn}
              title={t.sidebar.foldersManageBtn}
              className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-[var(--tg-text-muted)] hover:bg-[var(--tg-bg-hover)] hover:text-[var(--tg-accent)]"
            >
              <FolderCog className="h-3.5 w-3.5" aria-hidden="true" />
            </button>
          ) : null}
        </div>
      ) : null}

      <div
        ref={listScrollRef}
        onScroll={(e) => {
          const top = e.currentTarget.scrollTop;
          scrollPosByTabRef.current.set(currentTabKey, top);
          setScrollTop(top);
          if (swipeOpenConvId) setSwipeOpenConvId(null);
        }}
        className="musey-scroll flex-1 px-1.5 py-1.5"
      >
        {showArchiveBanner ? (
          <button
            type="button"
            onClick={() => setArchiveViewOpen(true)}
            className="mb-1 flex w-full items-center gap-3 rounded-2xl px-2.5 py-2 text-left transition-colors hover:bg-[var(--tg-bg-hover)]"
          >
            <div className="flex h-[52px] w-[52px] shrink-0 items-center justify-center rounded-full bg-[var(--tg-bg-badge-muted)] text-white">
              <Archive className="h-5 w-5" aria-hidden="true" />
            </div>
            <div className="min-w-0 flex-1 border-b border-[var(--tg-border)] pb-2">
              <div className="flex items-baseline justify-between gap-2">
                <span className="truncate text-[14px] font-semibold text-[var(--tg-text-primary)]">
                  {t.sidebar.archiveTitle}
                </span>
                <span className="tg-tabular text-[11px] text-[var(--tg-text-muted)]">
                  {archivedConvs.length}
                </span>
              </div>
              <div className="mt-0.5 flex items-center justify-between gap-2">
                <p className="truncate text-[13px] text-[var(--tg-text-secondary)]">
                  {archivedConvs
                    .slice(0, 3)
                    .map((c) => c.peer?.displayName || c.title)
                    .join(', ')}
                </p>
                {archiveUnreadCount > 0 ? (
                  <span className="tg-tabular inline-flex h-5 min-w-5 shrink-0 items-center justify-center rounded-full bg-[var(--tg-bg-badge-muted)] px-1.5 text-[11px] font-semibold text-white">
                    {archiveUnreadCount > 99 ? '99+' : archiveUnreadCount}
                  </span>
                ) : null}
              </div>
            </div>
          </button>
        ) : null}

        {filteredConversations.length > 0 ? (
          <div
            style={{
              height: filteredConversations.length * ROW_HEIGHT,
              position: 'relative',
            }}
          >
            <ul
              style={{
                transform: `translateY(${startIdx * ROW_HEIGHT}px)`,
              }}
              className="will-change-transform"
            >
              {visibleSlice.map((conv) => {
                const selected =
                  activeSection === 'chats' && conv.id === selectedConversationId;
                const isSelfLast = conv.lastMessageSenderId === currentUserId;
                const isTypingNow = Boolean(typingConvIds[conv.id]);
                const rawPreview = conv.lastMessagePreview?.trim() ?? '';
                let normalizedPreview = rawPreview;
                if (rawPreview === '[video_note]') {
                  normalizedPreview = t.chat.videoNoteLabel;
                } else if (rawPreview === '[voice]') {
                  normalizedPreview = t.sidebar.voicePreview;
                } else if (rawPreview === '[photo]') {
                  normalizedPreview = t.sidebar.photoPreview;
                } else if (rawPreview === '[video]') {
                  normalizedPreview = t.sidebar.videoPreview;
                } else if (rawPreview === '[media]' || rawPreview === '[file]') {
                  normalizedPreview = t.sidebar.filePreview;
                } else if (rawPreview.startsWith('[file] ')) {
                  normalizedPreview = `${t.sidebar.filePreview}: ${rawPreview.slice(7)}`;
                }

                const previewText = normalizedPreview || t.sidebar.noMessagesYet;
                const peerReadTime = conv.peerLastReadAt
                  ? Date.parse(conv.peerLastReadAt)
                  : Number.NaN;
                const lastMsgTime = conv.lastMessageAt
                  ? Date.parse(conv.lastMessageAt)
                  : Number.NaN;
                const isLastReadByPeer =
                  isSelfLast &&
                  Number.isFinite(peerReadTime) &&
                  Number.isFinite(lastMsgTime) &&
                  peerReadTime >= lastMsgTime;

                const convTitle =
                  conv.peer?.displayName ||
                  (conv.title === 'Direct Conversation'
                    ? t.chat.directFallbackTitle
                    : conv.title);

                const activeOffsetX =
                  swipeDragState?.convId === conv.id
                    ? swipeDragState.offsetX
                    : swipeOpenConvId === conv.id
                      ? -SWIPE_TRAY_WIDTH
                      : 0;

                return (
                  <li
                    key={conv.id}
                    style={{ height: ROW_HEIGHT }}
                    className="group relative overflow-hidden rounded-2xl"
                  >
                    <div
                      aria-hidden={activeOffsetX === 0}
                      style={{
                        width: SWIPE_TRAY_WIDTH,
                        visibility: activeOffsetX === 0 ? 'hidden' : 'visible',
                        pointerEvents: activeOffsetX === 0 ? 'none' : 'auto',
                        transition:
                          activeOffsetX === 0
                            ? 'visibility 0s linear 220ms'
                            : 'none',
                      }}
                      className="absolute inset-y-0 right-0 flex items-stretch overflow-hidden rounded-r-2xl"
                    >
                      {onTogglePin && !conv.isArchived ? (
                        <button
                          type="button"
                          onClick={() => {
                            onTogglePin(conv.id, Boolean(conv.isPinned));
                            setSwipeOpenConvId(null);
                          }}
                          aria-label={
                            conv.isPinned ? t.chat.unpinChat : t.chat.pinChat
                          }
                          className="flex flex-1 flex-col items-center justify-center bg-[#3390ec] text-white"
                        >
                          {conv.isPinned ? (
                            <PinOff className="h-4 w-4" />
                          ) : (
                            <Pin className="h-4 w-4" />
                          )}
                        </button>
                      ) : null}
                      {onToggleMute ? (
                        <button
                          type="button"
                          onClick={() => {
                            onToggleMute(conv.id, Boolean(conv.isMuted));
                            setSwipeOpenConvId(null);
                          }}
                          aria-label={
                            conv.isMuted ? t.chat.unmuteChat : t.chat.muteChat
                          }
                          className="flex flex-1 flex-col items-center justify-center bg-[#f59e0b] text-white"
                        >
                          {conv.isMuted ? (
                            <Bell className="h-4 w-4" />
                          ) : (
                            <BellOff className="h-4 w-4" />
                          )}
                        </button>
                      ) : null}
                      {onToggleArchive ? (
                        <button
                          type="button"
                          onClick={() => {
                            onToggleArchive(conv.id, Boolean(conv.isArchived));
                            setSwipeOpenConvId(null);
                          }}
                          aria-label={
                            conv.isArchived
                              ? t.sidebar.unarchiveChatsAction
                              : t.sidebar.archiveChatsAction
                          }
                          className="flex flex-1 flex-col items-center justify-center bg-[#64748b] text-white"
                        >
                          {conv.isArchived ? (
                            <ArchiveRestore className="h-4 w-4" />
                          ) : (
                            <Archive className="h-4 w-4" />
                          )}
                        </button>
                      ) : null}
                      {onDeleteConversation ? (
                        <button
                          type="button"
                          onClick={() => {
                            setConfirmDeleteConv(conv);
                            setSwipeOpenConvId(null);
                          }}
                          aria-label={t.sidebar.deleteChatAction}
                          className="flex flex-1 flex-col items-center justify-center bg-[#e53935] text-white"
                        >
                          <Trash2 className="h-4 w-4" />
                        </button>
                      ) : null}
                    </div>

                    <button
                      type="button"
                      onContextMenu={(e) => {
                        if (contextMenuItems.length === 0 && !onToggleMute && !onDeleteConversation) {
                          // allow context menu trigger anyway
                        }
                        e.preventDefault();
                        setContextMenuState({
                          conv,
                          x: e.clientX,
                          y: e.clientY,
                        });
                      }}
                      onTouchStart={(e) => {
                        const touch = e.touches[0];
                        if (!touch) return;
                        swipeTouchRef.current = {
                          convId: conv.id,
                          startX: touch.clientX,
                          startY: touch.clientY,
                          baseOffset:
                            swipeOpenConvId === conv.id ? -SWIPE_TRAY_WIDTH : 0,
                          axis: null,
                        };
                      }}
                      onTouchMove={(e) => {
                        const st = swipeTouchRef.current;
                        if (!st || st.convId !== conv.id) return;
                        const touch = e.touches[0];
                        if (!touch) return;
                        const dx = touch.clientX - st.startX;
                        const dy = Math.abs(touch.clientY - st.startY);
                        if (!st.axis) {
                          if (Math.abs(dx) > 10 && Math.abs(dx) > dy * 1.25) {
                            st.axis = 'x';
                          } else if (dy > 10) {
                            st.axis = 'y';
                            swipeTouchRef.current = null;
                            return;
                          }
                        }
                        if (st.axis === 'x') {
                          const nextOffset = Math.min(
                            0,
                            Math.max(-SWIPE_TRAY_WIDTH, st.baseOffset + dx),
                          );
                          setSwipeDragState({ convId: conv.id, offsetX: nextOffset });
                        }
                      }}
                      onTouchEnd={() => {
                        const st = swipeTouchRef.current;
                        swipeTouchRef.current = null;
                        if (!st || st.axis !== 'x') {
                          setSwipeDragState(null);
                          return;
                        }
                        const finalOffset = swipeDragState?.offsetX ?? 0;
                        setSwipeDragState(null);
                        if (finalOffset <= -72) {
                          setSwipeOpenConvId(conv.id);
                        } else {
                          setSwipeOpenConvId(null);
                        }
                      }}
                      onClick={() => {
                        if (swipeOpenConvId === conv.id) {
                          setSwipeOpenConvId(null);
                          return;
                        }
                        if (swipeOpenConvId) setSwipeOpenConvId(null);
                        onSelectConversation(conv.id);
                      }}
                      style={{
                        transform: `translateX(${activeOffsetX}px)`,
                        transition: swipeDragState?.convId === conv.id
                          ? 'none'
                          : 'transform 200ms var(--tg-anim-ease)',
                      }}
                      className={`relative flex h-full w-full items-center gap-3 rounded-2xl px-2.5 text-left transition-colors ${
                        selected
                          ? 'bg-[var(--tg-bg-active)]'
                          : 'bg-[var(--tg-bg-surface)] hover:bg-[var(--tg-bg-hover)]'
                      }`}
                    >
                      <UserAvatar
                        name={convTitle}
                        avatarUrl={conv.avatarUrl}
                        isOnline={Boolean(conv.peer && onlineUserIds.has(conv.peer.id))}
                        size="md"
                        className="!h-[52px] !w-[52px] !border-0"
                      />
                      <div className="min-w-0 flex-1 border-b border-[var(--tg-border)] py-2.5 group-last:border-b-0">
                        <div className="flex items-baseline justify-between gap-2">
                          <div className="flex min-w-0 items-center gap-1">
                            {conv.type === 'group' ? (
                              <Users
                                className="h-3.5 w-3.5 shrink-0 text-[var(--tg-accent)]"
                                aria-hidden="true"
                              />
                            ) : conv.type === 'channel' ? (
                              <Megaphone
                                className="h-3.5 w-3.5 shrink-0 text-[var(--tg-accent)]"
                                aria-hidden="true"
                              />
                            ) : null}
                            <span className="truncate text-[14px] font-semibold text-[var(--tg-text-primary)]">
                              {convTitle}
                            </span>
                            {conv.isMuted ? (
                              <BellOff
                                className="h-3 w-3 shrink-0 text-[var(--tg-text-muted)]"
                                aria-label={t.chat.mutedBadge}
                              />
                            ) : null}
                          </div>
                          <div className="flex shrink-0 items-center gap-1">
                            {isSelfLast && conv.lastMessageAt && conv.type === 'direct' ? (
                              isLastReadByPeer ? (
                                <CheckCheck
                                  className="h-3.5 w-3.5 text-[var(--tg-accent)]"
                                  aria-hidden="true"
                                />
                              ) : (
                                <Check
                                  className="h-3.5 w-3.5 text-[var(--tg-text-muted)]"
                                  aria-hidden="true"
                                />
                              )
                            ) : null}
                            <span className="tg-tabular text-[12px] text-[var(--tg-text-muted)]">
                              {formatChatTime(conv.lastMessageAt, locale)}
                            </span>
                          </div>
                        </div>
                        <div className="mt-0.5 flex items-center justify-between gap-2">
                          {isTypingNow ? (
                            <p className="truncate text-[13px] font-medium text-[var(--tg-accent)]">
                              {t.sidebar.typingPreview}
                            </p>
                          ) : (
                            <p className="truncate text-[13px] text-[var(--tg-text-secondary)]">
                              {isSelfLast && normalizedPreview ? (
                                <span className="text-[var(--tg-text-primary)]/80">
                                  {t.common.youPrefix}:{' '}
                                </span>
                              ) : null}
                              {previewText}
                            </p>
                          )}
                          <div className="flex shrink-0 items-center gap-1">
                            {conv.unreadCount > 0 ? (
                              <span
                                aria-label={formatText(t.chat.unreadAria, {
                                  count: conv.unreadCount,
                                })}
                                className={`tg-tabular inline-flex h-5 min-w-5 items-center justify-center rounded-full px-1.5 text-[11px] font-semibold text-white ${
                                  conv.isMuted
                                    ? 'bg-[var(--tg-bg-badge-muted)]'
                                    : 'bg-[var(--tg-accent)]'
                                }`}
                              >
                                {conv.unreadCount > 99 ? '99+' : conv.unreadCount}
                              </span>
                            ) : conv.isPinned ? (
                              <Pin
                                className="h-3.5 w-3.5 text-[var(--tg-text-muted)]"
                                aria-label={t.chat.pinChat}
                              />
                            ) : null}
                          </div>
                        </div>
                      </div>
                    </button>
                  </li>
                );
              })}
            </ul>
          </div>
        ) : !hasQuery && !activeCustomFolder && !archiveViewOpen ? (
          <div className="mx-1 mt-3 flex flex-col items-center rounded-2xl border border-dashed border-[var(--tg-border-strong)] bg-[var(--tg-bg-elevated)] px-5 py-7 text-center">
            <div className="mb-3 inline-flex h-11 w-11 items-center justify-center rounded-xl bg-[var(--tg-accent-soft)] text-[var(--tg-accent)]">
              <Sparkles className="h-5 w-5" aria-hidden="true" />
            </div>
            <h2 className="text-sm font-semibold text-[var(--tg-text-primary)]">
              {t.sidebar.chatsEmptyTitle}
            </h2>
            <p className="mt-1.5 max-w-[26ch] text-xs leading-relaxed text-[var(--tg-text-secondary)]">
              {t.sidebar.chatsEmptyDescription}
            </p>
            <div className="mt-4 flex flex-wrap items-center justify-center gap-2">
              <button
                type="button"
                onClick={onOpenNewConversation}
                className="inline-flex h-9 items-center justify-center rounded-xl bg-[var(--tg-accent)] px-3.5 text-xs font-semibold text-white hover:bg-[var(--tg-accent-hover)]"
              >
                {t.sidebar.newChatButton}
              </button>
              <button
                type="button"
                onClick={() => {
                  onOpenSection('chats');
                  onOpenWorkspaceMobile();
                }}
                className="inline-flex h-9 items-center justify-center rounded-xl border border-[var(--tg-border-strong)] bg-[var(--tg-bg-surface)] px-3.5 text-xs font-medium text-[var(--tg-text-primary)] hover:bg-[var(--tg-bg-hover)] md:hidden"
              >
                {t.sidebar.openWorkspaceMobile}
              </button>
            </div>
          </div>
        ) : (
          <p className="px-2 py-6 text-center text-xs text-[var(--tg-text-muted)]">
            {hasQuery
              ? formatText(t.sidebar.chatsEmptyNoMatch, { query: trimmedQuery })
              : t.sidebar.folderEmptyDesc}
          </p>
        )}

        {cleanedHandle.length >= 2 ? (
          <div className="mt-4 border-t border-[var(--tg-border)] pt-3">
            <div className="mb-2 flex items-center justify-between px-2">
              <span className="text-[11px] font-semibold tracking-wide text-[var(--tg-text-muted)] uppercase">
                {t.sidebar.directoryMatchesTitle}
              </span>
              {searchingDirectory ? (
                <Loader2
                  className="h-3.5 w-3.5 animate-spin text-[var(--tg-accent)]"
                  aria-hidden="true"
                />
              ) : null}
            </div>

            {directoryChatError ? (
              <p
                role="alert"
                className="mb-2 rounded-xl border border-[var(--tg-danger)] bg-[var(--tg-danger-soft)] px-2.5 py-2 text-xs font-medium text-[var(--tg-danger)]"
              >
                {directoryChatError}
              </p>
            ) : null}

            {!searchingDirectory && directoryMatches.length === 0 ? (
              <p className="px-2 py-2 text-xs text-[var(--tg-text-muted)]">
                {formatText(t.sidebar.noDirectoryMatches, {
                  query: cleanedHandle,
                })}
              </p>
            ) : (
              <ul className="space-y-1">
                {directoryMatches.map((person) => {
                  const isOpening = openingUserId === person.id;
                  return (
                    <li
                      key={person.id}
                      className="flex items-center justify-between gap-2 rounded-xl px-2 py-1.5 hover:bg-[var(--tg-bg-hover)]"
                    >
                      <button
                        type="button"
                        onClick={() =>
                          onOpenProfile
                            ? onOpenProfile(person.id)
                            : void handleOpenSearchedChat(person.id)
                        }
                        className="flex min-w-0 flex-1 items-center gap-2.5 text-left"
                      >
                        <UserAvatar
                          name={person.displayName}
                          avatarUrl={person.avatarUrl}
                          isOnline={onlineUserIds.has(person.id)}
                          size="sm"
                        />
                        <div className="min-w-0">
                          <p className="truncate text-xs font-semibold text-[var(--tg-text-primary)]">
                            {person.displayName}
                          </p>
                          <p className="truncate font-mono text-[11px] text-[var(--tg-accent)]">
                            @{person.username}
                          </p>
                        </div>
                      </button>
                      <div className="flex shrink-0 items-center gap-1">
                        {onOpenProfile ? (
                          <button
                            type="button"
                            onClick={() => onOpenProfile(person.id)}
                            aria-label={`${t.contacts.viewProfile}: ${person.displayName}`}
                            className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-[var(--tg-border)] bg-[var(--tg-bg-elevated)] text-[var(--tg-text-secondary)] hover:text-[var(--tg-text-primary)]"
                          >
                            <User className="h-3.5 w-3.5" aria-hidden="true" />
                          </button>
                        ) : null}
                        <button
                          type="button"
                          disabled={Boolean(openingUserId)}
                          onClick={() => void handleOpenSearchedChat(person.id)}
                          className="inline-flex h-8 items-center gap-1 rounded-lg bg-[var(--tg-accent-soft)] px-2.5 text-[11px] font-semibold text-[var(--tg-accent)] hover:opacity-90 disabled:opacity-60"
                        >
                          {isOpening ? (
                            <Loader2
                              className="h-3 w-3 animate-spin"
                              aria-hidden="true"
                            />
                          ) : (
                            <MessageSquare
                              className="h-3 w-3"
                              aria-hidden="true"
                            />
                          )}
                          {t.sidebar.startChatLabel}
                        </button>
                      </div>
                    </li>
                  );
                })}
              </ul>
            )}

            {inviteSearchError ? (
              <p
                role="alert"
                className="mt-2 rounded-xl border border-[var(--tg-danger)] bg-[var(--tg-danger-soft)] px-2.5 py-2 text-xs font-medium text-[var(--tg-danger)]"
              >
                {inviteSearchError}
              </p>
            ) : null}

            {communityMatches.length > 0 ? (
              <div className="mt-4 border-t border-[var(--tg-border)] pt-3">
                <div className="mb-2 flex items-center justify-between px-2">
                  <span className="text-[11px] font-semibold tracking-wide text-[var(--tg-text-muted)] uppercase">
                    {t.sidebar.publicCommunitiesTitle}
                  </span>
                </div>
                <ul className="space-y-1">
                  {communityMatches.map((community) => {
                    const isJoining = joiningCommunityId === community.id;
                    return (
                      <li key={community.id}>
                        <button
                          type="button"
                          disabled={Boolean(joiningCommunityId)}
                          onClick={() => void handleJoinPublicCommunity(community)}
                          className="flex w-full items-center justify-between gap-2.5 rounded-xl px-2.5 py-2 text-left hover:bg-[var(--tg-bg-hover)] disabled:opacity-60"
                        >
                          <div className="flex min-w-0 items-center gap-2.5">
                            <UserAvatar
                              name={community.title}
                              avatarUrl={community.avatarUrl}
                              size="sm"
                            />
                            <div className="min-w-0">
                              <p className="flex items-center gap-1 truncate text-xs font-semibold text-[var(--tg-text-primary)]">
                                {community.type === 'channel' ? (
                                  <Megaphone className="h-3 w-3 shrink-0 text-[var(--tg-accent)]" />
                                ) : (
                                  <Users className="h-3 w-3 shrink-0 text-[var(--tg-accent)]" />
                                )}
                                <span className="truncate">{community.title}</span>
                              </p>
                              <p className="truncate font-mono text-[11px] text-[var(--tg-text-muted)]">
                                {community.username ? `@${community.username} · ` : ''}
                                {formatText(t.sidebar.membersCount, {
                                  count: community.memberCount,
                                })}
                              </p>
                            </div>
                          </div>
                          <span className="inline-flex shrink-0 items-center gap-1 rounded-lg bg-[var(--tg-accent-soft)] px-2 py-1 text-[11px] font-semibold text-[var(--tg-accent)]">
                            {isJoining ? (
                              <Loader2
                                className="h-3 w-3 animate-spin"
                                aria-hidden="true"
                              />
                            ) : null}
                            {community.isMember
                              ? t.sidebar.openCommunityBtn
                              : t.sidebar.joinCommunityBtn}
                          </span>
                        </button>
                      </li>
                    );
                  })}
                </ul>
              </div>
            ) : null}
          </div>
        ) : null}
      </div>

      <TgContextMenu
        open={Boolean(contextMenuState)}
        anchor={
          contextMenuState
            ? { x: contextMenuState.x, y: contextMenuState.y }
            : null
        }
        items={contextMenuItems}
        onClose={() => setContextMenuState(null)}
        ariaLabel={t.chat.messageActionsAria}
      />

      <ModalDialog
        open={Boolean(confirmDeleteConv)}
        onClose={() => setConfirmDeleteConv(null)}
        title={t.sidebar.deleteChatConfirmTitle}
        closeLabel={t.common.close}
      >
        {confirmDeleteConv ? (
          <div className="space-y-4">
            <p className="text-sm text-[var(--tg-text-secondary)]">
              {confirmDeleteConv.type === 'direct'
                ? t.sidebar.deleteChatConfirmDesc
                : formatText(t.sidebar.leaveCommunityConfirmDesc, {
                    title: confirmDeleteConv.title,
                  })}
            </p>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setConfirmDeleteConv(null)}
                className="inline-flex h-9 items-center rounded-xl border border-[var(--tg-border-strong)] px-3.5 text-xs font-medium text-[var(--tg-text-primary)] hover:bg-[var(--tg-bg-hover)]"
              >
                {t.common.cancel}
              </button>
              <button
                type="button"
                disabled={deletingConvBusy}
                onClick={async () => {
                  if (!onDeleteConversation || deletingConvBusy) return;
                  setDeletingConvBusy(true);
                  try {
                    await onDeleteConversation(confirmDeleteConv.id);
                    setConfirmDeleteConv(null);
                  } finally {
                    setDeletingConvBusy(false);
                  }
                }}
                className="inline-flex h-9 items-center gap-1.5 rounded-xl bg-[var(--tg-danger)] px-4 text-xs font-semibold text-white hover:opacity-90 disabled:opacity-60"
              >
                {deletingConvBusy ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                ) : null}
                <span>{t.sidebar.deleteChatAction}</span>
              </button>
            </div>
          </div>
        ) : null}
      </ModalDialog>

      {onCreateFolder && onUpdateFolder && onDeleteFolder && onReorderFolders ? (
        <ChatFoldersModal
          open={foldersModalOpen}
          folders={folders}
          conversations={conversations}
          onClose={() => setFoldersModalOpen(false)}
          onCreateFolder={onCreateFolder}
          onUpdateFolder={onUpdateFolder}
          onDeleteFolder={onDeleteFolder}
          onReorderFolders={onReorderFolders}
        />
      ) : null}
    </aside>
  );
}

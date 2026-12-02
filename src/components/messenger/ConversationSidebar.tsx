'use client';

import { useEffect, useId, useState } from 'react';
import {
  Bell,
  BellOff,
  Check,
  CheckCheck,
  Link2,
  Loader2,
  Megaphone,
  MessageSquare,
  MessageSquarePlus,
  Pin,
  Search,
  Sparkles,
  User,
  Users,
  X,
} from 'lucide-react';
import type {
  ConversationSummary,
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
import { UserAvatar } from '@/components/common/UserAvatar';
import type { ConversationFilter, NavSection, UiActionResult } from './types';

interface ConversationSidebarProps {
  visibleOnMobile: boolean;
  activeSection: NavSection;
  currentUserId: string;
  conversations: ConversationSummary[];
  selectedConversationId: string | null;
  onlineUserIds: Set<string>;
  onSelectConversation: (conversationId: string) => void;
  onStartDirectChat: (targetUserId: string) => Promise<UiActionResult>;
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
}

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
  activeSection,
  currentUserId,
  conversations,
  selectedConversationId,
  onlineUserIds,
  onSelectConversation,
  onStartDirectChat,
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
}: ConversationSidebarProps) {
  const { locale, t } = useI18n();
  const searchInputId = useId();
  const [createMenuOpen, setCreateMenuOpen] = useState(false);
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
    try {
      const res = await joinCommunityApi({ conversationId: community.id });
      if (res.ok) {
        setCommunityMatches((prev) =>
          prev.map((item) =>
            item.id === community.id ? { ...item, isMember: true } : item,
          ),
        );
        onCommunityJoined?.(res.data);
      } else {
        setDirectoryChatError(res.error.message);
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
  }, [cleanedHandle]);

  const filters: Array<{ id: ConversationFilter; label: string }> = [
    { id: 'all', label: t.sidebar.filters.all },
    { id: 'direct', label: t.sidebar.filters.direct },
    { id: 'group', label: t.sidebar.filters.groups },
    { id: 'channel', label: t.sidebar.filters.channels },
  ];

  const normalizedFilterQuery = cleanedHandle.toLowerCase();
  const filteredConversations = conversations.filter((conv) => {
    if (activeFilter !== 'all' && conv.type !== activeFilter) {
      return false;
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

  return (
    <aside
      aria-label={t.nav.chats}
      className={`musey-glass musey-theme-transition flex h-full w-full min-w-0 flex-col border-r border-[var(--musey-border)] transition-transform duration-300 ease-[cubic-bezier(0.22,1,0.36,1)] md:static md:w-[340px] md:shrink-0 md:translate-x-0 md:opacity-100 lg:w-[368px] ${
        visibleOnMobile
          ? 'translate-x-0 opacity-100'
          : 'pointer-events-none -translate-x-[22%] opacity-75 md:pointer-events-auto'
      }`}
    >
      <div className="flex items-center justify-between gap-3 px-4 pt-3 pb-2.5 pt-safe">
        <div className="flex min-w-0 items-center gap-2.5">
          <MuseyLogo decorative className="h-8 w-8 shrink-0 md:hidden" />
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <span className="truncate text-[17px] font-bold tracking-tight text-[var(--musey-text-primary)]">
                {t.common.appName}
              </span>
              <span className="rounded-full bg-[var(--musey-accent-soft)] px-2 py-0.5 font-mono text-[10px] font-semibold text-[var(--musey-accent)]">
                {t.common.stageBadge}
              </span>
            </div>
            <p className="truncate text-[11px] text-[var(--musey-text-muted)]">
              {subtitle}
            </p>
          </div>
        </div>

        <div className="relative flex items-center gap-2">
          <button
            type="button"
            onClick={() => {
              onOpenSection('notifications');
              onOpenWorkspaceMobile();
            }}
            aria-label={t.nav.alerts}
            className="relative inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-2xl border border-[var(--musey-border)] bg-[var(--musey-bg-elevated)] text-[var(--musey-text-secondary)] hover:text-[var(--musey-text-primary)] md:hidden"
          >
            <Bell className="h-[18px] w-[18px]" aria-hidden="true" />
            {unreadNotifications > 0 ? (
              <span className="absolute top-1.5 right-1.5 h-2 w-2 rounded-full bg-[var(--musey-teal)]" />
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
            className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-2xl bg-[var(--musey-accent)] text-white shadow-md transition-transform hover:scale-[1.03] active:scale-95"
          >
            <MessageSquarePlus className="h-[18px] w-[18px]" aria-hidden="true" />
          </button>

          {createMenuOpen && onOpenCreateCommunity ? (
            <div
              role="menu"
              className="absolute right-0 z-30 mt-2 w-52 rounded-2xl border border-[var(--musey-border)] bg-[var(--musey-bg-surface)] p-1.5 shadow-xl"
            >
              <button
                type="button"
                role="menuitem"
                onClick={() => {
                  setCreateMenuOpen(false);
                  onOpenNewConversation();
                }}
                className="flex w-full items-center gap-2 rounded-xl px-3 py-2 text-left text-xs font-medium text-[var(--musey-text-primary)] hover:bg-[var(--musey-bg-hover)]"
              >
                <MessageSquare className="h-3.5 w-3.5 text-[var(--musey-accent)]" />
                {t.sidebar.newChatButton}
              </button>
              <button
                type="button"
                role="menuitem"
                onClick={() => {
                  setCreateMenuOpen(false);
                  onOpenCreateCommunity('group');
                }}
                className="flex w-full items-center gap-2 rounded-xl px-3 py-2 text-left text-xs font-medium text-[var(--musey-text-primary)] hover:bg-[var(--musey-bg-hover)]"
              >
                <Users className="h-3.5 w-3.5 text-[var(--musey-accent)]" />
                {t.sidebar.newGroupButton}
              </button>
              <button
                type="button"
                role="menuitem"
                onClick={() => {
                  setCreateMenuOpen(false);
                  onOpenCreateCommunity('channel');
                }}
                className="flex w-full items-center gap-2 rounded-xl px-3 py-2 text-left text-xs font-medium text-[var(--musey-text-primary)] hover:bg-[var(--musey-bg-hover)]"
              >
                <Megaphone className="h-3.5 w-3.5 text-[var(--musey-accent)]" />
                {t.sidebar.newChannelButton}
              </button>
              <button
                type="button"
                role="menuitem"
                onClick={() => {
                  setCreateMenuOpen(false);
                  onOpenCreateCommunity('invite');
                }}
                className="flex w-full items-center gap-2 rounded-xl px-3 py-2 text-left text-xs font-medium text-[var(--musey-text-primary)] hover:bg-[var(--musey-bg-hover)]"
              >
                <Link2 className="h-3.5 w-3.5 text-[var(--musey-accent)]" />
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
            className="pointer-events-none absolute left-3.5 h-4 w-4 text-[var(--musey-text-muted)]"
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
              }
            }}
            placeholder={t.sidebar.searchPlaceholder}
            autoComplete="off"
            spellCheck={false}
            className="h-9 w-full rounded-full bg-[var(--musey-bg-elevated)] pr-9 pl-9 text-sm text-[var(--musey-text-primary)] placeholder:text-[var(--musey-text-muted)] focus:ring-2 focus:ring-[var(--musey-accent)]/50 focus:outline-none"
          />
          {hasQuery ? (
            <button
              type="button"
              onClick={() => {
                onSearchChange('');
                setDirectoryMatches([]);
                setCommunityMatches([]);
              }}
              aria-label={t.common.clearSearch}
              className="absolute right-1.5 inline-flex h-7 w-7 items-center justify-center rounded-full text-[var(--musey-text-muted)] hover:bg-[var(--musey-bg-hover)] hover:text-[var(--musey-text-primary)]"
            >
              <X className="h-3.5 w-3.5" aria-hidden="true" />
            </button>
          ) : null}
        </div>
      </div>

      <div
        role="group"
        aria-label={t.sidebar.filtersAria}
        className="flex items-center gap-1 overflow-x-auto px-3.5 pb-2"
      >
        {filters.map(({ id, label }) => {
          const pressed = activeFilter === id;
          return (
            <button
              key={id}
              type="button"
              aria-pressed={pressed}
              onClick={() => onFilterChange(id)}
              className={`shrink-0 rounded-full px-3 py-1 text-xs font-semibold transition-all ${
                pressed
                  ? 'bg-[var(--musey-accent)] text-white shadow-xs'
                  : 'text-[var(--musey-text-secondary)] hover:bg-[var(--musey-bg-hover)] hover:text-[var(--musey-text-primary)]'
              }`}
            >
              {label}
            </button>
          );
        })}
      </div>

      <div className="musey-scroll flex-1 border-t border-[var(--musey-border)]/70 px-1.5 py-1.5">
        {filteredConversations.length > 0 ? (
          <ul>
            {filteredConversations.map((conv) => {
              const selected =
                activeSection === 'chats' && conv.id === selectedConversationId;
              const isSelfLast = conv.lastMessageSenderId === currentUserId;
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

              return (
                <li key={conv.id} className="group">
                  <button
                    type="button"
                    onClick={() => onSelectConversation(conv.id)}
                    className={`flex w-full items-center gap-3 rounded-2xl px-2.5 py-2 text-left transition-colors ${
                      selected
                        ? 'bg-[var(--musey-accent-soft)]'
                        : 'hover:bg-[var(--musey-bg-hover)] active:bg-[var(--musey-bg-active)]'
                    }`}
                  >
                    <UserAvatar
                      name={convTitle}
                      avatarUrl={conv.avatarUrl}
                      isOnline={Boolean(conv.peer && onlineUserIds.has(conv.peer.id))}
                      size="md"
                      className="!h-[52px] !w-[52px] !border-0"
                    />
                    <div className="min-w-0 flex-1 border-b border-[var(--musey-border)]/45 pb-2 group-last:border-b-0">
                      <div className="flex items-baseline justify-between gap-2">
                        <div className="flex min-w-0 items-center gap-1">
                          {conv.type === 'group' ? (
                            <Users
                              className="h-3.5 w-3.5 shrink-0 text-[var(--musey-accent)]"
                              aria-hidden="true"
                            />
                          ) : conv.type === 'channel' ? (
                            <Megaphone
                              className="h-3.5 w-3.5 shrink-0 text-[var(--musey-accent)]"
                              aria-hidden="true"
                            />
                          ) : null}
                          <span className="truncate text-[14px] font-semibold text-[var(--musey-text-primary)]">
                            {convTitle}
                          </span>
                          {conv.isMuted ? (
                            <BellOff
                              className="h-3 w-3 shrink-0 text-[var(--musey-text-muted)]"
                              aria-label={t.chat.mutedBadge}
                            />
                          ) : null}
                        </div>
                        <div className="flex shrink-0 items-center gap-1">
                          {isSelfLast && conv.lastMessageAt && conv.type === 'direct' ? (
                            isLastReadByPeer ? (
                              <CheckCheck
                                className="h-3.5 w-3.5 text-[var(--musey-accent)]"
                                aria-hidden="true"
                              />
                            ) : (
                              <Check
                                className="h-3.5 w-3.5 text-[var(--musey-text-muted)]"
                                aria-hidden="true"
                              />
                            )
                          ) : null}
                          <span className="font-mono text-[11px] text-[var(--musey-text-muted)]">
                            {formatChatTime(conv.lastMessageAt, locale)}
                          </span>
                        </div>
                      </div>
                      <div className="mt-0.5 flex items-center justify-between gap-2">
                        <p className="truncate text-[13px] text-[var(--musey-text-secondary)]">
                          {isSelfLast && normalizedPreview ? (
                            <span className="text-[var(--musey-text-primary)]/80">
                              {t.common.youPrefix}:{' '}
                            </span>
                          ) : null}
                          {previewText}
                        </p>
                        <div className="flex shrink-0 items-center gap-1">
                          {conv.unreadCount > 0 ? (
                            <span
                              aria-label={formatText(t.chat.unreadAria, {
                                count: conv.unreadCount,
                              })}
                              className={`inline-flex h-5 min-w-5 items-center justify-center rounded-full px-1.5 font-mono text-[11px] font-bold text-white ${
                                conv.isMuted
                                  ? 'bg-[var(--musey-text-muted)]/70'
                                  : 'bg-[var(--musey-accent)]'
                              }`}
                            >
                              {conv.unreadCount > 99 ? '99+' : conv.unreadCount}
                            </span>
                          ) : conv.isPinned ? (
                            <Pin
                              className="h-3.5 w-3.5 text-[var(--musey-text-muted)]"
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
        ) : !hasQuery ? (
          <div className="mx-1 mt-3 flex flex-col items-center rounded-2xl border border-dashed border-[var(--musey-border-strong)] bg-[var(--musey-bg-elevated)] px-5 py-7 text-center">
            <div className="mb-3 inline-flex h-11 w-11 items-center justify-center rounded-xl bg-[var(--musey-accent-soft)] text-[var(--musey-accent)]">
              <Sparkles className="h-5 w-5" aria-hidden="true" />
            </div>
            <h2 className="text-sm font-semibold text-[var(--musey-text-primary)]">
              {t.sidebar.chatsEmptyTitle}
            </h2>
            <p className="mt-1.5 max-w-[26ch] text-xs leading-relaxed text-[var(--musey-text-secondary)]">
              {t.sidebar.chatsEmptyDescription}
            </p>
            <div className="mt-4 flex flex-wrap items-center justify-center gap-2">
              <button
                type="button"
                onClick={onOpenNewConversation}
                className="inline-flex h-9 items-center justify-center rounded-xl bg-[var(--musey-accent)] px-3.5 text-xs font-semibold text-white hover:bg-[var(--musey-accent-hover)]"
              >
                {t.sidebar.newChatButton}
              </button>
              <button
                type="button"
                onClick={() => {
                  onOpenSection('chats');
                  onOpenWorkspaceMobile();
                }}
                className="inline-flex h-9 items-center justify-center rounded-xl border border-[var(--musey-border-strong)] bg-[var(--musey-bg-surface)] px-3.5 text-xs font-medium text-[var(--musey-text-primary)] hover:bg-[var(--musey-bg-hover)] md:hidden"
              >
                {t.sidebar.openWorkspaceMobile}
              </button>
            </div>
          </div>
        ) : (
          <p className="px-2 py-4 text-center text-xs text-[var(--musey-text-muted)]">
            {formatText(t.sidebar.chatsEmptyNoMatch, { query: trimmedQuery })}
          </p>
        )}

        {cleanedHandle.length >= 2 ? (
          <div className="mt-4 border-t border-[var(--musey-border)] pt-3">
            <div className="mb-2 flex items-center justify-between px-2">
              <span className="text-[11px] font-semibold tracking-wide text-[var(--musey-text-muted)] uppercase">
                {t.sidebar.directoryMatchesTitle}
              </span>
              {searchingDirectory ? (
                <Loader2
                  className="h-3.5 w-3.5 animate-spin text-[var(--musey-accent)]"
                  aria-hidden="true"
                />
              ) : null}
            </div>

            {directoryChatError ? (
              <p
                role="alert"
                className="mb-2 rounded-xl border border-[var(--musey-danger)] bg-[var(--musey-danger-soft)] px-2.5 py-2 text-xs font-medium text-[var(--musey-danger)]"
              >
                {directoryChatError}
              </p>
            ) : null}

            {!searchingDirectory && directoryMatches.length === 0 ? (
              <p className="px-2 py-2 text-xs text-[var(--musey-text-muted)]">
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
                      className="flex items-center justify-between gap-2 rounded-xl px-2 py-1.5 hover:bg-[var(--musey-bg-hover)]"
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
                          <p className="truncate text-xs font-semibold text-[var(--musey-text-primary)]">
                            {person.displayName}
                          </p>
                          <p className="truncate font-mono text-[11px] text-[var(--musey-accent)]">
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
                            className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-[var(--musey-border)] bg-[var(--musey-bg-elevated)] text-[var(--musey-text-secondary)] hover:text-[var(--musey-text-primary)]"
                          >
                            <User className="h-3.5 w-3.5" aria-hidden="true" />
                          </button>
                        ) : null}
                        <button
                          type="button"
                          disabled={Boolean(openingUserId)}
                          onClick={() => void handleOpenSearchedChat(person.id)}
                          className="inline-flex h-8 items-center gap-1 rounded-lg bg-[var(--musey-accent-soft)] px-2.5 text-[11px] font-semibold text-[var(--musey-accent)] hover:opacity-90 disabled:opacity-60"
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

            {communityMatches.length > 0 ? (
              <div className="mt-4 border-t border-[var(--musey-border)] pt-3">
                <div className="mb-2 flex items-center justify-between px-2">
                  <span className="text-[11px] font-semibold tracking-wide text-[var(--musey-text-muted)] uppercase">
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
                          className="flex w-full items-center justify-between gap-2.5 rounded-xl px-2.5 py-2 text-left hover:bg-[var(--musey-bg-hover)] disabled:opacity-60"
                        >
                          <div className="flex min-w-0 items-center gap-2.5">
                            <UserAvatar
                              name={community.title}
                              avatarUrl={community.avatarUrl}
                              size="sm"
                            />
                            <div className="min-w-0">
                              <p className="flex items-center gap-1 truncate text-xs font-semibold text-[var(--musey-text-primary)]">
                                {community.type === 'channel' ? (
                                  <Megaphone className="h-3 w-3 shrink-0 text-[var(--musey-accent)]" />
                                ) : (
                                  <Users className="h-3 w-3 shrink-0 text-[var(--musey-accent)]" />
                                )}
                                <span className="truncate">{community.title}</span>
                              </p>
                              <p className="truncate font-mono text-[11px] text-[var(--musey-text-muted)]">
                                {community.username ? `@${community.username} · ` : ''}
                                {formatText(t.sidebar.membersCount, {
                                  count: community.memberCount,
                                })}
                              </p>
                            </div>
                          </div>
                          <span className="inline-flex shrink-0 items-center gap-1 rounded-lg bg-[var(--musey-accent-soft)] px-2 py-1 text-[11px] font-semibold text-[var(--musey-accent)]">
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
    </aside>
  );
}

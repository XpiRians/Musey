'use client';

import { useEffect, useId, useState } from 'react';
import {
  AlertCircle,
  Loader2,
  Megaphone,
  MessageSquare,
  Search,
  User,
  UserMinus,
  UserPlus,
  Users,
  X,
} from 'lucide-react';
import type {
  ContactItem,
  ConversationSummary,
  PublicConversationSearchResult,
  PublicUserSummary,
} from '@/contracts';
import {
  joinCommunityApi,
  searchPublicCommunitiesApi,
  searchUsersApi,
} from '@/client/api-client';
import { formatText, translateApiError } from '@/i18n';
import { useI18n } from '@/i18n/I18nProvider';
import { UserAvatar } from '@/components/common/UserAvatar';
import type { UiActionResult } from './types';

interface ContactsWorkspaceProps {
  contacts: ContactItem[];
  contactsLoading: boolean;
  contactsError: string | null;
  onlineUserIds: Set<string>;
  onAddContact: (userId: string) => Promise<UiActionResult>;
  onRemoveContact: (userId: string) => Promise<UiActionResult>;
  onOpenChat: (userId: string) => Promise<UiActionResult>;
  onOpenProfile: (userId: string) => void;
  onCommunityJoined?: (conversation: ConversationSummary) => void;
  onSelectConversation?: (conversationId: string) => void;
}

export function ContactsWorkspace({
  contacts,
  contactsLoading,
  contactsError,
  onlineUserIds,
  onAddContact,
  onRemoveContact,
  onOpenChat,
  onOpenProfile,
  onCommunityJoined,
  onSelectConversation,
}: ContactsWorkspaceProps) {
  const { locale, t } = useI18n();
  const searchInputId = useId();
  const [query, setQuery] = useState('');
  const [searching, setSearching] = useState(false);
  const [searchError, setSearchError] = useState<string | null>(null);
  const [results, setResults] = useState<PublicUserSummary[]>([]);
  const [communityResults, setCommunityResults] = useState<
    PublicConversationSearchResult[]
  >([]);
  const [inviteInvalidError, setInviteInvalidError] = useState<string | null>(
    null,
  );
  const [joiningCommunityId, setJoiningCommunityId] = useState<string | null>(
    null,
  );
  const [statusNote, setStatusNote] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [busyUserId, setBusyUserId] = useState<string | null>(null);

  const contactIds = new Set(contacts.map((c) => c.contactUserId));
  const cleanedQuery = query.trim().replace(/^@+/, '');

  useEffect(() => {
    if (cleanedQuery.length < 2) {
      return;
    }

    const controller = new AbortController();
    const timer = window.setTimeout(async () => {
      setSearching(true);
      setSearchError(null);
      setInviteInvalidError(null);
      try {
        const [usersRes, communitiesRes] = await Promise.all([
          searchUsersApi(cleanedQuery, 15, controller.signal),
          searchPublicCommunitiesApi(cleanedQuery, controller.signal),
        ]);
        if (!usersRes.ok) {
          setSearchError(
            translateApiError(locale, usersRes.error.code, usersRes.error.message),
          );
          setResults([]);
        } else {
          setResults(usersRes.data);
        }
        if (communitiesRes.ok) {
          setCommunityResults(communitiesRes.data);
          if (communitiesRes.meta?.inviteInvalid) {
            setInviteInvalidError(t.community.inviteInvalidOrExpired);
          }
        } else {
          setCommunityResults([]);
        }
      } catch (err) {
        if (err instanceof DOMException && err.name === 'AbortError') return;
        setSearchError(t.apiErrors.fallback);
      } finally {
        setSearching(false);
      }
    }, 300);

    return () => {
      window.clearTimeout(timer);
      controller.abort();
    };
  }, [cleanedQuery, locale, t.apiErrors.fallback, t.community.inviteInvalidOrExpired]);

  const handleJoinCommunity = async (
    community: PublicConversationSearchResult,
  ) => {
    if (community.isMember) {
      onSelectConversation?.(community.id);
      return;
    }
    if (joiningCommunityId) return;
    setJoiningCommunityId(community.id);
    setActionError(null);
    try {
      const res = await joinCommunityApi(
        community.inviteCode
          ? { code: community.inviteCode }
          : { conversationId: community.id },
      );
      if (!res.ok) {
        setActionError(
          res.error.code === 'NOT_FOUND' && community.inviteCode
            ? t.community.inviteInvalidOrExpired
            : translateApiError(locale, res.error.code, res.error.message),
        );
        return;
      }
      setCommunityResults((prev) =>
        prev.map((item) =>
          item.id === community.id ? { ...item, isMember: true } : item,
        ),
      );
      onCommunityJoined?.(res.data);
    } finally {
      setJoiningCommunityId(null);
    }
  };

  const handleAdd = async (userId: string) => {
    setBusyUserId(userId);
    setStatusNote(null);
    setActionError(null);
    try {
      const result = await onAddContact(userId);
      if (result.ok) {
        setStatusNote(t.contacts.contactAdded);
      } else {
        setActionError(result.error);
      }
    } finally {
      setBusyUserId(null);
    }
  };

  const handleRemove = async (userId: string) => {
    setBusyUserId(userId);
    setStatusNote(null);
    setActionError(null);
    try {
      const result = await onRemoveContact(userId);
      if (result.ok) {
        setStatusNote(t.contacts.contactRemoved);
      } else {
        setActionError(result.error);
      }
    } finally {
      setBusyUserId(null);
    }
  };

  const handleChat = async (userId: string) => {
    setBusyUserId(userId);
    setActionError(null);
    try {
      const result = await onOpenChat(userId);
      if (!result.ok) {
        setActionError(result.error);
      }
    } finally {
      setBusyUserId(null);
    }
  };

  return (
    <div className="mx-auto flex w-full max-w-3xl flex-col gap-6 px-5 py-6 sm:px-8">
      <div>
        <h2 className="text-lg font-semibold tracking-tight text-[var(--musey-text-primary)]">
          {t.contacts.title}
        </h2>
        <p className="mt-1 text-sm text-[var(--musey-text-secondary)]">
          {t.contacts.subtitle}
        </p>
      </div>

      <div className="rounded-2xl border border-[var(--musey-border)] bg-[var(--musey-bg-surface)] p-4">
        <label
          htmlFor={searchInputId}
          className="mb-2 block text-xs font-semibold tracking-wide text-[var(--musey-text-secondary)] uppercase"
        >
          {t.contacts.searchLabel}
        </label>
        <div className="relative flex items-center">
          <Search
            className="pointer-events-none absolute left-3.5 h-4 w-4 text-[var(--musey-text-muted)]"
            aria-hidden="true"
          />
          <input
            id={searchInputId}
            type="search"
            value={query}
            onChange={(e) => {
              const next = e.target.value;
              setQuery(next);
              if (next.trim().replace(/^@+/, '').length < 2) {
                setResults([]);
                setCommunityResults([]);
                setInviteInvalidError(null);
                setSearchError(null);
              }
            }}
            placeholder={t.contacts.searchPlaceholder}
            autoComplete="off"
            autoCorrect="off"
            autoCapitalize="none"
            spellCheck={false}
            className="musey-input w-full rounded-xl border border-[var(--musey-border-strong)] bg-[var(--musey-bg-elevated)] pr-10 pl-10 text-sm text-[var(--musey-text-primary)] placeholder:text-[var(--musey-text-muted)] focus:border-[var(--musey-accent)]"
          />
          {query ? (
            <button
              type="button"
              onClick={() => {
                setQuery('');
                setResults([]);
                setCommunityResults([]);
                setInviteInvalidError(null);
                setSearchError(null);
              }}
              aria-label={t.common.clearSearch}
              className="absolute right-2 inline-flex h-8 w-8 items-center justify-center rounded-lg text-[var(--musey-text-muted)] hover:bg-[var(--musey-bg-hover)] hover:text-[var(--musey-text-primary)]"
            >
              <X className="h-4 w-4" aria-hidden="true" />
            </button>
          ) : null}
        </div>

        {statusNote ? (
          <p
            role="status"
            className="mt-3 rounded-xl border border-[var(--musey-teal)] bg-[var(--musey-teal-soft)] px-3 py-2 text-xs font-medium text-[var(--musey-text-primary)]"
          >
            {statusNote}
          </p>
        ) : null}

        {actionError ? (
          <div
            role="alert"
            className="mt-3 flex items-start gap-2 rounded-xl border border-[var(--musey-danger)] bg-[var(--musey-danger-soft)] p-3 text-xs font-medium text-[var(--musey-danger)]"
          >
            <AlertCircle
              className="mt-0.5 h-4 w-4 shrink-0"
              aria-hidden="true"
            />
            <span>{actionError}</span>
          </div>
        ) : null}

        {cleanedQuery.length === 1 ? (
          <p className="mt-3 text-xs text-[var(--musey-text-muted)]">
            {t.sidebar.searchMinChars}
          </p>
        ) : null}

        {cleanedQuery.length >= 2 ? (
          <div className="mt-4 space-y-2">
            <div className="flex items-center justify-between">
              <h3 className="text-xs font-semibold tracking-wide text-[var(--musey-text-muted)] uppercase">
                {t.contacts.searchResultsTitle}
              </h3>
              {searching ? (
                <Loader2
                  className="h-3.5 w-3.5 animate-spin text-[var(--musey-accent)]"
                  aria-hidden="true"
                />
              ) : null}
            </div>

            {searchError ? (
              <div
                role="alert"
                className="flex items-start gap-2 rounded-xl border border-[var(--musey-danger)] bg-[var(--musey-danger-soft)] p-3 text-xs font-medium text-[var(--musey-danger)]"
              >
                <AlertCircle
                  className="mt-0.5 h-4 w-4 shrink-0"
                  aria-hidden="true"
                />
                <span>{searchError}</span>
              </div>
            ) : !searching &&
              results.length === 0 &&
              communityResults.length === 0 &&
              !inviteInvalidError ? (
              <p className="rounded-xl border border-dashed border-[var(--musey-border)] px-3 py-4 text-center text-xs text-[var(--musey-text-muted)]">
                {formatText(t.sidebar.noDirectoryMatches, {
                  query: cleanedQuery,
                })}
              </p>
            ) : (
              <div className="space-y-3">
                {inviteInvalidError ? (
                  <p
                    role="alert"
                    className="rounded-xl border border-[var(--musey-danger)] bg-[var(--musey-danger-soft)] px-3 py-2 text-xs font-medium text-[var(--musey-danger)]"
                  >
                    {inviteInvalidError}
                  </p>
                ) : null}

                {communityResults.length > 0 ? (
                  <ul className="space-y-2">
                    {communityResults.map((community) => {
                      const joining = joiningCommunityId === community.id;
                      return (
                        <li
                          key={community.id}
                          className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[var(--musey-border)] bg-[var(--musey-bg-elevated)] p-3"
                        >
                          <div className="flex min-w-0 items-center gap-3">
                            <UserAvatar
                              name={community.title}
                              avatarUrl={community.avatarUrl}
                              size="md"
                            />
                            <div className="min-w-0">
                              <p className="flex items-center gap-1.5 truncate text-sm font-semibold text-[var(--musey-text-primary)]">
                                {community.type === 'channel' ? (
                                  <Megaphone className="h-3.5 w-3.5 shrink-0 text-[var(--musey-accent)]" />
                                ) : (
                                  <Users className="h-3.5 w-3.5 shrink-0 text-[var(--musey-accent)]" />
                                )}
                                <span className="truncate">{community.title}</span>
                              </p>
                              <p className="truncate font-mono text-xs text-[var(--musey-text-muted)]">
                                {community.username ? `@${community.username} · ` : ''}
                                {formatText(t.sidebar.membersCount, {
                                  count: community.memberCount,
                                })}
                              </p>
                            </div>
                          </div>
                          <button
                            type="button"
                            disabled={Boolean(joiningCommunityId)}
                            onClick={() => void handleJoinCommunity(community)}
                            className="inline-flex h-9 items-center gap-1.5 rounded-lg bg-[var(--musey-accent)] px-3 text-xs font-semibold text-white hover:bg-[var(--musey-accent-hover)] disabled:opacity-60"
                          >
                            {joining ? (
                              <Loader2
                                className="h-3.5 w-3.5 animate-spin"
                                aria-hidden="true"
                              />
                            ) : null}
                            <span>
                              {community.isMember
                                ? t.sidebar.openCommunityBtn
                                : t.sidebar.joinCommunityBtn}
                            </span>
                          </button>
                        </li>
                      );
                    })}
                  </ul>
                ) : null}

                {results.length > 0 ? (
                  <ul className="space-y-2">
                {results.map((person) => {
                  const isSaved = contactIds.has(person.id);
                  const busy = busyUserId === person.id;
                  return (
                    <li
                      key={person.id}
                      className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[var(--musey-border)] bg-[var(--musey-bg-elevated)] p-3"
                    >
                      <button
                        type="button"
                        onClick={() => onOpenProfile(person.id)}
                        className="flex min-w-0 flex-1 items-center gap-3 text-left"
                      >
                        <UserAvatar
                          name={person.displayName}
                          avatarUrl={person.avatarUrl}
                          isOnline={onlineUserIds.has(person.id)}
                          size="md"
                        />
                        <div className="min-w-0">
                          <p className="truncate text-sm font-semibold text-[var(--musey-text-primary)]">
                            {person.displayName}
                          </p>
                          <p className="truncate font-mono text-xs text-[var(--musey-accent)]">
                            @{person.username}
                          </p>
                        </div>
                      </button>

                      <div className="flex shrink-0 items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => onOpenProfile(person.id)}
                          aria-label={`${t.contacts.viewProfile}: ${person.displayName}`}
                          className="inline-flex h-9 items-center justify-center rounded-lg border border-[var(--musey-border-strong)] px-2.5 text-xs font-medium text-[var(--musey-text-secondary)] hover:bg-[var(--musey-bg-hover)] hover:text-[var(--musey-text-primary)]"
                        >
                          <User className="h-3.5 w-3.5" aria-hidden="true" />
                        </button>

                        {isSaved ? (
                          <button
                            type="button"
                            disabled={busy}
                            onClick={() => handleRemove(person.id)}
                            className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-[var(--musey-border-strong)] px-2.5 text-xs font-medium text-[var(--musey-text-primary)] hover:bg-[var(--musey-bg-hover)] disabled:opacity-60"
                          >
                            <UserMinus className="h-3.5 w-3.5" aria-hidden="true" />
                            <span>{t.contacts.removeContact}</span>
                          </button>
                        ) : (
                          <button
                            type="button"
                            disabled={busy}
                            onClick={() => handleAdd(person.id)}
                            className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-[var(--musey-border-strong)] px-2.5 text-xs font-medium text-[var(--musey-text-primary)] hover:bg-[var(--musey-bg-hover)] disabled:opacity-60"
                          >
                            <UserPlus className="h-3.5 w-3.5" aria-hidden="true" />
                            <span>{t.contacts.addContact}</span>
                          </button>
                        )}

                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => handleChat(person.id)}
                          className="inline-flex h-9 items-center gap-1.5 rounded-lg bg-[var(--musey-accent)] px-3 text-xs font-semibold text-white hover:bg-[var(--musey-accent-hover)] disabled:opacity-60"
                        >
                          <MessageSquare className="h-3.5 w-3.5" aria-hidden="true" />
                          <span>{t.contacts.openChat}</span>
                        </button>
                      </div>
                    </li>
                  );
                })}
              </ul>
                ) : null}
              </div>
            )}
          </div>
        ) : null}
      </div>

      <section className="rounded-2xl border border-[var(--musey-border)] bg-[var(--musey-bg-surface)] p-4">
        <div className="mb-3 flex items-center justify-between">
          <h3 className="text-xs font-semibold tracking-wide text-[var(--musey-text-secondary)] uppercase">
            {t.contacts.savedContactsTitle}
          </h3>
          <span className="font-mono text-xs text-[var(--musey-text-muted)]">
            {contacts.length}
          </span>
        </div>

        {contactsError ? (
          <div
            role="alert"
            className="flex items-start gap-2 rounded-xl border border-[var(--musey-danger)] bg-[var(--musey-danger-soft)] p-3 text-xs font-medium text-[var(--musey-danger)]"
          >
            <AlertCircle
              className="mt-0.5 h-4 w-4 shrink-0"
              aria-hidden="true"
            />
            <span>{contactsError}</span>
          </div>
        ) : contactsLoading ? (
          <p className="py-6 text-center text-xs text-[var(--musey-text-muted)]">
            {t.common.loading}
          </p>
        ) : contacts.length === 0 ? (
          <div className="flex flex-col items-center rounded-xl border border-dashed border-[var(--musey-border)] px-4 py-8 text-center">
            <div className="mb-2.5 inline-flex h-11 w-11 items-center justify-center rounded-xl bg-[var(--musey-accent-soft)] text-[var(--musey-accent)]">
              <Users className="h-5 w-5" aria-hidden="true" />
            </div>
            <p className="text-sm font-semibold text-[var(--musey-text-primary)]">
              {t.contacts.emptyContactsTitle}
            </p>
            <p className="mt-1 max-w-[34ch] text-xs leading-relaxed text-[var(--musey-text-secondary)]">
              {t.contacts.emptyContactsDesc}
            </p>
          </div>
        ) : (
          <ul className="space-y-2">
            {contacts.map((contact) => {
              const busy = busyUserId === contact.contactUserId;
              return (
                <li
                  key={contact.contactUserId}
                  className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[var(--musey-border)] bg-[var(--musey-bg-elevated)] p-3"
                >
                  <button
                    type="button"
                    onClick={() => onOpenProfile(contact.contactUserId)}
                    className="flex min-w-0 flex-1 items-center gap-3 text-left"
                  >
                    <UserAvatar
                      name={contact.user.displayName}
                      avatarUrl={contact.user.avatarUrl}
                      isOnline={onlineUserIds.has(contact.contactUserId)}
                      size="md"
                    />
                    <div className="min-w-0">
                      <p className="truncate text-sm font-semibold text-[var(--musey-text-primary)]">
                        {contact.user.displayName}
                      </p>
                      <p className="truncate font-mono text-xs text-[var(--musey-accent)]">
                        @{contact.user.username}
                      </p>
                    </div>
                  </button>

                  <div className="flex shrink-0 items-center gap-1.5">
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => handleRemove(contact.contactUserId)}
                      className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-[var(--musey-border-strong)] px-2.5 text-xs font-medium text-[var(--musey-text-secondary)] hover:bg-[var(--musey-bg-hover)] hover:text-[var(--musey-text-primary)] disabled:opacity-60"
                    >
                      <UserMinus className="h-3.5 w-3.5" aria-hidden="true" />
                      <span>{t.contacts.removeContact}</span>
                    </button>

                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => handleChat(contact.contactUserId)}
                      className="inline-flex h-9 items-center gap-1.5 rounded-lg bg-[var(--musey-accent)] px-3 text-xs font-semibold text-white hover:bg-[var(--musey-accent-hover)] disabled:opacity-60"
                    >
                      <MessageSquare className="h-3.5 w-3.5" aria-hidden="true" />
                      <span>{t.contacts.openChat}</span>
                    </button>
                  </div>
                </li>
              );
            })}
          </ul>
        )}
      </section>
    </div>
  );
}

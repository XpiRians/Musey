'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import {
  AlertCircle,
  Ban,
  Check,
  Copy,
  Crown,
  Link2,
  Loader2,
  LogOut,
  Search,
  Settings,
  Shield,
  Trash2,
  Upload,
  UserPlus,
  Users,
} from 'lucide-react';
import type {
  ContactItem,
  ConversationBanItem,
  ConversationInviteItem,
  ConversationMemberItem,
  ConversationSummary,
  GroupAdminPermissions,
  GroupMemberPermissions,
} from '@/contracts';
import {
  createCommunityInviteApi,
  inviteCommunityMembersApi,
  leaveCommunityApi,
  listCommunityBansApi,
  listCommunityInvitesApi,
  listCommunityMembersApi,
  manageCommunityMemberApi,
  removeOrBanMemberApi,
  revokeCommunityInviteApi,
  transferOwnershipApi,
  unbanMemberApi,
  updateConversationDetailsApi,
  uploadConversationAvatarApi,
} from '@/client/api-client';
import { translateApiError } from '@/i18n';
import { useI18n } from '@/i18n/I18nProvider';
import { ModalDialog } from '@/components/common/ModalDialog';
import { UserAvatar } from '@/components/common/UserAvatar';

interface CommunityManageModalProps {
  open: boolean;
  conversation: ConversationSummary;
  allConversations: ConversationSummary[];
  contacts: ContactItem[];
  currentUserId: string;
  onClose: () => void;
  onRefresh: () => Promise<void>;
  onLeftConversation: (convId: string) => void;
}

type ManageTab = 'info' | 'members' | 'invites' | 'bans' | 'settings';

const GROUP_ADMIN_PERM_KEYS: Array<keyof GroupAdminPermissions> = [
  'canDeleteMessages',
  'canBanUsers',
  'canRestrictMembers',
  'canInviteUsers',
  'canChangeInfo',
  'canManageAvatar',
  'canPinMessages',
  'canManageTopics',
  'canPromoteAdmins',
  'canManageInvites',
];

const CHANNEL_ADMIN_PERM_KEYS: Array<keyof GroupAdminPermissions> = [
  'canPostMessages',
  'canEditMessages',
  'canDeleteMessages',
  'canInviteUsers',
  'canChangeInfo',
  'canManageAvatar',
  'canPinMessages',
  'canPromoteAdmins',
  'canManageInvites',
  'canBanUsers',
];

const GROUP_MEMBER_PERM_KEYS: Array<keyof GroupMemberPermissions> = [
  'canSendMessages',
  'canSendMedia',
  'canSendDocuments',
  'canSendVoice',
  'canAddMembers',
  'canCreateTopics',
  'canPinMessages',
];

export function CommunityManageModal({
  open,
  conversation,
  allConversations,
  contacts,
  currentUserId,
  onClose,
  onRefresh,
  onLeftConversation,
}: CommunityManageModalProps) {
  const { locale, t } = useI18n();
  const avatarInputRef = useRef<HTMLInputElement>(null);

  const isOwner = conversation.myRole === 'owner';
  const myPerms = conversation.myAdminPermissions ?? {};
  const canChangeInfo = isOwner || Boolean(myPerms.canChangeInfo);
  const canManageAvatar = isOwner || Boolean(myPerms.canManageAvatar);
  const canManageInvites = isOwner || Boolean(myPerms.canManageInvites);
  const canBanUsers = isOwner || Boolean(myPerms.canBanUsers);
  const canPromoteAdmins = isOwner || Boolean(myPerms.canPromoteAdmins);
  const canRestrictMembers = isOwner || Boolean(myPerms.canRestrictMembers);
  const canInviteUsers =
    isOwner ||
    Boolean(myPerms.canInviteUsers) ||
    (conversation.type === 'group' &&
      conversation.defaultMemberPermissions?.canAddMembers !== false);

  const [tab, setTab] = useState<ManageTab>('info');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  // Members pagination & search
  const [members, setMembers] = useState<ConversationMemberItem[]>([]);
  const [membersHasMore, setMembersHasMore] = useState(false);
  const [membersOffset, setMembersOffset] = useState(0);
  const [memberSearch, setMemberSearch] = useState('');
  const [loadingMembers, setLoadingMembers] = useState(false);
  const [editingMemberId, setEditingMemberId] = useState<string | null>(null);
  const [adminDraftPerms, setAdminDraftPerms] = useState<Partial<GroupAdminPermissions>>({});

  // Invites & Bans
  const [invites, setInvites] = useState<ConversationInviteItem[]>([]);
  const [copiedCode, setCopiedCode] = useState<string | null>(null);
  const [bans, setBans] = useState<ConversationBanItem[]>([]);

  // Settings form
  const [title, setTitle] = useState(conversation.title);
  const [description, setDescription] = useState(conversation.description ?? '');
  const [isPublic, setIsPublic] = useState(Boolean(conversation.isPublic));
  const [username, setUsername] = useState(conversation.handle ?? '');
  const [hideMembers, setHideMembers] = useState(Boolean(conversation.hideMembers));
  const [topicsEnabled, setTopicsEnabled] = useState(Boolean(conversation.topicsEnabled));
  const [linkedGroupId, setLinkedGroupId] = useState<string>(
    conversation.linkedDiscussionGroupId ?? '',
  );
  const [defaultPerms, setDefaultPerms] = useState<Partial<GroupMemberPermissions>>(
    conversation.defaultMemberPermissions ?? {},
  );

  const [membersLoadedAtMs, setMembersLoadedAtMs] = useState(0);

  const loadMembersPage = useCallback(
    async (offset = 0, append = false, query?: string) => {
      setLoadingMembers(true);
      try {
        const res = await listCommunityMembersApi(conversation.id, {
          q: query,
          offset,
          limit: 30,
        });
        if (res.ok) {
          setMembers((prev) => (append ? [...prev, ...res.data] : res.data));
          setMembersHasMore(Boolean(res.meta?.hasMore));
          setMembersOffset(offset + res.data.length);
          setMembersLoadedAtMs(Date.now());
        }
      } finally {
        setLoadingMembers(false);
      }
    },
    [conversation.id],
  );

  useEffect(() => {
    if (!open) return;
    if (tab === 'members') {
      const timer = window.setTimeout(() => {
        void loadMembersPage(0, false, memberSearch);
      }, 0);
      return () => window.clearTimeout(timer);
    } else if (tab === 'invites' && canManageInvites) {
      void listCommunityInvitesApi(conversation.id).then((res) => {
        if (res.ok) setInvites(res.data);
      });
    } else if (tab === 'bans' && canBanUsers) {
      void listCommunityBansApi(conversation.id).then((res) => {
        if (res.ok) setBans(res.data);
      });
    }
  }, [canBanUsers, canManageInvites, conversation.id, loadMembersPage, memberSearch, open, tab]);

  const handleSaveSettings = async (e: React.FormEvent) => {
    e.preventDefault();
    if (busy) return;
    setBusy(true);
    setError(null);
    try {
      const res = await updateConversationDetailsApi(conversation.id, {
        title: canChangeInfo ? title.trim() : undefined,
        description: canChangeInfo ? description.trim() : undefined,
        isPublic: canChangeInfo ? isPublic : undefined,
        username: canChangeInfo && isPublic ? username.trim().replace(/^@+/, '') : undefined,
        hideMembers: canChangeInfo ? hideMembers : undefined,
        topicsEnabled:
          conversation.type === 'group' && (isOwner || Boolean(myPerms.canManageTopics))
            ? topicsEnabled
            : undefined,
        defaultMemberPermissions:
          conversation.type === 'group' && canChangeInfo ? defaultPerms : undefined,
        linkedDiscussionGroupId:
          conversation.type === 'channel' && canChangeInfo
            ? linkedGroupId || null
            : undefined,
      });
      if (!res.ok) {
        setError(translateApiError(locale, res.error.code, res.error.message));
        return;
      }
      await onRefresh();
    } finally {
      setBusy(false);
    }
  };

  const handleLeave = async () => {
    if (busy) return;
    setBusy(true);
    setError(null);
    try {
      const res = await leaveCommunityApi(conversation.id);
      if (!res.ok) {
        setError(translateApiError(locale, res.error.code, res.error.message));
        return;
      }
      onLeftConversation(conversation.id);
      onClose();
    } finally {
      setBusy(false);
    }
  };

  const adminPermKeys =
    conversation.type === 'channel' ? CHANNEL_ADMIN_PERM_KEYS : GROUP_ADMIN_PERM_KEYS;

  const ownedGroups = allConversations.filter(
    (c) =>
      c.type === 'group' &&
      (c.myRole === 'owner' || Boolean(c.myAdminPermissions?.canChangeInfo)),
  );

  const memberIdsSet = new Set(members.map((m) => m.userId));
  const invitableContacts = contacts.filter((c) => !memberIdsSet.has(c.contactUserId));

  return (
    <ModalDialog
      open={open}
      onClose={onClose}
      title={conversation.title}
      subtitle={
        conversation.handle
          ? `@${conversation.handle} · ${conversation.memberCount ?? 0}`
          : `${conversation.memberCount ?? 0}`
      }
      closeLabel={t.common.close}
    >
      <div className="space-y-4">
        <div className="flex flex-wrap gap-1 border-b border-[var(--musey-border)] pb-2 text-xs">
          {(
            [
              { id: 'info', label: t.community.infoTab, show: true },
              { id: 'members', label: t.community.membersTab, show: true },
              { id: 'invites', label: t.community.invitesTab, show: canManageInvites },
              { id: 'bans', label: t.community.bansTab, show: canBanUsers },
              { id: 'settings', label: t.community.settingsTab, show: canChangeInfo || canManageAvatar },
            ] as Array<{ id: ManageTab; label: string; show: boolean }>
          )
            .filter((x) => x.show)
            .map((item) => (
              <button
                key={item.id}
                type="button"
                onClick={() => {
                  setError(null);
                  setTab(item.id);
                }}
                className={`rounded-lg px-2.5 py-1.5 font-medium transition-colors ${
                  tab === item.id
                    ? 'bg-[var(--musey-accent-soft)] text-[var(--musey-accent)]'
                    : 'text-[var(--musey-text-secondary)] hover:bg-[var(--musey-bg-hover)]'
                }`}
              >
                {item.label}
              </button>
            ))}
        </div>

        {error ? (
          <div
            role="alert"
            className="flex items-start gap-2 rounded-xl border border-[var(--musey-danger)] bg-[var(--musey-danger-soft)] px-3 py-2 text-xs font-medium text-[var(--musey-danger)]"
          >
            <AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden="true" />
            <span>{error}</span>
          </div>
        ) : null}

        {tab === 'info' ? (
          <div className="space-y-4">
            <div className="flex items-center gap-3">
              <UserAvatar
                name={conversation.title}
                avatarUrl={conversation.avatarUrl}
                size="lg"
              />
              <div className="min-w-0">
                <h3 className="truncate text-base font-bold text-[var(--musey-text-primary)]">
                  {conversation.title}
                </h3>
                {conversation.handle ? (
                  <p className="font-mono text-xs text-[var(--musey-accent)]">
                    @{conversation.handle}
                  </p>
                ) : null}
                <p className="mt-0.5 text-xs text-[var(--musey-text-muted)]">
                  {conversation.memberCount ?? 0} ·{' '}
                  {conversation.isPublic
                    ? t.community.visibilityPublic
                    : t.community.visibilityPrivate}
                </p>
              </div>
            </div>

            {conversation.description ? (
              <p className="rounded-xl border border-[var(--musey-border)] bg-[var(--musey-bg-elevated)] p-3 text-xs leading-relaxed text-[var(--musey-text-secondary)]">
                {conversation.description}
              </p>
            ) : null}

            {canManageAvatar ? (
              <div>
                <input
                  ref={avatarInputRef}
                  type="file"
                  accept="image/jpeg,image/png,image/webp"
                  onChange={async (e) => {
                    const file = e.target.files?.[0];
                    e.target.value = '';
                    if (!file) return;
                    setBusy(true);
                    setError(null);
                    try {
                      const res = await uploadConversationAvatarApi(conversation.id, file);
                      if (!res.ok) setError(res.error.message);
                      else await onRefresh();
                    } finally {
                      setBusy(false);
                    }
                  }}
                  className="visually-hidden"
                />
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => avatarInputRef.current?.click()}
                  className="inline-flex h-9 items-center gap-1.5 rounded-xl border border-[var(--musey-border-strong)] bg-[var(--musey-bg-elevated)] px-3 text-xs font-medium text-[var(--musey-text-primary)] hover:bg-[var(--musey-bg-hover)]"
                >
                  <Upload className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>{t.community.uploadGroupAvatarBtn}</span>
                </button>
              </div>
            ) : null}

            {!isOwner ? (
              <div className="border-t border-[var(--musey-border)] pt-3">
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => void handleLeave()}
                  className="inline-flex h-9 items-center gap-1.5 rounded-xl border border-[var(--musey-danger)]/50 px-3 text-xs font-semibold text-[var(--musey-danger)] hover:bg-[var(--musey-danger-soft)]"
                >
                  <LogOut className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>
                    {conversation.type === 'channel'
                      ? t.community.leaveChannelBtn
                      : t.community.leaveGroupBtn}
                  </span>
                </button>
              </div>
            ) : null}
          </div>
        ) : null}

        {tab === 'members' ? (
          <div className="space-y-3">
            {conversation.hideMembers && !canChangeInfo && conversation.myRole !== 'admin' ? (
              <div className="rounded-xl border border-[var(--musey-border)] bg-[var(--musey-bg-elevated)] p-3 text-xs text-[var(--musey-text-secondary)]">
                {t.community.membersHiddenNotice}
              </div>
            ) : (
              <>
                <div className="relative">
                  <Search
                    className="pointer-events-none absolute top-2.5 left-3 h-3.5 w-3.5 text-[var(--musey-text-muted)]"
                    aria-hidden="true"
                  />
                  <input
                    type="text"
                    value={memberSearch}
                    onChange={(e) => setMemberSearch(e.target.value)}
                    placeholder={t.community.searchMembersPlaceholder}
                    className="musey-input w-full rounded-xl border border-[var(--musey-border-strong)] bg-[var(--musey-bg-elevated)] pr-3 pl-8 text-xs text-[var(--musey-text-primary)]"
                  />
                </div>

                {canInviteUsers && invitableContacts.length > 0 ? (
                  <div className="rounded-xl border border-[var(--musey-border)] bg-[var(--musey-bg-elevated)] p-2.5">
                    <p className="mb-1.5 flex items-center gap-1 text-[11px] font-semibold text-[var(--musey-text-muted)]">
                      <UserPlus className="h-3 w-3" aria-hidden="true" />
                      <span>{t.community.initialMembersLabel}</span>
                    </p>
                    <div className="flex flex-wrap gap-1.5">
                      {invitableContacts.slice(0, 6).map((c) => (
                        <button
                          key={c.contactUserId}
                          type="button"
                          onClick={async () => {
                            setBusy(true);
                            const res = await inviteCommunityMembersApi(conversation.id, [
                              c.contactUserId,
                            ]);
                            setBusy(false);
                            if (res.ok) {
                              await loadMembersPage(0, false, memberSearch);
                              await onRefresh();
                            } else {
                              setError(res.error.message);
                            }
                          }}
                          className="rounded-lg border border-[var(--musey-border-strong)] bg-[var(--musey-bg-surface)] px-2 py-1 text-[11px] font-medium text-[var(--musey-text-primary)] hover:border-[var(--musey-accent)]"
                        >
                          + {c.user.displayName}
                        </button>
                      ))}
                    </div>
                  </div>
                ) : null}

                {loadingMembers && members.length === 0 ? (
                  <p className="py-4 text-center text-xs text-[var(--musey-text-muted)]">
                    {t.common.loading}
                  </p>
                ) : (
                  <ul className="max-h-72 space-y-2 overflow-y-auto pr-1">
                    {members.map((m) => {
                      const isTargetOwner = m.role === 'owner';
                      const isSelf = m.userId === currentUserId;
                      const isRestricted = Boolean(
                        m.restrictedUntil &&
                          Date.parse(m.restrictedUntil) > membersLoadedAtMs,
                      );
                      const isEditing = editingMemberId === m.userId;

                      return (
                        <li
                          key={m.userId}
                          className="rounded-xl border border-[var(--musey-border)] bg-[var(--musey-bg-elevated)] p-2.5 text-xs"
                        >
                          <div className="flex items-center justify-between gap-2">
                            <div className="flex min-w-0 items-center gap-2">
                              <UserAvatar
                                name={m.user.displayName}
                                avatarUrl={m.user.avatarUrl}
                                size="sm"
                              />
                              <div className="min-w-0">
                                <p className="truncate font-semibold text-[var(--musey-text-primary)]">
                                  {m.user.displayName}
                                </p>
                                <p className="truncate font-mono text-[11px] text-[var(--musey-text-muted)]">
                                  @{m.user.username} ·{' '}
                                  {m.role === 'owner'
                                    ? t.community.roleOwner
                                    : m.role === 'admin'
                                      ? m.adminTitle || t.community.roleAdmin
                                      : m.role === 'subscriber'
                                        ? t.community.roleSubscriber
                                        : t.community.roleMember}
                                </p>
                              </div>
                            </div>

                            {!isSelf && !isTargetOwner ? (
                              <div className="flex flex-wrap justify-end gap-1">
                                {canPromoteAdmins ? (
                                  <button
                                    type="button"
                                    onClick={() => {
                                      if (isEditing) {
                                        setEditingMemberId(null);
                                      } else {
                                        setAdminDraftPerms(m.adminPermissions ?? {});
                                        setEditingMemberId(m.userId);
                                      }
                                    }}
                                    title={t.community.promoteAdminBtn}
                                    className="rounded border border-[var(--musey-border-strong)] px-2 py-0.5 text-[11px] font-medium hover:border-[var(--musey-accent)]"
                                  >
                                    <Shield className="h-3 w-3" aria-hidden="true" />
                                  </button>
                                ) : null}
                                {isOwner ? (
                                  <button
                                    type="button"
                                    title={t.community.transferOwnerBtn}
                                    onClick={async () => {
                                      const res = await transferOwnershipApi(
                                        conversation.id,
                                        m.userId,
                                      );
                                      if (res.ok) {
                                        await loadMembersPage(0, false, memberSearch);
                                        await onRefresh();
                                      } else {
                                        setError(res.error.message);
                                      }
                                    }}
                                    className="rounded border border-[var(--musey-border-strong)] px-2 py-0.5 text-[11px] text-[var(--musey-amber)]"
                                  >
                                    <Crown className="h-3 w-3" aria-hidden="true" />
                                  </button>
                                ) : null}
                                {canBanUsers ? (
                                  <button
                                    type="button"
                                    onClick={async () => {
                                      const res = await removeOrBanMemberApi(
                                        conversation.id,
                                        m.userId,
                                        true,
                                      );
                                      if (res.ok) {
                                        await loadMembersPage(0, false, memberSearch);
                                        await onRefresh();
                                      } else {
                                        setError(res.error.message);
                                      }
                                    }}
                                    className="rounded border border-[var(--musey-danger)]/50 px-2 py-0.5 text-[11px] text-[var(--musey-danger)]"
                                  >
                                    {t.community.banBtn}
                                  </button>
                                ) : null}
                              </div>
                            ) : null}
                          </div>

                          {isRestricted ? (
                            <p className="mt-1 text-[11px] text-[var(--musey-amber)]">
                              {t.community.restrictedBadge}{' '}
                              {new Date(m.restrictedUntil!).toLocaleString(locale)}
                            </p>
                          ) : null}

                          {canRestrictMembers && !isSelf && !isTargetOwner ? (
                            <div className="mt-2 flex flex-wrap gap-1">
                              {isRestricted ? (
                                <button
                                  type="button"
                                  onClick={async () => {
                                    await manageCommunityMemberApi(conversation.id, m.userId, {
                                      clearRestriction: true,
                                    });
                                    await loadMembersPage(0, false, memberSearch);
                                  }}
                                  className="rounded bg-[var(--musey-teal-soft)] px-2 py-0.5 text-[10px] font-medium text-[var(--musey-teal)]"
                                >
                                  {t.community.clearRestriction}
                                </button>
                              ) : (
                                <>
                                  {[
                                    { mins: 10, label: t.community.restrict10m },
                                    { mins: 60, label: t.community.restrict1h },
                                    { mins: 1440, label: t.community.restrict24h },
                                  ].map((opt) => (
                                    <button
                                      key={opt.mins}
                                      type="button"
                                      onClick={async () => {
                                        await manageCommunityMemberApi(conversation.id, m.userId, {
                                          restrictionMinutes: opt.mins,
                                        });
                                        await loadMembersPage(0, false, memberSearch);
                                      }}
                                      className="rounded border border-[var(--musey-border)] px-1.5 py-0.5 text-[10px] text-[var(--musey-text-secondary)] hover:text-[var(--musey-text-primary)]"
                                    >
                                      {opt.label}
                                    </button>
                                  ))}
                                </>
                              )}
                            </div>
                          ) : null}

                          {isEditing ? (
                            <div className="mt-2.5 space-y-2 rounded-lg border border-[var(--musey-border)] bg-[var(--musey-bg-surface)] p-2.5">
                              <div className="grid gap-1.5 sm:grid-cols-2">
                                {adminPermKeys.map((pk) => (
                                  <label key={pk} className="flex cursor-pointer items-center gap-1.5 text-[11px]">
                                    <input
                                      type="checkbox"
                                      checked={Boolean(adminDraftPerms[pk])}
                                      onChange={(e) =>
                                        setAdminDraftPerms((prev) => ({
                                          ...prev,
                                          [pk]: e.target.checked,
                                        }))
                                      }
                                      className="h-3.5 w-3.5 accent-[var(--musey-accent)]"
                                    />
                                    <span>{t.community.adminPerms[pk]}</span>
                                  </label>
                                ))}
                              </div>
                              <div className="flex flex-wrap gap-2 pt-1">
                                <button
                                  type="button"
                                  onClick={async () => {
                                    const res = await manageCommunityMemberApi(
                                      conversation.id,
                                      m.userId,
                                      {
                                        role: 'admin',
                                        adminPermissions: adminDraftPerms,
                                      },
                                    );
                                    if (res.ok) {
                                      setEditingMemberId(null);
                                      await loadMembersPage(0, false, memberSearch);
                                    } else {
                                      setError(res.error.message);
                                    }
                                  }}
                                  className="rounded-lg bg-[var(--musey-accent)] px-2.5 py-1 text-[11px] font-semibold text-white"
                                >
                                  {t.common.save}
                                </button>
                                {m.role === 'admin' ? (
                                  <button
                                    type="button"
                                    onClick={async () => {
                                      const res = await manageCommunityMemberApi(
                                        conversation.id,
                                        m.userId,
                                        {
                                          role:
                                            conversation.type === 'channel'
                                              ? 'subscriber'
                                              : 'member',
                                        },
                                      );
                                      if (res.ok) {
                                        setEditingMemberId(null);
                                        await loadMembersPage(0, false, memberSearch);
                                      } else {
                                        setError(res.error.message);
                                      }
                                    }}
                                    className="rounded-lg border border-[var(--musey-danger)]/50 px-2.5 py-1 text-[11px] font-medium text-[var(--musey-danger)]"
                                  >
                                    {t.community.demoteBtn}
                                  </button>
                                ) : null}
                              </div>
                            </div>
                          ) : null}
                        </li>
                      );
                    })}
                  </ul>
                )}

                {membersHasMore ? (
                  <button
                    type="button"
                    disabled={loadingMembers}
                    onClick={() => void loadMembersPage(membersOffset, true, memberSearch)}
                    className="w-full rounded-xl border border-[var(--musey-border-strong)] py-2 text-xs font-medium text-[var(--musey-text-primary)] hover:bg-[var(--musey-bg-hover)]"
                  >
                    {t.community.loadMoreMembers}
                  </button>
                ) : null}
              </>
            )}
          </div>
        ) : null}

        {tab === 'invites' ? (
          <div className="space-y-3">
            <button
              type="button"
              disabled={busy}
              onClick={async () => {
                setBusy(true);
                const res = await createCommunityInviteApi(conversation.id);
                setBusy(false);
                if (res.ok) setInvites((prev) => [res.data, ...prev]);
                else setError(res.error.message);
              }}
              className="inline-flex h-9 items-center gap-1.5 rounded-xl bg-[var(--musey-accent)] px-3.5 text-xs font-semibold text-white"
            >
              <Link2 className="h-3.5 w-3.5" aria-hidden="true" />
              <span>{t.community.createInviteBtn}</span>
            </button>

            {invites.length === 0 ? (
              <p className="text-xs text-[var(--musey-text-muted)]">
                {t.community.invitesEmpty}
              </p>
            ) : (
              <ul className="space-y-2">
                {invites.map((inv) => (
                  <li
                    key={inv.id}
                    className="flex items-center justify-between gap-2 rounded-xl border border-[var(--musey-border)] bg-[var(--musey-bg-elevated)] px-3 py-2 text-xs"
                  >
                    <div className="min-w-0">
                      <p className="truncate font-mono font-semibold text-[var(--musey-text-primary)]">
                        {inv.code}
                      </p>
                      <p className="text-[11px] text-[var(--musey-text-muted)]">
                        uses: {inv.useCount}
                        {inv.maxUses ? `/${inv.maxUses}` : ''}
                      </p>
                    </div>
                    <div className="flex shrink-0 gap-1.5">
                      <button
                        type="button"
                        onClick={async () => {
                          await navigator.clipboard?.writeText(inv.code);
                          setCopiedCode(inv.code);
                          window.setTimeout(() => setCopiedCode(null), 1500);
                        }}
                        className="inline-flex items-center gap-1 rounded-lg border border-[var(--musey-border-strong)] px-2 py-1 text-[11px]"
                      >
                        {copiedCode === inv.code ? (
                          <Check className="h-3 w-3 text-[var(--musey-teal)]" aria-hidden="true" />
                        ) : (
                          <Copy className="h-3 w-3" aria-hidden="true" />
                        )}
                        <span>
                          {copiedCode === inv.code
                            ? t.community.copiedInvite
                            : t.community.copyInviteBtn}
                        </span>
                      </button>
                      <button
                        type="button"
                        onClick={async () => {
                          const res = await revokeCommunityInviteApi(conversation.id, inv.id);
                          if (res.ok) {
                            setInvites((prev) => prev.filter((x) => x.id !== inv.id));
                          }
                        }}
                        className="rounded-lg border border-[var(--musey-danger)]/50 px-2 py-1 text-[11px] text-[var(--musey-danger)]"
                      >
                        <Trash2 className="h-3 w-3" aria-hidden="true" />
                      </button>
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </div>
        ) : null}

        {tab === 'bans' ? (
          <div className="space-y-2">
            {bans.length === 0 ? (
              <p className="text-xs text-[var(--musey-text-muted)]">
                {t.community.bansEmpty}
              </p>
            ) : (
              <ul className="space-y-2">
                {bans.map((b) => (
                  <li
                    key={b.userId}
                    className="flex items-center justify-between gap-2 rounded-xl border border-[var(--musey-border)] bg-[var(--musey-bg-elevated)] px-3 py-2 text-xs"
                  >
                    <div className="flex min-w-0 items-center gap-2">
                      <Ban className="h-3.5 w-3.5 text-[var(--musey-danger)]" aria-hidden="true" />
                      <span className="truncate font-medium">
                        {b.user.displayName} (@{b.user.username})
                      </span>
                    </div>
                    <button
                      type="button"
                      onClick={async () => {
                        const res = await unbanMemberApi(conversation.id, b.userId);
                        if (res.ok) setBans((prev) => prev.filter((x) => x.userId !== b.userId));
                      }}
                      className="rounded-lg border border-[var(--musey-border-strong)] px-2.5 py-1 text-[11px]"
                    >
                      {t.community.unbanBtn}
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </div>
        ) : null}

        {tab === 'settings' ? (
          <form onSubmit={handleSaveSettings} className="space-y-3 text-xs">
            <label className="flex flex-col gap-1">
              <span className="font-medium text-[var(--musey-text-primary)]">
                {t.community.titleLabel}
              </span>
              <input
                type="text"
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                className="musey-input rounded-xl border border-[var(--musey-border-strong)] bg-[var(--musey-bg-elevated)] px-3"
              />
            </label>

            <label className="flex flex-col gap-1">
              <span className="font-medium text-[var(--musey-text-primary)]">
                {t.community.descriptionLabel}
              </span>
              <textarea
                rows={2}
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                className="rounded-xl border border-[var(--musey-border-strong)] bg-[var(--musey-bg-elevated)] p-2.5"
              />
            </label>

            <label className="flex cursor-pointer items-center gap-2">
              <input
                type="checkbox"
                checked={isPublic}
                onChange={(e) => setIsPublic(e.target.checked)}
                className="h-4 w-4 accent-[var(--musey-accent)]"
              />
              <span>{t.community.visibilityPublic}</span>
            </label>

            {isPublic ? (
              <input
                type="text"
                value={username}
                onChange={(e) => setUsername(e.target.value)}
                placeholder="public_handle"
                className="musey-input w-full rounded-xl border border-[var(--musey-border-strong)] bg-[var(--musey-bg-elevated)] px-3 font-mono"
              />
            ) : null}

            <label className="flex cursor-pointer items-center gap-2">
              <input
                type="checkbox"
                checked={hideMembers}
                onChange={(e) => setHideMembers(e.target.checked)}
                className="h-4 w-4 accent-[var(--musey-accent)]"
              />
              <span>{t.community.hideMembersLabel}</span>
            </label>

            {conversation.type === 'group' ? (
              <>
                <label className="flex cursor-pointer items-center gap-2">
                  <input
                    type="checkbox"
                    checked={topicsEnabled}
                    onChange={(e) => setTopicsEnabled(e.target.checked)}
                    className="h-4 w-4 accent-[var(--musey-accent)]"
                  />
                  <span>{t.community.topicsEnabledLabel}</span>
                </label>

                <div className="space-y-1.5 rounded-xl border border-[var(--musey-border)] bg-[var(--musey-bg-elevated)] p-3">
                  <p className="flex items-center gap-1.5 font-semibold text-[var(--musey-text-primary)]">
                    <Settings className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>{t.community.membersTab}</span>
                  </p>
                  <div className="grid gap-1.5 sm:grid-cols-2">
                    {GROUP_MEMBER_PERM_KEYS.map((pk) => (
                      <label key={pk} className="flex cursor-pointer items-center gap-1.5 text-[11px]">
                        <input
                          type="checkbox"
                          checked={defaultPerms[pk] !== false}
                          onChange={(e) =>
                            setDefaultPerms((prev) => ({
                              ...prev,
                              [pk]: e.target.checked,
                            }))
                          }
                          className="h-3.5 w-3.5 accent-[var(--musey-accent)]"
                        />
                        <span>{t.community.memberPerms[pk]}</span>
                      </label>
                    ))}
                  </div>
                </div>
              </>
            ) : (
              <label className="flex flex-col gap-1">
                <span className="flex items-center gap-1.5 font-medium text-[var(--musey-text-primary)]">
                  <Users className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>{t.community.linkedDiscussionGroupLabel}</span>
                </span>
                <select
                  value={linkedGroupId}
                  onChange={(e) => setLinkedGroupId(e.target.value)}
                  className="musey-input rounded-xl border border-[var(--musey-border-strong)] bg-[var(--musey-bg-elevated)] px-3"
                >
                  <option value="">{t.community.noLinkedGroupOption}</option>
                  {ownedGroups.map((g) => (
                    <option key={g.id} value={g.id}>
                      {g.title} {g.handle ? `(@${g.handle})` : ''}
                    </option>
                  ))}
                </select>
              </label>
            )}

            <div className="flex justify-end pt-1">
              <button
                type="submit"
                disabled={busy}
                className="inline-flex h-9 items-center gap-1.5 rounded-xl bg-[var(--musey-accent)] px-4 text-xs font-semibold text-white"
              >
                {busy ? <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" /> : null}
                <span>{t.common.save}</span>
              </button>
            </div>
          </form>
        ) : null}
      </div>
    </ModalDialog>
  );
}
